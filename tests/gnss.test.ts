import { describe, expect, it } from 'vitest';
import {
  CONSTELLATIONS,
  constellationOf,
  dopRating,
  enuBasis,
  latLonToVector,
  lineOfSight,
  maidenhead,
  normalizeSatellites,
  receiverUtc,
  satelliteLabel,
  satellitePosition,
  signalFraction,
  skyPlotPoint,
  slantRange,
  subsolarPoint,
  toFiniteNumber,
  validLatLon,
  vectorToLatLon,
  type Vec3,
} from '@/utils/gnss';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vec3) => Math.sqrt(dot(a, a));

describe('GNSS values from the receiver', () => {
  it('treats missing readings as missing, never as zero', () => {
    expect(toFiniteNumber(null)).toBeNull();
    expect(toFiniteNumber(undefined)).toBeNull();
    expect(toFiniteNumber('')).toBeNull();
    expect(toFiniteNumber(false)).toBeNull();
    expect(toFiniteNumber('abc')).toBeNull();
    expect(toFiniteNumber(Number.NaN)).toBeNull();
    expect(toFiniteNumber(0)).toBe(0);
    expect(toFiniteNumber('12.5')).toBe(12.5);
  });

  it('accepts a position only when both coordinates are real and in range', () => {
    expect(validLatLon(null, null)).toBeNull();
    expect(validLatLon(42.36, null)).toBeNull();
    expect(validLatLon(91, 10)).toBeNull();
    expect(validLatLon(10, 181)).toBeNull();
    expect(validLatLon('42.36', '-71.06')).toEqual({ latitude: 42.36, longitude: -71.06 });
  });

  it('names the navigation system from the receiver tag, else from the NMEA number range', () => {
    expect(constellationOf(5)).toBe('gps');
    expect(constellationOf('70')).toBe('glonass');
    expect(constellationOf(133)).toBe('sbas');
    expect(constellationOf(194)).toBe('qzss');
    expect(constellationOf(305)).toBe('galileo');
    expect(constellationOf(210)).toBe('beidou');
    expect(constellationOf(999)).toBe('unknown');
    // The same number means different satellites in different systems.
    expect(constellationOf(2, 'galileo')).toBe('galileo');
    expect(constellationOf(2, 'GA')).toBe('galileo');
    expect(constellationOf(2, 'GL')).toBe('glonass');
  });

  it('labels satellites with their system letter and in-system number', () => {
    expect(satelliteLabel(5, 'gps')).toBe('G05');
    expect(satelliteLabel(70, 'glonass')).toBe('R06');
    expect(satelliteLabel(305, 'galileo')).toBe('E05');
    expect(satelliteLabel(2, 'galileo')).toBe('E02');
    expect(satelliteLabel(133, 'sbas')).toBe('S133');
  });
});

describe('normalizeSatellites', () => {
  it('keeps unknown angles and signal as null and does not plot them', () => {
    const [satellite] = normalizeSatellites({
      in_view: [{ prn: '07', elevation_degrees: null, azimuth_degrees: null, snr_db: null }],
      used_prns: [],
      used_count: 0,
    });
    expect(satellite.elevation).toBeNull();
    expect(satellite.azimuth).toBeNull();
    expect(satellite.snr).toBeNull();
    expect(satellite.plottable).toBe(false);
  });

  it('keeps same-numbered satellites of different systems apart', () => {
    const list = normalizeSatellites({
      in_view: [
        { prn: '02', elevation_degrees: 40, azimuth_degrees: 10, snr_db: 40, constellation: 'gps', used: true },
        { prn: '02', elevation_degrees: 20, azimuth_degrees: 200, snr_db: 25, constellation: 'galileo', used: false },
      ],
      used_prns: ['02'],
      used_count: 1,
    });
    expect(list.map((satellite) => [satellite.label, satellite.used])).toEqual([
      ['G02', true],
      ['E02', false],
    ]);
    expect(new Set(list.map((satellite) => satellite.key)).size).toBe(2);
  });

  it('falls back to the used list when satellites carry no flag of their own', () => {
    const list = normalizeSatellites({
      in_view: [
        { prn: '05', elevation_degrees: 40, azimuth_degrees: 10, snr_db: 40 },
        { prn: 9, elevation_degrees: 20, azimuth_degrees: 200, snr_db: 25 },
      ],
      used_prns: ['5'],
      used_count: 1,
    });
    expect(list.map((satellite) => satellite.used)).toEqual([true, false]);
  });

  it('reports fix membership as unknown when only a count is available', () => {
    const [satellite] = normalizeSatellites({
      in_view: [{ prn: '05', elevation_degrees: 40, azimuth_degrees: 10, snr_db: 40 }],
      used_prns: [],
      used_count: 6,
    });
    expect(satellite.used).toBeNull();
  });

  it('drops entries without a satellite number and repeated reports of one satellite', () => {
    const list = normalizeSatellites({
      in_view: [
        { prn: null, elevation_degrees: 1, azimuth_degrees: 1, snr_db: 1 },
        { prn: '', elevation_degrees: 1, azimuth_degrees: 1, snr_db: 1 },
        { prn: '11', elevation_degrees: 30, azimuth_degrees: 90, snr_db: 30 },
        { prn: 11, elevation_degrees: 31, azimuth_degrees: 91, snr_db: 33 },
      ],
    });
    expect(list).toHaveLength(1);
    expect(list[0].snr).toBe(33);
  });

  it('survives a payload with no satellite list', () => {
    expect(normalizeSatellites(null)).toEqual([]);
    expect(normalizeSatellites({ used_count: 9, in_view_count: 14 })).toEqual([]);
  });
});

describe('sky geometry', () => {
  it('builds a right-handed east-north-up frame on the unit sphere', () => {
    for (const [latitude, longitude] of [[42.36, -71.06], [-33.87, 151.21], [0, 0], [78, 15]]) {
      const { east, north, up } = enuBasis(latitude, longitude);
      const position = latLonToVector(latitude, longitude);
      expect(length(east)).toBeCloseTo(1, 9);
      expect(length(north)).toBeCloseTo(1, 9);
      expect(dot(up, position)).toBeCloseTo(1, 9);
      expect(dot(east, north)).toBeCloseTo(0, 9);
      expect(dot(east, up)).toBeCloseTo(0, 9);
      expect(north[1]).toBeGreaterThanOrEqual(0);
      const back = vectorToLatLon(position);
      expect(back.latitude).toBeCloseTo(latitude, 6);
      expect(back.longitude).toBeCloseTo(longitude, 6);
    }
  });

  it('points a satellite at the zenith straight up and one on the horizon along the ground', () => {
    const { north, east, up } = enuBasis(42.36, -71.06);
    expect(dot(lineOfSight(42.36, -71.06, 123, 90), up)).toBeCloseTo(1, 9);
    expect(dot(lineOfSight(42.36, -71.06, 0, 0), north)).toBeCloseTo(1, 9);
    expect(dot(lineOfSight(42.36, -71.06, 90, 0), east)).toBeCloseTo(1, 9);
  });

  it('places satellites on their orbit shell', () => {
    const radius = CONSTELLATIONS.gps.orbitRadius;
    expect(slantRange(90, radius)).toBeCloseTo(radius - 1, 9);
    expect(slantRange(0, radius)).toBeCloseTo(Math.sqrt(radius * radius - 1), 9);
    for (const [azimuth, elevation] of [[0, 5], [140, 37], [301, 88]]) {
      expect(length(satellitePosition(42.36, -71.06, azimuth, elevation, radius))).toBeCloseTo(radius, 6);
    }
  });

  it('draws the sky plot with north up, east right and the zenith in the centre', () => {
    expect(skyPlotPoint(0, 90, 100)).toEqual({ x: 0, y: -0 });
    const north = skyPlotPoint(0, 0, 100);
    expect(north.x).toBeCloseTo(0, 9);
    expect(north.y).toBeCloseTo(-100, 9);
    const east = skyPlotPoint(90, 45, 100);
    expect(east.x).toBeCloseTo(50, 9);
    expect(east.y).toBeCloseTo(0, 9);
  });

  it('puts the sun over the right part of the Earth', () => {
    // June solstice 2026: over the Tropic of Cancer.
    const solstice = subsolarPoint(new Date('2026-06-21T08:25:00Z'));
    expect(solstice.latitude).toBeCloseTo(23.44, 1);
    // March equinox 2026: over the equator.
    expect(Math.abs(subsolarPoint(new Date('2026-03-20T14:46:00Z')).latitude)).toBeLessThan(0.1);
    // At 12:00 UTC the sun is near Greenwich, within the equation of time (about 4 degrees).
    expect(Math.abs(subsolarPoint(new Date('2026-04-15T12:00:00Z')).longitude)).toBeLessThan(1);
    expect(Math.abs(subsolarPoint(new Date('2026-11-03T12:00:00Z')).longitude)).toBeLessThan(4.5);
    // Six hours later it is over 90 degrees west.
    expect(subsolarPoint(new Date('2026-04-15T18:00:00Z')).longitude).toBeCloseTo(-90, 0);
  });
});

describe('readouts', () => {
  it('computes the Maidenhead grid locator', () => {
    expect(maidenhead(42.3601, -71.0589)).toBe('FN42li');
    expect(maidenhead(48.1466, 11.6083)).toBe('JN58td');
    expect(maidenhead(-33.8688, 151.2093)).toBe('QF56od');
    expect(maidenhead(90, 180)).toMatch(/^RR99/);
  });

  it('rates dilution of precision and ignores placeholders', () => {
    expect(dopRating(0.8)).toBe('ideal');
    expect(dopRating(1.4)).toBe('excellent');
    expect(dopRating(3)).toBe('good');
    expect(dopRating(7)).toBe('moderate');
    expect(dopRating(15)).toBe('fair');
    expect(dopRating(99.99)).toBe('poor');
    expect(dopRating(null)).toBeNull();
    expect(dopRating(0)).toBeNull();
  });

  it('scales signal bars and keeps a missing signal empty', () => {
    expect(signalFraction(null)).toBe(0);
    expect(signalFraction(-3)).toBe(0);
    expect(signalFraction(27.5)).toBeCloseTo(0.5, 9);
    expect(signalFraction(80)).toBe(1);
  });

  it('reads receiver time as UTC in each form the backend sends', () => {
    const expected = Date.UTC(2026, 11, 10, 15, 45, 12);
    expect(receiverUtc({ datetime_utc: '2026-12-10T15:45:12+00:00' })?.getTime()).toBe(expected);
    expect(receiverUtc({ date: '2026-12-10', utc_time: '15:45:12.000000Z' })?.getTime()).toBe(expected);
    expect(receiverUtc({ datetime_utc: '2026-12-10T15:45:12' })?.getTime()).toBe(expected);
    expect(receiverUtc({ utc_time: '15:45:12Z' })).toBeNull();
    expect(receiverUtc(null)).toBeNull();
  });
});
