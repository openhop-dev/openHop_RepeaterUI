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

const dutyCycleConfig = computed(() => systemStore.stats?.config?.duty_cycle || {});

const maxAirtimePercent = computed(() => {
  const maxAirtime = dutyCycleConfig.value.max_airtime_percent;
  return typeof maxAirtime === 'number' ? maxAirtime.toFixed(1) + '%' : t('settings.DutyCycle.notSet');
});

const enforcement = computed(() => {
  return dutyCycleConfig.value.enforcement_enabled ? t('settings.DutyCycle.enabled') : t('settings.DutyCycle.disabled');
});

// Edit mode state
const isEditing = ref(false);
const isSaving = ref(false);
const successMessage = useUiMessageRef(t, '');
const errorMessage = useUiMessageRef(t, '');

// Edit form values
const maxAirtimeInput = ref(0);
const enforcementInput = ref(true);

const startEditing = () => {
  // Parse current values
  const maxAirtime = dutyCycleConfig.value.max_airtime_percent;
  maxAirtimeInput.value = typeof maxAirtime === 'number' ? maxAirtime : 6.0;

  enforcementInput.value = dutyCycleConfig.value.enforcement_enabled !== false;
  isEditing.value = true;
  successMessage.value = '';
  errorMessage.value = '';
};

const cancelEditing = () => {
  isEditing.value = false;
  successMessage.value = '';
  errorMessage.value = '';
};

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } = useUnsavedChanges(
  isEditing,
  isSaving,
  cancelEditing,
  async () => { await saveChanges(); return !isEditing.value; },
);

defineExpose({ requestLeave, isEditing });

const saveChanges = async () => {
  isSaving.value = true;
  errorMessage.value = '';
  successMessage.value = '';

  try {
    const response = await ApiService.post('/update_duty_cycle_config', {
      max_airtime_percent: maxAirtimeInput.value,
      enforcement_enabled: enforcementInput.value,
    });

    const data = response.data as { message?: string; persisted?: boolean; error?: string } | undefined;
    if (data?.message || data?.persisted) {
      successMessage.value = data?.message || uiMessage('settings.DutyCycle.settingsSavedSuccessfully');
      isEditing.value = false;

      // Refresh stats to show updated values
      await systemStore.fetchStats();

      // Clear success message after 3 seconds
      setTimeout(() => {
        successMessage.value = '';
      }, 3000);
    } else {
      errorMessage.value = data?.error || uiMessage('settings.DutyCycle.failedToSaveSettings');
    }
  } catch (error: any) {
    console.error('Failed to save duty cycle settings:', error);
    errorMessage.value = error.response?.data?.error || uiMessage('settings.DutyCycle.failedToSaveSettings');
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.DutyCycle.dutyCycleSettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.DutyCycle.dutyCycle') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.DutyCycle.configureDutyCycleLimitsForChannelActivity') }}</p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0">
        <button
          v-if="!isEditing"
          @click="startEditing"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
        >
          {{ t('settings.DutyCycle.editSettings') }}
        </button>
        <template v-else>
          <button
            @click="cancelEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.DutyCycle.cancel') }}
          </button>
          <button
            @click="saveChanges"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ isSaving ? t('settings.DutyCycle.saving') : t('settings.DutyCycle.saveChanges') }}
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

    <!-- Duty Cycle Settings -->
    <div class="cfg-section min-w-0 max-w-full"><div class="space-y-3">
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.DutyCycle.maxAirtime') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ maxAirtimePercent }}
        </div>
        <input
          v-else
          v-model.number="maxAirtimeInput"
          type="number"
          step="0.1"
          min="0.1"
          max="100"
          class="cfg-input min-h-11 w-full sm:w-32"
        />
      </div>

      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.DutyCycle.enforcement') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ enforcement }}
        </div>
        <select
          v-else
          v-model="enforcementInput"
          class="cfg-select min-h-11 w-full sm:w-32"
        >
          <option :value="true">{{ t('settings.DutyCycle.enabled') }}</option>
          <option :value="false">{{ t('settings.DutyCycle.disabled') }}</option>
        </select>
      </div>
    </div></div>
  </div>
</template>
