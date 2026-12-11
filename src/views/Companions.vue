<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError, resolveUiMessage, type ScreenMessage } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { ref, onMounted, computed } from 'vue';
import ApiService from '@/utils/api';
import ConfirmDialog from '@/components/modals/ConfirmDialog.vue';
import MessageDialog from '@/components/modals/MessageDialog.vue';
import ImportRepeaterContactsModal from '@/components/modals/ImportRepeaterContactsModal.vue';
import RestartModal from '@/components/modals/RestartModal.vue';
import MeshCoreQrModal from '@/components/modals/MeshCoreQrModal.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { buildMeshCoreAddContactUrl, isValidMeshCorePublicKey } from '@/utils/meshcoreQr';
import { QrCode } from '@lucide/vue';

defineOptions({ name: 'CompanionsView' });

const loading = ref(false);
const error = useUiMessageRef(t, null);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const identities = ref<any>(null);
const showCreateModal = ref(false);
const showEditModal = ref(false);
const showRestartModal = ref(false);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const editingIdentity = ref<any>(null);
const editOriginalName = ref('');
const showKeyInCreate = ref(false);
const showKeyInEdit = ref(false);
const visibleKeys = ref<Set<string>>(new Set());

const showConfirmDelete = ref(false);
const deleteTarget = ref<string>('');
const showImportModal = ref(false);
const importModalCompanionName = ref('');
const showMessageDialog = ref(false);
const messageDialogContent = ref({
  message: '' as ScreenMessage,
  variant: 'success' as 'success' | 'error' | 'info',
});
const showQrModal = ref(false);
const qrModalTitle = useUiMessageRef(t, '');
const qrModalSubtitle = useUiMessageRef(t, '');
const qrModalValue = ref('');

const newIdentity = ref({
  name: '',
  identity_key: '',
  type: 'companion' as const,
  settings: {
    node_name: '',
    tcp_port: 5000,
    bind_address: '0.0.0.0',
  },
});

onMounted(async () => {
  await fetchIdentities();
});

async function fetchIdentities() {
  loading.value = true;
  error.value = null;

  try {
    const response = await ApiService.getIdentities();

    if (response.success) {
      identities.value = response.data;
    } else {
      error.value = response.error || uiMessage('screens.Companions.failed_to_load_identities');
    }
  } catch (err) {
    error.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.Companions.failed_to_load_identities');
  } finally {
    loading.value = false;
  }
}

async function createIdentity() {
  try {
    const response = await ApiService.createIdentity({
      ...newIdentity.value,
      settings: {
        node_name: newIdentity.value.settings.node_name || newIdentity.value.name,
        tcp_port: newIdentity.value.settings.tcp_port ?? 5000,
        bind_address: newIdentity.value.settings.bind_address || '0.0.0.0',
      },
    });

    if (response.success) {
      showCreateModal.value = false;
      resetForm();
      await fetchIdentities();
      showMessage(response.message || uiMessage('screens.Companions.companion_created_successfully'), 'success');
    } else {
      showMessage(uiMessage('screens.Companions.failed_to_create_companion_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.Companions.error_creating_companion_value1', { value1: err }), 'error');
  }
}

async function updateIdentity() {
  const payload: {
    name: string;
    new_name?: string;
    identity_key?: string;
    type?: 'room_server' | 'companion';
    settings?: Record<string, unknown>;
  } = {
    name: editOriginalName.value,
    identity_key: editingIdentity.value.identity_key,
    type: 'companion',
    settings: {
      node_name: editingIdentity.value.settings?.node_name,
      tcp_port: editingIdentity.value.settings?.tcp_port,
      bind_address: editingIdentity.value.settings?.bind_address,
    },
  };
  if (editingIdentity.value.name !== editOriginalName.value) {
    payload.new_name = editingIdentity.value.name;
  }
  try {
    const response = await ApiService.updateIdentity(payload);

    if (response.success) {
      showEditModal.value = false;
      editingIdentity.value = null;
      await fetchIdentities();
      showRestartModal.value = true;
    } else {
      showMessage(uiMessage('screens.Companions.failed_to_update_companion_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.Companions.error_updating_companion_value1', { value1: err }), 'error');
  }
}

function promptDeleteIdentity(name: string) {
  deleteTarget.value = name;
  showConfirmDelete.value = true;
}

async function confirmDeleteIdentity() {
  const name = deleteTarget.value;
  showConfirmDelete.value = false;

  try {
    const response = await ApiService.deleteIdentity(name, 'companion');

    if (response.success) {
      await fetchIdentities();
      showMessage(response.message || uiMessage('screens.Companions.companion_deleted_successfully'), 'success');
    } else {
      showMessage(uiMessage('screens.Companions.failed_to_delete_companion_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.Companions.error_deleting_companion_value1', { value1: err }), 'error');
  } finally {
    deleteTarget.value = '';
  }
}

function showMessage(message: ScreenMessage, variant: 'success' | 'error' | 'info') {
  messageDialogContent.value = { message, variant };
  showMessageDialog.value = true;
}

function openEditModal(identity: unknown) {
  editingIdentity.value = JSON.parse(JSON.stringify(identity));
  editOriginalName.value = editingIdentity.value.name;
  delete editingIdentity.value.new_name;
  if (!editingIdentity.value.settings) {
    editingIdentity.value.settings = { node_name: '', tcp_port: 5000, bind_address: '0.0.0.0' };
  }
  showKeyInEdit.value = false;
  showEditModal.value = true;
}

function resetForm() {
  newIdentity.value = {
    name: '',
    identity_key: '',
    type: 'companion',
    settings: {
      node_name: '',
      tcp_port: 5000,
      bind_address: '0.0.0.0',
    },
  };
  showKeyInCreate.value = false;
}

function closeModals() {
  showCreateModal.value = false;
  showEditModal.value = false;
  editingIdentity.value = null;
  showKeyInCreate.value = false;
  showKeyInEdit.value = false;
  resetForm();
}

function toggleKeyVisibility(identityName: string) {
  if (visibleKeys.value.has(identityName)) {
    visibleKeys.value.delete(identityName);
  } else {
    visibleKeys.value.add(identityName);
  }
}

const configuredCompanions = () => identities.value?.configured_companions ?? [];
const totalCompanions = () => identities.value?.total_configured_companions ?? 0;

const companionConfiguredCount = computed(() => identities.value?.configured_companions?.length ?? 0);
const companionRegisteredCount = computed(
  () => identities.value?.configured_companions?.filter((c: any) => c.registered).length ?? 0,
);
const companionsSynced = computed(
  () => companionRegisteredCount.value === companionConfiguredCount.value,
);

const DEFAULT_COMPANION_PORT = 5050;
const MIN_PORT = 1;
const MAX_PORT = 65535;

function nextSuggestedPort(): number {
  const companions = configuredCompanions();
  if (companions.length === 0) return DEFAULT_COMPANION_PORT;
  const ports = companions.map(
    (c: { settings?: { tcp_port?: number } }) => c.settings?.tcp_port ?? 5000,
  );
  const next = Math.max(...ports) + 1;
  return Math.min(MAX_PORT, Math.max(MIN_PORT, next));
}

function openCreateModal() {
  resetForm();
  newIdentity.value.settings.tcp_port = nextSuggestedPort();
  showCreateModal.value = true;
}

function openImportModal(companionName: string) {
  importModalCompanionName.value = companionName;
  showImportModal.value = true;
}

function closeImportModal() {
  showImportModal.value = false;
  importModalCompanionName.value = '';
}

function onImportDone(imported: number) {
  showMessage(uiMessage('screens.Companions.imported_value1_contact_value2', { count: imported }), 'success');
  closeImportModal();
}

function openCompanionQr(identity: any) {
  const publicKey = identity?.public_key;
  if (!isValidMeshCorePublicKey(publicKey)) {
    showMessage(uiMessage('screens.Companions.companion_public_key_is_missing_or_invalid_for'), 'error');
    return;
  }

  const contactName = identity?.settings?.node_name || identity?.name || t('screens.Companions.companion');
  qrModalTitle.value = uiMessage('screens.Companions.companion_qr_value1', { value1: contactName });
  qrModalSubtitle.value = uiMessage('screens.Companions.scan_in_meshcore_app_to_add_as_a');
  qrModalValue.value = buildMeshCoreAddContactUrl({
    name: contactName,
    publicKey,
    type: 1,
  });
  showQrModal.value = true;
}

function closeQrModal() {
  showQrModal.value = false;
}
</script>

<template>
  <div class="ui-page screen-mobile-page">
    <!-- Header -->
    <div
      class="relative overflow-hidden rounded-[20px] glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light ui-card-padding"
    >
      <div
        class="absolute inset-0 bg-gradient-to-br from-primary/20 via-secondary/10 to-accent-purple/20 opacity-50"
      ></div>
      <div
        class="absolute inset-0 bg-gradient-to-tl from-accent-green/10 via-transparent to-primary/10 animate-pulse"
      ></div>

      <div class="relative flex flex-wrap items-center justify-between">
        <div class="flex flex-wrap items-center gap-4">
          <div class="relative">
            <div class="absolute inset-0 bg-primary/opacity-medium blur-xl rounded-full"></div>
            <div class="relative bg-primary/opacity-medium p-4 rounded-[15px] border border-primary/opacity-medium">
              <svg
                class="w-8 h-8 text-primary"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </div>
          </div>
          <div>
            <h1 class="ui-page-title"> {{ t('screens.Companions.companions') }} </h1>
            <p class="ui-page-description"> {{ t('screens.Companions.manage_companion_identities_tcp_frame_server') }} </p>
          </div>
        </div>
        <button
          @click="openCreateModal"
          class="group relative px-6 py-3 bg-gradient-to-r from-primary/30 to-secondary/30 hover:from-primary/40 hover:to-secondary/40 text-content-primary rounded-[12px] border border-primary/opacity-heavy transition-all hover:scale-105 hover:shadow-lg hover:shadow-primary/opacity-medium"
        >
          <span class="flex items-center gap-2">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 4v16m8-8H4"
              ></path>
            </svg> {{ t('screens.Companions.add_companion') }} </span>
        </button>
      </div>
    </div>

    <!-- Stats -->
    <div v-if="identities && companionConfiguredCount > 0" class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <!-- Total Configured -->
      <div class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-5">
        <div class="flex flex-wrap items-center justify-between">
          <div>
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.Companions.total_configured') }} </div>
            <div class="text-3xl font-bold text-content-primary mb-1">
              {{ companionConfiguredCount }}
            </div>
          </div>
          <div class="bg-background-mute dark:bg-white/opacity-subtle p-3 rounded-[12px]">
            <svg class="w-6 h-6 text-content-secondary dark:text-content-primary/opacity-heavy" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Currently Registered -->
      <div class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-5">
        <div class="flex flex-wrap items-center justify-between">
          <div>
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.Companions.currently_registered') }} </div>
            <div class="text-3xl font-bold text-primary mb-1">
              {{ companionRegisteredCount }}
            </div>
          </div>
          <div class="bg-primary/opacity-medium p-3 rounded-[12px]">
            <svg class="w-6 h-6 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Status -->
      <div class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-5">
        <div class="flex flex-wrap items-center justify-between">
          <div>
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.Companions.status') }} </div>
            <div class="text-3xl font-bold" :class="companionsSynced ? 'text-accent-green' : 'text-accent-yellow'">
              {{ companionsSynced ? t('screens.Companions.synced') : t('screens.Companions.out_of_sync') }}
            </div>
          </div>
          <div :class="['p-3 rounded-[12px]', companionsSynced ? 'bg-accent-green/opacity-medium' : 'bg-accent-yellow/20']">
            <svg v-if="companionsSynced" class="w-6 h-6 text-accent-green" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <svg v-else class="w-6 h-6 text-accent-yellow" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Content -->
    <div
      class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] ui-card-padding"
    >
      <div v-if="loading" class="flex flex-wrap items-center justify-center py-12">
        <div class="text-center">
          <Spinner class="mx-auto mb-4" />
          <div class="text-content-secondary dark:text-content-primary/opacity-heavy"> {{ t('screens.Companions.loading_companions') }} </div>
        </div>
      </div>

      <div v-else-if="error" class="flex flex-wrap items-center justify-center py-12">
        <div class="text-center">
          <div class="text-accent-red mb-2">{{ t('screens.Companions.failed_to_load_companions') }}</div>
          <div class="text-content-secondary dark:text-content-muted text-sm mb-4">{{ error }}</div>
          <button
            @click="fetchIdentities"
            class="btn-primary"
          > {{ t('screens.Companions.retry') }} </button>
        </div>
      </div>

      <!-- Companions List -->
      <div v-else-if="identities && configuredCompanions().length > 0" class="space-y-4">
        <div
          v-for="identity in configuredCompanions()"
          :key="identity.name"
          class="glass-card backdrop-blur-xl rounded-[15px] border border-stroke-subtle dark:border-white/opacity-light ui-card-padding"
        >
          <div class="flex flex-wrap items-start justify-between">
            <div class="flex-1">
              <div class="flex flex-wrap items-center gap-3 mb-4">
                <div class="relative">
                  <div
                    v-if="identity.registered"
                    class="absolute inset-0 bg-accent-green/opacity-heavy rounded-full animate-ping"
                  ></div>
                  <div
                    :class="[
                      'relative w-3 h-3 rounded-full',
                      identity.registered ? 'bg-accent-green' : 'bg-accent-red',
                    ]"
                  ></div>
                </div>
                <h3 class="text-xl font-bold text-content-primary">
                  {{ identity.name }}
                </h3>
                <span
                  :class="[
                    'px-3 py-1 text-xs font-semibold rounded-full',
                    identity.registered
                      ? 'bg-accent-green/opacity-medium text-accent-green border border-accent-green/opacity-medium'
                      : 'bg-accent-red/opacity-medium text-accent-red border border-accent-red/opacity-medium',
                  ]"
                >
                  {{ identity.registered ? t('screens.Companions.active') : t('screens.Companions.inactive') }}
                </span>
                <span
                  v-if="identity.hash"
                  class="text-content-muted text-sm"
                  >{{ identity.hash }}</span
                >
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm mb-3">
                <div>
                  <span class="text-content-muted">{{ t('screens.Companions.node_name') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">{{
                    identity.settings?.node_name || identity.name
                  }}</span>
                </div>
                <div>
                  <span class="text-content-muted">{{ t('screens.Companions.tcp_port') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">{{
                    identity.settings?.tcp_port ?? 5000
                  }}</span>
                </div>
                <div>
                  <span class="text-content-muted">{{ t('screens.Companions.bind_address') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">{{
                    identity.settings?.bind_address || '0.0.0.0'
                  }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-content-muted">{{ t('screens.Companions.identity_key') }}</span>
                  <span
                    v-if="visibleKeys.has(identity.name)"
                    class="text-content-primary/opacity-heavy font-mono ml-2 text-xs"
                  >
                    {{ identity.identity_key }}
                  </span>
                  <span v-else class="text-content-muted ml-2 text-xs"
                    >••••••••••••••••</span
                  >
                  <button
                    @click="toggleKeyVisibility(identity.name)"
                    class="text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
                  >
                    {{ visibleKeys.has(identity.name) ? t('screens.Companions.hide') : t('screens.Companions.show') }}
                  </button>
                </div>
              </div>

              <div class="text-xs text-content-muted">
                <span class="text-content-muted">{{ t('screens.Companions.public_key') }}</span>
                <span
                  v-if="identity.public_key"
                  class="ml-2 font-mono text-content-primary/opacity-heavy break-all"
                  >{{ identity.public_key }}</span
                >
                <span v-else class="ml-2 text-content-muted">—</span>
                <button
                  class="ml-2 inline-flex items-center gap-1.5 rounded-[8px] border border-stroke-subtle dark:border-stroke/opacity-medium px-2 py-1 text-[11px] text-content-secondary hover:text-content-primary hover:border-primary/opacity-heavy transition-colors disabled:cursor-not-allowed disabled:opacity-50 ui-action-compact"
                  :disabled="!isValidMeshCorePublicKey(identity.public_key)"
                  @click="openCompanionQr(identity)"
                  :title="t('screens.Companions.show_meshcore_add_contact_qr')"
                >
                  <QrCode class="h-3.5 w-3.5" />
                  <span>{{ t('screens.Companions.qr') }}</span>
                </button>
              </div>
            </div>

            <div class="ml-4 flex flex-wrap gap-2">
              <button
                @click="openImportModal(identity.name)"
                class="btn-primary-xs ui-action-compact"
              > {{ t('screens.Companions.import_contacts') }} </button>
              <button
                @click="openEditModal(identity)"
                class="btn-primary-xs ui-action-compact"
              > {{ t('screens.Companions.edit') }} </button>
              <button
                @click="promptDeleteIdentity(identity.name)"
                class="btn-danger-xs ui-action-compact"
              > {{ t('screens.Companions.delete') }} </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Empty State -->
      <div v-else class="text-center py-12 text-content-secondary dark:text-content-muted">
        <svg
          class="w-16 h-16 mx-auto mb-4 text-content-muted/opacity-heavy"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
          />
        </svg>
        <p class="text-lg mb-2">{{ t('screens.Companions.no_companions_configured') }}</p>
        <p class="text-sm mb-4"> {{ t('screens.Companions.add_a_companion_to_run_a_tcp_frame') }} </p>
        <button
          @click="openCreateModal"
          class="btn-primary"
        > {{ t('screens.Companions.add_companion_2') }} </button>
      </div>
    </div>

    <!-- Create Modal -->
    <Teleport to="body">
    <div
      v-if="showCreateModal"
      class="modal-backdrop ui-dialog-backdrop"
      @click.self="showCreateModal = false"
    >
      <div
        class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] max-w-2xl w-full overflow-y-auto ui-dialog ui-dialog-padding ui-dialog-scroll"
      >
        <h2 class="text-content-primary mb-4 ui-dialog-title"> {{ t('screens.Companions.add_companion') }} </h2>

        <div class="space-y-4">
          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
              >{{ t('screens.Companions.name') }}</label
            >
            <input
              v-model="newIdentity.name"
              type="text"
              :placeholder="t('screens.Companions.e_g_testcompanion')"
              class="modal-input"
            />
          </div>

          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"> {{ t('screens.Companions.identity_key_optional') }} <button
                @click="showKeyInCreate = !showKeyInCreate"
                type="button"
                class="ml-2 text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
              >
                {{ showKeyInCreate ? t('screens.Companions.hide') : t('screens.Companions.show_edit') }}
              </button>
            </label>
            <div v-if="showKeyInCreate">
              <input
                v-model="newIdentity.identity_key"
                type="text"
                :placeholder="t('screens.Companions.leave_empty_to_auto_generate_32_bytes_hex')"
                class="modal-input font-mono text-sm"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1"> {{ t('screens.Companions.32_or_64_bytes_hex_leave_empty_to') }} </p>
            </div>
            <div v-else class="text-content-secondary dark:text-content-muted text-sm"> {{ t('screens.Companions.will_be_auto_generated_if_not_provided') }} </div>
          </div>

          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
              >{{ t('screens.Companions.node_name_2') }}</label
            >
            <input
              v-model="newIdentity.settings.node_name"
              type="text"
              :placeholder="t('screens.Companions.display_name_defaults_to_name')"
              class="modal-input"
            />
          </div>

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
                >{{ t('screens.Companions.tcp_port_2') }}</label
              >
              <input
                v-model.number="newIdentity.settings.tcp_port"
                type="number"
                min="1"
                max="65535"
                class="modal-input"
              />
            </div>
            <div>
              <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
                >{{ t('screens.Companions.bind_address_2') }}</label
              >
              <input
                v-model="newIdentity.settings.bind_address"
                type="text"
                placeholder="0.0.0.0"
                class="modal-input"
              />
            </div>
          </div>
        </div>

        <div class="flex flex-wrap justify-end gap-3 mt-6 ui-dialog-actions">
          <button
            @click="closeModals"
            class="px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg transition-colors"
          > {{ t('screens.Companions.cancel') }} </button>
          <button
            @click="createIdentity"
            class="btn-primary"
          > {{ t('screens.Companions.create') }} </button>
        </div>
      </div>
    </div>
    </Teleport>

    <!-- Edit Modal -->
    <Teleport to="body">
    <div
      v-if="showEditModal && editingIdentity"
      class="modal-backdrop ui-dialog-backdrop"
      @click.self="closeModals"
    >
      <div
        class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] max-w-2xl w-full overflow-y-auto ui-dialog ui-dialog-padding ui-dialog-scroll"
      >
        <h2 class="text-content-primary mb-4 ui-dialog-title"> {{ t('screens.Companions.edit_companion') }} </h2>

        <div class="space-y-4">
          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
              >{{ t('screens.Companions.name') }}</label
            >
            <input
              v-model="editingIdentity.name"
              type="text"
              class="modal-input"
            />
          </div>

          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"> {{ t('screens.Companions.identity_key_optional') }} <button
                @click="showKeyInEdit = !showKeyInEdit"
                type="button"
                class="ml-2 text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
              >
                {{ showKeyInEdit ? t('screens.Companions.hide') : t('screens.Companions.show_edit') }}
              </button>
            </label>
            <div v-if="showKeyInEdit">
              <input
                v-model="editingIdentity.identity_key"
                type="text"
                :placeholder="t('screens.Companions.leave_empty_to_keep_current_key')"
                class="modal-input font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
              >{{ t('screens.Companions.node_name_2') }}</label
            >
            <input
              v-model="editingIdentity.settings.node_name"
              type="text"
              class="modal-input"
            />
          </div>

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
                >{{ t('screens.Companions.tcp_port_2') }}</label
              >
              <input
                v-model.number="editingIdentity.settings.tcp_port"
                type="number"
                min="1"
                max="65535"
                class="modal-input"
              />
            </div>
            <div>
              <label class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
                >{{ t('screens.Companions.bind_address_2') }}</label
              >
              <input
                v-model="editingIdentity.settings.bind_address"
                type="text"
                class="modal-input"
              />
            </div>
          </div>
        </div>

        <div class="flex flex-wrap justify-end gap-3 mt-6 ui-dialog-actions">
          <button
            @click="closeModals"
            class="px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg transition-colors"
          > {{ t('screens.Companions.cancel') }} </button>
          <button
            @click="updateIdentity"
            class="btn-primary"
          > {{ t('screens.Companions.update') }} </button>
        </div>
      </div>
    </div>
    </Teleport>
  </div>

  <ImportRepeaterContactsModal class="screen-mobile-page"
    :is-open="showImportModal"
    :companion-name="importModalCompanionName"
    @close="closeImportModal"
    @imported="onImportDone"
  />

  <ConfirmDialog class="screen-mobile-page"
    :show="showConfirmDelete"
    :title="t('screens.Companions.delete_companion')"
    :message="t('screens.Companions.are_you_sure_you_want_to_delete_value1', { value1: deleteTarget })"
    :confirm-text="t('screens.Companions.delete')"
    :cancel-text="t('screens.Companions.cancel')"
    variant="danger"
    @close="showConfirmDelete = false"
    @confirm="confirmDeleteIdentity"
  />

  <MessageDialog class="screen-mobile-page"
    :show="showMessageDialog"
    :message="resolveUiMessage(t, messageDialogContent.message)"
    :variant="messageDialogContent.variant"
    @close="showMessageDialog = false"
  />

  <RestartModal class="screen-mobile-page"
    v-model="showRestartModal"
    :message="t('screens.Companions.companion_settings_have_been_saved_a_service_restart')"
  />

  <MeshCoreQrModal class="screen-mobile-page"
    :is-open="showQrModal"
    :title="qrModalTitle"
    :subtitle="qrModalSubtitle"
    :value="qrModalValue"
    @close="closeQrModal"
  />

</template>

<style scoped>
.screen-mobile-page { min-width: 0; max-width: 100%; }
.screen-mobile-dialog { overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 639px) {
  .screen-mobile-page :is(button, select, input:not([type='checkbox']):not([type='radio']), textarea),
  .screen-mobile-dialog :is(button, select, input:not([type='checkbox']):not([type='radio'])) { min-height: 44px; }
  .screen-mobile-page :is(input, select, textarea) { min-width: 0; max-width: 100%; }
  .screen-mobile-page .overflow-x-auto { max-height: 68dvh; overflow: auto; overscroll-behavior: contain; }
  .screen-mobile-page label:has(input[type='checkbox']) { min-height: 44px; }
  .screen-mobile-dialog { max-width: 100%; }
}
</style>
