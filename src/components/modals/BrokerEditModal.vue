<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import PollingSwitch from '@/components/configuration/PollingSwitch.vue';
import { canPollThrough } from '@/utils/observerPolling';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const ALL_PACKET_TYPES = [
  'REQ',
  'RESPONSE',
  'TXT_MSG',
  'ACK',
  'ADVERT',
  'GRP_TXT',
  'GRP_DATA',
  'ANON_REQ',
  'PATH',
  'TRACE',
  'MULTIPART',
  'CONTROL',
  'RAW_CUSTOM',
];

interface Broker {
  _id: number;
  enabled: boolean;
  name: string;
  host: string;
  port: number;
  format: string;
  audience?: string;
  use_jwt_auth?: boolean;
  username?: string;
  password?: string;
  disallowedInput?: string[];
  transport: string;
  base_topic?: string;
  retain_status: boolean;
  neighbors: boolean;
  tls: { enabled?: boolean; insecure?: boolean };
  previous_name?: string;
}

// The repeater sends stored broker passwords as this placeholder.
const REDACTED_PASSWORD = '*** REDACTED ***';

interface Props {
  show: boolean;
  broker: Broker | null;
  isNew: boolean;
  pollingBroker?: string;
}

interface Emits {
  (e: 'done', data: Broker, selected?: boolean): void;
  (e: 'cancel'): void;
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

function cloneBroker(b: Broker): Broker {
  return { ...b, tls: { ...b.tls }, disallowedInput: [...(b.disallowedInput ?? [])] };
}

const draft = ref<Broker>({
  _id: 0,
  enabled: true,
  name: '',
  host: '',
  port: 443,
  format: 'letsmesh',
  use_jwt_auth: false,
  transport: 'websockets',
  disallowedInput: [],
  retain_status: false,
  neighbors: false,
  tls: { enabled: true, insecure: false },
});

const passwordWasRedacted = ref(false);
const pollingChoice = ref<boolean>();
const eligible = computed(() => canPollThrough(draft.value));
const selected = computed({
  get: () =>
    eligible.value &&
    (pollingChoice.value ?? (!!props.pollingBroker && props.pollingBroker === props.broker?.name)),
  set: (value: boolean) => {
    pollingChoice.value = value;
  },
});

watch(
  () => props.broker,
  (b) => {
    if (b) draft.value = cloneBroker(b);
    pollingChoice.value = undefined;
    passwordWasRedacted.value = false;
  },
  { immediate: true },
);

const draftIsValid = computed(() => {
  const d = draft.value;
  return (
    d.name.trim() !== '' &&
    d.host.trim() !== '' &&
    d.port >= 1 &&
    d.port <= 65535 &&
    (!d.use_jwt_auth || (d.audience?.trim() ?? '') !== '')
  );
});

function onHostChange() {
  const d = draft.value;
  if (!d.audience || d.audience === d.host) d.audience = d.host;
}

function toggleDisallowed(type: string) {
  if (!draft.value.disallowedInput) draft.value.disallowedInput = [];
  const idx = draft.value.disallowedInput.indexOf(type);
  if (idx === -1) draft.value.disallowedInput.push(type);
  else draft.value.disallowedInput.splice(idx, 1);
}

// Clear the placeholder on focus so typing replaces it; restore it if left blank.
function onPasswordFocus() {
  if (draft.value.password === REDACTED_PASSWORD) {
    passwordWasRedacted.value = true;
    draft.value.password = '';
  }
}

function onPasswordBlur() {
  if (passwordWasRedacted.value && !draft.value.password) {
    draft.value.password = REDACTED_PASSWORD;
  }
}

function handleDone() {
  onPasswordBlur();
  if (!draftIsValid.value) return false;
  emit('done', cloneBroker(draft.value), selected.value);
  return true;
}

// Saving from the navigation guard must use the modal's actual draft too.
defineExpose({ handleDone });

function handleCancel() {
  emit('cancel');
}

const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.show && !!props.broker),
  dialog,
  handleCancel,
);
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
      <div v-if="show && broker" class="modal-backdrop ui-dialog-backdrop" @click.self="handleCancel()">
        <div
          ref="dialog"
          class="dialog-shell modal-card max-w-2xl w-full overflow-y-auto ui-dialog ui-dialog-padding"
          role="dialog"
          aria-modal="true"
          :aria-label="
            isNew ? t('dialogs.brokerEdit.addBroker') : t('dialogs.brokerEdit.editBroker')
          "
        >
          <!-- Header -->
          <div class="flex items-center justify-between mb-7 ui-dialog-header">
            <div>
              <h3 class="text-content-primary ui-dialog-title">
                {{ isNew ? t('dialogs.brokerEdit.addBroker') : t('dialogs.brokerEdit.editBroker') }}
              </h3>
              <p class="text-content-secondary dark:text-content-muted text-sm mt-1">
                {{
                  isNew
                    ? t('dialogs.brokerEdit.configureANewMqttBroker')
                    : t('dialogs.brokerEdit.editing', {
                        name: broker.name || t('dialogs.brokerEdit.unnamed'),
                      })
                }}
              </p>
            </div>
            <button
              @click="handleCancel"
              class="text-content-secondary dark:text-white/60 hover:text-content-primary dark:hover:text-white transition-colors ui-icon-button"
              :aria-label="t('dialogs.brokerEdit.closeAction')"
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

          <!-- Form -->
          <form data-dialog-form @submit.prevent="handleDone" class="modal-form">
            <div class="dialog-scroll space-y-4">
              <!-- Name (full width) -->
              <div>
                <label class="modal-field-label">
                  {{ t('dialogs.brokerEdit.name') }} <span class="text-accent-red">*</span>
                </label>
                <input
                  v-model="draft.name"
                  type="text"
                  :placeholder="t('dialogs.brokerEdit.placeholderBrokerName')"
                  class="modal-input"
                />
              </div>

              <!-- Row: Format (left) | Enabled (right) -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 items-end">
                <div>
                  <label class="modal-field-label">
                    {{ t('dialogs.brokerEdit.format') }} <span class="text-accent-red">*</span>
                  </label>
                  <!-- The first three values belong to the MC2MQTT (MeshCoreToMQTT)
                     protocol family - all share the canonical topic
                     `meshcore/{IATA}/{PUBLIC_KEY}/...`. They differ only in
                     name flavor for downstream ingest pipelines. The legacy
                     `mqtt` value speaks an operator-defined custom topic. The
                     option list mirrors `MC2MQTT_FORMATS` in
                     `repeater/data_acquisition/mqtt_handler.py:99`. -->
                  <select v-model="draft.format" class="modal-select">
                    <option value="meshcoretomqtt">Meshcoretomqtt</option>
                    <option value="letsmesh">Letsmesh</option>
                    <option value="waev">Waev</option>
                    <option value="mqtt">openHop</option>
                  </select>
                </div>
                <div class="flex items-center gap-3 pb-1.5">
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="!!draft.enabled"
                    :aria-label="t('dialogs.brokerEdit.enabled')"
                    @click="draft.enabled = !draft.enabled"
                    class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                      :class="
                        draft.enabled
                          ? 'bg-primary'
                          : 'bg-background-mute dark:bg-white/opacity-subtle'
                      "
                    >
                      <span
                        class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                        :class="draft.enabled ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </span>
                  </button>
                  <span class="text-sm font-medium text-content-primary">{{
                    t('dialogs.brokerEdit.enabled')
                  }}</span>
                </div>
              </div>

              <!-- Base Topic — left column only, shown when format = mqtt -->
              <div v-if="draft.format === 'mqtt'" class="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label class="modal-field-label">
                    {{ t('dialogs.brokerEdit.mqttBaseTopic') }}
                    <span class="font-normal text-content-muted/opacity-heavy ml-1">{{
                      t('dialogs.brokerEdit.eGMeshcoreRepeater')
                    }}</span>
                  </label>
                  <input
                    v-model="draft.base_topic"
                    placeholder="meshcore/repeater"
                    class="modal-input"
                  />
                </div>
                <div></div>
              </div>

              <!-- Row: Transport (left) | JWT Auth toggle (right) -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 items-end">
                <div>
                  <label class="modal-field-label">
                    {{ t('dialogs.brokerEdit.transport') }} <span class="text-accent-red">*</span>
                  </label>
                  <select v-model="draft.transport" class="modal-select">
                    <option value="websockets">Websockets</option>
                    <option value="tcp">TCP</option>
                  </select>
                </div>
                <div class="flex items-center gap-3 pb-1.5">
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="!!draft.use_jwt_auth"
                    :aria-label="t('dialogs.brokerEdit.useJwtAuth')"
                    @click="draft.use_jwt_auth = !draft.use_jwt_auth"
                    class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                      :class="
                        draft.use_jwt_auth
                          ? 'bg-primary'
                          : 'bg-background-mute dark:bg-white/opacity-subtle'
                      "
                    >
                      <span
                        class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                        :class="draft.use_jwt_auth ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </span>
                  </button>
                  <span class="text-sm font-medium text-content-primary">{{
                    t('dialogs.brokerEdit.useJwtAuth')
                  }}</span>
                </div>
              </div>

              <!-- Rows: Host+Port (left) | Audience/Username + Password (right) — single grid to prevent height shifts -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-0">
                <!-- Host -->
                <div>
                  <label class="modal-field-label">
                    {{ t('dialogs.brokerEdit.host') }} <span class="text-accent-red">*</span>
                  </label>
                  <input
                    v-model="draft.host"
                    type="text"
                    placeholder="mqtt.myserver.com"
                    @blur="onHostChange"
                    class="modal-input font-mono"
                  />
                </div>

                <!-- Audience or Username -->
                <div>
                  <template v-if="draft.use_jwt_auth">
                    <label class="modal-field-label">
                      {{ t('dialogs.brokerEdit.audience') }} <span class="text-accent-red">*</span>
                      <span class="font-normal text-content-muted/opacity-heavy ml-1">{{
                        t('dialogs.brokerEdit.usuallySameAsHost')
                      }}</span>
                    </label>
                    <input
                      v-model="draft.audience"
                      type="text"
                      placeholder="mqtt.myserver.com"
                      class="modal-input font-mono"
                    />
                  </template>
                  <template v-else>
                    <label class="modal-field-label">
                      {{ t('dialogs.brokerEdit.username') }}
                      <span class="font-normal text-content-muted/opacity-heavy ml-1">{{
                        t('dialogs.brokerEdit.blankAnonymous')
                      }}</span>
                    </label>
                    <input type="text" autocomplete="username" class="hidden" />
                    <input
                      autocomplete="username"
                      v-model="draft.username"
                      type="text"
                      :placeholder="t('dialogs.brokerEdit.placeholderUsername')"
                      class="modal-input"
                    />
                  </template>
                </div>

                <!-- Port -->
                <div>
                  <label class="modal-field-label">
                    {{ t('dialogs.brokerEdit.port') }} <span class="text-accent-red">*</span>
                    <span class="font-normal text-content-muted/opacity-heavy ml-1"
                      >(443 WS, 1883 TCP)</span
                    >
                  </label>
                  <input
                    v-model.number="draft.port"
                    type="number"
                    min="0"
                    max="65535"
                    class="modal-input font-mono"
                  />
                </div>

                <!-- Password: always in DOM so grid row height never changes; invisible when JWT auth is on -->
                <div
                  :class="draft.use_jwt_auth ? 'invisible pointer-events-none' : ''"
                  :aria-hidden="draft.use_jwt_auth ? 'true' : undefined"
                >
                  <label class="modal-field-label">{{ t('dialogs.brokerEdit.password') }}</label>
                  <input type="password" autocomplete="current-password" class="hidden" />
                  <input
                    autocomplete="new-password"
                    v-model="draft.password"
                    type="password"
                    readonly
                    onfocus="this.removeAttribute('readonly')"
                    onblur="this.setAttribute('readonly', true)"
                    :placeholder="
                      passwordWasRedacted
                        ? t('dialogs.brokerEdit.leaveBlankToKeepTheSavedPassword')
                        : ''
                    "
                    @focus="onPasswordFocus"
                    @blur="onPasswordBlur"
                    class="modal-input"
                  />
                </div>
              </div>

              <!-- Row: Retain Status (left) | TLS + Insecure (right) -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 items-center pt-4">
                <div class="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="!!draft.retain_status"
                    :aria-label="t('dialogs.brokerEdit.retainStatus')"
                    @click="draft.retain_status = !draft.retain_status"
                    class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                      :class="
                        draft.retain_status
                          ? 'bg-primary'
                          : 'bg-background-mute dark:bg-white/opacity-subtle'
                      "
                    >
                      <span
                        class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                        :class="draft.retain_status ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </span>
                  </button>
                  <div>
                    <span class="text-sm font-medium text-content-primary">{{
                      t('dialogs.brokerEdit.retainStatus')
                    }}</span>
                    <span class="text-xs text-content-muted/opacity-heavy ml-1">{{
                      t('dialogs.brokerEdit.mqttRetained')
                    }}</span>
                  </div>
                </div>
                <div class="flex items-center gap-6">
                  <div class="flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      :aria-checked="!!draft.tls.enabled"
                      :aria-label="t('dialogs.brokerEdit.tls')"
                      @click="draft.tls.enabled = !draft.tls.enabled"
                      class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                    >
                      <span
                        aria-hidden="true"
                        class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                        :class="
                          draft.tls.enabled
                            ? 'bg-primary'
                            : 'bg-background-mute dark:bg-white/opacity-subtle'
                        "
                      >
                        <span
                          class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                          :class="draft.tls.enabled ? 'translate-x-4' : 'translate-x-0'"
                        />
                      </span>
                    </button>
                    <span class="text-sm font-medium text-content-primary">TLS</span>
                  </div>
                  <div class="flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      :aria-checked="!!draft.tls.insecure"
                      :aria-label="t('dialogs.brokerEdit.insecure')"
                      @click="draft.tls.insecure = !draft.tls.insecure"
                      class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                    >
                      <span
                        aria-hidden="true"
                        class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                        :class="
                          draft.tls.insecure
                            ? 'bg-primary'
                            : 'bg-background-mute dark:bg-white/opacity-subtle'
                        "
                      >
                        <span
                          class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                          :class="draft.tls.insecure ? 'translate-x-4' : 'translate-x-0'"
                        />
                      </span>
                    </button>
                    <span class="text-sm font-medium text-content-primary">{{
                      t('dialogs.brokerEdit.insecure')
                    }}</span>
                  </div>
                </div>
              </div>

              <!-- Publish Neighbours — per-broker opt-in for the "neighbors" topic.
                 Off by default on purpose: the topic is not part of every
                 MC2MQTT deployment's contract and a broker that rejects an
                 unexpected topic drops the connection. -->
              <div class="flex items-start gap-3">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="!!draft.neighbors"
                  :aria-label="t('dialogs.brokerEdit.publishNeighbours')"
                  @click="draft.neighbors = !draft.neighbors"
                  class="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded focus:outline-none"
                >
                  <span
                    aria-hidden="true"
                    class="relative inline-flex h-5 w-9 rounded-full transition-colors"
                    :class="
                      draft.neighbors
                        ? 'bg-primary'
                        : 'bg-background-mute dark:bg-white/opacity-subtle'
                    "
                  >
                    <span
                      class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
                      :class="draft.neighbors ? 'translate-x-4' : 'translate-x-0'"
                    />
                  </span>
                </button>
                <div>
                  <span class="text-sm font-medium text-content-primary">{{
                    t('dialogs.brokerEdit.publishNeighbours')
                  }}</span>
                  <span class="text-xs text-content-muted/opacity-heavy ml-1">{{
                    t('dialogs.brokerEdit.neighborsTopic')
                  }}</span>
                  <p class="text-xs text-content-secondary dark:text-content-muted mt-0.5">
                    {{ t('dialogs.brokerEdit.periodicallyPublishesThisNodeSZeroHop') }}
                  </p>
                </div>
              </div>

              <div v-if="pollingBroker !== undefined" class="flex items-start gap-3">
                <PollingSwitch
                  v-model="selected"
                  data-testid="broker-polling"
                  :disabled="!eligible"
                  :label="t('settings.ObserverPolling.useBroker')"
                />
                <div>
                  <span class="text-sm font-medium text-content-primary">
                    {{ t('settings.ObserverPolling.useBroker') }}
                  </span>
                  <p class="text-xs text-content-secondary dark:text-content-muted mt-0.5">
                    {{
                      eligible
                        ? t('settings.ObserverPolling.brokerHelp')
                        : t('settings.ObserverPolling.notEligible')
                    }}
                  </p>
                </div>
              </div>

              <!-- Block Packet Types (full width) -->
              <div>
                <label class="modal-field-label">
                  {{ t('dialogs.brokerEdit.blockPacketTypes') }}
                  <span
                    class="text-content-secondary dark:text-content-muted font-normal text-xs ml-1"
                    >{{ t('dialogs.brokerEdit.preventPublishingToBroker') }}</span
                  >
                </label>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="type in ALL_PACKET_TYPES"
                    :key="type"
                    type="button"
                    @click="toggleDisallowed(type)"
                    :aria-pressed="draft.disallowedInput?.includes(type) ?? false"
                    :class="[
                      'px-2.5 py-1 rounded text-xs font-mono font-medium border transition-colors',
                      draft.disallowedInput?.includes(type)
                        ? 'bg-accent-red/opacity-light border-accent-red/opacity-heavy text-accent-red'
                        : 'bg-background-mute dark:bg-white/opacity-subtle border-stroke-subtle dark:border-stroke/opacity-light text-content-secondary dark:text-content-muted hover:border-primary/opacity-heavy dark:hover:border-primary/opacity-heavy',
                    ]"
                  >
                    {{ type }}
                  </button>
                </div>
                <p class="mt-2 text-xs text-content-secondary dark:text-content-muted">
                  <span class="text-accent-red font-medium">{{
                    t('dialogs.brokerEdit.redBlocked')
                  }}</span>
                  {{ t('dialogs.brokerEdit.leaveAllUnselectedToPublishAllPacket') }}
                </p>
              </div>

              <!-- Actions -->
            </div>
            <div class="modal-actions">
              <button type="button" @click="handleCancel" class="modal-btn-cancel">
                {{ t('dialogs.brokerEdit.cancel') }}
              </button>
              <button
                type="submit"
                :disabled="!draftIsValid"
                :class="[
                  'flex-1 px-4 py-3 rounded-lg transition-colors font-medium',
                  draftIsValid
                    ? 'bg-accent-green/opacity-medium hover:bg-accent-green/opacity-medium border border-accent-green/opacity-heavy text-accent-green'
                    : 'bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-medium text-content-muted/opacity-heavy cursor-not-allowed',
                ]"
              >
                {{ t('dialogs.brokerEdit.done') }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
</style>
