<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';
import MCPActivityHistory from '@/components/configuration/MCPActivityHistory.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

import CopyLabel from '@/components/ui/CopyLabel.vue';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import { isAuthenticated } from '@/utils/auth';
import type {
  MCPAgentToken,
  MCPConnectionSaveResponse,
  MCPRuntime,
  MCPSettingsResponse,
} from '@/generated/openapi';

// Only connection overrides are editable; YAML still owns enablement and policy.
type Settings = MCPSettingsResponse['data']['settings'] & {
  enabled: boolean;
  host: string;
  public_url: string;
  permissions: { monitoring: boolean };
};
type Runtime = MCPRuntime;
interface SettingsData {
  settings: Settings;
  runtime: Runtime;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isSettingsData(value: unknown): value is SettingsData {
  if (!isRecord(value) || !isRecord(value.settings) || !isRecord(value.runtime)) return false;
  const settings = value.settings;
  const runtime = value.runtime;
  return (
    typeof settings.enabled === 'boolean' &&
    typeof settings.host === 'string' &&
    !!settings.host.trim() &&
    typeof settings.public_url === 'string' &&
    isRecord(settings.permissions) &&
    typeof settings.permissions.monitoring === 'boolean' &&
    typeof runtime.state === 'string' &&
    ['disabled', 'starting', 'running', 'failed', 'stopping', 'stopped', 'unavailable'].includes(
      runtime.state,
    ) &&
    typeof runtime.reason === 'string' &&
    (runtime.effective_endpoint === null || typeof runtime.effective_endpoint === 'string') &&
    typeof runtime.restart_required === 'boolean'
  );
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
// The API limits names by Unicode code points; String.length counts UTF-16 code units.
const maxTokenNameLength = 128;
const codePointLength = (value: string) => Array.from(value).length;
function isTokenInfo(value: unknown): value is TokenInfo {
  if (!value || typeof value !== 'object') return false;
  const info = value as Record<string, unknown>;
  return (
    typeof info.id === 'string' &&
    !!info.id.trim() &&
    typeof info.name === 'string' &&
    !!info.name.trim() &&
    codePointLength(info.name) <= maxTokenNameLength &&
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
const sessionEndedMessage =
  'Your WebUI session ended, so the one-time token is not shown. Log in again, then refresh the token list and revoke the new token unless you already stored it.';
// The backend's definite rejections; anything else leaves the outcome unknown.
const definiteStatus = (rejections: number[]) => (status: number) =>
  (status >= 200 && status < 300) || rejections.includes(status);
const config = ref<Settings | null>(null);
const runtime = ref<Runtime | null>(null);
const loading = ref(false);
const error = ref('');
const isEditing = ref(false);
const isSaving = ref(false);
const saveNeedsRefresh = ref(false);
const connectionError = ref('');
const connectionMessage = ref('');
const connectionDraft = ref({ host: '0.0.0.0', public_url: '' });

function startEditing() {
  if (editDisabled.value || !config.value) return;
  connectionDraft.value = {
    host: config.value.host,
    public_url: config.value.public_url,
  };
  if (!saveNeedsRefresh.value) connectionError.value = '';
  connectionMessage.value = '';
  isEditing.value = true;
}

function cancelEditing() {
  if (isSaving.value) return;
  isEditing.value = false;
  if (!saveNeedsRefresh.value) connectionError.value = '';
  connectionMessage.value = '';
}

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
  if (!revokeTarget.value || revoking.value || isSaving.value) return;
  const id = revokeTarget.value.id;
  revoking.value = true;
  tokenError.value = '';
  tokenMessage.value = '';
  try {
    // Keep the rejection envelope so a refused request is not reported as unconfirmed.
    const response = await ApiService.post<{ revoked: boolean }>(
      '/mcp/revoke_token',
      { id },
      { validateStatus: definiteStatus([400, 403]) },
    );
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
// Counts owner-session endings so a response that straddles one is never revealed.
let sessionEndings = 0;
let sessionTimer: ReturnType<typeof setInterval> | undefined;

// A raw token belongs to the owner session that issued it. Hide it once that session is
// seen to end (logout in another tab, or expiry), even if a new session starts later.
function ownerSessionEnded(observedEnding = false): boolean {
  if (!observedEnding && isAuthenticated()) return false;
  sessionEndings += 1;
  if (rawToken.value) {
    dismissToken();
    tokenError.value = sessionEndedMessage;
  }
  return true;
}

function handleOwnerSessionStorage(event: StorageEvent) {
  // Storage events retain the transition even when another tab has already logged
  // in again. Looking only at current storage would revive the ended session.
  const ended = (event.key === null || event.key === 'pymc_jwt_token') && event.newValue === null;
  ownerSessionEnded(ended);
}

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
const editDisabled = computed(
  () =>
    loading.value ||
    !!error.value ||
    !config.value?.enabled ||
    creating.value ||
    revoking.value ||
    tokensLoading.value ||
    !!rawToken.value ||
    !!revokeTarget.value ||
    isSaving.value,
);
const saveDisabled = computed(
  () => !isEditing.value || editDisabled.value || saveNeedsRefresh.value,
);
let disposed = false;
const ready = computed(
  () =>
    !!config.value?.enabled &&
    config.value.permissions.monitoring === true &&
    runtime.value?.state === 'running' &&
    !!runtime.value.effective_endpoint &&
    !restartRequired.value &&
    !isSaving.value &&
    !saveNeedsRefresh.value &&
    !loading.value,
);
const statusBlocker = computed(() => {
  if (loading.value || error.value || !config.value || !runtime.value) return '';
  if (runtime.value.state === 'starting')
    return 'MCP is starting. Wait a moment, then refresh status.';
  if (runtime.value.state === 'failed')
    return 'MCP failed to start. Check the repeater logs, then refresh status.';
  if (restartRequired.value)
    return 'Restart required. Restart the repeater service to apply the saved MCP configuration, then refresh status.';
  if (!config.value.enabled || runtime.value.state !== 'running')
    return 'MCP is not running. Check the repeater service, then refresh status.';
  if (!config.value.permissions.monitoring)
    return 'MCP monitoring permission is disabled. Update permissions.monitoring in the MCP configuration, restart the repeater service, then refresh status.';
  if (!runtime.value.effective_endpoint)
    return 'Running MCP URL is unavailable. Check the MCP configuration and repeater logs, then refresh status.';
  return '';
});
const tokenFormDisabled = computed(
  () => !ready.value || creating.value || revoking.value || tokensLoading.value || !!rawToken.value,
);
const tokenNameTooLong = computed(
  () => codePointLength(tokenName.value.trim()) > maxTokenNameLength,
);
const createDisabled = computed(
  () =>
    tokenFormDisabled.value ||
    !isTokenAccess(tokenAccess.value) ||
    !tokenName.value.trim() ||
    tokenNameTooLong.value ||
    !Number.isInteger(expiresDays.value) ||
    expiresDays.value < 1 ||
    expiresDays.value > 365,
);
const setupPrompt = computed(() =>
  ready.value
    ? `Connect your MCP client to this existing openHop Repeater. The server is already running; configure only your client connection. During connection setup: Do not install, start, upgrade, restart, or reconfigure the server.

Streamable HTTP MCP endpoint: ${runtime.value!.effective_endpoint}

1. Identify your own agent harness/client and version. Consult its installed help or official documentation and use its native MCP configuration mechanism. Do not assume an operating system, configuration path, command, file format, or installation method. Inspect only relevant MCP entries; reuse or update an existing entry for this repeater rather than creating duplicate entries. Preserve unrelated settings and tool restrictions.

2. Before changing client entries or requesting credentials, confirm support for Streamable HTTP, custom Authorization headers, secure credential injection, and private LAN connectivity from the client's actual execution environment, not just the operator's browser. If any requirement is unsupported or the endpoint is unreachable, report the specific limitation and stop automatic setup. Do not automatically install bridges, proxies, tunnels, OAuth services, or alternative transports, expose public ingress, or change the server/network. Use the supplied endpoint as-is. If it uses plain HTTP, credentials and MCP data are unencrypted in transit; use only a trusted LAN.

3. Obtain the per-agent Bearer token from the operator through a secure credential-entry flow, an existing authorized credential store, or an environment variable. Prefer the harness's native secret management and supported secret references. Use an environment variable such as OPENHOP_MCP_TOKEN only if the harness can resolve it securely at runtime without saving its value. Populate Authorization: Bearer securely at runtime on MCP requests to this endpoint only; never put a literal token in the saved client entry. Never ask for a token in chat. Keep tokens out of chat, logs, URLs, command arguments or output, source files, shell history, and plaintext configuration. Do not dump secrets or credential-bearing diagnostics. Do not request or store the repeater admin password.

If secure credential handling is unsupported, stop automatic setup and explain the limitation. Provide the operator with secret-free manual configuration instructions for the endpoint, transport, and supported secure credential-entry/reference options, identifying any unmet prerequisite. If no secure option exists, state that setup is blocked rather than offering a plaintext workaround.

4. Use the client's native reload/reconnect mechanism if needed without restarting unrelated sessions or services; ask the operator first if a wider restart is required. Initialize an authenticated MCP session through that client. Use MCP-native discovery, following pagination when present, and inspect the server-advertised tool descriptions and input schemas, plus output schemas when advertised. Do not assume tool names, availability, or arguments.

5. Verify with one bounded, harmless read-only tool call chosen from those schemas, preferably status/health if offered, using small finite limits where supported. If no suitable read tool is advertised, report that limitation instead of inventing a tool or bypassing MCP. During initial verification do not change configuration, send radio traffic, restart the repeater, or invoke administrative APIs. Do not install background polling during setup. Normal bounded future monitoring is allowed when requested.

6. Use only tools permitted by this token's actual grant. Read-only credentials cannot write. After initial verification, make writes only when the operator explicitly requests them and the token grants openhop:write. Configuration and control actions may cause radio transmissions or restart the repeater; confirm disruptive actions with the operator. Token administration is owner WebUI only; never upgrade credentials or manage tokens through an agent.

7. For later operator-requested topology changes, use discovery to inspect saved radio/fabric configuration separately from loaded/running topology and retain the opaque current revision. Build bounded typed edits to add, remove or rename radios, or change the default radio, fabric routing or RF settings using the advertised schemas. Use the advertised non-mutating topology preview; it validates without persistence, hardware I/O, restarts or transmissions. Review validation results, exact targets, reference updates and restart requirements before applying. A topology apply requires the current expected revision: pass the inspected revision unchanged and persist for restart without silently changing live routing. Renames must update references. Stale or concurrent changes must fail without mutation; inspect and preview again instead of overwriting them.

Reuse stored TCP-radio credentials only through discovered supported server-side references, not HTTP Basic sensor passwords. Never retrieve or copy stored credential values or request them in chat.

If a required topology inspection or preview capability is missing, report the gap and request an explicitly authorized alternative; never silently fall back to shell, raw YAML or owner APIs. This is not a blanket ban on separately authorized recovery or simple mode controls advertised by older servers; do not require a topology preview for unrelated controls.

8. After any requested write, perform fresh readback and report saved, applied, restart-required and unknown separately. Do not automatically retry an uncertain write; inspect fresh state before requesting any further action. Restart scheduling is not completion. Only after an explicitly authorized restart, reconnect and perform fresh post-restart inspection of the same radio IDs, default radio, fabric routing and effective RF settings against the saved desired state. Use bounded per-radio diagnostics: cached transport state where supported and local physical-egress outcomes are not proof of remote delivery. If readiness, application or restart completion cannot be verified, report it as unverified; do not send radio traffic merely to verify setup.

9. Report separately what actually completed: configured, authenticated, tools discovered, and verified by a real read. Give only a concise result or sanitized error and any unmet requirement, never raw credential-bearing diagnostics. Do not claim a working connection from configuration or discovery alone.`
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
  if (!rawToken.value || ownerSessionEnded()) return;
  await tokenCopy.copy(rawToken.value);
  copyError.value = tokenCopy.copied.value
    ? ''
    : 'Copy was blocked. Select the token field and copy it manually.';
}

function dismissToken() {
  clearInterval(sessionTimer);
  sessionTimer = undefined;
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
  const endingsAtRequest = sessionEndings;
  creating.value = true;
  tokenError.value = '';
  try {
    // Keep the rejection envelope so a refused request is not reported as possibly issued.
    const response = await ApiService.post<{ token: string; token_info: TokenInfo }>(
      '/mcp/create_token',
      request,
      { validateStatus: definiteStatus([400, 403, 409]) },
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
    if (ownerSessionEnded() || sessionEndings !== endingsAtRequest) {
      tokenError.value = sessionEndedMessage;
      return;
    }
    createdTokenInfo.value = result.token_info;
    rawToken.value = result.token;
    // Expiry raises no storage event, so re-check while the token is on screen.
    sessionTimer = setInterval(ownerSessionEnded, 1000);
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
  window.removeEventListener('storage', handleOwnerSessionStorage);
  dialogReturnFocus = null;
  dismissToken();
});
async function loadData(): Promise<boolean> {
  if (loading.value) return false;
  loading.value = true;
  error.value = '';
  try {
    const response = await ApiService.get<MCPSettingsResponse['data']>('/mcp/settings');
    if (disposed) return false;
    if (response.success !== true || !isSettingsData(response.data)) {
      error.value = response.error || 'Could not load MCP settings.';
      runtime.value = null;
      return false;
    }
    config.value = response.data.settings;
    runtime.value = response.data.runtime;
    if (saveNeedsRefresh.value) {
      connectionError.value =
        'The previous save was not confirmed. Review the refreshed status before saving again.';
      saveNeedsRefresh.value = false;
    }
    return true;
  } catch {
    if (disposed) return false;
    runtime.value = null;
    error.value = 'Could not load MCP settings. Check the connection and refresh.';
    return false;
  } finally {
    loading.value = false;
  }
}

// The backend stores hostnames lowercased and IP literals in canonical form, so a readback
// is compared the same way rather than by exact spelling.
function canonicalHost(host: string): string {
  if (host.includes(':')) {
    try {
      return new URL(`http://[${host}]`).hostname;
    } catch {
      // Not an IPv6 literal; compare it as a hostname.
    }
  }
  return host.toLowerCase();
}

function markUncertainSave() {
  saveNeedsRefresh.value = true;
  connectionError.value =
    'The connection may have been saved, but could not be verified. Your draft is kept. Refresh status before saving again. This request was not retried.';
}

async function saveChanges(): Promise<boolean> {
  if (saveDisabled.value) return false;
  const request = {
    host: connectionDraft.value.host,
    public_url: connectionDraft.value.public_url,
  };
  isSaving.value = true;
  connectionError.value = '';
  connectionMessage.value = '';
  try {
    // Preserve the backend's safe rejection envelope instead of losing it in handleError.
    const response = await ApiService.post<MCPConnectionSaveResponse['data']>(
      '/mcp/settings',
      request,
      {
        validateStatus: (status) =>
          (status >= 200 && status < 300) || [400, 403, 409, 503].includes(status),
      },
    );
    if (disposed) return false;
    if (response.success === false && response.data?.saved !== true) {
      connectionError.value = response.error || 'Could not save the connection.';
      return false;
    }
    if (
      response.success !== true ||
      response.data?.saved !== true ||
      !isSettingsData(response.data) ||
      response.data.settings.enabled !== true ||
      canonicalHost(response.data.settings.host) !== canonicalHost(request.host) ||
      response.data.settings?.public_url !== request.public_url
    ) {
      markUncertainSave();
      return false;
    }
    const confirmed = await loadData();
    if (disposed) return false;
    if (
      !confirmed ||
      config.value?.enabled !== true ||
      canonicalHost(config.value.host) !== canonicalHost(request.host) ||
      config.value.public_url !== request.public_url
    ) {
      markUncertainSave();
      return false;
    }
    isEditing.value = false;
    connectionMessage.value = 'Connection saved.';
    return true;
  } catch {
    if (!disposed) {
      runtime.value = null;
      markUncertainSave();
    }
    return false;
  } finally {
    isSaving.value = false;
  }
}

// Do not abandon an in-flight save or strand a navigation behind its busy dialog.
onBeforeRouteLeave(() => (isSaving.value ? false : undefined));

const {
  showUnsavedModal,
  requestLeave: requestDraftLeave,
  handleDiscard,
  handleSave,
  handleCancel,
} = useUnsavedChanges(isEditing, isSaving, cancelEditing, saveChanges);

function requestLeave(callback: () => void, cancel?: () => void) {
  if (isSaving.value) cancel?.();
  else requestDraftLeave(callback, cancel);
}

defineExpose({ requestLeave, isEditing });

onMounted(() => {
  document.addEventListener('keydown', handleDialogKeydown, true);
  document.addEventListener('focusin', containDialogFocus, true);
  // Another tab logging out clears the shared session token and raises this event here.
  window.addEventListener('storage', handleOwnerSessionStorage);
  void loadData();
  void loadTokens();
});
</script>

<template>
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    label="MCP connection settings"
    @discard="handleDiscard"
    @save="handleSave"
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
          :disabled="loading || creating || revoking || isSaving"
          @click="loadData"
        >
          Refresh status
        </button>
      </div>
    </div>
    <p v-if="loading" class="flex items-center gap-2 text-sm text-content-secondary">
      <Spinner size="sm" />Loading MCP status…
    </p>
    <p v-if="error" class="alert-error text-sm" role="alert">{{ error }}</p>

    <div data-testid="mcp-runtime" class="cfg-card p-4 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold text-content-primary">
          Effective status: {{ loading ? 'loading' : (runtime?.state ?? 'unavailable') }}
        </h3>
        <button
          v-if="!isEditing"
          data-testid="mcp-edit"
          class="cfg-btn-primary"
          :disabled="editDisabled"
          @click="startEditing"
        >
          Edit
        </button>
        <div v-else class="flex flex-wrap gap-2">
          <button
            data-testid="mcp-discard"
            class="cfg-btn-secondary"
            :disabled="isSaving"
            @click="cancelEditing"
          >
            Cancel
          </button>
          <button
            data-testid="mcp-save"
            class="cfg-btn-primary inline-flex items-center gap-2"
            :disabled="saveDisabled"
            @click="saveChanges"
          >
            <Spinner v-if="isSaving" size="sm" color="current" />{{ isSaving ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
      <p v-if="statusBlocker" data-testid="mcp-blocker" class="alert-warning text-sm" role="status">
        {{ statusBlocker }}
      </p>
      <p
        v-if="!loading && !error && runtime?.state !== 'running' && runtime?.reason"
        class="text-sm text-content-secondary"
      >
        {{ runtime.reason }}
      </p>

      <p
        v-if="!loading && runtime?.state === 'running' && runtime.effective_endpoint"
        class="text-sm text-content-secondary break-words"
      >
        Running URL: {{ runtime.effective_endpoint }}
      </p>
      <div v-if="config" class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        <label v-if="isEditing" class="block text-sm text-content-primary">
          Bind address
          <input
            v-model="connectionDraft.host"
            data-testid="mcp-host"
            :disabled="isSaving"
            class="cfg-input"
          />
          <span class="text-xs text-content-secondary">Default: 0.0.0.0 (all interfaces).</span>
        </label>
        <p v-else data-testid="mcp-bind-address" class="text-sm text-content-secondary break-words">
          Bind address: {{ config.host }}
        </p>
        <label v-if="isEditing" class="block text-sm text-content-primary">
          Connection URL
          <input
            v-model="connectionDraft.public_url"
            data-testid="mcp-url"
            :disabled="isSaving"
            class="cfg-input"
            placeholder="Automatic"
          />
          <span class="text-xs text-content-secondary"
            >Leave blank for automatic LAN detection.</span
          >
        </label>
        <p
          v-else
          data-testid="mcp-connection-url"
          class="text-sm text-content-secondary break-words"
        >
          Connection URL:
          {{ config.public_url || 'Automatic' }}
          <span v-if="!config.public_url && !loading && !error && runtime?.effective_endpoint">
            · {{ runtime.effective_endpoint }}
          </span>
        </p>
      </div>
      <p v-if="isEditing" class="text-xs text-content-secondary">
        Connection changes require a repeater service restart; saving does not restart it.
      </p>
      <p
        v-if="isEditing && connectionDraft.public_url !== config?.public_url"
        data-testid="mcp-token-resource-warning"
        class="text-xs text-content-secondary"
      >
        After changing the connection URL, create replacement tokens for your agents.
      </p>
      <p v-if="connectionError" class="alert-error text-sm" role="alert">{{ connectionError }}</p>
      <p v-if="connectionMessage" class="alert-success text-sm" role="status">
        {{ connectionMessage }}
      </p>
    </div>

    <section class="cfg-card p-4 sm:p-6 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold text-content-primary">Agent tokens</h3>
        <button
          data-testid="mcp-refresh-tokens"
          ref="refreshTokensButton"
          class="cfg-btn-secondary"
          :disabled="tokensLoading || creating || revoking || isSaving"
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
      <p class="text-sm text-content-secondary">
        HTTP is unencrypted. Keep this endpoint on a trusted private LAN.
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
            maxlength="256"
            class="cfg-input"
            placeholder="e.g. Desk agent"
          /><span
            v-if="tokenNameTooLong"
            data-testid="mcp-token-name-limit"
            class="text-xs text-content-secondary"
            >Use at most 128 characters.</span
          ></label
        >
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
      <p data-testid="mcp-management-help" class="text-sm text-content-secondary">
        Discover available native tools to inspect saved configuration, running topology and
        per-radio diagnostics. Read/write agents can manage radios, the default radio and fabric
        routing only on your request and within their actual grant. Use a discovered read-only
        preview for topology changes before saving for restart; saved does not mean running.
      </p>
      <button
        data-testid="mcp-copy-prompt"
        class="cfg-btn-secondary"
        :disabled="!ready || creating"
        @click="copyPrompt"
      >
        <CopyLabel :copied="promptCopy.copied.value" label="Copy setup prompt" />
      </button>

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
    <MCPActivityHistory />
  </div>
</template>
