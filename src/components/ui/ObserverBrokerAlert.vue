<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';
import { useManagedPolling } from '@/composables/useManagedPolling';

interface ObserverBroker {
  enabled?: boolean;
  name?: string;
  host?: string;
  status?: {
    connected?: boolean;
    reconnecting?: boolean;
  };
}

interface MqttStatus {
  handler_active?: boolean;
  brokers?: ObserverBroker[];
}

const { t } = useI18n();
const status = ref<MqttStatus | null>(null);

async function fetchStatus() {
  try {
    const res = await ApiService.get('/mqtt_status');
    if (res.success && res.data) {
      status.value = res.data as MqttStatus;
    }
  } catch {
    // Keep the last known state across transient request failures.
  }
}

useManagedPolling(fetchStatus, { intervalMs: 5_000 });

const disconnectedBrokers = computed(() => {
  if (!status.value?.handler_active) return [];
  return (status.value.brokers ?? []).filter(
    (broker) => broker.enabled === true && !broker.status?.connected,
  );
});

function brokerLabel(broker: ObserverBroker): string {
  return broker.name?.trim() || broker.host?.trim() || t('settings.LetsMeshSettings.unnamed');
}

function brokerState(broker: ObserverBroker): string {
  return broker.status?.reconnecting
    ? t('settings.LetsMeshSettings.reconnecting')
    : t('settings.LetsMeshSettings.disconnected');
}
</script>

<template>
  <div
    v-if="disconnectedBrokers.length"
    class="rounded-[15px] border border-accent-amber/opacity-medium bg-accent-amber/opacity-light p-4 text-sm text-content-primary shadow-sm"
    role="alert"
    data-testid="observer-broker-alert"
  >
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div class="min-w-0">
        <p class="font-semibold text-accent-amber">
          {{ t('dashboard.observerBrokerConnectionDown', disconnectedBrokers.length) }}
        </p>
        <p class="mt-1 text-content-secondary dark:text-content-muted">
          {{ t('dashboard.observerBrokerConnectionHint') }}
        </p>
        <ul class="mt-2 list-disc space-y-0.5 pl-5 text-content-secondary dark:text-content-muted">
          <li v-for="(broker, index) in disconnectedBrokers" :key="index">
            <span class="font-medium text-content-primary">{{ brokerLabel(broker) }}</span>
            — {{ brokerState(broker) }}
          </li>
        </ul>
      </div>
      <router-link
        :to="{ path: '/configuration', query: { tab: 'observer' } }"
        class="btn-secondary inline-flex items-center justify-center gap-2 whitespace-nowrap"
      >
        {{ t('dashboard.openObserverSettings') }}
      </router-link>
    </div>
  </div>
</template>
