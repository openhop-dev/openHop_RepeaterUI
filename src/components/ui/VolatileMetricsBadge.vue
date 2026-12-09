<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  volatile: boolean;
  /** Unix timestamp (seconds) of the oldest data available, or null when unknown. */
  since: number | null;
  /** 'dot' renders only a small colored circle (tooltip unchanged). */
  variant?: 'badge' | 'dot';
}>();

const pad = (n: number) => String(n).padStart(2, '0');

const sinceLabel = computed(() => {
  if (props.since === null || props.since === undefined) return '';
  const d = new Date(props.since * 1000);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
});

const tooltip = computed(() => {
  const base = 'Stored in RAM, lost on restart.';
  return sinceLabel.value ? `${base} Data since ${sinceLabel.value}.` : base;
});
</script>

<template>
  <span
    v-if="volatile === true && variant === 'dot'"
    data-testid="volatile-metrics-dot"
    :title="tooltip"
    :aria-label="tooltip"
    class="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500"
  ></span>
  <span
    v-else-if="volatile === true"
    data-testid="volatile-metrics-badge"
    :title="tooltip"
    class="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-ui-caption font-medium text-amber-600 dark:text-amber-400"
  >
    Volatile metrics
  </span>
</template>
