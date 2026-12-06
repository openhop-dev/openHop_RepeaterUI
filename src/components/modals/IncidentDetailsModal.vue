<script setup lang="ts">
import { computed, type ComputedRef, ref, watch } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';
import type { RecentPacket } from '@/types/api';
import PacketDetailsModal from '@/components/modals/PacketDetailsModal.vue';

const { t, locale } = useI18n();
const localText = (key: string, params: Record<string, string | number> = {}) =>
  computed(() => t(key, params));

interface Incident {
  id: string;
  startMs: number;
  endMs: number;
  peakNoiseDelta: number;
  totalCrc: number;
  totalDrops: number;
  severity: 'low' | 'medium' | 'high';
}

interface Props {
  incident: Incident | null;
}

const props = withDefaults(defineProps<Props>(), {
  incident: null,
});

const emit = defineEmits<{
  close: [];
}>();

const contextWindowOptions = Array.from({ length: 15 }, (_, i) => i + 1);
const contextWindowSeconds = ref<number>(10);
const nearbyPackets = ref<RecentPacket[]>([]);
const nearbyLoading = ref(false);
const nearbyError = ref<string | ComputedRef<string> | null>(null);
const selectedPacket = ref<RecentPacket | null>(null);
const isPacketDetailsOpen = ref(false);

const formatTime = (ms: number): string => {
  const date = new Date(ms);
  return date.toLocaleString(locale.value, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const formatDuration = (startMs: number, endMs: number): string => {
  const duration = Math.max(0, endMs - startMs);
  const seconds = Math.floor(duration / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);

  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
};

const incidentDetails = computed(() => {
  if (!props.incident) return null;
  const inc = props.incident;
  return {
    startTime: formatTime(inc.startMs),
    endTime: formatTime(inc.endMs),
    duration: formatDuration(inc.startMs, inc.endMs),
    peakNoise: inc.peakNoiseDelta.toLocaleString(locale.value, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    totalCrc: inc.totalCrc.toLocaleString(locale.value),
    severityColor:
      inc.severity === 'high'
        ? 'bg-accent-red/opacity-light text-accent-red'
        : inc.severity === 'medium'
          ? 'bg-accent-amber/opacity-light text-accent-amber'
          : 'bg-accent-green/opacity-light text-accent-green',
  };
});

const incidentWindow = computed(() => {
  if (!props.incident) return null;
  const startTs = Math.floor(props.incident.startMs / 1000) - contextWindowSeconds.value;
  const endTs = Math.ceil(props.incident.endMs / 1000) + contextWindowSeconds.value;
  return {
    startTs,
    endTs,
    contextSeconds: contextWindowSeconds.value,
  };
});

const toPacketMillis = (timestamp: number): number => {
  return timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
};

const formatPacketTime = (timestamp: number): string => {
  return new Date(toPacketMillis(timestamp)).toLocaleTimeString(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const packetTypeName = (type: number): string => {
  const labels: Record<number, string> = {
    0: 'REQ',
    1: 'RESP',
    2: 'MSG',
    3: 'ACK',
    4: 'ADVERT',
    5: 'GRP_TXT',
    6: 'GRP_DATA',
    7: 'ANON_REQ',
    8: 'PATH',
    9: 'TRACE',
    10: 'MP',
    15: 'CUSTOM',
  };
  return labels[type] ?? `T${type}`;
};

const routeName = (route: number): string => {
  const labels: Record<number, string> = {
    0: t('dialogs.incidentDetails.transportFlood'),
    1: t('dialogs.incidentDetails.flood'),
    2: t('dialogs.incidentDetails.direct'),
    3: t('dialogs.incidentDetails.transportDirect'),
  };
  return labels[route] ?? t('dialogs.incidentDetails.route', { route });
};

const packetStatus = (packet: RecentPacket): string => {
  if (packet.is_duplicate) return t('dialogs.incidentDetails.duplicate');
  if (!packet.transmitted || packet.drop_reason) return t('dialogs.incidentDetails.dropped');
  return t('dialogs.incidentDetails.forwarded');
};

const asPathArray = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      return [];
    }
  }
  return [];
};

const packetPathSummary = (packet: RecentPacket): string => {
  const original = asPathArray(packet.original_path).length;
  const forwarded = asPathArray(packet.forwarded_path).length;
  if (!original && !forwarded) return t('dialogs.incidentDetails.noPath');
  if (original && forwarded)
    return t('dialogs.incidentDetails.changedHops', { original, forwarded });
  return t('dialogs.incidentDetails.hops', { count: Math.max(original, forwarded) });
};

const nearbySummary = computed(() => {
  const packets = nearbyPackets.value;
  const dropped = packets.filter((p) => !p.transmitted || !!p.drop_reason).length;
  const duplicates = packets.filter((p) => !!p.is_duplicate).length;
  const withPath = packets.filter(
    (p) => asPathArray(p.original_path).length > 0 || asPathArray(p.forwarded_path).length > 0,
  ).length;

  const reasons = new Map<string, number>();
  for (const packet of packets) {
    if (!packet.drop_reason) continue;
    reasons.set(packet.drop_reason, (reasons.get(packet.drop_reason) ?? 0) + 1);
  }
  const topDropReasons = Array.from(reasons.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([reason, count]) => `${reason} (${count})`);

  return {
    total: packets.length,
    dropped,
    duplicates,
    withPath,
    topDropReasons,
  };
});

const nearbyPacketsPreview = computed(() => {
  return [...nearbyPackets.value]
    .sort((a, b) => toPacketMillis(a.timestamp) - toPacketMillis(b.timestamp))
    .slice(0, 20);
});

const packetPathSignature = (packet: RecentPacket): string => {
  const original = asPathArray(packet.original_path).join('>');
  const forwarded = asPathArray(packet.forwarded_path).join('>');
  return `${original}|${forwarded}`;
};

const overlapGroups = computed(() => {
  const byHash = new Map<string, { count: number; samples: RecentPacket[] }>();
  const byPath = new Map<string, { count: number; samples: RecentPacket[] }>();

  for (const packet of nearbyPackets.value) {
    const hashKey = packet.packet_hash || 'unknown';
    const hashGroup = byHash.get(hashKey) ?? { count: 0, samples: [] };
    hashGroup.count += 1;
    if (hashGroup.samples.length < 3) hashGroup.samples.push(packet);
    byHash.set(hashKey, hashGroup);

    const pathKey = packetPathSignature(packet);
    if (!pathKey || pathKey === '|') continue;
    const pathGroup = byPath.get(pathKey) ?? { count: 0, samples: [] };
    pathGroup.count += 1;
    if (pathGroup.samples.length < 3) pathGroup.samples.push(packet);
    byPath.set(pathKey, pathGroup);
  }

  const repeatedHashes = Array.from(byHash.entries())
    .filter(([, group]) => group.count > 1)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6)
    .map(([hash, group]) => ({ hash, count: group.count, samples: group.samples }));

  const repeatedPaths = Array.from(byPath.entries())
    .filter(([, group]) => group.count > 1)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6)
    .map(([path, group]) => ({ path, count: group.count, samples: group.samples }));

  return {
    repeatedHashes,
    repeatedPaths,
  };
});

const openPacketDetails = async (packet: RecentPacket) => {
  selectedPacket.value = packet;
  isPacketDetailsOpen.value = true;

  if (packet.packet_hash && (!packet.header || !packet.raw_packet)) {
    try {
      const response = await ApiService.get<RecentPacket>('/packet_by_hash', {
        packet_hash: packet.packet_hash,
      });
      if (response.data && selectedPacket.value?.packet_hash === packet.packet_hash) {
        selectedPacket.value = { ...selectedPacket.value, ...response.data };
      }
    } catch {
      // Non-fatal. PacketDetailsModal can render partial packet data.
    }
  }
};

const closePacketDetails = () => {
  isPacketDetailsOpen.value = false;
  selectedPacket.value = null;
};

const loadNearbyPackets = async () => {
  if (!incidentWindow.value) {
    nearbyPackets.value = [];
    return;
  }

  nearbyLoading.value = true;
  nearbyError.value = null;
  try {
    const response = await ApiService.get<RecentPacket[]>('/filtered_packets', {
      start_timestamp: incidentWindow.value.startTs,
      end_timestamp: incidentWindow.value.endTs,
      limit: 250,
    });
    nearbyPackets.value = Array.isArray(response.data) ? response.data : [];
  } catch (err) {
    nearbyPackets.value = [];
    nearbyError.value =
      err instanceof Error
        ? err.message
        : localText('dialogs.incidentDetails.failedToLoadPacketContext');
  } finally {
    nearbyLoading.value = false;
  }
};

watch(
  () => props.incident?.id,
  async (id) => {
    if (!id) {
      nearbyPackets.value = [];
      nearbyError.value = null;
      return;
    }
    await loadNearbyPackets();
  },
  { immediate: true },
);

watch(contextWindowSeconds, async () => {
  if (!props.incident) return;
  await loadNearbyPackets();
});

const handleBackdropClick = (event: MouseEvent) => {
  if (event.target === event.currentTarget) {
    emit('close');
  }
};
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => !!props.incident && !isPacketDetailsOpen.value),
  dialog,
  () => emit('close'),
);
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="incident" class="modal-backdrop" @click="handleBackdropClick">
        <div
          ref="dialog"
          class="dialog-shell modal-card-glass max-w-2xl overflow-hidden"
          @click.stop
          role="dialog"
          aria-modal="true"
          :aria-label="t('dialogs.incidentDetails.rfDegradationEvent')"
        >
          <!-- Header -->
          <div
            class="bg-gradient-to-r from-accent-amber/20 to-accent-red/20 border-b border-stroke-subtle dark:border-stroke/opacity-light px-6 py-4"
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div class="p-2 bg-accent-amber/opacity-medium rounded-lg">
                  <svg
                    class="w-5 h-5 text-accent-amber"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
                <div>
                  <h2 class="text-xl font-bold text-content-primary">
                    {{ t('dialogs.incidentDetails.rfDegradationEvent') }}
                  </h2>
                  <p class="text-sm text-content-secondary dark:text-content-muted">
                    {{ incidentDetails?.startTime }}
                  </p>
                </div>
              </div>
              <button
                @click="emit('close')"
                class="p-2 hover:bg-stroke-subtle dark:hover:bg-white/opacity-light rounded-lg transition-colors text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary"
                :aria-label="t('dialogs.incidentDetails.closeAction')"
              >
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>
          <div class="dialog-scroll">
            <!-- Content -->
            <div class="px-6 py-4 space-y-6">
              <!-- Severity Badge -->
              <div class="flex items-center gap-3">
                <div
                  :class="[
                    'px-4 py-2 rounded-lg font-medium text-sm',
                    incidentDetails?.severityColor,
                  ]"
                >
                  {{
                    t('dialogs.incidentDetails.severity', {
                      severity: t('dialogs.incidentDetails.severities.' + incident.severity),
                    })
                  }}
                </div>
              </div>

              <!-- Time Window -->
              <div class="grid grid-cols-2 gap-4">
                <div class="bg-surface-primary rounded-lg p-4">
                  <div class="text-xs text-content-tertiary uppercase tracking-wide mb-1">
                    {{ t('dialogs.incidentDetails.startTime') }}
                  </div>
                  <div class="text-content-primary font-medium">
                    {{ incidentDetails?.startTime }}
                  </div>
                </div>
                <div class="bg-surface-primary rounded-lg p-4">
                  <div class="text-xs text-content-tertiary uppercase tracking-wide mb-1">
                    {{ t('dialogs.incidentDetails.endTime') }}
                  </div>
                  <div class="text-content-primary font-medium">{{ incidentDetails?.endTime }}</div>
                </div>
              </div>

              <!-- Duration -->
              <div class="bg-surface-primary rounded-lg p-4">
                <div class="text-xs text-content-tertiary uppercase tracking-wide mb-1">
                  {{ t('dialogs.incidentDetails.duration') }}
                </div>
                <div class="text-2xl text-content-primary font-semibold">
                  {{ incidentDetails?.duration }}
                </div>
              </div>

              <!-- Metrics Grid -->
              <div class="grid grid-cols-2 gap-4">
                <div class="bg-surface-primary rounded-lg p-4 border-l-4 border-accent-red">
                  <div class="text-xs text-content-tertiary uppercase tracking-wide mb-1">
                    {{ t('dialogs.incidentDetails.peakNoiseDelta') }}
                  </div>
                  <div class="text-3xl text-accent-red font-bold">
                    +{{ incidentDetails?.peakNoise }}
                  </div>
                  <div class="text-xs text-content-secondary mt-1">
                    {{ t('dialogs.incidentDetails.dbAboveBaseline') }}
                  </div>
                </div>
                <div class="bg-surface-primary rounded-lg p-4 border-l-4 border-accent-amber">
                  <div class="text-xs text-content-tertiary uppercase tracking-wide mb-1">
                    {{ t('dialogs.incidentDetails.totalCrcErrors') }}
                  </div>
                  <div class="text-3xl text-accent-amber font-bold">
                    {{ incidentDetails?.totalCrc }}
                  </div>
                  <div class="text-xs text-content-secondary mt-1">
                    {{ t('dialogs.incidentDetails.detectedDuringEvent') }}
                  </div>
                </div>
              </div>

              <!-- Correlation Info -->
              <div class="bg-surface-primary rounded-lg p-4">
                <div class="text-sm font-medium text-content-primary mb-3">
                  {{ t('dialogs.incidentDetails.whatThisMeans') }}
                </div>
                <ul class="space-y-2 text-sm text-content-secondary">
                  <li class="flex gap-2">
                    <span class="text-accent-red font-bold">•</span>
                    <span>{{
                      t('dialogs.incidentDetails.noiseExplanation', {
                        noise: incidentDetails?.peakNoise ?? 0,
                      })
                    }}</span>
                  </li>
                  <li class="flex gap-2">
                    <span class="text-accent-amber font-bold">•</span>
                    <span>{{
                      t('dialogs.incidentDetails.crcExplanation', {
                        count: incidentDetails?.totalCrc ?? 0,
                      })
                    }}</span>
                  </li>
                  <li class="flex gap-2">
                    <span class="text-content-tertiary font-bold">•</span>
                    <span>{{
                      t('dialogs.incidentDetails.theStrongCorrelationBetweenNoiseAndCrc')
                    }}</span>
                  </li>
                </ul>
              </div>

              <!-- Packet Context -->
              <div class="bg-surface-primary rounded-lg p-4">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <div class="text-sm font-medium text-content-primary">
                      {{ t('dialogs.incidentDetails.packetContextAroundIncident') }}
                    </div>
                    <div class="text-xs text-content-secondary mt-1">
                      {{
                        t('dialogs.incidentDetails.context', {
                          seconds: incidentWindow?.contextSeconds ?? 0,
                        })
                      }}
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <select
                      v-model.number="contextWindowSeconds"
                      class="px-2 py-1 text-xs rounded-md border border-stroke-subtle bg-background-mute text-content-primary"
                    >
                      <option
                        v-for="seconds in contextWindowOptions"
                        :key="seconds"
                        :value="seconds"
                      >
                        ±{{ seconds }}s
                      </option>
                    </select>
                    <button
                      class="px-2 py-1 text-xs rounded-md border border-stroke-subtle text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                      @click="loadNearbyPackets"
                    >
                      {{ t('dialogs.incidentDetails.refresh') }}
                    </button>
                  </div>
                </div>

                <div v-if="nearbyLoading" class="text-sm text-content-secondary mt-3">
                  {{ t('dialogs.incidentDetails.loadingNearbyPackets') }}
                </div>
                <div v-else-if="nearbyError" class="text-sm text-accent-red mt-3">
                  {{ nearbyError }}
                </div>
                <div v-else class="mt-3 space-y-3">
                  <div class="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                    <div class="rounded-md border border-stroke-subtle px-2 py-2">
                      <div class="text-content-tertiary">
                        {{ t('dialogs.incidentDetails.total') }}
                      </div>
                      <div class="text-content-primary font-semibold">
                        {{ nearbySummary.total }}
                      </div>
                    </div>
                    <div class="rounded-md border border-stroke-subtle px-2 py-2">
                      <div class="text-content-tertiary">
                        {{ t('dialogs.incidentDetails.dropped') }}
                      </div>
                      <div class="text-content-primary font-semibold">
                        {{ nearbySummary.dropped }}
                      </div>
                    </div>
                    <div class="rounded-md border border-stroke-subtle px-2 py-2">
                      <div class="text-content-tertiary">
                        {{ t('dialogs.incidentDetails.duplicates') }}
                      </div>
                      <div class="text-content-primary font-semibold">
                        {{ nearbySummary.duplicates }}
                      </div>
                    </div>
                    <div class="rounded-md border border-stroke-subtle px-2 py-2">
                      <div class="text-content-tertiary">
                        {{ t('dialogs.incidentDetails.withPathData') }}
                      </div>
                      <div class="text-content-primary font-semibold">
                        {{ nearbySummary.withPath }}
                      </div>
                    </div>
                  </div>

                  <div class="text-xs text-content-secondary">
                    <span class="font-medium text-content-primary">{{
                      t('dialogs.incidentDetails.topDropReasonsLabel')
                    }}</span>
                    {{
                      nearbySummary.topDropReasons.length
                        ? nearbySummary.topDropReasons.join(', ')
                        : t('dialogs.incidentDetails.none')
                    }}
                  </div>

                  <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div class="rounded-md border border-stroke-subtle p-3">
                      <div
                        class="text-xs font-semibold text-content-tertiary uppercase tracking-wide mb-2"
                      >
                        {{ t('dialogs.incidentDetails.repeatedPacketHashes') }}
                      </div>
                      <div
                        v-if="overlapGroups.repeatedHashes.length === 0"
                        class="text-xs text-content-secondary"
                      >
                        {{ t('dialogs.incidentDetails.noRepeatedHashesInThisWindow') }}
                      </div>
                      <div v-else class="space-y-1.5">
                        <div
                          v-for="group in overlapGroups.repeatedHashes"
                          :key="group.hash"
                          class="text-xs text-content-secondary"
                        >
                          <span class="font-medium text-content-primary">{{
                            group.hash === 'unknown'
                              ? t('dialogs.incidentDetails.unknownHash')
                              : group.hash
                          }}</span>
                          x{{ group.count }}
                        </div>
                      </div>
                    </div>

                    <div class="rounded-md border border-stroke-subtle p-3">
                      <div
                        class="text-xs font-semibold text-content-tertiary uppercase tracking-wide mb-2"
                      >
                        {{ t('dialogs.incidentDetails.repeatedPaths') }}
                      </div>
                      <div
                        v-if="overlapGroups.repeatedPaths.length === 0"
                        class="text-xs text-content-secondary"
                      >
                        {{ t('dialogs.incidentDetails.noRepeatedPathsInThisWindow') }}
                      </div>
                      <div v-else class="space-y-1.5">
                        <div
                          v-for="group in overlapGroups.repeatedPaths"
                          :key="group.path"
                          class="text-xs text-content-secondary truncate"
                          :title="group.path"
                        >
                          <span class="font-medium text-content-primary">{{ group.path }}</span>
                          x{{ group.count }}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div
                    class="glass-card border border-stroke-subtle dark:border-stroke rounded-xl overflow-hidden"
                  >
                    <div
                      class="hidden md:grid grid-cols-12 gap-2 px-3 py-2 border-b border-stroke-subtle dark:border-stroke text-content-secondary dark:text-content-muted text-[11px] font-semibold uppercase tracking-wide"
                    >
                      <div class="col-span-2">{{ t('dialogs.incidentDetails.time') }}</div>
                      <div class="col-span-2">{{ t('dialogs.incidentDetails.type') }}</div>
                      <div class="col-span-2">{{ t('dialogs.incidentDetails.status') }}</div>
                      <div class="col-span-4">
                        {{ t('dialogs.incidentDetails.routePathReason') }}
                      </div>
                      <div class="col-span-2 text-right">
                        {{ t('dialogs.incidentDetails.inspect') }}
                      </div>
                    </div>

                    <div
                      v-if="nearbyPacketsPreview.length === 0"
                      class="px-3 py-3 text-sm text-content-secondary"
                    >
                      {{ t('dialogs.incidentDetails.noPacketsFoundInThisContextWindow') }}
                    </div>

                    <div v-else class="">
                      <div
                        v-for="packet in nearbyPacketsPreview"
                        :key="`${packet.packet_hash}-${packet.timestamp}`"
                        class="packet-context-row grid grid-cols-1 md:grid-cols-12 gap-2 px-3 py-2 border-b border-stroke-subtle dark:border-dark-border/50 hover:bg-background-mute dark:hover:bg-stroke/opacity-subtle transition-colors duration-150"
                      >
                        <div class="md:col-span-2 text-content-secondary text-xs">
                          <span
                            class="md:hidden text-content-tertiary font-semibold uppercase tracking-wide mr-1"
                            >{{ t('dialogs.incidentDetails.timeLabel') }}</span
                          >
                          {{ formatPacketTime(packet.timestamp) }}
                        </div>

                        <div class="md:col-span-2 text-content-primary text-xs font-medium">
                          <span
                            class="md:hidden text-content-tertiary font-semibold uppercase tracking-wide mr-1"
                            >{{ t('dialogs.incidentDetails.typeLabel') }}</span
                          >
                          {{ packetTypeName(packet.type) }}
                        </div>

                        <div
                          class="md:col-span-2 text-xs font-medium"
                          :class="{
                            'text-accent-amber': packet.is_duplicate,
                            'text-accent-red':
                              !packet.is_duplicate && (!packet.transmitted || !!packet.drop_reason),
                            'text-accent-green':
                              !packet.is_duplicate && packet.transmitted && !packet.drop_reason,
                          }"
                        >
                          <span
                            class="md:hidden text-content-tertiary font-semibold uppercase tracking-wide mr-1"
                            >{{ t('dialogs.incidentDetails.statusLabel') }}</span
                          >
                          {{ packetStatus(packet) }}
                        </div>

                        <div
                          class="md:col-span-4 text-content-secondary text-xs truncate"
                          :title="`${routeName(packet.route)} | ${packetPathSummary(packet)} | ${packet.drop_reason ?? t('dialogs.incidentDetails.noDropReason')}`"
                        >
                          <span
                            class="md:hidden text-content-tertiary font-semibold uppercase tracking-wide mr-1"
                            >{{ t('dialogs.incidentDetails.detailsLabel') }}</span
                          >
                          {{ routeName(packet.route) }} | {{ packetPathSummary(packet) }} |
                          {{ packet.drop_reason ?? t('dialogs.incidentDetails.ok') }}
                        </div>

                        <div class="md:col-span-2 md:text-right">
                          <button
                            class="glass-card border border-stroke-subtle dark:border-stroke hover:border-primary dark:hover:border-primary rounded-lg px-2 py-1 text-[11px] text-content-primary hover:text-primary hover:bg-primary/opacity-light transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-primary/opacity-medium"
                            @click="openPacketDetails(packet)"
                          >
                            {{ t('dialogs.incidentDetails.open') }}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <!-- Footer -->
          <div class="border-t border-stroke-subtle dark:border-stroke/opacity-light px-6 py-4">
            <div class="modal-actions">
              <button type="button" class="modal-btn-primary" @click="emit('close')">
                {{ t('dialogs.incidentDetails.close') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <PacketDetailsModal
      :packet="selectedPacket"
      :is-open="isPacketDetailsOpen"
      @close="closePacketDetails"
    />
  </Teleport>
</template>

<style scoped>
.dialog-shell {
  max-height: 90dvh;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.dialog-shell > :not(.dialog-scroll):not(form):not(.dialog-form) {
  flex-shrink: 0;
}
.dialog-shell [data-dialog-form],
.dialog-form {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.dialog-scroll {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1 1 auto;
}
.dialog-shell button {
  min-height: 44px;
}
.dialog-shell button:has(> svg:only-child) {
  min-width: 44px;
  flex-shrink: 0;
}
.dialog-shell button:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.dialog-shell .modal-actions {
  flex-shrink: 0;
  flex-wrap: wrap;
}
@media (max-width: 639px) {
  .dialog-shell {
    padding: 1rem;
  }
  .dialog-shell .modal-actions > button {
    min-width: 7rem;
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
