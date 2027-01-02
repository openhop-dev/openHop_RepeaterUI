<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useNeighborLocale } from '@/composables/useNeighborLocale';
import { useDistanceUnits } from '@/composables/useDistanceUnits';
import { ref, watch, computed, onUnmounted } from 'vue';
import { useSignalQuality } from '@/composables/useSignalQuality';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import CopyLabel from '@/components/ui/CopyLabel.vue';
import { formatRSSI, formatSNR, formatRouteType } from '@/utils/formatters';
import SignalBars from '@/components/ui/SignalBars.vue';
import L from 'leaflet';
import { createMapBaseLayer } from '@/utils/mapTiles';
import { escapeHtml } from '@/utils/escapeHtml';
import { refreshPopupWithoutPanning, setPopupCloseLabel } from '@/utils/mapPopup';
import 'leaflet/dist/leaflet.css';

defineOptions({ name: 'NeighborDetailsModal' });
const { t, locale } = useI18n();
const { formatDistance } = useDistanceUnits();
const { contactTypeLabel: formatContactType, formatTimestamp } = useNeighborLocale();


const { getSignalQuality } = useSignalQuality();
const { copy: _copyCoords, copied: coordsCopied } = useCopyToClipboard();

interface Neighbor {
  id: number;
  timestamp: number;
  pubkey: string;
  node_name: string | null;
  is_repeater: boolean;
  route_type: number | null;
  contact_type: string;
  latitude: number | null;
  longitude: number | null;
  first_seen: number;
  last_seen: number;
  rssi: number | null;
  snr: number | null;
  advert_count: number;
  is_new_neighbor: boolean;
  zero_hop: boolean;
}

interface Props {
  neighbor: Neighbor | null;
  isOpen: boolean;
  baseLatitude?: number | null;
  baseLongitude?: number | null;
}

const props = withDefaults(defineProps<Props>(), {
  baseLatitude: null,
  baseLongitude: null,
});

const emit = defineEmits<{
  close: [];
}>();

// Map ref
const mapContainer = ref<HTMLDivElement>();
let map: L.Map | null = null;
let baseLayer: ReturnType<typeof createMapBaseLayer> | null = null;
let initTimer: ReturnType<typeof setTimeout> | undefined;
const cleanupMap = () => {
  clearTimeout(initTimer);
  baseLayer?.dispose();
  baseLayer = null;
  map?.remove();
  map = null;
};
onUnmounted(() => {
  cleanupMap();
  document.body.style.overflow = '';
});

const getContactTypeColor = (contactType: string) => {
  const colors: Record<string, string> = {
    Unknown: 'text-content-muted',
    'Chat Node': 'text-primary',
    Repeater: 'text-accent-green',
    'Room Server': 'text-secondary',
    'Hybrid Node': 'text-accent-amber',
  };
  return colors[contactType] || 'text-content-muted';
};

const copyCoordinates = () => {
  if (!props.neighbor?.latitude || !props.neighbor?.longitude) return;
  const lat = props.neighbor.latitude.toFixed(6);
  const lon = props.neighbor.longitude.toFixed(6);
  _copyCoords(`${lat}, ${lon}`);
};

// Calculate distance if both base and neighbor coordinates exist
const distance = computed(() => {
  if (
    !props.neighbor?.latitude ||
    !props.neighbor?.longitude ||
    !props.baseLatitude ||
    !props.baseLongitude
  ) {
    return null;
  }

  const R = 6371; // Earth's radius in kilometers
  const dLat = ((props.neighbor.latitude - props.baseLatitude) * Math.PI) / 180;
  const dLng = ((props.neighbor.longitude - props.baseLongitude) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((props.baseLatitude * Math.PI) / 180) *
      Math.cos((props.neighbor.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
});

// Show map if coordinates are available
const hasCoordinates = computed(
  () =>
    props.neighbor?.latitude !== null &&
    props.neighbor?.longitude !== null &&
    props.neighbor?.latitude !== 0 &&
    props.neighbor?.longitude !== 0 &&
    Math.abs(props.neighbor?.latitude ?? 0) <= 90 &&
    Math.abs(props.neighbor?.longitude ?? 0) <= 180,
);

// Initialize map
const initMap = () => {
  if (!mapContainer.value || !props.neighbor || !hasCoordinates.value) return;

  // Clean up existing map
  cleanupMap();

  // Create map
  map = L.map(mapContainer.value, {
    center: [props.neighbor.latitude!, props.neighbor.longitude!],
    zoom: 13,
    zoomControl: true,
    attributionControl: true,
  });

  baseLayer = createMapBaseLayer(map);
  updateMiniMapLanguage();
  map.on('popupopen', (event: L.PopupEvent) => setPopupCloseLabel(event.popup, t('map.closePopup')));

  // Add neighbor marker
  const neighborIcon = L.divIcon({
    className: 'custom-marker',
    html: `<div style="width:2rem;height:2rem;border-radius:9999px;background:var(--color-primary);border:2px solid white;box-shadow:0 4px 6px -1px rgb(0 0 0/0.1);display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:0.75rem">${escapeHtml(props.neighbor.node_name?.charAt(0) || '?')}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

  L.marker([props.neighbor.latitude!, props.neighbor.longitude!], { icon: neighborIcon })
    .addTo(map)
    .bindPopup(
      () => `<b>${escapeHtml(props.neighbor?.node_name || t('neighbors.unknownNode'))}</b><br>${escapeHtml(props.neighbor?.pubkey.slice(0, 8) || '')}...`,
    );

  // Add base station marker and line if valid coordinates are available
  const hasValidBase =
    props.baseLatitude !== null &&
    props.baseLongitude !== null &&
    props.baseLatitude !== 0 &&
    props.baseLongitude !== 0 &&
    Math.abs(props.baseLatitude) <= 90 &&
    Math.abs(props.baseLongitude) <= 180;

  if (hasValidBase) {
    const routeColor =
      window
        .getComputedStyle(document.documentElement)
        .getPropertyValue('--color-primary')
        .trim() || 'deepskyblue';

    const baseIcon = L.divIcon({
      className: 'custom-marker',
      html: '<div class="w-8 h-8 rounded-full bg-accent-green/opacity-light border-2 border-white shadow-lg flex items-center justify-center text-white font-bold text-xs">B</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });

    L.marker([props.baseLatitude!, props.baseLongitude!], { icon: baseIcon })
      .addTo(map)
      .bindPopup(() => `<b>${escapeHtml(t('map.base'))}</b>`);

    // Draw line between base and neighbor
    L.polyline(
      [
        [props.baseLatitude!, props.baseLongitude!],
        [props.neighbor.latitude!, props.neighbor.longitude!],
      ],
      {
        color: routeColor,
        weight: 2,
        opacity: 0.6,
        dashArray: '5, 10',
      },
    ).addTo(map);

    // Fit bounds to show both markers
    const bounds = L.latLngBounds(
      [props.baseLatitude!, props.baseLongitude!],
      [props.neighbor.latitude!, props.neighbor.longitude!],
    );
    map.fitBounds(bounds, { padding: [50, 50] });
  }
};

const updateMiniMapLanguage = () => {
  const zoom = map?.zoomControl?.getContainer();
  for (const [selector, key] of [
    ['.leaflet-control-zoom-in', 'map.zoomIn'],
    ['.leaflet-control-zoom-out', 'map.zoomOut'],
  ]) {
    zoom?.querySelector(selector)?.setAttribute('title', t(key));
    zoom?.querySelector(selector)?.setAttribute('aria-label', t(key));
  }
  map?.eachLayer((layer) => {
    const popup = layer.getPopup?.();
    if (popup?.isOpen()) {
      refreshPopupWithoutPanning(popup);
      setPopupCloseLabel(popup, t('map.closePopup'));
    }
  });
};
watch(locale, updateMiniMapLanguage);

// Close modal on escape key
const handleKeyDown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    emit('close');
  }
};

// Handle backdrop click
const handleBackdropClick = (event: MouseEvent) => {
  if (event.target === event.currentTarget) {
    emit('close');
  }
};

// Lock body scroll when modal is open and init map
watch(
  () => props.isOpen,
  (isOpen) => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      // Init map after a short delay to ensure DOM is ready
      initTimer = setTimeout(() => {
        if (props.isOpen && hasCoordinates.value) {
          initMap();
        }
      }, 100);
    } else {
      document.body.style.overflow = '';
      // Cleanup map
      cleanupMap();
    }
  },
  { immediate: true },
);

// Get signal quality
const signalQuality = computed(() => {
  if (!props.neighbor) return null;
  return getSignalQuality(props.neighbor.rssi);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="modal" appear>
      <div
        v-if="isOpen && neighbor"
        class="modal-backdrop overflow-hidden ui-dialog-backdrop"
        @click="handleBackdropClick"
        @keydown="handleKeyDown"
        tabindex="0"
      >
        <!-- Modal Content -->
        <div class="relative w-full max-w-4xl flex flex-col ui-dialog" @click.stop>
          <!-- Glass Card Container -->
          <div
            class="bg-white dark:bg-surface-elevated backdrop-blur-xl rounded-[20px] shadow-2xl border border-stroke-subtle dark:border-white/opacity-light flex flex-col h-full overflow-hidden ui-dialog-surface"
          >
            <!-- Header -->
            <div class="flex items-start justify-between gap-3 pb-4 shrink-0 max-h-[40vh] overflow-y-auto ui-dialog-padding">
              <div class="flex-1 min-w-0">
                <h2 class="text-content-primary mb-1 break-all ui-dialog-title">
                  {{ neighbor.node_name || t('neighbors.unknownNode') }}
                </h2>
                <p
                  class="text-content-secondary dark:text-content-muted text-sm font-mono break-all"
                >
                  {{ neighbor.pubkey }}
                </p>
              </div>
              <div class="shrink-0 flex items-center gap-2">
                <!-- Close Button -->
                <button
                  type="button"
                  :aria-label="t('neighbors.closeDetails')"
                  @click="emit('close')"
                  class="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center rounded-full bg-background-mute dark:bg-white/opacity-light hover:bg-stroke-subtle dark:hover:bg-white/opacity-medium transition-colors duration-200 text-content-secondary dark:text-content-primary ui-icon-button"
                >
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M6 18L18 6M6 6l12 12"
                    ></path>
                  </svg>
                </button>
              </div>
            </div>

            <!-- Content Area -->
            <div class="flex-1 overflow-y-auto custom-scrollbar ui-dialog-inset">
              <!-- Basic Information -->
              <div class="mb-6">
                <h3 class="text-lg font-semibold text-content-primary mb-4">{{ t('neighbors.basic') }}</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.contactType') }}
                    </div>
                    <div class="font-medium" :class="getContactTypeColor(neighbor.contact_type)">
                      {{ formatContactType(neighbor.contact_type) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.routeType') }}
                    </div>
                    <div class="text-content-primary font-medium">
                      {{ formatRouteType(neighbor.route_type) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.zeroHop') }}
                    </div>
                    <div
                      class="font-medium"
                      :class="neighbor.zero_hop ? 'text-accent-green' : 'text-content-muted'"
                    >
                      {{ neighbor.zero_hop ? t('neighbors.yes') : t('neighbors.no') }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.advertCount') }}
                    </div>
                    <div class="text-content-primary font-medium">
                      {{ neighbor.advert_count.toLocaleString() }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- Signal Quality -->
              <div class="mb-6">
                <h3 class="text-lg font-semibold text-content-primary mb-4">{{ t('neighbors.signalQuality') }}</h3>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">RSSI</div>
                    <div class="text-content-primary font-medium">
                      {{ formatRSSI(neighbor.rssi) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">SNR</div>
                    <div class="text-content-primary font-medium">
                      {{ formatSNR(neighbor.snr) }}
                    </div>
                  </div>

                  <div
                    v-if="signalQuality"
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.signalStrength') }}
                    </div>
                    <div class="flex items-center gap-2">
                      <SignalBars :bars="signalQuality.bars" :color="signalQuality.color" />
                      <span class="text-sm font-medium" :class="signalQuality.color">
                        {{ t('packets.' + signalQuality.quality.toLowerCase()) }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Timestamps -->
              <div class="mb-6">
                <h3 class="text-lg font-semibold text-content-primary mb-4">{{ t('neighbors.timeline') }}</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.firstSeen') }}
                    </div>
                    <div class="text-content-primary text-sm">
                      {{ formatTimestamp(neighbor.first_seen) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.lastSeen') }}
                    </div>
                    <div class="text-content-primary text-sm">
                      {{ formatTimestamp(neighbor.last_seen) }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- Location Information - only show if coordinates exist -->
              <div v-if="hasCoordinates" class="mb-6">
                <h3 class="text-lg font-semibold text-content-primary mb-4">{{ t('neighbors.location') }}</h3>

                <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.latitude') }}
                    </div>
                    <div class="text-content-primary font-mono text-sm">
                      {{ neighbor.latitude?.toFixed(6) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ t('neighbors.longitude') }}
                    </div>
                    <div class="text-content-primary font-mono text-sm">
                      {{ neighbor.longitude?.toFixed(6) }}
                    </div>
                  </div>

                  <div
                    class="glass-card bg-background-mute dark:bg-black/opacity-medium p-4 rounded-[12px]"
                  >
                    <div class="text-content-muted text-xs uppercase tracking-wide mb-1">
                      {{ distance !== null ? t('neighbors.distance') : t('neighbors.coordinates') }}
                    </div>
                    <div v-if="distance !== null" class="text-content-primary font-medium">
                      {{ formatDistance(distance, 2) }}
                    </div>
                    <button
                      v-else
                      @click="copyCoordinates"
                      class="w-full px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5 bg-primary/opacity-medium hover:bg-primary/opacity-medium border border-primary/opacity-heavy text-primary ui-action-compact"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                        />
                      </svg>
                      <CopyLabel :copied="coordsCopied" />
                    </button>
                  </div>
                </div>

                <!-- Map -->
                <div
                  ref="mapContainer"
                  class="w-full h-96 rounded-[12px] overflow-hidden border border-stroke-subtle dark:border-white/opacity-light"
                ></div>
              </div>
            </div>

            <!-- Footer -->
            <div
              class="pt-4 border-t border-stroke-subtle dark:border-white/opacity-light flex-shrink-0 ui-dialog-padding"
            >
              <button
                @click="emit('close')"
                class="w-full px-4 py-2.5 rounded-lg font-medium transition-colors bg-primary/opacity-medium hover:bg-primary/opacity-medium border border-primary/opacity-heavy text-primary"
              >
                {{ t('neighbors.close') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Custom scrollbar for content area */
.custom-scrollbar::-webkit-scrollbar {
  width: 8px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--color-background) 25%, transparent);
  border-radius: 4px;
}

.dark .custom-scrollbar::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--color-surface) 25%, transparent);
}

.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--color-background) 35%, transparent);
}

.dark .custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--color-surface) 35%, transparent);
}

/* Modal transitions */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}

.modal-enter-active > div,
.modal-leave-active > div {
  transition:
    transform 0.3s ease,
    opacity 0.3s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from > div,
.modal-leave-to > div {
  transform: scale(0.95);
  opacity: 0;
}

/* Leaflet map custom styling */
:global(.leaflet-container) {
  background: transparent;
}

:global(.custom-marker) {
  background: transparent !important;
  border: none !important;
}
</style>
