/**
 * interior.js
 * An enterable ground floor for one OpenStreetMap building (the Balme Library). The shell is built here instead of the generic walls:
 * every wall bay has a real opening with reveals, a glass pane, a frame, a sill and a sunshade; doors are real gaps. Inside, the footprint is
 * split into corridors round each courtyard, rooms (partition and cross walls with doorways), and furnished by room size: library stacks with
 * books, reading tables with school chairs, offices. Lights are emissive ceiling panels, ceiling fans turn, and three real point lights follow the player.
 * Furniture is CC0 (Poly Haven school chairs and desks, ambientCG marble / ceiling / wood); everything is a stand-in until the real interior photos arrive.
 * Building is axis-aligned in this case, but nothing here assumes it except the furniture grid (which works on any outline, just less tidily).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rng } from '../core/engine.js';

const base = () => import.meta.env.BASE_URL + 'props/';
const WHITE = [1, 1, 1];

/** a Poly Haven model, baked into one geometry standing on y = 0, centred, scaled to `h` metres tall; null if it cannot be loaded */
async function loadModel(name, h) {
  try {
    const gltf = await new GLTFLoader().loadAsync(`${base()}${name}/${name}_1k.gltf`), geos = []; let mat = null; gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => {
      if (!o.isMesh) return; const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      geos.push(g.index ? g.toNonIndexed() : g); mat = mat || o.material;
    });
    const geo = mergeGeometries(geos, false); geo.computeBoundingBox(); const bb = geo.boundingBox, s = h / (bb.max.y - bb.min.y);
    geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); geo.scale(s, s, s); return { geo, mat };
  } catch (e) { console.warn('prop failed to load:', name, e); return null }
}

export async function buildInterior(c) {
  const { M, std, pm, toCol, bucket, tri, fillPoly, addColl, cellOf, inside, inset, boxF, group, P, outer, holes, H, wc, textTex, kFloor, kCeil, kWood, kPlaster, ent } = c;
  const t0 = performance.now(), Hg = H / 2, T = .3, CR = toCol('#efe8d8'), TRIM = toCol('#d9d3c4'), FRAME = toCol('#3b4650'), DOOR = toCol('#5a3a24'), env = .5;

  // ---------- materials ----------
  M.iwall = std(pm(kPlaster, { map: M.plain.map, vertexColors: true, roughness: 1, side: THREE.DoubleSide }, .5)); M.iwall.color.setRGB(1.85, 1.76, 1.55); M.iwall.envMapIntensity = env;
  M.floor = std(pm(kFloor, { color: 0xe6d6bc, roughness: .3 }, .25)); M.floor.envMapIntensity = env; M.floor.side = THREE.DoubleSide;
  M.ceil = std(pm(kCeil, { color: 0xf0ede6, roughness: .9 }, .4)); M.ceil.color.setRGB(1.2, 1.4, 1.55); M.ceil.envMapIntensity = env; M.ceil.side = THREE.DoubleSide;
  M.glass = new THREE.MeshStandardMaterial({ color: 0xa8c0c8, roughness: .04, metalness: .15, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.4 });

  // ---------- walls ----------
  const segs = [], doors = [], wcell = (x, z) => cellOf(x, z);
  const quad3 = (bk, A, B, C, D, n, col, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) => { tri(bk, A, B, C, n, uv[0], uv[1], uv[2], col); tri(bk, A, C, D, n, uv[0], uv[2], uv[3], col) };
  /** one rectangle of wall in the plane of edge a->d (u along, v up), off = metres out from the outer face */
  const Q = (bk, a, d, nr, u0, u1, v0, v1, off, sgn, col, s = 2.5) => {
    if (u1 - u0 < .002 || v1 - v0 < .002) return; const p = (u, v) => [a[0] + d[0] * u + nr[0] * off, v, a[1] + d[1] * u + nr[1] * off];
    quad3(bk, p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1), [nr[0] * sgn, 0, nr[1] * sgn], col, [[u0 / s, v0 / s], [u1 / s, v0 / s], [u1 / s, v1 / s], [u0 / s, v1 / s]]);
  };
  const collSpans = (a, d, h, ds) => {                                                 // wall collider: solid spans, and lintels over the doorways
    const len = ds.len, cell = wcell((a[0] + d[0] * len / 2), (a[1] + d[1] * len / 2)), pt = (u, y) => [a[0] + d[0] * u, y, a[1] + d[1] * u]; let u = 0;
    for (const [u0, u1] of ds.doors.slice().sort((p, q) => p[0] - q[0])) { if (u0 > u + .01) addColl(cell, pt(u, 0), pt(u0, 0), pt(u0, h), pt(u, h)); addColl(cell, pt(u0, 2.5), pt(u1, 2.5), pt(u1, h), pt(u0, h)); u = u1 }
    if (len > u + .01) addColl(cell, pt(u, 0), pt(len, 0), pt(len, h), pt(u, h));
  };
  const shell = (ring, isHole) => {
    const n = ring.length; let longest = -1, ll = 0;
    if (isHole) for (let i = 0; i < n; i++) { const l = Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]); if (l > ll) { ll = l; longest = i } }
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < .2) continue;
      const d = [dx / len, dz / len], nr = isHole ? [-dz / len, dx / len] : [dz / len, -dx / len], bk = bucket(wcell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 'plain'), bi = bucket(wcell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 'iwall');
      const nb = Math.max(1, Math.round(len / 3.4)), w = len / nb, doorBays = new Set(), pr = bucket(wcell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 'prop'), yaw = Math.atan2(-d[1], d[0]);
      if (isHole) { if (i === longest && len >= 8) doorBays.add(Math.floor(nb / 2)) } else if (len >= 12) { const k = len < 20 ? 1 : len < 40 ? 2 : 3; for (let j = 0; j < k; j++) doorBays.add(Math.min(nb - 1, Math.max(0, Math.round((j + .5) * nb / k - .5)))) }
      const ds = { len, doors: [] };
      for (let k = 0; k < nb; k++) {
        const s = k * w, cu = s + w / 2, isDoor = doorBays.has(k), ww = Math.min(1.6, w * .5), small = w < 1.7;
        for (let f = 0; f < 2; f++) {
          const y0 = f * Hg, y1 = y0 + Hg; let o = null;
          if (f === 0 && isDoor) o = { u0: cu - 1.05, u1: cu + 1.05, v0: 0, v1: 2.5, door: true }; else if (!small) o = { u0: cu - ww / 2, u1: cu + ww / 2, v0: y0 + .95, v1: y0 + 2.4 };
          const inner = f === 0;
          if (!o) { Q(bk, a, d, nr, s, s + w, y0, y1, 0, 1, wc); if (inner) Q(bi, a, d, nr, s, s + w, y0, y1, -T, -1, CR); continue }
          const faces = (b2, off, sg, col) => { Q(b2, a, d, nr, s, s + w, y0, o.v0, off, sg, col); Q(b2, a, d, nr, s, s + w, o.v1, y1, off, sg, col); Q(b2, a, d, nr, s, o.u0, o.v0, o.v1, off, sg, col); Q(b2, a, d, nr, o.u1, s + w, o.v0, o.v1, off, sg, col) };
          faces(bk, 0, 1, wc); if (inner) faces(bi, -T, -1, CR);
          const pv = (u, v, off) => [a[0] + d[0] * u + nr[0] * off, v, a[1] + d[1] * u + nr[1] * off];                         // reveals (the thickness of the wall round the opening)
          { const rv = (u, sg) => quad3(bk, pv(u, o.v0, 0), pv(u, o.v0, -T), pv(u, o.v1, -T), pv(u, o.v1, 0), [d[0] * sg, 0, d[1] * sg], wc); rv(o.u0, 1); rv(o.u1, -1);
            if (!o.door) { quad3(bk, pv(o.u0, o.v0, 0), pv(o.u1, o.v0, 0), pv(o.u1, o.v0, -T), pv(o.u0, o.v0, -T), [0, 1, 0], TRIM); }
            quad3(bk, pv(o.u0, o.v1, 0), pv(o.u0, o.v1, -T), pv(o.u1, o.v1, -T), pv(o.u1, o.v1, 0), [0, -1, 0], wc) }
          const ow = o.u1 - o.u0, oh = o.v1 - o.v0, ocx = (o.u0 + o.u1) / 2, ocy = (o.v0 + o.v1) / 2, at = (u, v, off) => pv(u, v, off);
          if (o.door) {
            ds.doors.push([o.u0, o.u1]); const m = at(ocx, 0, 0); doors.push({ x: m[0], z: m[2], nx: nr[0], nz: nr[1], hole: isHole, len });
            { const A0 = at(ocx - 1.7, 0, 0), A1 = at(ocx + 1.7, 0, 0), L = 4.6, ap = [[A0[0], A0[2]], [A1[0], A1[2]], [A1[0] + nr[0] * L, A1[2] + nr[1] * L], [A0[0] + nr[0] * L, A0[2] + nr[1] * L]];
              const area = (ap[1][0] - ap[0][0]) * (ap[2][1] - ap[0][1]) - (ap[1][1] - ap[0][1]) * (ap[2][0] - ap[0][0]); if (area < 0) ap.reverse(); fillPoly(bucket(wcell(m[0] + nr[0] * 2, m[2] + nr[1] * 2), 'pave'), ap, [], .02, [1, 1, 1], 1.5) }
            for (const sd of [-1, 1]) { const p = at(o.u0 + (sd > 0 ? ow : 0) + -sd * .06, oh / 2, -T / 2); boxF(pr, p[0], p[1], p[2], .12, oh, T + .06, yaw, DOOR) }
            { const p = at(ocx, oh + .07, -T / 2); boxF(pr, p[0], p[1], p[2], ow + .24, .14, T + .08, yaw, DOOR) }
          } else {
            quad3(bucket(bk.cell, 'glass'), pv(o.u0, o.v0, -T / 2), pv(o.u1, o.v0, -T / 2), pv(o.u1, o.v1, -T / 2), pv(o.u0, o.v1, -T / 2), [nr[0], 0, nr[1]], WHITE);
            const fr = (u, v, sx, sy) => { const p = at(u, v, -T / 2); boxF(pr, p[0], p[1], p[2], sx, sy, .07, yaw, FRAME) };
            fr(ocx, o.v0 + .03, ow, .06); fr(ocx, o.v1 - .03, ow, .06); fr(o.u0 + .03, ocy, .06, oh); fr(o.u1 - .03, ocy, .06, oh); fr(ocx, ocy, .05, oh); fr(ocx, o.v0 + oh * .68, ow, .04);
            { const p = at(ocx, o.v0 - .035, .09); boxF(pr, p[0], p[1], p[2], ow + .22, .07, .26, yaw, TRIM) }                          // outer sill
            { const p = at(ocx, o.v1 + .14, .18); boxF(pr, p[0], p[1], p[2], ow + .5, .07, .5, yaw, TRIM) }                              // sunshade over the window
          }
        }
      }
      collSpans(a, d, H, ds);
      segs.push({ a, b, d, len, h: H, doors: ds.doors, shell: true });
    }
  };
  shell(outer, false); holes.forEach(h => shell(h, true));

  // ---------- floors and ceilings ----------
  const cell0 = wcell(outer[0][0], outer[0][1]);
  fillPoly(bucket(cell0, 'floor'), outer, holes, .012, WHITE, 2.4, [0, 1, 0]); fillPoly(bucket(cell0, 'ceil'), outer, holes, Hg - .03, WHITE, 2.4, [0, -1, 0]);
  fillPoly(bucket(cell0, 'floor'), outer, holes, Hg + .03, WHITE, 2.4, [0, 1, 0]); fillPoly(bucket(cell0, 'ceil'), outer, holes, H - .05, WHITE, 2.4, [0, -1, 0]);

  // ---------- partitions: a corridor round every courtyard, rooms behind it ----------
  const ringEdges = [...outer.map((p, i) => [p, outer[(i + 1) % outer.length]]), ...holes.flatMap(h => h.map((p, i) => [p, h[(i + 1) % h.length]]))];
  const inSolid = (x, z) => inside(x, z, outer) && !holes.some(h => inside(x, z, h));
  const dToRing = (x, z) => { let m = 1e9; for (const [a, b] of ringEdges) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)); m = Math.min(m, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)) } return m };
  const rayHit = (o, dir, edges) => { let best = 1e9; for (const [a, b] of edges) { const ex = b[0] - a[0], ez = b[1] - a[1], den = dir[0] * ez - dir[1] * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a[0] - o[0]) * ez - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * dir[1] - (a[1] - o[1]) * dir[0]) / den; if (t > .35 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t } return best };
  const parts = [];
  for (const h of holes) {
    const ph = inset(h, 3, true);
    for (let i = 0; i < ph.length; i++) {
      const a = ph[i], b = ph[(i + 1) % ph.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 3) continue; const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (!inSolid(mx, mz) || !inSolid(a[0], a[1]) || !inSolid(b[0], b[1]) || dToRing(mx, mz) < 2.6) continue;
      const ha = h[i], hb = h[(i + 1) % h.length], hl = Math.hypot(hb[0] - ha[0], hb[1] - ha[1]) || 1; parts.push({ a, b, l, solidDir: [(hb[1] - ha[1]) / hl, -(hb[0] - ha[0]) / hl] });
    }
  }
  const partEdges = parts.map(p => [p.a, p.b]);
  const addPartition = (a, b, doorsAt, kind) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 1.5) return; const d = [dx / len, dz / len], nr = [dz / len, -dx / len], ds = { len, doors: doorsAt.map(u => [u - .65, u + .65]) };
    const bk = bucket(wcell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 'iwall'), pr = bucket(wcell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 'prop'), yaw = Math.atan2(-d[1], d[0]), hh = Hg - .03; let u = 0;
    for (const sg of [-1, 1]) { u = 0; const off = sg * .06; for (const [u0, u1] of ds.doors.slice().sort((p, q) => p[0] - q[0])) { Q(bk, a, d, nr, u, u0, 0, hh, off, sg, CR); Q(bk, a, d, nr, u0, u1, 2.35, hh, off, sg, CR); u = u1 } Q(bk, a, d, nr, u, len, 0, hh, off, sg, CR) }
    for (const [u0, u1] of ds.doors) { for (const uu of [u0, u1]) { const p = [a[0] + d[0] * uu, 0, a[1] + d[1] * uu]; boxF(pr, p[0], 1.18, p[2], .1, 2.36, .2, yaw, DOOR) } const p = [a[0] + d[0] * (u0 + u1) / 2, 0, a[1] + d[1] * (u0 + u1) / 2]; boxF(pr, p[0], 2.4, p[2], u1 - u0 + .2, .1, .2, yaw, DOOR) }
    collSpans(a, d, Hg, ds); segs.push({ a, b, d, len, h: hh, doors: ds.doors, shell: false, kind });
  };
  const doorsFor = len => { const out = []; const cuts = []; for (let s = 4.5; s < len - 2.5; s += 8.5) cuts.push(s); const bounds = [0, ...cuts, len]; for (let i = 0; i < bounds.length - 1; i++) if (bounds[i + 1] - bounds[i] >= 3.4) out.push((bounds[i] + bounds[i + 1]) / 2); return out.length ? out : [len / 2] };
  for (const p of parts) addPartition(p.a, p.b, doorsFor(p.l), 'part');
  for (const p of parts) {
    const d = [(p.b[0] - p.a[0]) / p.l, (p.b[1] - p.a[1]) / p.l];
    for (let s = 4.5; s < p.l - 2.5; s += 8.5) {
      const o = [p.a[0] + d[0] * s, p.a[1] + d[1] * s], others = [...ringEdges, ...partEdges.filter(e => e[0] !== p.a)], t = rayHit(o, p.solidDir, others);
      if (t > 3.2 && t <= 15) { const e = [o[0] + p.solidDir[0] * (t - .02), o[1] + p.solidDir[1] * (t - .02)]; addPartition(o, e, [t / 2], 'cross') }
    }
  }

  // ---------- the floor plan on a 1 m grid: rooms are the pieces the walls leave ----------
  const xs = outer.map(p => p[0]), zs = outer.map(p => p[1]), gx0 = Math.floor(Math.min(...xs)) - 1, gz0 = Math.floor(Math.min(...zs)) - 1, GW = Math.ceil(Math.max(...xs)) - gx0 + 2, GH = Math.ceil(Math.max(...zs)) - gz0 + 2, N = GW * GH;
  const ix = (x, z) => { const i = Math.floor(x - gx0), j = Math.floor(z - gz0); return i >= 0 && j >= 0 && i < GW && j < GH ? i + j * GW : -1 };
  const solid = new Uint8Array(N), blk = new Uint8Array(N), keep = new Uint8Array(N), comp = new Int32Array(N).fill(-1), used = new Uint8Array(N), dist = new Uint8Array(N).fill(255);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) solid[i + j * GW] = inSolid(gx0 + i + .5, gz0 + j + .5) ? 1 : 0;
  for (const s of segs) for (let u = 0; u <= s.len; u += .3) { const k = ix(s.a[0] + s.d[0] * u, s.a[1] + s.d[1] * u); if (k >= 0) blk[k] = 1 }
  for (const s of segs) for (const [u0, u1] of s.doors) { const uc = (u0 + u1) / 2, cx = s.a[0] + s.d[0] * uc, cz = s.a[1] + s.d[1] * uc; for (let dz = -1.8; dz <= 1.8; dz += .5) for (let dx = -1.8; dx <= 1.8; dx += .5) { const k = ix(cx + dx, cz + dz); if (k >= 0) keep[k] = 1 } }
  { const q = []; for (let k = 0; k < N; k++) if (!solid[k] || blk[k]) { dist[k] = 0; q.push(k) } for (let h = 0; h < q.length; h++) { const k = q[h], i = k % GW, j = (k / GW) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= GW || b >= GH) continue; const m = a + b * GW; if (dist[m] === 255) { dist[m] = Math.min(250, dist[k] + 1); q.push(m) } } } }
  const comps = [];
  for (let k0 = 0; k0 < N; k0++) {
    if (!solid[k0] || blk[k0] || comp[k0] >= 0) continue; const id = comps.length, st = [k0], cells = []; comp[k0] = id;
    while (st.length) { const k = st.pop(); cells.push(k); const i = k % GW, j = (k / GW) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= GW || b >= GH) continue; const m = a + b * GW; if (solid[m] && !blk[m] && comp[m] < 0) { comp[m] = id; st.push(m) } } }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, mx = 0; for (const k of cells) { const i = k % GW, j = (k / GW) | 0; x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j); mx = Math.max(mx, dist[k]) } comps.push({ id, cells, area: cells.length, x0: gx0 + x0, x1: gx0 + x1 + 1, z0: gz0 + z0, z1: gz0 + z1 + 1, wide: mx });
  }
  const fits = (cp, x0, x1, z0, z1, mc) => { for (let z = Math.floor(z0 - gz0); z <= Math.floor(z1 - gz0 - 1e-6); z++) for (let x = Math.floor(x0 - gx0); x <= Math.floor(x1 - gx0 - 1e-6); x++) { if (x < 0 || z < 0 || x >= GW || z >= GH) return false; const k = x + z * GW; if (comp[k] !== cp.id || used[k] || keep[k] || dist[k] < mc) return false } return true };
  const mark = (x0, x1, z0, z1) => { for (let z = Math.floor(z0 - gz0); z <= Math.floor(z1 - gz0 - 1e-6); z++) for (let x = Math.floor(x0 - gx0); x <= Math.floor(x1 - gx0 - 1e-6); x++) if (x >= 0 && z >= 0 && x < GW && z < GH) used[x + z * GW] = 1 };

  // ---------- furniture ----------
  const [mChair, mDesk] = await Promise.all([loadModel('SchoolChair_01', .82), loadModel('SchoolDesk_01', .76)]);
  const tint = (g, col) => { const q = g.index ? g.toNonIndexed() : g.clone(), a = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2] } q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q };
  const box = (sx, sy, sz, x, y, z, col) => tint(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), col);
  const WOOD = toCol('#8a5a38'), WOODD = toCol('#5b3a24');
  const woodM = std(pm(kWood, { vertexColors: true, roughness: .6 }, .6)); woodM.envMapIntensity = env;
  const plainM = std({ vertexColors: true, roughness: .7 }); plainM.envMapIntensity = env;
  const bookGeo = () => {                                                       // books: only the spine side and the top of each, in rows on every shelf of a double-sided stack
    const P3 = [], N3 = [], C3 = [], U3 = [], pal = ['#7b2d2d', '#2d3f6b', '#2f5a3c', '#6b4a2a', '#b08a3a', '#4a4a4f', '#1f5b63', '#8a6b8c', '#a65a2e', '#c9c2b0']; const Rb = rng(3), add = (p, n, col) => { P3.push(...p); N3.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]); for (let i = 0; i < 3; i++) C3.push(...col); U3.push(0, 0, 1, 0, 1, 1) };
    for (const sd of [-1, 1]) for (let lv = 0; lv < 6; lv++) { const y0 = .15 + lv * .35 + .013 + (lv === 0 ? .08 : 0); let x = -.55; while (x < .52) { const bw = .018 + Rb() * .035, bh = .2 + Rb() * .1, col = toCol(pal[(Rb() * pal.length) | 0]), z0 = sd * .02, zf = sd * .26;
      if (Rb() < .06) { x += .1 + Rb() * .1; continue }
      const A = [x, y0, zf], B = [x + bw, y0, zf], C2 = [x + bw, y0 + bh, zf], D = [x, y0 + bh, zf], n = [0, 0, sd]; if (sd > 0) { add([...A, ...B, ...C2], n, col); add([...A, ...C2, ...D], n, col) } else { add([...B, ...A, ...D], n, col); add([...B, ...D, ...C2], n, col) }
      const E = [x, y0 + bh, z0], F = [x + bw, y0 + bh, z0]; if (sd > 0) { add([...D, ...C2, ...F], [0, 1, 0], col.map(v => v * .8)); add([...D, ...F, ...E], [0, 1, 0], col.map(v => v * .8)) } else { add([...E, ...F, ...C2], [0, 1, 0], col.map(v => v * .8)); add([...E, ...C2, ...D], [0, 1, 0], col.map(v => v * .8)) }
      x += bw + .002 } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N3, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C3, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U3, 2)); return g;
  };
  const shelfWood = mergeGeometries([box(.04, 2.1, .56, -.58, 1.05, 0, WOODD), box(.04, 2.1, .56, .58, 1.05, 0, WOODD), box(1.2, 2.1, .02, 0, 1.05, 0, WOODD), box(1.2, .04, .56, 0, 2.12, 0, WOOD), box(1.16, .1, .5, 0, .06, 0, WOODD), ...Array.from({ length: 6 }, (_, k) => box(1.16, .025, .5, 0, .15 + k * .35, 0, WOOD))].map(g => g), false);
  const shelfGeo = mergeGeometries([shelfWood, bookGeo()], true);
  const tableGeo = mergeGeometries([box(1.8, .045, .8, 0, .75, 0, WOOD), box(1.7, .1, .7, 0, .68, 0, WOODD), ...[[-.82, -.34], [.82, -.34], [-.82, .34], [.82, .34]].map(([x, z]) => box(.06, .7, .06, x, .35, z, WOODD))], false);
  const lampGeo = tint(new THREE.BoxGeometry(1.2, .05, .3).translate(0, 0, 0), WHITE);
  const fanGeo = mergeGeometries([tint(new THREE.CylinderGeometry(.015, .015, .45, 6).translate(0, .22, 0), [.3, .3, .3]), tint(new THREE.CylinderGeometry(.11, .13, .1, 12), [.25, .25, .27]), ...[0, 1, 2, 3].map(k => tint(new THREE.BoxGeometry(.55, .01, .12).translate(.4, .02, 0).rotateY(k * Math.PI / 2), [.82, .8, .74]))], false);
  const items = { shelf: [], table: [], chair: [], desk: [], lamp: [], fan: [] };
  const put = (type, x, z, yaw = 0, y = 0) => items[type].push([x, y, z, yaw]);
  const solidBox = (x, y, z, hx, hy, hz, yaw = 0) => P.box(x, y, z, hx, hy, hz, yaw);
  let nShelf = 0, nTable = 0, nChair = 0;
  const big = comps.filter(k => k.area >= 20).sort((p, q) => q.area - p.area);
  for (const cp of comps) {
    if (cp.area < 6) continue; const Rr = rng(cp.id * 977 + 5), kind = cp.wide <= 2 ? 'corridor' : cp.area >= 170 ? (cp === big[0] ? 'reading' : Rr() < .5 ? 'reading' : 'stacks') : cp.area >= 24 ? (Rr() < .55 ? 'stacks' : Rr() < .65 ? 'reading' : 'office') : 'small'; cp.kind = kind;
    if (kind === 'stacks') { let kx = 0; for (let z = cp.z0 + 1.6; z < cp.z1 - 1; z += 2.5) { kx = 0; for (let x = cp.x0 + 1; x < cp.x1 - .6; x += 1.22, kx++) { if (kx % 8 === 7) continue; if (fits(cp, x - .6, x + .6, z - .3, z + .3, 1)) { put('shelf', x, z); solidBox(x, 1.05, z, .6, 1.05, .28); mark(x - .6, x + .6, z - 1.1, z + 1.1); nShelf++ } } } }
    else if (kind === 'reading') { for (let z = cp.z0 + 1.8; z < cp.z1 - 1.2; z += 3.1) for (let x = cp.x0 + 2; x < cp.x1 - 1.2; x += 3.4) { if (!fits(cp, x - .9, x + .9, z - 1.25, z + 1.25, 1)) continue; put('table', x, z); solidBox(x, .38, z, .9, .38, .4); nTable++; mark(x - 1.2, x + 1.2, z - 1.5, z + 1.5); for (const sd of [-1, 1]) for (const dx of [-.45, .45]) { put('chair', x + dx, z + sd * .78, sd > 0 ? Math.PI : 0); nChair++ } } }
    else if (kind === 'office') { for (let z = cp.z0 + 1.6; z < cp.z1 - 1.4; z += 3.4) for (let x = cp.x0 + 1.6; x < cp.x1 - 1.4; x += 3.6) if (fits(cp, x - 1, x + 1, z - .8, z + 1.5, 1)) { put('desk', x, z); solidBox(x, .38, z, 1, .38, .45); put('chair', x, z + .95, Math.PI); nChair++; mark(x - 1.2, x + 1.2, z - 1, z + 1.7) } }
  }
  // ceiling lights and fans in every room and corridor
  let li = 0; const lightSpots = [];
  for (const cp of comps) { if (cp.area < 6) continue; for (let z = cp.z0 + 2; z < cp.z1; z += 5) for (let x = cp.x0 + 2; x < cp.x1; x += 5) { const k = ix(x, z); if (k < 0 || comp[k] !== cp.id || dist[k] < 1) continue; put('lamp', x, z, 0, Hg - .07); lightSpots.push([x, Hg - .5, z]); if (cp.area >= 20 && cp.wide > 2 && (li++ % 2 === 0)) put('fan', x + 2.2 > cp.x1 ? x - 1.5 : x + 2.2, z, 0, Hg - .5) } }

  // ---------- instanced meshes in 30 m chunks (switched off when you are far away) ----------
  const furn = new THREE.Group(); furn.visible = false; group.add(furn);
  const chairMat = mChair ? mChair.mat : std({ color: 0x2b4b8a, roughness: .6 }), deskMat = mDesk ? mDesk.mat : std({ color: 0x8a6a4a, roughness: .7 });
  const defs = { shelf: [shelfGeo, [woodM, plainM]], table: [tableGeo, woodM], chair: [mChair ? mChair.geo : new THREE.BoxGeometry(.5, .8, .5).translate(0, .4, 0), chairMat], desk: [mDesk ? mDesk.geo : new THREE.BoxGeometry(.7, .76, .5).translate(0, .38, 0), deskMat], lamp: [lampGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2dc, emissiveIntensity: 2.4, vertexColors: true })], fan: [fanGeo, plainM] };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), sc1 = new THREE.Vector3(1, 1, 1), fans = [];
  for (const [type, list] of Object.entries(items)) {
    if (!list.length) continue; const chunks = new Map(); for (const it of list) { const k = Math.floor(it[0] / 30) + ',' + Math.floor(it[2] / 30); (chunks.get(k) || chunks.set(k, []).get(k)).push(it) }
    for (const arr of chunks.values()) {
      const im = new THREE.InstancedMesh(defs[type][0], defs[type][1], arr.length); arr.forEach((it, i) => { e.set(0, it[3], 0); q.setFromEuler(e); im.setMatrixAt(i, m4.compose(v3.set(it[0], it[1], it[2]), q, sc1)) });
      im.castShadow = type !== 'lamp' && type !== 'fan'; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); furn.add(im); if (type === 'fan') fans.push({ im, arr });
    }
  }
  const mid = [outer.reduce((s, p) => s + p[0], 0) / outer.length, outer.reduce((s, p) => s + p[1], 0) / outer.length], R2 = Math.max(...outer.map(p => Math.hypot(p[0] - mid[0], p[1] - mid[1]))) + 40;
  const pl = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xfff0d8, 0, 11, 2); l.castShadow = false; group.add(l); return l });

  // ---------- the sign over the main entrance ----------
  const mainDoor = doors.filter(d => !d.hole).sort((p, q) => Math.hypot(p.x - (ent ? ent.x : 0), p.z - (ent ? ent.z : 0)) - Math.hypot(q.x - (ent ? ent.x : 0), q.z - (ent ? ent.z : 0)))[0];
  if (mainDoor) { const sg = new THREE.Mesh(new THREE.PlaneGeometry(3.4, .6), new THREE.MeshStandardMaterial({ map: textTex('THE BALME LIBRARY', 1024, 180, '700 100px Georgia, serif', '#e8d28a', '#14171b'), roughness: .5 })); sg.position.set(mainDoor.x + mainDoor.nx * .05, 3.05, mainDoor.z + mainDoor.nz * .05); sg.rotation.y = Math.atan2(mainDoor.nx, mainDoor.nz); group.add(sg) }

  let tk = 9, clock = 0;
  function update(dt, p) {
    const near = Math.hypot(p.x - mid[0], p.z - mid[1]) < R2; furn.visible = near; if (!near) { for (const l of pl) l.intensity = 0; return }
    clock += dt; for (const f of fans) { f.arr.forEach((it, i) => { e.set(0, clock * 6 + i * 1.7, 0); q.setFromEuler(e); f.im.setMatrixAt(i, m4.compose(v3.set(it[0], it[1], it[2]), q, sc1)) }); f.im.instanceMatrix.needsUpdate = true }
    tk += dt; if (tk < .3) return; tk = 0;
    const ls = lightSpots.map(s => [Math.hypot(s[0] - p.x, s[2] - p.z), s]).sort((x, y) => x[0] - y[0]); pl.forEach((l, i) => { const s = ls[i]; if (s && s[0] < 14) { l.position.set(s[1][0], s[1][1], s[1][2]); l.intensity = 14 } else l.intensity = 0 });
  }
  const rooms = comps.filter(k => k.area >= 6).reduce((a, k) => (a[k.kind] = (a[k.kind] || 0) + 1, a), {});
  const uf = new Map(), find = k => { let r = k; while ((uf.get(r) ?? r) !== r) r = uf.get(r); uf.set(k, r); return r }, union = (p, q) => uf.set(find(p), find(q));
  const cid = (x, z) => { const k = ix(x, z); return k < 0 || !solid[k] ? -1 : blk[k] ? -2 : comp[k] };
  for (const sg of segs) for (const [u0, u1] of sg.doors) {
    const uc = (u0 + u1) / 2, cx = sg.a[0] + sg.d[0] * uc, cz = sg.a[1] + sg.d[1] * uc, nr = [-sg.d[1], sg.d[0]], side = f => { for (const o of [1.1, 1.5, .8, 1.9]) { const v = cid(cx + nr[0] * o * f, cz + nr[1] * o * f); if (v !== -2) return v } return -2 };
    const A = side(1), B = side(-1); if (A !== -2 && B !== -2) union(A, B)
  }
  const sealed = comps.filter(k => k.area >= 6 && find(k.id) !== find(-1)).length;
  const spots = {};                                                                                                   // for the tests: the most interior square metre of the biggest room of each kind
  for (const cp of comps.filter(k => k.area >= 6).sort((p, q) => q.area - p.area)) if (!spots[cp.kind]) { let bk = cp.cells[0]; for (const k of cp.cells) if (dist[k] > dist[bk]) bk = k; spots[cp.kind] = [gx0 + (bk % GW) + .5, gz0 + ((bk / GW) | 0) + .5, cp.area] }
  return { update, doors, info: { doors: doors.length, partitions: parts.length, rooms, sealed, spots, storey: Hg, mid, shelves: nShelf, tables: nTable, chairs: nChair, lights: items.lamp.length, fans: items.fan.length, ms: Math.round(performance.now() - t0) }, dispose() { for (const l of pl) group.remove(l) } };
}
