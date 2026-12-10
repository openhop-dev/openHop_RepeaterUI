<template>
  <div class="min-w-0 max-w-full space-y-12">
    <!-- Page Heading -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">{{ t('settings.BackupRestore.backupRestore') }}</h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">{{ t('settings.BackupRestore.exportImportAndRestoreYourRepeaterConfiguration') }}</p>
      </div>
    </div>

    <!-- HTTP Security Warning -->
    <div
      v-if="isInsecure"
      class="rounded-lg border-2 border-accent-red/opacity-heavy bg-accent-red/opacity-light p-4"
    >
      <div class="flex items-start gap-3">
        <svg
          class="w-6 h-6 text-accent-red shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
          />
        </svg>
        <div>
          <h4 class="text-sm font-semibold text-accent-red">
            {{ t('settings.BackupRestore.unencryptedConnection') }}
          </h4>
          <i18n-t tag="p" keypath="settings.BackupRestore.insecureHelp" scope="global" class="text-xs text-accent-red mt-1">
  <template #http><strong>HTTP</strong></template>
  <template #plainText><strong>{{ t('settings.BackupRestore.plainText') }}</strong></template>
</i18n-t>
        </div>
      </div>
    </div>

    <!-- Export Settings (Redacted) -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.BackupRestore.exportSettings') }}
          </h3>
          <i18n-t tag="p" keypath="settings.BackupRestore.redactedExportHelp" scope="global" class="text-sm text-content-secondary dark:text-content-muted">
  <template #redacted><strong>{{ t('settings.BackupRestore.redacted') }}</strong></template>
</i18n-t>
        </div>
      </div>
      <button
        @click="exportConfig"
        :disabled="exporting"
        class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
      >
        <span v-if="exporting" class="flex flex-wrap items-center gap-2">
          <Spinner size="sm" color="current" class="inline-block" />
          {{ t('settings.BackupRestore.exporting') }}
        </span>
        <span v-else class="flex flex-wrap items-center gap-2">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
            />
          </svg>
          {{ t('settings.BackupRestore.exportSettings') }}
        </span>
      </button>
      <p v-if="exportSuccess" class="text-xs text-accent-green mt-2">
        {{ exportSuccess }}
      </p>
      <p v-if="exportError" class="text-xs text-accent-red mt-2">
        {{ exportError }}
      </p>
    </div>

    <!-- Full Backup (with secrets) -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.BackupRestore.fullBackup') }}
          </h3>
          <i18n-t tag="p" keypath="settings.BackupRestore.fullBackupHelp" scope="global" class="text-sm text-content-secondary dark:text-content-muted">
  <template #secrets><strong>{{ t('settings.BackupRestore.allPasswordsJwtSecretsAndIdentityKeys') }}</strong></template>
</i18n-t>
        </div>
      </div>

      <div
        class="rounded-lg border border-accent-red/opacity-medium bg-accent-red/opacity-light p-3 mb-4"
      >
        <p class="text-xs text-accent-red">
          <strong>{{ t('settings.BackupRestore.containsSensitiveData') }}</strong> {{ t('settings.BackupRestore.theBackupFileWillIncludePlainTextPasswords') }}
        </p>
      </div>

      <div v-if="!showFullBackupConfirm">
        <button
          @click="showFullBackupConfirm = true"
          class="min-h-11 min-w-11 max-w-full cfg-btn-danger"
        >
          <span class="flex flex-wrap items-center gap-2">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
            {{ t('settings.BackupRestore.fullBackup') }}
          </span>
        </button>
      </div>

      <div
        v-if="showFullBackupConfirm"
        class="rounded-lg border-2 border-accent-red/opacity-heavy bg-accent-red/opacity-light p-4"
      >
        <div class="flex items-start gap-3">
          <svg
            class="w-5 h-5 text-accent-red shrink-0 mt-0.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
            />
          </svg>
          <div class="flex-1">
            <h4 class="text-sm font-semibold text-accent-red">
              {{ t('settings.BackupRestore.confirmFullBackup') }}
            </h4>
            <i18n-t tag="p" :keypath="isInsecure ? 'settings.BackupRestore.backupConfirmInsecure' : 'settings.BackupRestore.backupConfirmSecure'" scope="global" class="text-xs text-accent-red mt-1">
  <template #secrets><strong>{{ t('settings.BackupRestore.allSecretsInPlainText') }}</strong></template>
</i18n-t>
            <div class="flex flex-wrap gap-2 mt-3">
              <button
                @click="exportFullBackup"
                :disabled="fullBackupExporting"
                class="min-h-11 min-w-11 max-w-full cfg-btn-danger"
              >
                {{ fullBackupExporting ? t('settings.BackupRestore.exporting') : t('settings.BackupRestore.yesExportFullBackup') }}
              </button>
              <button
                @click="showFullBackupConfirm = false"
                :disabled="fullBackupExporting"
                class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
              >
                {{ t('settings.BackupRestore.cancel') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <p v-if="fullBackupSuccess" class="text-xs text-accent-green mt-2">
        {{ fullBackupSuccess }}
      </p>
      <p v-if="fullBackupError" class="text-xs text-accent-red mt-2">
        {{ fullBackupError }}
      </p>
    </div>

    <!-- Import Config -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.BackupRestore.importConfiguration') }}
          </h3>
          <i18n-t tag="p" keypath="settings.BackupRestore.importHelp" scope="global" class="text-sm text-content-secondary dark:text-content-muted">
  <template #backup><strong>{{ t('settings.BackupRestore.fullBackup2') }}</strong></template>
  <template #settings><strong>{{ t('settings.BackupRestore.settingsExport') }}</strong></template>
</i18n-t>
        </div>
      </div>

      <!-- File picker -->
      <div class="space-y-3">
        <label
          class="flex items-center gap-3 cursor-pointer px-4 py-3 bg-background-mute dark:bg-background/30 rounded-lg border-2 border-dashed border-stroke-subtle dark:border-stroke/opacity-heavy hover:border-primary/opacity-heavy dark:hover:border-primary/opacity-heavy transition-colors"
        >
          <svg
            class="w-5 h-5 text-content-secondary dark:text-content-muted"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
            />
          </svg>
          <span class="text-sm text-content-secondary dark:text-content-muted">
            {{ importFile ? importFile.name : t('settings.BackupRestore.chooseAConfigJsonFile') }}
          </span>
          <input
            ref="fileInputRef"
            type="file"
            accept=".json,application/json"
            class="hidden"
            @change="onFileSelected"
          />
        </label>

        <!-- Preview after file selected -->
        <div
          v-if="importPreview"
          class="bg-background-mute dark:bg-background/30 rounded-lg p-4 border border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <h4 class="text-sm font-medium text-content-primary mb-2">
            {{ t('settings.BackupRestore.importPreview') }}
          </h4>
          <div
            v-if="importPreview.meta"
            class="text-xs text-content-secondary dark:text-content-muted space-y-1 mb-3"
          >
            <p>
              {{ t('settings.BackupRestore.exported') }} <span class="font-mono">{{ importPreview.meta.exported_at }}</span>
            </p>
            <p>
              {{ t('settings.BackupRestore.version') }} <span class="font-mono">{{ importPreview.meta.version }}</span>
            </p>
            <p
              v-if="
                importPreview.meta.includes_secrets === 'true' ||
                importPreview.meta.includes_secrets === true
              "
              class="text-accent-amber font-medium"
            >
              {{ t('settings.BackupRestore.fullBackupWillRestorePasswordsAndIdentityKeys') }}
            </p>
            <p v-else class="text-content-muted">
              {{ t('settings.BackupRestore.settingsOnlyExistingSecretsWillNotBeChanged') }}
            </p>
          </div>
          <p class="text-xs text-content-secondary dark:text-content-muted">
            {{ t('settings.BackupRestore.sections') }} <span class="font-mono">{{ importPreviewSections }}</span>
          </p>
        </div>

        <!-- Confirmation -->
        <div v-if="importPreview && !showImportConfirm">
          <button
            @click="showImportConfirm = true"
            class="min-h-11 min-w-11 max-w-full px-4 py-2 bg-accent-amber/opacity-medium hover:bg-accent-amber/opacity-medium text-accent-amber rounded-lg border border-accent-amber/opacity-heavy transition-colors text-sm"
          >
            {{ t('settings.BackupRestore.reviewImport') }}
          </button>
        </div>

        <!-- Confirm dialog -->
        <div
          v-if="showImportConfirm"
          class="rounded-lg border-2 border-accent-amber/opacity-heavy bg-accent-amber/opacity-light p-4"
        >
          <div class="flex items-start gap-3">
            <svg
              class="w-5 h-5 text-accent-amber shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
              />
            </svg>
            <div class="flex-1">
              <h4 class="text-sm font-semibold text-accent-amber">
                {{ t('settings.BackupRestore.confirmImport') }}
              </h4>
              <i18n-t tag="p" :keypath="importIncludesSecrets ? 'settings.BackupRestore.importConfirmSecrets' : 'settings.BackupRestore.importConfirmSettings'" scope="global" class="text-xs text-accent-amber mt-1">
  <template #sections><strong>{{ importPreviewSections }}</strong></template>
  <template #secrets><strong>{{ t('settings.BackupRestore.passwordsJwtSecretsAndIdentityKeysWillAlso') }}</strong></template>
</i18n-t>
              <div class="flex flex-wrap gap-2 mt-3">
                <button
                  @click="importConfig"
                  :disabled="importing"
                  class="min-h-11 min-w-11 max-w-full px-4 py-2 bg-accent-amber/opacity-medium hover:bg-accent-amber/opacity-medium text-accent-amber rounded-lg border border-accent-amber/opacity-heavy transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {{ importing ? t('settings.BackupRestore.importing') : t('settings.BackupRestore.yesImport') }}
                </button>
                <button
                  @click="cancelImport"
                  :disabled="importing"
                  class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
                >
                  {{ t('settings.BackupRestore.cancel') }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <p v-if="importSuccess" class="text-xs text-accent-green mt-2">
          {{ importSuccess }}
        </p>
        <p v-if="importError" class="text-xs text-accent-red mt-2">
          {{ importError }}
        </p>
      </div>
    </div>

    <!-- Export Identity Key -->
    <div class="cfg-section min-w-0 max-w-full">
      <div class="flex flex-col sm:flex-row items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-semibold text-content-primary mb-1">
            {{ t('settings.BackupRestore.exportIdentityKey') }}
          </h3>
          <p class="text-sm text-content-secondary dark:text-content-muted">
            {{ t('settings.BackupRestore.downloadTheRepeaterSPrivateIdentityKeyFor') }}
          </p>
        </div>
      </div>

      <!-- Danger warning -->
      <div
        class="rounded-lg border border-accent-red/opacity-medium bg-accent-red/opacity-light p-3 mb-4"
      >
        <p class="text-xs text-accent-red">
          <strong>{{ t('settings.BackupRestore.sensitiveData') }}</strong> {{ t('settings.BackupRestore.theIdentityKeyIsTheRepeaterSPrivate') }}
        </p>
      </div>

      <div v-if="!showIdentityConfirm">
        <button
          @click="showIdentityConfirm = true"
          class="min-h-11 min-w-11 max-w-full cfg-btn-danger"
        >
          <span class="flex flex-wrap items-center gap-2">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
              />
            </svg>
            {{ t('settings.BackupRestore.exportIdentityKey') }}
          </span>
        </button>
      </div>

      <!-- Identity confirm -->
      <div
        v-if="showIdentityConfirm && !identityData"
        class="rounded-lg border-2 border-accent-red/opacity-heavy bg-accent-red/opacity-light p-4"
      >
        <div class="flex items-start gap-3">
          <svg
            class="w-5 h-5 text-accent-red shrink-0 mt-0.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
            />
          </svg>
          <div class="flex-1">
            <h4 class="text-sm font-semibold text-accent-red">{{ t('settings.BackupRestore.areYouSure') }}</h4>
            <p class="text-xs text-accent-red mt-1">
              {{ t('settings.BackupRestore.thisWillTransmitYourPrivateKey') }}
              {{ isInsecure ? t('settings.BackupRestore.overAnUnencryptedHttpConnection2') : '' }}
              {{ t('settings.BackupRestore.andDownloadItAsAFile') }}
            </p>
            <div class="flex flex-wrap gap-2 mt-3">
              <button
                @click="exportIdentity"
                :disabled="identityExporting"
                class="min-h-11 min-w-11 max-w-full cfg-btn-danger"
              >
                {{ identityExporting ? t('settings.BackupRestore.exporting') : t('settings.BackupRestore.yesExportKey') }}
              </button>
              <button
                @click="showIdentityConfirm = false"
                :disabled="identityExporting"
                class="min-h-11 min-w-11 max-w-full cfg-btn-secondary"
              >
                {{ t('settings.BackupRestore.cancel') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Identity result (show details before download) -->
      <div
        v-if="identityData"
        class="bg-background-mute dark:bg-background/30 rounded-lg p-4 border border-stroke-subtle dark:border-stroke/opacity-light space-y-2"
      >
        <div class="flex items-center justify-between">
          <h4 class="text-sm font-medium text-content-primary">
            {{ t('settings.BackupRestore.keyExported') }}
          </h4>
          <button
            @click="
              identityData = null;
              showIdentityConfirm = false;
            "
            class="min-h-11 min-w-11 max-w-full text-xs text-content-muted hover:text-content-secondary transition-colors"
          >
            {{ t('settings.BackupRestore.dismiss') }}
          </button>
        </div>
        <div class="text-xs text-content-secondary dark:text-content-muted space-y-1">
          <p>
            {{ t('settings.BackupRestore.keyLength') }} <span class="font-mono">{{ identityData.key_length_bytes }} {{ t('settings.BackupRestore.bytes') }}</span>
          </p>
          <p v-if="identityData.node_address">
            {{ t('settings.BackupRestore.nodeAddress') }} <span class="font-mono">{{ identityData.node_address }}</span>
          </p>
          <p v-if="identityData.public_key_hex">
            {{ t('settings.BackupRestore.publicKey') }}
            <span class="font-mono text-[10px] break-all">{{ identityData.public_key_hex }}</span>
          </p>
        </div>
        <p class="text-xs text-accent-green">{{ t('settings.BackupRestore.fileDownloadedSuccessfully') }}</p>
      </div>

      <p v-if="identityError" class="text-xs text-accent-red mt-2">
        {{ identityError }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, computed } from 'vue';
import ApiService from '@/utils/api';
import Spinner from '@/components/ui/Spinner.vue';

const { t } = useI18n();

const isInsecure = computed(() => window.location.protocol === 'http:');

// --- Export Config (Settings Only) ---
const exporting = ref(false);
const exportSuccess = useUiMessageRef(t, '');
const exportError = useUiMessageRef(t, '');

async function exportConfig() {
  exporting.value = true;
  exportSuccess.value = '';
  exportError.value = '';
  try {
    const res = await ApiService.exportConfig(false);
    if (!res.success || !res.data) {
      exportError.value = res.error || uiMessage('settings.BackupRestore.exportFailed');
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = (res.data.meta?.exported_at || new Date().toISOString()).replace(/[:.]/g, '-');
    a.download = `openhop-repeater-settings-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    exportSuccess.value = uiMessage('settings.BackupRestore.settingsExportedSuccessfullySecretsRedacted');
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : uiMessage('settings.BackupRestore.exportFailed');
  } finally {
    exporting.value = false;
  }
}

// --- Full Backup (with secrets) ---
const showFullBackupConfirm = ref(false);
const fullBackupExporting = ref(false);
const fullBackupSuccess = useUiMessageRef(t, '');
const fullBackupError = useUiMessageRef(t, '');

async function exportFullBackup() {
  fullBackupExporting.value = true;
  fullBackupSuccess.value = '';
  fullBackupError.value = '';
  try {
    const res = await ApiService.exportConfig(true);
    if (!res.success || !res.data) {
      fullBackupError.value = res.error || uiMessage('settings.BackupRestore.exportFailed');
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = (res.data.meta?.exported_at || new Date().toISOString()).replace(/[:.]/g, '-');
    a.download = `openhop-repeater-full-backup-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    fullBackupSuccess.value = uiMessage('settings.BackupRestore.fullBackupExportedIncludesAllSecrets');
    showFullBackupConfirm.value = false;
  } catch (err) {
    fullBackupError.value = err instanceof Error ? err.message : uiMessage('settings.BackupRestore.exportFailed');
  } finally {
    fullBackupExporting.value = false;
  }
}

// --- Import Config ---
const importFile = ref<File | null>(null);
const importPreview = ref<{
  meta?: { exported_at?: string; version?: string; includes_secrets?: boolean | string };
  config: Record<string, unknown>;
} | null>(null);
const showImportConfirm = ref(false);
const importing = ref(false);
const importSuccess = useUiMessageRef(t, '');
const importError = useUiMessageRef(t, '');
const fileInputRef = ref<HTMLInputElement | null>(null);

const importPreviewSections = computed(() => {
  if (!importPreview.value?.config) return '';
  return Object.keys(importPreview.value.config).join(', ');
});

const importIncludesSecrets = computed(() => {
  const v = importPreview.value?.meta?.includes_secrets;
  return v === true || v === 'true';
});

function onFileSelected(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  if (!file) return;

  importFile.value = file;
  importPreview.value = null;
  showImportConfirm.value = false;
  importSuccess.value = '';
  importError.value = '';

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target?.result as string);
      // Support both raw config objects and export-wrapped format
      if (parsed.config && typeof parsed.config === 'object') {
        importPreview.value = { meta: parsed.meta, config: parsed.config };
      } else if (typeof parsed === 'object' && !Array.isArray(parsed)) {
        importPreview.value = { config: parsed };
      } else {
        importError.value = uiMessage('settings.BackupRestore.invalidFileFormatExpectedAJsonConfigObject');
      }
    } catch {
      importError.value = uiMessage('settings.BackupRestore.invalidJsonFile');
    }
  };
  reader.readAsText(file);
}

function cancelImport() {
  showImportConfirm.value = false;
  importPreview.value = null;
  importFile.value = null;
  if (fileInputRef.value) fileInputRef.value.value = '';
}

async function importConfig() {
  if (!importPreview.value?.config) return;
  importing.value = true;
  importSuccess.value = '';
  importError.value = '';
  try {
    const res = await ApiService.importConfig(importPreview.value.config);
    if (res.success) {
      const data = res.data as {
        sections_updated?: string[];
        restart_required?: boolean;
        message?: string;
      };
      const message = res.message || data?.message || uiMessage('settings.BackupRestore.configurationImported');
      importSuccess.value = data?.restart_required
        ? uiMessage('settings.BackupRestore.importedRestart', { message })
        : message;
      showImportConfirm.value = false;
      importPreview.value = null;
      importFile.value = null;
      if (fileInputRef.value) fileInputRef.value.value = '';
    } else {
      importError.value = res.error || uiMessage('settings.BackupRestore.importFailed');
    }
  } catch (err) {
    importError.value = err instanceof Error ? err.message : uiMessage('settings.BackupRestore.importFailed');
  } finally {
    importing.value = false;
  }
}

// --- Export Identity Key ---
const showIdentityConfirm = ref(false);
const identityExporting = ref(false);
const identityData = ref<{
  identity_key_hex: string;
  key_length_bytes: number;
  public_key_hex?: string;
  node_address?: string;
} | null>(null);
const identityError = useUiMessageRef(t, '');

async function exportIdentity() {
  identityExporting.value = true;
  identityError.value = '';
  try {
    const res = await ApiService.exportIdentityKey();
    if (!res.success || !res.data) {
      identityError.value = res.error || uiMessage('settings.BackupRestore.exportFailed');
      return;
    }
    identityData.value = res.data;

    // Download as plain text hex file
    const blob = new Blob([res.data.identity_key_hex], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openhop-identity-${res.data.node_address || 'key'}.hex`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    identityError.value = err instanceof Error ? err.message : uiMessage('settings.BackupRestore.exportFailed');
  } finally {
    identityExporting.value = false;
  }
}
</script>
