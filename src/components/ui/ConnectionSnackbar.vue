<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { useDataService } from '@/stores/dataService';
import { useWebSocketStore } from '@/stores/websocket';
import Spinner from '@/components/ui/Spinner.vue';

defineOptions({ name: 'ConnectionSnackbar' });
const props = withDefaults(defineProps<{ showStartup?: boolean }>(), { showStartup: false });
const { t } = useI18n();

const dataService = useDataService();
const wsStore = useWebSocketStore();
const { snackbar } = storeToRefs(wsStore);

type Phase = 'loading' | 'connecting' | 'connected' | 'closed';

// Initialise phase based on current store state at mount time.
// "not bootstrapping" is ambiguous — it's also true BEFORE bootstrap starts,
// so check loadProgress to distinguish "not started yet" from "already done".
function initialPhase(): Phase {
  if (wsStore.isConnected) return 'closed';
  const notStarted = Object.values(dataService.loadProgress).every((s) => s === 'pending');
  if (notStarted || dataService.isBootstrapping) return 'loading';
  return 'connecting';
}

const phase = ref<Phase>(props.showStartup ? initialPhase() : 'closed');
let closeTimer: number | null = null;

const startupVisible = computed(() => props.showStartup && phase.value !== 'closed');
const show = computed(() => snackbar.value.visible || startupVisible.value);

watch(() => props.showStartup, (enabled) => {
  if (closeTimer !== null) clearTimeout(closeTimer);
  closeTimer = null;
  phase.value = enabled ? initialPhase() : 'closed';
});
const hasErrors = computed(() =>
  Object.values(dataService.loadProgress).some((s) => s === 'error'),
);
const completedSteps = computed(
  () => Object.values(dataService.loadProgress).filter((s) => s === 'done' || s === 'error').length,
);
const totalSteps = computed(() => Object.keys(dataService.loadProgress).length);
const statusTitle = computed(() => {
  if (phase.value === 'connected')
    return hasErrors.value
      ? t('dialogs.bootstrap.startedWithIssues')
      : t('dialogs.bootstrap.ready');
  if (phase.value === 'connecting') return t('dialogs.bootstrap.loadingData');
  return t('dialogs.bootstrap.startingUp');
});
const statusDetail = computed(() => {
  if (phase.value === 'connected') {
    return hasErrors.value
      ? t('dialogs.bootstrap.someStartupRequestsFailedYouCanKeep')
      : t('dialogs.bootstrap.realtimeConnectionEstablished');
  }

  if (phase.value === 'connecting') {
    return t('dialogs.bootstrap.openingRealtimeConnection');
  }

  const progress = `${completedSteps.value}/${totalSteps.value}`;
  return t('dialogs.bootstrap.loadingProgress', { progress });
});

// Move to 'connecting' when DataService bootstrap finishes.
// If WS already opened during bootstrap, skip straight to 'connected'.
watch(
  () => dataService.isBootstrapping,
  (loading) => {
    if (!loading && phase.value === 'loading') {
      if (wsStore.isConnected) {
        phase.value = 'connected';
        closeTimer = window.setTimeout(() => {
          phase.value = 'closed';
        }, 2200);
      } else {
        phase.value = 'connecting';
      }
    }
  },
);

// Move to 'connected' when WS opens — only once bootstrap is done (phase === 'connecting').
// If WS opens while still bootstrapping, the bootstrap watcher above handles it.
watch(
  () => wsStore.connectionState,
  (state) => {
    if (state === 'open' && phase.value === 'connecting') {
      phase.value = 'connected';
      closeTimer = window.setTimeout(() => {
        phase.value = 'closed';
      }, 2200);
    }
  },
);

onUnmounted(() => {
  if (closeTimer !== null) clearTimeout(closeTimer);
});

// A connection transition supersedes the startup success message. Other notices
// share the card with startup progress, so neither message is hidden by another.
const connectionNotice = computed(() => snackbar.value.visible &&
  ['interface.reconnecting', 'interface.connectionLost', 'interface.backOnline'].includes(snackbar.value.messageKey ?? ''));
const title = computed(() => snackbar.value.visible
  ? snackbar.value.messageKey ? t(snackbar.value.messageKey) : snackbar.value.message
  : statusTitle.value);
const showDetail = computed(() => startupVisible.value &&
  (!connectionNotice.value || (phase.value === 'connected' && hasErrors.value)));
const variant = computed(() => snackbar.value.visible ? snackbar.value.variant
  : hasErrors.value ? 'warning' : phase.value === 'connected' ? 'success' : 'info');
const variantClass = {
  info: 'border-accent-cyan/opacity-medium bg-accent-cyan/opacity-light text-accent-cyan',
  success: 'border-accent-green/opacity-medium bg-accent-green/opacity-light text-accent-green',
  error: 'border-accent-red/opacity-medium bg-accent-red/opacity-light text-accent-red',
  warning: 'border-accent-amber/opacity-medium bg-accent-amber/opacity-light text-accent-amber',
};
</script>

<template>
  <transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="translate-y-3 opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="translate-y-0 opacity-100"
    leave-to-class="translate-y-3 opacity-0"
  >
    <div
      v-if="show"
      role="status"
      aria-live="polite"
      class="fixed bottom-[calc(var(--app-safe-area-bottom)+1rem)] left-4 right-4 sm:left-auto z-[150] max-w-sm rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-xl [overflow-wrap:anywhere]"
      :class="variantClass[variant]"
    >
      <div class="flex items-start gap-2.5">
        <Spinner v-if="startupVisible && phase !== 'connected' && !snackbar.visible" size="sm" color="current" class="mt-0.5 shrink-0" />
        <div class="min-w-0">
          <p class="text-sm font-medium">{{ title }}</p>
          <p v-if="showDetail" class="mt-0.5 text-xs leading-4">{{ statusDetail }}</p>
          <p v-if="startupVisible && phase !== 'connected' && hasErrors" class="mt-1 text-xs leading-4 text-accent-amber">
            {{ t('dialogs.bootstrap.someRequestsFailedStartupWillContinue') }}
          </p>
        </div>
      </div>
    </div>
  </transition>
</template>
