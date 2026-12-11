<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { LocateFixed, Maximize2, Minimize2, Minus, Orbit, Plus, X } from '@lucide/vue';
import Spinner from '@/components/ui/Spinner.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import landTextureUrl from '@/assets/gps/land-sdf.png';
import {
  CONSTELLATIONS,
  signalFraction,
  sunDirection,
  type SatelliteView,
} from '@/utils/gnss';
import { CONSTELLATION_COLOR, resolveCssColor, type Rgb } from './palette';
import type { GlobeEngine, GlobeLabel, GlobeQuality } from './globe/engine';

defineOptions({ name: 'GnssGlobe' });

const props = withDefaults(
  defineProps<{
    satellites: SatelliteView[];
    /** `approximate` marks a position that is not a current fix; `label` names what it is. */
    receiver: { latitude: number; longitude: number; approximate: boolean; label?: string } | null;
    /** Receiver UTC for the day/night line; the browser clock is used when null. */
    time: Date | null;
    selectedKey: string | null;
    /** Dim the scene when the data is no longer current. */
    stale?: boolean;
    quality?: GlobeQuality | 'auto';
  }>(),
  { stale: false, quality: 'auto' },
);

const emit = defineEmits<{
  'update:selectedKey': [key: string | null];
  /** False once WebGL is unavailable, so the parent can lead with the sky plot. */
  available: [available: boolean];
}>();

const { t, n } = useI18n();

type GlobeState = 'loading' | 'ready' | 'lost' | 'failed';
const state = ref<GlobeState>('loading');
const stageRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const probeRef = ref<HTMLElement | null>(null);
const closeButtonRef = ref<HTMLElement | null>(null);
const expanded = ref(false);
const trueScale = ref(false);
const hoveredKey = ref<string | null>(null);
const zoomHint = ref(false);
const coarsePointer = ref(false);
const hintId = useId();

const engine = shallowRef<GlobeEngine | null>(null);
let disposed = false;
let intersecting = true;
let zoomHintTimer: ReturnType<typeof setTimeout> | null = null;
let lostTimer: ReturnType<typeof setTimeout> | null = null;
let sunTimer: ReturnType<typeof setInterval> | null = null;
let intersectionObserver: IntersectionObserver | null = null;
let themeObserver: MutationObserver | null = null;
let motionQuery: MediaQueryList | null = null;

const plottable = computed(() => props.satellites.filter((satellite) => satellite.plottable));
const focusKey = computed(() => props.selectedKey ?? hoveredKey.value);
const focusSatellite = computed(
  () => plottable.value.find((satellite) => satellite.key === focusKey.value) ?? null,
);

// ── Labels: plain HTML positioned by the engine, so text stays crisp and themed ──
const labelElements = new Map<string, HTMLElement>();
const receiverLabelRef = ref<HTMLElement | null>(null);
const setLabelElement = (key: string, element: unknown) => {
  if (element instanceof HTMLElement) labelElements.set(key, element);
  else labelElements.delete(key);
};
const placeLabel = (element: HTMLElement | null | undefined, label: Readonly<GlobeLabel>) => {
  if (!element) return;
  if (!label.visible) {
    if (element.dataset.shown !== '0') {
      element.dataset.shown = '0';
      element.style.opacity = '0';
    }
    return;
  }
  element.dataset.shown = '1';
  element.style.opacity = '';
  element.style.transform = label.flip
    ? `translate3d(${Math.round(label.x - 10)}px, ${Math.round(label.y - 22)}px, 0) translateX(-100%)`
    : `translate3d(${Math.round(label.x + 10)}px, ${Math.round(label.y - 22)}px, 0)`;
};
const onLabels = (labels: readonly GlobeLabel[], receiver: Readonly<GlobeLabel>) => {
  for (const label of labels) placeLabel(labelElements.get(label.key), label);
  placeLabel(receiverLabelRef.value, receiver);
};

// ── Palette: every colour comes from the active theme's tokens ───────────────
const color = (expression: string, fallback: Rgb): Rgb =>
  probeRef.value ? resolveCssColor(probeRef.value, expression, fallback) : fallback;

const pushPalette = () => {
  const instance = engine.value;
  if (!instance) return;
  instance.setPalette({
    space: color('var(--gnss-space)', [0.01, 0.02, 0.04]),
    ocean: color('var(--gnss-ocean)', [0.03, 0.07, 0.14]),
    land: color('var(--gnss-land)', [0.12, 0.22, 0.3]),
    line: color('var(--color-primary)', [0.4, 0.65, 1]),
    atmosphere: color('var(--color-primary)', [0.4, 0.65, 1]),
    beacon: props.receiver?.approximate
      ? color('var(--color-accent-amber)', [1, 0.75, 0.2])
      : color('var(--color-accent-green)', [0.3, 0.9, 0.5]),
  });
};

const pushSatellites = () => {
  const instance = engine.value;
  if (!instance) return;
  const colors = new Map<string, Rgb>();
  instance.setSatellites(
    plottable.value.map((satellite) => {
      let rgb = colors.get(satellite.constellation);
      if (!rgb) {
        rgb = color(CONSTELLATION_COLOR[satellite.constellation], [0.5, 0.7, 1]);
        colors.set(satellite.constellation, rgb);
      }
      return {
        key: satellite.key,
        azimuth: satellite.azimuth ?? 0,
        elevation: satellite.elevation ?? 0,
        orbitRadius: CONSTELLATIONS[satellite.constellation].orbitRadius,
        color: rgb,
        strength: signalFraction(satellite.snr),
        style: satellite.used === null ? 'unknown' : satellite.used ? 'used' : 'view',
      };
    }),
  );
};

const pushReceiver = () => engine.value?.setReceiver(props.receiver);
const pushSun = () => engine.value?.setSun(sunDirection(props.time ?? new Date()));
const pushActive = () =>
  engine.value?.setActive(intersecting && document.visibilityState === 'visible');

const pushAll = () => {
  pushPalette();
  pushReceiver();
  pushSatellites();
  pushSun();
  engine.value?.setSelected(props.selectedKey);
  engine.value?.setTrueScale(trueScale.value);
  engine.value?.setImmersive(expanded.value);
  pushActive();
};

const fail = () => {
  state.value = 'failed';
  engine.value?.dispose();
  engine.value = null;
  emit('available', false);
};

const startEngine = async () => {
  const canvas = canvasRef.value;
  const stage = stageRef.value;
  if (!canvas || !stage || engine.value || disposed) return;
  try {
    // three.js and the shaders load only when the globe is actually shown.
    const { createGlobeEngine } = await import('./globe/engine');
    if (disposed) return;
    engine.value = createGlobeEngine({
      canvas,
      stage,
      landTextureUrl,
      quality: props.quality,
      reducedMotion: motionQuery?.matches ?? false,
      coarsePointer: coarsePointer.value,
      callbacks: {
        onLabels,
        onHover: (key) => {
          hoveredKey.value = key;
        },
        onSelect: (key) => emit('update:selectedKey', key === props.selectedKey ? null : key),
        onZoomHint: () => {
          zoomHint.value = true;
          if (zoomHintTimer) clearTimeout(zoomHintTimer);
          zoomHintTimer = setTimeout(() => {
            zoomHint.value = false;
          }, 1800);
        },
        onContextLost: () => {
          state.value = 'lost';
          // Browsers usually restore a lost context within a moment. If this
          // one does not come back, stop waiting and show the sky plot.
          if (lostTimer) clearTimeout(lostTimer);
          lostTimer = setTimeout(() => {
            if (state.value === 'lost') fail();
          }, 6000);
        },
        onContextRestored: () => {
          if (lostTimer) clearTimeout(lostTimer);
          state.value = 'ready';
          pushAll();
        },
      },
    });
    state.value = 'ready';
    emit('available', true);
    pushAll();
  } catch (error) {
    console.warn('GPS globe unavailable; showing the sky plot instead', error);
    fail();
  }
};

watch(plottable, pushSatellites);
watch(
  () => props.receiver,
  (next, previous) => {
    pushReceiver();
    if (next?.approximate !== previous?.approximate) pushPalette();
  },
);
watch(() => props.selectedKey, (key) => engine.value?.setSelected(key));
watch(hoveredKey, (key) => engine.value?.setHovered(key));
watch(trueScale, (enabled) => engine.value?.setTrueScale(enabled));
watch(expanded, (enabled) => engine.value?.setImmersive(enabled));
watch(
  () => props.time?.getTime() ?? null,
  (now, before) => {
    // The sun moves a quarter of a degree a minute; no need to follow every snapshot.
    if (now === null || before === null || Math.abs(now - before) > 30_000) pushSun();
  },
);

useDialogFocus(expanded, stageRef, () => { expanded.value = false; }, closeButtonRef);

const onVisibilityChange = () => pushActive();
const onMotionChange = (event: MediaQueryListEvent) => engine.value?.setReducedMotion(event.matches);

onMounted(() => {
  coarsePointer.value = window.matchMedia('(pointer: coarse)').matches;
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', onMotionChange);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Colours are read from the theme, so follow theme switches.
  themeObserver = new MutationObserver(() => {
    pushPalette();
    pushSatellites();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  });

  if (stageRef.value && typeof IntersectionObserver !== 'undefined') {
    // Start the renderer the first time the globe is on screen, and pause it
    // whenever it is scrolled away or its tab is hidden.
    intersectionObserver = new IntersectionObserver((entries) => {
      intersecting = entries.some((entry) => entry.isIntersecting);
      if (intersecting && !engine.value && state.value === 'loading') void startEngine();
      pushActive();
    });
    intersectionObserver.observe(stageRef.value);
  } else {
    void startEngine();
  }
  sunTimer = setInterval(pushSun, 60_000);
});

onBeforeUnmount(() => {
  disposed = true;
  if (zoomHintTimer) clearTimeout(zoomHintTimer);
  if (lostTimer) clearTimeout(lostTimer);
  if (sunTimer) clearInterval(sunTimer);
  intersectionObserver?.disconnect();
  themeObserver?.disconnect();
  motionQuery?.removeEventListener('change', onMotionChange);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  labelElements.clear();
  engine.value?.dispose();
  engine.value = null;
});

const signalText = (snr: number | null) =>
  snr === null
    ? t('screens.GPSDiagnostics.not_tracked')
    : t('screens.GPSDiagnostics.value_db', { value: n(snr, { maximumFractionDigits: 1 }) });
const degreesText = (value: number | null) =>
  value === null
    ? t('screens.GPSDiagnostics.not_available')
    : t('screens.GPSDiagnostics.value_degrees', { value: n(value, { maximumFractionDigits: 0 }) });
const membershipText = (used: boolean | null) =>
  used === null
    ? t('screens.GPSDiagnostics.membership_unknown')
    : used
      ? t('screens.GPSDiagnostics.used_in_fix')
      : t('screens.GPSDiagnostics.in_view');

const canvasLabel = computed(() =>
  t('screens.GPSDiagnostics.globe_aria_label', { count: plottable.value.length }),
);
// Phones zoom with a pinch, so the buttons only take space in the full view there.
const showZoomButtons = computed(() => expanded.value || !coarsePointer.value);
const interactionHint = computed(() => {
  if (zoomHint.value) return t('screens.GPSDiagnostics.hint_zoom_modifier');
  if (expanded.value) {
    return coarsePointer.value
      ? t('screens.GPSDiagnostics.hint_expanded_touch')
      : t('screens.GPSDiagnostics.hint_expanded');
  }
  return coarsePointer.value
    ? t('screens.GPSDiagnostics.hint_touch')
    : t('screens.GPSDiagnostics.hint_mouse');
});
</script>

<template>
  <div class="globe-root">
  <div class="globe-slot" :class="{ 'globe-slot-fallback': state === 'failed' }">
    <Teleport to="body" :disabled="!expanded">
      <div
        ref="stageRef"
        class="globe-stage"
        :class="{
          'globe-stage-expanded': expanded,
          'globe-stage-stale': stale,
          'globe-stage-fallback': state === 'failed',
        }"
        :role="expanded ? 'dialog' : undefined"
        :aria-modal="expanded ? 'true' : undefined"
        :aria-label="expanded ? t('screens.GPSDiagnostics.satellite_globe') : undefined"
      >
        <span ref="probeRef" class="globe-probe" aria-hidden="true"></span>

        <canvas
          v-show="state !== 'failed'"
          ref="canvasRef"
          class="globe-canvas"
          tabindex="0"
          role="application"
          :aria-label="canvasLabel"
          :aria-describedby="hintId"
        ></canvas>
        <p :id="hintId" class="sr-only">{{ t('screens.GPSDiagnostics.hint_keyboard') }}</p>

        <div v-if="state === 'loading'" class="globe-center">
          <Spinner />
        </div>
        <div v-else-if="state === 'lost'" class="globe-center" role="status">
          <Spinner size="sm" color="white" />
          <span class="text-on-dark-secondary text-ui-caption">{{ t('screens.GPSDiagnostics.globe_restoring') }}</span>
        </div>
        <div v-else-if="state === 'failed'" class="globe-fallback">
          <slot name="fallback" />
          <p class="text-on-dark-muted text-ui-caption text-center">
            {{ t('screens.GPSDiagnostics.globe_unavailable') }}
          </p>
        </div>

        <template v-if="state !== 'failed'">
          <div class="globe-labels" aria-hidden="true">
            <span
              v-for="satellite in plottable"
              :key="satellite.key"
              :ref="(element) => setLabelElement(satellite.key, element)"
              class="globe-label"
              :class="{
                'globe-label-focus': satellite.key === focusKey,
                'globe-label-used': satellite.used === true,
              }"
              :style="{ '--gnss-color': CONSTELLATION_COLOR[satellite.constellation] }"
            >{{ satellite.label }}</span>
            <span
              v-show="receiver"
              ref="receiverLabelRef"
              class="globe-label globe-label-receiver"
              :class="{ 'globe-label-approximate': receiver?.approximate }"
            >{{ receiver?.label ?? t('screens.GPSDiagnostics.receiver') }}</span>
          </div>

          <div class="globe-hud globe-hud-top-left">
            <slot name="status" />
          </div>

          <div class="globe-hud globe-hud-top-right" role="group" :aria-label="t('screens.GPSDiagnostics.globe_controls')">
            <button
              v-if="expanded"
              ref="closeButtonRef"
              type="button"
              class="globe-button"
              :aria-label="t('screens.GPSDiagnostics.exit_full_view')"
              :title="t('screens.GPSDiagnostics.exit_full_view')"
              @click="expanded = false"
            >
              <Minimize2 class="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              v-else
              type="button"
              class="globe-button"
              :aria-label="t('screens.GPSDiagnostics.full_view')"
              :title="t('screens.GPSDiagnostics.full_view')"
              @click="expanded = true"
            >
              <Maximize2 class="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="globe-button"
              :class="{ 'globe-button-on': trueScale }"
              :aria-pressed="trueScale"
              :aria-label="t('screens.GPSDiagnostics.true_scale')"
              :title="t('screens.GPSDiagnostics.true_scale')"
              @click="trueScale = !trueScale"
            >
              <Orbit class="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="globe-button"
              :aria-label="t('screens.GPSDiagnostics.recenter')"
              :title="t('screens.GPSDiagnostics.recenter')"
              @click="engine?.resetView()"
            >
              <LocateFixed class="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              v-if="showZoomButtons"
              type="button"
              class="globe-button"
              :aria-label="t('screens.GPSDiagnostics.zoom_in')"
              :title="t('screens.GPSDiagnostics.zoom_in')"
              @click="engine?.zoomBy(0.8)"
            >
              <Plus class="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              v-if="showZoomButtons"
              type="button"
              class="globe-button"
              :aria-label="t('screens.GPSDiagnostics.zoom_out')"
              :title="t('screens.GPSDiagnostics.zoom_out')"
              @click="engine?.zoomBy(1.25)"
            >
              <Minus class="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div class="globe-hud globe-hud-bottom-left">
            <div
              v-if="focusSatellite"
              class="globe-inspector"
              :style="{ '--gnss-color': CONSTELLATION_COLOR[focusSatellite.constellation] }"
            >
              <div class="flex items-center gap-2">
                <span
                  class="globe-inspector-mark"
                  :class="{ 'globe-inspector-mark-hollow': focusSatellite.used !== true }"
                  aria-hidden="true"
                ></span>
                <span class="font-heading text-on-dark text-ui-label">{{ focusSatellite.label }}</span>
                <span class="text-on-dark-secondary text-ui-caption">
                  {{ CONSTELLATIONS[focusSatellite.constellation].name || t('screens.GPSDiagnostics.unknown_system') }}
                </span>
                <button
                  v-if="selectedKey"
                  type="button"
                  class="globe-inspector-close"
                  :aria-label="t('screens.GPSDiagnostics.clear_selection')"
                  @click="emit('update:selectedKey', null)"
                >
                  <X class="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div class="globe-inspector-bar" aria-hidden="true">
                <span :style="{ width: `${signalFraction(focusSatellite.snr) * 100}%` }"></span>
              </div>
              <dl class="globe-inspector-grid">
                <dt>{{ t('screens.GPSDiagnostics.signal') }}</dt>
                <dd>{{ signalText(focusSatellite.snr) }}</dd>
                <dt>{{ t('screens.GPSDiagnostics.elevation') }}</dt>
                <dd>{{ degreesText(focusSatellite.elevation) }}</dd>
                <dt>{{ t('screens.GPSDiagnostics.azimuth') }}</dt>
                <dd>{{ degreesText(focusSatellite.azimuth) }}</dd>
                <dt>{{ t('screens.GPSDiagnostics.status') }}</dt>
                <dd>{{ membershipText(focusSatellite.used) }}</dd>
              </dl>
            </div>
            <slot v-else name="readout" />
          </div>

          <div class="globe-hud globe-hud-bottom-right" aria-live="polite">
            <span v-if="expanded || zoomHint" class="globe-note" :class="{ 'globe-note-strong': zoomHint }">{{ interactionHint }}</span>
          </div>
        </template>
      </div>
    </Teleport>
  </div>
  <div class="globe-caption">
    <slot name="caption" />
    <p v-if="state !== 'failed'" class="globe-caption-notes">
      <span>{{ trueScale ? t('screens.GPSDiagnostics.scale_true') : t('screens.GPSDiagnostics.scale_compact') }}</span>
      <span>{{ coarsePointer ? t('screens.GPSDiagnostics.hint_touch') : t('screens.GPSDiagnostics.hint_mouse') }}</span>
    </p>
  </div>
  </div>
</template>

<style scoped>
.globe-root {
  min-width: 0;
}

.globe-caption {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.375rem 1.25rem;
  margin-top: 0.625rem;
}

.globe-caption-notes {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.75rem;
  margin: 0 0 0 auto;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  line-height: 1.5;
}

.globe-slot {
  /* Holds the page layout while the stage is moved to <body> in full view. */
  height: clamp(320px, 56dvh, 620px);
}

.globe-slot-fallback {
  height: auto;
}

.globe-stage {
  /* The view into space is dark in every theme; its hues come from the theme. */
  --gnss-space: color-mix(in srgb, var(--color-background) 62%, black);
  --gnss-ocean: color-mix(in srgb, var(--color-primary) 22%, var(--gnss-space));
  --gnss-land: color-mix(in srgb, var(--color-primary) 60%, var(--gnss-space));
  position: relative;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  background: var(--gnss-space);
  isolation: isolate;
}

html:not(.dark) .globe-stage {
  --gnss-space: color-mix(in srgb, var(--color-primary) 9%, black);
}

.globe-stage-expanded {
  position: fixed;
  inset: 0;
  z-index: 300;
  height: auto;
  border: 0;
  border-radius: 0;
}

.globe-stage-fallback {
  height: auto;
}

.globe-probe {
  position: absolute;
  width: 0;
  height: 0;
  visibility: hidden;
}

.globe-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  /* A vertical swipe scrolls the page; a horizontal one spins the globe. */
  touch-action: pan-y;
  transition: opacity 0.4s ease, filter 0.4s ease;
  outline: none;
}

.globe-canvas:active {
  cursor: grabbing;
}

.globe-canvas:focus-visible {
  box-shadow: inset 0 0 0 2px var(--color-primary);
}

.globe-stage-expanded .globe-canvas {
  touch-action: none;
}

.globe-stage-stale .globe-canvas {
  filter: saturate(0.35);
  opacity: 0.7;
}

.globe-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  pointer-events: none;
}

.globe-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem;
}

.globe-labels {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.globe-label {
  position: absolute;
  top: 0;
  left: 0;
  padding: 0 3px;
  border-radius: 3px;
  color: color-mix(in srgb, var(--gnss-color) 55%, white);
  font-size: 0.6875rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  line-height: 1.35;
  text-shadow:
    0 0 3px black,
    0 0 6px black;
  white-space: nowrap;
  opacity: 0.62;
  transition: opacity 0.18s ease;
  will-change: transform;
}

.globe-label-used {
  opacity: 0.95;
}

.globe-label-focus {
  background: var(--gnss-color);
  color: black;
  text-shadow: none;
  opacity: 1;
  z-index: 1;
}

.globe-label-receiver {
  --gnss-color: var(--color-accent-green);
  padding: 1px 6px;
  border: 1px solid var(--gnss-color);
  background: color-mix(in srgb, black 62%, transparent);
  color: rgba(255, 255, 255, 0.96);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 1;
}

.globe-label-approximate {
  --gnss-color: var(--color-accent-amber);
  border-style: dashed;
}

.globe-hud {
  position: absolute;
  display: flex;
  gap: 0.5rem;
  pointer-events: none;
}

.globe-hud > * {
  pointer-events: auto;
}

.globe-hud-top-left {
  top: 0.75rem;
  left: 0.75rem;
  right: 4rem;
  flex-wrap: wrap;
  align-items: flex-start;
}

.globe-hud-top-right {
  top: 0.75rem;
  right: 0.75rem;
  flex-direction: column;
  gap: 0.375rem;
}

.globe-hud-bottom-left {
  left: 0.75rem;
  bottom: 0.75rem;
  max-width: min(22rem, calc(100% - 1.5rem));
}

.globe-hud-bottom-right {
  right: 0.75rem;
  bottom: 0.75rem;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.125rem;
  max-width: 46%;
  text-align: right;
}

.globe-hud-bottom-right > * {
  pointer-events: none;
}

.globe-stage-expanded .globe-hud-top-left {
  top: calc(0.75rem + var(--app-safe-area-top));
  left: calc(0.75rem + var(--app-safe-area-left));
}

.globe-stage-expanded .globe-hud-top-right {
  top: calc(0.75rem + var(--app-safe-area-top));
  right: calc(0.75rem + var(--app-safe-area-right));
}

.globe-stage-expanded .globe-hud-bottom-left {
  left: calc(0.75rem + var(--app-safe-area-left));
  bottom: calc(0.75rem + var(--app-safe-area-bottom));
}

.globe-stage-expanded .globe-hud-bottom-right {
  right: calc(0.75rem + var(--app-safe-area-right));
  bottom: calc(0.75rem + var(--app-safe-area-bottom));
}

.globe-button {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  background: color-mix(in srgb, black 42%, transparent);
  backdrop-filter: blur(6px);
  color: rgba(255, 255, 255, 0.82);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.globe-button:hover {
  background: color-mix(in srgb, var(--color-primary) 22%, black);
  color: rgba(255, 255, 255, 0.96);
}

.globe-button:focus-visible,
.globe-inspector-close:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.globe-button-on {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 30%, black);
  color: rgba(255, 255, 255, 0.96);
}

.globe-note {
  color: rgba(255, 255, 255, 0.42);
  font-size: 0.6875rem;
  line-height: 1.35;
  text-shadow: 0 1px 2px black;
  transition: color 0.2s ease;
}

.globe-note-strong {
  color: rgba(255, 255, 255, 0.96);
}

.globe-inspector {
  min-width: 13rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid color-mix(in srgb, var(--gnss-color) 60%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, black 72%, transparent);
}

.globe-inspector-mark {
  width: 0.625rem;
  height: 0.625rem;
  border: 2px solid var(--gnss-color);
  border-radius: 999px;
  background: var(--gnss-color);
}

.globe-inspector-mark-hollow {
  background: transparent;
}

.globe-inspector-close {
  display: grid;
  place-items: center;
  width: 1.75rem;
  height: 1.75rem;
  margin: -0.25rem -0.375rem -0.25rem auto;
  border: 0;
  border-radius: 6px;
  background: none;
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
}

.globe-inspector-close:hover {
  color: rgba(255, 255, 255, 0.96);
}

.globe-inspector-bar {
  height: 3px;
  margin: 0.5rem 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.globe-inspector-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--gnss-color);
  transition: width 0.3s ease;
}

.globe-inspector-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.125rem 0.75rem;
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.4;
}

.globe-inspector-grid dt {
  color: rgba(255, 255, 255, 0.55);
}

.globe-inspector-grid dd {
  margin: 0;
  color: rgba(255, 255, 255, 0.92);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: right;
}

@media (max-width: 639px) {
  .globe-slot {
    /* Leave room for the page to scroll past the globe with a thumb. */
    height: clamp(300px, 104vw, 62dvh);
  }

  .globe-button {
    width: 2.75rem;
    height: 2.75rem;
  }

  .globe-hud-top-left {
    right: 4.25rem;
  }

  .globe-hud-bottom-left:has(.globe-inspector) ~ .globe-hud-bottom-right {
    display: none;
  }

  .globe-caption-notes {
    margin-left: 0;
  }

  /* Full view on a phone: the hint sits under the status row, clear of the readout. */
  .globe-stage-expanded .globe-hud-bottom-right {
    top: calc(3.5rem + var(--app-safe-area-top));
    right: auto;
    bottom: auto;
    left: calc(0.75rem + var(--app-safe-area-left));
    max-width: calc(100% - 5rem);
    align-items: flex-start;
    text-align: left;
  }
}

@media (max-height: 520px) and (orientation: landscape) {
  .globe-slot {
    height: 78dvh;
  }

  .globe-hud-top-right {
    flex-direction: row;
  }
}

@media (prefers-reduced-motion: reduce) {
  .globe-canvas,
  .globe-label,
  .globe-inspector-bar > span {
    transition: none;
  }
}
</style>
