<script setup lang="ts">
defineProps<{ label: string; disabled?: boolean }>();
const checked = defineModel<boolean>({ required: true });
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded disabled:cursor-not-allowed disabled:opacity-50"
    @click="checked = !checked"
  >
    <span
      aria-hidden="true"
      class="relative inline-flex h-5 w-9 rounded-full transition-colors"
      :class="checked ? 'bg-primary' : 'bg-background-mute dark:bg-white/opacity-subtle'"
    >
      <span
        class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
        :class="checked ? 'translate-x-4' : 'translate-x-0'"
      />
    </span>
  </button>
</template>
