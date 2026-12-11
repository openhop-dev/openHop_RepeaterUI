<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  CONSTELLATIONS,
  SIGNAL_SCALE_MAX,
  signalFraction,
  type SatelliteView,
} from '@/utils/gnss';
import { CONSTELLATION_COLOR } from './palette';

defineOptions({ name: 'GnssSignalChart' });

const props = defineProps<{
  satellites: SatelliteView[];
  selectedKey: string | null;
}>();
const emit = defineEmits<{ 'update:selectedKey': [key: string | null] }>();
const { t, n } = useI18n();

// Reference lines at the usual reading of a GSV signal level:
// 30 is usable, 40 is strong.
const guides = [20, 30, 40].map((level) => ({ level, bottom: (level / SIGNAL_SCALE_MAX) * 100 }));

const bars = computed(() =>
  props.satellites.map((satellite) => {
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
    return {
      satellite,
      height: satellite.snr === null ? 0 : Math.max(3, signalFraction(satellite.snr) * 100),
      value: satellite.snr === null ? '' : n(satellite.snr, { maximumFractionDigits: 0 }),
      description: `${satellite.label}, ${system}, ${membership}, ${signal}`,
    };
  }),
);

const toggle = (key: string) => emit('update:selectedKey', props.selectedKey === key ? null : key);
</script>

<template>
  <div class="signal-chart">
    <div class="signal-scale" aria-hidden="true">
      <span v-for="guide in guides" :key="guide.level" :style="{ bottom: `${guide.bottom}%` }">{{ guide.level }}</span>
    </div>
    <div class="signal-scroll">
      <div class="signal-plot" role="group" :aria-label="t('screens.GPSDiagnostics.signal_chart_aria_label')">
        <div
          v-for="guide in guides"
          :key="guide.level"
          class="signal-guide"
          :style="{ '--level': guide.level / SIGNAL_SCALE_MAX }"
          aria-hidden="true"
        ></div>
        <button
          v-for="bar in bars"
          :key="bar.satellite.key"
          type="button"
          class="signal-column"
          :class="{
            'signal-column-used': bar.satellite.used === true,
            'signal-column-unknown': bar.satellite.used === null,
            'signal-column-selected': bar.satellite.key === selectedKey,
            'signal-column-dim': selectedKey !== null && bar.satellite.key !== selectedKey,
          }"
          :style="{ '--gnss-color': CONSTELLATION_COLOR[bar.satellite.constellation] }"
          :aria-pressed="bar.satellite.key === selectedKey"
          :aria-label="bar.description"
          @click="toggle(bar.satellite.key)"
        >
          <span class="signal-track" aria-hidden="true">
            <span class="signal-value" :style="{ bottom: `${bar.height}%` }">{{ bar.value }}</span>
            <span class="signal-bar" :style="{ height: `${bar.height}%` }"></span>
          </span>
          <span class="signal-label" aria-hidden="true">{{ bar.satellite.label }}</span>
        </button>
        <p v-if="bars.length === 0" class="signal-empty">
          {{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.signal-chart {
  display: flex;
  gap: 0.375rem;
  min-width: 0;
}

.signal-scale {
  position: relative;
  flex: none;
  width: 1.25rem;
  /* Matches the plot's track: total height minus the label row. */
  height: 9.5rem;
  color: var(--color-text-muted);
  font-size: 0.625rem;
  font-variant-numeric: tabular-nums;
}

.signal-scale > span {
  position: absolute;
  right: 0;
  transform: translateY(50%);
}

.signal-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.signal-plot {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 1px;
  min-width: min-content;
  height: 11rem;
}

.signal-guide {
  position: absolute;
  left: 0;
  right: 0;
  /* Measured within the track, which sits above the 1.5rem label row. */
  bottom: calc(1.5rem + (100% - 1.5rem) * var(--level));
  border-top: 1px dashed var(--color-border-subtle);
  pointer-events: none;
}

.signal-column {
  flex: 1 0 1.375rem;
  max-width: 2.75rem;
  display: flex;
  flex-direction: column;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  transition: opacity 0.2s ease;
}

.signal-track {
  position: relative;
  flex: 1;
  display: block;
  border-radius: 4px 4px 0 0;
}

.signal-bar {
  position: absolute;
  left: 15%;
  right: 15%;
  bottom: 0;
  border: 1.5px solid var(--gnss-color);
  border-bottom: 0;
  border-radius: 3px 3px 0 0;
  /* Hollow: in view but not part of the fix. */
  background: color-mix(in srgb, var(--gnss-color) 14%, transparent);
  transition: height 0.45s ease;
}

.signal-column-used .signal-bar {
  background: var(--gnss-color);
}

.signal-column-unknown .signal-bar {
  border-style: dashed;
}

.signal-value {
  position: absolute;
  left: 0;
  right: 0;
  padding-bottom: 2px;
  color: var(--color-text-secondary);
  font-size: 0.625rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  text-align: center;
  transition: bottom 0.45s ease;
}

.signal-label {
  flex: none;
  height: 1.5rem;
  display: grid;
  place-items: center;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-muted);
  font-size: 0.625rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.signal-column-used .signal-label {
  color: var(--color-text-primary);
}

.signal-column:hover .signal-track,
.signal-column-selected .signal-track {
  background: color-mix(in srgb, var(--gnss-color) 12%, transparent);
}

.signal-column-selected .signal-label {
  color: var(--color-heading);
  border-top-color: var(--gnss-color);
  box-shadow: inset 0 2px 0 var(--gnss-color);
}

.signal-column-dim {
  opacity: 0.5;
}

.signal-column:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
  border-radius: 4px;
}

.signal-empty {
  position: absolute;
  inset: 0 0 1.5rem;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

@media (prefers-reduced-motion: reduce) {
  .signal-column,
  .signal-bar,
  .signal-value {
    transition: none;
  }
}
</style>
