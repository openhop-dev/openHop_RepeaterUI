// GNSS geometry and classification helpers for the GPS page. Pure functions:
// no DOM, no three.js, so they are covered directly by tests/gnss.test.ts.
//
// World frame (shared with the globe shader): +Y is the north pole, +X is
// latitude 0 / longitude 0, and -Z is longitude 90 east. Earth's radius is 1.

import type { GPSSatellite, GPSSatellites, GPSTime } from '@/types/api';

export type Vec3 = [number, number, number];

export type ConstellationId =
  | 'gps'
  | 'glonass'
  | 'galileo'
  | 'beidou'
  | 'qzss'
  | 'navic'
  | 'sbas'
  | 'unknown';

interface ConstellationInfo {
  /** RINEX system letter, used for compact satellite labels such as G12. */
  letter: string;
  /** Proper name; not translated. */
  name: string;
  /** Nominal orbit radius from Earth's centre, in Earth radii (6371 km). */
  orbitRadius: number;
}

// Nominal semi-major axes: GPS 26 560 km, GLONASS 25 510 km, Galileo 29 600 km,
// BeiDou MEO 27 906 km, geostationary (SBAS, QZSS, NavIC) 42 164 km.
export const CONSTELLATIONS: Record<ConstellationId, ConstellationInfo> = {
  gps: { letter: 'G', name: 'GPS', orbitRadius: 4.169 },
  glonass: { letter: 'R', name: 'GLONASS', orbitRadius: 4.004 },
  galileo: { letter: 'E', name: 'Galileo', orbitRadius: 4.646 },
  beidou: { letter: 'C', name: 'BeiDou', orbitRadius: 4.38 },
  qzss: { letter: 'J', name: 'QZSS', orbitRadius: 6.618 },
  navic: { letter: 'I', name: 'NavIC', orbitRadius: 6.618 },
  sbas: { letter: 'S', name: 'SBAS', orbitRadius: 6.618 },
  unknown: { letter: '', name: '', orbitRadius: 4.169 },
};

export const CONSTELLATION_ORDER: ConstellationId[] = [
  'gps',
  'glonass',
  'galileo',
  'beidou',
  'qzss',
  'navic',
  'sbas',
  'unknown',
];

const DEG = Math.PI / 180;

/**
 * A finite number, or null. Unlike `Number(value)`, a missing reading (null,
 * undefined, an empty string, a boolean) is never turned into 0: on this page
 * 0 is a real latitude, azimuth and signal level.
 */
export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validLatLon(
  latitude: unknown,
  longitude: unknown,
): { latitude: number; longitude: number } | null {
  const lat = toFiniteNumber(latitude);
  const lon = toFiniteNumber(longitude);
  if (lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { latitude: lat, longitude: lon };
}

const TALKER_CONSTELLATIONS: Record<string, ConstellationId> = {
  GP: 'gps',
  GL: 'glonass',
  GA: 'galileo',
  GB: 'beidou',
  BD: 'beidou',
  GQ: 'qzss',
  QZ: 'qzss',
  GI: 'navic',
};

const isConstellationId = (value: string): value is ConstellationId =>
  Object.prototype.hasOwnProperty.call(CONSTELLATIONS, value);

/**
 * Which system a satellite belongs to. A constellation or talker reported by
 * the backend wins; otherwise the NMEA satellite-number ranges decide.
 */
export function constellationOf(prn: unknown, hint?: unknown): ConstellationId {
  if (typeof hint === 'string' && hint.trim() !== '') {
    const text = hint.trim();
    const lower = text.toLowerCase();
    if (isConstellationId(lower) && lower !== 'unknown') return lower;
    const fromTalker = TALKER_CONSTELLATIONS[text.toUpperCase()];
    if (fromTalker) return fromTalker;
  }
  const id = toFiniteNumber(prn);
  if (id === null || !Number.isInteger(id)) return 'unknown';
  if (id >= 1 && id <= 32) return 'gps';
  if (id >= 33 && id <= 64) return 'sbas';
  if (id >= 65 && id <= 96) return 'glonass';
  if (id >= 120 && id <= 158) return 'sbas';
  if (id >= 193 && id <= 200) return 'qzss';
  if (id >= 201 && id <= 237) return 'beidou';
  if (id >= 301 && id <= 336) return 'galileo';
  if (id >= 401 && id <= 437) return 'beidou';
  return 'unknown';
}

/** Compact label in the RINEX style: G05, R07, E11, C23, J02, S133. */
export function satelliteLabel(prn: unknown, constellation: ConstellationId): string {
  const text = prn === null || prn === undefined ? '' : String(prn).trim();
  const id = toFiniteNumber(prn);
  const { letter } = CONSTELLATIONS[constellation];
  if (id === null || !Number.isInteger(id) || letter === '') return text || '?';
  let slot = id;
  if (constellation === 'glonass' && id >= 65) slot = id - 64;
  else if (constellation === 'sbas' && id >= 33 && id <= 64) slot = id + 87;
  else if (constellation === 'qzss' && id >= 193) slot = id - 192;
  else if (constellation === 'beidou' && id >= 401) slot = id - 400;
  else if (constellation === 'beidou' && id >= 201) slot = id - 200;
  else if (constellation === 'galileo' && id >= 301) slot = id - 300;
  return `${letter}${String(slot).padStart(2, '0')}`;
}

export interface SatelliteView {
  /** Stable identity across snapshots: constellation plus satellite number. */
  key: string;
  /** The number exactly as the receiver reported it. */
  prn: string;
  label: string;
  constellation: ConstellationId;
  azimuth: number | null;
  elevation: number | null;
  /** Signal level as reported; null when the satellite is not being tracked. */
  snr: number | null;
  /** null when the receiver did not say which satellites are in the fix. */
  used: boolean | null;
  /** True when both angles are present, so the satellite can be drawn. */
  plottable: boolean;
  raw: GPSSatellite;
}

const prnIdentity = (prn: unknown): string => {
  const id = toFiniteNumber(prn);
  return id !== null ? String(id) : String(prn ?? '?').trim();
};

/** Per-satellite rows for every view on the page, sorted by system then number. */
export function normalizeSatellites(satellites: GPSSatellites | null | undefined): SatelliteView[] {
  const inView = Array.isArray(satellites?.in_view) ? satellites.in_view : [];
  const usedIds = new Set((satellites?.used_prns ?? []).map(prnIdentity));
  const usedCount = toFiniteNumber(satellites?.used_count);
  // Without a list of used satellites, membership is only known when the
  // receiver reports that nothing is in use.
  const membershipKnown = usedIds.size > 0 || usedCount === null || usedCount === 0;

  const byKey = new Map<string, SatelliteView>();
  for (const satellite of inView) {
    if (!satellite || typeof satellite !== 'object') continue;
    if (satellite.prn === null || satellite.prn === undefined || satellite.prn === '') continue;
    const constellation = constellationOf(
      satellite.prn,
      satellite.constellation ?? satellite.system ?? satellite.talker,
    );
    const identity = prnIdentity(satellite.prn);
    const azimuth = toFiniteNumber(satellite.azimuth_degrees);
    const elevation = toFiniteNumber(satellite.elevation_degrees);
    const azimuthValid = azimuth !== null && azimuth >= 0 && azimuth <= 360;
    const elevationValid = elevation !== null && elevation >= -5 && elevation <= 90;
    let used: boolean | null;
    if (typeof satellite.used === 'boolean') used = satellite.used;
    else if (membershipKnown) used = usedIds.has(identity);
    else used = null;
    const key = `${constellation}:${identity}`;
    byKey.set(key, {
      key,
      prn: String(satellite.prn).trim(),
      label: satelliteLabel(satellite.prn, constellation),
      constellation,
      azimuth: azimuthValid ? azimuth % 360 : null,
      elevation: elevationValid ? Math.max(0, elevation) : null,
      snr: toFiniteNumber(satellite.snr_db),
      used,
      plottable: azimuthValid && elevationValid,
      raw: satellite,
    });
  }

  return [...byKey.values()].sort(compareSatellites);
}

/** Display order: by system, then by satellite number. */
export function compareSatellites(a: SatelliteView, b: SatelliteView): number {
  const system =
    CONSTELLATION_ORDER.indexOf(a.constellation) - CONSTELLATION_ORDER.indexOf(b.constellation);
  if (system !== 0) return system;
  return a.prn.localeCompare(b.prn, undefined, { numeric: true });
}

// ── Geometry ─────────────────────────────────────────────────────────────────

export function latLonToVector(latitude: number, longitude: number): Vec3 {
  const lat = latitude * DEG;
  const lon = longitude * DEG;
  return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
}

export function vectorToLatLon(vector: Vec3): { latitude: number; longitude: number } {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  return {
    latitude: Math.asin(Math.max(-1, Math.min(1, vector[1] / length))) / DEG,
    longitude: Math.atan2(-vector[2], vector[0]) / DEG,
  };
}

/** Local east, north and up unit vectors at a point on the globe. */
export function enuBasis(latitude: number, longitude: number): { east: Vec3; north: Vec3; up: Vec3 } {
  const lat = latitude * DEG;
  const lon = longitude * DEG;
  return {
    east: [-Math.sin(lon), 0, -Math.cos(lon)],
    north: [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)],
    up: latLonToVector(latitude, longitude),
  };
}

/** Unit vector from the receiver toward a satellite at the given azimuth and elevation. */
export function lineOfSight(
  latitude: number,
  longitude: number,
  azimuth: number,
  elevation: number,
): Vec3 {
  const { east, north, up } = enuBasis(latitude, longitude);
  const az = azimuth * DEG;
  const el = elevation * DEG;
  const e = Math.sin(az) * Math.cos(el);
  const n = Math.cos(az) * Math.cos(el);
  const u = Math.sin(el);
  return [
    east[0] * e + north[0] * n + up[0] * u,
    east[1] * e + north[1] * n + up[1] * u,
    east[2] * e + north[2] * n + up[2] * u,
  ];
}

/**
 * Distance from a receiver on the surface to a sphere of `orbitRadius` along a
 * sightline at `elevation`. Solves |u + rho*d|^2 = r^2 with u.d = sin(el).
 */
export function slantRange(elevation: number, orbitRadius: number): number {
  const sinEl = Math.sin(elevation * DEG);
  return -sinEl + Math.sqrt(sinEl * sinEl + orbitRadius * orbitRadius - 1);
}

/**
 * Where a satellite sits in the world frame. GSV gives direction only, so the
 * range is modelled: the sightline is extended until it meets the nominal
 * orbit of the satellite's constellation. `rangeScale` below 1 pulls every
 * satellite toward the receiver along its true sightline (the compact view).
 */
export function satellitePosition(
  latitude: number,
  longitude: number,
  azimuth: number,
  elevation: number,
  orbitRadius: number,
  rangeScale = 1,
): Vec3 {
  const origin = latLonToVector(latitude, longitude);
  const direction = lineOfSight(latitude, longitude, azimuth, elevation);
  const range = slantRange(elevation, orbitRadius) * rangeScale;
  return [
    origin[0] + direction[0] * range,
    origin[1] + direction[1] * range,
    origin[2] + direction[2] * range,
  ];
}

/** Sky-plot position: zenith at the centre, horizon on the rim, north up, east right. */
export function skyPlotPoint(azimuth: number, elevation: number, radius: number): { x: number; y: number } {
  const r = (1 - Math.max(0, Math.min(90, elevation)) / 90) * radius;
  const az = azimuth * DEG;
  return { x: Math.sin(az) * r, y: -Math.cos(az) * r };
}

/**
 * The point on Earth directly beneath the sun. Low-precision solar position
 * (Astronomical Almanac), good to about 0.01 degrees for decades around 2000.
 */
export function subsolarPoint(date: Date): { latitude: number; longitude: number } {
  const days = date.getTime() / 86_400_000 - 10_957.5; // days since J2000.0
  const meanLongitude = (280.46 + 0.9856474 * days) * DEG;
  const meanAnomaly = (357.528 + 0.9856003 * days) * DEG;
  const eclipticLongitude =
    meanLongitude + (1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * DEG;
  const obliquity = (23.439 - 0.0000004 * days) * DEG;
  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
  const siderealDegrees = (18.697374558 + 24.06570982441908 * days) * 15;
  let longitude = (rightAscension / DEG - siderealDegrees) % 360;
  if (longitude > 180) longitude -= 360;
  if (longitude < -180) longitude += 360;
  return { latitude: declination / DEG, longitude };
}

export function sunDirection(date: Date): Vec3 {
  const point = subsolarPoint(date);
  return latLonToVector(point.latitude, point.longitude);
}

/** Maidenhead grid locator, e.g. FN42hi for Boston. */
export function maidenhead(latitude: number, longitude: number): string {
  const lon = Math.min(359.999999, Math.max(0, longitude + 180));
  const lat = Math.min(179.999999, Math.max(0, latitude + 90));
  const A = 'A'.charCodeAt(0);
  const a = 'a'.charCodeAt(0);
  return (
    String.fromCharCode(A + Math.floor(lon / 20)) +
    String.fromCharCode(A + Math.floor(lat / 10)) +
    String(Math.floor((lon % 20) / 2)) +
    String(Math.floor(lat % 10)) +
    String.fromCharCode(a + Math.floor((lon % 2) * 12)) +
    String.fromCharCode(a + Math.floor((lat % 1) * 24))
  );
}

// ── Ratings ──────────────────────────────────────────────────────────────────

export type DopRating = 'ideal' | 'excellent' | 'good' | 'moderate' | 'fair' | 'poor';

/** The conventional reading of a dilution-of-precision value. */
export function dopRating(value: unknown): DopRating | null {
  const dop = toFiniteNumber(value);
  if (dop === null || dop <= 0) return null;
  if (dop < 1) return 'ideal';
  if (dop < 2) return 'excellent';
  if (dop < 5) return 'good';
  if (dop < 10) return 'moderate';
  if (dop < 20) return 'fair';
  return 'poor';
}

export type SignalQuality = 'none' | 'weak' | 'fair' | 'good' | 'strong';

/** Bands for a GSV signal level (C/N0). */
export function signalQuality(snr: number | null): SignalQuality {
  if (snr === null) return 'none';
  if (snr < 20) return 'weak';
  if (snr < 30) return 'fair';
  if (snr < 40) return 'good';
  return 'strong';
}

/** 0..1 position of a signal level on the display scale (0 to 55 dB). */
export const SIGNAL_SCALE_MAX = 55;
export function signalFraction(snr: number | null): number {
  if (snr === null) return 0;
  return Math.max(0, Math.min(1, snr / SIGNAL_SCALE_MAX));
}

/**
 * The receiver's UTC clock as a Date. Prefers the combined timestamp; falls
 * back to the separate date and time fields. Null when the receiver has not
 * reported a full date and time.
 */
export function receiverUtc(time: GPSTime | null | undefined): Date | null {
  const candidates = [
    time?.datetime_utc,
    time?.date && time?.utc_time ? `${time.date}T${time.utc_time}` : null,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.trim() === '') continue;
    let text = candidate.trim();
    // A timestamp without an offset is UTC by definition here.
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(text)) text += 'Z';
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}
