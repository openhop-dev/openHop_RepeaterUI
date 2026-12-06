<template>
  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.DatabaseManagement.database') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.DatabaseManagement.viewDatabaseStatisticsAndPerformMaintenance') }}</p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0">
        <button @click="isUnlocked = !isUnlocked" class="min-h-11 min-w-11 max-w-full cfg-btn-primary">
          {{ isUnlocked ? t('settings.DatabaseManagement.lock') : t('settings.DatabaseManagement.unlock') }}
        </button>
      </div>
    </div>

    <!-- Database Overview -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.DatabaseManagement.databaseOverview') }}
          </h3>
          <p class="text-sm text-content-secondary dark:text-content-muted">
            {{ t('settings.DatabaseManagement.storageUsageAndTableStatisticsForTheRepeater') }}
          </p>
        </div>
        <button
          @click="loadStats"
          :disabled="loading"
          class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
        >
          <span v-if="loading" class="flex items-center gap-1.5">
            <Spinner size="xs" color="current" class="inline-block" />
            {{ t('settings.DatabaseManagement.loading') }}
          </span>
          <span v-else>{{ t('settings.DatabaseManagement.refresh') }}</span>
        </button>
      </div>

      <!-- Size summary -->
      <div v-if="stats" class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div
          class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <p class="text-xs text-content-muted mb-1">{{ t('settings.DatabaseManagement.databaseSize') }}</p>
          <p class="text-lg font-semibold text-content-primary font-mono">
            {{ formatBytes(stats.database_size_bytes) }}
          </p>
        </div>
        <div
          class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <p class="text-xs text-content-muted mb-1">{{ t('settings.DatabaseManagement.rrdMetrics') }}</p>
          <p class="text-lg font-semibold text-content-primary font-mono">
            {{ formatBytes(stats.rrd_size_bytes) }}
          </p>
        </div>
        <div
          class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <p class="text-xs text-content-muted mb-1">{{ t('settings.DatabaseManagement.totalSize') }}</p>
          <p class="text-lg font-semibold text-content-primary font-mono">
            {{ formatBytes(stats.database_size_bytes + stats.rrd_size_bytes) }}
          </p>
        </div>
        <div
          class="bg-background-mute dark:bg-background/30 rounded-lg p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <p class="text-xs text-content-muted mb-1">{{ t('settings.DatabaseManagement.totalRows') }}</p>
          <p class="text-lg font-semibold text-content-primary font-mono">
            {{ totalRows.toLocaleString() }}
          </p>
        </div>
      </div>

      <!-- Loading state -->
      <div v-if="loading && !stats" class="flex items-center justify-center py-12">
        <div class="text-center">
          <Spinner class="mx-auto mb-4" />
          <div class="text-content-secondary dark:text-content-muted">{{ t('settings.DatabaseManagement.loadingDatabaseInfo') }}</div>
        </div>
      </div>

      <!-- Error state -->
      <div
        v-if="error"
        class="rounded-lg border border-accent-red/opacity-medium dark:border-accent-red/opacity-medium bg-accent-red/opacity-light dark:bg-accent-red/opacity-light p-3 mb-4"
      >
        <p class="text-xs text-accent-red">{{ error }}</p>
      </div>

      <!-- Table list -->
      <div v-if="stats && stats.tables.length > 0">
        <div class="min-w-0 max-w-full overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-stroke-subtle dark:border-stroke/opacity-light">
                <th
                  class="text-left py-2 pr-4 text-xs font-medium text-content-muted uppercase tracking-wider"
                >
                  {{ t('settings.DatabaseManagement.table') }}
                </th>
                <th
                  class="text-right py-2 pr-4 text-xs font-medium text-content-muted uppercase tracking-wider"
                >
                  {{ t('settings.DatabaseManagement.rows') }}
                </th>
                <th
                  class="text-right py-2 pr-4 text-xs font-medium text-content-muted uppercase tracking-wider hidden sm:table-cell"
                >
                  {{ t('settings.DatabaseManagement.dateRange') }}
                </th>
                <th
                  class="text-right py-2 text-xs font-medium text-content-muted uppercase tracking-wider"
                >
                  {{ t('settings.DatabaseManagement.actions') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="table in stats.tables"
                :key="table.name"
                class="border-b border-stroke-subtle/50 dark:border-stroke/opacity-light"
              >
                <td class="py-2.5 pr-4">
                  <span class="font-mono text-content-primary">{{
                    table.name
                  }}</span>
                </td>
                <td class="py-2.5 pr-4 text-right">
                  <span class="font-mono text-content-secondary dark:text-content-muted">
                    {{ table.row_count.toLocaleString() }}
                  </span>
                </td>
                <td class="py-2.5 pr-4 text-right hidden sm:table-cell">
                  <span
                    v-if="table.has_timestamp && table.row_count > 0"
                    class="text-xs text-content-muted"
                  >
                    {{ formatDateShort(table.oldest_timestamp) }} —
                    {{ formatDateShort(table.newest_timestamp) }}
                    <span class="text-content-muted/opacity-heavy ml-1"
                      >({{ dateDays(table.oldest_timestamp, table.newest_timestamp) }}{{ t('settings.DatabaseManagement.d') }}</span
                    >
                  </span>
                  <span v-else-if="table.row_count === 0" class="text-xs text-content-muted/opacity-heavy"
                    >—</span
                  >
                  <span v-else class="text-xs text-content-muted/opacity-heavy">{{ t('settings.DatabaseManagement.nA') }}</span>
                </td>
                <td class="py-2.5 text-right">
                  <button
                    v-if="isUnlocked && isPurgeable(table.name) && table.row_count > 0"
                    @click="confirmPurge(table.name, table.row_count)"
                    :disabled="purging[table.name]"
                    class="px-2.5 py-1 bg-accent-red/opacity-light dark:bg-accent-red/opacity-light hover:bg-accent-red/opacity-medium dark:hover:bg-accent-red/opacity-medium text-accent-red rounded border border-accent-red/opacity-medium dark:border-accent-red/opacity-medium transition-colors text-xs disabled:opacity-50"
                  >
                    <span v-if="purging[table.name]" class="flex items-center gap-1">
                      <Spinner size="xs" color="current" class="inline-block" />
                      {{ t('settings.DatabaseManagement.purging') }}
                    </span>
                    <span v-else>{{ t('settings.DatabaseManagement.empty') }}</span>
                  </button>
                  <span v-else-if="!isPurgeable(table.name)" class="text-xs text-content-muted/opacity-heavy"
                    >—</span
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Purge Confirmation Modal -->
    <Teleport to="body">
      <div
        v-if="purgeConfirm"
        class="modal-backdrop-heavy"
        @click.self="!purgeConfirm.executing && (purgeConfirm = null)"
      >
        <div
          class="modal-card max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto"
          @click.stop
        >
          <div class="flex items-start gap-3 mb-5">
            <div class="flex-shrink-0 w-10 h-10 rounded-full bg-accent-red/opacity-light flex items-center justify-center">
              <svg class="w-5 h-5 text-accent-red" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <div class="flex-1 min-w-0">
              <h3 class="text-lg font-semibold text-content-primary">
                {{ purgeConfirm.table === 'all' ? t('settings.DatabaseManagement.purgeAllTables') : t('settings.DatabaseManagement.purgeValue', { p0: purgeConfirm.table }) }}
              </h3>
              <p class="text-sm text-content-secondary dark:text-content-muted mt-1">
                <template v-if="purgeConfirm.table === 'all'">
                  {{ t('settings.DatabaseManagement.thisWillPermanentlyDelete') }} <strong class="text-content-primary">{{ t('settings.DatabaseManagement.allData') }}</strong> {{ t('settings.DatabaseManagement.fromEveryDataTable') }}{{ totalRows.toLocaleString() }} {{ t('settings.DatabaseManagement.rowsTotalThisCannotBeUndone') }}
                </template>
                <template v-else>
                  {{ t('settings.DatabaseManagement.thisWillPermanentlyDelete') }} <strong class="text-content-primary">{{ purgeConfirm.rowCount.toLocaleString() }} {{ t('settings.DatabaseManagement.rows2') }}</strong> {{ t('settings.DatabaseManagement.from') }} <strong class="text-content-primary font-mono">{{ purgeConfirm.table }}</strong>{{ t('settings.DatabaseManagement.thisCannotBeUndone') }}
                </template>
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-3">
            <button
              @click="purgeConfirm = null"
              :disabled="purgeConfirm.executing"
              class="min-h-11 min-w-11 max-w-full flex-1 px-4 py-3 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light border border-stroke-subtle dark:border-stroke/opacity-medium text-content-primary rounded-lg transition-colors"
            >
              {{ t('settings.DatabaseManagement.cancel') }}
            </button>
            <button
              @click="executePurge"
              :disabled="purgeConfirm.executing"
              class="min-h-11 min-w-11 max-w-full flex-1 px-4 py-3 bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium border border-accent-red/opacity-heavy text-accent-red rounded-lg transition-colors font-medium disabled:opacity-50"
            >
              {{ purgeConfirm.executing ? t('settings.DatabaseManagement.purging') : t('settings.DatabaseManagement.yesDeleteData') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Bulk Actions -->
    <div class="cfg-section min-w-0 max-w-full">
      <h3 class="text-lg font-semibold text-content-primary mb-4">
        {{ t('settings.DatabaseManagement.maintenance') }}
      </h3>
      <div class="flex flex-wrap gap-3">
        <!-- Purge All -->
        <button
          @click="confirmPurge('all', totalRows)"
          :disabled="!stats || totalRows === 0 || !isUnlocked"
          class="min-h-11 min-w-11 max-w-full px-4 py-2 bg-accent-red/opacity-medium dark:bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium dark:hover:bg-accent-red/opacity-medium text-accent-red rounded-lg border border-accent-red/opacity-heavy dark:border-accent-red/opacity-heavy transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span class="flex flex-wrap items-center gap-2">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
            {{ t('settings.DatabaseManagement.purgeAllData') }}
          </span>
        </button>

        <!-- Vacuum -->
        <button
          @click="runVacuum"
          :disabled="vacuuming || !stats"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
        >
          <span class="flex flex-wrap items-center gap-2">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            {{ vacuuming ? t('settings.DatabaseManagement.compacting') : t('settings.DatabaseManagement.compactDatabase') }}
          </span>
        </button>
      </div>

      <p v-if="vacuumResult" class="text-xs text-accent-green mt-3">
        {{ vacuumResult }}
      </p>
      <p v-if="purgeSuccess" class="text-xs text-accent-green mt-3">
        {{ purgeSuccess }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, computed, onMounted } from 'vue';
import ApiService from '@/utils/api';
import { formatBytes, formatDateShort } from '@/utils/formatters';
import Spinner from '@/components/ui/Spinner.vue';

const { t } = useI18n();

interface TableInfo {
  name: string;
  row_count: number;
  oldest_timestamp?: number;
  newest_timestamp?: number;
  has_timestamp: boolean;
}

interface DbStats {
  database_size_bytes: number;
  rrd_size_bytes: number;
  tables: TableInfo[];
}

const PURGEABLE_TABLES = new Set([
  'packets',
  'adverts',
  'noise_floor',
  'crc_errors',
  'room_messages',
  'room_client_sync',
  'companion_contacts',
  'companion_channels',
  'companion_messages',
  'companion_prefs',
]);

const isUnlocked = ref(false);
const loading = ref(false);
const error = useUiMessageRef(t, '');
const stats = ref<DbStats | null>(null);
const purging = ref<Record<string, boolean>>({});
const purgeConfirm = ref<{ table: string; rowCount: number; executing: boolean } | null>(null);
const purgeSuccess = useUiMessageRef(t, '');
const vacuuming = ref(false);
const vacuumResult = useUiMessageRef(t, '');

const totalRows = computed(() => {
  if (!stats.value) return 0;
  return stats.value.tables.reduce((sum, t) => sum + t.row_count, 0);
});

function isPurgeable(name: string) {
  return PURGEABLE_TABLES.has(name);
}

function dateDays(oldest?: number, newest?: number): number {
  if (!oldest || !newest) return 0;
  return Math.max(1, Math.round((newest - oldest) / 86400));
}

async function loadStats() {
  loading.value = true;
  error.value = '';
  try {
    const res = await ApiService.getDbStats();
    if (res.success && res.data) {
      stats.value = res.data;
    } else {
      error.value = res.error || uiMessage('settings.DatabaseManagement.failedToLoadDatabaseStats');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : uiMessage('settings.DatabaseManagement.failedToLoadDatabaseStats');
  } finally {
    loading.value = false;
  }
}

function confirmPurge(table: string, rowCount: number) {
  purgeSuccess.value = '';
  purgeConfirm.value = { table, rowCount, executing: false };
}

async function executePurge() {
  if (!purgeConfirm.value) return;
  const { table } = purgeConfirm.value;
  purgeConfirm.value.executing = true;
  purgeSuccess.value = '';

  try {
    const tables = table === 'all' ? ('all' as const) : [table];
    if (table !== 'all') purging.value[table] = true;

    const res = await ApiService.purgeTable(tables);
    if (res.success) {
      const data = res.data || {};
      const totalDeleted = Object.values(data).reduce((sum, r) => sum + (r.deleted || 0), 0);
      purgeSuccess.value = table === 'all'
        ? uiMessage('settings.DatabaseManagement.deletedFromAll', { count: totalDeleted, })
        : uiMessage('settings.DatabaseManagement.deletedFromTable', { count: totalDeleted, table });
      purgeConfirm.value = null;
      await loadStats();
    } else {
      error.value = res.error || uiMessage('settings.DatabaseManagement.purgeFailed');
      purgeConfirm.value = null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : uiMessage('settings.DatabaseManagement.purgeFailed');
    purgeConfirm.value = null;
  } finally {
    if (table !== 'all') purging.value[table] = false;
  }
}

async function runVacuum() {
  vacuuming.value = true;
  vacuumResult.value = '';
  error.value = '';
  try {
    const res = await ApiService.vacuumDb();
    if (res.success && res.data) {
      const freed = res.data.freed_bytes;
      vacuumResult.value =
        freed > 0
          ? uiMessage('settings.DatabaseManagement.compactedDatabaseFreedValueValueValue', { p0: formatBytes(freed), p1: formatBytes(res.data.size_before), p2: formatBytes(res.data.size_after) })
          : uiMessage('settings.DatabaseManagement.databaseAlreadyCompactValue', { p0: formatBytes(res.data.size_after) });
      await loadStats();
    } else {
      error.value = res.error || uiMessage('settings.DatabaseManagement.vacuumFailed');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : uiMessage('settings.DatabaseManagement.vacuumFailed');
  } finally {
    vacuuming.value = false;
  }
}

onMounted(loadStats);
</script>
