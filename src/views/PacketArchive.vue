<script setup lang="ts">
import PacketTable from '@/components/tables/PacketTable.vue';

defineOptions({ name: 'PacketArchiveView' });
</script>

<template>
  <div class="ui-page">
    <PacketTable mode="archive" :default-hours="24" />
  </div>
</template>
