<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PasswordStorageStatus } from '@/types/api';

const props = defineProps<{ status?: PasswordStorageStatus | null }>();
const emit = defineEmits<{ enabled: [] }>();
const PasswordHashingModal = defineAsyncComponent(
  () => import('@/components/modals/PasswordHashingModal.vue'),
);
const showActivation = ref(false);
const { t } = useI18n();
const error = computed(() => props.status?.error);
const visible = computed(() => props.status && (error.value || !props.status.active));
const details = computed(() => {
  if (!error.value) return t('interface.passwordStorage.disabledDetails');
  if (error.value.code === 'invalid_password')
    return t('interface.passwordStorage.invalidPassword');
  if (error.value.code === 'blank_admin_password')
    return t('interface.passwordStorage.blankAdminPassword');
  if (error.value.code === 'password_conflict')
    return t('interface.passwordStorage.passwordConflict');
  if (error.value.code === 'core_upgrade_required')
    return t('interface.passwordStorage.coreUpgrade');
  return t('interface.passwordStorage.storageError');
});
</script>

<template>
  <div
    v-if="visible"
    role="alert"
    class="mt-4 min-w-0 rounded-xl border px-4 py-3"
    :class="
      error
        ? 'border-accent-red/opacity-heavy bg-accent-red/opacity-light text-accent-red'
        : 'border-accent-amber/opacity-heavy bg-accent-amber/opacity-light text-accent-amber'
    "
  >
    <p class="font-semibold">
      {{
        t(
          error
            ? 'interface.passwordStorage.errorTitle'
            : 'interface.passwordStorage.disabledTitle',
        )
      }}
    </p>
    <p class="mt-1 text-sm">{{ details }}</p>
    <p v-if="error?.path" class="mt-1 break-all font-mono text-xs">{{ error.path }}</p>
    <p v-if="error" class="mt-1 text-sm">{{ t('interface.passwordStorage.previousSettings') }}</p>
    <button
      v-if="!status?.enabled"
      class="btn-secondary mt-3 min-h-11"
      @click="showActivation = true"
    >
      {{ t('interface.passwordStorage.activation.review') }}
    </button>
  </div>
  <PasswordHashingModal
    v-if="showActivation"
    @close="showActivation = false"
    @enabled="emit('enabled')"
  />
</template>
