<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useSystemStore } from '@/stores/system';
import { useDataService } from '@/stores/dataService';
import { useSetupStore } from '@/stores/setup';
import apiClient from '@/utils/api';
import RestartModal from '@/components/modals/RestartModal.vue';
import TxPowerNoticeModal from '@/components/modals/TxPowerNoticeModal.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { useMultiRadioConfig } from '@/composables/useMultiRadioConfig';

const { t } = useI18n();

const router = useRouter();
const systemStore = useSystemStore();
const dataService = useDataService();
const setupStore = useSetupStore();

const {
  isMultiRadio,
  radioOptions,
  effectiveSelectedId,
  activeRadioAirConfig,
  defaultRadioId,
  txMode,
  fabric,
  selectRadio,
  ensureSelection,
} = useMultiRadioConfig();

// Legacy top-level radio OR selected radios[] entry air settings.
const radioConfig = computed(() => activeRadioAirConfig.value || {});
const cadConfig = computed(() => (systemStore.stats?.config?.radio as any)?.cad ?? {});

// Editable form values
const isEditing = ref(false);
const isSaving = ref(false);
const error = useUiMessageRef(t, null);
const showRestartModal = ref(false);
const selectedPrefillPreset = ref('');
const showPrefillPicker = ref(false);
const showTxPowerNoticeModal = ref(false);
const txPowerNoticeConfirmed = ref(false);
const txPowerAtEditStart = ref(0);

// Form values (in user-friendly units)
const frequencyMHz = ref(0);
const spreadingFactor = ref(0);
const bandwidthKHz = ref(0);
const txPower = ref(0);
const codingRate = ref(0);
const preambleLength = ref(0);

// Bandwidth options (in kHz)
const bandwidthOptions = [
  { value: 7.8, label: '7.8 kHz' },
  { value: 10.4, label: '10.4 kHz' },
  { value: 15.6, label: '15.6 kHz' },
  { value: 20.8, label: '20.8 kHz' },
  { value: 31.25, label: '31.25 kHz' },
  { value: 41.7, label: '41.7 kHz' },
  { value: 62.5, label: '62.5 kHz' },
  { value: 125, label: '125 kHz' },
  { value: 250, label: '250 kHz' },
  { value: 500, label: '500 kHz' },
];

function loadFormFromConfig(config: Record<string, any>) {
  frequencyMHz.value = config.frequency ? Number((config.frequency / 1000000).toFixed(3)) : 0;
  spreadingFactor.value = config.spreading_factor ?? 0;
  bandwidthKHz.value = config.bandwidth ? Number((config.bandwidth / 1000).toFixed(1)) : 0;
  txPower.value = config.tx_power ?? 0;
  codingRate.value = config.coding_rate ?? 0;
  preambleLength.value = config.preamble_length ?? 0;
}

// Load current values into form
watch(
  radioConfig,
  (config) => {
    if (config && !isEditing.value) {
      loadFormFromConfig(config);
    }
  },
  { immediate: true },
);

// Multi-radio: switching the selected radio reloads air settings (view mode).
watch(effectiveSelectedId, () => {
  ensureSelection();
  if (!isEditing.value) {
    loadFormFromConfig(radioConfig.value || {});
  }
});

// Formatted display values
const formattedFrequency = computed(() => {
  const freq = radioConfig.value.frequency;
  return freq ? (freq / 1000000).toFixed(3) + ' MHz' : t('settings.RadioSettings.notSet');
});

const formattedBandwidth = computed(() => {
  const bw = radioConfig.value.bandwidth;
  return bw ? (bw / 1000).toFixed(1) + ' kHz' : t('settings.RadioSettings.notSet');
});

const formattedTxPower = computed(() => {
  const power = radioConfig.value.tx_power;
  return power !== undefined ? power + ' dBm' : t('settings.RadioSettings.notSet');
});

const formattedCodingRate = computed(() => {
  const cr = radioConfig.value.coding_rate;
  return cr ? '4/' + cr : t('settings.RadioSettings.notSet');
});

const formattedPreambleLength = computed(() => {
  const preamble = radioConfig.value.preamble_length;
  return preamble ? preamble + t('settings.RadioSettings.symbols') : t('settings.RadioSettings.notSet');
});

const formattedSpreadingFactor = computed(() => {
  return radioConfig.value.spreading_factor ?? t('settings.RadioSettings.notSet');
});

const startEditing = async () => {
  if (setupStore.radioPresets.length === 0) {
    await setupStore.fetchRadioPresets();
  }

  isEditing.value = true;
  error.value = null;
  txPowerNoticeConfirmed.value = false;
  txPowerAtEditStart.value = txPower.value;
};

const applyPresetToForm = (preset: { frequency: string; spreading_factor: string; bandwidth: string; coding_rate: string }) => {
  frequencyMHz.value = preset.frequency ? Number(Number(preset.frequency).toFixed(3)) : 0;
  spreadingFactor.value = preset.spreading_factor ? Number(preset.spreading_factor) : 0;
  bandwidthKHz.value = preset.bandwidth ? Number(Number(preset.bandwidth).toFixed(1)) : 0;
  codingRate.value = preset.coding_rate ? Number(preset.coding_rate) : 0;
};

const formatPresetFrequency = (preset: { frequency: string }) => (preset.frequency ? `${Number(preset.frequency).toFixed(3)} MHz` : t('settings.RadioSettings.notSet'));
const formatPresetBandwidth = (preset: { bandwidth: string }) => (preset.bandwidth ? `${Number(preset.bandwidth).toFixed(1)} kHz` : t('settings.RadioSettings.notSet'));
const formatPresetSpreadingFactor = (preset: { spreading_factor: string }) => preset.spreading_factor || t('settings.RadioSettings.notSet');
const formatPresetCodingRate = (preset: { coding_rate: string }) => (preset.coding_rate ? `4/${preset.coding_rate}` : t('settings.RadioSettings.notSet'));

const applySelectedPreset = () => {
  error.value = null;
  const preset = setupStore.radioPresets.find((entry) => entry.title === selectedPrefillPreset.value);
  if (!preset) return;

  applyPresetToForm(preset);
};

watch(selectedPrefillPreset, (presetTitle) => {
  if (!isEditing.value || !presetTitle) return;
  applySelectedPreset();
});

const choosePrefillPreset = (title: string) => {
  selectedPrefillPreset.value = title;
  const preset = setupStore.radioPresets.find((entry) => entry.title === title);
  if (!preset) return;

  applyPresetToForm(preset);
  showPrefillPicker.value = false;
};

const cancelEditing = () => {
  isEditing.value = false;
  error.value = null;
  selectedPrefillPreset.value = '';
  showPrefillPicker.value = false;
  showTxPowerNoticeModal.value = false;
  txPowerNoticeConfirmed.value = false;
  const config = radioConfig.value;
  frequencyMHz.value = config.frequency ? Number((config.frequency / 1000000).toFixed(3)) : 0;
  spreadingFactor.value = config.spreading_factor ?? 0;
  bandwidthKHz.value = config.bandwidth ? Number((config.bandwidth / 1000).toFixed(1)) : 0;
  txPower.value = config.tx_power ?? 0;
  codingRate.value = config.coding_rate ?? 0;
  preambleLength.value = config.preamble_length ?? 0;
};

const saveChanges = async ({ silent = false }: { silent?: boolean } = {}): Promise<boolean> => {
  isSaving.value = true;
  error.value = null;

  try {
    if (txPower.value < -9 || txPower.value > 22) {
      error.value = uiMessage('settings.RadioSettings.txPowerMustBeBetween9And22');
      return false;
    }

    const payload: Record<string, number | string> = {};

    if (frequencyMHz.value) payload.frequency = frequencyMHz.value * 1000000;
    if (spreadingFactor.value) payload.spreading_factor = spreadingFactor.value;
    if (bandwidthKHz.value) payload.bandwidth = bandwidthKHz.value * 1000;
    if (txPower.value || txPower.value === 0) payload.tx_power = txPower.value;
    if (codingRate.value) payload.coding_rate = codingRate.value;
    if (preambleLength.value) payload.preamble_length = preambleLength.value;
    if (isMultiRadio.value && effectiveSelectedId.value) {
      payload.radio_id = effectiveSelectedId.value;
    }

    const response = await apiClient.post('/update_radio_config', payload);
    const data = response.data as any;

    if (data.message || data.persisted) {
      isEditing.value = false;
      txPowerNoticeConfirmed.value = false;
      await systemStore.fetchStats();
      dataService.invalidate('radioConfig');
      if (!silent) showRestartModal.value = true;
      return true;
    } else if (data.error) {
      error.value = data.error;
    } else {
      error.value = uiMessage('settings.RadioSettings.unknownResponseFromServer');
    }
  } catch (err: unknown) {
    console.error('Failed to update radio settings:', err);
    const e = err as { response?: { data?: { error?: string } } };
    error.value = e.response?.data?.error || uiMessage('settings.RadioSettings.failedToUpdateSettings');
  } finally {
    isSaving.value = false;
  }
  return false;
};

const txPowerChanged = computed(() => txPower.value !== txPowerAtEditStart.value);

const requestSaveChanges = async ({ silent = false }: { silent?: boolean } = {}): Promise<boolean> => {
  if (isEditing.value && txPowerChanged.value && !txPowerNoticeConfirmed.value) {
    showTxPowerNoticeModal.value = true;
    return false;
  }
  return saveChanges({ silent });
};

const confirmNoticeAndSave = async () => {
  if (!txPowerNoticeConfirmed.value) return;
  showTxPowerNoticeModal.value = false;
  await saveChanges();
};

const closeTxPowerNotice = () => {
  showTxPowerNoticeModal.value = false;
  txPowerNoticeConfirmed.value = false;
};

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } = useUnsavedChanges(
  isEditing,
  isSaving,
  cancelEditing,
  () => requestSaveChanges(),
);

defineExpose({ requestLeave, isEditing });

</script>

<template>
  <RestartModal
    v-model="showRestartModal"
    :title="t('settings.RadioSettings.radioSettingsChangesRequireARestart')"
    :message="t('settings.RadioSettings.restartQuestion')"
  />

  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.RadioSettings.radioSettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <TxPowerNoticeModal
    :show="showTxPowerNoticeModal"
    :confirmed="txPowerNoticeConfirmed"
    :busy="isSaving"
    :action-label="t('settings.RadioSettings.confirmSave')"
    @update:show="(v) => (v ? (showTxPowerNoticeModal = true) : closeTxPowerNotice())"
    @update:confirmed="(v) => (txPowerNoticeConfirmed = v)"
    @confirm="confirmNoticeAndSave"
  />

  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.RadioSettings.radioSettings') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RadioSettings.configureLoraRadioParametersAndFrequencyPresets') }}<span v-if="isMultiRadio"> {{ t('settings.RadioSettings.forTheSelectedRadio') }}</span></p>
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
        <template v-if="!isEditing">
          <button
            @click="startEditing"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ t('settings.RadioSettings.editSettings') }}
          </button>
        </template>
        <template v-else>
          <button
            @click="showPrefillPicker = !showPrefillPicker"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.RadioSettings.prefillPreset') }}
          </button>
          <button
            @click="cancelEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.RadioSettings.cancel') }}
          </button>
          <button
            @click="requestSaveChanges()"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ isSaving ? t('settings.RadioSettings.saving') : t('settings.RadioSettings.saveChanges') }}
          </button>
        </template>
      </div>
    </div>

    <!-- Multi-radio selector (only when config.radios[] is present) -->
    <div
      v-if="isMultiRadio"
      class="cfg-section min-w-0 max-w-full rounded-xl border border-stroke-subtle dark:border-stroke/opacity-light p-3 sm:p-4 space-y-3"
    >
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <div class="text-sm font-semibold text-content-primary">{{ t('settings.RadioSettings.activeRadio') }}</div>
          <div class="text-xs text-content-muted">
            {{ t('settings.RadioSettings.editLoraAirSettingsForOneRadiosEntry') }}
            <span class="font-mono">{{ defaultRadioId }}</span>
            {{ t('settings.RadioSettings.mode') }}
            <span class="font-mono">{{ txMode }}</span>
          </div>
        </div>
        <select
          class="cfg-select min-h-11 w-full sm:w-64"
          :value="effectiveSelectedId"
          :disabled="isEditing"
          @change="selectRadio(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="opt in radioOptions" :key="opt.id" :value="opt.id">
            {{ opt.id }}{{ opt.isDefault ? t('settings.RadioSettings.default') : '' }} — {{ opt.radio_type }}
          </option>
        </select>
      </div>
      <p v-if="isEditing" class="text-xs text-content-muted">
        {{ t('settings.RadioSettings.finishOrCancelEditingBeforeSwitchingRadios') }}
      </p>
    </div>

    <!-- Error Message -->
    <div v-if="error" class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border border-accent-red/opacity-heavy rounded-lg p-3">
      <p class="text-accent-red text-sm">{{ error }}</p>
    </div>

    <!-- Radio Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <Transition name="fade">
        <div
          v-if="isEditing && showPrefillPicker"
          class="modal-backdrop"
          @click.self="showPrefillPicker = false"
        >
          <div class="w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl border border-stroke-subtle dark:border-white/opacity-light bg-white dark:bg-surface-elevated shadow-[0_20px_80px_color-mix(in_srgb,var(--color-shadow-strong)_35%,transparent)] ">
            <div class="flex items-start justify-between gap-3 p-5 border-b border-stroke-subtle dark:border-white/opacity-light">
              <div>
                <div class="text-content-primary font-semibold text-base">
                  {{ t('settings.RadioSettings.prefillFromPreset') }}
                </div>
                <div class="text-content-muted text-xs mt-1">
                  {{ t('settings.RadioSettings.pickAPresetToLoadItsRadioValues') }}
                </div>
              </div>
              <button
                type="button"
                class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
                @click="showPrefillPicker = false"
              >
                {{ t('settings.RadioSettings.close') }}
              </button>
            </div>

            <div class="p-5">
              <div class="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                <button
                  v-for="preset in setupStore.radioPresets"
                  :key="preset.title"
                  type="button"
                  @click="choosePrefillPreset(preset.title)"
                  :class="[
                    'w-full text-left rounded-[18px] border px-4 py-3 transition-all duration-200 flex items-center justify-between gap-4',
                    selectedPrefillPreset === preset.title
                      ? 'border-primary/opacity-heavy bg-primary/opacity-light shadow-sm shadow-primary/10'
                      : 'border-stroke-subtle dark:border-white/opacity-light bg-white/60 dark:bg-white/opacity-subtle hover:border-primary/opacity-medium dark:hover:border-primary/opacity-medium hover:bg-stroke-subtle/60 dark:hover:bg-white/opacity-light',
                  ]"
                >
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <div class="text-content-primary font-semibold text-sm truncate">
                        {{ preset.title }}
                      </div>
                      <span
                        v-if="selectedPrefillPreset === preset.title"
                        class="inline-flex items-center rounded-full bg-primary/opacity-light text-primary text-[10px] font-semibold px-2 py-0.5"
                      >
                        {{ t('settings.RadioSettings.selected') }}
                      </span>
                    </div>
                    <div class="text-content-secondary dark:text-content-muted text-xs mt-1 line-clamp-2">
                      {{ preset.description }}
                    </div>
                  </div>

                  <div class="flex flex-wrap justify-end gap-2 shrink-0 text-[11px] font-mono">
                    <span class="rounded-full bg-background-mute dark:bg-black/opacity-medium px-2 py-1 text-content-secondary dark:text-content-muted">
                      {{ t('settings.RadioSettings.freq') }} {{ formatPresetFrequency(preset) }}
                    </span>
                    <span class="rounded-full bg-background-mute dark:bg-black/opacity-medium px-2 py-1 text-content-secondary dark:text-content-muted">
                      SF {{ formatPresetSpreadingFactor(preset) }}
                    </span>
                    <span class="rounded-full bg-background-mute dark:bg-black/opacity-medium px-2 py-1 text-content-secondary dark:text-content-muted">
                      BW {{ formatPresetBandwidth(preset) }}
                    </span>
                    <span class="rounded-full bg-background-mute dark:bg-black/opacity-medium px-2 py-1 text-content-secondary dark:text-content-muted">
                      CR {{ formatPresetCodingRate(preset) }}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Frequency -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.frequency') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ formattedFrequency }}
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="frequencyMHz"
            type="number"
            step="0.001"
            min="100"
            max="1000"
            class="cfg-input min-h-11 w-32"
          />
          <span class="text-content-muted text-sm">MHz</span>
        </div>
      </div>

      <!-- Spreading Factor -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.spreadingFactor') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ formattedSpreadingFactor }}
        </div>
        <div v-else>
          <select
            v-model.number="spreadingFactor"
            class="cfg-select min-h-11"
          >
            <option v-for="sf in [5, 6, 7, 8, 9, 10, 11, 12]" :key="sf" :value="sf">
              {{ sf }}
            </option>
          </select>
        </div>
      </div>

      <!-- Bandwidth -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.bandwidth') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ formattedBandwidth }}
        </div>
        <div v-else>
          <select
            v-model.number="bandwidthKHz"
            class="cfg-select min-h-11"
          >
            <option v-for="bw in bandwidthOptions" :key="bw.value" :value="bw.value">
              {{ bw.label }}
            </option>
          </select>
        </div>
      </div>

      <!-- TX Power -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.txPower') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ formattedTxPower }}
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="txPower"
            type="number"
            min="-9"
            max="22"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">dBm</span>
        </div>
      </div>

      <!-- Coding Rate -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.codingRate') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ formattedCodingRate }}
        </div>
        <div v-else>
          <select
            v-model.number="codingRate"
            class="cfg-select min-h-11"
          >
            <option :value="5">4/5</option>
            <option :value="6">4/6</option>
            <option :value="7">4/7</option>
            <option :value="8">4/8</option>
          </select>
        </div>
      </div>

      <!-- Preamble Length (Read-only) -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RadioSettings.preambleLength') }}</span
        >
        <span class="text-content-primary font-mono text-sm">{{
          formattedPreambleLength
        }}</span>
      </div>
    </div>

    <!-- CAD Calibration Section -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <!-- Section header -->
      <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.RadioSettings.cadCalibration') }}</h3>
          <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RadioSettings.channelActivityDetectionRunCalibrationToUpdate') }}</p>
          <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm mt-1">{{ t('settings.RadioSettings.theseSettingsTuneTheReceiversAbilityToDetect') }}</p>
        </div>
        <button @click="router.push('/cad-calibration')" class="min-h-11 min-w-11 max-w-full cfg-btn-secondary shrink-0">
          {{ t('settings.RadioSettings.runCalibration') }}
        </button>
      </div>

      <div class="pt-2" />

      <!-- Peak Threshold -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RadioSettings.peakThreshold') }}</span>
        <span class="text-content-primary font-mono text-sm">
          {{ cadConfig.peak_threshold ?? t('settings.RadioSettings.notCalibrated') }}
        </span>
      </div>

      <!-- Min Threshold -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RadioSettings.minThreshold') }}</span>
        <span class="text-content-primary font-mono text-sm">
          {{ cadConfig.min_threshold ?? t('settings.RadioSettings.notCalibrated') }}
        </span>
      </div>
    </div>
  </div>
</template>
