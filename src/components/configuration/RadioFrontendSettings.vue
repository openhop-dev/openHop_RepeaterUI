<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage, type UiMessage } from '@/composables/useScreenMessages';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ApiService } from '@/utils/api';
import type { RadioFrontendSettings, RadioFrontendStatus } from '@/generated/openapi';
import { AGC_HOST_MAX_SEC } from '@/commands/radioFrontend';

const { t } = useI18n();

// RF front-end rows for one radio (KISS or openHop modem), shown inside Radio
// Hardware under the selected radio and driven by that page's Edit / Save.
// Unlike the rest of the page, these apply to the modem immediately rather than
// after a restart, so the parent calls apply() first and only offers a restart
// for hardware changes.

const props = defineProps<{
  /** Follows the parent page's edit mode; entering it reloads the inputs. */
  editing: boolean;
  /** radios[] entry on a multi-radio node; omitted for the default radio. */
  radioId?: string;
}>();

type GainChoice = 'on' | 'off' | '';

const status = ref<RadioFrontendStatus | null>(null);
const loading = ref(true);
const errorMessage = useUiMessageRef(t, '');
const successMessage = useUiMessageRef(t, '');

const agcInput = ref<number | null>(null);
// On/off controls. Boosted RX gain is the radio chip's own (MeshCore radio.rxgain),
// independent of the external FEM LNA.
type GainKey = 'fem_rx_gain' | 'fem_tx_gain' | 'rx_boosted_gain';
const gainInput = reactive<Record<GainKey, GainChoice>>({
  fem_rx_gain: '',
  fem_tx_gain: '',
  rx_boosted_gain: '',
});
const gainRows = computed<ReadonlyArray<{ key: GainKey; label: string; hint?: string }>>(() => [
  { key: 'fem_rx_gain', label: t('settings.RadioFrontendSettings.femRxGainLna') },
  { key: 'fem_tx_gain', label: t('settings.RadioFrontendSettings.femTxGainPa') },
  { key: 'rx_boosted_gain', label: t('settings.RadioFrontendSettings.radioRxBoostedGain'), hint: t('settings.RadioFrontendSettings.theLoraChipSOwnGainMode') },
]);

const supports = computed(() => status.value?.supports);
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
      // Inputs opened before this radio's status arrived still hold the last
      // radio's values; Save would send them here.
      if (props.editing) resetInputs();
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
  return seconds === 0 ? t('settings.RadioFrontendSettings.off') : t('settings.RadioFrontendSettings.valueS', { p0: seconds });
}

function gainLabel(value: boolean | undefined): string {
  if (value === undefined) return t('settings.RadioFrontendSettings.unknown');
  return value ? t('settings.RadioFrontendSettings.on') : t('settings.RadioFrontendSettings.off');
}

function configuredNote(key: keyof RadioFrontendSettings): string {
  return status.value?.configured[key] === undefined ? t('settings.RadioFrontendSettings.boardDefault') : '';
}

function gainChoice(value: boolean | undefined): GainChoice {
  return value === undefined ? '' : value ? 'on' : 'off';
}

function resetInputs() {
  const running = status.value?.running ?? {};
  agcInput.value = running.agc_reset_interval_seconds ?? null;
  for (const { key } of gainRows.value) gainInput[key] = gainChoice(running[key]);
  errorMessage.value = '';
}

watch(
  () => props.editing,
  (editing) => {
    if (editing) {
      successMessage.value = '';
      resetInputs();
    } else {
      errorMessage.value = '';
    }
  },
);

/** Settings the operator changed from what the modem runs, or an error message. */
function changes(): RadioFrontendSettings | UiMessage {
  if (!available.value) return {};
  const running = status.value?.running ?? {};
  const result: RadioFrontendSettings = {};
  if (supports.value?.agc_reset_interval_seconds && agcInput.value !== null) {
    const agc = Number(agcInput.value);
    if (!Number.isInteger(agc) || agc < 0 || agc > agcMax.value) {
      return uiMessage('settings.RadioFrontendSettings.agcResetIntervalMustBeAWholeNumber', { p0: agcMax.value });
    }
    if (agc !== running.agc_reset_interval_seconds) result.agc_reset_interval_seconds = agc;
  }
  for (const { key } of gainRows.value) {
    if (!supports.value?.[key] || !gainInput[key]) continue;
    const enabled = gainInput[key] === 'on';
    if (enabled !== running[key]) result[key] = enabled;
  }
  return result;
}

/** Check the inputs without sending anything; returns an error message or ''. */
function validate(): string {
  const result = changes();
  errorMessage.value = 'kind' in result ? result : '';
  return errorMessage.value;
}

function hasChanges(): boolean {
  const result = changes();
  return !('kind' in result) && Object.keys(result).length > 0;
}

/**
 * Apply changed settings to the modem. Resolves true when there was nothing to
 * apply or everything applied; on failure the reason is shown next to the rows.
 */
async function apply(): Promise<boolean> {
  const result = changes();
  if ('kind' in result) {
    errorMessage.value = result;
    return false;
  }
  if (Object.keys(result).length === 0) return true;
  errorMessage.value = '';
  try {
    const response = await ApiService.setRadioFrontend(result, props.radioId || undefined);
    if (response.data) status.value = response.data;
    if (!response.success) {
      errorMessage.value = response.error || uiMessage('settings.RadioFrontendSettings.failedToApplyRfFrontEndSettings');
      return false;
    }
    const agc = response.data?.applied.agc_reset_interval_seconds;
    successMessage.value =
      agc !== undefined && agc !== result.agc_reset_interval_seconds
        ? uiMessage('settings.RadioFrontendSettings.rfFrontEndAppliedTheRadioSetThe', { p0: agc })
        : uiMessage('settings.RadioFrontendSettings.rfFrontEndAppliedToTheRadio');
    setTimeout(() => (successMessage.value = ''), 4000);
    return true;
  } catch (error: unknown) {
    const e = error as { response?: { data?: { error?: string } }; message?: string };
    errorMessage.value =
      e.response?.data?.error || e.message || uiMessage('settings.RadioFrontendSettings.failedToApplyRfFrontEndSettings');
    return false;
  }
}

// What the server now has configured for this radio, after apply().
const configured = computed<Record<string, unknown>>(() => ({
  ...(status.value?.configured ?? {}),
}));

defineExpose({ apply, validate, hasChanges, reload: load, available, configured });
</script>

<template>
  <template v-if="available">
    <div class="pt-2 text-xs text-content-muted" data-testid="radio-frontend">
      {{ t('settings.RadioFrontendSettings.rfFrontEnd') }}
      <span class="block text-[11px]">{{ t('settings.RadioFrontendSettings.appliedToTheModemOnSaveWithoutA') }}</span>
    </div>

    <div
      v-if="successMessage"
      class="bg-accent-green/opacity-light dark:bg-accent-green/opacity-medium border border-accent-green dark:border-accent-green/opacity-heavy rounded-lg p-3 text-accent-green text-sm"
      data-testid="frontend-success"
    >
      {{ successMessage }}
    </div>
    <div
      v-if="errorMessage"
      class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border border-accent-red dark:border-accent-red/opacity-heavy rounded-lg p-3 text-accent-red text-sm"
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
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">
          {{ t('settings.RadioFrontendSettings.agcResetInterval') }}
          <span class="block text-[11px] text-content-muted" data-testid="frontend-agc-hint">{{
            agcHint
          }}</span>
        </span>
        <span
          v-if="!props.editing"
          class="text-content-primary font-mono text-sm"
          data-testid="frontend-agc"
        >
          {{ agcLabel(status!.running.agc_reset_interval_seconds)
          }}{{ configuredNote('agc_reset_interval_seconds') }}
        </span>
        <input
          v-else
          v-model.number="agcInput"
          type="number"
          min="0"
          :max="agcMax"
          :step="agcStep"
          class="cfg-input min-h-11 w-full sm:w-40"
          data-testid="frontend-agc-input"
        />
      </div>

      <div
        v-for="row in gainRows"
        :key="row.key"
        class="flex flex-col sm:flex-row sm:justify-between sm:items-center py-2 border-b border-stroke-subtle dark:border-stroke/opacity-light gap-1"
      >
        <span class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">
          {{ row.label }}
          <span v-if="row.hint" class="block text-[11px] text-content-muted">{{ row.hint }}</span>
        </span>
        <template v-if="supports?.[row.key]">
          <span
            v-if="!props.editing"
            class="text-content-primary font-mono text-sm"
            :data-testid="`frontend-${row.key}`"
          >
            {{ gainLabel(status!.running[row.key]) }}{{ configuredNote(row.key) }}
          </span>
          <select
            v-else
            v-model="gainInput[row.key]"
            class="cfg-select min-h-11 w-full sm:w-40"
            :data-testid="`frontend-${row.key}-input`"
          >
            <option v-if="gainInput[row.key] === ''" value="" disabled>{{ t('settings.RadioFrontendSettings.unknown') }}</option>
            <option value="on">{{ t('settings.RadioFrontendSettings.on') }}</option>
            <option value="off">{{ t('settings.RadioFrontendSettings.off') }}</option>
          </select>
        </template>
        <span v-else class="text-content-muted text-sm" :data-testid="`frontend-${row.key}`"
          >{{ t('settings.RadioFrontendSettings.notAvailableOnThisBoard') }}</span
        >
      </div>
    </template>
  </template>
  <p
    v-else-if="!loading && status?.unavailable_reason"
    class="pt-2 text-xs text-content-muted"
    data-testid="radio-frontend-unavailable"
  >
    RF front end: {{ status.unavailable_reason }}
  </p>
</template>
