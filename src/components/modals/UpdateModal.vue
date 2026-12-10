<script setup lang="ts">
import { computed, type ComputedRef, ref, watch, onUnmounted } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import ApiService from '@/utils/api';
import { getToken } from '@/utils/auth';
import Spinner from '@/components/ui/Spinner.vue';

const { t, locale } = useI18n();
const localText = (key: string, params: Record<string, string | number> = {}) =>
  computed(() => t(key, params));

interface Props {
  show: boolean;
  currentVersion?: string;
  latestVersion?: string;
  hasUpdate?: boolean;
  rateLimitUntil?: string | null;
}

interface Emits {
  (e: 'close'): void;
  (e: 'installed'): void;
  // Emitted after a channel switch so TopBar can refresh its updateInfo
  (
    e: 'version-updated',
    payload: { currentVersion: string; latestVersion: string; hasUpdate: boolean },
  ): void;
}

const props = withDefaults(defineProps<Props>(), {
  currentVersion: '',
  latestVersion: '',
  hasUpdate: false,
  rateLimitUntil: null,
});

const emit = defineEmits<Emits>();

// ---------------------------------------------------------------------------
// Local version state – starts from props, updated after channel check
// ---------------------------------------------------------------------------
const localCurrentVersion = ref(props.currentVersion);
const localLatestVersion = ref(props.latestVersion);
const localHasUpdate = ref(props.hasUpdate);

// Keep in sync if TopBar refreshes while modal is open
watch(
  () => props.currentVersion,
  (v) => {
    localCurrentVersion.value = v;
  },
);
watch(
  () => props.latestVersion,
  (v) => {
    localLatestVersion.value = v;
  },
);
watch(
  () => props.hasUpdate,
  (v) => {
    localHasUpdate.value = v;
  },
);

// State
const channels = ref<string[]>(['main']);
const selectedChannel = ref<string>('main');
const channelStatus = ref<string | ComputedRef<string>>('');
const channelError = ref<string | ComputedRef<string>>('');
const loadingChannels = ref(false);
const checkingVersion = ref(false); // true while polling after channel switch

interface ChangelogEntry {
  sha: string;
  short_sha: string;
  title: string;
  body: string;
  author: string;
  date: string;
  url: string;
}
const changelog = ref<ChangelogEntry[]>([]);
const changelogLoading = ref(false);
const changelogOpen = ref(true);

const installState = ref<
  'idle' | 'installing' | 'restarting' | 'verified' | 'verify-failed' | 'complete' | 'error'
>('idle');
const installError = ref<string | ComputedRef<string> | null>(null);
const logLines = ref<string[]>([]);
const logContainer = ref<HTMLElement | null>(null);
const logVisible = ref(false);
const postRestartVersion = ref<string | null>(null);
// Sub-phase during 'restarting' to drive granular UI feedback
const restartPhase = ref<'going-down' | 'coming-up' | 'verifying' | null>(null);

let eventSource: EventSource | null = null;
// Set when SSE lines indicate pip succeeded and a restart is imminent.
// Allows onerror to distinguish "restart killed connection" from real errors.
const pipDone = ref(false);
// Timer that fires if we don't get a 'done' event after seeing the restart log
// line. On some systems (e.g. RPi) the TCP half-open state means onerror never
// fires before the service is already back up.
let restartFallbackTimer: ReturnType<typeof setTimeout> | null = null;

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

const canInstall = computed(
  () =>
    installState.value === 'idle' ||
    installState.value === 'error' ||
    installState.value === 'verify-failed',
);

const installButtonLabel = computed(() => {
  switch (installState.value) {
    case 'installing':
      return t('dialogs.update.installing');
    case 'restarting':
      return t('dialogs.update.restarting');
    case 'verified':
      return t('dialogs.update.installedState');
    case 'verify-failed':
      return t('dialogs.update.retryInstall');
    case 'complete':
      return t('dialogs.update.installedState');
    case 'error':
      return t('dialogs.update.retryInstall');
    default:
      return localHasUpdate.value
        ? t('dialogs.update.installUpdate')
        : t('dialogs.update.forceReinstall');
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function scrollLogsToBottom() {
  if (logContainer.value) {
    logContainer.value.scrollTop = logContainer.value.scrollHeight;
  }
}

function appendLine(line: string) {
  logLines.value.push(line);
  // keep last 500 lines
  if (logLines.value.length > 500) logLines.value.splice(0, logLines.value.length - 500);
  // defer scroll so DOM has updated
  setTimeout(scrollLogsToBottom, 20);
}

function stopEventSource() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

async function fetchChangelog() {
  changelogLoading.value = true;
  changelog.value = [];
  try {
    const res = (await ApiService.get('/update/changelog')) as any;
    if (res.success && Array.isArray(res.commits)) {
      changelog.value = res.commits;
    }
  } catch {
    // non-fatal – changelog is optional
  } finally {
    changelogLoading.value = false;
  }
}

async function fetchChannels() {
  loadingChannels.value = true;
  channelError.value = '';
  try {
    const res = (await ApiService.get('/update/channels')) as any;
    if (res.success && Array.isArray(res.channels)) {
      channels.value = res.channels;
      selectedChannel.value = res.current_channel ?? 'main';
    }
  } catch {
    channels.value = ['main'];
    channelError.value = localText('dialogs.update.couldNotLoadChannelsFromGithub');
  } finally {
    loadingChannels.value = false;
  }
}

async function applyChannel() {
  if (!selectedChannel.value) return;
  channelStatus.value = '';
  channelError.value = '';
  try {
    const res = (await ApiService.post('/update/set_channel', {
      channel: selectedChannel.value,
    })) as any;
    if (!res.success) {
      channelError.value = res.error ?? localText('dialogs.update.failedToSetChannel');
      return;
    }
    channelStatus.value = localText('dialogs.update.switchedChecking', {
      channel: selectedChannel.value,
    });

    // Reset install state so user can install on the new channel
    installState.value = 'idle';
    installError.value = null;
    logLines.value = [];

    // Trigger a fresh version check for the new channel
    checkingVersion.value = true;
    localLatestVersion.value = '';
    localHasUpdate.value = false;
    try {
      await ApiService.post('/update/check');
      // Poll until check completes (max 12 s)
      for (let i = 0; i < 24; i++) {
        const status = (await ApiService.get('/update/status')) as any;
        if (status.success && status.state !== 'checking') {
          localCurrentVersion.value = status.current_version ?? localCurrentVersion.value;
          localLatestVersion.value = status.latest_version ?? '';
          localHasUpdate.value = !!status.has_update;
          channelStatus.value = localText('dialogs.update.switched', {
            channel: selectedChannel.value,
          });
          emit('version-updated', {
            currentVersion: localCurrentVersion.value,
            latestVersion: localLatestVersion.value,
            hasUpdate: localHasUpdate.value,
          });
          fetchChangelog();
          break;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    } catch {
      channelStatus.value = localText('dialogs.update.switchedFailed', {
        channel: selectedChannel.value,
      });
    } finally {
      checkingVersion.value = false;
    }
  } catch (err: any) {
    channelError.value = err?.message ?? localText('dialogs.update.failedToSetChannel');
  }
}

// ---------------------------------------------------------------------------
// Install
// ---------------------------------------------------------------------------

async function startInstall() {
  if (!canInstall.value) return;

  installState.value = 'installing';
  installError.value = null;
  logLines.value = [];

  // 1. Kick off the install
  try {
    const res = await ApiService.post('/update/install', { force: !localHasUpdate.value });
    if (!res.success) {
      installState.value = 'error';
      installError.value = res.error ?? localText('dialogs.update.failedToStartInstall');
      return;
    }
  } catch (err: any) {
    installState.value = 'error';
    installError.value = err?.message ?? localText('dialogs.update.networkError');
    return;
  }

  // 2. Open SSE progress stream
  stopEventSource();
  // EventSource can't send headers – pass JWT as ?token= query param (supported by auth middleware)
  const jwt = getToken();
  const sseUrl = jwt
    ? `/api/update/progress?token=${encodeURIComponent(jwt)}`
    : '/api/update/progress';
  eventSource = new EventSource(sseUrl);

  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      switch (data.type) {
        case 'line': {
          const line: string = data.line ?? '';
          appendLine(line);
          // Detect when pip is done and a restart is about to happen.
          // The backend logs this line right before calling restart_service().
          if (line.includes('Restarting service')) {
            pipDone.value = true;
            // Safety net: on some hosts the TCP connection stays half-open after
            // the process is killed, so neither onerror nor 'done' ever arrives.
            // After 8 s (3 s backend sleep + 5 s margin) force the transition.
            if (!restartFallbackTimer) {
              restartFallbackTimer = setTimeout(() => {
                restartFallbackTimer = null;
                if (installState.value === 'installing' || installState.value === 'complete') {
                  stopEventSource();
                  installState.value = 'restarting';
                  appendLine(
                    '[openHop updater] Service is restarting — waiting for it to come back…',
                  );
                  waitForRestart();
                }
              }, 8000);
            }
          }
          break;
        }
        case 'status':
          if (data.state === 'error') {
            installState.value = 'error';
          } else if (data.state === 'complete') {
            pipDone.value = true;
            installState.value = 'complete';
          }
          break;
        case 'done':
          stopEventSource();
          if (restartFallbackTimer) {
            clearTimeout(restartFallbackTimer);
            restartFallbackTimer = null;
          }
          if (data.state === 'complete') {
            installState.value = 'restarting';
            waitForRestart();
          } else {
            installState.value = 'error';
            if (data.error) installError.value = data.error;
          }
          break;
        // keepalive / connected: do nothing
      }
    } catch {
      // ignore parse errors
    }
  };

  eventSource.onerror = () => {
    stopEventSource();
    if (restartFallbackTimer) {
      clearTimeout(restartFallbackTimer);
      restartFallbackTimer = null;
    }
    // If pip finished and the connection dropped, the service restart
    // killed our SSE connection before the 'done' event could be flushed.
    // Transition to the restart-wait flow instead of showing an error.
    if (pipDone.value && installState.value !== 'error') {
      installState.value = 'restarting';
      appendLine('[openHop updater] Connection lost — waiting for service restart…');
      waitForRestart();
      return;
    }
    if (installState.value === 'installing') {
      installState.value = 'error';
      installError.value = localText('dialogs.update.progressStreamDisconnected');
    }
  };
}

// ---------------------------------------------------------------------------
// Post-restart version verification
// ---------------------------------------------------------------------------

async function waitForRestart() {
  const targetVersion = localLatestVersion.value;

  // --- Phase 1: wait for the service to go DOWN (max 20 s) ---
  restartPhase.value = 'going-down';
  const downDeadline = Date.now() + 20_000;
  let wentDown = false;
  while (Date.now() < downDeadline) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      await ApiService.get('/update/status');
      // Still responding – keep waiting
    } catch {
      wentDown = true;
      break;
    }
  }

  if (!wentDown) {
    appendLine('[openHop updater] Service did not appear to stop — assuming fast restart');
  }

  // --- Phase 2: wait for the service to come back UP (max 60 s) ---
  restartPhase.value = 'coming-up';
  const upDeadline = Date.now() + 60_000;
  while (Date.now() < upDeadline) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const status = (await ApiService.get('/update/status')) as any;
      if (!status?.success) continue;

      // Service responded — show verifying indicator briefly before resolving
      restartPhase.value = 'verifying';
      await new Promise((r) => setTimeout(r, 1200));

      const newVersion = status.current_version ?? '';
      postRestartVersion.value = newVersion;

      localCurrentVersion.value = newVersion || localCurrentVersion.value;
      emit('version-updated', {
        currentVersion: localCurrentVersion.value,
        latestVersion: localLatestVersion.value,
        hasUpdate: !!status.has_update,
      });

      if (newVersion && targetVersion && newVersion === targetVersion) {
        installState.value = 'verified';
        localHasUpdate.value = false;
        restartPhase.value = null;
        emit('installed');
      } else {
        installState.value = 'verify-failed';
        restartPhase.value = null;
      }
      return;
    } catch {
      // Service still coming up – keep polling
    }
  }

  // Timed out
  installState.value = 'verify-failed';
  restartPhase.value = null;
  installError.value = localText('dialogs.update.serviceDidNotRespondAfterRestartCheck');
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      installState.value = 'idle';
      installError.value = null;
      logLines.value = [];
      logVisible.value = false;
      postRestartVersion.value = null;
      restartPhase.value = null;
      pipDone.value = false;
      if (restartFallbackTimer) {
        clearTimeout(restartFallbackTimer);
        restartFallbackTimer = null;
      }
      channelStatus.value = '';
      channelError.value = '';
      // Sync local version state from fresh props
      localCurrentVersion.value = props.currentVersion;
      localLatestVersion.value = props.latestVersion;
      localHasUpdate.value = props.hasUpdate;
      fetchChannels();
      fetchChangelog();
    } else {
      stopEventSource();
    }
  },
);

onUnmounted(() => {
  stopEventSource();
  if (restartFallbackTimer) {
    clearTimeout(restartFallbackTimer);
    restartFallbackTimer = null;
  }
});

function handleBackdropClick(e: MouseEvent) {
  if (
    e.target === e.currentTarget &&
    installState.value !== 'installing' &&
    installState.value !== 'restarting' &&
    installState.value !== 'verified'
  ) {
    emit('close');
  }
}

function reloadPage() {
  window.location.reload();
}
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.show),
  dialog,
  () => {
    if (!['installing', 'restarting', 'verified'].includes(installState.value)) emit('close');
  },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="props.show" class="modal-backdrop" @click="handleBackdropClick">
      <div
        ref="dialog"
        class="dialog-shell bg-white dark:bg-surface-elevated rounded-[20px] w-full max-w-lg border border-stroke-subtle dark:border-white/opacity-light shadow-2xl flex flex-col max-h-[90dvh]"
        @click.stop
        role="dialog"
        aria-modal="true"
        :aria-label="t('dialogs.update.otaUpdate')"
      >
        <!-- Header -->
        <div class="flex items-center justify-between p-6 pb-0 shrink-0">
          <div class="flex items-center gap-3">
            <div
              class="w-10 h-10 rounded-xl bg-primary/opacity-light flex items-center justify-center"
            >
              <svg
                class="w-5 h-5 text-primary"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
            </div>
            <div>
              <h3 class="text-lg font-semibold text-content-primary">
                {{ t('dialogs.update.otaUpdate') }}
              </h3>
              <p class="text-xs text-content-muted">
                {{ t('dialogs.update.updateOverTheAirFromGithub') }}
              </p>
            </div>
          </div>
          <button
            v-if="
              installState !== 'installing' &&
              installState !== 'restarting' &&
              installState !== 'verified'
            "
            @click="emit('close')"
            class="text-content-secondary hover:text-content-primary transition-colors"
            :aria-label="t('dialogs.update.closeAction')"
          >
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <!-- Body -->
        <div class="p-6 space-y-5 dialog-scroll">
          <!-- Version info -->
          <div class="grid grid-cols-2 gap-3">
            <div
              class="bg-background-mute dark:bg-background-mute rounded-xl p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
            >
              <p class="text-xs text-content-muted mb-1">{{ t('dialogs.update.installed') }}</p>
              <p class="text-sm font-mono font-medium text-content-primary">
                {{ localCurrentVersion || '—' }}
              </p>
            </div>
            <div
              class="bg-background-mute dark:bg-background-mute rounded-xl p-3 border border-stroke-subtle dark:border-stroke/opacity-light"
              :class="
                localHasUpdate
                  ? 'border-l-2 border-l-accent-red'
                  : 'border-l-2 border-l-accent-green'
              "
            >
              <p class="text-xs text-content-muted mb-1">{{ t('dialogs.update.onGithub') }}</p>
              <div v-if="checkingVersion" class="flex items-center gap-1.5 mt-1">
                <Spinner size="xs" class="inline-block" />
                <span class="text-xs text-content-muted">{{ t('dialogs.update.checking') }}</span>
              </div>
              <p
                v-else
                class="text-sm font-mono font-medium"
                :class="localHasUpdate ? 'text-accent-red' : 'text-accent-green'"
              >
                {{ localLatestVersion || '—' }}
              </p>
            </div>
          </div>

          <!-- GitHub rate limit warning -->
          <div
            v-if="props.rateLimitUntil"
            class="flex items-start gap-3 bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-light border border-accent-amber dark:border-accent-amber/opacity-medium rounded-xl p-3"
          >
            <svg
              class="w-4 h-4 shrink-0 mt-0.5 text-accent-amber"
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
            <div class="text-xs text-accent-amber">
              <p class="font-semibold mb-0.5">
                {{ t('dialogs.update.githubApiRateLimitReached') }}
              </p>
              <p>
                {{ t('dialogs.update.versionChecksArePausedUntil') }}
                <span class="font-mono font-semibold">{{
                  new Date(props.rateLimitUntil).toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                }}</span
                >{{ t('dialogs.update.thisIsAGithubLimitNotA') }}
              </p>
            </div>
          </div>

          <!-- Up to date notice -->
          <div
            v-if="!localHasUpdate && localCurrentVersion && !checkingVersion"
            class="flex items-center gap-2 bg-accent-green/opacity-light dark:bg-surface border border-accent-green dark:border-accent-green/opacity-medium border-l-2 border-l-green-600 dark:border-l-accent-green rounded-xl p-3 text-sm text-accent-green dark:text-content-primary"
          >
            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M5 13l4 4L19 7"
              />
            </svg>
            <p class="min-w-0">
              {{ t('dialogs.update.youAreUpToDateToReinstall') }}
              <em class="mx-1">{{ t('dialogs.update.forceReinstall') }}</em>
              {{ t('dialogs.update.buttonIfThePluginManagerDoesnTLabel') }}
            </p>
          </div>
          <pre
            class="block rounded bg-black/10 px-3 py-2 text-xs leading-5 text-content-primary dark:bg-white/10 whitespace-pre-wrap overflow-x-auto"
          >
cd openhop_repeater/
sudo git pull
git switch dev
sudo ./manage.sh upgrade
          </pre>
          <div class="mt-2 text-xs text-content-secondary dark:text-content-muted">
            {{ t('dialogs.update.thatStepInstallsTheMissingPluginManager') }}
          </div>

          <!-- What's New / Changelog -->
          <div v-if="changelog.length > 0 || changelogLoading" class="space-y-1">
            <button
              @click="changelogOpen = !changelogOpen"
              class="flex items-center justify-between w-full text-xs font-medium text-content-secondary uppercase tracking-wide py-1 hover:text-content-primary transition-colors"
            >
              <span>{{ t('dialogs.update.whatSNew') }}</span>
              <span class="flex items-center gap-1">
                <Spinner v-if="changelogLoading" size="xs" class="inline-block" />
                <span v-else class="text-content-muted">{{
                  t('dialogs.update.commits', { count: changelog.length })
                }}</span>
                <svg
                  class="w-3.5 h-3.5 text-content-muted transition-transform"
                  :class="changelogOpen ? 'rotate-180' : ''"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fill-rule="evenodd"
                    d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                    clip-rule="evenodd"
                  />
                </svg>
              </span>
            </button>
            <div
              v-if="changelogOpen"
              class="bg-background-mute dark:bg-black/30 rounded-xl border border-stroke-subtle dark:border-stroke/opacity-light overflow-hidden"
            >
              <div class="divide-y divide-stroke-subtle dark:divide-stroke/10">
                <a
                  v-for="entry in changelog"
                  :key="entry.sha"
                  :href="entry.url"
                  target="_blank"
                  class="flex gap-3 px-3 py-2.5 hover:bg-background-soft dark:hover:bg-surface/opacity-heavy transition-colors group"
                >
                  <span class="font-mono text-[10px] text-content-muted shrink-0 mt-0.5 pt-px">{{
                    entry.short_sha
                  }}</span>
                  <div class="min-w-0 flex-1">
                    <p
                      class="text-xs text-content-primary truncate group-hover:text-primary transition-colors"
                    >
                      {{ entry.title }}
                    </p>
                    <p class="text-[10px] text-content-muted mt-0.5">
                      {{ entry.author }} ·
                      {{ entry.date ? new Date(entry.date).toLocaleDateString(locale) : '' }}
                    </p>
                  </div>
                  <svg
                    class="w-3 h-3 text-content-muted shrink-0 mt-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </a>
              </div>
            </div>
          </div>

          <!-- Channel selector -->
          <div class="space-y-2">
            <label class="text-xs font-medium text-content-secondary uppercase tracking-wide">
              {{ t('dialogs.update.releaseChannel') }}
            </label>
            <div class="flex gap-2">
              <select
                v-model="selectedChannel"
                :disabled="
                  loadingChannels ||
                  installState === 'installing' ||
                  installState === 'verified' ||
                  checkingVersion
                "
                class="flex-1 bg-background-mute dark:bg-surface border border-stroke-subtle dark:border-stroke/opacity-medium rounded-xl px-3 py-2 text-sm text-content-primary disabled:opacity-50 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option v-for="ch in channels" :key="ch" :value="ch">{{ ch }}</option>
              </select>
              <button
                @click="applyChannel"
                :disabled="
                  loadingChannels ||
                  installState === 'installing' ||
                  installState === 'verified' ||
                  checkingVersion
                "
                class="px-4 py-2 bg-primary/opacity-light hover:bg-primary/opacity-medium text-primary rounded-xl text-sm font-medium disabled:opacity-50 transition-colors"
              >
                {{ loadingChannels || checkingVersion ? '…' : t('dialogs.update.apply') }}
              </button>
            </div>
            <p v-if="channelStatus" class="text-xs text-accent-green">{{ channelStatus }}</p>
            <p v-if="channelError" class="text-xs text-accent-red">{{ channelError }}</p>
            <p class="text-xs text-content-muted">
              <em>main</em> {{ t('dialogs.update.stableReleases') }} | <em>dev</em>
              {{ t('dialogs.update.latestCommitsMayBeUnstable') }}
            </p>
          </div>

          <!-- Progress log (shown while installing or on demand) -->
          <div
            v-if="
              installState === 'installing' ||
              installState === 'restarting' ||
              (logLines.length > 0 && (logVisible || installState === 'error'))
            "
            class="space-y-2"
          >
            <div class="flex items-center justify-between">
              <label class="text-xs font-medium text-content-secondary uppercase tracking-wide">{{
                t('dialogs.update.installLog')
              }}</label>
              <span
                v-if="installState === 'installing'"
                class="flex items-center gap-1 text-xs text-primary"
              >
                <span class="inline-block w-2 h-2 rounded-full bg-primary animate-pulse"></span>
                {{ t('dialogs.update.running') }}
              </span>
              <span
                v-else-if="installState === 'restarting' && restartPhase === 'verifying'"
                class="flex items-center gap-1 text-xs text-primary"
              >
                <span class="inline-block w-2 h-2 rounded-full bg-primary animate-pulse"></span>
                {{ t('dialogs.update.checkingVersion') }}
              </span>
              <span
                v-else-if="installState === 'restarting'"
                class="flex items-center gap-1 text-xs text-accent-amber"
              >
                <span
                  class="inline-block w-2 h-2 rounded-full bg-accent-amber/opacity-light animate-pulse"
                ></span>
                {{
                  restartPhase === 'going-down'
                    ? t('dialogs.update.stoppingService')
                    : t('dialogs.update.waitingForService')
                }}
              </span>
              <span
                v-else-if="installState === 'verified'"
                class="text-xs text-accent-green font-medium"
                >{{ t('dialogs.update.complete') }}</span
              >
              <span
                v-else-if="installState === 'verify-failed' || installState === 'error'"
                class="text-xs text-accent-red font-medium"
                >{{ t('dialogs.update.failed') }}</span
              >
            </div>
            <div
              ref="logContainer"
              class="bg-surface-elevated dark:bg-black/opacity-heavy rounded-xl p-3 h-52 overflow-y-auto font-mono text-xs text-accent-green leading-relaxed border border-stroke/opacity-medium"
            >
              <div
                v-for="(line, i) in logLines"
                :key="i"
                class="whitespace-pre-wrap break-all"
                :class="{
                  'text-accent-red':
                    line.includes('✗') ||
                    line.includes('error') ||
                    line.includes('ERROR') ||
                    line.includes('Failed'),
                  'text-accent-amber': line.includes('WARNING') || line.includes('⚠'),
                  'text-accent-green': line.includes('✓') || line.includes('Successfully'),
                  'text-content-muted/60': line.includes('keepalive'),
                }"
              >
                {{ line }}
              </div>
              <div
                v-if="installState === 'installing'"
                class="w-2 h-4 bg-green-400 animate-pulse inline-block ml-1"
              ></div>
              <div
                v-if="installState === 'restarting' && restartPhase === 'verifying'"
                class="flex items-center gap-2 mt-2 text-primary"
              >
                <Spinner size="xs" class="inline-block" />
                {{ t('dialogs.update.serviceIsBackVerifyingVersion') }}
              </div>
              <div
                v-else-if="installState === 'restarting'"
                class="flex items-center gap-2 mt-2 text-accent-amber"
              >
                <Spinner size="xs" class="inline-block" />
                {{
                  restartPhase === 'going-down'
                    ? t('dialogs.update.waitingForServiceToStop')
                    : t('dialogs.update.waitingForServiceToComeBackUp')
                }}
              </div>
              <div
                v-if="logLines.length === 0 && installState === 'installing'"
                class="text-content-muted animate-pulse"
              >
                {{ t('dialogs.update.waitingForOutput') }}
              </div>
            </div>
            <p v-if="installError" class="text-xs text-accent-red">{{ installError }}</p>
          </div>

          <!-- Restarting indicator (before log has content) -->
          <div
            v-if="installState === 'restarting' && restartPhase === 'verifying'"
            class="flex items-center gap-3 bg-primary/opacity-light dark:bg-primary/opacity-light border border-primary/opacity-medium rounded-xl p-3 text-sm text-primary"
          >
            <Spinner size="sm" class="shrink-0" />
            <div>
              <p class="font-medium">{{ t('dialogs.update.checkingVersion') }}</p>
              <p class="text-xs opacity-70 mt-0.5">
                {{ t('dialogs.update.confirmingTheInstalledVersionMatchesTheTarget') }}
              </p>
            </div>
          </div>
          <div v-else-if="installState === 'restarting' && logLines.length === 0">
            <div
              class="flex items-center gap-3 bg-accent-amber/opacity-light dark:bg-accent-amber/opacity-light border border-accent-amber dark:border-accent-amber/opacity-medium rounded-xl p-3 text-sm text-accent-amber"
            >
              <Spinner size="sm" class="shrink-0" />
              <div>
                <p class="font-medium">
                  {{
                    restartPhase === 'going-down'
                      ? t('dialogs.update.stoppingService')
                      : t('dialogs.update.startingService')
                  }}
                </p>
                <p class="text-xs opacity-70 mt-0.5">
                  {{
                    restartPhase === 'going-down'
                      ? t('dialogs.update.waitingForTheOldProcessToExit')
                      : t('dialogs.update.waitingForTheServiceToBecomeHealthy')
                  }}
                </p>
              </div>
            </div>
          </div>

          <!-- Verified: version confirmed correct after restart -->
          <div
            v-if="installState === 'verified'"
            class="bg-accent-green/opacity-light dark:bg-surface-elevated border border-accent-green dark:border-accent-green/opacity-heavy rounded-xl p-4"
          >
            <div class="flex items-center gap-3">
              <div
                class="w-9 h-9 rounded-full bg-accent-green flex items-center justify-center shrink-0"
              >
                <svg
                  class="w-5 h-5 text-white"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2.5"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              </div>
              <div>
                <p class="font-semibold text-content-primary">
                  {{ t('dialogs.update.installedSuccessfully') }}
                </p>
                <p class="text-xs text-content-muted mt-0.5">
                  {{ t('dialogs.update.runningVersion') }}
                  <span class="font-mono font-semibold">{{ postRestartVersion }}</span>
                </p>
              </div>
            </div>
            <button @click="reloadPage" class="modal-btn-primary w-full mt-3 text-sm font-semibold">
              {{ t('dialogs.update.refreshPageToLoadNewVersion') }}
            </button>
          </div>

          <!-- Verify failed: service came back but version doesn't match -->
          <div
            v-if="installState === 'verify-failed'"
            class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-light border border-accent-red/opacity-heavy rounded-xl p-4 space-y-3"
          >
            <div class="flex items-center gap-3">
              <div
                class="w-9 h-9 rounded-full bg-accent-red/opacity-light flex items-center justify-center shrink-0"
              >
                <svg
                  class="w-5 h-5 text-accent-red"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2.5"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </div>
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-accent-red">
                  {{ t('dialogs.update.installationMayHaveFailed') }}
                </p>
                <p class="text-xs text-accent-red/opacity-heavy mt-0.5">
                  {{ installError || t('dialogs.update.versionMismatchAfterRestart') }}
                </p>
              </div>
            </div>
            <div
              v-if="postRestartVersion || localLatestVersion"
              class="grid grid-cols-2 gap-2 text-xs"
            >
              <div class="bg-white/opacity-heavy dark:bg-black/opacity-medium rounded-lg px-3 py-2">
                <p class="text-content-muted mb-0.5">{{ t('dialogs.update.expected') }}</p>
                <p class="font-mono font-semibold text-content-primary">
                  {{ localLatestVersion || '—' }}
                </p>
              </div>
              <div class="bg-white/opacity-heavy dark:bg-black/opacity-medium rounded-lg px-3 py-2">
                <p class="text-content-muted mb-0.5">{{ t('dialogs.update.reported') }}</p>
                <p class="font-mono font-semibold text-accent-red">
                  {{ postRestartVersion || t('dialogs.update.unknown') }}
                </p>
              </div>
            </div>
            <button
              v-if="logLines.length > 0"
              @click="logVisible = !logVisible"
              class="w-full text-xs text-accent-red/opacity-heavy hover:text-accent-red underline underline-offset-2 hover:no-underline transition-all"
            >
              {{
                logVisible ? t('dialogs.update.hideInstallLog') : t('dialogs.update.viewInstallLog')
              }}
            </button>
          </div>
        </div>

        <!-- Footer -->
        <div class="p-6 pt-0 flex items-center gap-3 shrink-0">
          <button
            @click="startInstall"
            :disabled="!canInstall"
            class="flex-1 py-3 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            :class="
              installState === 'verified' || installState === 'complete'
                ? 'bg-accent-green/opacity-medium text-accent-green border border-accent-green/opacity-heavy cursor-default'
                : installState === 'error' || installState === 'verify-failed'
                  ? 'bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium text-accent-red border border-accent-red/opacity-heavy'
                  : installState === 'restarting'
                    ? 'bg-accent-amber/opacity-medium text-accent-amber cursor-default'
                    : 'bg-primary/opacity-medium hover:bg-primary/opacity-medium text-primary border border-primary/opacity-heavy'
            "
          >
            <span
              v-if="installState === 'installing'"
              class="flex items-center justify-center gap-2"
            >
              <Spinner size="sm" color="white" />
              {{ t('dialogs.update.installing') }}
            </span>
            <span
              v-else-if="installState === 'restarting'"
              class="flex items-center justify-center gap-2"
            >
              <Spinner size="sm" />
              {{ t('dialogs.update.restartingService') }}
            </span>
            <span v-else>{{ installButtonLabel }}</span>
          </button>
          <button
            v-if="
              installState !== 'installing' &&
              installState !== 'restarting' &&
              installState !== 'verified'
            "
            @click="emit('close')"
            class="px-6 py-3 rounded-xl border border-stroke-subtle dark:border-stroke/opacity-medium text-content-secondary hover:text-content-primary hover:bg-background-mute transition-colors text-sm"
          >
            {{ t('dialogs.update.close') }}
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
