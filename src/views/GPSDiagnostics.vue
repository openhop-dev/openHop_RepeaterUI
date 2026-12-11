<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Check, ChevronDown, RefreshCw } from '@lucide/vue';
import { uiMessage, useUiMessageRef, UiMessageError } from '@/composables/useScreenMessages';
import { useCopyToClipboard } from '@/composables/useCopyToClipboard';
import CopyLabel from '@/components/ui/CopyLabel.vue';
import Spinner from '@/components/ui/Spinner.vue';
import GnssGlobe from '@/components/gps/GnssGlobe.vue';
import GnssSignalChart from '@/components/gps/GnssSignalChart.vue';
import SkyPlot from '@/components/gps/SkyPlot.vue';
import { CONSTELLATION_COLOR } from '@/components/gps/palette';
import ApiService, { API_SERVER_URL } from '@/utils/api';
import { getToken, isTokenExpired } from '@/utils/auth';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import {
  CONSTELLATIONS,
  CONSTELLATION_ORDER,
  compareSatellites,
  dopRating,
  maidenhead,
  normalizeSatellites,
  receiverUtc,
  signalFraction,
  toFiniteNumber,
  validLatLon,
  type ConstellationId,
  type SatelliteView,
} from '@/utils/gnss';
import type { GPSDiagnostics } from '@/types/api';

defineOptions({ name: 'GPSDiagnosticsView' });

const { t, te, locale } = useI18n();
const appRuntime = useAppRuntimeStore();

// ── Snapshot state ───────────────────────────────────────────────────────────
const gps = ref<GPSDiagnostics | null>(null);
const isLoading = ref(true);
const isRefreshing = ref(false);
const error = useUiMessageRef(t, null);
/** Browser time when the snapshot on screen arrived. */
const receivedAt = ref<number | null>(null);
/** Ticks once a second so ages keep counting while the stream is down. */
const now = ref(Date.now());

type StreamState = 'connecting' | 'live' | 'reconnecting' | 'paused';
const streamState = ref<StreamState>('connecting');

let unmounted = false;
let fetching = false;
let snapshotSerial = 0;
let source: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
let lastMessageAt = 0;
let clockTimer: ReturnType<typeof setInterval> | null = null;

const applySnapshot = (snapshot: GPSDiagnostics | null) => {
  snapshotSerial += 1;
  gps.value = snapshot;
  receivedAt.value = Date.now();
  error.value = null;
  isLoading.value = false;
};

const fetchGps = async () => {
  if (fetching) return;
  fetching = true;
  isRefreshing.value = true;
  const serialAtStart = snapshotSerial;
  try {
    const response = await ApiService.getGpsDiagnostics();
    if (unmounted) return;
    if (response.success === false) {
      throw new UiMessageError(response.error || uiMessage('screens.GPSDiagnostics.gps_api_error'));
    }
    // A snapshot that arrived on the stream while this request was in flight is newer.
    if (snapshotSerial === serialAtStart) applySnapshot(response.data ?? null);
  } catch (err) {
    if (unmounted) return;
    error.value =
      err instanceof UiMessageError
        ? err.uiMessage
        : err instanceof Error
          ? err.message
          : uiMessage('screens.GPSDiagnostics.failed_to_load_gps_diagnostics');
  } finally {
    fetching = false;
    isRefreshing.value = false;
    isLoading.value = false;
  }
};

const closeStream = () => {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  source?.close();
  source = null;
};

const scheduleReconnect = () => {
  if (unmounted || reconnectTimer) return;
  streamState.value = 'reconnecting';
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    openStream();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 15_000);
};

function openStream() {
  closeStream();
  if (unmounted) return;
  if (!appRuntime.canMaintainConnections) {
    streamState.value = 'paused';
    return;
  }
  // Built fresh on every connection so a renewed token is always the one sent.
  const token = getToken();
  if (token && isTokenExpired()) {
    void appRuntime.handleAuthFailure('expired');
    return;
  }
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  streamState.value = gps.value ? 'reconnecting' : 'connecting';
  const stream = new EventSource(`${API_SERVER_URL}/api/gps_stream${query}`);
  source = stream;
  lastMessageAt = Date.now();

  stream.onopen = () => {
    if (source !== stream) return;
    lastMessageAt = Date.now();
    reconnectDelay = 1000;
    streamState.value = 'live';
  };

  stream.onmessage = (event: MessageEvent<string>) => {
    if (source !== stream) return;
    lastMessageAt = Date.now();
    streamState.value = 'live';
    let payload: { type?: string; data?: GPSDiagnostics | null; success?: boolean; error?: unknown };
    try {
      const parsed: unknown = JSON.parse(event.data);
      if (!parsed || typeof parsed !== 'object') return;
      payload = parsed as typeof payload;
    } catch (parseError) {
      console.error('Failed to parse GPS SSE payload:', parseError);
      return;
    }
    if (payload.type === 'snapshot' || payload.success === true) {
      applySnapshot(payload.data ?? null);
    } else if (payload.type === 'error') {
      error.value =
        typeof payload.error === 'string' && payload.error
          ? payload.error
          : uiMessage('screens.GPSDiagnostics.gps_api_error');
    }
    // 'connected' and 'keepalive' only prove the link is up.
  };

  stream.onerror = () => {
    if (source !== stream) return;
    stream.close();
    source = null;
    if (getToken() && isTokenExpired()) {
      void appRuntime.handleAuthFailure('expired');
      return;
    }
    scheduleReconnect();
  };
}

watch(
  () => appRuntime.canMaintainConnections,
  (canConnect, couldConnect) => {
    if (unmounted || isLoading.value) return;
    if (canConnect && !couldConnect) {
      reconnectDelay = 1000;
      openStream();
    } else if (!canConnect) {
      closeStream();
      streamState.value = 'paused';
    }
  },
);

onMounted(async () => {
  clockTimer = setInterval(() => {
    now.value = Date.now();
    // The server sends a snapshot or a keepalive at least every 15 seconds.
    if (source && streamState.value === 'live' && now.value - lastMessageAt > 35_000) {
      closeStream();
      scheduleReconnect();
    }
  }, 1000);
  await fetchGps();
  if (!unmounted) openStream();
});

onBeforeUnmount(() => {
  unmounted = true;
  closeStream();
  if (clockTimer) clearInterval(clockTimer);
});

// ── Derived receiver state ───────────────────────────────────────────────────
const status = computed(() => gps.value?.status ?? {});
const fix = computed(() => gps.value?.fix ?? {});
const position = computed(() => gps.value?.position ?? {});
const gpsPosition = computed(() => gps.value?.gps_position ?? gps.value?.position ?? {});
const manualPosition = computed(() => gps.value?.manual_position ?? null);
const positionMeta = computed(() => gps.value?.position_meta ?? {});
const motion = computed(() => gps.value?.motion ?? {});
const accuracy = computed(() => gps.value?.accuracy ?? {});
const gpsTime = computed(() => gps.value?.time ?? {});
const satelliteData = computed(() => gps.value?.satellites ?? {});
const nmea = computed(() => gps.value?.nmea ?? {});
const sourceInfo = computed(() => gps.value?.source ?? {});

/** Seconds since the receiver last produced data, still counting when the stream is down. */
const ageSeconds = computed(() => {
  const reported = toFiniteNumber(status.value.age_seconds);
  if (reported === null || receivedAt.value === null) return null;
  return reported + Math.max(0, now.value - receivedAt.value) / 1000;
});

const staleAfter = computed(() => toFiniteNumber(sourceInfo.value.stale_after_seconds) ?? 10);
const isStale = computed(() => {
  if (!gps.value) return false;
  if (status.value.stale === true) return true;
  return ageSeconds.value !== null && ageSeconds.value > staleAfter.value;
});

type ReceiverState = 'valid_fix' | 'invalid_fix' | 'stale' | 'no_data' | 'disabled' | 'error';
const KNOWN_STATES: ReceiverState[] = ['valid_fix', 'invalid_fix', 'stale', 'no_data', 'disabled', 'error'];
const receiverState = computed<string>(() => {
  const reported = status.value.state ?? 'no_data';
  // A fix the receiver reported before the feed went quiet is no longer current.
  if (isStale.value && (reported === 'valid_fix' || reported === 'invalid_fix')) return 'stale';
  return reported;
});
const fixIsCurrent = computed(() => receiverState.value === 'valid_fix' && status.value.fix_valid !== false);

const stateLabel = computed(() => {
  const state = receiverState.value;
  return (KNOWN_STATES as string[]).includes(state)
    ? t(`screens.GPSDiagnostics.state_${state}`)
    : state.split('_').join(' ');
});
const statePillClass = computed(() => {
  switch (receiverState.value) {
    case 'valid_fix':
      return 'pill-green';
    case 'error':
      return 'pill-red';
    case 'disabled':
      return 'pill-neutral';
    default:
      return 'pill-amber';
  }
});

/** Known backend labels are translated; anything else is shown as the receiver sent it. */
const translated = (prefix: string, value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;
  const key = `screens.GPSDiagnostics.${prefix}_${String(value)}`;
  return te(key) ? t(key) : String(value).split('_').join(' ');
};
const fixTypeLabel = computed(() => translated('fix_type', fix.value.gsa_fix_type) ?? fix.value.gsa_fix_type_label ?? null);
const fixQualityLabel = computed(() => translated('fix_quality', fix.value.quality) ?? fix.value.quality_label ?? null);
const positionSourceLabel = computed(() => {
  if (!gps.value || gps.value.enabled === false) return t('screens.GPSDiagnostics.not_available');
  if (positionMeta.value.source === 'manual_config') return t('screens.GPSDiagnostics.source_manual_config');
  return fixIsCurrent.value ? t('screens.GPSDiagnostics.gps_fix') : t('screens.GPSDiagnostics.gps_estimate');
});
const policyLabel = computed(() => translated('policy', positionMeta.value.policy));

// ── Formatting ───────────────────────────────────────────────────────────────
const formatNumber = (value: number, maximumFractionDigits = 6, minimumFractionDigits = 0) =>
  new Intl.NumberFormat(locale.value, { maximumFractionDigits, minimumFractionDigits }).format(value);

const notAvailable = computed(() => t('screens.GPSDiagnostics.not_available'));

const formatValue = (value: unknown, unit = ''): string => {
  if (value === null || value === undefined || value === '') return notAvailable.value;
  if (typeof value === 'boolean') return value ? t('screens.GPSDiagnostics.yes') : t('screens.GPSDiagnostics.no');
  if (Array.isArray(value)) return value.length ? value.join(', ') : t('screens.GPSDiagnostics.none');
  const text = typeof value === 'number' ? formatNumber(value) : String(value);
  return unit ? `${text} ${unit}` : text;
};

const unit = computed(() => ({
  metres: t('screens.GPSDiagnostics.unit_m'),
  seconds: t('screens.GPSDiagnostics.unit_s'),
  knots: t('screens.GPSDiagnostics.unit_kn'),
  kmh: t('screens.GPSDiagnostics.unit_kmh'),
  degrees: t('screens.GPSDiagnostics.deg'),
}));

const formatLatitude = (value: number) =>
  `${formatNumber(Math.abs(value), 5, 5)}° ${value < 0 ? t('screens.GPSDiagnostics.compass_s') : t('screens.GPSDiagnostics.compass_n')}`;
const formatLongitude = (value: number) =>
  `${formatNumber(Math.abs(value), 5, 5)}° ${value < 0 ? t('screens.GPSDiagnostics.compass_w') : t('screens.GPSDiagnostics.compass_e')}`;
const formatCoordinate = (latitude: unknown, longitude: unknown): string => {
  const point = validLatLon(latitude, longitude);
  return point ? `${formatLatitude(point.latitude)}, ${formatLongitude(point.longitude)}` : notAvailable.value;
};

const formatDuration = (seconds: number): string => {
  if (seconds < 60) return t('screens.GPSDiagnostics.age_seconds', { value: formatNumber(seconds, seconds < 10 ? 1 : 0) });
  if (seconds < 3600) return t('screens.GPSDiagnostics.age_minutes', { value: formatNumber(Math.floor(seconds / 60), 0) });
  return t('screens.GPSDiagnostics.age_hours', { value: formatNumber(seconds / 3600, 1) });
};

const formatTimestamp = (value: unknown): string => {
  if (typeof value !== 'string' || value === '') return notAvailable.value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
};

// ── Position ─────────────────────────────────────────────────────────────────
const displayPoint = computed(() => {
  const point = validLatLon(position.value.latitude, position.value.longitude);
  if (!point) return null;
  // 0,0 without a fix is an unset receiver, not a ship in the Gulf of Guinea.
  if (point.latitude === 0 && point.longitude === 0 && !fixIsCurrent.value) return null;
  return point;
});
const positionApproximate = computed(
  () => positionMeta.value.source === 'manual_config' || !fixIsCurrent.value,
);
const globeReceiver = computed(() => {
  if (!displayPoint.value) return null;
  const label =
    positionMeta.value.source === 'manual_config'
      ? t('screens.GPSDiagnostics.configured_site')
      : fixIsCurrent.value
        ? t('screens.GPSDiagnostics.receiver')
        : t('screens.GPSDiagnostics.last_position');
  return { ...displayPoint.value, approximate: positionApproximate.value, label };
});
const gridLocator = computed(() =>
  displayPoint.value ? maidenhead(displayPoint.value.latitude, displayPoint.value.longitude) : null,
);
const altitude = computed(() => toFiniteNumber(position.value.altitude_m));
const receiverDate = computed(() => receiverUtc(gpsTime.value));
const utcClock = computed(() => {
  if (!receiverDate.value) return null;
  return new Intl.DateTimeFormat(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(receiverDate.value);
});
const utcDate = computed(() => {
  if (!receiverDate.value) return gpsTime.value.date ?? null;
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(receiverDate.value);
});

const { copy: copyCoordinates, copied: coordinatesCopied } = useCopyToClipboard();
const copyPosition = () => {
  if (displayPoint.value) void copyCoordinates(`${displayPoint.value.latitude}, ${displayPoint.value.longitude}`);
};

// ── Satellites ───────────────────────────────────────────────────────────────
// Some receivers report one system per second. A satellite stays listed for a
// few seconds after it was last reported so the views do not flicker.
const HOLD_MS = 3500;
const lastSeen = new Map<string, { view: SatelliteView; at: number }>();
const satellites = shallowRef<SatelliteView[]>([]);
watch(
  satelliteData,
  (data) => {
    const seenAt = Date.now();
    for (const view of normalizeSatellites(data)) lastSeen.set(view.key, { view, at: seenAt });
    for (const [key, entry] of lastSeen) {
      if (seenAt - entry.at > HOLD_MS) lastSeen.delete(key);
    }
    satellites.value = [...lastSeen.values()].map((entry) => entry.view).sort(compareSatellites);
  },
  { immediate: true },
);

const selectedKey = ref<string | null>(null);
const globeAvailable = ref(true);
watch(satellites, (list) => {
  if (selectedKey.value && !list.some((satellite) => satellite.key === selectedKey.value)) {
    selectedKey.value = null;
  }
});
const toggleSelected = (key: string) => {
  selectedKey.value = selectedKey.value === key ? null : key;
};

const plottedCount = computed(() => satellites.value.filter((satellite) => satellite.plottable).length);
const usedCount = computed(() => {
  const reported = toFiniteNumber(satelliteData.value.used_count);
  if (reported !== null) return reported;
  return satellites.value.some((satellite) => satellite.used !== null)
    ? satellites.value.filter((satellite) => satellite.used === true).length
    : null;
});
const inViewCount = computed(
  () => toFiniteNumber(satelliteData.value.in_view_count) ?? (gps.value ? satellites.value.length : null),
);
const averageSignal = computed(() => toFiniteNumber(satelliteData.value.snr?.avg));
const satelliteCountText = computed(
  () => `${usedCount.value === null ? '–' : formatNumber(usedCount.value, 0)} / ${inViewCount.value === null ? '–' : formatNumber(inViewCount.value, 0)}`,
);

const systemsInView = computed(() => {
  const counts = new Map<ConstellationId, number>();
  for (const satellite of satellites.value) {
    counts.set(satellite.constellation, (counts.get(satellite.constellation) ?? 0) + 1);
  }
  return CONSTELLATION_ORDER.filter((id) => counts.has(id)).map((id) => ({
    id,
    name: CONSTELLATIONS[id].name || t('screens.GPSDiagnostics.unknown_system'),
    count: counts.get(id) ?? 0,
  }));
});

const signalText = (snr: number | null) =>
  snr === null
    ? t('screens.GPSDiagnostics.not_tracked')
    : t('screens.GPSDiagnostics.value_db', { value: formatNumber(snr, 1) });
const degreesText = (value: number | null) =>
  value === null ? notAvailable.value : t('screens.GPSDiagnostics.value_degrees', { value: formatNumber(value, 0) });
const membershipText = (used: boolean | null) =>
  used === null
    ? t('screens.GPSDiagnostics.membership_unknown')
    : used
      ? t('screens.GPSDiagnostics.used_in_fix')
      : t('screens.GPSDiagnostics.in_view');

// ── Summary tiles ────────────────────────────────────────────────────────────
const hdop = computed(() => toFiniteNumber(accuracy.value.hdop));
const hdopRating = computed(() => dopRating(hdop.value));
const dopNote = computed(() => {
  const parts: string[] = [];
  const pdop = toFiniteNumber(accuracy.value.pdop);
  const vdop = toFiniteNumber(accuracy.value.vdop);
  if (pdop !== null) parts.push(`${t('screens.GPSDiagnostics.pdop')} ${formatNumber(pdop, 1)}`);
  if (vdop !== null) parts.push(`${t('screens.GPSDiagnostics.vdop')} ${formatNumber(vdop, 1)}`);
  return parts.join(' · ');
});
const speedKmh = computed(() => {
  const kmh = toFiniteNumber(motion.value.speed_kmh);
  if (kmh !== null) return kmh;
  const knots = toFiniteNumber(motion.value.speed_knots);
  return knots === null ? null : knots * 1.852;
});
const course = computed(() => toFiniteNumber(motion.value.course_degrees));

const tiles = computed(() => [
  {
    id: 'satellites',
    label: t('screens.GPSDiagnostics.satellites'),
    value: satelliteCountText.value,
    note:
      averageSignal.value === null
        ? t('screens.GPSDiagnostics.used_in_view')
        : t('screens.GPSDiagnostics.snr_avg_value1', { value1: signalText(averageSignal.value) }),
  },
  {
    id: 'precision',
    label: t('screens.GPSDiagnostics.hdop'),
    value: hdop.value === null ? notAvailable.value : formatNumber(hdop.value, 2),
    badge: hdopRating.value ? t(`screens.GPSDiagnostics.dop_${hdopRating.value}`) : null,
    note: dopNote.value || t('screens.GPSDiagnostics.horizontal_precision'),
  },
  {
    id: 'altitude',
    label: t('screens.GPSDiagnostics.altitude_title'),
    value: altitude.value === null ? notAvailable.value : `${formatNumber(altitude.value, 1)} ${unit.value.metres}`,
    note:
      toFiniteNumber(position.value.geoid_separation_m) === null
        ? t('screens.GPSDiagnostics.above_mean_sea_level')
        : t('screens.GPSDiagnostics.geoid_value', {
            value: `${formatNumber(toFiniteNumber(position.value.geoid_separation_m) ?? 0, 1)} ${unit.value.metres}`,
          }),
  },
  {
    id: 'speed',
    label: t('screens.GPSDiagnostics.speed_title'),
    value: speedKmh.value === null ? notAvailable.value : `${formatNumber(speedKmh.value, 1)} ${unit.value.kmh}`,
    note:
      course.value === null
        ? t('screens.GPSDiagnostics.course_unknown')
        : t('screens.GPSDiagnostics.course_value', { value: degreesText(course.value) }),
  },
  {
    id: 'time',
    label: t('screens.GPSDiagnostics.gps_time'),
    value: utcClock.value ?? notAvailable.value,
    note: utcDate.value
      ? t('screens.GPSDiagnostics.value_utc', { value: utcDate.value })
      : t('screens.GPSDiagnostics.no_date'),
  },
  {
    id: 'age',
    label: t('screens.GPSDiagnostics.freshness'),
    value: ageSeconds.value === null ? notAvailable.value : formatDuration(ageSeconds.value),
    note: isStale.value
      ? t('screens.GPSDiagnostics.stale_after_value', { value: formatDuration(staleAfter.value) })
      : t('screens.GPSDiagnostics.since_last_sentence'),
    warn: isStale.value,
  },
]);

const streamLabel = computed(() => t(`screens.GPSDiagnostics.stream_${streamState.value}`));
const streamBadgeClass = computed(() =>
  streamState.value === 'live' ? 'pill-green' : streamState.value === 'paused' ? 'pill-neutral' : 'pill-amber',
);

/** One sentence for screen readers, announced only when its wording changes. */
const liveSummary = computed(() => {
  if (!gps.value) return '';
  return t('screens.GPSDiagnostics.live_summary', {
    state: stateLabel.value,
    used: usedCount.value === null ? notAvailable.value : usedCount.value,
    inView: inViewCount.value === null ? notAvailable.value : inViewCount.value,
  });
});

// ── Tabs ─────────────────────────────────────────────────────────────────────
type PageTab = 'overview' | 'satellites' | 'details';
const activeTab = ref<PageTab>('overview');
const tabs = computed<Array<{ id: PageTab; label: string }>>(() => [
  { id: 'overview', label: t('screens.GPSDiagnostics.overview') },
  { id: 'satellites', label: t('screens.GPSDiagnostics.satellites') },
  { id: 'details', label: t('screens.GPSDiagnostics.details') },
]);
const tabButtons = ref<HTMLElement[]>([]);
const onTabKeydown = (event: KeyboardEvent, index: number) => {
  const count = tabs.value.length;
  let next = index;
  if (event.key === 'ArrowRight') next = (index + 1) % count;
  else if (event.key === 'ArrowLeft') next = (index - 1 + count) % count;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else return;
  event.preventDefault();
  activeTab.value = tabs.value[next].id;
  tabButtons.value[next]?.focus();
};

// ── Details ──────────────────────────────────────────────────────────────────
type DetailRow = [label: string, value: unknown, unit?: string];
const detailGroups = computed<Array<{ id: string; title: string; rows: DetailRow[] }>>(() => {
  const timeSync = gps.value?.time_sync ?? {};
  const locationUpdate = gps.value?.location_update ?? {};
  const u = unit.value;
  return [
    {
      id: 'source',
      title: t('screens.GPSDiagnostics.receiver_source'),
      rows: [
        [t('screens.GPSDiagnostics.enabled'), gps.value?.enabled],
        [t('screens.GPSDiagnostics.running'), gps.value?.running],
        [t('screens.GPSDiagnostics.source_type'), sourceInfo.value.type],
        [t('screens.GPSDiagnostics.device'), sourceInfo.value.device],
        [t('screens.GPSDiagnostics.baud_rate'), sourceInfo.value.baud_rate],
        [t('screens.GPSDiagnostics.source_path'), sourceInfo.value.source_path],
        [t('screens.GPSDiagnostics.host'), sourceInfo.value.host],
        [t('screens.GPSDiagnostics.port'), sourceInfo.value.port],
        [t('screens.GPSDiagnostics.endpoint'), sourceInfo.value.endpoint],
        [t('screens.GPSDiagnostics.read_timeout'), sourceInfo.value.read_timeout_seconds, u.seconds],
        [t('screens.GPSDiagnostics.poll_interval'), sourceInfo.value.poll_interval_seconds, u.seconds],
        [t('screens.GPSDiagnostics.stale_after'), sourceInfo.value.stale_after_seconds, u.seconds],
      ],
    },
    {
      id: 'fix',
      title: t('screens.GPSDiagnostics.fix'),
      rows: [
        [t('screens.GPSDiagnostics.current_fix'), gps.value ? fixIsCurrent.value : null],
        [t('screens.GPSDiagnostics.last_reported_fix'), fix.value.valid],
        [t('screens.GPSDiagnostics.status'), fix.value.status],
        [t('screens.GPSDiagnostics.quality'), fix.value.quality],
        [t('screens.GPSDiagnostics.quality_label'), fixQualityLabel.value],
        [t('screens.GPSDiagnostics.gsa_fix_type'), fix.value.gsa_fix_type],
        [t('screens.GPSDiagnostics.gsa_label'), fixTypeLabel.value],
      ],
    },
    {
      id: 'position',
      title: t('screens.GPSDiagnostics.position'),
      rows: [
        [t('screens.GPSDiagnostics.display_source'), positionSourceLabel.value],
        [t('screens.GPSDiagnostics.policy'), policyLabel.value],
        [t('screens.GPSDiagnostics.display_latitude'), position.value.latitude],
        [t('screens.GPSDiagnostics.display_longitude'), position.value.longitude],
        [t('screens.GPSDiagnostics.gps_latitude'), gpsPosition.value.latitude],
        [t('screens.GPSDiagnostics.gps_longitude'), gpsPosition.value.longitude],
        [t('screens.GPSDiagnostics.manual_latitude'), manualPosition.value?.latitude],
        [t('screens.GPSDiagnostics.manual_longitude'), manualPosition.value?.longitude],
        [t('screens.GPSDiagnostics.altitude'), position.value.altitude_m, u.metres],
        [t('screens.GPSDiagnostics.geoid_separation'), position.value.geoid_separation_m, u.metres],
      ],
    },
    {
      id: 'motion',
      title: t('screens.GPSDiagnostics.motion'),
      rows: [
        [t('screens.GPSDiagnostics.speed'), motion.value.speed_knots, u.knots],
        [t('screens.GPSDiagnostics.speed'), motion.value.speed_kmh, u.kmh],
        [t('screens.GPSDiagnostics.course'), motion.value.course_degrees, u.degrees],
        [t('screens.GPSDiagnostics.magnetic_variation'), motion.value.magnetic_variation_degrees, u.degrees],
      ],
    },
    {
      id: 'accuracy',
      title: t('screens.GPSDiagnostics.accuracy'),
      rows: [
        [t('screens.GPSDiagnostics.hdop'), accuracy.value.hdop],
        [t('screens.GPSDiagnostics.pdop'), accuracy.value.pdop],
        [t('screens.GPSDiagnostics.vdop'), accuracy.value.vdop],
      ],
    },
    {
      id: 'time',
      title: t('screens.GPSDiagnostics.time'),
      rows: [
        [t('screens.GPSDiagnostics.utc_time'), gpsTime.value.utc_time],
        [t('screens.GPSDiagnostics.date'), gpsTime.value.date],
        [t('screens.GPSDiagnostics.datetime_utc'), gpsTime.value.datetime_utc],
        [t('screens.GPSDiagnostics.last_update'), status.value.last_update ? formatTimestamp(status.value.last_update) : null],
        [t('screens.GPSDiagnostics.clock_sync'), translated('sync_state', timeSync.state)],
        [t('screens.GPSDiagnostics.clock_offset'), timeSync.last_offset_seconds, u.seconds],
        [t('screens.GPSDiagnostics.last_success'), timeSync.last_success ? formatTimestamp(timeSync.last_success) : null],
        [t('screens.GPSDiagnostics.last_error'), timeSync.last_error],
      ],
    },
    {
      id: 'location-update',
      title: t('screens.GPSDiagnostics.location_update'),
      rows: [
        [t('screens.GPSDiagnostics.enabled'), locationUpdate.enabled],
        [t('screens.GPSDiagnostics.status'), translated('sync_state', locationUpdate.state)],
        [t('screens.GPSDiagnostics.last_success'), locationUpdate.last_success ? formatTimestamp(locationUpdate.last_success) : null],
        [t('screens.GPSDiagnostics.last_error'), locationUpdate.last_error],
        [t('screens.GPSDiagnostics.poll_interval'), locationUpdate.interval_seconds, u.seconds],
      ],
    },
    {
      id: 'nmea',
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
  ];
});

const openGroups = ref(new Set<string>());
const toggleGroup = (id: string) => {
  const next = new Set(openGroups.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  openGroups.value = next;
};

const recentSentences = computed(() => [...(nmea.value.recent_sentences ?? [])].reverse());
const sentenceClock = (value: unknown) => {
  if (typeof value !== 'string') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(date);
};

const rawSnapshot = computed(() => JSON.stringify(gps.value ?? {}, null, 2));
const { copy: copyRaw, copied: rawCopied } = useCopyToClipboard();
</script>

<template>
  <div class="screen-mobile-page space-y-4">
    <!-- ── Header ─────────────────────────────────────────────────────────── -->
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-ui-title sm:text-ui-title-lg font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.gps_diagnostics') }}</h1>
        <p class="text-ui-label text-content-muted">{{ t('screens.GPSDiagnostics.live_nmea_receiver_state_parsed_fix_data_and') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <span :class="streamBadgeClass" role="status">
          <span class="stream-dot" :class="{ 'stream-dot-live': streamState === 'live' }" aria-hidden="true"></span>
          {{ streamLabel }}
        </span>
        <button
          type="button"
          class="btn-secondary inline-flex items-center gap-2"
          :disabled="isRefreshing"
          @click="fetchGps"
        >
          <Spinner v-if="isRefreshing" size="sm" color="current" />
          <RefreshCw v-else class="w-4 h-4" aria-hidden="true" />
          {{ t('screens.GPSDiagnostics.refresh') }}
        </button>
      </div>
    </div>

    <div v-if="error" class="notice-error" role="alert">{{ error }}</div>
    <p class="sr-only" aria-live="polite">{{ liveSummary }}</p>

    <!-- ── Globe ──────────────────────────────────────────────────────────── -->
    <GnssGlobe
      v-model:selected-key="selectedKey"
      :satellites="satellites"
      :receiver="globeReceiver"
      :time="receiverDate"
      :stale="isStale"
      @available="globeAvailable = $event"
    >
      <template #status>
        <span :class="statePillClass">{{ stateLabel }}</span>
        <span v-if="fixIsCurrent && fixTypeLabel" class="hud-chip">{{ fixTypeLabel }}</span>
        <span class="hud-chip">
          {{ t('screens.GPSDiagnostics.satellites_used_of', { used: usedCount ?? '–', total: inViewCount ?? '–' }) }}
        </span>
      </template>
      <template #readout>
        <div class="hud-readout">
          <template v-if="displayPoint">
            <p class="hud-coordinates">
              <span>{{ formatLatitude(displayPoint.latitude) }}</span>
              <span>{{ formatLongitude(displayPoint.longitude) }}</span>
            </p>
            <p class="hud-detail">
              <span>{{ positionSourceLabel }}</span>
              <span v-if="gridLocator">{{ gridLocator }}</span>
              <span v-if="altitude !== null">{{ formatNumber(altitude, 0) }} {{ unit.metres }}</span>
              <span v-if="utcClock">{{ t('screens.GPSDiagnostics.value_utc', { value: utcClock }) }}</span>
            </p>
          </template>
          <p v-else class="hud-detail">
            {{ isLoading ? t('screens.GPSDiagnostics.waiting_for_satellite_data') : t('screens.GPSDiagnostics.waiting_for_receiver_position') }}
          </p>
        </div>
      </template>
      <template #fallback>
        <SkyPlot v-model:selected-key="selectedKey" :satellites="satellites" />
      </template>
      <template #caption>
        <!-- Key: hue is the system, fill is fix membership, size is signal. -->
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ui-caption text-content-muted">
          <span class="inline-flex items-center gap-1.5">
            <span class="key-mark key-mark-filled" aria-hidden="true"></span>{{ t('screens.GPSDiagnostics.used_in_fix') }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="key-mark" aria-hidden="true"></span>{{ t('screens.GPSDiagnostics.in_view') }}
          </span>
          <span
            v-for="system in systemsInView"
            :key="system.id"
            class="inline-flex items-center gap-1.5"
            :style="{ '--gnss-color': CONSTELLATION_COLOR[system.id] }"
          >
            <span class="key-swatch" aria-hidden="true"></span>{{ system.name }}
            <span class="tabular-nums text-content-secondary">{{ system.count }}</span>
          </span>
        </div>
      </template>
    </GnssGlobe>

    <!-- ── Summary tiles ──────────────────────────────────────────────────── -->
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <section v-for="tile in tiles" :key="tile.id" class="glass-card min-w-0 p-3 sm:p-4">
        <p class="text-ui-caption uppercase tracking-wide text-content-muted">{{ tile.label }}</p>
        <p class="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span
            class="text-ui-metric font-semibold leading-tight tabular-nums"
            :class="tile.warn ? 'text-accent-amber' : 'text-content-heading'"
          >{{ tile.value }}</span>
          <span v-if="tile.badge" class="pill-neutral">{{ tile.badge }}</span>
        </p>
        <p class="mt-1.5 break-words text-ui-caption text-content-muted">{{ tile.note }}</p>
      </section>
    </div>

    <!-- ── Tabs ───────────────────────────────────────────────────────────── -->
    <div class="page-tabs" role="tablist" :aria-label="t('screens.GPSDiagnostics.gps_diagnostics')">
      <button
        v-for="(tab, index) in tabs"
        :id="`gps-tab-${tab.id}`"
        :key="tab.id"
        ref="tabButtons"
        type="button"
        role="tab"
        class="page-tab"
        :class="{ 'page-tab-active': activeTab === tab.id }"
        :aria-selected="activeTab === tab.id"
        :aria-controls="`gps-panel-${tab.id}`"
        :tabindex="activeTab === tab.id ? 0 : -1"
        @click="activeTab = tab.id"
        @keydown="onTabKeydown($event, index)"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- ══════════════════════ OVERVIEW ══════════════════════════════════════ -->
    <div
      v-show="activeTab === 'overview'"
      id="gps-panel-overview"
      role="tabpanel"
      aria-labelledby="gps-tab-overview"
      class="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,0.9fr)]"
    >
      <!-- Without WebGL the sky plot already stands in for the globe above. -->
      <section v-if="globeAvailable" class="glass-card min-w-0 p-4 sm:p-5">
        <h2 class="text-ui-section font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.sky_view') }}</h2>
        <p class="mb-3 text-ui-caption text-content-muted">{{ t('screens.GPSDiagnostics.sky_view_note') }}</p>
        <SkyPlot v-model:selected-key="selectedKey" :satellites="satellites" />
      </section>

      <section class="glass-card min-w-0 p-4 sm:p-5">
        <h2 class="text-ui-section font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.signal_levels') }}</h2>
        <p class="mb-3 text-ui-caption text-content-muted">{{ t('screens.GPSDiagnostics.signal_levels_note') }}</p>
        <GnssSignalChart v-model:selected-key="selectedKey" :satellites="satellites" />
      </section>

      <section class="glass-card min-w-0 p-4 sm:p-5 lg:col-span-2 xl:col-span-1">
        <div class="mb-3 flex items-start justify-between gap-3">
          <h2 class="text-ui-section font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.position') }}</h2>
          <button
            v-if="displayPoint"
            type="button"
            class="btn-secondary-xs"
            @click="copyPosition"
          >
            <CopyLabel :copied="coordinatesCopied" />
          </button>
        </div>
        <dl class="position-list">
          <div>
            <dt>{{ t('screens.GPSDiagnostics.display_location') }}</dt>
            <dd>{{ formatCoordinate(position.latitude, position.longitude) }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.display_source_2') }}</dt>
            <dd>{{ positionSourceLabel }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.grid_locator') }}</dt>
            <dd>{{ gridLocator ?? notAvailable }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.gps_location') }}</dt>
            <dd>{{ formatCoordinate(gpsPosition.latitude, gpsPosition.longitude) }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.manual_location') }}</dt>
            <dd>{{ manualPosition ? formatCoordinate(manualPosition.latitude, manualPosition.longitude) : notAvailable }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.policy_2') }}</dt>
            <dd>{{ policyLabel ?? notAvailable }}</dd>
          </div>
          <div>
            <dt>{{ t('screens.GPSDiagnostics.fix') }}</dt>
            <dd>{{ [fixTypeLabel, fixQualityLabel].filter(Boolean).join(' · ') || notAvailable }}</dd>
          </div>
        </dl>
      </section>
    </div>

    <!-- ══════════════════════ SATELLITES ════════════════════════════════════ -->
    <div
      v-show="activeTab === 'satellites'"
      id="gps-panel-satellites"
      role="tabpanel"
      aria-labelledby="gps-tab-satellites"
    >
      <section class="glass-card p-4 sm:p-5">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-ui-section font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.satellites_in_view') }}</h2>
          <p class="text-ui-caption text-content-muted">
            {{ t('screens.GPSDiagnostics.satellites_listed_plotted', { listed: satellites.length, plotted: plottedCount }) }}
          </p>
        </div>
        <table class="satellite-table">
          <thead>
            <tr>
              <th scope="col">{{ t('screens.GPSDiagnostics.satellite') }}</th>
              <th scope="col" class="satellite-optional">{{ t('screens.GPSDiagnostics.prn') }}</th>
              <th scope="col">{{ t('screens.GPSDiagnostics.used') }}</th>
              <th scope="col" class="text-right">
                <span class="hidden sm:inline">{{ t('screens.GPSDiagnostics.elevation') }}</span>
                <abbr class="sm:hidden no-underline" :title="t('screens.GPSDiagnostics.elevation')">{{ t('screens.GPSDiagnostics.elevation_short') }}</abbr>
              </th>
              <th scope="col" class="text-right">
                <span class="hidden sm:inline">{{ t('screens.GPSDiagnostics.azimuth') }}</span>
                <abbr class="sm:hidden no-underline" :title="t('screens.GPSDiagnostics.azimuth')">{{ t('screens.GPSDiagnostics.azimuth_short') }}</abbr>
              </th>
              <th scope="col">{{ t('screens.GPSDiagnostics.signal') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="satellite in satellites"
              :key="satellite.key"
              :class="{ 'satellite-row-selected': satellite.key === selectedKey }"
              :style="{ '--gnss-color': CONSTELLATION_COLOR[satellite.constellation] }"
            >
              <th scope="row">
                <button
                  type="button"
                  class="satellite-name"
                  :aria-pressed="satellite.key === selectedKey"
                  @click="toggleSelected(satellite.key)"
                >
                  <span
                    class="key-mark"
                    :class="{ 'key-mark-filled': satellite.used === true, 'key-mark-dashed': satellite.used === null }"
                    aria-hidden="true"
                  ></span>
                  <span class="font-semibold text-content-primary tabular-nums">{{ satellite.label }}</span>
                  <span class="satellite-optional text-content-muted">{{ CONSTELLATIONS[satellite.constellation].name }}</span>
                </button>
              </th>
              <td class="satellite-optional tabular-nums">{{ satellite.prn }}</td>
              <td>
                <Check v-if="satellite.used === true" class="satellite-used w-4 h-4" aria-hidden="true" />
                <span v-else aria-hidden="true">{{ satellite.used === null ? '?' : '–' }}</span>
                <span class="sr-only">{{ membershipText(satellite.used) }}</span>
              </td>
              <td class="text-right tabular-nums">{{ degreesText(satellite.elevation) }}</td>
              <td class="text-right tabular-nums">{{ degreesText(satellite.azimuth) }}</td>
              <td>
                <span class="satellite-signal">
                  <span class="satellite-signal-bar" aria-hidden="true">
                    <span :style="{ width: `${signalFraction(satellite.snr) * 100}%` }"></span>
                  </span>
                  <span class="tabular-nums">{{ satellite.snr === null ? '–' : formatNumber(satellite.snr, 0) }}</span>
                </span>
              </td>
            </tr>
            <tr v-if="satellites.length === 0">
              <td colspan="6" class="py-6 text-center text-content-muted">{{ t('screens.GPSDiagnostics.no_satellites_in_view_yet') }}</td>
            </tr>
          </tbody>
        </table>
        <p class="mt-3 text-ui-caption text-content-muted">{{ t('screens.GPSDiagnostics.signal_unit_note') }}</p>
      </section>
    </div>

    <!-- ══════════════════════ DETAILS ═══════════════════════════════════════ -->
    <div
      v-show="activeTab === 'details'"
      id="gps-panel-details"
      role="tabpanel"
      aria-labelledby="gps-tab-details"
      class="space-y-2"
    >
      <div v-for="group in detailGroups" :key="group.id" class="glass-card overflow-hidden">
        <h2>
          <button
            :id="`gps-group-${group.id}`"
            type="button"
            class="accordion-header"
            :aria-expanded="openGroups.has(group.id)"
            :aria-controls="`gps-group-panel-${group.id}`"
            @click="toggleGroup(group.id)"
          >
            <span class="font-semibold text-content-heading">{{ group.title }}</span>
            <ChevronDown class="accordion-chevron w-4 h-4" :class="{ 'accordion-chevron-open': openGroups.has(group.id) }" aria-hidden="true" />
          </button>
        </h2>
        <div
          v-if="openGroups.has(group.id)"
          :id="`gps-group-panel-${group.id}`"
          role="region"
          :aria-labelledby="`gps-group-${group.id}`"
          class="accordion-body"
        >
          <dl class="detail-list">
            <template v-for="(row, index) in group.rows" :key="`${group.id}-${index}`">
              <dt>{{ row[0] }}</dt>
              <dd>{{ formatValue(row[1], row[2]) }}</dd>
            </template>
          </dl>
        </div>
      </div>

      <section class="glass-card overflow-hidden">
        <h2>
          <button
            id="gps-group-sentences"
            type="button"
            class="accordion-header"
            :aria-expanded="openGroups.has('sentences')"
            aria-controls="gps-group-panel-sentences"
            @click="toggleGroup('sentences')"
          >
            <span class="font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.recent_nmea_sentences') }}</span>
            <ChevronDown class="accordion-chevron w-4 h-4" :class="{ 'accordion-chevron-open': openGroups.has('sentences') }" aria-hidden="true" />
          </button>
        </h2>
        <div
          v-if="openGroups.has('sentences')"
          id="gps-group-panel-sentences"
          role="region"
          aria-labelledby="gps-group-sentences"
          class="accordion-body"
        >
          <ol v-if="recentSentences.length" class="sentence-log">
            <li v-for="(sentence, index) in recentSentences" :key="`${sentence.timestamp}-${index}`">
              <span class="sentence-time">{{ sentenceClock(sentence.timestamp) }}</span>
              <span class="pill-neutral">{{ sentence.sentence_type ?? '?' }}</span>
              <code class="sentence-text">{{ sentence.sentence }}</code>
            </li>
          </ol>
          <p v-else class="py-4 text-center text-ui-label text-content-muted">{{ t('screens.GPSDiagnostics.no_nmea_sentences_captured_yet') }}</p>
        </div>
      </section>

      <section class="glass-card overflow-hidden">
        <h2>
          <button
            id="gps-group-raw"
            type="button"
            class="accordion-header"
            :aria-expanded="openGroups.has('raw')"
            aria-controls="gps-group-panel-raw"
            @click="toggleGroup('raw')"
          >
            <span class="font-semibold text-content-heading">{{ t('screens.GPSDiagnostics.raw_snapshot') }}</span>
            <ChevronDown class="accordion-chevron w-4 h-4" :class="{ 'accordion-chevron-open': openGroups.has('raw') }" aria-hidden="true" />
          </button>
        </h2>
        <div
          v-if="openGroups.has('raw')"
          id="gps-group-panel-raw"
          role="region"
          aria-labelledby="gps-group-raw"
          class="accordion-body"
        >
          <div class="mb-2 flex justify-end">
            <button type="button" class="btn-secondary-xs" @click="copyRaw(rawSnapshot)">
              <CopyLabel :copied="rawCopied" />
            </button>
          </div>
          <pre
            class="max-h-[440px] overflow-auto rounded-[10px] border border-stroke-subtle bg-background-soft p-4 text-xs text-content-primary dark:border-white/opacity-light dark:bg-black/opacity-medium dark:text-on-dark"
            tabindex="0"
          >{{ rawSnapshot }}</pre>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.screen-mobile-page {
  min-width: 0;
  max-width: 100%;
}

/* ── Stream badge ─────────────────────────────────────────────────────────── */
.stream-dot {
  width: 0.375rem;
  height: 0.375rem;
  margin-right: 0.375rem;
  border-radius: 999px;
  background: currentColor;
}

.stream-dot-live {
  animation: stream-pulse 2s ease-in-out infinite;
}

@keyframes stream-pulse {
  50% {
    opacity: 0.35;
  }
}

/* ── Globe overlay (always on the dark view into space) ───────────────────── */
.hud-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem 0.5rem;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 4px;
  background: color-mix(in srgb, black 55%, transparent);
  color: rgba(255, 255, 255, 0.87);
  font-size: 0.75rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
  white-space: nowrap;
}

.hud-readout {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  text-shadow: 0 1px 3px black;
}

.hud-coordinates {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.75rem;
  margin: 0;
  color: rgba(255, 255, 255, 0.94);
  font-size: clamp(0.9375rem, 3.2vw, 1.25rem);
  font-weight: 600;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}

.hud-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.625rem;
  margin: 0;
  color: rgba(255, 255, 255, 0.6);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}

.hud-detail > span + span::before {
  content: '·';
  margin-right: 0.625rem;
  color: rgba(255, 255, 255, 0.3);
}

/* ── Key ──────────────────────────────────────────────────────────────────── */
.key-mark {
  flex: none;
  width: 0.625rem;
  height: 0.625rem;
  border: 2px solid var(--gnss-color, var(--color-text-secondary));
  border-radius: 999px;
}

.key-mark-filled {
  background: var(--gnss-color, var(--color-text-secondary));
}

.key-mark-dashed {
  border-style: dashed;
}

.key-swatch {
  width: 0.75rem;
  height: 0.1875rem;
  border-radius: 999px;
  background: var(--gnss-color);
}

/* ── Tabs ─────────────────────────────────────────────────────────────────── */
.page-tabs {
  display: flex;
  gap: 2px;
  overflow-x: auto;
  border-bottom: 1px solid var(--color-border-subtle);
}

.page-tab {
  flex: none;
  min-height: 44px;
  margin-bottom: -1px;
  padding: 8px 18px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: color 0.18s, border-color 0.18s;
}

.page-tab:hover {
  color: var(--color-text-primary);
}

.page-tab:focus-visible,
.accordion-header:focus-visible,
.satellite-name:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

.page-tab-active {
  border-bottom-color: var(--color-primary);
  color: var(--color-primary);
}

/* ── Position card ────────────────────────────────────────────────────────── */
.position-list {
  display: grid;
  gap: 0.625rem;
  margin: 0;
  font-size: 0.875rem;
}

.position-list > div {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: 0.75rem;
}

.position-list dt {
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
  hyphens: auto;
}

.position-list dd {
  margin: 0;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

/* ── Satellite table ──────────────────────────────────────────────────────── */
.satellite-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
  text-align: left;
}

.satellite-table thead th {
  padding: 0.5rem 0.75rem 0.5rem 0;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-muted);
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  white-space: nowrap;
}

.satellite-table tbody th,
.satellite-table tbody td {
  padding: 0.375rem 0.75rem 0.375rem 0;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-weight: 400;
}

.satellite-table tr > :last-child {
  padding-right: 0;
}

.satellite-row-selected {
  background: color-mix(in srgb, var(--gnss-color) 12%, transparent);
  box-shadow: inset 2px 0 0 var(--gnss-color);
}

.satellite-name {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2rem;
  padding: 0 0.25rem;
  border: 0;
  border-radius: 6px;
  background: none;
  cursor: pointer;
}

.satellite-used {
  color: var(--gnss-color);
}

.satellite-signal {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.satellite-signal-bar {
  flex: 1;
  min-width: 2rem;
  max-width: 9rem;
  height: 4px;
  border-radius: 999px;
  background: var(--color-background-mute);
  overflow: hidden;
}

.satellite-signal-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--gnss-color);
  transition: width 0.4s ease;
}

/* ── Details ──────────────────────────────────────────────────────────────── */
.accordion-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 48px;
  padding: 12px 20px;
  border: 0;
  background: none;
  font-size: 0.9rem;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s;
}

.accordion-header:hover {
  background: color-mix(in srgb, var(--color-surface) 22%, transparent);
}

.accordion-chevron {
  flex: none;
  color: var(--color-text-muted);
  transition: transform 0.2s ease;
}

.accordion-chevron-open {
  transform: rotate(180deg);
}

.accordion-body {
  padding: 0 20px 16px;
}

.detail-list {
  display: grid;
  grid-template-columns: minmax(110px, 0.75fr) minmax(0, 1fr);
  gap: 0.5rem 1rem;
  margin: 0;
  font-size: 0.875rem;
}

.detail-list dt {
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
  hyphens: auto;
}

.detail-list dd {
  margin: 0;
  color: var(--color-text-primary);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.sentence-log {
  display: grid;
  gap: 0.375rem;
  max-height: 22rem;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.sentence-log li {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  align-items: baseline;
  gap: 0.5rem;
  font-size: 0.75rem;
}

.sentence-log .pill-neutral {
  justify-self: start;
}

.sentence-time {
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.sentence-text {
  color: var(--color-text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
}

@media (max-width: 639px) {
  .screen-mobile-page :is(.btn-secondary, .btn-secondary-xs) {
    min-height: 44px;
  }

  /* Phones: drop the secondary columns so the table never scrolls sideways. */
  .satellite-optional {
    display: none;
  }

  .satellite-table thead th,
  .satellite-table tbody th,
  .satellite-table tbody td {
    padding-right: 0.5rem;
  }

  .satellite-name {
    min-height: 2.75rem;
  }

  .accordion-header,
  .accordion-body {
    padding-left: 14px;
    padding-right: 14px;
  }

  .sentence-log li {
    grid-template-columns: auto auto;
  }

  .sentence-text {
    grid-column: 1 / -1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stream-dot-live {
    animation: none;
  }

  .accordion-chevron,
  .satellite-signal-bar > span {
    transition: none;
  }
}
</style>
