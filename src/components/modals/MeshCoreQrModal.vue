<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { ref, watch, computed } from 'vue';
import QRCode from 'qrcode';

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    value: string;
  }>(),
  {
    subtitle: '',
  },
);

const emit = defineEmits<{
  (event: 'close'): void;
}>();

const qrDataUrl = ref('');
const qrError = ref<string | null>(null);
const qrErrorKey = ref<string | null>(null);
const visibleQrError = computed(() => qrErrorKey.value ? t(qrErrorKey.value) : qrError.value);

async function renderQrCode() {
  qrError.value = null;
  qrErrorKey.value = null;
  qrDataUrl.value = '';

  if (!props.value?.trim()) {
    qrErrorKey.value = 'neighbors.noQr';
    return;
  }

  try {
    qrDataUrl.value = await QRCode.toDataURL(props.value, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#111827',
        light: '#ffffffff',
      },
    });
  } catch (error) {
    qrError.value = error instanceof Error ? error.message : null;
    qrErrorKey.value = error instanceof Error ? null : 'neighbors.qrFailed';
  }
}

async function copyPayload() {
  if (!props.value?.trim()) {
    return;
  }
  try {
    await navigator.clipboard.writeText(props.value);
  } catch {
    // Clipboard failures are non-fatal; users can still manually copy the payload.
  }
}

watch(
  () => [props.isOpen, props.value],
  ([isOpen]) => {
    if (isOpen) {
      void renderQrCode();
    }
  },
  { immediate: true },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="isOpen" class="modal-backdrop ui-dialog-backdrop" @click.self="emit('close')">
      <div
        class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] max-w-lg w-full overflow-y-auto ui-dialog ui-dialog-padding ui-dialog-scroll"
      >
        <div class="flex items-start justify-between gap-4 mb-4 ui-dialog-header">
          <div class="min-w-0 [overflow-wrap:anywhere]">
            <h3 class="text-content-primary ui-dialog-title">{{ title }}</h3>
            <p v-if="subtitle" class="mt-1 text-sm text-content-secondary dark:text-content-muted">
              {{ subtitle }}
            </p>
          </div>
          <button
            type="button"
            class="min-w-11 min-h-11 shrink-0 flex items-center justify-center text-content-secondary hover:text-content-primary dark:text-content-muted dark:hover:text-content-primary ui-icon-button"
            @click="emit('close')"
            :aria-label="t('neighbors.closeQr')"
          >
            <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div class="rounded-[12px] border border-stroke-subtle dark:border-white/opacity-light bg-background-card dark:bg-white/opacity-subtle p-4">
          <div v-if="visibleQrError" class="text-sm text-accent-red">
            {{ visibleQrError }}
          </div>
          <div v-else class="flex justify-center">
            <img
              v-if="qrDataUrl"
              :src="qrDataUrl"
              :alt="t('neighbors.qrAlt')"
              class="max-w-full h-auto rounded-[8px] border border-stroke-subtle bg-white p-2"
            />
          </div>
        </div>

        <div class="mt-4 rounded-[12px] border border-stroke-subtle dark:border-white/opacity-light bg-background-card dark:bg-white/opacity-subtle p-3">
          <p class="mb-2 text-xs uppercase tracking-wide text-content-muted">{{ t('neighbors.payload') }}</p>
          <p class="font-mono text-xs break-all text-content-primary/opacity-heavy">
            {{ value }}
          </p>
        </div>

        <div class="mt-5 flex flex-wrap justify-end gap-2 ui-dialog-actions">
          <button type="button" class="btn-secondary" @click="copyPayload">{{ t('neighbors.copyLink') }}</button>
          <button type="button" class="btn-primary" @click="emit('close')">{{ t('neighbors.close') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>