<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { computed, ref } from 'vue';
import { useSystemStore } from '@/stores/system';
import ApiService from '@/utils/api';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

const { t } = useI18n();

const systemStore = useSystemStore();

const delaysConfig = computed(() => systemStore.stats?.config?.delays || {});

const floodTxDelayFactor = computed(() => {
  const factor = delaysConfig.value.tx_delay_factor;
  return typeof factor === 'number' ? factor.toFixed(2) + 'x' : t('settings.TransmissionDelays.notSet');
});

const directTxDelayFactor = computed(() => {
  const factor: unknown = delaysConfig.value.direct_tx_delay_factor;
  return typeof factor === 'number' ? factor.toFixed(2) + 's' : t('settings.TransmissionDelays.notSet');
});

// Edit mode state
const isEditing = ref(false);
const isSaving = ref(false);
const successMessage = useUiMessageRef(t, '');
const errorMessage = useUiMessageRef(t, '');

// Edit form values
const floodTxDelayInput = ref(0);
const directTxDelayInput = ref(0);

const startEditing = () => {
  // Parse current values
  const floodFactor = delaysConfig.value.tx_delay_factor;
  floodTxDelayInput.value = typeof floodFactor === 'number' ? floodFactor : 1.0;

  const directFactor: unknown = delaysConfig.value.direct_tx_delay_factor;
  directTxDelayInput.value = typeof directFactor === 'number' ? directFactor : 0.5;

  isEditing.value = true;
  successMessage.value = '';
  errorMessage.value = '';
};

const cancelEditing = () => {
  isEditing.value = false;
  successMessage.value = '';
  errorMessage.value = '';
};

const saveChanges = async () => {
  isSaving.value = true;
  errorMessage.value = '';
  successMessage.value = '';

  try {
    const response = await ApiService.post('/update_radio_config', {
      tx_delay_factor: floodTxDelayInput.value,
      direct_tx_delay_factor: directTxDelayInput.value,
    });

    const data = response.data as
      | {
          success?: boolean;
          data?: { persisted?: boolean; message?: string; error?: string };
          persisted?: boolean;
          message?: string;
          error?: string;
        }
      | undefined;
    const inner = data?.data ?? data;
    if (data?.success || inner?.persisted || inner?.message) {
      successMessage.value = inner?.message || uiMessage('settings.TransmissionDelays.settingsSavedSuccessfully');
      isEditing.value = false;

      // Refresh stats to show updated values
      await systemStore.fetchStats();

      // Clear success message after 3 seconds
      setTimeout(() => {
        successMessage.value = '';
      }, 3000);
    } else {
      errorMessage.value = inner?.error || uiMessage('settings.TransmissionDelays.failedToSaveSettings');
    }
  } catch (error: any) {
    console.error('Failed to save delay settings:', error);
    errorMessage.value = error.response?.data?.error || uiMessage('settings.TransmissionDelays.failedToSaveSettings');
  } finally {
    isSaving.value = false;
  }
};

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } = useUnsavedChanges(
  isEditing,
  isSaving,
  cancelEditing,
  async () => { await saveChanges(); return !isEditing.value; },
);

defineExpose({ requestLeave, isEditing });
</script>

<template>
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.TransmissionDelays.txDelaySettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.TransmissionDelays.txDelays') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.TransmissionDelays.configureTransmissionDelayFactorsForFloodAndDirect') }}</p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0">
        <button
          v-if="!isEditing"
          @click="startEditing"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
        >
          {{ t('settings.TransmissionDelays.editSettings') }}
        </button>
        <template v-else>
          <button
            @click="cancelEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.TransmissionDelays.cancel') }}
          </button>
          <button
            @click="saveChanges"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ isSaving ? t('settings.TransmissionDelays.saving') : t('settings.TransmissionDelays.saveChanges') }}
          </button>
        </template>
      </div>
    </div>

    <!-- Success/Error Messages -->
    <div
      v-if="successMessage"
      class="bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium border border-accent-green dark:border-accent-green/opacity-heavy rounded-lg p-3 text-accent-green text-sm"
    >
      {{ successMessage }}
    </div>
    <div
      v-if="errorMessage"
      class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border border-accent-red dark:border-accent-red/opacity-heavy rounded-lg p-3 text-accent-red text-sm"
    >
      {{ errorMessage }}
    </div>

    <!-- Transmission Delays Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-3">
        <div class="flex flex-col gap-1">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.TransmissionDelays.floodTxDelayFactor') }}</span>
          <span class="text-content-muted text-xs">{{ t('settings.TransmissionDelays.scalesTheAirtimeBasedRandomTransmitWindowFor') }}</span>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm flex-shrink-0"
        >
          {{ floodTxDelayFactor }}
        </div>
        <input
          v-else
          v-model.number="floodTxDelayInput"
          type="number"
          step="0.1"
          min="0"
          max="5"
          class="cfg-input min-h-11 w-full sm:w-32 flex-shrink-0"
        />
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between py-2 gap-3">
        <div class="flex flex-col gap-1">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.TransmissionDelays.directTxDelayFactor') }}</span>
          <span class="text-content-muted text-xs">{{ t('settings.TransmissionDelays.fixedDelayInSecondsBeforeTransmittingDirectRouted') }}</span>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm flex-shrink-0"
        >
          {{ directTxDelayFactor }}
        </div>
        <input
          v-else
          v-model.number="directTxDelayInput"
          type="number"
          step="0.1"
          min="0"
          max="5"
          class="cfg-input min-h-11 w-full sm:w-32 flex-shrink-0"
        />
      </div>
    </div>
  </div>
</template>
