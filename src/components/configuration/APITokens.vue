<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { ref, onMounted, computed } from 'vue';
import apiClient, { API_SERVER_URL } from '@/utils/api';
import ConfirmDialog from '@/components/modals/ConfirmDialog.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import CopyLabel from '@/components/ui/CopyLabel.vue';

const { t, locale } = useI18n();

defineOptions({ name: 'APITokens' });

interface APIToken {
  id: number;
  name: string;
  created_at: number;
  last_used: number | null;
}

interface TokenListResponse {
  success: boolean;
  tokens: APIToken[];
}

interface TokenCreateResponse {
  success: boolean;
  token: string;
  token_id: number;
  name: string;
  warning?: string;
}

const tokens = ref<APIToken[]>([]);
const isLoading = ref(false);
const error = useUiMessageRef(t, null);
const showCreateModal = ref(false);
const newTokenName = ref('');
const createdToken = ref<string | null>(null);
const showToken = ref(false);
const showRevokeConfirm = ref(false);
const tokenToRevoke = ref<{ id: number; name: string } | null>(null);

const fetchTokens = async () => {
  isLoading.value = true;
  error.value = null;
  try {
    const response = await apiClient.get<TokenListResponse>('/auth/tokens');
    const data = response.data || (response as any);
    tokens.value = data.tokens || [];
  } catch (err) {
    console.error('Failed to fetch API tokens:', err);
    error.value = err instanceof Error ? err.message : uiMessage('settings.APITokens.failedToFetchTokens');
  } finally {
    isLoading.value = false;
  }
};

const createToken = async () => {
  if (!newTokenName.value.trim()) {
    error.value = uiMessage('settings.APITokens.tokenNameIsRequired');
    return;
  }

  isLoading.value = true;
  error.value = null;
  try {
    const response = await apiClient.post<TokenCreateResponse>('/auth/tokens', {
      name: newTokenName.value.trim(),
    });
    // Response is already unwrapped by axios
    const data = response.data || (response as any);
    createdToken.value = data.token || null;
    showCreateModal.value = false;
    showToken.value = true;
    newTokenName.value = '';
    await fetchTokens();
  } catch (err) {
    console.error('Failed to create API token:', err);
    error.value = err instanceof Error ? err.message : uiMessage('settings.APITokens.failedToCreateToken');
  } finally {
    isLoading.value = false;
  }
};

const openRevokeConfirm = (tokenId: number, tokenName: string) => {
  tokenToRevoke.value = { id: tokenId, name: tokenName };
  showRevokeConfirm.value = true;
};

const revokeToken = async () => {
  if (!tokenToRevoke.value) return;

  isLoading.value = true;
  error.value = null;
  try {
    await apiClient.delete(`/auth/tokens/${tokenToRevoke.value.id}`);
    await fetchTokens();
    showRevokeConfirm.value = false;
    tokenToRevoke.value = null;
  } catch (err) {
    console.error('Failed to revoke API token:', err);
    error.value = err instanceof Error ? err.message : uiMessage('settings.APITokens.failedToRevokeToken');
  } finally {
    isLoading.value = false;
  }
};

const closeCreateModal = () => {
  showCreateModal.value = false;
  newTokenName.value = '';
  error.value = null;
};

const closeTokenModal = () => {
  showToken.value = false;
  createdToken.value = null;
};

const { copy: copyToken, copied: tokenCopied } = useCopyToClipboard();

const handleCopyToken = () => {
  if (createdToken.value) copyToken(createdToken.value);
};

const formatTimestamp = (timestamp: number | null) => {
  if (!timestamp) return t('settings.APITokens.never');
  return new Date(timestamp * 1000).toLocaleString(locale.value);
};

// Compute the actual server URL for the example
const exampleUrl = computed(() => {
  // If in production, use relative path since we're on same domain
  // Otherwise use the actual API_SERVER_URL (with IP)
  const baseUrl = API_SERVER_URL || window.location.origin;
  return `${baseUrl}/api/stats`;
});

onMounted(() => {
  fetchTokens();
});
</script>

<template>
  <div class="min-w-0 max-w-full space-y-12">
    <!-- Header -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg sm:text-xl font-semibold text-content-primary">
          {{ t('settings.APITokens.apiTokens') }}
        </h2>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm mt-1">
          {{ t('settings.APITokens.manageApiTokensForMachineToMachineAuthentication') }}
        </p>
      </div>
      <button
        @click="showCreateModal = true"
        class="min-h-11 min-w-11 max-w-full cfg-btn-primary flex items-center justify-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 4v16m8-8H4"
          />
        </svg>
        {{ t('settings.APITokens.createToken') }}
      </button>
    </div>

    <!-- Info Box -->
    <div class="bg-primary/opacity-light border border-primary/opacity-medium rounded-lg p-3 sm:p-4">
      <div class="flex gap-2 sm:gap-3">
        <svg
          class="w-4 h-4 sm:w-5 sm:h-5 text-primary flex-shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <div class="text-xs sm:text-sm text-content-secondary dark:text-content-muted">
          <i18n-t tag="p" keypath="settings.APITokens.authenticationHelp" scope="global">
  <template #tokens><strong>{{ t('settings.APITokens.apiTokens2') }}</strong></template>
  <template #header><code class="bg-background-mute dark:bg-white/opacity-subtle px-1 rounded font-mono">X-API-Key</code></template>
</i18n-t>
          <p class="mt-2">{{ t('settings.APITokens.tokensAreOnlyShownOnceAtCreationStore') }}</p>
        </div>
      </div>
    </div>

    <!-- Error Message -->
    <div v-if="error" class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-4">
      <div class="flex items-center gap-2 text-accent-red">
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        {{ error }}
      </div>
    </div>

    <!-- Loading State -->
    <div v-if="isLoading && tokens.length === 0" class="flex items-center justify-center py-12">
      <div class="text-center">
        <Spinner class="mx-auto mb-4" />
        <div class="text-content-secondary dark:text-content-muted">{{ t('settings.APITokens.loadingTokens') }}</div>
      </div>
    </div>

    <!-- Tokens List -->
    <div v-else-if="tokens.length > 0" class="space-y-3">
      <div
        v-for="token in tokens"
        :key="token.id"
        class="bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-lg p-3 sm:p-4 hover:bg-stroke-subtle dark:hover:bg-white/opacity-light transition-colors"
      >
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div class="flex-1">
            <div class="flex items-center gap-2 sm:gap-3">
              <svg
                class="w-4 h-4 sm:w-5 sm:h-5 text-primary flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
                />
              </svg>
              <div class="min-w-0 flex-1">
                <h3
                  class="text-content-primary font-medium text-sm sm:text-base break-all"
                >
                  {{ token.name }}
                </h3>
                <div
                  class="flex flex-col sm:flex-row sm:items-center sm:gap-4 mt-1 text-xs text-content-secondary dark:text-content-muted"
                >
                  <span class="truncate">{{ t('settings.APITokens.created') }} {{ formatTimestamp(token.created_at) }}</span>
                  <span class="truncate">{{ t('settings.APITokens.lastUsed') }} {{ formatTimestamp(token.last_used) }}</span>
                </div>
              </div>
            </div>
          </div>
          <button
            @click="openRevokeConfirm(token.id, token.name)"
            :disabled="isLoading"
            class="min-h-11 min-w-11 max-w-full w-full sm:w-auto px-3 py-1.5 bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium hover:bg-accent-red/opacity-medium text-accent-red rounded-lg border border-accent-red/opacity-heavy transition-colors disabled:opacity-50 text-sm"
          >
            {{ t('settings.APITokens.revoke') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Empty State -->
    <div v-else class="text-center py-12">
      <svg
        class="w-16 h-16 text-content-muted/opacity-heavy mx-auto mb-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
        />
      </svg>
      <h3 class="text-content-primary font-medium mb-2">{{ t('settings.APITokens.noApiTokens') }}</h3>
      <p class="text-content-secondary dark:text-content-muted text-sm mb-4">
        {{ t('settings.APITokens.createATokenToEnableApiAccess') }}
      </p>
      <button
        @click="showCreateModal = true"
        class="min-h-11 min-w-11 max-w-full cfg-btn-primary"
      >
        {{ t('settings.APITokens.createYourFirstToken') }}
      </button>
    </div>

    <!-- Create Token Modal -->
    <div
      v-if="showCreateModal"
      class="modal-backdrop"
      @click.self="closeCreateModal"
    >
      <div
        class="bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] p-6 max-w-md w-full shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <h3 class="text-xl font-semibold text-content-primary mb-4">
          {{ t('settings.APITokens.createApiToken') }}
        </h3>

        <div class="space-y-4">
          <div>
            <label
              class="block text-sm font-medium text-content-secondary dark:text-content-muted mb-2"
              >{{ t('settings.APITokens.tokenName') }}</label
            >
            <input
              v-model="newTokenName"
              type="text"
              :placeholder="t('settings.APITokens.eGProductionServerCiCdPipeline')"
              class="cfg-input min-h-11 placeholder-content-muted dark:placeholder-content-muted"
              @keydown.enter="createToken"
            />
            <p class="text-xs text-content-muted mt-1">
              {{ t('settings.APITokens.giveYourTokenADescriptiveNameToIdentify') }}
            </p>
          </div>

          <div class="flex flex-wrap justify-end gap-3 mt-6">
            <button
              @click="closeCreateModal"
              :disabled="isLoading"
              class="min-h-11 min-w-11 max-w-full px-4 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light transition-colors disabled:opacity-50"
            >
              {{ t('settings.APITokens.cancel') }}
            </button>
            <button
              @click="createToken"
              :disabled="isLoading || !newTokenName.trim()"
              class="min-h-11 min-w-11 max-w-full btn-primary"
            >
              {{ isLoading ? t('settings.APITokens.creating') : t('settings.APITokens.createToken') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Show Token Modal -->
    <div
      v-if="showToken && createdToken"
      class="modal-backdrop"
      @click.self="closeTokenModal"
    >
      <div
        class="bg-surface dark:bg-surface-elevated border border-stroke-subtle dark:border-stroke/opacity-medium rounded-[15px] p-6 max-w-lg w-full shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <h3 class="text-xl font-semibold text-content-primary mb-4">
          {{ t('settings.APITokens.tokenCreatedSuccessfully') }}
        </h3>

        <div class="space-y-4">
          <div class="bg-accent-amber/opacity-light border border-accent-amber/opacity-medium rounded-lg p-4">
            <div class="flex flex-wrap gap-3">
              <svg
                class="w-5 h-5 text-accent-amber flex-shrink-0 mt-0.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
              <div class="text-sm text-secondary">
                <strong>{{ t('settings.APITokens.saveThisTokenNow') }}</strong> {{ t('settings.APITokens.forSecurityReasonsItWillNotBeShown') }}
              </div>
            </div>
          </div>

          <div>
            <label
              class="block text-sm font-medium text-content-secondary dark:text-content-muted mb-2"
              >{{ t('settings.APITokens.yourApiToken') }}</label
            >
            <div class="flex flex-wrap gap-2">
              <input
                :value="createdToken"
                readonly
                class="modal-input-readonly flex-1 text-sm"
              />
              <button
                @click="handleCopyToken"
                :class="['flex items-center gap-2 transition-colors', tokenCopied ? 'btn-success' : 'btn-primary']"
              >
                <svg v-if="!tokenCopied" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <svg v-else class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                </svg>
                <CopyLabel :copied="tokenCopied" />
              </button>
            </div>
          </div>

          <div class="cfg-card p-4">
            <p class="text-sm text-content-secondary dark:text-content-muted mb-2"><strong>{{ t('settings.APITokens.usageExample') }}</strong></p>
            <code class="code-block">
              curl -H "X-API-Key: {{ createdToken }}" {{ exampleUrl }}
            </code>
          </div>

          <div class="flex justify-end mt-6">
            <button
              @click="closeTokenModal"
              class="min-h-11 min-w-11 max-w-full btn-primary"
            >
              {{ t('settings.APITokens.done') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Revoke Confirmation Dialog -->
  <ConfirmDialog
    :show="showRevokeConfirm"
    :title="t('settings.APITokens.revokeApiToken')"
    :message="t('settings.APITokens.areYouSureYouWantToRevokeThe', { p0: tokenToRevoke?.name })"
    :confirm-text="t('settings.APITokens.revoke')"
    :cancel-text="t('settings.APITokens.cancel')"
    variant="danger"
    @confirm="revokeToken"
    @close="showRevokeConfirm = false"
  />
</template>
