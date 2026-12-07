<script setup lang="ts">
import { computed, type ComputedRef, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';
import type { ACLClient } from '@/generated/openapi';
import Spinner from '@/components/ui/Spinner.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import {
  ACL_ASSIGNABLE_ROLES,
  aclRoleLabel,
  ACL_ROLE_ADMIN,
  ACL_ROLE_MASK,
  normalizePublicKey,
  withAclRole,
} from '@/utils/aclRoles';

const { t } = useI18n();
const localText = (key: string, params: Record<string, string | number> = {}) =>
  computed(() => t(key, params));

defineOptions({ name: 'AclEntryModal' });

interface AclIdentity {
  name: string;
  type?: string;
}

const props = defineProps<{
  show: boolean;
  identities: AclIdentity[];
  /** Entries already listed, so adding a listed key keeps its upper permission bits. */
  entries: ACLClient[];
  /** Identity to preselect, e.g. the one the list is filtered to. */
  initialIdentity?: string | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'saved', message: string): void;
}>();

const identityName = ref('');
const publicKeyText = ref('');
// No default: a key added here logs in without a password, so the role is
// always a deliberate choice, as setperm requires one.
const role = ref<number | null>(null);
const saving = ref(false);
const error = ref<string | ComputedRef<string> | null>(null);
const touched = ref(false);

const dialog = ref<HTMLElement | null>(null);
const keyInput = ref<HTMLInputElement | null>(null);

function close() {
  if (!saving.value) emit('close');
}

useDialogFocus(toRef(props, 'show'), dialog, close, keyInput);

const roleLabel = (permissions: Parameters<typeof aclRoleLabel>[0]) => {
  const label = aclRoleLabel(permissions);
  return ['Admin', 'Read-write', 'Read-only', 'Guest', 'Unknown'].includes(label)
    ? t('dialogs.aclEntry.roles.' + label)
    : label;
};
const publicKey = computed(() => normalizePublicKey(publicKeyText.value));
const keyError = computed(() =>
  touched.value && !publicKey.value ? t('dialogs.aclEntry.pasteTheFullPublicKey64Hex') : null,
);
const selectedIdentity = computed(() =>
  props.identities.find((identity) => identity.name === identityName.value),
);
const isRoomServer = computed(() => selectedIdentity.value?.type === 'room_server');
const existing = computed(() =>
  props.entries.find(
    (entry) =>
      entry.identity_name === identityName.value && entry.public_key_full === publicKey.value,
  ),
);
const identityError = computed(() =>
  touched.value && !identityName.value
    ? t('dialogs.aclEntry.chooseTheIdentityThisKeyGetsAccess')
    : null,
);
const roleError = computed(() =>
  touched.value && role.value === null ? t('dialogs.aclEntry.chooseTheRoleThisKeyLogsIn') : null,
);
const needsRoomWarning = computed(
  () =>
    isRoomServer.value && role.value !== null && (role.value & ACL_ROLE_MASK) !== ACL_ROLE_ADMIN,
);

watch(
  () => props.show,
  (open) => {
    if (!open) return;
    // Never pick an identity on the operator's behalf when there is a choice:
    // the key gets access to whichever is selected.
    identityName.value =
      props.initialIdentity && props.identities.some((i) => i.name === props.initialIdentity)
        ? props.initialIdentity
        : props.identities.length === 1
          ? props.identities[0]!.name
          : '';
    publicKeyText.value = '';
    role.value = null;
    error.value = null;
    touched.value = false;
  },
  { immediate: true },
);

function identityLabel(identity: AclIdentity): string {
  if (identity.type === 'room_server')
    return t('dialogs.aclEntry.roomIdentity', { name: identity.name });
  if (identity.type === 'repeater')
    return t('dialogs.aclEntry.deviceIdentity', { name: identity.name });
  return identity.name;
}

async function save() {
  // Submit is never disabled for bad input, so Enter always gets an answer:
  // marking the form touched shows what is missing.
  touched.value = true;
  if (saving.value || !identityName.value || !publicKey.value || role.value === null) return;
  saving.value = true;
  error.value = null;
  try {
    const response = await ApiService.setACLPermissions({
      identity_name: identityName.value,
      client_pubkey: publicKey.value,
      // A listed key keeps its upper bits; only the role changes.
      permissions: withAclRole(existing.value?.permissions_value, role.value),
    });
    if (response.success) {
      emit('saved', response.message || t('dialogs.aclEntry.entrySaved'));
    } else {
      error.value = response.error || localText('dialogs.aclEntry.couldNotSaveTheEntry');
    }
  } catch (err) {
    error.value =
      err instanceof Error ? err.message : localText('dialogs.aclEntry.couldNotSaveTheEntry');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal-backdrop" @click.self="close">
      <div
        ref="dialog"
        class="dialog-shell modal-card max-w-lg shadow-xl max-h-[90dvh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="acl-entry-title"
        aria-describedby="acl-entry-description"
      >
        <h3 id="acl-entry-title" class="text-xl font-semibold text-content-primary mb-1">
          {{ t('dialogs.aclEntry.addAccessEntry') }}
        </h3>
        <p
          id="acl-entry-description"
          class="text-content-secondary dark:text-content-muted text-sm mb-2"
        >
          {{ t('dialogs.aclEntry.theKeyCanThenLogInWith') }}
          <code class="font-mono">setperm</code> {{ t('dialogs.aclEntry.onTheCli') }}
        </p>

        <form data-dialog-form class="modal-form" @submit.prevent="save">
          <div class="dialog-scroll space-y-4">
            <div>
              <label for="acl-identity" class="modal-field-label">{{
                t('dialogs.aclEntry.identity')
              }}</label>
              <select
                id="acl-identity"
                v-model="identityName"
                class="modal-select"
                aria-required="true"
                :aria-invalid="identityError !== null"
                :aria-describedby="identityError ? 'acl-identity-error' : undefined"
              >
                <option value="" disabled>{{ t('dialogs.aclEntry.chooseAnIdentity') }}</option>
                <option v-for="identity in identities" :key="identity.name" :value="identity.name">
                  {{ identityLabel(identity) }}
                </option>
              </select>
              <p
                v-if="identityError"
                id="acl-identity-error"
                class="text-xs mt-1 text-badge-red-text"
              >
                {{ identityError }}
              </p>
            </div>

            <div>
              <label for="acl-pubkey" class="modal-field-label">{{
                t('dialogs.aclEntry.publicKey')
              }}</label>
              <input
                id="acl-pubkey"
                ref="keyInput"
                v-model="publicKeyText"
                type="text"
                class="modal-input font-mono"
                :placeholder="t('dialogs.aclEntry.64HexCharacters')"
                autocomplete="off"
                spellcheck="false"
                :aria-invalid="keyError !== null"
                aria-describedby="acl-pubkey-help"
                @blur="touched = publicKeyText.trim() !== '' || touched"
              />
              <p
                id="acl-pubkey-help"
                :class="['text-xs mt-1', keyError ? 'text-badge-red-text' : 'text-content-muted']"
              >
                {{ keyError || t('dialogs.aclEntry.theClientSFullPublicKeyAs') }}
              </p>
              <p
                aria-live="polite"
                class="text-xs mt-1 text-content-secondary dark:text-content-muted"
              >
                <template v-if="existing">
                  {{
                    t('dialogs.aclEntry.existingRole', { role: roleLabel(existing.permissions) })
                  }}
                </template>
              </p>
            </div>

            <div>
              <label for="acl-role" class="modal-field-label">{{
                t('dialogs.aclEntry.role')
              }}</label>
              <select
                id="acl-role"
                v-model="role"
                class="modal-select"
                aria-required="true"
                :aria-invalid="roleError !== null"
                :aria-describedby="
                  needsRoomWarning ? 'acl-role-help acl-room-warning' : 'acl-role-help'
                "
              >
                <option :value="null" disabled>{{ t('dialogs.aclEntry.chooseARole') }}</option>
                <option
                  v-for="option in ACL_ASSIGNABLE_ROLES"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ t('dialogs.aclEntry.roles.' + option.label) }}
                </option>
              </select>
              <p
                id="acl-role-help"
                :class="['text-xs mt-1', roleError ? 'text-badge-red-text' : 'text-content-muted']"
              >
                {{ roleError || t('dialogs.aclEntry.requiredTheKeyLogsInWithA') }}
              </p>
              <p v-if="needsRoomWarning" id="acl-room-warning" class="notice-warning text-xs mt-2">
                {{ t('dialogs.aclEntry.roomServersKeepOnlyAdminsAfterA') }}
              </p>
            </div>

            <div v-if="error" class="notice-error" role="alert">{{ error }}</div>
          </div>
          <div class="modal-actions">
            <button type="button" class="modal-btn-cancel" :disabled="saving" @click="close">
              {{ t('dialogs.aclEntry.cancel') }}
            </button>
            <button
              type="submit"
              class="modal-btn-primary flex items-center justify-center gap-2"
              :disabled="saving"
            >
              <Spinner v-if="saving" size="sm" color="current" />
              {{
                saving
                  ? t('dialogs.aclEntry.saving')
                  : existing
                    ? t('dialogs.aclEntry.changeRole')
                    : t('dialogs.aclEntry.addEntry')
              }}
            </button>
          </div>
        </form>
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
