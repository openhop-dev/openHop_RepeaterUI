<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { computed, onMounted, ref, watch } from 'vue';
import { ApiService } from '@/utils/api';
import type { RadioFrontendSettings, RadioFrontendStatus } from '@/generated/openapi';
import { AGC_HOST_MAX_SEC } from '@/commands/radioFrontend';

const { t } = useI18n();

// Live tuning for one radio (KISS or openHop modem): AGC reset interval, FEM
// gain and the chip's boosted RX gain. Each control is sent to the modem as it
// changes and the server saves what the modem confirms, so these never wait for
// the page's Save or a restart. Shown inside Radio Hardware under the selected
// radio.

const props = defineProps<{
  /** radios[] entry on a multi-radio node; omitted for the default radio. */
  radioId?: string;
  /** No changes while the page saves its hardware settings. */
  locked?: boolean;
}>();

const emit = defineEmits<{
  /** The modem confirmed a change; `configured` is the server's saved set. */
  applied: [configured: Record<string, unknown>, radioId: string | undefined];
  /** A change is in flight to the modem. */
  busy: [busy: boolean];
}>();

type GainKey = 'fem_rx_gain' | 'fem_tx_gain' | 'rx_boosted_gain';

const status = ref<RadioFrontendStatus | null>(null);
const loading = ref(true);
const errorMessage = useUiMessageRef(t, '');
const successMessage = useUiMessageRef(t, '');
const pending = ref<string | null>(null);

const agcInput = ref<number | null>(null);
const gainRows = computed<ReadonlyArray<{ key: GainKey; label: string; hint?: string }>>(() => [
  {
    key: 'fem_rx_gain',
    label: t('settings.RadioFrontendSettings.femRxGainLna'),
    hint: t('settings.RadioFrontendSettings.externalFrontEndReceiveAmplifier'),
  },
  {
    key: 'fem_tx_gain',
    label: t('settings.RadioFrontendSettings.femTxGainPa'),
    hint: t('settings.RadioFrontendSettings.externalFrontEndTransmitAmplifier'),
  },
  {
    key: 'rx_boosted_gain',
    label: t('settings.RadioFrontendSettings.radioRxBoostedGain'),
    hint: t('settings.RadioFrontendSettings.theLoraChipSOwnGainMode'),
  },
]);

const supports = computed(() => status.value?.supports);
const running = computed(() => status.value?.running ?? {});
const hasAnyControl = computed(
  () =>
    !!supports.value &&
    (supports.value.agc_reset_interval_seconds ||
      supports.value.fem_rx_gain ||
      supports.value.fem_tx_gain ||
      supports.value.rx_boosted_gain),
);
const available = computed(() => !loading.value && !!status.value?.available);

// The radio's own AGC range: KISS firmware stops at 1020 s and rounds down to 4 s,
// an openHop modem takes 0-3600 s in 1 s steps. Without limits from the server,
// only the host bound is checked and the server names the radio's range.
const agcMax = computed(
  () => status.value?.limits?.agc_reset_interval_seconds?.max ?? AGC_HOST_MAX_SEC,
);
const agcStep = computed(() => status.value?.limits?.agc_reset_interval_seconds?.step ?? 1);
const agcHint = computed(() =>
  agcStep.value > 1
    ? t('settings.RadioFrontendSettings.seconds0ValueRoundedDownToAMultiple', { p0: agcMax.value, p1: agcStep.value })
    : t('settings.RadioFrontendSettings.seconds0Value0TurnsItOff', { p0: agcMax.value }),
);

// A response for a radio that is no longer selected must not land on this one.
let loadToken = 0;

async function load() {
  const token = ++loadToken;
  loading.value = true;
  try {
    const result = await ApiService.getRadioFrontend(props.radioId || undefined);
    if (token !== loadToken) return;
    status.value = result.success ? result.data : null;
  } catch {
    if (token !== loadToken) return;
    status.value = null;
  } finally {
    if (token === loadToken) {
      loading.value = false;
      agcInput.value = status.value?.running.agc_reset_interval_seconds ?? null;
    }
  }
}

onMounted(load);

watch(
  () => props.radioId,
  () => {
    successMessage.value = '';
    errorMessage.value = '';
    void load();
  },
);

function agcLabel(seconds: number | undefined): string {
  if (seconds === undefined) return t('settings.RadioFrontendSettings.unknown');
  return seconds === 0
    ? t('settings.RadioFrontendSettings.off')
    : t('settings.RadioFrontendSettings.valueS', { p0: seconds });
}

function configuredNote(key: keyof RadioFrontendSettings): string {
  return status.value?.configured[key] === undefined
    ? t('settings.RadioFrontendSettings.boardDefault')
    : '';
}

function gainLabel(value: boolean | undefined): string {
  if (value === undefined) return t('settings.RadioFrontendSettings.unknown');
  return value ? t('settings.RadioFrontendSettings.on') : t('settings.RadioFrontendSettings.off');
}

watch(pending, (key) => emit('busy', key !== null));

/** Send one setting; on failure the control returns to what the modem runs. */
async function send(settings: RadioFrontendSettings, key: string): Promise<boolean> {
  // The radio this change is for; the selection can move while it is in flight.
  const radioId = props.radioId || undefined;
  const stillShown = () => (props.radioId || undefined) === radioId;
  pending.value = key;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const response = await ApiService.setRadioFrontend(settings, radioId);
    if (response.success) emit('applied', { ...(response.data?.configured ?? {}) }, radioId);
    // Only the radio still shown takes the response into its panel.
    if (!stillShown()) return response.success;
    if (response.data) status.value = response.data;
    if (!response.success) {
      errorMessage.value = response.error || uiMessage('settings.RadioFrontendSettings.failedToApplyRfFrontEndSettings');
      return false;
    }
    const agc = response.data?.applied.agc_reset_interval_seconds;
    successMessage.value =
      agc !== undefined && agc !== settings.agc_reset_interval_seconds
        ? uiMessage('settings.RadioFrontendSettings.appliedTheRadioSetTheAgcReset', { p0: agc })
        : uiMessage('settings.RadioFrontendSettings.appliedToTheRadio');
    setTimeout(() => (successMessage.value = ''), 4000);
    return true;
  } catch (error: unknown) {
    if (!stillShown()) return false;
    const e = error as { response?: { data?: { error?: string } }; message?: string };
    errorMessage.value =
      e.response?.data?.error || e.message || uiMessage('settings.RadioFrontendSettings.failedToApplyRfFrontEndSettings');
    return false;
  } finally {
    pending.value = null;
    if (stillShown()) {
      agcInput.value = status.value?.running.agc_reset_interval_seconds ?? agcInput.value;
    }
  }
}

async function commitAgc() {
  if (agcInput.value === null || pending.value || props.locked) return;
  const agc = Number(agcInput.value);
  if (!Number.isInteger(agc) || agc < 0 || agc > agcMax.value) {
    errorMessage.value = uiMessage(
      'settings.RadioFrontendSettings.agcResetIntervalMustBeAWholeNumber',
      { p0: agcMax.value },
    );
    return;
  }
  if (agc === running.value.agc_reset_interval_seconds) return;
  await send({ agc_reset_interval_seconds: agc }, 'agc_reset_interval_seconds');
}

async function toggleGain(key: GainKey) {
  if (pending.value || props.locked) return;
  await send({ [key]: !running.value[key] }, key);
}

// What the server now has configured for this radio.
const configured = computed<Record<string, unknown>>(() => ({
  ...(status.value?.configured ?? {}),
}));

defineExpose({ reload: load, available, configured });
</script>

<template>
  <section
    v-if="available"
    aria-labelledby="live-tuning-heading"
    class="cfg-section !p-4 sm:!p-5 space-y-1"
    data-testid="radio-frontend"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 id="live-tuning-heading" class="text-sm font-semibold text-content-primary">
        {{ t('settings.RadioFrontendSettings.liveTuning') }}
      </h4>
      <span
        class="text-[11px] font-semibold rounded-full px-2.5 py-0.5 bg-accent-green/opacity-light text-accent-green"
        >{{ t('settings.RadioFrontendSettings.appliesImmediately') }}</span
      >
    </div>
    <p class="text-xs text-content-muted pb-1">
      {{ t('settings.RadioFrontendSettings.sentToTheModemAsYouChangeIt') }}
    </p>

    <div
      v-if="successMessage"
      role="status"
      class="bg-accent-green/opacity-light border border-accent-green/opacity-heavy rounded-lg px-3 py-2 text-accent-green text-xs"
      data-testid="frontend-success"
    >
      {{ successMessage }}
    </div>
    <div
      v-if="errorMessage"
      role="alert"
      class="bg-accent-red/opacity-light border border-accent-red/opacity-heavy rounded-lg px-3 py-2 text-accent-red text-xs"
      data-testid="frontend-error"
    >
      {{ errorMessage }}
    </div>

    <p v-if="!hasAnyControl" class="text-xs text-content-muted py-2" data-testid="frontend-none">
      {{ t('settings.RadioFrontendSettings.thisRadioReportsNoFrontEndControlsThey') }}
    </p>

    <template v-else>
      <div
        v-if="supports?.agc_reset_interval_seconds"
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-2.5 border-t border-stroke-subtle dark:border-stroke/opacity-light"
      >
        <label for="frontend-agc-input" class="text-sm text-content-primary">
          {{ t('settings.RadioFrontendSettings.agcResetInterval') }}
          <span class="block text-[11px] text-content-muted" data-testid="frontend-agc-hint">{{
            agcHint
          }}</span>
        </label>
        <span class="flex items-center gap-2">
          <input
            id="frontend-agc-input"
            v-model.number="agcInput"
            type="number"
            min="0"
            :max="agcMax"
            :step="agcStep"
            :disabled="pending !== null || locked"
            class="cfg-input w-28 font-mono"
            data-testid="frontend-agc-input"
            @change="commitAgc"
            @keydown.enter.prevent="commitAgc"
          />
          <span class="text-[11px] text-content-muted whitespace-nowrap" data-testid="frontend-agc">
            {{
              t('settings.RadioFrontendSettings.runningValue', {
                p0: agcLabel(running.agc_reset_interval_seconds),
              })
            }}{{ configuredNote('agc_reset_interval_seconds') }}
          </span>
        </span>
      </div>

      <div
        v-for="row in gainRows"
        :key="row.key"
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-2.5 border-t border-stroke-subtle dark:border-stroke/opacity-light"
      >
        <span class="text-sm text-content-primary">
          {{ row.label }}
          <span v-if="row.hint" class="block text-[11px] text-content-muted">{{ row.hint }}</span>
        </span>
        <span v-if="supports?.[row.key]" class="flex items-center gap-2">
          <span class="text-[11px] text-content-muted" :data-testid="`frontend-${row.key}`">
            {{ gainLabel(running[row.key]) }}{{ configuredNote(row.key) }}
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="running[row.key] === true"
            :aria-label="row.label"
            :disabled="pending !== null || locked"
            class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
            :class="
              running[row.key] ? 'bg-primary' : 'bg-stroke-subtle dark:bg-white/opacity-medium'
            "
            :data-testid="`frontend-${row.key}-input`"
            @click="toggleGain(row.key)"
          >
            <span
              aria-hidden="true"
              class="inline-block h-5 w-5 rounded-full bg-white shadow transition-transform"
              :class="running[row.key] ? 'translate-x-[22px]' : 'translate-x-0.5'"
            ></span>
          </button>
        </span>
        <span v-else class="text-[11px] text-content-muted" :data-testid="`frontend-${row.key}`"
          >{{ t('settings.RadioFrontendSettings.notAvailableOnThisBoard') }}</span
        >
      </div>
    </template>
  </section>
  <p
    v-else-if="!loading && status?.unavailable_reason"
    class="cfg-section !p-4 sm:!p-5 text-xs text-content-muted"
    data-testid="radio-frontend-unavailable"
  >
    {{ t('settings.RadioFrontendSettings.liveTuningValue', { p0: status.unavailable_reason }) }}
  </p>
</template>
