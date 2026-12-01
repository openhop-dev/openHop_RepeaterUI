<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
import { de as dateLocaleDe, enGB as dateLocaleEn } from 'date-fns/locale';
const { t, locale } = useI18n();
import MetricsStorageBadge from '@/components/ui/MetricsStorageBadge.vue';
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import {
  Chart as ChartJS,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  ScatterController,
  TimeScale,
  Tooltip,
  Legend,
  Title,
  type ChartDataset,
  type PointStyle,
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import ChartCard from '@/components/ui/ChartCard.vue';
import { useManagedPolling } from '@/composables/useManagedPolling';
import ApiService from '@/utils/api';
import RadioScopeSelector from '@/components/ui/RadioScopeSelector.vue';
import { ALL_RADIOS, useRadioScope } from '@/composables/useRadioProfiles';
import { groupRowsByRadio, linkForRadio } from '@/utils/radioAnalytics';
import type {
  NeighborLinkHistoryPoint,
  NeighborLinkHistoryPayload,
  NeighborLinkLive,
  NeighborLinksPayload,
} from '@/types/api';

ChartJS.register(
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  ScatterController,
  TimeScale,
  Tooltip,
  Legend,
  Title,
);

defineOptions({ name: 'NeighbourLinksView' });

type SortKey = 'peer_hash' | 'path_hash_size' | 'sample_count' | 'duplicate_ratio' | 'last_seen' | 'ewma_score';
type SortDir = 'asc' | 'desc';
type StatusFilter = 'all' | 'active' | 'inactive';

const HOURS_OPTIONS = [1, 6, 24, 48, 168] as const;
const HISTORY_LIMIT = 1000;

const links = ref<NeighborLinkLive[]>([]);
const historyRows = ref<NeighborLinkHistoryPoint[]>([]);

const search = ref('');
const statusFilter = ref<StatusFilter>('all');
const pathSizeFilter = ref<string>('all');
const selectedHours = ref<number>(24);
const selectedLinkKey = ref<string | null>(null);
const showRxScoreInfoModal = ref(false);

const sortKey = ref<SortKey>('last_seen');
const sortDir = ref<SortDir>('desc');

const linksLoading = ref(true);
const linksRefreshing = ref(false);
const linksLoadedOnce = ref(false);
const linksError = useUiMessageRef(t, null);

const historyLoading = ref(false);
const historyRefreshing = ref(false);
const historyLoadedOnce = ref(false);
const historyError = useUiMessageRef(t, null);

const scatterCanvasRef = ref<HTMLCanvasElement | null>(null);
const rssiCanvasRef = ref<HTMLCanvasElement | null>(null);
const snrCanvasRef = ref<HTMLCanvasElement | null>(null);
const scoreCanvasRef = ref<HTMLCanvasElement | null>(null);

const scatterChart = ref<ChartJS | null>(null);
const rssiChart = ref<ChartJS | null>(null);
const snrChart = ref<ChartJS | null>(null);
const scoreChart = ref<ChartJS | null>(null);

const { profiles: radioProfiles, isMultiRadio, scope: radioScope } = useRadioScope();

/** Links as the selected radio heard them; every link, merged, under All radios. */
const scopedLinks = computed(() =>
  links.value
    .map((link) => linkForRadio(link, radioScope.value))
    .filter((link): link is NeighborLinkLive => link !== null),
);

const cssVar = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

const formatTime = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '--';
  return new Date(value * 1000).toLocaleString();
};

const formatMetric = (value: number | null | undefined, digits = 2): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  return value.toFixed(digits);
};

const formatPercent = (value: number): string => {
  if (!Number.isFinite(value)) return '0%';
  return `${(value * 100).toFixed(1)}%`;
};

const RX_SCORE_TOOLTIP = t('screens.NeighbourLinks.rx_score_is_a_normalised_value_from_0');
const DUPLICATE_TOOLTIP = t('screens.NeighbourLinks.the_proportion_of_physical_observations_recorded_as_duplicates');
const EWMA_RX_SCORE_TOOLTIP = t('screens.NeighbourLinks.the_exponentially_weighted_moving_average_of_the_shared');

const ratioForLink = (link: NeighborLinkLive): number => {
  if (!link.sample_count || link.sample_count <= 0) return 0;
  return link.duplicate_sample_count / link.sample_count;
};

const selectedLink = computed<NeighborLinkLive | null>(() => {
  if (!selectedLinkKey.value) return null;
  return scopedLinks.value.find((link) => linkKey(link) === selectedLinkKey.value) ?? null;
});

const sortedFilteredLinks = computed(() => {
  const normalizedSearch = search.value.trim().toLowerCase();

  const filtered = scopedLinks.value.filter((link) => {
    if (statusFilter.value === 'active' && !link.active) return false;
    if (statusFilter.value === 'inactive' && link.active) return false;
    if (pathSizeFilter.value !== 'all' && link.path_hash_size !== Number(pathSizeFilter.value)) return false;

    if (normalizedSearch.length > 0) {
      const haystack = `${link.peer_hash} ${link.path_hash_size}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) return false;
    }

    return true;
  });

  const direction = sortDir.value === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    const av = sortableValue(a, sortKey.value);
    const bv = sortableValue(b, sortKey.value);

    if (av < bv) return -1 * direction;
    if (av > bv) return 1 * direction;
    return a.peer_hash.localeCompare(b.peer_hash) * direction;
  });
});

const availablePathSizes = computed(() => {
  const sizes = new Set<number>();
  scopedLinks.value.forEach((link) => sizes.add(link.path_hash_size));
  return [...sizes].sort((a, b) => a - b);
});

const kpis = computed(() => {
  const total = scopedLinks.value.length;
  const active = scopedLinks.value.filter((link) => link.active).length;
  const avgScore = total > 0
    ? scopedLinks.value.reduce((acc, link) => acc + (Number.isFinite(link.ewma_score) ? link.ewma_score : 0), 0) / total
    : 0;

  const sampleSum = scopedLinks.value.reduce((acc, link) => acc + Math.max(0, link.sample_count), 0);
  const duplicateSum = scopedLinks.value.reduce((acc, link) => acc + Math.max(0, link.duplicate_sample_count), 0);
  const duplicateRatio = sampleSum > 0 ? duplicateSum / sampleSum : 0;

  return {
    total,
    active,
    avgScore,
    duplicateRatio,
  };
});

const selectedHistorySummary = computed(() => {
  const rows = historyRows.value;
  const sampleCount = rows.length;
  const duplicateCount = rows.filter((row) => row.is_duplicate).length;
  const duplicateRatio = sampleCount > 0 ? duplicateCount / sampleCount : 0;

  const validScores = rows
    .map((row) => row.score)
    .filter((value): value is number => value !== null && Number.isFinite(value));

  if (validScores.length < 8) {
    return {
      status: t('screens.NeighbourLinks.insufficient_data'),
      details: t('screens.NeighbourLinks.at_least_8_rx_score_observations_are_required'),
      disclaimer: t('screens.NeighbourLinks.rx_score_variability_is_observational_and_does_not'),
      duplicateRatio,
      scoreStdDev: null as number | null,
    };
  }

  const mean = validScores.reduce((acc, value) => acc + value, 0) / validScores.length;
  const variance = validScores.reduce((acc, value) => acc + (value - mean) ** 2, 0) / validScores.length;
  const stdDev = Math.sqrt(variance);

  let status = t('screens.NeighbourLinks.low_variation');
  let details = t('screens.NeighbourLinks.rx_scores_have_remained_relatively_consistent_in_the');

  if (stdDev >= 0.18) {
    status = t('screens.NeighbourLinks.high_variation');
    details = t('screens.NeighbourLinks.rx_scores_vary_substantially_review_the_rssi_snr');
  } else if (stdDev >= 0.1) {
    status = t('screens.NeighbourLinks.moderate_variation');
    details = t('screens.NeighbourLinks.rx_scores_show_moderate_variation_this_may_reflect');
  }

  return {
    status,
    details,
    disclaimer: t('screens.NeighbourLinks.rx_score_variability_is_observational_and_does_not'),
    duplicateRatio,
    scoreStdDev: stdDev,
  };
});

function linkKey(link: Pick<NeighborLinkLive, 'peer_hash' | 'path_hash_size'>): string {
  return `${link.peer_hash}:${link.path_hash_size}`;
}

function sortableValue(link: NeighborLinkLive, key: SortKey): number | string {
  switch (key) {
    case 'peer_hash':
      return link.peer_hash;
    case 'path_hash_size':
      return link.path_hash_size;
    case 'sample_count':
      return link.sample_count;
    case 'duplicate_ratio':
      return ratioForLink(link);
    case 'ewma_score':
      return link.ewma_score;
    case 'last_seen':
      return link.last_seen;
    default:
      return 0;
  }
}

function setSort(nextKey: SortKey) {
  if (sortKey.value === nextKey) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    return;
  }

  sortKey.value = nextKey;
  sortDir.value = nextKey === 'peer_hash' ? 'asc' : 'desc';
}

function selectLink(link: NeighborLinkLive) {
  selectedLinkKey.value = linkKey(link);
}

function chooseDefaultSelection() {
  if (scopedLinks.value.length === 0) {
    selectedLinkKey.value = null;
    return;
  }

  const stillExists = scopedLinks.value.some((link) => linkKey(link) === selectedLinkKey.value);
  if (stillExists) {
    return;
  }

  selectedLinkKey.value = linkKey(sortedFilteredLinks.value[0] ?? scopedLinks.value[0]);
}

async function fetchLinks() {
  if (linksLoadedOnce.value) {
    linksRefreshing.value = true;
  } else {
    linksLoading.value = true;
    linksError.value = null;
  }

  try {
    const response = await ApiService.getNeighborLinks({ limit: 500 });
    if (!response.success || !response.data) {
      throw new UiMessageError(response.error || uiMessage('screens.NeighbourLinks.failed_to_load_neighbour_links'));
    }

    const payload = response.data as NeighborLinksPayload;
    links.value = payload.links ?? [];
    linksLoadedOnce.value = true;
    linksError.value = null;
    chooseDefaultSelection();
  } catch (error) {
    linksError.value = error instanceof UiMessageError ? error.uiMessage : error instanceof Error ? error.message : uiMessage('screens.NeighbourLinks.failed_to_load_neighbour_links');
    if (!linksLoadedOnce.value) {
      links.value = [];
    }
  } finally {
    linksLoading.value = false;
    linksRefreshing.value = false;
  }
}

// Each request bumps this. A response from an older one (another link, radio or
// window) is dropped instead of replacing what is now selected.
let historyGeneration = 0;

async function fetchHistory() {
  const generation = ++historyGeneration;
  const link = selectedLink.value;
  if (!link) {
    historyRows.value = [];
    historyError.value = null;
    return;
  }

  if (historyLoadedOnce.value) {
    historyRefreshing.value = true;
  } else {
    historyLoading.value = true;
    historyError.value = null;
  }

  try {
    const response = await ApiService.getNeighborLinkHistory({
      peer_hash: link.peer_hash,
      path_hash_size: link.path_hash_size,
      hours: selectedHours.value,
      limit: HISTORY_LIMIT,
      ...(radioScope.value !== ALL_RADIOS ? { radio_id: radioScope.value } : {}),
    });

    if (generation !== historyGeneration) return;

    if (!response.success || !response.data) {
      throw new UiMessageError(response.error || uiMessage('screens.NeighbourLinks.failed_to_load_link_history'));
    }

    const payload = response.data as NeighborLinkHistoryPayload;
    historyRows.value = [...(payload.rows ?? [])].sort((a, b) => a.timestamp - b.timestamp);
    historyLoadedOnce.value = true;
    historyError.value = null;
  } catch (error) {
    if (generation !== historyGeneration) return;
    historyError.value = error instanceof UiMessageError ? error.uiMessage : error instanceof Error ? error.message : uiMessage('screens.NeighbourLinks.failed_to_load_link_history');
    if (!historyLoadedOnce.value) {
      historyRows.value = [];
    }
  } finally {
    if (generation === historyGeneration) {
      historyLoading.value = false;
      historyRefreshing.value = false;
    }
  }
}

const historyPollMs = computed(() => {
  if (!selectedLink.value) return 30_000;
  if (selectedHours.value <= 6) return 12_000;
  if (selectedHours.value <= 24) return 20_000;
  return 35_000;
});

const linksPolling = useManagedPolling(fetchLinks, {
  intervalMs: 5_000,
  immediate: false,
});

const historyPolling = useManagedPolling(fetchHistory, {
  intervalMs: historyPollMs.value,
  enabled: () => selectedLink.value !== null,
  immediate: false,
});

watch(historyPollMs, () => {
  void historyPolling.start();
});

watch(
  () => selectedLinkKey.value,
  () => {
    historyLoadedOnce.value = false;
    historyLoading.value = true;
    historyError.value = null;
    historyRows.value = [];
    void fetchHistory();
  },
);

watch(
  () => selectedHours.value,
  () => {
    historyLoadedOnce.value = false;
    historyLoading.value = true;
    historyError.value = null;
    historyRows.value = [];
    void fetchHistory();
  },
);

watch(
  () => radioScope.value,
  () => {
    const previous = selectedLinkKey.value;
    chooseDefaultSelection();
    // A new selection reloads history through its own watcher.
    if (selectedLinkKey.value !== previous) return;
    historyLoadedOnce.value = false;
    historyLoading.value = true;
    historyError.value = null;
    historyRows.value = [];
    void fetchHistory();
  },
);

type HistoryChartPoint = {
  x: number;
  y: number;
  rssi: number | null;
  snr: number | null;
  is_duplicate: boolean;
  packet_type: number;
  route_type: number;
  path_hop_count: number | null;
  rx_radio_id: string | null;
};

function buildHistoryDatasets(
  metricKey: 'rssi' | 'snr' | 'score',
  label: string,
  color: string,
): ChartDataset<'line' | 'scatter', { x: number; y: number }[]>[] {
  const uniquePoints: HistoryChartPoint[] = [];
  const duplicatePoints: HistoryChartPoint[] = [];

  historyRows.value.forEach((row) => {
    const value = row[metricKey];
    if (value === null || !Number.isFinite(value)) return;

    const point = {
      x: row.timestamp * 1000,
      y: value,
      rssi: row.rssi,
      snr: row.snr,
      is_duplicate: row.is_duplicate,
      packet_type: row.packet_type,
      route_type: row.route_type,
      path_hop_count: row.path_hop_count,
      rx_radio_id: row.rx_radio_id ?? null,
    };
    if (row.is_duplicate) {
      duplicatePoints.push(point);
    } else {
      uniquePoints.push(point);
    }
  });

  const firstSeenLine = (data: HistoryChartPoint[], lineLabel: string, lineColor: string) => ({
    type: 'line' as const,
    label: lineLabel,
    data,
    borderColor: lineColor,
    backgroundColor: lineColor,
    pointRadius: 2,
    pointHoverRadius: 4,
    tension: 0.2,
  });

  const duplicateColor = cssVar('--color-accent-red', '#ef4444');
  const duplicateScatter = (
    data: HistoryChartPoint[],
    scatterLabel: string,
    pointStyle?: PointStyle,
  ) => ({
    type: 'scatter' as const,
    label: scatterLabel,
    data,
    borderColor: duplicateColor,
    backgroundColor: duplicateColor,
    pointRadius: 3,
    pointHoverRadius: 5,
    ...(pointStyle ? { pointStyle } : {}),
  });

  if (!isMultiRadio.value || radioScope.value !== ALL_RADIOS) {
    return [
      firstSeenLine(uniquePoints, t('screens.NeighbourLinks.value1_first_seen', { value1: label }), color),
      duplicateScatter(duplicatePoints, t('screens.NeighbourLinks.value1_duplicate', { value1: label })),
    ];
  }

  // Under All radios on a bridge, one series per radio for both kinds of sample. A
  // radio keeps its line colour and duplicate marker across both.
  const radioOrder = radioProfiles.value.map((radio) => radio.radioId);
  const slot = (radioId: string | null) => {
    const index = radioId === null ? -1 : radioOrder.indexOf(radioId);
    return index >= 0 ? index : radioOrder.length;
  };
  const palette = [
    color,
    cssVar('--openhop-purple-light', '#a78bfa'),
    cssVar('--color-accent-cyan', '#06b6d4'),
    cssVar('--color-accent-green', '#10b981'),
  ];
  const markers: PointStyle[] = ['circle', 'triangle', 'rectRot', 'star'];
  const radioName = (radioId: string | null) => radioId ?? t('screens.NeighbourLinks.no_radio');

  return [
    ...groupRowsByRadio(uniquePoints, radioOrder).map((group) => firstSeenLine(
      group.rows,
      radioName(group.radioId),
      palette[slot(group.radioId) % palette.length],
    )),
    ...groupRowsByRadio(duplicatePoints, radioOrder).map((group) => duplicateScatter(
      group.rows,
      t('screens.NeighbourLinks.value1_duplicate_2', { value1: radioName(group.radioId) }),
      markers[slot(group.radioId) % markers.length],
    )),
  ];
}

/**
 * Legend labels for a history chart. Per-radio series double or triple the
 * entries, so they get a compact legend rather than one that crowds out the plot.
 */
function historyLegendLabels(datasetCount: number) {
  const labels = { color: cssVar('--color-text-primary', '#0f172a') };
  if (datasetCount <= 2) return labels;
  return { ...labels, boxWidth: 10, boxHeight: 10, padding: 6, font: { size: 10 } };
}

function createOrUpdateHistoryChart(
  chartRef: typeof rssiChart,
  canvas: HTMLCanvasElement | null,
  metricKey: 'rssi' | 'snr' | 'score',
  label: string,
  color: string,
) {
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const datasets = buildHistoryDatasets(metricKey, label, color);

  if (chartRef.value) {
    chartRef.value.data.datasets = datasets;
    chartRef.value.options.locale = locale.value;
    const timeAxis = chartRef.value.options.scales?.x;
    if (timeAxis && 'adapters' in timeAxis) timeAxis.adapters = { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } };
    if (metricKey === 'score' && chartRef.value.options.scales?.y && 'title' in chartRef.value.options.scales.y && chartRef.value.options.scales.y.title) chartRef.value.options.scales.y.title.text = t('screens.NeighbourLinks.rx_score');
    const legend = chartRef.value.options.plugins?.legend;
    if (legend) legend.labels = historyLegendLabels(datasets.length);
    chartRef.value.update('none');
    return;
  }

  chartRef.value = markRaw(new ChartJS(toRaw(ctx), {
    type: 'line',
    data: {
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'nearest',
        intersect: false,
      },
      scales: {
        x: {
          type: 'time',
          adapters: { date: { locale: locale.value === 'de' ? dateLocaleDe : dateLocaleEn } },
          ticks: {
            color: cssVar('--color-text-secondary', '#64748b'),
          },
          grid: {
            color: cssVar('--color-border-subtle', '#cbd5e1'),
          },
        },
        y: {
          min: metricKey === 'score' ? 0 : undefined,
          max: metricKey === 'score' ? 1 : undefined,
          title: metricKey === 'score'
            ? {
              display: true,
              text: t('screens.NeighbourLinks.rx_score'),
              color: cssVar('--color-text-primary', '#0f172a'),
            }
            : undefined,
          ticks: {
            color: cssVar('--color-text-secondary', '#64748b'),
          },
          grid: {
            color: cssVar('--color-border-subtle', '#cbd5e1'),
          },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (metricKey !== 'score') {
                return `${label}: ${formatMetric(ctx.parsed.y, 2)}`;
              }

              const raw = ctx.raw as {
                x: number;
                y: number;
                rssi: number | null;
                snr: number | null;
                is_duplicate: boolean;
                packet_type: number;
                route_type: number;
                path_hop_count: number | null;
                rx_radio_id: string | null;
              };

              return [
                ...(raw.rx_radio_id ? [t('screens.NeighbourLinks.radio_value1', { value1: raw.rx_radio_id })] : []),
                t('screens.NeighbourLinks.timestamp_value1', { value1: new Date(raw.x).toLocaleString() }),
                t('screens.NeighbourLinks.rx_score_value1', { value1: formatMetric(raw.y, 3) }),
                t('screens.NeighbourLinks.rssi_value1', { value1: formatMetric(raw.rssi, 1) }),
                t('screens.NeighbourLinks.snr_value1', { value1: formatMetric(raw.snr, 1) }),
                t('screens.NeighbourLinks.duplicate_value1', { value1: raw.is_duplicate ? 'yes' : 'no' }),
                t('screens.NeighbourLinks.packet_type_value1', { value1: raw.packet_type }),
                t('screens.NeighbourLinks.route_type_value1', { value1: raw.route_type }),
                t('screens.NeighbourLinks.path_hop_count_value1', { value1: raw.path_hop_count ?? '--' }),
              ];
            },
          },
        },
        legend: {
          labels: historyLegendLabels(datasets.length),
        },
      },
    },
  }));
}

function createOrUpdateScatterChart() {
  if (!scatterCanvasRef.value) return;

  const ctx = scatterCanvasRef.value.getContext('2d');
  if (!ctx) return;

  const points = scopedLinks.value.map((link) => ({
    x: Number.isFinite(link.ewma_score) ? link.ewma_score : 0,
    y: ratioForLink(link) * 100,
    peer_hash: link.peer_hash,
    path_hash_size: link.path_hash_size,
    last_rssi: link.last_rssi,
    last_snr: link.last_snr,
    sample_count: link.sample_count,
    duplicate_sample_count: link.duplicate_sample_count,
    active: link.active,
  }));

  if (scatterChart.value) {
    scatterChart.value.data.datasets = [
      {
        type: 'scatter',
        label: t('screens.NeighbourLinks.links'),
        data: points,
        borderColor: cssVar('--color-primary', '#0ea5e9'),
        backgroundColor: points.map((point) =>
          point.active ? cssVar('--color-accent-green', '#10b981') : cssVar('--color-text-muted', '#94a3b8'),
        ),
        pointRadius: points.map((point) => {
          const bounded = Math.max(3, Math.min(9, Math.sqrt(Math.max(1, point.sample_count))));
          return bounded;
        }),
      },
    ];
    scatterChart.value.options.locale = locale.value;
    if (scatterChart.value.options.scales?.x && 'title' in scatterChart.value.options.scales.x && scatterChart.value.options.scales.x.title) scatterChart.value.options.scales.x.title.text = t('screens.NeighbourLinks.ewma_rx_score');
    if (scatterChart.value.options.scales?.y && 'title' in scatterChart.value.options.scales.y && scatterChart.value.options.scales.y.title) scatterChart.value.options.scales.y.title.text = t('screens.NeighbourLinks.duplicate_observation_ratio');
    scatterChart.value.update('none');
    return;
  }

  scatterChart.value = markRaw(new ChartJS(toRaw(ctx), {
    type: 'scatter',
    data: {
      datasets: [
        {
          type: 'scatter',
          label: t('screens.NeighbourLinks.links'),
          data: points,
          borderColor: cssVar('--color-primary', '#0ea5e9'),
          backgroundColor: points.map((point) =>
            point.active ? cssVar('--color-accent-green', '#10b981') : cssVar('--color-text-muted', '#94a3b8'),
          ),
          pointRadius: points.map((point) => {
            const bounded = Math.max(3, Math.min(9, Math.sqrt(Math.max(1, point.sample_count))));
            return bounded;
          }),
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,
      scales: {
        x: {
          title: {
            display: true,
            text: t('screens.NeighbourLinks.ewma_rx_score'),
            color: cssVar('--color-text-primary', '#0f172a'),
          },
          ticks: {
            color: cssVar('--color-text-secondary', '#64748b'),
          },
          grid: {
            color: cssVar('--color-border-subtle', '#cbd5e1'),
          },
        },
        y: {
          title: {
            display: true,
            text: t('screens.NeighbourLinks.duplicate_observation_ratio'),
            color: cssVar('--color-text-primary', '#0f172a'),
          },
          ticks: {
            color: cssVar('--color-text-secondary', '#64748b'),
          },
          grid: {
            color: cssVar('--color-border-subtle', '#cbd5e1'),
          },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const raw = ctx.raw as {
                x: number;
                y: number;
                peer_hash: string;
                path_hash_size: number;
                last_rssi: number;
                last_snr: number;
                sample_count: number;
                duplicate_sample_count: number;
                active: boolean;
              };
              return [
                t('screens.NeighbourLinks.peer_value1', { value1: raw.peer_hash }),
                t('screens.NeighbourLinks.path_hash_size_value1', { value1: raw.path_hash_size }),
                t('screens.NeighbourLinks.ewma_rx_score_value1', { value1: raw.x.toFixed(2) }),
                t('screens.NeighbourLinks.latest_rssi_value1', { value1: formatMetric(raw.last_rssi, 1) }),
                t('screens.NeighbourLinks.latest_snr_value1', { value1: formatMetric(raw.last_snr, 1) }),
                t('screens.NeighbourLinks.samples_value1', { value1: raw.sample_count }),
                t('screens.NeighbourLinks.duplicate_observations_value1', { value1: raw.duplicate_sample_count }),
                t('screens.NeighbourLinks.duplicate_observation_ratio_value1', { value1: raw.y.toFixed(1) }),
                `${raw.active ? t('screens.NeighbourLinks.active_label') : t('screens.NeighbourLinks.inactive_label')}`,
              ];
            },
          },
        },
        legend: {
          labels: {
            color: cssVar('--color-text-primary', '#0f172a'),
          },
        },
      },
    },
  }));
}

watch(
  () => [scopedLinks.value, locale.value] as const,
  async () => {
    await nextTick();
    createOrUpdateScatterChart();
  },
  { deep: true },
);

// The radio list can arrive after the history; per-radio series need a redraw then.
watch(
  () => [historyRows.value, isMultiRadio.value, locale.value] as const,
  async () => {
    await nextTick();

    createOrUpdateHistoryChart(
      rssiChart,
      rssiCanvasRef.value,
      'rssi',
      'RSSI',
      cssVar('--color-accent-cyan', '#06b6d4'),
    );

    createOrUpdateHistoryChart(
      snrChart,
      snrCanvasRef.value,
      'snr',
      'SNR',
      cssVar('--color-primary', '#0ea5e9'),
    );

    createOrUpdateHistoryChart(
      scoreChart,
      scoreCanvasRef.value,
      'score',
      t('screens.NeighbourLinks.rx_score'),
      cssVar('--color-accent-green', '#10b981'),
    );
  },
  { deep: true },
);

function destroyChart(chartRef: typeof rssiChart) {
  if (!chartRef.value) return;
  chartRef.value.destroy();
  chartRef.value = null;
}

function destroyAllCharts() {
  destroyChart(scatterChart);
  destroyChart(rssiChart);
  destroyChart(snrChart);
  destroyChart(scoreChart);
}

onMounted(async () => {
  await fetchLinks();
  await fetchHistory();
  await linksPolling.start();
  await historyPolling.start();
});

onBeforeUnmount(() => {
  linksPolling.stop();
  historyPolling.stop();
  destroyAllCharts();
});
</script>

<template>
  <section class="ui-page screen-mobile-page" data-testid="neighbour-links-page">
    <header class="ui-page-header">
      <div>
        <h2 class="ui-page-title">{{ t('screens.NeighbourLinks.neighbour_link_analytics') }}</h2>
        <p class="ui-page-description"> {{ t('screens.NeighbourLinks.observation_only_metrics_for_directly_observed_upstream_flood') }} </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <RadioScopeSelector v-model="radioScope" :radios="radioProfiles" />
        <button
          type="button"
          class="modal-btn-cancel !py-2 !px-3 !text-sm"
          data-testid="rx-score-info-button"
          @click="showRxScoreInfoModal = true"
        > {{ t('screens.NeighbourLinks.rx_score_details') }} </button>
        <MetricsStorageBadge />
        <label for="history-hours" class="text-sm text-content-secondary">{{ t('screens.NeighbourLinks.history_window') }}</label>
        <select
          id="history-hours"
          v-model.number="selectedHours"
          class="modal-select w-auto"
          data-testid="hours-select"
          :aria-label="t('screens.NeighbourLinks.history_window_2')"
        >
          <option
            v-for="hours in HOURS_OPTIONS"
            :key="hours"
            :value="hours"
            class="bg-surface text-content-primary"
          >
            {{ hours >= 24 ? t('screens.NeighbourLinks.value1_day', { value1: hours / 24 }) : t('screens.NeighbourLinks.value1_hour', { value1: hours }) }}
          </option>
        </select>
      </div>
    </header>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="glass-card rounded-[15px] p-4">
        <div class="text-xs uppercase tracking-wide text-content-secondary">{{ t('screens.NeighbourLinks.total_links') }}</div>
        <div class="text-2xl font-semibold text-content-primary mt-1" data-testid="kpi-total-links">{{ kpis.total }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4">
        <div class="text-xs uppercase tracking-wide text-content-secondary">{{ t('screens.NeighbourLinks.active_links') }}</div>
        <div class="text-2xl font-semibold text-content-primary mt-1" data-testid="kpi-active-links">{{ kpis.active }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4">
        <div class="text-xs uppercase tracking-wide text-content-secondary flex flex-wrap items-center gap-1"> {{ t('screens.NeighbourLinks.avg_ewma_rx_score') }} <span
            class="text-content-muted cursor-help"
            :title="RX_SCORE_TOOLTIP"
            :aria-label="t('screens.NeighbourLinks.rx_score_information')"
          >
            ⓘ
          </span>
        </div>
        <div class="text-2xl font-semibold text-content-primary mt-1" data-testid="kpi-avg-score">{{ formatMetric(kpis.avgScore) }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4">
        <div class="text-xs uppercase tracking-wide text-content-secondary flex flex-wrap items-center gap-1"> {{ t('screens.NeighbourLinks.duplicate_observation_ratio_2') }} <span
            class="text-content-muted cursor-help"
            :title="DUPLICATE_TOOLTIP"
            :aria-label="t('screens.NeighbourLinks.duplicate_observation_ratio_information')"
          >
            ⓘ
          </span>
        </div>
        <div class="text-2xl font-semibold text-content-primary mt-1" data-testid="kpi-duplicate-ratio">{{ formatPercent(kpis.duplicateRatio) }}</div>
      </div>
    </div>

    <ChartCard
      :is-loading="linksLoading"
      :is-updating="linksRefreshing"
      :error="linksError"
      status="Loading neighbour links..."
      @retry="fetchLinks"
    >
      <div class="glass-card rounded-[15px] h-[320px] ui-card-padding">
        <div class="text-sm font-semibold text-content-primary mb-3">{{ t('screens.NeighbourLinks.rx_score_and_duplicate_observations') }}</div>
        <canvas ref="scatterCanvasRef" :aria-label="t('screens.NeighbourLinks.neighbour_links_scatter_plot')" role="img" />
        <p class="text-xs text-content-secondary mt-2"> {{ t('screens.NeighbourLinks.this_chart_shows_association_only_duplicate_observations_do') }} </p>
      </div>
    </ChartCard>

    <div class="glass-card rounded-[15px] ui-card-padding" data-testid="links-table-wrapper">
      <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-3">
        <h3 class="text-base font-semibold text-content-primary">{{ t('screens.NeighbourLinks.live_links') }}</h3>
        <div class="flex flex-wrap items-center gap-2">
          <label for="status-filter" class="sr-only">{{ t('screens.NeighbourLinks.filter_by_status') }}</label>
          <select id="status-filter" v-model="statusFilter" class="modal-select w-auto" data-testid="status-filter">
            <option value="all" class="bg-surface text-content-primary">{{ t('screens.NeighbourLinks.all') }}</option>
            <option value="active" class="bg-surface text-content-primary">{{ t('screens.NeighbourLinks.active') }}</option>
            <option value="inactive" class="bg-surface text-content-primary">{{ t('screens.NeighbourLinks.inactive') }}</option>
          </select>

          <label for="path-size-filter" class="sr-only">{{ t('screens.NeighbourLinks.filter_by_path_hash_size') }}</label>
          <select id="path-size-filter" v-model="pathSizeFilter" class="modal-select w-auto" data-testid="path-size-filter">
            <option value="all" class="bg-surface text-content-primary">{{ t('screens.NeighbourLinks.all_path_sizes') }}</option>
            <option
              v-for="size in availablePathSizes"
              :key="`path-size-${size}`"
              :value="String(size)"
              class="bg-surface text-content-primary"
            >
              {{ t('screens.NeighbourLinks.value1_byte_value2', { count: size }) }}
            </option>
          </select>

          <label for="search-links" class="sr-only">{{ t('screens.NeighbourLinks.search_links') }}</label>
          <input
            id="search-links"
            v-model="search"
            type="search"
            class="modal-input w-52"
            data-testid="search-input"
            :placeholder="t('screens.NeighbourLinks.search_peer_hash')"
          />
        </div>
      </div>

      <div class="overflow-x-auto" data-testid="links-table-scroll">
        <table class="w-full min-w-[980px] text-sm" data-testid="links-table">
          <thead>
            <tr class="text-left border-b border-stroke-subtle">
              <th class="py-2 pr-3"><button class="text-content-secondary hover:text-content-primary" @click="setSort('peer_hash')">{{ t('screens.NeighbourLinks.peer') }}</button></th>
              <th class="py-2 pr-3"><button class="text-content-secondary hover:text-content-primary" @click="setSort('path_hash_size')">{{ t('screens.NeighbourLinks.path_size') }}</button></th>
              <th v-if="isMultiRadio" class="py-2 pr-3">{{ t('screens.NeighbourLinks.heard_on') }}</th>
              <th class="py-2 pr-3"><button class="text-content-secondary hover:text-content-primary" @click="setSort('sample_count')">{{ t('screens.NeighbourLinks.samples') }}</button></th>
              <th class="py-2 pr-3">
                <button class="text-content-secondary hover:text-content-primary flex items-center gap-1" @click="setSort('duplicate_ratio')"> {{ t('screens.NeighbourLinks.dup_ratio') }} <span class="text-content-muted cursor-help" :title="DUPLICATE_TOOLTIP" :aria-label="t('screens.NeighbourLinks.duplicate_observation_ratio_information')">ⓘ</span>
                </button>
              </th>
              <th class="py-2 pr-3">{{ t('screens.NeighbourLinks.rssi') }}</th>
              <th class="py-2 pr-3">{{ t('screens.NeighbourLinks.snr') }}</th>
              <th class="py-2 pr-3">
                <button class="text-content-secondary hover:text-content-primary flex items-center gap-1" @click="setSort('ewma_score')"> {{ t('screens.NeighbourLinks.ewma_rx_score') }} <span class="text-content-muted cursor-help" :title="EWMA_RX_SCORE_TOOLTIP" :aria-label="t('screens.NeighbourLinks.ewma_rx_score_information')">ⓘ</span>
                </button>
              </th>
              <th class="py-2 pr-3"><button class="text-content-secondary hover:text-content-primary" @click="setSort('last_seen')">{{ t('screens.NeighbourLinks.last_seen') }}</button></th>
              <th class="py-2 pr-0">{{ t('screens.NeighbourLinks.status') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="link in sortedFilteredLinks"
              :key="linkKey(link)"
              class="border-b border-stroke-subtle/60 cursor-pointer hover:bg-background-mute/50"
              :class="selectedLinkKey === linkKey(link) ? 'bg-primary/10' : ''"
              @click="selectLink(link)"
              data-testid="link-row"
            >
              <td class="py-2 pr-3 font-mono text-content-primary">{{ link.peer_hash }}</td>
              <td class="py-2 pr-3 text-content-primary">{{ link.path_hash_size }}</td>
              <td v-if="isMultiRadio" class="py-2 pr-3" data-testid="link-radios">
                <span
                  v-for="radio in link.radios ?? []"
                  :key="radio.radio_id"
                  class="inline-block px-1.5 py-0.5 mr-1 rounded text-xs"
                  :class="radio.radio_id === radioScope ? 'bg-primary/20 text-primary' : 'bg-background-mute text-content-secondary'"
                  :title="t('screens.NeighbourLinks.value1_value2_samples_rssi_value3_snr_value4', { value1: radio.radio_id, value2: radio.sample_count, value3: formatMetric(radio.last_rssi, 1), value4: formatMetric(radio.last_snr, 1) })"
                >{{ radio.radio_id }}</span>
              </td>
              <td class="py-2 pr-3 text-content-primary">{{ link.sample_count }}</td>
              <td class="py-2 pr-3 text-content-primary">{{ formatPercent(ratioForLink(link)) }}</td>
              <td class="py-2 pr-3 text-content-primary">{{ formatMetric(link.last_rssi, 1) }}</td>
              <td class="py-2 pr-3 text-content-primary">{{ formatMetric(link.last_snr, 1) }}</td>
              <td class="py-2 pr-3 text-content-primary">{{ formatMetric(link.ewma_score, 2) }}</td>
              <td class="py-2 pr-3 text-content-secondary">{{ formatTime(link.last_seen) }}</td>
              <td class="py-2 pr-0">
                <span
                  class="px-2 py-1 rounded-full text-xs"
                  :class="link.active ? 'bg-accent-green/20 text-accent-green' : 'bg-background-mute text-content-secondary'"
                >
                  {{ link.active ? t('screens.NeighbourLinks.active_2') : t('screens.NeighbourLinks.inactive_2') }}
                </span>
              </td>
            </tr>
            <tr v-if="sortedFilteredLinks.length === 0">
              <td :colspan="isMultiRadio ? 10 : 9" class="py-5 text-center text-content-secondary" data-testid="links-empty"> {{ t('screens.NeighbourLinks.no_neighbour_links_match_the_current_filters') }} </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="selectedLink" class="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div class="glass-card rounded-[15px] xl:col-span-2 ui-card-padding">
        <h3 class="text-base font-semibold text-content-primary">{{ t('screens.NeighbourLinks.selected_link') }}</h3>
        <div class="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.peer') }}</div>
          <div class="font-mono text-content-primary" data-testid="selected-peer">{{ selectedLink.peer_hash }}</div>
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.path_hash_size') }}</div>
          <div class="text-content-primary">{{ t('screens.NeighbourLinks.value1_byte_s', { value1: selectedLink.path_hash_size }) }}</div>
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.first_seen') }}</div>
          <div class="text-content-primary">{{ formatTime(selectedLink.first_seen) }}</div>
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.last_seen') }}</div>
          <div class="text-content-primary">{{ formatTime(selectedLink.last_seen) }}</div>
          <div class="text-content-secondary flex flex-wrap items-center gap-1"> {{ t('screens.NeighbourLinks.latest_rx_score') }} <span class="text-content-muted cursor-help" :title="RX_SCORE_TOOLTIP" :aria-label="t('screens.NeighbourLinks.rx_score_information')">ⓘ</span>
          </div>
          <div class="text-content-primary" data-testid="selected-latest-rx-score">{{ formatMetric(selectedLink.last_score) }}</div>
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.ewma_rx_score') }}</div>
          <div class="text-content-primary" data-testid="selected-ewma-rx-score">{{ formatMetric(selectedLink.ewma_score) }}</div>
          <div class="text-content-secondary">{{ t('screens.NeighbourLinks.best_worst_rx_score') }}</div>
          <div class="text-content-primary">{{ formatMetric(selectedLink.best_score) }} / {{ formatMetric(selectedLink.worst_score) }}</div>
        </div>

        <div
          v-if="isMultiRadio && radioScope === ALL_RADIOS && selectedLink.radios?.length"
          class="mt-4 overflow-x-auto"
          data-testid="selected-radios"
        >
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-content-secondary border-b border-stroke-subtle">
                <th class="py-1 pr-3 font-normal">{{ t('screens.NeighbourLinks.radio') }}</th>
                <th class="py-1 pr-3 font-normal">{{ t('screens.NeighbourLinks.samples') }}</th>
                <th class="py-1 pr-3 font-normal">{{ t('screens.NeighbourLinks.rssi') }}</th>
                <th class="py-1 pr-3 font-normal">{{ t('screens.NeighbourLinks.snr') }}</th>
                <th class="py-1 pr-3 font-normal">{{ t('screens.NeighbourLinks.ewma_rx_score') }}</th>
                <th class="py-1 pr-0 font-normal">{{ t('screens.NeighbourLinks.last_seen') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="radio in selectedLink.radios"
                :key="radio.radio_id"
                class="border-b border-stroke-subtle/60"
              >
                <td class="py-1 pr-3 font-mono text-content-primary">{{ radio.radio_id }}</td>
                <td class="py-1 pr-3 text-content-primary">{{ radio.sample_count }}</td>
                <td class="py-1 pr-3 text-content-primary">{{ formatMetric(radio.last_rssi, 1) }}</td>
                <td class="py-1 pr-3 text-content-primary">{{ formatMetric(radio.last_snr, 1) }}</td>
                <td class="py-1 pr-3 text-content-primary">{{ formatMetric(radio.ewma_score, 2) }}</td>
                <td class="py-1 pr-0 text-content-secondary">{{ formatTime(radio.last_seen) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="glass-card rounded-[15px] ui-card-padding" data-testid="stability-panel">
        <h3 class="text-base font-semibold text-content-primary">{{ t('screens.NeighbourLinks.rx_observation_variability') }}</h3>
        <div class="mt-2 text-xl font-semibold text-content-primary" data-testid="stability-status">
          {{ selectedHistorySummary.status }}
        </div>
        <p class="text-sm text-content-secondary mt-1">{{ selectedHistorySummary.details }}</p>
        <div class="mt-3 text-sm text-content-secondary"> {{ t('screens.NeighbourLinks.duplicate_observation_ratio_3') }} <span class="text-content-primary">{{ formatPercent(selectedHistorySummary.duplicateRatio) }}</span>
        </div>
        <div class="text-sm text-content-secondary"> {{ t('screens.NeighbourLinks.rx_score_standard_deviation') }} <span class="text-content-primary" data-testid="rx-score-stddev">{{ selectedHistorySummary.scoreStdDev === null ? '--' : selectedHistorySummary.scoreStdDev.toFixed(3) }}</span>
        </div>
        <p class="text-xs text-content-secondary mt-2">{{ selectedHistorySummary.disclaimer }}</p>
      </div>
    </div>

    <div v-if="selectedLink" class="grid grid-cols-1 xl:grid-cols-3 gap-4" data-testid="history-charts">
      <ChartCard
        :is-loading="historyLoading"
        :is-updating="historyRefreshing"
        :error="historyError"
        status="Loading history..."
        @retry="fetchHistory"
      >
        <div class="glass-card rounded-[15px] h-[280px] ui-card-padding">
          <h3 class="text-sm font-semibold text-content-primary mb-2">{{ t('screens.NeighbourLinks.rssi_dbm') }}</h3>
          <canvas ref="rssiCanvasRef" role="img" :aria-label="t('screens.NeighbourLinks.rssi_history_chart')" />
        </div>
      </ChartCard>

      <ChartCard
        :is-loading="historyLoading"
        :is-updating="historyRefreshing"
        :error="historyError"
        status="Loading history..."
        @retry="fetchHistory"
      >
        <div class="glass-card rounded-[15px] h-[280px] ui-card-padding">
          <h3 class="text-sm font-semibold text-content-primary mb-2">{{ t('screens.NeighbourLinks.snr_db') }}</h3>
          <canvas ref="snrCanvasRef" role="img" :aria-label="t('screens.NeighbourLinks.snr_history_chart')" />
        </div>
      </ChartCard>

      <ChartCard
        :is-loading="historyLoading"
        :is-updating="historyRefreshing"
        :error="historyError"
        status="Loading history..."
        @retry="fetchHistory"
      >
        <div class="glass-card rounded-[15px] h-[280px] ui-card-padding">
          <h3 class="text-sm font-semibold text-content-primary mb-2">{{ t('screens.NeighbourLinks.rx_score_history') }}</h3>
          <canvas ref="scoreCanvasRef" role="img" :aria-label="t('screens.NeighbourLinks.score_history_chart')" />
        </div>
      </ChartCard>
    </div>

    <div v-if="!linksLoading && links.length === 0" class="glass-card rounded-[15px] p-6 text-center" data-testid="page-empty">
      <p class="text-content-secondary">{{ t('screens.NeighbourLinks.no_neighbour_links_have_been_observed_yet') }}</p>
    </div>

    <Teleport to="body">
      <div
        v-if="showRxScoreInfoModal"
        class="modal-backdrop ui-dialog-backdrop"
        @click.self="showRxScoreInfoModal = false"
        data-testid="rx-score-info-modal"
      >
        <div class="modal-card max-w-2xl ui-dialog ui-dialog-padding ui-dialog-scroll">
          <div class="flex flex-wrap items-center justify-between mb-4 ui-dialog-header">
            <h3 class="text-content-primary ui-dialog-title">{{ t('screens.NeighbourLinks.neighbour_link_analytics') }}</h3>
            <button
              type="button"
              class="text-content-secondary hover:text-content-primary transition-colors ui-icon-button"
              :aria-label="t('screens.NeighbourLinks.close_rx_score_details')"
              @click="showRxScoreInfoModal = false"
            >
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="space-y-3 text-sm text-content-secondary leading-relaxed">
            <p> {{ t('screens.NeighbourLinks.observation_only_metrics_for_directly_observed_upstream_flood') }} </p>
            <p> {{ t('screens.NeighbourLinks.rx_score_is_calculated_by_the_shared_core') }} </p>
            <p> {{ t('screens.NeighbourLinks.this_report_currently_shows_the_shared_rx_score') }} </p>
          </div>

          <div class="modal-actions mt-5">
            <button type="button" class="modal-btn-primary" @click="showRxScoreInfoModal = false">{{ t('screens.NeighbourLinks.close') }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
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
