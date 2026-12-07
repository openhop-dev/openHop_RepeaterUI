<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { ref, onMounted } from 'vue';
import { usePacketStore } from '@/stores/packets';
import { useDataService } from '@/stores/dataService';

defineOptions({ name: 'ApiStatus' });

const packetStore = usePacketStore();
const dataService = useDataService();
const directApiTest = ref<{
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
  errorKey?: string;
} | null>(null);
const systemStatsTest = ref<{
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
  errorKey?: string;
} | null>(null);

// Test direct API connection
const testDirectApi = async () => {
  try {
    const baseUrl = import.meta.env.VITE_DEV_API_URL || '';
    const response = await fetch(`${baseUrl}/api/stats`);
    const data = await response.json();
    directApiTest.value = { success: response.ok, data };
  } catch (error) {
    directApiTest.value = {
      success: false,
      error: error instanceof Error ? error.message : undefined,
      errorKey: error instanceof Error ? undefined : 'common.unknownError',
    };
  }
};

// Test system stats via DataService
const testSystemStats = async () => {
  try {
    await dataService.ensure('stats');
    systemStatsTest.value = {
      success: true,
      data: packetStore.systemStats || undefined,
    };
  } catch (error) {
    systemStatsTest.value = {
      success: false,
      error: error instanceof Error ? error.message : undefined,
      errorKey: error instanceof Error ? undefined : 'common.unknownError',
    };
  }
};

// Test store-based API calls via DataService
const testStore = async () => {
  try {
    await dataService.ensure('packetStats');
    await dataService.ensure('recentPackets');
  } catch (error) {
    console.error('Store test error:', error);
  }
};

onMounted(async () => {
  await testDirectApi();
  await testSystemStats();
  await testStore();
});
</script>

<template>
  <div class="glass-card rounded-[15px] p-4 mb-4">
    <h3 class="text-white text-lg font-semibold mb-3">{{ t('interface.apiStatus') }}</h3>

    <!-- Direct API Test -->
    <div class="mb-3">
      <h4 class="text-content-muted text-sm mb-2">{{ t('interface.directApi') }}</h4>
      <div v-if="directApiTest" class="space-y-1">
        <div class="flex items-center gap-2">
          <div
            :class="directApiTest.success ? 'bg-accent-green' : 'bg-accent-red'"
            class="w-2 h-2 rounded-full"
          ></div>
          <span
            :class="directApiTest.success ? 'text-accent-green' : 'text-accent-red'"
            class="text-sm"
          >
            {{ directApiTest.success ? t('interface.connected') : t('interface.failed') }}
          </span>
        </div>
        <div v-if="directApiTest.error || directApiTest.errorKey" class="text-accent-red text-xs">
          {{ directApiTest.errorKey ? t(directApiTest.errorKey) : directApiTest.error }}
        </div>
        <div v-if="directApiTest.data" class="text-content-muted text-xs">
          {{ t('interface.version') }} {{ directApiTest.data.version || t('interface.unknown') }}
        </div>
      </div>
    </div>

    <!-- System Stats API Test -->
    <div class="mb-3">
      <h4 class="text-content-muted text-sm mb-2">{{ t('interface.statsApi') }}</h4>
      <div v-if="systemStatsTest" class="space-y-1">
        <div class="flex items-center gap-2">
          <div
            :class="systemStatsTest.success ? 'bg-accent-green' : 'bg-accent-red'"
            class="w-2 h-2 rounded-full"
          ></div>
          <span
            :class="systemStatsTest.success ? 'text-accent-green' : 'text-accent-red'"
            class="text-sm"
          >
            {{ systemStatsTest.success ? t('interface.connected') : t('interface.failed') }}
          </span>
        </div>
        <div v-if="systemStatsTest.error || systemStatsTest.errorKey" class="text-accent-red text-xs">
          {{ systemStatsTest.errorKey ? t(systemStatsTest.errorKey) : systemStatsTest.error }}
        </div>
        <div v-if="systemStatsTest.data" class="text-content-muted text-xs">
          {{ t('interface.uptime') }} {{ Math.floor(((systemStatsTest.data as any).uptime_seconds || 0) / 3600) }}h
        </div>
      </div>
    </div>

    <!-- Store API Test -->
    <div>
      <h4 class="text-content-muted text-sm mb-2">{{ t('interface.packetStore') }}</h4>
      <div class="space-y-1">
        <div class="flex items-center gap-2">
          <div
            :class="
              packetStore.error
                ? 'bg-accent-red'
                : packetStore.hasPacketStats || packetStore.hasRecentPackets
                  ? 'bg-accent-green'
                  : 'bg-secondary'
            "
            class="w-2 h-2 rounded-full"
          ></div>
          <span
            :class="
              packetStore.error
                ? 'text-accent-red'
                : packetStore.hasPacketStats || packetStore.hasRecentPackets
                  ? 'text-accent-green'
                  : 'text-secondary'
            "
            class="text-sm"
          >
            {{
              packetStore.error
                ? t('interface.error')
                : packetStore.hasPacketStats || packetStore.hasRecentPackets
                  ? t('interface.hasData')
                  : t('interface.empty')
            }}
          </span>
        </div>
        <div v-if="packetStore.error" class="text-accent-red text-xs">
          {{ packetStore.error }}
        </div>
        <div v-if="packetStore.hasPacketStats" class="text-content-muted text-xs">
          {{ t('interface.totalPackets') }} {{ packetStore.totalPackets }}
        </div>
        <div v-if="packetStore.hasRecentPackets" class="text-content-muted text-xs">
          {{ t('interface.recentPackets') }} {{ packetStore.recentPackets.length }}
        </div>
        <div v-if="packetStore.lastUpdated" class="text-content-muted text-xs">
          {{ t('interface.updated') }} {{ packetStore.lastUpdated.toLocaleTimeString(locale) }}
        </div>
        <div v-if="packetStore.isLoading" class="text-primary text-xs">{{ t('interface.loading') }}</div>
      </div>
    </div>
  </div>
</template>
