<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { Bell } from '@lucide/vue';
import LanguageSelector from '@/components/ui/LanguageSelector.vue';
import PasswordStorageAlert from '@/components/ui/PasswordStorageAlert.vue';
import { useAnchoredDropdown } from '@/composables/useAnchoredDropdown';
import ApiService from '@/utils/api';
import type { CataloguePlugin } from '@/utils/api';
import { useSystemStore } from '@/stores/system';
import { useNeighborStore } from '@/stores/neighbors';
import { CONTACT_TYPE_MAP } from '@/stores/neighbors';
import { getUsername } from '@/utils/auth';
import { useRouter } from 'vue-router';
import ThemeToggle from '@/components/ThemeToggle.vue';
import { useTheme } from '@/composables/useTheme';
import UpdateModal from '@/components/modals/UpdateModal.vue';
import RestartModal from '@/components/modals/RestartModal.vue';
import ChangePasswordModal from '@/components/modals/ChangePasswordModal.vue';
import { useManagedPolling } from '@/composables/useManagedPolling';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import { useWebSocketStore } from '@/stores/websocket';
import Spinner from '@/components/ui/Spinner.vue';
import { getRadioWarning } from '@/utils/radioWarning';
import { useDataService } from '@/stores/dataService';
import { useReleaseNotes } from '@/composables/useReleaseNotes';

defineOptions({ name: 'TopBar' });

interface Emits {
  (e: 'toggleMobileSidebar'): void;
}

const emit = defineEmits<Emits>();

const router = useRouter();
const { t } = useI18n();
const { theme, isCustomTheme, toggleTheme } = useTheme();
const systemStore = useSystemStore();
const neighborStore = useNeighborStore();
const appRuntime = useAppRuntimeStore();
const websocketStore = useWebSocketStore();
const dataService = useDataService();
const ReleaseNotesModal = defineAsyncComponent(() => import('@/components/modals/ReleaseNotesModal.vue'));
const releaseNotesReady = computed(() =>
  appRuntime.isAuthenticated &&
  !['/login', '/setup'].includes(router.currentRoute.value.path) &&
  !dataService.isBootstrapping &&
  // Stats is terminal only after bootstrap started; radioConfig is not a bootstrap step.
  ['done', 'error'].includes(dataService.loadProgress.stats),
);
const releaseNotes = useReleaseNotes(releaseNotesReady, computed(() => systemStore.version));
const openReleaseNotes = () => {
  // The menu item is removed before the lazy dialog mounts; keep a stable focus return target.
  userMenu.triggerRef.value?.focus();
  userMenu.close();
  void releaseNotes.openManual();
};

const notif = useAnchoredDropdown();
const userMenu = useAnchoredDropdown();
const showUpdateModal = ref(false);
const showRestartModal = ref(false);
const showChangePasswordModal = ref(false);

const PLUGIN_UPDATE_POLL_MS = 30 * 60 * 1000;

// Update checking state
const updateInfo = ref<{
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  isChecking: boolean;
  lastChecked: Date | null;
  error: string | null;
  errorKey: string | null;
  rateLimitUntil: string | null;
}>({
  hasUpdate: false,
  currentVersion: '',
  latestVersion: '',
  isChecking: false,
  lastChecked: null,
  error: null,
  errorKey: null,
  rateLimitUntil: null,
});

const pluginUpdateInfo = ref<{
  availableCount: number;
  isChecking: boolean;
  lastChecked: Date | null;
  error: string | null;
  errorKey: string | null;
}>({
  availableCount: 0,
  isChecking: false,
  lastChecked: null,
  error: null,
  errorKey: null,
});

const updateError = computed(() => updateInfo.value.error || (
  updateInfo.value.errorKey ? t(updateInfo.value.errorKey) : null
));
const pluginUpdateError = computed(() => pluginUpdateInfo.value.error || (
  pluginUpdateInfo.value.errorKey ? t(pluginUpdateInfo.value.errorKey) : null
));

const username = ref<string>(getUsername() || 'User');
const lastUpdateToastState = ref({ appHasUpdate: false, pluginCount: 0 });

const showUpdateToastIfNeeded = (appHasUpdate: boolean, pluginCount: number, announce = true) => {
  const previous = lastUpdateToastState.value;
  const appChangedToAvailable = appHasUpdate && !previous.appHasUpdate;
  const pluginsChangedToAvailable = pluginCount > 0 && previous.pluginCount === 0;

  if (announce && (appChangedToAvailable || pluginsChangedToAvailable)) {
    const messages: string[] = [];

    if (appHasUpdate) messages.push(t('topbar.repeaterUpdateAvailable'));
    if (pluginCount > 0) {
      messages.push(
        t('topbar.pluginUpdatesAvailable', pluginCount),
      );
    }

    websocketStore.showSnackbar(messages.join(' • '), 'info', 6000);
  }

  lastUpdateToastState.value = { appHasUpdate, pluginCount };
};

// Track specific contact types (keys from CONTACT_TYPE_MAP)
const targetContactTypes = ['Chat Node', 'Repeater', 'Room Server'] as const;
const trackedRoleKeys: Record<string, string> = { 'Chat Node': 'interface.chatNodes', Repeater: 'interface.repeaters', 'Room Server': 'interface.roomServers' };
const trackedRoleLabel = (type: string, count: number) => trackedRoleKeys[type] ? t(trackedRoleKeys[type], count) : type;
const _nameToKey: Record<string, string> = Object.fromEntries(
  Object.entries(CONTACT_TYPE_MAP).map(([k, v]) => [v, k]),
);

// Derived from neighborStore — keyed by contact type name for template compatibility
const trackedNodes = computed<Record<string, { id: number; node_name: string | null; last_seen: number }[]>>(() => {
  const result: Record<string, { id: number; node_name: string | null; last_seen: number }[]> = {};
  for (const type of targetContactTypes) {
    const key = _nameToKey[type];
    result[type] = neighborStore.advertsByType[key] || [];
  }
  return result;
});
const loading = computed(() => neighborStore.isLoading);
const lastUpdateTime = computed(() =>
  neighborStore.lastFetched ? new Date(neighborStore.lastFetched) : null,
);


// Check for updates via the backend API (server-side GitHub check)
const checkForUpdates = async (force = false, announce = true) => {
  if (updateInfo.value.isChecking) return;

  try {
    updateInfo.value.isChecking = true;
    updateInfo.value.error = null;
    updateInfo.value.errorKey = null;

    // Trigger a fresh check on the server (non-blocking)
    await ApiService.post('/update/check', force ? { force: true } : {});

    // Poll status until the check completes (max ~10 s)
    for (let i = 0; i < 20; i++) {
      const status = (await ApiService.get('/update/status')) as any;
      if (status.success && status.state !== 'checking') {
        updateInfo.value.currentVersion = status.current_version ?? '';
        updateInfo.value.latestVersion = status.latest_version ?? '';
        updateInfo.value.hasUpdate = !!status.has_update;
        updateInfo.value.lastChecked = new Date();
        updateInfo.value.error = status.error ?? null;
        updateInfo.value.rateLimitUntil = status.rate_limit_until ?? null;
        showUpdateToastIfNeeded(updateInfo.value.hasUpdate, pluginUpdateInfo.value.availableCount, announce);
        return;
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    updateInfo.value.errorKey = 'topbar.versionCheckTimeout';
  } catch (err) {
    console.error('Error checking for updates:', err);
    updateInfo.value.error = err instanceof Error ? err.message : null;
    updateInfo.value.errorKey = updateInfo.value.error ? null : 'topbar.updateCheckError';
  } finally {
    updateInfo.value.isChecking = false;
  }
};

// Called by UpdateModal when install completes – update version info in the header.
// Do NOT close the UpdateModal here; the user sees the success card and closes it themselves.
const handleInstalled = () => {
  notif.close();
  // Refresh update status so the bell badge reflects the new version
  checkForUpdates();
  void checkPluginUpdates(true);
  // Immediately refresh /api/stats so the sidebar version reflects the newly installed package
  systemStore.fetchStats();
};

// Called by UpdateModal when the user switches channel and the version re-check finishes
const handleVersionUpdated = (payload: {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
}) => {
  updateInfo.value.currentVersion = payload.currentVersion;
  updateInfo.value.latestVersion = payload.latestVersion;
  updateInfo.value.hasUpdate = payload.hasUpdate;
  updateInfo.value.lastChecked = new Date();
};

const handleLogout = () => {
  void appRuntime.stopSession('logout');
};


const reloadPage = () => {
  window.location.reload();
};

const openPluginsPage = async () => {
  notif.close();
  await router.push('/plugins');
};

const countAvailablePluginUpdates = (entries: CataloguePlugin[]): number =>
  entries.filter((entry) => {
    const installed = !!entry.installed || !!entry.installedVersion;
    const updateAvailable =
      !!entry.updateAvailable ||
      (typeof entry.installedVersion === 'string' &&
        typeof entry.latestVersion === 'string' &&
        entry.installedVersion !== entry.latestVersion);
    return installed && updateAvailable;
  }).length;

const checkPluginUpdates = async (force = false, announce = true) => {
  if (pluginUpdateInfo.value.isChecking) return;

  try {
    pluginUpdateInfo.value.isChecking = true;
    pluginUpdateInfo.value.error = null;
    pluginUpdateInfo.value.errorKey = null;
    const res = await ApiService.listPluginCatalogue(force);
    if (res.success === false) {
      pluginUpdateInfo.value.error = res.error || null;
      pluginUpdateInfo.value.errorKey = res.error ? null : 'topbar.pluginCheckError';
      return;
    }
    const entries = Array.isArray(res.plugins) ? res.plugins : [];
    pluginUpdateInfo.value.availableCount = countAvailablePluginUpdates(entries);
    pluginUpdateInfo.value.lastChecked = new Date();
    showUpdateToastIfNeeded(updateInfo.value.hasUpdate, pluginUpdateInfo.value.availableCount, announce);
  } catch (err) {
    pluginUpdateInfo.value.error = err instanceof Error ? err.message : null;
    pluginUpdateInfo.value.errorKey = pluginUpdateInfo.value.error ? null : 'topbar.pluginCheckError';
  } finally {
    pluginUpdateInfo.value.isChecking = false;
  }
};

// Computed totals
const totalTrackedNodes = computed(() => {
  const total = Object.values(trackedNodes.value).reduce((total, nodes) => total + nodes.length, 0);
  return total;
});

const trackedBreakdown = computed(() => {
  const breakdown = targetContactTypes
    .map((type) => ({
      type,
      count: trackedNodes.value[type]?.length || 0,
    }))
    .filter((item) => item.count > 0);

  return breakdown;
});

const notificationCount = computed(() => {
  const appUpdateCount = updateInfo.value.hasUpdate ? 1 : 0;
  return appUpdateCount + pluginUpdateInfo.value.availableCount;
});

const showNotificationBadge = computed(
  () => notificationCount.value > 0 || updateInfo.value.isChecking || pluginUpdateInfo.value.isChecking,
);

const radioWarning = computed(() => getRadioWarning(systemStore.stats, t));
const mobileConnectionLabel = computed(() => t(
  websocketStore.isConnected ? 'interface.connected'
    : websocketStore.connectionState === 'reconnecting' ? 'interface.reconnecting'
      : websocketStore.connectionState === 'closed' ? 'interface.connectionLost' : 'charts.connecting',
));

// Utility functions
const getContactTypeColor = (contactType: string) => {
  const colors = {
    'Chat Node': 'text-primary',
    Repeater: 'text-accent-green',
    'Room Server': 'text-accent-purple',
  };
  return colors[contactType as keyof typeof colors] || 'text-content-muted';
};

const getLatestNodeName = (contactType: string) => {
  const nodes = trackedNodes.value[contactType] || [];
  if (nodes.length === 0) return t('interface.noNodes');

  // Find the most recently seen node
  const latestNode = nodes.reduce((latest, node) => {
    return node.last_seen > latest.last_seen ? node : latest;
  }, nodes[0]);

  return latestNode.node_name || t('neighbors.unknownNode');
};

const handlePluginStateChanged = () => {
  void checkPluginUpdates(true);
};

onMounted(() => {
  // Startup has its own progress/Ready toast. Populate the bell quietly even
  // when these background checks finish after that toast has closed.
  checkForUpdates(false, false);
  void checkPluginUpdates(false, false);
  window.addEventListener('plugins-state-changed', handlePluginStateChanged);
});

onBeforeUnmount(() => {
  window.removeEventListener('plugins-state-changed', handlePluginStateChanged);
});

useManagedPolling(() => checkForUpdates(), {
  intervalMs: 600000,
  enabled: true,
  immediate: false,
});

useManagedPolling(() => checkPluginUpdates(), {
  intervalMs: PLUGIN_UPDATE_POLL_MS,
  enabled: true,
  immediate: false,
});

const toggleMobileSidebar = () => {
  emit('toggleMobileSidebar');
};
</script>

<template>
  <div class="topbar glass-card ui-card-padding mb-[var(--ui-section-gap)] rounded-[20px] relative z-10">
    <div class="topbar-row flex justify-between items-center">
      <div class="topbar-identity flex items-center gap-3">
        <button
          @click="toggleMobileSidebar"
          class="topbar-mobile-menu lg:hidden topbar-icon-btn ui-icon-button"
          :aria-label="t('topbar.openMenu')"
        >
          <svg
            class="w-5 h-5 text-content-secondary dark:text-content-primary"
            viewBox="0 0 20 20"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M3 6h14M3 10h14M3 14h14"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <div class="topbar-mobile-identity">
          <p class="topbar-repeater-name" :title="systemStore.nodeName">{{ systemStore.nodeName }}</p>
          <p class="topbar-mobile-status text-content-muted">
            <span class="topbar-connection-dot" :class="websocketStore.isConnected ? 'bg-accent-green' : 'bg-accent-amber'" aria-hidden="true"></span>
            <span class="truncate" :title="mobileConnectionLabel">{{ mobileConnectionLabel }} · {{ t('topbar.nodes', totalTrackedNodes) }}</span>
          </p>
        </div>
        <div class="topbar-desktop-only hidden sm:block">
          <h1
            class="text-content-primary text-ui-title sm:text-ui-title-lg font-bold mb-1 sm:mb-2"
          >
            {{ t('topbar.greeting', { username }) }}
          </h1>
          <!-- <p class="text-white text-xl font-semibold">Repeater Dashboard</p> -->
        </div>
      </div>
      <div class="topbar-actions flex items-center gap-3 sm:gap-4 relative">
        <div class="topbar-desktop-only text-right min-w-0 sm:min-w-[180px]">
          <div v-if="loading" class="flex items-center gap-2 justify-end">
            <Spinner size="xs" />
            <p class="text-content-secondary dark:text-content-muted text-ui-caption sm:text-ui-label">
              {{ t('common.loading') }}
            </p>
          </div>
          <div v-else-if="totalTrackedNodes > 0" class="space-y-1">
            <p class="text-content-secondary dark:text-content-muted text-ui-caption sm:text-ui-label">
              {{ t('topbar.tracking') }}
              <span class="text-primary font-medium"
                >{{ t('topbar.nodes', totalTrackedNodes) }}</span
              >
            </p>
            <div
              v-if="trackedBreakdown.length > 0"
              class="hidden sm:block text-ui-caption text-content-muted/opacity-heavy min-h-4"
            >
              <span v-for="(item, index) in trackedBreakdown" :key="item.type" class="inline">
                {{ item.count }} {{ trackedRoleLabel(item.type, item.count) }}<span v-if="index < trackedBreakdown.length - 1">, </span>
              </span>
            </div>
            <!-- <div v-if="lastUpdateTime" class="text-xs text-content-muted/opacity-heavy hidden sm:block" style="min-height: 16px;">
              Updated {{ lastUpdateTime.toLocaleTimeString() }}
            </div> -->
          </div>
          <div v-else>
            <p class="text-content-secondary dark:text-content-muted text-ui-caption sm:text-ui-label">
              {{ t('topbar.tracking') }} <span class="text-content-muted">{{ t('topbar.nodes', 0) }}</span>
            </p>
            <div
              v-if="lastUpdateTime"
              class="text-ui-caption text-content-muted/opacity-heavy hidden sm:block min-h-4"
            >
              {{ t('topbar.lastChecked', { time: lastUpdateTime.toLocaleTimeString() }) }}
            </div>
          </div>
        </div>
        <a
          href="https://github.com/openhop-dev/openhop_repeater/issues/new"
          target="_blank"
          rel="noopener noreferrer"
          class="topbar-desktop-only topbar-icon-btn hidden sm:flex"
          :title="t('topbar.reportBug')"
        >
          <svg
            class="w-5 h-5 text-content-secondary dark:text-content-primary"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            xmlns="http://www.w3.org/2000/svg"
          >
            <!-- Bug body (oval) -->
            <ellipse cx="10" cy="11" rx="4" ry="6" />

            <!-- Bug head (circle) -->
            <circle cx="10" cy="5.5" r="2.5" />

            <!-- Left antennae -->
            <path d="M8.5 4L7 2.5" />
            <path d="M8 3L6 1.5" />

            <!-- Right antennae -->
            <path d="M11.5 4L13 2.5" />
            <path d="M12 3L14 1.5" />

            <!-- Left legs -->
            <path d="M6.5 8L4 7" />
            <path d="M6 10.5L3.5 10" />
            <path d="M6.5 13L4 14" />

            <!-- Right legs -->
            <path d="M13.5 8L16 7" />
            <path d="M14 10.5L16.5 10" />
            <path d="M13.5 13L16 14" />

            <!-- Body segments -->
            <path d="M6.5 9L13.5 9" />
            <path d="M6.5 11.5L13.5 11.5" />
            <path d="M6.5 14L13.5 14" />
          </svg>
        </a>
        <a
          href="/doc"
          target="_blank"
          rel="noopener noreferrer"
          class="topbar-desktop-only topbar-icon-btn hidden sm:flex"
          :title="t('topbar.apiDocs')"
        >
          <svg
            class="w-5 h-5 text-content-secondary dark:text-content-primary"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            xmlns="http://www.w3.org/2000/svg"
          >
            <!-- Angle brackets representing API/code -->
            <path d="M7 5L3 10L7 15" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M13 5L17 10L13 15" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M11 3L9 17" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
        <div :ref="notif.wrapperRef">
        <button
          :ref="notif.triggerRef"
          @click="notif.toggle()"
          class="topbar-icon-btn relative"
          :aria-label="t('topbar.systemStatus')"
          :aria-expanded="notif.isOpen.value"
        >
          <span class="relative inline-flex w-5 h-5">
            <Bell class="w-5 h-5 text-content-secondary dark:text-content-primary" :stroke-width="1.5" aria-hidden="true" />
            <span
              v-if="notificationCount > 0"
              class="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full text-[10px] leading-4 text-white text-center font-semibold bg-accent-red"
            >
              {{ notificationCount > 9 ? '9+' : notificationCount }}
            </span>
            <span
              v-else-if="showNotificationBadge"
              class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
              :class="
                updateInfo.isChecking || pluginUpdateInfo.isChecking
                  ? 'bg-secondary animate-pulse'
                  : updateInfo.hasUpdate
                  ? 'bg-accent-red animate-pulse'
                  : 'bg-content-muted/opacity-heavy'
              "
            ></span>
          </span>
        </button>
        <Teleport to="body">
        <div
          v-if="notif.isOpen.value"
          :ref="notif.panelRef"
          :style="notif.panelStyle.value"
          class="fixed z-[250] w-80 max-w-[calc(100vw-2rem)] bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] p-4 shadow-2xl backdrop-blur-sm overflow-y-auto max-h-[calc(100dvh-4rem)]"
        >
          <div class="flex items-center justify-between mb-3">
            <p class="text-content-primary font-semibold">
              {{ t('topbar.systemStatus') }}
            </p>
            <div class="flex items-center gap-2">
              <button
                @click="() => checkForUpdates()"
                :disabled="updateInfo.isChecking"
                class="text-xs text-primary hover:text-primary/opacity-heavy disabled:opacity-50 ui-action-compact"
                :title="t('topbar.checkUpdates')"
              >
                {{ updateInfo.isChecking ? t('topbar.checking') : t('topbar.checkUpdates') }}
              </button>
              <span class="text-content-muted text-xs">•</span>
              <button
                @click="() => neighborStore.fetchAll()"
                :disabled="loading"
                class="text-xs text-primary hover:text-primary/opacity-heavy disabled:opacity-50 ui-action-compact"
              >
                {{ loading ? t('topbar.updating') : t('topbar.refresh') }}
              </button>
            </div>
          </div>

          <div class="space-y-3 text-sm">
            <!-- Update Information -->
            <div
              v-if="updateInfo.hasUpdate"
              class="bg-accent-red/opacity-light dark:bg-background-mute p-3 rounded-lg border border-accent-red/opacity-medium border-l-2 border-l-accent-red"
            >
              <div class="flex items-center justify-between">
                <span class="text-content-primary font-medium"
                  >{{ t('topbar.updateAvailable') }}</span
                >
                <span class="text-accent-red font-bold">{{ updateInfo.latestVersion }}</span>
              </div>
              <div class="text-xs text-content-muted mt-1">
                {{ t('topbar.currentVersion', { version: updateInfo.currentVersion }) }}
              </div>
              <div class="mt-2 flex items-center gap-2">
                <button
                  @click="
                    showUpdateModal = true;
                    notif.close();
                  "
                  class="text-xs px-3 py-1.5 rounded-lg font-medium transition-colors bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium border border-accent-red/opacity-heavy text-accent-red ui-action-compact"
                >
                  {{ t('topbar.installUpdate') }}
                </button>
                <a
                  href="https://github.com/openhop-dev/openhop_repeater"
                  target="_blank"
                  class="text-xs text-content-muted hover:text-content-secondary underline"
                >
                  {{ t('topbar.viewGithub') }}
                </a>
                <button
                  @click="checkForUpdates(true)"
                  :disabled="updateInfo.isChecking"
                  class="text-xs text-content-muted hover:text-content-secondary disabled:opacity-50 transition-colors ml-auto ui-action-compact"
                >
                  {{ updateInfo.isChecking ? t('topbar.checking') : t('topbar.recheck') }}
                </button>
              </div>
            </div>

            <!-- Rate limit warning in dropdown -->
            <div
              v-if="updateInfo.rateLimitUntil && !updateInfo.isChecking"
              class="flex items-start gap-2 bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-light border border-accent-amber dark:border-accent-amber/opacity-medium border-l-2 border-l-amber-500 rounded-lg p-3 text-xs text-accent-amber"
            >
              <svg
                class="w-3.5 h-3.5 shrink-0 mt-0.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                />
              </svg>
              <span>{{ t('topbar.rateLimited', {
                time: new Date(updateInfo.rateLimitUntil).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
              }) }}</span>
            </div>

            <!-- Version Information (when no update) -->
            <div
              v-else-if="updateInfo.currentVersion && !updateInfo.isChecking"
              class="bg-accent-green/opacity-light dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light border-l-2 border-l-accent-green"
            >
              <div class="flex items-center justify-between">
                <span class="text-content-primary font-medium"
                  >{{ t('topbar.upToDate') }}</span
                >
                <span class="text-accent-green font-bold">{{ updateInfo.currentVersion }}</span>
              </div>
              <div
                v-if="updateInfo.lastChecked"
                class="text-xs text-content-muted mt-1"
              >
                {{ t('topbar.lastChecked', { time: updateInfo.lastChecked.toLocaleTimeString() }) }}
              </div>
              <div class="mt-2 flex items-center gap-2">
                <button
                  @click="
                    showUpdateModal = true;
                    notif.close();
                  "
                  class="text-xs bg-primary/opacity-light hover:bg-primary/opacity-medium text-primary px-3 py-1.5 rounded-lg font-medium transition-colors ui-action-compact"
                >
                  {{ t('topbar.manageBranch') }}
                </button>
                <button
                  @click="checkForUpdates(true)"
                  :disabled="updateInfo.isChecking"
                  class="text-xs text-content-muted hover:text-content-secondary disabled:opacity-50 transition-colors ui-action-compact"
                >
                  {{ updateInfo.isChecking ? t('topbar.checking') : t('topbar.checkNow') }}
                </button>
              </div>
            </div>

            <!-- Update Check Loading -->
            <div
              v-else-if="updateInfo.isChecking"
              class="bg-background-mute dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light"
            >
              <div class="flex items-center justify-center gap-2">
                <Spinner size="sm" />
                <span class="text-content-secondary"
                  >{{ t('topbar.checkingUpdates') }}</span
                >
              </div>
            </div>

            <!-- Update Check Error -->
            <div
              v-else-if="updateError"
              class="bg-accent-red/opacity-light dark:bg-background-mute p-3 rounded-lg border border-accent-red/opacity-medium border-l-2 border-l-accent-red"
            >
              <div class="text-content-primary font-medium mb-1">
                {{ t('topbar.updateCheckFailed') }}
              </div>
              <div class="text-xs text-content-secondary dark:text-content-muted">
                {{ updateError }}
              </div>
            </div>

            <!-- Separator -->
            <div class="border-t border-stroke-subtle dark:border-stroke/opacity-light"></div>

            <!-- Plugin update summary -->
            <div
              class="bg-background-mute dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-content-primary font-medium">{{ t('topbar.pluginUpdates') }}</span>
                <span
                  class="text-xs font-semibold px-2 py-0.5 rounded-full"
                  :class="pluginUpdateInfo.availableCount > 0 ? 'bg-accent-amber/opacity-light text-accent-amber' : 'bg-accent-green/opacity-light text-accent-green'"
                >
                  {{ pluginUpdateInfo.availableCount > 0 ? t('topbar.availableCount', { count: pluginUpdateInfo.availableCount }) : t('topbar.upToDate') }}
                </span>
              </div>
              <div class="text-xs text-content-muted mt-1">
                <span v-if="pluginUpdateInfo.isChecking">{{ t('topbar.checkingCatalogue') }}</span>
                <span v-else-if="pluginUpdateInfo.lastChecked">
                  {{ t('topbar.lastChecked', { time: pluginUpdateInfo.lastChecked.toLocaleTimeString() }) }}
                </span>
                <span v-else>{{ t('topbar.notChecked') }}</span>
              </div>
              <div v-if="pluginUpdateError" class="text-xs text-accent-red mt-1">
                {{ pluginUpdateError }}
              </div>
              <div class="mt-2 flex items-center gap-2">
                <button
                  @click="checkPluginUpdates(true)"
                  :disabled="pluginUpdateInfo.isChecking"
                  class="text-xs text-content-muted hover:text-content-secondary disabled:opacity-50 transition-colors ui-action-compact"
                >
                  {{ pluginUpdateInfo.isChecking ? t('topbar.checking') : t('topbar.recheck') }}
                </button>
                <button
                  @click="openPluginsPage"
                  class="text-xs text-primary hover:text-primary/opacity-heavy transition-colors ui-action-compact"
                >
                  {{ t('topbar.openPlugins') }}
                </button>
              </div>
            </div>

            <!-- Separator -->
            <div class="border-t border-stroke-subtle dark:border-stroke/opacity-light"></div>

            <!-- Mesh Network Status Header -->
            <div class="text-content-primary font-medium text-sm mb-2">
              {{ t('topbar.meshStatus') }}
            </div>

            <!-- Tracking Summary -->
            <div
              class="bg-background-mute dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light border-l-2 border-l-primary"
            >
              <div class="flex items-center justify-between">
                <span class="text-content-primary font-medium"
                  >{{ t('topbar.totalTracked') }}</span
                >
                <span class="text-primary font-bold">{{ totalTrackedNodes }}</span>
              </div>
              <div
                v-if="lastUpdateTime"
                class="text-xs text-content-muted mt-1"
              >
                {{ t('topbar.lastUpdated', { time: lastUpdateTime.toLocaleString() }) }}
              </div>
            </div>

            <!-- Breakdown by type -->
            <div
              v-for="item in trackedBreakdown"
              :key="item.type"
              class="bg-background-mute dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light"
            >
              <div class="flex items-center justify-between">
                <span class="text-content-primary font-medium"
                  >{{ trackedRoleLabel(item.type, item.count) }}</span
                >
                <span :class="getContactTypeColor(item.type)" class="font-bold">{{
                  item.count
                }}</span>
              </div>
              <div v-if="trackedNodes[item.type]?.length > 0" class="mt-2">
                <div class="text-xs text-content-muted">
                  {{ t('topbar.latest') }}
                  <span class="text-content-secondary">{{
                    getLatestNodeName(item.type)
                  }}</span>
                </div>
              </div>
            </div>

            <!-- Empty state -->
            <div
              v-if="totalTrackedNodes === 0 && !loading"
              class="bg-background-mute dark:bg-background-mute p-4 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light text-center"
            >
              <div class="text-content-secondary dark:text-content-muted">
                <svg
                  class="w-8 h-8 mx-auto mb-2 opacity-50"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M9.172 16.172a4 4 0 015.656 0M9 12h6m-6-4h6m2 5.291A7.962 7.962 0 0112 15c-2.034 0-3.9.785-5.291 2.09M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
                <span>{{ t('topbar.noNodes') }}</span>
              </div>
            </div>

            <!-- Error or loading states -->
            <div
              v-if="loading"
              class="bg-background-mute dark:bg-background-mute p-3 rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light text-center"
            >
              <div class="flex items-center justify-center gap-2">
                <Spinner size="sm" />
                <span class="text-content-secondary"
                  >{{ t('topbar.scanning') }}</span
                >
              </div>
            </div>
          </div>
        </div>
        </Teleport>
        </div>

        <!-- Theme Toggle -->
        <div class="topbar-desktop-only"><ThemeToggle /></div>

        <div :ref="userMenu.wrapperRef">
          <button
            :ref="userMenu.triggerRef"
            @click="userMenu.toggle()"
            class="topbar-icon-btn ui-icon-button"
            :title="t('topbar.userMenu')"
            :aria-label="t('topbar.userMenu')"
            :aria-expanded="userMenu.isOpen.value"
          >
            <svg
              class="w-5 h-5 text-content-secondary dark:text-content-primary"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              xmlns="http://www.w3.org/2000/svg"
            >
              <circle cx="10" cy="10" r="7.5" />
              <circle cx="10" cy="7.5" r="2.5" />
              <path d="M5 15.5v-1a5 5 0 0 1 10 0v1" stroke-linecap="round" />
            </svg>
          </button>
          <Teleport to="body">
          <div
            v-if="userMenu.isOpen.value"
            :ref="userMenu.panelRef"
            :style="userMenu.panelStyle.value"
            class="fixed z-[250] w-48 bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-xl shadow-2xl p-1"
          >
            <div class="px-3 py-2">
              <label for="interface-language" class="block text-xs text-content-muted mb-1">
                {{ t('common.language') }}
              </label>
              <LanguageSelector id="interface-language" class="w-full" />
            </div>
            <button
              v-if="!isCustomTheme"
              @click="toggleTheme"
              class="topbar-mobile-theme user-menu-item w-full min-h-11 items-center gap-2.5 px-3 py-2.5 text-left text-sm text-content-primary rounded-lg transition-colors"
            >
              <svg class="w-4 h-4 text-content-secondary" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" stroke-linecap="round" /></svg>
              <span>{{ t(theme === 'dark' ? 'theme.light' : 'theme.dark') }}</span>
            </button>
            <div class="border-t border-stroke-subtle dark:border-stroke/opacity-heavy my-1 mx-2"></div>
            <button
              @click="openReleaseNotes"
              class="user-menu-item w-full min-h-11 flex items-center gap-2.5 px-3 py-2.5 text-sm text-content-primary rounded-lg transition-colors"
            >
              <svg class="w-4 h-4 text-content-secondary" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z" /></svg>
              <span>{{ t('releaseNotes.title') }}</span>
            </button>
            <button
              @click="showChangePasswordModal = true; userMenu.close()"
              class="user-menu-item w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-content-primary rounded-lg transition-colors"
            >
              <svg
                class="w-4 h-4 text-content-secondary"
                viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                stroke-linecap="round" stroke-linejoin="round"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>{{ t('common.changePassword') }}</span>
            </button>
            <div class="border-t border-stroke-subtle dark:border-stroke/opacity-heavy my-1 mx-2"></div>
            <button
              @click="showRestartModal = true; userMenu.close()"
              class="user-menu-item w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-content-primary rounded-lg transition-colors"
            >
              <svg
                class="w-4 h-4 text-content-secondary"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M3.5 2.5V7H8" stroke-linecap="round" stroke-linejoin="round" />
                <path
                  d="M4.5 12.5A6.5 6.5 0 1 0 5 6L3.5 7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>{{ t('common.restartService') }}</span>
            </button>
            <button
              @click="handleLogout"
              class="user-menu-item w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-accent-red rounded-lg transition-colors"
            >
              <svg
                class="w-4 h-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M13 3H15C16.1046 3 17 3.89543 17 5V15C17 16.1046 16.1046 17 15 17H13M8 7L4 10.5M4 10.5L8 14M4 10.5H13"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>{{ t('common.logout') }}</span>
            </button>
          </div>
          </Teleport>
        </div>
      </div>
    </div>

    <PasswordStorageAlert :status="systemStore.stats?.password_storage" @enabled="handleLogout" />
    <div
      v-if="radioWarning"
      class="mt-4 rounded-xl border border-accent-amber/opacity-heavy bg-accent-amber/opacity-light px-4 py-3 text-accent-amber"
      role="alert"
    >
      <div class="flex items-start gap-3">
        <svg
          class="w-5 h-5 mt-0.5 text-accent-amber shrink-0"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fill-rule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-11.25a.75.75 0 00-1.5 0v4.5a.75.75 0 001.5 0v-4.5zM10 14a1 1 0 100 2 1 1 0 000-2z"
            clip-rule="evenodd"
          />
        </svg>
        <div>
          <p class="font-semibold">{{ radioWarning.title }}</p>
          <p class="text-sm opacity-90">{{ radioWarning.details }}</p>
        </div>
      </div>
    </div>
  </div>
  <ReleaseNotesModal
    v-if="releaseNotes.activated.value"
    :open="releaseNotes.visible.value"
    :release="releaseNotes.release.value"
    :loading="releaseNotes.loading.value"
    :preview="releaseNotes.preview.value"
    @close="releaseNotes.dismiss"
  />
  <RestartModal
    v-model="showRestartModal"
    :title="t('common.restartService')"
    :message="t('topbar.restartMessage')"
  />
  <ChangePasswordModal
    :is-open="showChangePasswordModal"
    :can-skip="false"
    @close="showChangePasswordModal = false"
    @success="showChangePasswordModal = false"
  />

  <!-- Update Modal -->
  <UpdateModal
    :show="showUpdateModal"
    :current-version="updateInfo.currentVersion"
    :latest-version="updateInfo.latestVersion"
    :has-update="updateInfo.hasUpdate"
    :rate-limit-until="updateInfo.rateLimitUntil"
    @close="showUpdateModal = false"
    @installed="handleInstalled"
    @version-updated="handleVersionUpdated"
  />
</template>

<style scoped>
/* Simple z-index fix for notification dropdown */

.topbar-mobile-menu,
.topbar-mobile-identity,
.topbar-mobile-theme { display: none; }

@media (max-width: 1023px) {
  .topbar {
    margin-top: calc(-1 * var(--ui-page-padding));
    margin-inline: calc(-1 * var(--ui-page-padding));
    padding: calc(10px + var(--app-safe-area-top)) 8px 10px;
    border-radius: 0;
    border-width: 0 0 1px;
    background: var(--color-surface-elevated);
    box-shadow: none;
    backdrop-filter: none;
  }
  .topbar-row { gap: 8px; }
  .topbar-identity { flex: 1; min-width: 0; gap: 8px; }
  .topbar-mobile-menu { display: inline-flex; }
  .topbar-mobile-identity { display: block; min-width: 0; }
  .topbar-repeater-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }
  .topbar-mobile-status { display: flex; align-items: center; gap: 5px; margin-top: 2px; font-size: 12px; }
  .topbar-connection-dot { width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; }
  .topbar-actions { flex-shrink: 0; gap: 4px; }
  .topbar-desktop-only { display: none; }
  .topbar-icon-btn { flex-shrink: 0; background: transparent; border-radius: 12px; }
  .topbar-mobile-theme { display: flex; }
}

.user-menu-item:hover span { text-shadow: var(--nav-hover-label-shadow); }
.user-menu-item:hover svg  { filter: var(--nav-hover-icon-shadow); }
</style>
