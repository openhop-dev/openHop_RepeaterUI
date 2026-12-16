<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';
import { useDialogFocus } from '@/composables/useDialogFocus';
import type { PasswordStoragePreflight } from '@/types/api';

const emit = defineEmits<{ close: []; enabled: [] }>();
const { t, te } = useI18n();
const dialog = ref<HTMLElement | null>(null);
const open = ref(true);
const busy = ref(false);
const acknowledged = ref(false);
const failed = ref(false);
const committed = ref(false);
const result = ref<PasswordStoragePreflight | null>(null);
const requiredChecks = [
  'configuration',
  'current_credentials',
  'passwords_and_core',
  'live_authentication',
  'writable_storage',
];
const canEnable = computed(
  () =>
    !busy.value &&
    !failed.value &&
    acknowledged.value &&
    result.value?.can_enable === true &&
    result.value.enabled === false &&
    Array.isArray(result.value.checks) &&
    result.value.checks.length === requiredChecks.length &&
    requiredChecks.every(
      (code) =>
        result.value!.checks.filter((check) => check.code === code && check.passed === true)
          .length === 1,
    ) &&
    Array.isArray(result.value.errors) &&
    result.value.errors.length === 0,
);
const prefix = 'interface.passwordStorage.activation.';
function message(code: string) {
  return t(te(prefix + 'errors.' + code) ? prefix + 'errors.' + code : prefix + 'checkFailed');
}
function close() {
  if (!busy.value) {
    open.value = false;
    emit('close');
  }
}
useDialogFocus(open, dialog, close, dialog);

async function preflight() {
  busy.value = true;
  failed.value = false;
  acknowledged.value = false;
  result.value = null;
  try {
    const response = await ApiService.get<PasswordStoragePreflight>('/password_storage');
    if (response.success && response.data) result.value = response.data;
    else failed.value = true;
  } catch {
    failed.value = true;
  } finally {
    busy.value = false;
  }
}
async function enable() {
  if (!canEnable.value) return;
  busy.value = true;
  failed.value = false;
  try {
    const response = await ApiService.post<PasswordStoragePreflight>(
      '/password_storage',
      { acknowledge_backups: true },
      { validateStatus: (status) => [200, 400, 409].includes(status) },
    );
    if (
      response.success &&
      response.data?.enabled === true &&
      response.data.sign_in_required === true
    ) {
      if (response.data.restart_required) {
        result.value = response.data;
        committed.value = true;
      } else emit('enabled');
      return;
    }
    result.value = response.data ?? null;
    failed.value = true;
    acknowledged.value = false;
  } catch {
    result.value = null;
    failed.value = true;
  } finally {
    busy.value = false;
  }
}
onMounted(preflight);
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop ui-dialog-backdrop" @click.self="close">
      <div
        ref="dialog"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="t(prefix + 'title')"
        class="dialog-shell modal-card max-w-xl ui-dialog ui-dialog-padding"
      >
        <h2 class="ui-dialog-title">{{ t(prefix + 'title') }}</h2>
        <div class="dialog-scroll mt-4 space-y-4 text-sm">
          <p>{{ t(prefix + 'intro') }}</p>
          <p class="text-content-secondary">{{ t(prefix + 'wireLimit') }}</p>
          <p v-if="busy" role="status">{{ t(prefix + 'checking') }}</p>
          <p v-if="failed" role="alert" class="text-accent-red">{{ t(prefix + 'checkFailed') }}</p>
          <p v-if="committed" role="alert" class="text-accent-amber">
            {{ t(prefix + 'restartRequired') }}
          </p>
          <ul v-if="result?.checks?.length" class="space-y-2" aria-live="polite">
            <li v-for="check in result.checks" :key="check.code" class="flex items-start gap-2">
              <span aria-hidden="true">{{ check.passed === true ? '✓' : '✕' }}</span>
              <span
                >{{ t(prefix + 'checks.' + check.code) }} —
                {{ t(prefix + (check.passed === true ? 'passed' : 'blocked')) }}</span
              >
            </li>
          </ul>
          <div
            v-for="error in result?.errors"
            :key="error.path + error.code"
            role="alert"
            class="text-accent-red"
          >
            <p>{{ message(error.code) }}</p>
            <p class="break-all font-mono text-xs">{{ error.path }}</p>
          </div>
          <ul
            v-if="result?.credentials?.length"
            class="space-y-2 rounded-xl border border-surface-border p-3"
          >
            <li v-for="credential in result.credentials" :key="credential.path" class="min-w-0">
              <p class="break-all font-mono text-xs">{{ credential.path }}</p>
              <p
                :class="
                  credential.utf8_bytes !== null && credential.utf8_bytes > credential.limit
                    ? 'text-accent-red'
                    : 'text-content-secondary'
                "
              >
                {{
                  credential.utf8_bytes !== null
                    ? t(prefix + 'bytes', { count: credential.utf8_bytes, limit: credential.limit })
                    : t(prefix + 'kinds.' + credential.kind)
                }}
              </p>
            </li>
          </ul>
          <div
            class="rounded-xl border border-accent-amber/opacity-heavy bg-accent-amber/opacity-light p-3"
          >
            <p class="font-semibold">{{ t(prefix + 'backupsTitle') }}</p>
            <p class="mt-2">{{ t(prefix + 'backups') }}</p>
            <p class="mt-2">{{ t(prefix + 'backupResponsibility') }}</p>
          </div>
          <p class="text-content-secondary">{{ t(prefix + 'compatibility') }}</p>
        </div>
        <div class="mt-4 space-y-3 border-t border-surface-border pt-3">
          <label
            v-if="!committed"
            class="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm"
          >
            <input
              v-model="acknowledged"
              type="checkbox"
              :disabled="busy"
              class="mt-1 h-5 w-5 shrink-0"
            />
            <span>{{ t(prefix + 'acknowledge') }}</span>
          </label>
          <div class="ui-dialog-actions flex flex-wrap gap-2">
            <template v-if="!committed">
              <button class="btn-secondary min-h-11" :disabled="busy" @click="close">
                {{ t(prefix + 'cancel') }}
              </button>
              <button
                data-test="recheck"
                class="btn-secondary min-h-11"
                :disabled="busy"
                @click="preflight"
              >
                {{ t(prefix + 'recheck') }}
              </button>
              <button
                data-test="enable"
                class="btn-primary min-h-11"
                :disabled="!canEnable"
                @click="enable"
              >
                {{ t(prefix + (busy ? 'working' : 'enable')) }}
              </button>
            </template>
            <button
              v-else
              data-test="sign-in"
              class="btn-primary min-h-11"
              @click="emit('enabled')"
            >
              {{ t(prefix + 'signIn') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
