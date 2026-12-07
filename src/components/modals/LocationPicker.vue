<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from 'vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useI18n } from 'vue-i18n';
import 'leaflet/dist/leaflet.css';
import { createMapBaseLayer } from '@/utils/mapTiles';
import type { Map, Marker, LeafletMouseEvent } from 'leaflet';

const { t } = useI18n();

const props = defineProps<{
  isOpen: boolean;
  latitude: number;
  longitude: number;
}>();

const emit = defineEmits<{
  close: [];
  select: [{ latitude: number; longitude: number }];
}>();

const roundCoord = (v: number) => Math.round(v * 1e6) / 1e6;

const mapContainer = ref<HTMLDivElement | null>(null);
const selectedLat = ref(roundCoord(props.latitude || 0));
const selectedLng = ref(roundCoord(props.longitude || 0));
let map: Map | null = null;
let marker: Marker | null = null;
let baseLayer: ReturnType<typeof createMapBaseLayer> | null = null;
let generation = 0;
let disposed = false;

const initMap = async () => {
  if (!mapContainer.value) return;

  // Clean up existing map if any
  cleanupMap();
  const current = generation;

  try {
    // Dynamically import Leaflet
    const L = (await import('leaflet')).default;

    // Fix for default marker icon
    delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });

    await nextTick();
    if (disposed || !props.isOpen || current !== generation || !mapContainer.value) return;

    // Initialize map
    const initLat = selectedLat.value || 0;
    const initLng = selectedLng.value || 0;
    const zoom = initLat === 0 && initLng === 0 ? 2 : 13;

    map = L.map(mapContainer.value).setView([initLat, initLng], zoom);

    baseLayer = createMapBaseLayer(map);

    // Add marker if coordinates exist
    if (initLat !== 0 || initLng !== 0) {
      marker = L.marker([initLat, initLng]).addTo(map);
    }

    // Click to set location
    map.on('click', (e: LeafletMouseEvent) => {
      if (!map) return;
      selectedLat.value = roundCoord(e.latlng.lat);
      selectedLng.value = roundCoord(e.latlng.lng);

      if (marker) {
        marker.setLatLng(e.latlng);
      } else {
        marker = L.marker(e.latlng).addTo(map);
      }
    });

    // Force map to resize
    setTimeout(() => {
      map?.invalidateSize();
    }, 200);
  } catch (error) {
    console.error('Failed to initialize map:', error);
  }
};

const cleanupMap = () => {
  ++generation;
  baseLayer?.dispose();
  baseLayer = null;
  if (map) {
    map.remove();
    map = null;
    marker = null;
  }
};

watch(
  () => props.isOpen,
  async (isOpen) => {
    if (isOpen) {
      await nextTick();
      await initMap();
    } else {
      // Cleanup map when modal closes
      cleanupMap();
    }
  },
  { immediate: true },
);

watch(
  () => [props.latitude, props.longitude],
  ([lat, lng]) => {
    selectedLat.value = roundCoord(lat);
    selectedLng.value = roundCoord(lng);
  },
);

const handleSelect = () => {
  emit('select', {
    latitude: roundCoord(selectedLat.value),
    longitude: roundCoord(selectedLng.value),
  });
  emit('close');
};

const handleClose = () => {
  emit('close');
};

// Get current location
const getCurrentLocation = () => {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        selectedLat.value = roundCoord(position.coords.latitude);
        selectedLng.value = roundCoord(position.coords.longitude);

        if (map) {
          map.setView([selectedLat.value, selectedLng.value], 13);

          const L = (await import('leaflet')).default;
          if (!map || disposed || !props.isOpen) return;
          if (marker) {
            marker.setLatLng([selectedLat.value, selectedLng.value]);
          } else {
            marker = L.marker([selectedLat.value, selectedLng.value]).addTo(map);
          }
        }
      },
      (error) => {
        console.error('Error getting location:', error);
        alert(t('dialogs.locationPicker.unableToGetCurrentLocationPleaseCheck'));
      },
    );
  } else {
    alert(t('dialogs.locationPicker.geolocationIsNotSupportedByThisBrowser'));
  }
};

// Cleanup on component unmount
onUnmounted(() => {
  disposed = true;
  cleanupMap();
});
const dialog = ref<HTMLElement | null>(null);
useDialogFocus(
  computed(() => props.isOpen),
  dialog,
  handleClose,
);
</script>

<template>
  <Teleport to="body">
    <div v-if="isOpen" class="modal-backdrop z-[400]!" @click.self="handleClose">
      <div
        ref="dialog"
        class="dialog-shell glass-card border border-stroke-subtle dark:border-white/opacity-medium rounded-[15px] w-full max-w-3xl max-h-[90dvh] flex flex-col shadow-2xl"
        role="dialog"
        aria-modal="true"
        :aria-label="t('dialogs.locationPicker.selectLocation')"
      >
        <!-- Header -->
        <div
          class="flex items-center justify-between p-6 border-b border-stroke-subtle dark:border-stroke/opacity-light"
        >
          <h3 class="text-xl font-semibold text-content-primary">
            {{ t('dialogs.locationPicker.selectLocation') }}
          </h3>
          <button
            @click="handleClose"
            class="text-content-secondary dark:text-content-muted hover:text-content-primary dark:hover:text-content-primary transition-colors"
            :aria-label="t('dialogs.locationPicker.closeAction')"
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

        <div class="dialog-scroll">
          <!-- Map Container -->
          <div class="relative h-[min(36dvh,400px)] min-h-[160px]">
            <div ref="mapContainer" class="absolute inset-0 rounded-b-[15px] overflow-hidden"></div>
          </div>

          <!-- Coordinates Display & Actions -->
          <div class="p-6 border-t border-stroke-subtle dark:border-stroke/opacity-light space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  class="block text-sm font-medium text-content-secondary dark:text-content-muted mb-2"
                  >{{ t('dialogs.locationPicker.latitude') }}</label
                >
                <input
                  v-model.number="selectedLat"
                  type="number"
                  step="0.000001"
                  class="modal-input-readonly"
                  readonly
                />
              </div>
              <div>
                <label
                  class="block text-sm font-medium text-content-secondary dark:text-content-muted mb-2"
                  >{{ t('dialogs.locationPicker.longitude') }}</label
                >
                <input
                  v-model.number="selectedLng"
                  type="number"
                  step="0.000001"
                  class="modal-input-readonly"
                  readonly
                />
              </div>
            </div>

            <p class="text-content-muted text-xs text-center">
              {{ t('dialogs.locationPicker.clickOnTheMapToSelectA') }}
            </p>
          </div>
        </div>
        <div class="modal-actions flex flex-wrap gap-3 p-3">
          <button
            @click="getCurrentLocation"
            class="modal-btn-cancel basis-full sm:basis-auto flex items-center justify-center gap-2"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            {{ t('dialogs.locationPicker.useCurrentLocation') }}
          </button>
          <button
            @click="handleClose"
            class="px-6 py-2 bg-background-mute dark:bg-white/opacity-subtle hover:bg-stroke-subtle dark:hover:bg-white/opacity-light text-content-primary rounded-lg border border-stroke-subtle dark:border-stroke/opacity-medium transition-colors text-sm"
          >
            {{ t('dialogs.locationPicker.cancel') }}
          </button>
          <button
            @click="handleSelect"
            class="px-6 py-2 bg-primary/opacity-medium hover:bg-primary/opacity-medium text-content-primary rounded-lg border border-primary/opacity-heavy transition-colors text-sm"
          >
            {{ t('dialogs.locationPicker.selectLocation') }}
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

/* Import Leaflet CSS dynamically */
@import 'leaflet/dist/leaflet.css';
</style>
