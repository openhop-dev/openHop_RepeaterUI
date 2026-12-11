<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { CONSTELLATIONS, signalFraction, skyPlotPoint, type SatelliteView } from '@/utils/gnss';
import { CONSTELLATION_COLOR } from './palette';

defineOptions({ name: 'GnssSkyPlot' });

const props = defineProps<{
  satellites: SatelliteView[];
  selectedKey: string | null;
}>();
const emit = defineEmits<{ 'update:selectedKey': [key: string | null] }>();
const { t, n } = useI18n();

// The horizon is the outer ring; the zenith is the centre. North is up and
// east is right, as on a map (the view looking down on the receiver).
const HORIZON = 88;
const LABEL_WIDTH = 13;
const LABEL_HEIGHT = 7;
const rings = [
  { elevation: 0, radius: HORIZON },
  { elevation: 30, radius: (HORIZON * 2) / 3 },
  { elevation: 60, radius: HORIZON / 3 },
];
const spokes = [0, 30, 60, 90, 120, 150].map((angle) => {
  const a = (angle * Math.PI) / 180;
  return {
    angle,
    x1: Math.sin(a) * HORIZON,
    y1: -Math.cos(a) * HORIZON,
    x2: -Math.sin(a) * HORIZON,
    y2: Math.cos(a) * HORIZON,
    major: angle % 90 === 0,
  };
});
const cardinals = computed(() => [
  { text: t('screens.GPSDiagnostics.compass_n'), x: 0, y: -HORIZON - 7 },
  { text: t('screens.GPSDiagnostics.compass_e'), x: HORIZON + 8, y: 0 },
  { text: t('screens.GPSDiagnostics.compass_s'), x: 0, y: HORIZON + 8 },
  { text: t('screens.GPSDiagnostics.compass_w'), x: -HORIZON - 8, y: 0 },
]);

const marks = computed(() => {
  const list = props.satellites
    .filter((satellite) => satellite.plottable)
    .map((satellite) => {
      const point = skyPlotPoint(satellite.azimuth ?? 0, satellite.elevation ?? 0, HORIZON);
      const radius = 2.4 + signalFraction(satellite.snr) * 2.4;
      // Keep the label inside the plot: flip it to the left on the east edge.
      const flip = point.x > HORIZON * 0.55;
      return {
        satellite,
        x: point.x,
        y: point.y,
        radius,
        labelX: point.x + (flip ? -radius - 2 : radius + 2),
        anchor: flip ? 'end' : 'start',
        labelled: true,
        description: describe(satellite),
      };
    });

  // Where satellites crowd together only the most useful names are written;
  // the rest appear when their satellite is selected.
  const byImportance = [...list].sort(
    (a, b) =>
      Number(b.satellite.key === props.selectedKey) - Number(a.satellite.key === props.selectedKey) ||
      Number(b.satellite.used === true) - Number(a.satellite.used === true) ||
      (b.satellite.snr ?? -1) - (a.satellite.snr ?? -1),
  );
  const boxLeft = (mark: (typeof list)[number]) => (mark.anchor === 'end' ? mark.labelX - LABEL_WIDTH : mark.labelX);
  byImportance.forEach((mark, index) => {
    if (mark.satellite.key === props.selectedKey) return;
    const left = boxLeft(mark);
    mark.labelled = !byImportance.slice(0, index).some(
      (placed) =>
        placed.labelled &&
        Math.abs(boxLeft(placed) - left) < LABEL_WIDTH &&
        Math.abs(placed.y - mark.y) < LABEL_HEIGHT,
    );
  });

  // Draw strong, used satellites last so they sit on top.
  return list.sort(
    (a, b) =>
      Number(a.satellite.used === true) - Number(b.satellite.used === true) ||
      (a.satellite.snr ?? -1) - (b.satellite.snr ?? -1),
  );
});

function describe(satellite: SatelliteView): string {
  const system = CONSTELLATIONS[satellite.constellation].name || t('screens.GPSDiagnostics.unknown_system');
  const membership =
    satellite.used === null
      ? t('screens.GPSDiagnostics.membership_unknown')
      : satellite.used
        ? t('screens.GPSDiagnostics.used_in_fix')
        : t('screens.GPSDiagnostics.in_view');
  const signal =
    satellite.snr === null
      ? t('screens.GPSDiagnostics.not_tracked')
      : t('screens.GPSDiagnostics.value_db', { value: n(satellite.snr, { maximumFractionDigits: 1 }) });
  return t('screens.GPSDiagnostics.satellite_description', {
    label: satellite.label,
    system,
    membership,
    elevation: n(satellite.elevation ?? 0, { maximumFractionDigits: 0 }),
    azimuth: n(satellite.azimuth ?? 0, { maximumFractionDigits: 0 }),
    signal,
  });
}

const toggle = (key: string) => emit('update:selectedKey', props.selectedKey === key ? null : key);
</script>

<template>
  <svg
    class="sky-plot"
    viewBox="-108 -108 216 216"
    role="group"
    :aria-label="t('screens.GPSDiagnostics.sky_plot_aria_label', { count: marks.length })"
  >
    <circle class="sky-disc" :r="HORIZON" />
    <g aria-hidden="true">
      <line
        v-for="spoke in spokes"
        :key="spoke.angle"
        class="sky-spoke"
        :class="{ 'sky-spoke-major': spoke.major }"
        :x1="spoke.x1"
        :y1="spoke.y1"
        :x2="spoke.x2"
        :y2="spoke.y2"
      />
      <circle
        v-for="ring in rings"
        :key="ring.elevation"
        class="sky-ring"
        :class="{ 'sky-ring-horizon': ring.elevation === 0 }"
        :r="ring.radius"
      />
      <text
        v-for="ring in rings.slice(1)"
        :key="`label-${ring.elevation}`"
        class="sky-ring-label"
        :x="3"
        :y="-ring.radius - 2.5"
      >{{ t('screens.GPSDiagnostics.value_degrees', { value: ring.elevation }) }}</text>
      <text
        v-for="cardinal in cardinals"
        :key="cardinal.text"
        class="sky-cardinal"
        :x="cardinal.x"
        :y="cardinal.y"
      >{{ cardinal.text }}</text>
    </g>

    <g
      v-for="mark in marks"
      :key="mark.satellite.key"
      class="sky-sat"
      :class="{
        'sky-sat-used': mark.satellite.used === true,
        'sky-sat-unknown': mark.satellite.used === null,
        'sky-sat-selected': mark.satellite.key === selectedKey,
        'sky-sat-dim': selectedKey !== null && mark.satellite.key !== selectedKey,
      }"
      :style="{ '--gnss-color': CONSTELLATION_COLOR[mark.satellite.constellation] }"
      role="button"
      tabindex="0"
      :aria-pressed="mark.satellite.key === selectedKey"
      :aria-label="mark.description"
      @click="toggle(mark.satellite.key)"
      @keydown.enter.prevent="toggle(mark.satellite.key)"
      @keydown.space.prevent="toggle(mark.satellite.key)"
    >
      <!-- A generous invisible target for fingers. -->
      <circle class="sky-sat-hit" :cx="mark.x" :cy="mark.y" r="11" />
      <circle
        v-if="mark.satellite.key === selectedKey"
        class="sky-sat-ring"
        :cx="mark.x"
        :cy="mark.y"
        :r="mark.radius + 2.6"
      />
      <circle class="sky-sat-dot" :cx="mark.x" :cy="mark.y" :r="mark.radius" />
      <text v-if="mark.labelled" class="sky-sat-label" :x="mark.labelX" :y="mark.y" :text-anchor="mark.anchor">
        {{ mark.satellite.label }}
      </text>
    </g>

    <text v-if="marks.length === 0" class="sky-empty" x="0" y="0">
      {{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}
    </text>
  </svg>
</template>

<style scoped>
.sky-plot {
  display: block;
  width: 100%;
  max-width: 26rem;
  height: auto;
  margin: 0 auto;
  /* Same dark sky as the globe, so system colours read the same in both. */
  --gnss-space: color-mix(in srgb, var(--color-background) 62%, black);
  user-select: none;
}

html:not(.dark) .sky-plot {
  --gnss-space: color-mix(in srgb, var(--color-primary) 9%, black);
}

.sky-disc {
  fill: var(--gnss-space);
}

.sky-ring,
.sky-spoke {
  fill: none;
  stroke: color-mix(in srgb, var(--color-primary) 26%, transparent);
  stroke-width: 0.5;
  vector-effect: non-scaling-stroke;
}

.sky-spoke-major {
  stroke: color-mix(in srgb, var(--color-primary) 42%, transparent);
}

.sky-ring-horizon {
  stroke: color-mix(in srgb, var(--color-primary) 70%, transparent);
  stroke-width: 1;
}

.sky-ring-label {
  fill: rgba(255, 255, 255, 0.45);
  font-size: 6px;
  font-variant-numeric: tabular-nums;
}

.sky-cardinal {
  fill: var(--color-text-secondary);
  font-size: 8px;
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
}

.sky-sat {
  cursor: pointer;
  outline: none;
  transition: opacity 0.2s ease;
}

.sky-sat-hit {
  fill: transparent;
}

.sky-sat-dot {
  fill: var(--gnss-space);
  stroke: var(--gnss-color);
  stroke-width: 1.2;
  transition: cx 0.6s ease, cy 0.6s ease, r 0.4s ease;
}

.sky-sat-used .sky-sat-dot {
  fill: var(--gnss-color);
}

.sky-sat-unknown .sky-sat-dot {
  stroke-dasharray: 1.4 1.2;
}

.sky-sat-label {
  fill: rgba(255, 255, 255, 0.78);
  font-size: 5.6px;
  font-weight: 600;
  dominant-baseline: central;
  paint-order: stroke;
  stroke: var(--gnss-space);
  stroke-width: 2px;
  transition: x 0.6s ease, y 0.6s ease;
}

.sky-sat-ring {
  fill: none;
  stroke: rgba(255, 255, 255, 0.9);
  stroke-width: 1;
}

.sky-sat-selected .sky-sat-label {
  fill: rgba(255, 255, 255, 1);
  font-weight: 700;
}

.sky-sat-dim {
  opacity: 0.45;
}

.sky-sat:focus-visible .sky-sat-hit {
  stroke: var(--color-primary);
  stroke-width: 1.2;
}

.sky-empty {
  fill: rgba(255, 255, 255, 0.5);
  font-size: 8px;
  text-anchor: middle;
  dominant-baseline: central;
}

@media (prefers-reduced-motion: reduce) {
  .sky-sat,
  .sky-sat-dot,
  .sky-sat-label {
    transition: none;
  }
}
</style>
