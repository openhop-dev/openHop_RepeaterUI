<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Eye, Focus, Pause, Play, RadioTower, RefreshCw, ChevronDown } from '@lucide/vue';
import ApiService from '@/utils/api';
import { useRadioScope } from '@/composables/useRadioProfiles';
import { useManagedPolling } from '@/composables/useManagedPolling';
import RadioScopeSelector from '@/components/ui/RadioScopeSelector.vue';
import PathExplorerGraph from '@/components/neighbors/PathExplorerGraph.vue';
import { graphPaths, observerId, observerRadio } from '@/utils/pathExplorer';
import type { PathReport, StoredPath } from '@/types/pathExplorer';
import type { RecentPacket } from '@/types/api';

defineOptions({ name: 'PathExplorerView' });
const PacketDetailsModal = defineAsyncComponent(
  () => import('@/components/modals/PacketDetailsModal.vue'),
);
const { t, locale } = useI18n();
const { profiles, scope } = useRadioScope();
const hours = ref(1);
const limit = ref(4);
const report = ref<PathReport | null>(null);
const loading = ref(false);
const error = ref<'' | 'loadError' | 'packetUnavailable'>('');
const selected = ref<string | null>(null);
const selectedPath = ref<string | null>(null);
const pathRows = ref(4);
const focused = ref(false);
const playing = ref(false);
const position = ref(60);
const anchor = ref(0);
const overview = ref<PathReport['timeline']>([]);
const narrow = ref(false);
const detailPacket = ref<RecentPacket | null>(null);
const packetLoading = ref(false);
let request: AbortController | null = null;
let requestId = 0;
let replayTimer: ReturnType<typeof setTimeout> | undefined;
let scrubTimer: ReturnType<typeof setTimeout> | undefined;
let media: MediaQueryList | undefined;
const num = (n: number | null | undefined) =>
  n == null ? '—' : new Intl.NumberFormat(locale.value).format(n);
const timestamp = (n: number | null | undefined) =>
  n == null ? '—' : new Date(n * 1000).toLocaleString(locale.value === 'de' ? 'de-DE' : 'en-GB');
const time = (n: number) =>
  new Date(n * 1000).toLocaleTimeString(locale.value === 'de' ? 'de-DE' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
const nodes = computed(() => new Map(report.value?.nodes.map((n) => [n.id, n]) || []));
const currentNode = computed(() => nodes.value.get(selected.value || '') || null);
const localSelection = computed(() => selected.value?.startsWith('observer:') ?? false);
const selectedName = computed(() =>
  localSelection.value
    ? t('pathExplorer.yourRepeater')
    : currentNode.value?.name || currentNode.value?.hash || t('pathExplorer.selectRelay'),
);
const selectedRoutes = computed(
  () =>
    report.value?.paths.filter(
      (p) => p.hops.includes(selected.value || '') || observerId(p) === selected.value,
    ) || [],
);
const visiblePaths = computed(() =>
  report.value ? graphPaths(report.value, limit.value, selectedPath.value) : [],
);
const graphNodeIds = computed(
  () => new Set(visiblePaths.value.flatMap((p) => [...p.hops.slice(-4), observerId(p)])),
);
const selectionStats = computed(() => (localSelection.value ? null : currentNode.value));
const finalHopEdges = computed(
  () =>
    report.value?.edges.filter(
      (e) =>
        e.kind === 'last_hop' &&
        (localSelection.value ? e.target === selected.value : e.source === selected.value),
    ) || [],
);
const selectedSamples = computed(() => {
  const paths = selectedPath.value
    ? selectedRoutes.value.filter((p) => p.id === selectedPath.value)
    : selectedRoutes.value;
  const samples = new Map(
    paths.flatMap((p) => p.samples.map((sample) => [sample.id, sample] as const)),
  );
  return [...samples.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, 5);
});
const maxBar = computed(() => Math.max(1, ...overview.value.map((b) => b.observations)));
const excludedCount = computed(() =>
  Object.values(report.value?.coverage.excluded || {}).reduce((a, b) => a + b, 0),
);
const snapshot = computed(
  () => anchor.value - hours.value * 3600 + hours.value * 60 * position.value,
);
function stopReplay() {
  playing.value = false;
  clearTimeout(replayTimer);
}
async function loadReport(fresh = false) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const id = ++requestId;
  loading.value = true;
  error.value = '';
  try {
    const params: Record<string, unknown> = { hours: hours.value, radio_id: scope.value };
    if (!fresh && anchor.value && (position.value < 60 || playing.value)) {
      params.start_timestamp = anchor.value - hours.value * 3600;
      params.end_timestamp = Math.max(Number(params.start_timestamp) + 1, snapshot.value);
    }
    const response = await ApiService.get<PathReport>('path_explorer', params, {
      signal: controller.signal,
    });
    if (controller.signal.aborted || id !== requestId) return;
    if (!response.success || !response.data) throw new Error(response.error || '');
    report.value = response.data;
    if (fresh || (position.value === 60 && !playing.value)) {
      anchor.value = response.data.end_timestamp;
      overview.value = response.data.timeline;
    }
    if (
      !selected.value ||
      (!response.data.nodes.some((n) => n.id === selected.value) &&
        !response.data.edges.some((e) => e.target === selected.value))
    ) {
      selected.value =
        response.data.edges
          .filter((e) => e.kind === 'last_hop')
          .sort((a, b) => b.observations - a.observations)[0]?.source ||
        response.data.nodes[0]?.id ||
        null;
    }
    if (selectedPath.value && !response.data.paths.some((p) => p.id === selectedPath.value))
      selectedPath.value = null;
  } catch {
    if (!controller.signal.aborted && id === requestId) {
      error.value = 'loadError';
      stopReplay();
    }
  } finally {
    if (id === requestId) loading.value = false;
  }
}
function selectNode(id: string) {
  selected.value = id;
  selectedPath.value = null;
  pathRows.value = 4;
}
function selectRoute(path: StoredPath) {
  selectedPath.value = selectedPath.value === path.id ? null : path.id;
  focused.value = Boolean(selectedPath.value);
}
function latest() {
  stopReplay();
  clearTimeout(scrubTimer);
  position.value = 60;
  void loadReport(true);
}
function scrub() {
  stopReplay();
  clearTimeout(scrubTimer);
  scrubTimer = setTimeout(() => {
    void loadReport();
  }, 350);
}
async function replayStep() {
  if (!playing.value) return;
  await loadReport();
  if (!playing.value) return;
  if (position.value >= 60) {
    stopReplay();
    return;
  }
  replayTimer = setTimeout(() => {
    position.value = Math.min(60, position.value + 10);
    void replayStep();
  }, 2500);
}
function toggleReplay() {
  clearTimeout(scrubTimer);
  if (playing.value) {
    stopReplay();
    return;
  }
  playing.value = true;
  position.value = 0;
  void replayStep();
}
async function showPacket(id: number) {
  if (packetLoading.value) return;
  packetLoading.value = true;
  try {
    const response = await ApiService.get<RecentPacket>('packet_by_id', { packet_id: id });
    if (!response.success || !response.data) throw new Error();
    const value = response.data;
    for (const key of ['original_path', 'forwarded_path'] as const) {
      const raw: unknown = value[key];
      if (typeof raw === 'string') {
        try {
          const decoded: unknown = JSON.parse(raw);
          value[key] =
            Array.isArray(decoded) && decoded.every((h) => typeof h === 'string')
              ? decoded
              : undefined;
        } catch {
          value[key] = undefined;
        }
      }
    }
    detailPacket.value = value;
  } catch {
    error.value = 'packetUnavailable';
  } finally {
    packetLoading.value = false;
  }
}
const polling = useManagedPolling(() => loadReport(true), {
  intervalMs: 60000,
  immediate: false,
  enabled: () => position.value === 60 && !playing.value,
});
watch([hours, scope], () => {
  selected.value = null;
  selectedPath.value = null;
  report.value = null;
  overview.value = [];
  latest();
});
function onMediaChange() {
  narrow.value = media?.matches ?? false;
}
onMounted(() => {
  media = window.matchMedia('(max-width:1023px)');
  onMediaChange();
  media.addEventListener('change', onMediaChange);
  void loadReport(true);
  void polling.start();
});
onBeforeUnmount(() => {
  request?.abort();
  requestId++;
  stopReplay();
  clearTimeout(scrubTimer);
  media?.removeEventListener('change', onMediaChange);
});
</script>

<template>
  <div class="ui-page path-explorer">
    <div class="ui-page-header">
      <div>
        <h1 class="ui-page-title">{{ t('pathExplorer.title') }}</h1>
        <p class="ui-page-description">{{ t('pathExplorer.description') }}</p>
      </div>
      <span class="path-readonly"><Eye :size="13" />{{ t('pathExplorer.storedOnly') }}</span>
    </div>
    <div class="path-toolbar">
      <div class="path-toolbar-left">
        <div class="path-ranges" :aria-label="t('pathExplorer.timeRange')">
          <button
            v-for="value in [1, 6, 24]"
            :key="value"
            type="button"
            :aria-pressed="hours === value"
            @click="hours = value"
          >
            {{ value }}h
          </button>
        </div>
        <RadioScopeSelector v-model="scope" :radios="profiles" /><label class="path-count"
          >{{ t('pathExplorer.graphPaths')
          }}<select v-model.number="limit" class="cfg-select">
            <option v-for="n in [4, 8, 16, 24]" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
      </div>
      <div class="path-toolbar-actions">
        <button
          type="button"
          class="cfg-btn-secondary"
          :disabled="!report || !overview.some((b) => b.observations)"
          :aria-pressed="playing"
          @click="toggleReplay"
        >
          <Pause v-if="playing" :size="14" /><Play v-else :size="14" />{{
            t(playing ? 'pathExplorer.pause' : 'pathExplorer.replay')
          }}</button
        ><button type="button" class="cfg-btn-secondary" :disabled="loading" @click="latest">
          <RefreshCw :size="14" :class="{ 'animate-spin': loading }" />{{
            t('pathExplorer.latest')
          }}
        </button>
      </div>
    </div>
    <p v-if="error" class="path-notice path-error" role="alert">{{ t(`pathExplorer.${error}`) }}</p>
    <p v-if="report?.coverage.limited" class="path-notice" role="status">
      {{
        t('pathExplorer.limited', {
          count: num(report.coverage.scanned_rows),
          since: timestamp(report.coverage.oldest_scanned_timestamp),
        })
      }}
    </p>
    <p v-if="report?.summary.unidentified_observations" class="path-notice" role="status">
      {{ t('pathExplorer.missingHashes') }}
    </p>
    <div v-if="!report" class="glass-card ui-card-padding text-content-secondary" role="status">
      {{ t(loading ? 'common.loading' : 'pathExplorer.noReport') }}
    </div>
    <template v-if="report">
      <section class="glass-card path-report" :aria-busy="loading">
        <div class="path-report-heading">
          <div>
            <h2>{{ t('pathExplorer.observedFloodPaths') }}</h2>
            <p>
              {{
                t('pathExplorer.window', {
                  start: timestamp(report.start_timestamp),
                  end: timestamp(report.end_timestamp),
                })
              }}
            </p>
          </div>
          <div class="path-total">
            <strong>{{ num(report.summary.unique_packets) }}</strong
            ><span>{{ t('pathExplorer.uniquePackets') }}</span>
          </div>
        </div>
        <div v-if="!report.paths.length" class="path-empty">
          <RadioTower :size="32" />
          <h3>{{ t('pathExplorer.emptyTitle') }}</h3>
          <p>{{ t('pathExplorer.emptyHelp') }}</p>
          <p>{{ t('pathExplorer.excluded', { count: num(excludedCount) }) }}</p>
        </div>
        <div v-else class="path-workspace" :class="{ 'is-updating': loading }">
          <div class="path-graph-area">
            <PathExplorerGraph
              :report="report"
              :paths="visiblePaths"
              :selected="selected"
              :focus="focused"
              :animate="playing"
              @select="selectNode"
            />
            <div class="path-legend">
              <span><i class="last-hop" />{{ t('pathExplorer.lastHop') }}</span
              ><span><i class="sequence" />{{ t('pathExplorer.recordedSequence') }}</span
              ><span>{{ t('pathExplorer.widthMeaning') }}</span>
            </div>
          </div>
          <aside class="path-inspector" :aria-label="t('pathExplorer.selectedRelay')">
            <div class="path-sheet-grip" />
            <div class="path-inspector-label">{{ t('pathExplorer.selectedRelay') }}</div>
            <h3>{{ selectedName }}</h3>
            <p v-if="currentNode" class="path-identity">
              {{ currentNode.hash }} · {{ currentNode.hash_bytes }}
              {{ t('pathExplorer.hashBytes') }} · {{ t(`pathExplorer.${currentNode.resolution}`) }}
            </p>
            <p v-else-if="localSelection" class="path-identity">
              {{ observerRadio(selected || '') ?? t('pathExplorer.unattributed') }}
            </p>
            <div v-if="selectionStats" class="path-selection-stats" aria-live="polite">
              <div>
                <strong>{{ num(selectionStats.unique_packets) }}</strong
                ><span>{{ t('pathExplorer.uniquePackets') }}</span>
              </div>
              <div>
                <strong>{{ num(selectionStats.repeated_observations) }}</strong
                ><span>{{ t('pathExplorer.repeatObservations') }}</span>
              </div>
            </div>
            <details class="path-details" :open="!narrow">
              <summary>{{ t('pathExplorer.pathsAndEvidence') }}<ChevronDown :size="14" /></summary>
              <p v-if="currentNode" class="path-small">
                {{ t('pathExplorer.lastSeen') }}: {{ timestamp(currentNode.last_seen) }}
              </p>
              <div v-if="currentNode?.candidates.length" class="path-candidates">
                <p class="path-small">{{ t('pathExplorer.currentAdvertMatches') }}</p>
                <div v-for="candidate in currentNode.candidates" :key="candidate.public_key">
                  <b>{{ candidate.name || t('pathExplorer.unnamedRepeater') }}</b
                  ><code>{{ candidate.public_key }}</code>
                </div>
                <p
                  v-if="currentNode.candidate_count > currentNode.candidates.length"
                  class="path-small"
                >
                  {{
                    t('pathExplorer.moreCandidates', {
                      count: currentNode.candidate_count - currentNode.candidates.length,
                    })
                  }}
                </p>
              </div>
              <p
                v-if="
                  currentNode?.resolution !== 'matched' || report.coverage.identity_catalog_limited
                "
                class="path-small"
              >
                {{ t('pathExplorer.hashWarning') }}
              </p>
              <div class="path-route-list">
                <button
                  v-for="path in selectedRoutes.slice(0, pathRows)"
                  :key="path.id"
                  type="button"
                  :aria-pressed="selectedPath === path.id"
                  class="path-route"
                  @click="selectRoute(path)"
                >
                  <span class="path-chain"
                    ><span v-for="(hop, i) in path.hops" :key="i"
                      >{{ nodes.get(hop)?.hash || hop }}<b aria-hidden="true"> → </b></span
                    ><span>{{ t('pathExplorer.you') }}</span></span
                  ><span class="path-route-meta"
                    >{{ path.radio_id || t('pathExplorer.unattributed') }} ·
                    {{ num(path.observations) }} {{ t('pathExplorer.observations') }}</span
                  >
                </button>
              </div>
              <button
                v-if="selectedRoutes.length > pathRows"
                type="button"
                class="path-more"
                @click="pathRows += 4"
              >
                {{ t('pathExplorer.morePaths', { count: selectedRoutes.length - pathRows }) }}
              </button>
              <p v-if="!selectedRoutes.length" class="path-small">
                {{ t('pathExplorer.noDisplayedPaths') }}
              </p>
              <div
                v-for="edge in finalHopEdges"
                :key="`${edge.source}-${edge.target}`"
                class="path-rf"
              >
                <p>
                  {{
                    t('pathExplorer.receivedOn', {
                      radio: observerRadio(edge.target) ?? t('pathExplorer.unattributed'),
                    })
                  }}
                </p>
                <div>
                  <span
                    ><strong
                      >{{ edge.rssi_mean == null ? '—' : edge.rssi_mean.toFixed(1) }} dBm</strong
                    ><small>{{ t('pathExplorer.meanRssi') }}</small></span
                  ><span
                    ><strong>{{ edge.snr_mean == null ? '—' : edge.snr_mean.toFixed(1) }} dB</strong
                    ><small>{{ t('pathExplorer.meanSnr') }}</small></span
                  >
                </div>
              </div>
              <p class="path-small">
                {{
                  t(
                    finalHopEdges.length
                      ? 'pathExplorer.finalHopOnly'
                      : 'pathExplorer.noRemoteSignal',
                  )
                }}
              </p>
              <div v-if="selectedSamples.length" class="path-samples">
                <h4>{{ t('pathExplorer.packetEvidence') }}</h4>
                <button
                  v-for="sample in selectedSamples"
                  :key="sample.id"
                  type="button"
                  :disabled="packetLoading"
                  @click="showPacket(sample.id)"
                >
                  <span>#{{ sample.id }} · {{ time(sample.timestamp) }}</span
                  ><small
                    >{{ t('pathExplorer.packetType', { type: sample.type })
                    }}<span v-if="sample.is_duplicate">
                      · {{ t('pathExplorer.duplicate') }}</span
                    ></small
                  >
                </button>
              </div>
            </details>
            <button
              type="button"
              class="path-focus"
              :aria-pressed="focused"
              @click="
                focused = !focused;
                selectedPath = null;
              "
            >
              <Focus :size="14" />{{ t(focused ? 'pathExplorer.showAll' : 'pathExplorer.focus') }}
            </button>
          </aside>
        </div>
      </section>
      <section
        class="glass-card ui-card-padding path-history"
        :aria-label="t('pathExplorer.history')"
      >
        <div class="path-history-heading">
          <h2>{{ t('pathExplorer.history') }}</h2>
          <span>{{
            t(playing ? 'pathExplorer.replayingAt' : 'pathExplorer.snapshotAt', {
              time: time(snapshot),
            })
          }}</span>
        </div>
        <div class="path-history-bars" aria-hidden="true">
          <i
            v-for="(bucket, i) in overview"
            :key="bucket.timestamp"
            :class="{ past: i < position }"
            :style="{ height: `${Math.max(2, (bucket.observations / maxBar) * 100)}%` }"
          />
        </div>
        <input
          v-model.number="position"
          type="range"
          min="0"
          max="60"
          :aria-label="t('pathExplorer.snapshotControl')"
          @input="stopReplay"
          @change="scrub"
        />
        <div class="path-history-times">
          <span>{{ time(anchor - hours * 3600) }}</span
          ><span>{{ time(anchor - hours * 1800) }}</span
          ><span>{{ time(anchor) }}</span>
        </div>
        <p class="path-small">{{ t('pathExplorer.replayHelp') }}</p>
      </section>
      <div class="path-report-footer">
        <p><Eye :size="13" />{{ t('pathExplorer.evidenceWarning') }}</p>
        <p>
          {{
            t('pathExplorer.displayScope', {
              shown: visiblePaths.length,
              total: num(report.summary.path_count),
              nodes: graphNodeIds.size,
            })
          }}
        </p>
        <p>
          {{
            t('pathExplorer.windowTotals', {
              observations: num(report.summary.observations),
              repeats: num(report.summary.repeated_observations),
            })
          }}
        </p>
      </div>
    </template>
    <PacketDetailsModal
      v-if="detailPacket"
      :is-open="Boolean(detailPacket)"
      :packet="detailPacket"
      @close="detailPacket = null"
    />
  </div>
</template>

<style scoped>
.path-explorer {
  min-width: 0;
}
.path-readonly {
  display: flex;
  gap: 6px;
  align-items: center;
  align-self: flex-start;
  color: var(--color-text-muted);
  font-size: 11px;
  border: 1px solid var(--color-border-subtle);
  padding: 5px 8px;
  border-radius: 6px;
}
.path-toolbar,
.path-toolbar-left,
.path-toolbar-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.path-toolbar {
  justify-content: space-between;
}
.path-toolbar-actions button {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
}
.path-ranges {
  display: flex;
  padding: 3px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface-elevated);
  border-radius: 8px;
}
.path-ranges button {
  min-height: 38px;
  min-width: 42px;
  border-radius: 5px;
  font-size: 12px;
  padding: 6px 10px;
}
.path-ranges button[aria-pressed='true'] {
  background: var(--color-primary-bg);
  color: var(--color-accent-cyan);
}
.path-count {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 11px;
  color: var(--color-text-secondary);
}
.path-count select {
  width: auto;
  min-height: 44px;
  font-size: 16px;
}
.path-notice {
  padding: 12px 15px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--color-accent-amber) 35%, var(--color-border-subtle));
  color: var(--color-text-primary);
  font-size: 12px;
  background: color-mix(in srgb, var(--color-accent-amber) 6%, var(--color-surface-elevated));
}
.path-error {
  border-color: var(--color-accent-red);
}
.path-report {
  overflow: clip;
}
.path-report-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--color-border-subtle);
}
.path-report h2,
.path-history h2 {
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
}
.path-report-heading p {
  font-size: 11px;
  color: var(--color-text-muted);
  margin-top: 5px;
}
.path-total {
  text-align: right;
  white-space: nowrap;
}
.path-total strong {
  display: block;
  font-size: 22px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.path-total span {
  font-size: 10px;
  color: var(--color-text-muted);
}
.path-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 250px;
  align-items: start;
}
.path-workspace.is-updating {
  opacity: 0.65;
}
.path-graph-area {
  min-width: 0;
}
.path-legend {
  border-top: 1px solid var(--color-border-subtle);
  padding: 12px 16px;
  display: flex;
  gap: 13px;
  flex-wrap: wrap;
  font-size: 10px;
  color: var(--color-text-muted);
}
.path-legend span {
  display: flex;
  align-items: center;
  gap: 5px;
}
.path-legend i {
  display: inline-block;
  width: 17px;
  border-top: 2px solid var(--color-accent-cyan);
}
.path-legend i.sequence {
  border-top: 2px dashed var(--color-accent-purple);
}
.path-inspector {
  padding: 18px 16px;
  border-left: 1px solid var(--color-border-subtle);
  background: var(--color-surface-elevated);
  width: 100%;
  min-width: 0;
  align-self: stretch;
}
.path-inspector-label {
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text-muted);
  margin-bottom: 10px;
}
.path-inspector h3 {
  font-family: inherit;
  font-weight: 600;
  font-size: 18px;
  overflow-wrap: anywhere;
}
.path-identity {
  font-size: 11px;
  color: var(--color-text-muted);
  margin-top: 5px;
  overflow-wrap: anywhere;
}
.path-selection-stats {
  display: flex;
  gap: 22px;
  padding: 17px 0;
  border-bottom: 1px solid var(--color-border-subtle);
  margin-bottom: 12px;
}
.path-selection-stats strong {
  font-size: 24px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  display: block;
  line-height: 1.2;
}
.path-selection-stats span {
  font-size: 10px;
  color: var(--color-text-muted);
  display: block;
  margin-top: 5px;
}
.path-details > summary {
  display: none;
}
.path-small {
  font-size: 11px;
  line-height: 1.6;
  color: var(--color-text-muted);
  margin: 10px 0;
}
.path-route-list {
  display: grid;
  gap: 7px;
  margin-top: 12px;
}
.path-route {
  min-width: 0;
  min-height: 44px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 7px;
  padding: 9px;
  background: var(--color-surface);
  text-align: left;
}
.path-route[aria-pressed='true'] {
  border-color: var(--color-accent-purple);
}
.path-chain {
  display: block;
  overflow-wrap: anywhere;
  font-size: 11px;
  font-family: ui-monospace, monospace;
  line-height: 1.8;
}
.path-chain b {
  font-weight: 400;
  color: var(--color-accent-purple);
}
.path-route-meta {
  display: block;
  font-size: 10px;
  color: var(--color-text-muted);
  margin-top: 4px;
}
.path-candidates {
  padding: 3px 0 8px;
  border-bottom: 1px solid var(--color-border-subtle);
}
.path-candidates > div {
  margin: 7px 0;
  font-size: 11px;
}
.path-candidates code {
  display: block;
  font-size: 9px;
  overflow-wrap: anywhere;
  color: var(--color-text-muted);
  margin-top: 3px;
}
.path-rf {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border-subtle);
}
.path-rf > p {
  font-size: 10px;
  color: var(--color-text-muted);
}
.path-rf > div {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin-top: 7px;
}
.path-rf strong {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.path-rf small {
  display: block;
  font-size: 10px;
  color: var(--color-text-muted);
  margin-top: 4px;
}
.path-focus {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  margin-top: 12px;
  border: 1px solid color-mix(in srgb, var(--color-accent-cyan) 35%, var(--color-border-subtle));
  border-radius: 7px;
  font-size: 12px;
  color: var(--color-accent-cyan);
  background: color-mix(in srgb, var(--color-accent-cyan) 6%, var(--color-surface));
}
.path-more {
  min-height: 44px;
  font-size: 11px;
  color: var(--color-accent-cyan);
  width: 100%;
  text-align: left;
}
.path-samples {
  margin-top: 16px;
}
.path-samples h4 {
  font-family: inherit;
  font-size: 12px;
  margin-bottom: 8px;
}
.path-samples button {
  display: block;
  text-align: left;
  min-height: 44px;
  width: 100%;
  font-size: 11px;
  padding: 7px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}
.path-samples small {
  display: block;
  color: var(--color-text-muted);
  margin-top: 3px;
}
.path-history-heading {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
}
.path-history-heading > span {
  font-size: 11px;
  color: var(--color-text-muted);
}
.path-history-bars {
  display: flex;
  align-items: end;
  gap: 3px;
  height: 40px;
  margin-top: 16px;
}
.path-history-bars i {
  flex: 1;
  min-width: 1px;
  border-radius: 2px 2px 0 0;
  background: color-mix(in srgb, var(--color-primary) 25%, var(--color-surface));
}
.path-history-bars i.past {
  background: var(--color-primary);
  opacity: 0.8;
}
.path-history input {
  display: block;
  width: 100%;
  height: 30px;
  accent-color: var(--color-accent-cyan);
  margin: 0;
}
.path-history-times {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--color-text-muted);
}
.path-report-footer {
  font-size: 11px;
  color: var(--color-text-muted);
  display: flex;
  justify-content: space-between;
  gap: 8px 20px;
  flex-wrap: wrap;
  line-height: 1.7;
}
.path-report-footer p:first-child {
  display: flex;
  align-items: center;
  gap: 6px;
}
.path-empty {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 12px;
  padding: 48px 20px;
  color: var(--color-text-muted);
}
.path-empty h3 {
  font-family: inherit;
  font-size: 17px;
  color: var(--color-text-primary);
}
.path-empty p {
  font-size: 12px;
  max-width: 540px;
}
@media (max-width: 1023px) {
  .path-workspace {
    display: flex;
    flex-direction: column;
  }
  .path-graph-area {
    width: 100%;
  }
  .path-inspector {
    border-left: 0;
    border-top: 1px solid var(--color-border-subtle);
    border-radius: 14px 14px 0 0;
    padding: 9px 15px 14px;
  }
  .path-sheet-grip {
    width: 30px;
    height: 3px;
    background: var(--color-text-muted);
    border-radius: 3px;
    opacity: 0.5;
    margin: 0 auto 10px;
  }
  .path-inspector-label {
    display: none;
  }
  .path-details > summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    list-style: none;
    font-size: 12px;
    color: var(--color-text-secondary);
  }
  .path-details > summary::-webkit-details-marker {
    display: none;
  }
  .path-details[open] > summary svg {
    transform: rotate(180deg);
  }
  .path-selection-stats {
    padding: 12px 0;
    margin-bottom: 3px;
  }
  .path-ranges button {
    min-height: 44px;
  }
  .path-report-heading {
    padding: 14px;
  }
  .path-report-heading p {
    font-size: 10px;
  }
  .path-total strong {
    font-size: 20px;
  }
  .path-count {
    font-size: 11px;
  }
  .path-readonly {
    font-size: 10px;
  }
  .path-report-footer {
    font-size: 10px;
  }
  .path-history-heading {
    align-items: start;
    flex-direction: column;
    gap: 4px;
  }
}
@media (min-width: 1024px) {
  .path-inspector {
    max-height: 560px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  .path-details:not([open]) > :not(summary) {
    display: block;
  }
}
</style>
