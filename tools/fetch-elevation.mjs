#!/usr/bin/env node
/**
 * fetch-elevation.mjs
 * Downloads terrain height tiles (Terrarium PNG, built from SRTM ~30 m data) for a bounding box and writes ONE compact
 * height grid to data/elevation/<name>.json that the game turns into real hills and slopes.
 *
 *   node tools/fetch-elevation.mjs                                   # the Legon area (same box as the OSM data, plus a margin)
 *   node tools/fetch-elevation.mjs --name madina --bbox 5.66,-0.18,5.69,-0.15
 *   node tools/fetch-elevation.mjs --step 20 --zoom 14 --smooth 1    # grid spacing in metres, tile zoom, blur passes
 *
 * The box is SOUTH,WEST,NORTH,EAST in degrees. The AI workspace cannot reach the tile server, so run this on your computer
 * or from the "Fetch elevation" GitHub Action.
 *
 * Output file (JSON):
 *   bbox [s,w,n,e], rows, cols, dLat, dLon (degrees per cell), step (m), unit "dm" (decimetres),
 *   data = base64 of little-endian Int16, row 0 = NORTH edge, col 0 = WEST edge, row-major.
 * Heights are metres above sea level; the game only uses differences, so the datum does not matter.
 *
 * Source: Mapzen/Tilezen terrain tiles on AWS (public dataset). Their data is SRTM (NASA/USGS) in this region.
 * Attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
 *
 * No dependencies: a small PNG decoder (8-bit, non-interlaced) is included below.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BBOX = [5.626, -0.209, 5.672, -0.166];     // the OSM Legon box (5.630,-0.205,5.668,-0.170) plus ~400 m margin
const TILE_URLS = [
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png',
];

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d };
const name = arg('name', 'legon').replace(/[^a-z0-9_-]/gi, '');
const bbox = arg('bbox') ? arg('bbox').split(',').map(Number) : DEFAULT_BBOX;
const STEP = Number(arg('step', 20)), ZOOM = Number(arg('zoom', 14)), SMOOTH = Number(arg('smooth', 1));
const templates = arg('tiles') ? [arg('tiles')] : TILE_URLS;                     // --tiles lets tests point at a local server
if (bbox.length !== 4 || bbox.some(Number.isNaN) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) { console.error('Bad --bbox. Use SOUTH,WEST,NORTH,EAST'); process.exit(1) }
if (!(STEP >= 2 && STEP <= 100) || !(ZOOM >= 8 && ZOOM <= 15)) { console.error('Bad --step (2..100) or --zoom (8..15)'); process.exit(1) }
const [S, W, N, E] = bbox;

// ---------- tiny PNG decoder: returns { w, h, ch, px } for 8-bit grey/RGB/RGBA/grey+alpha, non-interlaced ----------
function decodePng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 33 || sig.some((v, i) => buf[i] !== v)) throw new Error('not a PNG');
  let p = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0; const idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), tag = buf.toString('latin1', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (tag === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; type = body[9]; inter = body[12] }
    else if (tag === 'IDAT') idat.push(body);
    else if (tag === 'IEND') break;
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
  if (!ch || depth !== 8 || inter) throw new Error(`unsupported PNG (type ${type}, depth ${depth}, interlace ${inter})`);
  const raw = inflateSync(Buffer.concat(idat)), stride = w * ch, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i], a = i >= ch ? px[dst + i - ch] : 0, b = y ? px[dst - stride + i] : 0, c = i >= ch && y ? px[dst - stride + i - ch] : 0;
      let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) }
      else throw new Error('bad PNG filter ' + f);
      px[dst + i] = v & 255;
    }
  }
  return { w, h, ch, px };
}

// ---------- tiles ----------
const tiles = new Map();
async function getTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (tiles.has(key)) return tiles.get(key);
  let lastErr;
  for (let round = 0; round < 3; round++) for (const tpl of templates) {
    const url = tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const png = decodePng(Buffer.from(await r.arrayBuffer()));
      if (png.ch < 3) throw new Error('tile is not RGB');
      const m = new Float32Array(png.w * png.h);
      for (let i = 0; i < m.length; i++) { const o = i * png.ch; m[i] = png.px[o] * 256 + png.px[o + 1] + png.px[o + 2] / 256 - 32768 }
      const t = { w: png.w, h: png.h, m };
      tiles.set(key, t);
      console.log(`tile ${key} ok (${png.w}x${png.h}) from ${new URL(url).host}`);
      return t;
    } catch (e) { lastErr = e; console.warn(`tile ${key}: ${e.message} (${url})`) }
    await new Promise(r => setTimeout(r, 1500 * (round + 1)));
  }
  throw new Error(`could not fetch tile ${key}: ${lastErr?.message}`);
}

// Web-Mercator pixel position of a lat/lon at the tile zoom, in whole-world pixels (256 px tiles).
const WORLD = 256 * 2 ** ZOOM;
const px = lon => (lon + 180) / 360 * WORLD;
const py = lat => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD };

// Elevation (m) at a world pixel position, bilinear between pixel centres. Needs every tile it touches loaded already.
function sampleWorld(X, Y) {
  const fx = X - .5, fy = Y - .5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const at = (x, y) => { const t = tiles.get(`${ZOOM}/${Math.floor(x / 256)}/${Math.floor(y / 256)}`); return t.m[(y - Math.floor(y / 256) * 256) * t.w + (x - Math.floor(x / 256) * 256)] };
  return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
}

// ---------- grid ----------
const LAT0 = (S + N) / 2, KZ = 110574, KX = 111320 * Math.cos(LAT0 * Math.PI / 180);
const dLat = STEP / KZ, dLon = STEP / KX;
const rows = Math.floor((N - S) / dLat) + 1, cols = Math.floor((E - W) / dLon) + 1;
console.log(`grid ${cols} x ${rows} cells at ${STEP} m (${(cols * STEP / 1000).toFixed(1)} x ${(rows * STEP / 1000).toFixed(1)} km), tile zoom ${ZOOM}`);

// load every tile the box touches (plus a one-pixel border)
const tx0 = Math.floor((px(W) - 2) / 256), tx1 = Math.floor((px(E) + 2) / 256), ty0 = Math.floor((py(N) - 2) / 256), ty1 = Math.floor((py(S) + 2) / 256);
for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) await getTile(ZOOM, x, y);

let grid = new Float32Array(rows * cols);
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grid[r * cols + c] = sampleWorld(px(W + c * dLon), py(N - r * dLat));

// SRTM is a surface model (tree tops and roofs are in it) with a few metres of noise: blur it lightly so the ground is calm.
for (let pass = 0; pass < SMOOTH; pass++) {
  const out = new Float32Array(grid.length);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let s = 0, wt = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const rr = r + j, cc = c + i; if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      const k = (i ? 1 : 2) * (j ? 1 : 2); s += grid[rr * cols + cc] * k; wt += k;
    }
    out[r * cols + c] = s / wt;
  }
  grid = out;
}

let lo = Infinity, hi = -Infinity;
const i16 = new Int16Array(grid.length);
for (let i = 0; i < grid.length; i++) { const v = Math.max(-3000, Math.min(3000, grid[i])); lo = Math.min(lo, v); hi = Math.max(hi, v); i16[i] = Math.round(v * 10) }
if (!(hi > lo)) console.warn('warning: the grid is completely flat');

const outDir = resolve(ROOT, 'data/elevation'); mkdirSync(outDir, { recursive: true });
const file = resolve(outDir, name + '.json');
writeFileSync(file, JSON.stringify({
  name, bbox: [S, W, N, E], rows, cols, dLat, dLon, step: STEP, unit: 'dm', zoom: ZOOM, smooth: SMOOTH,
  min: +lo.toFixed(1), max: +hi.toFixed(1), fetched: new Date().toISOString(),
  source: 'Mapzen/Tilezen terrain tiles (Terrarium), SRTM (NASA/USGS)',
  attribution: 'Terrain: Mapzen/Tilezen, SRTM (NASA/USGS). See https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  data: Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString('base64'),
}));
console.log(`wrote ${file}: ${rows} x ${cols}, heights ${lo.toFixed(1)} .. ${hi.toFixed(1)} m (range ${(hi - lo).toFixed(1)} m)`);
console.log(`centre: https://www.openstreetmap.org/#map=14/${LAT0.toFixed(4)}/${((W + E) / 2).toFixed(4)}`);
