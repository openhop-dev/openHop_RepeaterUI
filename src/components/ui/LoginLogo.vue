<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTheme } from '@/composables/useTheme';
import openHopLogo from '@/assets/logo/openhop_transparent_trim.png';
import { createLoginLogoAnimation, type LoginLogoAnimation } from './loginLogoAnimation';

const emit = defineEmits<{ glow: [value: number] }>();
const { t } = useI18n();
const { theme } = useTheme();
const image = ref<HTMLImageElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const usingCanvas = ref(false);
const reducedMotion = ref(false);
const label = computed(() => (usingCanvas.value ? t('login.replayLogo') : 'openHop'));
let mounted = false;
let failed = false;
let animation: LoginLogoAnimation | null = null;
let motionQuery: MediaQueryList | undefined;

function initialize() {
  if (!mounted || failed || reducedMotion.value || usingCanvas.value) return;
  if (!canvas.value || !image.value?.complete || !image.value.naturalWidth) return;
  try {
    animation ??= createLoginLogoAnimation(canvas.value, image.value, {
      darkMode: theme.value === 'dark',
      onGlow: (value) => emit('glow', value),
    });
    if (!animation) {
      failed = true;
      return;
    }
    animation.replay();
    usingCanvas.value = true;
    if (document.hidden) animation.pause();
  } catch {
    animation?.destroy();
    animation = null;
    failed = true;
    usingCanvas.value = false;
    emit('glow', 0);
  }
}

function replay() {
  if (usingCanvas.value && !reducedMotion.value) animation?.replay();
}

function handleMotionChange() {
  reducedMotion.value = motionQuery?.matches ?? false;
  if (reducedMotion.value) {
    animation?.finish();
    usingCanvas.value = false;
    emit('glow', 0);
  } else {
    initialize();
  }
}

function handleVisibilityChange() {
  if (document.hidden) animation?.pause();
  else if (!reducedMotion.value) animation?.resume();
}

watch(theme, (value) => animation?.setDarkMode(value === 'dark'));

onMounted(() => {
  mounted = true;
  motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  reducedMotion.value = motionQuery?.matches ?? false;
  if (motionQuery?.addEventListener) motionQuery.addEventListener('change', handleMotionChange);
  else motionQuery?.addListener(handleMotionChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  initialize();
});

onBeforeUnmount(() => {
  mounted = false;
  if (motionQuery?.removeEventListener)
    motionQuery.removeEventListener('change', handleMotionChange);
  else motionQuery?.removeListener(handleMotionChange);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  animation?.destroy();
  animation = null;
  emit('glow', 0);
});
</script>

<template>
  <button
    type="button"
    class="login-logo"
    :aria-label="label"
    :title="usingCanvas ? t('login.replayLogo') : undefined"
    :disabled="!usingCanvas"
    @click="replay"
  >
    <img
      ref="image"
      v-show="!usingCanvas"
      :src="openHopLogo"
      alt="openHop"
      class="logo-fallback"
      @load="initialize"
    />
    <canvas ref="canvas" v-show="usingCanvas" width="864" height="638" aria-hidden="true"></canvas>
  </button>
</template>

<style scoped>
.login-logo {
  position: relative;
  display: block;
  flex: none;
  height: 178px;
  max-width: 100%;
  aspect-ratio: 864 / 638;
  padding: 0;
  border: 0;
  border-radius: 16px;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.login-logo:disabled {
  cursor: default;
}

.login-logo:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 5px;
}

.logo-fallback,
canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.logo-fallback {
  filter: brightness(0.67) contrast(1.3) saturate(1.05);
}

:global(.dark) .logo-fallback {
  filter: saturate(0.96);
}

@media (min-width: 640px) {
  .login-logo {
    height: 210px;
  }
}
</style>
