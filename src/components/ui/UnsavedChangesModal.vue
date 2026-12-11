<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
defineProps<{
  show: boolean;
  isSaving: boolean;
  label?: string;
}>();

defineEmits<{
  discard: [];
  save: [];
  cancel: [];
}>();
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
      <div
        v-if="show"
        class="modal-backdrop ui-dialog-backdrop"
      >
        <div class="modal-card max-w-md ui-dialog ui-dialog-padding ui-dialog-scroll">
          <div class="flex items-start gap-3 mb-4">
            <div
              class="flex-shrink-0 w-10 h-10 rounded-full bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-medium flex items-center justify-center"
            >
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
                  d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                />
              </svg>
            </div>
            <div>
              <h3 class="text-base text-content-primary ui-dialog-title">
                {{ t('unsaved.title') }}
              </h3>
              <p class="mt-1 text-sm text-content-secondary dark:text-content-muted">
                {{ t('unsaved.message', { label: label || t('common.settings') }) }}
              </p>
            </div>
          </div>
          <div class="modal-actions">
            <button
              @click="$emit('cancel')"
              :disabled="isSaving"
              class="modal-btn-cancel"
            >
              {{ t('common.keepEditing') }}
            </button>
            <button
              @click="$emit('discard')"
              :disabled="isSaving"
              class="modal-btn-danger"
            >
              {{ t('common.discard') }}
            </button>
            <button
              @click="$emit('save')"
              :disabled="isSaving"
              class="modal-btn-primary"
            >
              {{ isSaving ? t('common.saving') : t('common.saveSettings') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
