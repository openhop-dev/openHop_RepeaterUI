<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';
import type { MCPActivityEntry, MCPActivityResponse } from '@/generated/openapi';

const entries = ref<MCPActivityEntry[]>([]);
const expanded = ref(false);
const loading = ref(false);
const error = ref('');
const loaded = ref(false);
const nextBeforeId = ref<number | null>(null);
const recording = ref<MCPActivityResponse['data']['recording'] | null>(null);
let requested = false;
let disposed = false;
let controller: AbortController | null = null;
const PAGE_SIZE = 20;
const isoDate = (seconds: number) => new Date(seconds * 1000).toISOString();
const formatDate = (seconds: number) => new Date(seconds * 1000).toLocaleString();

const operations = {
  get_repeater_status: { label: 'Read repeater status', kind: 'read' },
  get_repeater_settings: { label: 'Read repeater settings', kind: 'read' },
  get_radio_configuration: { label: 'Read radio configuration', kind: 'read' },
  preview_radio_changes: { label: 'Preview radio changes', kind: 'read' },
  get_radio_diagnostics: { label: 'Read radio diagnostics', kind: 'read' },
  get_radio_capabilities: { label: 'Read radio capabilities', kind: 'read' },
  get_sensor_readings: { label: 'Read sensor readings', kind: 'read' },
  get_neighbor_links: { label: 'Read neighbor links', kind: 'read' },
  query_packets: { label: 'Query packet history', kind: 'read' },
  get_traffic_summary: { label: 'Read traffic summary', kind: 'read' },
  set_repeater_mode: { label: 'Change repeater mode', kind: 'control' },
  update_repeater_settings: { label: 'Change repeater settings', kind: 'control' },
  update_radio_settings: { label: 'Change radio settings', kind: 'control' },
  set_duty_cycle: { label: 'Change duty cycle', kind: 'control' },
  send_advert: { label: 'Send advert', kind: 'control' },
  restart_repeater: { label: 'Restart repeater', kind: 'control' },
  apply_radio_changes: { label: 'Apply radio changes', kind: 'control' },
  'mcp.discover': { label: 'Discover server', kind: 'protocol' },
  'mcp.initialize': { label: 'Initialize connection', kind: 'protocol' },
  'mcp.ping': { label: 'Ping server', kind: 'protocol' },
  'mcp.tools_list': { label: 'List tools', kind: 'protocol' },
  'mcp.resources_list': { label: 'List resources', kind: 'protocol' },
  'mcp.resource_templates_list': { label: 'List resource templates', kind: 'protocol' },
  'mcp.resources_read': { label: 'Read resource', kind: 'protocol' },
  'mcp.resources_subscribe': { label: 'Subscribe to resource', kind: 'protocol' },
  'mcp.resources_unsubscribe': { label: 'Unsubscribe from resource', kind: 'protocol' },
  'mcp.prompts_list': { label: 'List prompts', kind: 'protocol' },
  'mcp.prompts_get': { label: 'Read prompt', kind: 'protocol' },
  'mcp.complete': { label: 'Complete prompt or resource', kind: 'protocol' },
  'mcp.logging_level': { label: 'Set logging level', kind: 'protocol' },
  'mcp.initialized': { label: 'Initialization notification', kind: 'protocol' },
  'mcp.cancelled': { label: 'Cancellation notification', kind: 'protocol' },
  'mcp.progress': { label: 'Progress notification', kind: 'protocol' },
  'mcp.roots_changed': { label: 'Roots changed notification', kind: 'protocol' },
  'mcp.unknown_tool': { label: 'Unknown tool request', kind: 'protocol' },
  'mcp.unknown_method': { label: 'Unknown method request', kind: 'protocol' },
  'mcp.invalid_request': { label: 'Invalid request', kind: 'protocol' },
  'mcp.response': { label: 'Client response', kind: 'protocol' },
  'http.get': { label: 'HTTP GET', kind: 'transport' },
  'http.post': { label: 'HTTP POST', kind: 'transport' },
  'http.head': { label: 'HTTP HEAD', kind: 'transport' },
  'http.options': { label: 'HTTP OPTIONS', kind: 'transport' },
  'http.delete': { label: 'HTTP DELETE', kind: 'transport' },
  'http.put': { label: 'HTTP PUT', kind: 'transport' },
  'http.patch': { label: 'HTTP PATCH', kind: 'transport' },
  'http.trace': { label: 'HTTP TRACE', kind: 'transport' },
  'http.connect': { label: 'HTTP CONNECT', kind: 'transport' },
  'http.other': { label: 'Other HTTP request', kind: 'transport' },
} satisfies Record<MCPActivityEntry['tool'], { label: string; kind: MCPActivityEntry['kind'] }>;
const kindLabels: Record<MCPActivityEntry['kind'], string> = {
  read: 'Read',
  control: 'Control',
  protocol: 'Protocol',
  transport: 'Transport',
};
const outcomes: Record<MCPActivityEntry['status'], { label: string; help: string; badge: string }> =
  {
    completed: {
      label: 'Completed',
      help: 'Request completed; this does not imply a configuration change.',
      badge: 'pill-green',
    },
    applied: {
      label: 'Applied',
      help: 'Applied to the running repeater.',
      badge: 'pill-green',
    },
    saved: {
      label: 'Saved',
      help: 'Saved configuration is not proof of running state.',
      badge: 'pill-amber',
    },
    accepted: {
      label: 'Accepted locally',
      help: 'Accepted locally; remote delivery is not confirmed.',
      badge: 'pill-neutral',
    },
    scheduled: {
      label: 'Scheduled',
      help: 'Scheduled, not completed. Check current service state separately.',
      badge: 'pill-amber',
    },
    rejected: {
      label: 'Rejected',
      help: 'Request rejected.',
      badge: 'pill-red',
    },
    failed: {
      label: 'Failed',
      help: 'Request failed. Inspect current state before another request.',
      badge: 'pill-red',
    },
    unknown: {
      label: 'Outcome unknown',
      help: 'Inspect current state; do not retry blindly.',
      badge: 'pill-amber',
    },
  };
const transportAccepted = {
  label: 'Accepted',
  help: 'Transport acknowledgment only; handler completion is not confirmed.',
  badge: 'pill-neutral',
};
const outcomeFor = (entry: MCPActivityEntry) =>
  entry.status === 'accepted' && entry.kind !== 'control'
    ? transportAccepted
    : outcomes[entry.status];
const flagLabel = (value: boolean | null) => (value === null ? 'Unknown' : value ? 'Yes' : 'No');
const recordingWarning = computed(() => {
  const evidence = recording.value;
  if (!evidence) return '';
  const warnings: string[] = [];
  if (
    evidence.buffered &&
    evidence.pending_requests &&
    evidence.oldest_pending_age_seconds! > evidence.flush_interval_seconds!
  )
    warnings.push(
      'Some activity is waiting longer than usual to be saved. Unsaved entries can be lost.',
    );
  if (evidence.available === false)
    warnings.push(
      'The last recording confirmation failed for this listener. History may be incomplete.',
    );
  if (evidence.available === null)
    warnings.push(
      'Recording has not yet been confirmed for this listener. History may be incomplete.',
    );
  if (evidence.unconfirmed_requests > 0)
    warnings.push(
      `${evidence.unconfirmed_requests} requests may be missing or unfinished since this listener started, even if recording is available now.`,
    );
  return warnings.join(' ');
});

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
    typeof value.actor_verified === 'boolean' &&
    (value.actor_verified
      ? value.actor_id !== 'unverified-client'
      : value.actor_id === 'unverified-client' && value.actor_name === 'Unverified client') &&
    typeof value.tool === 'string' &&
    Object.prototype.hasOwnProperty.call(operations, value.tool) &&
    operations[value.tool as MCPActivityEntry['tool']].kind === value.kind &&
    isTextList(value.targets) &&
    isTextList(value.summary) &&
    typeof value.status === 'string' &&
    Object.prototype.hasOwnProperty.call(outcomes, value.status) &&
    (value.recording_state === 'pending' ||
      value.recording_state === 'durable' ||
      value.recording_state === 'uncertain') &&
    isNullableFlag(value.saved) &&
    isNullableFlag(value.applied) &&
    isNullableFlag(value.scheduled) &&
    typeof value.restart_required === 'boolean' &&
    (value.error_code === null || isText(value.error_code))
  );
}

function isRecording(value: unknown): value is MCPActivityResponse['data']['recording'] {
  const valid =
    isRecord(value) &&
    isNullableFlag(value.available) &&
    typeof value.unconfirmed_requests === 'number' &&
    Number.isInteger(value.unconfirmed_requests) &&
    value.unconfirmed_requests >= 0 &&
    value.unconfirmed_requests <= 2147483647 &&
    value.basis === 'current-listener';
  if (!valid || !isRecord(value)) return false;
  const keys = [
    'buffered',
    'pending_requests',
    'flush_interval_seconds',
    'oldest_pending_age_seconds',
    'failure_code',
    'generation',
  ];
  if (keys.every((key) => !(key in value))) return true;
  return (
    value.buffered === true &&
    typeof value.pending_requests === 'number' &&
    Number.isInteger(value.pending_requests) &&
    value.pending_requests >= 0 &&
    value.pending_requests <= 256 &&
    typeof value.flush_interval_seconds === 'number' &&
    Number.isFinite(value.flush_interval_seconds) &&
    value.flush_interval_seconds > 0 &&
    typeof value.oldest_pending_age_seconds === 'number' &&
    Number.isFinite(value.oldest_pending_age_seconds) &&
    value.oldest_pending_age_seconds >= 0 &&
    (value.failure_code === null ||
      value.failure_code === 'temporarily_unavailable' ||
      value.failure_code === 'state_invalid') &&
    isText(value.generation)
  );
}

function isPage(value: unknown, beforeId: number | null): value is MCPActivityResponse['data'] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.entries) ||
    value.entries.length > PAGE_SIZE ||
    !value.entries.every(isEntry) ||
    !isRecording(value.recording) ||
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
    if (
      beforeId !== null &&
      recording.value?.generation &&
      response.data.recording.generation !== recording.value.generation
    ) {
      entries.value = [];
      nextBeforeId.value = null;
      loaded.value = false;
      recording.value = { ...response.data.recording };
      error.value = 'The MCP listener restarted. Use Refresh to load its current history.';
      return;
    }
    entries.value = response.data.entries;
    nextBeforeId.value = response.data.next_before_id;
    recording.value = { ...response.data.recording };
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
          Incoming MCP requests, including monitoring reads, controls, protocol and transport
          activity, newest first. Request bodies, filters, results and credentials are not shown.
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
      <p
        v-if="recording?.buffered"
        data-testid="mcp-buffer-policy"
        class="text-xs text-content-secondary"
      >
        To reduce SD-card writes, recent activity is saved about every
        {{ recording.flush_interval_seconds }} seconds. Unsaved rows can be lost on power loss.
        Control attempts are saved before changes start.
      </p>
      <div
        v-if="loading"
        class="flex items-center gap-2 text-sm text-content-secondary"
        role="status"
      >
        <Spinner size="sm" />Loading agent activity…
      </div>
      <p v-if="error" data-testid="mcp-activity-error" class="notice-error text-sm" role="alert">
        {{ error }}
        <span v-if="loaded">Showing the last verified page; it may be out of date.</span>
      </p>
      <p
        v-if="recordingWarning"
        data-testid="mcp-recording-warning"
        class="notice-warning text-sm"
        role="status"
      >
        {{ recordingWarning }}
      </p>
      <p
        v-if="
          loaded &&
          !loading &&
          !error &&
          !entries.length &&
          !recordingWarning &&
          !recording?.pending_requests
        "
        class="text-sm text-content-secondary"
      >
        No MCP requests recorded.
      </p>
      <ul v-if="entries.length" class="space-y-3">
        <li
          v-for="entry in entries"
          :key="entry.id"
          :data-testid="`mcp-activity-${entry.id}`"
          class="cfg-card p-3 min-w-0 space-y-1 text-sm text-content-secondary break-words"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <p class="font-semibold text-content-primary">{{ operations[entry.tool].label }}</p>
            <span :class="outcomeFor(entry).badge">{{ outcomeFor(entry).label }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="entry.recording_state && entry.recording_state !== 'durable'"
              data-testid="mcp-activity-durability"
              class="pill-amber"
              title="Durability of this activity entry, separate from the action outcome."
              >History:
              {{ entry.recording_state === 'pending' ? 'Pending save' : 'Save unconfirmed' }}</span
            >
            <span data-testid="mcp-activity-kind" class="pill-neutral">{{
              kindLabels[entry.kind]
            }}</span>
            <span
              data-testid="mcp-actor-verification"
              :class="entry.actor_verified ? 'pill-neutral' : 'pill-amber'"
              >{{ entry.actor_verified ? 'Verified agent' : 'Unverified client' }}</span
            >
          </div>
          <p>{{ entry.actor_name }}</p>
          <p class="text-xs break-all">
            {{ entry.actor_verified ? 'Agent ID' : 'Client ID' }}: {{ entry.actor_id }}
          </p>
          <p v-if="entry.targets.length">Targets: {{ entry.targets.join(', ') }}</p>
          <p v-if="entry.summary.length">{{ entry.summary.join(' · ') }}</p>
          <p>{{ outcomeFor(entry).help }}</p>
          <p v-if="entry.restart_required" class="text-badge-amber-text">Restart required.</p>
          <p v-if="entry.error_code === 'forbidden'">This agent did not have permission.</p>
          <p v-if="entry.kind === 'control'" class="text-xs">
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
