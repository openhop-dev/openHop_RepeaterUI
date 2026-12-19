<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { Activity } from '@lucide/vue';
import { useUiMessageRef, uiMessage, type ScreenMessage } from '@/composables/useScreenMessages';
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { useSystemStore } from '@/stores/system';
import ApiService from '@/utils/api';
import RestartModal from '@/components/modals/RestartModal.vue';
import BrokerEditModal from '@/components/modals/BrokerEditModal.vue';
import ObserverPollingSettings from './ObserverPollingSettings.vue';
import type { Api } from '@/generated/openapi';
import { canPollThrough, hasPollingSnapshot, validCoordinatorUrl } from '@/utils/observerPolling';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

const { t } = useI18n();

const systemStore = useSystemStore();
const mqttConfig = computed(() => systemStore.stats?.config?.mqtt_brokers || {});

// Broker templates are sourced from the repeater's bundled YAML presets
// (`repeater/presets/*.yaml`), exposed via `GET /api/broker_presets`. This
// keeps the network catalogue versioned with the repeater itself — adding a
// new network is a one-file PR on the repeater side and every fresh UI fetch
// picks it up without a frontend rebuild.
type BrokerPreset = Awaited<
  ReturnType<Api<unknown>['brokerPresets']['brokerPresetsList']>
>['data']['data'][number];
type BrokerTemplate = Omit<BrokerPreset, 'brokers'> & {
  brokers: Omit<CustomBroker, '_id'>[];
};
const BROKER_TEMPLATES = ref<BrokerTemplate[]>([]);
// Tri-state UI signal for the dropdown header so operators can tell the
// difference between "still loading", "no presets available", and "the
// repeater doesn't support this endpoint yet".
const templatesLoading = ref(false);
const templatesError = useUiMessageRef(t, '');
// Per-template expansion state for the per-broker chooser. A template with
// multiple brokers can be expanded by clicking its chevron; the default row
// click still adds every broker in the template at once.
const expandedTemplateId = ref<string | null>(null);

interface CustomBroker {
  _id: number;
  enabled: boolean;
  name: string;
  host: string;
  port: number;
  format: string;
  audience?: string;
  use_jwt_auth?: boolean;
  username?: string;
  password?: string;
  disallowedInput?: string[];
  transport: string;
  base_topic?: string;
  retain_status: boolean;
  neighbors: boolean;
  tls: { enabled?: boolean; insecure?: boolean };
  // Name as stored on the repeater, so a rename can keep the redacted password.
  previous_name?: string;
}

function cloneBroker(b: CustomBroker): CustomBroker {
  return { ...b, tls: { ...b.tls }, disallowedInput: [...(b.disallowedInput ?? [])] };
}

// ── Global edit state ─────────────────────────────────────────────────────
const isGlobalEditing = ref(false);
const isSaving = ref(false);
const errorMsg = useUiMessageRef(t, '');
const showRestartModal = ref(false);

interface Snapshot {
  iata: string;
  interval: number;
  owner: string;
  email: string;
  neighborsEnabled: boolean;
  neighborsInterval: number;
  brokers: CustomBroker[];
}
const globalSnapshot = ref<Snapshot | null>(null);

// Schedule summary for the neighbours topic, from the repeater's publisher.
// Absent (null/undefined) on repeaters that predate the feature.
interface NeighborsStatus {
  phase: 'disabled' | 'scheduled' | 'active' | 'due';
  secs_until_next: number | null;
  last_result: string | null;
  last_publish_at: number | null;
  interval_hours: number;
}

interface MqttStatus {
  handler_active: boolean;
  brokers: {
    enabled: boolean;
    name: string;
    host: string;
    status: { connected: boolean; reconnecting: boolean };
    format: string;
    neighbors?: boolean;
    polling?: boolean;
  }[];
  neighbors?: NeighborsStatus | null;
}

// ── Observer settings ─────────────────────────────────────────────────────
const polling = ref<InstanceType<typeof ObserverPollingSettings> | null>(null);
const iataCodeInput = ref('');
const statusIntervalInput = ref(300);
const ownerInput = ref('');
const emailInput = ref('');

// ── Neighbours publication ────────────────────────────────────────────────
// Master switch plus schedule for the `neighbors` topic. The repeater defaults
// `enabled` to true and treats the per-broker flags as the real control, so the
// same default is used here for a config block that has never been written.
const NEIGHBORS_MIN_INTERVAL_HOURS = 12;
const NEIGHBORS_MAX_INTERVAL_HOURS = 336;
const NEIGHBORS_DEFAULT_INTERVAL_HOURS = 24;
const neighborsEnabledInput = ref(true);
const neighborsIntervalInput = ref(NEIGHBORS_DEFAULT_INTERVAL_HOURS);

const neighborsIntervalError = computed(() => {
  const v = neighborsIntervalInput.value;
  if (!Number.isFinite(v) || !Number.isInteger(v)) return t('settings.LetsMeshSettings.intervalMustBeAWholeNumberOfHours');
  if (v < NEIGHBORS_MIN_INTERVAL_HOURS || v > NEIGHBORS_MAX_INTERVAL_HOURS) {
    return t('settings.LetsMeshSettings.intervalMustBeBetweenValueAndValueHours', { p0: NEIGHBORS_MIN_INTERVAL_HOURS, p1: NEIGHBORS_MAX_INTERVAL_HOURS });
  }
  return '';
});

// ── Broker state ──────────────────────────────────────────────────────────
const customBrokers = ref<CustomBroker[]>([]);
const editingBrokerId = ref<number | null>(null);
const brokerModal = ref<InstanceType<typeof BrokerEditModal> | null>(null);
const isNewBroker = ref(false);
const originalBrokerDraft = ref<CustomBroker | null>(null);
const brokerDraft = ref<CustomBroker>({
  _id: 0, enabled: true, name: '', host: '', port: 443, format: 'letsmesh',
  use_jwt_auth: false, transport: 'websockets', disallowedInput: [],
  retain_status: false, neighbors: false, tls: { enabled: true, insecure: false },
});
const showTemplateMenu = ref(false);
const templateMenu = ref<HTMLElement>();

async function toggleTemplateMenu() {
  showTemplateMenu.value = !showTemplateMenu.value;
  await nextTick();
  if (showTemplateMenu.value) templateMenu.value?.scrollIntoView?.({ block: 'nearest' });
}

// Server-side preset expansion may supply extra names. Never reintroduce a
// broker the user has removed, renamed or disabled in the open MQTT draft.
const pollingBrokers = computed(() => {
  const known = new Set<string>();
  const eligible = new Set<string>();
  for (const broker of customBrokers.value) {
    // Routing uses the name alone, so even two eligible matches are ambiguous.
    if (known.has(broker.name)) eligible.delete(broker.name);
    else if (canPollThrough(broker)) eligible.add(broker.name);
    known.add(broker.name);
  }
  for (const broker of globalSnapshot.value?.brokers ?? []) known.add(broker.name);
  for (const name of polling.value?.serverBrokers ?? []) {
    if (!known.has(name)) eligible.add(name);
  }
  return [...eligible];
});

// ── Live status ───────────────────────────────────────────────────────────
const status = ref<MqttStatus | null>(null);

// Broker Settings follows the saved selection or the current edit. Observer
// Status above stays tied to the running connection until changes apply.
const selectedPollingBroker = computed(() => {
  const settings = polling.value?.payload?.settings;
  if (!settings?.enabled) return;
  const name = settings.broker || status.value?.brokers?.find((row) => row.polling)?.name;
  return name && pollingBrokers.value.includes(name) ? name : undefined;
});

// Match the broker endpoint, not a display name or an inferred website URL.
function pollingPresetFor(host: string) {
  if (!host) return;
  const matches = BROKER_TEMPLATES.value.filter(
    (tpl) =>
      validCoordinatorUrl(tpl.polling_url) &&
      tpl.brokers.some((entry) => entry.host?.toLowerCase() === host.toLowerCase()),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

const pollingPresets = computed(() => {
  const draft = polling.value?.payload?.settings;
  if (!draft) return [];
  return pollingBrokers.value.flatMap((name) => {
    // A YAML preset can be expanded only on the server. Its host comes
    // from the running connection, never from the broker's display name.
    const configured = customBrokers.value.find((item) => item.name === name);
    const live = status.value?.brokers?.filter((item) => item.name === name) ?? [];
    if (live.length > 1) return [];
    const broker = configured ?? live[0];
    if (!broker?.host || !canPollThrough(broker)) return [];
    const host = broker.host.toLowerCase();
    if (live.length && live[0].host?.toLowerCase() !== host) return [];
    const preset = pollingPresetFor(host);
    return preset?.polling_url
      ? [{ broker: name, network: preset.name, url: preset.polling_url }]
      : [];
  });
});

// Previewing a suggestion is not consent. Only the button changes the draft.
const presetBroker = ref('');
const presetPanel = ref<HTMLElement>();
const currentRoute = computed(() => {
  const draft = polling.value?.payload?.settings;
  if (!draft?.enabled) return '';
  return (
    draft.broker ||
    selectedPollingBroker.value ||
    (draft.url ? t('settings.ObserverPolling.auto') : '')
  );
});
const suggestedPreset = computed(() => {
  const choice = pollingPresets.value.find((item) => item.broker === presetBroker.value);
  if (
    choice &&
    currentRoute.value === choice.broker &&
    polling.value?.payload?.settings.url === choice.url
  ) {
    return undefined;
  }
  return choice;
});
const switchFrom = computed(() => {
  const draft = polling.value?.payload?.settings;
  const choice = suggestedPreset.value;
  if (!choice || !draft) return '';
  if (
    draft.url ||
    draft.requests ||
    draft.gps ||
    (draft.broker && draft.broker !== choice.broker)
  ) {
    return (
      [draft.broker, draft.url].filter(Boolean).join(' · ') || t('settings.ObserverPolling.local')
    );
  }
  return '';
});

function applySuggestedPreset() {
  const choice = suggestedPreset.value;
  if (!polling.value || !choice || isSaving.value || polling.value.busy) return;
  polling.value.usePreset(choice.broker, choice.url, !!switchFrom.value);
  presetBroker.value = '';
}

function previewAddedPreset(names: string[]) {
  const choices = pollingPresets.value.filter((item) => names.includes(item.broker));
  if (!choices.length) return;
  // One newly added match gets a preview, never an automatic switch.
  presetBroker.value = choices.length === 1 ? choices[0].broker : '';
  nextTick(() => presetPanel.value?.scrollIntoView?.({ block: 'nearest' }));
}

watch(pollingPresets, (choices) => {
  if (!choices.some((item) => item.broker === presetBroker.value)) presetBroker.value = '';
});

const loadingStatus = ref(false);

async function fetchStatus() {
  if (loadingStatus.value) return;
  loadingStatus.value = true;
  try {
    const res = await ApiService.get('/mqtt_status');
    if (res.success) status.value = res.data as MqttStatus;
  } catch { /* silent */ } finally {
    loadingStatus.value = false;
  }
}

// Which brokers have opted in — drives the "no broker opted in" hint, since the
// master switch alone publishes nothing.
const neighborsBrokerNames = computed(() =>
  customBrokers.value.filter(b => b.enabled && b.neighbors).map(b => b.name || t('settings.LetsMeshSettings.unnamed')),
);

function formatDuration(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hours >= 1) return t('settings.LetsMeshSettings.valueHValueM', { p0: hours, p1: mins });
  if (mins >= 1) return t('settings.LetsMeshSettings.minutes', { count: mins });
  return `${secs}s`;
}

// Brokers the *running* daemon has opted in, which is not the same as the saved
// config until the service restarts. Used to tell the two causes of the
// `disabled` phase apart, and to flag brokers whose opt-in is already live.
const liveNeighborsBrokers = computed(
  () => status.value?.brokers?.filter(b => b.neighbors).length ?? 0,
);

const neighborsPhaseLabel = computed(() => {
  const n = status.value?.neighbors;
  if (!n) return '';
  switch (n.phase) {
    case 'active': return t('settings.LetsMeshSettings.publishingNow');
    case 'due': return t('settings.LetsMeshSettings.dueNextCycle');
    case 'scheduled':
      return n.secs_until_next === null
        ? t('settings.LetsMeshSettings.scheduled')
        : t('settings.LetsMeshSettings.nextInValue', { p0: formatDuration(n.secs_until_next) });
    default:
      // `disabled` covers both the master switch being off and no broker having
      // opted in. A live opt-in with the phase still disabled means the former.
      return liveNeighborsBrokers.value
        ? t('settings.LetsMeshSettings.disabledMasterSwitchOff')
        : t('settings.LetsMeshSettings.idleNoBrokerOptedIn');
  }
});

const neighborsLastPublish = computed(() => {
  const at = status.value?.neighbors?.last_publish_at;
  if (!at) return '';
  // Backend sends epoch seconds (time.time()); JS wants milliseconds.
  return new Date(at * 1000).toLocaleString();
});

// ── Manual cycle trigger ──────────────────────────────────────────────────
const isTriggering = ref(false);
const triggerMsg = useUiMessageRef(t, '');
const triggerError = useUiMessageRef(t, '');

// Why the button is unavailable, or '' when it can be pressed. The trigger acts
// on the *running* config, so an open edit is blocked rather than silently
// running the last-saved settings.
const triggerDisabledReason = computed(() => {
  const n = status.value?.neighbors;
  if (!status.value) return t('settings.LetsMeshSettings.statusUnavailableTheServiceMayNotBeRunning');
  if (n === undefined || n === null) return t('settings.LetsMeshSettings.thisRepeaterBuildDoesNotSupportManualTriggering');
  if (isGlobalEditing.value) return t('settings.LetsMeshSettings.saveOrCancelYourChangesFirst');
  if (n.phase === 'active') return t('settings.LetsMeshSettings.aCycleIsAlreadyRunning');
  if (n.phase === 'disabled') return t('settings.LetsMeshSettings.enablePublishingAndOptABrokerInFirst');
  return '';
});

async function triggerNeighborsCycle() {
  if (triggerDisabledReason.value || isTriggering.value) return;
  isTriggering.value = true;
  triggerMsg.value = '';
  triggerError.value = '';
  try {
    // A cycle runs for minutes; the repeater schedules it and returns at once,
    // so the default timeout is plenty.
    const res = await ApiService.post('/publish_neighbors', {});
    if (res.success) {
      triggerMsg.value = uiMessage('settings.LetsMeshSettings.cycleStartedDiscoveryAndScopeQueriesTakeA');
      await fetchStatus();
    } else {
      triggerError.value = res.error || uiMessage('settings.LetsMeshSettings.failedToStartTheCycle');
    }
  } catch (err: unknown) {
    const e = err as { response?: { data?: { error?: string } }; message?: string };
    triggerError.value = e?.response?.data?.error || e?.message || uiMessage('settings.LetsMeshSettings.requestFailed');
  } finally {
    isTriggering.value = false;
  }
}

// Once the poll shows the cycle running, the status row says so — drop the
// redundant banner instead of leaving it up until the next click.
watch(() => status.value?.neighbors?.phase, (phase) => {
  if (phase === 'active') triggerMsg.value = '';
});

// ── Sync form from store ──────────────────────────────────────────────────
let _nextId = 1;
function mkBroker(b: Partial<Omit<CustomBroker, '_id'>> = {}): CustomBroker {
  return {
    _id: _nextId++, enabled: b.enabled ?? true, name: b.name ?? '',
    host: b.host ?? '', port: b.port ?? 0, audience: b.audience ?? '',
    format: b.format ?? 'letsmesh', use_jwt_auth: b.use_jwt_auth ?? false,
    username: b.username ?? '', password: b.password ?? '',
    transport: b.transport ?? 'websockets',
    disallowedInput: Array.isArray(b.disallowedInput) ? [...b.disallowedInput] : [],
    retain_status: b.retain_status ?? false, base_topic: b.base_topic ?? '',
    neighbors: b.neighbors ?? false,
    tls: { enabled: b.tls?.enabled ?? false, insecure: b.tls?.insecure ?? false },
  };
}

function syncForm() {
  const c = mqttConfig.value;
  iataCodeInput.value = c.iata_code ?? '';
  statusIntervalInput.value = c.status_interval ?? 300;
  ownerInput.value = c.owner ?? '';
  emailInput.value = c.email ?? '';
  const n = c.neighbors ?? {};
  neighborsEnabledInput.value = n.enabled ?? true;
  neighborsIntervalInput.value = n.interval_hours ?? NEIGHBORS_DEFAULT_INTERVAL_HOURS;
  customBrokers.value = Array.isArray(c.brokers)
    ? (c.brokers as Record<string, unknown>[]).map(b => ({
        ...mkBroker(b as Partial<Omit<CustomBroker, '_id'>>),
        disallowedInput: Array.isArray(b.disallowed_packet_types) ? [...b.disallowed_packet_types] : [],
        previous_name: typeof b.name === 'string' ? b.name : undefined,
      }))
    : [];
}

watch(mqttConfig, () => {
  if (!isGlobalEditing.value) syncForm();
}, { immediate: true });

// ── API ───────────────────────────────────────────────────────────────────
function buildPayload() {
  return {
    iata_code: iataCodeInput.value,
    status_interval: statusIntervalInput.value,
    owner: ownerInput.value,
    email: emailInput.value,
    // Only the two fields this form owns. The repeater merges them onto the
    // stored block, so the tunables it does not surface (sweep budget, response
    // window, …) survive a save from here.
    neighbors: {
      enabled: neighborsEnabledInput.value,
      interval_hours: neighborsIntervalInput.value,
    },
    brokers: customBrokers.value.map(b => {
      const base = {
        name: b.name, enabled: b.enabled, transport: b.transport,
        host: b.host, port: b.port, use_jwt_auth: b.use_jwt_auth,
        format: b.format, disallowed_packet_types: b.disallowedInput,
        base_topic: b.base_topic, retain_status: b.retain_status,
        neighbors: b.neighbors,
        tls: { enabled: b.tls?.enabled ?? false, insecure: b.tls?.insecure ?? false },
        ...(b.previous_name ? { previous_name: b.previous_name } : {}),
      };
      return b.use_jwt_auth
        ? { ...base, audience: b.audience }
        : { ...base, username: b.username, password: b.password };
    }),
  };
}

type MqttSaveData = Awaited<
  ReturnType<Api<unknown>['updateMqttConfig']['updateMqttConfigCreate']>
>['data']['data'];

function captureSnapshot(): Snapshot {
  return {
    iata: iataCodeInput.value,
    interval: statusIntervalInput.value,
    owner: ownerInput.value,
    email: emailInput.value,
    neighborsEnabled: neighborsEnabledInput.value,
    neighborsInterval: neighborsIntervalInput.value,
    brokers: customBrokers.value.map(cloneBroker),
  };
}

const mqttChanged = computed(
  () => JSON.stringify(captureSnapshot()) !== JSON.stringify(globalSnapshot.value),
);
const pollingUpdate = computed(() => {
  const panel = polling.value;
  if (panel?.changed || (mqttChanged.value && panel?.payload?.settings.enabled)) {
    return panel.payload;
  }
  return undefined;
});
const pollingInvalid = computed(() => !!pollingUpdate.value && !!polling.value?.validation);

async function callSaveApi(): Promise<{
  success: boolean;
  error?: ScreenMessage;
  restart?: boolean;
}> {
  const update = pollingUpdate.value;
  const pollingOnly = !mqttChanged.value;
  if (pollingOnly && !update) return { success: true, restart: false };
  if (pollingInvalid.value) return { success: false, error: polling.value?.validation };
  if (!pollingOnly && neighborsIntervalError.value) {
    return { success: false, error: neighborsIntervalError.value };
  }
  try {
    const payload = {
      ...(!pollingOnly && buildPayload()),
      ...(update && { polling: update }),
    };
    const res = await ApiService.post<MqttSaveData>('/update_mqtt_config', payload);
    if (!res.success) {
      return {
        success: false,
        error: res.error || uiMessage('settings.LetsMeshSettings.saveFailed'),
      };
    }
    if (update) {
      const data = res.data;
      if (
        data?.persisted !== true ||
        typeof data.restart_required !== 'boolean' ||
        !hasPollingSnapshot(data.polling)
      ) {
        return { success: false, error: uiMessage('settings.ObserverPolling.unconfirmed') };
      }
      polling.value?.applySnapshot(data.polling, true);
    }
    if (!pollingOnly) {
      await systemStore.fetchStats();
      await fetchStatus();
    }
    return { success: true, restart: res.data?.restart_required ?? true };
  } catch (err: unknown) {
    const e = err as { response?: { data?: { error?: string } }; message?: string };
    return { success: false, error: e?.response?.data?.error || e?.message || uiMessage('settings.LetsMeshSettings.requestFailed') };
  }
}

// ── Global edit/save/cancel ───────────────────────────────────────────────
function startGlobalEditing() {
  presetBroker.value = '';
  syncForm();
  globalSnapshot.value = captureSnapshot();
  isGlobalEditing.value = true;
  showTemplateMenu.value = false;
  errorMsg.value = '';
}

function cancelGlobalEditing() {
  if (globalSnapshot.value) {
    iataCodeInput.value = globalSnapshot.value.iata;
    statusIntervalInput.value = globalSnapshot.value.interval;
    ownerInput.value = globalSnapshot.value.owner;
    emailInput.value = globalSnapshot.value.email;
    neighborsEnabledInput.value = globalSnapshot.value.neighborsEnabled;
    neighborsIntervalInput.value = globalSnapshot.value.neighborsInterval;
    customBrokers.value = globalSnapshot.value.brokers.map(cloneBroker);
  }
  editingBrokerId.value = null;
  isNewBroker.value = false;
  originalBrokerDraft.value = null;
  polling.value?.discard();
  isGlobalEditing.value = false;
  globalSnapshot.value = null;
  errorMsg.value = '';
}

async function saveGlobalSettings(): Promise<boolean> {
  if (isSaving.value || !isGlobalEditing.value || polling.value?.busy) return false;
  const brokerOpen = editingBrokerId.value !== null;
  if (brokerOpen && !brokerModal.value?.handleDone()) {
    errorMsg.value = uiMessage('settings.LetsMeshSettings.pleaseCompleteOrCancelTheOpenBrokerEdit');
    return false;
  }
  isSaving.value = true;
  // The modal can rename a broker. Let the selector take the new choices before validation.
  if (brokerOpen) await nextTick();
  errorMsg.value = '';
  const result = await callSaveApi();
  isSaving.value = false;
  if (!result.success) {
    errorMsg.value = result.error ?? uiMessage('settings.LetsMeshSettings.saveFailed');
    return false;
  }
  isGlobalEditing.value = false;
  globalSnapshot.value = null;
  showRestartModal.value = !!result.restart;
  return true;
}

// ── Broker management (local only, no API) ────────────────────────────────
function addBroker() {
  if (editingBrokerId.value !== null) cancelBrokerEdit();
  const b = mkBroker();
  customBrokers.value.push(b);
  originalBrokerDraft.value = null;
  isNewBroker.value = true;
  brokerDraft.value = cloneBroker(b);
  editingBrokerId.value = b._id;
}

function openBrokerEdit(broker: CustomBroker) {
  if (editingBrokerId.value !== null && editingBrokerId.value !== broker._id) cancelBrokerEdit();
  originalBrokerDraft.value = cloneBroker(broker);
  isNewBroker.value = false;
  brokerDraft.value = cloneBroker(broker);
  editingBrokerId.value = broker._id;
}

function cancelBrokerEdit() {
  if (isNewBroker.value && editingBrokerId.value !== null) {
    customBrokers.value = customBrokers.value.filter(b => b._id !== editingBrokerId.value);
  } else if (originalBrokerDraft.value) {
    const idx = customBrokers.value.findIndex(b => b._id === originalBrokerDraft.value!._id);
    if (idx !== -1) customBrokers.value.splice(idx, 1, cloneBroker(originalBrokerDraft.value));
  }
  editingBrokerId.value = null;
  isNewBroker.value = false;
  originalBrokerDraft.value = null;
}

function commitBrokerDraft() {
  const d = brokerDraft.value;
  const idx = customBrokers.value.findIndex(b => b._id === d._id);
  if (idx !== -1) customBrokers.value.splice(idx, 1, cloneBroker(d));
  editingBrokerId.value = null;
  isNewBroker.value = false;
  originalBrokerDraft.value = null;
}

function handleModalDone(data: CustomBroker, selected?: boolean) {
  const original = originalBrokerDraft.value;
  const replaced = original && original.host.toLowerCase() !== data.host.toLowerCase();
  polling.value?.updateBroker(
    original?.name,
    canPollThrough(data) ? data.name : undefined,
    selected,
    replaced ? pollingPresetFor(original.host)?.polling_url : undefined,
  );
  brokerDraft.value = data;
  commitBrokerDraft();
}

function removeBrokerLocal(id: number) {
  polling.value?.updateBroker(customBrokers.value.find((broker) => broker._id === id)?.name);
  customBrokers.value = customBrokers.value.filter(b => b._id !== id);
  if (editingBrokerId.value === id) {
    editingBrokerId.value = null;
    isNewBroker.value = false;
    originalBrokerDraft.value = null;
  }
}

function addFromTemplate(tpl: BrokerTemplate) {
  showTemplateMenu.value = false;
  expandedTemplateId.value = null;
  if (editingBrokerId.value !== null) cancelBrokerEdit();
  tpl.brokers.forEach(b => customBrokers.value.push(mkBroker(b)));
  previewAddedPreset(tpl.brokers.map((b) => b.name));
}

// Add just one broker from a template - used by the per-broker chooser when
// an operator wants e.g. only the primary Waev broker, not both A and B.
function addOneFromTemplate(broker: Omit<CustomBroker, '_id'>) {
  showTemplateMenu.value = false;
  expandedTemplateId.value = null;
  if (editingBrokerId.value !== null) cancelBrokerEdit();
  customBrokers.value.push(mkBroker(broker));
  previewAddedPreset([broker.name]);
}

function toggleTemplateExpansion(id: string) {
  expandedTemplateId.value = expandedTemplateId.value === id ? null : id;
}

// Fetch bundled presets from the repeater. Designed to fail soft so an older
// repeater (no /api/broker_presets endpoint) still renders a working form;
// operators can fall back to the manual "Add" button.
async function fetchBrokerPresets() {
  templatesLoading.value = true;
  templatesError.value = '';
  try {
    const res = await ApiService.get<BrokerTemplate[]>('/broker_presets');
    if (res.success && Array.isArray(res.data)) {
      BROKER_TEMPLATES.value = res.data;
    } else {
      BROKER_TEMPLATES.value = [];
      templatesError.value = res.error || uiMessage('settings.LetsMeshSettings.failedToLoadBrokerPresets');
    }
  } catch (err: unknown) {
    BROKER_TEMPLATES.value = [];
    const e = err as { response?: { status?: number } };
    // 404 on older repeaters: keep the dropdown quiet rather than alarming.
    // Surface real network/server errors so operators have something to act on.
    if (e?.response?.status === 404) {
      templatesError.value = '';
    } else {
      templatesError.value = uiMessage('settings.LetsMeshSettings.couldNotReachRepeaterForBrokerPresets');
    }
  } finally {
    templatesLoading.value = false;
  }
}

// ── Navigation guard ──────────────────────────────────────────────────────
// A second route request must not replace a pending save's continuation.
onBeforeRouteLeave(() => (isSaving.value ? false : undefined));
const {
  showUnsavedModal,
  requestLeave: requestDraftLeave,
  handleDiscard,
  handleSave,
  handleCancel,
} = useUnsavedChanges(isGlobalEditing, isSaving, cancelGlobalEditing, saveGlobalSettings);

function requestLeave(proceed: () => void, cancel?: () => void) {
  if (isSaving.value) cancel?.();
  else requestDraftLeave(proceed, cancel);
}

async function saveBeforeLeaving() {
  if (isSaving.value) return;
  await handleSave();
  // A rejected save needs attention in the editor, not behind the modal.
  if (showUnsavedModal.value) handleCancel();
}

defineExpose({ requestLeave, isEditing: isGlobalEditing });

let _statusTimer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  fetchStatus();
  fetchBrokerPresets();
  _statusTimer = setInterval(fetchStatus, 5000);
});

onUnmounted(() => {
  if (_statusTimer) clearInterval(_statusTimer);
});
</script>

<template>
  <!-- ── Restart Required Modal ──────────────────────────────────────────── -->
  <RestartModal
    v-model="showRestartModal"
    :message="t('settings.LetsMeshSettings.restartMessage')"
  />

  <!-- ── Broker Edit Modal ──────────────────────────────────────────────── -->
  <BrokerEditModal
    ref="brokerModal"
    :show="editingBrokerId !== null"
    :broker="editingBrokerId !== null ? brokerDraft : null"
    :is-new="isNewBroker"
    :polling-broker="polling?.pollingBroker"
    @done="handleModalDone"
    @cancel="cancelBrokerEdit"
  />

  <!-- ── Unsaved Changes Modal ──────────────────────────────────────────── -->
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.LetsMeshSettings.brokerSettings')"
    @discard="handleDiscard"
    @save="saveBeforeLeaving"
    @cancel="handleCancel"
  />

  <!-- ── Main Content ───────────────────────────────────────────────────── -->
  <div class="min-w-0 max-w-full cfg-panel">
    <!-- Page heading -->
    <div class="cfg-page-heading">
      <div class="min-w-0 cfg-heading-copy">
        <h2 class="cfg-section-title">
          {{ t('settings.LetsMeshSettings.observerConfiguration') }}
        </h2>
        <p class="cfg-section-description">
          {{ t('settings.LetsMeshSettings.configureLetsmeshObserverSettingsMqttBrokersAndConnection') }}
        </p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 cfg-heading-actions">
        <template v-if="!isGlobalEditing">
          <button
            @click="startGlobalEditing"
            class="min-h-11 min-w-11 max-w-full btn-primary"
          >
            {{ t('settings.LetsMeshSettings.editSettings') }}
          </button>
        </template>
        <template v-else>
          <button
            @click="cancelGlobalEditing"
            :disabled="isSaving"
            class="min-h-11 min-w-11 max-w-full px-3 sm:cfg-btn-secondary"
          >
            {{ t('settings.LetsMeshSettings.cancel') }}
          </button>
          <button
            @click="saveGlobalSettings"
            :disabled="isSaving || !!polling?.busy || pollingInvalid"
            class="min-h-11 min-w-11 max-w-full btn-primary"
          >
            {{ isSaving ? t('settings.LetsMeshSettings.saving') : t('settings.LetsMeshSettings.saveSettings') }}
          </button>
        </template>
      </div>
    </div>

    <!-- Global error message -->
    <div v-if="errorMsg" class="notice-error" role="alert">
      {{ errorMsg }}
    </div>

    <!-- ── Observer Status ────────────────────────────────────────────── -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="mb-4">
        <h3 class="mb-1 cfg-block-title">{{ t('settings.LetsMeshSettings.observerStatus') }}</h3>
        <p class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.LetsMeshSettings.liveLetsmeshBrokerConnectionState') }}</p>
      </div>

      <div v-if="!status" class="text-sm text-content-secondary dark:text-content-muted">
        {{ t('settings.LetsMeshSettings.statusUnavailableServiceMayNotBeRunning') }}
      </div>
      <div v-else class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm text-content-secondary dark:text-content-muted w-36">{{ t('settings.LetsMeshSettings.handler') }}</span>
          <span :class="['inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium', status.handler_active ? 'bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium text-accent-green' : 'bg-background-mute dark:bg-background-mute/opacity-heavy text-content-muted']">
            <span class="w-1.5 h-1.5 rounded-full" :class="status.handler_active ? 'bg-accent-green/opacity-light' : 'bg-background-mute'"></span>
            {{ status.handler_active ? t('settings.LetsMeshSettings.active') : t('settings.LetsMeshSettings.inactive') }}
          </span>
        </div>
        <div v-if="status.brokers.length" class="space-y-2">
          <div
            v-for="broker in status.brokers"
            :key="`${broker.name}:${broker.host}`"
            :data-broker="broker.name"
            class="flex flex-wrap items-center gap-2"
          >
            <span class="text-sm text-content-secondary dark:text-content-muted w-36 truncate" :title="broker.name">{{ broker.name }}</span>
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <span
                :class="[
                  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium',
                  broker.status.connected
                    ? 'bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium text-accent-green'
                    : broker.status.reconnecting
                      ? 'bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-medium text-accent-amber'
                      : 'bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium text-accent-red',
                ]"
              >
                <span
                  class="w-1.5 h-1.5 rounded-full"
                  :class="
                    broker.status.connected
                      ? 'bg-accent-green/opacity-light'
                      : broker.status.reconnecting
                        ? 'bg-accent-amber/opacity-light'
                        : 'bg-accent-red/opacity-light'
                  "
                ></span>
                {{
                  broker.status.connected
                    ? t('settings.LetsMeshSettings.connected')
                    : broker.status.reconnecting
                      ? t('settings.LetsMeshSettings.reconnecting')
                      : t('settings.LetsMeshSettings.disconnected')
                }}
              </span>
              <!-- Live opt-in, i.e. what the running service loaded. Differs from
                   the broker list below until the service restarts. -->
              <span
                v-if="broker.neighbors"
                :title="t('settings.LetsMeshSettings.thisConnectionIsPublishingTheNeighboursTable')"
                class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-primary/opacity-light text-primary"
              >
                {{ t('settings.LetsMeshSettings.nbrs') }}
              </span>
              <span
                v-if="broker.polling === true && broker.status.connected"
                data-testid="broker-polling-badge"
                class="pill-cyan gap-1 rounded-full text-xs"
                :title="t('settings.LetsMeshSettings.pollingConnection')"
              >
                <Activity class="size-3" aria-hidden="true" />
                <span aria-hidden="true">{{ t('settings.LetsMeshSettings.poll') }}</span>
                <span class="sr-only">{{ t('settings.LetsMeshSettings.pollingConnection') }}</span>
              </span>
            </div>
          </div>
        </div>
        <div v-else class="text-sm text-content-muted/opacity-heavy italic">{{ t('settings.LetsMeshSettings.noBrokerConnectionsConfigured') }}</div>

        <!-- Neighbours schedule. Absent on repeaters that predate the feature,
             so the row is omitted rather than shown as unknown. -->
        <div v-if="status.neighbors" class="flex items-start gap-2 pt-1">
          <span class="text-sm text-content-secondary dark:text-content-muted w-36 flex-shrink-0">{{ t('settings.LetsMeshSettings.neighbours') }}</span>
          <div class="min-w-0">
            <span :class="['inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium', status.neighbors.phase === 'disabled' ? 'bg-background-mute dark:bg-background-mute/opacity-heavy text-content-muted' : status.neighbors.phase === 'active' ? 'bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-medium text-accent-amber' : 'bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium text-accent-green']">
              <span class="w-1.5 h-1.5 rounded-full" :class="status.neighbors.phase === 'disabled' ? 'bg-background-mute' : status.neighbors.phase === 'active' ? 'bg-accent-amber/opacity-light' : 'bg-accent-green/opacity-light'"></span>
              {{ neighborsPhaseLabel }}
            </span>
            <p v-if="status.neighbors.last_result" class="text-xs text-content-secondary dark:text-content-muted mt-1">
              {{ t('settings.LetsMeshSettings.lastCycle') }} {{ status.neighbors.last_result }}<span v-if="neighborsLastPublish"> · {{ neighborsLastPublish }}</span>
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Observer Setup ────────────────────────────────────────────── -->
    <div class="cfg-card p-6">
      <div class="mb-4">
        <h3 class="mb-1 cfg-block-title">{{ t('settings.LetsMeshSettings.observerSetup') }}</h3>
        <p class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.LetsMeshSettings.iataCodeStatusIntervalAndOwnerDetails') }}</p>
      </div>

      <div>
        <!-- View mode -->
        <div v-if="!isGlobalEditing" class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
          <div class="flex flex-col py-1 border-b border-stroke-subtle dark:border-stroke/opacity-light">
            <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.iataCode') }}</span>
            <span class="text-content-primary font-mono text-sm mt-0.5">{{ mqttConfig.iata_code || '—' }}</span>
          </div>
          <div class="flex flex-col py-1 border-b border-stroke-subtle dark:border-stroke/opacity-light">
            <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.statusInterval') }}</span>
            <span class="text-content-primary text-sm mt-0.5">{{ mqttConfig.status_interval ?? 300 }}s</span>
          </div>
          <div class="flex flex-col py-1">
            <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.owner') }}</span>
            <span class="text-content-primary text-sm mt-0.5">{{ mqttConfig.owner || '—' }}</span>
          </div>
          <div class="flex flex-col py-1">
            <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.email') }}</span>
            <span class="text-content-primary text-sm mt-0.5">{{ mqttConfig.email || '—' }}</span>
          </div>
        </div>

        <!-- Edit mode -->
        <div v-if="isGlobalEditing" class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs sm:text-sm text-content-secondary dark:text-content-muted mb-1">
                {{ t('settings.LetsMeshSettings.iataCode') }} <span class="text-content-muted/opacity-heavy text-xs">{{ t('settings.LetsMeshSettings.eGSfoLhr') }}</span>
              </label>
              <input v-model="iataCodeInput" type="text" maxlength="10" placeholder="TEST"
                class="cfg-input min-h-11 font-mono" />
            </div>
            <div>
              <label class="block text-xs sm:text-sm text-content-secondary dark:text-content-muted mb-1">
                {{ t('settings.LetsMeshSettings.statusInterval') }} <span class="text-content-muted/opacity-heavy text-xs">{{ t('settings.LetsMeshSettings.secondsMin60') }}</span>
              </label>
              <input v-model.number="statusIntervalInput" type="number" min="60" max="3600"
                class="cfg-input min-h-11 font-mono" />
            </div>
            <div>
              <label class="block text-xs sm:text-sm text-content-secondary dark:text-content-muted mb-1">{{ t('settings.LetsMeshSettings.ownerCompanionPubkey') }}</label>
              <input v-model="ownerInput" type="text" :placeholder="t('settings.LetsMeshSettings.optional')"
                class="cfg-input min-h-11" />
            </div>
            <div>
              <label class="block text-xs sm:text-sm text-content-secondary dark:text-content-muted mb-1">{{ t('settings.LetsMeshSettings.email') }}</label>
              <input v-model="emailInput" type="email" :placeholder="t('settings.LetsMeshSettings.optional')"
                class="cfg-input min-h-11" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Broker Settings ────────────────────────────────────────────── -->
    <div class="cfg-card p-6">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="mb-1 cfg-block-title">{{ t('settings.LetsMeshSettings.brokerSettings2') }}</h3>
          <p class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.LetsMeshSettings.mqttBrokersForObserverPublishing') }}</p>
        </div>
        <div v-if="isGlobalEditing" class="flex flex-wrap max-w-full items-center gap-2 flex-shrink-0 ml-4">
          <!-- From Template dropdown -->
          <div class="relative">
            <button
              @click="toggleTemplateMenu"
              class="min-h-11 min-w-11 max-w-full inline-flex items-center gap-1.5 px-3 sm:cfg-btn-secondary"
            >
              {{ t('settings.LetsMeshSettings.fromTemplate') }}
              <svg class="w-3 h-3 transition-transform" :class="showTemplateMenu ? 'rotate-180' : ''" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            <Transition name="dropdown">
              <div
                v-if="showTemplateMenu"
                ref="templateMenu"
                class="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 z-20 w-72 max-w-[calc(100vw-5rem)] max-h-[60dvh] overflow-y-auto rounded-lg shadow-lg border border-stroke-subtle dark:border-stroke/opacity-medium bg-white dark:bg-[var(--color-surface)] overflow-hidden"
              >
                <div class="px-3 py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light">
                  <p class="text-xs font-medium text-content-secondary dark:text-content-muted uppercase tracking-wide">{{ t('settings.LetsMeshSettings.knownNetworks') }}</p>
                </div>
                <!-- Loading / empty / error states.  We keep all three in the
                     same dropdown surface so the affordance never disappears
                     unexpectedly when a request is in flight. -->
                <div v-if="templatesLoading" class="px-3 py-3 text-xs text-content-secondary dark:text-content-muted italic">
                  {{ t('settings.LetsMeshSettings.loadingPresets') }}
                </div>
                <div v-else-if="templatesError" class="px-3 py-3 text-xs text-accent-red">
                  {{ templatesError }}
                </div>
                <div v-else-if="!BROKER_TEMPLATES.length" class="px-3 py-3 text-xs text-content-secondary dark:text-content-muted italic">
                  {{ t('settings.LetsMeshSettings.noBundledPresetsUseAddToConfigureManually') }}
                </div>
                <div v-else class="py-1">
                  <div v-for="tpl in BROKER_TEMPLATES" :key="tpl.id" class="border-b border-stroke-subtle dark:border-stroke/opacity-light last:border-b-0">
                    <!-- Template row.  Click anywhere on the row (outside the
                         chevron / website link) adds every broker in the
                         template, preserving the pre-existing default. -->
                    <div
                      class="flex items-center gap-2 px-3 py-2.5 hover:bg-background-mute dark:hover:bg-background/30 cursor-pointer group"
                      @click="addFromTemplate(tpl)"
                    >
                      <div class="min-w-0 flex-1">
                        <p class="text-sm font-medium text-content-primary group-hover:text-primary transition-colors">{{ tpl.name }}</p>
                        <p class="text-xs text-content-secondary dark:text-content-muted">
                          {{ tpl.brokers.length }} {{ t('settings.LetsMeshSettings.broker')
                          }}{{ tpl.brokers.length !== 1 ? 's' : '' }}
                          <span v-if="polling?.payload && validCoordinatorUrl(tpl.polling_url)"
                            >· {{ t('settings.ObserverPolling.available') }}</span
                          >
                        </p>
                      </div>
                      <!-- Chevron expands the per-broker chooser. Only
                           rendered for multi-broker templates because the
                           single-broker case has nothing to disambiguate. -->
                      <button
                        v-if="tpl.brokers.length > 1"
                        @click.stop="toggleTemplateExpansion(tpl.id)"
                        :title="expandedTemplateId === tpl.id ? t('settings.LetsMeshSettings.hideIndividualBrokers') : t('settings.LetsMeshSettings.pickIndividualBrokers')"
                        class="flex-shrink-0 p-1 rounded hover:bg-primary/opacity-light text-content-secondary dark:text-content-muted hover:text-primary transition-colors ui-icon-button"
                      >
                        <svg class="w-3.5 h-3.5 transition-transform" :class="expandedTemplateId === tpl.id ? 'rotate-180' : ''" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                      <a v-if="tpl.website" :href="tpl.website" target="_blank" rel="noopener noreferrer" :title="t('settings.LetsMeshSettings.visitWebsite')"
                        class="flex-shrink-0 p-1 rounded hover:bg-primary/opacity-light text-content-secondary dark:text-content-muted hover:text-primary transition-colors"
                        @click.stop>
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                        </svg>
                      </a>
                    </div>
                    <!-- Per-broker chooser.  Each entry's "+" button adds just
                         that broker, so an operator can opt out of one half of
                         a dual-broker preset without ejecting from the
                         template flow. -->
                    <div
                      v-if="expandedTemplateId === tpl.id && tpl.brokers.length > 1"
                      class="bg-background-mute/opacity-heavy dark:bg-background/20 border-t border-stroke-subtle dark:border-stroke/opacity-light"
                    >
                      <div
                        v-for="(broker, idx) in tpl.brokers"
                        :key="`${tpl.id}-${idx}`"
                        class="flex items-center gap-2 pl-6 pr-3 py-2 hover:bg-background-mute dark:hover:bg-background/30 cursor-pointer"
                        @click="addOneFromTemplate(broker)"
                      >
                        <div class="min-w-0 flex-1">
                          <p class="text-xs font-medium text-content-primary truncate">{{ broker.name }}</p>
                          <p class="text-[11px] font-mono text-content-secondary dark:text-content-muted truncate">{{ broker.host }}:{{ broker.port }}</p>
                        </div>
                        <span class="flex-shrink-0 inline-flex items-center justify-center w-5 h-5 rounded bg-primary/opacity-light text-primary text-xs font-bold" :title="t('settings.LetsMeshSettings.addOnlyThisBroker')">+</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Transition>
            <div v-if="showTemplateMenu" class="fixed inset-0 z-10" @click="showTemplateMenu = false" />
          </div>
          <button
            @click="addBroker"
            class="min-h-11 min-w-11 max-w-full btn-primary inline-flex items-center gap-1.5"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
            </svg>
            {{ t('settings.LetsMeshSettings.add') }}
          </button>
        </div>
      </div>

      <!-- Empty state -->
      <div
        v-if="!customBrokers.length"
        class="flex flex-col items-center justify-center py-8 rounded-lg border-2 border-dashed border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted"
      >
        <svg class="w-7 h-7 mb-2 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M5 12h14M5 12l4-4m-4 4l4 4" />
        </svg>
        <p class="text-sm">{{ t('settings.LetsMeshSettings.noBrokersConfigured') }}</p>
        <p v-if="isGlobalEditing" class="text-xs mt-0.5 opacity-70">{{ t('settings.LetsMeshSettings.useAddOrFromTemplateAbove') }}</p>
      </div>

      <!-- Broker list -->
      <div v-else class="space-y-2">
        <div
          v-for="broker in customBrokers"
          :key="broker._id"
          :data-settings-broker="broker.name"
          class="cfg-card overflow-hidden"
        >
          <!-- Summary row — always visible, Edit button changes to Done when expanded -->
          <div class="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3">
            <div class="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
              <span :class="['inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium', broker.enabled ? 'bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium text-accent-green' : 'bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium text-accent-red']">
                <span class="w-1.5 h-1.5 rounded-full" :class="broker.enabled ? 'bg-accent-green/opacity-light' : 'bg-accent-red/opacity-light'"></span>
                {{ broker.enabled ? t('settings.LetsMeshSettings.enabled') : t('settings.LetsMeshSettings.disabled') }}
              </span>
              <span class="text-sm font-medium text-content-primary">{{ broker.name || '(unnamed)' }}</span>
              <span class="text-xs font-mono text-content-secondary dark:text-content-muted">{{ broker.host || '—' }}:{{ broker.port }}</span>
              <span
                v-if="broker.neighbors"
                :title="t('settings.LetsMeshSettings.publishesTheNeighboursTableToThisBroker')"
                class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-primary/opacity-light text-primary"
              >
                {{ t('settings.LetsMeshSettings.neighbours') }}
              </span>
              <span
                v-if="selectedPollingBroker === broker.name"
                data-testid="broker-settings-polling"
                class="pill-cyan gap-1 rounded-full text-xs"
                :title="t('settings.ObserverPolling.selectionHelp')"
              >
                <Activity class="size-3" aria-hidden="true" />
                {{ t('settings.ObserverPolling.selected') }}
              </span>
              <template v-else-if="pollingPresets.some((item) => item.broker === broker.name)">
                <button
                  v-if="isGlobalEditing"
                  type="button"
                  class="pill-neutral gap-1 rounded-full text-xs underline"
                  :disabled="isSaving || !!polling?.busy"
                  @click="previewAddedPreset([broker.name])"
                >
                  <Activity class="size-3" aria-hidden="true" />
                  {{ t('settings.ObserverPolling.available') }}
                </button>
                <span v-else class="pill-neutral gap-1 rounded-full text-xs">
                  <Activity class="size-3" aria-hidden="true" />
                  {{ t('settings.ObserverPolling.available') }}
                </span>
              </template>
            </div>
            <div v-if="isGlobalEditing" class="flex items-center gap-1.5 flex-shrink-0">
              <button
                @click="openBrokerEdit(broker)"
                class="min-h-11 min-w-11 max-w-full px-2.5 py-1 text-xs bg-primary/opacity-medium hover:bg-primary/opacity-medium text-content-primary rounded border border-primary/opacity-heavy transition-colors ui-action-compact"
              >
                {{ t('settings.LetsMeshSettings.edit') }}
              </button>
              <button
                @click="removeBrokerLocal(broker._id)"
                :title="t('settings.LetsMeshSettings.remove')"
                class="min-h-11 min-w-11 max-w-full p-1.5 rounded hover:bg-accent-red/opacity-light dark:hover:bg-accent-red/opacity-medium text-content-secondary dark:text-content-muted hover:text-accent-red dark:hover:text-accent-red transition-colors ui-icon-button"
              >
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          </div>

        </div>
      </div>
      <div
        v-if="isGlobalEditing && pollingPresets.length"
        ref="presetPanel"
        class="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-stroke-subtle pt-4"
      >
        <div class="min-w-0 flex-1 basis-60">
          <p
            v-if="currentRoute"
            class="mb-2 text-sm break-words"
            data-testid="polling-current-route"
          >
            {{ t('settings.ObserverPolling.currentRoute', { broker: currentRoute }) }}
          </p>
          <label class="block max-w-md text-sm font-medium">
            {{ t('settings.ObserverPolling.presetChoice') }}
            <select
              v-model="presetBroker"
              name="polling-preset"
              class="cfg-select mt-1 min-h-11"
              :disabled="isSaving || !!polling?.busy"
            >
              <option value="">{{ t('settings.ObserverPolling.chooseBroker') }}</option>
              <option v-for="item in pollingPresets" :key="item.broker" :value="item.broker">
                {{ item.broker }}
              </option>
            </select>
          </label>
          <p v-if="suggestedPreset" class="mt-2 text-sm font-medium break-words" aria-live="polite">
            {{ t('settings.ObserverPolling.preset', suggestedPreset) }}
          </p>
          <p v-if="switchFrom" class="cfg-section-description" data-testid="polling-switch-warning">
            {{ t('settings.ObserverPolling.switchHelp', { current: switchFrom }) }}
          </p>
          <p v-else-if="suggestedPreset" class="cfg-section-description">
            {{ t('settings.ObserverPolling.presetHelp') }}
          </p>
          <p v-else class="cfg-section-description">
            {{ t('settings.ObserverPolling.previewHelp') }}
          </p>
        </div>
        <button
          v-if="suggestedPreset"
          type="button"
          class="cfg-btn-secondary min-h-11 max-w-full whitespace-normal"
          :data-testid="switchFrom ? 'switch-polling-preset' : 'polling-preset'"
          :disabled="isSaving || !!polling?.busy"
          @click="applySuggestedPreset"
        >
          {{
            switchFrom
              ? t('settings.ObserverPolling.switchPreset', { network: suggestedPreset.network })
              : t('settings.ObserverPolling.usePreset', { network: suggestedPreset.network })
          }}
        </button>
      </div>
    </div>

    <!-- ── Neighbour Publishing ───────────────────────────────────────── -->
    <div class="cfg-card p-6">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-4 mb-4">
        <div>
          <h3 class="mb-1 cfg-block-title">{{ t('settings.LetsMeshSettings.neighbourPublishing') }}</h3>
          <i18n-t tag="p" keypath="settings.LetsMeshSettings.publishingHelp" scope="global" class="text-sm text-content-secondary dark:text-content-muted">
  <template #topic><span class="font-mono text-xs">neighbors</span></template>
</i18n-t>
        </div>
        <!-- Manual trigger. Acts on the running config, not the form, so it is
             disabled while an edit is open. -->
        <button
          @click="triggerNeighborsCycle"
          :disabled="!!triggerDisabledReason || isTriggering"
          :title="triggerDisabledReason || t('settings.LetsMeshSettings.runADiscoveryAndPublishCycleNow')"
          :class="[
            'flex-shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap',
            !!triggerDisabledReason || isTriggering ? 'px-3 py-1.5 text-sm rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium text-content-muted/opacity-heavy cursor-not-allowed' : 'btn-primary',
          ]"
        >
          <svg class="w-3.5 h-3.5" :class="isTriggering ? 'animate-spin' : ''" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          {{ isTriggering ? t('settings.LetsMeshSettings.starting') : t('settings.LetsMeshSettings.publishNow') }}
        </button>
      </div>

      <!-- Trigger feedback -->
      <div
        v-if="triggerMsg"
        class="mb-4 rounded-lg border border-accent-green/opacity-heavy bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium p-3 text-sm text-accent-green"
      >
        {{ triggerMsg }}
      </div>
      <div
        v-if="triggerError"
        class="mb-4 rounded-lg border border-accent-red dark:border-accent-red/opacity-heavy bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium p-3 text-sm text-accent-red"
      >
        {{ triggerError }}
      </div>

      <!-- View mode -->
      <div v-if="!isGlobalEditing" class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
        <div class="flex flex-col py-1 border-b border-stroke-subtle dark:border-stroke/opacity-light">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.feature') }}</span>
          <span class="text-content-primary text-sm mt-0.5">{{ neighborsEnabledInput ? t('settings.LetsMeshSettings.enabled') : t('settings.LetsMeshSettings.disabled') }}</span>
        </div>
        <div class="flex flex-col py-1 border-b border-stroke-subtle dark:border-stroke/opacity-light">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.interval') }}</span>
          <span class="text-content-primary text-sm mt-0.5">{{ neighborsIntervalInput }}h</span>
        </div>
        <div class="flex flex-col py-1 sm:col-span-2">
          <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.LetsMeshSettings.publishingTo') }}</span>
          <span v-if="neighborsBrokerNames.length" class="text-content-primary text-sm mt-0.5">
            {{ neighborsBrokerNames.join(', ') }}
          </span>
          <span v-else class="text-content-muted/opacity-heavy text-sm italic mt-0.5">
            {{ t('settings.LetsMeshSettings.noEnabledBrokerHasOptedInNothingIs') }}
          </span>
        </div>
      </div>

      <!-- Edit mode -->
      <div v-else class="space-y-4">
        <div class="flex items-start gap-3">
          <button
            type="button"
            @click="neighborsEnabledInput = !neighborsEnabledInput"
            role="switch"
            :aria-checked="neighborsEnabledInput"
            :aria-label="t('settings.LetsMeshSettings.enableNeighbourPublishing')"
            class="min-h-11 min-w-11 max-w-full shrink-0 inline-flex items-center justify-center"
          >
            <span aria-hidden="true" :class="['relative inline-flex h-5 w-9 rounded-full transition-colors', neighborsEnabledInput ? 'bg-primary' : 'bg-background-mute dark:bg-white/opacity-subtle']">
              <span :class="['pointer-events-none absolute top-0.5 left-0.5 inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 ease-in-out', neighborsEnabledInput ? 'translate-x-4' : 'translate-x-0']" />
            </span>
          </button>
          <div>
            <span class="text-sm font-medium text-content-primary">{{ t('settings.LetsMeshSettings.enableNeighbourPublishing') }}</span>
            <p class="text-xs text-content-secondary dark:text-content-muted mt-0.5">
              {{ t('settings.LetsMeshSettings.masterSwitchEachCycleTransmitsADiscoveryBroadcast') }}
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs sm:text-sm text-content-secondary dark:text-content-muted mb-1">
              {{ t('settings.LetsMeshSettings.interval') }}
              <span class="text-content-muted/opacity-heavy text-xs">
                {{ t('settings.LetsMeshSettings.hours') }} {{ NEIGHBORS_MIN_INTERVAL_HOURS }}–{{ NEIGHBORS_MAX_INTERVAL_HOURS }})
              </span>
            </label>
            <input
              v-model.number="neighborsIntervalInput"
              type="number"
              :min="NEIGHBORS_MIN_INTERVAL_HOURS"
              :max="NEIGHBORS_MAX_INTERVAL_HOURS"
              step="1"
              class="cfg-input min-h-11 font-mono"
              :class="neighborsIntervalError ? 'border-accent-red' : ''"
            />
            <p v-if="neighborsIntervalError" class="mt-1 text-xs text-accent-red">{{ neighborsIntervalError }}</p>
          </div>
        </div>

        <p v-if="neighborsEnabledInput && !neighborsBrokerNames.length" class="text-xs text-accent-amber">
          {{ t('settings.LetsMeshSettings.noEnabledBrokerHasOptedInYetTurn') }}
        </p>
      </div>
    </div>

    <ObserverPollingSettings
      ref="polling"
      :editing="isGlobalEditing"
      :saving="isSaving"
      :brokers="pollingBrokers"
    />
  </div>
</template>

<style scoped>
.dropdown-enter-active,
.dropdown-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}
.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
