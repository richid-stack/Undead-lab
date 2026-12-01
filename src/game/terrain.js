/**
 * Real ground height for the Legon map.
 *
 * Reads data/elevation/legon.json (made by tools/fetch-elevation.mjs / the "Fetch elevation" GitHub Action: a grid of heights,
 * about 20 m apart, from SRTM terrain tiles) and gives the map code:
 *   gY(x, z)                 the height of the ground at a world position, 0 at the Main Entrance
 *   flatten(poly, h, margin) level the ground under a polygon (used under the Balme Library, which has a floor to walk on)
 *   build(group, material, P) the visible ground (chunked meshes + a far apron) and one Rapier heightfield collider
 *
 * The visible mesh, gY and the collider all use the same triangles (every cell is split along the diagonal that joins its
 * north-east and south-west corners), so what you see is exactly what you stand on.
 * If the data file is missing or broken, loadTerrain() returns null and the map stays flat.
 */
import * as THREE from 'three';

const CH = 16;                // cells per mesh chunk (16 x 16 cells = about 320 m)
const DROP = .04;             // the grass is drawn this far under the true ground so roads, paving and paint laid on it never z-fight
const APRON = 2600;           // the ground carries on this far past the data, flat, so the edge of the world is not in view

export async function loadTerrain(url, { LAT0, LON0, KX, KZ }) {
  if (!url) return null;
  let d;
  try { const r = await fetch(url); if (!r.ok) return null; d = await r.json() } catch { return null }
  if (!d || !d.data || !(d.rows > 2) || !(d.cols > 2)) return null;
  const { rows, cols } = d, bin = atob(d.data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length < rows * cols * 2) return null;
  const dv = new DataView(bytes.buffer), h = new Float32Array(rows * cols);
  for (let i = 0; i < h.length; i++) h[i] = dv.getInt16(i * 2, true) / 10;

  const [, W, N] = d.bbox, x0 = (W - LON0) * KX, z0 = -(N - LAT0) * KZ, sx = d.dLon * KX, sz = d.dLat * KZ;   // grid origin (north-west corner) and spacing, in game metres
  const clampI = (v, hi) => v < 0 ? 0 : v > hi ? hi : v;

  /** height at a world position: the same triangles as the mesh (diagonal from north-east to south-west corner) */
  function height(x, z) {
    const u = clampI((x - x0) / sx, cols - 1.0001), v = clampI((z - z0) / sz, rows - 1.0001), c = Math.floor(u), r = Math.floor(v), fu = u - c, fv = v - r, i = r * cols + c;
    const a = h[i], b = h[i + 1], cc = h[i + cols], dd = h[i + cols + 1];
    return fu + fv <= 1 ? a + fu * (b - a) + fv * (cc - a) : dd + (1 - fu) * (cc - dd) + (1 - fv) * (b - dd);
  }
  const ref = height(0, 0);
  for (let i = 0; i < h.length; i++) h[i] -= ref;                         // 0 = the Main Entrance
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < h.length; i++) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }

  const gY = (x, z) => height(x, z);

  /** level every grid point inside `poly` (or within `margin` metres of it) to height `to` (world-relative) */
  function flatten(poly, to, margin = 0) {
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const p of poly) { if (p[0] < mnx) mnx = p[0]; if (p[0] > mxx) mxx = p[0]; if (p[1] < mnz) mnz = p[1]; if (p[1] > mxz) mxz = p[1] }
    const c0 = Math.max(0, Math.floor((mnx - margin - x0) / sx)), c1 = Math.min(cols - 1, Math.ceil((mxx + margin - x0) / sx)), r0 = Math.max(0, Math.floor((mnz - margin - z0) / sz)), r1 = Math.min(rows - 1, Math.ceil((mxz + margin - z0) / sz));
    let n = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const x = x0 + c * sx, z = z0 + r * sz; let hit = false, dmin = Infinity;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {                // inside test + distance to the outline
        const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
        const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1, t = clampI(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 1); dmin = Math.min(dmin, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
      }
      if (hit || dmin <= margin) { h[r * cols + c] = to; n++ }
    }
    return n;
  }

  /** the visible ground (chunked, so far chunks are culled), the flat apron, and the physics heightfield */
  function build(group, material, P, stats = {}) {
    const nx = (c, r) => {                                                    // normal from the neighbouring heights (no seams between chunks)
      const cw = h[r * cols + clampI(c - 1, cols - 1)], ce = h[r * cols + clampI(c + 1, cols - 1)], rn = h[clampI(r - 1, rows - 1) * cols + c], rs = h[clampI(r + 1, rows - 1) * cols + c];
      const dx = (ce - cw) / ((clampI(c + 1, cols - 1) - clampI(c - 1, cols - 1)) * sx || 1), dz = (rs - rn) / ((clampI(r + 1, rows - 1) - clampI(r - 1, rows - 1)) * sz || 1), l = Math.hypot(dx, 1, dz);
      return [-dx / l, 1 / l, -dz / l];
    };
    let tris = 0;
    for (let cr = 0; cr < rows - 1; cr += CH) for (let cc = 0; cc < cols - 1; cc += CH) {
      const nr = Math.min(CH, rows - 1 - cr), nc = Math.min(CH, cols - 1 - cc), w = nc + 1, pos = new Float32Array((nr + 1) * w * 3), nor = new Float32Array(pos.length), uv = new Float32Array((nr + 1) * w * 2), idx = [];
      for (let r = 0; r <= nr; r++) for (let c = 0; c <= nc; c++) {
        const k = r * w + c, x = x0 + (cc + c) * sx, z = z0 + (cr + r) * sz, n = nx(cc + c, cr + r);
        pos.set([x, h[(cr + r) * cols + cc + c] - DROP, z], k * 3); nor.set(n, k * 3); uv.set([x / 3, z / 3], k * 2);
      }
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const a = r * w + c, b = a + 1, cd = a + w, dd = cd + 1; idx.push(a, cd, b, b, cd, dd) }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material); m.name = 'terrain'; m.receiveShadow = true; group.add(m); tris += idx.length / 3;
    }
    {                                                                         // the apron: each border point is carried straight outwards at its own height
      const pos = [], nor = [], uv = [], idx = [], xe = x0 + (cols - 1) * sx, ze = z0 + (rows - 1) * sz;
      const V = (x, y, z) => { pos.push(x, y, z); nor.push(0, 1, 0); uv.push(x / 3, z / 3); return pos.length / 3 - 1 };
      const T = (a, b, c) => { const ux = pos[b * 3] - pos[a * 3], uz = pos[b * 3 + 2] - pos[a * 3 + 2], vx = pos[c * 3] - pos[a * 3], vz = pos[c * 3 + 2] - pos[a * 3 + 2]; if (uz * vx - ux * vz > 0) idx.push(a, b, c); else idx.push(a, c, b) };   // always face up
      const strip = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [p, q, op, oq] = [pts[i], pts[i + 1], pts[i].out, pts[i + 1].out], a = V(p.x, p.y, p.z), b = V(q.x, q.y, q.z), c = V(oq[0], q.y, oq[1]), e = V(op[0], p.y, op[1]); T(a, e, c); T(a, c, b) } };
      const edge = (n, f) => Array.from({ length: n }, (_, i) => f(i));
      strip(edge(cols, c => ({ x: x0 + c * sx, y: h[c] - DROP, z: z0, out: [x0 + c * sx, z0 - APRON] })));                                                 // north
      strip(edge(cols, c => ({ x: x0 + c * sx, y: h[(rows - 1) * cols + c] - DROP, z: ze, out: [x0 + c * sx, ze + APRON] })).reverse());                     // south
      strip(edge(rows, r => ({ x: xe, y: h[r * cols + cols - 1] - DROP, z: z0 + r * sz, out: [xe + APRON, z0 + r * sz] })));                                 // east
      strip(edge(rows, r => ({ x: x0, y: h[r * cols] - DROP, z: z0 + r * sz, out: [x0 - APRON, z0 + r * sz] })).reverse());                                  // west
      for (const [cx, cz, ox, oz, y] of [[x0, z0, -1, -1, h[0]], [xe, z0, 1, -1, h[cols - 1]], [x0, ze, -1, 1, h[(rows - 1) * cols]], [xe, ze, 1, 1, h[rows * cols - 1]]]) {
        const a = V(cx, y - DROP, cz), b = V(cx + ox * APRON, y - DROP, cz), c = V(cx + ox * APRON, y - DROP, cz + oz * APRON), e = V(cx, y - DROP, cz + oz * APRON); T(a, b, c); T(a, c, e);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.frustumCulled = false; group.add(m); tris += idx.length / 3;
    }
    const { RAPIER, world, statics } = P, hf = new Float32Array(rows * cols);        // Rapier wants the heights column by column
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) hf[c * rows + r] = h[r * cols + c];
    world.createCollider(RAPIER.ColliderDesc.heightfield(rows - 1, cols - 1, hf, { x: (cols - 1) * sx, y: 1, z: (rows - 1) * sz }).setTranslation(x0 + (cols - 1) * sx / 2, 0, z0 + (rows - 1) * sz / 2).setFriction(1), statics);
    stats.groundTris = tris;
  }

  return {
    gY, flatten, build, rows, cols, step: sx, min: lo, max: hi, ref, source: d.source, attribution: d.attribution,
    box: { x0, z0, x1: x0 + (cols - 1) * sx, z1: z0 + (rows - 1) * sz },
  };
}
