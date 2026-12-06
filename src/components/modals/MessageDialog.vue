<script setup lang="ts">
import { ref, computed } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
interface Props {
  show: boolean;
  message: string;
  variant?: 'success' | 'error' | 'info';
}

interface Emits {
  (e: 'close'): void;
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'success',
});

const emit = defineEmits<Emits>();

const variantColors = {
  success:
    'bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium border-accent-green/opacity-heavy dark:border-accent-green/opacity-medium text-accent-green',
  error:
    'bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border-accent-red/opacity-medium text-accent-red',
  info: 'bg-primary/opacity-medium border-primary/opacity-medium text-primary',
};

const buttonColors = {
  success: 'bg-accent-green/opacity-light hover:bg-accent-green/opacity-light',
  error: 'bg-accent-red/opacity-light hover:bg-accent-red/opacity-light',
  info: 'bg-primary/opacity-light hover:bg-primary/opacity-light',
};
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.show),
  dialog,
  () => emit('close'),
);
</script>

<template>
  <Teleport to="body">
    <!-- Modal Backdrop -->
    <div v-if="props.show" @click.self="emit('close')" class="modal-backdrop">
      <!-- Modal Content -->
      <div
        ref="dialog"
        class="dialog-shell modal-card max-w-md"
        role="dialog"
        aria-modal="true"
        :aria-label="t('dialogs.messageDialog.ok')"
      >
        <!-- Icon and Message -->
        <div class="dialog-scroll mb-6">
          <div :class="['inline-flex p-3 rounded-xl mb-4', variantColors[props.variant]]">
            <!-- Success Icon -->
            <svg
              v-if="props.variant === 'success'"
              class="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M5 13l4 4L19 7"
              />
            </svg>
            <!-- Error Icon -->
            <svg
              v-else-if="props.variant === 'error'"
              class="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
            <!-- Info Icon -->
            <svg v-else class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <p
            class="text-content-secondary dark:text-content-primary/opacity-heavy text-base leading-relaxed"
          >
            {{ props.message }}
          </p>
        </div>

        <!-- Action -->
        <div class="flex">
          <button
            @click="emit('close')"
            :class="[
              'flex-1 px-4 py-3 rounded-xl text-white transition-all duration-200',
              buttonColors[props.variant],
            ]"
          >
            {{ t('dialogs.messageDialog.ok') }}
          </button>
        </div>
      </div>
    </div>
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
</style>
