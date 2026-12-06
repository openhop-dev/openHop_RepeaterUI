<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { onMounted, computed } from 'vue';
import ChartSparkline from './ChartSparkline.vue';
import { usePacketStore } from '@/stores/packets';
import { useSystemStore } from '@/stores/system';
import { useDataService } from '@/stores/dataService';

defineOptions({ name: 'StatsCards' });
const { t } = useI18n();

// Chart palette — fixed vibrant colours using OpenHop blue/purple theme
const CHART_COLORS = {
  uptime: 'var(--color-primary)',
  rx: 'var(--color-primary)',
  forward: 'var(--color-secondary)',
  dropped: 'var(--color-accent-red)',
  policy: 'var(--color-accent-cyan)',
  crcErrors: 'var(--color-accent-red)',
  hashCache: 'var(--color-secondary)',
} as const;

const packetStore = usePacketStore();
const systemStore = useSystemStore();
const dataService = useDataService();

const formatUptime = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return t('stats.daysHours', { days, hours });
  if (hours > 0) return t('stats.hoursMinutes', { hours, minutes });
  return t('stats.minutes', { minutes });
};

const stats = computed(() => {
  const packetStats = packetStore.packetStats;
  const uptimeSeconds = systemStore.stats?.uptime_seconds || 0;
  const total = packetStats?.total_packets || 0;
  const dropped = packetStats?.dropped_packets || 0;
  const policyEvents =
    packetStats?.drop_reasons?.reduce((sum, item) => {
      if (typeof item?.reason === 'string' && item.reason.startsWith('Policy blocked packet')) {
        return sum + (item.count || 0);
      }
      return sum;
    }, 0) || 0;

  return {
    packetsReceived: total,
    packetsForwarded: packetStats?.transmitted_packets || 0,
    uptimeFormatted: formatUptime(uptimeSeconds),
    droppedPackets: dropped,
    policyEvents,
    crcErrorCount: packetStore.crcErrorCount,
    hashCacheSize: packetStore.systemStats?.duplicate_cache_size ?? 0,
  };
});

const sparklineData = computed(() => packetStore.sparklineData);

onMounted(() => {
  // Safety net: ensure sparklines are loaded if DataService bootstrap hasn't completed yet
  void dataService.ensure('sparklines');
});
</script>

<template>
  <div
    class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 gap-2 sm:gap-3 xl:gap-4 mb-5 stats-cards-container"
  >
    <!-- Up Time -->
    <ChartSparkline
      :title="t('stats.uptime')"
      :value="stats.uptimeFormatted"
      :color="CHART_COLORS.uptime"
      :data="[]"
      :showChart="false"
      class="stat-card"
    />

    <!-- RX Packets -->
    <ChartSparkline
      :title="t('stats.received')"
      :value="stats.packetsReceived"
      :color="CHART_COLORS.rx"
      :data="sparklineData.totalPackets"
      class="stat-card"
    />

    <!-- Forward -->
    <ChartSparkline
      :title="t('stats.forwarded')"
      :value="stats.packetsForwarded"
      :color="CHART_COLORS.forward"
      :data="sparklineData.transmittedPackets"
      class="stat-card"
    />

    <!-- Dropped -->
    <ChartSparkline
      :title="t('stats.dropped')"
      :value="stats.droppedPackets"
      :color="CHART_COLORS.dropped"
      :data="sparklineData.droppedPackets"
      class="stat-card"
    />

    <!-- Policy Events -->
    <ChartSparkline
      :title="t('stats.policy')"
      :value="stats.policyEvents"
      :color="CHART_COLORS.policy"
      :data="sparklineData.policyEvents"
      class="stat-card"
    />

    <!-- CRC Errors -->
    <ChartSparkline
      :title="t('stats.crcErrors')"
      :value="stats.crcErrorCount"
      :color="CHART_COLORS.crcErrors"
      :data="sparklineData.crcErrors"
      class="stat-card"
    />

    <!-- Hash Cache -->
    <ChartSparkline
      :title="t('stats.hashCache')"
      :value="stats.hashCacheSize"
      :color="CHART_COLORS.hashCache"
      :showChart="false"
      class="stat-card"
    />
  </div>
</template>

<style scoped>
.stats-cards-container {
  /* Prevent layout shifts */
  will-change: auto;
  contain: layout;
}

.stat-card {
  /* Smooth transitions for value changes */
  transition: opacity 0.3s ease-out;
  min-width: 0;
}
/* Metric names must remain readable in narrow cards and longer translations. */
.stat-card :deep(.card-header) {
  flex-direction: column;
  align-items: stretch;
}

.stat-card :deep(.card-title) {
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
