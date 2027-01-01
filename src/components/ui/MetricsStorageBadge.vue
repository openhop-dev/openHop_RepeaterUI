<script setup lang="ts">
import { onMounted } from 'vue';
import { useSystemStore } from '@/stores/system';
import VolatileMetricsBadge from '@/components/ui/VolatileMetricsBadge.vue';

defineProps<{ variant?: 'badge' | 'dot' }>();

const systemStore = useSystemStore();

onMounted(() => {
  if (!systemStore.metricsStorage) void systemStore.fetchStats().catch(() => {});
});
</script>

<template>
  <VolatileMetricsBadge
    :volatile="systemStore.metricsAreVolatile"
    :since="systemStore.metricsStorage?.since ?? null"
    :variant="variant"
  />
</template>
