<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, LoaderCircle, Play, Plus, Trash2 } from '@lucide/vue';
import { useUiMessageRef, uiMessage, UiMessageError, type ScreenMessage } from '@/composables/useScreenMessages';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import ApiService from '@/utils/api';
import { pendingPacketRule } from '@/utils/packetPolicyDraft';
import type {
  PolicyDocumentData,
  PolicyPreviewResult,
  PolicyEngineConfig,
  PolicyGroup,
  PolicyGroupKind,
  PolicyGroups,
} from '@/types/api';
import Spinner from '@/components/ui/Spinner.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { useDialogFocus } from '@/composables/useDialogFocus';

const { t, locale } = useI18n();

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
  | 'ends_with'
  | 'matches_regex'
  | 'not_matches_regex';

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

const TEXT_OPERATORS: RuleOperator[] = [
  'contains',
  'starts_with',
  'ends_with',
  'equals',
  'not_equals',
  'matches_regex',
  'not_matches_regex',
];

const loading = ref(false);
const isEditing = ref(false);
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
const packetDraftNotice = ref(false);
const ruleModalRef = ref<HTMLElement | null>(null);
const ruleModalHeadingRef = ref<HTMLElement | null>(null);
useDialogFocus(showRuleModal, ruleModalRef, closeRuleModal, ruleModalHeadingRef);
const editingRuleIndex = ref<number | null>(null);
const ruleDraft = ref<UiRule | null>(null);
const expandedConditionId = ref<number | null>(null);
const customValueConditions = ref(new Set<number>());
const ruleModalError = useUiMessageRef(t, null);
const previewHours = ref('1');
const previewRunning = ref(false);
const previewResult = ref<PolicyPreviewResult | null>(null);
const previewError = useUiMessageRef(t, null);
let previewSequence = 0;
const previewUnsupported = computed(() => ruleDraft.value?.conditions
  .filter((c) => ['mode', 'local_transmission'].includes(c.field)).map((c) => fieldLabel(c.field)).join(', ') || '');
watch([ruleDraft, groups, previewHours, () => policyEngine.value.objects], () => {
  previewResult.value = null;
  previewError.value = null;
}, { deep: true });

function resetPreview() {
  previewSequence++;
  previewRunning.value = false;
  previewResult.value = null;
  previewError.value = null;
}

function previewSignature() {
  return JSON.stringify([ruleDraft.value, groups.value, previewHours.value, policyEngine.value.objects]);
}

function previewNumber(value: number): string {
  return new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value);
}

function previewConditionLabel(index: number): string {
  const condition = ruleDraft.value?.conditions[index];
  return condition ? `${fieldLabel(condition.field)} ${operatorLabel(condition.op, condition.field)} ${conditionValueLabel(condition)}` : '—';
}

function previewPacketLabel(field: string, value: number): string {
  return conditionValueOptions({ ...makeCondition(0), field }).find(option => option.value === String(value))?.label || String(value);
}

function previewActualLabel(index: number, actual: unknown): string {
  const condition = ruleDraft.value?.conditions[index];
  if (Array.isArray(actual)) return actual.join(' → ');
  if (actual == null) return '—';
  if (condition?.field === 'channel_hash' && typeof actual === 'number') {
    return `0x${actual.toString(16).padStart(2, '0').toUpperCase()} (${actual})`;
  }
  const preset = condition && conditionValueOptions(condition).find(option => option.value === String(actual));
  return preset ? `${preset.label} (${actual})` : `${actual}${condition ? ` ${conditionUnit(condition.field)}`.trimEnd() : ''}`;
}

async function previewRule() {
  if (!ruleDraft.value || previewRunning.value) return;
  const sequence = ++previewSequence;
  const signature = previewSignature();
  previewRunning.value = true;
  previewResult.value = null;
  previewError.value = null;
  try {
    const hours = Number(previewHours.value.replace(',', '.'));
    if (!Number.isFinite(hours) || hours < 0.25 || hours > 168) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.previewRange'));
    }
    const response = await ApiService.previewPolicyRule({
      rule: uiToRule(ruleDraft.value, editingRuleIndex.value || 0), hours,
      objects: policyEngine.value.objects, groups: groups.value,
    });
    if (sequence !== previewSequence || signature !== previewSignature()) return;
    if (!response.success || !response.data) throw new Error(response.error || t('settings.PolicyEngineSettings.previewFailed'));
    previewResult.value = response.data;
  } catch (error) {
    if (sequence === previewSequence && signature === previewSignature()) {
      previewError.value = error instanceof UiMessageError ? error.uiMessage : error instanceof Error ? error.message : uiMessage('settings.PolicyEngineSettings.previewFailed');
    }
  } finally {
    if (sequence === previewSequence) previewRunning.value = false;
  }
}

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
  { label: t('settings.PolicyEngineSettings.matchesRegex'), value: 'matches_regex' },
  { label: t('settings.PolicyEngineSettings.notMatchesRegex'), value: 'not_matches_regex' },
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
    operators: ['contains', 'intersects', 'equals'],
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
    operators: TEXT_OPERATORS,
  },
  {
    value: 'channel_sender',
    label: t('settings.PolicyEngineSettings.channelSender'),
    valueTypes: ['string'],
    operators: TEXT_OPERATORS,
  },
  {
    value: 'payload_hex',
    label: t('settings.PolicyEngineSettings.payloadHex'),
    valueTypes: ['string'],
    operators: TEXT_OPERATORS,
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

const conditionFieldGroups = computed(() => [
  { label: t('settings.PolicyEngineSettings.packetFields'), fields: ['payload_type', 'payload_length', 'payload_hex', 'mode', 'local_transmission'] },
  { label: t('settings.PolicyEngineSettings.routingFields'), fields: ['route_type', 'path_hash_size', 'hop_count', 'path_hashes', 'transport_code_0', 'transport_code_1'] },
  { label: t('settings.PolicyEngineSettings.signalFields'), fields: ['rssi', 'snr'] },
  { label: t('settings.PolicyEngineSettings.channelFields'), fields: ['channel_hash', 'channel_decryptable', 'channel_message_body', 'channel_sender'] },
].map((group) => ({ ...group, fields: group.fields.map((key) => fieldByKey.value[key]).filter((field): field is FieldDefinition => Boolean(field)) })));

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

function startEditing() {
  message.value = null;
  error.value = null;
  validationInfo.value = null;
  isEditing.value = true;
}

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
  isEditing.value = false;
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

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } = useUnsavedChanges(
  isEditing,
  saving,
  cancelEditing,
  async () => savePolicy(),
);

defineExpose({ requestLeave, isEditing });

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

function operatorLabel(value: RuleOperator, field?: string): string {
  if (field === 'path_hashes' && value === 'equals') return t('settings.PolicyEngineSettings.exactOrderedPath');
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

function conditionValueOptions(condition: UiCondition): LookupOption[] {
  if (isRegexOperator(condition.op)) return [];
  if (condition.valueType === 'boolean') {
    return [
      { label: t('settings.PolicyEngineSettings.yes'), value: 'true' },
      { label: t('settings.PolicyEngineSettings.no'), value: 'false' },
    ];
  }
  return getLiteralLookupOptions(condition).map((option) => ({
    ...option, label: option.label.replace(/^\d+\s*-\s*/, ''),
  }));
}

function useConditionValueSelect(condition: UiCondition): boolean {
  return conditionValueOptions(condition).length > 0 && !customValueConditions.value.has(condition.id);
}

function compactOperatorLabel(op: RuleOperator, field?: string): string {
  if (field === 'path_hashes' && op === 'equals') return operatorLabel(op, field);
  const keys: Partial<Record<RuleOperator, string>> = {
    equals: 'isValue', not_equals: 'isNotValue', greater_than: 'aboveValue',
    greater_or_equal: 'atLeastValue', less_than: 'belowValue', less_or_equal: 'atMostValue',
  };
  return keys[op] ? t(`settings.PolicyEngineSettings.${keys[op]}`) : operatorLabel(op);
}

function conditionValueLabel(condition: UiCondition): string {
  if (isPathHashesField(condition.field) && condition.op === 'equals') {
    return condition.value.trim() ? condition.value.trim().split(/[\s,]+/).join(' → ') : t('settings.PolicyEngineSettings.emptyOrderedPath');
  }
  if (condition.valueSource === 'group') {
    return getGroupsByKind(condition.groupKind).find((group) => group.id === condition.groupId)?.friendly_name
      || t('settings.PolicyEngineSettings.chooseGroup');
  }
  return conditionValueOptions(condition).find((option) => option.value === condition.value)?.label
    || condition.value || t('settings.PolicyEngineSettings.chooseValue');
}

function conditionUnit(field: string): string {
  if (field === 'rssi') return 'dBm';
  if (field === 'snr') return 'dB';
  if (field === 'payload_length') return t('settings.PolicyEngineSettings.bytesUnit');
  return '';
}

function compactValueRow(condition: UiCondition): boolean {
  return condition.valueSource === 'literal' && !useMultilineLiteralInput(condition)
    && (condition.valueType === 'boolean' || (condition.valueType === 'number' && !conditionValueOptions(condition).length));
}

function isPathHashesField(field: string): boolean {
  return field === 'path_hashes';
}

function isRegexOperator(op: RuleOperator): boolean {
  return op === 'matches_regex' || op === 'not_matches_regex';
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
  // Whitespace is significant in a pattern; the backend validates the syntax.
  if (isRegexOperator(condition.op)) return condition.value;
  const trimmed = condition.value.trim();
  if (isPathHashesField(condition.field)) {
    if (condition.op === 'equals' && !trimmed) return [];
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
    if (condition.op === 'equals') return t('settings.PolicyEngineSettings.orderedPathPlaceholder');
    if (condition.op === 'contains') {
      return t('settings.PolicyEngineSettings.singleHashEG0x420x0042Or0x000042');
    }
    return t('settings.PolicyEngineSettings.oneHashPerLineOrCommaSeparatedAll');
  }
  if (isChannelHashField(condition.field)) {
    return t('settings.PolicyEngineSettings.label1ByteChannelHash0x11OrFullChannel');
  }
  if (isRegexOperator(condition.op)) {
    return '(?i)\\b(spam|test)\\b';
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
    const isGroupRef = !isRegexOperator(op) && typeof rawValue === 'string' && rawValue.startsWith('@');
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

function getRulesForSubmit(): Array<Record<string, unknown>> {
  if (useAdvancedJson.value) {
    return normalizeRulesFromEditor();
  }
  return uiRules.value.map((rule, idx) => uiToRule(rule, idx));
}

function summarizeCondition(condition: UiCondition): string {
  if (isPathHashesField(condition.field) && condition.op === 'equals') {
    return `${fieldLabel(condition.field)} ${operatorLabel(condition.op, condition.field)} ${conditionValueLabel(condition)}`;
  }
  if (condition.valueSource === 'group') {
    return t('settings.PolicyEngineSettings.valueValueValueValue', { p0: fieldLabel(condition.field), p1: operatorLabel(condition.op, condition.field), p2: condition.groupKind, p3: condition.groupId || t('settings.PolicyEngineSettings.unset') });
  }
  if (isPathHashesField(condition.field)) {
    const count = condition.value
      .split(/[\s,]+/)
      .map((token) => token.trim())
      .filter(Boolean).length;
    return t('settings.PolicyEngineSettings.hashSummary', { field: fieldLabel(condition.field), operator: operatorLabel(condition.op, condition.field), count });
  }
  return t('settings.PolicyEngineSettings.valueValueValue', { p0: fieldLabel(condition.field), p1: operatorLabel(condition.op, condition.field), p2: condition.value });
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
  packetDraftNotice.value = false;
  resetPreview();
  editingRuleIndex.value = null;
  ruleDraft.value = makeRule(nextRuleId());
  expandedConditionId.value = ruleDraft.value.conditions[0]?.id ?? null;
  customValueConditions.value.clear();
  ruleModalError.value = null;
  showRuleModal.value = true;
}

function openEditRuleModal(index: number) {
  packetDraftNotice.value = false;
  resetPreview();
  const existing = uiRules.value[index];
  if (!existing) return;
  editingRuleIndex.value = index;
  ruleDraft.value = JSON.parse(JSON.stringify(existing)) as UiRule;
  expandedConditionId.value = ruleDraft.value.conditions[0]?.id ?? null;
  customValueConditions.value.clear();
  ruleModalError.value = null;
  showRuleModal.value = true;
}

function openPendingPacketRule() {
  if (loading.value || error.value || !pendingPacketRule.value || showRuleModal.value) return;
  startEditing();
  openAddRuleModal();
  ruleDraft.value = ruleToUi({ ...pendingPacketRule.value, id: nextRuleId() }, uiRules.value.length);
  expandedConditionId.value = ruleDraft.value.conditions[0]?.id ?? null;
  packetDraftNotice.value = true;
  pendingPacketRule.value = null;
}
watch([pendingPacketRule, loading], openPendingPacketRule, { flush: 'post' });

function closeRuleModal() {
  resetPreview();
  showRuleModal.value = false;
  packetDraftNotice.value = false;
  ruleDraft.value = null;
  expandedConditionId.value = null;
  customValueConditions.value.clear();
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
  expandedConditionId.value = cond.id;
  nextTick(() => {
    const toggle = document.getElementById(`policy-condition-toggle-${cond.id}`);
    toggle?.focus({ preventScroll: true });
    toggle?.scrollIntoView?.({ block: 'nearest' });
  });
}

function removeDraftCondition(index: number) {
  if (!ruleDraft.value) return;
  if (ruleDraft.value.conditions.length <= 1) return;
  const [removed] = ruleDraft.value.conditions.splice(index, 1);
  if (removed) customValueConditions.value.delete(removed.id);
  if (removed?.id === expandedConditionId.value) {
    expandedConditionId.value = ruleDraft.value.conditions[Math.min(index, ruleDraft.value.conditions.length - 1)]?.id ?? null;
    nextTick(() => document.getElementById(`policy-condition-toggle-${expandedConditionId.value}`)?.focus({ preventScroll: true }));
  }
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
  customValueConditions.value.delete(condition.id);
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
  let validatingConditionId: number | null = null;

  try {
    if (!ruleDraft.value.name.trim()) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.ruleNameIsRequired'));
    }
    if (!ruleDraft.value.conditions.length) {
      throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.atLeastOneConditionIsRequired'));
    }

    for (const cond of ruleDraft.value.conditions) {
      validatingConditionId = cond.id;
      applyFieldConstraints(cond);
      if (cond.valueSource === 'group') {
        if (!cond.groupKind || !cond.groupId) {
          throw new UiMessageError(uiMessage('settings.PolicyEngineSettings.selectAGroupForValue', { p0: fieldMessage(cond.field) }));
        }
      } else {
        if (!cond.value.trim() && !(isPathHashesField(cond.field) && cond.op === 'equals')) {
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
    if (validatingConditionId !== null) expandedConditionId.value = validatingConditionId;
    nextTick(() => {
      const input = document.getElementById(validatingConditionId === null ? 'policy-rule-name' : `condition-value-${validatingConditionId}`);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView?.({ block: 'nearest' });
    });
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
    isEditing.value = false;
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

  <div class="cfg-panel policy-settings">
    <div class="cfg-page-heading">
      <div class="min-w-0 cfg-heading-copy">
        <h2 class="cfg-section-title">
          {{ t('settings.PolicyEngineSettings.policyEngine') }}
        </h2>
        <p class="cfg-section-description">
          {{ t('settings.PolicyEngineSettings.policyAndObjectManagementWithChainedRuleConditions') }}
        </p>
      </div>
      <div class="flex flex-wrap max-w-full items-center gap-2 cfg-heading-actions">
        <button
          v-if="!isEditing"
          class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
          :disabled="loading"
          @click="startEditing"
        >
          {{ t('settings.PolicyEngineSettings.editSettings') }}
        </button>
        <template v-else>
          <button
            class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
            :disabled="saving"
            @click="cancelEditing"
          >
            {{ t('settings.PolicyEngineSettings.cancel') }}
          </button>
          <button
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
            :disabled="saving"
            @click="savePolicy"
          >
            {{ saving ? t('settings.PolicyEngineSettings.saving') : t('settings.PolicyEngineSettings.saveChanges') }}
          </button>
        </template>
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
        <div class="policy-tabs flex flex-wrap items-center gap-2">
          <button
            class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors ui-action-compact"
            :class="activeView === 'policy'
              ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
              : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary'"
            @click="activeView = 'policy'"
          >
            {{ t('settings.PolicyEngineSettings.policy') }}
          </button>
          <button
            class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors ui-action-compact"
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
            <div class="policy-enable-card rounded-xl border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle px-4 py-4 flex items-center justify-between gap-4">
              <div>
                <label class="cfg-label">{{ t('settings.PolicyEngineSettings.policyEngineEnabled') }}</label>
                <p class="mt-1 text-xs text-content-muted">{{ t('settings.PolicyEngineSettings.enablePolicyEnforcementForIncomingPackets') }}</p>
              </div>
              <label class="inline-flex items-center gap-3 rounded-full border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-main dark:bg-surface-900 px-3 py-2 text-sm font-medium text-content-primary shadow-sm">
                <input
                  v-model="policyEngine.enabled"
                  type="checkbox"
                  :disabled="!isEditing || saving"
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
              <select v-model="policyEngine.default_action" class="cfg-select min-h-11 w-full md:max-w-sm" :disabled="!isEditing || saving">
                <option v-for="opt in actionOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
          </div>

          <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="cfg-label">{{ t('settings.PolicyEngineSettings.policyRules') }}</label>
              <div class="flex flex-wrap items-center gap-2">
                <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs ui-action-compact" :disabled="!isEditing || saving" @click="openAddRuleModal">{{ t('settings.PolicyEngineSettings.addRule') }}</button>
                <button
                  class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs ui-action-compact"
                  :disabled="saving"
                  @click="useAdvancedJson = !useAdvancedJson"
                >
                  {{ useAdvancedJson ? t('settings.PolicyEngineSettings.hideJson') : t('settings.PolicyEngineSettings.advancedJson') }}
                </button>
              </div>
            </div>

            <div class="policy-table-wrap min-w-0 max-w-full overflow-x-auto rounded-2xl border border-stroke-subtle dark:border-stroke/opacity-medium bg-background-main dark:bg-surface-900 shadow-sm">
              <table role="table" :aria-label="t('settings.PolicyEngineSettings.policyRules')" class="policy-rules-table w-full min-w-[980px] table-fixed text-sm">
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
                    <td class="policy-rule-order px-3 py-3 text-xs font-medium text-content-secondary" :data-label="t('settings.PolicyEngineSettings.order')">{{ idx + 1 }}</td>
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
                      <span class="policy-mobile-status">{{ rule.enabled ? t('settings.PolicyEngineSettings.enabled') : t('settings.PolicyEngineSettings.disabled') }}</span>
                    </td>
                    <td class="px-3 py-3 text-content-primary">
                      <span class="block truncate font-medium" :title="rule.name">{{ rule.name }}</span>
                    </td>
                    <td class="px-3 py-3 text-xs text-content-secondary" :data-label="t('settings.PolicyEngineSettings.logic')">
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
                      <div class="policy-rule-controls inline-flex flex-wrap items-center justify-end gap-1">
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs px-2 py-1 ui-action-compact" :aria-label="t('settings.PolicyEngineSettings.moveRuleUp')" :disabled="!isEditing || saving || idx === 0" @click="moveRule(idx, -1)">▲</button>
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs px-2 py-1 ui-action-compact" :aria-label="t('settings.PolicyEngineSettings.moveRuleDown')" :disabled="!isEditing || saving || idx === uiRules.length - 1" @click="moveRule(idx, 1)">▼</button>
                        <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs px-2 py-1 ui-action-compact" :disabled="!isEditing || saving" @click="openEditRuleModal(idx)">{{ t('settings.PolicyEngineSettings.edit') }}</button>
                        <button class="policy-rule-delete min-h-11 min-w-11 max-w-full text-xs px-2 py-1 rounded border border-accent-red/opacity-heavy text-accent-red hover:bg-accent-red/opacity-light disabled:opacity-40 ui-action-compact" :aria-label="`${t('settings.PolicyEngineSettings.del')}: ${rule.name}`" :disabled="!isEditing || saving" @click="removeRule(idx)">
                          <Trash2 class="policy-delete-icon h-4 w-4" aria-hidden="true" />
                          <span class="policy-delete-label">{{ t('settings.PolicyEngineSettings.del') }}</span>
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
                :disabled="!isEditing || saving"
                class="cfg-textarea font-mono text-xs"
                placeholder='[{"id":1,"if":{"all":[{"field":"hop_count","op":"greater_than","value":4}]},"then":{"action":"drop"}}]'
              />
              <div class="flex justify-end">
                <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs ui-action-compact" :disabled="!isEditing || saving" @click="syncUiFromRulesJson">{{ t('settings.PolicyEngineSettings.applyJsonToTable') }}</button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 justify-end">
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary" :disabled="saving || !isEditing" @click="validatePolicy">{{ t('settings.PolicyEngineSettings.validate') }}</button>
          </div>
        </div>
      </div>

      <div v-else class="space-y-4">
        <div class="cfg-section min-w-0 max-w-full">
          <div class="flex flex-wrap items-center gap-2">
            <button
              class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors ui-action-compact"
              :class="objectKind === 'channel_hashes'
                ? 'border-primary/opacity-heavy text-primary bg-primary/opacity-light'
                : 'border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted'"
              @click="objectKind = 'channel_hashes'"
            >
              {{ t('settings.PolicyEngineSettings.channelHashGroups') }}
            </button>
            <button
              class="min-h-11 min-w-11 max-w-full px-3 py-1.5 text-xs sm:text-sm rounded-md border transition-colors ui-action-compact"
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

            <div class="space-y-2 lg:max-h-[360px] lg:overflow-auto lg:pr-1">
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
              <h5 class="text-xs font-semibold uppercase tracking-wide text-content-muted">{{ t('settings.PolicyEngineSettings.createGroup') }}</h5>
              <input v-model="newGroup.friendly_name" class="cfg-input min-h-11" :disabled="!isEditing || saving" :placeholder="t('settings.PolicyEngineSettings.friendlyName')" />
              <input v-model="newGroup.description" class="cfg-input min-h-11" :disabled="!isEditing || saving" :placeholder="t('settings.PolicyEngineSettings.descriptionOptional')" />
              <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary w-full" :disabled="!isEditing || saving" @click="createGroup">{{ t('settings.PolicyEngineSettings.addGroup') }}</button>
            </div>
          </div>

          <div class="cfg-section min-w-0 max-w-full lg:col-span-8 space-y-4">
            <div class="flex items-center justify-between">
              <h4 class="text-sm font-semibold text-content-primary">
                {{ selectedGroup ? selectedGroup.friendly_name : t('settings.PolicyEngineSettings.entries') }}
              </h4>
              <button
                v-if="selectedGroup"
                class="min-h-11 min-w-11 max-w-full text-xs px-2.5 py-1 rounded border border-accent-red/opacity-heavy text-accent-red hover:bg-accent-red/opacity-light ui-action-compact"
                :disabled="!isEditing || saving"
                @click="deleteGroup(selectedGroup.id)"
              >
                {{ t('settings.PolicyEngineSettings.deleteGroup') }}
              </button>
            </div>

            <div v-if="selectedGroup" class="policy-table-wrap min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium">
              <table role="table" :aria-label="t('settings.PolicyEngineSettings.entries')" class="policy-objects-table w-full text-sm">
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
                    <td class="px-3 py-2 font-mono text-xs text-content-secondary" :data-label="t('settings.PolicyEngineSettings.value')">{{ entry.value }}</td>
                    <td class="px-3 py-2 text-right">
                      <button
                        class="min-h-11 min-w-11 max-w-full text-xs px-2.5 py-1 rounded border border-accent-red/opacity-heavy text-accent-red hover:bg-accent-red/opacity-light ui-action-compact"
                        :disabled="!isEditing || saving"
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
                <input v-model="newEntry.friendly_name" class="cfg-input min-h-11" :disabled="!isEditing || saving" :placeholder="t('settings.PolicyEngineSettings.friendlyName')" />
                <input
                  v-model="newEntry.value"
                  class="cfg-input min-h-11 font-mono"
                  :disabled="!isEditing || saving"
                  :placeholder="objectKind === 'channel_hashes' ? '0x...' : '0xaabbccdd'"
                />
              </div>
              <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary" :disabled="!isEditing || saving" @click="addEntry">{{ t('settings.PolicyEngineSettings.addEntry') }}</button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <Teleport to="body">
    <div
      v-if="showRuleModal && ruleDraft"
      class="modal-backdrop ui-dialog-backdrop"
      @click.self="closeRuleModal"
    >
      <div
        ref="ruleModalRef"
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-rule-title"
        class="policy-rule-dialog policy-settings dialog-shell gap-4 bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] max-w-6xl w-full shadow-2xl ui-dialog ui-dialog-padding"
      >
        <div class="ui-dialog-header justify-between">
          <div>
            <h3 id="policy-rule-title" ref="ruleModalHeadingRef" tabindex="-1" class="text-content-primary ui-dialog-title">
              {{ editingRuleIndex === null ? t('settings.PolicyEngineSettings.addPolicyRule') : t('settings.PolicyEngineSettings.editPolicyRule') }}
            </h3>
          </div>
          <div class="policy-dialog-tools flex items-center gap-2">
            <button
              class="min-h-11 min-w-11 max-w-full w-7 h-7 rounded-full border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary hover:bg-background-mute dark:hover:bg-white/opacity-light text-sm font-semibold ui-action-compact"
              :class="showLogicMatrix ? 'bg-primary/opacity-light text-primary border-primary/opacity-heavy' : ''"
              :title="t('settings.PolicyEngineSettings.matchFieldLogicMatrix')"
              :aria-label="t('settings.PolicyEngineSettings.matchFieldLogicMatrix')"
              :aria-expanded="showLogicMatrix"
              @click="showLogicMatrix = !showLogicMatrix"
            >
              i
            </button>
            <button class="ui-icon-button min-h-11 min-w-11 cfg-btn-secondary text-xl" :aria-label="t('settings.PolicyEngineSettings.close')" @click="closeRuleModal">×</button>
          </div>
        </div>

        <div class="dialog-scroll space-y-4">
        <div
          v-if="showLogicMatrix"
          class="rounded-lg border border-primary/opacity-medium bg-primary/opacity-light p-3 space-y-2"
        >
          <div class="flex items-center justify-between">
            <h4 class="text-sm font-semibold text-content-primary">{{ t('settings.PolicyEngineSettings.matchFieldLogicMatrix') }}</h4>
            <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary text-xs ui-action-compact" @click="showLogicMatrix = false">{{ t('settings.PolicyEngineSettings.hide') }}</button>
          </div>
          <div class="policy-table-wrap min-w-0 max-w-full overflow-x-auto rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium">
            <table role="table" :aria-label="t('settings.PolicyEngineSettings.matchFieldLogicMatrix')" class="policy-reference-table w-full min-w-[840px] text-xs">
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
                  <td class="px-2 py-1.5" :data-label="t('settings.PolicyEngineSettings.valueTypes')">{{ f.valueTypes.map((value) => t(`settings.PolicyEngineSettings.type_${value}`)).join(', ') }}</td>
                  <td class="px-2 py-1.5" :data-label="t('settings.PolicyEngineSettings.operators')">{{ f.operators.map(op => operatorLabel(op, f.value)).join(', ') }}</td>
                  <td class="px-2 py-1.5" :data-label="t('settings.PolicyEngineSettings.groupSources')">{{ f.groupKinds?.map((value) => t(`settings.PolicyEngineSettings.type_${value}`)).join(', ') || t('settings.PolicyEngineSettings.none') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="ruleModalError" role="alert" class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-2 text-accent-red text-xs">
          {{ ruleModalError }}
        </div>

        <p v-if="packetDraftNotice" class="policy-preview-note rounded-xl border border-primary/30 bg-primary/5 p-3" role="note">{{ t('settings.PolicyEngineSettings.packetDraftNotice') }}</p>
        <div class="policy-rule-details">
          <div class="condition-control">
            <label for="policy-rule-name">{{ t('settings.PolicyEngineSettings.ruleName') }}</label>
            <input id="policy-rule-name" v-model="ruleDraft.name" class="cfg-input" :placeholder="t('settings.PolicyEngineSettings.blockNoisyChannelRoute')" />
          </div>
          <div class="policy-rule-options">
            <div class="condition-control">
              <label for="policy-rule-action">{{ t('settings.PolicyEngineSettings.action') }}</label>
              <select id="policy-rule-action" v-model="ruleDraft.action" class="cfg-select">
                <option v-for="option in actionOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </div>
            <label class="policy-rule-enabled"><input v-model="ruleDraft.enabled" type="checkbox" />{{ t('settings.PolicyEngineSettings.ruleEnabled') }}</label>
          </div>
        </div>

        <div class="space-y-2">
          <div class="condition-section-header">
            <h4>{{ t('settings.PolicyEngineSettings.conditions') }} <span>{{ ruleDraft.conditions.length }}</span></h4>
            <button type="button" class="condition-add cfg-btn-secondary" :aria-label="t('settings.PolicyEngineSettings.addCondition')" @click="addDraftCondition"><Plus class="h-4 w-4" aria-hidden="true" /><span>{{ t('settings.PolicyEngineSettings.addConditionShort') }}</span></button>
          </div>
          <div class="condition-match-bar">
            <div class="condition-match-toggle" role="group" :aria-label="t('settings.PolicyEngineSettings.matchLogic')">
              <button type="button" :aria-pressed="ruleDraft.matchMode === 'all'" :aria-label="t('settings.PolicyEngineSettings.allConditionsAnd')" @click="ruleDraft.matchMode = 'all'">{{ t('settings.PolicyEngineSettings.all') }}</button>
              <button type="button" :aria-pressed="ruleDraft.matchMode === 'any'" :aria-label="t('settings.PolicyEngineSettings.anyConditionOr')" @click="ruleDraft.matchMode = 'any'">{{ t('settings.PolicyEngineSettings.any') }}</button>
            </div>
            <p>{{ t(ruleDraft.matchMode === 'all' ? 'settings.PolicyEngineSettings.everyCondition' : 'settings.PolicyEngineSettings.oneCondition') }}</p>
          </div>

          <div
            v-if="getChannelBodyGuardWarning(ruleDraft)"
            class="rounded-lg border border-accent-amber/opacity-medium bg-accent-amber/opacity-light px-3 py-2 text-xs text-accent-amber"
          >
            {{ getChannelBodyGuardWarning(ruleDraft) }}
          </div>

          <ol class="policy-condition-list" role="list" :aria-label="t('settings.PolicyEngineSettings.conditions')">
            <li v-for="(cond, cIdx) in ruleDraft.conditions" :key="cond.id">
              <div v-if="cIdx" class="condition-join" aria-hidden="true">
                <span>{{ t(ruleDraft.matchMode === 'all' ? 'settings.PolicyEngineSettings.and' : 'settings.PolicyEngineSettings.or').trim() }}</span>
              </div>
              <div
                class="condition-card"
                :class="{ 'condition-card-open': expandedConditionId === cond.id, 'opacity-60': draggingConditionIndex === cIdx, 'condition-drop-target': dropInsertIndex === cIdx && draggingConditionIndex !== null }"
                @dragover="onConditionDragOver(cIdx, $event)"
                @drop="onConditionDrop($event)"
              >
                <button
                  :id="`policy-condition-toggle-${cond.id}`"
                  type="button"
                  class="condition-summary"
                  :aria-label="`${t('settings.PolicyEngineSettings.conditionNumber', { count: cIdx + 1 })}: ${fieldLabel(cond.field)} ${compactOperatorLabel(cond.op, cond.field)} ${conditionValueLabel(cond)} ${conditionUnit(cond.field)}`"
                  :aria-expanded="expandedConditionId === cond.id"
                  :aria-controls="`policy-condition-body-${cond.id}`"
                  @click="expandedConditionId = expandedConditionId === cond.id ? null : cond.id"
                >
                  <span class="condition-index" aria-hidden="true">{{ String(cIdx + 1).padStart(2, '0') }}</span>
                  <span class="condition-summary-copy">
                    <span class="condition-field-name">{{ fieldLabel(cond.field) }}</span>
                    <span class="condition-sentence">{{ compactOperatorLabel(cond.op, cond.field) }} <strong>{{ conditionValueLabel(cond) }}<template v-if="conditionUnit(cond.field)"> {{ conditionUnit(cond.field) }}</template></strong></span>
                  </span>
                  <ChevronDown class="condition-chevron h-4 w-4" :class="{ 'rotate-180': expandedConditionId === cond.id }" aria-hidden="true" />
                </button>

                <div :id="`policy-condition-body-${cond.id}`" v-show="expandedConditionId === cond.id" class="condition-editor">
                  <div class="condition-control">
                    <label :for="`condition-field-${cond.id}`">{{ t('settings.PolicyEngineSettings.field') }}</label>
                    <select :id="`condition-field-${cond.id}`" v-model="cond.field" :aria-label="t('settings.PolicyEngineSettings.field')" class="cfg-select" @change="onDraftConditionFieldChange(cond)">
                      <optgroup v-for="group in conditionFieldGroups" :key="group.label" :label="group.label">
                        <option v-for="field in group.fields" :key="field.value" :value="field.value">{{ field.label }}</option>
                      </optgroup>
                    </select>
                  </div>

                  <div v-if="supportsGroupSource(cond.field)" class="condition-control">
                    <label :for="`condition-source-${cond.id}`">{{ t('settings.PolicyEngineSettings.source') }}</label>
                    <select :id="`condition-source-${cond.id}`" v-model="cond.valueSource" class="cfg-select" @change="applyFieldConstraints(cond)" :aria-label="t('settings.PolicyEngineSettings.source')">
                      <option value="literal">{{ t('settings.PolicyEngineSettings.literal') }}</option>
                      <option value="group">{{ t('settings.PolicyEngineSettings.savedGroup') }}</option>
                    </select>
                  </div>

                  <div class="condition-value-row" :class="{ 'condition-value-row-compact': compactValueRow(cond) }">
                    <div class="condition-control">
                      <label :for="`condition-operator-${cond.id}`">{{ t('settings.PolicyEngineSettings.operator') }}</label>
                      <select :id="`condition-operator-${cond.id}`" v-model="cond.op" :aria-label="t('settings.PolicyEngineSettings.operator')" class="cfg-select">
                        <option v-for="op in getAllowedOperators(cond.field)" :key="op" :value="op">{{ compactOperatorLabel(op, cond.field) }}</option>
                      </select>
                    </div>
                    <div class="condition-control">
                      <label :for="`condition-value-${cond.id}`">{{ cond.valueSource === 'group' ? t('settings.PolicyEngineSettings.group') : t('settings.PolicyEngineSettings.value') }}<span v-if="conditionUnit(cond.field)" class="condition-unit"> · {{ conditionUnit(cond.field) }}</span></label>
                      <template v-if="cond.valueSource === 'group' && supportsGroupSource(cond.field)">
                        <select v-if="getAllowedGroupKinds(cond.field).length > 1" v-model="cond.groupKind" @change="applyFieldConstraints(cond)" :aria-label="t('settings.PolicyEngineSettings.groupSources')" class="cfg-select">
                          <option v-for="kind in getAllowedGroupKinds(cond.field)" :key="kind" :value="kind">{{ t(`settings.PolicyEngineSettings.type_${kind}`) }}</option>
                        </select>
                        <select :id="`condition-value-${cond.id}`" v-model="cond.groupId" :aria-label="t('settings.PolicyEngineSettings.group')" class="cfg-select">
                          <option disabled value="">{{ t('settings.PolicyEngineSettings.chooseGroup') }}</option>
                          <option v-for="group in getGroupsByKind(cond.groupKind)" :key="group.id" :value="group.id">{{ group.friendly_name }}</option>
                        </select>
                      </template>
                      <select v-else-if="useConditionValueSelect(cond)" :id="`condition-value-${cond.id}`" v-model="cond.value" :aria-label="t('settings.PolicyEngineSettings.value')" class="cfg-select">
                        <option disabled value="">{{ t('settings.PolicyEngineSettings.chooseValue') }}</option>
                        <option v-if="cond.value && !conditionValueOptions(cond).some((option) => option.value === cond.value)" :value="cond.value">{{ cond.value }}</option>
                        <option v-for="option in conditionValueOptions(cond)" :key="option.value" :value="option.value">{{ option.label }}</option>
                      </select>
                      <textarea v-else-if="useMultilineLiteralInput(cond)" :id="`condition-value-${cond.id}`" v-model="cond.value" :aria-label="t('settings.PolicyEngineSettings.value')" class="cfg-textarea font-mono text-sm" rows="3" :placeholder="getLiteralPlaceholder(cond)" />
                      <input v-else :id="`condition-value-${cond.id}`" v-model="cond.value" :aria-label="t('settings.PolicyEngineSettings.value')" type="text" :inputmode="cond.valueType === 'number' && !['rssi', 'snr'].includes(cond.field) ? 'decimal' : 'text'" class="cfg-input" :class="{ 'font-mono': isRegexOperator(cond.op) || isPathHashesField(cond.field) || isChannelHashField(cond.field) }" :placeholder="getLiteralPlaceholder(cond)" />
                      <button v-if="cond.valueSource === 'literal' && conditionValueOptions(cond).length && cond.valueType !== 'boolean'" type="button" class="condition-value-link" @click="customValueConditions.has(cond.id) ? customValueConditions.delete(cond.id) : customValueConditions.add(cond.id)">
                        {{ customValueConditions.has(cond.id) ? t('settings.PolicyEngineSettings.choosePreset') : t('settings.PolicyEngineSettings.enterCustomValue') }}
                      </button>
                    </div>
                  </div>

                  <p v-if="isPathHashesField(cond.field)" class="text-xs text-content-muted">{{ t(cond.op === 'equals' ? 'settings.PolicyEngineSettings.orderedPathHint' : 'settings.PolicyEngineSettings.useHexOnlyAllHashesInOneCondition') }}</p>
                  <div v-if="getAllowedValueTypes(cond.field).length > 1 && cond.valueSource !== 'group'" class="condition-control">
                    <label :for="`condition-type-${cond.id}`">{{ t('settings.PolicyEngineSettings.type') }}</label>
                    <select :id="`condition-type-${cond.id}`" v-model="cond.valueType" class="cfg-select" :aria-label="t('settings.PolicyEngineSettings.type')">
                      <option v-for="valueType in getAllowedValueTypes(cond.field)" :key="valueType" :value="valueType">{{ t(`settings.PolicyEngineSettings.type_${valueType}`) }}</option>
                    </select>
                  </div>

                  <div class="condition-toolbar">
                    <button type="button" draggable="true" class="condition-tool policy-condition-drag" :aria-label="t('settings.PolicyEngineSettings.dragToReorder')" @dragstart="onConditionDragStart(cIdx, $event)" @dragend="onConditionDragEnd"><GripVertical class="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" class="condition-tool" :disabled="cIdx === 0" :aria-label="t('settings.PolicyEngineSettings.moveConditionUp')" :title="t('settings.PolicyEngineSettings.moveConditionUp')" @click="moveDraftCondition(cIdx, -1)"><ArrowUp class="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" class="condition-tool" :disabled="cIdx === ruleDraft.conditions.length - 1" :aria-label="t('settings.PolicyEngineSettings.moveConditionDown')" :title="t('settings.PolicyEngineSettings.moveConditionDown')" @click="moveDraftCondition(cIdx, 1)"><ArrowDown class="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" class="condition-tool condition-remove" :disabled="ruleDraft.conditions.length <= 1" :aria-label="`${t('settings.PolicyEngineSettings.remove')}: ${t('settings.PolicyEngineSettings.conditionNumber', { count: cIdx + 1 })}`" @click="removeDraftCondition(cIdx)"><Trash2 class="h-4 w-4" aria-hidden="true" /><span>{{ t('settings.PolicyEngineSettings.remove') }}</span></button>
                  </div>
                </div>
              </div>
            </li>
          </ol>
          <div v-if="draggingConditionIndex !== null && dropInsertIndex === ruleDraft.conditions.length" class="condition-end-drop" @dragover.prevent @drop="onConditionDrop($event)" />
          <section class="policy-preview" :aria-label="t('settings.PolicyEngineSettings.previewTitle')">
            <h4>{{ t('settings.PolicyEngineSettings.previewTitle') }}</h4>
            <p class="policy-preview-note">{{ t('settings.PolicyEngineSettings.previewNote') }}</p>
            <div class="policy-preview-controls">
              <div class="condition-control">
                <label for="policy-preview-hours">{{ t('settings.PolicyEngineSettings.previewHours') }}</label>
                <input id="policy-preview-hours" v-model="previewHours" class="cfg-input" type="text" inputmode="decimal" />
              </div>
              <button type="button" class="cfg-btn-secondary" :aria-label="t('settings.PolicyEngineSettings.previewRule')" :disabled="previewRunning || !!previewUnsupported" @click="previewRule">
                <LoaderCircle v-if="previewRunning" class="h-4 w-4 animate-spin" aria-hidden="true" /><Play v-else class="h-4 w-4" aria-hidden="true" />
                {{ t(previewRunning ? 'settings.PolicyEngineSettings.previewRunning' : 'settings.PolicyEngineSettings.previewRule') }}
              </button>
            </div>
            <p v-if="previewUnsupported" class="text-xs text-accent-amber">{{ t('settings.PolicyEngineSettings.previewUnsupported', { fields: previewUnsupported }) }}</p>
            <p v-if="previewError" role="alert" class="text-sm text-accent-red">{{ previewError }}</p>
            <div v-if="previewResult" data-testid="policy-preview-result" role="status" class="policy-preview-result">
              <p class="policy-preview-summary"><strong>{{ previewNumber(previewResult.matched) }}</strong> {{ t('settings.PolicyEngineSettings.previewMatched', previewResult.matched) }}</p>
              <p>{{ t('settings.PolicyEngineSettings.previewChecked', { count: previewNumber(previewResult.checked), percent: previewNumber(previewResult.checked ? previewResult.matched / previewResult.checked * 100 : 0) }) }}</p>
              <p class="policy-preview-note">{{ t('settings.PolicyEngineSettings.previewStored', { total: previewNumber(previewResult.total) }) }}</p>
              <p v-if="previewResult.skipped" class="text-xs text-accent-amber">{{ t('settings.PolicyEngineSettings.previewSkipped', { count: previewNumber(previewResult.skipped) }, previewResult.skipped) }}</p>
              <div v-if="previewResult.samples?.length" class="policy-preview-samples">
                <h5>{{ t('settings.PolicyEngineSettings.previewExamples') }}</h5>
                <p class="policy-preview-note">{{ t('settings.PolicyEngineSettings.previewExamplesNote') }}</p>
                <details v-for="sample in previewResult.samples" :key="sample.id" class="policy-preview-sample" data-testid="policy-preview-sample">
                  <summary><span>#{{ sample.id }} · {{ new Date(sample.timestamp * 1000).toLocaleString() }}</span><span>{{ previewPacketLabel('payload_type', sample.type) }} · {{ previewPacketLabel('route_type', sample.route) }}</span><span>{{ sample.rssi ?? '—' }} dBm · {{ sample.snr ?? '—' }} dB</span></summary>
                  <p class="policy-preview-note break-all">{{ t('settings.PolicyEngineSettings.pathHashes') }}: {{ sample.path.length ? sample.path.join(' → ') : t('packets.none') }}</p>
                  <ul>
                    <li v-for="check in sample.conditions" :key="check.index">
                      <strong>{{ previewConditionLabel(check.index) }}</strong>
                      <span>{{ t('settings.PolicyEngineSettings.previewRecorded') }}: <code>{{ previewActualLabel(check.index, check.actual) }}{{ check.truncated ? '…' : '' }}</code></span>
                    </li>
                  </ul>
                </details>
              </div>
              <p v-if="previewResult.limited" class="text-xs text-accent-amber">{{ t(previewResult.limit_reason === 'regex_timeout' ? 'settings.PolicyEngineSettings.previewRegexTimeout' : 'settings.PolicyEngineSettings.previewPartial', { count: previewNumber(previewResult.scanned) }) }}</p>
            </div>
          </section>
        </div>
        </div>

        <div class="policy-dialog-footer flex flex-wrap justify-end gap-2 ui-dialog-actions border-t border-stroke-subtle dark:border-stroke/opacity-medium pt-3">
          <button class="min-h-11 min-w-11 max-w-full cfg-btn-secondary" @click="closeRuleModal">{{ t('settings.PolicyEngineSettings.cancel') }}</button>
          <button class="min-h-11 min-w-11 max-w-full cfg-btn-primary" @click="saveRuleModal">{{ t('settings.PolicyEngineSettings.saveRule') }}</button>
        </div>
      </div>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>

.policy-preview {
  display: grid;
  gap: 0.75rem;
  margin-top: 1rem;
  padding: 1rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: 1rem;
  background: var(--color-background-mute);
}
.policy-preview h4 {
  font-family: inherit;
  font-size: 0.9375rem;
  font-weight: 600;
}
.policy-preview-note {
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  line-height: 1.5;
}
.policy-preview-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
  align-items: end;
  gap: 0.75rem;
}
.policy-preview-controls button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.75rem;
}
.policy-preview-controls svg { flex-shrink: 0; }
.policy-preview-samples { display: grid; gap: .75rem; min-width: 0; }
.policy-preview-samples h5 { font-weight: 600; }
.policy-preview-sample { border: 1px solid var(--color-stroke-subtle); border-radius: .75rem; padding: .75rem; min-width: 0; }
.policy-preview-sample summary { cursor: pointer; min-height: 44px; overflow-wrap: anywhere; }
.policy-preview-sample summary span { display: block; }
.policy-preview-sample ul { display: grid; gap: .75rem; margin-top: .75rem; }
.policy-preview-sample li { display: grid; gap: .25rem; font-size: .8rem; overflow-wrap: anywhere; }
.policy-preview-sample code { white-space: pre-wrap; }
.policy-preview-result {
  display: grid;
  gap: 0.375rem;
  padding-top: 0.875rem;
  border-top: 1px solid var(--color-border-subtle);
  font-size: 0.875rem;
}
.policy-preview-summary strong {
  color: var(--color-primary);
  font-size: 1.75rem;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 359px) {
  .policy-preview-controls { grid-template-columns: minmax(0, 1fr); }
}

/* Keep the builder readable at phone widths without a separate mobile form. */
.policy-rule-dialog {
  max-width: 48rem;
}

.policy-rule-dialog .ui-dialog-header > div:first-child {
  min-width: 0;
}

.policy-rule-dialog .ui-dialog-title {
  font-family: inherit;
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.4;
}

.policy-rule-details,
.condition-control {
  display: grid;
  min-width: 0;
  gap: 0.5rem;
}

.policy-rule-details {
  gap: 1rem;
  padding-bottom: 0.5rem;
}

.condition-control > label {
  color: var(--color-text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
}

.condition-control :is(input, select, textarea) {
  width: 100%;
  min-width: 0;
  font-size: 1rem;
}

.policy-rule-options {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 1rem;
}

.policy-rule-enabled {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  min-height: var(--ui-control-height);
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.policy-rule-enabled input {
  width: 1.125rem;
  height: 1.125rem;
  accent-color: var(--color-primary);
}

.condition-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.condition-section-header h4 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
  font-family: inherit;
  font-size: 1rem;
  font-weight: 600;
}

.condition-section-header h4 span {
  display: inline-grid;
  place-items: center;
  min-width: 1.5rem;
  height: 1.5rem;
  padding-inline: 0.375rem;
  border-radius: 0.5rem;
  background: var(--color-background-mute);
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.condition-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  font-size: 0.8125rem;
}

.condition-add svg,
.condition-tool svg,
.condition-chevron {
  flex-shrink: 0;
}

.condition-match-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding-block: 0.25rem 0.75rem;
}

.condition-match-bar p {
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.condition-match-toggle {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
  padding: 0.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: 0.75rem;
  background: var(--color-background-mute);
}

.condition-match-toggle button {
  min-width: 3rem;
  min-height: 2.75rem;
  padding-inline: 0.625rem;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  font-weight: 600;
}

.condition-match-toggle button[aria-pressed='true'] {
  border-color: var(--color-border);
  background: var(--color-surface-elevated);
  color: var(--color-text-primary);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.1);
}

.policy-condition-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.condition-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--color-border-subtle);
  border-radius: 1rem;
  background: var(--color-surface);
}

.condition-card-open {
  border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border-subtle));
}

.condition-summary {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 1rem;
  text-align: start;
}

.condition-summary:hover {
  background: var(--color-background-mute);
}

.condition-index {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  width: 2rem;
  height: 2rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: 0.625rem;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}

.condition-card-open .condition-index {
  background: color-mix(in srgb, var(--color-primary) 10%, var(--color-surface));
  color: var(--color-primary);
}

.condition-summary-copy {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 0.25rem;
}

.condition-field-name {
  color: var(--color-text-primary);
  font-size: 0.9375rem;
  font-weight: 600;
}

.condition-sentence {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.condition-sentence strong {
  color: var(--color-text-secondary);
  font-weight: 500;
  white-space: pre-wrap;
}

.condition-chevron {
  color: var(--color-text-muted);
}

.condition-editor {
  display: grid;
  gap: 0.875rem;
  padding: 0 1rem 0.5rem;
}

.condition-value-row {
  display: grid;
  gap: 0.875rem;
  align-items: start;
}

.condition-value-row-compact {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
}

.condition-unit {
  color: var(--color-text-muted);
  font-weight: 400;
}

.condition-value-link {
  justify-self: start;
  min-height: 2.75rem;
  padding-inline: 0.125rem;
  color: var(--color-primary);
  font-size: 0.8125rem;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.condition-toolbar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding-top: 0.375rem;
  border-top: 1px solid var(--color-border-subtle);
}

.condition-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-width: 2.75rem;
  min-height: 2.75rem;
  border-radius: 0.5rem;
  color: var(--color-text-secondary);
}

.condition-tool:hover:enabled {
  background: var(--color-background-mute);
}

.condition-tool:disabled {
  opacity: 0.3;
  cursor: default;
}

.condition-remove {
  margin-inline-start: auto;
  padding-inline: 0.5rem;
  color: var(--color-accent-red);
  font-size: 0.8125rem;
}

.condition-join {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 1rem;
  color: var(--color-text-muted);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.condition-join::before {
  content: '';
  height: 1rem;
  margin-inline: 1rem 0;
  border-inline-start: 1px solid var(--color-border);
}

.condition-drop-target,
.condition-end-drop {
  border-top: 2px solid var(--color-primary);
}

.condition-end-drop {
  height: 0.75rem;
}

@media (min-width: 768px) {
  .policy-rule-details {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: end;
  }
}

@media (min-width: 640px) {
  .condition-value-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
  }
}

@media (max-width: 639px) {
  .policy-rule-dialog .ui-dialog-title {
    font-size: 1.125rem;
  }
}

@media (max-width: 359px) {
  .condition-value-row-compact {
    grid-template-columns: minmax(0, 1fr);
  }

  .condition-add span {
    display: none;
  }

  .policy-rule-options {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.25rem;
  }

  .condition-match-bar {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.5rem;
  }

  .condition-summary {
    gap: 0.5rem;
    padding-inline: 0.75rem;
  }

  .condition-editor {
    padding-inline: 0.75rem;
  }
}


.policy-settings {
  overflow-wrap: anywhere;
}

/* Give native WebKit selects a real height, rather than relying on min-height. */
.policy-settings select {
  height: var(--ui-control-height);
}

.policy-mobile-status,
.policy-delete-icon {
  display: none;
}

.policy-dialog-tools {
  flex: 0 0 auto;
}

.policy-dialog-tools > button {
  width: 2.75rem;
  min-width: 2.75rem;
  height: 2.75rem;
  padding: 0;
}

.policy-rule-dialog > .dialog-scroll {
  padding: 2px;
}

/* One set of form controls: tables on desktop, labelled cards on touch screens. */
@media (max-width: 1023px) {
  .policy-settings button {
    min-height: 2.75rem;
  }

  .policy-tabs > button {
    flex: 1;
  }

  .policy-enable-card {
    flex-direction: column;
    align-items: stretch;
  }

  .policy-table-wrap {
    overflow: visible;
    border: 0;
    background: transparent;
    box-shadow: none;
  }

  :is(.policy-rules-table, .policy-objects-table, .policy-reference-table) {
    display: block;
    width: 100%;
    min-width: 0;
  }

  :is(.policy-rules-table, .policy-objects-table, .policy-reference-table) > thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  :is(.policy-rules-table, .policy-objects-table, .policy-reference-table) > tbody {
    display: grid;
    gap: 0.75rem;
  }

  :is(.policy-rules-table, .policy-objects-table, .policy-reference-table) > tbody > tr {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.875rem;
    border: 1px solid var(--color-border-subtle);
    border-radius: 0.875rem;
    background: var(--color-surface);
  }

  :is(.policy-rules-table, .policy-objects-table, .policy-reference-table) > tbody > tr > td {
    display: block;
    width: auto;
    min-width: 0;
    max-width: 100%;
    padding: 0;
    text-align: start;
    overflow-wrap: anywhere;
  }

  td[data-label]::before {
    content: attr(data-label);
    display: block;
    margin-bottom: 0.375rem;
    color: var(--color-text-muted);
    font-size: 0.75rem;
    font-weight: 500;
  }

  .policy-rules-table > tbody > tr {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .policy-rules-table > tbody > tr > td {
    grid-column: 1 / -1;
  }

  .policy-rules-table > tbody > tr > td:first-child,
  .policy-rules-table > tbody > tr > td:nth-child(2) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    grid-row: 1;
  }

  .policy-rules-table > tbody > tr > td:first-child {
    grid-column: 1;
  }

  .policy-rule-order::before {
    margin-bottom: 0;
  }

  .policy-rules-table > tbody > tr > td:nth-child(2) {
    grid-column: 2;
  }

  .policy-rules-table .truncate {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
  }

  .policy-rule-controls {
    display: grid;
    grid-template-columns: 2.75rem 2.75rem minmax(0, 1fr) 2.75rem;
    width: 100%;
    gap: 0.5rem;
  }

  .policy-rule-delete {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .policy-mobile-status,
  .policy-delete-icon {
    display: inline;
  }

  .policy-delete-label,
  .policy-condition-drag {
    display: none;
  }

  .policy-reference-table td:first-child {
    font-weight: 600;
  }

  .policy-dialog-footer > button {
    flex: 1 1 0;
  }
}
</style>
