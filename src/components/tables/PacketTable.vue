<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { ref, computed, onMounted, onBeforeUnmount, watch, useId } from 'vue';
import { ArrowRight, Copy, Pause, Play, SlidersHorizontal, Check, X, ArrowDown } from '@lucide/vue';
import { usePacketStore } from '@/stores/packets';
import { useDataService } from '@/stores/dataService';
import type { RecentPacket } from '@/types/api';
import PacketDetailsModal from '@/components/modals/PacketDetailsModal.vue';
import Spinner from '@/components/ui/Spinner.vue';
import HopConnector from '@/components/ui/HopConnector.vue';
import SignalBars from '@/components/ui/SignalBars.vue';
import MetricsStorageBadge from '@/components/ui/MetricsStorageBadge.vue';
import { useSignalQuality } from '@/composables/useSignalQuality';
import { getPreference, setPreference } from '@/utils/preferences';

const props = withDefaults(
  defineProps<{
    mode?: 'dashboard' | 'archive';
    title?: string;
    defaultHours?: number;
  }>(),
  {
    mode: 'dashboard',
    title: undefined,
    defaultHours: 24,
  },
);

defineOptions({ name: 'PacketTable' });
const { t, locale } = useI18n();

const visibleTitle = computed(() => props.title ?? t(props.mode === 'archive' ? 'packets.archive' : 'packets.recent'));

const packetStore = usePacketStore();
const { getSignalQualityFromSNR } = useSignalQuality();
const dataService = useDataService();
const currentPage = ref(1);
const itemsPerPage = 10;

const archiveStart = ref<number>(Math.floor((Date.now() - props.defaultHours * 60 * 60 * 1000) / 1000));
const archiveEnd = ref<number>(Math.floor(Date.now() / 1000));
const archiveQuery = ref('');
const archiveRangeOptions = computed(() => [
  { label: t('packets.rangeHours', { count: 1 }), hours: 1 },
  { label: t('packets.rangeHours', { count: 6 }), hours: 6 },
  { label: t('packets.rangeHours', { count: 24 }), hours: 24 },
  { label: t('packets.rangeDays', { count: 7 }), hours: 24 * 7 },
  { label: t('packets.rangeDays', { count: 30 }), hours: 24 * 30 },
] as const);
const archiveAutoUpdateEnabled = ref<boolean>(
  getPreference('packetArchive_autoUpdateEnabled', true),
);
const archiveSnapshotPackets = ref<RecentPacket[]>([]);

const toDatetimeLocalInputValue = (value: number): string => {
  const dt = new Date(value * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};

const archiveStartInput = computed({
  get: () => toDatetimeLocalInputValue(archiveStart.value),
  set: (value: string) => {
    if (!value) return;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) archiveStart.value = Math.floor(parsed.getTime() / 1000);
  },
});

const archiveEndInput = computed({
  get: () => toDatetimeLocalInputValue(archiveEnd.value),
  set: (value: string) => {
    if (!value) return;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) archiveEnd.value = Math.floor(parsed.getTime() / 1000);
  },
});

// Record limit management
const currentLimit = ref(100);
const isLoadingMore = ref(false);
const maxLimit = 1000; // Reasonable maximum to prevent performance issues

// Debounced loading state
const showLoadingIndicator = ref(false);
let hideTimeout: number | null = null;

// Watch store's loading state
watch(
  () => packetStore.isLoading,
  (isLoading) => {
    if (isLoading) {
      // Show immediately when loading starts
      if (hideTimeout) {
        clearTimeout(hideTimeout);
        hideTimeout = null;
      }
      showLoadingIndicator.value = true;
    } else {
      // Keep showing for 600ms after loading finishes
      hideTimeout = window.setTimeout(() => {
        showLoadingIndicator.value = false;
        hideTimeout = null;
      }, 600);
    }
  },
);

// Modal state
const selectedPacket = ref<RecentPacket | null>(null);
const isModalOpen = ref(false);
const selectedModalIndex = ref<number | null>(null);
const modalDetailsRequestToken = ref(0);

const isSamePacket = (
  left: RecentPacket | null | undefined,
  right: RecentPacket | null | undefined,
): boolean => {
  if (!left || !right) return false;
  if (left.id != null && right.id != null) return left.id === right.id;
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

// Open packet details modal, then enrich with full detail fields (header, raw_packet)
// lazily so the list queries stay lean.
const hydrateSelectedPacket = async (packet: RecentPacket, expectedIndex: number | null) => {
  if ((packet.id || packet.packet_hash) && (!packet.header || !packet.raw_packet)) {
    const requestToken = ++modalDetailsRequestToken.value;
    try {
      const full = packet.id != null
        ? await packetStore.getPacketById(packet.id)
        : await packetStore.getPacketByHash(packet.packet_hash);
      if (
        full &&
        modalDetailsRequestToken.value === requestToken &&
        selectedPacket.value &&
        isSamePacket(selectedPacket.value, packet) &&
        selectedModalIndex.value === expectedIndex
      ) {
        selectedPacket.value = { ...selectedPacket.value, ...full };
      }
    } catch {
      // Non-fatal: modal renders with partial data
    }
  }
};

const openPacketDetails = async (packet: RecentPacket) => {
  const currentIndex = modalPacketOrder.value.findIndex((candidate) =>
    isSamePacket(candidate, packet),
  );
  selectedModalIndex.value = currentIndex >= 0 ? currentIndex : null;
  selectedPacket.value = packet;
  isModalOpen.value = true;
  await hydrateSelectedPacket(packet, selectedModalIndex.value);
};

const openPacketDetailsByIndex = async (index: number) => {
  const targetPacket = modalPacketOrder.value[index];
  if (!targetPacket) return;
  selectedModalIndex.value = index;
  selectedPacket.value = targetPacket;
  isModalOpen.value = true;
  await hydrateSelectedPacket(targetPacket, index);
};

const showPreviousPacket = async () => {
  if (selectedModalIndex.value == null || selectedModalIndex.value <= 0) return;
  await openPacketDetailsByIndex(selectedModalIndex.value - 1);
};

const showNextPacket = async () => {
  if (
    selectedModalIndex.value == null ||
    selectedModalIndex.value >= modalPacketOrder.value.length - 1
  ) {
    return;
  }
  await openPacketDetailsByIndex(selectedModalIndex.value + 1);
};

// Close modal
const closeModal = () => {
  isModalOpen.value = false;
  selectedPacket.value = null;
  selectedModalIndex.value = null;
  modalDetailsRequestToken.value += 1;
};

// Filter states
const selectedType = ref<string>(getPreference('packetTable_selectedType', 'all'));
const selectedRoute = ref<string>(getPreference('packetTable_selectedRoute', 'all'));
const selectedDropReason = ref<string>(getPreference('packetArchive_selectedDropReason', 'all'));
const showOnlyNewPackets = ref<boolean>(false); // Don't persist - temporary filter
const newPacketsTimestamp = ref<number | null>(null);
const dashboardPaused = ref(false);
const dashboardSnapshot = ref<RecentPacket[]>([]);
const dashboardFiltersOpen = ref(false);
const filtersId = useId();
const dashboardFilterCount = computed(() =>
  Number(selectedType.value !== 'all') + Number(selectedRoute.value !== 'all') + Number(showOnlyNewPackets.value),
);

const toggleDashboardPause = () => {
  if (!dashboardPaused.value) {
    // Freeze only this view; websocket collection and the shared store stay live.
    dashboardSnapshot.value = packetStore.recentPackets.map(packet => ({
      ...packet,
      original_path: Array.isArray(packet.original_path) ? [...packet.original_path] : packet.original_path,
      forwarded_path: Array.isArray(packet.forwarded_path) ? [...packet.forwarded_path] : packet.forwarded_path,
    }));
  } else {
    dashboardSnapshot.value = [];
  }
  dashboardPaused.value = !dashboardPaused.value;
};

// Available filter options
const packetTypes = ['all', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];
const routeOptions = computed(() => [
  { value: 'all', label: t('packets.allRoutes') },
  { value: '0', label: 'flood_transport' },
  { value: '1', label: 'flood' },
  { value: '2', label: 'direct' },
  { value: '3', label: 'direct_transport' },
] as const);
const DROP_REASON_NONE = '__none__';
const expandedDuplicateGroups = ref<Set<string>>(new Set());

interface PacketGroup {
  key: string;
  packetHash: string;
  packets: RecentPacket[];
  primary: RecentPacket;
  duplicates: RecentPacket[];
  duplicateCount: number;
  hasDuplicates: boolean;
}

interface PacketRowMeta {
  group: PacketGroup;
  isPrimary: boolean;
  duplicateIndex: number;
}

// Watch for changes and persist to localStorage
watch(selectedType, (value) => {
  setPreference('packetTable_selectedType', value);
  currentPage.value = 1; // Reset to page 1 when filter changes
  if (props.mode === 'archive') {
    void fetchData();
  }
});

watch(selectedRoute, (value) => {
  setPreference('packetTable_selectedRoute', value);
  currentPage.value = 1; // Reset to page 1 when filter changes
  if (props.mode === 'archive') {
    void fetchData();
  }
});

watch(selectedDropReason, (value) => {
  setPreference('packetArchive_selectedDropReason', value);
  currentPage.value = 1; // Reset to page 1 when filter changes
});
watch(showOnlyNewPackets, () => {
  currentPage.value = 1; // Reset to page 1 when filter changes
});

watch(
  [archiveStart, archiveEnd],
  () => {
    currentPage.value = 1;
    if (props.mode === 'archive') {
      void fetchData();
    }
  },
  { flush: 'post' },
);

watch(archiveQuery, () => {
  currentPage.value = 1;
});

watch(archiveAutoUpdateEnabled, (enabled) => {
  setPreference('packetArchive_autoUpdateEnabled', enabled);

  if (props.mode !== 'archive') return;

  if (enabled) {
    void fetchData();
    return;
  }

  archiveSnapshotPackets.value = [...packetStore.recentPackets];
});

const packetSource = computed(() => {
  if (props.mode === 'dashboard' && dashboardPaused.value) return dashboardSnapshot.value;
  if (props.mode === 'archive' && !archiveAutoUpdateEnabled.value) {
    return archiveSnapshotPackets.value;
  }
  return packetStore.recentPackets;
});

function normalizeDropReason(reason: string | null | undefined): string {
  if (!reason) return '';
  return reason.trim().toLowerCase();
}

const dropReasonOptions = computed(() => {
  const uniqueReasons = new Map<string, string>();

  for (const packet of packetSource.value) {
    const normalized = normalizeDropReason(packet.drop_reason);
    if (!normalized || uniqueReasons.has(normalized)) continue;
    uniqueReasons.set(normalized, packet.drop_reason!.trim());
  }

  const options = [{ value: 'all', label: t('packets.allDropReasons') }, { value: DROP_REASON_NONE, label: t('packets.noDropReason') }];
  for (const [value, label] of uniqueReasons.entries()) {
    options.push({ value, label });
  }
  return options;
});

const setArchiveRange = (hours: number) => {
  const now = Math.floor(Date.now() / 1000);
  archiveEnd.value = now;
  archiveStart.value = Math.floor(now - hours * 60 * 60);
};

const formatArchiveRange = computed(() => {
  if (archiveEnd.value <= archiveStart.value) return t('packets.customRange');
  const start = new Date(archiveStart.value * 1000);
  const end = new Date(archiveEnd.value * 1000);
  return `${start.toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })} ${start.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })} → ${end.toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })} ${end.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
});

const filteredPackets = computed(() => {
  let filtered = packetSource.value;

  if (selectedType.value !== 'all') {
    const typeNum = parseInt(selectedType.value);
    filtered = filtered.filter((packet) => packet.type === typeNum);
  }

  if (selectedRoute.value !== 'all') {
    filtered = filtered.filter((packet) => getRouteFilterValue(packet.route) === selectedRoute.value);
  }

  if (props.mode === 'archive' && selectedDropReason.value !== 'all') {
    if (selectedDropReason.value === DROP_REASON_NONE) {
      filtered = filtered.filter((packet) => !normalizeDropReason(packet.drop_reason));
    } else {
      filtered = filtered.filter(
        (packet) => normalizeDropReason(packet.drop_reason) === selectedDropReason.value,
      );
    }
  }

  if (props.mode === 'archive' && archiveQuery.value.trim()) {
    const query = archiveQuery.value.trim().toLowerCase();
    filtered = filtered.filter((packet) => {
      const searchable = [
        packet.packet_hash,
        packet.src_hash,
        packet.dst_hash,
        packet.rx_radio_id,
        packet.tx_radio_id,
        packet.drop_reason,
        getPacketTypeName(packet.type),
        getRouteTypeName(packet.route),
        packet.payload,
        packet.header,
        packet.raw_packet,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return searchable.includes(query);
    });
  }

  // Filter for new packets only if enabled
  if (showOnlyNewPackets.value && newPacketsTimestamp.value !== null) {
    filtered = filtered.filter((packet) => packet.timestamp >= newPacketsTimestamp.value!);
  }

  return filtered;
});
const filteredPacketGroups = computed<PacketGroup[]>(() => {
  const grouped = new Map<string, PacketGroup>();
  const orderedGroups: PacketGroup[] = [];

  filteredPackets.value.forEach((packet, index) => {
    const packetHash = packet.packet_hash?.trim();
    const key = packetHash ? `hash:${packetHash}` : `nohash:${packet.timestamp}:${index}`;
    const existing = grouped.get(key);

    if (existing) {
      existing.packets.push(packet);
      return;
    }

    const group: PacketGroup = {
      key,
      packetHash: packetHash ?? '',
      packets: [packet],
      primary: packet,
      duplicates: [],
      duplicateCount: 0,
      hasDuplicates: false,
    };
    grouped.set(key, group);
    orderedGroups.push(group);
  });

  return orderedGroups.map((group) => {
    // For grouped hash variants, show the copy that actually forwarded first.
    // This keeps RX/TX radio ids aligned with what operators see in TX logs.
    const forwardedIndex = group.packets.findIndex(
      (packet) => packet.transmitted && !packet.drop_reason,
    );
    const transmittedIndex =
      forwardedIndex >= 0
        ? forwardedIndex
        : group.packets.findIndex((packet) => packet.transmitted);
    const nonDuplicateIndex =
      transmittedIndex >= 0
        ? transmittedIndex
        : group.packets.findIndex((packet) => !packet.is_duplicate);
    const primaryIndex = nonDuplicateIndex >= 0 ? nonDuplicateIndex : 0;
    const primary = group.packets[primaryIndex];
    const duplicates = group.packets.filter((_, index) => index !== primaryIndex);
    return {
      ...group,
      primary,
      duplicates,
      duplicateCount: duplicates.length,
      hasDuplicates: duplicates.length > 0,
    };
  });
});

const paginatedPacketGroups = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage;
  const end = start + itemsPerPage;
  return filteredPacketGroups.value.slice(start, end);
});

const modalPacketOrder = computed(() => {
  return filteredPacketGroups.value.flatMap((group) => [group.primary, ...group.duplicates]);
});

const selectedPacketLinkedDuplicates = computed(() => {
  const activePacket = selectedPacket.value;
  if (!activePacket) return [];

  const group = filteredPacketGroups.value.find((candidateGroup) =>
    candidateGroup.packets.some((packet) => isSamePacket(packet, activePacket)),
  );

  return group?.packets ?? [];
});

const canNavigatePrevious = computed(() => {
  return selectedModalIndex.value != null && selectedModalIndex.value > 0;
});

const canNavigateNext = computed(() => {
  return (
    selectedModalIndex.value != null &&
    selectedModalIndex.value < modalPacketOrder.value.length - 1
  );
});

const paginatedPacketMeta = computed(() => {
  const meta = new Map<RecentPacket, PacketRowMeta>();
  for (const group of paginatedPacketGroups.value) {
    meta.set(group.primary, { group, isPrimary: true, duplicateIndex: 0 });
    group.duplicates.forEach((packet, index) => {
      meta.set(packet, { group, isPrimary: false, duplicateIndex: index + 1 });
    });
  }
  return meta;
});

const totalPages = computed(() => {
  return Math.ceil(filteredPacketGroups.value.length / itemsPerPage);
});

watch(
  filteredPacketGroups,
  (groups) => {
    const validGroupKeys = new Set(
      groups.filter((group) => group.hasDuplicates).map((group) => group.key),
    );
    const cleanedExpanded = new Set(
      [...expandedDuplicateGroups.value].filter((key) => validGroupKeys.has(key)),
    );

    if (cleanedExpanded.size !== expandedDuplicateGroups.value.size) {
      expandedDuplicateGroups.value = cleanedExpanded;
    }

    if (totalPages.value > 0 && currentPage.value > totalPages.value) {
      currentPage.value = totalPages.value;
    }
  },
  { immediate: true },
);

watch(
  [modalPacketOrder, selectedPacket, isModalOpen],
  ([orderedPackets, activePacket, modalOpen]) => {
    if (!modalOpen || !activePacket) return;
    const nextIndex = orderedPackets.findIndex((packet) => isSamePacket(packet, activePacket));
    selectedModalIndex.value = nextIndex >= 0 ? nextIndex : null;
  },
  { immediate: true },
);

// Check if we're on the last page and might need more data
const isOnLastPage = computed(() => {
  return currentPage.value === totalPages.value;
});

// Check if we might have more data to load (reached current limit)
const mightHaveMoreData = computed(() => {
  return packetSource.value.length >= currentLimit.value && currentLimit.value < maxLimit && !(props.mode === 'dashboard' && dashboardPaused.value);
});

// Check if we should show the "Load More" option
const shouldShowLoadMore = computed(() => {
  return isOnLastPage.value && mightHaveMoreData.value && !isLoadingMore.value;
});

const getPacketMeta = (packet: RecentPacket): PacketRowMeta | undefined => {
  return paginatedPacketMeta.value.get(packet);
};

const isPrimaryGroupRow = (packet: RecentPacket): boolean => {
  return getPacketMeta(packet)?.isPrimary ?? true;
};

const isDuplicateGroupRow = (packet: RecentPacket): boolean => {
  return !isPrimaryGroupRow(packet);
};
const isExpandedPrimaryGroupRow = (packet: RecentPacket): boolean => {
  return hasDuplicateGroup(packet) && duplicateGroupExpanded(packet);
};

const hasDuplicateGroup = (packet: RecentPacket): boolean => {
  const meta = getPacketMeta(packet);
  return Boolean(meta?.isPrimary && meta.group.hasDuplicates);
};

const duplicateCount = (packet: RecentPacket): number => {
  const meta = getPacketMeta(packet);
  if (!meta?.isPrimary) return 0;
  return meta.group.duplicateCount;
};

const duplicateToggleLabel = (packet: RecentPacket): string => {
  const count = duplicateCount(packet);
  return t(duplicateGroupExpanded(packet) ? 'packets.hideDuplicates' : 'packets.showDuplicates', count);
};

const duplicateGroupExpanded = (packet: RecentPacket): boolean => {
  const meta = getPacketMeta(packet);
  if (!meta?.isPrimary) return false;
  return expandedDuplicateGroups.value.has(meta.group.key);
};

const duplicateRowIndex = (packet: RecentPacket): number => {
  const meta = getPacketMeta(packet);
  if (!meta || meta.isPrimary) return 0;
  return meta.duplicateIndex;
};

const duplicateGroupSize = (packet: RecentPacket): number => {
  const meta = getPacketMeta(packet);
  return meta?.group.packets.length ?? 1;
};

const isFirstDuplicateRow = (packet: RecentPacket): boolean => {
  return duplicateRowIndex(packet) === 1;
};

const visiblePacketsForGroup = (group: PacketGroup): RecentPacket[] => {
  if (group.hasDuplicates && expandedDuplicateGroups.value.has(group.key)) {
    return [group.primary, ...group.duplicates];
  }
  return [group.primary];
};

const toggleDuplicateGroup = (packet: RecentPacket): void => {
  const meta = getPacketMeta(packet);
  if (!meta?.isPrimary || !meta.group.hasDuplicates) return;

  const next = new Set(expandedDuplicateGroups.value);
  if (next.has(meta.group.key)) {
    next.delete(meta.group.key);
  } else {
    next.add(meta.group.key);
  }
  expandedDuplicateGroups.value = next;
};

const formatTime = (timestamp: number) => {
  return new Date(timestamp * 1000).toLocaleTimeString();
};

const getPacketTypeName = (type: number) => {
  const typeNames: Record<number, string> = {
    0: 'REQ',
    1: 'RESPONSE',
    2: 'TXT_MSG',
    3: 'ACK',
    4: 'ADVERT',
    5: 'GRP_TXT',
    6: 'GRP_DATA',
    7: 'ANON_REQ',
    8: 'PATH',
    9: 'TRACE',
    10: 'MULTI_PART',
    11: 'CONTROL',
  };
  return typeNames[type] || `TYPE_${type}`;
};

function getRouteFilterValue(route: number | string | null | undefined): string {
  if (route == null) return '';

  if (typeof route === 'number' && Number.isFinite(route)) {
    return String(route);
  }

  const normalized = String(route).trim().toLowerCase();
  const aliases: Record<string, string> = {
    flood_transport: '0',
    transport_flood: '0',
    't-flood': '0',
    flood: '1',
    direct: '2',
    direct_transport: '3',
    transport_direct: '3',
    't-direct': '3',
  };

  if (normalized in aliases) {
    return aliases[normalized];
  }

  return normalized;
}

function getRouteTypeName(route: number | string) {
  const routeNames: Record<string, string> = {
    '0': 'flood_transport',
    '1': 'flood',
    '2': 'direct',
    '3': 'direct_transport',
  };
  const routeValue = getRouteFilterValue(route);
  return routeNames[routeValue] || `Route ${route}`;
}

const getGroupSummary = (group: PacketGroup) => {
  const forwardedCount = group.packets.filter(
    (packet) => packet.transmitted && !packet.drop_reason,
  ).length;
  const droppedCount = group.packets.filter((packet) => Boolean(packet.drop_reason)).length;

  if (forwardedCount > 0 && droppedCount > 0) {
    return {
      label: t('packets.forwardedDrops', droppedCount),
      className: 'text-accent-green',
      forwardedCount,
      droppedCount,
    };
  }

  if (forwardedCount > 0) {
    return {
      label: t('packets.forwarded'),
      className: 'text-accent-green',
      forwardedCount,
      droppedCount,
    };
  }

  if (droppedCount > 0) {
    return {
      label: t('packets.droppedCopies', droppedCount),
      className: 'text-accent-red',
      forwardedCount,
      droppedCount,
    };
  }

  return {
    label: t('packets.received'),
    className: 'text-primary',
    forwardedCount,
    droppedCount,
  };
};

const getStatusClass = (packet: RecentPacket) => {
  const group = getPacketMeta(packet)?.group;
  if (group && getPacketMeta(packet)?.isPrimary) {
    return getGroupSummary(group).className;
  }
  return packet.transmitted ? 'text-accent-green' : 'text-primary';
};

const getStatusText = (packet: RecentPacket) => {
  const meta = getPacketMeta(packet);
  if (meta?.isPrimary && meta.group.hasDuplicates) {
    return getGroupSummary(meta.group).label;
  }
  if (packet.drop_reason) {
    return t('packets.dropped');
  }
  return packet.transmitted ? t('packets.forward') : t('packets.received');
};

const isPolicyBlockedPacket = (packet: RecentPacket) => {
  const reason = packet.drop_reason?.toLowerCase();
  return Boolean(reason && reason.includes('policy blocked'));
};

const getPacketRowClass = (packet: RecentPacket) => {
  if (!isPolicyBlockedPacket(packet)) {
    return '';
  }

  return '';
};

function getRouteClass(route: number | string) {
  const routeValue = getRouteFilterValue(route);
  return routeValue === '0' || routeValue === '1'
    ? 'bg-badge-cyan-bg text-badge-cyan-text'
    : 'bg-badge-neutral-bg text-badge-neutral-text';
}

const getPacketTypeIndicatorColor = (type: number) => {
  const colors: Record<number, string> = {
    0: 'bg-primary', // REQ - Primary cyan
    1: 'bg-accent-green', // RESPONSE - Green
    2: 'bg-secondary', // TXT_MSG - Yellow
    3: 'bg-accent-purple', // ACK - Purple
    4: 'bg-accent-red', // ADVERT - Red
    5: 'bg-accent-cyan', // GRP_TXT - Cyan
    6: 'bg-primary', // GRP_DATA - Primary (reuse)
    7: 'bg-accent-purple', // ANON_REQ - Purple (reuse)
    8: 'bg-accent-green', // PATH - Green (reuse)
    9: 'bg-secondary', // TRACE - Yellow (reuse)
  };
  return colors[type] || 'bg-background-mute';
};

const getPacketTypeColor = (type: number) => {
  const colors: Record<number, string> = {
    0: 'border-l-primary', // REQ - Primary cyan
    1: 'border-l-accent-green', // RESPONSE - Green
    2: 'border-l-accent-amber', // TXT_MSG - Yellow
    3: 'border-l-accent-purple', // ACK - Purple
    4: 'border-l-accent-red', // ADVERT - Red
    5: 'border-l-accent-cyan', // GRP_TXT - Cyan
    6: 'border-l-primary', // GRP_DATA - Primary (reuse)
    7: 'border-l-accent-purple', // ANON_REQ - Purple (reuse)
    8: 'border-l-accent-green', // PATH - Green (reuse)
    9: 'border-l-accent-amber', // TRACE - Yellow (reuse)
  };
  return colors[type] || 'border-l-gray-500';
};

// Get LBT indicator color based on attempts
const getLbtIndicatorColor = (packet: RecentPacket) => {
  if (!packet.transmitted || !packet.lbt_attempts || packet.lbt_attempts === 0) {
    return 'status-dot-green'; // Clear channel or no LBT needed
  }
  if (packet.lbt_attempts === 1) {
    return 'status-dot-muted'; // Light congestion
  }
  if (packet.lbt_attempts === 2) {
    return 'status-dot-amber'; // Moderate congestion
  }
  return 'status-dot-red'; // Heavy congestion (3+)
};

// Format delay value - convert to seconds if >= 1000ms
const formatDelay = (delayMs: number): string => {
  if (delayMs >= 1000) {
    return (delayMs / 1000).toFixed(2) + 's';
  }
  return delayMs.toFixed(1) + 'ms';
};

const formatRadioId = (value?: string | null): string => {
  if (typeof value !== 'string') return t('neighbors.notAvailable');
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : t('neighbors.notAvailable');
};

// Parse JSON path string into array
const parsePathString = (pathString?: string[] | string | null): string[] => {
  if (!pathString) return [];
  if (Array.isArray(pathString)) return pathString;
  if (typeof pathString === 'string') {
    try {
      const parsed = JSON.parse(pathString);
      // Handle doubly-encoded JSON (API returns "[\"B5\"]" which parses to "["B5"]")
      if (typeof parsed === 'string') {
        return JSON.parse(parsed);
      }
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

// Path segments: full hop chunks from the API. Src/dst below use slice(-4) only for compact node-id display in the table.
// Get path information for display
const getPathInfo = (packet: RecentPacket) => {
  const originalPath = parsePathString(packet.original_path);
  const forwardedPath = parsePathString(packet.forwarded_path);
  const path = packet.transmitted && forwardedPath.length > 0 ? forwardedPath : originalPath.length > 0 ? originalPath : forwardedPath;

  if (path.length === 0) {
    return null;
  }
  return {
    hops: path.length - 1, // Number of hops (excluding source)
    // Each entry is a full hop chunk (2/4/8 hex chars for 1/2/4-byte path modes); normalize case for display.
    nodes: path.map((hash) => hash.toUpperCase()),
  };
};

const formatHopLabel = (hops: number): string => {
  if (hops <= 0) return t('packets.direct');
  return t('packets.hops', hops);
};

// Extract node name from ADVERT packet payload
const getAdvertNodeName = (packet: RecentPacket): string | null => {
  if (packet.type !== 4 || !packet.payload) return null;

  try {
    const cleanPayload = packet.payload.replace(/\s+/g, '').toUpperCase();
    let appDataHex = cleanPayload;
    let appDataOffset = 0;

    // Check if this is a complete ADVERT packet or just AppData
    const payloadBytes = cleanPayload.length / 2;

    if (payloadBytes >= 100) {
      // This looks like a complete ADVERT packet - skip to AppData
      // Skip public key (32 bytes) + timestamp (4 bytes) + signature (64 bytes) = 100 bytes = 200 hex chars
      if (cleanPayload.length > 200) {
        appDataHex = cleanPayload.slice(200);
        appDataOffset = 0;
      } else {
        return null; // Not enough data
      }
    }

    // Parse AppData structure to find node name
    if (appDataHex.length >= 2) {
      // Read flags byte
      const flagsByte = parseInt(appDataHex.slice(0, 2), 16);
      appDataOffset += 2;

      const hasLocation = !!(flagsByte & 0x10);
      const hasFeature1 = !!(flagsByte & 0x20);
      const hasFeature2 = !!(flagsByte & 0x40);
      const hasName = !!(flagsByte & 0x80);

      if (!hasName) return null; // No name flag set

      // Skip location data if present (8 bytes)
      if (hasLocation && appDataHex.length >= appDataOffset + 16) {
        appDataOffset += 16;
      }

      // Skip feature 1 if present (2 bytes)
      if (hasFeature1 && appDataHex.length >= appDataOffset + 4) {
        appDataOffset += 4;
      }

      // Skip feature 2 if present (2 bytes)
      if (hasFeature2 && appDataHex.length >= appDataOffset + 4) {
        appDataOffset += 4;
      }

      // Extract node name (remaining bytes)
      if (appDataHex.length > appDataOffset) {
        const nameHex = appDataHex.slice(appDataOffset);
        const nameBytes = nameHex.match(/.{2}/g) || [];
        const nameString = nameBytes
          .map((byte) => {
            const charCode = parseInt(byte, 16);
            return charCode >= 32 && charCode <= 126 ? String.fromCharCode(charCode) : '.';
          })
          .join('')
          .replace(/\.*$/, ''); // Remove trailing dots and null bytes

        return nameString.length > 0 ? nameString : null;
      }
    }
  } catch (error) {
    console.error('Error parsing ADVERT node name:', error);
  }

  return null;
};

const resetFilters = () => {
  selectedType.value = 'all';
  selectedRoute.value = 'all';
  if (props.mode === 'archive') {
    selectedDropReason.value = 'all';
  }
  showOnlyNewPackets.value = false;
  newPacketsTimestamp.value = null;
  currentPage.value = 1;
};

// Toggle new packets filter
const toggleNewPacketsFilter = () => {
  if (showOnlyNewPackets.value) {
    // Turning off the filter
    showOnlyNewPackets.value = false;
    newPacketsTimestamp.value = null;
  } else {
    // Turning on the filter - capture current timestamp
    showOnlyNewPackets.value = true;
    newPacketsTimestamp.value = Date.now() / 1000; // Convert to seconds to match packet timestamps
  }
  currentPage.value = 1; // Reset to first page
};

// Format the timestamp when the filter was activated
const formatFilterTime = computed(() => {
  if (!newPacketsTimestamp.value) return '';
  const date = new Date(newPacketsTimestamp.value * 1000);
  return date.toLocaleTimeString();
});

const fetchData = async (limit?: number) => {
  try {
    const fetchLimit = limit ?? currentLimit.value;
    if (props.mode === 'archive') {
      const typeFilter = selectedType.value === 'all' ? undefined : Number(selectedType.value);
      const routeFilter = selectedRoute.value === 'all' ? undefined : Number(selectedRoute.value);
      const packets = await packetStore.fetchFilteredPackets({
        type: typeFilter,
        route: routeFilter,
        start_timestamp: archiveStart.value,
        end_timestamp: archiveEnd.value,
        limit: fetchLimit,
      });

      if (packets) {
        archiveSnapshotPackets.value = [...packets];
      }
      return;
    }

    await packetStore.fetchRecentPackets({ limit: fetchLimit });
  } catch (error) {
    console.error('Error fetching packet data:', error);
  }
};

// Load more records function
const loadMoreRecords = async () => {
  if (isLoadingMore.value || currentLimit.value >= maxLimit) return;

  isLoadingMore.value = true;
  try {
    // Increase limit by 200 records
    const newLimit = Math.min(currentLimit.value + 200, maxLimit);
    currentLimit.value = newLimit;
    await fetchData(newLimit);
  } catch (error) {
    console.error('Error loading more records:', error);
  } finally {
    isLoadingMore.value = false;
  }
};

onMounted(() => {
  if (props.mode === 'archive') {
    void fetchData();
    return;
  }

  // Bootstrap already loaded recentPackets; this is a safety net for edge cases.
  // WS push handles live updates; no polling needed.
  void dataService.ensure('recentPackets');
});

onBeforeUnmount(() => {
  // Clean up timeout
  if (hideTimeout) {
    clearTimeout(hideTimeout);
  }
});
</script>

<template>
  <div class="glass-card w-full max-w-none rounded-[20px] ui-card-padding" :class="{ 'dashboard-packet-view': props.mode === 'dashboard' }">
    <!-- Header with title and filters -->
    <div
      class="flex flex-col mb-6 gap-4 filter-container"
      :class="{
        'lg:flex-row lg:justify-between lg:items-center': props.mode !== 'archive',
      }"
    >
      <div class="flex items-center gap-2 header-info relative">
        <h3 class="text-content-primary text-xl font-semibold">
          {{ visibleTitle }}
        </h3>
        <span class="text-content-secondary dark:text-content-muted text-sm packet-count">
          {{ t('packets.ofCount', { shown: filteredPackets.length, total: packetSource.length }) }}
        </span>
        <span
          v-if="showOnlyNewPackets && props.mode !== 'archive'"
          class="text-primary text-xs sm:text-sm bg-primary/opacity-light px-2 py-1 rounded-md border border-primary/opacity-medium live-mode-badge whitespace-nowrap"
          :title="t('packets.filterActivated', { time: formatFilterTime })"
        >
          <span class="hidden sm:inline">{{ t('packets.newSince', { time: formatFilterTime }) }}</span>
          <span class="sm:hidden">{{ t('packets.newOnly') }}</span>
        </span>
        <span
          v-if="props.mode === 'archive'"
          class="text-primary text-xs sm:text-sm bg-primary/opacity-light px-2 py-1 rounded-md border border-primary/opacity-medium live-mode-badge whitespace-nowrap"
          :title="formatArchiveRange"
        >
          {{ formatArchiveRange }}
        </span>
        <MetricsStorageBadge v-if="props.mode === 'archive'" class="ml-auto" />
        <!-- <transition name="fade">
          <div v-if="showLoadingIndicator" class="absolute -right-6 top-1/2 -translate-y-1/2 text-primary loading-indicator">
            <div class="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
          </div>
        </transition> -->
        <span v-if="packetStore.error" class="text-accent-red text-sm error-indicator">{{
          packetStore.error
        }}</span>
      </div>

      <div v-if="props.mode === 'dashboard'" class="dashboard-packet-toolbar">
        <span class="dashboard-packet-live" :class="{ 'is-paused': dashboardPaused }" role="status">
          <span class="dashboard-packet-dot" aria-hidden="true"></span>
          {{ t(dashboardPaused ? 'packets.paused' : 'packets.live') }}
        </span>
        <button type="button" class="dashboard-packet-control" data-action="pause-packets" :aria-pressed="dashboardPaused" :title="t('packets.pauseDescription')" @click="toggleDashboardPause">
          <Play v-if="dashboardPaused" :size="15" aria-hidden="true" /><Pause v-else :size="15" aria-hidden="true" />
          {{ t(dashboardPaused ? 'packets.resume' : 'packets.pause') }}
        </button>
        <button type="button" class="dashboard-packet-control dashboard-filter-toggle" data-action="packet-filters" :aria-expanded="dashboardFiltersOpen" :aria-controls="filtersId" @click="dashboardFiltersOpen = !dashboardFiltersOpen">
          <SlidersHorizontal :size="15" aria-hidden="true" />
          {{ t('packets.filters') }}<span v-if="dashboardFilterCount"> · {{ dashboardFilterCount }}</span>
        </button>
      </div>

      <!-- Filter Controls -->
      <div :id="filtersId" class="filter-controls w-full" :class="{ 'archive-filter-controls': props.mode === 'archive', 'dashboard-filters-open': dashboardFiltersOpen }">
        <div v-if="props.mode === 'archive'" class="archive-controls">
          <div class="flex flex-col archive-search-control">
            <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.search') }}</label>
            <div class="relative">
              <input
                v-model="archiveQuery"
              :aria-label="t('packets.search')"
                type="search"
                :placeholder="t('packets.searchPlaceholder')"
                class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 pr-9 ui-control-clearable text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 archive-search-input"
              />
              <button
                v-if="archiveQuery"
                type="button"
                class="absolute right-2 top-1/2 -translate-y-1/2 text-content-muted hover:text-content-primary"
                :aria-label="t('packets.clearSearch')"
                @click="archiveQuery = ''"
              >
                ×
              </button>
            </div>
          </div>

          <div class="archive-meta-controls">
            <div class="flex flex-col archive-range-control">
              <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.range') }}</label>
              <div class="archive-range-buttons">
                <button
                  v-for="option in archiveRangeOptions"
                  :key="option.hours"
                  type="button"
                  class="glass-card border rounded-[10px] px-2.5 py-2 text-xs transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium ui-action-compact"
                  :class="{
                    'border-primary bg-primary/opacity-light text-primary':
                      Math.abs(archiveEnd - archiveStart - option.hours * 60 * 60) < 120,
                    'border-stroke-subtle dark:border-stroke text-content-secondary dark:text-content-muted hover:border-primary dark:hover:border-primary hover:text-content-primary dark:hover:text-content-primary':
                      Math.abs(archiveEnd - archiveStart - option.hours * 60 * 60) >= 120,
                  }"
                  @click="setArchiveRange(option.hours)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <div class="flex flex-col">
              <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.start') }}</label>
              <input
                v-model="archiveStartInput"
              :aria-label="t('packets.start')"
                type="datetime-local"
                class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 w-full"
              />
            </div>

            <div class="flex flex-col">
              <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.end') }}</label>
              <input
                v-model="archiveEndInput"
              :aria-label="t('packets.end')"
                type="datetime-local"
                class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 w-full"
              />
            </div>

            <div class="flex flex-col">
              <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.updates') }}</label>
              <button
                type="button"
                class="glass-card border rounded-[10px] px-3 py-2 text-sm transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium w-full"
                :class="{
                  'border-primary bg-primary/opacity-light text-primary': archiveAutoUpdateEnabled,
                  'border-stroke-subtle dark:border-stroke text-content-secondary dark:text-content-muted hover:border-primary dark:hover:border-primary hover:text-content-primary dark:hover:text-content-primary':
                    !archiveAutoUpdateEnabled,
                }"
                @click="archiveAutoUpdateEnabled = !archiveAutoUpdateEnabled"
              >
                {{ archiveAutoUpdateEnabled ? t('packets.autoOn') : t('packets.autoOff') }}
              </button>
            </div>
          </div>
        </div>

        <div
          class="common-filter-controls"
          :class="{ 'archive-common-filter-controls': props.mode === 'archive' }"
        >
        <!-- Type Filter -->
        <div class="flex flex-col">
          <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.type') }}</label>
          <select
            v-model="selectedType"
              :aria-label="t('packets.type')"
            class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 min-w-[120px] cursor-pointer hover:border-primary/opacity-heavy dark:hover:border-primary/opacity-heavy"
          >
            <option
              v-for="type in packetTypes"
              :key="type"
              :value="type"
              class="bg-surface dark:bg-surface-elevated text-content-primary"
            >
              {{
                type === 'all' ? t('packets.allTypes') : t('packets.typeOption', { type, name: getPacketTypeName(parseInt(type)) })
              }}
            </option>
          </select>
        </div>

        <!-- Route Filter -->
        <div class="flex flex-col">
          <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.route') }}</label>
          <select
            v-model="selectedRoute"
              :aria-label="t('packets.route')"
            class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 min-w-[120px] cursor-pointer hover:border-primary/opacity-heavy dark:hover:border-primary/opacity-heavy"
          >
            <option
              v-for="route in routeOptions"
              :key="route.value"
              :value="route.value"
              class="bg-surface dark:bg-surface-elevated text-content-primary"
            >
              {{ route.label }}
            </option>
          </select>
        </div>

        <!-- Drop Reason Filter -->
        <div v-if="props.mode === 'archive'" class="flex flex-col">
          <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.drop') }}</label>
          <select
            v-model="selectedDropReason"
              :aria-label="t('packets.drop')"
            class="glass-card border border-stroke-subtle dark:border-stroke rounded-[10px] px-3 py-2 text-content-primary text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium transition-all duration-200 min-w-[170px] cursor-pointer hover:border-primary/opacity-heavy dark:hover:border-primary/opacity-heavy"
          >
            <option
              v-for="option in dropReasonOptions"
              :key="option.value"
              :value="option.value"
              class="bg-surface dark:bg-surface-elevated text-content-primary"
            >
              {{ option.label }}
            </option>
          </select>
        </div>

        <!-- New Packets Filter Button -->
        <div v-if="props.mode !== 'archive'" class="flex flex-col">
          <label class="text-content-secondary dark:text-content-muted text-xs mb-1">{{ t('packets.filter') }}</label>
          <button
            @click="toggleNewPacketsFilter"
            class="glass-card border rounded-[10px] px-4 py-2 text-sm transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium min-w-[120px]"
            :class="{
              'border-primary bg-primary/opacity-light text-primary': showOnlyNewPackets,
              'border-stroke-subtle dark:border-stroke text-content-secondary dark:text-content-muted hover:border-primary dark:hover:border-primary hover:text-content-primary dark:hover:text-content-primary hover:bg-primary/opacity-light':
                !showOnlyNewPackets,
            }"
          >
            {{ showOnlyNewPackets ? t('packets.newOnly') : t('packets.showNew') }}
          </button>
        </div>

        <!-- Reset Button -->
        <div class="flex flex-col reset-container" :class="{ 'archive-reset-container': props.mode === 'archive' }">
          <label class="text-transparent text-xs mb-1">.</label>
          <button
            @click="resetFilters"
            class="glass-card border border-stroke-subtle dark:border-stroke hover:border-primary dark:hover:border-primary rounded-[10px] px-4 py-2 text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary text-sm transition-all duration-200 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/opacity-medium"
            :disabled="selectedType === 'all' && selectedRoute === 'all' && (props.mode !== 'archive' || selectedDropReason === 'all') && !showOnlyNewPackets"
            :class="{
              'opacity-50 cursor-not-allowed hover:border-stroke-subtle dark:hover:border-stroke hover:text-content-secondary dark:hover:text-content-muted':
                selectedType === 'all' && selectedRoute === 'all' && (props.mode !== 'archive' || selectedDropReason === 'all') && !showOnlyNewPackets,
              'hover:bg-primary/opacity-light':
                selectedType !== 'all' || selectedRoute !== 'all' || (props.mode === 'archive' && selectedDropReason !== 'all') || showOnlyNewPackets,
            }"
          >
            {{ t('packets.reset') }}
          </button>
        </div>
        </div>
      </div>
    </div>

    <!-- Table Header - Desktop only -->
    <div
      class="hidden lg:block w-full pb-3 border-b border-stroke-subtle dark:border-stroke text-content-secondary dark:text-content-muted text-xs uppercase mb-4"
    >
      <div class="grid w-full grid-cols-11 gap-2">
        <div class="col-span-1">{{ t('packets.time') }}</div>
        <div class="col-span-1">{{ t('packets.type') }}</div>
        <div class="col-span-2">{{ t('packets.route') }}</div>
        <div class="col-span-1">{{ t('packets.lengthShort') }}</div>
        <div class="col-span-1">RSSI</div>
        <div class="col-span-1">SNR</div>
        <div class="col-span-1">{{ t('packets.score') }}</div>
        <div class="col-span-1">{{ t('packets.txDelay') }}</div>
        <div class="col-span-2">{{ t('packets.status') }}</div>
      </div>
      <div class="grid w-full grid-cols-11 gap-2 mt-2 pt-2 border-t border-stroke-subtle/70 dark:border-stroke/opacity-heavy">
        <div class="col-span-11">{{ t('packets.pathHashes') }}</div>
      </div>
    </div>

    <!-- Table Rows -->
    <p v-if="props.mode === 'dashboard' && filteredPacketGroups.length === 0" class="py-6 text-sm text-content-muted text-center" role="status">
      {{ t(showOnlyNewPackets ? dashboardPaused ? 'packets.resumeForNew' : 'packets.waitingForNew' : 'packets.noMatches') }}
    </p>
    <div class="space-y-4 w-full">
      <div
        v-for="group in paginatedPacketGroups"
        :key="group.key"
        class="space-y-2 w-full"
        :class="group.hasDuplicates ? 'duplicate-group-container rounded-[12px] overflow-hidden' : ''"
      >
        <div
          v-for="(packet, index) in visiblePacketsForGroup(group)"
          :key="`${group.key}_${packet.packet_hash}_${packet.timestamp}_${index}`"
          class="packet-row w-full border-b border-stroke-subtle dark:border-dark-border/50 pb-4 hover:bg-background-mute dark:hover:bg-stroke/opacity-subtle transition-colors duration-150 cursor-pointer rounded-[10px] p-2 border-l-4"
          :class="[
            getPacketTypeColor(packet.type),
            getPacketRowClass(packet),
            isDuplicateGroupRow(packet) ? 'duplicate-packet-row' : '',
            isExpandedPrimaryGroupRow(packet) ? 'duplicate-group-expanded-row' : '',
          ]"
          @click="openPacketDetails(packet)"
        >
          <div
            v-if="isFirstDuplicateRow(packet)"
            class="duplicate-group-banner mb-2 flex items-center justify-between gap-2 rounded-[8px] px-2 py-1"
          >
            <span class="text-[10px] font-semibold uppercase tracking-wide text-primary"
              >{{ t('packets.duplicateGroup') }}</span
            >
            <span class="text-[10px] text-content-secondary dark:text-content-muted">
              {{ t('packets.duplicates', duplicateGroupSize(packet) - 1) }}
            </span>
          </div>
          <!-- Desktop Table View -->
          <div class="hidden lg:block w-full space-y-2">
            <div class="grid w-full grid-cols-11 gap-2 items-center">
              <div class="col-span-1 text-content-primary text-sm">
                {{ formatTime(packet.timestamp) }}
              </div>
              <div class="col-span-1 flex items-center gap-2">
                <div
                  class="w-2 h-2 rounded-full"
                  :class="getPacketTypeIndicatorColor(packet.type)"
                ></div>
                <div class="flex flex-col">
                  <span class="text-content-primary text-xs">{{
                    getPacketTypeName(packet.type)
                  }}</span>
                  <span
                    v-if="packet.type === 4 && getAdvertNodeName(packet)"
                    class="inline-flex items-start gap-1 px-2 py-1 rounded-md bg-accent-red/opacity-light text-content-primary dark:text-content-primary border border-accent-red/opacity-heavy text-[10px] font-semibold whitespace-normal break-words leading-tight"
                    :title="getAdvertNodeName(packet) || undefined"
                  >
                    <span class="inline-block w-1.5 h-1.5 rounded-full bg-accent-red mt-1 shrink-0"></span>
                    <span class="whitespace-normal break-words">{{ getAdvertNodeName(packet) }}</span>
                  </span>
                </div>
              </div>
              <div class="col-span-2">
                <span
                  class="inline-block px-2 py-1 rounded text-xs font-medium"
                  :class="getRouteClass(packet.route)"
                >
                  {{ getRouteTypeName(packet.route) }}
                </span>
              </div>
              <div class="col-span-1 text-content-primary text-xs">
                {{ packet.length }}B
              </div>
              <div class="col-span-1 text-content-primary text-xs">
                {{ packet.rssi != null ? packet.rssi.toFixed(0) + ' dBm' : 'N/A' }}
              </div>
              <div class="col-span-1 text-content-primary text-xs flex items-center gap-1">
                <SignalBars v-if="packet.rssi != null" :bars="getSignalQualityFromSNR(packet.snr).bars" :color="getSignalQualityFromSNR(packet.snr).color" />
                {{ packet.snr != null ? packet.snr.toFixed(1) + 'dB' : 'N/A' }}
              </div>
              <div class="col-span-1 text-content-primary text-xs">
                {{ packet.score != null ? packet.score.toFixed(2) : 'N/A' }}
              </div>
              <div class="col-span-1 text-content-primary text-xs">
                <div v-if="Number(packet.tx_delay_ms) > 0" class="flex items-center gap-1">
                  <div
                    v-if="packet.transmitted"
                    class="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    :class="getLbtIndicatorColor(packet)"
                  ></div>
                  <span>{{ formatDelay(Number(packet.tx_delay_ms)) }}</span>
                </div>
              </div>
              <div class="col-span-2">
                <div>
                  <div class="flex items-center gap-1">
                    <span class="text-xs font-medium" :class="getStatusClass(packet)">{{
                      getStatusText(packet)
                    }}</span>
                    <span
                      v-if="isPolicyBlockedPacket(packet)"
                      class="inline-flex items-center text-[10px] font-medium text-accent-amber"
                      :title="t('packets.policyBlocked')"
                    >
                      <svg
                        class="w-3 h-3"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z"
                        ></path>
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M8 8l8 8"
                        ></path>
                      </svg>
                    </span>
                  </div>
                  <div v-if="hasDuplicateGroup(packet)" class="mt-1 flex items-center gap-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold transition-all duration-200 border bg-primary/opacity-medium hover:bg-primary/opacity-medium border-primary/opacity-heavy text-primary ui-action-compact"
                      @click.stop="toggleDuplicateGroup(packet)"
                    >
                      <svg
                        class="w-2.5 h-2.5 transition-transform duration-200"
                        :class="{ 'rotate-180': duplicateGroupExpanded(packet) }"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2.5"
                          d="M19 9l-7 7-7-7"
                        ></path>
                      </svg>
                      {{ duplicateGroupExpanded(packet) ? t('packets.hideDetails') : t('packets.showDetails') }}
                    </button>
                  </div>
                  <div
                    v-else-if="isDuplicateGroupRow(packet)"
                    class="mt-1 text-[10px] text-content-secondary dark:text-content-muted"
                  >
                    {{ t('packets.duplicateNumber', { number: getPacketMeta(packet)?.duplicateIndex }) }}
                  </div>
                  <p class="mt-1 text-[10px] text-content-secondary dark:text-content-muted font-mono">
                    RX {{ formatRadioId(packet.rx_radio_id) }}
                    <span class="mx-1">•</span>
                    TX {{ packet.transmitted ? formatRadioId(packet.tx_radio_id) : '-' }}
                  </p>
                  <p v-if="packet.drop_reason" class="text-accent-red text-[8px] italic truncate">
                    {{ packet.drop_reason }}
                  </p>
                </div>
              </div>
            </div>

            <div class="grid w-full grid-cols-11 gap-2 items-start">
              <div class="col-span-11">
                <div class="space-y-1">
                  <template v-if="getPathInfo(packet)">
                    <div class="flex items-center gap-2">
                      <span class="text-[9px] uppercase tracking-wide text-content-muted font-semibold">
                        {{ t('packets.path') }}
                      </span>
                      <span class="text-[9px] text-content-muted">
                        {{ formatHopLabel(getPathInfo(packet)!.hops) }}
                      </span>
                    </div>
                    <div class="flex items-center gap-0.5 flex-wrap">
                      <template v-for="(node, idx) in getPathInfo(packet)!.nodes" :key="idx">
                        <span
                          class="inline-block max-w-full truncate px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold leading-tight tracking-tight"
                          :class="
                            idx === 0
                              ? 'bg-badge-cyan-bg text-badge-cyan-text'
                              : 'bg-background-mute/opacity-medium text-content-muted'
                          "
                          :title="node"
                        >
                          {{ node }}
                        </span>
                        <HopConnector
                          v-if="idx < getPathInfo(packet)!.nodes.length - 1"
                          :status="packet.drop_reason ? 'drop' : (packet.transmitted ? 'forward' : 'received')"
                        />
                      </template>
                    </div>
                  </template>
                  <template v-else>
                    <div class="flex items-center gap-1">
                      <span
                        class="inline-block px-2 py-0.5 rounded bg-badge-cyan-bg text-badge-cyan-text text-xs font-mono"
                      >
                        {{ packet.src_hash?.slice(-4).toUpperCase() || '????' }}
                      </span>
                      <svg
                        class="w-3 h-3 text-content-muted/opacity-heavy"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2.5"
                          d="M9 5l7 7-7 7"
                        ></path>
                      </svg>
                      <span
                        class="inline-block px-2 py-0.5 rounded text-xs font-mono"
                        :class="
                          packet.dst_hash
                            ? 'bg-badge-cyan-bg text-badge-cyan-text'
                            : 'bg-accent-amber/opacity-medium text-accent-amber'
                        "
                      >
                        {{ packet.dst_hash ? packet.dst_hash.slice(-4).toUpperCase() : 'BCAST' }}
                      </span>
                    </div>
                  </template>
                </div>
              </div>
            </div>
          </div>

          <!-- Mobile Condensed List View -->
          <div v-if="props.mode === 'dashboard'" class="dashboard-packet-card lg:hidden">
            <button
              type="button"
              class="dashboard-packet-open"
              @click.stop="openPacketDetails(packet)"
            >
              <span class="sr-only">{{ t('packets.details') }}: </span>
              <span class="dashboard-packet-heading">
                <span class="dashboard-packet-type">{{ getPacketTypeName(packet.type) }}</span>
                <span class="dashboard-packet-route">{{ getRouteTypeName(packet.route) }}</span>
                <time class="dashboard-packet-time">{{ formatTime(packet.timestamp) }}</time>
              </span>
              <span v-if="isDuplicateGroupRow(packet)" class="dashboard-packet-caption">
                {{ t('packets.duplicateNumber', { number: getPacketMeta(packet)?.duplicateIndex }) }}
              </span>
              <span v-if="packet.type === 4 && getAdvertNodeName(packet)" class="dashboard-packet-advert">{{ getAdvertNodeName(packet) }}</span>
              <span class="dashboard-packet-path">
                <span class="sr-only">{{ t('packets.path') }}: </span>
                <template v-if="getPathInfo(packet)">
                  <template v-for="(node, idx) in getPathInfo(packet)!.nodes" :key="`dashboard-path-${idx}`">
                    <span class="dashboard-packet-hop" :class="{ 'is-source': idx === 0 }">{{ node }}</span>
                    <ArrowRight v-if="idx < getPathInfo(packet)!.nodes.length - 1" :size="12" aria-hidden="true" />
                  </template>
                </template>
                <template v-else>
                  <span class="dashboard-packet-hop is-source">{{ packet.src_hash?.slice(-4) || '????' }}</span>
                  <ArrowRight :size="12" aria-hidden="true" />
                  <span class="dashboard-packet-hop">{{ packet.dst_hash?.slice(-4).toUpperCase() || 'BCAST' }}</span>
                </template>
              </span>
              <span class="dashboard-packet-signals">
                <span><span class="dashboard-packet-caption">SNR</span> <strong>{{ packet.snr != null ? packet.snr.toFixed(1) + ' dB' : '—' }}</strong></span>
                <span><span class="dashboard-packet-caption">RSSI</span> <strong>{{ packet.rssi != null ? packet.rssi.toFixed(0) + ' dBm' : '—' }}</strong></span>
              </span>
            </button>
            <div class="dashboard-packet-footer">
              <span class="dashboard-packet-outcome" :class="packet.drop_reason ? 'text-accent-red' : getStatusClass(packet)">
                <X v-if="packet.drop_reason" :size="13" aria-hidden="true" /><Check v-else-if="packet.transmitted" :size="13" aria-hidden="true" /><ArrowDown v-else :size="13" aria-hidden="true" />
                {{ getStatusText(packet) }}
              </span>
              <button v-if="hasDuplicateGroup(packet)" type="button" class="dashboard-packet-copies" :aria-expanded="duplicateGroupExpanded(packet)" :aria-label="duplicateToggleLabel(packet)" @click.stop="toggleDuplicateGroup(packet)">
                <Copy :size="13" aria-hidden="true" />{{ t('packets.copies', duplicateGroupSize(packet)) }}
              </button>
            </div>
            <p v-if="packet.drop_reason" class="dashboard-packet-reason">{{ packet.drop_reason }}</p>
          </div>
          <div v-else class="lg:hidden space-y-2">
            <div class="mobile-packet-card space-y-3 rounded-[16px] p-3 sm:p-4">
              <!-- Line 1: Type/route + timestamp/status + duplicate icon -->
              <div class="mobile-packet-header flex items-start justify-between gap-3">
                <div class="flex items-start gap-3 min-w-0">
                  <div
                    class="w-2 h-2 rounded-full flex-shrink-0 mt-2"
                    :class="getPacketTypeIndicatorColor(packet.type)"
                  ></div>
                  <div class="min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="text-content-primary text-xl font-semibold tracking-wide">
                        {{ getPacketTypeName(packet.type) }}
                      </span>
                      <span
                        class="inline-block px-2.5 py-1 rounded text-xs font-medium"
                        :class="getRouteClass(packet.route)"
                      >
                        {{ getRouteTypeName(packet.route) }}
                      </span>
                    </div>
                    <span
                      v-if="isDuplicateGroupRow(packet)"
                      class="text-content-secondary dark:text-content-muted text-[10px] font-medium leading-tight"
                    >
                      {{ t('packets.duplicateNumber', { number: getPacketMeta(packet)?.duplicateIndex }) }}
                    </span>
                    <span
                      v-if="packet.type === 4 && getAdvertNodeName(packet)"
                      class="inline-flex items-start gap-1 px-2 py-1 rounded-md bg-accent-red/opacity-light text-content-primary dark:text-content-primary border border-accent-red/opacity-heavy text-[10px] font-semibold whitespace-normal break-words leading-tight mt-1"
                      :title="getAdvertNodeName(packet) || undefined"
                    >
                      <span class="inline-block w-1.5 h-1.5 rounded-full bg-accent-red mt-1 shrink-0"></span>
                      <span class="whitespace-normal break-words">{{ getAdvertNodeName(packet) }}</span>
                    </span>
                  </div>
                </div>

                <div class="mobile-packet-status flex items-start gap-2">
                  <div class="flex flex-col items-end">
                    <span class="text-content-secondary dark:text-content-muted text-xs">{{
                      formatTime(packet.timestamp)
                    }}</span>
                    <div class="mobile-packet-status-message mt-1 flex items-center gap-1">
                      <span class="text-sm font-medium" :class="getStatusClass(packet)">{{
                        getStatusText(packet)
                      }}</span>
                      <span
                        v-if="isPolicyBlockedPacket(packet)"
                        class="inline-flex items-center text-[10px] font-medium text-accent-amber"
                        :title="t('packets.policyBlocked')"
                      >
                        <svg
                          class="w-3 h-3"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z"
                          ></path>
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M8 8l8 8"
                          ></path>
                        </svg>
                      </span>
                    </div>
                  </div>

                  <button
                    v-if="hasDuplicateGroup(packet)"
                    type="button"
                    class="mobile-duplicate-icon-btn relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/opacity-heavy bg-primary/opacity-medium text-primary transition-colors duration-200 hover:bg-primary/opacity-medium focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium"
                    :class="{
                      'border-primary text-primary': duplicateGroupExpanded(packet),
                    }"
                    :title="duplicateToggleLabel(packet)"
                    :aria-label="duplicateToggleLabel(packet)"
                    @click.stop="toggleDuplicateGroup(packet)"
                  >
                    <svg
                      class="w-5 h-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <rect
                        x="9"
                        y="9"
                        width="11"
                        height="11"
                        rx="2"
                        ry="2"
                        stroke-width="2"
                      />
                      <path
                        d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span
                      class="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-surface dark:bg-surface-elevated border border-primary/opacity-heavy text-[10px] leading-none font-semibold text-primary flex items-center justify-center"
                    >
                      {{ duplicateCount(packet) }}
                    </span>
                  </button>
                </div>
              </div>

              <!-- Path section -->
              <div class="space-y-2">
                <div class="flex items-center gap-2">
                  <span class="text-primary text-xs font-semibold uppercase tracking-wide">{{ t('packets.path') }}</span>
                  <span class="text-content-muted text-xs">
                    {{ getPathInfo(packet) ? formatHopLabel(getPathInfo(packet)!.hops) : t('packets.unknown') }}
                  </span>
                </div>
                <template v-if="getPathInfo(packet)">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <template v-for="(node, idx) in getPathInfo(packet)!.nodes" :key="`mobile-path-${idx}`">
                      <span
                        class="mobile-path-chip inline-flex items-center px-2 py-1 rounded-lg text-xs font-mono font-semibold leading-tight"
                        :class="
                          idx === 0
                            ? 'bg-badge-cyan-bg text-badge-cyan-text'
                            : 'text-content-secondary dark:text-content-muted'
                        "
                        :title="node"
                      >
                        {{ node }}
                      </span>
                      <HopConnector
                        v-if="idx < getPathInfo(packet)!.nodes.length - 1"
                        :status="packet.drop_reason ? 'drop' : (packet.transmitted ? 'forward' : 'received')"
                      />
                    </template>
                  </div>
                </template>
                <template v-else>
                  <div class="flex items-center gap-1">
                    <span
                      class="inline-block px-2 py-0.5 rounded bg-badge-cyan-bg text-badge-cyan-text text-xs font-mono font-semibold"
                    >
                      {{ packet.src_hash?.slice(-4) || '????' }}
                    </span>
                    <svg class="w-3 h-3 text-content-muted/opacity-heavy" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2.5"
                        d="M9 5l7 7-7 7"
                      ></path>
                    </svg>
                    <span
                      class="inline-block px-2 py-0.5 rounded text-xs font-mono font-semibold"
                      :class="
                        packet.dst_hash
                          ? 'bg-badge-cyan-bg text-badge-cyan-text'
                          : 'bg-accent-amber/opacity-medium text-accent-amber'
                      "
                    >
                      {{ packet.dst_hash ? packet.dst_hash.slice(-4).toUpperCase() : 'BCAST' }}
                    </span>
                  </div>
                </template>
              </div>

              <!-- Metrics row -->
              <div class="pt-3 border-t border-stroke-subtle/70 dark:border-stroke/opacity-heavy">
                <div class="mobile-metrics-grid grid gap-0">
                  <div class="mobile-metric-cell">
                    <div class="text-content-muted uppercase tracking-wide text-[10px] mb-1">{{ t('packets.size') }}</div>
                    <div class="text-content-primary text-base font-semibold">{{ packet.length }}B</div>
                  </div>
                  <div class="mobile-metric-cell">
                    <div class="text-content-muted uppercase tracking-wide text-[10px] mb-1">SNR</div>
                    <div class="text-content-primary text-base font-semibold">
                      {{ packet.snr != null ? packet.snr.toFixed(1) + ' dB' : 'N/A' }}
                    </div>
                  </div>
                  <div class="mobile-metric-cell">
                    <div class="text-content-muted uppercase tracking-wide text-[10px] mb-1">RSSI</div>
                    <div class="flex items-center gap-1 min-w-0">
                      <SignalBars
                        v-if="packet.rssi != null"
                        :bars="getSignalQualityFromSNR(packet.snr).bars"
                        :color="getSignalQualityFromSNR(packet.snr).color"
                      />
                      <span class="text-content-primary text-[11px] font-medium leading-tight">
                        {{ packet.rssi != null ? packet.rssi.toFixed(0) + ' dBm' : 'TX' }}
                      </span>
                    </div>
                  </div>
                  <div class="mobile-metric-cell">
                    <div class="text-content-muted uppercase tracking-wide text-[10px] mb-1">{{ t('packets.latency') }}</div>
                    <div class="flex items-center gap-1">
                      <div
                        v-if="Number(packet.tx_delay_ms) > 0 && packet.transmitted"
                        class="w-1.5 h-1.5 rounded-full flex-shrink-0"
                        :class="getLbtIndicatorColor(packet)"
                      ></div>
                      <span class="text-content-primary text-base font-semibold">
                        {{ Number(packet.tx_delay_ms) > 0 ? formatDelay(Number(packet.tx_delay_ms)) : '--' }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Drop reason (if any) -->
              <div class="text-content-secondary dark:text-content-muted text-xs font-mono">
                RX {{ formatRadioId(packet.rx_radio_id) }}
                <span class="mx-1">•</span>
                TX {{ packet.transmitted ? formatRadioId(packet.tx_radio_id) : '-' }}
              </div>
              <div v-if="packet.drop_reason" class="text-accent-red text-xs italic">
                {{ packet.drop_reason }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Pagination Controls -->
    <div
      v-if="totalPages > 1"
      class="flex justify-between items-center mt-6 pt-4 border-t border-stroke-subtle dark:border-stroke pagination-container"
    >
      <div class="flex items-center gap-4 pagination-info">
        <span class="text-content-secondary dark:text-content-muted text-sm">
          {{ t('packets.showingGroups', { first: (currentPage - 1) * itemsPerPage + 1, last: Math.min(currentPage * itemsPerPage, filteredPacketGroups.length), total: filteredPacketGroups.length }) }}
          <span class="text-xs">({{ t('packets.packetCount', filteredPackets.length) }})</span>
        </span>

        <!-- Load More Records Button -->
        <div v-if="shouldShowLoadMore" class="flex items-center gap-2 load-more-section">
          <span class="text-content-secondary dark:text-content-muted text-xs">•</span>
          <button
            @click="loadMoreRecords"
            :disabled="isLoadingMore"
            class="glass-card border border-primary rounded-[8px] px-3 py-1.5 text-xs transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium hover:bg-primary/opacity-light ui-action-compact"
            :class="{
              'text-primary border-primary cursor-pointer': !isLoadingMore,
              'text-content-secondary dark:text-content-muted border-stroke-subtle dark:border-stroke cursor-not-allowed opacity-50':
                isLoadingMore,
            }"
          >
            {{
              isLoadingMore ? t('common.loading') : t('packets.loadMore', { count: Math.min(200, maxLimit - currentLimit) })
            }}
          </button>
          <span class="text-content-secondary dark:text-content-muted text-xs load-more-count"
            >{{ t('packets.maxRecords', { current: currentLimit, max: maxLimit }) }}</span
          >
        </div>
      </div>

      <div class="flex items-center gap-2 pagination-controls">
        <!-- Previous Page Button -->
        <button
          @click="currentPage = currentPage - 1"
          :aria-label="t('packets.previous')"
          :disabled="currentPage <= 1"
          class="glass-card border rounded-[10px] px-3 py-2 text-sm transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium prev-next-btn"
          :class="{
            'border-stroke-subtle dark:border-stroke text-content-muted cursor-not-allowed opacity-50':
              currentPage <= 1,
            'border-stroke-subtle dark:border-stroke text-content-primary hover:border-primary dark:hover:border-primary hover:text-primary hover:bg-primary/opacity-light':
              currentPage > 1,
          }"
        >
          <span class="hidden sm:inline">{{ t('packets.previous') }}</span>
          <span class="sm:hidden">‹</span>
        </button>

        <!-- Page Numbers -->
        <div class="flex items-center gap-1 page-numbers">
          <!-- First page -->
          <button
            v-if="currentPage > 3"
            @click="currentPage = 1"
            class="glass-card border border-stroke-subtle dark:border-stroke hover:border-primary dark:hover:border-primary rounded-[8px] px-3 py-2 text-sm text-content-primary hover:text-primary hover:bg-primary/opacity-light transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium"
          >
            1
          </button>

          <!-- Ellipsis -->
          <span
            v-if="currentPage > 4"
            class="text-content-secondary dark:text-content-muted text-sm px-2 ellipsis"
            >...</span
          >

          <!-- Page numbers around current page -->
          <button
            v-for="page in Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const start = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
              return start + i;
            }).filter((p) => p <= totalPages)"
            :key="page"
            @click="currentPage = page"
            class="glass-card border rounded-[8px] px-3 py-2 text-sm transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium page-number"
            :class="{
              'border-primary bg-primary/opacity-light text-primary': currentPage === page,
              'border-stroke-subtle dark:border-stroke text-content-primary hover:border-primary dark:hover:border-primary hover:text-primary hover:bg-primary/opacity-light':
                currentPage !== page,
            }"
          >
            {{ page }}
          </button>

          <!-- Ellipsis -->
          <span
            v-if="currentPage < totalPages - 3"
            class="text-content-secondary dark:text-content-muted text-sm px-2 ellipsis"
            >...</span
          >

          <!-- Last page -->
          <button
            v-if="currentPage < totalPages - 2"
            @click="currentPage = totalPages"
            class="glass-card border border-stroke-subtle dark:border-stroke hover:border-primary dark:hover:border-primary rounded-[8px] px-3 py-2 text-sm text-content-primary hover:text-primary hover:bg-primary/opacity-light transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium"
          >
            {{ totalPages }}
          </button>
        </div>

        <!-- Next Page Button -->
        <button
          @click="currentPage = currentPage + 1"
          :aria-label="t('packets.next')"
          :disabled="currentPage >= totalPages"
          class="glass-card border rounded-[10px] px-3 py-2 text-sm transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium prev-next-btn"
          :class="{
            'border-stroke-subtle dark:border-stroke text-content-muted cursor-not-allowed opacity-50':
              currentPage >= totalPages,
            'border-stroke-subtle dark:border-stroke text-content-primary hover:border-primary dark:hover:border-primary hover:text-primary hover:bg-primary/opacity-light':
              currentPage < totalPages,
          }"
        >
          <span class="hidden sm:inline">{{ t('packets.next') }}</span>
          <span class="sm:inline">›</span>
        </button>
      </div>
    </div>

    <!-- Load More Section (when no pagination needed) -->
    <div
      v-else-if="mightHaveMoreData && !isLoadingMore"
      class="flex justify-center mt-6 pt-4 border-t border-stroke-subtle dark:border-stroke"
    >
      <div class="flex items-center gap-4">
        <span class="text-content-secondary dark:text-content-muted text-sm">
          {{ t('packets.showingPackets', { count: filteredPackets.length }) }}
        </span>
        <span class="text-content-secondary dark:text-content-muted text-xs">•</span>
        <button
          @click="loadMoreRecords"
          class="glass-card border border-primary rounded-[8px] px-4 py-2 text-sm text-primary hover:bg-primary/opacity-light transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium"
        >
          {{ t('packets.loadRecords', { count: Math.min(200, maxLimit - currentLimit) }) }}
        </button>
        <span class="text-content-secondary dark:text-content-muted text-xs"
          >{{ t('packets.maxRecords', { current: currentLimit, max: maxLimit }) }}</span
        >
      </div>
    </div>

    <!-- Loading More Indicator -->
    <div
      v-else-if="isLoadingMore"
      class="flex justify-center mt-6 pt-4 border-t border-stroke-subtle dark:border-stroke"
    >
      <div class="flex items-center gap-2">
        <Spinner size="sm" />
        <span class="text-primary text-sm">{{ t('packets.loadingMore') }}</span>
      </div>
    </div>
  </div>

  <!-- Packet Details Modal -->
  <PacketDetailsModal
    :packet="selectedPacket"
    :packets="modalPacketOrder"
    :linkedDuplicatePackets="selectedPacketLinkedDuplicates"
    :currentIndex="selectedModalIndex"
    :canGoPrevious="canNavigatePrevious"
    :canGoNext="canNavigateNext"
    :isOpen="isModalOpen"
    @previous="showPreviousPacket"
    @next="showNextPacket"
    @close="closeModal"
  />
</template>

<style scoped>
/* Loading indicator fade transition */
.fade-enter-active,
.fade-leave-active {
  transition:
    opacity 0.3s ease-out,
    transform 0.3s ease-out;
}

.fade-enter-from {
  opacity: 0;
  transform: translateY(-10px);
}

.fade-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

/* Packet list animations */
.packet-list-enter-active,
.packet-list-leave-active {
  transition: all 0.4s ease-out;
}

.packet-list-move {
  transition: all 0.4s ease-out;
}

.packet-list-enter-from {
  opacity: 0;
  transform: translateY(-30px) scale(0.98);
}

.packet-list-enter-to {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.packet-list-leave-from {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.packet-list-leave-to {
  opacity: 0;
  transform: translateY(-20px) scale(0.95);
}

/* Add a subtle glow effect for new packets */
.packet-row {
  position: relative;
  transition: all 0.3s ease;
}

.packet-list-enter-active .packet-row {
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--color-accent-green) 10%, transparent) 0%,
    color-mix(in srgb, var(--color-accent-green) 5%, transparent) 50%,
    transparent 100%
  );
  box-shadow: 0 0 20px color-mix(in srgb, var(--color-accent-green) 20%, transparent);
  border-left: 3px solid color-mix(in srgb, var(--color-accent-green) 60%, transparent);
  border-radius: 8px;
  padding-left: 12px;
}

/* Subtle hover effect */
.packet-row:hover {
  background: color-mix(in srgb, var(--color-surface) 20%, transparent);
  border-radius: 8px;
  transition: background 0.2s ease;
}
.duplicate-packet-row {
  border-left-width: 3px;
  background: linear-gradient(
    96deg,
    color-mix(in srgb, var(--color-primary) 11%, transparent) 0%,
    color-mix(in srgb, var(--color-primary) 8%, transparent) 26%,
    color-mix(in srgb, var(--color-primary) 5%, transparent) 52%,
    color-mix(in srgb, var(--color-primary) 3%, transparent) 74%,
    transparent 90%
  );
}

.duplicate-group-container {
  border: 1px solid color-mix(in srgb, var(--color-primary) 35%, var(--color-border-subtle));
  background: linear-gradient(
    140deg,
    color-mix(in srgb, var(--color-primary) 7%, var(--color-surface)) 0%,
    color-mix(in srgb, var(--color-primary) 5%, var(--color-surface)) 38%,
    color-mix(in srgb, var(--color-primary) 3%, var(--color-surface)) 72%,
    color-mix(in srgb, var(--color-primary) 2%, var(--color-surface)) 100%
  );
}

.duplicate-group-expanded-row {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-primary) 35%, transparent);
}

.duplicate-group-banner {
  border: 1px dashed color-mix(in srgb, var(--color-primary) 45%, transparent);
  background: linear-gradient(
    92deg,
    color-mix(in srgb, var(--color-primary) 14%, transparent) 0%,
    color-mix(in srgb, var(--color-primary) 11%, transparent) 46%,
    color-mix(in srgb, var(--color-primary) 8%, transparent) 100%
  );
}
.dashboard-packet-toolbar { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.dashboard-packet-live { display:inline-flex; align-items:center; gap:6px; margin-right:auto; color:color-mix(in srgb,var(--color-accent-green) 60%,var(--color-text-primary)); font-size:12px; }
.dashboard-packet-dot { width:6px; height:6px; flex:none; border-radius:50%; background:currentColor; }
.dashboard-packet-live.is-paused { color:var(--color-text-muted); }
.dashboard-packet-control { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:44px; padding:8px 10px; border:1px solid var(--color-border-subtle); border-radius:9px; background:var(--color-surface-elevated); color:var(--color-text-secondary); font-size:12px; }
.dashboard-packet-control svg { flex-shrink:0; }
.dashboard-filter-toggle { display:none; }
@media (min-width:1024px) {
  .dashboard-packet-view .filter-container { display:grid; grid-template-columns:minmax(0,1fr) auto; }
  .dashboard-packet-view .filter-controls { grid-column:1 / -1; }
  .dashboard-packet-toolbar { justify-content:flex-end; }
  .dashboard-packet-live { margin-right:8px; }
}
.dashboard-packet-card { background:var(--color-surface-elevated); border:1px solid var(--color-border-subtle); border-radius:14px; overflow:hidden; }
.dashboard-packet-open { display:block; width:100%; padding:13px 12px 9px; background:transparent; color:var(--color-text-primary); text-align:left; }
.dashboard-packet-heading { display:flex; align-items:center; flex-wrap:wrap; gap:5px 7px; }
.dashboard-packet-type { font-size:14px; font-weight:600; letter-spacing:.02em; }
.dashboard-packet-route { font-size:11px; padding:2px 6px; border-radius:5px; background:var(--color-background-mute); color:var(--color-text-secondary); overflow-wrap:anywhere; }
.dashboard-packet-time { margin-left:auto; font-size:11px; font-variant-numeric:tabular-nums; color:var(--color-text-muted); }
.dashboard-packet-caption { font-size:11px; color:var(--color-text-muted); }
.dashboard-packet-advert { display:block; margin-top:5px; font-size:12px; color:var(--color-text-secondary); overflow-wrap:anywhere; }
.dashboard-packet-path { display:flex; flex-wrap:wrap; align-items:center; gap:3px 5px; margin-top:10px; min-width:0; }
.dashboard-packet-path>svg { color:var(--color-text-muted); flex-shrink:0; }
.dashboard-packet-hop { font:500 12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace; padding:1px 3px; overflow-wrap:anywhere; }
.dashboard-packet-hop.is-source { color:var(--color-primary); background:color-mix(in srgb,var(--color-primary) 12%,transparent); border-radius:4px; }
.dashboard-packet-signals { display:flex; align-items:center; flex-wrap:wrap; gap:5px 15px; margin-top:10px; font-size:13px; font-variant-numeric:tabular-nums; }
.dashboard-packet-signals strong { font-weight:600; }
.dashboard-packet-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 12px 8px; min-height:31px; }
.dashboard-packet-outcome { display:inline-flex; align-items:center; gap:4px; min-width:0; font-size:11px; overflow-wrap:anywhere; }
.dashboard-packet-outcome svg { flex-shrink:0; }
.dashboard-packet-outcome.text-accent-green { color:color-mix(in srgb,var(--color-accent-green) 60%,var(--color-text-primary)); }
.dashboard-packet-outcome.text-accent-red { color:color-mix(in srgb,var(--color-accent-red) 75%,var(--color-text-primary)); }
.dashboard-packet-copies { display:inline-flex; align-items:center; gap:5px; flex-shrink:0; min-height:44px; padding:0 2px; background:transparent; color:color-mix(in srgb,var(--color-primary) 75%,var(--color-text-primary)); font-size:11px; }
.dashboard-packet-reason { padding:0 12px 10px; color:color-mix(in srgb,var(--color-accent-red) 75%,var(--color-text-primary)); font-size:11px; overflow-wrap:anywhere; }

.mobile-packet-card {
  overflow-wrap: anywhere;
  border: 1px solid color-mix(in srgb, var(--color-primary) 30%, var(--color-border-subtle));
  background: linear-gradient(
    142deg,
    color-mix(in srgb, var(--color-primary) 10%, var(--color-surface)) 0%,
    color-mix(in srgb, var(--color-primary) 6%, var(--color-surface)) 48%,
    color-mix(in srgb, var(--color-primary) 4%, var(--color-surface)) 100%
  );
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--color-primary) 24%, transparent),
    0 10px 24px color-mix(in srgb, var(--color-background) 45%, transparent);
}

.mobile-packet-header {
  flex-direction: column;
}

.mobile-packet-status {
  width: 100%;
  min-width: 0;
  justify-content: space-between;
}

.mobile-packet-status > div {
  min-width: 0;
  align-items: flex-start;
}

.mobile-packet-status-message {
  min-width: 0;
  flex-wrap: wrap;
}

.mobile-packet-status > button {
  flex-shrink: 0;
}

.mobile-path-chip {
  border: 1px solid color-mix(in srgb, var(--color-primary) 24%, var(--color-border-subtle));
  background: color-mix(in srgb, var(--color-primary) 7%, var(--color-surface));
}

.mobile-duplicate-icon-btn {
  box-shadow: 0 6px 16px color-mix(in srgb, var(--color-primary) 20%, transparent);
}

.mobile-metrics-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.mobile-metric-cell {
  min-width: 0;
  padding: 0 0.5rem;
}

.mobile-metric-cell:first-child {
  padding-left: 0;
}

.mobile-metric-cell + .mobile-metric-cell {
  border-left: 1px solid color-mix(in srgb, var(--color-border-subtle) 70%, transparent);
}

:global(.dark) .mobile-metric-cell + .mobile-metric-cell {
  border-left-color: color-mix(in srgb, var(--color-border) 65%, transparent);
}

.filter-controls {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  align-items: stretch;
}

.archive-controls {
  display: grid;
  grid-template-columns: minmax(220px, 1.2fr) minmax(320px, 1fr);
  gap: 0.75rem;
  align-items: end;
}

.archive-filter-controls {
  gap: 0.875rem;
}

.archive-search-control {
  min-width: 0;
}

.archive-search-input {
  width: 100%;
  min-width: 0;
}

.archive-meta-controls {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
  align-items: end;
}

.archive-range-control {
  grid-column: 1 / -1;
}

.archive-range-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.common-filter-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.75rem;
}

.archive-common-filter-controls {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: end;
}

.common-filter-controls > .flex.flex-col {
  min-width: 120px;
}

.common-filter-controls .reset-container {
  margin-left: auto;
}

.archive-common-filter-controls .reset-container,
.archive-common-filter-controls .archive-reset-container {
  margin-left: 0;
}

.archive-common-filter-controls .archive-reset-container button {
  width: 100%;
}



@media (max-width: 1023px) {
  .dashboard-packet-view .filter-container { margin-bottom:12px; gap:12px; }
  .dashboard-packet-view .header-info { flex-direction:row; flex-wrap:wrap; align-items:center; gap:4px 8px; }
  .dashboard-packet-view .packet-count { font-size:11px; }
  .dashboard-packet-view .header-info h3 { font-size:19px; }
  .dashboard-packet-view .filter-controls:not(.dashboard-filters-open) { display:none; }
  .dashboard-filter-toggle { display:inline-flex; }
  .dashboard-packet-view .packet-row { border:0; padding:0; background:transparent; box-shadow:none; }
  .dashboard-packet-view .duplicate-group-container { border:0; background:transparent; box-shadow:none; overflow:visible; }
  .dashboard-packet-view .duplicate-group-banner { display:none; }
  .dashboard-packet-view .duplicate-packet-row { margin-left:10px; width:calc(100% - 10px); }
  .filter-container {
    flex-direction: column;
    gap: 1rem;
    align-items: stretch;
  }

  /* Header info stacks on mobile to prevent cramping */
  .header-info {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
  }

  .packet-count {
    order: 1;
  }

  .live-mode-badge {
    order: 2;
    align-self: flex-start;
  }

  .loading-indicator,
  .error-indicator {
    order: 3;
    align-self: flex-start;
  }

  .archive-controls {
    grid-template-columns: 1fr;
  }

  .archive-meta-controls {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .common-filter-controls {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .common-filter-controls > .flex.flex-col {
    min-width: 0;
  }

  .common-filter-controls .reset-container {
    grid-column: 1 / -1;
    margin-left: 0;
  }

  .common-filter-controls .reset-container button {
    width: 100%;
  }

  /* Mobile pagination improvements */
  .pagination-container {
    flex-direction: column;
    gap: 1rem;
    align-items: stretch;
  }

  .pagination-info {
    justify-content: center;
    text-align: center;
    flex-direction: column;
    gap: 0.5rem;
  }

  .load-more-section {
    justify-content: center;
  }

  .load-more-count {
    display: none; /* Hide count on tablet to save space */
  }

  .pagination-controls {
    justify-content: center;
  }

  .page-numbers {
    max-width: 200px;
    overflow-x: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  .page-numbers::-webkit-scrollbar {
    display: none;
  }

  .ellipsis {
    display: none; /* Hide ellipsis on tablets */
  }

  .page-number {
    min-width: 40px;
    flex-shrink: 0;
  }
}

@media (max-width: 640px) {
  .archive-meta-controls {
    grid-template-columns: 1fr;
  }

  .archive-range-buttons {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .common-filter-controls {
    grid-template-columns: 1fr;
  }

  /* More compact header on small screens */
  .header-info h3 {
    font-size: 1.125rem; /* Slightly smaller title */
  }

  .packet-count {
    font-size: 0.75rem;
  }

  .live-mode-badge {
    font-size: 0.75rem;
    padding: 0.25rem 0.5rem;
  }

  /* Mobile pagination adjustments */
  .pagination-info span {
    font-size: 0.75rem;
  }

  .prev-next-btn {
    min-width: 40px;
    padding: 0.5rem;
  }

  .page-numbers {
    max-width: 150px;
    gap: 0.25rem;
  }

  .page-number {
    min-width: 36px;
    padding: 0.5rem 0.25rem;
    font-size: 0.75rem;
  }

  .load-more-section button {
    font-size: 0.6rem;
    padding: 0.375rem 0.75rem;
  }
}

@media (max-width: 520px) {
  .archive-range-buttons {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .mobile-metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.625rem 0.75rem;
  }

  .mobile-metric-cell {
    padding: 0;
    border-left: none;
  }

  .mobile-metric-cell:nth-child(2n) {
    padding-left: 0.5rem;
    border-left: 1px solid color-mix(in srgb, var(--color-border-subtle) 70%, transparent);
  }

  :global(.dark) .mobile-metric-cell:nth-child(2n) {
    border-left-color: color-mix(in srgb, var(--color-border) 65%, transparent);
  }

  .mobile-metric-cell:nth-child(n + 3) {
    padding-top: 0.375rem;
    border-top: 1px solid color-mix(in srgb, var(--color-border-subtle) 60%, transparent);
  }

  :global(.dark) .mobile-metric-cell:nth-child(n + 3) {
    border-top-color: color-mix(in srgb, var(--color-border) 55%, transparent);
  }
}
</style>
