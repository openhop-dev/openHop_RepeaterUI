<template>
  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.MemoryDebug.memory') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.MemoryDebug.diagnoseMemoryUsageAndTraceAllocations') }}</p>
      </div>
    </div>

    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.MemoryDebug.memoryDiagnostics') }}
          </h3>
          <p class="text-sm text-content-secondary dark:text-content-muted">
            {{ t('settings.MemoryDebug.traceMemoryAllocationsToFindLeaksTracingAdds') }}
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="tracing && hasData"
            @click="fetchStatus"
            :disabled="loading"
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
          >
            <span v-if="loading" class="flex items-center gap-1.5">
              <Spinner size="xs" color="current" class="inline-block" />
              {{ t('settings.MemoryDebug.checking') }}
            </span>
            <span v-else>{{ t('settings.MemoryDebug.checkAgain') }}</span>
          </button>
          <button
            @click="toggleTracing"
            :disabled="toggling"
            class="min-h-11 min-w-11 max-w-full px-3 py-1.5 rounded-lg border text-sm transition-colors disabled:opacity-50"
            :class="tracing
              ? 'bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium text-accent-red border-accent-red/opacity-heavy'
              : 'bg-accent-green/opacity-medium hover:bg-accent-green/opacity-medium text-accent-green border-accent-green/opacity-heavy'"
          >
            <span v-if="toggling" class="flex items-center gap-1.5">
              <Spinner size="xs" color="current" class="inline-block" />
              {{ tracing ? t('settings.MemoryDebug.stopping') : t('settings.MemoryDebug.starting') }}
            </span>
            <span v-else>{{ tracing ? t('settings.MemoryDebug.stopTracing') : t('settings.MemoryDebug.startTracing') }}</span>
          </button>
        </div>
      </div>

      <!-- Error -->
      <div
        v-if="error"
        class="mb-4 p-3 rounded-lg bg-accent-red/opacity-light border border-accent-red/opacity-medium text-accent-red text-sm"
      >
        {{ error }}
      </div>

      <!-- RSS when tracing is off -->
      <div v-if="!tracing && rssMb !== null && !loading" class="mb-4">
        <div class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light inline-block">
          <p class="text-xs text-content-muted mb-1">{{ t('settings.MemoryDebug.currentMemoryRss') }}</p>
          <p class="text-lg font-semibold text-content-primary font-mono">{{ rssMb }} MB</p>
        </div>
      </div>

      <!-- Tracing active, no data yet -->
      <div
        v-if="tracing && !hasData && !loading"
        class="p-4 rounded-lg bg-accent-cyan/opacity-light dark:bg-primary/opacity-light border border-accent-cyan/opacity-medium dark:border-primary/opacity-medium"
      >
        <div class="flex items-center gap-2 text-accent-cyan dark:text-primary">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span class="font-medium">{{ t('settings.MemoryDebug.tracingActive') }}</span>
        </div>
        <i18n-t tag="p" keypath="settings.MemoryDebug.tracingHelp" scope="global" class="mt-2 text-sm text-accent-cyan dark:text-primary/opacity-heavy">
  <template #check><strong>{{ t('settings.MemoryDebug.checkAgain') }}</strong></template>
</i18n-t>
      </div>

      <!-- Data display -->
      <div v-if="data && hasData">
        <!-- Health indicator -->
        <div class="mb-5 p-4 rounded-lg border flex items-start gap-3" :class="overallHealthClass">
          <div class="mt-0.5" v-html="overallHealthIcon"></div>
          <div>
            <p class="font-semibold text-sm">{{ overallHealthLabel }}</p>
            <p class="text-sm mt-0.5 opacity-80">{{ overallHealthDesc }}</p>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
          <div v-if="data.rss_mb !== undefined" class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light">
            <p class="text-xs text-content-muted mb-1">{{ t('settings.MemoryDebug.totalMemoryUsed') }}</p>
            <p class="text-lg font-semibold text-content-primary font-mono">{{ data.rss_mb }} MB</p>
          </div>
          <div v-if="data.traced_current_mb !== undefined" class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light">
            <p class="text-xs text-content-muted mb-1">{{ t('settings.MemoryDebug.trackedNow') }}</p>
            <p class="text-lg font-semibold text-content-primary font-mono">{{ data.traced_current_mb }} MB</p>
          </div>
          <div v-if="data.traced_peak_mb !== undefined" class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light">
            <p class="text-xs text-content-muted mb-1">{{ t('settings.MemoryDebug.peakTracked') }}</p>
            <p class="text-lg font-semibold text-content-primary font-mono">{{ data.traced_peak_mb }} MB</p>
          </div>
        </div>

        <!-- Growth breakdown -->
        <div v-if="data.growth_since_baseline && data.growth_since_baseline.length > 0" class="mb-6">
          <h4 class="text-sm font-semibold text-content-primary mb-1">{{ t('settings.MemoryDebug.memoryGrowthBreakdown') }}</h4>
          <p class="text-xs text-content-muted mb-3">
            {{ t('settings.MemoryDebug.itemsAtTheTopWithRedOrangeTags') }}
          </p>
          <div class="space-y-2">
            <div
              v-for="(row, i) in data.growth_since_baseline"
              :key="i"
              class="rounded-lg border p-3 transition-colors"
              :class="severityCardClass(row)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="shrink-0 text-xs font-medium text-content-muted w-5 text-right">{{ i + 1 }}</span>
                  <span class="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold" :class="severityBadgeClass(row)">
                    {{ severityLabel(row) }}
                  </span>
                </div>
                <div class="text-right shrink-0">
                  <span class="font-mono text-sm font-semibold" :class="severityTextClass(row)">+{{ formatSize(row.size_diff_kb) }}</span>
                  <p class="text-xs text-content-muted">{{ formatSize(row.current_size_kb) }} {{ t('settings.MemoryDebug.total') }}</p>
                </div>
              </div>
              <div class="mt-1.5 ml-7">
                <p class="text-xs font-mono text-content-secondary dark:text-content-muted break-all">{{ simplifyPath(row.file) }}</p>
                <p v-if="row.count_diff !== 0" class="text-xs text-content-muted mt-0.5">
                  {{ row.count_diff > 0 ? '+' : '' }}{{ t('settings.MemoryDebug.newAllocations', { count: row.count_diff }, { plural: Math.abs(row.count_diff) }) }}
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- No growth -->
        <div
          v-else-if="data.growth_since_baseline && data.growth_since_baseline.length === 0"
          class="mb-6 p-4 rounded-lg bg-accent-green/opacity-light border border-accent-green/opacity-medium text-sm flex items-center gap-3"
        >
          <svg class="w-5 h-5 text-accent-green shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span class="text-accent-green">{{ t('settings.MemoryDebug.noMemoryGrowthDetectedEverythingLooksHealthy') }}</span>
        </div>

        <!-- Advanced: current allocations -->
        <div v-if="data.current_top_20 && data.current_top_20.length > 0">
          <button
            @click="showCurrent = !showCurrent"
            class="min-h-11 min-w-11 max-w-full flex items-center gap-2 text-sm font-semibold text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary transition-colors mb-3"
          >
            <svg class="w-4 h-4 transition-transform" :class="{ 'rotate-90': showCurrent }" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
            </svg>
            {{ t('settings.MemoryDebug.advancedCurrentTopAllocations') }}
          </button>
          <Transition name="expand">
            <div v-if="showCurrent" class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light">
              <table class="w-full text-sm">
                <thead>
                  <tr class="bg-background-mute dark:bg-background/30 text-left">
                    <th class="px-3 py-2 text-xs font-medium text-content-muted">#</th>
                    <th class="px-3 py-2 text-xs font-medium text-content-muted">{{ t('settings.MemoryDebug.location') }}</th>
                    <th class="px-3 py-2 text-xs font-medium text-content-muted text-right">{{ t('settings.MemoryDebug.size') }}</th>
                    <th class="px-3 py-2 text-xs font-medium text-content-muted text-right">{{ t('settings.MemoryDebug.count') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, i) in data.current_top_20"
                    :key="i"
                    class="border-t border-stroke-subtle/50 dark:border-stroke/opacity-light hover:bg-background-mute/opacity-heavy dark:hover:bg-background/20 transition-colors"
                  >
                    <td class="px-3 py-2 text-content-muted font-mono text-xs">{{ i + 1 }}</td>
                    <td class="px-3 py-2 text-content-primary font-mono text-xs break-all">{{ simplifyPath(row.file) }}</td>
                    <td class="px-3 py-2 text-right font-mono text-xs text-content-secondary dark:text-content-muted whitespace-nowrap">{{ formatSize(row.size_kb) }}</td>
                    <td class="px-3 py-2 text-right font-mono text-xs text-content-secondary dark:text-content-muted">{{ row.count }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Transition>
        </div>
      </div>

      <!-- Empty state -->
      <i18n-t v-if="!loading && !toggling && !tracing && !hasData && !error && rssMb === null" tag="div" keypath="settings.MemoryDebug.startHelp" scope="global" class="py-8 text-center text-content-muted text-sm">
  <template #start><strong>{{ t('settings.MemoryDebug.startTracing') }}</strong></template>
  <template #note><span class="block text-xs mt-1">{{ t('settings.MemoryDebug.tracingUsesExtraMemoryRememberToStopIt') }}</span></template>
</i18n-t>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, computed, onMounted } from 'vue';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';

const { t } = useI18n();

interface GrowthStat {
  file: string;
  size_diff_kb: number;
  count_diff: number;
  current_size_kb: number;
}

interface CurrentStat {
  file: string;
  size_kb: number;
  count: number;
}

interface MemoryDebugData {
  tracing?: boolean;
  message?: string;
  current_top_20?: CurrentStat[];
  growth_since_baseline?: GrowthStat[];
  rss_mb?: number;
  traced_current_mb?: number;
  traced_peak_mb?: number;
}

type Severity = 'critical' | 'warning' | 'low' | 'ok';

const loading = ref(false);
const toggling = ref(false);
const error = useUiMessageRef(t, '');
const data = ref<MemoryDebugData | null>(null);
const tracing = ref(false);
const rssMb = ref<number | null>(null);
const showCurrent = ref(false);

const hasData = computed(
  () => data.value && (data.value.current_top_20 || data.value.growth_since_baseline),
);

async function fetchStatus() {
  loading.value = true;
  error.value = '';
  try {
    const res = await ApiService.get<MemoryDebugData>('memory_debug');
    if (res.success && res.data) {
      tracing.value = !!res.data.tracing;
      rssMb.value = res.data.rss_mb ?? null;
      if (res.data.current_top_20 || res.data.growth_since_baseline) {
        data.value = res.data;
      }
    } else {
      error.value = res.error || uiMessage('settings.MemoryDebug.failedToFetchMemoryStatus');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : uiMessage('settings.MemoryDebug.failedToFetchMemoryStatus');
  } finally {
    loading.value = false;
  }
}

async function toggleTracing() {
  toggling.value = true;
  error.value = '';
  const action = tracing.value ? 'stop' : 'start';
  try {
    const res = await ApiService.post<MemoryDebugData>('memory_debug', { action });
    if (res.success && res.data) {
      tracing.value = !!res.data.tracing;
      if (action === 'stop') {
        data.value = null;
        rssMb.value = null;
      }
    } else {
      error.value = res.error || uiMessage(action === 'start' ? 'settings.MemoryDebug.startFailed' : 'settings.MemoryDebug.stopFailed');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : uiMessage(action === 'start' ? 'settings.MemoryDebug.startFailed' : 'settings.MemoryDebug.stopFailed');
  } finally {
    toggling.value = false;
    if (tracing.value) {
      await fetchStatus();
    }
  }
}

function getSeverity(row: GrowthStat): Severity {
  if (row.size_diff_kb >= 100) return 'critical';
  if (row.size_diff_kb >= 10) return 'warning';
  if (row.size_diff_kb >= 1) return 'low';
  return 'ok';
}

function severityLabel(row: GrowthStat): string {
  const s = getSeverity(row);
  if (s === 'critical') return t('settings.MemoryDebug.investigate');
  if (s === 'warning') return t('settings.MemoryDebug.watch');
  if (s === 'low') return t('settings.MemoryDebug.minor');
  return t('settings.MemoryDebug.normal');
}

function severityBadgeClass(row: GrowthStat): string {
  const s = getSeverity(row);
  if (s === 'critical') return 'bg-accent-red/opacity-medium text-accent-red border border-accent-red/opacity-medium';
  if (s === 'warning') return 'bg-accent-amber/opacity-medium text-accent-amber border border-accent-amber/opacity-medium';
  if (s === 'low') return 'bg-primary/opacity-light text-primary border border-primary/opacity-medium';
  return 'bg-accent-green/opacity-light text-accent-green border border-accent-green/opacity-medium';
}

function severityCardClass(row: GrowthStat): string {
  const s = getSeverity(row);
  if (s === 'critical') return 'border-accent-red/opacity-heavy dark:border-accent-red/opacity-medium bg-accent-red/opacity-light dark:bg-accent-red/opacity-light';
  if (s === 'warning') return 'border-accent-amber/opacity-heavy dark:border-accent-amber/opacity-medium bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-light';
  if (s === 'low') return 'border-stroke-subtle dark:border-stroke/opacity-light bg-background-mute/opacity-heavy dark:bg-background/20';
  return 'border-stroke-subtle/50 dark:border-stroke/opacity-light bg-background-mute/opacity-medium dark:bg-background/10 opacity-60';
}

function severityTextClass(row: GrowthStat): string {
  const s = getSeverity(row);
  if (s === 'critical') return 'text-accent-red';
  if (s === 'warning') return 'text-accent-amber';
  if (s === 'low') return 'text-primary';
  return 'text-accent-green';
}

function formatSize(kb: number): string {
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  if (kb >= 10) return `${Math.round(kb)} KB`;
  return `${kb.toFixed(1)} KB`;
}

function simplifyPath(path: string): string {
  return path
    .replace(/.*\/site-packages\//, '')
    .replace(/.*\/lib\/python[^/]*\//, '')
    .replace(/.*\/repeater\//, 'repeater/');
}

const totalGrowthKb = computed(() => {
  if (!data.value?.growth_since_baseline) return 0;
  return data.value.growth_since_baseline.reduce((sum, r) => sum + r.size_diff_kb, 0);
});

const overallHealthLevel = computed((): Severity => {
  if (totalGrowthKb.value >= 500) return 'critical';
  if (totalGrowthKb.value >= 50) return 'warning';
  if (totalGrowthKb.value >= 5) return 'low';
  return 'ok';
});

const overallHealthClass = computed(() => {
  const s = overallHealthLevel.value;
  if (s === 'critical') return 'border-accent-red/opacity-heavy dark:border-accent-red/opacity-medium bg-accent-red/opacity-light dark:bg-accent-red/opacity-light text-accent-red';
  if (s === 'warning') return 'border-accent-amber/opacity-heavy dark:border-accent-amber/opacity-medium bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-light text-accent-amber';
  if (s === 'low') return 'border-primary/opacity-medium bg-primary/opacity-light dark:bg-primary/opacity-light text-primary';
  return 'border-accent-green/opacity-medium bg-accent-green/opacity-light dark:bg-accent-green/opacity-light text-accent-green';
});

const overallHealthIcon = computed(() => {
  const s = overallHealthLevel.value;
  if (s === 'critical')
    return '<svg class="w-5 h-5 text-accent-red" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg>';
  if (s === 'warning')
    return '<svg class="w-5 h-5 text-accent-amber" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg>';
  if (s === 'low')
    return '<svg class="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
  return '<svg class="w-5 h-5 text-accent-green" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
});

const overallHealthLabel = computed(() => {
  const s = overallHealthLevel.value;
  if (s === 'critical') return t('settings.MemoryDebug.significantMemoryGrowthDetected');
  if (s === 'warning') return t('settings.MemoryDebug.someMemoryGrowthDetected');
  if (s === 'low') return t('settings.MemoryDebug.minorMemoryGrowthLikelyNormal');
  return t('settings.MemoryDebug.memoryLooksHealthy');
});

const overallHealthDesc = computed(() => {
  const total = formatSize(totalGrowthKb.value);
  const s = overallHealthLevel.value;
  if (s === 'critical') return t('settings.MemoryDebug.totalGrowthValueRedItemsBelowNeedAttention', { p0: total });
  if (s === 'warning') return t('settings.MemoryDebug.totalGrowthValueOrangeItemsBelowMayNeed', { p0: total });
  if (s === 'low') return t('settings.MemoryDebug.totalGrowthValueNothingToWorryAboutRight', { p0: total });
  return t('settings.MemoryDebug.noSignificantGrowthSinceTracingStarted');
});

onMounted(fetchStatus);
</script>

<style scoped>
.expand-enter-active,
.expand-leave-active {
  transition: all 0.2s ease;
  overflow: hidden;
}
.expand-enter-from,
.expand-leave-to {
  opacity: 0;
  max-height: 0;
}
.expand-enter-to,
.expand-leave-from {
  opacity: 1;
  max-height: 2000px;
}
</style>