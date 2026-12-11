#!/usr/bin/env node
// Builds src/assets/gps/land-sdf.png: a signed distance field of the world's
// coastlines in an equirectangular projection, used by the GPS globe shader.
//
// Source data: Natural Earth land polygons (public domain), as packaged by the
// world-atlas npm package (ISC). The source file is not a project dependency;
// fetch it once and pass its path:
//
//   npm pack world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz
//   node scripts/build-land-sdf.mjs package/land-50m.json
//
// Encoding: 8-bit greyscale, 128 = coastline, brighter = inland, darker = sea.
// One grey level is SPREAD_DEGREES / 127 degrees of arc at the equator.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const OUT_WIDTH = 1024;
const OUT_HEIGHT = 512;
const SUPERSAMPLE = 4;
const SPREAD_DEGREES = 6;

const sourcePath = process.argv[2];
if (!sourcePath) {
  console.error('usage: node scripts/build-land-sdf.mjs <path to world-atlas land-50m.json>');
  process.exit(1);
}
const outPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/assets/gps/land-sdf.png',
);

// ── TopoJSON → rings of [lon, lat] ───────────────────────────────────────────
const topology = JSON.parse(readFileSync(sourcePath, 'utf8'));
const { scale, translate } = topology.transform;
const arcs = topology.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});
const ringFromArcs = (indexes) => {
  const ring = [];
  for (const index of indexes) {
    const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
    // Consecutive arcs share their joining point.
    for (let i = ring.length ? 1 : 0; i < arc.length; i += 1) ring.push(arc[i]);
  }
  return ring;
};
const rings = [];
const collect = (geometry) => {
  if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(collect);
  else if (geometry.type === 'Polygon') geometry.arcs.forEach((r) => rings.push(ringFromArcs(r)));
  else if (geometry.type === 'MultiPolygon') {
    geometry.arcs.forEach((polygon) => polygon.forEach((r) => rings.push(ringFromArcs(r))));
  }
};
collect(topology.objects.land);

// ── Even-odd scanline fill at supersampled resolution ────────────────────────
const W = OUT_WIDTH * SUPERSAMPLE;
const H = OUT_HEIGHT * SUPERSAMPLE;
const land = new Uint8Array(W * H);
const edgesByRow = Array.from({ length: H }, () => []);
// Rings are unwrapped so an edge never jumps across the antimeridian, then
// drawn three times (shifted by -360, 0 and +360 degrees) and clipped to the
// image. A ring that circles a pole (Antarctica) is closed through that pole.
const unwrap = (ring) => {
  const points = [];
  let previous = null;
  for (const [lon, lat] of ring) {
    let x = lon;
    if (previous !== null) {
      while (x - previous > 180) x -= 360;
      while (x - previous < -180) x += 360;
    }
    points.push([x, lat]);
    previous = x;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.abs(last[0] - first[0]) > 180) {
    const meanLat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const pole = meanLat < 0 ? -90 : 90;
    points.push([last[0], pole], [first[0], pole]);
  }
  return points;
};
for (const ring of rings) {
  const points = unwrap(ring);
  for (const shift of [-360, 0, 360]) {
    for (let i = 0; i < points.length; i += 1) {
      const [lonA, latA] = points[i];
      const [lonB, latB] = points[(i + 1) % points.length];
      const xa = ((lonA + shift + 180) / 360) * W;
      const xb = ((lonB + shift + 180) / 360) * W;
      const ya = ((90 - latA) / 180) * H;
      const yb = ((90 - latB) / 180) * H;
      if (ya === yb) continue;
      const top = Math.min(ya, yb);
      const bottom = Math.max(ya, yb);
      const firstRow = Math.max(0, Math.ceil(top - 0.5));
      const lastRow = Math.min(H - 1, Math.ceil(bottom - 0.5) - 1);
      for (let row = firstRow; row <= lastRow; row += 1) {
        const t = (row + 0.5 - ya) / (yb - ya);
        edgesByRow[row].push(xa + t * (xb - xa));
      }
    }
  }
}
for (let row = 0; row < H; row += 1) {
  const crossings = edgesByRow[row].sort((a, b) => a - b);
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const from = Math.max(0, Math.ceil(crossings[i] - 0.5));
    const to = Math.min(W - 1, Math.ceil(crossings[i + 1] - 0.5) - 1);
    for (let x = from; x <= to; x += 1) land[row * W + x] = 1;
  }
}

// ── Exact Euclidean distance transform (Felzenszwalb & Huttenlocher) ─────────
// The image is padded horizontally with wrapped copies so distances are
// continuous across the antimeridian.
const spreadPx = (SPREAD_DEGREES / 360) * W;
const PAD = Math.ceil(spreadPx) + 2;
const PW = W + PAD * 2;
const INF = 1e20;

const edt1d = (f, n, d, v, z) => {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q += 1) {
    let s;
    do {
      const p = v[k];
      s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
      k -= 1;
    } while (s <= z[k + 1]);
    k += 2;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
};

const distanceTo = (target) => {
  const grid = new Float64Array(PW * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < PW; x += 1) {
      const sx = (((x - PAD) % W) + W) % W;
      grid[y * PW + x] = land[y * W + sx] === target ? 0 : INF;
    }
  }
  const size = Math.max(PW, H);
  const f = new Float64Array(size);
  const d = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < PW; x += 1) {
    for (let y = 0; y < H; y += 1) f[y] = grid[y * PW + x];
    edt1d(f, H, d, v, z);
    for (let y = 0; y < H; y += 1) grid[y * PW + x] = d[y];
  }
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < PW; x += 1) f[x] = grid[y * PW + x];
    edt1d(f, PW, d, v, z);
    for (let x = 0; x < PW; x += 1) grid[y * PW + x] = Math.sqrt(d[x]);
  }
  return grid;
};

const toLand = distanceTo(1);
const toSea = distanceTo(0);

// ── Downsample to the output size and encode ─────────────────────────────────
const pixels = Buffer.alloc(OUT_WIDTH * OUT_HEIGHT);
for (let oy = 0; oy < OUT_HEIGHT; oy += 1) {
  for (let ox = 0; ox < OUT_WIDTH; ox += 1) {
    let sum = 0;
    for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
      for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
        const index = (oy * SUPERSAMPLE + sy) * PW + ox * SUPERSAMPLE + sx + PAD;
        // Positive inland, negative at sea; half a pixel centres the zero on the edge.
        const signed = toSea[index] > 0 ? toSea[index] - 0.5 : 0.5 - toLand[index];
        sum += Math.max(-1, Math.min(1, signed / spreadPx));
      }
    }
    const value = sum / (SUPERSAMPLE * SUPERSAMPLE);
    pixels[oy * OUT_WIDTH + ox] = Math.round(128 + value * 127);
  }
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(OUT_WIDTH, 0);
header.writeUInt32BE(OUT_HEIGHT, 4);
header[8] = 8; // bit depth
header[9] = 0; // greyscale
const raw = Buffer.alloc((OUT_WIDTH + 1) * OUT_HEIGHT);
for (let y = 0; y < OUT_HEIGHT; y += 1) {
  // Filter type 1 (Sub) compresses the smooth gradients of a distance field well.
  raw[y * (OUT_WIDTH + 1)] = 1;
  for (let x = 0; x < OUT_WIDTH; x += 1) {
    const left = x === 0 ? 0 : pixels[y * OUT_WIDTH + x - 1];
    raw[y * (OUT_WIDTH + 1) + 1 + x] = (pixels[y * OUT_WIDTH + x] - left) & 0xff;
  }
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
const landShare = land.reduce((a, b) => a + b, 0) / land.length;
console.log(
  `${outPath}: ${OUT_WIDTH}x${OUT_HEIGHT}, ${png.length} bytes, ` +
    `${rings.length} rings, ${(landShare * 100).toFixed(1)}% of pixels are land`,
);
