<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';
import type { MCPActivityEntry, MCPActivityResponse } from '@/generated/openapi';

const entries = ref<MCPActivityEntry[]>([]);
const expanded = ref(false);
const loading = ref(false);
const error = ref('');
const loaded = ref(false);
const nextBeforeId = ref<number | null>(null);
let requested = false;
let disposed = false;
let controller: AbortController | null = null;
const PAGE_SIZE = 20;
const isoDate = (seconds: number) => new Date(seconds * 1000).toISOString();
const formatDate = (seconds: number) => new Date(seconds * 1000).toLocaleString();

const actionLabels: Record<MCPActivityEntry['tool'], string> = {
  set_repeater_mode: 'Change repeater mode',
  update_repeater_settings: 'Change repeater settings',
  update_radio_settings: 'Change radio settings',
  set_duty_cycle: 'Change duty cycle',
  send_advert: 'Send advert',
  restart_repeater: 'Restart repeater',
  apply_radio_changes: 'Apply radio changes',
};
const outcomes: Record<MCPActivityEntry['status'], { label: string; help: string; badge: string }> =
  {
    applied: {
      label: 'Applied',
      help: 'Applied to the running repeater.',
      badge: 'status-badge-green',
    },
    saved: {
      label: 'Saved',
      help: 'Saved configuration is not proof of running state.',
      badge: 'status-badge-amber',
    },
    accepted: {
      label: 'Accepted locally',
      help: 'Accepted locally; remote delivery is not confirmed.',
      badge: 'status-badge-muted',
    },
    scheduled: {
      label: 'Scheduled',
      help: 'Scheduled, not completed. Check current service state separately.',
      badge: 'status-badge-amber',
    },
    rejected: {
      label: 'Rejected',
      help: 'Request rejected.',
      badge: 'status-badge-red',
    },
    failed: {
      label: 'Failed',
      help: 'Request failed. Inspect current state before another request.',
      badge: 'status-badge-red',
    },
    unknown: {
      label: 'Outcome unknown',
      help: 'Inspect current state; do not retry blindly.',
      badge: 'status-badge-amber',
    },
  };
const flagLabel = (value: boolean | null) => (value === null ? 'Unknown' : value ? 'Yes' : 'No');

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isFinite(new Date(value * 1000).getTime())
  );
}

function isText(value: unknown): value is string {
  // Match the producer's character bound, including non-BMP agent names.
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 256 &&
    Array.from(value).length <= 128
  );
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 32 && value.every(isText);
}

function isNullableFlag(value: unknown): value is boolean | null {
  return value === null || typeof value === 'boolean';
}

function isEntry(value: unknown): value is MCPActivityEntry {
  return (
    isRecord(value) &&
    isId(value.id) &&
    isTimestamp(value.created_at) &&
    isTimestamp(value.updated_at) &&
    isText(value.actor_id) &&
    isText(value.actor_name) &&
    typeof value.tool === 'string' &&
    Object.prototype.hasOwnProperty.call(actionLabels, value.tool) &&
    isTextList(value.targets) &&
    isTextList(value.summary) &&
    typeof value.status === 'string' &&
    Object.prototype.hasOwnProperty.call(outcomes, value.status) &&
    isNullableFlag(value.saved) &&
    isNullableFlag(value.applied) &&
    isNullableFlag(value.scheduled) &&
    typeof value.restart_required === 'boolean' &&
    (value.error_code === null || isText(value.error_code))
  );
}

function isPage(value: unknown, beforeId: number | null): value is MCPActivityResponse['data'] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.entries) ||
    value.entries.length > PAGE_SIZE ||
    !value.entries.every(isEntry) ||
    typeof value.has_more !== 'boolean'
  )
    return false;
  const records = value.entries;
  // Strict descending/exclusive IDs reject duplicate rows and non-progressing pages.
  if (
    !records.every(
      (entry, index) =>
        (beforeId === null || entry.id < beforeId) &&
        (index === 0 || entry.id < records[index - 1].id),
    )
  )
    return false;
  return value.has_more
    ? records.length > 0 &&
        records[records.length - 1].id > 1 &&
        value.next_before_id === records[records.length - 1].id
    : value.next_before_id === null;
}

async function load(beforeId: number | null = null) {
  if (disposed || loading.value) return;
  requested = true;
  loading.value = true;
  error.value = '';
  controller = new AbortController();
  try {
    const query = `?limit=${PAGE_SIZE}${beforeId === null ? '' : `&before_id=${beforeId}`}`;
    const response = await ApiService.get<MCPActivityResponse['data']>(
      `/mcp/activity${query}`,
      undefined,
      {
        signal: controller.signal,
      },
    );
    if (disposed) return;
    if (response.success === false) {
      error.value = 'Activity history is unavailable. Use Refresh to try again.';
      return;
    }
    if (response.success !== true || !isPage(response.data, beforeId)) {
      error.value = 'Activity history could not be verified. Use Refresh to try again.';
      return;
    }
    entries.value = response.data.entries;
    nextBeforeId.value = response.data.next_before_id;
    loaded.value = true;
  } catch {
    if (!disposed) error.value = 'Activity history is unavailable. Use Refresh to try again.';
  } finally {
    if (!disposed) {
      loading.value = false;
      controller = null;
    }
  }
}

function toggle(event: Event) {
  expanded.value = (event.currentTarget as HTMLDetailsElement).open;
  if (expanded.value && !requested) void load();
}

onBeforeUnmount(() => {
  disposed = true;
  controller?.abort();
  controller = null;
});
</script>

<template>
  <details data-testid="mcp-activity-history" class="cfg-card p-4 sm:p-6" @toggle="toggle">
    <summary
      data-testid="mcp-activity-toggle"
      class="cursor-pointer font-semibold text-content-primary"
    >
      Agent activity
    </summary>
    <div v-if="expanded" class="mt-3 space-y-3" :aria-busy="loading">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <p class="text-sm text-content-secondary">
          Recent agent control requests, newest first. Monitoring reads are not recorded.
        </p>
        <button
          data-testid="mcp-activity-refresh"
          type="button"
          class="cfg-btn-secondary"
          :disabled="loading"
          @click="load()"
        >
          Refresh
        </button>
      </div>
      <p class="text-xs text-content-secondary">
        {{ PAGE_SIZE }} per page. Load older replaces the current page; Refresh returns to newest.
      </p>
      <div
        v-if="loading"
        class="flex items-center gap-2 text-sm text-content-secondary"
        role="status"
      >
        <Spinner size="sm" />Loading agent activity…
      </div>
      <p v-if="error" data-testid="mcp-activity-error" class="alert-error text-sm" role="alert">
        {{ error }}
        <span v-if="loaded">Showing the last verified page; it may be out of date.</span>
      </p>
      <p
        v-if="loaded && !loading && !error && !entries.length"
        class="text-sm text-content-secondary"
      >
        No agent control requests recorded.
      </p>
      <ul v-if="entries.length" class="space-y-3">
        <li
          v-for="entry in entries"
          :key="entry.id"
          :data-testid="`mcp-activity-${entry.id}`"
          class="cfg-card p-3 min-w-0 space-y-1 text-sm text-content-secondary break-words"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <p class="font-semibold text-content-primary">{{ actionLabels[entry.tool] }}</p>
            <span :class="outcomes[entry.status].badge">{{ outcomes[entry.status].label }}</span>
          </div>
          <p>{{ entry.actor_name }}</p>
          <p class="text-xs break-all">Agent ID: {{ entry.actor_id }}</p>
          <p>Targets: {{ entry.targets.join(', ') }}</p>
          <p>{{ entry.summary.join(' · ') }}</p>
          <p>{{ outcomes[entry.status].help }}</p>
          <p v-if="entry.restart_required" class="text-accent-amber">Restart required.</p>
          <p v-if="entry.error_code === 'forbidden'">This agent did not have permission.</p>
          <p class="text-xs">
            Saved: {{ flagLabel(entry.saved) }} · Applied: {{ flagLabel(entry.applied) }} ·
            Scheduled: {{ flagLabel(entry.scheduled) }}
          </p>
          <p class="text-xs">
            Requested:
            <time :datetime="isoDate(entry.created_at)">{{ formatDate(entry.created_at) }}</time>
            · Updated:
            <time :datetime="isoDate(entry.updated_at)">{{ formatDate(entry.updated_at) }}</time>
          </p>
        </li>
      </ul>
      <button
        v-if="nextBeforeId !== null"
        data-testid="mcp-activity-older"
        type="button"
        class="cfg-btn-secondary"
        :disabled="loading"
        @click="load(nextBeforeId)"
      >
        Load older
      </button>
    </div>
  </details>
</template>
