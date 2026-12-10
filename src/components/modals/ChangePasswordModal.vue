<template>
  <Teleport to="body">
    <div v-if="isOpen" class="modal-backdrop" @click.self="closeModal">
      <div
        ref="dialog"
        class="dialog-shell modal-card max-w-md shadow-xl"
        role="dialog"
        aria-modal="true"
        :aria-label="t('dialogs.changePassword.changePassword')"
      >
        <h3 class="text-xl font-semibold text-content-primary mb-2">
          {{ t('dialogs.changePassword.changePassword') }}
        </h3>
        <p class="text-content-secondary dark:text-content-muted text-sm mb-6">
          {{
            canSkip
              ? t('dialogs.changePassword.youReUsingTheDefaultPasswordPlease')
              : t('dialogs.changePassword.enterYourCurrentPasswordAndChooseA')
          }}
        </p>

        <form data-dialog-form @submit.prevent="handleSubmit" class="space-y-4">
          <div class="dialog-scroll space-y-4">
            <!-- Current Password -->
            <div>
              <label
                class="block text-sm font-medium text-content-secondary dark:text-content-primary/opacity-heavy mb-2"
                >{{ t('dialogs.changePassword.currentPassword') }}</label
              >
              <input
                v-model="currentPassword"
                type="password"
                required
                class="modal-input"
                :placeholder="t('dialogs.changePassword.placeholderEnterCurrentPassword')"
              />
            </div>

            <!-- New Password -->
            <div>
              <label
                class="block text-sm font-medium text-content-secondary dark:text-content-primary/opacity-heavy mb-2"
                >{{ t('dialogs.changePassword.newPassword') }}</label
              >
              <input
                v-model="newPassword"
                type="password"
                required
                minlength="8"
                class="modal-input"
                :placeholder="t('dialogs.changePassword.placeholderEnterNewPasswordMin8Characters')"
              />
            </div>

            <!-- Confirm Password -->
            <div>
              <label
                class="block text-sm font-medium text-content-secondary dark:text-content-primary/opacity-heavy mb-2"
                >{{ t('dialogs.changePassword.confirmNewPassword') }}</label
              >
              <input
                v-model="confirmPassword"
                type="password"
                required
                minlength="8"
                class="modal-input"
                :placeholder="t('dialogs.changePassword.placeholderConfirmNewPassword')"
              />
            </div>

            <!-- Error Message -->
            <div
              v-if="error"
              class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-3"
            >
              <p class="text-accent-red text-sm">{{ error }}</p>
            </div>

            <!-- Success Message -->
            <div
              v-if="success"
              class="bg-accent-green/opacity-light border border-accent-green/opacity-medium rounded-lg p-3"
            >
              <p class="text-accent-green text-sm">{{ success }}</p>
            </div>
          </div>
          <!-- Buttons -->
          <div class="flex justify-end gap-3 mt-6">
            <button
              type="button"
              @click="skipChange"
              :disabled="loading"
              class="px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light transition-colors disabled:opacity-50"
            >
              {{
                canSkip
                  ? t('dialogs.changePassword.skipForNow')
                  : t('dialogs.changePassword.cancel')
              }}
            </button>
            <button type="submit" :disabled="loading" class="btn-primary flex items-center gap-2">
              <Spinner v-if="loading" size="sm" color="current" />
              {{
                loading
                  ? t('dialogs.changePassword.changing')
                  : t('dialogs.changePassword.changePassword')
              }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, type ComputedRef, ref } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import { authClient } from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';

const { t } = useI18n();
const localText = (key: string, params: Record<string, string | number> = {}) =>
  computed(() => t(key, params));

defineOptions({ name: 'ChangePasswordModal' });

interface Props {
  isOpen: boolean;
  canSkip?: boolean;
}

interface ChangePasswordResponse {
  success: boolean;
  message?: string;
  error?: string;
}

const props = withDefaults(defineProps<Props>(), {
  canSkip: true,
});

const emit = defineEmits<{
  close: [];
  success: [];
}>();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const loading = ref(false);
const error = ref<string | ComputedRef<string>>('');
const success = ref<string | ComputedRef<string>>('');

const closeModal = () => {
  if (!loading.value) {
    emit('close');
  }
};

const skipChange = () => {
  emit('close');
};

const handleSubmit = async () => {
  error.value = '';
  success.value = '';

  // Validation
  if (newPassword.value.length < 8) {
    error.value = localText('dialogs.changePassword.newPasswordMustBeAtLeast8');
    return;
  }

  if (newPassword.value !== confirmPassword.value) {
    error.value = localText('dialogs.changePassword.passwordsDoNotMatch');
    return;
  }

  if (newPassword.value === currentPassword.value) {
    error.value = localText('dialogs.changePassword.newPasswordMustBeDifferentFromCurrent');
    return;
  }

  loading.value = true;

  try {
    const response = await authClient.post<ChangePasswordResponse>('/auth/change_password', {
      current_password: currentPassword.value,
      new_password: newPassword.value,
    });

    const data = response.data;

    if (data && data.success) {
      success.value =
        data.message || localText('dialogs.changePassword.passwordChangedSuccessfully');

      // Wait a moment to show success message, then emit success and close
      setTimeout(() => {
        emit('success');
        emit('close');
      }, 1500);
    } else {
      error.value = data?.error || localText('dialogs.changePassword.failedToChangePassword');
    }
  } catch (err: any) {
    console.error('Password change error:', err);
    error.value =
      err.response?.data?.error ||
      localText('dialogs.changePassword.failedToChangePasswordPleaseTryAgain');
  } finally {
    loading.value = false;
  }
};
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.isOpen),
  dialog,
  closeModal,
);
</script>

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
