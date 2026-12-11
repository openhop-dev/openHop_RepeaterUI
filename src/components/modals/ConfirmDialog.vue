<script setup lang="ts">
import { ref, toRef, useId } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();

interface Props {
  show: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info';
}

interface Emits {
  (e: 'close'): void;
  (e: 'confirm'): void;
  /** Focus could not return to the element that opened the dialog. */
  (e: 'focus-lost', element: HTMLElement | null): void;
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'warning',
});

const emit = defineEmits<Emits>();

// The severity icon must meet 3:1 as a graphic; same-hue tints did not.
const variantColors = {
  danger: 'border border-accent-red/opacity-medium bg-badge-red-bg text-badge-red-text',
  warning: 'border border-accent-amber/opacity-medium bg-badge-amber-bg text-badge-amber-text',
  info: 'border border-primary/opacity-medium bg-badge-cyan-bg text-badge-cyan-text',
};

// White text on the light tint was unreadable in light mode; these keep AA
// contrast in both themes (main.css).
const buttonClasses = {
  danger: 'modal-btn-confirm-danger',
  warning: 'modal-btn-confirm-warning',
  info: 'modal-btn-confirm-info',
};

const dialog = ref<HTMLElement | null>(null);
// The least destructive choice has focus when the dialog opens.
const cancelButton = ref<HTMLElement | null>(null);
const titleId = useId();
const messageId = useId();
useDialogFocus(
  toRef(props, 'show'),
  dialog,
  () => emit('close'),
  cancelButton,
  (lost) => emit('focus-lost', lost),
);
</script>

<template>
  <Teleport to="body">
  <!-- Modal Backdrop -->
  <div
    v-if="props.show"
    @click.self="emit('close')"
    class="modal-backdrop ui-dialog-backdrop"
  >
    <!-- Modal Content -->
    <div
      ref="dialog"
      class="modal-card max-w-md overflow-y-auto [overflow-wrap:anywhere] ui-dialog ui-dialog-padding ui-dialog-scroll"
      role="alertdialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      :aria-describedby="messageId"
    >
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 mb-4 ui-dialog-header">
        <h3 :id="titleId" class="text-content-primary ui-dialog-title">
          {{ props.title ?? t('interface.confirmTitle') }}
        </h3>
        <button
          type="button"
          :aria-label="t('common.close')"
          @click="emit('close')"
          class="min-h-11 min-w-11 shrink-0 text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary transition-colors ui-icon-button"
        >
          <svg class="w-6 h-6" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      <!-- Icon and Message -->
      <div class="mb-6">
        <div :class="['inline-flex p-3 rounded-xl mb-4', variantColors[props.variant]]">
          <!-- Danger Icon -->
          <svg
            v-if="props.variant === 'danger'"
            class="w-6 h-6"
            aria-hidden="true"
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
          <!-- Warning Icon -->
          <svg
            v-else-if="props.variant === 'warning'"
            class="w-6 h-6"
            aria-hidden="true"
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
          <!-- Info Icon -->
          <svg v-else class="w-6 h-6" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </div>
        <p :id="messageId" class="text-content-secondary dark:text-content-primary/opacity-heavy text-base leading-relaxed">
          {{ props.message }}
        </p>
      </div>

      <!-- Actions -->
      <div class="modal-actions flex-col sm:flex-row">
        <button ref="cancelButton" type="button" class="modal-btn-cancel min-h-11" @click="emit('close')">
          {{ props.cancelText ?? t('interface.cancel') }}
        </button>
        <button type="button" :class="buttonClasses[props.variant]" @click="emit('confirm')">
          {{ props.confirmText ?? t('interface.confirm') }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>
</template>
