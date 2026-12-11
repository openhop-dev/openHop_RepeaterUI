<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError, resolveUiMessage, type ScreenMessage } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { ref, onUnmounted, onMounted, computed } from 'vue';
import { ApiService, API_SERVER_URL } from '@/utils/api';
import { useSystemStore } from '@/stores/system';
import { getToken } from '@/utils/auth';
import RestartModal from '@/components/modals/RestartModal.vue';

defineOptions({ name: 'CADCalibrationView' });

const systemStore = useSystemStore();

interface CalibrationResult {
  det_peak: number;
  det_min: number;
  detection_rate: number;
  detections: number;
  non_detections: number;
  timeouts: number;
  errors: number;
  attempts: number;
  samples: number;
}

function toggleProcessLog() {
  showProcessLogExpanded.value = !showProcessLogExpanded.value;
}

interface RangeInfo {
  spreading_factor: number;
  bandwidth?: number;
  frequency?: number;
  current_peak?: number;
  current_min?: number;
  cad_symbol_num?: number;
  known_signal_present?: boolean;
  total_tests?: number;
  peak_min: number;
  peak_max: number;
  min_min: number;
  min_max: number;
}

interface CalibrationUpdate {
  type: 'status' | 'progress' | 'result' | 'complete' | 'completed' | 'error';
  message?: string;
  results?: {
    best?: CalibrationResult;
    recommended?: CalibrationResult;
    recommendation_reason?: string;
    known_signal_present?: boolean;
    signal_activity_observed?: boolean;
    known_signal_effective?: boolean;
    quiet_mode_invalid?: boolean;
    quiet_mode_invalid_reason?: string;
    aggregate_detection_rate?: number;
    qualification?: string;
    total_tests?: number;
  };
  test_ranges?: RangeInfo;
  current?: number;
  total?: number;
  det_peak?: number;
  det_min?: number;
  detection_rate?: number;
  detections?: number;
  non_detections?: number;
  timeouts?: number;
  errors?: number;
  attempts?: number;
  samples?: number;
}

interface LogEvent {
  level: 'info' | 'progress' | 'error';
  text: ScreenMessage;
  ts: number;
}

const isRunning = ref(false);
const startTime = ref<number | null>(null);
const eventSource = ref<EventSource | null>(null);
const calibrationData = ref<Record<string, CalibrationResult>>({});
const bestCalibrationResult = ref<CalibrationResult | null>(null);
const backendRecommendedResult = ref<CalibrationResult | null>(null);
const processLog = ref<LogEvent[]>([]);

const statusMessage = useUiMessageRef(t, uiMessage('screens.CADCalibration.ready_to_start_calibration'));
const progressCurrent = ref(0);
const progressTotal = ref(0);
const testsCompleted = ref(0);
const bestRate = ref(0);
const avgRate = ref(0);
const elapsedTime = ref(0);
const totalAttempts = ref(0);
const totalDetections = ref(0);
const totalNonDetections = ref(0);
const totalTimeouts = ref(0);
const totalErrors = ref(0);
const quietModeInvalid = ref(false);
const quietModeInvalidReason = ref('');
const knownSignalPresent = ref(false);
const recommendationMessage = useUiMessageRef(t, '');
const showActivityPrompt = ref(false);
const activityPromptContext = ref<'prestart' | 'no-detection' | 'limited-data' | 'no-known-signal'>('prestart');
const showNoDetectionGuidance = ref(false);
const showProcessLogExpanded = ref(false);
const showManualCadModal = ref(false);
const showCadInfoModal = ref(false);
const showCadInfoDetails = ref(false);
const dontShowCadInfoAgain = ref(false);
const manualCheckRunning = ref(false);
const manualCheckBusy = ref(false);
const manualDetPeak = ref(22);
const manualDetMin = ref(10);
const manualCadSymbolNum = ref<1 | 2 | 4 | 8 | 16>(2);
const manualCadTimeoutMs = ref(500);
const manualIntervalMs = ref(250);
const manualApplyLive = ref(true);
const manualAttempts = ref(0);
const manualDetections = ref(0);
const manualTimeouts = ref(0);
const manualErrors = ref(0);
const manualRecentOutcomes = ref<boolean[]>([]);
const manualWindowSize = 20;
let manualCheckTimer: ReturnType<typeof setTimeout> | null = null;

const rangeInfo = ref<RangeInfo | null>(null);
const showRangeInfo = ref(false);
const showResults = ref(false);
const showBestResult = ref(false);

let elapsedTimer: ReturnType<typeof setInterval> | null = null;

const progressPercent = computed(() =>
  progressTotal.value > 0 ? Math.min(100, (progressCurrent.value / progressTotal.value) * 100) : 0,
);
const KNOWN_SIGNAL_REQUIRED_DETECTION_RATE = 85;

const rankedCandidates = computed(() =>
  Object.values(calibrationData.value)
    .sort((a, b) => {
      if (activeKnownSignalMode.value) {
        const aTier = getCandidateQualificationTier(a);
        const bTier = getCandidateQualificationTier(b);
        if (bTier !== aTier) return bTier - aTier;
        const aAggressiveness = getCandidateAggressivenessPenalty(a);
        const bAggressiveness = getCandidateAggressivenessPenalty(b);
        if (aAggressiveness !== bAggressiveness) return aAggressiveness - bAggressiveness;
        if (b.det_min !== a.det_min) return b.det_min - a.det_min;
        if (b.det_peak !== a.det_peak) return b.det_peak - a.det_peak;
        if (b.detection_rate !== a.detection_rate) return b.detection_rate - a.detection_rate;
        const aInstability = a.timeouts + a.errors;
        const bInstability = b.timeouts + b.errors;
        if (aInstability !== bInstability) return aInstability - bInstability;
        return (b.attempts || b.samples || 0) - (a.attempts || a.samples || 0);
      }
      if (b.detection_rate !== a.detection_rate) return b.detection_rate - a.detection_rate;
      const aPenalty = a.timeouts + a.errors;
      const bPenalty = b.timeouts + b.errors;
      if (aPenalty !== bPenalty) return aPenalty - bPenalty;
      return b.det_peak - a.det_peak;
    })
    .slice(0, 8),
);

const validationStatus = computed(() => {
  if (isRunning.value) return { label: t('screens.CADCalibration.running'), style: 'text-primary bg-primary/opacity-light border-primary/opacity-medium' };
  if (!showResults.value) return { label: t('screens.CADCalibration.not_started'), style: 'text-content-secondary bg-background-mute/opacity-light border-stroke-subtle/20' };

  const knownSignal = rangeInfo.value?.known_signal_present ?? knownSignalPresent.value;
  if (!knownSignal) {
    return { label: t('screens.CADCalibration.partially_validated_quiet_channel'), style: 'text-content-secondary bg-background-mute/opacity-light border-stroke-subtle/20' };
  }

  if (totalDetections.value > 0 && totalErrors.value === 0) {
    return { label: t('screens.CADCalibration.validated_with_known_signal'), style: 'text-accent-green bg-accent-green/opacity-light border-accent-green/opacity-medium' };
  }

  return { label: t('screens.CADCalibration.known_signal_run_inconclusive'), style: 'text-accent-red bg-accent-red/opacity-light border-accent-red/opacity-medium' };
});

const guidanceCardTitle = computed(() =>
  activityPromptContext.value === 'no-known-signal'
    ? t('screens.CADCalibration.no_known_compatible_signal_confirmed')
    : activityPromptContext.value === 'limited-data'
    ? t('screens.CADCalibration.calibration_data_is_limited')
    : t('screens.CADCalibration.no_cad_detections_were_observed'),
);

const guidanceCardBody = computed(() =>
  activityPromptContext.value === 'no-known-signal'
    ? t('screens.CADCalibration.calibration_completed_without_known_signal_validation_please_send')
    : activityPromptContext.value === 'limited-data'
    ? t('screens.CADCalibration.please_generate_more_compatible_lora_traffic_on_the')
    : t('screens.CADCalibration.generate_compatible_lora_activity_from_another_device_on'),
);

const topCandidate = computed(() => rankedCandidates.value[0] ?? null);
const summaryCandidate = computed(
  () => bestCalibrationResult.value || backendRecommendedResult.value || topCandidate.value,
);
const activeKnownSignalMode = computed(
  () => Boolean(rangeInfo.value?.known_signal_present ?? knownSignalPresent.value),
);

function getDefaultCadThresholdsForSf(sf: number) {
  const defaults: Record<number, { peak: number; min: number }> = {
    7: { peak: 22, min: 10 },
    8: { peak: 22, min: 10 },
    9: { peak: 24, min: 10 },
    10: { peak: 25, min: 10 },
    11: { peak: 26, min: 10 },
    12: { peak: 30, min: 10 },
  };
  return defaults[sf] ?? defaults[8];
}

function isCandidatePenalized(candidate?: CalibrationResult | null) {
  if (!candidate || !activeKnownSignalMode.value) return false;
  const sf = Number(rangeInfo.value?.spreading_factor ?? 8);
  const defaults = getDefaultCadThresholdsForSf(sf);
  return candidate.det_peak < defaults.peak || candidate.det_min < defaults.min;
}

function getCandidateAggressivenessPenalty(candidate: CalibrationResult) {
  const sf = Number(rangeInfo.value?.spreading_factor ?? 8);
  const defaults = getDefaultCadThresholdsForSf(sf);
  return Math.max(0, defaults.peak - candidate.det_peak) + (2 * Math.max(0, defaults.min - candidate.det_min));
}

function getCandidateQualificationTier(candidate: CalibrationResult) {
  const instability = (candidate.timeouts || 0) + (candidate.errors || 0);
  const isStable = instability === 0;
  const meetsDetectionFloor = (candidate.detection_rate || 0) >= KNOWN_SIGNAL_REQUIRED_DETECTION_RATE;
  if (isStable && meetsDetectionFloor) return 2;
  if (isStable) return 1;
  return 0;
}

const diagnosticsSummary = computed(() => {
  const mode = (rangeInfo.value?.known_signal_present ?? knownSignalPresent.value)
    ? 'known-signal'
    : 'quiet';
  const sf = rangeInfo.value?.spreading_factor ?? t('screens.CADCalibration.not_available');
  const bw = rangeInfo.value?.bandwidth
    ? t('screens.CADCalibration.value1_khz', { value1: (rangeInfo.value.bandwidth / 1000).toFixed(1) })
    : t('screens.CADCalibration.not_available');
  const freq = rangeInfo.value?.frequency
    ? t('screens.CADCalibration.value1_mhz', { value1: (rangeInfo.value.frequency / 1000000).toFixed(3) })
    : t('screens.CADCalibration.not_available');
  const best =
    summaryCandidate.value
      ? t('screens.CADCalibration.recommended_p_value1_m_value2_value3', { value1: summaryCandidate.value.det_peak, value2: summaryCandidate.value.det_min, value3: summaryCandidate.value.detection_rate.toFixed(1) })
      : t('screens.CADCalibration.recommended_n_a');
  return t('screens.CADCalibration.mode_value1_sf_value2_bw_value3_freq_value4', { value1: mode, value2: sf, value3: bw, value4: freq, value5: totalAttempts.value, value6: totalDetections.value, value7: totalTimeouts.value, value8: totalErrors.value, value9: best });
});

const manualDetectionRate = computed(() =>
  manualAttempts.value > 0 ? (manualDetections.value / manualAttempts.value) * 100 : 0,
);

const manualWindowDetectionRate = computed(() => {
  const window = manualRecentOutcomes.value;
  if (window.length === 0) return 0;
  const detections = window.filter(Boolean).length;
  return (detections / window.length) * 100;
});
const manualProgressFillStyle = computed(() => ({
  width: `${Math.max(0, Math.min(100, manualWindowDetectionRate.value))}%`,
}));

const manualQuality = computed(() => {
  const rate = manualWindowDetectionRate.value;
  if (rate < 15) return { label: t('screens.CADCalibration.poor'), style: 'text-accent-red border-accent-red/opacity-medium bg-accent-red/opacity-light' };
  if (rate < 40) return { label: t('screens.CADCalibration.fair'), style: 'text-orange-400 border-orange-400/40 bg-orange-400/10' };
  if (rate < 70) return { label: t('screens.CADCalibration.good'), style: 'text-primary border-primary/opacity-medium bg-primary/opacity-light' };
  return { label: t('screens.CADCalibration.strong'), style: 'text-accent-green border-accent-green/opacity-medium bg-accent-green/opacity-light' };
});

const recommendedActions = computed(() => {
  const actions: string[] = [];
  const knownSignal = rangeInfo.value?.known_signal_present ?? knownSignalPresent.value;

  if (!showResults.value) {
    return actions;
  }

  if (!knownSignal) {
    actions.push(t('screens.CADCalibration.this_run_tuned_quiet_channel_stability_only'));
    actions.push(t('screens.CADCalibration.for_real_cad_validation_re_run_while_sending'));
    return actions;
  }

  if (totalDetections.value <= 0) {
    actions.push(t('screens.CADCalibration.no_cad_detections_observed_during_known_signal_test'));
    actions.push(t('screens.CADCalibration.verify_transmitter_matches_exact_freq_sf_bw_cr'));
  } else {
    actions.push(t('screens.CADCalibration.known_signal_detections_observed_repeat_once_more_to'));
    actions.push(t('screens.CADCalibration.if_stable_save_settings_and_monitor_timeout_error'));
  }

  return actions;
});

const activityPromptTitle = computed(() =>
  activityPromptContext.value === 'no-detection'
    ? t('screens.CADCalibration.improve_calibration_accuracy_with_more_detections')
    : activityPromptContext.value === 'no-known-signal'
      ? t('screens.CADCalibration.no_known_signal_during_calibration')
    : activityPromptContext.value === 'limited-data'
      ? t('screens.CADCalibration.limited_calibration_data_detected')
    : t('screens.CADCalibration.create_channel_activity_now'),
);

const activityPromptBody = computed(() =>
  activityPromptContext.value === 'no-detection'
    ? t('screens.CADCalibration.this_run_needs_more_cad_detections_for_stronger')
    : activityPromptContext.value === 'no-known-signal'
      ? t('screens.CADCalibration.calibration_completed_without_known_signal_confirmation_please_try')
    : activityPromptContext.value === 'limited-data'
      ? t('screens.CADCalibration.calibration_completed_but_data_is_limited_please_try')
    : t('screens.CADCalibration.known_signal_validation_works_best_with_active_compatible'),
);

const activityPromptConfirmLabel = computed(() =>
  activityPromptContext.value === 'no-detection' ||
    activityPromptContext.value === 'limited-data' ||
    activityPromptContext.value === 'no-known-signal'
    ? t('screens.CADCalibration.signal_active_start_validation_rerun')
    : t('screens.CADCalibration.activity_started_begin_calibration'),
);

const CAD_INFO_COOKIE_NAME = 'cad_calibration_info_dismissed';

function getCookie(name: string): string | null {
  const key = `${name}=`;
  const cookies = document.cookie ? document.cookie.split(';') : [];
  for (const cookiePart of cookies) {
    const cookie = cookiePart.trim();
    if (cookie.startsWith(key)) {
      return decodeURIComponent(cookie.substring(key.length));
    }
  }
  return null;
}

function setCookie(name: string, value: string, maxAgeSeconds: number) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
}

function closeCadInfoModal() {
  if (dontShowCadInfoAgain.value) {
    setCookie(CAD_INFO_COOKIE_NAME, '1', 60 * 60 * 24 * 365);
  }
  showCadInfoModal.value = false;
  showCadInfoDetails.value = false;
}

function pushLog(level: LogEvent['level'], text: ScreenMessage) {
  processLog.value.unshift({ level, text, ts: Date.now() });
  if (processLog.value.length > 80) {
    processLog.value.length = 80;
  }
}

function clampInt(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function openManualCadModal() {
  const source = bestCalibrationResult.value || topCandidate.value;
  manualDetPeak.value = clampInt(source?.det_peak ?? 22, 0, 255);
  manualDetMin.value = clampInt(source?.det_min ?? 10, 0, 255);
  manualCadSymbolNum.value = 2;
  manualCadTimeoutMs.value = 500;
  manualIntervalMs.value = 250;
  manualAttempts.value = 0;
  manualDetections.value = 0;
  manualTimeouts.value = 0;
  manualErrors.value = 0;
  manualRecentOutcomes.value = [];
  showManualCadModal.value = true;
}

function resetManualCadInputs() {
  const source = bestCalibrationResult.value || topCandidate.value;
  manualDetPeak.value = clampInt(source?.det_peak ?? 22, 0, 255);
  manualDetMin.value = clampInt(source?.det_min ?? 10, 0, 255);
  manualCadSymbolNum.value = 2;
  manualCadTimeoutMs.value = 500;
  manualIntervalMs.value = 250;
}

function stopManualCadCheck() {
  manualCheckRunning.value = false;
  if (manualCheckTimer) {
    clearTimeout(manualCheckTimer);
    manualCheckTimer = null;
  }
}

async function runManualCadCheckIteration() {
  if (!manualCheckRunning.value || manualCheckBusy.value) return;
  manualCheckBusy.value = true;
  try {
    const result = await ApiService.post<{
      attempts: number;
      detections: number;
      non_detections: number;
      timeouts: number;
      errors: number;
      detection_rate: number;
      detected: boolean;
    }>('/cad-manual-check', {
      det_peak: clampInt(manualDetPeak.value, 0, 255),
      det_min: clampInt(manualDetMin.value, 0, 255),
      cad_symbol_num: manualCadSymbolNum.value,
      cad_timeout_ms: clampInt(manualCadTimeoutMs.value, 50, 5000),
      apply_live: manualApplyLive.value,
      samples: 1,
    });
    const payload = result.data;
    if (!result.success || !payload) {
      throw new UiMessageError(result.error || uiMessage('screens.CADCalibration.manual_cad_check_failed'));
    }

    manualAttempts.value += payload.attempts || 1;
    manualDetections.value += payload.detections || 0;
    manualTimeouts.value += payload.timeouts || 0;
    manualErrors.value += payload.errors || 0;
    manualRecentOutcomes.value.push(Boolean(payload.detected));
    if (manualRecentOutcomes.value.length > manualWindowSize) {
      manualRecentOutcomes.value.shift();
    }
  } catch (error) {
    manualErrors.value += 1;
  } finally {
    manualCheckBusy.value = false;
    if (manualCheckRunning.value) {
      manualCheckTimer = setTimeout(
        () => void runManualCadCheckIteration(),
        clampInt(manualIntervalMs.value, 100, 2000),
      );
    }
  }
}

function startManualCadCheck() {
  if (manualCheckRunning.value) return;
  manualAttempts.value = 0;
  manualDetections.value = 0;
  manualTimeouts.value = 0;
  manualErrors.value = 0;
  manualRecentOutcomes.value = [];
  manualCheckRunning.value = true;
  void runManualCadCheckIteration();
}

async function startCalibrationInternal(forceStart = false) {
  if (knownSignalPresent.value && !forceStart) {
    activityPromptContext.value = 'prestart';
    showActivityPrompt.value = true;
    return;
  }
  showActivityPrompt.value = false;
  showNoDetectionGuidance.value = false;
  const samples = 10;
  const delay = 50;

  try {
    const result = await ApiService.post('/cad-calibration-start', {
      samples,
      delay,
      known_signal_present: knownSignalPresent.value,
    });

    if (result.success) {
      isRunning.value = true;
      startTime.value = Date.now();
      systemStore.setCadCalibrationRunning(true);

      calibrationData.value = {};
      bestCalibrationResult.value = null;
      backendRecommendedResult.value = null;

      showRangeInfo.value = false;
      showResults.value = false;
      showBestResult.value = false;

      testsCompleted.value = 0;
      bestRate.value = 0;
      avgRate.value = 0;
      elapsedTime.value = 0;
      progressCurrent.value = 0;
      progressTotal.value = 0;
      totalAttempts.value = 0;
      totalDetections.value = 0;
      totalNonDetections.value = 0;
      totalTimeouts.value = 0;
      totalErrors.value = 0;
      quietModeInvalid.value = false;
      quietModeInvalidReason.value = '';
      recommendationMessage.value = '';
      processLog.value = [];

      pushLog('info', uiMessage('screens.CADCalibration.calibration_started_value1', { value1: knownSignalPresent.value ? uiMessage('screens.CADCalibration.known_signal_mode') : uiMessage('screens.CADCalibration.quiet_channel_mode') }));

      elapsedTimer = setInterval(() => {
        if (startTime.value) {
          elapsedTime.value = Math.floor((Date.now() - startTime.value) / 1000);
        }
      }, 1000);

      connectEventSource();
    } else {
      throw new UiMessageError(result.error || uiMessage('screens.CADCalibration.failed_to_start_calibration'));
    }
  } catch (error) {
    statusMessage.value = uiMessage('screens.CADCalibration.error_value1', { value1: error instanceof UiMessageError ? error.uiMessage : error instanceof Error ? error.message : uiMessage('screens.CADCalibration.unknown_error') });
    pushLog('error', statusMessage.value);
  }
}

function startCalibration() {
  void startCalibrationInternal(false);
}

function confirmActivityAndStart() {
  void startCalibrationInternal(true);
}

function startGuidedValidation() {
  knownSignalPresent.value = true;
  activityPromptContext.value = 'no-detection';
  showActivityPrompt.value = true;
}

async function stopCalibration() {
  try {
    const result = await ApiService.post('/cad-calibration-stop');
    if (result.success) {
      isRunning.value = false;
      systemStore.setCadCalibrationRunning(false);
      pushLog('info', uiMessage('screens.CADCalibration.calibration_stopped_by_user'));

      if (eventSource.value) {
        eventSource.value.close();
        eventSource.value = null;
      }

      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
    }
  } catch (error) {
    console.error('Failed to stop calibration:', error);
  }
}

function connectEventSource() {
  if (eventSource.value) {
    eventSource.value.close();
  }

  const token = getToken();
  const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
  eventSource.value = new EventSource(`${API_SERVER_URL}/api/cad-calibration-stream${tokenParam}`);

  eventSource.value.onmessage = function (event) {
    try {
      const data = JSON.parse(event.data);
      handleCalibrationUpdate(data);
    } catch (error) {
      console.error('Failed to parse SSE data:', error);
    }
  };

  eventSource.value.onerror = function (event) {
    console.error('SSE connection error:', event);
    if (!isRunning.value) {
      if (eventSource.value) {
        eventSource.value.close();
        eventSource.value = null;
      }
    }
  };
}

function handleCalibrationUpdate(data: CalibrationUpdate) {
  switch (data.type) {
    case 'status':
      statusMessage.value = data.message || uiMessage('screens.CADCalibration.status_update');
      pushLog('info', statusMessage.value);
      if (data.test_ranges) {
        rangeInfo.value = data.test_ranges;
        showRangeInfo.value = true;
        const bw = data.test_ranges.bandwidth
          ? t('screens.CADCalibration.value1_khz', { value1: (data.test_ranges.bandwidth / 1000).toFixed(1) })
          : t('screens.CADCalibration.not_available');
        const freq = data.test_ranges.frequency
          ? t('screens.CADCalibration.value1_mhz', { value1: (data.test_ranges.frequency / 1000000).toFixed(3) })
          : t('screens.CADCalibration.not_available');
        pushLog(
          'info',
          uiMessage('screens.CADCalibration.config_sf_value1_bw_value2_freq_value3_sym', { value1: data.test_ranges.spreading_factor, value2: bw, value3: freq, value4: data.test_ranges.cad_symbol_num ?? 2, value5: data.test_ranges.known_signal_present ? 'known-signal' : 'quiet', value6: data.test_ranges.peak_min, value7: data.test_ranges.peak_max, value8: data.test_ranges.min_min, value9: data.test_ranges.min_max }),
        );
      }
      break;

    case 'progress':
      progressCurrent.value = data.current || 0;
      progressTotal.value = data.total || 0;
      testsCompleted.value = data.current || 0;
      if (progressCurrent.value > 0 && progressCurrent.value % 5 === 0) {
        pushLog('progress', uiMessage('screens.CADCalibration.progress_value1_value2', { value1: progressCurrent.value, value2: progressTotal.value }));
      }
      break;

    case 'result':
      if (
        data.det_peak !== undefined &&
        data.det_min !== undefined &&
        data.detection_rate !== undefined &&
        data.detections !== undefined &&
        data.non_detections !== undefined &&
        data.timeouts !== undefined &&
        data.errors !== undefined &&
        data.attempts !== undefined &&
        data.samples !== undefined
      ) {
        const key = `${data.det_peak}_${data.det_min}`;
        calibrationData.value[key] = {
          det_peak: data.det_peak,
          det_min: data.det_min,
          detection_rate: data.detection_rate,
          detections: data.detections,
          non_detections: data.non_detections,
          timeouts: data.timeouts,
          errors: data.errors,
          attempts: data.attempts,
          samples: data.samples,
        };
        updateStats();
        if (
          progressCurrent.value === progressTotal.value ||
          progressCurrent.value % 6 === 0
        ) {
          pushLog(
            'progress',
            uiMessage('screens.CADCalibration.result_p_value1_m_value2_det_value3_value4', { value1: data.det_peak, value2: data.det_min, value3: data.detections, value4: data.attempts, value5: data.detection_rate.toFixed(1), value6: data.timeouts, value7: data.errors }),
          );
        }
      }
      break;

    case 'complete':
    case 'completed':
      isRunning.value = false;
      statusMessage.value = data.message || uiMessage('screens.CADCalibration.calibration_completed');
      if (data.results?.qualification) {
        statusMessage.value = `${statusMessage.value} — ${data.results.qualification}`;
      }
      pushLog('info', statusMessage.value);

      if (data.results?.recommended) {
        backendRecommendedResult.value = data.results.recommended;
      } else if (data.results?.best) {
        backendRecommendedResult.value = data.results.best;
      }
      recommendationMessage.value = data.results?.recommendation_reason || '';
      quietModeInvalid.value = Boolean(data.results?.quiet_mode_invalid);
      quietModeInvalidReason.value = data.results?.quiet_mode_invalid_reason || '';
      if (quietModeInvalid.value && quietModeInvalidReason.value) {
        pushLog('info', quietModeInvalidReason.value);
      }

      systemStore.setCadCalibrationRunning(false);
      calculateAndShowResults();
      updateStats();
      if (summaryCandidate.value) {
        pushLog(
          'info',
          uiMessage('screens.CADCalibration.summary_attempts_value1_det_value2_non_value3_to', { value1: totalAttempts.value, value2: totalDetections.value, value3: totalNonDetections.value, value4: totalTimeouts.value, value5: totalErrors.value, value6: summaryCandidate.value.det_peak, value7: summaryCandidate.value.det_min, value8: summaryCandidate.value.detection_rate.toFixed(1) }),
        );
      } else {
        pushLog(
          'info',
          uiMessage('screens.CADCalibration.summary_attempts_value1_det_value2_non_value3_to_2', { value1: totalAttempts.value, value2: totalDetections.value, value3: totalNonDetections.value, value4: totalTimeouts.value, value5: totalErrors.value }),
        );
      }
      const backendDetections =
        data.results?.recommended?.detections ??
        data.results?.best?.detections ??
        0;
      const backendRate =
        data.results?.recommended?.detection_rate ??
        data.results?.best?.detection_rate ??
        0;
      const noDetectionsObserved =
        totalDetections.value <= 0 &&
        backendDetections <= 0 &&
        backendRate <= 0;
      const detectionsForAssessment = Math.max(totalDetections.value, backendDetections);
      const rateForAssessment = Math.max(
        backendRate,
        topCandidate.value?.detection_rate ?? 0,
      );
      const limitedDataObserved =
        !noDetectionsObserved &&
        (detectionsForAssessment < 5 || rateForAssessment < 20);
      const runKnownSignal = Boolean(
        data.results?.known_signal_effective ??
        data.results?.known_signal_present ??
        data.results?.signal_activity_observed ??
        rangeInfo.value?.known_signal_present ??
        knownSignalPresent.value,
      );
      const noKnownSignalValidation = !runKnownSignal;

      if (noDetectionsObserved || limitedDataObserved || noKnownSignalValidation) {
        knownSignalPresent.value = true;
        activityPromptContext.value = noDetectionsObserved
          ? 'no-detection'
          : noKnownSignalValidation
            ? 'no-known-signal'
            : 'limited-data';
        showNoDetectionGuidance.value = true;
        setTimeout(() => {
          showActivityPrompt.value = true;
        }, 100);
        pushLog(
          'info',
          noDetectionsObserved
            ? uiMessage('screens.CADCalibration.no_cad_detections_found_prompting_for_real_signal')
            : noKnownSignalValidation
              ? uiMessage('screens.CADCalibration.no_known_signal_validation_was_confirmed_prompting_for')
            : uiMessage('screens.CADCalibration.limited_cad_data_observed_prompting_for_stronger_signal'),
        );
      }

      if (eventSource.value) {
        eventSource.value.close();
        eventSource.value = null;
      }

      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
      break;

    case 'error':
      statusMessage.value = uiMessage('screens.CADCalibration.error_value1', { value1: data.message });
      pushLog('error', statusMessage.value);
      systemStore.setCadCalibrationRunning(false);
      stopCalibration();
      break;
  }
}

function updateStats() {
  const results = Object.values(calibrationData.value) as CalibrationResult[];
  if (results.length === 0) return;

  const rates = results.map((d) => d.detection_rate);
  bestRate.value = Math.max(...rates);
  avgRate.value = rates.reduce((a, b) => a + b, 0) / rates.length;
  totalAttempts.value = results.reduce((sum, r) => sum + (r.attempts || r.samples || 0), 0);
  totalDetections.value = results.reduce((sum, r) => sum + (r.detections || 0), 0);
  totalNonDetections.value = results.reduce((sum, r) => sum + (r.non_detections || 0), 0);
  totalTimeouts.value = results.reduce((sum, r) => sum + (r.timeouts || 0), 0);
  totalErrors.value = results.reduce((sum, r) => sum + (r.errors || 0), 0);
}

function calculateAndShowResults() {
  showResults.value = true;

  if (backendRecommendedResult.value) {
    bestCalibrationResult.value = backendRecommendedResult.value;
    showBestResult.value = true;
    return;
  }

  let bestResult = null;
  let bestRateValue = 0;

  for (const result of Object.values(calibrationData.value)) {
    if (result.detection_rate > bestRateValue) {
      bestRateValue = result.detection_rate;
      bestResult = result;
    }
  }

  bestCalibrationResult.value = bestResult;
  showBestResult.value = !!(bestResult && bestRateValue >= 0);
}

const showRestartModal = ref(false);

async function saveSettings() {
  if (!bestCalibrationResult.value) {
    statusMessage.value = uiMessage('screens.CADCalibration.error_no_calibration_results_to_save');
    pushLog('error', statusMessage.value);
    return;
  }
  if (quietModeInvalid.value) {
    statusMessage.value = uiMessage('screens.CADCalibration.error_value1', { value1: quietModeInvalidReason.value || uiMessage('screens.CADCalibration.quiet_baseline_invalid') });
    pushLog('error', statusMessage.value);
    return;
  }

  try {
    const result = await ApiService.post('/save_cad_settings', {
      peak: bestCalibrationResult.value.det_peak,
      min_val: bestCalibrationResult.value.det_min,
      detection_rate: bestCalibrationResult.value.detection_rate,
    });

    if (result.success) {
      showRestartModal.value = true;
    } else {
      throw new UiMessageError(result.error || uiMessage('screens.CADCalibration.failed_to_save_settings'));
    }
  } catch (error) {
    statusMessage.value = uiMessage('screens.CADCalibration.error_failed_to_save_settings_value1', { value1: error instanceof UiMessageError ? error.uiMessage : error instanceof Error ? error.message : uiMessage('screens.CADCalibration.unknown_error') });
    pushLog('error', statusMessage.value);
  }
}

onUnmounted(() => {
  stopManualCadCheck();
  if (eventSource.value) {
    eventSource.value.close();
  }
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
  }
  systemStore.setCadCalibrationRunning(false);
});

onMounted(() => {
  showCadInfoModal.value = getCookie(CAD_INFO_COOKIE_NAME) !== '1';
  showCadInfoDetails.value = false;
});
</script>

<template>
  <div class="ui-page screen-mobile-page h-[calc(100vh-5rem)] overflow-hidden flex flex-col">
    <div class="shrink-0">
      <h1 class="ui-page-title"> {{ t('screens.CADCalibration.cad_calibration_tool') }} </h1>
      <p class="ui-page-description"> {{ t('screens.CADCalibration.default_anchored_calibration_with_real_time_process_feedback') }} </p>
    </div>

    <div
      v-if="showNoDetectionGuidance && !isRunning"
      class="glass-card shrink-0 rounded-[15px] p-4 border border-accent-red/opacity-medium bg-accent-red/opacity-light space-y-3"
    >
      <h2 class="text-base font-semibold text-accent-red">{{ guidanceCardTitle }}</h2>
      <p class="text-sm text-content-secondary dark:text-content-muted">
        {{ guidanceCardBody }}
      </p>
      <div class="flex flex-wrap gap-3">
        <button class="btn-primary" @click="startGuidedValidation"> {{ t('screens.CADCalibration.start_guided_validation_now') }} </button>
        <button
          class="px-4 py-2 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light"
          @click="showNoDetectionGuidance = false"
        > {{ t('screens.CADCalibration.dismiss') }} </button>
      </div>
    </div>

    <div class="glass-card shrink-0 rounded-[15px] space-y-3 ui-card-padding">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex rounded-lg border border-stroke-subtle/30 overflow-hidden">
          <button
            class="px-3 py-1.5 text-xs font-medium transition-colors ui-action-compact"
            :class="knownSignalPresent
              ? 'text-content-secondary bg-background-mute/opacity-light'
              : 'text-primary bg-primary/opacity-light'"
            :disabled="isRunning"
            @click="knownSignalPresent = false"
          > {{ t('screens.CADCalibration.quiet_baseline') }} </button>
          <button
            class="px-3 py-1.5 text-xs font-medium transition-colors border-l border-stroke-subtle/30 ui-action-compact"
            :class="knownSignalPresent
              ? 'text-primary bg-primary/opacity-light'
              : 'text-content-secondary bg-background-mute/opacity-light'"
            :disabled="isRunning"
            @click="knownSignalPresent = true"
          > {{ t('screens.CADCalibration.known_signal_validation') }} </button>
        </div>

        <span class="px-3 py-1 rounded-full border text-xs font-medium" :class="validationStatus.style">
          {{ validationStatus.label }}
        </span>
      </div>
      <div class="text-xs text-content-muted"> {{ t('screens.CADCalibration.current_mode') }} <strong>{{ knownSignalPresent ? t('screens.CADCalibration.known_signal_validation') : t('screens.CADCalibration.quiet_baseline') }}</strong>{{ t('screens.CADCalibration.known_signal_mode_tests_semtech_defaults_first_then') }} </div>

      <div class="flex flex-wrap gap-4">
        <button
          @click="startCalibration"
          :disabled="isRunning"
          class="flex items-center gap-3 px-6 py-3 bg-accent-green/opacity-light hover:bg-accent-green/opacity-medium disabled:bg-background-mute/opacity-light text-accent-green disabled:text-content-muted rounded-lg border border-accent-green/opacity-medium disabled:border-stroke-subtle/20 transition-colors disabled:cursor-not-allowed"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <polygon points="5 3 19 12 5 21 5 3"></polygon>
          </svg>
          <div class="text-left">
            <div class="font-medium">{{ t('screens.CADCalibration.start_calibration') }}</div>
            <div class="text-xs opacity-80">{{ t('screens.CADCalibration.run_cad_test_sequence') }}</div>
          </div>
        </button>
        <button
          @click="openManualCadModal"
          :disabled="isRunning"
          class="flex items-center gap-3 px-6 py-3 bg-primary/opacity-light hover:bg-primary/opacity-medium disabled:bg-background-mute/opacity-light text-primary disabled:text-content-muted rounded-lg border border-primary/opacity-medium disabled:border-stroke-subtle/20 transition-colors disabled:cursor-not-allowed"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M3 13h4l3 8 4-16 3 8h4"></path>
          </svg>
          <div class="text-left">
            <div class="font-medium">{{ t('screens.CADCalibration.manual_cad_check') }}</div>
            <div class="text-xs opacity-80">{{ t('screens.CADCalibration.quick_live_detection_gauge') }}</div>
          </div>
        </button>
        <button
          @click="stopCalibration"
          :disabled="!isRunning"
          class="flex items-center gap-3 px-6 py-3 bg-accent-red/opacity-light hover:bg-accent-red/opacity-medium disabled:bg-background-mute/opacity-light text-accent-red disabled:text-content-muted rounded-lg border border-accent-red/opacity-medium disabled:border-stroke-subtle/20 transition-colors disabled:cursor-not-allowed"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <rect x="6" y="6" width="12" height="12"></rect>
          </svg>
          <div class="text-left">
            <div class="font-medium">{{ t('screens.CADCalibration.stop') }}</div>
            <div class="text-xs opacity-80">{{ t('screens.CADCalibration.halt_calibration') }}</div>
          </div>
        </button>
      </div>
    </div>

    <div class="glass-card shrink-0 rounded-[15px] space-y-3 ui-card-padding">
      <div class="text-content-primary">{{ statusMessage }}</div>

      <div class="space-y-2">
        <div class="w-full bg-white/opacity-light rounded-full h-2">
          <div
            class="bg-gradient-to-r from-primary to-accent-green h-2 rounded-full transition-all duration-300"
            :style="{ width: `${progressPercent}%` }"
          ></div>
        </div>
        <div class="text-content-secondary dark:text-content-muted text-sm">
          {{ t('screens.CADCalibration.value1_value2_parameter_sets_completed', { value1: progressCurrent, value2: progressTotal }) }} </div>
      </div>

      <div
        class="px-4 py-3 bg-primary/opacity-light border border-primary/opacity-medium rounded-lg text-sm text-content-primary"
        v-if="showRangeInfo && rangeInfo"
      >
        <strong>{{ t('screens.CADCalibration.runtime') }}</strong> {{ t('screens.CADCalibration.sf_value1_bw_value2_freq_value3_cad_symbols', { value1: rangeInfo.spreading_factor, value2: rangeInfo.bandwidth ? `${(rangeInfo.bandwidth / 1000).toFixed(1)}kHz` : t('screens.CADCalibration.not_available'), value3: rangeInfo.frequency ? `${(rangeInfo.frequency / 1000000).toFixed(3)}MHz` : t('screens.CADCalibration.not_available'), value4: rangeInfo.cad_symbol_num ?? 2, value5: rangeInfo.peak_min, value6: rangeInfo.peak_max, value7: rangeInfo.min_min, value8: rangeInfo.min_max }) }}
      </div>
    </div>

    <div class="grid shrink-0 grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
      <div class="glass-card rounded-[15px] p-3 text-center">
        <div class="text-2xl font-bold text-primary">{{ testsCompleted }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.tested_sets') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-3 text-center">
        <div class="text-2xl font-bold text-primary">{{ t('screens.CADCalibration.value1_s', { value1: elapsedTime }) }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.elapsed') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-primary">{{ totalAttempts }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.attempts') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-accent-green">{{ totalDetections }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">CAD_DETECTED</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-primary">{{ totalNonDetections }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.non_detect') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-primary">{{ totalTimeouts }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.timeouts') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-accent-red">{{ totalErrors }}</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.errors') }}</div>
      </div>
      <div class="glass-card rounded-[15px] p-4 text-center">
        <div class="text-2xl font-bold text-primary">{{ bestRate.toFixed(1) }}%</div>
        <div class="text-content-secondary dark:text-content-muted text-sm">{{ t('screens.CADCalibration.best_rate') }}</div>
      </div>
    </div>

    <div class="min-h-0 flex-1 grid lg:grid-cols-2 gap-4 overflow-hidden">
      <div class="glass-card rounded-[15px] space-y-3 overflow-auto ui-card-padding">
        <h2 class="text-lg font-semibold text-content-primary">{{ t('screens.CADCalibration.recommendation') }}</h2>
        <div v-if="showBestResult && bestCalibrationResult" class="text-sm text-content-primary"> {{ t('screens.CADCalibration.peak') }} <strong>{{ bestCalibrationResult.det_peak }}</strong>{{ t('screens.CADCalibration.min') }} <strong>{{ bestCalibrationResult.det_min }}</strong>{{ t('screens.CADCalibration.detection_rate') }} <strong>{{ bestCalibrationResult.detection_rate.toFixed(1) }}%</strong>{{ t('screens.CADCalibration.samples') }} <strong>{{ bestCalibrationResult.attempts || bestCalibrationResult.samples }}</strong>
          <span
            v-if="isCandidatePenalized(bestCalibrationResult)"
            class="ml-2 inline-flex items-center rounded-full border border-orange-400/40 bg-orange-400/10 px-2 py-0.5 text-xs text-orange-400"
          > {{ t('screens.CADCalibration.penalized_over_sensitive') }} </span>
        </div>
        <div v-else class="text-sm text-content-muted"> {{ t('screens.CADCalibration.no_recommendation_yet_run_calibration_to_generate_candidates') }} </div>
        <div v-if="recommendationMessage" class="text-sm text-content-secondary dark:text-content-muted">
          {{ recommendationMessage }}
        </div>
        <ul class="space-y-2 text-sm text-content-secondary dark:text-content-muted list-disc list-inside">
          <li v-for="action in recommendedActions" :key="action">{{ action }}</li>
        </ul>
        <button
          v-if="showBestResult && bestCalibrationResult"
          @click="saveSettings"
          :disabled="quietModeInvalid"
          class="btn-primary flex items-center gap-2"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
          </svg> {{ t('screens.CADCalibration.save_settings') }} </button>
        <div
          v-if="quietModeInvalid"
          class="text-xs text-accent-red"
        >
          {{ quietModeInvalidReason || t('screens.CADCalibration.quiet_baseline_run_is_invalid_due_to_observed') }}
        </div>
      </div>

      <div class="glass-card rounded-[15px] space-y-3 overflow-auto ui-card-padding">
        <h2 class="text-lg font-semibold text-content-primary">{{ t('screens.CADCalibration.top_candidate_settings') }}</h2>
        <div v-if="rankedCandidates.length === 0" class="text-sm text-content-muted"> {{ t('screens.CADCalibration.candidates_appear_here_as_tests_complete') }} </div>
        <div v-else class="max-h-64 overflow-auto">
          <table class="w-full text-sm">
            <thead class="text-content-secondary dark:text-content-muted">
              <tr class="border-b border-stroke-subtle/30">
                <th class="text-left py-2">{{ t('screens.CADCalibration.peak') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.min_2') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.rate') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.samples_2') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.detections') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.timeouts') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.errors') }}</th>
                <th class="text-left py-2">{{ t('screens.CADCalibration.flags') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="candidate in rankedCandidates"
                :key="`${candidate.det_peak}-${candidate.det_min}`"
                class="border-b border-stroke-subtle/20 text-content-primary"
              >
                <td class="py-2">{{ candidate.det_peak }}</td>
                <td class="py-2">{{ candidate.det_min }}</td>
                <td class="py-2">{{ candidate.detection_rate.toFixed(1) }}%</td>
                <td class="py-2">{{ candidate.attempts || candidate.samples }}</td>
                <td class="py-2">{{ candidate.detections }}/{{ candidate.attempts }}</td>
                <td class="py-2">{{ candidate.timeouts }}</td>
                <td class="py-2">{{ candidate.errors }}</td>
                <td class="py-2">
                  <span
                    v-if="isCandidatePenalized(candidate)"
                    class="inline-flex items-center rounded-full border border-orange-400/40 bg-orange-400/10 px-2 py-0.5 text-xs text-orange-400"
                  > {{ t('screens.CADCalibration.over_sensitive_penalty') }} </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="glass-card shrink-0 rounded-[15px] space-y-3 ui-card-padding">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-semibold text-content-primary">{{ t('screens.CADCalibration.calibration_process_log') }}</h2>
        <button
          class="px-3 py-1.5 rounded-lg border border-stroke-subtle/30 text-content-secondary text-sm hover:bg-background-mute/opacity-light ui-action-compact"
          @click="toggleProcessLog"
        >
          {{ showProcessLogExpanded ? t('screens.CADCalibration.collapse') : t('screens.CADCalibration.expand') }}
        </button>
      </div>

      <div class="text-xs text-content-secondary dark:text-content-muted break-words">
        {{ diagnosticsSummary }}
      </div>

      <div
        class="flex flex-wrap gap-2 text-xs text-content-secondary dark:text-content-muted"
      >
        <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.entries_value1', { value1: processLog.length }) }}</span>
        <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.progress_value1_value2_2', { value1: progressCurrent, value2: progressTotal }) }}</span>
        <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.best_value1', { value1: bestRate.toFixed(1) }) }}</span>
      </div>

      <div v-if="showProcessLogExpanded">
        <div v-if="processLog.length === 0" class="text-sm text-content-muted"> {{ t('screens.CADCalibration.process_events_will_appear_here_while_calibration_runs') }} </div>
        <div v-else class="max-h-64 overflow-auto space-y-2">
          <div
            v-for="entry in processLog"
            :key="`${entry.ts}-${entry.text}`"
            class="px-3 py-2 rounded-lg border text-sm"
            :class="{
              'border-accent-red/opacity-medium text-accent-red bg-accent-red/opacity-light': entry.level === 'error',
              'border-primary/opacity-medium text-primary bg-primary/opacity-light': entry.level === 'progress',
              'border-stroke-subtle/30 text-content-secondary bg-background-mute/opacity-light': entry.level === 'info'
            }"
          >
            {{ new Date(entry.ts).toLocaleTimeString(locale) }} — {{ resolveUiMessage(t, entry.text) }}
          </div>
        </div>
      </div>
    </div>
  </div>

  <div
    v-if="showManualCadModal"
    class="screen-mobile-page fixed inset-0 z-50 flex flex-wrap items-center justify-center bg-black/50 ui-dialog-backdrop"
  >
    <div class="screen-mobile-dialog glass-card w-full max-w-2xl rounded-[15px] space-y-5 ui-dialog ui-dialog-padding ui-dialog-scroll">
      <div class="flex flex-wrap items-start justify-between gap-4 ui-dialog-header">
        <div>
          <h3 class="text-content-primary ui-dialog-title">{{ t('screens.CADCalibration.manual_cad_check_2') }}</h3>
          <p class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.CADCalibration.fine_tune_cad_settings_and_watch_live_detection') }} </p>
        </div>
        <button
          class="px-3 py-1.5 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light ui-action-compact"
          @click="showManualCadModal = false; stopManualCadCheck()"
        > {{ t('screens.CADCalibration.close') }} </button>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-content-secondary dark:text-content-muted">
        <span>{{ t('screens.CADCalibration.tip_start_with_the_recommended_peak_min_then') }}</span>
        <button
          class="px-2.5 py-1 rounded-md border border-stroke-subtle/30 hover:bg-background-mute/opacity-light ui-action-compact"
          @click="resetManualCadInputs"
        > {{ t('screens.CADCalibration.reset_inputs') }} </button>
      </div>

      <div class="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
        <label class="space-y-1">
          <span class="text-content-secondary dark:text-content-muted">{{ t('screens.CADCalibration.peak_threshold') }}</span>
          <input
            v-model.number="manualDetPeak"
            type="number"
            min="0"
            max="255"
            class="w-full rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light px-3 py-2 text-content-primary"
          />
        </label>
        <label class="space-y-1">
          <span class="text-content-secondary dark:text-content-muted">{{ t('screens.CADCalibration.min_threshold') }}</span>
          <input
            v-model.number="manualDetMin"
            type="number"
            min="0"
            max="255"
            class="w-full rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light px-3 py-2 text-content-primary"
          />
        </label>
        <label class="space-y-1">
          <span class="text-content-secondary dark:text-content-muted">{{ t('screens.CADCalibration.cad_symbols') }}</span>
          <select
            v-model.number="manualCadSymbolNum"
            class="w-full rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light px-3 py-2 text-content-primary"
          >
            <option :value="1">1</option>
            <option :value="2">2</option>
            <option :value="4">4</option>
            <option :value="8">8</option>
            <option :value="16">16</option>
          </select>
        </label>
        <label class="space-y-1">
          <span class="text-content-secondary dark:text-content-muted">{{ t('screens.CADCalibration.timeout_ms') }}</span>
          <input
            v-model.number="manualCadTimeoutMs"
            type="number"
            min="50"
            max="5000"
            class="w-full rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light px-3 py-2 text-content-primary"
          />
        </label>
        <label class="space-y-1">
          <span class="text-content-secondary dark:text-content-muted">{{ t('screens.CADCalibration.interval_ms') }}</span>
          <input
            v-model.number="manualIntervalMs"
            type="number"
            min="100"
            max="2000"
            class="w-full rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light px-3 py-2 text-content-primary"
          />
        </label>
      </div>

      <label class="flex items-center gap-2 text-sm text-content-secondary dark:text-content-muted">
        <input
          v-model="manualApplyLive"
          type="checkbox"
          class="rounded border-stroke-subtle"
        /> {{ t('screens.CADCalibration.live_apply_thresholds_to_radio_while_checking_real') }} </label>
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="text-sm text-content-primary font-medium"> {{ t('screens.CADCalibration.instant_window_quality_last_value1', { value1: manualRecentOutcomes.length || 0 }) }} </div>
          <span class="px-3 py-1 rounded-full border text-xs font-medium" :class="manualQuality.style">
            {{ manualQuality.label }}
          </span>
        </div>
        <div class="h-4 w-full rounded-full overflow-hidden border border-stroke-subtle/30 bg-background-mute/opacity-light relative">
          <div class="absolute inset-0 grid grid-cols-4 opacity-35">
            <div class="bg-accent-red/40"></div>
            <div class="bg-orange-400/30"></div>
            <div class="bg-primary/30"></div>
            <div class="bg-accent-green/30"></div>
          </div>
          <div
            class="h-full bg-gradient-to-r from-accent-red via-primary to-accent-green transition-all duration-300 relative z-10"
            :style="manualProgressFillStyle"
          ></div>
        </div>
        <div class="flex flex-wrap justify-between text-[11px] text-content-muted">
          <span>0%</span>
          <span>15%</span>
          <span>40%</span>
          <span>70%</span>
          <span>100%</span>
        </div>
      </div>

      <div class="space-y-2 text-sm">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-content-secondary dark:text-content-muted">
          <span class="px-2 py-1 rounded border border-stroke-subtle/30"> {{ t('screens.CADCalibration.instant_window_value1', { value1: manualWindowDetectionRate.toFixed(1) }) }} </span>
          <span class="px-2 py-1 rounded border border-stroke-subtle/30"> {{ t('screens.CADCalibration.session_average_value1', { value1: manualDetectionRate.toFixed(1) }) }} </span>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-2 text-content-secondary dark:text-content-muted">
          <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.attempts_value1', { value1: manualAttempts }) }}</span>
          <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.detections_value1', { value1: manualDetections }) }}</span>
          <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.timeouts_value1', { value1: manualTimeouts }) }}</span>
          <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.errors_value1', { value1: manualErrors }) }}</span>
          <span class="px-2 py-1 rounded border border-stroke-subtle/30">{{ t('screens.CADCalibration.window_size_value1', { value1: manualWindowSize }) }}</span>
        </div>
        <div class="flex flex-wrap gap-3">
          <button class="btn-primary" :disabled="manualCheckRunning" @click="startManualCadCheck"> {{ t('screens.CADCalibration.start') }} </button>
          <button
            class="px-4 py-2 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light disabled:opacity-50"
            :disabled="!manualCheckRunning"
            @click="stopManualCadCheck"
          > {{ t('screens.CADCalibration.stop') }} </button>
          <button
            class="px-4 py-2 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light"
            @click="manualAttempts = 0; manualDetections = 0; manualTimeouts = 0; manualErrors = 0; manualRecentOutcomes = []"
          > {{ t('screens.CADCalibration.clear_counters') }} </button>
        </div>
        <div class="text-xs text-content-muted"> {{ t('screens.CADCalibration.aim_for_higher_and_stable_detection_quality_with') }} </div>
      </div>
    </div>
  </div>

  <div
    v-if="showCadInfoModal"
    class="screen-mobile-page fixed inset-0 z-50 flex flex-wrap items-center justify-center bg-black/50 ui-dialog-backdrop"
  >
    <div class="screen-mobile-dialog glass-card w-full max-w-2xl rounded-[15px] space-y-4 ui-dialog ui-dialog-padding ui-dialog-scroll">
      <h3 class="text-content-primary ui-dialog-title">{{ t('screens.CADCalibration.cad_calibration_overview_experimental') }}</h3>
      <p class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.CADCalibration.this_tool_is') }} <strong>{{ t('screens.CADCalibration.experimental') }}</strong>{{ t('screens.CADCalibration.it_helps_tune_cad_thresholds_and_symbol_settings') }} </p>
      <div class="grid md:grid-cols-2 gap-3 text-sm">
        <div class="rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light p-3 space-y-1">
          <div class="font-medium text-content-primary">{{ t('screens.CADCalibration.quiet_baseline_mode') }}</div>
          <p class="text-content-secondary dark:text-content-muted"> {{ t('screens.CADCalibration.use_when_no_intentional_signal_is_present_goal') }} </p>
        </div>
        <div class="rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light p-3 space-y-1">
          <div class="font-medium text-content-primary">{{ t('screens.CADCalibration.known_signal_validation_mode') }}</div>
          <p class="text-content-secondary dark:text-content-muted"> {{ t('screens.CADCalibration.use_while_generating_compatible_traffic_on_the_same') }} </p>
        </div>
      </div>
      <div class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.CADCalibration.recommended_flow_run_quiet_baseline_first_then_run') }} </div>
      <div class="flex flex-wrap justify-start">
        <button
          class="px-4 py-2 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light"
          @click="showCadInfoDetails = !showCadInfoDetails"
        >
          {{ showCadInfoDetails ? t('screens.CADCalibration.hide_detailed_explanation') : t('screens.CADCalibration.expand_how_it_works') }}
        </button>
      </div>
      <div
        v-if="showCadInfoDetails"
        class="rounded-lg border border-stroke-subtle/30 bg-background-mute/opacity-light p-4 space-y-2 text-sm text-content-secondary dark:text-content-muted"
      >
        <p> {{ t('screens.CADCalibration.known_signal_calibration_starts_at_semtech_defaults_and') }} </p>
        <p> {{ t('screens.CADCalibration.if_defaults_fail_the_tool_performs_bounded_one') }} </p>
        <p> {{ t('screens.CADCalibration.quiet_baseline_still_focuses_on_minimizing_false_detections') }} </p>
      </div>
      <label class="flex items-center gap-2 text-sm text-content-secondary dark:text-content-muted">
        <input
          v-model="dontShowCadInfoAgain"
          type="checkbox"
          class="rounded border-stroke-subtle"
        /> {{ t('screens.CADCalibration.don_t_show_again') }} </label>
      <div class="flex flex-wrap justify-end">
        <button
          class="btn-primary"
          @click="closeCadInfoModal"
        > {{ t('screens.CADCalibration.continue') }} </button>
      </div>
    </div>
  </div>

  <div
    v-if="showActivityPrompt"
    class="screen-mobile-page fixed inset-0 z-50 flex flex-wrap items-center justify-center bg-black/50 ui-dialog-backdrop"
  >
    <div class="screen-mobile-dialog glass-card w-full max-w-lg rounded-[15px] space-y-4 ui-dialog ui-dialog-padding ui-dialog-scroll">
      <h3 class="text-content-primary ui-dialog-title">{{ activityPromptTitle }}</h3>
      <p class="text-sm text-content-secondary dark:text-content-muted">
        {{ activityPromptBody }}
      </p>
      <div class="flex flex-wrap justify-end gap-3 ui-dialog-actions">
        <button
          class="px-4 py-2 rounded-lg border border-stroke-subtle/30 text-content-secondary hover:bg-background-mute/opacity-light"
          @click="showActivityPrompt = false"
        > {{ t('screens.CADCalibration.cancel') }} </button>
        <button
          class="btn-primary"
          @click="confirmActivityAndStart"
        >
          {{ activityPromptConfirmLabel }}
        </button>
      </div>
    </div>
  </div>

  <RestartModal class="screen-mobile-page"
    v-model="showRestartModal"
    :title="t('screens.CADCalibration.cad_calibration_saved_restart_required')"
    :message="t('screens.CADCalibration.in_order_for_the_cad_calibration_settings_to')"
  />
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
  background: var(--color-glass-bg);
  backdrop-filter: blur(10px);
  border: 1px solid var(--color-glass-border);
  box-shadow: var(--color-glass-shadow);
}
</style>