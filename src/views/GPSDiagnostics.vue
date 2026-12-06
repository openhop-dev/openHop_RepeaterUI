<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import ApiService, { API_SERVER_URL } from '@/utils/api';
import { getToken, isTokenExpired } from '@/utils/auth';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import type { GPSDiagnostics, GPSSatellite } from '@/types/api';

defineOptions({ name: 'GPSDiagnosticsView' });

type DetailRow = [string, unknown, string?];
type GlobeSatellite = {
  key: string;
  prn: string;
  x: number;
  y: number;
  size: number;
  used: boolean;
  snr: number;
  elevation: number;
  azimuth: number;
  raw: GPSSatellite;
};

type GlobeRenderer = {
  update: (data: GPSDiagnostics | null) => void;
  dispose: () => void;
};

type StableSatRow = {
  prn: string;
  data: GPSSatellite;
  used: boolean;
  stale: boolean;
  staleTimer: ReturnType<typeof setTimeout> | null;
};

// Use the smaller 1024 texture on mobile — the 2048 version expands to ~10 MB of GPU
// memory (with mipmaps) which contributes to iOS tab kills on memory-constrained devices.
const EARTH_TEXTURE_URL = window.innerWidth < 1024
  ? 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/earth_atmos_1024.jpg'
  : 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/earth_atmos_2048.jpg';

// ── Page tabs ────────────────────────────────────────────────────────────────
type PageTab = 'overview' | 'satellites' | 'details';
const activeTab = ref<PageTab>('overview');

// ── Globe card inner tab ─────────────────────────────────────────────────────
type GlobeTab = 'globe' | 'table';
const activeGlobeTab = ref<GlobeTab>('globe');

// ── Accordion open state (detail groups) ────────────────────────────────────
const openGroups = ref(new Set<string>());
const toggleGroup = (title: string) => {
  if (openGroups.value.has(title)) {
    openGroups.value.delete(title);
  } else {
    openGroups.value.add(title);
  }
  openGroups.value = new Set(openGroups.value);
};

const gps = ref<GPSDiagnostics | null>(null);
const isLoading = ref(true);
const error = useUiMessageRef(t, null);
const lastLoaded = ref<Date | null>(null);
const showRawSnapshot = ref(false);
const eventSource = ref<EventSource | null>(null);
const appRuntime = useAppRuntimeStore();
const globeStage = ref<HTMLElement | null>(null);
const globeCanvas = ref<HTMLCanvasElement | null>(null);
const globeWebglFailed = ref(false);
const globeStatus = useUiMessageRef(t, uiMessage('screens.GPSDiagnostics.waiting_for_satellite_data'));
const hoveredGlobeSatellite = ref<GlobeSatellite | null>(null);
const globeTooltipStyle = ref<Record<string, string>>({ left: '0px', top: '0px' });

const status = computed(() => gps.value?.status ?? {});
const fix = computed(() => gps.value?.fix ?? {});
const position = computed(() => gps.value?.position ?? {});
const gpsPosition = computed(() => gps.value?.gps_position ?? gps.value?.position ?? {});
const manualPosition = computed(() => gps.value?.manual_position ?? null);
const positionMeta = computed(() => {
  const meta = gps.value?.position_meta ?? {};
  const gpsFixValid = meta.gps_fix_valid ?? Boolean(status.value.fix_valid);
  return {
    source: meta.source ?? 'gps',
    source_label: meta.source_label ?? (gpsFixValid ? t('screens.GPSDiagnostics.gps_fix') : t('screens.GPSDiagnostics.gps_estimate')),
    policy: meta.policy ?? 'gps_only',
    manual_config_available: Boolean(meta.manual_config_available),
    gps_fix_valid: gpsFixValid,
  };
});
const motion = computed(() => gps.value?.motion ?? {});
const accuracy = computed(() => gps.value?.accuracy ?? {});
const gpsTime = computed(() => gps.value?.time ?? {});
const satellites = computed(() => gps.value?.satellites ?? {});
const nmea = computed(() => gps.value?.nmea ?? {});
const source = computed(() => gps.value?.source ?? {});

const applyGpsSnapshot = (snapshot: GPSDiagnostics | null) => {
  gps.value = snapshot;
  lastLoaded.value = new Date();
  error.value = null;
  isLoading.value = false;
};

const fetchGps = async () => {
  try {
    if (!gps.value) {
      isLoading.value = true;
    }
    error.value = null;

    const response = await ApiService.getGpsDiagnostics();
    if (response.success === false) {
      throw new UiMessageError(response.error || uiMessage('screens.GPSDiagnostics.gps_api_error'));
    }

    applyGpsSnapshot(response.data ?? null);
  } catch (err) {
    error.value = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.GPSDiagnostics.failed_to_load_gps_diagnostics');
  } finally {
    isLoading.value = false;
  }
};

const closeEventSource = () => {
  if (eventSource.value) {
    eventSource.value.close();
    eventSource.value = null;
  }
};

const connectEventSource = () => {
  closeEventSource();

  const token = getToken();
  const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
  eventSource.value = new EventSource(`${API_SERVER_URL}/api/gps-stream${tokenParam}`);

  eventSource.value.onmessage = (event: MessageEvent<string>) => {
    try {
      const parsed: unknown = JSON.parse(event.data);
      if (!parsed || typeof parsed !== 'object') {
        return;
      }

      const payload = parsed as {
        type?: string;
        data?: GPSDiagnostics | null;
        success?: boolean;
      };

      if (payload.type === 'snapshot') {
        applyGpsSnapshot(payload.data ?? null);
        return;
      }

      if (payload.success === true) {
        applyGpsSnapshot(payload.data ?? null);
      }
    } catch (parseError) {
      console.error('Failed to parse GPS SSE payload:', parseError);
    }
  };

  eventSource.value.onerror = () => {
    if (!getToken() || isTokenExpired()) {
      closeEventSource();
      void appRuntime.handleAuthFailure('expired');
      return;
    }

    if (!gps.value) {
      error.value = uiMessage('screens.GPSDiagnostics.gps_live_stream_disconnected_reconnecting');
      isLoading.value = false;
    }
  };
};

onMounted(async () => {
  await fetchGps();
  connectEventSource();
});

onUnmounted(() => {
  closeEventSource();
});

const asNumber = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const compactNumber = (value: number): string => {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(6)));
};

const formatValue = (value: unknown, unit = ''): string => {
  if (value === null || value === undefined || value === '') return t('screens.GPSDiagnostics.not_available');
  if (typeof value === 'boolean') return value ? t('screens.GPSDiagnostics.yes') : t('screens.GPSDiagnostics.no');
  if (Array.isArray(value)) return value.length ? value.join(', ') : t('screens.GPSDiagnostics.none');
  if (typeof value === 'number') return `${compactNumber(value)}${unit ? ` ${unit}` : ''}`;
  return `${String(value)}${unit ? ` ${unit}` : ''}`;
};

const formatCoordinate = (latitude?: number | null, longitude?: number | null): string => {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return t('screens.GPSDiagnostics.not_available');
  }
  return `${compactNumber(latitude)}, ${compactNumber(longitude)}`;
};

const stateLabel = computed(() => (status.value.state ?? 'unknown').split('_').join(' '));

const stateToneClass = computed(() => {
  switch (status.value.state) {
    case 'valid_fix':
      return 'text-accent-green';
    case 'error':
      return 'text-accent-red';
    case 'invalid_fix':
    case 'stale':
    case 'no_data':
    case 'disabled':
      return 'text-secondary';
    default:
      return 'text-content-muted';
  }
});

const summaryCards = computed(() => [
  {
    label: t('screens.GPSDiagnostics.fix_state'),
    value: stateLabel.value,
    note: status.value.last_error || t('screens.GPSDiagnostics.quality_value1', { value1: formatValue(fix.value.quality_label) }),
    valueClass: stateToneClass.value,
  },
  {
    label: t('screens.GPSDiagnostics.coordinates'),
    value: formatCoordinate(position.value.latitude, position.value.longitude),
    note: t('screens.GPSDiagnostics.value1_altitude_value2', { value1: formatValue(positionMeta.value.source_label), value2: formatValue(position.value.altitude_m, 'm') }),
    valueClass: 'text-content-heading',
  },
  {
    label: t('screens.GPSDiagnostics.satellites'),
    value: `${formatValue(satellites.value.used_count)} / ${formatValue(satellites.value.in_view_count)}`,
    note: t('screens.GPSDiagnostics.snr_avg_value1', { value1: formatValue(satellites.value.snr?.avg, 'dB') }),
    valueClass: 'text-content-heading',
  },
  {
    label: t('screens.GPSDiagnostics.freshness'),
    value:
      status.value.age_seconds === null || status.value.age_seconds === undefined
        ? t('screens.GPSDiagnostics.not_available')
        : `${formatValue(status.value.age_seconds)}s`,
    note: status.value.last_update || t('screens.GPSDiagnostics.last_update_unknown'),
    valueClass: status.value.stale ? 'text-secondary' : 'text-content-heading',
  },
  {
    label: t('screens.GPSDiagnostics.gps_time'),
    value: gpsTime.value.utc_time ?? t('screens.GPSDiagnostics.not_available'),
    note: gpsTime.value.date ?? t('screens.GPSDiagnostics.no_date'),
    valueClass: gpsTime.value.utc_time ? 'text-content-heading' : 'text-content-muted',
  },
]);

const detailGroups = computed<Array<{ title: string; rows: DetailRow[] }>>(() => [
  {
    title: t('screens.GPSDiagnostics.receiver_source'),
    rows: [
      [t('screens.GPSDiagnostics.enabled'), gps.value?.enabled],
      [t('screens.GPSDiagnostics.running'), gps.value?.running],
      [t('screens.GPSDiagnostics.source_type'), source.value.type],
      [t('screens.GPSDiagnostics.device'), source.value.device],
      [t('screens.GPSDiagnostics.baud_rate'), source.value.baud_rate],
      [t('screens.GPSDiagnostics.source_path'), source.value.source_path],
      [t('screens.GPSDiagnostics.read_timeout'), source.value.read_timeout_seconds, 's'],
      [t('screens.GPSDiagnostics.poll_interval'), source.value.poll_interval_seconds, 's'],
      [t('screens.GPSDiagnostics.stale_after'), source.value.stale_after_seconds, 's'],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.fix'),
    rows: [
      [t('screens.GPSDiagnostics.valid'), fix.value.valid],
      [t('screens.GPSDiagnostics.status'), fix.value.status],
      [t('screens.GPSDiagnostics.quality'), fix.value.quality],
      [t('screens.GPSDiagnostics.quality_label'), fix.value.quality_label],
      [t('screens.GPSDiagnostics.gsa_fix_type'), fix.value.gsa_fix_type],
      [t('screens.GPSDiagnostics.gsa_label'), fix.value.gsa_fix_type_label],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.position'),
    rows: [
      [t('screens.GPSDiagnostics.display_source'), positionMeta.value.source_label || positionMeta.value.source],
      [t('screens.GPSDiagnostics.policy'), positionMeta.value.policy],
      [t('screens.GPSDiagnostics.display_latitude'), position.value.latitude],
      [t('screens.GPSDiagnostics.display_longitude'), position.value.longitude],
      [t('screens.GPSDiagnostics.gps_latitude'), gpsPosition.value.latitude],
      [t('screens.GPSDiagnostics.gps_longitude'), gpsPosition.value.longitude],
      [t('screens.GPSDiagnostics.manual_latitude'), manualPosition.value?.latitude],
      [t('screens.GPSDiagnostics.manual_longitude'), manualPosition.value?.longitude],
      [t('screens.GPSDiagnostics.altitude'), position.value.altitude_m, 'm'],
      [t('screens.GPSDiagnostics.geoid_separation'), position.value.geoid_separation_m, 'm'],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.motion'),
    rows: [
      [t('screens.GPSDiagnostics.speed'), motion.value.speed_knots, 'knots'],
      [t('screens.GPSDiagnostics.speed'), motion.value.speed_kmh, 'km/h'],
      [t('screens.GPSDiagnostics.course'), motion.value.course_degrees, 'deg'],
      [t('screens.GPSDiagnostics.magnetic_variation'), motion.value.magnetic_variation_degrees, 'deg'],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.accuracy'),
    rows: [
      [t('screens.GPSDiagnostics.hdop'), accuracy.value.hdop],
      [t('screens.GPSDiagnostics.pdop'), accuracy.value.pdop],
      [t('screens.GPSDiagnostics.vdop'), accuracy.value.vdop],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.time'),
    rows: [
      [t('screens.GPSDiagnostics.utc_time'), gpsTime.value.utc_time],
      [t('screens.GPSDiagnostics.date'), gpsTime.value.date],
      [t('screens.GPSDiagnostics.datetime_utc'), gpsTime.value.datetime_utc],
    ],
  },
  {
    title: t('screens.GPSDiagnostics.nmea_health'),
    rows: [
      [t('screens.GPSDiagnostics.last_talker'), nmea.value.last_talker],
      [t('screens.GPSDiagnostics.last_sentence_type'), nmea.value.last_sentence_type],
      [t('screens.GPSDiagnostics.seen_sentence_types'), nmea.value.seen_sentence_types],
      [t('screens.GPSDiagnostics.valid_checksums'), nmea.value.valid_checksum_count],
      [t('screens.GPSDiagnostics.invalid_checksums'), nmea.value.invalid_checksum_count],
      [t('screens.GPSDiagnostics.missing_checksums'), nmea.value.missing_checksum_count],
      [t('screens.GPSDiagnostics.last_sentence'), nmea.value.last_sentence],
    ],
  },
]);

const stableDetailGroups = computed(() => detailGroups.value.map((group, index) => ({ ...group, id: String(index) })));

const visibleSatellites = computed(() => satellites.value.in_view ?? []);
const recentSentences = computed(() => nmea.value.recent_sentences ?? []);

// Stable satellite table — rows persist and fade out instead of blinking away
const stableSatMap = ref(new Map<string, StableSatRow>());
const stableSatellites = computed(() =>
  [...stableSatMap.value.values()].sort((a, b) => a.prn.localeCompare(b.prn, undefined, { numeric: true })),
);

const STALE_LINGER_MS = 4000;

watch(
  satellites,
  (sat) => {
    const inView: GPSSatellite[] = sat?.in_view ?? [];
    const usedSet = new Set((sat?.used_prns ?? []).map(String));
    const seenPrns = new Set<string>();

    for (const s of inView) {
      const prn = String(s.prn ?? '?');
      seenPrns.add(prn);
      const existing = stableSatMap.value.get(prn);
      if (existing) {
        // Clear any pending removal timer — satellite is back
        if (existing.staleTimer !== null) {
          clearTimeout(existing.staleTimer);
          existing.staleTimer = null;
        }
        existing.data = s;
        existing.used = usedSet.has(prn);
        existing.stale = false;
      } else {
        stableSatMap.value.set(prn, {
          prn,
          data: s,
          used: usedSet.has(prn),
          stale: false,
          staleTimer: null,
        });
      }
    }

    // Mark rows that are no longer in the feed as stale; remove after linger
    for (const [prn, row] of stableSatMap.value) {
      if (!seenPrns.has(prn) && !row.stale) {
        row.stale = true;
        row.staleTimer = setTimeout(() => {
          stableSatMap.value.delete(prn);
          // Trigger reactivity
          stableSatMap.value = new Map(stableSatMap.value);
        }, STALE_LINGER_MS);
      }
    }

    // Trigger reactivity for in-place mutations
    stableSatMap.value = new Map(stableSatMap.value);
  },
  { deep: false },
);

const skySatellites = computed<GlobeSatellite[]>(() => {
  const usedPrns = new Set((satellites.value.used_prns ?? []).map(String));
  return visibleSatellites.value
    .map((satellite: GPSSatellite) => {
      const azimuth = asNumber(satellite.azimuth_degrees);
      const elevation = asNumber(satellite.elevation_degrees);
      if (azimuth === null || elevation === null) return null;

      const snr = Math.max(0, Math.min(60, asNumber(satellite.snr_db) ?? 0));
      const radius = (1 - Math.max(0, Math.min(90, elevation)) / 90) * 82;
      const azimuthRadians = (azimuth * Math.PI) / 180;
      const prn = satellite.prn ?? '?';

      return {
        key: `${prn}-${azimuth}-${elevation}`,
        prn: String(prn),
        x: 100 + Math.sin(azimuthRadians) * radius,
        y: 100 - Math.cos(azimuthRadians) * radius,
        size: 4 + (snr / 60) * 7,
        used: usedPrns.has(String(prn)),
        snr,
        elevation,
        azimuth,
        raw: satellite,
      };
    })
    .filter((satellite): satellite is NonNullable<typeof satellite> => satellite !== null);
});

const globeCountLabel = computed(
  () => t('screens.GPSDiagnostics.value1_sat_value2', { count: skySatellites.value.length }),
);

const fallbackSatelliteStyle = (satellite: GlobeSatellite) =>
  ({
    left: `${satellite.x / 2}%`,
    top: `${satellite.y / 2}%`,
    '--size': `${satellite.size + 5}px`,
  }) as Record<string, string>;

let globeRenderer: GlobeRenderer | null = null;

const cssVar = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return (
    window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  );
};

const updateFallbackGlobe = (data: GPSDiagnostics | null) => {
  const count = skySatellites.value.length;
  if (!data) {
    globeStatus.value = uiMessage('screens.GPSDiagnostics.waiting_for_satellite_data');
    return;
  }
  globeStatus.value = count
    ? uiMessage('screens.GPSDiagnostics.2d_fallback_value1_satellites_plotted_from_gsv_az', { value1: count })
    : uiMessage('screens.GPSDiagnostics.waiting_for_satellites_in_view');
};

const createSatelliteGlobe = (): GlobeRenderer => {
  const canvas = globeCanvas.value;
  const stage = globeStage.value;
  if (!canvas || !stage) {
    throw new UiMessageError(uiMessage('screens.GPSDiagnostics.satellite_globe_container_is_not_mounted'));
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  const controls = new OrbitControls(camera, renderer.domElement);
  type SatEntry = {
    mesh: THREE.Mesh;
    meshMat: THREE.MeshBasicMaterial;
    line: THREE.Line;
    lineMat: THREE.LineBasicMaterial;
    linePosAttr: THREE.BufferAttribute;
    labelSprite: THREE.Sprite;
    labelMat: THREE.SpriteMaterial;
    opacity: number;
    targetOpacity: number;
    pos: THREE.Vector3;
    targetPos: THREE.Vector3;
  };

  const root = new THREE.Group();
  const receiverGroup = new THREE.Group();
  const satelliteGroup = new THREE.Group();
  const linkGroup = new THREE.Group();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const hoverScale = new THREE.Vector3();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const satelliteEntries = new Map<string, SatEntry>();
  let hoveredMesh: THREE.Mesh | null = null;
  let lastPointer: PointerEvent | null = null;
  let animationId = 0;

  camera.position.set(0, 0.1, 3.72);
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.45;
  controls.maxDistance = 5.6;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.72;
  controls.target.set(0, 0, 0);
  controls.update();

  scene.add(new THREE.AmbientLight(0xffffff, 0.84));
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.78);
  keyLight.position.set(2.7, 2.2, 3.4);
  scene.add(keyLight);

  const earthMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cssVar('--color-primary', 'deepskyblue')),
    roughness: 0.62,
    metalness: 0.04,
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 36), earthMaterial);
  new THREE.TextureLoader().load(
    EARTH_TEXTURE_URL,
    (texture) => {
      // Cap anisotropy on mobile — getMaxAnisotropy() can return 16 on iOS,
      // which multiplies texture memory 16×. 2 is imperceptible on a small screen.
      texture.anisotropy = window.innerWidth < 1024
        ? Math.min(2, renderer.capabilities.getMaxAnisotropy())
        : renderer.capabilities.getMaxAnisotropy();
      earthMaterial.map = texture;
      earthMaterial.color.set(0xffffff);
      earthMaterial.roughness = 0.82;
      earthMaterial.needsUpdate = true;
    },
    undefined,
    () => {
      globeStatus.value = uiMessage('screens.GPSDiagnostics.earth_texture_unavailable_using_local_fallback_globe');
    },
  );

  const grid = new THREE.Mesh(
    new THREE.SphereGeometry(1.006, 28, 18),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(cssVar('--color-primary', 'deepskyblue')),
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    }),
  );
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.045, 48, 24),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(cssVar('--color-primary', 'deepskyblue')),
      transparent: true,
      opacity: 0.1,
      side: THREE.BackSide,
    }),
  );

  root.add(earth, grid, atmosphere, linkGroup, satelliteGroup, receiverGroup);
  scene.add(root);

  const resize = () => {
    const rect = stage.getBoundingClientRect();
    const width = Math.max(240, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const disposeObject = (object: THREE.Object3D) => {
    const disposable = object as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    disposable.geometry?.dispose();
    const materials = Array.isArray(disposable.material)
      ? disposable.material
      : [disposable.material];
    materials.forEach((material) => {
      if (!material) return;
      const mappedMaterial = material as THREE.Material & { map?: THREE.Texture };
      mappedMaterial.map?.dispose();
      material.dispose();
    });
  };

  const clearGroup = (group: THREE.Group) => {
    while (group.children.length) {
      const child = group.children.pop();
      if (!child) continue;
      child.traverse(disposeObject);
      group.remove(child);
    }
  };

  const latLonVector = (latitude: number, longitude: number, radius = 1) => {
    const lat = (latitude * Math.PI) / 180;
    const lon = (longitude * Math.PI) / 180;
    return new THREE.Vector3(
      Math.cos(lat) * Math.cos(lon),
      Math.sin(lat),
      -Math.cos(lat) * Math.sin(lon),
    ).multiplyScalar(radius);
  };

  const localBasis = (latitude: number, longitude: number) => {
    const lat = (latitude * Math.PI) / 180;
    const lon = (longitude * Math.PI) / 180;
    const up = latLonVector(latitude, longitude, 1).normalize();
    const east = new THREE.Vector3(-Math.sin(lon), 0, -Math.cos(lon)).normalize();
    const north = new THREE.Vector3(
      -Math.sin(lat) * Math.cos(lon),
      Math.cos(lat),
      Math.sin(lat) * Math.sin(lon),
    ).normalize();
    return { east, north, up };
  };

  const addLine = (points: THREE.Vector3[], color: string, opacity = 0.34) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity,
    });
    linkGroup.add(new THREE.Line(geometry, material));
  };

  const roundedRect = (
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ) => {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
  };

  const addLabel = (
    text: string,
    labelPosition: THREE.Vector3,
    color: string,
    scale = 1,
    targetGroup: THREE.Group = satelliteGroup,
  ) => {
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 192;
    labelCanvas.height = 76;
    const context = labelCanvas.getContext('2d');
    if (!context) return;
    context.font = '800 28px Inter, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    roundedRect(context, 20, 14, 152, 48, 16);
    context.fillStyle = cssVar('--color-glass-bg', 'black');
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = color;
    context.stroke();
    context.fillStyle = cssVar('--color-heading', 'white');
    context.shadowColor = cssVar('--color-background', 'black');
    context.shadowBlur = 7;
    context.fillText(text, 96, 39);
    const texture = new THREE.CanvasTexture(labelCanvas);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0.98,
        depthTest: false,
        depthWrite: false,
      }),
    );
    sprite.position.copy(labelPosition);
    sprite.scale.set(0.3 * scale, 0.12 * scale, 1);
    sprite.renderOrder = 10;
    targetGroup.add(sprite);
    return sprite;
  };

  const hideTooltip = (clearPointer = false) => {
    hoveredMesh = null;
    hoveredGlobeSatellite.value = null;
    if (clearPointer) {
      lastPointer = null;
    }
  };

  const showTooltip = (mesh: THREE.Mesh, event: PointerEvent) => {
    const satellite = mesh.userData.satellite as GlobeSatellite | undefined;
    if (!satellite) return;
    const rect = stage.getBoundingClientRect();
    globeTooltipStyle.value = {
      left: `${Math.max(86, Math.min(rect.width - 86, event.clientX - rect.left))}px`,
      top: `${Math.max(84, Math.min(rect.height - 12, event.clientY - rect.top))}px`,
    };
    hoveredGlobeSatellite.value = satellite;
  };

  const handlePointerMove = (event: PointerEvent) => {
    lastPointer = event;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    raycaster.setFromCamera(pointer, camera);
    const meshes = [...satelliteEntries.values()].map((e) => e.mesh);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    hoveredMesh = hit ? (hit.object as THREE.Mesh) : null;
    if (hoveredMesh) {
      showTooltip(hoveredMesh, event);
    } else {
      hideTooltip();
    }
  };

  const computeSatPosition = (
    satellite: GlobeSatellite,
    basis: ReturnType<typeof localBasis>,
    userPosition: THREE.Vector3,
  ): THREE.Vector3 => {
    const az = (satellite.azimuth * Math.PI) / 180;
    const el = (Math.max(0, Math.min(90, satellite.elevation)) * Math.PI) / 180;
    const horizon = basis.north
      .clone()
      .multiplyScalar(Math.cos(az))
      .add(basis.east.clone().multiplyScalar(Math.sin(az)));
    const direction = horizon
      .multiplyScalar(Math.cos(el))
      .add(basis.up.clone().multiplyScalar(Math.sin(el)))
      .normalize();
    return userPosition.clone().add(direction.multiplyScalar(0.62));
  };

  const createSatEntry = (
    satellite: GlobeSatellite,
    basis: ReturnType<typeof localBasis>,
    userPosition: THREE.Vector3,
  ): SatEntry => {
    const satPosition = computeSatPosition(satellite, basis, userPosition);
    const color = satellite.used
      ? cssVar('--color-accent-green', 'limegreen')
      : cssVar('--color-primary', 'deepskyblue');
    const radius = 0.024 + (satellite.snr / 60) * 0.042;
    const meshMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity: 0,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), meshMat);
    mesh.position.copy(satPosition);
    mesh.userData = { satellite, used: satellite.used };
    satelliteGroup.add(mesh);

    const anchorPos = userPosition.clone().multiplyScalar(1.012);
    const linePosArray = new Float32Array([
      anchorPos.x, anchorPos.y, anchorPos.z,
      satPosition.x, satPosition.y, satPosition.z,
    ]);
    const linePosAttr = new THREE.BufferAttribute(linePosArray, 3);
    linePosAttr.setUsage(THREE.DynamicDrawUsage);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', linePosAttr);
    const lineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity: 0,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    linkGroup.add(line);

    const labelPos = satPosition.clone().multiplyScalar(1.035);
    const labelMat = new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    // Reuse addLabel canvas rendering but override the material after
    const labelSprite = addLabel(satellite.prn, labelPos, color, 0.88) as THREE.Sprite;
    // Replace the auto-created material with our trackable one that shares the same texture
    const existingMat = labelSprite.material as THREE.SpriteMaterial;
    labelMat.map = existingMat.map;
    existingMat.dispose();
    labelSprite.material = labelMat;

    return {
      mesh, meshMat,
      line, lineMat, linePosAttr,
      labelSprite, labelMat,
      opacity: 0, targetOpacity: 1,
      pos: satPosition.clone(),
      targetPos: satPosition.clone(),
    };
  };

  const addReceiver = (latitude: number, longitude: number) => {
    const userPosition = latLonVector(latitude, longitude, 1.022);
    const basis = localBasis(latitude, longitude);
    const receiverColor = cssVar('--color-accent-green', 'limegreen');
    const receiver = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 18, 14),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(receiverColor) }),
    );
    receiver.position.copy(userPosition);
    receiverGroup.add(receiver);
    addLabel(t('screens.GPSDiagnostics.you'), userPosition.clone().multiplyScalar(1.08), receiverColor, 1, receiverGroup);

    const ringPoints: THREE.Vector3[] = [];
    for (let index = 0; index <= 96; index += 1) {
      const angle = (index / 96) * Math.PI * 2;
      ringPoints.push(
        userPosition
          .clone()
          .add(basis.north.clone().multiplyScalar(Math.cos(angle) * 0.62))
          .add(basis.east.clone().multiplyScalar(Math.sin(angle) * 0.62)),
      );
    }
    // Ring line goes in receiverGroup
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPoints);
    const ringMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(receiverColor),
      transparent: true,
      opacity: 0.28,
    });
    receiverGroup.add(new THREE.Line(ringGeo, ringMat));
    return { basis, userPosition };
  };

  const update = (data: GPSDiagnostics | null) => {
    const latitude = asNumber(data?.position?.latitude);
    const longitude = asNumber(data?.position?.longitude);

    // Fade out all existing entries; active ones will be revived below
    for (const entry of satelliteEntries.values()) {
      entry.targetOpacity = 0;
    }

    clearGroup(receiverGroup);

    if (latitude === null || longitude === null) {
      globeStatus.value = uiMessage('screens.GPSDiagnostics.waiting_for_receiver_position');
      hideTooltip();
      return;
    }

    const userDirection = latLonVector(latitude, longitude, 1).normalize();
    const targetDirection = new THREE.Vector3(0.1, 0.1, 1).normalize();
    root.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(userDirection, targetDirection));

    const { basis, userPosition } = addReceiver(latitude, longitude);

    for (const satellite of skySatellites.value) {
      const key = satellite.prn;
      const newPos = computeSatPosition(satellite, basis, userPosition);
      const color = satellite.used
        ? cssVar('--color-accent-green', 'limegreen')
        : cssVar('--color-primary', 'deepskyblue');
      const lineOpacity = satellite.used ? 0.46 : 0.26;

      const existing = satelliteEntries.get(key);
      if (existing) {
        // Update target position and colors in-place
        existing.targetPos.copy(newPos);
        existing.targetOpacity = 1;
        existing.meshMat.color.set(color);
        existing.lineMat.color.set(color);
        existing.mesh.userData = { satellite, used: satellite.used };
        // Update line anchor (receiver side stays the same but sat side moves)
        existing.linePosAttr.setXYZ(1, newPos.x, newPos.y, newPos.z);
        existing.linePosAttr.needsUpdate = true;
        // Update label position
        existing.labelSprite.position.copy(newPos.clone().multiplyScalar(1.035));
        // Target line opacity to match used state
        (existing.lineMat as THREE.LineBasicMaterial & { _targetOpacity?: number })._targetOpacity = lineOpacity;
      } else {
        // New satellite – create entry, will fade in
        const entry = createSatEntry(satellite, basis, userPosition);
        satelliteEntries.set(key, entry);
      }
    }

    globeStatus.value = skySatellites.value.length
      ? uiMessage('screens.GPSDiagnostics.value1_satellites_plotted_from_gsv_az_el_using', { value1: skySatellites.value.length, value2: positionMeta.value.source_label || uiMessage('screens.GPSDiagnostics.receiver_position') })
      : uiMessage('screens.GPSDiagnostics.no_satellites_in_view_yet');
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();
  const handlePointerLeave = () => hideTooltip(true);
  const preventWheelScroll = (event: WheelEvent) => event.preventDefault();
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('wheel', preventWheelScroll, { passive: false });

  const animate = () => {
    if (!reducedMotion) {
      atmosphere.rotation.y += 0.0012;
      grid.rotation.y += 0.0005;
    }
    controls.update();

    const toRemove: string[] = [];
    for (const [key, entry] of satelliteEntries) {
      // Lerp opacity
      entry.opacity += (entry.targetOpacity - entry.opacity) * 0.08;
      const alpha = Math.max(0, Math.min(1, entry.opacity));
      entry.meshMat.opacity = alpha;
      const targetLineAlpha = ((entry.lineMat as THREE.LineBasicMaterial & { _targetOpacity?: number })._targetOpacity ?? 0.46) * alpha;
      entry.lineMat.opacity = targetLineAlpha;
      entry.labelMat.opacity = alpha;

      // Lerp position
      entry.pos.lerp(entry.targetPos, 0.12);
      entry.mesh.position.copy(entry.pos);
      entry.labelSprite.position.copy(entry.pos.clone().multiplyScalar(1.035));
      entry.linePosAttr.setXYZ(1, entry.pos.x, entry.pos.y, entry.pos.z);
      entry.linePosAttr.needsUpdate = true;

      // Hover scale
      const scaleTarget = entry.mesh === hoveredMesh ? 1.75 : 1;
      hoverScale.set(scaleTarget, scaleTarget, scaleTarget);
      entry.mesh.scale.lerp(hoverScale, 0.18);

      // Remove fully faded-out entries
      if (entry.targetOpacity === 0 && alpha < 0.01) {
        toRemove.push(key);
      }
    }

    for (const key of toRemove) {
      const entry = satelliteEntries.get(key)!;
      satelliteGroup.remove(entry.mesh);
      linkGroup.remove(entry.line);
      satelliteGroup.remove(entry.labelSprite);
      entry.mesh.geometry.dispose();
      entry.meshMat.dispose();
      entry.line.geometry.dispose();
      entry.lineMat.dispose();
      entry.labelMat.map?.dispose();
      entry.labelMat.dispose();
      if (hoveredMesh === entry.mesh) {
        hoveredMesh = null;
        hoveredGlobeSatellite.value = null;
      }
      satelliteEntries.delete(key);
    }

    renderer.render(scene, camera);
    animationId = window.requestAnimationFrame(animate);
  };
  animate();

  return {
    update,
    dispose() {
      window.cancelAnimationFrame(animationId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('wheel', preventWheelScroll);
      controls.dispose();
      for (const entry of satelliteEntries.values()) {
        entry.mesh.geometry.dispose();
        entry.meshMat.dispose();
        entry.line.geometry.dispose();
        entry.lineMat.dispose();
        entry.labelMat.map?.dispose();
        entry.labelMat.dispose();
      }
      satelliteEntries.clear();
      clearGroup(receiverGroup);
      clearGroup(satelliteGroup);
      clearGroup(linkGroup);
      root.traverse(disposeObject);
      // forceContextLoss is required on iOS Safari — dispose() alone does not release
      // the WebGL context from the browser's ledger, causing context accumulation and
      // tab crashes after repeated navigation.
      renderer.forceContextLoss();
      renderer.dispose();
    },
  };
};

const refreshGlobe = async (data: GPSDiagnostics | null = gps.value) => {
  await nextTick();
  if (globeWebglFailed.value) {
    updateFallbackGlobe(data);
    return;
  }
  try {
    // If the stage was hidden (v-show) the canvas size may be 0; dispose so it
    // gets cleanly recreated at the correct size on reveal.
    if (globeRenderer && globeStage.value) {
      const rect = globeStage.value.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        globeRenderer.dispose();
        globeRenderer = null;
      }
    }
    if (!globeRenderer) {
      globeRenderer = createSatelliteGlobe();
    }
    globeRenderer.update(data);
  } catch (err) {
    console.warn('Satellite globe failed; using fallback', err);
    globeWebglFailed.value = true;
    updateFallbackGlobe(data);
  }
};

onMounted(() => {
  void refreshGlobe();
});

watch(
  [gps, locale],
  ([data]) => {
    void refreshGlobe(data);
  },
  { flush: 'post' },
);

watch(
  activeTab,
  (tab) => {
    if (tab === 'overview') {
      void refreshGlobe();
    }
  },
);

watch(
  activeGlobeTab,
  (tab) => {
    if (tab === 'globe') {
      void refreshGlobe();
    }
  },
);

onBeforeUnmount(() => {
  globeRenderer?.dispose();
  globeRenderer = null;
});

const rawSnapshot = computed(() => JSON.stringify(gps.value ?? {}, null, 2));
</script>

<template>
  <div class="screen-mobile-page space-y-4">
    <!-- ── Header ─────────────────────────────────────────────────────────── -->
    <div class="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 class="text-ui-title sm:text-ui-title-lg font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.gps_diagnostics') }}</h1>
        <p class="text-ui-label sm:text-ui-body text-content-muted"> {{ t('screens.GPSDiagnostics.live_nmea_receiver_state_parsed_fix_data_and') }} </p>
      </div>
      <button
        type="button"
        class="rounded-[10px] border border-stroke-subtle dark:border-white/opacity-light bg-surface dark:bg-white/opacity-light px-4 py-2 text-sm font-semibold text-content-primary transition-colors hover:bg-white dark:hover:bg-white/opacity-medium disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="isLoading"
        @click="fetchGps"
      >
        {{ isLoading ? t('screens.GPSDiagnostics.refreshing') : t('screens.GPSDiagnostics.refresh') }}
      </button>
    </div>

    <div
      v-if="error"
      class="rounded-[10px] border border-accent-red/opacity-medium bg-accent-red/opacity-light px-4 py-3 text-sm text-accent-red"
    >
      {{ error }}
    </div>

    <!-- ── Summary cards (always visible) ─────────────────────────────────── -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <section v-for="card in summaryCards" :key="card.label" class="glass-card min-h-[118px] p-4">
        <p class="text-xs uppercase text-content-muted">{{ card.label }}</p>
        <p :class="['mt-2 break-words text-xl font-semibold leading-tight', card.valueClass]">
          {{ card.value }}
        </p>
        <p class="mt-2 break-words text-xs text-content-muted">{{ card.note }}</p>
      </section>
    </div>

    <!-- ── Page tabs ───────────────────────────────────────────────────────── -->
    <div class="page-tabs">
      <button
        v-for="tab in ([{ id: 'overview', label: t('screens.GPSDiagnostics.overview') }, { id: 'satellites', label: t('screens.GPSDiagnostics.satellites') }, { id: 'details', label: t('screens.GPSDiagnostics.details') }] as const)"
        :key="tab.id"
        type="button"
        class="page-tab"
        :class="{ 'page-tab-active': activeTab === tab.id }"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- ══════════════════════ OVERVIEW TAB ══════════════════════════════════ -->
    <div v-show="activeTab === 'overview'">

      <!-- Globe card with inner Globe / Table toggle -->
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
        <section class="glass-card p-5">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="text-lg font-semibold text-content-heading"> {{ t('screens.GPSDiagnostics.satellites') }} </h2>
              <p class="text-xs text-content-muted">
                {{ t('screens.GPSDiagnostics.value1_satellite_value2_plotted_from_gsv_azimuth_elevation', { count: skySatellites.length }) }} </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-full border border-primary/opacity-medium bg-primary/opacity-light px-3 py-1 text-xs font-semibold text-primary">
                {{ globeCountLabel }}
              </span>
              <!-- Globe / Table inner toggle -->
              <div class="inner-tabs">
                <button type="button" class="inner-tab" :class="{ 'inner-tab-active': activeGlobeTab === 'globe' }" @click="activeGlobeTab = 'globe'">{{ t('screens.GPSDiagnostics.globe') }}</button>
                <button type="button" class="inner-tab" :class="{ 'inner-tab-active': activeGlobeTab === 'table' }" @click="activeGlobeTab = 'table'">{{ t('screens.GPSDiagnostics.table') }}</button>
              </div>
            </div>
          </div>

          <!-- 3D Globe -->
          <div v-show="activeGlobeTab === 'globe'">
            <div ref="globeStage" class="globe-stage">
              <canvas
                v-show="!globeWebglFailed"
                ref="globeCanvas"
                :aria-label="t('screens.GPSDiagnostics.3d_globe_showing_satellites_around_the_current_receiver')"
              ></canvas>

              <div v-if="globeWebglFailed" class="globe-fallback">
                <div
                  v-if="skySatellites.length"
                  class="fallback-sky"
                  :aria-label="t('screens.GPSDiagnostics.fallback_satellite_sky_plot')"
                >
                  <div
                    v-for="satellite in skySatellites"
                    :key="satellite.key"
                    class="fallback-sat"
                    :class="{ 'fallback-sat-used': satellite.used }"
                    :style="fallbackSatelliteStyle(satellite)"
                  >
                    <span>{{ satellite.prn }}</span>
                  </div>
                </div>
                <div v-else class="sky-empty">{{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}</div>
              </div>

              <div
                v-if="hoveredGlobeSatellite"
                class="globe-tooltip"
                :style="globeTooltipStyle"
                role="status"
                aria-live="polite"
              >
                <div class="tooltip-title">{{ t('screens.GPSDiagnostics.sat_value1', { value1: hoveredGlobeSatellite.prn }) }}</div>
                <div class="tooltip-grid">
                  <span class="tooltip-key">{{ t('screens.GPSDiagnostics.snr') }}</span>
                  <span class="tooltip-value">{{ formatValue(hoveredGlobeSatellite.snr, t('screens.GPSDiagnostics.db')) }}</span>
                  <span class="tooltip-key">{{ t('screens.GPSDiagnostics.elevation') }}</span>
                  <span class="tooltip-value">{{ formatValue(hoveredGlobeSatellite.elevation, t('screens.GPSDiagnostics.deg')) }}</span>
                  <span class="tooltip-key">{{ t('screens.GPSDiagnostics.azimuth') }}</span>
                  <span class="tooltip-value">{{ formatValue(hoveredGlobeSatellite.azimuth, t('screens.GPSDiagnostics.deg')) }}</span>
                  <span class="tooltip-key">{{ t('screens.GPSDiagnostics.used_in_fix') }}</span>
                  <span class="tooltip-value">{{ formatValue(hoveredGlobeSatellite.used) }}</span>
                </div>
              </div>
            </div>

            <div class="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-content-muted">
              <span>{{ globeStatus }}</span>
              <span>{{ t('screens.GPSDiagnostics.drag_to_rotate_scroll_to_zoom_hover_for') }}</span>
            </div>
            <div class="mt-3 flex flex-wrap gap-3 text-xs text-content-muted">
              <span class="inline-flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-accent-green"></span>{{ t('screens.GPSDiagnostics.used_in_fix') }} </span>
              <span class="inline-flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-primary"></span>{{ t('screens.GPSDiagnostics.in_view') }} </span>
              <span>{{ t('screens.GPSDiagnostics.last_refresh_value1', { value1: lastLoaded ? lastLoaded.toLocaleTimeString(locale) : t('screens.GPSDiagnostics.not_available') }) }}</span>
            </div>
          </div>

          <!-- Satellite table (inner tab) -->
          <div v-show="activeGlobeTab === 'table'">
            <div class="overflow-x-auto">
              <table class="w-full min-w-[540px] text-left text-sm">
                <thead class="border-b border-stroke-subtle text-xs uppercase text-content-muted">
                  <tr>
                    <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.prn') }}</th>
                    <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.used') }}</th>
                    <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.elevation') }}</th>
                    <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.azimuth') }}</th>
                    <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.snr') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-stroke-subtle dark:divide-white/10">
                  <tr
                    v-for="row in stableSatellites"
                    :key="row.prn"
                    class="sat-row"
                    :class="{ 'sat-row-stale': row.stale }"
                  >
                    <td class="py-2 pr-4 font-medium" :class="row.used ? 'text-accent-green' : 'text-content-primary'">
                      {{ row.prn }}
                    </td>
                    <td class="py-2 pr-4">
                      <span :class="row.used ? 'inline-flex items-center gap-1.5 text-accent-green' : 'text-content-muted'">
                        <span v-if="row.used" class="h-2 w-2 rounded-full bg-accent-green"></span>
                        {{ row.used ? t('screens.GPSDiagnostics.yes') : '–' }}
                      </span>
                    </td>
                    <td class="py-2 pr-4">{{ formatValue(row.data.elevation_degrees, t('screens.GPSDiagnostics.deg')) }}</td>
                    <td class="py-2 pr-4">{{ formatValue(row.data.azimuth_degrees, t('screens.GPSDiagnostics.deg')) }}</td>
                    <td class="py-2 pr-4">{{ formatValue(row.data.snr_db, t('screens.GPSDiagnostics.db')) }}</td>
                  </tr>
                  <tr v-if="stableSatellites.length === 0">
                    <td colspan="5" class="py-6 text-center text-content-muted">{{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- Position card -->
        <section class="glass-card p-5">
          <h2 class="mb-4 text-lg font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.position') }}</h2>
          <div class="space-y-3 text-sm">
            <div class="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
              <span class="text-content-muted">{{ t('screens.GPSDiagnostics.display_source_2') }}</span>
              <span class="break-words text-content-primary">{{ formatValue(positionMeta.source_label || positionMeta.source) }}</span>
            </div>
            <div class="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
              <span class="text-content-muted">{{ t('screens.GPSDiagnostics.display_location') }}</span>
              <span class="break-words text-content-primary">{{ formatCoordinate(position.latitude, position.longitude) }}</span>
            </div>
            <div class="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
              <span class="text-content-muted">{{ t('screens.GPSDiagnostics.gps_location') }}</span>
              <span class="break-words text-content-primary">{{ formatCoordinate(gpsPosition.latitude, gpsPosition.longitude) }}</span>
            </div>
            <div class="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
              <span class="text-content-muted">{{ t('screens.GPSDiagnostics.manual_location') }}</span>
              <span class="break-words text-content-primary">
                {{ manualPosition ? formatCoordinate(manualPosition.latitude, manualPosition.longitude) : t('screens.GPSDiagnostics.not_available') }}
              </span>
            </div>
            <div class="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
              <span class="text-content-muted">{{ t('screens.GPSDiagnostics.policy_2') }}</span>
              <span class="break-words text-content-primary">{{ formatValue(positionMeta.policy) }}</span>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- ══════════════════════ SATELLITES TAB ════════════════════════════════ -->
    <div v-show="activeTab === 'satellites'">
      <section class="glass-card p-5">
        <h2 class="mb-4 text-lg font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.satellites_in_view') }}</h2>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[540px] text-left text-sm">
            <thead class="border-b border-stroke-subtle text-xs uppercase text-content-muted">
              <tr>
                <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.prn') }}</th>
                <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.used') }}</th>
                <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.elevation') }}</th>
                <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.azimuth') }}</th>
                <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.snr') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke-subtle dark:divide-white/10">
              <tr
                v-for="row in stableSatellites"
                :key="row.prn"
                class="sat-row"
                :class="{ 'sat-row-stale': row.stale }"
              >
                <td class="py-2 pr-4 font-medium" :class="row.used ? 'text-accent-green' : 'text-content-primary'">
                  {{ row.prn }}
                </td>
                <td class="py-2 pr-4">
                  <span :class="row.used ? 'inline-flex items-center gap-1.5 text-accent-green' : 'text-content-muted'">
                    <span v-if="row.used" class="h-2 w-2 rounded-full bg-accent-green"></span>
                    {{ row.used ? t('screens.GPSDiagnostics.yes') : '–' }}
                  </span>
                </td>
                <td class="py-2 pr-4">{{ formatValue(row.data.elevation_degrees, t('screens.GPSDiagnostics.deg')) }}</td>
                <td class="py-2 pr-4">{{ formatValue(row.data.azimuth_degrees, t('screens.GPSDiagnostics.deg')) }}</td>
                <td class="py-2 pr-4">{{ formatValue(row.data.snr_db, t('screens.GPSDiagnostics.db')) }}</td>
              </tr>
              <tr v-if="stableSatellites.length === 0">
                <td colspan="5" class="py-6 text-center text-content-muted">{{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- ══════════════════════ DETAILS TAB ═══════════════════════════════════ -->
    <div v-show="activeTab === 'details'">

      <!-- Accordion detail groups -->
      <div class="space-y-2">
        <div
          v-for="group in stableDetailGroups"
          :key="group.id"
          class="glass-card overflow-hidden"
        >
          <button
            type="button"
            class="accordion-header"
            @click="toggleGroup(group.id)"
          >
            <span class="font-semibold text-content-heading">{{ group.title }}</span>
            <svg
              class="accordion-chevron"
              :class="{ 'accordion-chevron-open': openGroups.has(group.id) }"
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button>
          <div v-if="openGroups.has(group.id)" class="accordion-body">
            <div class="grid grid-cols-[minmax(110px,0.75fr)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <template v-for="row in group.rows" :key="`${group.title}-${row[0]}`">
                <div class="text-content-muted">{{ row[0] }}</div>
                <div class="break-words font-medium text-content-primary">{{ formatValue(row[1], row[2]) }}</div>
              </template>
            </div>
          </div>
        </div>
      </div>

      <!-- NMEA sentences (collapsed by default) -->
      <section class="glass-card overflow-hidden">
        <button
          type="button"
          class="accordion-header"
          @click="toggleGroup('__nmea__')"
        >
          <span class="font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.recent_nmea_sentences') }}</span>
          <svg
            class="accordion-chevron"
            :class="{ 'accordion-chevron-open': openGroups.has('__nmea__') }"
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
        <div v-if="openGroups.has('__nmea__')" class="accordion-body">
          <div class="overflow-x-auto">
            <table class="w-full min-w-[760px] text-left text-sm">
              <thead class="border-b border-stroke-subtle text-xs uppercase text-content-muted">
                <tr>
                  <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.timestamp') }}</th>
                  <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.type') }}</th>
                  <th class="py-2 pr-4 font-semibold">{{ t('screens.GPSDiagnostics.sentence') }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke-subtle dark:divide-white/10">
                <tr v-for="sentence in recentSentences" :key="`${sentence.timestamp}-${sentence.sentence}`">
                  <td class="py-2 pr-4 whitespace-nowrap">{{ formatValue(sentence.timestamp) }}</td>
                  <td class="py-2 pr-4">{{ formatValue(sentence.sentence_type) }}</td>
                  <td class="py-2 pr-4 font-mono text-xs">{{ formatValue(sentence.sentence) }}</td>
                </tr>
                <tr v-if="recentSentences.length === 0">
                  <td colspan="3" class="py-6 text-center text-content-muted">{{ t('screens.GPSDiagnostics.no_nmea_sentences_captured_yet') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Raw snapshot (collapsed by default) -->
      <section class="glass-card p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-lg font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.raw_snapshot') }}</h2>
          <button
            type="button"
            class="rounded-[10px] border border-stroke-subtle dark:border-white/opacity-light bg-surface dark:bg-white/opacity-light px-3 py-1.5 text-xs font-semibold text-content-primary hover:bg-white dark:hover:bg-white/opacity-medium"
            @click="showRawSnapshot = !showRawSnapshot"
          >
            {{ showRawSnapshot ? t('screens.GPSDiagnostics.hide') : t('screens.GPSDiagnostics.show') }}
          </button>
        </div>
        <pre
          v-if="showRawSnapshot"
          class="mt-4 max-h-[440px] overflow-auto rounded-[10px] border border-stroke-subtle bg-background-soft p-4 text-xs text-content-primary dark:border-white/opacity-light dark:bg-black/opacity-medium dark:text-on-dark"
          >{{ rawSnapshot }}</pre
        >
      </section>
    </div>

  </div>
</template>

<style scoped>
.screen-mobile-page { min-width: 0; max-width: 100%; }
.screen-mobile-dialog { max-height: 88dvh; overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 639px) {
  .screen-mobile-page :is(button, select, input:not([type='checkbox']):not([type='radio']), textarea),
  .screen-mobile-dialog :is(button, select, input:not([type='checkbox']):not([type='radio'])) { min-height: 44px; }
  .screen-mobile-page :is(input, select, textarea) { min-width: 0; max-width: 100%; }
  .screen-mobile-page .overflow-x-auto { max-height: 68dvh; overflow: auto; overscroll-behavior: contain; }
  .screen-mobile-page label:has(input[type='checkbox']) { min-height: 44px; }
  .screen-mobile-dialog { max-width: 100%; }
}

.globe-stage {
  position: relative;
  min-height: 330px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  background:
    radial-gradient(
      circle at 50% 46%,
      color-mix(in srgb, var(--color-primary) 24%, transparent),
      transparent 34%
    ),
    radial-gradient(
      circle at 48% 50%,
      color-mix(in srgb, var(--color-surface) 14%, transparent),
      transparent 20%
    ),
    linear-gradient(145deg, var(--color-background-soft), var(--color-background));
  overflow: hidden;
  cursor: grab;
  touch-action: none;
}

.globe-stage:active {
  cursor: grabbing;
}

.globe-stage canvas {
  display: block;
  width: 100%;
  height: 330px;
}

.globe-tooltip {
  position: absolute;
  z-index: 2;
  min-width: 154px;
  border: 1px solid var(--color-glass-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--color-surface-elevated) 92%, transparent);
  color: var(--color-heading);
  padding: 10px 11px;
  box-shadow: var(--color-glass-shadow);
  pointer-events: none;
  transform: translate(-50%, calc(-100% - 22px));
}

.tooltip-title {
  color: var(--color-accent-green);
  font-size: 0.82rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.tooltip-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 10px;
  margin-top: 7px;
  font-size: 0.78rem;
}

.tooltip-key {
  color: var(--color-text-muted);
}

.tooltip-value {
  color: var(--color-heading);
  font-weight: 700;
  text-align: right;
}

.globe-fallback {
  position: absolute;
  inset: 0;
  padding: 18px;
}

.fallback-sky {
  position: relative;
  width: min(250px, 72vw);
  aspect-ratio: 1;
  margin: 0 auto;
  border: 1px solid color-mix(in srgb, var(--color-primary) 34%, var(--color-border-subtle));
  border-radius: 50%;
  background:
    radial-gradient(
      circle,
      color-mix(in srgb, var(--color-primary) 18%, transparent) 0 2px,
      transparent 3px
    ),
    repeating-radial-gradient(
      circle,
      transparent 0 31%,
      color-mix(in srgb, var(--color-border) 70%, transparent) 31.5% 32%,
      transparent 32.5% 49%
    ),
    linear-gradient(
      90deg,
      transparent 49.7%,
      color-mix(in srgb, var(--color-border) 78%, transparent) 49.7% 50.3%,
      transparent 50.3%
    ),
    linear-gradient(
      0deg,
      transparent 49.7%,
      color-mix(in srgb, var(--color-border) 78%, transparent) 49.7% 50.3%,
      transparent 50.3%
    );
}

.fallback-sat {
  position: absolute;
  width: var(--size);
  height: var(--size);
  border-radius: 999px;
  background: var(--color-primary);
  box-shadow: 0 0 16px color-mix(in srgb, var(--color-primary) 70%, transparent);
  transform: translate(-50%, -50%);
}

.fallback-sat-used {
  background: var(--color-accent-green);
  box-shadow: 0 0 16px color-mix(in srgb, var(--color-accent-green) 70%, transparent);
}

.fallback-sat span {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  color: var(--color-text-primary);
  font-size: 0.65rem;
  font-weight: 700;
  white-space: nowrap;
}

.sky-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  pointer-events: none;
}

.sat-row {
  transition: opacity 0.6s ease, color 0.4s ease;
  opacity: 1;
}

.sat-row-stale {
  opacity: 0.35;
}

/* ── Page tabs ────────────────────────────────────────────────────────────── */
.page-tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--color-border-subtle);
  padding-bottom: 0;
}

.page-tab {
  padding: 8px 18px;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text-muted);
  border-bottom: 2px solid transparent;
  transition: color 0.18s, border-color 0.18s;
  margin-bottom: -1px;
  background: none;
  border-top: none;
  border-left: none;
  border-right: none;
  cursor: pointer;
}

.page-tab:hover {
  color: var(--color-text-primary);
}

.page-tab-active {
  color: var(--color-primary);
  border-bottom-color: var(--color-primary);
}

/* ── Inner (Globe / Table) tabs ───────────────────────────────────────────── */
.inner-tabs {
  display: flex;
  gap: 2px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  padding: 2px;
  background: color-mix(in srgb, var(--color-surface) 22%, transparent);
}

.inner-tab {
  padding: 4px 12px;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-text-muted);
  border-radius: 6px;
  border: none;
  background: none;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.inner-tab:hover {
  color: var(--color-text-primary);
}

.inner-tab-active {
  background: var(--color-primary);
  color: var(--color-heading);
}

/* ── Accordion ────────────────────────────────────────────────────────────── */
.accordion-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
  font-size: 0.9rem;
  transition: background 0.15s;
}

.accordion-header:hover {
  background: color-mix(in srgb, var(--color-surface) 22%, transparent);
}

.accordion-chevron {
  flex-shrink: 0;
  color: var(--color-text-muted);
  transition: transform 0.2s ease;
}

.accordion-chevron-open {
  transform: rotate(180deg);
}

.accordion-body {
  padding: 0 20px 16px;
}
</style>
