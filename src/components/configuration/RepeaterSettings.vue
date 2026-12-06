<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import Spinner from '@/components/ui/Spinner.vue';
import { useSystemStore } from '@/stores/system';
import type { SystemStats } from '@/types/api';
import apiClient from '@/utils/api';
import { ApiService } from '@/utils/api';
import LocationPicker from '@/components/modals/LocationPicker.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

const { t } = useI18n();

const systemStore = useSystemStore();

const config = computed(() => systemStore.stats?.config || {});
const repeaterConfig = computed(() => config.value.repeater || {});
const stats = computed(() => systemStore.stats as SystemStats | null);

// Editable form values
const isEditing = ref(false);
const isSaving = ref(false);
const error = useUiMessageRef(t, null);
const successMessage = useUiMessageRef(t, null);
const showMapPicker = ref(false);

const nodeNameInput = ref('');
const latitudeInput = ref(0);
const longitudeInput = ref(0);
const advertIntervalInput = ref(0);
const directAdvertIntervalInput = ref(0);
const pathHashModeInput = ref(1); // 1, 2, or 3 bytes (UI); backend uses 0, 1, 2

// Mesh config: path_hash_mode 0=1-byte, 1=2-byte, 2=3-byte
const meshConfig = computed(() => config.value.mesh || {});

const getNumericConfigValue = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'parsedValue' in (value as Record<string, unknown>) &&
    typeof (value as { parsedValue?: unknown }).parsedValue === 'number'
  ) {
    return (value as { parsedValue: number }).parsedValue;
  }
  return undefined;
};

const getDirectAdvertIntervalHours = (): number | undefined => {
  return getNumericConfigValue(repeaterConfig.value.direct_advert_interval_hours);
};

const formatHours = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
};

// Load current values into form
watch(
  [config, repeaterConfig, meshConfig],
  () => {
    if (!isEditing.value) {
      nodeNameInput.value = config.value.node_name || '';
      latitudeInput.value = repeaterConfig.value.latitude || 0;
      longitudeInput.value = repeaterConfig.value.longitude || 0;
      advertIntervalInput.value = repeaterConfig.value.send_advert_interval_hours || 0;
      directAdvertIntervalInput.value = getDirectAdvertIntervalHours() || 0;
      const phm = meshConfig.value.path_hash_mode;
      pathHashModeInput.value = phm === 0 || phm === 1 || phm === 2 ? phm + 1 : 1;
    }
  },
  { immediate: true },
);

const nodeName = computed(() => {
  return config.value.node_name || t('settings.RepeaterSettings.notSet');
});

const localHash = computed(() => {
  return (stats.value as SystemStats & { local_hash?: string })?.local_hash || t('settings.RepeaterSettings.notAvailable');
});

const publicKey = computed(() => {
  const key = stats.value?.public_key;
  if (!key || key === 'Not set') return t('settings.RepeaterSettings.notSet');
  return key;
});

const latitude = computed(() => {
  const lat = repeaterConfig.value.latitude;
  return lat && lat !== 0 ? lat.toFixed(6) : t('settings.RepeaterSettings.notSet');
});

const longitude = computed(() => {
  const lng = repeaterConfig.value.longitude;
  return lng && lng !== 0 ? lng.toFixed(6) : t('settings.RepeaterSettings.notSet');
});

const mode = computed(() => {
  const m = repeaterConfig.value.mode;
  if (!m) return t('settings.RepeaterSettings.notSet');
  if (m === 'no_tx') return t('settings.RepeaterSettings.noTx');
  if (m === 'forward') return t('settings.RepeaterSettings.forward');
  if (m === 'monitor') return t('settings.RepeaterSettings.monitor');
  return m;
});

const advertInterval = computed(() => {
  const interval = repeaterConfig.value.send_advert_interval_hours;
  if (interval === undefined) return t('settings.RepeaterSettings.notSet');
  if (interval === 0) return t('settings.RepeaterSettings.disabled');
  return t('settings.RepeaterSettings.hourCount', { count: interval });
});

const directAdvertInterval = computed(() => {
  const interval = getDirectAdvertIntervalHours();
  if (interval === undefined) return t('settings.RepeaterSettings.notSet');
  if (interval === 0) return t('settings.RepeaterSettings.disabled');
  const displayValue = formatHours(interval);
  return t('settings.RepeaterSettings.hourCount', { count: Number(displayValue) });
});

const pathHashModeDisplay = computed(() => {
  const phm = meshConfig.value.path_hash_mode;
  if (phm === 0 || phm === 1 || phm === 2) return phm + 1 + (phm === 0 ? t('settings.RepeaterSettings.byte') : t('settings.RepeaterSettings.bytes'));
  return t('settings.RepeaterSettings.notSet');
});

const startEditing = () => {
  isEditing.value = true;
  error.value = null;
  successMessage.value = null;
};

const cancelEditing = () => {
  isEditing.value = false;
  error.value = null;
  // Reload values
  nodeNameInput.value = config.value.node_name || '';
  latitudeInput.value = repeaterConfig.value.latitude || 0;
  longitudeInput.value = repeaterConfig.value.longitude || 0;
  advertIntervalInput.value = repeaterConfig.value.send_advert_interval_hours || 0;
  directAdvertIntervalInput.value = getDirectAdvertIntervalHours() || 0;
  const phm = meshConfig.value.path_hash_mode;
  pathHashModeInput.value = phm === 0 || phm === 1 || phm === 2 ? phm + 1 : 1;
};

const saveChanges = async () => {
  isSaving.value = true;
  error.value = null;
  successMessage.value = null;

  try {
    const payload: Record<string, string | number> = {};

    if (nodeNameInput.value) payload.node_name = nodeNameInput.value;
    payload.latitude = latitudeInput.value;
    payload.longitude = longitudeInput.value;
    payload.flood_advert_interval_hours = advertIntervalInput.value;
    payload.direct_advert_interval_hours = directAdvertIntervalInput.value;
    payload.path_hash_mode = pathHashModeInput.value - 1; // 1/2/3 bytes -> 0/1/2

    const response = await apiClient.post('/update_radio_config', payload);
    const data = response.data as any;

    if (data.message || data.persisted) {
      successMessage.value = data.message || uiMessage('settings.RepeaterSettings.settingsSavedSuccessfully');
      isEditing.value = false;

      await systemStore.fetchStats();

      setTimeout(() => {
        successMessage.value = null;
      }, 3000);
    } else if (data.error) {
      error.value = data.error;
    } else {
      error.value = uiMessage('settings.RepeaterSettings.unknownResponseFromServer');
    }
  } catch (err: unknown) {
    console.error('Failed to update repeater settings:', err);
    const e = err as { response?: { data?: { error?: string } } };
    error.value = e.response?.data?.error || uiMessage('settings.RepeaterSettings.failedToUpdateSettings');
  } finally {
    isSaving.value = false;
  }
};

const openMapPicker = () => {
  showMapPicker.value = true;
};

const handleLocationSelect = (location: { latitude: number; longitude: number }) => {
  latitudeInput.value = location.latitude;
  longitudeInput.value = location.longitude;
};

// Vanity Key Generator
const showKeygenDialog = ref(false);
const keygenPrefix = ref('');
const keygenGenerating = ref(false);
const keygenResult = ref<{ public_hex: string; private_hex: string; attempts: number } | null>(
  null,
);
const keygenError = useUiMessageRef(t, null);
const showApplyConfirm = ref(false);
const keygenApplying = ref(false);
const keygenAdvanced = ref(false);

const keygenElapsed = ref(0);
let keygenTimer: ReturnType<typeof setInterval> | null = null;

const maxPrefixLength = computed(() => (keygenAdvanced.value ? 8 : 4));

const isValidPrefix = computed(() => {
  const p = keygenPrefix.value.trim();
  if (!p || p.length > maxPrefixLength.value) return false;
  return /^[0-9a-fA-F]+$/.test(p);
});

const difficultyHint = computed(() => {
  const len = keygenPrefix.value.trim().length;
  if (len === 0) return '';
  if (len === 1) return t('settings.RepeaterSettings.veryFast16AttemptsOnAverage');
  if (len === 2) return t('settings.RepeaterSettings.fast256AttemptsOnAverage');
  if (len === 3) return t('settings.RepeaterSettings.moderate4096AttemptsAFewSeconds');
  if (len === 4) return t('settings.RepeaterSettings.slow65536AttemptsMayTake1030');
  if (len === 5) return t('settings.RepeaterSettings.verySlow1MillionAttemptsCouldTakeMinutes');
  if (len === 6) return t('settings.RepeaterSettings.extremelySlow16MillionAttemptsCouldTakeA');
  if (len === 7) return t('settings.RepeaterSettings.extreme268MillionAttemptsMayNotComplete');
  return t('settings.RepeaterSettings.extreme4BillionAttemptsExtremelyUnlikelyToComplete');
});

const startTimer = () => {
  keygenElapsed.value = 0;
  keygenTimer = setInterval(() => {
    keygenElapsed.value++;
  }, 1000);
};

const stopTimer = () => {
  if (keygenTimer) {
    clearInterval(keygenTimer);
    keygenTimer = null;
  }
};

onBeforeUnmount(() => stopTimer());

const openKeygenDialog = () => {
  keygenPrefix.value = '';
  keygenResult.value = null;
  keygenError.value = null;
  showApplyConfirm.value = false;
  keygenAdvanced.value = false;
  showKeygenDialog.value = true;
};

const generateKey = async () => {
  keygenGenerating.value = true;
  keygenError.value = null;
  keygenResult.value = null;
  startTimer();
  try {
    const resp = await ApiService.generateVanityKey(keygenPrefix.value.trim());
    if (resp.success && resp.data) {
      keygenResult.value = resp.data;
    } else {
      keygenError.value = resp.error || uiMessage('settings.RepeaterSettings.generationFailed');
    }
  } catch (err: unknown) {
    const e = err as { response?: { data?: { error?: string } }; message?: string };
    keygenError.value = e.response?.data?.error || e.message || uiMessage('settings.RepeaterSettings.generationFailed');
  } finally {
    stopTimer();
    keygenGenerating.value = false;
  }
};

const applyGeneratedKey = async () => {
  if (!keygenResult.value) return;
  keygenApplying.value = true;
  keygenError.value = null;
  try {
    const resp = await ApiService.generateVanityKey(keygenPrefix.value.trim(), true);
    if (resp.success && resp.data) {
      keygenResult.value = resp.data;
      showApplyConfirm.value = false;
      showKeygenDialog.value = false;
      successMessage.value =
        uiMessage('settings.RepeaterSettings.newIdentityKeyAppliedRestartTheRepeaterFor');
      await systemStore.fetchStats();
      setTimeout(() => {
        successMessage.value = null;
      }, 8000);
    } else {
      keygenError.value = resp.error || uiMessage('settings.RepeaterSettings.failedToApplyKey');
    }
  } catch (err: unknown) {
    const e = err as { response?: { data?: { error?: string } }; message?: string };
    keygenError.value = e.response?.data?.error || e.message || uiMessage('settings.RepeaterSettings.failedToApplyKey');
  } finally {
    keygenApplying.value = false;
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
    :label="t('settings.RepeaterSettings.repeaterSettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.RepeaterSettings.repeaterSettings') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RepeaterSettings.configureRepeaterIdentityLocationAndNetworkSettings') }}</p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0">
        <button
          v-if="!isEditing"
          @click="startEditing"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
        >
          {{ t('settings.RepeaterSettings.editSettings') }}
        </button>
        <template v-else>
          <button
            @click="cancelEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.RepeaterSettings.cancel') }}
          </button>
          <button
            @click="saveChanges"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ isSaving ? t('settings.RepeaterSettings.saving') : t('settings.RepeaterSettings.saveChanges') }}
          </button>
        </template>
      </div>
    </div>

    <!-- Success Message -->
    <div
      v-if="successMessage"
      class="bg-accent-green/opacity-light dark:bg-accent-green/opacity-light border border-accent-green dark:border-accent-green/opacity-medium rounded-lg p-3"
    >
      <p class="text-accent-green text-sm">{{ successMessage }}</p>
    </div>

    <!-- Error Message -->
    <div
      v-if="error"
      class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-light border border-accent-red dark:border-accent-red/opacity-medium rounded-lg p-3"
    >
      <p class="text-accent-red text-sm">{{ error }}</p>
    </div>

    <!-- General Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <h3 class="text-lg font-semibold text-content-primary pb-2">{{ t('settings.RepeaterSettings.generalSettings') }}</h3>

      <!-- Node Name -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RepeaterSettings.nodeName') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm break-all"
        >
          {{ nodeName }}
        </div>
        <input
          v-else
          v-model="nodeNameInput"
          type="text"
          maxlength="50"
          class="cfg-input min-h-11 w-full sm:w-64"
          :placeholder="t('settings.RepeaterSettings.enterNodeName')"
        />
      </div>

      <!-- Local Hash (Read-only) -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RepeaterSettings.localHash') }}</span
        >
        <span class="text-content-primary font-mono text-xs break-all">{{
          localHash
        }}</span>
      </div>

      <!-- Public Key (Read-only) -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span
          class="text-content-secondary dark:text-content-muted text-xs sm:text-sm flex-shrink-0"
          >{{ t('settings.RepeaterSettings.publicKey') }}</span
        >
        <div class="flex items-center gap-2 min-w-0 sm:justify-end">
          <span
            class="text-content-primary font-mono text-xs break-all sm:text-right min-w-0"
            >{{ publicKey }}</span
          >
          <button
            v-if="isEditing"
            @click="openKeygenDialog"
            class="min-h-11 min-w-11 max-w-full flex-shrink-0 px-2 py-1 text-xs bg-primary/opacity-light hover:bg-primary/opacity-medium text-content-secondary dark:text-content-muted rounded border border-primary/opacity-medium transition-colors whitespace-nowrap"
          >
            {{ t('settings.RepeaterSettings.generateNewKey') }}
          </button>
        </div>
      </div>

      <!-- Mode (Read-only) -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RepeaterSettings.mode') }}</span>
        <span class="text-content-primary font-mono text-sm">{{
          mode
        }}</span>
      </div>

      <!-- Path hash length -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.RepeaterSettings.pathHashLength') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ pathHashModeDisplay }}
        </div>
        <select
          v-else
          v-model.number="pathHashModeInput"
          class="cfg-select min-h-11 w-full sm:w-32"
        >
          <option :value="1">{{ t('settings.RepeaterSettings.label1Byte') }}</option>
          <option :value="2">{{ t('settings.RepeaterSettings.label2Bytes') }}</option>
          <option :value="3">{{ t('settings.RepeaterSettings.label3Bytes') }}</option>
        </select>
      </div>

      <!-- Advertisement Interval -->
      <div class="flex flex-col py-2 gap-2">
        <div class="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.RepeaterSettings.periodicAdvertisementInterval') }}</span
          >
          <div
            v-if="!isEditing"
            class="text-content-primary font-mono text-sm sm:ml-4"
          >
            {{ advertInterval }}
          </div>
          <div v-else class="flex flex-wrap items-center gap-2">
            <input
              v-model.number="advertIntervalInput"
              type="number"
              min="0"
              max="168"
              class="cfg-input min-h-11 w-20"
            />
            <span class="text-content-muted text-sm">{{ t('settings.RepeaterSettings.hours') }}</span>
          </div>
        </div>
        <span class="text-content-muted text-xs"
          >{{ t('settings.RepeaterSettings.howOftenTheRepeaterSendsAnAdvertisementPacket') }}</span
        >
      </div>

      <!-- Direct Advertisement Interval -->
      <div class="flex flex-col py-2 gap-2 border-t border-stroke-subtle dark:border-stroke/opacity-light">
        <div class="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.RepeaterSettings.additionalDirectAdvertInterval') }}</span
          >
          <div
            v-if="!isEditing"
            class="text-content-primary font-mono text-sm sm:ml-4"
          >
            {{ directAdvertInterval }}
          </div>
          <div v-else class="flex flex-wrap items-center gap-2">
            <input
              v-model.number="directAdvertIntervalInput"
              type="number"
              step="0.5"
              min="0"
              max="168"
              class="cfg-input min-h-11 w-20"
            />
            <span class="text-content-muted text-sm">{{ t('settings.RepeaterSettings.hours') }}</span>
          </div>
        </div>
        <span class="text-content-muted text-xs"
          >{{ t('settings.RepeaterSettings.secondAdvertCadenceForRepeaterOriginatedAdverts0') }}</span
        >
      </div>
    </div>

    <!-- Location Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <div class="pb-2">
        <h3 class="text-lg font-semibold text-content-primary mb-3">{{ t('settings.RepeaterSettings.locationSettings') }}</h3>
        <button
          v-if="isEditing"
          @click="openMapPicker"
          class="min-h-11 min-w-11 max-w-full btn-primary flex items-center gap-2"
          :title="t('settings.RepeaterSettings.pickLocationOnMap')"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          {{ t('settings.RepeaterSettings.pickLocationOnMap2') }}
        </button>
      </div>

      <!-- Manual Latitude -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RepeaterSettings.manualLatitude') }}</span>
        <div v-if="!isEditing" class="text-content-primary font-mono text-sm">
          {{ latitude }}
        </div>
        <input
          v-else
          v-model.number="latitudeInput"
          type="number"
          step="0.000001"
          min="-90"
          max="90"
          class="cfg-input min-h-11 w-full sm:w-48"
        />
      </div>

      <!-- Manual Longitude -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.RepeaterSettings.manualLongitude') }}</span>
        <div v-if="!isEditing" class="text-content-primary font-mono text-sm">
          {{ longitude }}
        </div>
        <input
          v-else
          v-model.number="longitudeInput"
          type="number"
          step="0.000001"
          min="-180"
          max="180"
          class="cfg-input min-h-11 w-full sm:w-48"
        />
      </div>
    </div>

    <!-- Location Picker Modal -->
    <LocationPicker
      :is-open="showMapPicker"
      :latitude="latitudeInput"
      :longitude="longitudeInput"
      @close="showMapPicker = false"
      @select="handleLocationSelect"
    />

    <!-- Vanity Key Generator Dialog -->
    <Teleport to="body">
      <div
        v-if="showKeygenDialog"
        class="modal-backdrop"
        @click.self="showKeygenDialog = false"
      >
        <div
          class="bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] shadow-2xl w-full max-w-md p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto"
        >
          <h3 class="text-xl font-semibold text-content-primary">
            {{ t('settings.RepeaterSettings.generateVanityIdentityKey') }}
          </h3>
          <p class="text-xs text-content-muted">
            {{ t('settings.RepeaterSettings.generateANewEd25519IdentityKeyWhosePublic') }}
          </p>

          <!-- Prefix Input -->
          <div>
            <label
              class="block text-sm font-medium text-content-secondary dark:text-content-muted mb-2"
              >{{ t('settings.RepeaterSettings.prefixLabel', { max: maxPrefixLength }) }}</label
            >
            <input
              v-model="keygenPrefix"
              type="text"
              :maxlength="maxPrefixLength"
              :placeholder="t('settings.RepeaterSettings.eGF8a1')"
              :disabled="keygenGenerating"
              class="cfg-input min-h-11 py-2 placeholder-content-muted dark:placeholder-content-muted font-mono uppercase disabled:opacity-50"
            />
            <p v-if="keygenPrefix && !isValidPrefix" class="text-accent-red text-xs mt-1">
              {{ t('settings.RepeaterSettings.invalidPrefix', { max: maxPrefixLength }) }}
            </p>
            <p
              v-else-if="difficultyHint"
              class="text-content-muted text-xs mt-1"
            >
              {{ difficultyHint }}
            </p>
          </div>

          <!-- Advanced Toggle -->
          <div>
            <button
              @click="keygenAdvanced = !keygenAdvanced"
              :disabled="keygenGenerating"
              class="min-h-11 min-w-11 max-w-full text-xs text-content-muted hover:text-content-secondary dark:hover:text-content-secondary transition-colors disabled:opacity-50 flex items-center gap-1"
            >
              <svg
                class="w-3 h-3 transition-transform"
                :class="{ 'rotate-90': keygenAdvanced }"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
              {{ t('settings.RepeaterSettings.advanced') }}
            </button>
            <div
              v-if="keygenAdvanced"
              class="mt-2 bg-accent-amber/opacity-light border border-accent-amber/opacity-medium rounded-lg p-3"
            >
              <p class="text-accent-amber text-xs font-medium">
                {{ t('settings.RepeaterSettings.extendedPrefixModeUpTo8Characters') }}
              </p>
              <p class="text-accent-amber text-xs mt-1">
                {{ t('settings.RepeaterSettings.prefixesLongerThan4CharactersRequireExponentiallyMore') }}
              </p>
            </div>
          </div>

          <!-- Generating Progress -->
          <div
            v-if="keygenGenerating"
            class="flex items-center gap-3 bg-primary/opacity-light border border-primary/opacity-medium rounded-lg p-3"
          >
            <Spinner size="sm" class="flex-shrink-0" />
            <div>
              <p class="text-primary text-xs font-medium">
                {{ t('settings.RepeaterSettings.searchingPrefix', { prefix: keygenPrefix.toUpperCase() }) }}
              </p>
              <p class="text-primary text-xs mt-0.5">
                {{ t('settings.RepeaterSettings.elapsed') }} {{ keygenElapsed }}s
              </p>
            </div>
          </div>

          <!-- Error -->
          <div v-if="keygenError" class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-3">
            <p class="text-accent-red text-sm">{{ keygenError }}</p>
          </div>

          <!-- Result -->
          <div
            v-if="keygenResult"
            class="bg-accent-green/opacity-light border border-accent-green/opacity-heavy dark:border-accent-green/opacity-medium rounded-lg p-3 space-y-2"
          >
            <p class="text-accent-green text-sm font-medium">
              {{ t('settings.RepeaterSettings.foundAfter', { count: keygenResult.attempts }) }}
            </p>
            <div>
              <span class="text-xs text-content-muted">{{ t('settings.RepeaterSettings.publicKey2') }}</span>
              <p class="font-mono text-xs break-all text-content-primary">
                {{ keygenResult.public_hex }}
              </p>
            </div>
          </div>

          <!-- Apply Confirmation -->
          <div
            v-if="showApplyConfirm && keygenResult"
            class="bg-accent-amber/opacity-light border border-accent-amber/opacity-medium rounded-lg p-3"
          >
            <p class="text-accent-amber text-sm font-medium">
              {{ t('settings.RepeaterSettings.warningThisWillReplaceYourCurrentIdentityKey') }}
            </p>
            <p class="text-accent-amber text-xs mt-1">
              {{ t('settings.RepeaterSettings.yourNodeAddressAndPublicKeyWillChange') }}
            </p>
            <div class="flex flex-wrap gap-2 mt-3">
              <button
                @click="applyGeneratedKey"
                :disabled="keygenApplying"
                class="min-h-11 min-w-11 max-w-full px-3 py-1.5 bg-accent-red/opacity-light hover:bg-accent-red/opacity-light text-white rounded-lg text-xs transition-colors disabled:opacity-50"
              >
                {{ keygenApplying ? t('settings.RepeaterSettings.applying') : t('settings.RepeaterSettings.confirmReplaceKey') }}
              </button>
              <button
                @click="showApplyConfirm = false"
                :disabled="keygenApplying"
                class="min-h-11 min-w-11 max-w-full btn-secondary-xs"
              >
                {{ t('settings.RepeaterSettings.cancel') }}
              </button>
            </div>
          </div>

          <!-- Action Buttons -->
          <div class="flex flex-wrap justify-end gap-3 mt-6">
            <button
              @click="showKeygenDialog = false"
              :disabled="keygenGenerating"
              class="min-h-11 min-w-11 max-w-full px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light transition-colors"
            >
              {{ t('settings.RepeaterSettings.close') }}
            </button>
            <button
              v-if="!keygenResult"
              @click="generateKey"
              :disabled="!isValidPrefix || keygenGenerating"
              class="min-h-11 min-w-11 max-w-full btn-primary"
            >
              {{ keygenGenerating ? t('settings.RepeaterSettings.generating') : t('settings.RepeaterSettings.generate') }}
            </button>
            <template v-else>
              <button
                @click="
                  keygenResult = null;
                  keygenError = null;
                "
                class="min-h-11 min-w-11 max-w-full btn-primary"
              >
                {{ t('settings.RepeaterSettings.tryAgain') }}
              </button>
              <button
                v-if="!showApplyConfirm"
                @click="showApplyConfirm = true"
                class="min-h-11 min-w-11 max-w-full cfg-btn-danger"
              >
                {{ t('settings.RepeaterSettings.applyKey') }}
              </button>
            </template>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
