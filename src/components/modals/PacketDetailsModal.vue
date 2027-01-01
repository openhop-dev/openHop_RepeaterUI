<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { buildPacketPolicyRule, pendingPacketRule } from '@/utils/packetPolicyDraft';
import { computed, ref, watch } from 'vue';
import { useSignalQuality } from '@/composables/useSignalQuality';
import SignalBars from '@/components/ui/SignalBars.vue';
import ApiService from '@/utils/api';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { Info, ChevronDown } from '@lucide/vue';
defineOptions({ name: 'PacketDetailsModal' });
const { t } = useI18n();
const router = useRouter();

const { getSignalQuality } = useSignalQuality();

interface Packet {
  id?: number;
  packet_hash: string;
  timestamp: number;
  type: number;
  transmitted: boolean;
  is_duplicate?: boolean;
  drop_reason?: string;
  route: number;
  rssi: number | null;
  snr: number | null;
  score: number | null;
  tx_delay_ms: number;
  rx_radio_id?: string | null;
  tx_radio_id?: string | null;
  src_hash: string;
  dst_hash: string;
  payload?: string;
  length: number;
  header?: string;
  transport_codes?: string;
  raw_packet?: string;
  payload_length?: number;
  original_path?: string[];
  forwarded_path?: string[];
  path_hash_size?: number;
  is_trace?: boolean;
  path_snr_details?: Array<{ hash: string; snr_db: number }>;
  lbt_attempts?: number;
  lbt_backoff_delays_ms?: string;
  lbt_channel_busy?: boolean;
}

interface Props {
  packet: Packet | null;
  packets?: Packet[];
  linkedDuplicatePackets?: Packet[];
  currentIndex?: number | null;
  canGoPrevious?: boolean;
  canGoNext?: boolean;
  isOpen: boolean;
  localHash?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  close: [];
  previous: [];
  next: [];
}>();

const creatingRule = ref(false);
const ruleNavigationError = ref(false);
const showRuleGuidance = ref(false);
const ruleGuidanceRef = ref<HTMLElement | null>(null);
const ruleGuidanceTitleRef = ref<HTMLElement | null>(null);
const packetRuleButtonRef = ref<HTMLButtonElement | null>(null);
const ruleGuidanceSections = ['keys', 'signals', 'paths', 'payload', 'logic', 'priority', 'preview', 'apply'] as const;
function openRuleGuidance() {
  // Safari does not focus tapped buttons; retain a reliable return target.
  packetRuleButtonRef.value?.focus({ preventScroll: true });
  ruleNavigationError.value = false;
  showRuleGuidance.value = true;
}
function closeRuleGuidance() {
  if (creatingRule.value) return;
  showRuleGuidance.value = false;
  ruleNavigationError.value = false;
}
useDialogFocus(showRuleGuidance, ruleGuidanceRef, closeRuleGuidance, ruleGuidanceTitleRef,
  () => packetRuleButtonRef.value?.focus());
async function createPacketRule() {
  if (!props.packet || creatingRule.value) return;
  const draft = buildPacketPolicyRule(props.packet, t('settings.PolicyEngineSettings.packetRuleName', {
    id: props.packet.id ?? props.packet.packet_hash.slice(0, 8),
  }));
  creatingRule.value = true;
  ruleNavigationError.value = false;
  pendingPacketRule.value = draft;
  try {
    const failure = await router.push({ name: 'configuration', query: { tab: 'policy-engine' } });
    if (failure) throw failure;
    showRuleGuidance.value = false;
    emit('close');
  } catch {
    if (pendingPacketRule.value === draft) pendingPacketRule.value = null;
    ruleNavigationError.value = true;
  } finally {
    creatingRule.value = false;
  }
}
watch([() => props.packet?.id, () => props.packet?.packet_hash, () => props.isOpen], () => {
  ruleNavigationError.value = false;
  showRuleGuidance.value = false;
});

// Toggle for showing binary values
const showBinaryValues = ref(false);

type ContactLookupSource = 'contact' | 'advert';

interface ContactLookupEntry {
  pubkey: string;
  name: string;
  source: ContactLookupSource;
}

type UnknownRecord = Record<string, unknown>;

const contactLookupEntries = ref<ContactLookupEntry[]>([]);
const contactLookupLoading = ref(false);
const contactLookupFetchedAt = ref<number | null>(null);

const CONTACT_LOOKUP_TTL_MS = 5 * 60 * 1000;
const ADVERT_CONTACT_TYPES = ['Unknown', 'Chat Node', 'Repeater', 'Room Server', 'Hybrid Node'];

const isRecord = (value: unknown): value is UnknownRecord => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const normalizeHex = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value.replace(/^0x/i, '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
};

const extractNameValue = (item: UnknownRecord, keys: string[]): string => {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
};

const extractArrayPayload = (response: unknown): UnknownRecord[] => {
  if (Array.isArray(response)) {
    return response.filter((item): item is UnknownRecord => isRecord(item));
  }

  if (!isRecord(response)) {
    return [];
  }

  const data = response.data;
  if (Array.isArray(data)) {
    return data.filter((item): item is UnknownRecord => isRecord(item));
  }

  if (isRecord(data) && Array.isArray(data.data)) {
    return data.data.filter((item): item is UnknownRecord => isRecord(item));
  }

  return [];
};

const toLookupEntries = (
  items: UnknownRecord[],
  source: ContactLookupSource,
): ContactLookupEntry[] => {
  return items
    .map((item) => {
      const pubkey = normalizeHex(item.pub_key ?? item.pubkey ?? item.public_key);
      const name = extractNameValue(item, ['name', 'node_name', 'display_name', 'alias']);
      if (!pubkey || !name) {
        return null;
      }
      return { pubkey, name, source };
    })
    .filter((entry): entry is ContactLookupEntry => entry !== null);
};

const shouldRefreshContactLookup = (): boolean => {
  if (contactLookupFetchedAt.value == null) return true;
  return Date.now() - contactLookupFetchedAt.value > CONTACT_LOOKUP_TTL_MS;
};

const refreshContactLookup = async () => {
  if (contactLookupLoading.value) return;

  contactLookupLoading.value = true;
  try {
    const [contactsResponse, advertResponses] = await Promise.all([
      // A repeater with no companion bridge returns 503 here; treat it like the
      // advert lookups below so advert-based names still resolve.
      ApiService.get('/companion/contacts').catch(() => null),
      Promise.all(
        ADVERT_CONTACT_TYPES.map((contactType) =>
          ApiService.get('/adverts_by_contact_type', {
            contact_type: contactType,
            hours: 168,
            limit: 500,
          }).catch(() => null),
        ),
      ),
    ]);

    const contactEntries = toLookupEntries(extractArrayPayload(contactsResponse), 'contact');
    const advertEntries = advertResponses.flatMap((response) => {
      if (!response) return [];
      return toLookupEntries(extractArrayPayload(response), 'advert');
    });

    // Prefer companion contact names; use advert names as fallback.
    const dedupedByPubkey = new Map<string, ContactLookupEntry>();
    [...contactEntries, ...advertEntries].forEach((entry) => {
      if (!dedupedByPubkey.has(entry.pubkey)) {
        dedupedByPubkey.set(entry.pubkey, entry);
      }
    });

    contactLookupEntries.value = Array.from(dedupedByPubkey.values());
    contactLookupFetchedAt.value = Date.now();
  } catch {
    // Best-effort enrichment only. Keep existing UI data when lookups fail.
  } finally {
    contactLookupLoading.value = false;
  }
};

interface NameLookupMatch {
  name: string;
  confidencePercent: number;
  candidates: Array<{
    name: string;
    pubkey: string;
    source: ContactLookupSource;
  }>;
}

const expandedPathMatchHops = ref<number[]>([]);

const isPathMatchExpanded = (hop: number): boolean => {
  return expandedPathMatchHops.value.includes(hop);
};

const togglePathMatchExpanded = (hop: number) => {
  if (isPathMatchExpanded(hop)) {
    expandedPathMatchHops.value = expandedPathMatchHops.value.filter((value) => value !== hop);
    return;
  }
  expandedPathMatchHops.value = [...expandedPathMatchHops.value, hop];
};

const formatShortPubkey = (pubkey: string): string => {
  if (pubkey.length <= 10) return pubkey;
  return `${pubkey.slice(0, 6)}...${pubkey.slice(-4)}`;
};

const lookupNameByHashStart = (hashStart: string): NameLookupMatch | null => {
  const normalizedHashStart = normalizeHex(hashStart);
  if (!normalizedHashStart) return null;

  const matches = contactLookupEntries.value.filter((entry) =>
    entry.pubkey.startsWith(normalizedHashStart),
  );

  if (matches.length === 0) return null;

  const bestMatch = matches[0];
  const uniquePubkeys = new Set(matches.map((entry) => entry.pubkey));
  // Confidence is based on uniqueness in the known DB for this prefix.
  const confidencePercent = Math.max(1, Math.round(100 / uniquePubkeys.size));

  return {
    name: bestMatch.name,
    confidencePercent,
    candidates: matches.slice(0, 8),
  };
};

// Format timestamp
const formatFullTime = (timestamp: number) => {
  return new Date(timestamp * 1000).toLocaleString();
};

// Get status styling
const getStatusClass = (packet: Packet) => {
  if (!packet.transmitted) return 'text-accent-red';
  if (packet.is_duplicate) return 'text-accent-amber';
  if (packet.drop_reason) return 'text-accent-red';
  return 'text-accent-green';
};

const getStatusText = (packet: Packet) => {
  if (!packet.transmitted) return t('packets.dropped');
  if (packet.is_duplicate) return t('packets.duplicate');
  if (packet.drop_reason) return t('packets.dropped');
  return t('packets.forwarded');
};

interface PacketDifference {
  label: string;
  currentValue: string;
  duplicateValue: string;
}

interface LinkedDuplicateSummary {
  packet: Packet;
  effectivePath: string;
  differences: PacketDifference[];
}

const showPacketNavigation = computed(() => {
  return (props.packets?.length ?? 0) > 1;
});
const canGoPrevious = computed(() => Boolean(props.canGoPrevious));
const canGoNext = computed(() => Boolean(props.canGoNext));

const packetPositionLabel = computed(() => {
  const totalPackets = props.packets?.length ?? 0;
  if (totalPackets === 0) return '';
  if (props.currentIndex == null || props.currentIndex < 0) {
    return `- / ${totalPackets}`;
  }
  return `${props.currentIndex + 1} / ${totalPackets}`;
});

const isSamePacket = (left: Packet, right: Packet): boolean => {
  if (left.id != null && right.id != null) {
    return left.id === right.id;
  }
  return (
    left.packet_hash === right.packet_hash &&
    left.timestamp === right.timestamp &&
    left.type === right.type &&
    left.route === right.route &&
    left.src_hash === right.src_hash &&
    left.dst_hash === right.dst_hash &&
    left.length === right.length
  );
};

const formatComparableValue = (
  value: string | number | boolean | null | undefined,
  suffix = '',
  decimals: number | null = null,
): string => {
  if (value == null) return 'N/A';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'N/A';
    const normalized = decimals == null ? value.toString() : value.toFixed(decimals);
    return `${normalized}${suffix}`;
  }
  if (typeof value === 'boolean') {
    return value ? t('packets.yes') : t('packets.no');
  }
  return value || 'N/A';
};

const formatPathForCompare = (path?: string[] | string | null): string => {
  const parsed = parsePathString(path);
  if (parsed.length === 0) return t('packets.none');
  return parsed.join(' → ').toUpperCase();
};

const getEffectivePath = (packet: Packet): string[] => {
  const original = parsePathString(packet.original_path);
  const forwarded = parsePathString(packet.forwarded_path);

  if (packet.transmitted && forwarded.length > 0) {
    return forwarded;
  }

  if (original.length > 0) {
    return original;
  }

  return forwarded;
};

const formatEffectivePathForCompare = (packet: Packet): string => {
  return formatPathForCompare(getEffectivePath(packet));
};

const collectPacketDifferences = (base: Packet, duplicate: Packet): PacketDifference[] => {
  const differences: PacketDifference[] = [];
  const addDifference = (
    label: string,
    currentValue: string,
    duplicateValue: string,
    different = currentValue !== duplicateValue,
  ) => {
    if (different) {
      differences.push({ label, currentValue, duplicateValue });
    }
  };

  addDifference(t('packets.type'), getPacketTypeName(base.type), getPacketTypeName(duplicate.type));
  addDifference(t('packets.route'), getRouteName(base.route), getRouteName(duplicate.route));
  addDifference(t('packets.status'), getStatusText(base), getStatusText(duplicate));
  addDifference(t('packets.length'), `${base.length}B`, `${duplicate.length}B`);
  addDifference(
    'RSSI',
    formatComparableValue(base.rssi, ' dBm', 0),
    formatComparableValue(duplicate.rssi, ' dBm', 0),
  );
  addDifference(
    'SNR',
    formatComparableValue(base.snr, ' dB', 1),
    formatComparableValue(duplicate.snr, ' dB', 1),
  );
  addDifference(
    t('packets.score'),
    formatComparableValue(base.score, '', 2),
    formatComparableValue(duplicate.score, '', 2),
  );
  addDifference(
    t('packets.txDelay'),
    formatComparableValue(base.tx_delay_ms, ' ms', 1),
    formatComparableValue(duplicate.tx_delay_ms, ' ms', 1),
  );
  addDifference(
    t('packets.rxRadio'),
    formatComparableValue(base.rx_radio_id || '—'),
    formatComparableValue(duplicate.rx_radio_id || '—'),
    (base.rx_radio_id || null) !== (duplicate.rx_radio_id || null),
  );
  addDifference(
    t('packets.txRadio'),
    formatComparableValue(base.tx_radio_id || '—'),
    formatComparableValue(duplicate.tx_radio_id || '—'),
    (base.tx_radio_id || null) !== (duplicate.tx_radio_id || null),
  );
  addDifference(t('packets.source'), formatComparableValue(base.src_hash), formatComparableValue(duplicate.src_hash));
  addDifference(
    t('packets.destination'),
    formatComparableValue(base.dst_hash || t('packets.broadcast')),
    formatComparableValue(duplicate.dst_hash || t('packets.broadcast')),
  );
  addDifference(
    t('packets.dropReason'),
    formatComparableValue(base.drop_reason || '—'),
    formatComparableValue(duplicate.drop_reason || '—'),
    (base.drop_reason || null) !== (duplicate.drop_reason || null),
  );
  return differences;
};

const linkedDuplicateSummaries = computed<LinkedDuplicateSummary[]>(() => {
  const basePacket = props.packet;
  const candidatePackets = props.linkedDuplicatePackets ?? [];
  if (!basePacket || candidatePackets.length === 0) {
    return [];
  }

  return candidatePackets
    .filter((candidate) => !isSamePacket(candidate, basePacket))
    .map((duplicate) => ({
      packet: duplicate,
      effectivePath: formatEffectivePathForCompare(duplicate),
      differences: collectPacketDifferences(basePacket, duplicate),
    }))
    .sort((left, right) => right.packet.timestamp - left.packet.timestamp);
});

const showPreviousPacket = () => {
  if (!canGoPrevious.value) return;
  emit('previous');
};

const showNextPacket = () => {
  if (!canGoNext.value) return;
  emit('next');
};

// Enhanced packet type mapping (MeshCore official specification)
const getPacketTypeName = (type: number) => {
  const types: { [key: number]: string } = {
    0: 'Request',
    1: 'Response',
    2: 'Plain Text Message',
    3: 'Acknowledgment',
    4: 'Node Advertisement',
    5: 'Group Text Message',
    6: 'Group Datagram',
    7: 'Anonymous Request',
    8: 'Returned Path',
    9: 'Trace',
    10: 'Multi-part Packet',
    15: 'Custom Packet',
  };
  return types[type] || t('packets.unknownType', { type });
};

// Route type mapping (MeshCore official specification)
const getRouteName = (route: number) => {
  const routes: { [key: number]: string } = {
    0: 'Transport Flood',
    1: 'Flood',
    2: 'Direct',
    3: 'Transport Direct',
  };
  return routes[route] || t('packets.unknownRoute', { route });
};

// Format payload with line breaks every 32 characters
const formatPayload = (payload?: string) => {
  if (!payload) return t('packets.none');
  // Format with more hex bytes per line for better width utilization
  // Group by 2-character hex bytes, then create lines of 32 bytes (64 hex chars)
  const cleanPayload = payload.replace(/\s+/g, '').toUpperCase();
  const hexBytes = cleanPayload.match(/.{2}/g) || [];
  const lines = [];

  for (let i = 0; i < hexBytes.length; i += 32) {
    const line = hexBytes.slice(i, i + 32).join(' ');
    lines.push(line);
  }

  return lines.join('\n') || payload;
};

// Parse ADVERT packet payload according to MeshCore specification
const parseAdvertPayload = (
  sections: Array<{
    name: string;
    byteRange: string;
    hexData: string;
    description: string;
    fields: Array<{
      bits: string;
      name: string;
      value: string;
      binary: string;
    }>;
  }>,
  payloadHex: string,
  baseOffset: number,
) => {
  try {
    let offset = 0;
    const payloadBytes = payloadHex.length / 2;

    // Check if this looks like a complete ADVERT packet (with pubkey + timestamp + signature)
    // or just the AppData portion
    if (payloadBytes >= 100) {
      // This looks like a complete ADVERT packet - parse the full structure

      // Public Key (32 bytes)
      if (payloadHex.length >= offset + 64) {
        const pubKeyHex = payloadHex.slice(offset, offset + 64);
        sections.push({
          name: t('packets.publicKey'),
          byteRange: `${(baseOffset + offset) / 2}-${(baseOffset + offset + 63) / 2}`,
          hexData: pubKeyHex.match(/.{8}/g)?.join(' ') || pubKeyHex,
          description: t('packets.publicKeyDescription'),
          fields: [
            {
              bits: '0-255',
              name: t('packets.ed25519PublicKey'),
              value: `${pubKeyHex.slice(0, 16)}...${pubKeyHex.slice(-16)}`,
              binary: t('packets.byteBits', { bytes: 32, bits: 256 }),
            },
          ],
        });
        offset += 64;
      }

      // Timestamp (4 bytes)
      if (payloadHex.length >= offset + 8) {
        const timestampHex = payloadHex.slice(offset, offset + 8);
        const timestamp = parseInt(timestampHex, 16);
        const date = new Date(timestamp * 1000);

        sections.push({
          name: t('packets.timestamp'),
          byteRange: `${(baseOffset + offset) / 2}-${(baseOffset + offset + 7) / 2}`,
          hexData: timestampHex.match(/.{2}/g)?.join(' ') || timestampHex,
          description: t('packets.timestampDescription'),
          fields: [
            {
              bits: '0-31',
              name: t('packets.unixTimestamp'),
              value: `${timestamp} (${date.toLocaleString()})`,
              binary: timestamp.toString(2).padStart(32, '0'),
            },
          ],
        });
        offset += 8;
      }

      // Signature (64 bytes)
      if (payloadHex.length >= offset + 128) {
        const signatureHex = payloadHex.slice(offset, offset + 128);
        sections.push({
          name: t('packets.signature'),
          byteRange: `${(baseOffset + offset) / 2}-${(baseOffset + offset + 127) / 2}`,
          hexData: signatureHex.match(/.{8}/g)?.join(' ') || signatureHex,
          description: t('packets.signatureDescription'),
          fields: [
            {
              bits: '0-511',
              name: t('packets.ed25519Signature'),
              value: `${signatureHex.slice(0, 16)}...${signatureHex.slice(-16)}`,
              binary: t('packets.byteBits', { bytes: 64, bits: 512 }),
            },
          ],
        });
        offset += 128;
      }

      // AppData (remaining bytes)
      if (payloadHex.length > offset) {
        const appDataHex = payloadHex.slice(offset);
        parseAppData(sections, appDataHex, baseOffset + offset);
      }
    } else {
      // This appears to be just AppData portion - try to parse it directly
      sections.push({
        name: t('packets.partialAdvert'),
        byteRange: `${baseOffset / 2}-${baseOffset / 2 + payloadBytes - 1}`,
        hexData: payloadHex.match(/.{2}/g)?.join(' ') || payloadHex,
        description: t('packets.partialAdvertDescription', { bytes: payloadBytes }),
        fields: [
          {
            bits: `0-${payloadBytes * 8 - 1}`,
            name: t('packets.partialData'),
            value: t('packets.partialDecode', { bytes: payloadBytes }),
            binary: t('packets.byteBits', { bytes: payloadBytes, bits: payloadBytes * 8 }),
          },
        ],
      });

      // Try to parse as AppData directly
      parseAppData(sections, payloadHex, baseOffset);
    }
  } catch (error) {
    sections.push({
      name: t('packets.advertParseError'),
      byteRange: 'N/A',
      hexData: payloadHex.slice(0, 32) + '...',
      description: t('packets.advertParseDescription'),
      fields: [
        {
          bits: 'N/A',
          name: t('packets.error'),
          value: t('packets.parseErrorDetail', { error: error instanceof Error ? error.message : t('common.unknownError') }),
          binary: t('packets.invalid'),
        },
      ],
    });
  }
};

// Helper function to parse AppData portion
const parseAppData = (
  sections: Array<{
    name: string;
    byteRange: string;
    hexData: string;
    description: string;
    fields: Array<{
      bits: string;
      name: string;
      value: string;
      binary: string;
    }>;
  }>,
  appDataHex: string,
  baseOffset: number,
) => {
  try {
    const appDataBytes = appDataHex.length / 2;

    sections.push({
      name: 'AppData',
      byteRange: `${baseOffset / 2}-${baseOffset / 2 + appDataBytes - 1}`,
      hexData: appDataHex.match(/.{2}/g)?.join(' ') || appDataHex,
      description: t('packets.nodeAppData', { bytes: appDataBytes }),
      fields: [
        {
          bits: `0-${appDataBytes * 8 - 1}`,
          name: t('packets.applicationData'),
          value: t('packets.appDataContent', { bytes: appDataBytes }),
          binary: t('packets.byteBits', { bytes: appDataBytes, bits: appDataBytes * 8 }),
        },
      ],
    });

    // Parse AppData structure according to MeshCore specification
    let appDataOffset = 0;

    // Flags byte (1 byte)
    if (appDataHex.length >= 2) {
      const flagsByte = parseInt(appDataHex.slice(appDataOffset, appDataOffset + 2), 16);
      const flagDescriptions = [];

      const hasLocation = !!(flagsByte & 0x10);
      const hasFeature1 = !!(flagsByte & 0x20);
      const hasFeature2 = !!(flagsByte & 0x40);
      const hasName = !!(flagsByte & 0x80);

      if (flagsByte & 0x01) flagDescriptions.push(t('packets.flagChat'));
      if (flagsByte & 0x02) flagDescriptions.push(t('packets.flagRepeater'));
      if (flagsByte & 0x04) flagDescriptions.push(t('packets.flagRoom'));
      if (flagsByte & 0x08) flagDescriptions.push(t('packets.flagSensor'));
      if (hasLocation) flagDescriptions.push(t('packets.flagLocation'));
      if (hasFeature1) flagDescriptions.push(t('packets.flagFeature1'));
      if (hasFeature2) flagDescriptions.push(t('packets.flagFeature2'));
      if (hasName) flagDescriptions.push(t('packets.flagName'));

      sections.push({
        name: t('packets.appDataFlags'),
        byteRange: `${(baseOffset + appDataOffset) / 2}`,
        hexData: `0x${appDataHex.slice(appDataOffset, appDataOffset + 2)}`,
        description: t('packets.flagsDescription'),
        fields: [
          {
            bits: '0-7',
            name: t('packets.flags'),
            value: flagDescriptions.join(', ') || t('packets.none'),
            binary: flagsByte.toString(2).padStart(8, '0'),
          },
        ],
      });
      appDataOffset += 2;

      // Location data (8 bytes total: 4 for lat, 4 for lng)
      if (hasLocation && appDataHex.length >= appDataOffset + 16) {
        // Latitude (4 bytes, little endian, divided by 1000000)
        const latHex = appDataHex.slice(appDataOffset, appDataOffset + 8);
        // Convert little endian to number
        const latBytes = [];
        for (let i = 6; i >= 0; i -= 2) {
          latBytes.push(latHex.slice(i, i + 2));
        }
        const latValue = parseInt(latBytes.join(''), 16);
        // Handle signed 32-bit integer
        const latSigned = latValue > 0x7fffffff ? latValue - 0x100000000 : latValue;
        const latitude = latSigned / 1000000.0;

        // Longitude (4 bytes, little endian, divided by 1000000)
        const lngHex = appDataHex.slice(appDataOffset + 8, appDataOffset + 16);
        const lngBytes = [];
        for (let i = 6; i >= 0; i -= 2) {
          lngBytes.push(lngHex.slice(i, i + 2));
        }
        const lngValue = parseInt(lngBytes.join(''), 16);
        // Handle signed 32-bit integer
        const lngSigned = lngValue > 0x7fffffff ? lngValue - 0x100000000 : lngValue;
        const longitude = lngSigned / 1000000.0;

        sections.push({
          name: t('packets.locationData'),
          byteRange: `${(baseOffset + appDataOffset) / 2}-${(baseOffset + appDataOffset + 15) / 2}`,
          hexData: `${latHex.match(/.{2}/g)?.join(' ') || latHex} ${lngHex.match(/.{2}/g)?.join(' ') || lngHex}`,
          description: t('packets.locationDescription'),
          fields: [
            {
              bits: '0-31',
              name: t('packets.latitude'),
              value: t('packets.rawCoordinate', { coordinate: latitude.toFixed(6), raw: latSigned }),
              binary: latSigned.toString(2).padStart(32, '0'),
            },
            {
              bits: '32-63',
              name: t('packets.longitude'),
              value: t('packets.rawCoordinate', { coordinate: longitude.toFixed(6), raw: lngSigned }),
              binary: lngSigned.toString(2).padStart(32, '0'),
            },
          ],
        });
        appDataOffset += 16;
      }

      // Feature 1 (2 bytes, optional)
      if (hasFeature1 && appDataHex.length >= appDataOffset + 4) {
        const feature1Hex = appDataHex.slice(appDataOffset, appDataOffset + 4);
        const feature1Value = parseInt(feature1Hex, 16);

        sections.push({
          name: t('packets.feature1'),
          byteRange: `${(baseOffset + appDataOffset) / 2}-${(baseOffset + appDataOffset + 3) / 2}`,
          hexData: feature1Hex.match(/.{2}/g)?.join(' ') || feature1Hex,
          description: t('packets.feature1Description'),
          fields: [
            {
              bits: '0-15',
              name: t('packets.feature1Value'),
              value: `${feature1Value}`,
              binary: feature1Value.toString(2).padStart(16, '0'),
            },
          ],
        });
        appDataOffset += 4;
      }

      // Feature 2 (2 bytes, optional)
      if (hasFeature2 && appDataHex.length >= appDataOffset + 4) {
        const feature2Hex = appDataHex.slice(appDataOffset, appDataOffset + 4);
        const feature2Value = parseInt(feature2Hex, 16);

        sections.push({
          name: t('packets.feature2'),
          byteRange: `${(baseOffset + appDataOffset) / 2}-${(baseOffset + appDataOffset + 3) / 2}`,
          hexData: feature2Hex.match(/.{2}/g)?.join(' ') || feature2Hex,
          description: t('packets.feature2Description'),
          fields: [
            {
              bits: '0-15',
              name: t('packets.feature2Value'),
              value: `${feature2Value}`,
              binary: feature2Value.toString(2).padStart(16, '0'),
            },
          ],
        });
        appDataOffset += 4;
      }

      // Node name (remaining bytes)
      if (hasName && appDataHex.length > appDataOffset) {
        const nameHex = appDataHex.slice(appDataOffset);
        const nameBytes = nameHex.match(/.{2}/g) || [];
        const nameString = nameBytes
          .map((byte) => {
            const charCode = parseInt(byte, 16);
            return charCode >= 32 && charCode <= 126 ? String.fromCharCode(charCode) : '.';
          })
          .join('')
          .replace(/\.+$/, ''); // Remove trailing dots

        sections.push({
          name: t('packets.nodeName'),
          byteRange: `${(baseOffset + appDataOffset) / 2}-${(baseOffset + appDataHex.length - 1) / 2}`,
          hexData: nameHex.match(/.{2}/g)?.join(' ') || nameHex,
          description: t('packets.nodeNameDescription', { bytes: nameBytes.length }),
          fields: [
            {
              bits: `0-${nameBytes.length * 8 - 1}`,
              name: t('packets.nodeName'),
              value: `"${nameString}"`,
              binary: t('packets.asciiText', { bytes: nameBytes.length }),
            },
          ],
        });
      }
    }
  } catch (error) {
    sections.push({
      name: t('packets.appDataParseError'),
      byteRange: 'N/A',
      hexData: appDataHex.slice(0, Math.min(32, appDataHex.length)),
      description: t('packets.appDataParseDescription'),
      fields: [
        {
          bits: 'N/A',
          name: t('packets.error'),
          value: t('packets.parseErrorDetail', { error: error instanceof Error ? error.message : t('common.unknownError') }),
          binary: t('packets.invalid'),
        },
      ],
    });
  }
};

// Parse JSON path string into array
const parsePathString = (pathString?: string[] | string | null): string[] => {
  if (!pathString) return [];
  if (Array.isArray(pathString)) return pathString;
  if (typeof pathString === 'string') {
    try {
      const parsed = JSON.parse(pathString);
      const nodes = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
      return Array.isArray(nodes) ? nodes : [];
    } catch {
      return [];
    }
  }
  return [];
};

const isLocalHashMatch = (hashValue: string): boolean => {
  const normalizedHashValue = normalizeHex(hashValue);
  const normalizedLocalHash = normalizeHex(props.localHash);

  if (!normalizedHashValue || !normalizedLocalHash) return false;

  // Path table hashes can be prefixes of a full local pubkey.
  return (
    normalizedLocalHash.startsWith(normalizedHashValue) ||
    normalizedHashValue.startsWith(normalizedLocalHash)
  );
};

const getPathDisplayName = (
  hashValue: string,
  resolvedMatch: NameLookupMatch | null,
  isLocal: boolean,
) => {
  if (isLocal) {
    return {
      name: t('packets.thisRepeater'),
      matchDetail: '',
      matchConfidence: null,
      matchCandidates: [],
    };
  }
  if (resolvedMatch) {
    return {
      name: resolvedMatch.name,
      matchDetail: t('packets.keyMatch', { confidence: resolvedMatch.confidencePercent }),
      matchConfidence: resolvedMatch.confidencePercent,
      matchCandidates: resolvedMatch.candidates,
    };
  }
  if (!hashValue) {
    return {
      name: t('packets.unknownContact'),
      matchDetail: '',
      matchConfidence: null,
      matchCandidates: [],
    };
  }
  return {
    name: t('packets.unknownContact'),
    matchDetail: '',
    matchConfidence: null,
    matchCandidates: [],
  };
};

const getPathRows = (packet: Packet) => {
  const original = parsePathString(packet.original_path);
  const forwarded = parsePathString(packet.forwarded_path);
  const maxLength = Math.max(original.length, forwarded.length);

  return Array.from({ length: maxLength }, (_, index) => {
    const originalHash = original[index] || '';
    const forwardedHash = forwarded[index] || '';
    const normalizedOriginal = originalHash.toUpperCase();
    const normalizedForwarded = forwardedHash.toUpperCase();
    const hasSeen = Boolean(normalizedOriginal);
    const hasRelayed = Boolean(normalizedForwarded);
    const isUnchanged = hasSeen && hasRelayed && normalizedOriginal === normalizedForwarded;
    const activeHash = normalizedForwarded || normalizedOriginal;
    const isLastRelayedHop =
      packet.transmitted && hasRelayed && forwarded.length > 0 && index === forwarded.length - 1;
    const localMatch = isLocalHashMatch(activeHash) || isLastRelayedHop;
    const activeDisplay = getPathDisplayName(
      activeHash,
      lookupNameByHashStart(activeHash),
      localMatch,
    );

    return {
      hop: index + 1,
      hash: activeHash,
      name: activeDisplay.name,
      matchDetail: activeDisplay.matchDetail,
      matchConfidence: activeDisplay.matchConfidence,
      matchCandidates: activeDisplay.matchCandidates,
      seen: normalizedOriginal,
      relayed: normalizedForwarded,
      seenName: lookupNameByHashStart(normalizedOriginal)?.name ?? null,
      relayedName: lookupNameByHashStart(normalizedForwarded)?.name ?? null,
      isUnchanged,
      changedFromSeen: hasSeen && hasRelayed && !isUnchanged,
      status:
        hasSeen && hasRelayed
          ? isUnchanged
            ? 'unchanged'
            : 'rewritten'
          : hasSeen
            ? 'seen-only'
            : 'relayed-only',
      localMatch,
    };
  });
};

const hasPartialPathMatchCandidates = (
  confidence: number | null,
  candidates: Array<{ name: string; pubkey: string; source: ContactLookupSource }>,
): boolean => {
  return confidence != null && confidence < 100 && candidates.length > 1;
};

const getBestPathMatchConfidence = (packet: Packet): number | null => {
  const confidences = getPathRows(packet)
    .map((row) => row.matchConfidence)
    .filter((confidence): confidence is number => confidence != null);

  if (confidences.length === 0) return null;
  return Math.max(...confidences);
};

const hasLowConfidencePathMatch = (packet: Packet): boolean => {
  return getPathRows(packet).some(
    (row) => row.matchConfidence != null && row.matchConfidence < 50,
  );
};

const getPathConfidenceTextClass = (confidence: number | null, isLocal: boolean): string => {
  if (isLocal) return 'text-accent-cyan';
  if (confidence == null) return 'text-content-muted';
  if (confidence >= 80) return 'text-accent-green';
  if (confidence >= 50) return 'text-accent-amber';
  return 'text-accent-red';
};

const getPathConfidenceBarClass = (confidence: number | null, isLocal: boolean): string => {
  if (isLocal) return 'bg-accent-cyan/opacity-heavy';
  if (confidence == null) return 'bg-stroke-subtle';
  if (confidence >= 80) return 'bg-accent-green/opacity-heavy';
  if (confidence >= 50) return 'bg-accent-amber/opacity-heavy';
  return 'bg-accent-red/opacity-heavy';
};

const getPathConfidenceBarWidth = (confidence: number | null, isLocal: boolean): string => {
  if (isLocal) return '100%';
  if (confidence == null) return '20%';
  return `${Math.max(8, confidence)}%`;
};

const getPathHopMarkerClass = (confidence: number | null, isLocal: boolean): string => {
  if (isLocal) return 'border-accent-cyan text-accent-cyan';
  if (confidence == null) return 'border-stroke-subtle text-content-muted';
  if (confidence >= 80) return 'border-accent-green text-accent-green';
  if (confidence >= 50) return 'border-accent-amber text-accent-amber';
  return 'border-accent-red text-accent-red';
};

const isPathModified = (packet: Packet) => {
  const original = parsePathString(packet.original_path);
  const forwarded = parsePathString(packet.forwarded_path);
  return JSON.stringify(original) !== JSON.stringify(forwarded);
};

// Parse packet structure using raw packet data or fallback to individual fields
const parsePacketStructure = (
  packet?: Packet,
): Array<{
  name: string;
  byteRange: string;
  hexData: string;
  description: string;
  fields: Array<{
    bits: string;
    name: string;
    value: string;
    binary: string;
  }>;
}> => {
  const sections: Array<{
    name: string;
    byteRange: string;
    hexData: string;
    description: string;
    fields: Array<{
      bits: string;
      name: string;
      value: string;
      binary: string;
    }>;
  }> = [];

  if (!packet) return sections;

  try {
    // Try to use raw_packet first, then fall back to individual fields
    const rawPacket = packet.raw_packet;

    if (rawPacket) {
      // Parse complete raw packet
      const cleanRawPacket = rawPacket.replace(/\s+/g, '').toUpperCase();
      let offset = 0;

      // Header (1 byte)
      if (cleanRawPacket.length >= 2) {
        const headerByte = cleanRawPacket.slice(offset, offset + 2);
        const headerValue = parseInt(headerByte, 16);

        const routeType = headerValue & 0x03;
        const payloadType = (headerValue & 0x3c) >> 2;
        const payloadVersion = (headerValue & 0xc0) >> 6;

        const routeTypeNames: Record<number, string> = {
          0x00: 'Transport Flood',
          0x01: 'Flood',
          0x02: 'Direct',
          0x03: 'Transport Direct',
        };

        const payloadTypeNames: Record<number, string> = {
          0x00: 'REQ',
          0x01: 'RESPONSE',
          0x02: 'TXT_MSG',
          0x03: 'ACK',
          0x04: 'ADVERT',
          0x05: 'GRP_TXT',
          0x06: 'GRP_DATA',
          0x07: 'ANON_REQ',
          0x08: 'PATH',
          0x09: 'TRACE',
          0x0a: 'MULTIPART',
          0x0f: 'RAW_CUSTOM',
        };

        sections.push({
          name: t('packets.header'),
          byteRange: '0',
          hexData: `0x${headerByte}`,
          description: t('packets.headerDescription'),
          fields: [
            {
              bits: '0-1',
              name: t('packets.routeType'),
              value: routeTypeNames[routeType] || t('packets.unknown'),
              binary: routeType.toString(2).padStart(2, '0'),
            },
            {
              bits: '2-5',
              name: t('packets.payloadType'),
              value: payloadTypeNames[payloadType] || t('packets.unknown'),
              binary: payloadType.toString(2).padStart(4, '0'),
            },
            {
              bits: '6-7',
              name: t('packets.version'),
              value: payloadVersion.toString(),
              binary: payloadVersion.toString(2).padStart(2, '0'),
            },
          ],
        });
        offset += 2;

        // Transport codes (4 bytes, optional)
        const hasTransportCodes = routeType === 0x00 || routeType === 0x03;
        if (hasTransportCodes && cleanRawPacket.length >= offset + 8) {
          const transportHex = cleanRawPacket.slice(offset, offset + 8);
          const code1 = parseInt(transportHex.slice(0, 4), 16);
          const code2 = parseInt(transportHex.slice(4, 8), 16);

          sections.push({
            name: t('packets.transportCodes'),
            byteRange: '1-4',
            hexData: `${transportHex.slice(0, 4)} ${transportHex.slice(4, 8)}`,
            description: t('packets.transportDescription'),
            fields: [
              {
                bits: '0-15',
                name: t('packets.code1'),
                value: code1.toString(),
                binary: code1.toString(2).padStart(16, '0'),
              },
              {
                bits: '16-31',
                name: t('packets.code2'),
                value: code2.toString(),
                binary: code2.toString(2).padStart(16, '0'),
              },
            ],
          });
          offset += 8;
        }

        // Path length (1 byte) — encoded: bits 6-7 = (hash_size - 1), bits 0-5 = hop_count
        if (cleanRawPacket.length >= offset + 2) {
          const pathLenByte = cleanRawPacket.slice(offset, offset + 2);
          const pathLenRaw = parseInt(pathLenByte, 16);
          const hashSize = (pathLenRaw >> 6) + 1;
          const hopCount = pathLenRaw & 0x3f;
          const pathByteLen = hopCount * hashSize;

          sections.push({
            name: t('packets.pathLength'),
            byteRange: `${offset / 2}`,
            hexData: `0x${pathLenByte}`,
            description: t('packets.pathLengthDescription', { hops: hopCount, size: hashSize, bytes: pathByteLen }, hopCount),
            fields: [
              {
                bits: '6-7',
                name: t('packets.hashSize'),
                value: t('packets.hashBytes', { size: hashSize }),
                binary: ((pathLenRaw >> 6) & 0x03).toString(2).padStart(2, '0'),
              },
              {
                bits: '0-5',
                name: t('packets.hopCount'),
                value: `${hopCount}`,
                binary: (pathLenRaw & 0x3f).toString(2).padStart(6, '0'),
              },
            ],
          });
          offset += 2;

          // Path data (variable length, grouped by hash_size)
          if (pathByteLen > 0 && cleanRawPacket.length >= offset + pathByteLen * 2) {
            const pathHex = cleanRawPacket.slice(offset, offset + pathByteLen * 2);
            // Group hex chars by hash_size (each byte = 2 hex chars)
            const groupRegex = new RegExp(`.{${hashSize * 2}}`, 'g');
            const groupedHashes = pathHex.match(groupRegex) || [];

            sections.push({
              name: t('packets.pathData'),
              byteRange: `${offset / 2}-${(offset + pathByteLen * 2 - 2) / 2}`,
              hexData: groupedHashes.join(' ') || pathHex,
              description: t('packets.routingHashes', { count: hopCount, size: hashSize }, hopCount),
              fields: groupedHashes.map((hash: string, i: number) => ({
                bits: `${i * hashSize * 8}-${(i + 1) * hashSize * 8 - 1}`,
                name: t('packets.hopNumber', { number: i + 1 }),
                value: hash.toUpperCase(),
                binary: t('packets.byteCount', hashSize),
              })),
            });
            offset += pathByteLen * 2;
          }
        }

        // Payload data (remaining bytes) - handle specific payload types
        if (cleanRawPacket.length > offset) {
          const payloadHex = cleanRawPacket.slice(offset);
          const payloadBytes = payloadHex.length / 2;

          // Check if this is an ADVERT packet (type 4)
          if (payloadType === 0x04) {
            // Parse ADVERT packet according to MeshCore specification
            parseAdvertPayload(sections, payloadHex, offset);
          } else {
            // Generic payload parsing for other types
            sections.push({
              name: t('packets.payloadData'),
              byteRange: `${offset / 2}-${offset / 2 + payloadBytes - 1}`,
              hexData: payloadHex.match(/.{2}/g)?.join(' ') || payloadHex,
              description: t('packets.applicationDescription'),
              fields: [
                {
                  bits: `0-${payloadBytes * 8 - 1}`,
                  name: t('packets.applicationData'),
                  value: t('packets.byteCount', payloadBytes),
                  binary: t('packets.byteBits', { bytes: payloadBytes, bits: payloadBytes * 8 }),
                },
              ],
            });
          }
        }
      }
    } else {
      // Fallback to individual field parsing

      // Header Analysis (from separate header field)
      if (packet.header) {
        const cleanHeader = packet.header.replace(/0x/gi, '').replace(/\s+/g, '').toUpperCase();
        const headerValue = parseInt(cleanHeader, 16);

        const routeType = headerValue & 0x03;
        const payloadType = (headerValue & 0x3c) >> 2;
        const payloadVersion = (headerValue & 0xc0) >> 6;

        const routeTypeNames: Record<number, string> = {
          0x00: 'Transport Flood',
          0x01: 'Flood',
          0x02: 'Direct',
          0x03: 'Transport Direct',
        };

        const payloadTypeNames: Record<number, string> = {
          0x00: 'REQ',
          0x01: 'RESPONSE',
          0x02: 'TXT_MSG',
          0x03: 'ACK',
          0x04: 'ADVERT',
          0x05: 'GRP_TXT',
          0x06: 'GRP_DATA',
          0x07: 'ANON_REQ',
          0x08: 'PATH',
          0x09: 'TRACE',
          0x0a: 'MULTIPART',
          0x0f: 'RAW_CUSTOM',
        };

        sections.push({
          name: t('packets.header'),
          byteRange: '0',
          hexData: `0x${cleanHeader}`,
          description: t('packets.headerDescription'),
          fields: [
            {
              bits: '0-1',
              name: t('packets.routeType'),
              value: routeTypeNames[routeType] || t('packets.unknown'),
              binary: routeType.toString(2).padStart(2, '0'),
            },
            {
              bits: '2-5',
              name: t('packets.payloadType'),
              value: payloadTypeNames[payloadType] || t('packets.unknown'),
              binary: payloadType.toString(2).padStart(4, '0'),
            },
            {
              bits: '6-7',
              name: t('packets.version'),
              value: payloadVersion.toString(),
              binary: payloadVersion.toString(2).padStart(2, '0'),
            },
          ],
        });

        // Transport codes (if available in separate field)
        if (packet.transport_codes) {
          sections.push({
            name: t('packets.transportCodes'),
            byteRange: '1-4',
            hexData: packet.transport_codes,
            description: t('packets.transportDescription'),
            fields: [
              {
                bits: '0-31',
                name: t('packets.transportCodes'),
                value: packet.transport_codes,
                binary: t('packets.separateField'),
              },
            ],
          });
        }

        // Path information (using original_path/forwarded_path)
        const originalPath = parsePathString(packet.original_path);
        const forwardedPath = parsePathString(packet.forwarded_path);
        if (originalPath.length > 0) {
          sections.push({
            name: t('packets.originalPath'),
            byteRange: '?',
            hexData: originalPath.join(' '),
            description: t('packets.originalPathDescription', originalPath.length),
            fields: [
              {
                bits: '0-?',
                name: t('packets.pathNodes'),
                value: t('packets.nodes', originalPath.length),
                binary: t('packets.nodeList'),
              },
            ],
          });
        }

        if (forwardedPath.length > 0) {
          sections.push({
            name: t('packets.forwardedPath'),
            byteRange: '?',
            hexData: forwardedPath.join(' '),
            description: t('packets.forwardedPathDescription', forwardedPath.length),
            fields: [
              {
                bits: '0-?',
                name: t('packets.pathNodes'),
                value: t('packets.nodes', forwardedPath.length),
                binary: t('packets.nodeList'),
              },
            ],
          });
        }
      }

      // Payload analysis (application data only)
      if (packet.payload) {
        const cleanPayload = packet.payload.replace(/\s+/g, '').toUpperCase();
        const payloadBytes = cleanPayload.length / 2;

        // Check if this is an ADVERT packet based on packet type
        const isAdvertPacket = packet.type === 4;

        if (isAdvertPacket) {
          // Parse ADVERT payload using our dedicated parser
          parseAdvertPayload(sections, cleanPayload, 0);
        } else {
          // Generic payload parsing for other packet types
          sections.push({
            name: t('packets.payloadData'),
            byteRange: `0-${payloadBytes - 1}`,
            hexData: cleanPayload.match(/.{2}/g)?.join(' ') || cleanPayload,
            description: t('packets.applicationBytes', { bytes: payloadBytes }),
            fields: [
              {
                bits: `0-${payloadBytes * 8 - 1}`,
                name: t('packets.applicationData'),
                value: t('packets.byteCount', payloadBytes),
                binary: t('packets.byteBits', { bytes: payloadBytes, bits: payloadBytes * 8 }),
              },
            ],
          });
        }
      }
    }
  } catch {
    // Fallback for errors
    sections.push({
      name: t('packets.parseError'),
      byteRange: 'N/A',
      hexData: t('packets.error'),
      description: t('packets.parseDescription'),
      fields: [
        {
          bits: 'N/A',
          name: t('packets.error'),
          value: t('packets.parseFailed'),
          binary: t('packets.invalid'),
        },
      ],
    });
  }

  return sections;
};

// Get signal quality class for SNR values (using RSSI-based utility)
const getSnrClass = (snr: number | null, rssi: number | null) => {
  if (snr == null || rssi == null) return 'text-content-muted';

  const quality = getSignalQuality(rssi);
  return quality.color;
};


// Parse LBT backoff delays from JSON string
const parseLbtDelays = (delaysJson?: string): number[] => {
  if (!delaysJson) return [];
  try {
    const parsed = JSON.parse(delaysJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

// Get LBT congestion level for visualization
const getLbtCongestionLevel = (attempts: number) => {
  if (attempts === 0)
    return {
      level: 'none',
      color: 'text-accent-green',
      bgColor: 'bg-accent-green/opacity-medium',
      label: t('packets.clearChannel'),
    };
  if (attempts <= 1)
    return {
      level: 'low',
      color: 'text-accent-cyan',
      bgColor: 'bg-accent-cyan/opacity-medium',
      label: t('packets.lightTraffic'),
    };
  if (attempts <= 2)
    return {
      level: 'moderate',
      color: 'text-accent-amber',
      bgColor: 'bg-accent-amber/opacity-medium',
      label: t('packets.moderateCongestion'),
    };
  return {
    level: 'high',
    color: 'text-accent-orange',
    bgColor: 'bg-accent-orange/opacity-medium',
    label: t('packets.heavyCongestion'),
  };
};

// Format delay time in ms
const formatDelayTime = (ms: number) => {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
};

// Close modal on escape key
const handleKeyDown = (event: KeyboardEvent) => {
  if (showRuleGuidance.value) return;
  if (event.key === 'Escape') {
    emit('close');
    return;
  }

  if (event.key === 'ArrowUp') {
    if (canGoPrevious.value) {
      event.preventDefault();
      emit('previous');
    }
    return;
  }

  if (event.key === 'ArrowDown') {
    if (canGoNext.value) {
      event.preventDefault();
      emit('next');
    }
  }
};

// Handle backdrop click
const handleBackdropClick = (event: MouseEvent) => {
  if (event.target === event.currentTarget) {
    if (showRuleGuidance.value) { closeRuleGuidance(); return; }
    emit('close');
  }
};

// Lock body scroll when modal is open
watch(
  () => props.isOpen,
  (isOpen) => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      if (shouldRefreshContactLookup()) {
        void refreshContactLookup();
      }
    } else {
      document.body.style.overflow = '';
    }
  },
  { immediate: true },
);

watch(
  () => props.packet?.packet_hash,
  () => {
    expandedPathMatchHops.value = [];
  },
);
</script>

<template>
  <Teleport to="body">
    <Transition name="modal" appear>
      <div
        v-if="isOpen && packet"
        class="modal-backdrop overflow-hidden ui-dialog-backdrop"
        @click="handleBackdropClick"
        @keydown="handleKeyDown"
        tabindex="0"
      >
        <!-- Modal Content -->
        <div class="relative w-full flex flex-col ui-dialog" :class="showRuleGuidance ? 'max-w-3xl' : 'max-w-4xl'" @click.stop>
          <section v-if="showRuleGuidance" ref="ruleGuidanceRef" role="dialog" aria-modal="true" aria-labelledby="packet-rule-guidance-title" aria-describedby="packet-rule-guidance-intro" data-testid="packet-rule-guidance" class="flex min-h-0 flex-col h-full overflow-hidden rounded-2xl border border-stroke-subtle dark:border-white/opacity-medium bg-white dark:bg-surface-elevated shadow-2xl ui-dialog-surface">
            <header class="flex shrink-0 items-start gap-3 border-b border-stroke-subtle dark:border-stroke/opacity-light ui-dialog-padding">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Info class="h-5 w-5" aria-hidden="true" /></span>
              <div class="min-w-0 flex-1">
                <h2 id="packet-rule-guidance-title" ref="ruleGuidanceTitleRef" tabindex="0" class="text-lg sm:text-xl font-semibold text-content-primary">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.title') }}</h2>
                <p class="mt-1 text-xs text-content-muted">{{ getPacketTypeName(packet.type) }}</p>
              </div>
              <button type="button" :disabled="creatingRule" :aria-label="t('common.close')" class="ui-icon-button shrink-0" @click="closeRuleGuidance">×</button>
            </header>
            <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 ui-dialog-padding" data-testid="packet-rule-guidance-body">
              <p id="packet-rule-guidance-intro" class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.intro') }}</p>
              <article class="rounded-xl border border-accent-amber/opacity-medium bg-accent-amber/opacity-light p-4 space-y-3">
                <h3 class="text-sm font-semibold text-content-primary">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.channelTitle') }}</h3>
                <p class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.channelIdentity') }}</p>
                <p class="text-sm text-content-secondary dark:text-content-muted">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.channelRecommendation') }}</p>
              </article>
              <div class="space-y-2">
                <details v-for="section in ruleGuidanceSections" :key="section" class="group rounded-xl border border-stroke-subtle dark:border-stroke/opacity-medium" :open="section === 'keys' && [5, 6].includes(packet.type)">
                  <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-content-primary">
                    {{ t(`settings.PolicyEngineSettings.packetRuleGuidance.sections.${section}.title`) }}
                    <ChevronDown class="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p class="px-4 pb-4 text-sm text-content-secondary dark:text-content-muted">{{ t(`settings.PolicyEngineSettings.packetRuleGuidance.sections.${section}.body`) }}</p>
                </details>
              </div>
              <p v-if="ruleNavigationError" role="alert" class="text-sm text-accent-red">{{ t('settings.PolicyEngineSettings.packetRuleNavigationError') }}</p>
            </div>
            <footer class="shrink-0 flex flex-wrap justify-end gap-2 border-t border-stroke-subtle dark:border-stroke/opacity-light ui-dialog-padding ui-dialog-actions">
              <button type="button" data-action="cancel-packet-rule" :disabled="creatingRule" class="cfg-btn-secondary min-h-11" @click="closeRuleGuidance">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.back') }}</button>
              <button type="button" data-action="review-packet-rule" :disabled="creatingRule" class="cfg-btn-primary min-h-11" @click="createPacketRule">{{ t('settings.PolicyEngineSettings.packetRuleGuidance.continue') }}</button>
            </footer>
          </section>
          <!-- Glass Card Container -->
          <div v-else
            class="bg-white dark:bg-surface-elevated backdrop-blur-xl rounded-[16px] sm:rounded-[20px] shadow-2xl border border-stroke-subtle dark:border-white/opacity-medium flex flex-col h-full overflow-hidden ui-dialog-surface"
          >
            <!-- Header -->
            <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between pb-3 sm:pb-4 shrink-0 gap-3 sm:gap-4 ui-dialog-padding">
              <div class="min-w-0 flex-1">
                <h2 class="text-content-primary mb-1 ui-dialog-title">
                  {{ t('packets.details') }}
                </h2>
                <div class="flex flex-wrap gap-2 mt-2">
                  <span class="inline-flex items-center rounded-full bg-accent-cyan/opacity-light text-accent-cyan px-2 py-0.5 text-[11px] sm:text-xs font-medium max-w-full truncate">
                    {{ getPacketTypeName(packet.type) }}
                  </span>
                  <span class="inline-flex items-center rounded-full bg-accent-orange/opacity-light text-accent-orange px-2 py-0.5 text-[11px] sm:text-xs font-medium max-w-full truncate">
                    {{ getRouteName(packet.route) }}
                  </span>
                </div>
              </div>
              <div class="w-full sm:w-auto flex flex-wrap items-center justify-between sm:justify-end gap-2 pt-1 sm:pt-0 ui-dialog-actions">
                <button type="button" ref="packetRuleButtonRef" data-action="packet-rule" class="cfg-btn-secondary min-h-11 text-xs max-w-full" :disabled="creatingRule" @click="openRuleGuidance">{{ t('settings.PolicyEngineSettings.createPacketRule') }}</button>
                <p v-if="ruleNavigationError" role="alert" class="text-xs text-accent-red">{{ t('settings.PolicyEngineSettings.packetRuleNavigationError') }}</p>
                <div v-if="showPacketNavigation" class="packet-navigation flex items-center gap-2">
                  <div
                    class="flex items-center rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium overflow-hidden bg-background-mute dark:bg-white/opacity-subtle"
                  >
                    <button
                      type="button"
                      class="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center text-content-secondary dark:text-content-muted hover:text-primary hover:bg-primary/opacity-light transition-colors disabled:opacity-40 disabled:cursor-not-allowed ui-icon-button"
                      :disabled="!canGoPrevious"
                      :title="t('packets.previousPacket')"
                      :aria-label="t('packets.previousPacket')"
                      @click="showPreviousPacket"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M5 15l7-7 7 7"
                        ></path>
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center text-content-secondary dark:text-content-muted hover:text-primary hover:bg-primary/opacity-light transition-colors border-l border-stroke-subtle dark:border-stroke/opacity-medium disabled:opacity-40 disabled:cursor-not-allowed ui-icon-button"
                      :disabled="!canGoNext"
                      :title="t('packets.nextPacket')"
                      :aria-label="t('packets.nextPacket')"
                      @click="showNextPacket"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M19 9l-7 7-7-7"
                        ></path>
                      </svg>
                    </button>
                  </div>
                  <span class="text-xs text-content-secondary dark:text-content-muted font-medium">
                    {{ packetPositionLabel }}
                  </span>
                </div>
                <!-- Binary Toggle Button -->
                <button
                  @click="showBinaryValues = !showBinaryValues"
                  class="min-h-11 sm:min-h-0 flex-1 sm:flex-none flex items-center justify-center gap-2 px-3 py-2 rounded-lg transition-all duration-200"
                  :class="
                    showBinaryValues
                      ? 'bg-accent-cyan/opacity-medium border border-accent-cyan/opacity-medium text-accent-cyan'
                      : 'bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary dark:text-content-muted'
                  "
                  :title="showBinaryValues ? t('packets.hideBinary') : t('packets.showBinary')"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
                    ></path>
                  </svg>
                  <span class="text-xs font-medium">{{ t('packets.binary') }}</span>
                </button>
                <!-- Close Button -->
                <button
                  type="button"
                  @click="emit('close')"
                  :aria-label="t('packets.closeDetails')"
                  :title="t('packets.close')"
                  class="w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg bg-background-mute dark:bg-white/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-medium transition-colors duration-200 text-content-secondary dark:text-content-primary hover:text-content-primary dark:hover:text-content-primary ui-icon-button"
                >
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M6 18L18 6M6 6l12 12"
                    ></path>
                  </svg>
                </button>
              </div>
            </div>

            <!-- Content Area -->
            <div class="flex-1 overflow-y-auto custom-scrollbar ui-dialog-inset">
              <!-- Section 1: Basic Information -->
              <div class="mb-6">
                <h3
                  class="text-base sm:text-lg font-semibold text-content-primary mb-4 flex items-center"
                >
                  <div class="w-2 h-2 rounded-full bg-accent-cyan/opacity-light mr-3"></div>
                  {{ t('packets.basic') }}
                </h3>
                <div class="glass-card bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[15px] p-4">
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div class="space-y-3">
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.timestamp') }}</span
                        >
                        <span
                          class="text-content-primary font-mono text-sm"
                          >{{ formatFullTime(packet.timestamp) }}</span
                        >
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.packetHash') }}</span
                        >
                        <span
                          class="text-content-primary font-mono text-xs break-all"
                          >{{ packet.packet_hash }}</span
                        >
                      </div>
                      <div
                        v-if="packet.header"
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.header') }}</span
                        >
                        <span
                          class="text-content-primary font-mono text-xs"
                          >{{ packet.header }}</span
                        >
                      </div>
                      <div class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light">
                        <span class="text-content-secondary dark:text-content-muted text-sm">{{ t('packets.size') }}</span>
                        <span class="text-content-primary text-sm">{{ t('packets.byteCount', packet.length) }}</span>
                      </div>
                    </div>
                    <div class="space-y-3">
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.type') }}</span
                        >
                        <span class="text-content-primary font-semibold"
                          >{{ packet.type }} ({{ getPacketTypeName(packet.type) }})</span
                        >
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.route') }}</span
                        >
                        <span class="text-content-primary font-semibold"
                          >{{ packet.route }} ({{ getRouteName(packet.route) }})</span
                        >
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.status') }}</span
                        >
                        <span class="font-semibold" :class="getStatusClass(packet)">{{
                          getStatusText(packet)
                        }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Section: Linked Duplicates -->
              <div v-if="linkedDuplicateSummaries.length > 0" class="mb-6">
                <h3
                  class="text-base sm:text-lg font-semibold text-content-primary mb-4 flex items-center"
                >
                  <div class="w-2 h-2 rounded-full bg-accent-amber/opacity-heavy mr-3"></div>
                  {{ t('packets.linkedDuplicates', { count: linkedDuplicateSummaries.length }) }}
                </h3>
                <div
                  class="bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[15px] p-4 border border-stroke-subtle dark:border-stroke/opacity-light space-y-3"
                >
                  <div
                    v-for="(duplicateSummary, duplicateIndex) in linkedDuplicateSummaries"
                    :key="`${duplicateSummary.packet.packet_hash}_${duplicateSummary.packet.timestamp}_${duplicateIndex}`"
                    class="glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
                  >
                    <div class="flex items-center justify-between gap-2 mb-2">
                      <span class="text-content-primary text-sm font-semibold">
                        {{ t('packets.duplicateNumber', { number: duplicateIndex + 1 }) }}
                      </span>
                      <span class="text-content-secondary dark:text-content-muted text-xs font-mono">
                        {{ formatFullTime(duplicateSummary.packet.timestamp) }}
                      </span>
                    </div>

                    <div class="mb-2 flex flex-wrap items-start justify-between gap-2 py-1 border-b border-stroke-subtle/60 dark:border-stroke/opacity-light">
                      <span class="text-content-secondary dark:text-content-muted text-xs">
                        {{ t('packets.path') }}
                      </span>
                      <span class="text-content-primary text-xs font-mono break-all text-right">
                        {{ duplicateSummary.effectivePath }}
                      </span>
                    </div>

                    <div v-if="duplicateSummary.differences.length > 0" class="space-y-1">
                      <div
                        v-for="difference in duplicateSummary.differences"
                        :key="`${duplicateSummary.packet.timestamp}_${difference.label}`"
                        class="flex flex-wrap items-start justify-between gap-2 py-1 border-b border-stroke-subtle/60 dark:border-stroke/opacity-light last:border-b-0"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-xs">
                          {{ difference.label }}
                        </span>
                        <span class="text-content-primary text-xs font-mono break-all text-right">
                          {{ difference.currentValue }} → {{ difference.duplicateValue }}
                        </span>
                      </div>
                    </div>
                    <p v-else class="text-content-secondary dark:text-content-muted text-xs italic">
                      {{ t('packets.noDifferences') }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Section 2: Payload Data -->
              <div class="mb-6">
                <h3
                  class="text-base sm:text-lg font-semibold text-content-primary mb-4 flex items-center"
                >
                  <div class="w-2 h-2 rounded-full bg-accent-orange/opacity-light mr-3"></div>
                  {{ t('packets.payloadData') }}
                </h3>
                <div
                  class="bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[15px] p-4 border border-stroke-subtle dark:border-stroke/opacity-light"
                >
                  <div class="space-y-3">
                    <div
                      class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                    >
                      <span class="text-content-secondary dark:text-content-muted text-sm"
                        >{{ t('packets.payloadLength') }}</span
                      >
                      <span class="text-content-primary"
                        >{{ t('packets.byteCount', packet.payload_length || packet.length) }}</span
                      >
                    </div>
                    <div v-if="packet.payload" class="pt-2">
                      <div class="text-content-secondary dark:text-content-muted text-sm mb-3">
                        {{ t('packets.payloadAnalysis') }}
                      </div>

                      <!-- Raw Hex Display -->
                      <div
                        class="glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] p-4 mb-4"
                      >
                        <div
                          class="text-content-secondary dark:text-content-muted text-xs mb-2 font-semibold"
                        >
                          {{ t('packets.rawHex') }}
                        </div>
                        <div class="w-full overflow-x-auto">
                          <pre
                            class="text-content-primary/opacity-heavy text-xs font-mono whitespace-pre leading-relaxed min-w-full"
                            >{{ formatPayload(packet.payload) }}</pre
                          >
                        </div>
                      </div>

                      <!-- Packet Structure Analysis -->
                      <div
                        v-for="(section, sectionIndex) in parsePacketStructure(packet).filter(
                          (s) =>
                            !s.name.includes('Parse Error') &&
                            !['Path Length', 'Path Data', 'Original Path', 'Forwarded Path'].includes(
                              s.name,
                            ),
                        )"
                        :key="sectionIndex"
                        class="mb-4"
                      >
                        <!-- Section Header -->
                        <div class="flex items-center justify-between mb-3">
                          <h4
                            class="text-content-secondary dark:text-content-primary/opacity-heavy text-sm font-semibold"
                          >
                            {{ section.name }}
                          </h4>
                          <span class="text-content-muted text-xs"
                            >{{ t('packets.bytesLabel') }} {{ section.byteRange }}</span
                          >
                        </div>

                        <!-- Hex Input Display -->
                        <div class="bg-background-mute dark:bg-white/opacity-subtle rounded-[8px] p-3 mb-3">
                          <div
                            class="font-mono text-xs text-content-primary break-all whitespace-pre-wrap leading-relaxed"
                          >
                            {{ section.hexData }}
                          </div>
                        </div>

                        <!-- Field Breakdown Table -->
                        <div class="bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[10px] overflow-hidden">
                          <!-- Desktop Table Header -->
                          <div
                            class="hidden md:grid gap-3 p-3 bg-background-mute dark:bg-white/opacity-subtle text-content-secondary dark:text-content-muted text-xs font-semibold uppercase tracking-wide"
                            :class="showBinaryValues ? 'grid-cols-4' : 'grid-cols-3'"
                          >
                            <div class="min-w-0">{{ t('packets.bits') }}</div>
                            <div class="min-w-0">{{ t('packets.field') }}</div>
                            <div class="min-w-0">{{ t('packets.value') }}</div>
                            <div v-if="showBinaryValues" class="min-w-0">{{ t('packets.binary') }}</div>
                          </div>

                          <!-- Desktop Field Rows -->
                          <div
                            v-for="(field, fieldIndex) in section.fields"
                            :key="fieldIndex"
                            class="hidden md:grid gap-3 p-3 border-b border-stroke-subtle dark:border-stroke/opacity-light last:border-b-0 hover:bg-background-mute dark:hover:bg-stroke/opacity-subtle transition-colors"
                            :class="showBinaryValues ? 'grid-cols-4' : 'grid-cols-3'"
                          >
                            <div class="text-accent-cyan text-sm font-mono break-words min-w-0">
                              {{ field.bits }}
                            </div>
                            <div
                              class="text-content-primary text-sm break-words min-w-0"
                            >
                              {{ field.name }}
                            </div>
                            <div
                              class="text-content-primary text-sm font-semibold break-all min-w-0 overflow-hidden"
                            >
                              <span class="block" :title="field.value">{{ field.value }}</span>
                            </div>
                            <div
                              v-if="showBinaryValues"
                              class="text-accent-orange text-xs font-mono break-all min-w-0 overflow-hidden"
                            >
                              <span class="block" :title="field.binary">{{ field.binary }}</span>
                            </div>
                          </div>

                          <!-- Mobile Stacked View -->
                          <div
                            v-for="(field, fieldIndex) in section.fields"
                            :key="`mobile-${fieldIndex}`"
                            class="md:hidden p-3 border-b border-stroke-subtle dark:border-stroke/opacity-light last:border-b-0 space-y-2"
                          >
                            <div class="grid grid-cols-2 gap-2">
                              <div>
                                <span
                                  class="text-content-secondary dark:text-content-muted text-xs uppercase tracking-wide"
                                  >{{ t('packets.bits') }}</span
                                >
                                <div class="text-accent-cyan text-sm font-mono break-words">
                                  {{ field.bits }}
                                </div>
                              </div>
                              <div>
                                <span
                                  class="text-content-secondary dark:text-content-muted text-xs uppercase tracking-wide"
                                  >{{ t('packets.field') }}</span
                                >
                                <div
                                  class="text-content-primary text-sm break-words"
                                >
                                  {{ field.name }}
                                </div>
                              </div>
                            </div>
                            <div>
                              <span
                                class="text-content-secondary dark:text-content-muted text-xs uppercase tracking-wide"
                                >{{ t('packets.value') }}</span
                              >
                              <div
                                class="text-content-primary text-sm font-semibold break-all"
                                :title="field.value"
                              >
                                {{ field.value }}
                              </div>
                            </div>
                            <div v-if="showBinaryValues">
                              <span
                                class="text-content-secondary dark:text-content-muted text-xs uppercase tracking-wide"
                                >{{ t('packets.binary') }}</span
                              >
                              <div
                                class="text-accent-orange text-xs font-mono break-all"
                                :title="field.binary"
                              >
                                {{ field.binary }}
                              </div>
                            </div>
                          </div>
                        </div>

                        <!-- Additional Info -->
                        <div
                          v-if="section.description"
                          class="text-content-muted text-xs italic mt-2 px-1"
                        >
                          {{ section.description }}
                        </div>
                      </div>
                    </div>
                    <div v-else class="py-2">
                      <span class="text-content-secondary dark:text-content-muted text-sm"
                        >{{ t('packets.payload') }}</span
                      >
                      <span class="text-content-muted ml-2">{{ t('packets.none') }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Section 3: Path Information -->
              <div class="mb-6">
                <h3
                  class="text-base sm:text-lg font-semibold text-content-primary mb-4 flex items-center"
                >
                  <div class="w-2 h-2 rounded-full status-dot-secondary mr-3"></div>
                  {{ t('packets.pathInformation') }}
                </h3>
                <div
                  class="bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[15px] p-4 border border-stroke-subtle dark:border-stroke/opacity-light"
                >
                  <div class="space-y-4">
                    <!-- Source and Destination -->
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.sourceHash') }}</span
                        >
                        <span
                          class="text-content-primary font-mono text-xs"
                          :class="
                            props.localHash && packet.src_hash === props.localHash
                              ? 'bg-accent-cyan/opacity-medium text-accent-cyan px-1 rounded'
                              : ''
                          "
                        >
                          {{ packet.src_hash || t('packets.unknown') }}
                        </span>
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.destinationHash') }}</span
                        >
                        <span
                          class="text-content-primary font-mono text-xs"
                          :class="
                            props.localHash && packet.dst_hash === props.localHash
                              ? 'bg-accent-cyan/opacity-medium text-accent-cyan px-1 rounded'
                              : ''
                          "
                        >
                          {{ packet.dst_hash || t('packets.broadcast') }}
                        </span>
                      </div>
                    </div>

                    <!-- Path Comparison Table -->
                    <div v-if="getPathRows(packet).length > 0" class="py-2">
                      <div class="flex flex-wrap items-center gap-2 mb-3">
                        <span class="text-content-secondary dark:text-content-muted text-sm font-medium">
                          {{ t('packets.pathView') }}
                        </span>
                        <span class="text-xs px-2 py-0.5 rounded-full bg-accent-cyan/opacity-light text-accent-cyan">
                          {{ t('packets.hops', getPathRows(packet).length) }}
                        </span>
                        <span
                          v-if="getBestPathMatchConfidence(packet) != null"
                          class="text-xs px-2 py-0.5 rounded-full bg-accent-amber/opacity-medium text-accent-amber"
                        >
                          {{ t('packets.bestMatch', { confidence: getBestPathMatchConfidence(packet) }) }}
                        </span>
                        <span
                          v-if="hasLowConfidencePathMatch(packet)"
                          class="text-xs px-2 py-0.5 rounded-full bg-accent-red/opacity-medium text-accent-red"
                        >
                          {{ t('packets.lowConfidence') }}
                        </span>
                        <span
                          v-if="contactLookupLoading"
                          class="text-xs px-2 py-0.5 rounded-full bg-background-mute text-content-muted"
                        >
                          {{ t('packets.resolving') }}
                        </span>
                      </div>

                      <div class="bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] border border-stroke-subtle dark:border-stroke/opacity-light p-3 sm:p-4">
                        <div class="relative space-y-3">
                          <div
                            v-for="(row, rowIndex) in getPathRows(packet)"
                            :key="`timeline-${row.hop}`"
                            class="relative z-10 grid grid-cols-[42px_minmax(0,1fr)] sm:grid-cols-[52px_minmax(0,1fr)] gap-3 items-center"
                          >
                            <div class="relative flex items-center justify-center self-stretch">
                              <div
                                v-if="rowIndex > 0"
                                class="absolute left-1/2 -translate-x-1/2 top-[-6px] bottom-[calc(50%+18px)] sm:bottom-[calc(50%+20px)] w-px bg-primary/opacity-medium"
                              ></div>
                              <div
                                v-if="rowIndex < getPathRows(packet).length - 1"
                                class="absolute left-1/2 -translate-x-1/2 top-[calc(50%+18px)] sm:top-[calc(50%+20px)] bottom-[-6px] w-px bg-primary/opacity-medium"
                              ></div>
                              <div
                                class="relative z-10 w-9 h-9 sm:w-10 sm:h-10 rounded-full border-2 bg-background-mute dark:bg-surface-elevated flex items-center justify-center font-mono text-xs sm:text-sm font-semibold"
                                :class="getPathHopMarkerClass(row.matchConfidence, row.localMatch)"
                              >
                                #{{ row.hop }}
                              </div>
                            </div>

                            <div
                              class="glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
                            >
                              <div class="flex items-start justify-between gap-3">
                                <div class="min-w-0 flex-1">
                                  <div
                                    class="text-xs sm:text-sm font-bold text-content-primary truncate"
                                    :title="row.name || t('packets.unknownContact')"
                                  >
                                    {{ row.name || t('packets.unknownContact') }}
                                  </div>
                                  <div
                                    v-if="row.matchDetail"
                                    class="text-[10px] sm:text-[11px] leading-tight mt-0.5"
                                    :class="
                                      getPathConfidenceTextClass(
                                        row.matchConfidence,
                                        row.localMatch,
                                      )
                                    "
                                  >
                                    {{ row.matchDetail }}
                                  </div>
                                  <button
                                    v-if="
                                      hasPartialPathMatchCandidates(
                                        row.matchConfidence,
                                        row.matchCandidates,
                                      )
                                    "
                                    type="button"
                                    class="mt-1 text-[10px] sm:text-[11px] text-accent-cyan hover:text-primary transition-colors"
                                    @click="togglePathMatchExpanded(row.hop)"
                                  >
                                    {{
                                      isPathMatchExpanded(row.hop)
                                        ? t('packets.hideMatches')
                                        : t('packets.showMatches', { count: row.matchCandidates.length - 1 })
                                    }}
                                  </button>
                                  <div
                                    v-else-if="row.localMatch"
                                    class="text-[10px] sm:text-[11px] leading-tight mt-0.5 text-accent-cyan"
                                  >
                                    {{ t('packets.currentRepeater') }}
                                  </div>
                                  <div
                                    v-if="
                                      hasPartialPathMatchCandidates(
                                        row.matchConfidence,
                                        row.matchCandidates,
                                      ) && isPathMatchExpanded(row.hop)
                                    "
                                    class="mt-2 space-y-1"
                                  >
                                    <div
                                      v-for="(candidate, candidateIndex) in row.matchCandidates.slice(1)"
                                      :key="`${row.hop}-${candidate.pubkey}-${candidateIndex}`"
                                      class="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] rounded-md px-2 py-1 bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light"
                                    >
                                      <span class="text-content-secondary dark:text-content-muted truncate">
                                        {{ candidate.name }}
                                      </span>
                                      <span class="font-mono text-content-muted">
                                        {{ formatShortPubkey(candidate.pubkey) }}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div
                                  class="font-mono text-sm sm:text-lg rounded-[10px] px-3 sm:px-4 py-1.5 sm:py-2 border min-w-[64px] sm:min-w-[84px] text-center"
                                  :class="
                                    row.hash
                                      ? row.localMatch
                                        ? 'bg-accent-cyan/opacity-medium border-accent-cyan/opacity-heavy text-accent-cyan'
                                        : 'bg-background-mute dark:bg-white/opacity-subtle border-primary/opacity-heavy text-content-primary'
                                      : 'bg-background-mute/opacity-heavy border-stroke-subtle text-content-muted'
                                  "
                                  :title="row.hash || t('packets.noHop')"
                                >
                                  {{ row.hash || '-' }}
                                </div>
                              </div>

                              <div class="mt-2">
                                <div
                                  class="h-1.5 rounded-full bg-background-mute dark:bg-stroke/opacity-subtle overflow-hidden border border-stroke-subtle/60 dark:border-stroke/opacity-light"
                                >
                                  <div
                                    class="h-full rounded-full transition-all duration-300"
                                    :class="
                                      getPathConfidenceBarClass(
                                        row.matchConfidence,
                                        row.localMatch,
                                      )
                                    "
                                    :style="{
                                      width: getPathConfidenceBarWidth(
                                        row.matchConfidence,
                                        row.localMatch,
                                      ),
                                    }"
                                  ></div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Section 4: Signal & Processing -->
              <div class="mb-6">
                <h3
                  class="text-base sm:text-lg font-semibold text-content-primary mb-4 flex items-center"
                >
                  <div class="w-2 h-2 rounded-full bg-accent-green/opacity-light mr-3"></div>
                  {{ t('packets.signalProcessing') }}
                </h3>
                <div class="glass-card bg-background-mute/opacity-heavy dark:bg-white/opacity-subtle rounded-[15px] p-4">
                  <!-- RF Metrics -->
                  <div class="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 mb-4">
                    <div
                      class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px]"
                    >
                      <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                        RSSI
                      </div>
                      <div class="text-lg font-bold text-content-primary">
                        {{ typeof packet.rssi === 'number' ? packet.rssi : 'N/A' }}
                      </div>
                      <div class="text-content-muted text-xs">dBm</div>
                    </div>
                    <div
                      class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px]"
                    >
                      <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                        SNR
                      </div>
                      <div class="text-lg font-bold" :class="getSnrClass(packet.snr, packet.rssi)">
                        {{ typeof packet.snr === 'number' ? packet.snr.toFixed(1) : 'N/A' }}
                      </div>
                      <div class="text-content-muted text-xs">dB</div>
                    </div>
                    <div
                      class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] col-span-2 md:col-span-1"
                    >
                      <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                        {{ t('packets.score') }}
                      </div>
                      <div class="text-lg font-bold text-content-primary">
                        {{ typeof packet.score === 'number' ? packet.score.toFixed(3) : 'N/A' }}
                      </div>
                    </div>
                  </div>

                  <!-- Signal Quality Visualization -->
                  <div v-if="packet.rssi != null" class="mb-4">
                    <div class="text-content-secondary dark:text-content-muted text-sm mb-2">
                      {{ t('packets.signalQuality') }}
                    </div>
                    <div class="flex items-center gap-2">
                      <SignalBars :bars="getSignalQuality(packet.rssi).bars" :color="getSignalQuality(packet.rssi).color" />
                      <span class="text-sm font-medium" :class="getSignalQuality(packet.rssi).color">
                        {{ t('packets.' + getSignalQuality(packet.rssi).quality.toLowerCase()) }}
                      </span>
                    </div>
                  </div>
                  <div v-else class="mb-4">
                    <div class="text-content-secondary dark:text-content-muted text-sm mb-2">
                      {{ t('packets.signalQuality') }}
                    </div>
                    <div class="text-content-muted text-sm italic">
                      {{ t('packets.naTx') }}
                    </div>
                  </div>

                  <!-- Path SNR Details (for trace packets) -->
                  <div
                    v-if="
                      packet.is_trace &&
                      packet.path_snr_details &&
                      packet.path_snr_details.length > 0
                    "
                    class="mb-4"
                  >
                    <div class="text-content-secondary dark:text-content-muted text-sm mb-3">
                      {{ t('packets.pathSnr', packet.path_snr_details.length) }}
                    </div>
                    <div class="space-y-2">
                      <div
                        v-for="(pathSnr, index) in packet.path_snr_details"
                        :key="index"
                        class="flex items-center justify-between p-2 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[8px]"
                      >
                        <div class="flex items-center gap-3">
                          <span class="text-content-muted text-sm"
                            >{{ index + 1 }}.</span
                          >
                          <span
                            class="font-mono text-xs text-content-primary"
                            :class="
                              props.localHash && pathSnr.hash === props.localHash
                                ? 'bg-accent-cyan/opacity-medium text-accent-cyan px-1 rounded'
                                : ''
                            "
                          >
                            {{ pathSnr.hash.toUpperCase() }}
                          </span>
                        </div>
                        <span class="text-sm font-bold" :class="getSnrClass(pathSnr.snr_db, null)">
                          {{ pathSnr.snr_db.toFixed(1) }}dB
                        </span>
                      </div>
                    </div>
                  </div>

                  <!-- LBT Metrics (only for transmitted packets) -->
                  <div
                    v-if="packet.transmitted && packet.lbt_attempts !== undefined"
                    class="mt-6 pt-4 border-t border-stroke-subtle dark:border-stroke/opacity-light"
                  >
                    <div
                      class="text-content-secondary dark:text-content-muted text-sm mb-3 flex items-center"
                    >
                      <svg
                        class="w-4 h-4 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                        ></path>
                      </svg>
                      {{ t('packets.lbtMetrics') }}
                    </div>

                    <!-- LBT Summary Cards -->
                    <div class="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
                      <!-- Attempts Card -->
                      <div
                        class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] col-span-2 md:col-span-1"
                      >
                        <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                          {{ t('packets.cadAttempts') }}
                        </div>
                        <div
                          class="text-2xl font-bold text-content-primary"
                        >
                          {{ packet.lbt_attempts }}
                        </div>
                      </div>

                      <!-- Total Delay Card -->
                      <div
                        class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px]"
                      >
                        <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                          {{ t('packets.totalLbtDelay') }}
                        </div>
                        <div
                          class="text-2xl font-bold text-content-primary"
                        >
                          {{
                            formatDelayTime(
                              parseLbtDelays(packet.lbt_backoff_delays_ms).reduce(
                                (a, b) => a + b,
                                0,
                              ),
                            )
                          }}
                        </div>
                        <div class="text-content-muted text-xs mt-1">
                          {{ t('packets.backoffs', parseLbtDelays(packet.lbt_backoff_delays_ms).length) }}
                        </div>
                      </div>

                      <!-- Channel Status Card -->
                      <div
                        class="text-center p-3 glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px]"
                      >
                        <div class="text-content-secondary dark:text-content-muted text-xs mb-1">
                          {{ t('packets.channelStatus') }}
                        </div>
                        <div
                          class="text-lg font-bold"
                          :class="
                            packet.lbt_channel_busy
                              ? 'text-accent-amber'
                              : 'text-accent-green'
                          "
                        >
                          {{ packet.lbt_channel_busy ? t('packets.busy') : t('packets.clear') }}
                        </div>
                        <div class="text-content-muted text-xs mt-1">
                          {{ packet.lbt_channel_busy ? t('packets.waitedForClear') : t('packets.immediateTx') }}
                        </div>
                      </div>
                    </div>

                    <!-- Backoff Pattern Visualization (if there were retries) -->
                    <div
                      v-if="parseLbtDelays(packet.lbt_backoff_delays_ms).length > 0"
                      class="glass-card bg-background-mute dark:bg-white/opacity-subtle rounded-[10px] p-4"
                    >
                      <div
                        class="text-content-secondary dark:text-content-muted text-xs mb-3 font-semibold"
                      >
                        {{ t('packets.backoffPattern') }}
                      </div>

                      <!-- Timeline visualization -->
                      <div class="space-y-3">
                        <div
                          v-for="(delay, index) in parseLbtDelays(packet.lbt_backoff_delays_ms)"
                          :key="index"
                          class="flex items-center gap-3"
                        >
                          <!-- Attempt number -->
                          <div class="flex-shrink-0 w-16 text-right">
                            <span class="text-content-secondary dark:text-content-muted text-xs"
                              >{{ t('packets.attempt', { number: index + 1 }) }}</span
                            >
                          </div>

                          <!-- Delay bar -->
                          <div class="flex-1 relative">
                            <div
                              class="h-8 rounded-lg overflow-hidden bg-background-mute dark:bg-stroke/opacity-subtle relative"
                            >
                              <div
                                class="h-full rounded-lg transition-all duration-300"
                                :class="[
                                  index === 0
                                    ? 'bg-gradient-to-r from-cyan-500/50 to-cyan-600/50'
                                    : index === 1
                                      ? 'bg-gradient-to-r from-yellow-500/50 to-yellow-600/50'
                                      : index === 2
                                        ? 'bg-gradient-to-r from-orange-500/50 to-orange-600/50'
                                        : 'bg-gradient-to-r from-red-500/50 to-red-600/50',
                                ]"
                                :style="{
                                  width: `${Math.min(100, (delay / Math.max(...parseLbtDelays(packet.lbt_backoff_delays_ms))) * 100)}%`,
                                }"
                              >
                                <!-- Delay text overlay -->
                                <div class="absolute inset-0 flex items-center px-3">
                                  <span
                                    class="text-content-primary text-xs font-mono font-semibold"
                                    >{{ formatDelayTime(delay) }}</span
                                  >
                                </div>
                              </div>
                            </div>
                          </div>

                          <!-- Percentage of total -->
                          <div class="flex-shrink-0 w-12 text-left">
                            <span class="text-content-muted text-xs">
                              {{
                                Math.round(
                                  (delay /
                                    parseLbtDelays(packet.lbt_backoff_delays_ms).reduce(
                                      (a, b) => a + b,
                                      0,
                                    )) *
                                    100,
                                )
                              }}%
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Processing Info -->
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div class="space-y-2">
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.txDelay') }}</span
                        >
                        <span class="text-content-primary">
                          {{
                            Number(packet.tx_delay_ms) > 0
                              ? Number(packet.tx_delay_ms).toFixed(1) + 'ms'
                              : '-'
                          }}
                        </span>
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.transmitted') }}</span
                        >
                        <span
                          :class="
                            packet.transmitted
                              ? 'text-accent-green'
                              : 'text-accent-red'
                          "
                        >
                          {{ packet.transmitted ? t('packets.yes') : t('packets.no') }}
                        </span>
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.rxRadio') }}</span
                        >
                        <span class="text-content-primary font-mono text-xs">
                          {{ packet.rx_radio_id || 'N/A' }}
                        </span>
                      </div>
                    </div>
                    <div class="space-y-2">
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.txRadio') }}</span
                        >
                        <span class="text-content-primary font-mono text-xs">
                          {{ packet.transmitted ? (packet.tx_radio_id || 'N/A') : '-' }}
                        </span>
                      </div>
                      <div
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.isDuplicate') }}</span
                        >
                        <span
                          :class="
                            packet.is_duplicate
                              ? 'text-accent-amber'
                              : 'text-content-muted'
                          "
                        >
                          {{ packet.is_duplicate ? t('packets.yes') : t('packets.no') }}
                        </span>
                      </div>
                      <div
                        v-if="packet.drop_reason"
                        class="packet-field-row flex justify-between py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light"
                      >
                        <span class="text-content-secondary dark:text-content-muted text-sm"
                          >{{ t('packets.dropReason') }}</span
                        >
                        <span class="text-accent-red text-sm">{{
                          packet.drop_reason
                        }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Footer -->
            <div
              class="pt-3 sm:pt-4 border-t border-stroke-subtle dark:border-stroke/opacity-light flex justify-end flex-shrink-0 ui-dialog-padding"
            >
              <button
                type="button"
                @click="emit('close')"
                :aria-label="t('packets.closeDetails')"
                class="min-h-11 w-full sm:w-auto px-6 py-2 bg-gradient-to-r from-cyan-500/20 to-cyan-400/20 hover:from-cyan-500/30 hover:to-cyan-400/30 border border-accent-cyan/opacity-medium rounded-[10px] text-content-primary transition-all duration-200 backdrop-blur-sm"
              >
                {{ t('packets.close') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
@media (max-width: 639px) {
  .packet-field-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.375rem;
  }

  .packet-field-row > span {
    max-width: 100%;
    overflow-wrap: anywhere;
  }
}

@media (max-width: 380px) {
  .packet-navigation {
    width: 100%;
  }
}

/* Modal transitions */
.modal-enter-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.modal-leave-active {
  transition: all 0.2s ease-in;
}
.modal-enter-from {
  opacity: 0;
  transform: scale(0.95) translateY(-10px);
}
.modal-leave-to {
  opacity: 0;
  transform: scale(1.05);
}

/* Custom scrollbar */
.custom-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--color-surface) 35%, transparent) transparent;
}

.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: color-mix(in srgb, var(--color-surface) 12%, transparent);
  border-radius: 3px;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--color-surface) 35%, transparent);
  border-radius: 3px;
}

.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--color-surface) 45%, transparent);
}

/* Glass card enhancement */
.glass-card {
  backdrop-filter: blur(50px);
}
</style>
