<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useNeighborLocale } from '@/composables/useNeighborLocale';
const { t } = useI18n();
const { contactTypeLabel } = useNeighborLocale();

interface Neighbor {
  id: number;
  timestamp?: number;
  pubkey?: string;
  node_name?: string | null;
  is_repeater?: boolean;
  route_type?: number | null;
  contact_type?: string;
  latitude?: number | null;
  longitude?: number | null;
  first_seen?: number;
  last_seen?: number;
  rssi?: number | null;
  snr?: number | null;
  advert_count?: number;
  is_new_neighbor?: boolean;
  short_name?: string;
  long_name?: string;
  node_num?: number;
  node_num_hex?: string;
  hw_model?: string;
}

interface Props {
  show: boolean;
  neighbor: Neighbor | null;
}

interface Emits {
  (e: 'close'): void;
  (e: 'delete', neighborId: number): void;
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

// Handle delete
const handleDelete = () => {
  if (!props.neighbor) return;
  emit('delete', props.neighbor.id);
  handleClose();
};

// Handle close
const handleClose = () => {
  emit('close');
};

</script>

<template>
  <Teleport to="body">
  <!-- Modal Backdrop -->
  <div
    v-if="show && neighbor"
    @click.self="handleClose()"
    class="modal-backdrop-heavy ui-dialog-backdrop"
  >
    <!-- Modal Content -->
    <div
      class="modal-card max-w-md overflow-y-auto [overflow-wrap:anywhere] ui-dialog ui-dialog-padding ui-dialog-scroll"
    >
      <!-- Header -->
      <div class="flex items-start gap-3 mb-6 ui-dialog-header">
        <svg class="w-6 h-6 shrink-0 text-accent-red" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z"
          />
        </svg>
        <div>
          <h3 class="text-content-primary ui-dialog-title">
            {{ t('neighbors.deleteHeading') }}
          </h3>
          <p class="text-content-secondary dark:text-content-muted text-sm mt-1">
            {{ t('neighbors.deleteQuestion') }}
          </p>
        </div>
        <button
          @click="handleClose"
          type="button"
          :aria-label="t('neighbors.closeDelete')"
          class="min-h-11 min-w-11 shrink-0 ml-auto text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary transition-colors ui-icon-button"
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

      <!-- Neighbor Info -->
      <div
        class="bg-background-mute dark:bg-white/opacity-subtle border border-stroke-subtle dark:border-stroke/opacity-light rounded-lg p-4 mb-6"
      >
        <div class="flex items-center gap-3">
          <div class="flex-1 min-w-0">
            <div class="text-content-primary font-medium break-words">
              {{ neighbor?.node_name || neighbor?.long_name || neighbor?.short_name || t('neighbors.unknown') }}
            </div>
            <div class="text-content-secondary dark:text-content-muted text-sm font-mono">
              ID: {{ neighbor?.node_num_hex || neighbor?.node_num || neighbor?.id || 'N/A' }}
            </div>
            <div v-if="neighbor?.contact_type" class="text-white/50 text-xs">
              {{ contactTypeLabel(neighbor.contact_type) }}
            </div>
            <div v-if="neighbor?.hw_model" class="text-white/50 text-xs">
              {{ neighbor.hw_model }}
            </div>
          </div>
        </div>
      </div>

      <div class="bg-accent-red/opacity-light border border-accent-red/opacity-medium rounded-lg p-4 mb-6">
        <div class="flex items-center gap-2 text-accent-red text-sm">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>{{ t('neighbors.irreversible') }}</span>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="flex gap-3 ui-dialog-actions">
        <button
          @click="handleClose"
          class="flex-1 px-4 py-3 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light border border-stroke-subtle dark:border-stroke/opacity-medium text-content-primary rounded-lg transition-colors"
        >
          {{ t('neighbors.cancel') }}
        </button>

        <button
          @click="handleDelete"
          class="modal-btn-danger"
        >
          {{ t('neighbors.delete') }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>
</template>
