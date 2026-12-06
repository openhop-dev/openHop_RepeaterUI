<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { computed, ref, watch, onMounted, nextTick } from 'vue';
import { useSystemStore } from '@/stores/system';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

const { t } = useI18n();

const systemStore = useSystemStore();

// Config sections from store
const repeaterConfig = computed(() => systemStore.stats?.config?.repeater || {});
const rateLimitConfig = computed(() => repeaterConfig.value.advert_rate_limit || {});
const penaltyConfig = computed(() => repeaterConfig.value.advert_penalty_box || {});
const adaptiveConfig = computed(() => repeaterConfig.value.advert_adaptive || {});
const thresholds = computed(() => adaptiveConfig.value.thresholds || {});

// Edit mode state
const isEditing = ref(false);
const isSaving = ref(false);
const successMessage = useUiMessageRef(t, '');
const errorMessage = useUiMessageRef(t, '');
const showHelp = ref(false);

// Stats from API
const statsLoading = ref(false);
const rateLimitStats = ref<any>(null);

// Edit form values - Rate Limit
const rateLimitEnabled = ref(true);
const bucketCapacity = ref(2);
const refillTokens = ref(1);
const refillIntervalHours = ref(10); // User-friendly hours
const minIntervalMinutes = ref(60); // User-friendly minutes

// Edit form values - Penalty Box
const penaltyEnabled = ref(true);
const violationThreshold = ref(2);
const violationDecayHours = ref(12); // User-friendly hours
const basePenaltyHours = ref(6); // User-friendly hours
const penaltyMultiplier = ref(2.0);
const maxPenaltyHours = ref(24); // User-friendly hours

// Edit form values - Adaptive
const adaptiveEnabled = ref(true);
const ewmaAlpha = ref(0.1);
const hysteresisMinutes = ref(5); // User-friendly minutes
const quietMax = ref(0.05);
const normalMax = ref(0.2);
const busyMax = ref(0.5);

// Fetch current stats
const fetchStats = async () => {
  statsLoading.value = true;
  try {
    const response = await ApiService.get('/advert_rate_limit_stats');
    if (response.success) {
      rateLimitStats.value = response.data;
    }
  } catch (err) {
    console.error('Failed to fetch rate limit stats:', err);
  } finally {
    statsLoading.value = false;
  }
};

// Load current values into form
watch(
  [rateLimitConfig, penaltyConfig, adaptiveConfig],
  () => {
    if (!isEditing.value) {

      // Rate limit
      rateLimitEnabled.value = rateLimitConfig.value.enabled ?? false;
      bucketCapacity.value = rateLimitConfig.value.bucket_capacity ?? 2;
      refillTokens.value = rateLimitConfig.value.refill_tokens ?? 1;
      refillIntervalHours.value = Math.round(
        (rateLimitConfig.value.refill_interval_seconds ?? 36000) / 3600,
      );
      minIntervalMinutes.value = Math.round((rateLimitConfig.value.min_interval_seconds ?? 0) / 60);

      // Penalty box
      penaltyEnabled.value = penaltyConfig.value.enabled ?? false;
      violationThreshold.value = penaltyConfig.value.violation_threshold ?? 2;
      violationDecayHours.value = Math.round(
        (penaltyConfig.value.violation_decay_seconds ?? 43200) / 3600,
      );
      basePenaltyHours.value = Math.round(
        (penaltyConfig.value.base_penalty_seconds ?? 21600) / 3600,
      );
      penaltyMultiplier.value = penaltyConfig.value.penalty_multiplier ?? 2.0;
      maxPenaltyHours.value = Math.round((penaltyConfig.value.max_penalty_seconds ?? 86400) / 3600);

      // Adaptive
      adaptiveEnabled.value = adaptiveConfig.value.enabled ?? false;
      ewmaAlpha.value = adaptiveConfig.value.ewma_alpha ?? 0.1;
      hysteresisMinutes.value = Math.round((adaptiveConfig.value.hysteresis_seconds ?? 300) / 60);
      quietMax.value = thresholds.value.quiet_max ?? 0.05;
      normalMax.value = thresholds.value.normal_max ?? 0.2;
      busyMax.value = thresholds.value.busy_max ?? 0.5;
    }
  },
  { immediate: true },
);

onMounted(() => {
  fetchStats();
});

const reloadFormValues = () => {
  // Rate limit
  rateLimitEnabled.value = rateLimitConfig.value.enabled ?? false;
  bucketCapacity.value = rateLimitConfig.value.bucket_capacity ?? 2;
  refillTokens.value = rateLimitConfig.value.refill_tokens ?? 1;
  refillIntervalHours.value = Math.round(
    (rateLimitConfig.value.refill_interval_seconds ?? 36000) / 3600,
  );
  minIntervalMinutes.value = Math.round((rateLimitConfig.value.min_interval_seconds ?? 0) / 60);

  // Penalty box
  penaltyEnabled.value = penaltyConfig.value.enabled ?? false;
  violationThreshold.value = penaltyConfig.value.violation_threshold ?? 2;
  violationDecayHours.value = Math.round(
    (penaltyConfig.value.violation_decay_seconds ?? 43200) / 3600,
  );
  basePenaltyHours.value = Math.round((penaltyConfig.value.base_penalty_seconds ?? 21600) / 3600);
  penaltyMultiplier.value = penaltyConfig.value.penalty_multiplier ?? 2.0;
  maxPenaltyHours.value = Math.round((penaltyConfig.value.max_penalty_seconds ?? 86400) / 3600);

  // Adaptive
  adaptiveEnabled.value = adaptiveConfig.value.enabled ?? false;
  ewmaAlpha.value = adaptiveConfig.value.ewma_alpha ?? 0.1;
  hysteresisMinutes.value = Math.round((adaptiveConfig.value.hysteresis_seconds ?? 300) / 60);
  quietMax.value = thresholds.value.quiet_max ?? 0.05;
  normalMax.value = thresholds.value.normal_max ?? 0.2;
  busyMax.value = thresholds.value.busy_max ?? 0.5;
};

const startEditing = () => {
  isEditing.value = true;
  successMessage.value = '';
  errorMessage.value = '';
};

const cancelEditing = () => {
  isEditing.value = false;
  successMessage.value = '';
  errorMessage.value = '';
  // Reload values from store
  reloadFormValues();
};

const saveChanges = async () => {
  isSaving.value = true;
  errorMessage.value = '';
  successMessage.value = '';

  try {
    const payload = {
      // Rate limit
      rate_limit_enabled: rateLimitEnabled.value,
      bucket_capacity: bucketCapacity.value,
      refill_tokens: refillTokens.value,
      refill_interval_seconds: refillIntervalHours.value * 3600,
      min_interval_seconds: minIntervalMinutes.value * 60,
      // Penalty box
      penalty_enabled: penaltyEnabled.value,
      violation_threshold: violationThreshold.value,
      violation_decay_seconds: violationDecayHours.value * 3600,
      base_penalty_seconds: basePenaltyHours.value * 3600,
      penalty_multiplier: penaltyMultiplier.value,
      max_penalty_seconds: maxPenaltyHours.value * 3600,
      // Adaptive
      adaptive_enabled: adaptiveEnabled.value,
      ewma_alpha: ewmaAlpha.value,
      hysteresis_seconds: hysteresisMinutes.value * 60,
      quiet_max: quietMax.value,
      normal_max: normalMax.value,
      busy_max: busyMax.value,
    };

    const response = await ApiService.post('/update_advert_rate_limit_config', payload);
    const data = response.data as { message?: string; error?: string } | undefined;

    if (response.success) {
      successMessage.value = data?.message || uiMessage('settings.AdvertSettings.settingsSavedSuccessfully');

      // Fetch updated config from backend first
      await systemStore.fetchStats();

      await fetchStats();

      // Wait for Vue reactivity to update computed values from store
      await nextTick();

      // Reload form values from updated store
      reloadFormValues();

      // Exit edit mode AFTER reloading to prevent watch from loading stale values
      isEditing.value = false;
      setTimeout(() => {
        successMessage.value = '';
      }, 3000);
    } else {
      errorMessage.value = data?.error || uiMessage('settings.AdvertSettings.failedToSaveSettings');
      console.error('[AdvertSettings] Save failed:', data?.error);
    }
  } catch (error: any) {
    console.error('Failed to save advert settings:', error);
    errorMessage.value = error.response?.data?.error || uiMessage('settings.AdvertSettings.failedToSaveSettings');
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

// Computed display values
const currentTier = computed(() => rateLimitStats.value?.adaptive?.current_tier || 'unknown');
const currentTierLabel = computed(() => {
  const keys: Record<string, string> = { quiet: 'settings.AdvertSettings.quiet2', normal: 'settings.AdvertSettings.normal2', busy: 'settings.AdvertSettings.busy2', congested: 'settings.AdvertSettings.congested2', unknown: 'settings.AdvertSettings.unknown' };
  return keys[currentTier.value] ? t(keys[currentTier.value]) : currentTier.value;
});
const tierBadgeClass = computed(() => {
  switch (currentTier.value) {
    case 'quiet':
      return 'bg-accent-green/opacity-medium text-accent-green border-accent-green/opacity-heavy';
    case 'normal':
      return 'bg-accent-cyan/opacity-medium text-accent-cyan border-accent-cyan/opacity-heavy';
    case 'busy':
      return 'bg-secondary/opacity-medium text-secondary border-secondary/opacity-heavy';
    case 'congested':
      return 'bg-accent-red/opacity-medium text-accent-red border-accent-red/opacity-heavy';
    default:
      return 'bg-background-mute text-content-muted border-stroke-subtle';
  }
});
</script>

<template>
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.AdvertSettings.advertLimitSettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div ref="rootEl" class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.AdvertSettings.advertLimits') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.AdvertSettings.configureAdvertisementRateLimitingAndAdaptiveControls') }}</p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0">
        <button
          @click="showHelp = true"
          class="min-h-11 min-w-11 max-w-full self-stretch flex items-center justify-center px-3 text-xs bg-primary/opacity-light hover:bg-primary/opacity-medium text-primary rounded-lg border border-primary/opacity-medium transition-colors"
          :title="t('settings.AdvertSettings.howRateLimitingWorks')"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </button>
        <button
          v-if="!isEditing"
          @click="startEditing"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
        >
          {{ t('settings.AdvertSettings.editSettings') }}
        </button>
        <template v-else>
          <button
            @click="cancelEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            {{ t('settings.AdvertSettings.cancel') }}
          </button>
          <button
            @click="saveChanges"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          >
            {{ isSaving ? t('settings.AdvertSettings.saving') : t('settings.AdvertSettings.saveChanges') }}
          </button>
        </template>
      </div>
    </div>

    <!-- Success/Error Messages -->
    <div
      v-if="successMessage"
      class="bg-accent-green/opacity-medium border border-accent-green/opacity-heavy rounded-lg p-3 text-accent-green text-sm"
    >
      {{ successMessage }}
    </div>
    <div
      v-if="errorMessage"
      class="bg-accent-red/opacity-medium border border-accent-red/opacity-heavy rounded-lg p-3 text-accent-red text-sm"
    >
      {{ errorMessage }}
    </div>

    <!-- Current Status Card -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <h3 class="text-lg font-semibold text-content-primary">
        {{ t('settings.AdvertSettings.currentStatus') }}
      </h3>

      <!-- Loading State -->
      <div v-if="statsLoading && !rateLimitStats" class="flex items-center justify-center py-4">
        <Spinner size="sm" />
        <span class="ml-2 text-sm text-content-muted">{{ t('settings.AdvertSettings.loadingStats') }}</span>
      </div>

      <!-- No Stats Available -->
      <div v-else-if="!rateLimitStats" class="text-center py-4">
        <p class="text-xs text-content-muted">
          {{ t('settings.AdvertSettings.statsNotAvailableClickRefreshStatsToLoad') }}
        </p>
      </div>

      <!-- Stats Grid -->
      <template v-else>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-content-muted">{{ t('settings.AdvertSettings.meshTier') }}</div>
            <div
              :class="[
                'mt-1 px-2 py-0.5 rounded border text-xs font-medium inline-block',
                tierBadgeClass,
              ]"
            >
              {{ currentTierLabel }}
            </div>
          </div>
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-content-muted">{{ t('settings.AdvertSettings.advertsMin') }}</div>
            <div class="text-lg font-mono text-content-primary">
              {{ rateLimitStats.metrics?.adverts_per_min_ewma?.toFixed(2) || '0.00' }}
            </div>
          </div>
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-content-muted">{{ t('settings.AdvertSettings.allowed') }}</div>
            <div class="text-lg font-mono text-accent-green">
              {{ rateLimitStats.stats?.adverts_allowed || 0 }}
            </div>
          </div>
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-content-muted">{{ t('settings.AdvertSettings.dropped') }}</div>
            <div class="text-lg font-mono text-accent-red">
              {{ rateLimitStats.stats?.adverts_dropped || 0 }}
            </div>
          </div>
        </div>

        <div
          v-if="Object.keys(rateLimitStats.active_penalties || {}).length > 0"
          class="mt-2 p-2 bg-accent-red/opacity-light rounded-lg border border-accent-red/opacity-medium"
        >
          <div class="text-xs font-medium text-accent-red mb-1">
            {{ t('settings.AdvertSettings.activePenalties') }}
          </div>
          <div
            v-for="(remaining, pubkey) in rateLimitStats.active_penalties"
            :key="pubkey"
            class="text-xs font-mono text-accent-red"
          >
            {{ pubkey }}... - {{ Math.round(remaining) }}{{ t('settings.AdvertSettings.sRemaining') }}
          </div>
        </div>

        <div
          v-if="rateLimitStats.recent_drops && rateLimitStats.recent_drops.length > 0"
          class="mt-2 p-2 bg-secondary/opacity-light rounded-lg border border-secondary/opacity-medium"
        >
          <div class="text-xs font-medium text-secondary mb-1">
            {{ t('settings.AdvertSettings.recentlyDroppedAdverts') }}
          </div>
          <div
            v-for="(drop, idx) in rateLimitStats.recent_drops"
            :key="idx"
            class="text-xs text-secondary py-0.5"
          >
            <span class="font-medium">{{ drop.name }}</span>
            <span class="font-mono text-[10px] opacity-70">({{ drop.pubkey }}...)</span>
            <span class="text-[10px]"> - {{ drop.reason }} ({{ drop.seconds_ago }}{{ t('settings.AdvertSettings.sAgo') }}</span>
          </div>
        </div>
      </template>

      <!-- How the three systems work together -->
      <div
        class="mt-3 p-3 bg-primary/opacity-light border border-primary/opacity-medium rounded-lg"
      >
        <p class="text-xs text-primary leading-relaxed">
          <strong>{{ t('settings.AdvertSettings.thereAreThreeLayersOfAdvertRateLimit') }}</strong> {{ t('settings.AdvertSettings.eachLayerCanBeEnabledDisabledIndependentlyAnd') }}
        </p>
        <ul class="text-xs text-primary mt-2 space-y-1 ml-4 list-disc">
          <li>
            <strong>{{ t('settings.AdvertSettings.rateLimitingOff') }}</strong> {{ t('settings.AdvertSettings.allLimitingDisabledAdvertsPassThroughFreely') }}
          </li>
          <li>
            <strong>{{ t('settings.AdvertSettings.adaptiveOff') }}</strong> {{ t('settings.AdvertSettings.tokenBucketUsesFixedLimitsNoTierScaling') }}
          </li>
          <li>
            <strong>{{ t('settings.AdvertSettings.penaltyBoxOff') }}</strong> {{ t('settings.AdvertSettings.tokenBucketStillAppliesButNoEscalatingCooldowns') }}
          </li>
        </ul>
        <p class="text-xs text-primary mt-2">
          <strong>{{ t('settings.AdvertSettings.decisionFlowWhenAllEnabled') }}</strong> {{ t('settings.AdvertSettings.adaptiveTierCheckPenaltyBoxCheckTokenBucket') }}
        </p>
        <p class="text-xs text-primary mt-1">
          <strong>{{ t('settings.AdvertSettings.activityTiers') }}</strong>
          <span class="text-accent-green font-medium">{{ t('settings.AdvertSettings.quiet') }}</span> {{ t('settings.AdvertSettings.bypassLimiting') }}
          <span class="text-accent-cyan font-medium">{{ t('settings.AdvertSettings.normal') }}</span> {{ t('settings.AdvertSettings.lighter05xIntervals') }}
          <span class="text-secondary font-medium">{{ t('settings.AdvertSettings.busy') }}</span> {{ t('settings.AdvertSettings.base10xIntervals') }}
          <span class="text-accent-red font-medium">{{ t('settings.AdvertSettings.congested') }}</span> {{ t('settings.AdvertSettings.stricter20xIntervals') }}
        </p>
        <p class="text-xs text-primary mt-1">
          <strong>{{ t('settings.AdvertSettings.note') }}</strong> {{ t('settings.AdvertSettings.adaptiveModeScalesRefillMinIntervalTimingBucket') }}
        </p>
      </div>
    </div>

    <!-- Rate Limit Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <h3
        class="text-lg font-semibold text-content-primary flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        {{ t('settings.AdvertSettings.tokenBucketRateLimiting') }}
      </h3>
      <p class="text-xs text-content-muted">
        {{ t('settings.AdvertSettings.controlsHowManyAdvertsEachPubkeyCanSend') }}
      </p>

      <!-- Enabled Toggle -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.AdvertSettings.rateLimiting') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ rateLimitEnabled ? t('settings.AdvertSettings.enabled') : t('settings.AdvertSettings.disabled') }}
        </div>
        <select
          v-else
          v-model="rateLimitEnabled"
          class="cfg-select min-h-11 w-full sm:w-32"
        >
          <option :value="true">{{ t('settings.AdvertSettings.enabled') }}</option>
          <option :value="false">{{ t('settings.AdvertSettings.disabled') }}</option>
        </select>
      </div>

      <!-- Bucket Capacity -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.bucketCapacity') }}</span
          >
          <p class="text-xs text-content-muted">{{ t('settings.AdvertSettings.maxBurstSizeAdverts') }}</p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ bucketCapacity }}
        </div>
        <input
          v-else
          v-model.number="bucketCapacity"
          type="number"
          min="1"
          max="10"
          class="cfg-input min-h-11 w-full sm:w-24"
        />
      </div>

      <!-- Refill Interval -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.refillInterval') }}</span
          >
          <p class="text-xs text-content-muted">
            {{ t('settings.AdvertSettings.timeBetweenTokenRefills') }}
          </p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ refillIntervalHours }} {{ t('settings.AdvertSettings.hours') }}
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="refillIntervalHours"
            type="number"
            min="1"
            max="48"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">{{ t('settings.AdvertSettings.hours') }}</span>
        </div>
      </div>

      <!-- Min Interval -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.minimumInterval') }}</span
          >
          <p class="text-xs text-content-muted">
            {{ t('settings.AdvertSettings.hardMinimumBetweenAdverts') }}
          </p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ minIntervalMinutes }} min
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="minIntervalMinutes"
            type="number"
            min="0"
            max="1440"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">min</span>
        </div>
      </div>
    </div>

    <!-- Penalty Box Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <h3
        class="text-lg font-semibold text-content-primary flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
          />
        </svg>
        {{ t('settings.AdvertSettings.penaltyBoxRepeatOffenders') }}
      </h3>
      <p class="text-xs text-content-muted">
        {{ t('settings.AdvertSettings.appliesEscalatingCooldownsToPubkeysThatRepeatedlyViolate') }}
      </p>

      <!-- Enabled Toggle -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.AdvertSettings.penaltyBox') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ penaltyEnabled ? t('settings.AdvertSettings.enabled') : t('settings.AdvertSettings.disabled') }}
        </div>
        <select
          v-else
          v-model="penaltyEnabled"
          class="cfg-select min-h-11 w-full sm:w-32"
        >
          <option :value="true">{{ t('settings.AdvertSettings.enabled') }}</option>
          <option :value="false">{{ t('settings.AdvertSettings.disabled') }}</option>
        </select>
      </div>

      <!-- Violation Threshold -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.violationThreshold') }}</span
          >
          <p class="text-xs text-content-muted">
            {{ t('settings.AdvertSettings.violationsBeforePenalty') }}
          </p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ violationThreshold }}
        </div>
        <input
          v-else
          v-model.number="violationThreshold"
          type="number"
          min="1"
          max="10"
          class="cfg-input min-h-11 w-full sm:w-24"
        />
      </div>

      <!-- Base Penalty -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.basePenaltyDuration') }}</span
          >
          <p class="text-xs text-content-muted">{{ t('settings.AdvertSettings.firstPenaltyDuration') }}</p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ basePenaltyHours }} {{ t('settings.AdvertSettings.hours') }}
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="basePenaltyHours"
            type="number"
            min="1"
            max="48"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">{{ t('settings.AdvertSettings.hours') }}</span>
        </div>
      </div>

      <!-- Penalty Multiplier -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.penaltyMultiplier') }}</span
          >
          <p class="text-xs text-content-muted">{{ t('settings.AdvertSettings.escalationFactor') }}</p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ penaltyMultiplier }}x
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="penaltyMultiplier"
            type="number"
            min="1"
            max="5"
            step="0.5"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">x</span>
        </div>
      </div>

      <!-- Max Penalty -->
      <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 gap-1">
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.maxPenaltyDuration') }}</span
          >
          <p class="text-xs text-content-muted">{{ t('settings.AdvertSettings.maximumCooldownCap') }}</p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ maxPenaltyHours }} {{ t('settings.AdvertSettings.hours') }}
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="maxPenaltyHours"
            type="number"
            min="1"
            max="168"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">{{ t('settings.AdvertSettings.hours') }}</span>
        </div>
      </div>
    </div>

    <!-- Adaptive Settings -->
    <div class="cfg-section min-w-0 max-w-full space-y-3">
      <h3
        class="text-lg font-semibold text-content-primary flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
          />
        </svg>
        {{ t('settings.AdvertSettings.adaptiveRateLimiting') }}
      </h3>

      <!-- Enabled Toggle -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
          >{{ t('settings.AdvertSettings.adaptiveMode') }}</span
        >
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ adaptiveEnabled ? t('settings.AdvertSettings.enabled') : t('settings.AdvertSettings.disabled') }}
        </div>
        <select
          v-else
          v-model="adaptiveEnabled"
          class="cfg-select min-h-11 w-full sm:w-32"
        >
          <option :value="true">{{ t('settings.AdvertSettings.enabled') }}</option>
          <option :value="false">{{ t('settings.AdvertSettings.disabled') }}</option>
        </select>
      </div>

      <!-- Hysteresis -->
      <div
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <div>
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm"
            >{{ t('settings.AdvertSettings.tierChangeDelay') }}</span
          >
          <p class="text-xs text-content-muted">{{ t('settings.AdvertSettings.preventsTierFlapping') }}</p>
        </div>
        <div
          v-if="!isEditing"
          class="text-content-primary font-mono text-sm"
        >
          {{ hysteresisMinutes }} min
        </div>
        <div v-else class="flex flex-wrap items-center gap-2">
          <input
            v-model.number="hysteresisMinutes"
            type="number"
            min="0"
            max="60"
            class="cfg-input min-h-11 w-20"
          />
          <span class="text-content-muted text-sm">min</span>
        </div>
      </div>

      <!-- Tier Thresholds -->
      <div class="py-2">
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm mb-2 block"
          >{{ t('settings.AdvertSettings.activityTierThresholdsAdvertsMin') }}</span
        >
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-accent-green mb-1">{{ t('settings.AdvertSettings.quietMax') }}</div>
            <div
              v-if="!isEditing"
              class="font-mono text-sm text-content-primary"
            >
              {{ quietMax }}
            </div>
            <input
              v-else
              v-model.number="quietMax"
              type="number"
              min="0"
              max="1"
              step="0.01"
              class="cfg-input min-h-11 w-full py-1 text-center"
            />
          </div>
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-accent-cyan mb-1">{{ t('settings.AdvertSettings.normalMax') }}</div>
            <div
              v-if="!isEditing"
              class="font-mono text-sm text-content-primary"
            >
              {{ normalMax }}
            </div>
            <input
              v-else
              v-model.number="normalMax"
              type="number"
              min="0"
              max="5"
              step="0.01"
              class="cfg-input min-h-11 w-full py-1 text-center"
            />
          </div>
          <div class="text-center p-2 bg-white dark:bg-white/opacity-subtle rounded-lg border border-stroke-subtle dark:border-white/opacity-light">
            <div class="text-xs text-secondary mb-1">{{ t('settings.AdvertSettings.busyMax') }}</div>
            <div
              v-if="!isEditing"
              class="font-mono text-sm text-content-primary"
            >
              {{ busyMax }}
            </div>
            <input
              v-else
              v-model.number="busyMax"
              type="number"
              min="0"
              max="10"
              step="0.01"
              class="cfg-input min-h-11 w-full py-1 text-center"
            />
          </div>
        </div>
        <p class="text-xs text-content-muted mt-2">
          {{ t('settings.AdvertSettings.aboveBusyMaxCongestedTierStrictestLimiting') }}
        </p>
      </div>
    </div>

    <!-- Help Dialog -->
    <div
      v-if="showHelp"
      class="fixed inset-0 bg-black/opacity-heavy flex items-start justify-center z-50 p-4 overflow-y-auto"
      @click.self="showHelp = false"
    >
      <div
        class="bg-background dark:bg-background-dark rounded-lg shadow-xl max-w-3xl w-full my-0 sm:my-8 max-h-[calc(100dvh-2rem)] overflow-y-auto"
        @click.stop
      >
        <div class="p-6 space-y-4">
          <!-- Header -->
          <div class="flex justify-between items-start">
            <h2 class="text-xl font-semibold text-content-primary">
              {{ t('settings.AdvertSettings.howAdvertRateLimitingWorks') }}
            </h2>
            <button
              @click="showHelp = false"
              class="min-h-11 min-w-11 max-w-full text-content-muted hover:text-content-primary dark:text-content-muted dark:hover:text-content-primary"
            >
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          <!-- Understanding Mesh Behavior -->
          <div
            class="bg-primary/opacity-light rounded-lg p-4 border border-primary/opacity-medium"
          >
            <h3 class="font-semibold text-primary mb-2">
              {{ t('settings.AdvertSettings.whyYouMaySeeTheSameAdvertMore') }}
            </h3>
            <p class="text-sm text-primary leading-relaxed">
              {{ t('settings.AdvertSettings.meshTrafficCanReachYourRepeaterThroughDifferent') }}
            </p>
            <ul
              class="text-sm text-primary mt-2 space-y-1 list-disc list-inside"
            >
              <li>{{ t('settings.AdvertSettings.firstCopyArrivesAndIsForwarded') }}</li>
              <li>{{ t('settings.AdvertSettings.secondCopyArrivesThroughAnotherRepeaterPath') }}</li>
              <li>{{ t('settings.AdvertSettings.laterCopiesMayBeDroppedOnceLimitsAre') }}</li>
            </ul>
            <p class="text-sm text-primary mt-2">
              {{ t('settings.AdvertSettings.thisIsNormalBehaviorAndHelpsPreventRepeated') }}
            </p>
          </div>

          <!-- Token Bucket -->
          <div class="space-y-2">
            <h3
              class="font-semibold text-content-primary flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              {{ t('settings.AdvertSettings.tokenBucketRateLimiting') }}
            </h3>
            <p class="text-sm text-content-secondary dark:text-content-muted leading-relaxed">
              {{ t('settings.AdvertSettings.eachSenderHasATokenBucketEveryForwarded') }}
            </p>
            <ul
              class="text-sm text-content-secondary dark:text-content-muted space-y-1 list-disc list-inside ml-4"
            >
              <li><strong>{{ t('settings.AdvertSettings.bucketCapacity2') }}</strong> {{ t('settings.AdvertSettings.howManyAdvertsCanPassInABurst') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.refillRate') }}</strong> {{ t('settings.AdvertSettings.howQuicklyTokensComeBackOverTime') }}</li>
              <li>
                <strong>{{ t('settings.AdvertSettings.minInterval') }}</strong> {{ t('settings.AdvertSettings.optionalGapBetweenAdvertsFromTheSameSender') }}
              </li>
            </ul>
            <div
              class="mt-2 p-3 bg-background-mute dark:bg-white/opacity-subtle rounded text-xs font-mono text-content-muted"
            >
              {{ t('settings.AdvertSettings.exampleCapacity2') }}<br />
              {{ t('settings.AdvertSettings.copy1Forwarded21Tokens') }}<br />
              {{ t('settings.AdvertSettings.copy2Forwarded10Tokens') }}<br />
              {{ t('settings.AdvertSettings.copy3DroppedNoTokensLeft') }}
            </div>
          </div>

          <!-- Penalty Box -->
          <div class="space-y-2">
            <h3
              class="font-semibold text-content-primary flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
              {{ t('settings.AdvertSettings.penaltyBoxRepeatOffenders') }}
            </h3>
            <p class="text-sm text-content-secondary dark:text-content-muted leading-relaxed">
              {{ t('settings.AdvertSettings.ifASenderKeepsHittingTheLimitIt') }}
            </p>
            <ul
              class="text-sm text-content-secondary dark:text-content-muted space-y-1 list-disc list-inside ml-4"
            >
              <li><strong>{{ t('settings.AdvertSettings.violationThreshold2') }}</strong> {{ t('settings.AdvertSettings.howManyHitsBeforePenaltyStarts') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.basePenalty') }}</strong> {{ t('settings.AdvertSettings.firstBlockDuration') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.multiplier') }}</strong> {{ t('settings.AdvertSettings.repeatedPenaltiesGetLonger') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.decayTime') }}</strong> {{ t('settings.AdvertSettings.violationsAgeOutAfterStableBehavior') }}</li>
            </ul>
          </div>

          <!-- Adaptive Mode -->
          <div class="space-y-2">
            <h3
              class="font-semibold text-content-primary flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                />
              </svg>
              {{ t('settings.AdvertSettings.adaptiveMeshActivityTiers') }}
            </h3>
            <p class="text-sm text-content-secondary dark:text-content-muted leading-relaxed">
              {{ t('settings.AdvertSettings.adaptiveModeAdjustsLimitsBasedOnRecentAdvert') }}
            </p>
            <div
              class="mt-2 p-3 bg-background-mute dark:bg-white/opacity-subtle rounded-lg text-sm text-content-secondary dark:text-content-muted"
            >
              <span class="font-semibold">{{ t('settings.AdvertSettings.howCongestionIsMeasured') }}</span>
              <ul class="mt-1 space-y-1 list-disc list-inside ml-2">
                <li>
                  <strong>{{ t('settings.AdvertSettings.whatIsCounted') }}</strong> {{ t('settings.AdvertSettings.advertPacketsOnlyNotChatDataTraffic') }}
                </li>
                <li>
                  <strong>{{ t('settings.AdvertSettings.smoothing') }}</strong> {{ t('settings.AdvertSettings.label60SecondEwmaToAvoidReactingToShort') }}
                </li>
                <li><strong>{{ t('settings.AdvertSettings.score') }}</strong> {{ t('settings.AdvertSettings.tierIsBasedOnAdvertsPerMinute') }}</li>
                <li><strong>{{ t('settings.AdvertSettings.hysteresis') }}</strong> {{ t('settings.AdvertSettings.tierChangesMustHoldFor5Minutes') }}</li>
              </ul>
            </div>
            <div class="grid grid-cols-2 gap-2 mt-2">
              <div class="p-2 bg-accent-green/opacity-light rounded border border-accent-green/opacity-medium">
                <div class="text-xs font-semibold text-accent-green">{{ t('settings.AdvertSettings.quiet2') }}</div>
                <div class="text-xs text-accent-green/opacity-heavy">{{ t('settings.AdvertSettings.activity005Min') }}</div>
                <div class="text-xs text-accent-green font-medium mt-1">
                  {{ t('settings.AdvertSettings.noRateLimiting') }}
                </div>
              </div>
              <div class="p-2 bg-accent-cyan/opacity-light rounded border border-accent-cyan/opacity-medium">
                <div class="text-xs font-semibold text-accent-cyan">{{ t('settings.AdvertSettings.normal2') }}</div>
                <div class="text-xs text-accent-cyan/opacity-heavy">{{ t('settings.AdvertSettings.activity005020Min') }}</div>
                <div class="text-xs text-accent-cyan font-medium mt-1">
                  {{ t('settings.AdvertSettings.lightLimiting50') }}
                </div>
              </div>
              <div class="p-2 bg-secondary/opacity-light rounded border border-secondary/opacity-medium">
                <div class="text-xs font-semibold text-secondary">{{ t('settings.AdvertSettings.busy2') }}</div>
                <div class="text-xs text-secondary/opacity-heavy">
                  {{ t('settings.AdvertSettings.activity020050Min') }}
                </div>
                <div class="text-xs text-secondary font-medium mt-1">
                  {{ t('settings.AdvertSettings.standardLimiting100') }}
                </div>
              </div>
              <div class="p-2 bg-accent-red/opacity-light rounded border border-accent-red/opacity-medium">
                <div class="text-xs font-semibold text-accent-red">{{ t('settings.AdvertSettings.congested2') }}</div>
                <div class="text-xs text-accent-red/opacity-heavy">{{ t('settings.AdvertSettings.activity050Min') }}</div>
                <div class="text-xs text-accent-red font-medium mt-1">
                  {{ t('settings.AdvertSettings.aggressive200') }}
                </div>
              </div>
            </div>
            <div
              class="mt-2 p-3 bg-background-mute dark:bg-white/opacity-subtle rounded text-xs font-mono text-content-muted"
            >
              {{ t('settings.AdvertSettings.quickExamples') }}<br />
              {{ t('settings.AdvertSettings.label002AdvertsMin') }}
              <span class="text-accent-green font-semibold">{{ t('settings.AdvertSettings.quiet2') }}</span>
              {{ t('settings.AdvertSettings.bypass') }}<br />
              {{ t('settings.AdvertSettings.label035AdvertsMin') }}
              <span class="text-secondary font-semibold">{{ t('settings.AdvertSettings.busy2') }}</span> {{ t('settings.AdvertSettings.tighterLimits') }}<br />
              {{ t('settings.AdvertSettings.label068AdvertsMin') }}
              <span class="text-accent-red font-semibold">{{ t('settings.AdvertSettings.congested2') }}</span> {{ t('settings.AdvertSettings.strictLimits') }}
            </div>
          </div>

          <!-- Recommendations -->
          <div
            class="bg-accent-green/opacity-light rounded-lg p-4 border border-accent-green/opacity-medium"
          >
            <h3 class="font-semibold text-accent-green mb-2">
              {{ t('settings.AdvertSettings.recommendedStartingSettings') }}
            </h3>
            <ul class="text-sm text-accent-green space-y-1 list-disc list-inside">
              <li><strong>{{ t('settings.AdvertSettings.minInterval') }}</strong> {{ t('settings.AdvertSettings.label0DisabledLetAdaptiveModeDoTheWork') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.bucketCapacity2') }}</strong> {{ t('settings.AdvertSettings.label23TokensForNormalMeshPropagation') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.adaptiveMode2') }}</strong> {{ t('settings.AdvertSettings.on') }}</li>
              <li><strong>{{ t('settings.AdvertSettings.penaltyBox2') }}</strong> {{ t('settings.AdvertSettings.on') }}</li>
            </ul>
          </div>

          <!-- Close Button -->
          <div class="flex justify-end pt-4 border-t border-stroke-subtle dark:border-stroke/opacity-medium">
            <button
              @click="showHelp = false"
              class="min-h-11 min-w-11 max-w-full btn-primary"
            >
              {{ t('settings.AdvertSettings.gotIt') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
