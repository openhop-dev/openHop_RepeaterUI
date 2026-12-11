<script lang="ts">
import type { RadioPanelData } from '@/composables/useAirtimeSeries';

// Module-level cache — survives page navigation, outlives component instances.
// Keyed on the radio profiles and window it was computed for, not just fetch
// time, so retuning a radio invalidates it before the data TTL expires.
let _airtimeCache: {
  panels: RadioPanelData[];
  localStats: { totalReceived: number; totalTransmitted: number; firstPacketTime: number };
  signature: string;
  windowKey: string;
  unattributedRx: number;
  unattributedTx: number;
  fetchedAt: number;
} | null = null;
const AIRTIME_CACHE_TTL_MS = 120_000; // 2 minutes — matches 60-second bucket resolution

/** Test seam: drop the module cache between cases. */
export function __resetAirtimeCache() {
  _airtimeCache = null;
}
</script>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
/**
 * AirtimeUtilizationChart.vue
 *
 * RX/TX airtime utilization over the selected window, as a percentage of wall time.
 *
 * The repeater attributes each stored packet to the radio that carried it and
 * computes time-on-air with that radio's own LoRa profile, so a two-radio
 * Fabric bridge gets one panel per radio rather than one line that describes
 * neither. This component owns fetching and shaping; RadioAirtimePanel draws.
 * Panels share one bucket grid and EMA half-life; each has its own Y-axis scale.
 */
import { ref, onMounted, onBeforeUnmount, nextTick, computed, watch } from 'vue';
import { ApiNetworkError } from '@/utils/api';
import { streamingGet } from '@/utils/streamingFetch';
import { usePacketStore } from '@/stores/packets';
import { useRadioProfiles } from '@/composables/useRadioProfiles';
import { useSystemStore } from '@/stores/system';
import RadioAirtimePanel from '@/components/charts/RadioAirtimePanel.vue';
import { useManagedPolling } from '@/composables/useManagedPolling';
import {
  formatFrequency,
  formatModulation,
  profileSignature,
  toRadioPanels,
  type AirtimeChartPayload,
  type SeriesGrid,
} from '@/composables/useAirtimeSeries';

defineOptions({ name: 'AirtimeUtilizationChart' });
const { t } = useI18n();

const props = withDefaults(defineProps<{ hours?: number }>(), { hours: 24 });
const selectedRadio = ref('');
const BUCKET_SECONDS = 60; // 1,440 server-side buckets vs 50,000 raw rows

const packetStore = usePacketStore();
const systemStore = useSystemStore();
const { profiles: configProfiles } = useRadioProfiles();

const panels = ref<RadioPanelData[]>([]);
const isInitialFetch = ref(true);
const isRefreshing = ref(false);
let requestId = 0;
const chartError = ref<string | null>(null);
const chartStatusKey = ref('charts.connecting');
const chartStatus = computed(() => t(chartStatusKey.value));
const chartErrorKey = ref<string | null>(null);
const visibleError = computed(() =>
  chartErrorKey.value ? t(chartErrorKey.value) : chartError.value,
);
const unattributedRx = ref(0);
const unattributedTx = ref(0);

/** Totals from the fetched window, used when the stores are empty (dev mode). */
const localStats = ref({ totalReceived: 0, totalTransmitted: 0, firstPacketTime: 0 });

const isMultiPanel = computed(() => panels.value.length > 1);

const windowKey = computed(() => `${props.hours}h/${BUCKET_SECONDS}s`);

/** False until /stats gives us something to compare a cached signature against. */
const hasKnownProfiles = computed(() =>
  configProfiles.value.some((entry) => entry.profile?.spreading_factor != null),
);

const fetchChartData = async () => {
  const id = ++requestId;
  const requestedWindow = windowKey.value;
  const hours = props.hours;
  chartStatusKey.value = 'charts.connecting';
  chartError.value = null;
  chartErrorKey.value = null;
  if (!isInitialFetch.value) isRefreshing.value = true;

  try {
    const endTime = Math.floor(Date.now() / 1000);
    // Align the window to the server's bucket grid (buckets are floored to a
    // multiple of bucket_seconds). Off-grid, every bucket lands in the slot
    // before its own and the first partial bucket indexes out of the array.
    const startTime = Math.floor((endTime - hours * 3600) / BUCKET_SECONDS) * BUCKET_SECONDS;
    const grid: SeriesGrid = {
      startTime,
      bucketSeconds: BUCKET_SECONDS,
      bucketCount: (hours * 3600) / BUCKET_SECONDS + 1,
    };

    // Sent only so a backend that predates per-radio profiles still has a
    // modulation to work from. A newer backend ignores these.
    const fallbackProfile = configProfiles.value[0]?.profile ?? null;

    const chartRes = await streamingGet<AirtimeChartPayload>(
      '/airtime_chart_data',
      {
        start_timestamp: startTime,
        end_timestamp: endTime,
        bucket_seconds: BUCKET_SECONDS,
        sf: fallbackProfile?.spreading_factor ?? 9,
        bw_hz: fallbackProfile?.bandwidth_hz ?? 62500,
        cr: fallbackProfile?.coding_rate ?? 5,
        preamble: fallbackProfile?.preamble_length ?? 17,
      },
      {
        onPhaseChange: (phase) => {
          if (id !== requestId) return;
          chartStatusKey.value = phase === 'receiving' ? 'charts.receiving' : 'charts.connecting';
        },
      },
    );

    if (id !== requestId) return;

    if (!chartRes.success) {
      panels.value = [];
      chartError.value = chartRes.error || null;
      chartErrorKey.value = chartRes.error ? null : 'airtime.loadFailed';
      return;
    }

    const payload = chartRes.data as AirtimeChartPayload;
    const fallback = configProfiles.value[0] ?? { radioId: 'radio0', profile: null };
    const nextPanels = toRadioPanels(payload, grid, fallback);

    panels.value = nextPanels;
    unattributedRx.value = payload?.unattributed_rx_count ?? 0;
    unattributedTx.value = payload?.unattributed_tx_count ?? 0;
    localStats.value = {
      totalReceived: payload?.rx_total ?? 0,
      totalTransmitted: payload?.tx_total ?? 0,
      firstPacketTime: payload?.buckets?.length ? payload.buckets[0].timestamp : endTime,
    };

    _airtimeCache = {
      panels: nextPanels,
      localStats: localStats.value,
      signature: profileSignature(nextPanels),
      windowKey: requestedWindow,
      unattributedRx: unattributedRx.value,
      unattributedTx: unattributedTx.value,
      fetchedAt: Date.now(),
    };

    chartError.value = null;
    chartErrorKey.value = null;
  } catch (err) {
    if (id !== requestId) return;
    console.error('Failed to fetch airtime data:', err);
    panels.value = [];
    chartError.value = err instanceof Error ? err.message : null;
    chartErrorKey.value =
      err instanceof ApiNetworkError
        ? 'common.networkError'
        : err instanceof Error
          ? null
          : 'airtime.chartFailed';
  } finally {
    if (id === requestId) {
      isInitialFetch.value = false;
      isRefreshing.value = false;
    }
  }
};

/** Reuse the cache only while it describes the same radios and window. */
const cacheIsUsable = (): boolean => {
  if (!_airtimeCache) return false;
  if (Date.now() - _airtimeCache.fetchedAt >= AIRTIME_CACHE_TTL_MS) return false;
  if (_airtimeCache.windowKey !== windowKey.value) return false;
  // Before /stats lands there is nothing to compare against; fall back to the TTL.
  if (!hasKnownProfiles.value) return true;
  return profileSignature(configProfiles.value) === _airtimeCache.signature;
};

/** Global counters: prefer the live store, fall back to this window's totals. */
const totalReceived = computed(
  () => packetStore.packetStats?.total_packets || localStats.value.totalReceived,
);
const totalTransmitted = computed(
  () => packetStore.packetStats?.transmitted_packets || localStats.value.totalTransmitted,
);
const droppedPackets = computed(() => packetStore.packetStats?.dropped_packets ?? 0);

/**
 * Uptime-aware rate labels for the single-radio summary. Rates over a partial
 * first hour are marked, so an operator does not read an early spike as normal.
 */
const uptimeBasedRates = computed(() => {
  const storeUptime = systemStore.stats?.uptime_seconds || 0;
  const estimatedUptime =
    localStats.value.firstPacketTime > 0
      ? Math.floor(Date.now() / 1000) - localStats.value.firstPacketTime
      : 0;
  const uptimeSeconds = storeUptime || estimatedUptime;
  const uptimeHours = Math.max(uptimeSeconds / 3600, 0.1);

  const totalRx = totalReceived.value;
  const totalTx = totalTransmitted.value;

  if (uptimeHours < 1) {
    const uptimeMinutes = Math.max(uptimeSeconds / 60, 1);
    const rateKey = uptimeHours < 0.5 ? 'airtime.perMinuteEarly' : 'airtime.perMinute';
    return {
      rxRate: {
        value: Math.round((totalRx / uptimeMinutes) * 100) / 100,
        label: t(rateKey, { direction: 'RX' }),
      },
      txRate: {
        value: Math.round((totalTx / uptimeMinutes) * 100) / 100,
        label: t(rateKey, { direction: 'TX' }),
      },
      confidence: 'low' as const,
    };
  }

  const rate = (direction: string) =>
    uptimeHours < 24
      ? t('airtime.perHourWindow', { direction, hours: Math.round(uptimeHours) })
      : t('airtime.perHour', { direction });
  return {
    rxRate: { value: Math.round((totalRx / uptimeHours) * 100) / 100, label: rate('RX') },
    txRate: {
      value: Math.round((totalTx / uptimeHours) * 100) / 100,
      label: rate('TX'),
    },
    confidence: (uptimeHours < 6 ? 'medium' : 'high') as 'medium' | 'high',
  };
});

const perHour = (total: number) => Math.round((total / props.hours) * 100) / 100;

const panelModulationDetail = (panel: RadioPanelData) => {
  const modulation = formatModulation(panel.profile);
  const symbols = panel.profile?.preamble_length;
  return !modulation || symbols == null
    ? modulation
    : t('airtime.modulationDetail', { modulation, symbols });
};

const panelHeading = (panel: RadioPanelData) => ({
  frequency: formatFrequency(panel.profile?.frequency_hz),
  modulation: formatModulation(panel.profile),
  modulationDetail: panelModulationDetail(panel),
});

const panelSummary = (panel: RadioPanelData) => {
  const modulation = panelModulationDetail(panel);
  return t(
    'airtime.summary',
    {
      identity: isMultiPanel.value
        ? t('airtime.radioIdentity', { radio: panel.radioId })
        : t('airtime.radio'),
      modulation: modulation ? `, ${modulation}` : '',
      received: panel.rxTotal,
      transmitted: panel.txTotal,
      hours: props.hours,
      peak: panel.peakUtil.toFixed(1),
    },
    props.hours,
  );
};

watch(
  () => props.hours,
  () => {
    panels.value = [];
    isInitialFetch.value = true;
    void fetchChartData();
  },
);
watch(panels, (next) => {
  if (!next.length) return; // Loading clears panels, but must retain the chosen radio.
  if (!next.some((panel) => panel.radioId === selectedRadio.value)) {
    selectedRadio.value = next[0]?.radioId ?? '';
  }
});
onBeforeUnmount(() => {
  requestId++;
});

// Periodic refresh — 2 minutes matches the 60-second bucket resolution.
// immediate: false because onMounted handles the first load (cache check + fetch).
useManagedPolling(fetchChartData, { intervalMs: 120_000, immediate: false });

onMounted(() => {
  if (cacheIsUsable() && _airtimeCache) {
    panels.value = _airtimeCache.panels;
    localStats.value = _airtimeCache.localStats;
    unattributedRx.value = _airtimeCache.unattributedRx;
    unattributedTx.value = _airtimeCache.unattributedTx;
    isInitialFetch.value = false;
  } else {
    void fetchChartData();
  }
});

defineExpose({ panels, fetchChartData });
</script>

<template>
  <div class="glass-card rounded-[10px] ui-card-padding">
    <h3 class="text-content-primary text-lg lg:text-xl font-semibold mb-3 lg:mb-4">
      {{ t('airtime.title') }}
    </h3>
    <p
      class="text-content-secondary dark:text-content-primary text-xs lg:text-sm uppercase mb-3 lg:mb-4"
    >
      {{ t('charts.lastHours', { hours }, hours) }}
    </p>

    <label
      v-if="isMultiPanel"
      class="mb-4 flex flex-col gap-1.5 text-sm text-content-secondary lg:hidden"
    >
      {{ t('airtime.radio') }}
      <select v-model="selectedRadio" class="w-full min-h-11">
        <option v-for="panel in panels" :key="panel.radioId" :value="panel.radioId">
          {{ panel.radioId }} · {{ panelHeading(panel).frequency }}
        </option>
      </select>
    </label>
    <div :class="isMultiPanel ? 'grid grid-cols-1 xl:grid-cols-2 gap-5 xl:gap-8' : ''">
      <RadioAirtimePanel
        v-for="panel in panels"
        :key="panel.radioId"
        :class="isMultiPanel && panel.radioId !== selectedRadio ? 'hidden lg:block' : ''"
        :hours="hours"
        :average-rx="panel.averageRx"
        :average-tx="panel.averageTx"
        :radio-id="isMultiPanel ? panel.radioId : null"
        :frequency="panelHeading(panel).frequency"
        :modulation="panelHeading(panel).modulation"
        :modulation-detail="panelHeading(panel).modulationDetail"
        :samples="panel.samples"
        :y-axis-max="panel.yAxisMax"
        :is-loading="isInitialFetch"
        :is-updating="isRefreshing"
        :error="visibleError"
        :error-key="chartErrorKey"
        :status="chartStatus"
        :summary="panelSummary(panel)"
        :empty-message="
          isMultiPanel
            ? t('airtime.emptyRadio', { hours }, hours)
            : t('airtime.empty', { hours }, hours)
        "
        @retry="fetchChartData"
      >
        <template v-if="isMultiPanel" #summary>
          <div class="mt-3 lg:mt-4 hidden lg:grid grid-cols-2 gap-3 lg:gap-4">
            <div class="text-center">
              <div class="text-lg lg:text-2xl font-bold text-content-primary">
                {{ panel.rxTotal }}
              </div>
              <div
                class="text-xs text-content-secondary dark:text-content-muted uppercase tracking-wide"
              >
                {{ t('airtime.received') }}
              </div>
            </div>
            <div class="text-center">
              <div class="text-lg lg:text-2xl font-bold text-content-primary">
                {{ panel.txTotal }}
              </div>
              <div
                class="text-xs text-content-secondary dark:text-content-muted uppercase tracking-wide"
              >
                {{ t('airtime.transmitted') }}
              </div>
            </div>
          </div>
          <div class="mt-2 lg:mt-3 hidden lg:grid grid-cols-2 gap-2 lg:gap-3 text-center">
            <div>
              <div class="text-xs lg:text-sm font-semibold text-accent-purple">
                {{ perHour(panel.rxTotal) }}
              </div>
              <div class="text-xs text-content-secondary dark:text-content-muted">
                {{ t('airtime.perHourWindow', { direction: 'RX', hours }) }}
              </div>
            </div>
            <div>
              <div class="text-xs lg:text-sm font-semibold text-accent-red">
                {{ perHour(panel.txTotal) }}
              </div>
              <div class="text-xs text-content-secondary dark:text-content-muted">
                {{ t('airtime.perHourWindow', { direction: 'TX', hours }) }}
              </div>
            </div>
          </div>
        </template>
      </RadioAirtimePanel>

      <!-- First load and whole-request failure: nothing to lay out per radio yet. -->
      <RadioAirtimePanel
        v-if="panels.length === 0"
        :hours="hours"
        :samples="[]"
        :y-axis-max="1"
        :is-loading="isInitialFetch"
        :is-updating="isRefreshing"
        :error="visibleError"
        :error-key="chartErrorKey"
        :status="chartStatus"
        :summary="t('airtime.unavailable')"
        @retry="fetchChartData"
      />
    </div>

    <p
      v-if="isMultiPanel && (unattributedRx > 0 || unattributedTx > 0)"
      class="mt-3 text-xs text-content-muted"
    >
      {{ t('airtime.unattributed', { received: unattributedRx, transmitted: unattributedTx }) }}
    </p>

    <!-- Single-radio summary keeps the node-wide counters it has always shown. -->
    <div v-if="!isMultiPanel" class="hidden lg:block">
      <div class="mt-3 lg:mt-4 grid grid-cols-2 gap-3 lg:gap-4">
        <div class="text-center">
          <div class="text-lg lg:text-2xl font-bold text-content-primary">{{ totalReceived }}</div>
          <div
            class="text-xs text-content-secondary dark:text-content-muted uppercase tracking-wide"
          >
            {{ t('airtime.totalReceived') }}
          </div>
        </div>
        <div class="text-center">
          <div class="text-lg lg:text-2xl font-bold text-content-primary">
            {{ totalTransmitted }}
          </div>
          <div
            class="text-xs text-content-secondary dark:text-content-muted uppercase tracking-wide"
          >
            {{ t('airtime.totalTransmitted') }}
          </div>
        </div>
      </div>

      <div class="mt-2 lg:mt-3 grid grid-cols-3 gap-2 lg:gap-3 text-center">
        <div>
          <div
            class="text-xs lg:text-sm font-semibold text-accent-purple flex items-center justify-center gap-1"
          >
            {{ uptimeBasedRates.rxRate.value }}
            <span
              v-if="uptimeBasedRates.confidence === 'low'"
              class="inline-block w-1.5 h-1.5 rounded-full bg-secondary opacity-70"
              :title="t('airtime.early')"
            ></span>
          </div>
          <div class="text-xs text-content-secondary dark:text-content-muted">
            {{ uptimeBasedRates.rxRate.label }}
          </div>
        </div>
        <div>
          <div
            class="text-xs lg:text-sm font-semibold text-accent-red flex items-center justify-center gap-1"
          >
            {{ uptimeBasedRates.txRate.value }}
            <span
              v-if="uptimeBasedRates.confidence === 'low'"
              class="inline-block w-1.5 h-1.5 rounded-full bg-secondary opacity-70"
              :title="t('airtime.early')"
            ></span>
          </div>
          <div class="text-xs text-content-secondary dark:text-content-muted">
            {{ uptimeBasedRates.txRate.label }}
          </div>
        </div>
        <div>
          <div class="text-xs lg:text-sm font-semibold text-accent-red">{{ droppedPackets }}</div>
          <div class="text-xs text-content-secondary dark:text-content-muted">
            {{ t('airtime.dropped') }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
