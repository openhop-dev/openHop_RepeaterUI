<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'CopyLabel' })

const props = defineProps<{
  copied: boolean
  label?: string
  confirmed?: string
}>()
const { t } = useI18n()
const label = computed(() => props.label ?? t('common.copy'))
const confirmed = computed(() => props.confirmed ?? t('common.copied'))
</script>

<template>
  <!--
    Grid overlay: both strings occupy the same cell so the container is always
    sized to whichever is wider. The invisible sizer never collapses.
  -->
  <span class="relative inline-grid">
    <span class="invisible col-start-1 row-start-1 select-none" aria-hidden="true">
      {{ label.length >= confirmed.length ? label : confirmed }}
    </span>
    <Transition name="label-swap" mode="out-in">
      <span :key="copied ? 'confirmed' : 'default'" class="col-start-1 row-start-1 text-center">
        {{ copied ? confirmed : label }}
      </span>
    </Transition>
  </span>
</template>
