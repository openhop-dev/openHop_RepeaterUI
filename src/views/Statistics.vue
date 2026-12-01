<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError, resolveUiMessage, type ScreenMessage } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
import { de as dateLocaleDe, enGB as dateLocaleEn } from 'date-fns/locale';
const { t, locale } = useI18n();
import { ref, reactive, onMounted, onBeforeUnmount, computed, nextTick, toRaw, markRaw, watch } from 'vue';
import MetricsStorageBadge from '@/components/ui/MetricsStorageBadge.vue';
import { streamingGet } from '@/utils/streamingFetch';
import { mapNoiseFloorValue } from '@/utils/noiseFloor';
import SparklineChart from '@/components/ui/Sparkline.vue';
import ChartCard from '@/components/ui/ChartCard.vue';
import RadioScopeSelector from '@/components/ui/RadioScopeSelector.vue';
import { ALL_RADIOS, useRadioScope } from '@/composables/useRadioProfiles';
import {
  packetRatesPerSecond,
  packetTotalsForScope,
  rateBucketSeconds,
  ratesToMetricSeries,
  routeTotalsForScope,
  type MetricsData,
  type PacketStatsPayload,
  type RadioPacketRatesPayload,
  type RouteStatsPayload,
} from '@/utils/radioAnalytics';

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  BarController,
  DoughnutController,
  ScatterController,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  BarElement,
  Filler,
  TimeScale,
} from 'chart.js';
import 'chartjs-adapter-date-fns';



defineOptions({ name: 'StatisticsView' });

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  BarController,
  DoughnutController,
  ScatterController,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  BarElement,
  Filler,
  TimeScale,
);


interface NoiseFloorData {
  chart_data: Array<{
    timestamp: number;
    noise_floor_dbm: number | null;
    radio_id?: string | null;
  }>;
}

interface NoiseFloorHistoryItem {
  timestamp: number;
  noise_floor_dbm?: number;
  noise_floor?: number;
  // Named by the server only on a multi-radio node; null for a sample stored
  // before per-radio sampling or read from a radio that is gone.
  radio_id?: string | null;
}

interface NoiseFloorApiResponse {
  history: NoiseFloorHistoryItem[];
  hours: number;
  count: number;
}

interface SignalMetrics {
  timestamp: number;
  snr: number | null;
  rssi: number | null;
  noiseFloor: number | null;
  radioId?: string | null;
}

const { profiles: radioProfiles, isMultiRadio, scope: radioScope } = useRadioScope();

// Keep tick density tied to the window, but use browser regional formatting.
const getChartTimeConfig = (hours: number) => ({
  unit: hours > 48 ? 'day' as const : 'hour' as const,
});
const formatChartTick = (value: string | number) =>
  new Date(Number(value)).toLocaleString(undefined, selectedHours.value > 48
    ? { month: 'short', day: 'numeric' }
    : {
        ...(selectedHours.value > 24 ? { weekday: 'short' as const } : {}),
        hour: '2-digit',
        minute: '2-digit',
      });

// Per-chart loading status text driven by streamingGet phase callbacks
const chartStatus = reactive<Record<string, ScreenMessage>>({
  packetRate: t('screens.Statistics.connecting'),
  noiseFloor: t('screens.Statistics.connecting'),
  routePie: t('screens.Statistics.connecting'),
});

const cssVar = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

// Helper function to get theme-aware chrome colors (grid lines, ticks, labels)
const getThemeColors = () => {
  return {
    gridColor: cssVar('--color-border-subtle', 'lightgray'),
    tickColor: cssVar('--color-text-secondary', 'gray'),
    legendColor: cssVar('--color-text-primary', 'white'),
    titleColor: cssVar('--color-text-primary', 'white'),
    tooltipBg: cssVar('--color-surface-elevated', 'black'),
    tooltipTitle: cssVar('--color-heading', 'white'),
    tooltipBody: cssVar('--color-text-primary', 'white'),
    tooltipBorder: cssVar('--color-border-subtle', 'gray'),
  };
};

// Physical upper bound for packet rate data from the backend.
// Both storage sources and per-radio counts are normalized to packets/second first.
// ~100ms on-air time is an estimate based on observed averages at the most common MeshCore
// settings — actual airtime varies with SF/BW/payload. This gives ~10 pkts/s; guard is set
// at 2× to provide headroom while still rejecting the corrupt RRD spikes (6M–110M pkts/s).
const PACKET_RATE_GUARD = 20; // pkts/s — hard cap applied before bucketing/sparklines

// Chart palette — fixed vibrant colours, same in both light and dark mode.
// Matches the pattern used in SystemStats.vue and StatsCards.vue.
const CHART_COLORS = {
  tx: cssVar('--color-accent-red', 'tomato'),
  rx: cssVar('--color-secondary', 'violet'),
  noiseFloor: cssVar('--color-primary', 'deepskyblue'),
  noiseFloorFill: cssVar('--color-primary', 'deepskyblue'),
  noiseFloorGrid: cssVar('--color-border-hover', 'gray'),
  totalRx: cssVar('--color-accent-cyan', 'cyan'),
  totalTx: cssVar('--color-accent-green', 'limegreen'),
  crcErrors: cssVar('--color-accent-red', 'tomato'),
  packetTypes: [
    cssVar('--openhop-blue-light', 'lightskyblue'),
    cssVar('--color-accent-green', 'limegreen'),
    cssVar('--color-primary-bg', 'khaki'),
    cssVar('--openhop-purple-light', 'violet'),
    cssVar('--color-accent-red', 'tomato'),
    cssVar('--color-accent-cyan', 'cyan'),
    cssVar('--color-accent-green-bg', 'lightgreen'),
    cssVar('--color-accent-purple', 'orchid'),
    cssVar('--color-accent-green', 'limegreen'),
  ],
  routes: [
    cssVar('--color-primary', 'deepskyblue'),
    cssVar('--color-accent-green', 'limegreen'),
    cssVar('--color-accent-cyan', 'cyan'),
    cssVar('--color-secondary', 'violet'),
    cssVar('--color-accent-red', 'tomato'),
  ],
} as const;

// Time period selection
const selectedHours = ref(24);
const timeOptions = computed(() => [
  { value: 1, label: t('screens.Statistics.1_hour') },
  { value: 6, label: t('screens.Statistics.6_hours') },
  { value: 12, label: t('screens.Statistics.12_hours') },
  { value: 24, label: t('screens.Statistics.24_hours') },
  { value: 48, label: t('screens.Statistics.2_days') },
  { value: 168, label: t('screens.Statistics.1_week') },
]);

// Watch for changes and persist to localStorage

// State for different metrics
const metricsData = ref<MetricsData | null>(null);
// Per-radio counts from /radio_packet_rates; fetched only on a multi-radio node.
const radioRatesData = ref<RadioPacketRatesPayload | null>(null);
const radioRatesError = useUiMessageRef(t, null);
const noiseFloorData = ref<NoiseFloorData | null>(null);
const routeStatsData = ref<RouteStatsPayload | null>(null);
const signalMetricsHistory = ref<SignalMetrics[]>([]);
const crcErrorData = ref<Array<{ timestamp: number; count: number }>>([]);
const isLoading = ref(true);
const error = useUiMessageRef(t, null);

// Chart loading states
const chartLoadingStates = ref({
  packetRate: true,
  noiseFloor: false,
  routePie: true,
  sparklineMetrics: true,
  sparklineCrc: true,
});

// Chart error states (null = no error, string = error message shown in ChartCard overlay)
const packetRateChartError = useUiMessageRef(t, null);
const routePieChartError = useUiMessageRef(t, null);
const noiseFloorChartError = useUiMessageRef(t, null);
const crcDataError = useUiMessageRef(t, null);

// Chart instances
const packetRateChart = ref<ChartJS | null>(null);
const signalMetricsChart = ref<ChartJS | null>(null);

// Canvas refs
const packetRateCanvasRef = ref<HTMLCanvasElement | null>(null);
const signalMetricsCanvasRef = ref<HTMLCanvasElement | null>(null);

// This is a historical reporting page — data loads on mount and on explicit time-range
// changes only. Prior to this revision the page polled every 30s and read reactive store
// refs, but the data resolution meant those updates carried no meaningful change; all
// live packet data is on the Dashboard. packetStatsData is a local snapshot rather than
// packetStore.packetStats so that WebSocket pushes cannot overwrite the time-scoped
// result between user interactions.
const packetStatsData = ref<PacketStatsPayload | null>(null);
const topStats = computed(() => {
  if (packetStatsData.value?.total_packets == null) return { totalRx: '—', totalTx: '—' };
  const totals = packetTotalsForScope(packetStatsData.value, radioScope.value);
  return { totalRx: totals.rx, totalTx: totals.tx };
});

/** What the packet-rate chart and sparklines draw for the selected radio scope. */
const chartMetrics = computed<MetricsData | null>(() => {
  if (radioScope.value === ALL_RADIOS) return packetRatesPerSecond(metricsData.value);
  if (!radioRatesData.value) return null;
  return ratesToMetricSeries(radioRatesData.value, radioScope.value, Math.floor(Date.now() / 1000));
});

// A radio is selected but its counts have not arrived yet (for instance a ?radio= link
// opened before the radio list loaded): show loading, not "no data".
const ratesPending = computed(
  () => radioScope.value !== ALL_RADIOS && !radioRatesData.value && !radioRatesError.value,
);

const displayedRouteTotals = computed(() =>
  routeTotalsForScope(routeStatsData.value, radioScope.value),
);

const unattributedCounts = computed(() => ({
  rx: packetStatsData.value?.unattributed_rx_count ?? 0,
  tx: packetStatsData.value?.unattributed_tx_count ?? 0,
}));

// Node totals count a relay once however many radios sent it; per radio, each send counts.
// Qualifiers go in the card subtitle so titles stay short enough for three cards in a row.
const cardTitles = computed(() => {
  if (!isMultiRadio.value) {
    return { rx: t('screens.Statistics.total_rx'), rxSub: '', tx: t('screens.Statistics.total_tx'), txSub: '', crc: t('screens.Statistics.crc_errors'), crcSub: '' };
  }
  if (radioScope.value === ALL_RADIOS) {
    // CRC errors are counted per receiver, so across radios they add up.
    return {
      rx: t('screens.Statistics.total_rx'),
      rxSub: t('screens.Statistics.all_radios'),
      tx: t('screens.Statistics.total_tx'),
      txSub: t('screens.Statistics.per_packet'),
      crc: t('screens.Statistics.crc_errors'),
      crcSub: t('screens.Statistics.all_radios'),
    };
  }
  const radio = radioScope.value;
  return {
    rx: t('screens.Statistics.total_rx'),
    rxSub: radio,
    tx: t('screens.Statistics.transmissions'),
    txSub: radio,
    crc: t('screens.Statistics.crc_errors'),
    crcSub: radio,
  };
});

// Aggregate data into buckets - ~72 buckets regardless of time range
const aggregateToBuckets = (data: Array<[number, number]>, hours: number) => {
  if (data.length === 0) return [];

  // ~72 whole-minute buckets, on the same grid as the server's per-radio counts.
  const BUCKET_MS = rateBucketSeconds(hours) * 1000;
  const buckets = new Map<number, number[]>();

  data.forEach(([timestamp, value]) => {
    // Normalize timestamp to milliseconds
    let normalizedTimestamp = timestamp;
    if (timestamp > 1e15) {
      normalizedTimestamp = timestamp / 1000;
    } else if (timestamp > 1e9 && timestamp < 1e12) {
      normalizedTimestamp = timestamp * 1000;
    }

    const bucketKey = Math.floor(normalizedTimestamp / BUCKET_MS) * BUCKET_MS;
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, []);
    }
    buckets.get(bucketKey)!.push(value);
  });

  // Convert to array and calculate average for each bucket, sorted by time
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, values]) => values.reduce((sum, v) => sum + v, 0) / values.length);
};

// Sparkline data computed from historical data
const sparklineData = computed(() => {
  // Generate sparkline data from metrics data for RX/TX
  let rxSparkline: number[] = [];
  let txSparkline: number[] = [];

  if (chartMetrics.value?.series) {
    const rxSeries = chartMetrics.value.series.find((s) => s.type === 'rx_count');
    const txSeries = chartMetrics.value.series.find((s) => s.type === 'tx_count');

    if (rxSeries?.data) {
      rxSparkline = aggregateToBuckets(
        rxSeries.data.map(([ts, v]): [number, number] => [ts, v > PACKET_RATE_GUARD ? 0 : v]),
        selectedHours.value,
      );
    }
    if (txSeries?.data) {
      txSparkline = aggregateToBuckets(
        txSeries.data.map(([ts, v]): [number, number] => [ts, v > PACKET_RATE_GUARD ? 0 : v]),
        selectedHours.value,
      );
    }
  }

  // If we don't have real data, generate empty arrays (will use default in Sparkline component)
  return {
    totalPackets: rxSparkline,
    transmittedPackets: txSparkline,
    droppedPackets: [], // No historical dropped data available
    crcErrors: aggregateToBuckets(
      crcErrorData.value.map((d) => {
        const ts = d.timestamp > 1e12 ? d.timestamp : d.timestamp * 1000;
        return [ts, d.count] as [number, number];
      }),
      selectedHours.value,
    ),
  };
});

// Fetch all required data
let rangeGeneration = 0;
const fetchAllData = async () => {
  const generation = ++rangeGeneration;
  try {
    isLoading.value = true;
    error.value = null;

    const statsResponse = await streamingGet<PacketStatsPayload>('/packet_stats', {
      hours: selectedHours.value,
    });
    if (generation !== rangeGeneration) return;
    if (!statsResponse.success || statsResponse.data?.total_packets == null) {
      throw new UiMessageError(uiMessage('screens.Statistics.failed_to_fetch_data'));
    }
    packetStatsData.value = statsResponse.data;

    isLoading.value = false;
  } catch (err) {
    if (generation !== rangeGeneration) return;
    packetStatsData.value = null;
    error.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.Statistics.failed_to_fetch_data');
    isLoading.value = false;
  }

  // Load charts in parallel without blocking the totals display
  loadChartData();
};

// Load chart data without blocking UI
const loadChartData = async () => {
  // Reset chart loading states - all true for synchronized loading
  chartLoadingStates.value = {
    packetRate: true,
    noiseFloor: true,
    routePie: true,
    sparklineMetrics: true,
    sparklineCrc: true,
  };

  // Live caches have fixed windows. Never present them as this selection.
  metricsData.value = null;
  radioRatesData.value = null;
  crcErrorData.value = [];
  noiseFloorData.value = null;
  signalMetricsHistory.value = [];

  // Fire all fetches in parallel — each loader renders its own chart when data arrives
  void loadMetricsData();
  void loadRouteStatsData();
  void loadNoiseFloorData();
  void loadCrcErrorData();
};

// Each load bumps this. A response from an older load is dropped rather than
// overwriting a newer one: the radio list can arrive while a load is in flight.
let metricsLoadGeneration = 0;

const loadMetricsData = async () => {
  const generation = ++metricsLoadGeneration;
  chartStatus.packetRate = uiMessage('screens.Statistics.connecting');
  packetRateChartError.value = null;
  const hours = selectedHours.value;
  const wantsRates = isMultiRadio.value;

  // The RRD holds one combined series; a multi-radio node also needs each radio's
  // counts. Settled separately, so a failed per-radio request never blanks the
  // combined chart.
  const [metricsResult, ratesResult] = await Promise.allSettled([
    streamingGet<MetricsData>(
      '/metrics_graph_data',
      {
        hours,
        resolution: 'average',
        metrics: 'rx_count,tx_count',
      },
      {
        onPhaseChange: (phase) => {
          if (generation !== metricsLoadGeneration) return;
          chartStatus.packetRate =
            phase === 'receiving'
              ? uiMessage('screens.Statistics.receiving_data')
              : uiMessage('screens.Statistics.connecting');
        },
      },
    ),
    wantsRates
      ? streamingGet<RadioPacketRatesPayload>('/radio_packet_rates', {
          hours,
          bucket_seconds: rateBucketSeconds(hours),
        })
      : Promise.resolve(null),
  ]);
  if (generation !== metricsLoadGeneration) return;

  if (
    metricsResult.status === 'fulfilled' &&
    metricsResult.value?.success &&
    metricsResult.value.data
  ) {
    metricsData.value = metricsResult.value.data;
  } else {
    const reason = metricsResult.status === 'rejected' ? metricsResult.reason : null;
    packetRateChartError.value =
      reason instanceof UiMessageError
        ? reason.uiMessage
        : reason instanceof Error
          ? reason.message
          : uiMessage('screens.Statistics.failed_to_load');
    metricsData.value = null;
  }

  if (!wantsRates) {
    radioRatesData.value = null;
    radioRatesError.value = null;
  } else if (ratesResult.status === 'fulfilled' && ratesResult.value?.success) {
    radioRatesData.value = ratesResult.value.data ?? null;
    radioRatesError.value = null;
  } else {
    const reason = ratesResult.status === 'rejected' ? ratesResult.reason : null;
    radioRatesData.value = null;
    radioRatesError.value =
      reason instanceof UiMessageError ? reason.uiMessage : reason instanceof Error ? reason.message : uiMessage('screens.Statistics.per_radio_packet_counts_are_unavailable');
  }

  chartLoadingStates.value.packetRate = false;
  chartLoadingStates.value.sparklineMetrics = false;
  if (!packetRateChartError.value) {
    await nextTick();
    createOrUpdatePacketRateChart();
  }
};

const loadRouteStatsData = async () => {
  const generation = rangeGeneration;
  chartStatus.routePie = uiMessage('screens.Statistics.connecting');
  routePieChartError.value = null;
  try {
    const response = await streamingGet(
      '/route_stats',
      { hours: selectedHours.value },
      {
        onPhaseChange: (phase) => {
          if (generation !== rangeGeneration) return;
          chartStatus.routePie =
            phase === 'receiving'
              ? uiMessage('screens.Statistics.receiving_data')
              : uiMessage('screens.Statistics.connecting');
        },
      },
    );

    if (generation !== rangeGeneration) return;
    if (response?.success && response.data) {
      routeStatsData.value = response.data as RouteStatsPayload;
    }
  } catch (err) {
    if (generation !== rangeGeneration) return;
    routeStatsData.value = null;
    routePieChartError.value =
      err instanceof UiMessageError
        ? err.uiMessage
        : err instanceof Error
          ? err.message
          : uiMessage('screens.Statistics.failed_to_load');
  } finally {
    if (generation === rangeGeneration) chartLoadingStates.value.routePie = false;
  }
};

// Each load bumps these. Switching radio twice quickly would otherwise let the
// first answer land last and draw one radio's samples under the other's name.
let noiseLoadGeneration = 0;
let crcLoadGeneration = 0;

const loadNoiseFloorData = async () => {
  const generation = ++noiseLoadGeneration;
  chartStatus.noiseFloor = uiMessage('screens.Statistics.connecting');
  noiseFloorChartError.value = null;
  try {
    // Request exactly as many samples as the selected window can hold at 30 s/sample.
    // No artificial cap — the server returns the right amount of data for the period.
    // Client-side step-filter below thins for display only.
    // Per radio at 30 s/sample, so a bridge's combined window holds twice as many.
    const limit = selectedHours.value * 120 * Math.max(1, radioProfiles.value.length);
    const params: Record<string, string | number> = { hours: selectedHours.value, limit };
    if (radioScope.value !== ALL_RADIOS) params.radio_id = radioScope.value;

    const response = await streamingGet('/noise_floor_history', params, {
      idleTimeoutMs: 30_000,
      onPhaseChange: (phase) => {
        chartStatus.noiseFloor = phase === 'receiving' ? uiMessage('screens.Statistics.receiving_data') : uiMessage('screens.Statistics.connecting');
      },
    });

    if (generation !== noiseLoadGeneration) return;

    if (response.success && response.data) {
      const responseData = response.data as NoiseFloorApiResponse;
      const historyData = responseData.history || [];
      if (!Array.isArray(historyData) || historyData.length === 0) {
        // A radio with nothing in this window shows nothing. Keeping the last
        // answer would draw the other radio's samples under this radio's name.
        noiseFloorData.value = { chart_data: [] };
        generateSignalMetricsHistory();
      } else {
        // Thin to at most 1500 evenly distributed points for rendering, per radio.
        // Thinning the merged series instead drops whole radios: samples arrive
        // interleaved, so every Nth row of a two-radio history is the same radio
        // every time.
        const byRadio = new Map<string | null, NoiseFloorHistoryItem[]>();
        for (const item of historyData as NoiseFloorHistoryItem[]) {
          const key = item.radio_id ?? null;
          const rows = byRadio.get(key);
          if (rows) rows.push(item);
          else byRadio.set(key, [item]);
        }
        const budget = Math.max(1, Math.floor(1500 / byRadio.size));
        const display: NoiseFloorHistoryItem[] = [];
        for (const rows of byRadio.values()) {
          const step = rows.length > budget ? Math.ceil(rows.length / budget) : 1;
          display.push(...rows.filter((_, i) => i % step === 0));
        }
        display.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
        noiseFloorData.value = {
          chart_data: display.map((item: NoiseFloorHistoryItem) => ({
            timestamp: item.timestamp ?? Date.now() / 1000,
            noise_floor_dbm: mapNoiseFloorValue(item),
            radio_id: item.radio_id ?? null,
          })),
        };
        generateSignalMetricsHistory();
      }
    }
  } catch (err) {
    if (generation !== noiseLoadGeneration) return;
    noiseFloorData.value = { chart_data: [] };
    noiseFloorChartError.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.Statistics.failed_to_load');
  } finally {
    // A superseded load must not clear the spinner the newer one put up.
    if (generation === noiseLoadGeneration) {
      chartLoadingStates.value.noiseFloor = false;
      if (!noiseFloorChartError.value) {
        await nextTick();
        createOrUpdateSignalMetricsChart();
      }
    }
  }
};

const loadCrcErrorData = async () => {
  const generation = ++crcLoadGeneration;
  crcDataError.value = null;
  try {
    // Under All radios this returns every radio's batches, which the card and
    // sparkline sum: CRC errors add up across receivers, unlike a noise floor.
    const crcParams: Record<string, string | number> = { hours: selectedHours.value };
    if (radioScope.value !== ALL_RADIOS) crcParams.radio_id = radioScope.value;
    const response = await streamingGet('/crc_error_history', crcParams);

    if (generation !== crcLoadGeneration) return;

    if (response?.success && response.data) {
      const data = response.data as { history: Array<{ timestamp: number; count: number }> };
      crcErrorData.value = data.history || [];
    }
  } catch (err) {
    if (generation !== crcLoadGeneration) return;
    crcErrorData.value = [];
    crcDataError.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.Statistics.failed_to_load');
  } finally {
    if (generation === crcLoadGeneration) {
      chartLoadingStates.value.sparklineCrc = false;
    }
  }
};

const retryPacketSummary = () => {
  if (error.value) {
    void fetchAllData();
    return;
  }
  chartLoadingStates.value.sparklineMetrics = true;
  chartLoadingStates.value.packetRate = true;
  void loadMetricsData();
};

// Handle time period change
const onTimeRangeChange = () => {
  // Invalidate the old charts before waiting for this range's totals.
  metricsLoadGeneration++;
  noiseLoadGeneration++;
  crcLoadGeneration++;
  packetStatsData.value = null;
  routeStatsData.value = null;
  // Immediately show loading state for ALL charts
  chartLoadingStates.value = {
    packetRate: true,
    noiseFloor: true,
    routePie: true,
    sparklineMetrics: true,
    sparklineCrc: true,
  };
  // Destroy existing charts first to prevent memory leaks
  destroyAllCharts();
  // Reset error states
  packetRateChartError.value = null;
  routePieChartError.value = null;
  noiseFloorChartError.value = null;
  // Fetch new data
  fetchAllData();
};

const generateSignalMetricsHistory = () => {
  // Use only real noise floor data from SQLite
  signalMetricsHistory.value = [];

  if (noiseFloorData.value?.chart_data && noiseFloorData.value.chart_data.length > 0) {
    // Plot all data points
    const rawData = noiseFloorData.value.chart_data;

    signalMetricsHistory.value = rawData.map((item) => ({
      timestamp: item.timestamp * 1000, // Convert to milliseconds for Chart.js
      snr: null, // No SNR data
      rssi: null, // No RSSI data
      noiseFloor: item.noise_floor_dbm,
      radioId: item.radio_id ?? null,
    }));
  }
};


// Safely destroy all charts to prevent memory leaks
const destroyAllCharts = () => {
  try {
    if (packetRateChart.value) {
      packetRateChart.value.destroy();
      packetRateChart.value = null;
    }
    if (signalMetricsChart.value) {
      signalMetricsChart.value.destroy();
      signalMetricsChart.value = null;
    }
  } catch (e) {
    console.error('Error destroying charts:', e);
  }
};

const createOrUpdatePacketRateChart = () => {
  if (!packetRateCanvasRef.value) return;

  const ctx = packetRateCanvasRef.value.getContext('2d');
  if (!ctx) return;

  if (ratesPending.value) return;

  // Process metrics data
  let rxData: Array<{ x: number; y: number }> = [];
  let txData: Array<{ x: number; y: number }> = [];

  if (chartMetrics.value?.series) {
    const rxSeries = chartMetrics.value.series.find((s) => s.type === 'rx_count');
    const txSeries = chartMetrics.value.series.find((s) => s.type === 'tx_count');

    if (rxSeries?.data) {
      rxData = rxSeries.data.map(([timestamp, value]) => {
        let normalizedTimestamp = timestamp;
        if (timestamp > 1e15) {
          normalizedTimestamp = timestamp / 1000;
        } else if (timestamp > 1e12) {
          normalizedTimestamp = timestamp;
        } else if (timestamp > 1e9) {
          normalizedTimestamp = timestamp * 1000;
        } else {
          normalizedTimestamp = Date.now();
        }
        return { x: normalizedTimestamp, y: value > PACKET_RATE_GUARD ? 0 : value * 3600 };
      });
    }
    if (txSeries?.data) {
      txData = txSeries.data.map(([timestamp, value]) => {
        let normalizedTimestamp = timestamp;
        if (timestamp > 1e15) {
          normalizedTimestamp = timestamp / 1000;
        } else if (timestamp > 1e12) {
          normalizedTimestamp = timestamp;
        } else if (timestamp > 1e9) {
          normalizedTimestamp = timestamp * 1000;
        } else {
          normalizedTimestamp = Date.now();
        }
        return { x: normalizedTimestamp, y: value > PACKET_RATE_GUARD ? 0 : value * 3600 };
      });
    }
  }

  // Check if we have data
  if (rxData.length === 0 && txData.length === 0) {
    packetRateChartError.value =
      radioScope.value !== ALL_RADIOS && radioRatesError.value
        ? radioRatesError.value
        : uiMessage('screens.Statistics.no_data_available_for_the_selected_time_range');
    return;
  }

  packetRateChartError.value = null;

  // Always destroy and recreate the chart to prevent memory leaks
  if (packetRateChart.value) {
    packetRateChart.value.destroy();
    packetRateChart.value = null;
  }

  // ~72 whole-minute buckets for any range, on the same grid as the server's per-radio counts.
  const BUCKET_MS = rateBucketSeconds(selectedHours.value) * 1000;

  const aggregateToBuckets = (data: Array<{ x: number; y: number }>) => {
    if (data.length === 0) return [];

    const buckets = new Map<number, number[]>();

    data.forEach((point) => {
      const bucketKey = Math.floor(point.x / BUCKET_MS) * BUCKET_MS;
      if (!buckets.has(bucketKey)) {
        buckets.set(bucketKey, []);
      }
      buckets.get(bucketKey)!.push(point.y);
    });

    // Convert to array and calculate average for each bucket
    const aggregated = Array.from(buckets.entries())
      .map(([timestamp, values]) => ({
        x: timestamp,
        y: values.reduce((sum, v) => sum + v, 0) / values.length,
      }))
      .sort((a, b) => a.x - b.x);

    return aggregated;
  };

  // Apply Simple Moving Average (SMA) smoothing
  const applySMA = (data: Array<{ x: number; y: number }>, windowSize: number = 3) => {
    if (data.length < windowSize) return data;

    const smoothed: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < data.length; i++) {
      const start = Math.max(0, i - Math.floor(windowSize / 2));
      const end = Math.min(data.length, i + Math.ceil(windowSize / 2));
      const window = data.slice(start, end);
      const avg = window.reduce((sum, p) => sum + p.y, 0) / window.length;
      smoothed.push({ x: data[i].x, y: avg });
    }

    return smoothed;
  };

  // Aggregate by the selected display interval, then apply SMA.
  const processedRxData = applySMA(aggregateToBuckets(rxData));
  const processedTxData = applySMA(aggregateToBuckets(txData));

  // Calculate Y-axis bounds with 5% headroom
  const allYValues = [...processedRxData.map((d) => d.y), ...processedTxData.map((d) => d.y)];
  const dataMin = Math.min(...allYValues);
  const dataMax = Math.max(...allYValues);
  const range = dataMax - dataMin || dataMax * 0.1 || 0.001;
  const yMin = Math.max(0, dataMin - range * 0.05);
  const yMax = dataMax + range * 0.05;

  try {
    // Convert Vue reactive data to plain objects to avoid Chart.js recursion issues
    const plainRxData = JSON.parse(JSON.stringify(processedRxData));
    const plainTxData = JSON.parse(JSON.stringify(processedTxData));

    // Create chart instance and immediately convert to raw to prevent Vue reactivity
    const chartInstance = new ChartJS(ctx, {
      type: 'line',
      data: {
        datasets: [
          {
            label: t('screens.Statistics.tx_per_hour'),
            data: plainTxData,
            borderColor: CHART_COLORS.tx,
            backgroundColor: CHART_COLORS.tx,
            borderWidth: 2,
            fill: 'origin',
            tension: 0.4,
            pointRadius: 0,
            pointHoverRadius: 3,
            order: 1,
          },
          {
            label: t('screens.Statistics.rx_per_hour'),
            data: plainRxData,
            borderColor: CHART_COLORS.rx,
            backgroundColor: CHART_COLORS.rx,
            borderWidth: 2,
            fill: 'origin',
            tension: 0.4,
            pointRadius: 0,
            pointHoverRadius: 3,
            order: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: 0, // Disable animations for smoother updates
        },
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: {
            display: false,
          },
          title: {
            display: false,
          },
          tooltip: {
            enabled: true,
            backgroundColor: getThemeColors().tooltipBg,
            titleColor: getThemeColors().tooltipTitle,
            bodyColor: getThemeColors().tooltipBody,
            borderColor: getThemeColors().tooltipBorder,
            borderWidth: 1,
            padding: 12,
            displayColors: true,
            callbacks: {
              title: function (context) {
                const x = context[0]?.parsed?.x;
                if (x == null) return '';
                const date = new Date(x);
                return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
              },
              label: function (context) {
                const label = context.dataset?.label || '';
                const y = context.parsed?.y;
                if (y == null) return label;
                return `${label}: ${y.toFixed(1)}`;
              },
            },
          },
        },
        scales: {
          x: {
            type: 'time',
          adapters: { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } },
            time: getChartTimeConfig(selectedHours.value),
            // Set explicit time bounds to show full requested range
            min: Date.now() - selectedHours.value * 3600 * 1000,
            max: Date.now(),
            grid: {
              color: getThemeColors().gridColor,
            },
            ticks: {
              color: getThemeColors().tickColor,
              maxTicksLimit: 8,
              callback: formatChartTick,
            },
          },
          y: {
            beginAtZero: false,
            title: {
              display: true,
              text: t('screens.Statistics.packets_hour'),
              color: getThemeColors().tickColor,
            },
            grid: {
              color: getThemeColors().gridColor,
            },
            ticks: {
              color: getThemeColors().tickColor,
              callback: function (value) {
                return typeof value === 'number' ? value.toFixed(1) : value;
              },
            },
            min: yMin,
            max: yMax,
          },
        },
      },
    });

    // Store as raw (non-reactive) using markRaw to prevent Vue proxy recursion issues
    packetRateChart.value = markRaw(chartInstance);
  } catch (error) {
    console.error('Error creating packet rate chart:', error);
    packetRateChartError.value = uiMessage('screens.Statistics.failed_to_render_chart');
  }
};


/** Chart.js datasets from the noise floor series, plain-object copied for Vue. */
const buildNoiseDatasets = (
  series: Array<{ label: string; color: string; points: Array<{ x: number; y: number }> }>,
) =>
  series.map((dataset) => ({
    label: dataset.label,
    data: JSON.parse(JSON.stringify(dataset.points.map((point) => ({ x: point.x, y: point.y })))),
    borderWidth: 0,
    backgroundColor: dataset.color,
    pointRadius: 3,
    pointHoverRadius: 5,
    pointStyle: 'circle' as const,
  }));

/**
 * Noise floor series to draw: one per radio under All radios on a bridge, else
 * one. A noise floor cannot be summed or averaged across receivers on different
 * bands — the two numbers describe two channels — so they are drawn side by side.
 */
const noiseFloorDatasets = computed(() => {
  const points = signalMetricsHistory.value
    .filter((point) => point.noiseFloor !== null && point.noiseFloor !== undefined)
    .map((point) => ({ x: point.timestamp, y: point.noiseFloor as number, radioId: point.radioId }));

  if (!isMultiRadio.value || radioScope.value !== ALL_RADIOS) {
    return [{ label: t('screens.Statistics.noise_floor_dbm'), color: CHART_COLORS.noiseFloorFill, points }];
  }

  const order = radioProfiles.value.map((radio) => radio.radioId);
  const palette = [
    CHART_COLORS.noiseFloorFill,
    cssVar('--openhop-purple-light', '#a78bfa'),
    cssVar('--color-accent-cyan', '#06b6d4'),
    cssVar('--color-accent-green', '#10b981'),
  ];
  const groups = new Map<string | null, typeof points>();
  for (const id of order) groups.set(id, []);
  for (const point of points) {
    const key = point.radioId != null && groups.has(point.radioId) ? point.radioId : null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(point);
  }

  return [...groups.entries()]
    .filter(([, group]) => group.length > 0)
    .map(([radioId, group]) => ({
      // Samples stored before per-radio sampling belong to no radio in particular.
      label: radioId ?? t('screens.Statistics.no_radio'),
      // Coloured by the radio's place in the configured order, not by its place
      // in this list: a radio with no samples in the window would otherwise hand
      // its colour to the next one along.
      color: palette[(radioId === null ? order.length : order.indexOf(radioId)) % palette.length],
      points: group,
    }));
});

const createOrUpdateSignalMetricsChart = () => {
  if (!signalMetricsCanvasRef.value) return;

  const ctx = signalMetricsCanvasRef.value.getContext('2d');
  if (!ctx) return;

  const datasets = noiseFloorDatasets.value;
  const noiseData = datasets.flatMap((dataset) => dataset.points);

  // Calculate Y-axis bounds with 5% headroom
  const noiseYValues = noiseData.map((d) => d.y);
  const noiseMin = noiseYValues.length > 0 ? Math.min(...noiseYValues) : -120;
  const noiseMax = noiseYValues.length > 0 ? Math.max(...noiseYValues) : -110;
  const noiseRange = noiseMax - noiseMin || 1;
  const noiseYMin = noiseMin - noiseRange * 0.05;
  const noiseYMax = noiseMax + noiseRange * 0.05;

  // Update existing chart if it exists
  if (signalMetricsChart.value) {
    try {
      const chart = toRaw(signalMetricsChart.value);
      // Rebuilt rather than patched in place: switching radio scope changes how
      // many series there are, and a stale extra dataset would keep drawing.
      chart.data.datasets = buildNoiseDatasets(datasets);

      // Update X-axis bounds and time unit for the selected range
      if (chart.options?.scales?.x) {
        chart.options.scales.x.min = Date.now() - selectedHours.value * 3600 * 1000;
        chart.options.scales.x.max = Date.now();
        (chart.options.scales.x as any).time = getChartTimeConfig(selectedHours.value);
      }

      // Rescale Y: switching radio scope moves the noise floor by tens of dB on a
      // bridge, and a stale axis leaves the new series pinned to one edge.
      if (chart.options?.scales?.y) {
        chart.options.scales.y.min = noiseYMin;
        chart.options.scales.y.max = noiseYMax;
      }

      // Refresh theme-aware colours on existing chart
      if (chart.options?.scales?.y?.ticks) {
        (chart.options.scales.y.ticks as any).color = getThemeColors().tickColor;
      }
      if (chart.options?.plugins?.legend?.labels) {
        (chart.options.plugins.legend.labels as any).color = getThemeColors().legendColor;
      }

      chart.update();
      return;
    } catch {
      signalMetricsChart.value.destroy();
      signalMetricsChart.value = null;
    }
  }

  // Create new chart only if it doesn't exist
  const chartInstance = new ChartJS(ctx, {
    type: 'scatter',
    data: {
      datasets: buildNoiseDatasets(datasets),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 0, // Disable animations for smoother updates
      },
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: {
            color: getThemeColors().legendColor,
            usePointStyle: true,
            padding: 20,
          },
        },
        tooltip: {
          enabled: true,
          backgroundColor: getThemeColors().tooltipBg,
          titleColor: getThemeColors().tooltipTitle,
          bodyColor: getThemeColors().tooltipBody,
          borderColor: getThemeColors().tooltipBorder,
          borderWidth: 1,
          padding: 12,
          displayColors: true,
          callbacks: {
            title: function (context) {
              const x = context[0]?.parsed?.x;
              if (x == null) return '';
              const date = new Date(x);
              return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            },
            label: function (context) {
              const label = context.dataset?.label || '';
              const y = context.parsed?.y;
              if (y == null) return label;
              return t('screens.Statistics.value1_value2_dbm', { value1: label, value2: y.toFixed(1) });
            },
          },
        },
      },
      scales: {
        x: {
          type: 'time',
          adapters: { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } },
          time: getChartTimeConfig(selectedHours.value),
          // Set explicit time bounds to show full requested range
          min: Date.now() - selectedHours.value * 3600 * 1000,
          max: Date.now(),
          grid: {
            color: getThemeColors().gridColor,
          },
          ticks: {
            color: getThemeColors().tickColor,
            maxTicksLimit: 8,
            callback: formatChartTick,
          },
        },
        y: {
          type: 'linear',
          display: true,
          title: {
            display: true,
            text: t('screens.Statistics.noise_floor_dbm'),
            color: getThemeColors().titleColor,
          },
          grid: {
            color: CHART_COLORS.noiseFloorGrid,
          },
          ticks: {
            color: getThemeColors().tickColor,
            callback: function (value) {
              return typeof value === 'number' ? value.toFixed(1) : value;
            },
          },
          min: noiseYMin,
          max: noiseYMax,
        },
      },
    },
  });

  // Store as raw (non-reactive) using markRaw to prevent Vue proxy recursion issues
  signalMetricsChart.value = markRaw(chartInstance);
};


// Switching radios reuses the data already loaded; only the chart has to redraw.
// Relabel existing charts from cached data; locale changes must never fetch metrics.
watch(locale, () => {
  const packetChart = packetRateChart.value && toRaw(packetRateChart.value);
  if (packetChart) {
    packetChart.options.locale = locale.value;
    const timeAxis = packetChart.options.scales?.x;
    if (timeAxis && 'adapters' in timeAxis) timeAxis.adapters = { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } };
    packetChart.data.datasets.forEach((dataset, index) => { dataset.label = t(index === 0 ? 'screens.Statistics.tx_per_hour' : 'screens.Statistics.rx_per_hour'); });
    if (packetChart.options.scales?.y && 'title' in packetChart.options.scales.y && packetChart.options.scales.y.title) packetChart.options.scales.y.title.text = t('screens.Statistics.packets_hour');
    packetChart.update('none');
  }
  const noiseChart = signalMetricsChart.value && toRaw(signalMetricsChart.value);
  if (noiseChart) {
    noiseChart.options.locale = locale.value;
    const timeAxis = noiseChart.options.scales?.x;
    if (timeAxis && 'adapters' in timeAxis) timeAxis.adapters = { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } };
    noiseChart.data.datasets = buildNoiseDatasets(noiseFloorDatasets.value);
    if (noiseChart.options.scales?.y && 'title' in noiseChart.options.scales.y && noiseChart.options.scales.y.title) noiseChart.options.scales.y.title.text = t('screens.Statistics.noise_floor_dbm');
    noiseChart.update('none');
  }
});

watch(radioScope, async () => {
  // Noise floor and CRC are now sampled per radio, so a scope change is a new
  // request, not just a redraw of what is already loaded.
  chartLoadingStates.value.noiseFloor = true;
  chartLoadingStates.value.sparklineCrc = true;
  noiseFloorChartError.value = null;
  void loadNoiseFloorData();
  void loadCrcErrorData();

  await nextTick();
  createOrUpdatePacketRateChart();
});

// /stats can arrive after the first load; fetch per-radio counts once radios are known.
watch(isMultiRadio, (multi) => {
  if (multi && !radioRatesData.value) void loadMetricsData();
});

onMounted(async () => {
  // Use Vue's nextTick to ensure DOM and refs are fully ready
  await nextTick();

  // Start data fetching only after nextTick ensures refs are ready
  fetchAllData();

  // Add resize listener to redraw charts when window size changes
  window.addEventListener('resize', () => {
    setTimeout(() => {
      toRaw(packetRateChart.value)?.resize();
      toRaw(signalMetricsChart.value)?.resize();
    }, 100);
  });
});

onBeforeUnmount(() => {
  rangeGeneration++;
  metricsLoadGeneration++;
  noiseLoadGeneration++;
  crcLoadGeneration++;
  packetRateChart.value?.destroy();
  signalMetricsChart.value?.destroy();
  window.removeEventListener('resize', () => {});
});


</script>

<template>
  <div class="ui-page screen-mobile-page">
    <!-- Header with Time Range Dropdown -->
    <div class="ui-page-header">
      <h1 class="ui-page-title"> {{ t('screens.Statistics.statistics') }} </h1>

      <div class="flex flex-wrap items-center gap-3 sm:gap-4">
        <RadioScopeSelector v-model="radioScope" :radios="radioProfiles" />

        <MetricsStorageBadge />

        <!-- Time Range Selector -->
        <div class="flex flex-wrap items-center gap-2 sm:gap-3">
          <label class="text-content-secondary dark:text-content-muted text-ui-caption sm:text-ui-label"
            >{{ t('screens.Statistics.time_range') }}</label
          >
          <select
            v-model="selectedHours"
            @change="onTimeRangeChange"
            class="modal-select w-auto"
          >
            <option
              v-for="option in timeOptions"
              :key="option.value"
              :value="option.value"
              class="bg-surface text-content-primary"
            >
              {{ option.label }}
            </option>
          </select>
        </div>
      </div>
    </div>

    <!-- Top Stats Cards with Sparklines -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <!-- Total RX -->
      <SparklineChart
        :title="cardTitles.rx"
        :subtitle="cardTitles.rxSub"
        :value="topStats.totalRx"
        :color="CHART_COLORS.totalRx"
        :data="sparklineData.totalPackets"
        :loading="isLoading || chartLoadingStates.sparklineMetrics || ratesPending"
        :error="error || packetRateChartError"
        variant="classic"
        @retry="retryPacketSummary"
      />

      <!-- Total TX -->
      <SparklineChart
        :title="cardTitles.tx"
        :subtitle="cardTitles.txSub"
        :value="topStats.totalTx"
        :color="CHART_COLORS.totalTx"
        :data="sparklineData.transmittedPackets"
        :loading="isLoading || chartLoadingStates.sparklineMetrics || ratesPending"
        :error="error || packetRateChartError"
        variant="classic"
        @retry="retryPacketSummary"
      />

      <!-- CRC Errors -->
      <SparklineChart
        :title="cardTitles.crc"
        :subtitle="cardTitles.crcSub"
        :value="crcErrorData.reduce((sum, d) => sum + d.count, 0)"
        :color="CHART_COLORS.crcErrors"
        :data="sparklineData.crcErrors"
        :loading="chartLoadingStates.sparklineCrc"
        :error="crcDataError"
        variant="classic"
        @retry="() => { chartLoadingStates.sparklineCrc = true; crcDataError = null; void loadCrcErrorData(); }"
      />

    </div>

    <p
      v-if="radioScope !== ALL_RADIOS && (unattributedCounts.rx > 0 || unattributedCounts.tx > 0)"
      class="text-xs text-content-muted -mt-2"
      data-testid="unattributed-note"
    >
      {{ t('screens.Statistics.value1_receptions_and_value2_transmissions_in_this_window', { value1: unattributedCounts.rx, value2: unattributedCounts.tx, value3: radioScope }) }} </p>

    <!-- Performance Metrics Section -->
    <div class="glass-card rounded-[15px] ui-card-padding">
      <h3
        class="text-content-primary text-ui-section sm:text-ui-title font-semibold mb-3 sm:mb-4"
      > {{ t('screens.Statistics.performance_metrics') }} </h3>

      <!-- Packet Rate Chart -->
      <div>
        <p
          class="text-content-secondary dark:text-content-muted text-ui-caption sm:text-ui-label uppercase tracking-wide mb-2"
        > {{ t('screens.Statistics.packet_rate_rx_tx_per_hour') }}<template v-if="radioScope !== ALL_RADIOS"> · {{ radioScope }}</template>
        </p>
        <div class="flex flex-wrap items-center gap-3 sm:gap-6 mb-3 sm:mb-4">
          <div class="flex flex-wrap items-center gap-2">
            <div class="w-3 h-3 rounded-full" :style="{ backgroundColor: CHART_COLORS.rx }"></div>
            <span class="text-content-secondary dark:text-content-muted text-ui-label">RX/hr</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="w-3 h-3 rounded-full" :style="{ backgroundColor: CHART_COLORS.tx }"></div>
            <span class="text-content-secondary dark:text-content-muted text-ui-label">TX/hr</span>
          </div>
        </div>
        <ChartCard
          class="h-40 sm:h-48 rounded-lg p-2 sm:p-4"
          :is-loading="chartLoadingStates.packetRate || ratesPending"
          :error="packetRateChartError"
          :status="resolveUiMessage(t, chartStatus.packetRate!)"
          @retry="() => { chartLoadingStates.packetRate = true; packetRateChartError = null; void loadMetricsData(); }"
        >
          <canvas ref="packetRateCanvasRef" class="w-full h-full relative z-10"></canvas>
        </ChartCard>
      </div>
    </div>

    <!-- Signal Metrics Section -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
      <!-- Noise Floor Over Time -->
      <div class="glass-card rounded-[15px] flex flex-col ui-card-padding">
        <h3
          class="text-content-primary text-ui-section sm:text-ui-title font-semibold mb-3 sm:mb-4"
        > {{ t('screens.Statistics.noise_floor_over_time') }} </h3>
        <p
          v-if="isMultiRadio"
          class="text-xs text-content-muted -mt-2 mb-3"
          data-testid="noise-floor-radio-note"
        >
          {{
            radioScope === ALL_RADIOS
              ? t('screens.Statistics.one_line_per_radio_noise_floors_are_not')
              : t('screens.Statistics.measured_on_value1', { value1: radioScope })
          }}
        </p>
        <ChartCard
          class="flex-1 min-h-[12rem] sm:min-h-[16rem] rounded-lg"
          :is-loading="chartLoadingStates.noiseFloor"
          :error="noiseFloorChartError"
          :status="resolveUiMessage(t, chartStatus.noiseFloor!)"
          @retry="() => { chartLoadingStates.noiseFloor = true; noiseFloorChartError = null; void loadNoiseFloorData(); }"
        >
          <canvas ref="signalMetricsCanvasRef" class="absolute inset-0 w-full h-full"></canvas>
        </ChartCard>
      </div>

      <!-- Route Distribution -->
      <div class="glass-card rounded-[15px] flex flex-col ui-card-padding">
        <h3
          class="text-content-primary text-ui-section sm:text-ui-title font-semibold mb-3 sm:mb-4"
        > {{ t('screens.Statistics.route_distribution') }} </h3>
        <p v-if="radioScope !== ALL_RADIOS" class="text-xs text-content-muted -mt-2 mb-3"> {{ t('screens.Statistics.receptions_on_value1', { value1: radioScope }) }} </p>
        <ChartCard
          class="flex-1 flex flex-col justify-evenly min-h-[8rem]"
          :is-loading="chartLoadingStates.routePie"
          :error="routePieChartError"
          :status="resolveUiMessage(t, chartStatus.routePie!)"
          @retry="() => { chartLoadingStates.routePie = true; routePieChartError = null; void loadRouteStatsData(); }"
        >
          <template v-if="displayedRouteTotals">
            <div
              v-for="(count, route, index) in displayedRouteTotals"
              :key="route"
              class="flex flex-wrap items-center gap-3"
            >
              <div
                class="w-28 sm:w-32 text-sm text-content-primary truncate"
              >
                {{ route }}
              </div>
              <div class="flex-1 h-12 bg-background-mute dark:bg-stroke/opacity-subtle rounded overflow-hidden">
                <div
                  class="h-full rounded transition-all duration-300"
                  :style="{
                    width: `${(count / Math.max(...Object.values(displayedRouteTotals))) * 100}%`,
                    backgroundColor: CHART_COLORS.routes[index % CHART_COLORS.routes.length],
                  }"
                ></div>
              </div>
              <div
                class="w-20 text-sm text-content-secondary dark:text-content-muted text-right tabular-nums"
              >
                {{ count.toLocaleString(locale) }}
              </div>
            </div>
          </template>
        </ChartCard>
      </div>
    </div>

  </div>
</template>

<style scoped>
.screen-mobile-page { min-width: 0; max-width: 100%; }
.screen-mobile-dialog { overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 639px) {
  .screen-mobile-page :is(button, select, input:not([type='checkbox']):not([type='radio']), textarea),
  .screen-mobile-dialog :is(button, select, input:not([type='checkbox']):not([type='radio'])) { min-height: 44px; }
  .screen-mobile-page :is(input, select, textarea) { min-width: 0; max-width: 100%; }
  .screen-mobile-page .overflow-x-auto { max-height: 68dvh; overflow: auto; overscroll-behavior: contain; }
  .screen-mobile-page label:has(input[type='checkbox']) { min-height: 44px; }
  .screen-mobile-dialog { max-width: 100%; }
}

</style>
