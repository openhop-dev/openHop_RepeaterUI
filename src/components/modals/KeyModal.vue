<script setup lang="ts">
import { ref, computed, watch, watchEffect } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import CopyLabel from '@/components/ui/CopyLabel.vue';
import { sha256 } from '@noble/hashes/sha2.js';
import type { TreeNodeData } from '@/types/tree';

const { t, locale } = useI18n();

defineOptions({ name: 'KeyModal' });

interface Props {
  show: boolean;
  node: TreeNodeData | null;
  selectedParentId?: number;
  allNodes: TreeNodeData[];
}

interface Emits {
  (e: 'close'): void;
  (e: 'add', data: { name: string; floodPolicy: 'allow' | 'deny'; parentId?: number }): void;
  (
    e: 'save',
    data: { id: number; name: string; floodPolicy: 'allow' | 'deny'; transportKey?: string },
  ): void;
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

const formatTimeAgo = (date: Date) => {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 60) return t('dialogs.key.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('dialogs.key.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return days < 365
    ? t('dialogs.key.daysAgo', { count: days })
    : t('dialogs.key.yearsAgo', { count: Math.floor(days / 365) });
};
const isAddMode = computed(() => props.node === null);

// ── Form state ────────────────────────────────────────────────────────────────

const keyName = ref('');
const floodPolicy = ref<'allow' | 'deny'>('allow');
const entryType = ref<'region' | 'privateKey'>('region');

const isRegion = computed(() => entryType.value === 'region');

const keyType = computed(() => ({
  type: isRegion.value ? t('dialogs.key.regionType') : t('dialogs.key.privateKeyType'),
}));

watch(
  () => props.node,
  (newNode) => {
    if (newNode) {
      const nameIsRegion = newNode.name.startsWith('#');
      entryType.value = nameIsRegion ? 'region' : 'privateKey';
      keyName.value = nameIsRegion ? newNode.name.slice(1) : newNode.name;
      floodPolicy.value = newNode.floodPolicy;
    } else {
      keyName.value = '';
      floodPolicy.value = 'allow';
      entryType.value = 'region';
    }
  },
  { immediate: true },
);

// ── Parent path ───────────────────────────────────────────────────────────────

function findNodeById(nodes: TreeNodeData[], id: number): TreeNodeData | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNodeById(node.children, id);
    if (found) return found;
  }
  return null;
}

function buildPath(nodes: TreeNodeData[], targetId: number): TreeNodeData[] {
  for (const node of nodes) {
    if (node.id === targetId) return [node];
    const sub = buildPath(node.children, targetId);
    if (sub.length) return [node, ...sub];
  }
  return [];
}

const parentPath = computed((): TreeNodeData[] => {
  const parentId = isAddMode.value ? props.selectedParentId : props.node?.parent_id;
  if (!parentId) return [];
  return buildPath(props.allNodes, parentId);
});

// ── Edit-mode helpers ─────────────────────────────────────────────────────────

const liveDisplayName = computed(() => {
  const name = keyName.value.trim();
  if (!name) return props.node?.name || '';
  return isRegion.value ? `#${name}` : name;
});

const originalKeyName = computed(() => {
  if (!props.node) return '';
  return props.node.name.startsWith('#') ? props.node.name.slice(1) : props.node.name;
});

const nameChanged = computed(() => keyName.value.trim() !== originalKeyName.value);

function deriveTransportKey(name: string): string {
  const fullName = name.startsWith('#') ? name : `#${name}`;
  const data = new TextEncoder().encode(fullName);
  const bytes = sha256(data).slice(0, 16);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

const liveTransportKey = ref<string | null>(null);

watchEffect(() => {
  if (isAddMode.value) {
    liveTransportKey.value = null;
    return;
  }
  const name = keyName.value.trim();
  if (!isRegion.value || !name) {
    liveTransportKey.value = null;
    return;
  }
  liveTransportKey.value = deriveTransportKey(name);
});

const { copy: copyToClipboard, copied: keyCopied } = useCopyToClipboard();

// ── Validation ────────────────────────────────────────────────────────────────

const isValid = computed(() => {
  if (isAddMode.value) return keyName.value.trim().length > 0;
  return keyName.value.trim().length > 0 && props.node !== null;
});

// ── Handlers ──────────────────────────────────────────────────────────────────

const handleSubmit = () => {
  if (!isValid.value) return;
  const finalName = isRegion.value ? `#${keyName.value.trim()}` : keyName.value.trim();

  if (isAddMode.value) {
    emit('add', {
      name: finalName,
      floodPolicy: floodPolicy.value,
      parentId: props.selectedParentId,
    });
    keyName.value = '';
    floodPolicy.value = 'allow';
    entryType.value = 'region';
  } else {
    const transportKey =
      isRegion.value && nameChanged.value
        ? (liveTransportKey.value ?? deriveTransportKey(keyName.value.trim()))
        : undefined;
    emit('save', {
      id: props.node!.id,
      name: finalName,
      floodPolicy: floodPolicy.value,
      transportKey,
    });
    emit('close');
  }
};

// ── Unfinished edits ──────────────────────────────────────────────────────────

/** The open form differs from what it opened with, so the page has unsaved work. */
const dirty = computed(() => {
  if (!props.show) return false;
  if (isAddMode.value) return keyName.value.trim() !== '';
  const node = props.node!;
  const nameIsRegion = node.name.startsWith('#');
  return (
    nameChanged.value ||
    floodPolicy.value !== node.floodPolicy ||
    entryType.value !== (nameIsRegion ? 'region' : 'privateKey')
  );
});

/** Apply the open form as its Add or Save button would; false if it does not validate. */
function submit(): boolean {
  if (!isValid.value) return false;
  handleSubmit();
  return true;
}

defineExpose({ dirty, submit });

const handleCancel = () => {
  if (isAddMode.value) {
    keyName.value = '';
    floodPolicy.value = 'allow';
    entryType.value = 'region';
  }
  emit('close');
};
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.show),
  dialog,
  handleCancel,
);
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal-backdrop" @click.self="handleCancel">
      <div
        ref="dialog"
        class="dialog-shell modal-card"
        :class="isAddMode ? 'max-w-md' : 'max-w-lg'"
        role="dialog"
        aria-modal="true"
        :aria-label="isAddMode ? t('dialogs.key.addNewEntry') : t('dialogs.key.editEntry')"
      >
        <!-- Header -->
        <div class="flex items-center justify-between mb-6">
          <div>
            <h3 class="text-xl font-semibold text-content-primary">
              {{ isAddMode ? t('dialogs.key.addNewEntry') : t('dialogs.key.editEntry') }}
            </h3>
            <p
              v-if="!isAddMode"
              class="text-content-secondary dark:text-content-muted text-sm mt-1"
            >
              {{ t('dialogs.key.modify') }}
              <span class="text-primary font-mono">{{ liveDisplayName }}</span>
            </p>
          </div>
          <button
            @click="handleCancel"
            class="text-content-muted hover:text-content-primary transition-colors"
            :aria-label="t('dialogs.key.closeAction')"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <!-- Parent context -->
        <div
          v-if="parentPath.length > 0"
          class="mb-4 text-sm text-content-secondary dark:text-content-muted"
        >
          <span>{{
            isAddMode ? t('dialogs.key.addingUnderLabel') : t('dialogs.key.parentLabel')
          }}</span>
          <span v-for="(ancestor, i) in parentPath" :key="ancestor.id">
            <span class="text-content-muted"> / </span>
            <span :class="i === parentPath.length - 1 ? 'text-primary font-mono' : 'font-mono'">{{
              ancestor.name
            }}</span>
          </span>
        </div>
        <div
          v-else-if="isAddMode"
          class="mb-4 text-sm text-content-secondary dark:text-content-muted"
        >
          {{ t('dialogs.key.addingAtRootLevel') }}
        </div>

        <!-- Form -->
        <form data-dialog-form @submit.prevent="handleSubmit" class="modal-form">
          <div class="dialog-scroll space-y-4">
            <!-- Entry Type Toggle -->
            <div class="pb-2">
              <label class="modal-field-label">{{ t('dialogs.key.entryType') }}</label>
              <div
                class="flex bg-background-mute dark:bg-stroke/opacity-subtle rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium p-0.5"
              >
                <button
                  type="button"
                  @click="entryType = 'region'"
                  :class="[
                    'flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors',
                    entryType === 'region'
                      ? 'bg-secondary/opacity-medium text-secondary border border-secondary/opacity-heavy'
                      : 'text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-secondary',
                  ]"
                >
                  {{ t('dialogs.key.region') }}
                </button>
                <button
                  type="button"
                  @click="entryType = 'privateKey'"
                  :class="[
                    'flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors',
                    entryType === 'privateKey'
                      ? 'bg-accent-green/opacity-medium text-accent-green border border-accent-green/opacity-heavy'
                      : 'text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-secondary',
                  ]"
                >
                  {{ t('dialogs.key.privateKey') }}
                </button>
              </div>
            </div>

            <!-- Key Name -->
            <div>
              <label class="modal-field-label">{{
                t('dialogs.key.typeName', { type: keyType.type })
              }}</label>
              <div class="flex items-center">
                <span
                  v-if="isRegion"
                  class="px-3 py-2 bg-secondary/opacity-light border border-r-0 border-secondary/opacity-medium rounded-l-md text-secondary text-sm font-mono"
                  >#</span
                >
                <input
                  v-model="keyName"
                  type="text"
                  :placeholder="
                    isRegion ? t('dialogs.key.eGUkAuUs') : t('dialogs.key.enterKeyName')
                  "
                  :class="['modal-input', isRegion ? 'rounded-l-none' : '']"
                  autocomplete="off"
                />
              </div>
              <p v-if="isRegion" class="text-content-muted text-xs mt-1">
                {{ t('dialogs.key.thePrefixIsAddedAutomaticallyForRegions') }}
              </p>

              <!-- Transport key (edit mode, region only) -->
              <div v-if="!isAddMode && isRegion && node?.transport_key" class="mt-3">
                <div class="flex items-center justify-between mb-1">
                  <span class="modal-field-label mb-0 mt-0">{{
                    t('dialogs.key.transportKey')
                  }}</span>
                  <button
                    v-if="!nameChanged"
                    type="button"
                    @click="copyToClipboard(node.transport_key || '')"
                    :class="[
                      'text-xs flex items-center gap-1 transition-colors',
                      keyCopied
                        ? 'text-accent-green'
                        : 'text-content-muted hover:text-accent-green',
                    ]"
                  >
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                      />
                    </svg>
                    <CopyLabel :copied="keyCopied" />
                  </button>
                </div>
                <input
                  :value="liveTransportKey ?? node.transport_key"
                  readonly
                  class="modal-input-readonly w-full text-xs"
                />
                <p v-if="nameChanged" class="text-xs text-accent-amber mt-1">
                  {{ t('dialogs.key.updated', { name: liveDisplayName }) }}
                </p>
              </div>
            </div>

            <!-- Last Used (edit mode) -->
            <div
              v-if="!isAddMode && node?.last_used"
              class="bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-lg p-3"
            >
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <svg
                    class="w-4 h-4 text-primary"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <span class="text-sm font-medium text-content-primary">{{
                    t('dialogs.key.lastUsed')
                  }}</span>
                </div>
                <div class="text-right">
                  <div class="text-sm text-content-secondary dark:text-content-muted">
                    {{
                      t('dialogs.key.lastUsedAt', {
                        date: node.last_used.toLocaleDateString(locale),
                        time: node.last_used.toLocaleTimeString(locale),
                      })
                    }}
                  </div>
                  <div class="text-xs text-content-muted">{{ formatTimeAgo(node.last_used) }}</div>
                </div>
              </div>
            </div>

            <!-- Flood Policy -->
            <div class="pt-1 border-t border-stroke-subtle dark:border-stroke/opacity-light">
              <label class="modal-field-label pt-4">{{ t('dialogs.key.floodPolicy') }}</label>
              <div
                class="flex bg-background-mute dark:bg-stroke/opacity-subtle rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium p-0.5"
              >
                <button
                  type="button"
                  @click="floodPolicy = 'allow'"
                  :class="[
                    'flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors',
                    floodPolicy === 'allow'
                      ? 'bg-accent-green/opacity-light text-accent-green border border-accent-green/opacity-medium'
                      : 'text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-secondary',
                  ]"
                >
                  {{ t('dialogs.key.allow') }}
                </button>
                <button
                  type="button"
                  @click="floodPolicy = 'deny'"
                  :class="[
                    'flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors',
                    floodPolicy === 'deny'
                      ? 'bg-accent-red/opacity-light text-accent-red border border-accent-red/opacity-medium'
                      : 'text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-secondary',
                  ]"
                >
                  {{ t('dialogs.key.deny') }}
                </button>
              </div>
            </div>
          </div>
          <!-- Actions -->
          <div class="modal-actions">
            <button type="button" class="modal-btn-cancel" @click="handleCancel">
              {{ t('dialogs.key.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="!isValid"
              :class="[
                'flex-1 px-4 py-3 rounded-lg transition-colors font-medium',
                isValid
                  ? 'bg-accent-green/opacity-medium hover:bg-accent-green/opacity-medium border border-accent-green/opacity-heavy text-accent-green'
                  : 'bg-background-mute dark:bg-stroke/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-medium text-content-muted cursor-not-allowed',
              ]"
            >
              {{
                isAddMode ? t('dialogs.key.addType', { type: keyType.type }) : t('dialogs.key.done')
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
