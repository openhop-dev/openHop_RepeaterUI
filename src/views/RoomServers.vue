<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError, resolveUiMessage, type ScreenMessage } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { ref, onMounted, watch, computed } from 'vue';
import ApiService from '@/utils/api';
import { getPreference, setPreference } from '@/utils/preferences';
import { useSystemStore } from '@/stores/system';
import ConfirmDialog from '@/components/modals/ConfirmDialog.vue';
import MessageDialog from '@/components/modals/MessageDialog.vue';
import RestartModal from '@/components/modals/RestartModal.vue';
import LocationPicker from '@/components/modals/LocationPicker.vue';
import MeshCoreQrModal from '@/components/modals/MeshCoreQrModal.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { buildMeshCoreAddContactUrl, isValidMeshCorePublicKey } from '@/utils/meshcoreQr';
import { QrCode } from '@lucide/vue';

defineOptions({ name: 'RoomServersView' });

const systemStore = useSystemStore();
const repeaterLat = computed(() => systemStore.stats?.config?.repeater?.latitude ?? 0);
const repeaterLng = computed(() => systemStore.stats?.config?.repeater?.longitude ?? 0);

const showLocationPickerCreate = ref(false);
const showLocationPickerEdit = ref(false);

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

// Dialog states
// Derived counts scoped to room servers only (total_registered includes companions)
const roomServerRegisteredCount = computed(
  () => identities.value?.configured?.filter((i: any) => i.registered).length ?? 0,
);
const roomServerConfiguredCount = computed(
  () => identities.value?.configured?.length ?? 0,
);
const roomServersSynced = computed(
  () => roomServerRegisteredCount.value === roomServerConfiguredCount.value,
);

const showConfirmDelete = ref(false);
const deleteTarget = ref<string>('');
const showMessageDialog = ref(false);
const messageDialogContent = ref({
  message: '' as ScreenMessage,
  variant: 'success' as 'success' | 'error' | 'info',
});
const showQrModal = ref(false);
const qrModalTitle = useUiMessageRef(t, '');
const qrModalSubtitle = useUiMessageRef(t, '');
const qrModalValue = ref('');

// Room Messages Dialog states
const showMessagesDialog = ref(false);
const selectedRoom = ref<string>('');
const selectedRoomHash = ref<string>('');
const roomMessages = ref<any[]>([]);
const loadingMessages = ref(false);
const messagesError = useUiMessageRef(t, null);
const newMessage = ref('');
const messagesLimit = ref(getPreference('roomServers_messagesLimit', 50));
const messagesOffset = ref(0); // Don't persist - pagination state is temporary
const hasMoreMessages = ref(true);

// Watch for changes and persist to localStorage
watch(messagesLimit, (value) => setPreference('roomServers_messagesLimit', value));
const aclClients = ref<any[]>([]);
const showSessionsDialog = ref(false);

// Form data
const newIdentity = ref({
  name: '',
  identity_key: '',
  type: 'room_server' as const,
  settings: {
    node_name: '',
    latitude: 0,
    longitude: 0,
    flood_advert_interval_hours: 0,
    direct_advert_interval_hours: 0,
    admin_password: '',
    guest_password: '',
    allow_read_only: true,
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
      error.value = response.error || uiMessage('screens.RoomServers.failed_to_load_identities');
    }
  } catch (err) {
    error.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.RoomServers.failed_to_load_identities');
  } finally {
    loading.value = false;
  }
}

function roundCoords(settings: { latitude: number; longitude: number }) {
  settings.latitude = Math.round(settings.latitude * 1e6) / 1e6;
  settings.longitude = Math.round(settings.longitude * 1e6) / 1e6;
}

async function createIdentity() {
  roundCoords(newIdentity.value.settings);
  try {
    const response = await ApiService.createIdentity(newIdentity.value);

    if (response.success) {
      showCreateModal.value = false;
      await fetchIdentities();
      showRestartModal.value = true;
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_create_identity_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_creating_identity_value1', { value1: err }), 'error');
  }
}

async function updateIdentity() {
  const payload = { ...editingIdentity.value, settings: { ...editingIdentity.value.settings } };
  roundCoords(payload.settings);
  if (payload.name !== editOriginalName.value) {
    payload.new_name = payload.name;
    payload.name = editOriginalName.value;
  } else {
    delete payload.new_name;
  }
  try {
    const response = await ApiService.updateIdentity(payload);

    if (response.success) {
      showEditModal.value = false;
      editingIdentity.value = null;
      await fetchIdentities();
      showRestartModal.value = true;
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_update_identity_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_updating_identity_value1', { value1: err }), 'error');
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
    const response = await ApiService.deleteIdentity(name);

    if (response.success) {
      await fetchIdentities();
      showRestartModal.value = true;
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_delete_identity_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_deleting_identity_value1', { value1: err }), 'error');
  } finally {
    deleteTarget.value = '';
  }
}

function showMessage(message: ScreenMessage, variant: 'success' | 'error' | 'info') {
  messageDialogContent.value = { message, variant };
  showMessageDialog.value = true;
}

async function sendRoomServerAdvert(name: string) {
  try {
    const response = await ApiService.sendRoomServerAdvert(name);

    if (response.success) {
      showMessage(response.message || uiMessage('screens.RoomServers.advert_sent_for_value1', { value1: name }), 'success');
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_send_advert_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_sending_advert_value1', { value1: err }), 'error');
  }
}

function openEditModal(identity: unknown) {
  editingIdentity.value = JSON.parse(JSON.stringify(identity));
  editOriginalName.value = editingIdentity.value.name;
  delete editingIdentity.value.new_name;
  if (!editingIdentity.value.settings) {
    editingIdentity.value.settings = {};
  }
  if (!editingIdentity.value.settings.admin_password) editingIdentity.value.settings.admin_password = '';
  if (!editingIdentity.value.settings.guest_password) editingIdentity.value.settings.guest_password = '';
  if (editingIdentity.value.settings.allow_read_only == null)
    editingIdentity.value.settings.allow_read_only = true;
  if (editingIdentity.value.settings.latitude == null) editingIdentity.value.settings.latitude = 0;
  if (editingIdentity.value.settings.longitude == null) editingIdentity.value.settings.longitude = 0;
  if (editingIdentity.value.settings.flood_advert_interval_hours == null) {
    editingIdentity.value.settings.flood_advert_interval_hours = 0;
  }
  if (editingIdentity.value.settings.direct_advert_interval_hours == null) {
    editingIdentity.value.settings.direct_advert_interval_hours = 0;
  }
  showKeyInEdit.value = false;
  showEditModal.value = true;
}

function resetForm() {
  newIdentity.value = {
    name: '',
    identity_key: '',
    type: 'room_server',
    settings: {
      node_name: '',
      latitude: repeaterLat.value,
      longitude: repeaterLng.value,
      flood_advert_interval_hours: 0,
      direct_advert_interval_hours: 0,
      admin_password: '',
      guest_password: '',
      allow_read_only: true,
    },
  };
  roundCoords(newIdentity.value.settings);
  showKeyInCreate.value = false;
}

function openCreateModal() {
  resetForm();
  showCreateModal.value = true;
}

function handleLocationPickerSelect(location: { latitude: number; longitude: number }) {
  newIdentity.value.settings.latitude = location.latitude;
  newIdentity.value.settings.longitude = location.longitude;
}

function handleLocationPickerSelectEdit(location: { latitude: number; longitude: number }) {
  if (editingIdentity.value) {
    editingIdentity.value.settings.latitude = location.latitude;
    editingIdentity.value.settings.longitude = location.longitude;
  }
}

function closeModals() {
  showCreateModal.value = false;
  showEditModal.value = false;
  editingIdentity.value = null;
  showKeyInCreate.value = false;
  showKeyInEdit.value = false;
}

function toggleKeyVisibility(identityName: string) {
  if (visibleKeys.value.has(identityName)) {
    visibleKeys.value.delete(identityName);
  } else {
    visibleKeys.value.add(identityName);
  }
}

function isReadOnlyAllowed(settings: Record<string, unknown> | undefined): boolean {
  return settings?.allow_read_only !== false;
}

// Room Messages functions
async function openMessagesDialog(roomName: string) {
  selectedRoom.value = roomName;
  showMessagesDialog.value = true;
  messagesOffset.value = 0;
  hasMoreMessages.value = true;

  // Find room hash from identities
  const identity = identities.value?.configured.find((i: any) => i.name === roomName);
  selectedRoomHash.value = identity?.hash || '';

  // Fetch ACL clients for this room
  await fetchACLClients();

  await fetchRoomMessages(true);
}

async function fetchACLClients() {
  try {
    const response = await ApiService.getACLClients({
      identity_hash: selectedRoomHash.value,
      identity_name: selectedRoom.value,
    });

    if (response.success && response.data) {
      aclClients.value = (response.data as any).clients || [];
    }
  } catch (err) {
    console.error('Failed to fetch ACL clients:', err);
  }
}

async function fetchRoomMessages(reset = false) {
  if (reset) {
    messagesOffset.value = 0;
    roomMessages.value = [];
  }

  loadingMessages.value = true;
  messagesError.value = null;

  try {
    const response = await ApiService.getRoomMessages({
      room_name: selectedRoom.value,
      limit: messagesLimit.value,
      offset: messagesOffset.value,
    });

    if (response.success && response.data) {
      const newMessages = (response.data as any).messages || [];
      if (reset) {
        roomMessages.value = newMessages;
      } else {
        roomMessages.value = [...roomMessages.value, ...newMessages];
      }
      hasMoreMessages.value = newMessages.length === messagesLimit.value;
    } else {
      messagesError.value = response.error || uiMessage('screens.RoomServers.failed_to_load_messages');
    }
  } catch (err) {
    messagesError.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.RoomServers.failed_to_load_messages');
  } finally {
    loadingMessages.value = false;
  }
}

async function loadMoreMessages() {
  messagesOffset.value += messagesLimit.value;
  await fetchRoomMessages(false);
}

async function sendMessage() {
  if (!newMessage.value.trim()) return;

  try {
    const response = await ApiService.postRoomMessage({
      room_name: selectedRoom.value,
      message: newMessage.value,
      author_pubkey: 'server',
    });

    if (response.success) {
      newMessage.value = '';
      await fetchRoomMessages(true);
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_send_message_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_sending_message_value1', { value1: err }), 'error');
  }
}

async function deleteMessage(messageId: number) {
  if (!confirm(t('screens.RoomServers.are_you_sure_you_want_to_delete_this'))) return;

  try {
    const response = await ApiService.deleteRoomMessage({
      room_name: selectedRoom.value,
      message_id: messageId,
    });

    if (response.success) {
      await fetchRoomMessages(true);
      showMessage(uiMessage('screens.RoomServers.message_deleted_successfully'), 'success');
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_delete_message_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_deleting_message_value1', { value1: err }), 'error');
  }
}

async function clearAllMessages() {
  if (
    !confirm(
      t('screens.RoomServers.are_you_sure_you_want_to_clear_all', { value1: selectedRoom.value }),
    )
  )
    return;

  try {
    const response = await ApiService.clearRoomMessages(selectedRoom.value);

    if (response.success) {
      await fetchRoomMessages(true);
      showMessage(uiMessage('screens.RoomServers.all_messages_cleared_successfully'), 'success');
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_clear_messages_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_clearing_messages_value1', { value1: err }), 'error');
  }
}

function closeMessagesDialog() {
  showMessagesDialog.value = false;
  selectedRoom.value = '';
  selectedRoomHash.value = '';
  roomMessages.value = [];
  newMessage.value = '';
  messagesError.value = null;
  aclClients.value = [];
}

function formatMessageTime(timestamp: number): string {
  if (!timestamp) return t('screens.RoomServers.unknown');
  const date = new Date(timestamp * 1000);
  return date.toLocaleString(locale.value);
}

function getClientSession(authorPubkey: string) {
  if (!authorPubkey || !aclClients.value) return null;
  const session = aclClients.value.find(
    (client: any) =>
      client.public_key_full === authorPubkey || authorPubkey.startsWith(client.public_key),
  );
  return session;
}

function openRoomServerQr(identity: any) {
  const publicKey = identity?.public_key;
  if (!isValidMeshCorePublicKey(publicKey)) {
    showMessage(uiMessage('screens.RoomServers.room_server_public_key_is_missing_or_invalid'), 'error');
    return;
  }

  const contactName = identity?.settings?.node_name || identity?.name || t('screens.RoomServers.room_server');
  qrModalTitle.value = uiMessage('screens.RoomServers.room_server_qr_value1', { value1: contactName });
  qrModalSubtitle.value = uiMessage('screens.RoomServers.scan_in_meshcore_app_to_add_as_a');
  qrModalValue.value = buildMeshCoreAddContactUrl({
    name: contactName,
    publicKey,
    type: 3,
  });
  showQrModal.value = true;
}

function closeQrModal() {
  showQrModal.value = false;
}

async function removeClient(publicKey: string, identityHash?: string) {
  if (!confirm(t('screens.RoomServers.are_you_sure_you_want_to_remove_this'))) {
    return;
  }

  try {
    const response = await ApiService.removeACLClient({
      public_key: publicKey,
      identity_name: selectedRoom.value || undefined,
      identity_hash: identityHash,
    });

    if (response.success) {
      // Refresh ACL clients list
      await fetchACLClients();
      showMessage(uiMessage('screens.RoomServers.client_removed_successfully'), 'success');
    } else {
      showMessage(uiMessage('screens.RoomServers.failed_to_remove_client_value1', { value1: response.error }), 'error');
    }
  } catch (err) {
    showMessage(uiMessage('screens.RoomServers.error_removing_client_value1', { value1: err }), 'error');
  }
}
</script>

<template>
  <div class="ui-page screen-mobile-page">
    <!-- Header with Gradient -->
    <div
      class="relative overflow-hidden rounded-[20px] glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light ui-card-padding"
    >
      <!-- Animated Gradient Background -->
      <div
        class="absolute inset-0 bg-gradient-to-br from-primary/20 via-secondary/10 to-accent-purple/20 opacity-50"
      ></div>
      <div
        class="absolute inset-0 bg-gradient-to-tl from-accent-green/10 via-transparent to-primary/10 animate-pulse"
      ></div>

      <div class="relative flex flex-wrap items-center justify-between">
        <div class="flex flex-wrap items-center gap-4">
          <!-- Icon with glow effect -->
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
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                ></path>
              </svg>
            </div>
          </div>

          <div>
            <h1 class="ui-page-title"> {{ t('screens.RoomServers.room_servers') }} </h1>
            <p class="ui-page-description"> {{ t('screens.RoomServers.manage_room_server_identities_and_messages') }} </p>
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
            </svg> {{ t('screens.RoomServers.add_room_server') }} </span>
        </button>
      </div>
    </div>

    <!-- Enhanced Stats Cards -->
    <div
      v-if="identities && identities.total_configured > 0"
      class="grid grid-cols-1 md:grid-cols-3 gap-4"
    >
      <!-- Total Configured -->
      <div class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-5">
        <div class="flex flex-wrap items-center justify-between">
          <div>
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.RoomServers.total_configured') }} </div>
            <div class="text-3xl font-bold text-content-primary mb-1">
              {{ roomServerConfiguredCount }}
            </div>
          </div>
          <div class="bg-background-mute dark:bg-white/opacity-subtle p-3 rounded-[12px]">
            <svg class="w-6 h-6 text-content-secondary dark:text-content-primary/opacity-heavy" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Currently Registered -->
      <div class="glass-card backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-5">
        <div class="flex flex-wrap items-center justify-between">
          <div>
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.RoomServers.currently_registered') }} </div>
            <div class="text-3xl font-bold text-primary mb-1">
              {{ roomServerRegisteredCount }}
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
            <div class="text-content-secondary dark:text-content-muted text-xs font-medium mb-2 uppercase tracking-wide"> {{ t('screens.RoomServers.status') }} </div>
            <div class="text-3xl font-bold" :class="roomServersSynced ? 'text-accent-green' : 'text-accent-yellow'">
              {{ roomServersSynced ? t('screens.RoomServers.synced') : t('screens.RoomServers.out_of_sync') }}
            </div>
          </div>
          <div :class="['p-3 rounded-[12px]', roomServersSynced ? 'bg-accent-green/opacity-medium' : 'bg-accent-yellow/20']">
            <svg v-if="roomServersSynced" class="w-6 h-6 text-accent-green" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
      <!-- Loading State -->
      <div v-if="loading" class="flex flex-wrap items-center justify-center py-12">
        <div class="text-center">
          <Spinner class="mx-auto mb-4" />
          <div class="text-content-secondary dark:text-content-primary/opacity-heavy"> {{ t('screens.RoomServers.loading_room_servers') }} </div>
        </div>
      </div>

      <!-- Error State -->
      <div v-else-if="error" class="flex flex-wrap items-center justify-center py-12">
        <div class="text-center">
          <div class="text-accent-red mb-2">{{ t('screens.RoomServers.failed_to_load_room_servers') }}</div>
          <div class="text-content-secondary dark:text-content-muted text-sm mb-4">{{ error }}</div>
          <button
            @click="fetchIdentities"
            class="btn-primary"
          > {{ t('screens.RoomServers.retry') }} </button>
        </div>
      </div>

      <!-- Room Servers List -->
      <div v-else-if="identities && identities.configured.length > 0" class="space-y-4">
        <div
          v-for="identity in identities.configured"
          :key="identity.name"
          class="glass-card backdrop-blur-xl rounded-[15px] border border-stroke-subtle dark:border-white/opacity-light ui-card-padding"
        >
          <div class="flex flex-wrap items-start justify-between">
            <div class="flex-1">
              <div class="flex flex-wrap items-center gap-3 mb-4">
                <!-- Status indicator with pulse -->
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

                <h3
                  class="text-xl font-bold text-content-primary"
                >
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
                  {{ identity.registered ? t('screens.RoomServers.active') : t('screens.RoomServers.inactive') }}
                </span>
                <span
                  v-if="identity.hash"
                  class="text-content-muted text-sm"
                  >{{ identity.hash }}</span
                >
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm mb-3">
                <div>
                  <span class="text-content-muted">{{ t('screens.RoomServers.node_name') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">{{
                    identity.settings?.node_name || t('screens.RoomServers.not_set')
                  }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-content-muted">{{ t('screens.RoomServers.identity_key') }}</span>
                  <span
                    v-if="visibleKeys.has(identity.name)"
                    class="text-content-primary/opacity-heavy font-mono ml-2 text-xs"
                  >
                    {{ identity.identity_key }}
                  </span>
                  <span v-else class="text-content-muted ml-2 text-xs">
                    ••••••••••••••••
                  </span>
                  <button
                    @click="toggleKeyVisibility(identity.name)"
                    class="text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
                  >
                    {{ visibleKeys.has(identity.name) ? t('screens.RoomServers.hide') : t('screens.RoomServers.show') }}
                  </button>
                </div>
                <div>
                  <span class="text-content-muted">{{ t('screens.RoomServers.location_label') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">
                    {{ identity.settings?.latitude || 0 }}, {{ identity.settings?.longitude || 0 }}
                  </span>
                </div>
                <div>
                  <span class="text-content-muted">{{ t('screens.RoomServers.advert_intervals') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2"> {{ t('screens.RoomServers.flood_value1_h_direct_value2_h', { value1: identity.settings?.flood_advert_interval_hours ?? 0, value2: identity.settings?.direct_advert_interval_hours ?? 0 }) }} </span>
                </div>
                <div v-if="identity.settings?.admin_password || identity.settings?.guest_password">
                  <span class="text-content-muted">{{ t('screens.RoomServers.password_roles') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">
                    <span v-if="identity.settings?.admin_password" class="text-accent-green"
                      >{{ t('screens.RoomServers.admin') }}</span
                    >
                    <span
                      v-if="identity.settings?.admin_password && identity.settings?.guest_password"
                      class="text-content-muted"
                    >
                      /
                    </span>
                    <span v-if="identity.settings?.guest_password" class="text-primary">{{ t('screens.RoomServers.guest_read_write') }}</span>
                  </span>
                </div>
                <div>
                  <span class="text-content-muted">{{ t('screens.RoomServers.blank_password_login') }}</span>
                  <span class="text-content-primary/opacity-heavy ml-2">
                    <span
                      :class="isReadOnlyAllowed(identity.settings) ? 'text-accent-amber' : 'text-content-muted'"
                    >
                      {{
                        isReadOnlyAllowed(identity.settings)
                          ? t('screens.RoomServers.allowed_as_read_only_guest')
                          : t('screens.RoomServers.disabled')
                      }}
                    </span>
                  </span>
                </div>
              </div>

              <div class="text-xs text-content-muted">
                <span class="text-content-muted">{{ t('screens.RoomServers.public_key') }}</span>
                <span
                  v-if="identity.public_key"
                  class="ml-2 font-mono text-content-primary/opacity-heavy break-all"
                  >{{ identity.public_key }}</span
                >
                <span v-else class="ml-2 text-content-muted">—</span>
                <button
                  class="ml-2 inline-flex items-center gap-1.5 rounded-[8px] border border-stroke-subtle dark:border-stroke/opacity-medium px-2 py-1 text-[11px] text-content-secondary hover:text-content-primary hover:border-primary/opacity-heavy transition-colors disabled:cursor-not-allowed disabled:opacity-50 ui-action-compact"
                  :disabled="!isValidMeshCorePublicKey(identity.public_key)"
                  @click="openRoomServerQr(identity)"
                  :title="t('screens.RoomServers.show_meshcore_add_contact_qr')"
                >
                  <QrCode class="h-3.5 w-3.5" />
                  <span>{{ t('screens.RoomServers.qr') }}</span>
                </button>
              </div>

              <div
                v-if="identity.address"
                class="text-xs text-content-muted font-mono"
              > {{ t('screens.RoomServers.address_value1', { value1: identity.address }) }}
              </div>
            </div>

            <div class="ml-4 flex flex-wrap gap-2">
              <button
                @click="openMessagesDialog(identity.name)"
                :disabled="!identity.registered"
                :class="[
                  'group px-4 py-2 rounded-[10px] text-xs font-medium transition-all duration-200 flex items-center gap-2',
                  identity.registered
                    ? 'bg-accent-amber/opacity-medium hover:bg-accent-amber/opacity-medium text-accent-amber border border-accent-amber/opacity-medium hover:scale-105 hover:shadow-lg hover:shadow-secondary/opacity-medium'
                    : 'bg-background-mute dark:bg-white/opacity-subtle text-content-muted/opacity-heavy cursor-not-allowed border border-stroke-subtle dark:border-stroke/opacity-light',
                ]"
                :title="
                  identity.registered
                    ? t('screens.RoomServers.manage_messages_for_this_room')
                    : t('screens.RoomServers.room_server_must_be_active_to_manage_messages')
                "
              >
                <svg
                  class="w-4 h-4 group-hover:rotate-12 transition-transform"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg> {{ t('screens.RoomServers.messages') }} </button>
              <button
                @click="sendRoomServerAdvert(identity.name)"
                :disabled="!identity.registered"
                :class="[
                  'group px-4 py-2 rounded-[10px] text-xs font-medium transition-all duration-200 flex items-center gap-2',
                  identity.registered
                    ? 'bg-accent-green/opacity-medium hover:bg-accent-green/opacity-medium text-accent-green border border-accent-green/opacity-medium hover:scale-105 hover:shadow-lg hover:shadow-accent-green/opacity-medium'
                    : 'bg-background-mute dark:bg-white/opacity-subtle text-content-muted/opacity-heavy cursor-not-allowed border border-stroke-subtle dark:border-stroke/opacity-light',
                ]"
                :title="
                  identity.registered
                    ? t('screens.RoomServers.send_advert_for_this_room_server')
                    : t('screens.RoomServers.room_server_must_be_active_to_send_advert')
                "
              >
                <svg
                  class="w-4 h-4 group-hover:scale-110 transition-transform"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg> {{ t('screens.RoomServers.send_advert') }} </button>
              <button
                @click="openEditModal(identity)"
                class="btn-primary-xs ui-action-compact"
              > {{ t('screens.RoomServers.edit') }} </button>
              <button
                @click="promptDeleteIdentity(identity.name)"
                class="btn-danger-xs ui-action-compact"
              > {{ t('screens.RoomServers.delete') }} </button>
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
            d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
          />
        </svg>
        <p class="text-lg mb-2">{{ t('screens.RoomServers.no_room_servers_configured') }}</p>
        <p class="text-sm mb-4">{{ t('screens.RoomServers.add_your_first_room_server_to_get_started') }}</p>
        <button
          @click="openCreateModal"
          class="btn-primary"
        > {{ t('screens.RoomServers.add_room_server_2') }} </button>
      </div>
    </div>

    <!-- Create Modal -->
    <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
    <div
      v-if="showCreateModal"
      class="modal-backdrop ui-dialog-backdrop"
      @click.self="closeModals"
    >
      <div class="modal-card max-w-2xl w-full overflow-y-auto ui-dialog ui-dialog-padding ui-dialog-scroll">

        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between mb-7 ui-dialog-header">
          <div>
            <h3 class="text-content-primary ui-dialog-title"> {{ t('screens.RoomServers.add_room_server') }} </h3>
            <p class="text-content-secondary dark:text-content-muted text-sm mt-1"> {{ t('screens.RoomServers.configure_a_new_room_server_identity') }} </p>
          </div>
          <button
            @click="closeModals"
            class="text-content-secondary dark:text-white/60 hover:text-content-primary dark:hover:text-white transition-colors ui-icon-button"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Form -->
        <form @submit.prevent="createIdentity" class="modal-form">

          <!-- Name -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.name') }} <span class="text-accent-red">*</span></label>
            <input
              v-model="newIdentity.name"
              type="text"
              :placeholder="t('screens.RoomServers.e_g_mainbbs')"
              class="modal-input"
            />
          </div>

          <!-- Identity Key -->
          <div>
            <div class="modal-field-label-row">
              <span class="text-xs font-medium text-content-secondary dark:text-content-muted">{{ t('screens.RoomServers.identity_key_optional') }}</span>
              <button
                @click="showKeyInCreate = !showKeyInCreate"
                type="button"
                class="text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
              >
                {{ showKeyInCreate ? t('screens.RoomServers.hide') : t('screens.RoomServers.show_edit') }}
              </button>
            </div>
            <div v-if="showKeyInCreate">
              <input
                v-model="newIdentity.identity_key"
                type="text"
                :placeholder="t('screens.RoomServers.leave_empty_to_auto_generate')"
                class="modal-input font-mono"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1"> {{ t('screens.RoomServers.leave_empty_to_automatically_generate_a_secure_key') }} </p>
            </div>
            <div v-else class="text-content-secondary dark:text-content-muted text-sm"> {{ t('screens.RoomServers.will_be_auto_generated_if_not_provided') }} </div>
          </div>

          <!-- Node Name -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.node_name_2') }}</label>
            <input
              v-model="newIdentity.settings.node_name"
              type="text"
              :placeholder="t('screens.RoomServers.display_name_for_the_room_server')"
              class="modal-input"
            />
          </div>

          <!-- Location -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.location') }}</label>
            <button
              type="button"
              @click="showLocationPickerCreate = true"
              class="flex items-center gap-1.5 px-2.5 py-1 mb-3 text-xs bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-secondary dark:text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium transition-colors ui-action-compact"
              :title="t('screens.RoomServers.pick_location_on_map')"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg> {{ t('screens.RoomServers.pick_on_map') }} </button>
            <div class="grid grid-cols-2 gap-5">
              <div>
                <label class="modal-field-label">{{ t('screens.RoomServers.latitude') }}</label>
                <input
                  v-model.number="newIdentity.settings.latitude"
                  type="number"
                  step="0.000001"
                  class="modal-input"
                />
              </div>
              <div>
                <label class="modal-field-label">{{ t('screens.RoomServers.longitude') }}</label>
                <input
                  v-model.number="newIdentity.settings.longitude"
                  type="number"
                  step="0.000001"
                  class="modal-input"
                />
              </div>
            </div>
          </div>

          <!-- Passwords -->
          <div class="grid grid-cols-2 gap-5">
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.flood_advert_interval_hours') }}</label>
              <input
                v-model.number="newIdentity.settings.flood_advert_interval_hours"
                type="number"
                min="0"
                max="168"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.0_disabled_1_168_hours') }}</p>
            </div>
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.direct_advert_interval_hours') }}</label>
              <input
                v-model.number="newIdentity.settings.direct_advert_interval_hours"
                type="number"
                min="0"
                max="168"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.0_disabled_1_168_hours') }}</p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-5">
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.admin_password_optional') }}</label>
              <input
                v-model="newIdentity.settings.admin_password"
                type="password"
                :placeholder="t('screens.RoomServers.leave_empty_for_no_password')"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.full_access_to_room_server') }}</p>
            </div>
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.guest_password_optional') }}</label>
              <input
                v-model="newIdentity.settings.guest_password"
                type="password"
                :placeholder="t('screens.RoomServers.leave_empty_for_no_password')"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.guest_role_with_read_write_posting_non_admin') }}</p>
            </div>
          </div>

          <div class="rounded-[12px] border border-stroke-subtle dark:border-white/opacity-light bg-background-card dark:bg-white/opacity-subtle p-4">
            <label class="flex items-start gap-3 cursor-pointer">
              <input
                v-model="newIdentity.settings.allow_read_only"
                type="checkbox"
                class="mt-0.5 h-4 w-4 rounded border-stroke-subtle text-primary focus:ring-primary/opacity-heavy"
              />
              <div>
                <p class="text-sm font-medium text-content-primary">{{ t('screens.RoomServers.allow_blank_password_read_only_login') }}</p>
                <p class="text-content-secondary dark:text-content-muted text-xs mt-1">
                  {{
                    newIdentity.settings.allow_read_only
                      ? t('screens.RoomServers.clients_without_a_password_can_login_as_read')
                      : t('screens.RoomServers.clients_must_provide_admin_or_guest_password_to')
                  }}
                </p>
              </div>
            </label>
          </div>

          <!-- Actions -->
          <div class="modal-actions">
            <button type="button" @click="closeModals" class="modal-btn-cancel">{{ t('screens.RoomServers.cancel') }}</button>
            <button type="submit" class="modal-btn-primary">{{ t('screens.RoomServers.create') }}</button>
          </div>

        </form>
      </div>
    </div>
    </Transition>
    </Teleport>

    <!-- Location Picker for Create modal -->
    <LocationPicker
      :is-open="showLocationPickerCreate"
      :latitude="newIdentity.settings.latitude"
      :longitude="newIdentity.settings.longitude"
      @close="showLocationPickerCreate = false"
      @select="handleLocationPickerSelect"
    />

    <!-- Edit Modal -->
    <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
    <div
      v-if="showEditModal && editingIdentity"
      class="modal-backdrop ui-dialog-backdrop"
      @click.self="closeModals"
    >
      <div class="modal-card max-w-2xl w-full overflow-y-auto ui-dialog ui-dialog-padding ui-dialog-scroll">

        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between mb-7 ui-dialog-header">
          <div>
            <h3 class="text-content-primary ui-dialog-title"> {{ t('screens.RoomServers.edit_room_server') }} </h3>
            <p class="text-content-secondary dark:text-content-muted text-sm mt-1"> {{ t('screens.RoomServers.update_room_server_identity') }} </p>
          </div>
          <button
            @click="closeModals"
            class="text-content-secondary dark:text-white/60 hover:text-content-primary dark:hover:text-white transition-colors ui-icon-button"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Form -->
        <form @submit.prevent="updateIdentity" class="modal-form">

          <!-- Name -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.name') }} <span class="text-accent-red">*</span></label>
            <input
              v-model="editingIdentity.name"
              type="text"
              class="modal-input"
            />
          </div>

          <!-- Identity Key -->
          <div>
            <div class="modal-field-label-row">
              <span class="text-xs font-medium text-content-secondary dark:text-content-muted">{{ t('screens.RoomServers.identity_key_optional') }}</span>
              <button
                @click="showKeyInEdit = !showKeyInEdit"
                type="button"
                class="text-primary/opacity-heavy hover:text-primary text-xs underline ui-action-compact"
              >
                {{ showKeyInEdit ? t('screens.RoomServers.hide') : t('screens.RoomServers.show_edit') }}
              </button>
            </div>
            <div v-if="showKeyInEdit">
              <input
                v-model="editingIdentity.identity_key"
                type="text"
                :placeholder="t('screens.RoomServers.leave_empty_to_keep_current_key')"
                class="modal-input font-mono"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1"> {{ t('screens.RoomServers.leave_empty_to_keep_the_current_identity_key') }} </p>
            </div>
            <div v-else class="text-content-secondary dark:text-content-muted text-sm"> {{ t('screens.RoomServers.click_show_edit_to_change_the_identity_key') }} </div>
          </div>

          <!-- Node Name -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.node_name_2') }}</label>
            <input
              v-model="editingIdentity.settings.node_name"
              type="text"
              class="modal-input"
            />
          </div>

          <!-- Location -->
          <div>
            <label class="modal-field-label">{{ t('screens.RoomServers.location') }}</label>
            <button
              type="button"
              @click="showLocationPickerEdit = true"
              class="flex items-center gap-1.5 px-2.5 py-1 mb-3 text-xs bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-secondary dark:text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium transition-colors ui-action-compact"
              :title="t('screens.RoomServers.pick_location_on_map')"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg> {{ t('screens.RoomServers.pick_on_map') }} </button>
            <div class="grid grid-cols-2 gap-5">
              <div>
                <label class="modal-field-label">{{ t('screens.RoomServers.latitude') }}</label>
                <input
                  v-model.number="editingIdentity.settings.latitude"
                  type="number"
                  step="0.000001"
                  class="modal-input"
                />
              </div>
              <div>
                <label class="modal-field-label">{{ t('screens.RoomServers.longitude') }}</label>
                <input
                  v-model.number="editingIdentity.settings.longitude"
                  type="number"
                  step="0.000001"
                  class="modal-input"
                />
              </div>
            </div>
          </div>

          <!-- Passwords -->
          <div class="grid grid-cols-2 gap-5">
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.flood_advert_interval_hours') }}</label>
              <input
                v-model.number="editingIdentity.settings.flood_advert_interval_hours"
                type="number"
                min="0"
                max="168"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.0_disabled_1_168_hours') }}</p>
            </div>
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.direct_advert_interval_hours') }}</label>
              <input
                v-model.number="editingIdentity.settings.direct_advert_interval_hours"
                type="number"
                min="0"
                max="168"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.0_disabled_1_168_hours') }}</p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-5">
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.admin_password_optional') }}</label>
              <input
                v-model="editingIdentity.settings.admin_password"
                type="password"
                :placeholder="t('screens.RoomServers.leave_empty_for_no_password')"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.full_access_to_room_server') }}</p>
            </div>
            <div>
              <label class="modal-field-label">{{ t('screens.RoomServers.guest_password_optional') }}</label>
              <input
                v-model="editingIdentity.settings.guest_password"
                type="password"
                :placeholder="t('screens.RoomServers.leave_empty_for_no_password')"
                class="modal-input"
              />
              <p class="text-content-secondary dark:text-content-muted text-xs mt-1">{{ t('screens.RoomServers.guest_role_with_read_write_posting_non_admin') }}</p>
            </div>
          </div>

          <div class="rounded-[12px] border border-stroke-subtle dark:border-white/opacity-light bg-background-card dark:bg-white/opacity-subtle p-4">
            <label class="flex items-start gap-3 cursor-pointer">
              <input
                v-model="editingIdentity.settings.allow_read_only"
                type="checkbox"
                class="mt-0.5 h-4 w-4 rounded border-stroke-subtle text-primary focus:ring-primary/opacity-heavy"
              />
              <div>
                <p class="text-sm font-medium text-content-primary">{{ t('screens.RoomServers.allow_blank_password_read_only_login') }}</p>
                <p class="text-content-secondary dark:text-content-muted text-xs mt-1">
                  {{
                    editingIdentity.settings.allow_read_only
                      ? t('screens.RoomServers.clients_without_a_password_can_login_as_read')
                      : t('screens.RoomServers.clients_must_provide_admin_or_guest_password_to')
                  }}
                </p>
              </div>
            </label>
          </div>

          <!-- Actions -->
          <div class="modal-actions">
            <button type="button" @click="closeModals" class="modal-btn-cancel">{{ t('screens.RoomServers.cancel') }}</button>
            <button type="submit" class="modal-btn-primary">{{ t('screens.RoomServers.update') }}</button>
          </div>

        </form>
      </div>
    </div>
    </Transition>
    </Teleport>

    <!-- Location Picker for Edit modal -->
    <LocationPicker
      :is-open="showLocationPickerEdit"
      :latitude="editingIdentity?.settings?.latitude"
      :longitude="editingIdentity?.settings?.longitude"
      @close="showLocationPickerEdit = false"
      @select="handleLocationPickerSelectEdit"
    />
  </div>

  <!-- Confirm Delete Dialog -->
  <ConfirmDialog class="screen-mobile-page"
    :show="showConfirmDelete"
    :title="t('screens.RoomServers.delete_room_server')"
    :message="t('screens.RoomServers.are_you_sure_you_want_to_delete_value1', { value1: deleteTarget })"
    :confirm-text="t('screens.RoomServers.delete')"
    :cancel-text="t('screens.RoomServers.cancel')"
    variant="danger"
    @close="showConfirmDelete = false"
    @confirm="confirmDeleteIdentity"
  />

  <!-- Message Dialog -->
  <MessageDialog class="screen-mobile-page"
    :show="showMessageDialog"
    :message="resolveUiMessage(t, messageDialogContent.message)"
    :variant="messageDialogContent.variant"
    @close="showMessageDialog = false"
  />

  <!-- Restart Modal -->
  <RestartModal class="screen-mobile-page"
    v-model="showRestartModal"
    :message="t('screens.RoomServers.room_server_settings_have_been_saved_a_service')"
  />

  <MeshCoreQrModal class="screen-mobile-page"
    :is-open="showQrModal"
    :title="qrModalTitle"
    :subtitle="qrModalSubtitle"
    :value="qrModalValue"
    @close="closeQrModal"
  />


  <!-- Room Messages Dialog -->
  <Teleport class="screen-mobile-page" to="body">
  <div
    v-if="showMessagesDialog"
    class="modal-backdrop ui-dialog-backdrop"
    @click.self="showMessagesDialog = false"
  >
    <div
      class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[20px] max-w-4xl w-full h-[85vh] flex flex-col shadow-2xl ui-dialog ui-dialog-padding"
    >
      <!-- Enhanced Header with Gradient -->
      <div
        class="relative overflow-hidden rounded-[15px] mb-6 p-5 bg-white/opacity-heavy dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-white/opacity-light"
      >
        <!-- Gradient Background -->
        <div
          class="absolute inset-0 bg-gradient-to-r from-secondary/20 via-primary/20 to-accent-purple/20"
        ></div>
        <div
          class="absolute inset-0 bg-gradient-to-br from-transparent via-white/opacity-subtle to-transparent"
        ></div>

        <div class="relative flex flex-wrap items-center justify-between">
          <div class="flex flex-wrap items-center gap-4">
            <!-- Message Icon with glow -->
            <div class="relative">
              <div class="absolute inset-0 bg-accent-amber/opacity-heavy blur-xl rounded-full"></div>
              <div class="relative bg-accent-amber/opacity-medium p-3 rounded-[12px] border border-accent-amber/opacity-medium">
                <svg
                  class="w-6 h-6 text-accent-amber"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  ></path>
                </svg>
              </div>
            </div>
            <div>
              <h2 class="text-content-primary mb-1 ui-dialog-title"> {{ t('screens.RoomServers.room_messages') }} </h2>
              <p
                class="text-content-secondary dark:text-content-muted text-sm flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"
                  ></path>
                </svg>
                <span class="text-primary font-semibold">{{ selectedRoom }}</span>
              </p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 ui-dialog-actions">
            <button
              @click="showSessionsDialog = true"
              class="group px-3 py-2 bg-primary/opacity-medium hover:bg-primary/opacity-medium text-primary rounded-[10px] text-xs font-medium transition-all hover:scale-105 border border-primary/opacity-medium flex items-center gap-2 ui-action-compact"
              :title="t('screens.RoomServers.view_active_sessions')"
            >
              <svg
                class="w-4 h-4 group-hover:scale-110 transition-transform"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                />
              </svg>
              <span class="hidden sm:inline">{{ t('screens.RoomServers.sessions') }}</span>
              <span class="bg-primary/opacity-medium px-1.5 py-0.5 rounded-full text-[10px]">{{
                aclClients.length
              }}</span>
            </button>
            <button
              @click="closeMessagesDialog"
              class="p-2 text-content-secondary dark:text-content-primary/opacity-heavy hover:text-content-primary dark:hover:text-content-primary hover:bg-stroke-subtle dark:hover:bg-white/opacity-light rounded-[10px] transition-all ui-icon-button"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                ></path>
              </svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Messages Container -->
      <div class="flex-1 overflow-y-auto mb-4 space-y-3">
        <!-- Loading State -->
        <div
          v-if="loadingMessages && roomMessages.length === 0"
          class="flex flex-wrap items-center justify-center py-12"
        >
          <div class="text-center">
            <Spinner class="mx-auto mb-4" />
            <div class="text-content-secondary dark:text-content-primary/opacity-heavy"> {{ t('screens.RoomServers.loading_messages') }} </div>
          </div>
        </div>

        <!-- Error State -->
        <div v-else-if="messagesError" class="flex flex-wrap items-center justify-center py-12">
          <div class="text-center">
            <div class="text-accent-red mb-2">{{ t('screens.RoomServers.failed_to_load_messages') }}</div>
            <div class="text-content-secondary dark:text-content-muted text-sm mb-4">
              {{ messagesError }}
            </div>
            <button
              @click="fetchRoomMessages(true)"
              class="btn-primary"
            > {{ t('screens.RoomServers.retry') }} </button>
          </div>
        </div>

        <!-- Messages List -->
        <div v-else-if="roomMessages.length > 0" class="space-y-3">
          <div
            v-for="(message, index) in roomMessages"
            :key="message.id || index"
            class="group relative overflow-hidden glass-card backdrop-blur-xl rounded-[12px] border border-stroke-subtle dark:border-white/opacity-light hover:border-accent-amber/opacity-medium dark:hover:border-accent-amber/opacity-medium transition-all duration-300 hover:shadow-lg hover:shadow-secondary/10 ui-card-padding"
          >
            <!-- Subtle gradient on hover -->
            <div
              class="absolute inset-0 bg-gradient-to-r from-secondary/opacity-subtle to-transparent opacity-0 group-hover:opacity-100 transition-opacity"
            ></div>

            <div class="relative flex flex-wrap items-start justify-between gap-3">
              <div class="flex-1 min-w-0">
                <!-- Message Header -->
                <div class="flex flex-wrap items-center gap-2 mb-3">
                  <div class="flex items-center gap-2 flex-wrap">
                    <!-- Author avatar placeholder -->
                    <div
                      class="w-6 h-6 rounded-full bg-gradient-to-br from-primary/30 to-secondary/30 flex flex-wrap items-center justify-center"
                    >
                      <svg
                        class="w-3 h-3 text-content-secondary dark:text-content-primary/opacity-heavy"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                        ></path>
                      </svg>
                    </div>
                    <span v-if="message.author_name" class="text-primary text-sm font-bold">
                      {{ message.author_name }}
                    </span>
                    <span
                      v-if="message.author_pubkey"
                      class="text-primary/opacity-heavy text-xs font-mono bg-primary/opacity-light px-2 py-1 rounded-md border border-primary/opacity-medium"
                    >
                      {{ message.author_pubkey.substring(0, 8) }}...
                    </span>
                    <span v-else class="text-content-muted text-xs"> {{ t('screens.RoomServers.anonymous') }} </span>
                    <span class="text-content-muted/opacity-heavy text-xs">•</span>
                    <span
                      class="text-content-secondary dark:text-content-muted text-xs flex items-center gap-1"
                    >
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        ></path>
                      </svg>
                      {{ formatMessageTime(message.timestamp) }}
                    </span>
                    <span
                      v-if="message.id"
                      class="text-content-muted/opacity-heavy text-[10px] font-mono bg-background-mute dark:bg-white/opacity-subtle px-1.5 py-0.5 rounded"
                    >
                      #{{ message.id }}
                    </span>
                  </div>
                </div>

                <!-- Message Content -->
                <div
                  class="text-content-primary/opacity-heavy text-sm leading-relaxed break-words whitespace-pre-wrap bg-background-mute dark:bg-white/opacity-subtle p-3 rounded-[10px] border border-stroke-subtle dark:border-white/opacity-light"
                >
                  {{ message.message_text }}
                </div>
              </div>

              <!-- Delete Button -->
              <button
                @click="deleteMessage(message.id)"
                class="group/delete flex-shrink-0 p-2 bg-accent-red/opacity-light hover:bg-accent-red/opacity-medium text-accent-red rounded-[8px] transition-all hover:scale-110 border border-accent-red/opacity-medium ui-icon-button"
                :title="t('screens.RoomServers.delete_this_message')"
              >
                <svg
                  class="w-4 h-4 group-hover/delete:rotate-12 transition-transform"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            </div>
          </div>

          <!-- Load More Button -->
          <div v-if="hasMoreMessages && !loadingMessages" class="text-center pt-4">
            <button
              @click="loadMoreMessages"
              class="group px-6 py-2.5 bg-gradient-to-r from-gray-100 dark:from-white/opacity-subtle to-gray-200 dark:to-white/10 hover:from-gray-200 dark:hover:from-white/10 hover:to-gray-300 dark:hover:to-white/15 text-content-primary rounded-[10px] transition-all hover:scale-105 text-sm font-medium border border-stroke-subtle dark:border-stroke/opacity-light flex items-center gap-2 mx-auto"
            >
              <svg
                class="w-4 h-4 group-hover:translate-y-1 transition-transform"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M19 9l-7 7-7-7"
                ></path>
              </svg> {{ t('screens.RoomServers.load_more_messages') }} </button>
          </div>
          <div v-else-if="loadingMessages" class="text-center pt-4">
            <div
              class="flex flex-wrap items-center justify-center gap-2 text-content-secondary dark:text-content-muted text-sm"
            >
              <Spinner size="sm" />
              {{ t('screens.RoomServers.loading') }}
            </div>
          </div>
        </div>

        <!-- Enhanced Empty State -->
        <div v-else class="flex flex-wrap items-center justify-center h-full">
          <div class="text-center py-12">
            <div class="relative mb-6">
              <div class="absolute inset-0 bg-accent-amber/opacity-medium blur-3xl rounded-full"></div>
              <div
                class="relative bg-gradient-to-br from-secondary/20 to-primary/20 p-6 rounded-[20px] inline-block border border-stroke-subtle dark:border-white/opacity-light"
              >
                <svg
                  class="w-16 h-16 text-content-muted/opacity-heavy"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
            </div>
            <p class="text-xl font-bold text-content-primary mb-2"> {{ t('screens.RoomServers.no_messages_yet') }} </p>
            <p class="text-sm text-content-secondary dark:text-content-muted"> {{ t('screens.RoomServers.be_the_first_to_start_the_conversation') }} </p>
          </div>
        </div>
      </div>

      <!-- Enhanced Message Input Area -->
      <div
        class="relative overflow-hidden rounded-[15px] border-t border-stroke-subtle dark:border-white/opacity-medium pt-4 mt-4"
      >
        <!-- Subtle gradient background -->
        <div
          class="absolute inset-0 bg-gradient-to-t from-primary/opacity-subtle to-transparent pointer-events-none"
        ></div>

        <div class="relative space-y-3">
          <!-- Message Input -->
          <div class="flex flex-wrap gap-3">
            <div class="flex-1 relative">
              <textarea
                v-model="newMessage"
                @keydown.ctrl.enter="sendMessage"
                @keydown.meta.enter="sendMessage"
                :placeholder="t('screens.RoomServers.type_your_message_ctrl_enter_to_send')"
                rows="3"
                class="modal-input resize-none px-4 py-3"
              ></textarea>
            </div>
            <button
              @click="sendMessage"
              :disabled="!newMessage.trim()"
              :class="[
                'group px-6 py-3 rounded-[12px] transition-all duration-200 flex items-center justify-center gap-2 font-medium',
                newMessage.trim()
                  ? 'bg-gradient-to-r from-primary/30 to-secondary/30 hover:from-primary/40 hover:to-secondary/40 text-content-primary border border-primary/opacity-heavy hover:scale-105 hover:shadow-lg hover:shadow-primary/opacity-medium'
                  : 'bg-background-mute dark:bg-white/opacity-subtle text-content-muted/opacity-heavy cursor-not-allowed border border-stroke-subtle dark:border-stroke/opacity-light',
              ]"
            >
              <svg
                class="w-5 h-5 group-hover:translate-x-1 transition-transform"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                />
              </svg>
              <span class="hidden sm:inline">{{ t('screens.RoomServers.send') }}</span>
            </button>
          </div>
          <p
            class="text-content-secondary dark:text-content-muted/opacity-heavy text-xs flex items-center gap-2"
          >
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              ></path>
            </svg> {{ t('screens.RoomServers.press_ctrl_enter_to_send_message_quickly') }} </p>
        </div>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- Sessions Dialog -->
  <Teleport class="screen-mobile-page" to="body">
  <div
    v-if="showSessionsDialog"
    class="modal-backdrop z-[350]! ui-dialog-backdrop"
  >
    <div
      class="bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] max-w-3xl w-full flex flex-col ui-dialog ui-dialog-padding"
    >
      <!-- Header -->
      <div
        class="flex flex-wrap items-center justify-between mb-4 pb-4 border-b border-stroke-subtle dark:border-white/opacity-light ui-dialog-header"
      >
        <div>
          <h2 class="text-content-primary ui-dialog-title"> {{ t('screens.RoomServers.active_sessions') }} </h2>
          <p class="text-content-secondary dark:text-content-primary/opacity-heavy text-sm mt-1">
            {{ t('screens.RoomServers.room') }} <span class="text-primary">{{ selectedRoom }}</span>
          </p>
        </div>
        <button
          @click="showSessionsDialog = false"
          class="text-content-secondary dark:text-content-primary/opacity-heavy hover:text-content-primary dark:hover:text-content-primary transition-colors ui-icon-button"
        >
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M6 18L18 6M6 6l12 12"
            ></path>
          </svg>
        </button>
      </div>

      <!-- Sessions List -->
      <div class="flex-1 overflow-y-auto space-y-3">
        <div v-if="aclClients.length === 0" class="text-center py-12">
          <div class="text-content-secondary dark:text-content-muted">{{ t('screens.RoomServers.no_active_sessions_found') }}</div>
        </div>

        <div
          v-for="(client, index) in aclClients"
          :key="client.public_key_full || index"
          class="glass-card backdrop-blur-xl rounded-[10px] border border-stroke-subtle dark:border-white/opacity-light ui-card-padding"
        >
          <div class="space-y-2">
            <!-- Identity Name & Permissions -->
            <div class="flex flex-wrap items-center justify-between">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-content-primary font-semibold">{{
                  client.identity_name || t('screens.RoomServers.unknown')
                }}</span>
                <span
                  :class="[
                    'px-2 py-0.5 text-xs font-medium rounded',
                    client.permissions === 'admin'
                      ? 'bg-accent-green/opacity-medium text-accent-green'
                      : 'bg-accent-amber/opacity-medium text-accent-amber',
                  ]"
                >
                  {{ client.permissions }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-content-secondary dark:text-content-muted text-xs">{{
                  client.identity_type
                }}</span>
                <button
                  @click="removeClient(client.public_key_full, client.identity_hash)"
                  class="px-2 py-1 bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium text-accent-red rounded text-xs transition-colors ui-action-compact"
                  :title="t('screens.RoomServers.remove_client_from_acl')"
                > {{ t('screens.RoomServers.remove') }} </button>
              </div>
            </div>

            <!-- Public Keys -->
            <div class="space-y-1 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-content-secondary dark:text-content-muted">{{ t('screens.RoomServers.short_key') }}</span>
                <code class="text-primary font-mono bg-primary/opacity-light px-2 py-0.5 rounded">{{
                  client.public_key
                }}</code>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-content-secondary dark:text-content-muted">{{ t('screens.RoomServers.full_key') }}</span>
                <code
                  class="text-primary font-mono bg-primary/opacity-light px-2 py-0.5 rounded text-[10px] break-all"
                  >{{ client.public_key_full }}</code
                >
              </div>
            </div>

            <!-- Address & Activity -->
            <div
              class="flex flex-wrap items-center justify-between text-xs text-content-secondary dark:text-content-muted"
            >
              <div class="flex flex-wrap items-center gap-4">
                <span v-if="client.address">📍 {{ client.address }}</span>
                <span v-if="client.last_login_success"
                  >{{ t('screens.RoomServers.last_login_value1', { value1: new Date(client.last_login_success * 1000).toLocaleString(locale) }) }}</span
                >
              </div>
              <span v-if="client.last_activity"
                >{{ t('screens.RoomServers.active_value1_m_ago', { value1: Math.floor((Date.now() / 1000 - client.last_activity) / 60) }) }}</span
              >
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
  </Teleport>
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
