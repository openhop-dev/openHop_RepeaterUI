<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage, UiMessageError, type ScreenMessage } from '@/composables/useScreenMessages';
import { computed, onMounted, ref, watch } from 'vue';
import ApiService from '@/utils/api';
import type {
  PolicyDocumentData,
  PolicyEngineConfig,
  PolicyGroup,
  PolicyGroupKind,
  PolicyGroups,
} from '@/types/api';
import Spinner from '@/components/ui/Spinner.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import SaveBar, { type SaveBarChange } from '@/components/ui/SaveBar.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';

const { t } = useI18n();

defineOptions({ name: 'PolicyEngineSettings' });

type PolicyAction =
  | 'allow'
  | 'drop'
  | 'log_only';

type RuleOperator =
  | 'equals'
  | 'not_equals'
  | 'greater_than'
  | 'greater_or_equal'
  | 'less_than'
  | 'less_or_equal'
  | 'contains'
  | 'in'
  | 'intersects'
  | 'starts_with'
  | 'ends_with';

type RuleValueType = 'string' | 'number' | 'boolean';
type RuleMatchMode = 'all' | 'any';
type ValueSource = 'literal' | 'group';

interface FieldDefinition {
  value: string;
  label: string;
  valueTypes: RuleValueType[];
  operators: RuleOperator[];
  groupKinds?: PolicyGroupKind[];
}

interface LookupOption {
  label: string;
  value: string;
}

interface UiCondition {
  id: number;
  field: string;
  op: RuleOperator;
  valueType: RuleValueType;
  valueSource: ValueSource;
  value: string;
  groupKind?: PolicyGroupKind;
  groupId?: string;
}

interface UiRule {
  id: number;
  name: string;
  enabled: boolean;
  matchMode: RuleMatchMode;
  conditions: UiCondition[];
  action: PolicyAction;
}

const loading = ref(false);
const saving = ref(false);
const message = useUiMessageRef(t, null);
const error = useUiMessageRef(t, null);
let messageClearTimer: ReturnType<typeof setTimeout> | null = null;

const activeView = ref<'policy' | 'objects'>('policy');

const policyEngine = ref<PolicyEngineConfig>({
  enabled: false,
  default_action: 'allow',
  rules: [],
  objects: {},
});

const groups = ref<PolicyGroups>({
  channel_hashes: [],
  pubkeys: [],
});

const loadedPolicyEngine = ref<PolicyEngineConfig>({
  enabled: false,
  default_action: 'allow',
  rules: [],
  objects: {},
});

const loadedGroups = ref<PolicyGroups>({
  channel_hashes: [],
  pubkeys: [],
});

const rulesJson = ref('[]');
const useAdvancedJson = ref(false);
const uiRules = ref<UiRule[]>([]);
const validationInfo = useUiMessageRef(t, null);

const showRuleModal = ref(false);
const editingRuleIndex = ref<number | null>(null);
const ruleDraft = ref<UiRule | null>(null);
const ruleModalError = useUiMessageRef(t, null);
/** The rule as the modal opened it; edits since then are not in the policy yet. */
const ruleModalBaseline = ref('');
const showLogicMatrix = ref(false);
const draggingConditionIndex = ref<number | null>(null);
const dropInsertIndex = ref<number | null>(null);

const objectKind = ref<PolicyGroupKind>('channel_hashes');
const selectedGroupId = ref<string>('');

const newGroup = ref({
  friendly_name: '',
  description: '',
});

const newEntry = ref({
  friendly_name: '',
  value: '',
});

const actionOptions = computed<Array<{ label: string; value: PolicyAction }>>(() => [
  { label: t('settings.PolicyEngineSettings.allow'), value: 'allow' },
  { label: t('settings.PolicyEngineSettings.drop'), value: 'drop' },
  { label: t('settings.PolicyEngineSettings.logOnly'), value: 'log_only' },
]);

const operatorOptions = computed<Array<{ label: string; value: RuleOperator }>>(() => [
  { label: t('settings.PolicyEngineSettings.equals'), value: 'equals' },
  { label: t('settings.PolicyEngineSettings.notEquals'), value: 'not_equals' },
  { label: t('settings.PolicyEngineSettings.greaterThan'), value: 'greater_than' },
  { label: t('settings.PolicyEngineSettings.greaterOrEqual'), value: 'greater_or_equal' },
  { label: t('settings.PolicyEngineSettings.lessThan'), value: 'less_than' },
  { label: t('settings.PolicyEngineSettings.lessOrEqual'), value: 'less_or_equal' },
  { label: t('settings.PolicyEngineSettings.contains'), value: 'contains' },
  { label: t('settings.PolicyEngineSettings.inList'), value: 'in' },
  { label: t('settings.PolicyEngineSettings.intersects'), value: 'intersects' },
  { label: t('settings.PolicyEngineSettings.startsWith'), value: 'starts_with' },
  { label: t('settings.PolicyEngineSettings.endsWith'), value: 'ends_with' },
]);

const fieldDefinitions = computed<FieldDefinition[]>(() => [
  {
    value: 'route_type',
    label: t('settings.PolicyEngineSettings.routeType'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'less_than'],
  },
  {
    value: 'payload_type',
    label: t('settings.PolicyEngineSettings.payloadType'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'less_than'],
  },
  {
    value: 'payload_length',
    label: t('settings.PolicyEngineSettings.payloadLength'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal'],
  },
  {
    value: 'path_hash_size',
    label: t('settings.PolicyEngineSettings.pathHashSize'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'less_than'],
  },
  {
    value: 'hop_count',
    label: t('settings.PolicyEngineSettings.hopCount'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal'],
  },
  {
    value: 'rssi',
    label: 'RSSI',
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal'],
  },
  {
    value: 'snr',
    label: 'SNR',
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal'],
  },
  {
    value: 'mode',
    label: t('settings.PolicyEngineSettings.mode'),
    valueTypes: ['string'],
    operators: ['equals', 'not_equals', 'in'],
  },
  {
    value: 'local_transmission',
    label: t('settings.PolicyEngineSettings.localTransmission'),
    valueTypes: ['boolean'],
    operators: ['equals', 'not_equals'],
  },
  {
    value: 'path_hashes',
    label: t('settings.PolicyEngineSettings.pathHashes'),
    valueTypes: ['string'],
    operators: ['contains', 'intersects'],
  },
  {
    value: 'channel_hash',
    label: t('settings.PolicyEngineSettings.channelHash'),
    valueTypes: ['string'],
    operators: ['equals', 'not_equals', 'in'],
    groupKinds: ['channel_hashes'],
  },
  {
    value: 'channel_decryptable',
    label: t('settings.PolicyEngineSettings.channelDecryptable'),
    valueTypes: ['boolean'],
    operators: ['equals', 'not_equals'],
  },
  {
    value: 'channel_message_body',
    label: t('settings.PolicyEngineSettings.channelMessageBody'),
    valueTypes: ['string'],
    operators: ['contains', 'starts_with', 'ends_with', 'equals', 'not_equals'],
  },
  {
    value: 'channel_sender',
    label: t('settings.PolicyEngineSettings.channelSender'),
    valueTypes: ['string'],
    operators: ['contains', 'starts_with', 'ends_with', 'equals', 'not_equals'],
  },
  {
    value: 'payload_hex',
    label: t('settings.PolicyEngineSettings.payloadHex'),
    valueTypes: ['string'],
    operators: ['contains', 'starts_with', 'ends_with', 'equals', 'not_equals'],
  },
  {
    value: 'transport_code_0',
    label: t('settings.PolicyEngineSettings.transportCode0'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'less_than'],
  },
  {
    value: 'transport_code_1',
    label: t('settings.PolicyEngineSettings.transportCode1'),
    valueTypes: ['number'],
    operators: ['equals', 'not_equals', 'greater_than', 'less_than'],
  },
]);

const fieldByKey = computed(() => {
  const map: Record<string, FieldDefinition> = {};
  for (const f of fieldDefinitions.value) map[f.value] = f;
  return map;
});

const hasAnyGroupSource = computed(() =>
  fieldDefinitions.value.some((f) => Array.isArray(f.groupKinds) && f.groupKinds.length > 0),
);

const conditionTableColspan = computed(() => (hasAnyGroupSource.value ? 8 : 7));

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function slugifyDraftId(value: string, fallback: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallback;
}

function ensureUniqueId(base: string, existingIds: string[]): string {
  if (!existingIds.includes(base)) {
    return base;
  }

  let suffix = 2;
  while (existingIds.includes(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

function syncLoadedState(data: PolicyDocumentData) {
  loadedPolicyEngine.value = deepClone(data.policy_engine);
  loadedGroups.value = deepClone(data.groups);
}

function resetDraftState() {
  policyEngine.value = deepClone(loadedPolicyEngine.value);
  groups.value = deepClone(loadedGroups.value);
  rulesJson.value = JSON.stringify(policyEngine.value.rules, null, 2);
  uiRules.value = policyEngine.value.rules.map((rule, idx) => ruleToUi(rule, idx));
}

/**
 * The draft as Save would send it. Rules come from the table, or from the JSON
 * editor in advanced mode; JSON that does not parse yet is kept as text so it
 * still reads as a change.
 */
function draftDocument() {
  let rules: unknown;
  try {
    rules = getRulesForSubmit();
  } catch {
    rules = { unparsed: rulesJson.value };
  }
  return {
    enabled: policyEngine.value.enabled,
    default_action: policyEngine.value.default_action,
    rules,
    groups: groups.value,
  };
}

/** The draft as loaded; the page has unsaved changes while the draft differs. */
const loadedDocument = ref('');

function markLoaded() {
  loadedDocument.value = JSON.stringify(draftDocument());
}

const isDirty = computed(
  () => loadedDocument.value !== '' && JSON.stringify(draftDocument()) !== loadedDocument.value,
);

/** The rule modal holds edits that have not been applied to the policy yet. */
const ruleModalDirty = computed(
  () =>
    showRuleModal.value &&
    ruleDraft.value !== null &&
    JSON.stringify(ruleDraft.value) !== ruleModalBaseline.value,
);

/** What the leave guards check: the policy draft or an open rule edit. */
const hasUnsavedChanges = computed(() => isDirty.value || ruleModalDirty.value);

function onOff(value: boolean): string {
  return t(value ? 'interface.on' : 'interface.off');
}

const draftChanges = computed<SaveBarChange[]>(() => {
  if (!isDirty.value) return [];
  const before = JSON.parse(loadedDocument.value) as ReturnType<typeof draftDocument>;
  const after = draftDocument();
  const items: SaveBarChange[] = [];
  if (before.enabled !== after.enabled) {
    items.push({
      label: t('settings.PolicyEngineSettings.policyEngine'),
      detail: `${onOff(before.enabled)} → ${onOff(after.enabled)}`,
    });
  }
  if (before.default_action !== after.default_action) {
    items.push({
      label: t('settings.PolicyEngineSettings.defaultAction'),
      detail: `${before.default_action} → ${after.default_action}`,
    });
  }
  if (JSON.stringify(before.rules) !== JSON.stringify(after.rules)) {
    const count = (rules: unknown) => (Array.isArray(rules) ? rules.length : null);
    const from = count(before.rules);
    const to = count(after.rules);
    items.push({
      label: t('settings.PolicyEngineSettings.rules'),
      detail:
        to === null
          ? t('settings.PolicyEngineSettings.jsonNotValidYet')
          : from === to
            ? t('settings.PolicyEngineSettings.edited')
            : t('settings.PolicyEngineSettings.ruleCountChange', { from: from ?? '?', count: to }, to),
    });
  }
  for (const [kind, label] of [
    ['channel_hashes', t('settings.PolicyEngineSettings.channelHashGroups')],
    ['pubkeys', t('settings.PolicyEngineSettings.publicKeyGroups')],
  ] as const) {
    if (JSON.stringify(before.groups[kind]) !== JSON.stringify(after.groups[kind])) {
      const from = before.groups[kind].length;
      const to = after.groups[kind].length;
      items.push({
        label,
        detail: from === to ? t('settings.PolicyEngineSettings.edited') : t('settings.PolicyEngineSettings.groupCountChange', { from, count: to }, to),
      });
    }
  }
  return items;
});

function showSuccessMessage(text: ScreenMessage) {
  message.value = text;
  if (messageClearTimer) {
    clearTimeout(messageClearTimer);
  }
  messageClearTimer = setTimeout(() => {
    message.value = null;
    messageClearTimer = null;
  }, 3000);
}

function cancelEditing() {
  resetDraftState();
  markLoaded();
  message.value = null;
  error.value = null;
  validationInfo.value = null;
  newGroup.value = { friendly_name: '', description: '' };
  newEntry.value = { friendly_name: '', value: '' };
  closeRuleModal();
}

function buildPolicyObjectsFromGroups(groupsConfig: PolicyGroups): Record<string, unknown> {
  const channelHashGroups = Object.fromEntries(
    groupsConfig.channel_hashes.map((group) => [group.id, group.entries.map((entry) => entry.value)]),
  );
  const pubkeyGroups = Object.fromEntries(
    groupsConfig.pubkeys.map((group) => [group.id, group.entries.map((entry) => entry.value)]),
  );

  return {
    channel_hash_groups: channelHashGroups,
    pubkey_groups: pubkeyGroups,
  };
}

function getPolicyObjectsForSubmit(): Record<string, unknown> {
  return {
    ...deepClone(policyEngine.value.objects || {}),
    ...buildPolicyObjectsFromGroups(groups.value),
  };
}

// Saving on the way out applies an open rule edit first, and stays if it does not validate.
async function saveForNavigation(): Promise<boolean> {
  if (ruleModalDirty.value) {
    saveRuleModal();
    if (showRuleModal.value) return false;
  }
  return savePolicy();
}

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } = useUnsavedChanges(
  hasUnsavedChanges,
  saving,
  cancelEditing,
  saveForNavigation,
);

defineExpose({ requestLeave, isEditing: hasUnsavedChanges });

function formatPolicyApiError(err: unknown, fallback: ScreenMessage): ScreenMessage {
  if (err instanceof UiMessageError) return err.uiMessage;
  const raw = err instanceof Error ? err.message : fallback;
  if (typeof raw === 'string' && raw.includes('404')) {
    return uiMessage('settings.PolicyEngineSettings.policyApiNotAvailableOnTheConnectedBackend');
  }
  return raw || fallback;
}

const currentGroups = computed(() => groups.value[objectKind.value] ?? []);

const selectedGroup = computed<PolicyGroup | null>(() => {
  return currentGroups.value.find((g) => g.id === selectedGroupId.value) ?? null;
});

watch([objectKind, currentGroups], () => {
  if (!currentGroups.value.length) {
    selectedGroupId.value = '';
    return;
  }
  if (!currentGroups.value.find((g) => g.id === selectedGroupId.value)) {
    selectedGroupId.value = currentGroups.value[0].id;
  }
});

const fieldMessageKeys: Record<string, string> = {
  "route_type": "settings.PolicyEngineSettings.routeType",
  "payload_type": "settings.PolicyEngineSettings.payloadType",
  "payload_length": "settings.PolicyEngineSettings.payloadLength",
  "path_hash_size": "settings.PolicyEngineSettings.pathHashSize",
  "hop_count": "settings.PolicyEngineSettings.hopCount",
  "mode": "settings.PolicyEngineSettings.mode",
  "local_transmission": "settings.PolicyEngineSettings.localTransmission",
  "path_hashes": "settings.PolicyEngineSettings.pathHashes",
  "channel_hash": "settings.PolicyEngineSettings.channelHash",
  "channel_decryptable": "settings.PolicyEngineSettings.channelDecryptable",
  "channel_message_body": "settings.PolicyEngineSettings.channelMessageBody",
  "channel_sender": "settings.PolicyEngineSettings.channelSender",
  "payload_hex": "settings.PolicyEngineSettings.payloadHex",
  "transport_code_0": "settings.PolicyEngineSettings.transportCode0",
  "transport_code_1": "settings.PolicyEngineSettings.transportCode1"
};

function fieldMessage(value: string): ScreenMessage {
  const key = fieldMessageKeys[value];
  return key ? uiMessage(key) : value;
}

function actionMessage(value: string): ScreenMessage {
  const keys: Record<string, string> = { allow: 'settings.PolicyEngineSettings.allow', drop: 'settings.PolicyEngineSettings.drop', log_only: 'settings.PolicyEngineSettings.logOnly' };
  return keys[value] ? uiMessage(keys[value]) : value;
}

function fieldLabel(value: string): string {
  return fieldByKey.value[value]?.label || value;
}

function operatorLabel(value: RuleOperator): string {
  return operatorOptions.value.find((o) => o.value === value)?.label || value;
}

function getAllowedOperators(field: string): RuleOperator[] {
  return fieldByKey.value[field]?.operators || ['equals', 'not_equals'];
}

function getAllowedValueTypes(field: string): RuleValueType[] {
  return fieldByKey.value[field]?.valueTypes || ['string'];
}

function getAllowedGroupKinds(field: string): PolicyGroupKind[] {
  return fieldByKey.value[field]?.groupKinds || [];
}

function getGroupsByKind(kind?: PolicyGroupKind): PolicyGroup[] {
  if (!kind) return [];
  return groups.value[kind] || [];
}

function supportsGroupSource(field: string): boolean {
  return getAllowedGroupKinds(field).length > 0;
}

function getLiteralLookupOptions(condition: UiCondition): LookupOption[] {
  // Type-level defaults
  if (condition.valueType === 'boolean') {
    return [
      { label: 'true', value: 'true' },
      { label: 'false', value: 'false' },
    ];
  }

  // Field-specific lookups
  switch (condition.field) {
    case 'mode':
      return [
        { label: t('settings.PolicyEngineSettings.forward'), value: 'forward' },
        { label: t('settings.PolicyEngineSettings.monitor'), value: 'monitor' },
        { label: t('settings.PolicyEngineSettings.noTx'), value: 'no_tx' },
      ];
    case 'route_type':
      return [
        { label: t('settings.PolicyEngineSettings.label0TransportFlood'), value: '0' },
        { label: t('settings.PolicyEngineSettings.label1Flood'), value: '1' },
        { label: t('settings.PolicyEngineSettings.label2Direct'), value: '2' },
        { label: t('settings.PolicyEngineSettings.label3TransportDirect'), value: '3' },
      ];
    case 'path_hash_size':
      return [
        { label: t('settings.PolicyEngineSettings.label1Byte'), value: '1' },
        { label: t('settings.PolicyEngineSettings.label2Bytes'), value: '2' },
        { label: t('settings.PolicyEngineSettings.label3Bytes'), value: '3' },
      ];
    case 'payload_type':
      return [
        { label: '0 - REQ', value: '0' },
        { label: '1 - RESPONSE', value: '1' },
        { label: '2 - TXT_MSG', value: '2' },
        { label: '3 - ACK', value: '3' },
        { label: '4 - ADVERT', value: '4' },
        { label: '5 - GRP_TXT', value: '5' },
        { label: '6 - GRP_DATA', value: '6' },
        { label: '7 - ANON_REQ', value: '7' },
        { label: '8 - PATH', value: '8' },
        { label: '9 - TRACE', value: '9' },
        { label: '10 - MULTIPART', value: '10' },
        { label: '15 - RAW_CUSTOM', value: '15' },
      ];
    default:
      return [];
  }
}

function applyLookupValue(condition: UiCondition, value: string) {
  if (!value) return;
  condition.value = value;
}

function isPathHashesField(field: string): boolean {
  return field === 'path_hashes';
}

function isChannelHashField(field: string): boolean {
  return field === 'channel_hash';
}

function normalizeChannelHashToken(value: string): string {
  const raw = value.trim();
  if (!raw) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.channelHashValueIsRequired'));
  }

  const normalizedHex = raw.replace(/^0x/i, '');
  if (/^[0-9a-fA-F]+$/.test(normalizedHex)) {
    if (normalizedHex.length % 2 !== 0) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.channelHashSecretMustHaveAnEvenNumber'));
    }

    // Full channel secret key is accepted here; backend preserves it for channel-hash groups.
    if (normalizedHex.length === 32 || normalizedHex.length === 64) {
      return `0x${normalizedHex.toUpperCase()}`;
    }

    // Single-byte channel hash (common case).
    if (normalizedHex.length <= 2) {
      const parsed = Number.parseInt(normalizedHex, 16);
      return `0x${parsed.toString(16).toUpperCase().padStart(2, '0')}`;
    }

    // Allow other hex lengths to pass through; backend will validate final semantics.
    return `0x${normalizedHex.toUpperCase()}`;
  }

  let parsed: number;
  if (/^[0-9]+$/.test(raw)) {
    parsed = Number.parseInt(raw, 10);
  } else {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.invalidChannelHashValueValue', { p0: value }));
  }

  if (!Number.isFinite(parsed) || Number.isNaN(parsed) || parsed < 0) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.invalidChannelHashValueValue', { p0: value }));
  }
  if (parsed > 0xff) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.decimalChannelHashMustBeWithin0255'));
  }

  return `0x${parsed.toString(16).toUpperCase().padStart(2, '0')}`;
}

function normalizePathHashToken(value: string): string {
  const raw = value.trim();
  if (!raw) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashValueIsRequired'));
  }

  const hex = raw.replace(/^0x/i, '');
  if (!hex) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashValueIsRequired'));
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.invalidPathHashValueValue', { p0: value }));
  }
  if (hex.length % 2 !== 0) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashMustHaveAnEvenNumberOf', { p0: value }));
  }
  if (![2, 4, 6].includes(hex.length)) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashMustBe12Or3', { p0: value }));
  }

  return `0x${hex.toUpperCase()}`;
}

function parsePathHashList(value: string): string[] {
  const tokens = value
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (!tokens.length) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.atLeastOnePathHashIsRequired'));
  }

  const hashes = tokens.map(normalizePathHashToken);
  const byteLengths = new Set(hashes.map((hash) => hash.replace(/^0x/i, '').length));
  if (byteLengths.size > 1) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashesInOneConditionMustAllUse'));
  }
  return hashes;
}

function stringifyConditionValue(field: string, value: unknown): string {
  if (isPathHashesField(field) && Array.isArray(value)) {
    return value.map((item) => normalizePathHashToken(String(item))).join('\n');
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function parseConditionLiteralValue(condition: UiCondition): string | number | boolean | string[] {
  const trimmed = condition.value.trim();
  if (isPathHashesField(condition.field)) {
    const hashes = parsePathHashList(trimmed);
    if (condition.op === 'contains') {
      if (hashes.length !== 1) {
        throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.pathHashesWithContainsExpectsOneHashUse'));
      }
      return hashes[0];
    }
    return hashes;
  }

  if (isChannelHashField(condition.field)) {
    return normalizeChannelHashToken(trimmed);
  }

  return parseLiteralValue(trimmed, condition.valueType);
}

function getLiteralPlaceholder(condition: UiCondition): string {
  if (isPathHashesField(condition.field)) {
    if (condition.op === 'contains') {
      return t('settings.PolicyEngineSettings.singleHashEG0x420x0042Or0x000042');
    }
    return t('settings.PolicyEngineSettings.oneHashPerLineOrCommaSeparatedAll');
  }
  if (isChannelHashField(condition.field)) {
    return t('settings.PolicyEngineSettings.label1ByteChannelHash0x11OrFullChannel');
  }
  return condition.valueType === 'boolean' ? 'true/false' : 'value';
}

function useMultilineLiteralInput(condition: UiCondition): boolean {
  return isPathHashesField(condition.field) && condition.valueSource === 'literal';
}

function toValueType(value: unknown): RuleValueType {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'string';
}

function parseLiteralValue(value: string, valueType: RuleValueType): string | number | boolean {
  if (valueType === 'number') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.invalidNumericValueValue', { p0: value }));
    }
    return parsed;
  }
  if (valueType === 'boolean') {
    const lowered = value.trim().toLowerCase();
    if (lowered === 'true') return true;
    if (lowered === 'false') return false;
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.invalidBooleanValueValueUseTrueOrFalse', { p0: value }));
  }
  return value;
}

function makeCondition(id: number): UiCondition {
  return {
    id,
    field: 'hop_count',
    op: 'greater_than',
    valueType: 'number',
    valueSource: 'literal',
    value: '2',
  };
}

function makeRule(id: number): UiRule {
  return {
    id,
    name: `Rule ${id}`,
    enabled: true,
    matchMode: 'all',
    conditions: [makeCondition(1)],
    action: 'drop',
  };
}

function nextRuleId(): number {
  if (!uiRules.value.length) return 1;
  return Math.max(...uiRules.value.map((r) => Number(r.id) || 0)) + 1;
}

function nextConditionId(rule: UiRule): number {
  if (!rule.conditions.length) return 1;
  return Math.max(...rule.conditions.map((c) => c.id)) + 1;
}

function applyFieldConstraints(condition: UiCondition) {
  const ops = getAllowedOperators(condition.field);
  if (!ops.includes(condition.op)) {
    condition.op = ops[0];
  }

  const types = getAllowedValueTypes(condition.field);
  if (!types.includes(condition.valueType)) {
    condition.valueType = types[0];
  }

  const groupKinds = getAllowedGroupKinds(condition.field);
  if (!groupKinds.length) {
    condition.valueSource = 'literal';
    condition.groupKind = undefined;
    condition.groupId = undefined;
    return;
  }

  if (condition.valueSource === 'group') {
    if (!condition.groupKind || !groupKinds.includes(condition.groupKind)) {
      condition.groupKind = groupKinds[0];
    }
    if (isChannelHashField(condition.field) && condition.op !== 'in') {
      condition.op = 'in';
    }
    const avail = getGroupsByKind(condition.groupKind);
    if (!avail.find((g) => g.id === condition.groupId)) {
      condition.groupId = avail[0]?.id;
    }
  }
}

function ruleToUi(raw: Record<string, unknown>, index: number): UiRule {
  const condObj = (raw.if as Record<string, unknown> | undefined) ?? {};
  let mode: RuleMatchMode = 'all';
  let condsRaw: Array<Record<string, unknown>> = [];

  if (Array.isArray(condObj.any)) {
    mode = 'any';
    condsRaw = condObj.any as Array<Record<string, unknown>>;
  } else if (Array.isArray(condObj.all)) {
    mode = 'all';
    condsRaw = condObj.all as Array<Record<string, unknown>>;
  } else if ('field' in condObj) {
    condsRaw = [condObj];
  }

  if (!condsRaw.length) {
    condsRaw = [{ field: 'hop_count', op: 'greater_than', value: 2 }];
  }

  const conditions: UiCondition[] = condsRaw.map((cond, condIndex) => {
    const field = String(cond.field ?? 'hop_count');
    const opRaw = String(cond.op ?? 'equals') as RuleOperator;
    const allowedOps = getAllowedOperators(field);
    const op = allowedOps.includes(opRaw) ? opRaw : allowedOps[0];

    const rawValue = cond.value;
    const isGroupRef = typeof rawValue === 'string' && rawValue.startsWith('@');
    if (isGroupRef) {
      const ref = rawValue.slice(1);
      const [groupKey, groupId] = ref.split('.', 2);
      const groupKind =
        groupKey === 'channel_hash_groups'
          ? 'channel_hashes'
          : groupKey === 'pubkey_groups'
            ? 'pubkeys'
            : undefined;

      const uiCondition: UiCondition = {
        id: condIndex + 1,
        field,
        op,
        valueType: 'string',
        valueSource: 'group',
        value: groupId || '',
        groupKind,
        groupId,
      };
      applyFieldConstraints(uiCondition);
      return uiCondition;
    }

    const valueType = toValueType(rawValue);
    const uiCondition: UiCondition = {
      id: condIndex + 1,
      field,
      op,
      valueType: getAllowedValueTypes(field).includes(valueType)
        ? valueType
        : getAllowedValueTypes(field)[0],
      valueSource: 'literal',
      value: stringifyConditionValue(field, rawValue),
    };
    applyFieldConstraints(uiCondition);
    return uiCondition;
  });

  const thenBlock = (raw.then as Record<string, unknown> | undefined) ?? {};
  const actionRaw = String(thenBlock.action ?? raw.action ?? 'allow');
  const action = actionOptions.value.some((a) => a.value === actionRaw)
    ? (actionRaw as PolicyAction)
    : 'allow';

  return {
    id: Number(raw.id ?? index + 1),
    name: String(raw.name ?? `Rule ${index + 1}`),
    enabled: Boolean(raw.enabled ?? true),
    matchMode: mode,
    conditions,
    action,
  };
}

function uiToRule(rule: UiRule, index: number): Record<string, unknown> {
  const conds = rule.conditions.map((cond) => {
    let value: unknown;
    if (cond.valueSource === 'group') {
      if (!cond.groupKind || !cond.groupId) {
        throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.conditionValueInValueIsMissingGroupSelection', { p0: cond.id, p1: rule.name }));
      }
      const objectKey = cond.groupKind === 'channel_hashes' ? 'channel_hash_groups' : 'pubkey_groups';
      value = `@${objectKey}.${cond.groupId}`;
    } else {
      value = parseConditionLiteralValue(cond);
    }

    return {
      field: cond.field,
      op: cond.op,
      value,
    };
  });

  return {
    id: Number(rule.id) || index + 1,
    name: rule.name.trim() || `Rule ${index + 1}`,
    enabled: Boolean(rule.enabled),
    if: {
      [rule.matchMode]: conds,
    },
    then: {
      action: rule.action,
    },
  };
}

function syncRulesJsonFromUi() {
  const rules = uiRules.value.map((rule, idx) => uiToRule(rule, idx));
  rulesJson.value = JSON.stringify(rules, null, 2);
}

function normalizeRulesFromEditor(): Array<Record<string, unknown>> {
  const parsed = JSON.parse(rulesJson.value);
  if (!Array.isArray(parsed)) {
    throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.rulesMustBeAJsonArray'));
  }
  return parsed as Array<Record<string, unknown>>;
}

function syncUiFromRulesJson() {
  const parsed = normalizeRulesFromEditor();
  uiRules.value = parsed.map((r, idx) => ruleToUi(r, idx));
}

/**
 * Show or hide the JSON editor, carrying the rules across: opening it starts
 * from the table, and closing it applies the JSON to the table, so neither view
 * holds edits the other (and Save) would not see.
 */
function toggleAdvancedJson() {
  if (useAdvancedJson.value) {
    try {
      syncUiFromRulesJson();
    } catch (err) {
      error.value = uiMessage('settings.PolicyEngineSettings.fixTheRulesJsonBeforeHidingIt', {
        p0: formatPolicyApiError(err, uiMessage('settings.PolicyEngineSettings.notValidJson')),
      });
      return;
    }
    useAdvancedJson.value = false;
    return;
  }
  syncRulesJsonFromUi();
  useAdvancedJson.value = true;
}

function getRulesForSubmit(): Array<Record<string, unknown>> {
  if (useAdvancedJson.value) {
    return normalizeRulesFromEditor();
  }
  return uiRules.value.map((rule, idx) => uiToRule(rule, idx));
}

function summarizeCondition(condition: UiCondition): string {
  if (condition.valueSource === 'group') {
    return t('settings.PolicyEngineSettings.valueValueValueValue', { p0: fieldLabel(condition.field), p1: operatorLabel(condition.op), p2: condition.groupKind, p3: condition.groupId || t('settings.PolicyEngineSettings.unset') });
  }
  if (isPathHashesField(condition.field)) {
    const count = condition.value
      .split(/[\s,]+/)
      .map((token) => token.trim())
      .filter(Boolean).length;
    return t('settings.PolicyEngineSettings.hashSummary', { field: fieldLabel(condition.field), operator: operatorLabel(condition.op), count });
  }
  return t('settings.PolicyEngineSettings.valueValueValue', { p0: fieldLabel(condition.field), p1: operatorLabel(condition.op), p2: condition.value });
}

function summarizeRule(rule: UiRule): string {
  const joiner = rule.matchMode === 'all' ? t('settings.PolicyEngineSettings.and') : t('settings.PolicyEngineSettings.or');
  return rule.conditions.map((c) => summarizeCondition(c)).join(joiner);
}

function actionLabel(action: string): string {
  return actionOptions.value.find((option) => option.value === action)?.label || action;
}

function actionBadgeClasses(action: PolicyAction): string {
  if (action === 'drop') {
    return 'border-accent-red/opacity-medium bg-accent-red/opacity-light text-accent-red';
  }
  if (action === 'log_only') {
    return 'border-accent-amber/opacity-medium bg-accent-amber/opacity-light text-accent-amber';
  }
  return 'border-accent-green/opacity-medium bg-accent-green/opacity-light text-accent-green';
}

function openAddRuleModal() {
  editingRuleIndex.value = null;
  ruleDraft.value = makeRule(nextRuleId());
  ruleModalBaseline.value = JSON.stringify(ruleDraft.value);
  ruleModalError.value = null;
  showRuleModal.value = true;
}

function openEditRuleModal(index: number) {
  const existing = uiRules.value[index];
  if (!existing) return;
  editingRuleIndex.value = index;
  ruleDraft.value = JSON.parse(JSON.stringify(existing)) as UiRule;
  ruleModalBaseline.value = JSON.stringify(ruleDraft.value);
  ruleModalError.value = null;
  showRuleModal.value = true;
}

function closeRuleModal() {
  showRuleModal.value = false;
  ruleDraft.value = null;
  ruleModalBaseline.value = '';
  editingRuleIndex.value = null;
  ruleModalError.value = null;
  showLogicMatrix.value = false;
  draggingConditionIndex.value = null;
  dropInsertIndex.value = null;
}

function addDraftCondition() {
  if (!ruleDraft.value) return;
  const cond = makeCondition(nextConditionId(ruleDraft.value));
  ruleDraft.value.conditions.push(cond);
}

function removeDraftCondition(index: number) {
  if (!ruleDraft.value) return;
  if (ruleDraft.value.conditions.length <= 1) return;
  ruleDraft.value.conditions.splice(index, 1);
}

function moveDraftCondition(index: number, direction: -1 | 1) {
  if (!ruleDraft.value) return;
  const toIndex = index + direction;
  if (toIndex < 0 || toIndex >= ruleDraft.value.conditions.length) return;
  const current = ruleDraft.value.conditions[index];
  ruleDraft.value.conditions[index] = ruleDraft.value.conditions[toIndex];
  ruleDraft.value.conditions[toIndex] = current;
}

function onConditionDragStart(index: number, event: DragEvent) {
  draggingConditionIndex.value = index;
  dropInsertIndex.value = index;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  }
}

function onConditionDragOver(index: number, event: DragEvent) {
  if (draggingConditionIndex.value === null) return;
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }

  const target = event.currentTarget as HTMLElement | null;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const beforeMidpoint = event.clientY < rect.top + rect.height / 2;
  dropInsertIndex.value = beforeMidpoint ? index : index + 1;
}

function onConditionDrop(event: DragEvent) {
  event.preventDefault();
  if (!ruleDraft.value || draggingConditionIndex.value === null) return;
  if (dropInsertIndex.value === null) return;

  const fromIndex = draggingConditionIndex.value;
  let targetInsertIndex = dropInsertIndex.value;

  if (targetInsertIndex > fromIndex) {
    targetInsertIndex -= 1;
  }

  if (targetInsertIndex === fromIndex) {
    draggingConditionIndex.value = null;
    dropInsertIndex.value = null;
    return;
  }

  const moved = ruleDraft.value.conditions.splice(fromIndex, 1)[0];
  if (!moved) {
    draggingConditionIndex.value = null;
    dropInsertIndex.value = null;
    return;
  }

  ruleDraft.value.conditions.splice(targetInsertIndex, 0, moved);

  draggingConditionIndex.value = null;
  dropInsertIndex.value = null;
}

function onConditionDragEnd() {
  draggingConditionIndex.value = null;
  dropInsertIndex.value = null;
}

function onDraftConditionFieldChange(condition: UiCondition) {
  applyFieldConstraints(condition);
}

function getChannelBodyGuardWarning(rule: UiRule): string | null {
  const hasChannelBody = rule.conditions.some((c) => c.field === 'channel_message_body');
  if (!hasChannelBody) {
    return null;
  }

  const channelBodyIndex = rule.conditions.findIndex((c) => c.field === 'channel_message_body');
  if (channelBodyIndex <= 0) {
    return t('settings.PolicyEngineSettings.forBestResultsMoveChannelMessageBodyLower');
  }

  const hasPriorGate = rule.conditions.slice(0, channelBodyIndex).some((cond) => {
    if (cond.field === 'channel_decryptable' && cond.op === 'equals') {
      return cond.value.trim().toLowerCase() === 'true';
    }
    return cond.field === 'channel_hash';
  });

  if (!hasPriorGate) {
    return t('settings.PolicyEngineSettings.changeTheOrderPutChannelDecryptableTrueOr');
  }

  return null;
}

function saveRuleModal() {
  if (!ruleDraft.value) return;
  ruleModalError.value = null;

  try {
    if (!ruleDraft.value.name.trim()) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.ruleNameIsRequired'));
    }
    if (!ruleDraft.value.conditions.length) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.atLeastOneConditionIsRequired'));
    }

    for (const cond of ruleDraft.value.conditions) {
      applyFieldConstraints(cond);
      if (cond.valueSource === 'group') {
        if (!cond.groupKind || !cond.groupId) {
          throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.selectAGroupForValue', { p0: fieldMessage(cond.field) }));
        }
      } else {
        if (!cond.value.trim()) {
          throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.conditionValueIsRequiredForValue', { p0: fieldMessage(cond.field) }));
        }
        parseConditionLiteralValue(cond);
      }
    }

    const toPersist = JSON.parse(JSON.stringify(ruleDraft.value)) as UiRule;
    if (editingRuleIndex.value === null) {
      uiRules.value.push(toPersist);
    } else {
      uiRules.value.splice(editingRuleIndex.value, 1, toPersist);
    }

    syncRulesJsonFromUi();
    closeRuleModal();
  } catch (err) {
    ruleModalError.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('settings.PolicyEngineSettings.failedToSaveRule');
  }
}

function removeRule(index: number) {
  uiRules.value.splice(index, 1);
  syncRulesJsonFromUi();
}

function moveRule(index: number, direction: -1 | 1) {
  const toIndex = index + direction;
  if (toIndex < 0 || toIndex >= uiRules.value.length) return;
  const current = uiRules.value[index];
  uiRules.value[index] = uiRules.value[toIndex];
  uiRules.value[toIndex] = current;
  syncRulesJsonFromUi();
}

function asPolicyDocumentData(raw: unknown): PolicyDocumentData {
  const fallback: PolicyDocumentData = {
    policy_engine: {
      enabled: false,
      default_action: 'allow',
      rules: [],
      objects: {},
    },
    groups: {
      channel_hashes: [],
      pubkeys: [],
    },
  };

  if (!raw || typeof raw !== 'object') {
    return fallback;
  }

  const data = raw as Record<string, unknown>;
  const engineRaw = (data.policy_engine ?? {}) as Record<string, unknown>;
  const groupsRaw = (data.groups ?? {}) as Record<string, unknown>;

  const safeGroups = {
    channel_hashes: Array.isArray(groupsRaw.channel_hashes)
      ? (groupsRaw.channel_hashes as PolicyGroup[])
      : [],
    pubkeys: Array.isArray(groupsRaw.pubkeys) ? (groupsRaw.pubkeys as PolicyGroup[]) : [],
  };

  return {
    policy_file: typeof data.policy_file === 'string' ? data.policy_file : undefined,
    exists: Boolean(data.exists),
    policy_engine: {
      enabled: Boolean(engineRaw.enabled),
      default_action:
        typeof engineRaw.default_action === 'string' ? engineRaw.default_action : 'allow',
      rules: Array.isArray(engineRaw.rules) ? (engineRaw.rules as Array<Record<string, unknown>>) : [],
      objects:
        engineRaw.objects && typeof engineRaw.objects === 'object'
          ? (engineRaw.objects as Record<string, unknown>)
          : {},
    },
    groups: safeGroups,
  };
}

async function loadPolicy() {
  loading.value = true;
  error.value = null;
  message.value = null;

  try {
    const response = await ApiService.getPolicyDocument();
    if (!response.success || !response.data) {
      throw new UiMessageError(response.error || uiMessage('settings.PolicyEngineSettings.failedToLoadPolicyDocument'));
    }

    const data = asPolicyDocumentData(response.data);
    syncLoadedState(data);
    resetDraftState();
    markLoaded();
  } catch (err) {
    error.value = formatPolicyApiError(err, uiMessage('settings.PolicyEngineSettings.failedToLoadPolicy'));
  } finally {
    loading.value = false;
  }
}

async function validatePolicy() {
  error.value = null;
  message.value = null;
  validationInfo.value = null;

  try {
    const rules = getRulesForSubmit();
    const validateResponse = await ApiService.validatePolicyDocument({
      policy_engine: {
        enabled: policyEngine.value.enabled,
        default_action: policyEngine.value.default_action,
        rules,
        objects: getPolicyObjectsForSubmit(),
      },
    });

    if (!validateResponse.success || !validateResponse.data) {
      throw new UiMessageError(validateResponse.error || uiMessage('settings.PolicyEngineSettings.validationFailed'));
    }

    if (validateResponse.data.valid) {
      const effective = validateResponse.data.effective;
      validationInfo.value =
        uiMessage('settings.PolicyEngineSettings.validSummary', {
          enabled: effective?.enabled ? uiMessage('settings.PolicyEngineSettings.yes') : uiMessage('settings.PolicyEngineSettings.no'),
          action: actionMessage(effective?.default_action || policyEngine.value.default_action),
          count: effective?.rule_count ?? rules.length,
        });
      return;
    }

    throw new UiMessageError(validateResponse.data.error || uiMessage('settings.PolicyEngineSettings.invalidPolicyPayload'));
  } catch (err) {
    error.value = formatPolicyApiError(err, uiMessage('settings.PolicyEngineSettings.validationFailed'));
  }
}

async function savePolicy(): Promise<boolean> {
  saving.value = true;
  error.value = null;
  message.value = null;
  validationInfo.value = null;

  try {
    const rules = getRulesForSubmit();

    const payload = {
      policy_engine: {
        enabled: policyEngine.value.enabled,
        default_action: policyEngine.value.default_action,
        rules,
        objects: getPolicyObjectsForSubmit(),
      },
      groups: groups.value,
    };

    const response = await ApiService.updatePolicyDocument(payload);
    if (!response.success) {
      throw new UiMessageError(response.error || uiMessage('settings.PolicyEngineSettings.failedToSavePolicy'));
    }

    const successText = response.message || uiMessage('settings.PolicyEngineSettings.settingsSavedSuccessfully');
    await loadPolicy();
    showSuccessMessage(successText);
    return true;
  } catch (err) {
    error.value = formatPolicyApiError(err, uiMessage('settings.PolicyEngineSettings.failedToSavePolicy'));
    return false;
  } finally {
    saving.value = false;
  }
}

function createGroup() {
  error.value = null;
  message.value = null;

  const friendlyName = newGroup.value.friendly_name.trim();
  if (!friendlyName) {
    error.value = uiMessage('settings.PolicyEngineSettings.groupFriendlyNameIsRequired');
    return;
  }

  const groupList = groups.value[objectKind.value];
  const groupId = ensureUniqueId(
    slugifyDraftId(friendlyName, `${objectKind.value}_group`),
    groupList.map((group) => group.id),
  );

  groupList.push({
    id: groupId,
    friendly_name: friendlyName,
    description: newGroup.value.description.trim() || undefined,
    entries: [],
  });
  selectedGroupId.value = groupId;
  newGroup.value = { friendly_name: '', description: '' };
  validationInfo.value = null;
}

function deleteGroup(groupId: string) {
  error.value = null;
  message.value = null;

  groups.value[objectKind.value] = groups.value[objectKind.value].filter((group) => group.id !== groupId);
  validationInfo.value = null;
}

function addEntry() {
  error.value = null;
  message.value = null;

  if (!selectedGroup.value) {
    error.value = uiMessage('settings.PolicyEngineSettings.selectAGroupFirst');
    return;
  }

  const friendlyName = newEntry.value.friendly_name.trim();
  const value = newEntry.value.value.trim();

  if (!friendlyName || !value) {
    error.value = uiMessage('settings.PolicyEngineSettings.entryFriendlyNameAndValueAreRequired');
    return;
  }

  const entryId = ensureUniqueId(
    slugifyDraftId(friendlyName || value, 'entry'),
    selectedGroup.value.entries.map((entry) => entry.id),
  );

  selectedGroup.value.entries.push({
    id: entryId,
    friendly_name: friendlyName,
    value,
  });
  newEntry.value = { friendly_name: '', value: '' };
  validationInfo.value = null;
}

function removeEntry(entryId: string) {
  error.value = null;
  message.value = null;

  if (!selectedGroup.value) {
    error.value = uiMessage('settings.PolicyEngineSettings.selectAGroupFirst');
    return;
  }

  selectedGroup.value.entries = selectedGroup.value.entries.filter((entry) => entry.id !== entryId);
  validationInfo.value = null;
}

onMounted(loadPolicy);
</script>

<template>
  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="saving"
    :label="t('settings.PolicyEngineSettings.policyEngineSettings')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div class="space-y-6">
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">
          {{ t('settings.PolicyEngineSettings.policyEngine') }}
        </h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">
          {{ t('settings.PolicyEngineSettings.policyAndObjectManagementWithChainedRuleConditions') }}
        </p>
      </div>
    </div>
    <div v-if="error" class="alert-error">
      {{ error }}
    </div>

    <div v-if="message" class="alert-success">
      {{ message }}
    </div>

    <div v-if="validationInfo" class="bg-primary/opacity-light border border-primary/opacity-medium rounded-lg p-3 text-primary text-sm">
      {{ validationInfo }}
    </div>

    <div v-if="loading" class="flex items-center justify-center py-10">
      <Spinner />
      <span class="ml-2 text-content-secondary dark:text-content-muted">{{ t('settings.PolicyEngineSettings.loadingPolicy') }}</span>
    </div>

    <template v-else>
      <div class="cfg-section min-w-0 max-w-full">
        <div class="flex flex-wrap items-center gap-2">
          <button
            class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors"
            :class="activeView === 'policy'
              ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
              : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary'"
            @click="activeView = 'policy'"
          >
            {{ t('settings.PolicyEngineSettings.policy') }}
          </button>
          <button
            class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors"
            :class="activeView === 'objects'
              ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
              : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary'"
            @click="activeView = 'objects'"
          >
            {{ t('settings.PolicyEngineSettings.objects') }}
          </button>
        </div>
      </div>

      <div v-if="activeView === 'policy'" class="space-y-4">
        <div class="cfg-section min-w-0 max-w-full space-y-4">
          <div class="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
            <div class="rounded-xl border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle px-4 py-4 flex items-center justify-between gap-4">
              <div>
                <label class="cfg-label">{{ t('settings.PolicyEngineSettings.policyEngineEnabled') }}</label>
                <p class="mt-1 text-xs text-content-muted">{{ t('settings.PolicyEngineSettings.enablePolicyEnforcementForIncomingPackets') }}</p>
              </div>
              <label class="inline-flex items-center gap-3 rounded-full border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-main dark:bg-surface-900 px-3 py-2 text-sm font-medium text-content-primary shadow-sm">
                <input
                  v-model="policyEngine.enabled"
                  type="checkbox"
                  :disabled="saving"
                  class="h-4 w-4 rounded border-stroke-subtle dark:border-stroke/opacity-medium accent-primary"
                />
                <span>{{ t('settings.PolicyEngineSettings.enablePolicyEnforcement') }}</span>
              </label>
            </div>
            <div class="rounded-xl border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle px-4 py-4 flex flex-col justify-between gap-3">
              <div>
                <label class="cfg-label">{{ t('settings.PolicyEngineSettings.defaultAction') }}</label>
                <p class="mt-1 text-xs text-content-muted">{{ t('settings.PolicyEngineSettings.appliedWhenNoPolicyRuleMatches') }}</p>
              </div>
              <select v-model="policyEngine.default_action" class="cfg-select min-h-11 w-full md:max-w-sm" :disabled="saving">
                <option v-for="opt in actionOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
          </div>

          <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="cfg-label">{{ t('settings.PolicyEngineSettings.policyRules') }}</label>
              <div class="flex flex-wrap items-center gap-2">
                <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" :disabled="saving" @click="openAddRuleModal">
                  {{ t('settings.PolicyEngineSettings.addRule') }}
                </button>
                <button
                  class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm"
                  :disabled="saving"
                  @click="toggleAdvancedJson"
                >
                  {{ useAdvancedJson ? t('settings.PolicyEngineSettings.hideJson') : t('settings.PolicyEngineSettings.advancedJson') }}
                </button>
              </div>
            </div>

            <div class="min-w-0 max-w-full overflow-x-auto rounded-2xl border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-main dark:bg-surface-900 shadow-sm">
              <table class="w-full min-w-[980px] table-fixed text-sm">
                <thead class="bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle backdrop-blur">
                  <tr>
                    <th class="w-16 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.order') }}</th>
                    <th class="w-14 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.on') }}</th>
                    <th class="w-44 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.name') }}</th>
                    <th class="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.logic') }}</th>
                    <th class="w-28 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.action') }}</th>
                    <th class="w-48 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.18em] text-content-muted">{{ t('settings.PolicyEngineSettings.controls') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(rule, idx) in uiRules"
                    :key="`${rule.id}-${idx}`"
                    class="border-t border-stroke-subtle/70 dark:border-stroke/opacity-light odd:bg-background-mute/opacity-medium dark:odd:bg-white/[0.02] hover:bg-primary/opacity-light dark:hover:bg-white/[0.04] transition-colors"
                  >
                    <td class="px-3 py-3 text-xs font-medium text-content-secondary">{{ idx + 1 }}</td>
                    <td class="px-3 py-3">
                      <span
                        class="inline-flex h-5 w-5 items-center justify-center rounded-md border text-[10px] font-semibold"
                        :class="rule.enabled
                          ? 'border-accent-green/opacity-medium bg-accent-green/opacity-light text-accent-green'
                          : 'border-stroke-subtle/70 bg-background-mute text-content-muted dark:border-stroke/opacity-medium dark:bg-white/opacity-subtle dark:text-content-muted'"
                        :title="rule.enabled ? t('settings.PolicyEngineSettings.enabled') : t('settings.PolicyEngineSettings.disabled')"
                      >
                        {{ rule.enabled ? '✓' : '—' }}
                      </span>
                    </td>
                    <td class="px-3 py-3 text-content-primary">
                      <span class="block truncate font-medium" :title="rule.name">{{ rule.name }}</span>
                    </td>
                    <td class="px-3 py-3 text-xs text-content-secondary">
                      <span class="block truncate font-mono leading-5" :title="summarizeRule(rule)">{{ summarizeRule(rule) }}</span>
                    </td>
                    <td class="px-3 py-3">
                      <span
                        class="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold uppercase tracking-wide"
                        :class="actionBadgeClasses(rule.action)"
                        :title="rule.action"
                      >
                        {{ actionLabel(rule.action) }}
                      </span>
                    </td>
                    <td class="px-3 py-3 text-right">
                      <div class="inline-flex flex-wrap items-center justify-end gap-1">
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" :disabled="saving" @click="moveRule(idx, -1)">▲</button>
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" :disabled="saving" @click="moveRule(idx, 1)">▼</button>
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" :disabled="saving" @click="openEditRuleModal(idx)">
                          {{ t('settings.PolicyEngineSettings.edit') }}
                        </button>
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-danger cfg-btn-sm" :disabled="saving" @click="removeRule(idx)">
                          {{ t('settings.PolicyEngineSettings.del') }}
                        </button>
                      </div>
                    </td>
                  </tr>
                  <tr v-if="!uiRules.length">
                    <td colspan="6" class="px-3 py-8 text-center text-xs text-content-muted">{{ t('settings.PolicyEngineSettings.noRulesYetAddYourFirstRule') }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p class="text-xs text-content-muted">
              {{ t('settings.PolicyEngineSettings.rulesAreEvaluatedTopToBottomFirstMatching') }}
            </p>

            <div v-if="useAdvancedJson" class="space-y-2">
              <label class="cfg-label">{{ t('settings.PolicyEngineSettings.advancedJsonEditor') }}</label>
              <textarea
                v-model="rulesJson"
                rows="12"
                spellcheck="false"
                :disabled="saving"
                class="cfg-textarea font-mono text-xs"
                placeholder='[{"id":1,"if":{"all":[{"field":"hop_count","op":"greater_than","value":4}]},"then":{"action":"drop"}}]'
              />
              <div class="flex justify-end">
                <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" :disabled="saving" @click="syncUiFromRulesJson">
                  {{ t('settings.PolicyEngineSettings.applyJsonToTable') }}
                </button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 justify-end">
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary" :disabled="saving" @click="validatePolicy">
              {{ t('settings.PolicyEngineSettings.validate') }}
            </button>
          </div>
        </div>
      </div>

      <div v-else class="space-y-4">
        <div class="cfg-section min-w-0 max-w-full">
          <div class="flex flex-wrap items-center gap-2">
            <button
              class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors"
              :class="objectKind === 'channel_hashes'
                ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
                : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted'"
              @click="objectKind = 'channel_hashes'"
            >
              {{ t('settings.PolicyEngineSettings.channelHashGroups') }}
            </button>
            <button
              class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors"
              :class="objectKind === 'pubkeys'
                ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
                : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted'"
              @click="objectKind = 'pubkeys'"
            >
              {{ t('settings.PolicyEngineSettings.pubkeyGroups') }}
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div class="cfg-section min-w-0 max-w-full lg:col-span-4 space-y-4">
            <div class="flex items-center justify-between">
              <h4 class="text-sm font-semibold text-content-primary">{{ t('settings.PolicyEngineSettings.groups') }}</h4>
              <span class="text-xs text-content-muted">{{ currentGroups.length }} {{ t('settings.PolicyEngineSettings.total') }}</span>
            </div>

            <div class="space-y-2 max-h-[360px] overflow-auto pr-1">
              <button
                v-for="group in currentGroups"
                :key="group.id"
                class="min-h-11 min-w-11 max-w-full w-full text-left rounded-lg border p-3 transition-colors"
                :class="selectedGroupId === group.id
                  ? 'border-primary/opacity-heavy bg-primary/opacity-light'
                  : 'border-stroke-subtle dark:border-stroke/opacity-medium bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light'"
                @click="selectedGroupId = group.id"
              >
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <p class="text-sm font-medium text-content-primary">
                      {{ group.friendly_name }}
                    </p>
                    <p class="text-xs text-content-muted mt-1">{{ group.id }}</p>
                  </div>
                  <span class="text-[11px] text-content-muted">{{ group.entries.length }}</span>
                </div>
              </button>

              <div v-if="!currentGroups.length" class="text-xs text-content-muted py-8 text-center border border-dashed border-stroke-subtle dark:border-stroke/opacity-medium rounded-lg">
                {{ t('settings.PolicyEngineSettings.noGroupsYet') }}
              </div>
            </div>

            <div class="pt-2 border-t border-stroke-subtle dark:border-stroke/opacity-medium space-y-2">
              <h5 class="text-xs font-semibold uppercase tracking-wide text-content-muted">
                {{ t('settings.PolicyEngineSettings.createGroup') }}
              </h5>
              <input
                v-model="newGroup.friendly_name"
                class="cfg-input min-h-11"
                :disabled="saving"
                :placeholder="t('settings.PolicyEngineSettings.friendlyName')"
              />
              <input
                v-model="newGroup.description"
                class="cfg-input min-h-11"
                :disabled="saving"
                :placeholder="t('settings.PolicyEngineSettings.descriptionOptional')"
              />
              <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary w-full" :disabled="saving" @click="createGroup">
                {{ t('settings.PolicyEngineSettings.addGroup') }}
              </button>
            </div>
          </div>

          <div class="cfg-section min-w-0 max-w-full lg:col-span-8 space-y-4">
            <div class="flex items-center justify-between">
              <h4 class="text-sm font-semibold text-content-primary">
                {{ selectedGroup ? selectedGroup.friendly_name : t('settings.PolicyEngineSettings.entries') }}
              </h4>
              <button
                v-if="selectedGroup"
                class="min-h-11 min-w-11 max-w-full cfg-btn-danger cfg-btn-sm"
                :disabled="saving"
                @click="deleteGroup(selectedGroup.id)"
              >
                {{ t('settings.PolicyEngineSettings.deleteGroup') }}
              </button>
            </div>

            <div v-if="selectedGroup" class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium">
              <table class="w-full text-sm">
                <thead class="bg-background-mute dark:bg-white/opacity-subtle">
                  <tr>
                    <th class="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.name') }}</th>
                    <th class="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.value') }}</th>
                    <th class="text-right px-3 py-2 text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.actions') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="entry in selectedGroup.entries" :key="entry.id" class="border-t border-stroke-subtle dark:border-stroke/opacity-light">
                    <td class="px-3 py-2 text-content-primary">{{ entry.friendly_name }}</td>
                    <td class="px-3 py-2 font-mono text-xs text-content-secondary">{{ entry.value }}</td>
                    <td class="px-3 py-2 text-right">
                      <button
                        class="min-h-11 min-w-11 max-w-full cfg-btn-danger cfg-btn-sm"
                        :disabled="saving"
                        @click="removeEntry(entry.id)"
                      >
                        {{ t('settings.PolicyEngineSettings.remove') }}
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!selectedGroup.entries.length">
                    <td colspan="3" class="px-3 py-8 text-center text-xs text-content-muted">{{ t('settings.PolicyEngineSettings.noEntriesInThisGroup') }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-else class="text-xs text-content-muted py-8 text-center border border-dashed border-stroke-subtle dark:border-stroke/opacity-medium rounded-lg">
              {{ t('settings.PolicyEngineSettings.selectAGroupToManageEntries') }}
            </div>

            <div class="pt-2 border-t border-stroke-subtle dark:border-stroke/opacity-medium space-y-2" v-if="selectedGroup">
              <h5 class="text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.addEntry') }}</h5>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input
                  v-model="newEntry.friendly_name"
                  class="cfg-input min-h-11"
                  :disabled="saving"
                  :placeholder="t('settings.PolicyEngineSettings.friendlyName')"
                />
                <input
                  v-model="newEntry.value"
                  class="cfg-input min-h-11 font-mono"
                  :disabled="saving"
                  :placeholder="objectKind === 'channel_hashes' ? '0x...' : '0xaabbccdd'"
                />
              </div>
              <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary" :disabled="saving" @click="addEntry">
                {{ t('settings.PolicyEngineSettings.addEntry') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <div
      v-if="showRuleModal && ruleDraft"
      class="modal-backdrop"
      @click.self="closeRuleModal"
    >
      <div class="bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] p-5 max-w-5xl w-full max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-2xl space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="text-lg font-semibold text-content-primary">
              {{ editingRuleIndex === null ? t('settings.PolicyEngineSettings.addPolicyRule') : t('settings.PolicyEngineSettings.editPolicyRule') }}
            </h3>
            <p class="text-xs text-content-muted mt-1">
              {{ t('settings.PolicyEngineSettings.chooseMatchLogicThenAddOneOrMore') }} {{ ruleDraft.matchMode === 'all' ? t('settings.PolicyEngineSettings.all') : t('settings.PolicyEngineSettings.any') }} {{ t('settings.PolicyEngineSettings.conditionsMustMatch') }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              class="min-h-11 min-w-11 max-w-full w-7 h-7 rounded-full border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary hover:bg-background-mute dark:hover:bg-white/opacity-light text-sm font-semibold"
              :class="showLogicMatrix ? 'bg-primary/opacity-light text-primary border-primary/opacity-heavy' : ''"
              :title="t('settings.PolicyEngineSettings.matchFieldLogicMatrix')"
              @click="showLogicMatrix = !showLogicMatrix"
            >
              i
            </button>
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" @click="closeRuleModal">
              {{ t('settings.PolicyEngineSettings.close') }}
            </button>
          </div>
        </div>

        <div
          v-if="showLogicMatrix"
          class="rounded-lg border border-primary/opacity-medium bg-primary/opacity-light p-3 space-y-2"
        >
          <div class="flex items-center justify-between">
            <h4 class="text-sm font-semibold text-content-primary">
              {{ t('settings.PolicyEngineSettings.matchFieldLogicMatrix') }}
            </h4>
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" @click="showLogicMatrix = false">
              {{ t('settings.PolicyEngineSettings.hide') }}
            </button>
          </div>
          <div class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium">
            <table class="w-full min-w-[840px] text-xs">
              <thead class="bg-background-mute dark:bg-white/opacity-subtle">
                <tr>
                  <th class="px-2 py-2 text-left font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.field') }}</th>
                  <th class="px-2 py-2 text-left font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.valueTypes') }}</th>
                  <th class="px-2 py-2 text-left font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.operators') }}</th>
                  <th class="px-2 py-2 text-left font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.groupSources') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="f in fieldDefinitions" :key="f.value" class="border-t border-stroke-subtle dark:border-stroke/opacity-light">
                  <td class="px-2 py-1.5">{{ f.label }}</td>
                  <td class="px-2 py-1.5">{{ f.valueTypes.map((value) => t(`settings.PolicyEngineSettings.type_${value}`)).join(', ') }}</td>
                  <td class="px-2 py-1.5">{{ f.operators.map(operatorLabel).join(', ') }}</td>
                  <td class="px-2 py-1.5">{{ f.groupKinds?.map((value) => t(`settings.PolicyEngineSettings.type_${value}`)).join(', ') || t('settings.PolicyEngineSettings.none') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="ruleModalError" class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-2 text-accent-red text-xs">
          {{ ruleModalError }}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div class="md:col-span-2">
            <label class="cfg-label">{{ t('settings.PolicyEngineSettings.ruleName') }}</label>
            <input v-model="ruleDraft.name" class="cfg-input min-h-11 mt-1" :placeholder="t('settings.PolicyEngineSettings.blockNoisyChannelRoute')" />
          </div>
          <div>
            <label class="cfg-label">{{ t('settings.PolicyEngineSettings.matchLogic') }}</label>
            <select v-model="ruleDraft.matchMode" class="cfg-select min-h-11 mt-1">
              <option value="all">{{ t('settings.PolicyEngineSettings.allConditionsAnd') }}</option>
              <option value="any">{{ t('settings.PolicyEngineSettings.anyConditionOr') }}</option>
            </select>
          </div>
          <div>
            <label class="cfg-label">{{ t('settings.PolicyEngineSettings.action') }}</label>
            <select v-model="ruleDraft.action" class="cfg-select min-h-11 mt-1">
              <option v-for="opt in actionOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
        </div>

        <label class="inline-flex items-center gap-2 text-sm text-content-primary">
          <input v-model="ruleDraft.enabled" type="checkbox" />
          {{ t('settings.PolicyEngineSettings.ruleEnabled') }}
        </label>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-sm font-semibold text-content-primary">{{ t('settings.PolicyEngineSettings.conditions') }}</h4>
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm" @click="addDraftCondition">
              {{ t('settings.PolicyEngineSettings.addCondition') }}
            </button>
          </div>

          <div
            v-if="getChannelBodyGuardWarning(ruleDraft)"
            class="rounded-lg border border-accent-amber/opacity-medium bg-accent-amber/opacity-light px-3 py-2 text-xs text-accent-amber"
          >
            {{ getChannelBodyGuardWarning(ruleDraft) }}
          </div>

          <div class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium">
            <table class="w-full min-w-[980px] text-sm">
              <thead class="bg-background-mute dark:bg-white/opacity-subtle">
                <tr>
                  <th class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.drag') }}</th>
                  <th class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.field') }}</th>
                  <th class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.operator') }}</th>
                  <th v-if="hasAnyGroupSource" class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.source') }}</th>
                  <th class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.value') }}</th>
                  <th class="px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.type') }}</th>
                  <th class="px-2 py-2 text-right text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.action') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(cond, cIdx) in ruleDraft.conditions"
                  :key="cond.id"
                  class="border-t border-stroke-subtle dark:border-stroke/opacity-light transition-colors"
                  :class="{
                    'opacity-60': draggingConditionIndex === cIdx,
                    '!border-t-2 !border-primary': dropInsertIndex === cIdx && draggingConditionIndex !== null,
                  }"
                  @dragover="onConditionDragOver(cIdx, $event)"
                  @drop="onConditionDrop($event)"
                >
                  <td class="px-2 py-2 w-[58px]">
                    <button
                      type="button"
                      draggable="true"
                      class="min-h-11 min-w-11 max-w-full h-8 w-8 inline-flex items-center justify-center rounded border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:bg-background-mute dark:hover:bg-white/opacity-light cursor-grab active:cursor-grabbing"
                      :title="t('settings.PolicyEngineSettings.dragToReorder')"
                      @dragstart="onConditionDragStart(cIdx, $event)"
                      @dragend="onConditionDragEnd"
                    >
                      ☰
                    </button>
                  </td>
                  <td class="px-2 py-2 min-w-[170px]">
                    <select v-model="cond.field" class="cfg-select min-h-11 h-8 text-xs" @change="onDraftConditionFieldChange(cond)">
                      <option v-for="f in fieldDefinitions" :key="f.value" :value="f.value">{{ f.label }}</option>
                    </select>
                  </td>
                  <td class="px-2 py-2 min-w-[160px]">
                    <select v-model="cond.op" class="cfg-select min-h-11 h-8 text-xs">
                      <option v-for="op in getAllowedOperators(cond.field)" :key="op" :value="op">{{ operatorLabel(op) }}</option>
                    </select>
                  </td>
                  <td v-if="hasAnyGroupSource" class="px-2 py-2 min-w-[140px]">
                    <select v-model="cond.valueSource" class="cfg-select min-h-11 h-8 text-xs" :disabled="!supportsGroupSource(cond.field)">
                      <option value="literal">{{ t('settings.PolicyEngineSettings.literal') }}</option>
                      <option v-if="supportsGroupSource(cond.field)" value="group">{{ t('settings.PolicyEngineSettings.group') }}</option>
                    </select>
                  </td>
                  <td class="px-2 py-2 min-w-[230px]">
                    <template v-if="hasAnyGroupSource && cond.valueSource === 'group' && supportsGroupSource(cond.field)">
                      <div class="grid grid-cols-2 gap-1">
                        <select v-model="cond.groupKind" class="cfg-select min-h-11 h-8 text-xs">
                          <option v-for="kind in getAllowedGroupKinds(cond.field)" :key="kind" :value="kind">{{ t(`settings.PolicyEngineSettings.type_${kind}`) }}</option>
                        </select>
                        <select v-model="cond.groupId" class="cfg-select min-h-11 h-8 text-xs">
                          <option v-for="g in getGroupsByKind(cond.groupKind)" :key="g.id" :value="g.id">{{ g.friendly_name }}</option>
                        </select>
                      </div>
                    </template>
                    <div v-else class="space-y-1">
                      <select
                        v-if="getLiteralLookupOptions(cond).length"
                        class="cfg-select min-h-11 h-8 text-xs"
                        @change="applyLookupValue(cond, String(($event.target as HTMLSelectElement).value))"
                      >
                        <option value="">{{ t('settings.PolicyEngineSettings.lookupValue') }}</option>
                        <option
                          v-for="opt in getLiteralLookupOptions(cond)"
                          :key="`${cond.id}-${opt.value}`"
                          :value="opt.value"
                        >
                          {{ opt.label }}
                        </option>
                      </select>
                      <textarea
                        v-if="useMultilineLiteralInput(cond)"
                        v-model="cond.value"
                        class="cfg-input min-h-11 min-h-[72px] text-xs font-mono py-2"
                        :placeholder="getLiteralPlaceholder(cond)"
                      />
                      <input
                        v-else
                        v-model="cond.value"
                        class="cfg-input min-h-11 h-8 text-xs font-mono"
                        :placeholder="getLiteralPlaceholder(cond)"
                      />
                      <p v-if="isPathHashesField(cond.field)" class="text-[11px] text-content-muted">
                        {{ t('settings.PolicyEngineSettings.useHexOnlyAllHashesInOneCondition') }}
                      </p>
                    </div>
                  </td>
                  <td class="px-2 py-2 min-w-[110px]">
                    <select v-model="cond.valueType" class="cfg-select min-h-11 h-8 text-xs" :disabled="hasAnyGroupSource && cond.valueSource === 'group'">
                      <option v-for="vt in getAllowedValueTypes(cond.field)" :key="vt" :value="vt">{{ t(`settings.PolicyEngineSettings.type_${vt}`) }}</option>
                    </select>
                  </td>
                  <td class="px-2 py-2 text-right">
                    <div class="inline-flex items-center gap-1">
                      <button
                        class="min-h-11 min-w-11 max-w-full text-xs px-2 py-1 rounded border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:bg-background-mute dark:hover:bg-white/opacity-light disabled:opacity-40"
                        :disabled="cIdx === 0"
                        :title="t('settings.PolicyEngineSettings.moveConditionUp')"
                        :aria-label="t('settings.PolicyEngineSettings.moveConditionUp')"
                        @click="moveDraftCondition(cIdx, -1)"
                      >
                        ▲
                      </button>
                      <button
                        class="min-h-11 min-w-11 max-w-full text-xs px-2 py-1 rounded border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:bg-background-mute dark:hover:bg-white/opacity-light disabled:opacity-40"
                        :disabled="cIdx === ruleDraft.conditions.length - 1"
                        :title="t('settings.PolicyEngineSettings.moveConditionDown')"
                        :aria-label="t('settings.PolicyEngineSettings.moveConditionDown')"
                        @click="moveDraftCondition(cIdx, 1)"
                      >
                        ▼
                      </button>
                      <button class="min-h-11 min-w-11 max-w-full cfg-btn-danger cfg-btn-sm" @click="removeDraftCondition(cIdx)">
                        {{ t('settings.PolicyEngineSettings.del') }}
                      </button>
                    </div>
                  </td>
                </tr>
                <tr
                  v-if="draggingConditionIndex !== null && dropInsertIndex === ruleDraft.conditions.length"
                  class="border-t-2 border-primary"
                  @dragover.prevent
                  @drop="onConditionDrop($event)"
                >
                  <td :colspan="conditionTableColspan" class="px-2 py-0">
                    <div class="h-0" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary" @click="closeRuleModal">{{ t('settings.PolicyEngineSettings.cancel') }}</button>
          <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary" @click="saveRuleModal">{{ t('settings.PolicyEngineSettings.saveRule') }}</button>
        </div>
      </div>
    </div>

    <SaveBar
      :changes="draftChanges"
      :saving="saving"
      @save="savePolicy"
      @discard="cancelEditing"
    />
  </div>
</template>
