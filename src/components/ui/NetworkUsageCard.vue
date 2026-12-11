<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useDataService } from '@/stores/dataService';
import { formatUsageBytes } from '@/utils/networkUsage';
import Spinner from '@/components/ui/Spinner.vue';

const dataService = useDataService();
const { networkUsage, usageHours, usageInterface } = storeToRefs(dataService);
const state = computed(() => networkUsage.value[usageHours.value]);
const data = computed(() => state.value?.data);
const selectedInterface = computed(() =>
  data.value?.interfaces.find((item) => item.source === usageInterface.value),
);
const timeOptions = computed(() => [
  { value: 1, label: t('interface.hour1') },
  { value: 6, label: t('interface.hour6') },
  { value: 24, label: t('interface.hour24') },
  { value: 48, label: t('interface.day2') },
  { value: 168, label: t('interface.week1') },
]);
watch(
  usageHours,
  (hours, _old, onCleanup) => {
    onCleanup(dataService.subscribeNetworkUsage(hours));
  },
  { immediate: true },
);
</script>

<template>
  <section class="glass-card rounded-[15px] ui-card-padding min-w-0" :aria-label="t('interface.usageTitle')">
    <div class="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h3 class="text-content-primary text-xl font-semibold">{{ t('interface.usageTitle') }}</h3>
      </div>
      <div class="flex flex-wrap items-end gap-3">
        <label class="text-sm text-content-secondary">
          {{ t('interface.window') }}
          <select
            v-model.number="usageHours"
            :aria-label="t('interface.usageWindow')"
            class="block mt-1 rounded-lg border border-stroke bg-surface text-content-primary min-h-11 px-3 py-2"
          >
            <option v-for="option in timeOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>
        <button
          type="button"
          class="btn-secondary min-h-11"
          :disabled="state?.loading"
          @click="dataService.ensureNetworkUsage(usageHours, true)"
        >
          {{ state?.error ? t('interface.retry') : t('interface.refresh') }}
        </button>
      </div>
    </div>
    <p
      v-if="state?.loading"
      role="status"
      class="flex items-center gap-2 text-sm text-content-secondary mb-3"
    >
      <Spinner size="sm" /> {{ data ? t('interface.refreshingUsage') : t('interface.loadingUsage') }}
    </p>
    <p v-if="state?.error" role="alert" class="text-sm text-accent-red mb-3">
      {{ t('interface.usageFailed') }} {{ state.error }}.
      <span v-if="data">{{ t('interface.stale') }}</span>
    </p>
    <template v-if="data">
      <details class="text-sm text-content-secondary mt-2 break-words">
        <summary class="cursor-pointer min-h-11 py-2">{{ t('interface.usageHelp') }}</summary>
        <div class="mt-3 space-y-3">
          <p>
            <strong>{{ t('interface.timeWindow') }}</strong> {{ t('interface.timeHelp') }}
          </p>
          <p>
            <strong>{{ t('interface.network') }}</strong> {{ t('interface.networkHelp') }}
          </p>
          <p>
            <strong>{{ t('interface.mqtt') }}</strong> {{ t('interface.mqttHelp') }}
          </p>
          <p>
            <strong>{{ t('interface.history') }}</strong> {{ t('interface.historyHelp') }}
          </p>
        </div>
      </details>
      <p
        v-if="!data.collection.running || data.collection.error"
        role="alert"
        class="text-sm text-accent-amber mt-2"
      >
        {{ data.collection.running ? t('interface.collectorWarning') : t('interface.collectorStopped')
        }}<template v-if="data.collection.error">: {{ data.collection.error }}</template
        >{{ t('interface.incomplete') }}
      </p>

      <p
        v-if="data.available_since === null"
        class="text-sm text-content-secondary mt-4"
        role="status"
      >
        {{ t('interface.noHistory') }}
      </p>
      <div v-else class="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-5">
        <div class="min-w-0">
          <h4 class="font-semibold text-content-primary mb-3">{{ t('interface.networkInterface') }}</h4>
          <label class="text-sm text-content-secondary block">
            {{ t('interface.interface') }}
            <select
              v-model="usageInterface"
              @change="dataService.selectUsageInterface(usageInterface)"
              :aria-label="t('interface.networkInterface')"
              class="block w-full mt-1 rounded-lg border border-stroke bg-surface text-content-primary min-h-11 px-3 py-2"
            >
              <option value="">{{ t('interface.selectInterface') }}</option>
              <option v-if="usageInterface && !selectedInterface" :value="usageInterface">
                {{ t('interface.interfaceMissing') }}
              </option>
              <option v-for="item in data.interfaces" :key="item.source" :value="item.source">
                {{ item.name }}
              </option>
            </select>
          </label>
          <dl
            v-if="selectedInterface"
            data-testid="interface-totals"
            class="grid grid-cols-2 gap-4 mt-4"
          >
            <div>
              <dt class="text-sm text-content-muted">{{ t('interface.upload') }}</dt>
              <dd class="text-xl font-semibold text-primary tabular-nums break-words">
                {{ formatUsageBytes(selectedInterface.upload_bytes) }}
              </dd>
            </div>
            <div>
              <dt class="text-sm text-content-muted">{{ t('interface.download') }}</dt>
              <dd class="text-xl font-semibold text-secondary tabular-nums break-words">
                {{ formatUsageBytes(selectedInterface.download_bytes) }}
              </dd>
            </div>
            <div
              data-testid="interface-total"
              class="col-span-2 border-t border-stroke-subtle pt-3"
            >
              <dt class="text-sm text-content-muted">{{ t('interface.combined') }}</dt>
              <dd class="text-xl font-semibold text-content-primary tabular-nums break-words">
                {{
                  formatUsageBytes(
                    selectedInterface.upload_bytes + selectedInterface.download_bytes,
                  )
                }}
              </dd>
            </div>
          </dl>
          <p v-else class="text-sm text-content-muted mt-3">
            {{
              data.interfaces.length
                ? t('interface.chooseInterface')
                : t('interface.noInterfaceSamples')
            }}
          </p>
        </div>
        <div class="min-w-0">
          <h4 class="font-semibold text-content-primary mb-2">{{ t('interface.mqttPayload') }}</h4>
          <p class="text-xs text-content-muted mb-3">
            {{ t('interface.payloadHelp') }}
          </p>
          <dl class="space-y-3">
            <div data-testid="mqtt-total" class="rounded-lg bg-primary/opacity-light p-3">
              <dt class="text-sm font-semibold text-content-primary">{{ t('interface.allMqtt') }}</dt>
              <dd class="text-primary font-semibold tabular-nums break-words">
                {{ formatUsageBytes(data.mqtt.upload_bytes) }}
                <span class="text-sm text-content-secondary font-normal"
                  >· {{ t('interface.messages', { count: data.mqtt.messages.toLocaleString(locale) }, data.mqtt.messages) }}</span
                >
              </dd>
            </div>
            <div
              v-for="broker in data.mqtt.brokers"
              :key="broker.source"
              class="border-t border-stroke-subtle pt-2"
            >
              <dt class="text-sm text-content-primary break-words">{{ broker.name }}</dt>
              <dd class="text-sm text-content-secondary tabular-nums break-words">
                {{ formatUsageBytes(broker.upload_bytes) }} ·
                {{ t('interface.messages', { count: broker.messages.toLocaleString(locale) }, broker.messages) }}
              </dd>
            </div>
          </dl>
          <p v-if="!data.mqtt.brokers.length" class="text-sm text-content-muted mt-3">
            {{ t('interface.noMqtt') }}
          </p>
        </div>
      </div>
    </template>
  </section>
</template>
