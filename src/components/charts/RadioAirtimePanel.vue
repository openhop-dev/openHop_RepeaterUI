<script setup lang="ts">
import { useI18n } from 'vue-i18n';
/**
 * RadioAirtimePanel.vue
 *
 * One radio's slice of the Airtime Utilization card: heading, legend, canvas
 * and summary. Rendering only. The parent owns fetching, bucketing, smoothing
 * and each radio’s Y scale. Touch inspection and keyboard selection stay inline
 * so they do not obstruct the chart or prevent page scrolling.
 */
import { ref, onMounted, onBeforeUnmount, watch, nextTick, computed } from 'vue';
import ChartCard from '@/components/ui/ChartCard.vue';
import { axisLabelDecimals, type UtilSample } from '@/composables/useAirtimeSeries';

defineOptions({ name: 'RadioAirtimePanel' });
const { t, locale } = useI18n();

const props = withDefaults(
  defineProps<{
    hours?: number;
    averageRx?: number;
    averageTx?: number;
    /** Radio id, shown as the heading when the node has more than one radio */
    radioId?: string | null;
    /** Frequency line, already formatted (e.g. "869.618 MHz") */
    frequency?: string | null;
    /** Modulation line, already formatted (e.g. "SF8 · 62.5 kHz · CR 4/8") */
    modulation?: string | null;
    /** Full modulation detail including preamble, used as tooltip and for readers */
    modulationDetail?: string | null;
    samples: UtilSample[];
    /** Full-scale percentage for this panel's own Y axis */
    yAxisMax: number;
    isLoading: boolean;
    isUpdating?: boolean;
    error?: string | null;
    errorKey?: string | null;
    status?: string;
    /** Shown inside the chart frame when this radio carried nothing */
    emptyMessage?: string;
    /** Sentence read by screen readers in place of the canvas */
    summary?: string;
  }>(),
  { hours: 24 },
);

const emit = defineEmits<{ retry: [] }>();

const cssVar = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return (
    window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  );
};

// Same two colours in every panel: the heading carries radio identity, so the
// lines keep meaning RX and TX rather than meaning "which radio".
const CHART_COLORS = {
  rx: cssVar('--color-secondary', 'violet'),
  tx: cssVar('--color-accent-red', 'tomato'),
} as const;

const getChartChrome = () => ({
  gridLine: cssVar('--color-border-subtle', 'lightgray'),
  axisLabel: cssVar('--color-text-muted', 'gray'),
});

const chartRef = ref<HTMLCanvasElement | null>(null);

/** Plot area of the last paint, so pointer positions map back onto samples. */
const geometry = ref<{
  leftMargin: number;
  padding: number;
  chartWidth: number;
  chartHeight: number;
  height: number;
} | null>(null);

const hoverIndex = ref<number | null>(null);
const inspectionIndex = ref<number | null>(null);
let touchStart: { x: number; y: number; moved: boolean } | null = null;
let resizeObserver: ResizeObserver | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
const inspectedSample = computed(() =>
  inspectionIndex.value === null ? null : props.samples[inspectionIndex.value],
);
const formatTime = (timestamp: number) =>
  new Date(timestamp * 1000).toLocaleTimeString(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const formatUtil = (value: number) =>
  value.toLocaleString(locale.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
const inspectionText = computed(() =>
  inspectedSample.value
    ? `${formatTime(inspectedSample.value.timestamp)} · RX ${formatUtil(inspectedSample.value.rxUtil)} · TX ${formatUtil(inspectedSample.value.txUtil)}`
    : '',
);
const tooltipClientX = ref(0);
const tooltipClientY = ref(0);
const tooltipFlipLeft = ref(false);

const hoveredSample = computed(() =>
  hoverIndex.value === null ? null : (props.samples[hoverIndex.value] ?? null),
);

const hoveredTime = computed(() => {
  if (!hoveredSample.value) return '';
  return new Date(hoveredSample.value.timestamp * 1000).toLocaleTimeString(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
});

const tooltipStyle = computed(() => ({
  position: 'fixed' as const,
  top: `${tooltipClientY.value + 14}px`,
  left: tooltipFlipLeft.value
    ? `${tooltipClientX.value - 150}px`
    : `${tooltipClientX.value + 14}px`,
  zIndex: 9999,
}));

const isInteractive = computed(() => !props.isLoading && !props.error && props.samples.length > 1);

const indexAt = (clientX: number): number | null => {
  const canvas = chartRef.value;
  const plot = geometry.value;
  if (!canvas || !plot || !isInteractive.value) return null;
  const fraction =
    (clientX - canvas.getBoundingClientRect().left - plot.leftMargin) / plot.chartWidth;
  return Math.round(Math.max(0, Math.min(1, fraction)) * (props.samples.length - 1));
};
const onPointerDown = (event: PointerEvent) => {
  if (event.pointerType === 'touch')
    touchStart = { x: event.clientX, y: event.clientY, moved: false };
};
const onPointerUp = (event: PointerEvent) => {
  if (
    event.pointerType === 'touch' &&
    touchStart &&
    !touchStart.moved &&
    Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) < 8
  ) {
    inspectionIndex.value = indexAt(event.clientX);
  }
  touchStart = null;
};
const onPointerCancel = () => {
  touchStart = null;
  hoverIndex.value = null;
};
const inspectFromSlider = (event: Event) => {
  inspectionIndex.value = Number((event.target as HTMLInputElement).value);
};

const onPointerMove = (event: PointerEvent) => {
  const canvas = chartRef.value;
  const plot = geometry.value;
  if (!canvas || !plot || !isInteractive.value) return;
  if (event.pointerType === 'touch') {
    if (touchStart && Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) >= 8)
      touchStart.moved = true;
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const fraction = (event.clientX - rect.left - plot.leftMargin) / plot.chartWidth;
  const index = Math.round(Math.max(0, Math.min(1, fraction)) * (props.samples.length - 1));

  hoverIndex.value = index;
  tooltipClientX.value = event.clientX;
  tooltipClientY.value = event.clientY;
  tooltipFlipLeft.value = event.clientX > window.innerWidth - 170;
};

const onPointerLeave = () => {
  hoverIndex.value = null;
};

const hasHeading = computed(() => Boolean(props.radioId));
const hasActivity = computed(() => props.samples.some((s) => s.rxUtil > 0 || s.txUtil > 0));
const canvasLabel = computed(() =>
  props.radioId
    ? t('airtime.canvasRadio', { radio: props.radioId })
    : t('airtime.canvas', { hours: props.hours }, props.hours),
);

const drawChart = () => {
  const canvas = chartRef.value;
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const container = canvas.parentElement;
  if (!container) return;

  const containerRect = container.getBoundingClientRect();
  const width = containerRect.width;
  const height = containerRect.height;
  if (width === 0 || height === 0) return;

  canvas.width = width * window.devicePixelRatio;
  canvas.height = height * window.devicePixelRatio;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

  const padding = 20;
  const leftMargin = 45; // Space for Y-axis labels

  ctx.clearRect(0, 0, width, height);

  const chrome = getChartChrome();

  if (props.isLoading) {
    ctx.fillStyle = chrome.axisLabel;
    ctx.font = '16px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(t('charts.loading'), width / 2, height / 2);
    return;
  }

  // Keep the axis drawn for an idle radio: an empty frame reads as "nothing
  // happened here", a blank box reads as "this is broken".
  const samples = props.samples;

  const chartWidth = width - leftMargin - padding;
  const plotBottom = height - 32; // Leave room for readable time labels.
  const chartHeight = plotBottom - padding;
  geometry.value = { leftMargin, padding, chartWidth, chartHeight, height };
  const displayRange = props.yAxisMax || 1;
  // Each panel scales to its own traffic, so the axis can be a fraction of a
  // percent; fixed whole-number labels would collapse to a column of zeros.
  const decimals = axisLabelDecimals(displayRange);

  ctx.strokeStyle = chrome.gridLine;
  ctx.lineWidth = 1;
  ctx.font = '10px system-ui';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 5; i++) {
    const y = padding + (chartHeight * i) / 5;
    ctx.beginPath();
    ctx.moveTo(leftMargin, y);
    ctx.lineTo(width - padding, y);
    ctx.stroke();

    const value = displayRange - (i / 5) * displayRange;
    ctx.fillStyle = chrome.axisLabel;
    ctx.fillText(`${value.toFixed(decimals)}%`, leftMargin - 5, y + 3);
  }

  for (let i = 0; i <= 6; i++) {
    const x = leftMargin + (chartWidth * i) / 6;
    ctx.beginPath();
    ctx.moveTo(x, padding);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();
  }

  if (samples.length < 2) return;
  ctx.fillStyle = chrome.axisLabel;
  for (const fraction of [0, 0.5, 1]) {
    const index = Math.round(fraction * (samples.length - 1));
    ctx.textAlign = fraction === 0 ? 'left' : fraction === 1 ? 'right' : 'center';
    ctx.fillText(
      formatTime(samples[index].timestamp),
      leftMargin + chartWidth * fraction,
      height - 8,
    );
  }

  const drawSeries = (key: 'rxUtil' | 'txUtil', color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    samples.forEach((point, index) => {
      const x = leftMargin + (chartWidth * index) / (samples.length - 1);
      const y = plotBottom - (Math.min(point[key], displayRange) / displayRange) * chartHeight;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };

  drawSeries('rxUtil', CHART_COLORS.rx);
  drawSeries('txUtil', CHART_COLORS.tx);

  const hovered = hoverIndex.value ?? inspectionIndex.value;
  if (hovered === null || hovered < 0 || hovered >= samples.length) return;

  // Readout crosshair: the axis has no time labels, so the only way to ask
  // "when was that peak" is to point at it.
  const x = leftMargin + (chartWidth * hovered) / (samples.length - 1);
  ctx.strokeStyle = chrome.axisLabel;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, padding);
  ctx.lineTo(x, plotBottom);
  ctx.stroke();

  for (const [key, color] of [
    ['rxUtil', CHART_COLORS.rx],
    ['txUtil', CHART_COLORS.tx],
  ] as const) {
    const value = Math.min(samples[hovered][key], displayRange);
    const y = plotBottom - (value / displayRange) * chartHeight;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
};

watch(
  () => [props.samples, props.yAxisMax, props.isLoading, locale.value] as const,
  () => nextTick(() => drawChart()),
);

// Redraw for the crosshair alone: repainting ~480 points costs less than
// keeping a second overlay canvas in sync with the series.
watch([hoverIndex, inspectionIndex], () => drawChart());

// A refresh can shorten the series out from under a held pointer.
watch(
  () => props.samples,
  () => {
    hoverIndex.value = null;
    inspectionIndex.value = null;
  },
);

onMounted(() => {
  nextTick(() => {
    drawChart();
    // Second pass once fonts and the grid have settled the container width.
    settleTimer = setTimeout(() => drawChart(), 100);
    if (typeof ResizeObserver !== 'undefined' && chartRef.value?.parentElement) {
      resizeObserver = new ResizeObserver(drawChart);
      resizeObserver.observe(chartRef.value.parentElement);
    }
  });
  window.addEventListener('resize', drawChart);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', drawChart);
  resizeObserver?.disconnect();
  if (settleTimer) clearTimeout(settleTimer);
});

defineExpose({ drawChart });
</script>

<template>
  <section class="flex flex-col">
    <header v-if="hasHeading" class="mb-2">
      <h4 class="text-content-primary text-sm lg:text-base font-semibold">
        {{ radioId }}<span v-if="frequency"> · {{ frequency }}</span>
      </h4>
      <p
        v-if="modulation"
        class="text-content-secondary dark:text-content-muted text-xs"
        :title="modulationDetail ?? undefined"
      >
        {{ modulation }}
      </p>
      <p v-else class="text-content-secondary dark:text-content-muted text-xs">
        {{ t('airtime.profileUnavailable') }}
      </p>
    </header>

    <div
      v-if="!isLoading && !error && averageRx != null && averageTx != null"
      class="mb-3 grid grid-cols-2 gap-3 lg:hidden"
    >
      <div>
        <p class="text-xs text-content-muted">{{ t('airtime.averageRx') }}</p>
        <p class="mt-1 text-2xl font-semibold tabular-nums text-accent-purple">
          {{ formatUtil(averageRx) }}
        </p>
      </div>
      <div>
        <p class="text-xs text-content-muted">{{ t('airtime.averageTx') }}</p>
        <p class="mt-1 text-2xl font-semibold tabular-nums text-accent-red">
          {{ formatUtil(averageTx) }}
        </p>
      </div>
    </div>
    <div class="hidden lg:flex items-center gap-4 lg:gap-6 mb-3 lg:mb-4">
      <div class="flex items-center gap-2">
        <div class="w-5 lg:w-7 h-2 rounded bg-accent-purple"></div>
        <span class="text-content-secondary dark:text-content-primary text-xs lg:text-sm">{{
          t('airtime.rxUtil')
        }}</span>
      </div>
      <div class="flex items-center gap-2">
        <div class="w-5 lg:w-7 h-2 rounded bg-accent-red"></div>
        <span class="text-content-secondary dark:text-content-primary text-xs lg:text-sm">{{
          t('airtime.txUtil')
        }}</span>
      </div>
    </div>

    <ChartCard
      class="h-44 lg:h-48"
      :is-loading="isLoading"
      :is-updating="isUpdating"
      :error="error"
      :error-key="errorKey"
      :status="status"
      @retry="emit('retry')"
    >
      <canvas
        ref="chartRef"
        class="absolute inset-0 w-full h-full"
        :class="isInteractive ? 'cursor-crosshair' : ''"
        role="img"
        :aria-label="canvasLabel"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointermove="onPointerMove"
        @pointerleave="onPointerLeave"
        @pointercancel="onPointerCancel"
      ></canvas>
      <p class="sr-only">{{ summary }}</p>
      <p
        v-if="!isLoading && !error && !hasActivity"
        class="absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-content-muted pointer-events-none"
      >
        {{ emptyMessage ?? t('airtime.empty', { hours }, hours) }}
      </p>
    </ChartCard>

    <div v-if="isInteractive" class="mt-2">
      <p
        v-if="inspectedSample"
        data-testid="airtime-readout"
        class="flex flex-wrap items-center justify-between gap-x-3 text-xs text-content-primary"
      >
        <span>{{ inspectionText }}</span>
        <button type="button" class="min-h-11 text-primary" @click="inspectionIndex = null">
          {{ t('airtime.clearPoint') }}
        </button>
      </p>
      <label class="block text-xs text-content-muted">
        {{ t('airtime.inspectTime') }}
        <input
          type="range"
          min="0"
          :max="samples.length - 1"
          step="1"
          :value="inspectionIndex ?? samples.length - 1"
          :aria-valuetext="inspectionText || undefined"
          class="block min-h-11 w-full accent-primary"
          @input="inspectFromSlider"
        />
      </label>
    </div>

    <!-- Teleported so the panel's own bounds cannot clip it -->
    <Teleport to="body">
      <div
        v-if="hoveredSample"
        class="pointer-events-none rounded border border-stroke-subtle bg-surface-elevated px-2.5 py-2 text-sm leading-snug whitespace-nowrap text-content-primary shadow-lg dark:border-white/opacity-medium dark:bg-surface-elevated"
        :style="tooltipStyle"
      >
        <div class="text-content-secondary dark:text-content-muted text-xs">
          <span v-if="radioId">{{ radioId }} · </span>{{ hoveredTime }}
        </div>
        <div class="mt-1 flex items-center gap-2">
          <span class="h-2 w-3 rounded bg-accent-purple"></span>
          <span>Rx {{ hoveredSample.rxUtil.toFixed(2) }}%</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="h-2 w-3 rounded bg-accent-red"></span>
          <span>Tx {{ hoveredSample.txUtil.toFixed(2) }}%</span>
        </div>
      </div>
    </Teleport>

    <slot name="summary" />
  </section>
</template>

<style scoped>
canvas {
  width: 100%;
  height: 100%;
}
</style>
