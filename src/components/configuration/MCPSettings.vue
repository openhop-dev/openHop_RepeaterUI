<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';
import RestartModal from '@/components/modals/RestartModal.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import CopyLabel from '@/components/ui/CopyLabel.vue';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import type { MCPAgentToken } from '@/generated/openapi';

// Safe desired settings only. POST patches intentionally omit advanced fields.
interface Settings {
  enabled: boolean;
  host: string;
  port: number;
  path: string;
  public_url: string;
  auth: { mode: 'token' | 'oauth' };
  permissions: { monitoring: boolean };
}
interface Runtime {
  state: string;
  reason: string;
  effective_endpoint: string | null;
  auth_mode: 'token' | 'oauth' | null;
  restart_required: boolean;
}
interface SettingsData {
  settings: Settings;
  runtime: Runtime;
}
type TokenInfo = MCPAgentToken;
type TokenAccess = TokenInfo['access'];
const accessLabels: Record<TokenAccess, string> = {
  read_only: 'Read-only',
  read_write: 'Read/write',
};
const accessHelp: Record<TokenAccess, string> = {
  read_only:
    'Read-only tokens allow monitoring only; they cannot change configuration, transmit radio traffic, or restart the repeater.',
  read_write:
    'Read/write tokens allow configuration and control. Actions may cause radio transmissions or restart the repeater. Grant this only to trusted agents.',
};
function isTokenAccess(value: unknown): value is TokenAccess {
  return value === 'read_only' || value === 'read_write';
}
function isTokenTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isFinite(new Date(value * 1000).getTime())
  );
}
function isTokenInfo(value: unknown): value is TokenInfo {
  if (!value || typeof value !== 'object') return false;
  const info = value as Record<string, unknown>;
  return (
    typeof info.id === 'string' &&
    !!info.id.trim() &&
    typeof info.name === 'string' &&
    !!info.name.trim() &&
    info.name.length <= 128 &&
    isTokenAccess(info.access) &&
    info.scope === (info.access === 'read_only' ? 'openhop:read' : 'openhop:read openhop:write') &&
    isTokenTimestamp(info.created_at) &&
    isTokenTimestamp(info.expires_at) &&
    info.expires_at > info.created_at &&
    (info.last_used_at === null || isTokenTimestamp(info.last_used_at))
  );
}
const uncertainIssuanceMessage =
  'The token may have been created, but its result could not be verified. Refresh the token list and revoke that entry before creating another. This request was not retried.';
const config = ref<Settings | null>(null);
const draft = ref<Settings | null>(null);
const baseline = ref<Settings | null>(null);
const runtime = ref<Runtime | null>(null);
const loading = ref(false);
const error = ref('');
const savedMessage = ref('');
const isEditing = ref(false);
const isSaving = ref(false);
const showRestartModal = ref(false);
const restartRequired = computed(() => runtime.value?.restart_required ?? false);
const creating = ref(false);
const tokenName = ref('');
const expiresDays = ref(365);
const tokenAccess = ref<TokenAccess>('read_only');
const selectedAccessHelp = computed(() =>
  isTokenAccess(tokenAccess.value)
    ? accessHelp[tokenAccess.value]
    : 'Choose Read-only or Read/write.',
);
const tokenError = ref('');
const tokens = ref<TokenInfo[]>([]);
const tokensLoading = ref(false);
const tokensError = ref('');
const tokenMessage = ref('');
const revoking = ref(false);
const revokeTarget = ref<TokenInfo | null>(null);
const formatDate = (seconds: number) => new Date(seconds * 1000).toLocaleString();
const isoDate = (seconds: number) => new Date(seconds * 1000).toISOString();

async function loadTokens(): Promise<boolean> {
  if (tokensLoading.value) return false;
  tokensLoading.value = true;
  tokensError.value = '';
  try {
    const response = await ApiService.get<{ tokens: TokenInfo[] }>('/mcp/tokens');
    if (disposed) return false;
    if (response.success !== true || !response.data) {
      tokensError.value = response.error || 'Could not load agent tokens.';
      return false;
    }
    if (!Array.isArray(response.data.tokens) || !response.data.tokens.every(isTokenInfo)) {
      tokensError.value =
        'Token metadata could not be verified. Refresh the token list before continuing; any tokens shown are from the last verified list.';
      return false;
    }
    tokens.value = response.data.tokens;
    return true;
  } catch {
    if (!disposed)
      tokensError.value = 'Could not load agent tokens. Refresh the list to try again.';
    return false;
  } finally {
    tokensLoading.value = false;
  }
}

function cancelRevoke() {
  if (!revoking.value) revokeTarget.value = null;
}

async function revokeToken() {
  if (!revokeTarget.value || revoking.value) return;
  const id = revokeTarget.value.id;
  revoking.value = true;
  tokenError.value = '';
  tokenMessage.value = '';
  try {
    const response = await ApiService.post<{ revoked: boolean }>('/mcp/revoke_token', { id });
    if (disposed) return;
    if (!response.success || !response.data || typeof response.data.revoked !== 'boolean') {
      tokenError.value = response.error || 'Could not revoke the token.';
      return;
    }
    const confirmed = await loadTokens();
    if (disposed) return;
    if (confirmed && !tokens.value.some((token) => token.id === id)) {
      tokenMessage.value = response.data.revoked ? 'Token revoked.' : 'Token already revoked.';
    } else {
      tokenError.value =
        'Revocation could not be confirmed. Refresh the token list before trying again.';
    }
  } catch {
    if (!disposed)
      tokenError.value =
        'Revocation could not be confirmed. Refresh the token list before trying again.';
  } finally {
    revoking.value = false;
    revokeTarget.value = null;
  }
}
// The only raw-token state: never placed in a store, browser storage, URL or prompt.
const rawToken = ref('');
const createdTokenInfo = ref<TokenInfo | null>(null);
const rawTokenInput = ref<HTMLInputElement | null>(null);
const revokeDialog = ref<HTMLElement | null>(null);
const tokenDialog = ref<HTMLElement | null>(null);
const refreshTokensButton = ref<HTMLButtonElement | null>(null);
const dialogKind = computed(() =>
  rawToken.value ? 'token' : revokeTarget.value ? 'revoke' : null,
);
let dialogReturnFocus: HTMLElement | null = null;

// One standard keyboard boundary shared by both teleported MCP dialogs.
function activeDialog() {
  return dialogKind.value === 'token'
    ? tokenDialog.value
    : dialogKind.value === 'revoke'
      ? revokeDialog.value
      : null;
}

function dialogFocusables(dialog: HTMLElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'),
  ).filter(
    (element) =>
      element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[hidden]'),
  );
}

function focusDialog() {
  const dialog = activeDialog();
  if (!dialog) return;
  const initial = dialogKind.value === 'token' ? rawTokenInput.value : dialogFocusables(dialog)[0];
  (initial ?? dialog).focus({ preventScroll: true });
  if (initial === rawTokenInput.value) rawTokenInput.value?.select();
}

function containDialogFocus(event: FocusEvent) {
  const dialog = activeDialog();
  if (dialog && event.target instanceof Node && !dialog.contains(event.target)) focusDialog();
}

function handleDialogKeydown(event: KeyboardEvent) {
  const dialog = activeDialog();
  if (!dialog) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (dialogKind.value === 'token') dismissToken();
    else cancelRevoke();
    return;
  }
  if (event.key !== 'Tab') return;
  const items = dialogFocusables(dialog);
  const first = items[0];
  const last = items[items.length - 1];
  if (!first) {
    event.preventDefault();
    dialog.focus();
  } else if (!items.some((item) => item === document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

watch(dialogKind, async (kind, previous) => {
  if (kind && !previous) {
    dialogReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  await nextTick();
  if (disposed || kind !== dialogKind.value) return;
  if (kind) focusDialog();
  else {
    const target =
      dialogReturnFocus?.isConnected && !dialogReturnFocus.matches(':disabled')
        ? dialogReturnFocus
        : refreshTokensButton.value;
    target?.focus({ preventScroll: true });
    dialogReturnFocus = null;
  }
});
const tokenCopy = useCopyToClipboard();
const promptCopy = useCopyToClipboard();
const copyError = ref('');
let disposed = false;
const ready = computed(
  () =>
    !!config.value?.enabled &&
    config.value.auth.mode === 'token' &&
    config.value.permissions.monitoring === true &&
    runtime.value?.state === 'running' &&
    runtime.value.auth_mode === 'token' &&
    !!runtime.value.effective_endpoint &&
    !restartRequired.value &&
    !isEditing.value &&
    !loading.value,
);
const tokenFormDisabled = computed(
  () => !ready.value || creating.value || revoking.value || tokensLoading.value || !!rawToken.value,
);
const createDisabled = computed(
  () =>
    tokenFormDisabled.value ||
    !isTokenAccess(tokenAccess.value) ||
    !tokenName.value.trim() ||
    tokenName.value.trim().length > 128 ||
    !Number.isInteger(expiresDays.value) ||
    expiresDays.value < 1 ||
    expiresDays.value > 365,
);
const setupPrompt = computed(() =>
  ready.value
    ? `Connect to this EXISTING openHop Repeater Streamable HTTP MCP server: ${runtime.value!.effective_endpoint}
Do not install or start a server. Use this trusted-LAN HTTP URL as it is; do not configure OAuth, a proxy, HTTPS, a tunnel, or public ingress.
Read the per-agent token from your credential store or the OPENHOP_MCP_TOKEN environment variable and send it in the Authorization: Bearer header on MCP requests. Do not request or store the repeater admin password. Do not print the token or put it in chat, URLs, source files or logs.
Start with these five bounded read-only monitoring tools (scope openhop:read): get_repeater_status, get_sensor_readings, get_neighbor_links, query_packets, get_traffic_summary. During initial verification do not change configuration, send radio traffic, restart the repeater, or invoke administrative APIs. Make at most one request per tool, using small finite limits where offered. Do not install background polling during setup. Normal bounded future monitoring is allowed when requested.
Use only tools permitted by this token's actual grant. Read-only credentials cannot write. After initial verification, make writes only when the operator explicitly requests them and the token grants openhop:write. Configuration and control actions may cause radio transmissions or restart the repeater; confirm disruptive actions with the operator. Token administration is owner WebUI only; never upgrade credentials or manage tokens through an agent.
Verify the connection with an actual harmless get_repeater_status tool call, not just a connection test. Report the returned status or the exact connection error without revealing credentials.`
    : '',
);

async function copyPrompt() {
  if (!setupPrompt.value) return;
  await promptCopy.copy(setupPrompt.value);
  copyError.value = promptCopy.copied.value
    ? ''
    : 'Copy was blocked. Select the setup prompt below and copy it manually.';
}

async function copyToken() {
  if (!rawToken.value) return;
  await tokenCopy.copy(rawToken.value);
  copyError.value = tokenCopy.copied.value
    ? ''
    : 'Copy was blocked. Select the token field and copy it manually.';
}

function dismissToken() {
  rawToken.value = '';
  createdTokenInfo.value = null;
  copyError.value = '';
  tokenCopy.copied.value = false;
}

async function createToken() {
  if (createDisabled.value) return;
  // Snapshot the operator's request; later form edits cannot relabel an issued grant.
  const request = {
    name: tokenName.value.trim(),
    expires_days: expiresDays.value,
    access: tokenAccess.value,
  };
  creating.value = true;
  tokenError.value = '';
  try {
    const response = await ApiService.post<{ token: string; token_info: TokenInfo }>(
      '/mcp/create_token',
      request,
    );
    if (disposed) return;
    if (response.success === false) {
      tokenError.value = response.error || 'Could not create the token.';
      return;
    }
    const result = response.data;
    if (
      response.success !== true ||
      typeof result?.token !== 'string' ||
      !result.token.trim() ||
      !isTokenInfo(result.token_info) ||
      result.token_info.access !== request.access ||
      result.token_info.name !== request.name ||
      Math.abs(
        result.token_info.expires_at - result.token_info.created_at - request.expires_days * 86400,
      ) > 1
    ) {
      tokenError.value = uncertainIssuanceMessage;
      return;
    }
    createdTokenInfo.value = result.token_info;
    rawToken.value = result.token;
    tokenName.value = '';
    await nextTick();
    rawTokenInput.value?.focus();
    rawTokenInput.value?.select();
    void loadTokens();
  } catch {
    if (!disposed) tokenError.value = uncertainIssuanceMessage;
  } finally {
    creating.value = false;
  }
}
onBeforeUnmount(() => {
  disposed = true;
  document.removeEventListener('keydown', handleDialogKeydown, true);
  document.removeEventListener('focusin', containDialogFocus, true);
  dialogReturnFocus = null;
  dismissToken();
});
const clone = (value: Settings) => JSON.parse(JSON.stringify(value)) as Settings;

function suggestedUrl() {
  const hostname = location.hostname;
  const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
  return `http://${host}:${draft.value?.port ?? 8001}${draft.value?.path ?? '/mcp'}`;
}

async function loadData() {
  if (loading.value || isSaving.value) return;
  loading.value = true;
  error.value = '';
  try {
    const response = await ApiService.get<SettingsData>('/mcp/settings');
    if (!response.success || !response.data) {
      error.value = response.error || 'Could not load MCP settings.';
      runtime.value = null;
      return;
    }
    config.value = response.data.settings;
    runtime.value = response.data.runtime;
    if (!isEditing.value) draft.value = clone(response.data.settings);
  } catch {
    runtime.value = null;
    error.value = 'Could not load MCP settings. Check the connection and refresh.';
  } finally {
    loading.value = false;
  }
}

function startEditing() {
  if (!config.value) return;
  baseline.value = clone(config.value);
  draft.value = clone(config.value);
  // Suggest only for a new token profile, never for a saved URL or refresh.
  if (!draft.value.public_url && !draft.value.enabled && draft.value.auth.mode === 'token') {
    draft.value.public_url = suggestedUrl();
  }
  isEditing.value = true;
  error.value = '';
  savedMessage.value = '';
}

function discard() {
  if (isSaving.value) return;
  isEditing.value = false;
  draft.value = config.value ? clone(config.value) : null;
  baseline.value = null;
  error.value = '';
}

async function save(): Promise<boolean> {
  if (!draft.value || !baseline.value || isSaving.value) return false;
  const d = draft.value;
  if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535) {
    error.value = 'Port must be a whole number between 1 and 65535.';
    return false;
  }
  if (!d.path.startsWith('/') || !d.host.trim()) {
    error.value = 'Enter a listen host and a path beginning with /.';
    return false;
  }
  if (d.public_url) {
    try {
      const url = new URL(d.public_url);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error();
      if (d.auth.mode === 'token' && url.protocol !== 'http:') throw new Error();
    } catch {
      error.value =
        d.auth.mode === 'token'
          ? 'Enter an HTTP server URL without credentials, a query, or a fragment for LAN token access.'
          : 'Enter an HTTP or HTTPS server URL without credentials, a query, or a fragment.';
      return false;
    }
  }
  const patch: Record<string, unknown> = {};
  for (const key of ['host', 'port', 'path', 'public_url'] as const) {
    if (d[key] !== baseline.value[key]) patch[key] = d[key];
  }
  if (d.auth.mode !== baseline.value.auth.mode) {
    patch.auth = { mode: d.auth.mode };
    if (d.auth.mode === 'token') {
      patch.allow_insecure_loopback = false;
      patch.trusted_proxy_cidrs = [];
    }
  }
  isSaving.value = true;
  error.value = '';
  try {
    const response = await ApiService.post<
      SettingsData & { saved: boolean; restart_required: boolean }
    >('/mcp/settings', patch);
    if (!response.success || !response.data?.saved) {
      error.value = response.error || 'Could not save MCP settings.';
      return false;
    }
    config.value = response.data.settings;
    draft.value = clone(response.data.settings);
    runtime.value = {
      ...response.data.runtime,
      restart_required: response.data.restart_required || response.data.runtime.restart_required,
    };
    isEditing.value = false;
    baseline.value = null;
    savedMessage.value = restartRequired.value
      ? 'Saved. Restart required — the running MCP server has not changed.'
      : 'Saved. Check effective status below before connecting an agent.';
    return true;
  } catch {
    error.value =
      'Could not confirm the save. Check the connection and refresh before trying again.';
    return false;
  } finally {
    isSaving.value = false;
  }
}

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } =
  useUnsavedChanges(isEditing, isSaving, discard, save);
defineExpose({ requestLeave, isEditing });
onMounted(() => {
  document.addEventListener('keydown', handleDialogKeydown, true);
  document.addEventListener('focusin', containDialogFocus, true);
  void loadData();
  void loadTokens();
});
</script>

<template>
  <RestartModal
    v-model="showRestartModal"
    title="MCP settings require a service restart."
    message="MCP settings are saved. Restart the repeater service to apply them; connected clients will briefly disconnect."
  />
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    @save="handleSave"
    @discard="handleDiscard"
    @cancel="handleCancel"
  />
  <Teleport to="body">
    <div
      v-if="revokeTarget"
      class="modal-backdrop-heavy"
      @click.self="cancelRevoke"
      @keydown.esc="cancelRevoke"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcp-revoke-title"
        ref="revokeDialog"
        tabindex="-1"
        class="modal-card max-w-md"
      >
        <h3 id="mcp-revoke-title" class="text-lg font-semibold text-content-primary">
          Revoke agent token?
        </h3>
        <p class="text-sm text-content-secondary mt-2">
          {{ revokeTarget.name }} will lose access. This cannot be undone; create a new token if the
          agent needs access again.
        </p>
        <div class="modal-actions">
          <button
            data-testid="mcp-cancel-revoke"
            class="modal-btn-cancel"
            :disabled="revoking"
            @click="cancelRevoke"
          >
            Cancel
          </button>
          <button
            data-testid="mcp-confirm-revoke"
            class="modal-btn-danger inline-flex items-center justify-center gap-2"
            :disabled="revoking"
            @click="revokeToken"
          >
            <Spinner v-if="revoking" size="sm" color="current" />{{
              revoking ? 'Revoking…' : 'Revoke token'
            }}
          </button>
        </div>
      </div>
    </div>
    <div
      v-if="rawToken"
      class="modal-backdrop"
      @click.self="dismissToken"
      @keydown.esc="dismissToken"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcp-token-title"
        ref="tokenDialog"
        tabindex="-1"
        class="modal-card max-w-lg"
      >
        <h3 id="mcp-token-title" class="text-lg font-semibold text-content-primary">
          Save this agent token now
        </h3>
        <p class="text-sm text-content-secondary mt-2">
          Shown only once. Store it in your agent's credential store or OPENHOP_MCP_TOKEN
          environment variable. Do not paste it into the setup prompt or chat.
        </p>
        <p v-if="createdTokenInfo" class="text-sm text-content-secondary mt-2">
          {{ accessHelp[createdTokenInfo.access] }} Scope: {{ createdTokenInfo.scope }}
        </p>
        <label class="modal-field-label" for="mcp-token-value"
          >{{ createdTokenInfo ? accessLabels[createdTokenInfo.access] : '' }} token</label
        >
        <input
          id="mcp-token-value"
          ref="rawTokenInput"
          data-testid="mcp-raw-token"
          :value="rawToken"
          readonly
          autocomplete="off"
          spellcheck="false"
          class="modal-input-readonly w-full font-mono"
        />
        <p v-if="copyError" class="alert-warning text-sm mt-3" role="status">{{ copyError }}</p>
        <div class="modal-actions">
          <button data-testid="mcp-copy-token" class="modal-btn-primary" @click="copyToken">
            <CopyLabel :copied="tokenCopy.copied.value" label="Copy token" />
          </button>
          <button data-testid="mcp-dismiss-token" class="modal-btn-cancel" @click="dismissToken">
            I've stored it — close
          </button>
        </div>
      </div>
    </div>
  </Teleport>
  <div class="space-y-6">
    <div class="cfg-page-heading flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-xl font-semibold text-content-primary">MCP</h2>
        <p class="text-sm text-content-secondary">Per-agent access on your trusted LAN.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          data-testid="mcp-refresh"
          class="cfg-btn-secondary"
          :disabled="loading || isSaving || creating"
          @click="loadData"
        >
          Refresh status
        </button>
        <button
          v-if="config && !isEditing"
          data-testid="mcp-edit"
          class="cfg-btn-primary"
          :disabled="loading || creating"
          @click="startEditing"
        >
          Edit Settings
        </button>
        <template v-if="isEditing">
          <button
            data-testid="mcp-discard"
            class="cfg-btn-secondary"
            :disabled="isSaving"
            @click="discard"
          >
            Discard
          </button>
          <button
            data-testid="mcp-save"
            class="cfg-btn-primary inline-flex items-center gap-2"
            :disabled="isSaving || loading"
            @click="save"
          >
            <Spinner v-if="isSaving" size="sm" color="current" />{{
              isSaving ? 'Saving…' : 'Save Settings'
            }}
          </button>
        </template>
      </div>
    </div>
    <p v-if="loading" class="flex items-center gap-2 text-sm text-content-secondary">
      <Spinner size="sm" />Loading MCP settings…
    </p>
    <p v-if="error" class="alert-error text-sm" role="alert">{{ error }}</p>
    <p v-if="savedMessage" class="alert-success text-sm" role="status">{{ savedMessage }}</p>
    <div data-testid="mcp-runtime" class="cfg-card p-4 space-y-2">
      <h3 class="font-semibold text-content-primary">
        Effective status: {{ runtime?.state ?? 'unavailable' }}
      </h3>
      <p v-if="runtime?.reason || !runtime" class="text-sm text-content-secondary">
        {{ runtime?.reason || 'Refresh status to check the running server.' }}
      </p>
      <p v-if="runtime?.auth_mode" class="text-sm text-content-secondary">
        Effective authentication: {{ runtime.auth_mode === 'token' ? 'Per-agent token' : 'OAuth' }}
      </p>
      <p v-if="runtime?.effective_endpoint" class="text-sm text-content-secondary break-words">
        Running URL: {{ runtime.effective_endpoint }}
      </p>
      <div v-if="restartRequired" class="alert-warning text-sm space-y-2">
        <p>
          Restart required. Saved settings are not yet effective. Restarting briefly disconnects the
          repeater.
        </p>
        <button
          data-testid="mcp-restart"
          class="cfg-btn-secondary"
          :disabled="isEditing || loading || isSaving"
          @click="showRestartModal = true"
        >
          Restart service…
        </button>
      </div>
    </div>
    <section v-if="config && draft" class="cfg-card p-4 sm:p-6 space-y-4">
      <h3 class="font-semibold text-content-primary">Server settings</h3>
      <p class="text-sm text-content-secondary">
        HTTP sends tokens without encryption. Use a trusted private LAN only; do not expose this
        port to the internet.
      </p>
      <p class="text-sm text-content-secondary">
        Enable or disable MCP with mcp.enabled in config.yaml, then restart Repeater.
      </p>
      <fieldset v-if="isEditing" :disabled="isSaving" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label class="block text-sm text-content-primary"
            >Port<input
              v-model.number="draft.port"
              data-testid="mcp-port"
              type="number"
              min="1"
              max="65535"
              step="1"
              class="cfg-input"
          /></label>
          <label class="block text-sm text-content-primary"
            >Authentication<select
              v-model="draft.auth.mode"
              data-testid="mcp-auth"
              class="cfg-select"
            >
              <option value="token">Per-agent token (LAN HTTP)</option>
              <option value="oauth">OAuth (existing configuration)</option>
            </select></label
          >
        </div>
        <label class="block text-sm text-content-primary"
          >Server URL<input
            v-model="draft.public_url"
            data-testid="mcp-url"
            type="url"
            class="cfg-input font-mono"
            placeholder="http://repeater.lan:8001/mcp"
        /></label>
        <button
          v-if="draft.auth.mode === 'token'"
          data-testid="mcp-suggest-url"
          type="button"
          class="cfg-btn-secondary"
          @click="draft.public_url = suggestedUrl()"
        >
          Use current LAN address
        </button>
        <p class="text-xs text-content-secondary">
          Use the repeater's LAN hostname or address reachable by your agent. A saved URL is not
          proof that the server is running.
        </p>
        <details class="text-sm text-content-secondary">
          <summary class="cursor-pointer">Advanced listen settings</summary>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
            <label
              >Listen host<input
                v-model="draft.host"
                data-testid="mcp-host"
                class="cfg-input font-mono" /></label
            ><label
              >Path<input v-model="draft.path" data-testid="mcp-path" class="cfg-input font-mono"
            /></label>
          </div>
        </details>
      </fieldset>
      <dl v-else class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div>
          <dt class="text-content-secondary">Saved server</dt>
          <dd class="text-content-primary">
            {{ config.enabled ? 'Enabled' : 'Disabled' }} · Port {{ config.port }}
          </dd>
        </div>
        <div>
          <dt class="text-content-secondary">Saved authentication</dt>
          <dd class="text-content-primary">
            {{ config.auth.mode === 'token' ? 'Per-agent token' : 'OAuth (unchanged)' }}
          </dd>
        </div>
        <div class="sm:col-span-2 min-w-0">
          <dt class="text-content-secondary">Saved URL (desired)</dt>
          <dd class="text-content-primary break-words">{{ config.public_url || 'Not set' }}</dd>
        </div>
      </dl>
    </section>
    <section class="cfg-card p-4 sm:p-6 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold text-content-primary">Agent tokens</h3>
        <button
          data-testid="mcp-refresh-tokens"
          ref="refreshTokensButton"
          class="cfg-btn-secondary"
          :disabled="tokensLoading || creating || revoking"
          @click="loadTokens"
        >
          Refresh tokens
        </button>
      </div>
      <p class="text-sm text-content-secondary">
        One token per agent. Choose Read-only for monitoring or Read/write for configuration and
        control. Create and revoke tokens only in the owner's WebUI; agents cannot upgrade their own
        access.
      </p>
      <p v-if="tokensLoading" class="flex items-center gap-2 text-sm text-content-secondary">
        <Spinner size="sm" />Loading agent tokens…
      </p>
      <p v-if="tokensError" class="alert-error text-sm" role="alert">{{ tokensError }}</p>
      <p v-if="tokenMessage" class="alert-success text-sm" role="status">{{ tokenMessage }}</p>
      <p
        v-if="!tokensLoading && !tokensError && !tokens.length"
        class="text-sm text-content-secondary"
      >
        No agent tokens.
      </p>
      <ul v-if="tokens.length" class="space-y-3">
        <li
          v-for="token in tokens"
          :key="token.id"
          :data-testid="`mcp-token-${token.id}`"
          class="cfg-card p-4 flex flex-col sm:flex-row sm:items-start gap-3"
        >
          <div class="min-w-0 flex-1 space-y-1 text-sm text-content-secondary">
            <p class="font-semibold text-content-primary break-words">{{ token.name }}</p>
            <p>{{ accessLabels[token.access] }} · {{ token.scope }}</p>
            <p>
              Created:
              <time :datetime="isoDate(token.created_at)">{{ formatDate(token.created_at) }}</time>
            </p>
            <p>
              Expires:
              <time :datetime="isoDate(token.expires_at)">{{ formatDate(token.expires_at) }}</time>
            </p>
            <p>
              Last used:
              <time v-if="token.last_used_at !== null" :datetime="isoDate(token.last_used_at)">{{
                formatDate(token.last_used_at)
              }}</time
              ><span v-else>Never used</span>
            </p>
          </div>
          <button
            class="cfg-btn-danger"
            :disabled="tokensLoading || creating || revoking || isSaving"
            @click="revokeTarget = token"
          >
            Revoke…
          </button>
        </li>
      </ul>
      <p v-if="!ready" class="text-sm text-content-secondary">
        To create a token, enable MCP in config.yaml with token mode and monitoring permission,
        restart the service if required, then refresh status. Finish any open settings edit first.
      </p>
      <p v-if="tokenError" class="alert-error text-sm" role="alert">{{ tokenError }}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="block text-sm text-content-primary"
          >Token type<select
            v-model="tokenAccess"
            data-testid="mcp-token-access"
            :disabled="tokenFormDisabled"
            class="cfg-select"
          >
            <option value="read_only">Read-only</option>
            <option value="read_write">Read/write</option>
          </select></label
        >
        <label class="block text-sm text-content-primary"
          >Agent name<input
            v-model="tokenName"
            data-testid="mcp-token-name"
            :disabled="!ready || creating"
            maxlength="128"
            class="cfg-input"
            placeholder="e.g. Desk agent"
        /></label>
        <label class="block text-sm text-content-primary"
          >Expires in (days)<input
            v-model.number="expiresDays"
            data-testid="mcp-token-days"
            :disabled="!ready || creating"
            type="number"
            min="1"
            max="365"
            step="1"
            class="cfg-input"
        /></label>
      </div>
      <p data-testid="mcp-access-help" class="text-sm text-content-secondary">
        {{ selectedAccessHelp }}
      </p>
      <button
        data-testid="mcp-create"
        class="cfg-btn-primary inline-flex items-center gap-2"
        :disabled="createDisabled"
        @click="createToken"
      >
        <Spinner v-if="creating" size="sm" color="current" />{{
          creating ? 'Creating…' : 'Create token'
        }}
      </button>
    </section>
    <section class="cfg-card p-4 sm:p-6 space-y-3">
      <h3 class="font-semibold text-content-primary">Connect your agent</h3>
      <p class="text-sm text-content-secondary">
        Copy the secret-free prompt separately from the token. Your agent needs network access to
        the running URL and a Streamable HTTP MCP client.
      </p>
      <button
        data-testid="mcp-copy-prompt"
        class="cfg-btn-secondary"
        :disabled="!ready || creating"
        @click="copyPrompt"
      >
        <CopyLabel :copied="promptCopy.copied.value" label="Copy setup prompt" />
      </button>
      <p v-if="!ready" class="text-sm text-content-secondary">
        Not ready to connect. Saved settings alone do not start the MCP server.
      </p>
      <p v-if="copyError && !rawToken" class="alert-warning text-sm" role="status">
        {{ copyError }}
      </p>
      <details v-if="ready" class="text-sm text-content-secondary">
        <summary class="cursor-pointer">View or manually copy setup prompt</summary>
        <textarea
          :value="setupPrompt"
          aria-label="Secret-free setup prompt"
          readonly
          rows="9"
          class="cfg-input w-full mt-3"
        />
      </details>
    </section>
  </div>
</template>
