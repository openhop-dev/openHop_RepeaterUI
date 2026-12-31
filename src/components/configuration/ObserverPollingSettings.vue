<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RefreshCw } from '@lucide/vue';
import ApiService, { type ApiResponse } from '@/utils/api';
import type {
  ObserverPollingResponse,
  ObserverPollingSettings as Settings,
} from '@/generated/openapi';
import { hasPollingSnapshot, validCoordinatorUrl } from '@/utils/observerPolling';
import { formatTimestamp } from '@/utils/formatters';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import CopyLabel from '@/components/ui/CopyLabel.vue';
import PollingSwitch from './PollingSwitch.vue';
import Spinner from '@/components/ui/Spinner.vue';

type Action = 'load' | 'reset';
type Snapshot = ObserverPollingResponse['data'];
const props = defineProps<{ editing: boolean; saving: boolean; brokers: string[] }>();

const { t } = useI18n();
const { copy, copied } = useCopyToClipboard();
const hours = [1, 3, 6, 12, 24];
const snapshot = ref<Snapshot>();
const draft = ref<Settings>();
const draftRevision = ref('');
const keys = ref('');
const error = ref<{ action: Action; message: string }>();
const busy = ref<Action | null>(null);
const resetKey = ref('');

const settings = computed(
  () =>
    draft.value && {
      ...draft.value,
      targets: keys.value
        .split('\n')
        .map((key) => key.trim())
        .filter(Boolean),
    },
);
const changed = computed(
  () => JSON.stringify(settings.value) !== JSON.stringify(snapshot.value?.settings),
);

function pollResult(state: string) {
  switch (state) {
    case 'login_timeout':
      return t('settings.ObserverPolling.loginTimeout');
    case 'login_failed':
      // Older repeaters reported login silence as login_failed.
      return t('settings.ObserverPolling.noLoginReply');
    case 'no_reply':
      return t('settings.ObserverPolling.noDataReply');
    case 'send_failed':
      return t('settings.ObserverPolling.sendFailed');
    case 'password_paused':
      return t('settings.ObserverPolling.passwordPaused');
    case 'invalid_envelope':
      return t('settings.ObserverPolling.invalidEnvelope');
    default:
      return state;
  }
}

function lastTime(timestamp: number | null) {
  return timestamp === null ? t('common.never') : formatTimestamp(timestamp);
}

const validCoordinator = computed(() => validCoordinatorUrl(draft.value?.url));

const missingRadio = computed(() => {
  const saved = snapshot.value?.settings.radio;
  return saved && !snapshot.value?.radios.includes(saved) ? saved : '';
});

const validation = computed(() => {
  const s = settings.value;
  if (!s || !snapshot.value) return '';
  if (draftRevision.value !== snapshot.value.revision) {
    return t('settings.ObserverPolling.conflict');
  }
  const { radios } = snapshot.value;
  if ((s.url || s.requests) && !validCoordinator.value) {
    return t('settings.ObserverPolling.needUrl');
  }
  if (s.enabled && (s.broker || !s.url) && !props.brokers.includes(s.broker)) {
    return s.broker
      ? t('settings.ObserverPolling.unavailableBroker')
      : t('settings.ObserverPolling.needBroker');
  }
  if (
    s.enabled &&
    s.radio &&
    s.radio !== snapshot.value.settings.radio &&
    !radios.includes(s.radio)
  ) {
    return t('settings.ObserverPolling.needRadio');
  }
  if (
    !Number.isInteger(s.interval_minutes) ||
    s.interval_minutes < 30 ||
    s.interval_minutes > 1440 ||
    !hours.includes(s.status_hours)
  ) {
    return t('settings.ObserverPolling.scheduleError');
  }
  if (!Number.isInteger(s.limit) || s.limit < 1 || s.limit > 8 || s.targets.length > s.limit) {
    return t('settings.ObserverPolling.limitError');
  }
  if (
    s.targets.some((key) => !/^[a-f0-9]{64}$/i.test(key)) ||
    new Set(s.targets.map((key) => key.toLowerCase())).size !== s.targets.length
  ) {
    return t('settings.ObserverPolling.keyError');
  }
  return '';
});

function discard() {
  if (!snapshot.value) return;
  draft.value = { ...snapshot.value.settings };
  draftRevision.value = snapshot.value.revision;
  keys.value = draft.value.targets.join('\n');
  error.value = undefined;
}

const payload = computed(
  () => settings.value && { revision: draftRevision.value, settings: settings.value },
);

function applySnapshot(data: Snapshot, saved = false) {
  // Refresh live status without rebasing an unsaved draft onto another operator's revision.
  const keepDraft = !saved && changed.value;
  snapshot.value = data;
  if (!keepDraft || !changed.value) discard();
}

async function request(action: Action, send: () => Promise<ApiResponse<Snapshot>>) {
  if (busy.value || props.saving) return;
  busy.value = action;
  error.value = undefined;
  try {
    const response = await send();
    if (!response.success || !hasPollingSnapshot(response.data)) {
      throw new Error(response.error);
    }
    applySnapshot(response.data);
  } catch (e) {
    error.value = {
      action,
      message: (e instanceof Error && e.message) || t('settings.ObserverPolling.failed'),
    };
  } finally {
    busy.value = null;
  }
}

async function resetStop(key: string) {
  if (busy.value || !snapshot.value) return;
  resetKey.value = key;
  const body = { revision: snapshot.value.revision, key };
  await request('reset', () => ApiService.post<Snapshot>('/observer_polling_reset', body));
}

function refresh() {
  return request('load', () => ApiService.get<Snapshot>('/observer_polling'));
}

const serverBrokers = computed(() => snapshot.value?.brokers ?? []);
const pollingBroker = computed(() => {
  if (!draft.value) return undefined;
  return draft.value.enabled ? draft.value.broker : '';
});

const coordinatorInput = ref<HTMLInputElement>();

// Only edits to the destination reset consent. Restoring a saved snapshot
// (including Cancel) must restore the operator's original choices as well.
const coordinatorUrl = computed({
  get: () => draft.value?.url ?? '',
  set(url: string) {
    const s = draft.value;
    if (!s) return;
    if (s.url.replace(/\/+$/, '') !== url.replace(/\/+$/, '')) {
      s.gps = false;
      s.requests = false;
    }
    s.url = url;
  },
});

async function usePreset(broker: string, url: string, replace = false) {
  const s = draft.value;
  if (
    !s ||
    !props.editing ||
    props.saving ||
    busy.value ||
    (!replace && (s.url || s.requests || s.gps || (s.broker && s.broker !== broker))) ||
    !validCoordinatorUrl(url) ||
    !props.brokers.includes(broker)
  )
    return;
  // Choosing a coordinator does not grant it GPS or community request access.
  s.broker = broker;
  s.url = url;
  s.gps = false;
  s.requests = false;
  s.enabled = true;
  await nextTick();
  coordinatorInput.value?.focus();
}

function updateBroker(
  previous: string | undefined,
  next?: string,
  selected = false,
  replacedUrl?: string,
) {
  const s = draft.value;
  if (!s) return;
  // A broker rename can keep its coordinator. Replacing the endpoint
  // must not transfer a preset opt-in to the new host.
  if (replacedUrl && s.url === replacedUrl && s.broker === previous) {
    s.broker = '';
    coordinatorUrl.value = '';
    s.enabled = false;
  } else if (selected && next) {
    s.broker = next;
    s.enabled = true;
  } else if (previous && s.broker === previous) {
    // Never fall back to coordinator matching when a selected broker goes away.
    s.broker = !s.enabled && next ? next : '';
    s.enabled = false;
  }
}

defineExpose({
  payload,
  changed,
  validation,
  busy,
  discard,
  applySnapshot,
  serverBrokers,
  pollingBroker,
  usePreset,
  updateBroker,
});
onMounted(refresh);
</script>

<template>
  <section class="cfg-card min-w-0 space-y-4 p-6 text-ui-label text-content-primary">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="mb-1 cfg-block-title">{{ t('settings.ObserverPolling.title') }}</h3>
        <p class="cfg-section-description">{{ t('settings.ObserverPolling.description') }}</p>
      </div>
      <button
        type="button"
        class="cfg-btn-secondary inline-flex items-center gap-2 min-h-11"
        data-testid="poll-refresh"
        :disabled="!!busy || saving"
        @click="refresh"
      >
        <Spinner v-if="busy === 'load'" size="sm" color="current" />
        <RefreshCw v-else class="size-4" aria-hidden="true" />
        {{ t('settings.ObserverPolling.refresh') }}
      </button>
    </div>
    <p v-if="error?.action === 'load'" class="notice-error" role="alert">{{ error.message }}</p>
    <template v-if="snapshot && draft">
      <div v-if="editing" class="flex items-start gap-3">
        <PollingSwitch
          v-model="draft.enabled"
          data-testid="poll-enabled"
          :disabled="!!busy || saving"
          :label="t('settings.ObserverPolling.enable')"
        />
        <div>
          <span class="text-sm font-medium">{{ t('settings.ObserverPolling.enable') }}</span>
          <p class="mt-0.5 text-xs text-content-secondary dark:text-content-muted">
            {{ t('settings.ObserverPolling.warning') }}
          </p>
        </div>
      </div>
      <fieldset
        v-if="editing && draft.enabled"
        class="min-w-0 space-y-4"
        :disabled="!!busy || saving"
      >
        <div class="grid grid-cols-1 items-end gap-4 lg:grid-cols-3">
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.url') }}
            <input
              ref="coordinatorInput"
              v-model.trim="coordinatorUrl"
              name="url"
              type="url"
              :placeholder="t('settings.ObserverPolling.local')"
              class="cfg-input mt-1 min-h-11"
            />
          </label>
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.broker') }}
            <select v-model="draft.broker" name="broker" class="cfg-select mt-1 min-h-11">
              <option value="">
                {{
                  draft.url
                    ? t('settings.ObserverPolling.auto')
                    : t('settings.ObserverPolling.chooseBroker')
                }}
              </option>
              <option v-for="broker in brokers" :key="broker" :value="broker">
                {{ broker }}
              </option>
            </select>
          </label>
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.radio') }}
            <select
              v-model="draft.radio"
              name="radio"
              class="cfg-select mt-1 min-h-11"
              aria-describedby="poll-radio-help"
            >
              <option value="">{{ t('settings.ObserverPolling.allRadios') }}</option>
              <option v-if="missingRadio" :value="missingRadio" disabled>
                {{ t('settings.ObserverPolling.removedRadio', { radio: missingRadio }) }}
              </option>
              <option v-for="radio in snapshot.radios" :key="radio" :value="radio">
                {{ radio }}
              </option>
            </select>
          </label>
        </div>
        <p id="poll-radio-help" class="cfg-section-description">
          {{ t('settings.ObserverPolling.radioHelp') }}
        </p>
        <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-3">
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.interval') }}
            <input
              v-model.number="draft.interval_minutes"
              type="number"
              name="interval_minutes"
              min="30"
              max="1440"
              class="cfg-input mt-1 min-h-11"
            />
          </label>
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.status') }}
            <select
              v-model="draft.status_hours"
              name="status_hours"
              class="cfg-select mt-1 min-h-11"
            >
              <option v-for="value in hours" :key="value" :value="value">{{ value }}</option>
            </select>
          </label>
          <label class="min-w-0">
            {{ t('settings.ObserverPolling.limit') }}
            <input
              v-model.number="draft.limit"
              type="number"
              name="limit"
              min="1"
              max="8"
              class="cfg-input mt-1 min-h-11"
            />
          </label>
        </div>
        <div class="flex flex-wrap gap-x-6">
          <label class="flex min-h-11 items-center gap-2">
            <input
              v-model="draft.requests"
              name="requests"
              type="checkbox"
              :disabled="!validCoordinator && !draft.requests"
            />
            {{ t('settings.ObserverPolling.requests') }}
          </label>
          <label class="flex min-h-11 items-center gap-2">
            <input v-model="draft.gps" name="gps" type="checkbox" />
            {{ t('settings.ObserverPolling.gps') }}
          </label>
        </div>
        <label class="block">
          {{ t('settings.ObserverPolling.targets') }}
          <textarea
            v-model="keys"
            name="targets"
            rows="3"
            spellcheck="false"
            class="cfg-input mt-1 font-mono break-all"
            aria-describedby="poll-keys-help"
          />
        </label>
        <p id="poll-keys-help" class="cfg-section-description">
          {{ t('settings.ObserverPolling.hint') }}
        </p>
      </fieldset>
      <p v-if="editing && validation" class="notice-warning" role="alert">{{ validation }}</p>
      <p
        v-if="missingRadio && draft.radio === missingRadio && draft.enabled"
        class="notice-warning break-words"
        role="status"
      >
        {{ t('settings.ObserverPolling.radioFallback', { radio: missingRadio }) }}
      </p>
      <div class="flex flex-wrap items-center gap-2" role="status">
        <span class="pill-neutral max-w-full whitespace-normal">{{ snapshot.state }}</span>
        {{ snapshot.detail }}
      </div>
      <template v-if="snapshot.settings.enabled && draft.enabled">
        <div v-if="snapshot.active_broker || snapshot.poll_key" class="space-y-2">
          <p v-if="snapshot.active_broker">
            {{ t('settings.ObserverPolling.active', { broker: snapshot.active_broker }) }}
          </p>
          <div v-if="snapshot.poll_key" class="flex flex-wrap items-center gap-2">
            <span>{{ t('settings.ObserverPolling.key') }}</span>
            <code class="min-w-0 select-all break-all">{{ snapshot.poll_key }}</code>
            <button
              type="button"
              class="cfg-btn-secondary min-h-11"
              @click="copy(snapshot.poll_key)"
            >
              <CopyLabel :copied="copied" />
            </button>
          </div>
        </div>
        <section class="cfg-section space-y-3">
          <h3 class="cfg-block-title">{{ t('settings.ObserverPolling.targetStatus') }}</h3>
          <p v-if="!snapshot.targets.length" class="cfg-section-description">
            {{ t('settings.ObserverPolling.emptyTargets') }}
          </p>
          <article
            v-for="target in snapshot.targets"
            :key="target.key"
            data-testid="poll-target"
            class="space-y-2 border-t border-stroke-subtle pt-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="max-w-full whitespace-normal break-words"
                :class="
                  ['admin_stop', 'password_paused', 'invalid_envelope'].includes(target.state)
                    ? 'pill-amber'
                    : 'pill-neutral'
                "
                >{{ pollResult(target.state) }}</span
              >
              <span>{{
                target.requested
                  ? t('settings.ObserverPolling.requested')
                  : t('settings.ObserverPolling.manual')
              }}</span>
              <span v-if="target.role">· {{ target.role }}</span>
              <code class="min-w-0 select-all break-all">{{ target.key }}</code>
            </div>
            <div class="flex flex-wrap gap-x-5 gap-y-1 text-content-secondary">
              <span>{{
                t('settings.ObserverPolling.attempt', { time: lastTime(target.last_attempt) })
              }}</span>
              <span>{{
                t('settings.ObserverPolling.success', { time: lastTime(target.last_ok) })
              }}</span>
              <span>{{ t('settings.ObserverPolling.misses', { count: target.misses }) }}</span>
            </div>
            <p v-if="target.state === 'password_paused'" class="cfg-section-description">
              {{ t('settings.ObserverPolling.passwordPausedHelp') }}
            </p>
            <div v-if="target.state === 'admin_stop'" class="flex flex-wrap items-center gap-2">
              <p
                v-if="error?.action === 'reset' && resetKey === target.key"
                class="notice-error w-full"
                role="alert"
              >
                {{ error.message }}
              </p>
              <span>{{ t('settings.ObserverPolling.fixAccess') }}</span>
              <button
                type="button"
                :disabled="!!busy || saving"
                class="cfg-btn-secondary min-h-11 inline-flex items-center gap-2"
                @click="resetStop(target.key)"
              >
                <Spinner
                  v-if="busy === 'reset' && resetKey === target.key"
                  size="sm"
                  color="current"
                />
                {{ t('settings.ObserverPolling.clearStop') }}
              </button>
            </div>
          </article>
        </section>
        <section data-testid="poll-history" class="cfg-section space-y-3">
          <h3 class="cfg-block-title">{{ t('settings.ObserverPolling.history') }}</h3>
          <p v-if="!snapshot.history.length" class="cfg-section-description">
            {{ t('settings.ObserverPolling.emptyHistory') }}
          </p>
          <ul v-else class="max-h-80 overflow-y-auto divide-y divide-stroke-subtle">
            <li
              v-for="(event, index) in snapshot.history"
              :key="index"
              class="flex flex-wrap items-center gap-x-4 gap-y-1 py-2"
            >
              <span>{{ formatTimestamp(event.at) }}</span>
              <span class="pill-neutral max-w-full whitespace-normal break-words">{{
                pollResult(event.state)
              }}</span>
              <span>{{ event.method }}</span>
              <span v-if="event.radio" class="min-w-0 break-all">{{
                t('settings.ObserverPolling.pollRadio', { radio: event.radio })
              }}</span>
              <span v-if="event.battery_mv != null">{{ event.battery_mv / 1000 }} V</span>
              <span v-if="event.temperature_c != null">{{ event.temperature_c }} °C</span>
              <span v-if="event.rssi != null">{{
                t('settings.ObserverPolling.rssi', { value: event.rssi })
              }}</span>
              <span v-if="event.snr != null">{{
                t('settings.ObserverPolling.snr', { value: event.snr })
              }}</span>
              <code class="min-w-0 select-all break-all">{{ event.key }}</code>
            </li>
          </ul>
        </section>
      </template>
    </template>
  </section>
</template>
