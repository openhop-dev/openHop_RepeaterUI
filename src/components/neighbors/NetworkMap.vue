<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useDistanceUnits } from '@/composables/useDistanceUnits';
import { ref, onMounted, onUnmounted, watch, nextTick, computed, useId } from 'vue';
import Spinner from '@/components/ui/Spinner.vue';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Supercluster from 'supercluster';
import { formatRSSI, formatSNR } from '@/utils/formatters';
import { createMapBaseLayer } from '@/utils/mapTiles';
import { useNeighborLocale } from '@/composables/useNeighborLocale';
import { escapeHtml } from '@/utils/escapeHtml';
import { refreshPopupWithoutPanning, setPopupCloseLabel } from '@/utils/mapPopup';

const { t, locale } = useI18n();
const { distanceUnit, formatDistance } = useDistanceUnits();
const { contactTypeLabel, formatTimestamp } = useNeighborLocale();
const formatMapRssi = (value?: number | null) => value == null ? t('neighbors.notAvailable') : formatRSSI(value);
const formatMapSnr = (value?: number | null) => value == null ? t('neighbors.notAvailable') : formatSNR(value);
const htmlText = (key: string, params: Record<string, string | number> = {}) => escapeHtml(t(key, params));
const routeKeys = new Map([[0, 'transportFlood'], [1, 'flood'], [2, 'direct'], [3, 'transportDirect']]);
const routeLabel = (route: number | null) => {
  const key = routeKeys.get(route ?? -1);
  return key ? t('map.' + key) : t('neighbors.unknown');
};

// Prevent chrome detection errors
if (typeof window !== 'undefined' && !(window as unknown as Record<string, unknown>).chrome) {
  (window as unknown as Record<string, unknown>).chrome = { runtime: {} };
}

interface Advert {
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
  zero_hop?: boolean;
  // Optional jittered coordinates for identical coordinate handling
  jittered_latitude?: number;
  jittered_longitude?: number;
}

// GeoJSON Feature interface for supercluster
interface ClusterFeature {
  type: 'Feature';
  properties: {
    cluster?: boolean;
    cluster_id?: number;
    point_count?: number;
    point_count_abbreviated?: string;
    advert: Advert;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}

interface Props {
  adverts: Advert[];
  baseLatitude?: number | null;
  baseLongitude?: number | null;
  statsLoading?: boolean;
  showLegend?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  baseLatitude: null,
  baseLongitude: null,
  statsLoading: false,
  showLegend: true,
});

const emit = defineEmits<{
  'update:showLegend': [value: boolean];
}>();

const legendId = useId();

const toggleLegend = () => {
  emit('update:showLegend', !props.showLegend);
};

// Map refs
const mapContainer = ref<HTMLDivElement>();
let map: L.Map | null = null;
let baseMarker: L.Marker | null = null;
let baseLayer: ReturnType<typeof createMapBaseLayer> | null = null;
let disposed = false;
let initialization = 0;
const nodeMarkers = ref<Map<string, L.Marker>>(new Map());

// Clustering refs
let supercluster: Supercluster | null = null;
const clusterMarkers = ref<Map<string, L.Marker>>(new Map());
const connectionLines = ref<L.Polyline[]>([]);
const useClusteringRef = ref(true); // Re-enable clustering with fixed line creation
const clusterRadiusRef = ref(60); // Increased cluster radius to cluster less aggressively
const maxClusterZoomRef = ref(14); // Increased max zoom level for clustering

// Theme detection

const MAP_COLORS = {
  base: 'var(--color-accent-red)',
  unknown: 'var(--color-text-muted)',
  chatNode: 'var(--color-primary)',
  repeater: 'var(--color-secondary)',
  roomServer: 'var(--color-secondary)',
  hybrid: 'var(--color-accent-cyan)',
  directLine: 'var(--color-primary)',
  transportDirectLine: 'var(--color-secondary)',
  floodLine: 'var(--color-accent-cyan)',
  transportFloodLine: 'var(--color-accent-red)',
  cluster: 'var(--color-primary)',
  popupText: 'var(--color-text-secondary)',
  popupSubtle: 'var(--color-text-muted)',
  popupHeading: 'var(--color-text-primary)',
};

// Computed properties
const hasValidCoordinates = computed(
  () =>
    props.baseLatitude !== null &&
    props.baseLongitude !== null &&
    typeof props.baseLatitude === 'number' &&
    typeof props.baseLongitude === 'number' &&
    props.baseLatitude !== 0 &&
    props.baseLongitude !== 0 &&
    Math.abs(props.baseLatitude) <= 90 &&
    Math.abs(props.baseLongitude) <= 180,
);

const calculateDistance = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const R = 6371; // Earth's radius in kilometers
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

// Map cleanup
const cleanupMap = () => {
  ++initialization;
  baseLayer?.dispose();
  baseLayer = null;
  baseMarker = null;
  if (map) {
    // Remove all connection lines
    connectionLines.value.forEach((line) => {
      if (map) {
        line.remove();
      }
    });
    connectionLines.value.length = 0;

    map.remove();
    map = null;
  }
  nodeMarkers.value.clear();
  clusterMarkers.value.clear();
  supercluster = null;
};

// Convert adverts to GeoJSON features for clustering
const prepareClusterData = (adverts: Advert[]): ClusterFeature[] => {
  // Track coordinates to detect duplicates and apply jittering
  const coordinateCount = new Map<string, number>();

  return adverts
    .filter((advert) => advert.latitude !== null && advert.longitude !== null)
    .map((advert) => {
      let latitude = advert.latitude!;
      let longitude = advert.longitude!;

      // Create coordinate key for duplicate detection
      const coordKey = `${latitude.toFixed(6)}_${longitude.toFixed(6)}`;
      const count = coordinateCount.get(coordKey) || 0;
      coordinateCount.set(coordKey, count + 1);

      // Apply slight jittering for duplicate coordinates
      if (count > 0) {
        // Small random offset to separate overlapping nodes (about 50-100m)
        const jitterAmount = 0.001; // ~111m at equator
        const angle = count * 60 * (Math.PI / 180); // Spread in 60-degree increments
        latitude += Math.sin(angle) * jitterAmount * (count * 0.5);
        longitude += Math.cos(angle) * jitterAmount * (count * 0.5);
      }

      return {
        type: 'Feature',
        properties: {
          advert: {
            ...advert,
            // Store jittered coordinates for consistent marker placement
            jittered_latitude: latitude,
            jittered_longitude: longitude,
          },
        },
        geometry: {
          type: 'Point',
          coordinates: [longitude, latitude], // Note: longitude first for GeoJSON
        },
      };
    });
};

// Initialize supercluster with our data
const initializeCluster = (features: ClusterFeature[]) => {
  supercluster = new Supercluster({
    radius: clusterRadiusRef.value,
    maxZoom: maxClusterZoomRef.value,
    minPoints: 2, // Minimum points to form a cluster
  });

  supercluster.load(features);
};

// OpenStreetMap initialization with dark theme and animations
const initializeOpenStreetMap = async () => {
  if (disposed) return;
  if (!mapContainer.value || !hasValidCoordinates.value) {
    console.warn('Cannot initialize map: missing container or coordinates');
    return;
  }

  // Clean up existing map
  cleanupMap();

  const current = initialization;
  await nextTick();
  if (disposed || current !== initialization || !mapContainer.value) return;

  const lat = props.baseLatitude!;
  const lng = props.baseLongitude!;

  // Initialize the map
  map = L.map(mapContainer.value, {
    center: [lat, lng],
    zoom: 11,
    zoomControl: true,
    attributionControl: true,
    preferCanvas: false,
  });

  baseLayer = createMapBaseLayer(map);
  updateMapLanguage();
  map.on('popupopen', (event: L.PopupEvent) => setPopupCloseLabel(event.popup, t('map.closePopup')));

  try {
    // Create custom icons for different contact types
    const createCustomIcon = (color: string, isBase = false) => {
      const size = isBase ? 16 : 12;
      return L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color: ${color}; width: ${size}px; height: ${size}px; border-radius: 50%; border: 2px solid var(--color-surface); box-shadow: 0 2px 4px color-mix(in srgb, var(--color-background) 35%, transparent);"></div>`,
        iconSize: [size + 4, size + 4],
        iconAnchor: [(size + 4) / 2, (size + 4) / 2],
      });
    };

    // Create custom cluster icon with glass theme
    const createClusterIcon = (pointCount: number) => {
      const size = pointCount < 10 ? 30 : pointCount < 100 ? 40 : 50;

      return L.divIcon({
        className: 'custom-cluster-icon',
        html: `
          <div style="
            width: ${size}px;
            height: ${size}px;
            background: color-mix(in srgb, var(--color-primary) 20%, transparent);
            border: 2px solid var(--color-primary);
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            backdrop-filter: blur(10px);
            box-shadow: 0 4px 12px color-mix(in srgb, var(--color-primary) 35%, transparent);
            color: var(--color-text-primary);
            font-size: ${size < 35 ? '11px' : '13px'};
            font-weight: bold;
            text-shadow: 0 1px 2px color-mix(in srgb, var(--color-background) 45%, transparent);
          ">
            ${pointCount}
          </div>
        `,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
    };

    // Base station icon (larger, red)
    const baseIcon = createCustomIcon(MAP_COLORS.base, true);

    // Add base station marker
    baseMarker = L.marker([lat, lng], { icon: baseIcon, title: t('map.base') }).addTo(map!).bindPopup(() => `
        <div class="p-2">
          <strong style="color: ${MAP_COLORS.base};">${htmlText('map.base')}</strong><br>
          <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.base')}</span><br>
          <span class="text-xs" style="color: ${MAP_COLORS.popupSubtle};">${lat.toFixed(6)}, ${lng.toFixed(6)}</span>
        </div>
      `);

    // Color mapping for contact types - original colors
    const colorMap = {
      Unknown: MAP_COLORS.unknown,
      'Chat Node': MAP_COLORS.chatNode,
      Repeater: MAP_COLORS.repeater,
      'Room Server': MAP_COLORS.roomServer,
      'Hybrid Node': MAP_COLORS.hybrid,
    };

    // Create connection lines that render immediately so they stay visible across zoom changes.
    const createAnimatedConnectionLine = (
      advert: Advert,
      baseLat: number,
      baseLng: number,
      nodeColor: string,
      animationDelay = 0,
      forceLine = false,
    ) => {
      if (!map) {
        return;
      }

      // Only zero-hop contacts should have a connection line to base station.
      if (!forceLine && advert.zero_hop !== true) {
        return;
      }

      // Use jittered coordinates if available, otherwise original
      const endLat = advert.jittered_latitude || advert.latitude;
      const endLng = advert.jittered_longitude || advert.longitude;

      if (endLat === null || endLng === null) {
        return;
      }

      const routeType = advert.route_type || 0;
      let lineColor = nodeColor;
      let lineWeight = 3;
      let lineOpacity = 0.7;
      let dashArray = undefined;

      // Style lines based on route type - original logic
      if (routeType === 2) {
        lineColor = MAP_COLORS.directLine;
        lineWeight = 4;
        lineOpacity = 0.9;
      } else if (routeType === 1) {
        lineColor = MAP_COLORS.floodLine;
        dashArray = '10, 5';
        lineOpacity = 0.8;
      } else if (routeType === 3) {
        lineColor = MAP_COLORS.transportDirectLine;
        lineWeight = 5;
        lineOpacity = 0.95;
      } else if (routeType === 0) {
        lineColor = MAP_COLORS.transportFloodLine;
        dashArray = '12, 6';
        lineOpacity = 0.8;
      } else {
        lineColor = MAP_COLORS.unknown;
        dashArray = '2, 5';
        lineOpacity = 0.6;
      }

      const startPoint: [number, number] = [baseLat, baseLng];
      const endPoint: [number, number] = [endLat, endLng];

      const finalLine = L.polyline([startPoint, endPoint], {
        color: lineColor,
        weight: lineWeight,
        opacity: lineOpacity,
        dashArray: dashArray,
        className: 'connection-line',
        interactive: true,
        smoothFactor: 0,
      }).addTo(map);

      finalLine.bringToFront();
      requestAnimationFrame(() => {
        finalLine.redraw();
        finalLine.bringToFront();
      });

      finalLine.on('mouseover', () => {
        finalLine.setStyle({
          weight: lineWeight + 2,
          opacity: Math.min(lineOpacity + 0.2, 1),
        });
      });

      finalLine.on('mouseout', () => {
        finalLine.setStyle({
          weight: lineWeight,
          opacity: lineOpacity,
        });
      });

      const distance = calculateDistance(baseLat, baseLng, endLat, endLng);
      finalLine.bindPopup(() => `
        <div class="p-2">
          <strong style="color: ${nodeColor}">${escapeHtml(t('map.connection', { name: advert.node_name || t('neighbors.unknownNode') }))}</strong><br>
          <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.distance', { distance: formatDistance(distance, 2) })}</span><br>
          <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.route', { route: routeLabel(advert.route_type) })}</span><br>
          <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.signal', { rssi: formatMapRssi(advert.rssi), snr: formatMapSnr(advert.snr) })}</span>
        </div>
      `);

      connectionLines.value.push(finalLine);

      if (animationDelay > 0) {
        setTimeout(() => {
          finalLine.setStyle({ opacity: Math.min(lineOpacity + 0.1, 1) });
          finalLine.redraw();
          finalLine.bringToFront();
        }, animationDelay);
      }
    };

    const allClusterFeatures = prepareClusterData(props.adverts);

    const renderConnectionLines = () => {
      // Clear existing connection lines
      connectionLines.value.forEach((line) => {
        if (map) {
          line.remove();
        }
      });
      connectionLines.value.length = 0;

      allClusterFeatures.forEach((feature) => {
        const advert = feature.properties.advert;
        if (advert.latitude === null || advert.longitude === null) {
          return;
        }

        const color = colorMap[advert.contact_type as keyof typeof colorMap] || colorMap['Unknown'];

        createAnimatedConnectionLine(
          {
            ...advert,
            jittered_latitude: feature.geometry.coordinates[1],
            jittered_longitude: feature.geometry.coordinates[0],
          },
          lat,
          lng,
          color,
          0,
        );
      });
    };

    // Render markers based on current zoom and bounds
    const updateMarkersAndClusters = () => {
      if (!map || !supercluster) return;

      const bounds = map.getBounds();
      const zoom = Math.floor(map.getZoom());

      // Clear existing cluster markers
      clusterMarkers.value.forEach((marker) => {
        if (map) {
          marker.remove();
        }
      });
      clusterMarkers.value.clear();

      // Keep line rendering independent from visible marker bounds so long links
      // stay visible while zoomed into one end of the map.
      renderConnectionLines();

      // Get clusters for current bounds
      const clusters = supercluster!.getClusters(
        [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
        zoom,
      );

      // Add cluster markers or individual markers
      clusters.forEach((cluster) => {
        const [longitude, latitude] = cluster.geometry.coordinates;
        const props = cluster.properties;

        if (props.cluster) {
          // This is a cluster
          const marker = L.marker([latitude, longitude], {
            icon: createClusterIcon(props.point_count || 0),
          }).addTo(map!);

          // Handle cluster click to zoom in
          marker.on('click', () => {
            if (map && supercluster) {
              const expansionZoom = supercluster.getClusterExpansionZoom(props.cluster_id!);
              map.setView([latitude, longitude], expansionZoom);
            }
          });

          // Create cluster popup with node information
          const clusterLeaves = supercluster!.getLeaves(props.cluster_id!, Infinity);
          const nodeList = () => clusterLeaves
            .map((leaf) => {
              const leafAdvert = leaf.properties.advert;
              const leafColor =
                colorMap[leafAdvert.contact_type as keyof typeof colorMap] || colorMap['Unknown'];
              return `<div style="margin: 2px 0; color: ${leafColor};">
              • ${escapeHtml(leafAdvert.node_name || t('neighbors.unknownNode'))} (${escapeHtml(contactTypeLabel(leafAdvert.contact_type))})
            </div>`;
            })
            .join('');

          marker.bindPopup(() => `
            <div class="p-2">
              <strong style="color: ${MAP_COLORS.cluster};">${escapeHtml(t('map.cluster', { count: props.point_count || 0 }, props.point_count || 0))}</strong><br>
              <div style="max-height: 200px; overflow-y: auto; margin-top: 8px;">
                ${nodeList()}
              </div>
              <div style="margin-top: 8px; font-size: 11px; color: ${MAP_COLORS.popupSubtle};">
                ${htmlText('map.clusterHint')}
              </div>
            </div>
          `);

          clusterMarkers.value.set(`cluster-${props.cluster_id}`, marker);
        } else {
          // This is an individual marker
          const advert = props.advert as Advert;
          const color =
            colorMap[advert.contact_type as keyof typeof colorMap] || colorMap['Unknown'];
          const icon = createCustomIcon(color);

          // Use the coordinates from the cluster (already jittered)
          const markerLat = latitude; // Use cluster coordinates directly
          const markerLng = longitude;
          const distance = calculateDistance(lat, lng, markerLat, markerLng);

          const marker = L.marker([markerLat, markerLng], { icon }).addTo(map!).bindPopup(() => `
              <div class="p-2">
                <strong style="color: ${color}">${escapeHtml(advert.node_name || t('neighbors.unknownNode'))}</strong><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${escapeHtml(t('map.type', { type: contactTypeLabel(advert.contact_type) }))}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.distance', { distance: formatDistance(distance, 2) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.signal', { rssi: formatMapRssi(advert.rssi), snr: formatMapSnr(advert.snr) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.route', { route: routeLabel(advert.route_type) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.lastSeen', { time: formatTimestamp(advert.last_seen) })}</span>
                ${advert.jittered_latitude ? `<br><span class="text-xs" style="color: ${MAP_COLORS.popupSubtle};">${htmlText('map.adjusted')}</span>` : ''}
              </div>
            `);

          // Store marker for hover effects
          nodeMarkers.value.set(advert.pubkey, marker);
          clusterMarkers.value.set(`node-${advert.pubkey}`, marker);
        }
      });
    };

    // Fallback function for non-clustered marker creation (preserves original behavior)
    const addMarkersWithoutClustering = (baseLat: number, baseLng: number) => {
      let animationDelay = 0;

      // Apply coordinate jittering for identical positions
      allClusterFeatures.forEach((feature) => {
        const advert = feature.properties.advert;
        if (advert.latitude !== null && advert.longitude !== null) {
          const color =
            colorMap[advert.contact_type as keyof typeof colorMap] || colorMap['Unknown'];
          const icon = createCustomIcon(color);

          // Use jittered coordinates for marker placement
          const markerLat = advert.jittered_latitude || advert.latitude;
          const markerLng = advert.jittered_longitude || advert.longitude;

          // Add the marker (initially hidden, will show after line animation)
          const marker = L.marker([markerLat, markerLng], { icon }).addTo(map!).bindPopup(() => `
              <div class="p-2">
                <strong style="color: ${color}">${escapeHtml(advert.node_name || t('neighbors.unknownNode'))}</strong><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${escapeHtml(t('map.type', { type: contactTypeLabel(advert.contact_type) }))}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.distance', { distance: formatDistance(calculateDistance(baseLat, baseLng, markerLat, markerLng), 2) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.signal', { rssi: formatMapRssi(advert.rssi), snr: formatMapSnr(advert.snr) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.route', { route: routeLabel(advert.route_type) })}</span><br>
                <span class="text-sm" style="color: ${MAP_COLORS.popupText};">${htmlText('map.lastSeen', { time: formatTimestamp(advert.last_seen) })}</span>
                ${advert.jittered_latitude ? `<br><span class="text-xs" style="color: ${MAP_COLORS.popupSubtle};">${htmlText('map.adjusted')}</span>` : ''}
              </div>
            `);

          nodeMarkers.value.set(advert.pubkey, marker);

          // Initially hide the marker (using opacity only, no transforms)
          const markerElement = marker.getElement();
          if (markerElement) {
            markerElement.style.opacity = '0';
            markerElement.style.transition = 'opacity 0.5s ease-out';
          }

          // Create animated connection line
          createAnimatedConnectionLine(advert, baseLat, baseLng, color, animationDelay);

          // Show marker after animation completes
          setTimeout(() => {
            if (markerElement) {
              markerElement.style.opacity = '1';
            }
          }, animationDelay + 1000); // Reduced from 1500ms to 1000ms

          animationDelay += 100; // Reduced from 150ms to 100ms stagger
        }
      });
    };

    // Initialize clustering with current adverts
    if (useClusteringRef.value && props.adverts.length > 0) {
      try {
        initializeCluster(allClusterFeatures);

        // Set initial zoom to ensure some markers are visible individually
        const initialZoom = Math.min(14, map.getZoom()); // Start at zoom 14 or current zoom, whichever is lower
        map.setZoom(initialZoom);

        // Initial marker update with a small delay to ensure map is ready
        setTimeout(() => {
          try {
            updateMarkersAndClusters();
          } catch (clusterErr) {
            console.warn('Error updating clusters:', clusterErr);
            // Fallback to non-clustered mode
            addMarkersWithoutClustering(lat, lng);
          }
        }, 100);

        // Update markers when map moves or zooms
        const refreshMapLayers = () => {
          try {
            updateMarkersAndClusters();
            requestAnimationFrame(() => {
              connectionLines.value.forEach((line) => {
                line.redraw();
                line.bringToFront();
              });
            });
          } catch (err) {
            console.warn('Error updating clusters on map change:', err);
          }
        };

        map.on('moveend', refreshMapLayers);
        map.on('zoomend', refreshMapLayers);
        map.on('viewreset', refreshMapLayers);
      } catch (clusterInitErr) {
        console.warn('Error initializing clustering:', clusterInitErr);
        // Fallback to original non-clustered marker creation
        addMarkersWithoutClustering(lat, lng);
      }
    } else {
      // Fallback to original non-clustered marker creation
      addMarkersWithoutClustering(lat, lng);
    }

    // Force map resize after initialization
    setTimeout(() => {
      if (map) {
        map.invalidateSize();
      }
    }, 1000);
  } catch (err) {
    console.error('Error initializing map:', err);
  }
};

// Functions for table row hover effects (exposed to parent)
const highlightNode = (pubkey: string) => {
  const marker = nodeMarkers.value.get(pubkey);
  if (marker) {
    const element = marker.getElement();
    if (element) {
      // Find the actual div inside the custom icon
      const iconDiv = element.querySelector('div');
      if (iconDiv) {
        iconDiv.classList.add('marker-highlight');
      }
    }
  }
};

const unhighlightNode = (pubkey: string) => {
  const marker = nodeMarkers.value.get(pubkey);
  if (marker) {
    const element = marker.getElement();
    if (element) {
      // Find the actual div inside the custom icon
      const iconDiv = element.querySelector('div');
      if (iconDiv) {
        iconDiv.classList.remove('marker-highlight');
      }
    }
  }
};

// Expose functions to parent
defineExpose({
  highlightNode,
  unhighlightNode,
  initializeOpenStreetMap,
});

const updateMapLanguage = () => {
  baseMarker?.getElement()?.setAttribute('title', t('map.base'));
  baseMarker?.getElement()?.setAttribute('aria-label', t('map.base'));
  const zoom = map?.zoomControl?.getContainer();
  for (const [selector, key] of [
    ['.leaflet-control-zoom-in', 'map.zoomIn'],
    ['.leaflet-control-zoom-out', 'map.zoomOut'],
  ]) {
    const button = zoom?.querySelector(selector);
    button?.setAttribute('title', t(key));
    button?.setAttribute('aria-label', t(key));
  }
  map?.eachLayer((layer) => {
    const popup = layer.getPopup?.();
    if (popup?.isOpen()) {
      refreshPopupWithoutPanning(popup);
      setPopupCloseLabel(popup, t('map.closePopup'));
    }
  });
};

watch([locale, distanceUnit], updateMapLanguage);

// Watch for prop changes
watch(
  () => props.adverts,
  () => {
    if (hasValidCoordinates.value && (map || props.adverts.length > 0)) {
      setTimeout(() => {
        initializeOpenStreetMap();
      }, 100);
    }
  },
  { immediate: false, deep: true },
);

// If base coordinates arrive after mount (slow stats response on marginal links),
// initialise the map now that we have what we need
watch(hasValidCoordinates, (isValid) => {
  if (isValid && props.adverts.length > 0 && !map) {
    nextTick(() => initializeOpenStreetMap());
  }
});

// Lifecycle
onMounted(() => {
  if (hasValidCoordinates.value && props.adverts.length > 0) {
    setTimeout(() => {
      initializeOpenStreetMap();
    }, 300);
  }
});

onUnmounted(() => {
  disposed = true;
  cleanupMap();
});
</script>

<template>
  <div class="map-container">
    <!-- Placeholder when coordinates are unavailable -->
    <div
      v-if="!hasValidCoordinates"
      class="flex items-center justify-center h-96 glass-card backdrop-blur border border-stroke-subtle rounded-xl shadow-sm dark:shadow-none"
    >
      <!-- Stats still in flight — show spinner -->
      <div
        v-if="props.statsLoading"
        class="flex items-center gap-2 text-content-secondary dark:text-content-muted"
      >
        <Spinner size="xs" />
        <p class="text-xs sm:text-sm">{{ t('map.loading') }}</p>
      </div>

      <!-- Stats returned but no valid coordinates configured -->
      <div v-else class="text-center text-content-primary">
        <svg
          class="w-8 h-8 mx-auto mb-2 text-content-muted"
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path
            d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z"
          />
        </svg>
        <p class="text-sm text-content-primary">{{ t('map.noCoordinates') }}</p>
        <p class="text-xs text-content-secondary dark:text-content-muted">
          {{ t('map.configureLocation') }}
        </p>
      </div>
    </div>

    <!-- Map container -->
    <div
      v-else
      ref="mapContainer"
      class="leaflet-map-container h-[50vh] min-h-[320px] sm:h-[55vh] lg:h-[60vh] w-full glass-card backdrop-blur border border-stroke-subtle rounded-xl overflow-hidden shadow-sm dark:shadow-none"
      style="position: relative"
    />

    <!-- Legend Toggle Button -->
    <button
      v-if="hasValidCoordinates && adverts.length > 0"
      @click="toggleLegend"
      :aria-label="showLegend ? t('map.hideLegend') : t('map.showLegend')"
      :aria-expanded="showLegend"
      :aria-controls="legendId"
      class="min-h-11 min-w-11 absolute bottom-3 right-3 z-200 flex items-center gap-2 px-3 py-2 bg-surface/opacity-heavy border border-stroke-subtle rounded-lg text-content-secondary hover:bg-background-mute hover:text-content-primary transition-colors text-sm backdrop-blur-sm"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
      <span class="hidden sm:inline">{{ showLegend ? t('map.hide') : t('map.show') }}</span>
    </button>

    <!-- Legend overlay -->
    <div v-if="hasValidCoordinates && adverts.length > 0 && showLegend" :id="legendId"
      role="region"
      :aria-label="t('map.legend')"
      tabindex="0"
      class="map-legend z-200">
      <!-- Node Types -->
      <div class="legend-section">
        <div class="legend-subtitle">{{ t('map.nodeTypes') }}</div>
        <div class="legend-items">
          <div class="legend-item">
            <div class="legend-icon" style="background-color: var(--color-accent-red)"></div>
            <span>{{ t('map.base') }}</span>
          </div>
          <div class="legend-item">
            <div class="legend-icon" style="background-color: var(--color-primary)"></div>
            <span>{{ t('map.chat') }}</span>
          </div>
          <div class="legend-item">
            <div class="legend-icon" style="background-color: var(--color-secondary)"></div>
            <span>{{ t('map.repeater') }}</span>
          </div>
          <div class="legend-item">
            <div class="legend-icon" style="background-color: var(--color-secondary)"></div>
            <span>{{ t('map.room') }}</span>
          </div>
          <div class="legend-item">
            <div class="legend-icon" style="background-color: var(--color-accent-cyan)"></div>
            <span>{{ t('map.hybrid') }}</span>
          </div>
        </div>
      </div>

      <!-- Route Types -->
      <div class="legend-section">
        <div class="legend-subtitle">{{ t('map.routeTypes') }}</div>
        <div class="legend-items">
          <div class="legend-item">
            <div class="legend-line" style="background: var(--color-primary); height: 3px"></div>
            <span>{{ t('map.direct') }}</span>
          </div>
          <div class="legend-item">
            <div class="legend-line" style="background: var(--color-secondary); height: 4px"></div>
            <span>{{ t('map.transportDirect') }}</span>
          </div>
          <div class="legend-item">
            <div
              class="legend-line legend-line-dashed"
              style="color: var(--color-accent-cyan)"
            ></div>
            <span>{{ t('map.flood') }}</span>
          </div>
          <div class="legend-item">
            <div
              class="legend-line legend-line-dashed"
              style="color: var(--color-accent-red)"
            ></div>
            <span>{{ t('map.transportFlood') }}</span>
          </div>
        </div>
      </div>

      <div class="legend-footer">
        {{ t('map.visible', adverts.length) }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-container {
  position: relative;
  background: transparent;
  border-radius: 15px;
  overflow: hidden;
}

.leaflet-map-container {
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--color-background) 88%, transparent) 0%,
    color-mix(in srgb, var(--color-background-mute) 92%, transparent) 100%
  );
  backdrop-filter: blur(20px);
}

/* Map legend styling */
.map-legend {
  position: absolute;
  top: 10px;
  right: 10px;
  background: color-mix(in srgb, var(--color-surface) 82%, transparent);
  border: 1px solid var(--color-border-subtle);
  border-radius: 15px;
  padding: 12px;
  font-size: 12px;
  color: var(--color-text-primary);
  backdrop-filter: blur(20px);
  min-width: 150px;
  max-width: min(180px, calc(100% - 4.5rem));
  max-height: calc(100% - 5rem);
  overflow-y: auto;
  overflow-wrap: anywhere;
  box-shadow: 0 8px 32px color-mix(in srgb, var(--color-background) 35%, transparent);
}

.legend-title {
  font-weight: bold;
  margin-bottom: 10px;
  color: var(--color-text-primary);
  font-size: 13px;
}

.legend-section {
  margin-bottom: 10px;
}

.legend-section:last-of-type {
  margin-bottom: 8px;
}

.legend-subtitle {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--color-text-secondary);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.legend-footer {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
  color: var(--color-text-muted);
  font-size: 10px;
  text-align: center;
}

.legend-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.legend-icon {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1px solid var(--color-border-subtle);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-background) 25%, transparent);
  flex-shrink: 0;
}

.legend-icon.cluster-icon {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--color-primary);
  backdrop-filter: blur(5px);
}

.legend-line {
  width: 16px;
  height: 2px;
  border-radius: 1px;
  flex-shrink: 0;
  position: relative;
}

.legend-line-dashed {
  background-image: repeating-linear-gradient(
    90deg,
    currentColor 0px,
    currentColor 4px,
    transparent 4px,
    transparent 8px
  ) !important;
  background-color: transparent !important;
}

@media (max-width: 639px) {
  :global(.leaflet-control-zoom a),
  :global(.leaflet-touch .leaflet-bar.leaflet-control-zoom a) {
    width: 44px;
    height: 44px;
    line-height: 44px;
  }

  :global(.leaflet-popup-close-button) {
    width: 44px !important;
    height: 44px !important;
    line-height: 44px !important;
  }

  :global(.leaflet-popup-content) {
    max-width: calc(100vw - 5rem);
    max-height: min(320px, 60vh);
    overflow-y: auto;
    overflow-wrap: anywhere;
    margin-top: 44px;
  }
}

/* Custom marker highlight animation for table hover */
:global(.marker-highlight) {
  position: relative !important;
  z-index: 1000 !important;
  animation: marker-glow 1s ease-in-out infinite !important;
  border-radius: 50% !important;
  box-shadow:
    0 0 0 3px var(--color-primary),
    0 0 8px var(--color-primary),
    0 0 16px var(--color-primary) !important;
  transform: scale(1.2) !important;
}

@keyframes marker-glow {
  0%,
  100% {
    box-shadow:
      0 0 0 3px var(--color-primary),
      0 0 8px var(--color-primary),
      0 0 16px var(--color-primary);
    filter: brightness(1);
  }
  50% {
    box-shadow:
      0 0 0 5px var(--color-primary),
      0 0 12px var(--color-primary),
      0 0 24px var(--color-primary);
    filter: brightness(1.3);
  }
}

@keyframes pulse-highlight {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary) 70%, transparent);
  }
  70% {
    box-shadow: 0 0 0 8px color-mix(in srgb, var(--color-primary) 0%, transparent);
  }
  100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary) 0%, transparent);
  }
}

/* Leaflet popup customization for dark theme */
:global(.leaflet-popup-content-wrapper) {
  background: color-mix(in srgb, var(--color-surface) 82%, transparent) !important;
  color: var(--color-text-primary) !important;
  border-radius: 15px !important;
  box-shadow: 0 8px 32px color-mix(in srgb, var(--color-background) 35%, transparent) !important;
  border: 1px solid var(--color-border-subtle) !important;
  backdrop-filter: blur(20px) !important;
}

:global(.leaflet-popup-tip) {
  background: color-mix(in srgb, var(--color-surface) 82%, transparent) !important;
  border: 1px solid var(--color-border-subtle) !important;
}

:global(.leaflet-popup-close-button) {
  color: var(--color-text-muted) !important;
  font-size: 18px !important;
}

:global(.leaflet-popup-close-button:hover) {
  color: var(--color-text-primary) !important;
}

/* Custom marker styling */
:global(.custom-div-icon) {
  background: transparent !important;
  border: none !important;
}

/* Custom cluster marker styling */
:global(.custom-cluster-icon) {
  background: transparent !important;
  border: none !important;
}

:global(.custom-cluster-icon div) {
  transition: all 0.3s ease !important;
  cursor: pointer !important;
}

:global(.custom-cluster-icon:hover div) {
  transform: scale(1.1) !important;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--color-primary) 50%, transparent) !important;
}

/* Leaflet control styling for dark theme */
:global(.leaflet-control-zoom) {
  border: 1px solid var(--color-border-subtle) !important;
  border-radius: 15px !important;
  overflow: hidden;
  backdrop-filter: blur(20px) !important;
}

:global(.leaflet-control-zoom a) {
  background-color: color-mix(in srgb, var(--color-surface) 82%, transparent) !important;
  color: var(--color-text-primary) !important;
  border-bottom: 1px solid var(--color-border-subtle) !important;
  transition: all 0.2s ease !important;
}

:global(.leaflet-control-zoom a:hover) {
  background-color: color-mix(in srgb, var(--color-background-mute) 55%, transparent) !important;
  color: var(--color-text-primary) !important;
}

:global(.leaflet-control-attribution) {
  background-color: color-mix(in srgb, var(--color-surface-elevated) 80%, transparent) !important;
  color: var(--color-text-muted) !important;
  border-top: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent) !important;
  border-radius: 4px !important;
  padding: 4px 8px !important;
  font-size: 11px !important;
}

:global(.leaflet-control-attribution a) {
  color: var(--openhop-blue-light) !important;
  text-decoration: none;
}

:global(.leaflet-control-attribution a:hover) {
  color: var(--color-accent-cyan) !important;
  text-decoration: underline;
}

:global(.leaflet-bottom.leaflet-left .leaflet-control-attribution) {
  margin-left: 10px !important;
  margin-bottom: 10px !important;
}

/* Manual attribution styling to replace leaflet control */
.map-attribution {
  position: absolute;
  bottom: 10px;
  left: 10px;
  background: color-mix(in srgb, var(--color-surface) 82%, transparent);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border-subtle);
  border-radius: 15px;
  padding: 4px 8px;
  font-size: 10px;
  backdrop-filter: blur(20px);
}
</style>
