<script setup lang="ts">
import { ref, computed } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import { AlertTriangle } from '@lucide/vue';

const { t } = useI18n();

interface Props {
  show: boolean;
  confirmed: boolean;
  selectedTxPower?: number | null;
  actionLabel?: string;
  busy?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  selectedTxPower: null,
  busy: false,
});

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void;
  (e: 'update:confirmed', value: boolean): void;
  (e: 'confirm'): void;
}>();

function closeModal() {
  emit('update:show', false);
}

function onConfirm() {
  if (!props.confirmed || props.busy) return;
  emit('confirm');
}
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.show),
  dialog,
  closeModal,
);
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="show" class="modal-backdrop" @click.self="closeModal">
        <div
          ref="dialog"
          class="dialog-shell w-full max-w-2xl rounded-3xl border border-accent-amber/opacity-medium bg-white dark:bg-surface-elevated shadow-[0_20px_80px_color-mix(in_srgb,var(--color-shadow-strong)_35%,transparent)] overflow-hidden"
          role="dialog"
          aria-modal="true"
          :aria-label="t('dialogs.txPowerNotice.txPowerPaConfigurationNotice')"
        >
          <div
            class="p-5 border-b border-accent-amber/opacity-medium bg-accent-amber/opacity-light"
          >
            <div class="flex items-start gap-3">
              <div class="rounded-full bg-accent-amber/opacity-light text-accent-amber p-2">
                <AlertTriangle class="w-5 h-5" />
              </div>
              <div>
                <h4 class="text-content-primary text-base font-semibold">
                  {{ t('dialogs.txPowerNotice.txPowerPaConfigurationNotice') }}
                </h4>
                <p
                  v-if="selectedTxPower !== null"
                  class="text-xs text-content-secondary dark:text-content-muted mt-1"
                >
                  {{ t('dialogs.txPowerNotice.selectedPower', { power: selectedTxPower }) }}
                </p>
                <p v-else class="text-xs text-content-secondary dark:text-content-muted mt-1">
                  {{ t('dialogs.txPowerNotice.reviewThisSafetyNoticeBeforeApplyingTx') }}
                </p>
              </div>
            </div>
          </div>

          <div
            class="p-5 space-y-3 text-sm text-content-secondary dark:text-content-muted dialog-scroll"
          >
            <p class="leading-relaxed">
              {{ t('dialogs.txPowerNotice.alwaysEnsureYourConfiguredTxPowerComplies') }}
            </p>
            <p class="leading-relaxed">
              {{ t('dialogs.txPowerNotice.beforeChangingTxPowerSettingsResearchYour') }}
            </p>
            <p class="leading-relaxed">
              {{ t('dialogs.txPowerNotice.doNotAssumeAllBoardsSupportThe') }}
            </p>
            <div
              class="rounded-xl border border-stroke-subtle dark:border-white/opacity-light bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle p-3"
            >
              <p class="text-content-primary font-medium mb-2">
                {{ t('dialogs.txPowerNotice.recommendedChecksBeforeApplyingChangesLabel') }}
              </p>
              <ul class="list-disc pl-5 space-y-1">
                <li>{{ t('dialogs.txPowerNotice.verifyWhetherYourBoardIncludesAnExternal') }}</li>
                <li>{{ t('dialogs.txPowerNotice.confirmTheManufacturerSRecommendedTxPower') }}</li>
                <li>{{ t('dialogs.txPowerNotice.checkRequiredRxenTxenOrRfSwitch') }}</li>
                <li>
                  {{ t('dialogs.txPowerNotice.useBoardSpecificLibrarySettingsWhereAvailable') }}
                </li>
                <li>
                  {{ t('dialogs.txPowerNotice.ensureThermalLimitsAndDutyCycleRecommendations') }}
                </li>
                <li>
                  {{ t('dialogs.txPowerNotice.neverTransmitWithoutACorrectlyConnectedAntenna') }}
                </li>
              </ul>
            </div>
            <p class="leading-relaxed text-accent-amber font-medium">
              {{ t('dialogs.txPowerNotice.incorrectPaConfigurationCanDamageHardwareLock') }}
            </p>

            <label class="flex items-start gap-2 pt-1">
              <input
                :checked="confirmed"
                type="checkbox"
                class="mt-0.5"
                @change="emit('update:confirmed', ($event.target as HTMLInputElement).checked)"
              />
              <span class="text-content-primary">{{
                t('dialogs.txPowerNotice.iHaveReadAndUnderstoodThisWarning')
              }}</span>
            </label>
          </div>

          <div class="modal-actions">
            <button type="button" class="modal-btn-cancel" @click="closeModal">
              {{ t('dialogs.txPowerNotice.cancel') }}
            </button>
            <button
              type="button"
              class="modal-btn-primary"
              :disabled="!confirmed || busy"
              @click="onConfirm"
            >
              {{ actionLabel ?? t('dialogs.txPowerNotice.defaultAction') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
<style scoped>
.dialog-shell {
  max-height: 90dvh;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.dialog-shell > :not(.dialog-scroll):not(form):not(.dialog-form) {
  flex-shrink: 0;
}
.dialog-shell [data-dialog-form],
.dialog-form {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.dialog-scroll {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1 1 auto;
}
.dialog-shell button {
  min-height: 44px;
}
.dialog-shell button:has(> svg:only-child) {
  min-width: 44px;
  flex-shrink: 0;
}
.dialog-shell button:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.dialog-shell .modal-actions {
  flex-shrink: 0;
  flex-wrap: wrap;
}
@media (max-width: 639px) {
  .dialog-shell {
    padding: 1rem;
  }
  .dialog-shell .modal-actions > button {
    min-width: 7rem;
  }
}
</style>
