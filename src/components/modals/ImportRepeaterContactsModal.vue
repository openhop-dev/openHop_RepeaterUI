<script setup lang="ts">
import { computed, type ComputedRef, ref, watch, nextTick } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';

const { t } = useI18n();
const localText = (key: string, params: Record<string, string | number> = {}) =>
  computed(() => t(key, params));

defineOptions({ name: 'ImportRepeaterContactsModal' });

const ALLOWED_TYPES = ['companion', 'repeater', 'room_server', 'sensor'] as const;
type ContactType = (typeof ALLOWED_TYPES)[number];

const RECENCY_PRESETS = computed(
  () =>
    [
      { label: t('dialogs.importRepeaterContacts.allTime'), value: null as number | null },
      { label: t('dialogs.importRepeaterContacts.last24Hours'), value: 24 },
      { label: t('dialogs.importRepeaterContacts.last7Days'), value: 168 },
      { label: t('dialogs.importRepeaterContacts.last30Days'), value: 720 },
      { label: t('dialogs.importRepeaterContacts.custom'), value: 'custom' as const },
    ] as const,
);

const RECENCY_PRESETS_ONLY = computed(() => RECENCY_PRESETS.value.slice(0, 4));

type RecencyChoice = number | null | 'custom';

interface Props {
  isOpen: boolean;
  companionName: string;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  close: [];
  imported: [count: number];
}>();

const loading = ref(false);
const errorMessage = ref<string | ComputedRef<string> | null>(null);

const allTypes = ref(true);
const selectedTypes = ref<ContactType[]>([]);
const recencyPreset = ref<RecencyChoice>(null);
const customHours = ref<number | ''>('');
const limit = ref<number | ''>('');
const customHoursInputRef = ref<HTMLInputElement | null>(null);
const firstFocusRef = ref<HTMLInputElement | null>(null);

function getHours(): number | undefined {
  const preset = recencyPreset.value;
  if (preset === null || preset === 'custom') {
    if (preset === 'custom') {
      const h = customHours.value;
      if (h === '' || h === null) return undefined;
      const n = Number(h);
      return Number.isInteger(n) && n >= 1 ? n : undefined;
    }
    return undefined;
  }
  return preset;
}

function getLimit(): number | undefined {
  const l = limit.value;
  if (l === '' || l === null) return undefined;
  const n = Number(l);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

function resetForm() {
  allTypes.value = true;
  selectedTypes.value = [];
  recencyPreset.value = null;
  customHours.value = '';
  limit.value = '';
  errorMessage.value = null;
}

watch(
  () => props.isOpen,
  (open) => {
    if (open) {
      resetForm();
      nextTick(() => {
        firstFocusRef.value?.focus();
      });
    }
  },
);

watch(recencyPreset, (val) => {
  if (val === 'custom') {
    nextTick(() => {
      customHoursInputRef.value?.focus();
    });
  }
});

const summaryText = computed(() => {
  const typeStr = allTypes.value
    ? t('dialogs.importRepeaterContacts.allTypes')
    : selectedTypes.value
        .map((type) => t('dialogs.importRepeaterContacts.types.' + type))
        .join(', ');
  let recencyStr: string;
  const preset = recencyPreset.value;
  if (preset === null) recencyStr = t('dialogs.importRepeaterContacts.summaryAllTime');
  else if (preset === 'custom') {
    const h = getHours();
    recencyStr =
      h !== undefined
        ? t('dialogs.importRepeaterContacts.summaryHours', { hours: h })
        : t('dialogs.importRepeaterContacts.summaryCustom');
  } else if (preset === 24) recencyStr = t('dialogs.importRepeaterContacts.summaryLast24Hours');
  else if (preset === 168) recencyStr = t('dialogs.importRepeaterContacts.summaryLast7Days');
  else if (preset === 720) recencyStr = t('dialogs.importRepeaterContacts.summaryLast30Days');
  else recencyStr = t('dialogs.importRepeaterContacts.summaryAllTime');
  const limitVal = getLimit();
  const limitStr =
    limitVal !== undefined
      ? t('dialogs.importRepeaterContacts.summaryLimit', { count: limitVal })
      : t('dialogs.importRepeaterContacts.summaryNoLimit');
  return t('dialogs.importRepeaterContacts.summary', {
    types: typeStr,
    recency: recencyStr,
    limit: limitStr,
  });
});

function validate(): string | ComputedRef<string> | null {
  if (recencyPreset.value === 'custom') {
    const hours = getHours();
    if (hours === undefined || hours < 1) {
      return localText('dialogs.importRepeaterContacts.customRecencyMustBeAtLeast1');
    }
  }
  const lim = getLimit();
  if (limit.value !== '' && (lim === undefined || lim < 1)) {
    return localText('dialogs.importRepeaterContacts.limitMustBeAtLeast1');
  }
  if (!allTypes.value && selectedTypes.value.length === 0) {
    return localText('dialogs.importRepeaterContacts.selectAtLeastOneContactTypeOr');
  }
  if (!allTypes.value) {
    const invalid = selectedTypes.value.filter((t) => !ALLOWED_TYPES.includes(t));
    if (invalid.length > 0)
      return localText('dialogs.importRepeaterContacts.invalidType', { types: invalid.join(', ') });
  }
  return null;
}

async function submit() {
  errorMessage.value = null;
  const err = validate();
  if (err) {
    errorMessage.value = err;
    return;
  }

  const body: {
    companion_name: string;
    contact_types?: string[];
    hours?: number;
    limit?: number;
  } = {
    companion_name: props.companionName,
  };

  if (!allTypes.value && selectedTypes.value.length > 0) {
    body.contact_types = [...selectedTypes.value];
  }

  const hours = getHours();
  if (hours !== undefined) body.hours = hours;

  const lim = getLimit();
  if (lim !== undefined) body.limit = lim;

  loading.value = true;
  try {
    const response = await ApiService.importRepeaterContacts(body);
    if (response.success && response.data) {
      emit('imported', response.data.imported);
      emit('close');
    } else {
      errorMessage.value =
        response.error || localText('dialogs.importRepeaterContacts.importFailed');
    }
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : localText('dialogs.importRepeaterContacts.importFailed');
  } finally {
    loading.value = false;
  }
}

const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.isOpen),
  dialog,
  () => {
    if (!loading.value) emit('close');
  },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="isOpen" class="modal-backdrop z-[350]!" @click.self="emit('close')">
      <div
        ref="dialog"
        role="dialog"
        aria-describedby="import-modal-description"
        class="dialog-shell bg-white dark:bg-surface-elevated backdrop-blur-xl border border-stroke-subtle dark:border-white/opacity-light rounded-[15px] p-6 max-w-lg w-full max-h-[90dvh] overflow-y-auto"
      >
        <h2 class="text-xl font-bold text-content-primary mb-4">
          {{ t('dialogs.importRepeaterContacts.importRepeaterContacts') }}
        </h2>
        <div class="dialog-scroll">
          <p
            id="import-modal-description"
            class="text-content-secondary dark:text-content-muted text-sm mb-4"
          >
            {{ t('dialogs.importRepeaterContacts.seed') }} <strong>{{ companionName }}</strong>
            {{ t('dialogs.importRepeaterContacts.withContactsFromTheRepeaterSAdverts') }}
          </p>

          <!-- Contact types -->
          <div class="mb-4">
            <label
              class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
            >
              {{ t('dialogs.importRepeaterContacts.contactTypes') }}
            </label>
            <label class="flex items-center gap-2 mb-2">
              <input
                ref="firstFocusRef"
                v-model="allTypes"
                type="checkbox"
                class="rounded border-stroke-subtle dark:border-stroke/opacity-medium text-primary focus:ring-primary/opacity-heavy"
              />
              <span class="text-content-primary text-sm">{{
                t('dialogs.importRepeaterContacts.allTypes')
              }}</span>
            </label>
            <p v-if="allTypes" class="text-content-muted text-xs mb-2">
              {{ t('dialogs.importRepeaterContacts.uncheckToFilterByTypeRepeaterCompanion') }}
            </p>
            <div v-if="!allTypes" class="flex flex-wrap gap-3 ml-6">
              <label v-for="type in ALLOWED_TYPES" :key="type" class="flex items-center gap-2">
                <input
                  v-model="selectedTypes"
                  type="checkbox"
                  :value="type"
                  class="rounded border-stroke-subtle dark:border-stroke/opacity-medium text-primary focus:ring-primary/opacity-heavy"
                />
                <span class="text-content-primary text-sm capitalize">{{
                  t('dialogs.importRepeaterContacts.types.' + type)
                }}</span>
              </label>
            </div>
          </div>

          <!-- Recency -->
          <div class="border-t border-stroke-subtle dark:border-white/opacity-light pt-4 mt-4 mb-4">
            <label
              class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
            >
              {{ t('dialogs.importRepeaterContacts.recency') }}
            </label>
            <div class="flex flex-wrap gap-3 mb-2">
              <label
                v-for="preset in RECENCY_PRESETS_ONLY"
                :key="preset.label"
                class="flex items-center gap-2"
              >
                <input
                  v-model="recencyPreset"
                  type="radio"
                  :value="preset.value"
                  class="border-stroke-subtle dark:border-stroke/opacity-medium text-primary focus:ring-primary/opacity-heavy"
                />
                <span class="text-content-primary text-sm">{{ preset.label }}</span>
              </label>
            </div>
            <div class="flex flex-wrap items-center gap-2 mt-2">
              <label class="flex items-center gap-2">
                <input
                  v-model="recencyPreset"
                  type="radio"
                  value="custom"
                  class="border-stroke-subtle dark:border-stroke/opacity-medium text-primary focus:ring-primary/opacity-heavy"
                />
                <span class="text-content-primary text-sm">{{
                  t('dialogs.importRepeaterContacts.custom')
                }}</span>
              </label>
              <input
                v-if="recencyPreset === 'custom'"
                ref="customHoursInputRef"
                v-model.number="customHours"
                type="number"
                min="1"
                :placeholder="t('dialogs.importRepeaterContacts.placeholderEG48')"
                class="w-24 bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-lg px-3 py-1.5 text-content-primary text-sm placeholder-content-muted dark:placeholder-content-muted focus:outline-none focus:border-primary/opacity-heavy"
              />
              <span v-if="recencyPreset === 'custom'" class="text-content-muted text-sm">{{
                t('dialogs.importRepeaterContacts.hours')
              }}</span>
            </div>
          </div>

          <!-- Limit -->
          <div class="border-t border-stroke-subtle dark:border-white/opacity-light pt-4 mt-4 mb-4">
            <label
              class="block text-content-secondary dark:text-content-primary/opacity-heavy text-sm mb-2"
            >
              {{ t('dialogs.importRepeaterContacts.maxContactsOptional') }}
            </label>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-content-muted text-sm">{{
                t('dialogs.importRepeaterContacts.importAtMost')
              }}</span>
              <input
                v-model.number="limit"
                type="number"
                inputmode="numeric"
                min="1"
                :placeholder="t('dialogs.importRepeaterContacts.placeholderNoLimit')"
                class="w-32 bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-lg px-3 py-2 text-content-primary placeholder-content-muted dark:placeholder-content-muted focus:outline-none focus:border-primary/opacity-heavy"
              />
              <span class="text-content-muted text-sm">{{
                t('dialogs.importRepeaterContacts.contacts')
              }}</span>
            </div>
            <p class="text-content-muted text-xs mt-1">
              {{ t('dialogs.importRepeaterContacts.leaveEmptyForNoCapServerCaps') }}
            </p>
          </div>

          <!-- Error -->
          <div
            v-if="errorMessage"
            role="alert"
            class="mb-4 p-3 rounded-lg bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border border-accent-red/opacity-medium text-accent-red text-sm"
          >
            {{ errorMessage }}
          </div>

          <p v-if="!errorMessage" class="text-content-muted text-sm mb-4">
            {{ summaryText }}
          </p>
        </div>
        <div class="flex justify-end gap-3">
          <button
            type="button"
            :disabled="loading"
            class="px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg transition-colors disabled:opacity-50"
            @click="emit('close')"
          >
            {{ t('dialogs.importRepeaterContacts.cancel') }}
          </button>
          <button type="button" :disabled="loading" class="btn-primary" @click="submit">
            {{ loading ? 'Importing…' : 'Import' }}
          </button>
        </div>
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
