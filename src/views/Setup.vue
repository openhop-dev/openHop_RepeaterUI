<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { onMounted, computed, nextTick, ref, watch } from 'vue';
import { Cpu, Usb, Wifi } from '@lucide/vue';
import { useSetupStore } from '@/stores/setup';
import { ApiService } from '@/utils/api';
import ThemeToggle from '@/components/ThemeToggle.vue';
import Spinner from '@/components/ui/Spinner.vue';
import RestartModal from '@/components/modals/RestartModal.vue';
import TxPowerNoticeModal from '@/components/modals/TxPowerNoticeModal.vue';
import { canonicalModemTransport } from '@/utils/modemTransport';

const setupStore = useSetupStore();

defineOptions({ name: 'SetupView' });

const showDialog = ref(false);
const dialogTitle = useUiMessageRef(t, '');
const dialogMessage = useUiMessageRef(t, '');
const dialogType = ref<'error'>('error');
const showRestartModal = ref(false);
const serialDevices = ref<Array<{ device: string; description?: string }>>([]);
const serialDevicesLoading = ref(false);
const serialDevicesError = useUiMessageRef(t, '');
const useCustomUsbPath = ref(false);
const showTxPowerNoticeModal = ref(false);
const txPowerNoticeConfirmed = ref(false);
const txPowerNoticeAcknowledged = ref(false);
const nextActionButtonRef = ref<HTMLElement | null>(null);
const setupMode = ref<'new' | 'restore' | null>(null);
const backupInputRef = ref<HTMLInputElement | null>(null);
const backupFile = ref<File | null>(null);
const isRestoringBackup = ref(false);
const restoreError = useUiMessageRef(t, null);
const restartModalMessage = useUiMessageRef(t, uiMessage('screens.Setup.setup_complete_the_service_is_restarting_this_may'));
const restartModalTitle = useUiMessageRef(t, uiMessage('screens.Setup.service_restart_required'));
const restartModalStartImmediately = ref(true);

const RESTORE_SECTION_HINTS = new Set([
  'repeater',
  'mesh',
  'radio',
  'sx1262',
  'ch341',
  'kiss',
  'modem_usb',
  'modem_tcp',
  'pymc_usb',
  'pymc_tcp',
  'mqtt_brokers',
  'mqtt',
  'identities',
  'delays',
  'web',
  'letsmesh',
  'glass',
  'logging',
  'radio_type',
]);

const selectedTxPowerForWarning = computed(() => {
  if (setupStore.useCustomRadio) {
    const n = Number(setupStore.customRadio.tx_power);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(setupStore.selectedRadioPreset?.tx_power ?? 14);
  return Number.isFinite(n) ? n : 14;
});

function selectedHardwareKey(): string {
  const key = canonicalModemTransport(setupStore.selectedHardware?.key ?? '');
  return typeof key === 'string' ? key : '';
}

function isUsbHardwareSelected(): boolean {
  const key = selectedHardwareKey();
  return key === 'kiss' || key === 'modem_usb';
}

async function loadSerialDevices() {
  serialDevicesLoading.value = true;
  serialDevicesError.value = '';
  try {
    const result = await ApiService.getSerialPorts();
    if (result.success && Array.isArray(result.data)) {
      serialDevices.value = result.data;
    } else {
      serialDevices.value = [];
      serialDevicesError.value = result.error || uiMessage('screens.Setup.could_not_load_usb_serial_devices');
    }
  } catch (error: unknown) {
    const e = error as { message?: string };
    serialDevices.value = [];
    serialDevicesError.value = e.message || uiMessage('screens.Setup.could_not_load_usb_serial_devices');
  } finally {
    serialDevicesLoading.value = false;
  }
}

// Map preset titles to flag emojis
const getFlagEmoji = (title: string): string => {
  const lowerTitle = title.toLowerCase();
  if (lowerTitle.includes('australia')) return '🇦🇺';
  if (lowerTitle.includes('eu') || lowerTitle.includes('uk')) return '🇪🇺';
  if (lowerTitle.includes('czech')) return '🇨🇿';
  if (lowerTitle.includes('new zealand')) return '🇳🇿';
  if (lowerTitle.includes('portugal')) return '🇵🇹';
  if (lowerTitle.includes('switzerland')) return '🇨🇭';
  if (lowerTitle.includes('usa') || lowerTitle.includes('canada')) return '🇺🇸';
  if (lowerTitle.includes('vietnam')) return '🇻🇳';
  return '🌍'; // Default world emoji
};

onMounted(async () => {
  // Load hardware options and radio presets
  await Promise.all([setupStore.fetchHardwareOptions(), setupStore.fetchRadioPresets(), loadSerialDevices()]);
});

watch(
  () => setupStore.selectedHardware?.key,
  () => {
    if (isUsbHardwareSelected()) {
      void loadSerialDevices();
    } else {
      useCustomUsbPath.value = false;
    }
  },
);

watch(
  [
    () => setupStore.useCustomRadio,
    () => setupStore.selectedRadioPreset?.title,
    () => setupStore.customRadio.tx_power,
  ],
  () => {
    txPowerNoticeAcknowledged.value = false;
    txPowerNoticeConfirmed.value = false;
  },
);

const progressPercentage = computed(() => {
  return (setupStore.currentStep / setupStore.totalSteps) * 100;
});

const canProceed = computed(() => {
  if (setupStore.currentStep === 1) {
    return setupMode.value === 'new';
  }
  return setupStore.canGoNext;
});

const showWizardNavigation = computed(() => {
  return !(setupStore.currentStep === 1 && setupMode.value === 'restore');
});

type ConnectionType = 'gpio' | 'usb' | 'network';

const connectionFilters = computed<Array<{ key: ConnectionType; title: string; description: string }>>(() => [
  {
    key: 'gpio',
    title: t('screens.Setup.hat_gpio_based_device'),
    description: t('screens.Setup.direct_spi_gpio_connected_hats_and_board_integrated'),
  },
  {
    key: 'usb',
    title: t('screens.Setup.usb_connection'),
    description: t('screens.Setup.usb_attached_modems_including_ch341_and_openhop_modem'),
  },
  {
    key: 'network',
    title: t('screens.Setup.network_wi_fi_based'),
    description: t('screens.Setup.remote_openhop_modem_reached_over_lan_wi_fi'),
  },
]);

function getHardwareConnectionType(
  hardware: { key: string; config?: Record<string, unknown> },
): ConnectionType | null {
  const key = hardware.key.toLowerCase();
  if (key === 'kiss') {
    return 'usb';
  }

  const configured = String(hardware.config?.connection_type || '').toLowerCase();
  if (configured === 'usb' || configured === 'network' || configured === 'gpio') {
    return configured;
  }

  if (key.includes('ch341') || key === 'modem_usb') return 'usb';
  if (key === 'modem_tcp') return 'network';
  return 'gpio';
}

const filteredHardwareOptions = computed(() => {
  const selected = setupStore.selectedHardwareConnection;
  if (!selected) return [];

  return setupStore.hardwareOptions.filter((hardware) => getHardwareConnectionType(hardware) === selected);
});

function selectConnectionFilter(connection: ConnectionType) {
  setupStore.selectedHardwareConnection = connection;
  if (
    setupStore.selectedHardware &&
    !filteredHardwareOptions.value.some((option) => option.key === setupStore.selectedHardware?.key)
  ) {
    setupStore.selectedHardware = null;
  }
}

function scrollToNextAction() {
  void nextTick(() => {
    nextActionButtonRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

async function handleNext() {
  if (setupStore.currentStep === 1 && setupMode.value !== 'new') {
    return;
  }

  if (
    setupStore.currentStep === 5 &&
    setupStore.canGoNext &&
    !txPowerNoticeAcknowledged.value &&
    selectedTxPowerForWarning.value !== null
  ) {
    showTxPowerNoticeModal.value = true;
    return;
  }

  if (setupStore.isLastStep) {
    // Complete setup
    const result = await setupStore.completeSetup();
    if (result.success) {
      restartModalTitle.value = uiMessage('screens.Setup.service_restart_required');
      restartModalMessage.value = uiMessage('screens.Setup.setup_complete_the_service_is_restarting_this_may');
      restartModalStartImmediately.value = true;
      showRestartModal.value = true;
    } else {
      // Show error dialog
      dialogType.value = 'error';
      dialogTitle.value = uiMessage('screens.Setup.setup_failed');
      dialogMessage.value = result.error || uiMessage('screens.Setup.an_unknown_error_occurred');
      showDialog.value = true;
    }
  } else {
    setupStore.nextStep();
  }
}

function selectSetupMode(mode: 'new' | 'restore') {
  setupMode.value = mode;
  restoreError.value = null;
  if (mode === 'restore') {
    setupStore.error = null;
  }
}

function openBackupPicker() {
  backupInputRef.value?.click();
}

function handleBackupSelected(event: Event) {
  restoreError.value = null;
  const input = event.target as HTMLInputElement;
  backupFile.value = input.files?.[0] || null;
}

function extractConfigFromBackup(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') return null;

  const root = payload as Record<string, unknown>;
  const wrappedData = root.data;
  if (wrappedData && typeof wrappedData === 'object') {
    const wrappedConfig = (wrappedData as Record<string, unknown>).config;
    if (wrappedConfig && typeof wrappedConfig === 'object') {
      return wrappedConfig as Record<string, unknown>;
    }
  }

  const directConfig = root.config;
  if (directConfig && typeof directConfig === 'object') {
    return directConfig as Record<string, unknown>;
  }

  if (Object.keys(root).some((key) => RESTORE_SECTION_HINTS.has(key))) {
    return root;
  }

  return null;
}

async function restoreBackup() {
  if (!backupFile.value || isRestoringBackup.value) return;

  isRestoringBackup.value = true;
  restoreError.value = null;
  setupStore.error = null;

  try {
    const raw = await backupFile.value.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new UiMessageError(uiMessage('screens.Setup.backup_file_is_not_valid_json'));
    }

    const config = extractConfigFromBackup(parsed);
    if (!config) {
      throw new UiMessageError(uiMessage('screens.Setup.backup_file_does_not_contain_a_valid_config'));
    }

    const result = await ApiService.importConfig(config);
    if (!result.success) {
      throw new UiMessageError(result.error || uiMessage('screens.Setup.restore_failed'));
    }

    restartModalTitle.value = uiMessage('screens.Setup.restore_applied');
    restartModalMessage.value = uiMessage('screens.Setup.backup_restored_successfully_restart_the_service_to_apply');
    restartModalStartImmediately.value = false;
    showRestartModal.value = true;
  } catch (error: unknown) {
    restoreError.value = error instanceof UiMessageError
      ? error.uiMessage
      : error instanceof Error
        ? error.message
        : uiMessage('screens.Setup.failed_to_restore_backup');
  } finally {
    isRestoringBackup.value = false;
  }
}

function closeTxPowerNotice() {
  showTxPowerNoticeModal.value = false;
  txPowerNoticeConfirmed.value = false;
}

async function confirmTxPowerNoticeAndContinue() {
  if (!txPowerNoticeConfirmed.value) return;
  txPowerNoticeAcknowledged.value = true;
  showTxPowerNoticeModal.value = false;
  await handleNext();
}

function handleBack() {
  setupStore.previousStep();
}

function closeDialog() {
  showDialog.value = false;
}


const stepTitles = computed(() => [
  t('screens.Setup.welcome'),
  t('screens.Setup.repeater_name'),
  t('screens.Setup.connection_type'),
  t('screens.Setup.hardware_connection'),
  t('screens.Setup.radio_configuration'),
  t('screens.Setup.security_setup'),
]);
</script>

<template>
  <div
    class="screen-mobile-page min-h-screen bg-background dark:bg-background overflow-hidden relative flex flex-wrap items-center justify-center p-4"
  >
    <!-- Theme Toggle in top right -->
    <div class="absolute top-4 right-4 z-20">
      <ThemeToggle />
    </div>
    <!-- Animated Background Gradients -->
    <div
      class="bg-gradient-light dark:bg-gradient-dark absolute rounded-full -rotate-[24.22deg] w-[705px] h-[512px] blur-[120px] opacity-80 animate-pulse-slow -top-[79px] left-[575px] mix-blend-multiply dark:mix-blend-screen pointer-events-none"
    ></div>

    <div
      class="bg-gradient-light dark:bg-gradient-dark absolute rounded-full -rotate-[24.22deg] w-[705px] h-[512px] blur-[120px] opacity-75 animate-pulse-slower -top-[94px] -left-[92px] mix-blend-multiply dark:mix-blend-screen pointer-events-none"
    ></div>

    <div
      class="bg-gradient-light dark:bg-gradient-dark absolute rounded-full -rotate-[24.22deg] w-[705px] h-[512px] blur-[120px] opacity-80 animate-pulse-slowest top-[373px] left-[246px] mix-blend-multiply dark:mix-blend-screen pointer-events-none"
    ></div>

    <div class="w-full max-w-4xl relative z-10">
      <!-- Progress Bar -->
      <div class="mb-8" v-if="showWizardNavigation">
        <div class="flex flex-wrap justify-between mb-2">
          <span class="text-content-secondary dark:text-content-muted text-sm"
            >{{ t('screens.Setup.step_value1_of_value2', { value1: setupStore.currentStep, value2: setupStore.totalSteps }) }}</span
          >
          <span class="text-content-secondary dark:text-content-muted text-sm"
            >{{ t('screens.Setup.value1_complete', { value1: Math.round(progressPercentage) }) }}</span
          >
        </div>
        <div class="h-2 bg-stroke-subtle dark:bg-stroke/opacity-subtle rounded-full overflow-hidden">
          <div
            class="h-full bg-gradient-to-r from-primary to-primary/80 transition-all duration-500"
            :style="{ width: `${progressPercentage}%` }"
          />
        </div>
      </div>

      <!-- Main Card -->
      <div
        class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[20px] p-6 sm:p-8 md:p-12"
      >
        <!-- Step Indicator -->
        <div v-if="showWizardNavigation" class="flex flex-wrap justify-center mb-8">
          <div class="flex flex-wrap gap-2">
            <div
              v-for="step in setupStore.totalSteps"
              :key="step"
              :class="[
                'w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-all',
                step === setupStore.currentStep
                  ? 'bg-primary/opacity-medium text-primary'
                  : step < setupStore.currentStep
                    ? 'bg-primary/opacity-medium text-content-secondary dark:text-content-primary/opacity-heavy'
                    : 'bg-background-mute dark:bg-stroke/opacity-subtle text-content-muted',
              ]"
            >
              {{ step }}
            </div>
          </div>
        </div>

        <!-- Step Content -->
        <div class="mb-8">
          <h2
            class="text-2xl sm:text-3xl font-bold text-content-primary mb-2 text-center"
          >
            {{ stepTitles[setupStore.currentStep - 1] }}
          </h2>

          <!-- Welcome Step -->
          <div v-if="setupStore.currentStep === 1" class="space-y-6 mt-8">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl mx-auto">
              <button
                type="button"
                @click="selectSetupMode('restore')"
                :class="[
                  'p-6 rounded-[16px] border transition-all duration-300 text-left backdrop-blur-sm min-h-[180px] flex flex-col justify-between',
                  setupMode === 'restore'
                    ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                    : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                ]"
              >
                <div>
                  <div class="w-12 h-12 rounded-xl bg-primary/opacity-medium text-primary flex flex-wrap items-center justify-center mb-4">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M8 12l4 4m0 0l4-4m-4 4V4" />
                    </svg>
                  </div>
                  <h3 class="text-xl font-semibold text-content-primary mb-2">{{ t('screens.Setup.restore_backup') }}</h3>
                  <p class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.Setup.import_a_previously_exported_config_and_apply_it') }} </p>
                </div>
              </button>

              <button
                type="button"
                @click="selectSetupMode('new')"
                :class="[
                  'p-6 rounded-[16px] border transition-all duration-300 text-left backdrop-blur-sm min-h-[180px] flex flex-col justify-between',
                  setupMode === 'new'
                    ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                    : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                ]"
              >
                <div>
                  <div class="w-12 h-12 rounded-xl bg-primary/opacity-medium text-primary flex flex-wrap items-center justify-center mb-4">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                  </div>
                  <h3 class="text-xl font-semibold text-content-primary mb-2">{{ t('screens.Setup.set_up_new_repeater') }}</h3>
                  <p class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.Setup.run_the_step_by_step_wizard_for_a') }} </p>
                </div>
              </button>
            </div>

            <div
              v-if="setupMode === 'restore'"
              class="max-w-3xl mx-auto bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-[16px] p-5"
            >
              <input
                ref="backupInputRef"
                type="file"
                accept="application/json,.json"
                class="hidden"
                @change="handleBackupSelected"
              />
              <div class="flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  @click="openBackupPicker"
                  class="px-5 py-3 rounded-[12px] bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light text-content-primary hover:bg-stroke-subtle dark:hover:bg-white/opacity-light transition-all duration-300 font-medium"
                > {{ t('screens.Setup.choose_backup_file') }} </button>
                <div class="text-sm text-content-secondary dark:text-content-muted truncate">
                  {{ backupFile ? backupFile.name : t('screens.Setup.no_file_selected') }}
                </div>
              </div>


              <div class="mt-4">
                <button
                  type="button"
                  @click="restoreBackup"
                  :disabled="!backupFile || isRestoringBackup"
                  class="px-6 py-3 rounded-[12px] font-semibold transition-all duration-300 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  :class="
                    backupFile && !isRestoringBackup
                      ? 'bg-primary/opacity-medium hover:bg-primary/opacity-heavy text-primary border border-primary/opacity-heavy'
                      : 'bg-background-mute dark:bg-stroke/opacity-subtle text-content-muted border border-stroke-subtle dark:border-stroke/opacity-light'
                  "
                >
                  <Spinner v-if="isRestoringBackup" size="sm" color="white" />
                  <span>{{ isRestoringBackup ? t('screens.Setup.restoring_backup') : t('screens.Setup.restore_backup') }}</span>
                </button>
              </div>
            </div>

            <div class="text-center space-y-4">
              <div v-if="setupMode === null" class="text-content-secondary dark:text-content-muted text-sm"> {{ t('screens.Setup.choose_one_option_above_to_continue') }} </div>
              <div
                v-if="setupMode === 'new'"
                class="w-20 h-20 mx-auto bg-primary/opacity-medium rounded-full flex flex-wrap items-center justify-center mb-6"
              >
                <svg
                  class="w-10 h-10 text-primary"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
              </div>
              <p v-if="setupMode === 'new'" class="text-content-secondary dark:text-content-primary/opacity-heavy text-lg"> {{ t('screens.Setup.welcome_to_your_repeater_let_s_get_you') }} </p>
              <div v-if="setupMode === 'new'" class="bg-primary/opacity-light border border-primary/opacity-medium rounded-lg p-4 text-left">
                <p class="text-primary text-sm font-medium mb-2">{{ t('screens.Setup.you_ll_configure') }}</p>
                <ul class="space-y-2 text-content-secondary dark:text-content-primary/opacity-heavy text-sm">
                  <li class="flex items-center gap-2">
                    <svg
                      class="w-4 h-4 text-primary"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M5 13l4 4L19 7"
                      />
                    </svg> {{ t('screens.Setup.repeater_name_and_identification') }} </li>
                  <li class="flex items-center gap-2">
                    <svg
                      class="w-4 h-4 text-primary"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M5 13l4 4L19 7"
                      />
                    </svg> {{ t('screens.Setup.hardware_board_selection') }} </li>
                  <li class="flex items-center gap-2">
                    <svg
                      class="w-4 h-4 text-primary"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M5 13l4 4L19 7"
                      />
                    </svg> {{ t('screens.Setup.radio_frequency_and_settings') }} </li>
                  <li class="flex items-center gap-2">
                    <svg
                      class="w-4 h-4 text-primary"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M5 13l4 4L19 7"
                      />
                    </svg> {{ t('screens.Setup.admin_password_for_secure_access') }} </li>
                </ul>
              </div>
            </div>
          </div>

          <!-- Node Name Step -->
          <div v-else-if="setupStore.currentStep === 2" class="space-y-6 mt-8">
            <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-center mb-6"> {{ t('screens.Setup.choose_a_unique_name_for_your_repeater_this') }} </p>
            <div class="max-w-md mx-auto">
              <label
                class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                >{{ t('screens.Setup.repeater_name') }}</label
              >
              <input
                v-model="setupStore.nodeName"
                type="text"
                class="modal-input"
                :placeholder="t('screens.Setup.e_g_pyrpt0001')"
                maxlength="32"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-2"> {{ t('screens.Setup.use_letters_numbers_hyphens_or_underscores_3_32') }} </p>
            </div>
          </div>

          <!-- Connection Type Step -->
          <div v-else-if="setupStore.currentStep === 3" class="space-y-6 mt-8">
            <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-center mb-6"> {{ t('screens.Setup.choose_how_your_radio_hardware_connects_to_this') }} </p>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-5xl mx-auto">
              <button
                v-for="connection in connectionFilters"
                :key="connection.key"
                @click="selectConnectionFilter(connection.key)"
                :class="[
                  'p-6 rounded-[16px] border transition-all duration-300 text-left backdrop-blur-sm min-h-[220px] flex flex-col',
                  setupStore.selectedHardwareConnection === connection.key
                    ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                    : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                ]"
              >
                <div
                  :class="[
                    'mb-5 w-16 h-16 rounded-2xl flex items-center justify-center border transition-all duration-300',
                    setupStore.selectedHardwareConnection === connection.key
                      ? 'bg-primary/opacity-medium border-primary/opacity-heavy shadow-md shadow-primary/20'
                      : 'bg-white/60 dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-medium',
                  ]"
                >
                  <Cpu v-if="connection.key === 'gpio'" class="w-9 h-9 text-primary" :stroke-width="1.8" />
                  <Usb v-else-if="connection.key === 'usb'" class="w-9 h-9 text-primary" :stroke-width="1.8" />
                  <Wifi v-else class="w-9 h-9 text-primary" :stroke-width="1.8" />
                </div>
                <div class="font-semibold text-lg text-content-primary mb-2">
                  {{ connection.title }}
                </div>
                <div class="text-sm text-content-secondary dark:text-content-muted">
                  {{ connection.description }}
                </div>
              </button>
            </div>
          </div>

          <!-- Hardware Selection Step -->
          <div v-else-if="setupStore.currentStep === 4" class="mt-8">
            <div
              v-if="setupStore.isLoading"
              class="text-center text-content-secondary dark:text-content-muted"
            > {{ t('screens.Setup.loading_hardware_options') }} </div>
            <div
              v-else-if="!setupStore.selectedHardwareConnection"
              class="text-center text-content-secondary dark:text-content-muted"
            > {{ t('screens.Setup.choose_a_connection_type_first') }} </div>
            <div
              v-else-if="filteredHardwareOptions.length === 0"
              class="text-center text-content-secondary dark:text-content-muted"
            > {{ t('screens.Setup.no_hardware_options_available_for_this_connection_type') }} </div>
            <div v-else class="max-w-3xl mx-auto space-y-8">

              <!-- Phase 1: Hardware picker -->
              <div>
                <div class="flex flex-wrap items-center gap-3 mb-4">
                  <div
                    :class="[
                      'w-7 h-7 rounded-full flex items-center justify-center text-sm font-semibold flex-shrink-0 transition-all',
                      setupStore.selectedHardware
                        ? 'bg-primary/opacity-medium text-primary'
                        : 'bg-primary/opacity-medium text-primary',
                    ]"
                  >
                    <svg v-if="setupStore.selectedHardware" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
                    </svg>
                    <span v-else>1</span>
                  </div>
                  <h3 class="font-semibold text-content-primary">{{ t('screens.Setup.select_your_hardware_board') }}</h3>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pl-10">
                  <button
                    v-for="hardware in filteredHardwareOptions"
                    :key="hardware.key"
                    @click="
                      setupStore.selectedHardware = hardware;
                      scrollToNextAction();
                    "
                    :class="[
                      'p-4 rounded-[12px] border transition-all duration-300 text-left backdrop-blur-sm',
                      setupStore.selectedHardware?.key === hardware.key
                        ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                        : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                    ]"
                  >
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div class="font-medium text-content-primary mb-1">
                          {{ hardware.name }}
                        </div>
                        <div class="text-sm text-content-secondary dark:text-content-muted">
                          {{ hardware.description || hardware.key }}
                        </div>
                      </div>
                      <div v-if="setupStore.selectedHardware?.key === hardware.key" class="text-primary flex-shrink-0 mt-0.5">
                        <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd" />
                        </svg>
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <!-- Phase 2: Connection details (USB or TCP only) -->
              <Transition name="slide">
                <div
                  v-if="
                    setupStore.selectedHardware &&
                    (selectedHardwareKey() === 'kiss' ||
                      selectedHardwareKey() === 'modem_usb' ||
                      selectedHardwareKey() === 'modem_tcp')
                  "
                >
                  <!-- Step divider -->
                  <div class="flex flex-wrap items-center gap-3 mb-4">
                    <div class="w-7 h-7 rounded-full bg-primary/opacity-medium text-primary flex flex-wrap items-center justify-center text-sm font-semibold flex-shrink-0">
                      2
                    </div>
                    <h3 class="font-semibold text-content-primary"> {{ t('screens.Setup.configure_the_connection_to_your_modem') }} </h3>
                  </div>

                  <!-- USB fields -->
                  <div
                    v-if="
                      selectedHardwareKey() === 'kiss' ||
                      selectedHardwareKey() === 'modem_usb'
                    "
                    class="pl-10"
                  >
                    <div class="bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-[12px] p-5 space-y-4">
                      <div>
                        <label class="block text-content-primary/opacity-heavy text-sm font-medium mb-1.5"> {{ t('screens.Setup.serial_port') }} </label>
                        <div class="space-y-2">
                          <div class="flex flex-wrap gap-2">
                            <select
                              v-model="setupStore.usbPort"
                              class="modal-select px-4 py-3 font-mono"
                              :disabled="useCustomUsbPath"
                            >
                              <option
                                v-if="setupStore.usbPort && !serialDevices.some((d) => d.device === setupStore.usbPort)"
                                :value="setupStore.usbPort"
                              >
                                {{ t('screens.Setup.value1_current', { value1: setupStore.usbPort }) }} </option>
                              <option
                                v-for="dev in serialDevices"
                                :key="dev.device"
                                :value="dev.device"
                              >
                                {{ dev.description || dev.device }}
                              </option>
                            </select>
                            <button
                              type="button"
                              class="px-3 py-2 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light text-sm text-content-primary bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light disabled:opacity-50"
                              :disabled="serialDevicesLoading"
                              @click="loadSerialDevices"
                            >
                              {{ serialDevicesLoading ? '...' : t('screens.Setup.refresh') }}
                            </button>
                          </div>

                          <label class="flex items-center gap-2 text-xs text-content-secondary dark:text-content-muted">
                            <input v-model="useCustomUsbPath" type="checkbox" /> {{ t('screens.Setup.enter_custom_device_path') }} </label>

                          <input
                            v-if="useCustomUsbPath"
                            v-model="setupStore.usbPort"
                            type="text"
                            class="modal-input px-4 py-3 font-mono"
                            placeholder="/dev/ttyACM0"
                          />

                          <p
                            v-if="serialDevicesError"
                            class="text-xs text-accent-red"
                          >
                            {{ serialDevicesError }}
                          </p>
                        </div>
                        <p class="text-content-muted text-xs mt-2"> {{ t('screens.Setup.the_usb_cdc_device_path_for_your_modem') }} <span class="font-mono">/dev/lora-modem</span>.
                        </p>
                      </div>
                    </div>
                  </div>

                  <!-- TCP fields -->
                  <div
                    v-else-if="selectedHardwareKey() === 'modem_tcp'"
                    class="pl-10"
                  >
                    <div class="bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-[12px] p-5 space-y-4">
                      <div>
                        <label class="block text-content-primary/opacity-heavy text-sm font-medium mb-1.5"> {{ t('screens.Setup.modem_hostname_or_ip_address') }} <span class="text-accent-red">*</span>
                        </label>
                        <input
                          v-model="setupStore.tcpHost"
                          type="text"
                          class="modal-input px-4 py-3 font-mono"
                          placeholder="openhop-modem.local"
                        />
                        <p class="text-content-muted text-xs mt-2"> {{ t('screens.Setup.mdns_hostname_lan_ip_or_domain_name_of') }} </p>
                      </div>
                      <div class="grid grid-cols-2 gap-4">
                        <div>
                          <label class="block text-content-primary/opacity-heavy text-sm font-medium mb-1.5"> {{ t('screens.Setup.port') }} </label>
                          <input
                            v-model.number="setupStore.tcpPort"
                            type="number"
                            min="1"
                            max="65535"
                            class="modal-input px-4 py-3"
                            placeholder="5055"
                          />
                          <p class="text-content-muted text-xs mt-2">{{ t('screens.Setup.default_is_5055') }}</p>
                        </div>
                        <div>
                          <label class="block text-content-primary/opacity-heavy text-sm font-medium mb-1.5"> {{ t('screens.Setup.auth_token') }} <span class="font-normal text-content-muted ml-1">{{ t('screens.Setup.optional') }}</span>
                          </label>
                          <input
                            v-model="setupStore.tcpToken"
                            type="password"
                            class="modal-input px-4 py-3"
                            :placeholder="t('screens.Setup.leave_blank_if_none')"
                          />
                          <p class="text-content-muted text-xs mt-2">{{ t('screens.Setup.must_match_the_token_set_in_the_modem') }}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </Transition>
            </div>
          </div>

          <!-- Radio Preset Step -->
          <div v-else-if="setupStore.currentStep === 5" class="space-y-6 mt-8">
            <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-center mb-6"> {{ t('screens.Setup.choose_a_radio_configuration_preset_for_your_region') }} </p>
            <div
              v-if="setupStore.isLoading"
              class="text-center text-content-secondary dark:text-content-muted"
            > {{ t('screens.Setup.loading_radio_presets') }} </div>
            <div
              v-else-if="setupStore.radioPresets.length === 0"
              class="text-center text-content-secondary dark:text-content-muted"
            > {{ t('screens.Setup.no_radio_presets_available') }} </div>
            <div v-else class="max-w-5xl mx-auto">
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
                <button
                  v-for="preset in setupStore.radioPresets"
                  :key="preset.title"
                  @click="
                    setupStore.selectedRadioPreset = preset;
                    setupStore.useCustomRadio = false;
                    scrollToNextAction();
                  "
                  :class="[
                    'p-4 rounded-[12px] border transition-all duration-300 text-left backdrop-blur-sm relative overflow-hidden',
                    !setupStore.useCustomRadio &&
                    setupStore.selectedRadioPreset?.title === preset.title
                      ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                      : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                  ]"
                >
                  <div class="relative z-10">
                    <div
                      class="font-medium text-content-primary mb-1 flex flex-wrap items-start justify-between gap-2"
                    >
                      <span class="flex items-center gap-2">
                        <span class="text-2xl">{{ getFlagEmoji(preset.title) }}</span>
                        <span>{{ preset.title }}</span>
                      </span>
                      <div
                        v-if="
                          !setupStore.useCustomRadio &&
                          setupStore.selectedRadioPreset?.title === preset.title
                        "
                        class="text-primary flex-shrink-0"
                      >
                        <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path
                            fill-rule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                            clip-rule="evenodd"
                          />
                        </svg>
                      </div>
                    </div>
                    <div class="text-xs text-content-secondary dark:text-content-muted mb-3">
                      {{ preset.description }}
                    </div>
                    <div class="grid grid-cols-2 gap-2 text-xs">
                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded px-2 py-1">
                        <div class="text-content-muted">{{ t('screens.Setup.freq') }}</div>
                        <div class="text-content-primary/opacity-heavy font-medium">
                          {{ preset.frequency }}
                        </div>
                      </div>
                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded px-2 py-1">
                        <div class="text-content-muted">{{ t('screens.Setup.bw') }}</div>
                        <div class="text-content-primary/opacity-heavy font-medium">
                          {{ preset.bandwidth }}
                        </div>
                      </div>
                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded px-2 py-1">
                        <div class="text-content-muted">{{ t('screens.Setup.sf') }}</div>
                        <div class="text-content-primary/opacity-heavy font-medium">
                          {{ preset.spreading_factor }}
                        </div>
                      </div>
                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded px-2 py-1">
                        <div class="text-content-muted">{{ t('screens.Setup.cr') }}</div>
                        <div class="text-content-primary/opacity-heavy font-medium">
                          {{ preset.coding_rate }}
                        </div>
                      </div>
                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded px-2 py-1 col-span-2">
                        <div class="text-content-muted">{{ t('screens.Setup.tx_power') }}</div>
                        <div class="text-content-primary/opacity-heavy font-medium">
                          {{ t('screens.Setup.value1_dbm', { value1: setupStore.selectedHardware?.config?.tx_power ?? (preset.tx_power || '14') }) }} </div>
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              <!-- Custom Configuration Option -->
              <div class="border-t border-stroke-subtle dark:border-stroke/opacity-light pt-6">
                <button
                  @click="
                    setupStore.useCustomRadio = !setupStore.useCustomRadio;
                    if (setupStore.useCustomRadio) setupStore.selectedRadioPreset = null;
                  "
                  :class="[
                    'w-full p-4 rounded-[12px] border transition-all duration-300 text-left backdrop-blur-sm',
                    setupStore.useCustomRadio
                      ? 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/opacity-heavy shadow-lg shadow-primary/20'
                      : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium',
                  ]"
                >
                  <div class="flex flex-wrap items-center justify-between mb-2">
                    <div
                      class="font-medium text-content-primary flex flex-wrap items-center gap-2"
                    >
                      <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
                        />
                      </svg> {{ t('screens.Setup.custom_configuration') }} </div>
                    <div v-if="setupStore.useCustomRadio" class="text-primary">
                      <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                        <path
                          fill-rule="evenodd"
                          d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                          clip-rule="evenodd"
                        />
                      </svg>
                    </div>
                  </div>
                  <div class="text-xs text-content-secondary dark:text-content-muted"> {{ t('screens.Setup.manually_configure_frequency_bandwidth_spreading_factor_and_coding') }} </div>
                </button>

                <!-- Custom Radio Input Fields -->
                <Transition name="slide">
                  <div v-if="setupStore.useCustomRadio" class="mt-4 grid grid-cols-2 gap-4">
                    <div>
                      <label
                        class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                        >{{ t('screens.Setup.frequency_mhz') }}</label
                      >
                      <input
                        v-model="setupStore.customRadio.frequency"
                        type="number"
                        step="0.1"
                        class="modal-input px-4 py-2.5"
                        placeholder="915.0"
                      />
                    </div>
                    <div>
                      <label
                        class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                        >{{ t('screens.Setup.bandwidth_khz') }}</label
                      >
                      <input
                        v-model="setupStore.customRadio.bandwidth"
                        type="number"
                        class="modal-input px-4 py-2.5"
                        placeholder="125"
                      />
                    </div>
                    <div>
                      <label
                        class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                        >{{ t('screens.Setup.spreading_factor') }}</label
                      >
                      <select
                        v-model="setupStore.customRadio.spreading_factor"
                        class="modal-select px-4 py-2.5"
                      >
                        <option value="7">7</option>
                        <option value="8">8</option>
                        <option value="9">9</option>
                        <option value="10">10</option>
                        <option value="11">11</option>
                        <option value="12">12</option>
                      </select>
                    </div>
                    <div>
                      <label
                        class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                        >{{ t('screens.Setup.coding_rate') }}</label
                      >
                      <select
                        v-model="setupStore.customRadio.coding_rate"
                        class="modal-select px-4 py-2.5"
                      >
                        <option value="5">4/5</option>
                        <option value="6">4/6</option>
                        <option value="7">4/7</option>
                        <option value="8">4/8</option>
                      </select>
                    </div>
                    <div class="col-span-2 sm:col-span-1">
                      <label
                        class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                        >{{ t('screens.Setup.tx_power_dbm') }}</label
                      >
                      <input
                        v-model="setupStore.customRadio.tx_power"
                        type="number"
                        min="-9"
                        max="22"
                        class="modal-input px-4 py-2.5"
                        placeholder="14"
                      />
                      <p class="text-content-muted text-xs mt-2">{{ t('screens.Setup.sx1262_range_9_to_22_dbm') }}</p>
                    </div>
                  </div>
                </Transition>
              </div>
            </div>
          </div>

          <!-- Security Step -->
          <div v-else-if="setupStore.currentStep === 6" class="space-y-6 mt-8">
            <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-center mb-6"> {{ t('screens.Setup.set_a_secure_admin_password_to_protect_your') }} </p>
            <div class="max-w-md mx-auto space-y-4">
              <div>
                <label
                  for="setup-admin-password"
                  class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                  >{{ t('screens.Setup.admin_password') }}</label
                >
                <input
                  id="setup-admin-password"
                  v-model="setupStore.adminPassword"
                  type="password"
                  class="modal-input px-4 py-3"
                  :placeholder="t('screens.Setup.enter_password_min_8_characters')"
                  minlength="8"
                  aria-describedby="setup-password-guidance"
                  :aria-invalid="setupStore.adminPassword && setupStore.adminPasswordIssue ? true : undefined"
                />
                <p id="setup-password-guidance" class="mt-2 text-xs text-content-secondary">
                  {{ t('screens.Setup.password_requirements') }}
                </p>
                <p v-if="setupStore.adminPassword && setupStore.adminPasswordIssue" role="alert" class="mt-2 text-sm text-accent-red">
                  {{ t('screens.Setup.' + setupStore.adminPasswordIssue) }}
                </p>
              </div>
              <div>
                <label
                  class="block text-content-primary/opacity-heavy text-sm font-medium mb-2"
                  >{{ t('screens.Setup.confirm_password') }}</label
                >
                <input
                  v-model="setupStore.confirmPassword"
                  type="password"
                  class="modal-input px-4 py-3"
                  :placeholder="t('screens.Setup.confirm_password_2')"
                />
              </div>
              <div
                v-if="
                  setupStore.adminPassword &&
                  setupStore.confirmPassword &&
                  setupStore.adminPassword !== setupStore.confirmPassword
                "
                class="text-accent-red text-sm"
              > {{ t('screens.Setup.passwords_do_not_match') }} </div>
              <div
                class="bg-accent-amber/opacity-light border border-accent-amber/opacity-medium rounded-lg p-3 text-sm text-accent-amber"
              >
                <strong>{{ t('screens.Setup.important') }}</strong> {{ t('screens.Setup.remember_this_password_you_ll_need_it_to') }} </div>
            </div>
          </div>
        </div>

        <!-- Error Message -->
        <div
          v-if="restoreError || setupStore.error"
          class="mb-6 bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-4 text-accent-red"
        >
          <p v-if="restoreError">{{ restoreError }}</p>
          <p v-if="setupStore.error">{{ setupStore.error }}</p>
        </div>

        <!-- Navigation Buttons -->
        <div v-if="showWizardNavigation" class="flex flex-wrap justify-between gap-4">
          <button
            v-if="setupStore.canGoBack"
            @click="handleBack"
            class="px-6 py-3 rounded-[12px] bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light text-content-primary hover:bg-stroke-subtle dark:hover:bg-white/opacity-light hover:border-stroke dark:hover:border-stroke/opacity-medium transition-all duration-300 font-medium"
          > {{ t('screens.Setup.back') }} </button>
          <div v-else></div>

          <button
            ref="nextActionButtonRef"
            @click="handleNext"
            :disabled="!canProceed || setupStore.isSubmitting"
            class="px-8 py-3 rounded-[12px] font-semibold transition-all duration-300 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            :class="
              canProceed && !setupStore.isSubmitting
                ? 'bg-primary/opacity-medium hover:bg-primary/opacity-heavy text-primary border border-primary/opacity-heavy hover:border-primary/opacity-heavy'
                : 'bg-background-mute dark:bg-stroke/opacity-subtle text-content-muted border border-stroke-subtle dark:border-stroke/opacity-light'
            "
          >
            <Spinner v-if="setupStore.isSubmitting" size="sm" color="white" />
            <span v-if="setupStore.isSubmitting">{{ t('screens.Setup.setting_up') }}</span>
            <span v-else-if="setupStore.isLastStep">{{ t('screens.Setup.complete_setup') }}</span>
            <span v-else>{{ t('screens.Setup.next') }}</span>
            <svg
              v-if="!setupStore.isSubmitting && !setupStore.isLastStep"
              class="w-4 h-4"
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
          </button>
        </div>
      </div>
    </div>

    <!-- Error Dialog -->
    <TxPowerNoticeModal
      :show="showTxPowerNoticeModal"
      :confirmed="txPowerNoticeConfirmed"
      :selected-tx-power="selectedTxPowerForWarning"
      action-label="I Understand, Continue"
      @update:show="(v) => (v ? (showTxPowerNoticeModal = true) : closeTxPowerNotice())"
      @update:confirmed="(v) => (txPowerNoticeConfirmed = v)"
      @confirm="confirmTxPowerNoticeAndContinue"
    />

    <Transition name="modal">
      <div
        v-if="showDialog"
        class="modal-backdrop ui-dialog-backdrop"
        @click="closeDialog"
      >
        <div
          class="setup-dialog bg-white dark:bg-surface-elevated backdrop-blur-xl max-w-md w-full rounded-[24px] border border-stroke-subtle dark:border-white/opacity-medium ui-dialog ui-dialog-padding ui-dialog-scroll"
          @click.stop
        >
          <div class="flex flex-wrap justify-center mb-6">
            <div
              class="w-16 h-16 rounded-full bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium flex flex-wrap items-center justify-center"
            >
              <svg
                class="w-8 h-8 text-accent-red"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </div>
          </div>
          <h3
            class="text-content-primary text-center mb-4 ui-dialog-title"
          >
            {{ dialogTitle }}
          </h3>
          <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-center mb-6">
            {{ dialogMessage }}
          </p>
          <button
            @click="closeDialog"
            class="w-full px-6 py-3 rounded-lg font-medium transition-colors bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium border border-accent-red/opacity-heavy text-accent-red"
          > {{ t('screens.Setup.close') }} </button>
        </div>
      </div>
    </Transition>

    <RestartModal
      v-model="showRestartModal"
      :title="restartModalTitle"
      :start-immediately="restartModalStartImmediately"
      :message="restartModalMessage"
    />
  </div>
</template>

<style scoped>
.screen-mobile-page { min-width: 0; max-width: 100%; }
.screen-mobile-dialog { overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 639px) {
  .screen-mobile-page :is(button, select, input:not([type='checkbox']):not([type='radio']), textarea),
  .screen-mobile-dialog :is(button, select, input:not([type='checkbox']):not([type='radio'])) { min-height: 44px; }
  .screen-mobile-page :is(input, select, textarea) { min-width: 0; max-width: 100%; }
  .screen-mobile-page .overflow-x-auto { max-height: 68dvh; overflow: auto; overscroll-behavior: contain; }
  .screen-mobile-page label:has(input[type='checkbox']) { min-height: 44px; }
  .screen-mobile-dialog { max-width: 100%; }
}

.glass-card {
  background: color-mix(in srgb, var(--color-surface) 45%, transparent);
  backdrop-filter: blur(10px);
  border: 1px solid var(--color-border-subtle);
}

.setup-dialog {
  box-shadow: var(--color-glass-shadow);
}

/* Modal transition */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-active .glass-card,
.modal-leave-active .glass-card {
  transition: transform 0.3s ease;
}

.modal-enter-from .glass-card,
.modal-leave-to .glass-card {
  transform: scale(0.9);
}

/* Slide transition for custom fields */
.slide-enter-active,
.slide-leave-active {
  transition: all 0.3s ease;
}

.slide-enter-from {
  opacity: 0;
  transform: translateY(-10px);
}

.slide-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

/* Smooth floating animations */
@keyframes float-slow {
  0%,
  100% {
    opacity: 0.8;
    transform: translate(0, 0) scale(1) rotate(-24.22deg);
  }
  50% {
    opacity: 0.6;
    transform: translate(20px, -20px) scale(1.05) rotate(-24.22deg);
  }
}

@keyframes float-slower {
  0%,
  100% {
    opacity: 0.75;
    transform: translate(0, 0) scale(1) rotate(-24.22deg);
  }
  50% {
    opacity: 0.5;
    transform: translate(-30px, 20px) scale(1.08) rotate(-24.22deg);
  }
}

@keyframes float-slowest {
  0%,
  100% {
    opacity: 0.8;
    transform: translate(0, 0) scale(1) rotate(-24.22deg);
  }
  50% {
    opacity: 0.55;
    transform: translate(25px, 25px) scale(1.1) rotate(-24.22deg);
  }
}

.animate-pulse-slow {
  animation: float-slow 15s ease-in-out infinite;
  will-change: transform, opacity;
}

.animate-pulse-slower {
  animation: float-slower 18s ease-in-out infinite;
  will-change: transform, opacity;
}

.animate-pulse-slowest {
  animation: float-slowest 20s ease-in-out infinite;
  will-change: transform, opacity;
}
</style>
