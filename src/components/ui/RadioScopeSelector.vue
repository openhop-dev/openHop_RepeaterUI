<script setup lang="ts">
/**
 * Picks which radio a view shows on a multi-radio node: All radios, or one.
 * Renders nothing on a single-radio node, where there is nothing to pick.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import {
  ALL_RADIOS,
  formatFrequency,
  formatModulation,
  type RadioIdentity,
} from '@/composables/useRadioProfiles';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    radios: RadioIdentity[];
    label?: string;
    /** Offer "All radios". False where combining radios would answer nothing. */
    allowAll?: boolean;
  }>(),
  { allowAll: true },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const options = computed(() => [
  ...(props.allowAll
    ? [{ value: ALL_RADIOS, label: t('interface.allRadios'), title: t('interface.everyRadio') }]
    : []),
  ...props.radios.map((radio) => ({
    value: radio.radioId,
    label: radio.radioId,
    title:
      [formatFrequency(radio.profile?.frequency_hz), formatModulation(radio.profile)]
        .filter(Boolean)
        .join(' · ') || radio.radioId,
  })),
]);
</script>

<template>
  <div v-if="radios.length > 1" class="min-w-0 max-w-full flex flex-wrap items-center gap-2" data-testid="radio-scope">
    <span class="text-content-secondary text-xs sm:text-sm">{{ label ?? t('interface.radio') }}</span>
    <div
      role="group"
      :aria-label="label ?? t('interface.radio')"
      class="inline-flex flex-wrap max-w-full rounded-lg border border-stroke-subtle text-xs sm:text-sm"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        class="min-h-11 break-all px-3 py-1.5 transition-colors ui-action-compact"
        :class="
          option.value === modelValue
            ? 'bg-primary/opacity-medium text-primary'
            : 'text-content-secondary hover:text-content-primary'
        "
        :aria-pressed="option.value === modelValue"
        :title="option.title"
        :data-testid="`radio-scope-${option.value}`"
        @click="emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
