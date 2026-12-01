/**
 * legon.js
 * The University of Ghana, Legon, built from OpenStreetMap (data/osm/legon.json, fetched by the "Fetch OSM" GitHub Action).
 *
 * What is real: every building outline, road, path, wall, power pole and tree that OpenStreetMap has, in its real place and
 * with its real name. What is a stand-in until the campus video/photos arrive: heights (from building:levels where mapped,
 * else a guess by building type), roof shapes, wall colours, materials, windows, and the ground (flat: OSM has no terrain).
 * The look follows the reference photos: white plastered walls and terracotta clay-tile hipped roofs on campus, corrugated
 * metal and flat concrete roofs around it, black granite "UNIVERSITY OF GHANA" sign walls, long lawns and shade trees.
 *
 * World: x = east, z = south, y = up, in metres, origin at the Legon Main Entrance. Geometry is merged per material per 250 m
 * cell (frustum culling does the rest); walls become one Rapier trimesh per cell; trees get colliders only near the player.
 * Data (c) OpenStreetMap contributors, ODbL 1.0.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, cvs, canvasTex } from '../core/engine.js';
import * as T from './textures.js';
import { pbr, pbrImage, antiTile } from './pbr.js';
import { buildInterior } from './interior.js';
import { buildClutter } from './clutter.js';
import { loadTerrain } from './terrain.js';
import osmUrl from '../../data/osm/legon.json?url';
// the terrain heights come from data/elevation/legon.json when that file exists (the "Fetch elevation" GitHub Action makes it); without it the map is flat
const elevUrl = Object.values(import.meta.glob('../../data/elevation/legon.json', { query: '?url', import: 'default', eager: true }))[0];

const DEG = Math.PI / 180, CELL = 250;
const hash = id => rng((Number(id) * 2654435761) >>> 0 || 1);

// ---------------------------------------------------------------- textures made here (tiled in metres)
/** a canvas of grey heights -> a tangent-space normal map (Sobel; canvas y runs down, texture v runs up) */
function heightNormal(c, k = .5) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data, H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = (src[i * 4] * .3 + src[i * 4 + 1] * .59 + src[i * 4 + 2] * .11) / 255;
  const [o, og] = cvs(w, h), out = og.createImageData(w, h), at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1), dy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    let nx = -dx * k, ny = dy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; const q = (y * w + x) * 4;
    out.data[q] = (nx * .5 + .5) * 255; out.data[q + 1] = (ny * .5 + .5) * 255; out.data[q + 2] = (nz * .5 + .5) * 255; out.data[q + 3] = 255;
  }
  og.putImageData(out, 0, 0); return canvasTex(o, false, [1, 1]);
}
/** a grey-level rectangle on a height canvas that is drawn in the same 256 x 256 logical space as the colour canvas */
const hrect = (h, x, y, w, ht, v) => { h.fillStyle = `rgb(${v},${v},${v})`; h.fillRect(x, y, w, ht) };
function facadeTex(img, bars = false) {                                             // 3.4 m wide x 3.3 m tall: plaster, a louvre window (optionally behind burglar bars), a sunshade ledge above it; returns { map, nrm }
  const [c, g] = cvs(512, 512), R = rng(5), [hc, h] = cvs(512, 512); g.scale(2, 2); h.scale(2, 2);
  g.fillStyle = '#f6f2e8'; g.fillRect(0, 0, 256, 256); if (img) { g.globalCompositeOperation = 'multiply'; g.drawImage(img, 0, 0, 256, 256); g.globalCompositeOperation = 'source-over' }
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${R() < .5 ? '120,105,85' : '255,255,255'},${.03 + R() * .07})`; g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3) }
  for (let i = 0; i < 9; i++) { const x = R() * 256, gr = g.createLinearGradient(0, 60, 0, 256); gr.addColorStop(0, 'rgba(90,70,50,0)'); gr.addColorStop(1, `rgba(90,70,50,${.1 + R() * .12})`); g.fillStyle = gr; g.fillRect(x, 60, 2 + R() * 6, 196) }
  g.fillStyle = 'rgba(235,228,214,1)'; g.fillRect(0, 52, 256, 14); g.fillStyle = 'rgba(120,105,90,.35)'; g.fillRect(0, 66, 256, 5);       // sunshade ledge and its shadow
  g.fillStyle = '#d8d3c6'; g.fillRect(60, 74, 136, 128);                                                                                      // window frame
  const gl = g.createLinearGradient(0, 80, 0, 196); gl.addColorStop(0, '#2d3c4a'); gl.addColorStop(1, '#16202a'); g.fillStyle = gl; g.fillRect(68, 82, 120, 112);
  g.fillStyle = 'rgba(170,190,205,.28)'; for (let y = 86; y < 192; y += 9) g.fillRect(68, y, 120, 3);                                              // louvre blades
  g.fillStyle = 'rgba(210,205,192,1)'; g.fillRect(126, 82, 4, 112); g.fillStyle = '#bdb7a8'; g.fillRect(54, 202, 148, 7);                          // mullion and sill
  g.fillStyle = 'rgba(70,58,46,.28)'; g.fillRect(54, 209, 148, 6);                                                                             // the shadow the sill throws
  h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, 256, 256); if (img) { h.globalAlpha = .35; h.drawImage(img, 0, 0, 256, 256); h.globalAlpha = 1 }
  hrect(h, 0, 52, 256, 14, 215); hrect(h, 0, 66, 256, 5, 100); hrect(h, 60, 74, 136, 128, 175); hrect(h, 64, 78, 128, 120, 150); hrect(h, 68, 82, 120, 112, 40);
  for (let y = 86; y < 192; y += 9) { hrect(h, 68, y, 120, 3, 115); hrect(h, 68, y + 3, 120, 2, 70) }
  hrect(h, 126, 82, 4, 112, 170); hrect(h, 54, 202, 148, 7, 205); hrect(h, 54, 209, 148, 3, 100);
  if (bars) { g.fillStyle = '#23282c'; for (let x = 72; x < 186; x += 14) { g.fillRect(x, 82, 3, 112); hrect(h, x, 82, 3, 112, 215) } for (const y of [122, 160]) { g.fillRect(68, y, 120, 3); hrect(h, 68, y, 120, 3, 215) } }
  return { map: canvasTex(c, true, [1, 1]), nrm: heightNormal(hc, .5) };
}
function clayTex() {                                                             // 1 m x 1 m of Spanish barrel tiles, laid in rows down the slope
  const [c, g] = cvs(256, 256), R = rng(8), cols = 6, w = 256 / cols;
  g.fillStyle = '#b84a24'; g.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 5; row++) for (let i = 0; i < cols; i++) {
    const x = i * w, y = row * 52, base = ['#c9562b', '#d06330', '#bf4f27', '#d46b38', '#b8461f'][(R() * 5) | 0];
    const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, 'rgba(60,20,8,.55)'); gr.addColorStop(.28, base); gr.addColorStop(.6, base); gr.addColorStop(1, 'rgba(60,20,8,.5)');
    g.fillStyle = gr; g.fillRect(x, y, w, 54);
    const lg = g.createLinearGradient(0, y, 0, y + 54); lg.addColorStop(0, 'rgba(255,170,120,.0)'); lg.addColorStop(.8, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(40,12,4,.5)'); g.fillStyle = lg; g.fillRect(x, y, w, 54);
  }
  for (let i = 0; i < 700; i++) { g.fillStyle = R() < .6 ? 'rgba(70,60,40,.16)' : 'rgba(250,200,160,.1)'; g.fillRect(R() * 256, R() * 256, 1 + R() * 4, 1 + R() * 2) }
  return canvasTex(c, true, [1, 1]);
}
function grassTex() {                                                            // 6 m tile
  const [c, g] = cvs(256, 256), R = rng(21);
  g.fillStyle = '#5a7a30'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) { const x = R() * 256, y = R() * 256, r = 18 + R() * 50, gr = g.createRadialGradient(x, y, 0, x, y, r), col = ['102,134,52', '78,108,40', '120,132,60', '96,112,48'][(R() * 4) | 0]; gr.addColorStop(0, `rgba(${col},.45)`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2) }
  for (let i = 0; i < 5000; i++) { g.fillStyle = ['#7c9a43', '#4a6a28', '#8a9a4a', '#3f5c24'][(R() * 4) | 0]; g.globalAlpha = .35; g.fillRect(R() * 256, R() * 256, 1, 2 + R() * 3) } g.globalAlpha = 1;
  return canvasTex(c, true, [1, 1]);
}
const textTex = (text, w, h, font, fg, bg) => { const [c, g] = cvs(w, h); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h) } g.font = font; g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2); return canvasTex(c, true) };
function clockTex() {
  const [c, g] = cvs(256, 256); g.fillStyle = '#f4f1ea'; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.fill(); g.strokeStyle = '#2a2a2a'; g.lineWidth = 8; g.stroke();
  g.fillStyle = '#222'; for (let i = 0; i < 12; i++) { g.save(); g.translate(128, 128); g.rotate(i * Math.PI / 6); g.fillRect(-4, -112, 8, 22); g.restore() }
  g.strokeStyle = '#111'; g.lineCap = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 - 40, 128 - 54); g.stroke(); g.lineWidth = 6; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + 78, 128 - 34); g.stroke();
  return canvasTex(c, true);
}

function paverTex() {                                                            // 1 m tile: red-brown interlocking pavers in a running bond
  const [c, g] = cvs(256, 256), R = rng(33); g.fillStyle = '#6b5a4a'; g.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 10; row++) for (let i = -1; i < 6; i++) {
    const x = i * 51 + (row % 2 ? 25 : 0), y = row * 25.6, k = R(), col = k < .4 ? '#a5503a' : k < .7 ? '#b8664a' : k < .9 ? '#8f4a38' : '#c28a62';
    g.fillStyle = col; g.fillRect(x + 1.5, y + 1.5, 48, 22.5); g.fillStyle = `rgba(0,0,0,${R() * .12})`; g.fillRect(x + 1.5, y + 1.5, 48, 22.5);
  }
  for (let i = 0; i < 900; i++) { g.fillStyle = R() < .5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.1)'; g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 2) }
  return canvasTex(c, true, [1, 1]);
}
function blockTex(img) {                                                            // 3.4 m wide x 3.3 m tall: a floor of a concrete hall block (slab edge, railing, paired windows with teal frames); returns { map, nrm }
  const [c, g] = cvs(512, 512), R = rng(14), [hc, h] = cvs(512, 512); g.scale(2, 2); h.scale(2, 2); g.fillStyle = '#f2ecdc'; g.fillRect(0, 0, 256, 256); if (img) { g.globalCompositeOperation = 'multiply'; g.drawImage(img, 0, 0, 256, 256); g.globalCompositeOperation = 'source-over' }
  for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${R() < .5 ? '110,95,75' : '255,255,255'},${.03 + R() * .07})`; g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3) }
  g.fillStyle = '#d8d0ba'; g.fillRect(0, 226, 256, 30); g.fillStyle = 'rgba(80,65,50,.35)'; g.fillRect(0, 224, 256, 4);
  for (const x0 of [22, 146]) { g.fillStyle = '#1f7f80'; g.fillRect(x0 - 5, 54, 98, 112); g.fillStyle = '#16222c'; g.fillRect(x0, 60, 88, 100); g.fillStyle = 'rgba(160,190,210,.25)'; g.fillRect(x0, 60, 88, 12); g.fillStyle = '#1f7f80'; g.fillRect(x0 + 42, 60, 4, 100) }
  g.fillStyle = '#2b2b2e'; g.fillRect(0, 178, 256, 5); for (let x = 4; x < 256; x += 12) g.fillRect(x, 183, 3, 40);
  h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, 256, 256); if (img) { h.globalAlpha = .35; h.drawImage(img, 0, 0, 256, 256); h.globalAlpha = 1 }
  hrect(h, 0, 226, 256, 30, 190); hrect(h, 0, 224, 256, 4, 90);
  for (const x0 of [22, 146]) { hrect(h, x0 - 5, 54, 98, 112, 170); hrect(h, x0, 60, 88, 100, 40); hrect(h, x0 + 42, 60, 4, 100, 170) }
  hrect(h, 0, 178, 256, 5, 205); for (let x = 4; x < 256; x += 12) hrect(h, x, 183, 3, 40, 190);
  return { map: canvasTex(c, true, [1, 1]), nrm: heightNormal(hc, .5) };
}
function leafTex() {                                                             // compound leaves (leaflets in pairs on a stem), soft-edged, on a transparent card
  const [c, g] = cvs(512, 512), R = rng(61), greens = ['#4d7a2a', '#5f8f33', '#6f9f3b', '#7fae43', '#8fb84f', '#436f26'];
  for (let k = 0; k < 120; k++) {
    const cx = 256 + (R() - .5) * 420, cy = 256 + (R() - .5) * 420; if (Math.hypot(cx - 256, cy - 256) > 232) continue;
    g.save(); g.translate(cx, cy); g.rotate(R() * 6.283); const len = 34 + R() * 34, col = greens[(R() * greens.length) | 0];
    g.strokeStyle = '#3d5a22'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, 0); g.stroke();
    for (let i = 1; i <= 7; i++) for (const sd of [-1, 1]) { const x = len * i / 8, ll = (13 + R() * 6) * (1 - i / 11); g.fillStyle = col; g.beginPath(); g.ellipse(x + 3, sd * ll * .55, ll, ll * .42, sd * .7, 0, 7); g.fill(); g.strokeStyle = 'rgba(30,55,15,.5)'; g.lineWidth = .8; g.stroke() }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function daySky() {
  const [c, g] = cvs(1024, 512), R = rng(41), gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#3f72b4'); gr.addColorStop(.3, '#7ba6d6'); gr.addColorStop(.46, '#d3e0e8'); gr.addColorStop(.5, '#dfe5e4'); gr.addColorStop(.52, '#a9a590'); gr.addColorStop(1, '#7c7a68');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 60; i++) { const x = R() * 1024, y = 70 + R() * 150, w = 90 + R() * 240, h = 8 + R() * 22; g.fillStyle = `rgba(255,255,255,${.12 + R() * .22})`; g.beginPath(); g.ellipse(x, y, w, h, 0, 0, 7); g.fill() }
  const hz = g.createLinearGradient(0, 200, 0, 262); hz.addColorStop(0, 'rgba(225,230,228,0)'); hz.addColorStop(1, 'rgba(225,230,228,.85)'); g.fillStyle = hz; g.fillRect(0, 200, 1024, 62);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t;
}

/** a sky dome that follows the player: blue overhead melting into the haze colour of the fog, a soft sun, and slow clouds */
function skyDome(sunDir) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: new THREE.Vector3(...sunDir).normalize() }, uTime: { value: 0 } }, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`
      uniform vec3 uSun; uniform float uTime; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + vec2(17., 9.); a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vDir), sun = normalize(uSun); float y = max(d.y, 0.);
        vec3 col = mix(vec3(.62, .67, .68), vec3(.10, .26, .58), pow(y, .5));
        col = mix(col, vec3(.80, .80, .76), exp(-y * 6.) * .5);                         // dusty harmattan haze low down
        float sd = max(dot(d, sun), 0.);
        col += vec3(1., .86, .62) * (pow(sd, 5.) * .16 + pow(sd, 80.) * .55) + vec3(1., .95, .85) * smoothstep(.9994, .9998, sd) * 3.;
        if (d.y > .015) {
          vec2 p = d.xz / (d.y + .14) * 1.4 + vec2(uTime * .006, uTime * .002);
          float c = fbm(p) + (fbm(p * 3.3) - .5) * .3, cov = smoothstep(.52, .8, c);
          float lit = smoothstep(.3, .8, fbm(p + sun.xz * .1));
          vec3 cc = mix(vec3(.58, .6, .66), vec3(1., .99, .96), lit);
          col = mix(col, cc, cov * smoothstep(.015, .2, d.y) * .94);
        }
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), mat); m.renderOrder = -1000; m.frustumCulled = false;
  m.onBeforeRender = (r, sc, cam) => { m.position.copy(cam.position); m.updateMatrixWorld() };
  return m;
}

// ---------------------------------------------------------------- small geometry helpers
const area2 = r => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 };
const inside = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c } return c };
const centroid = r => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1] } return [x / r.length, z / r.length] };
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p) }
  up.pop(); lo.pop(); return lo.concat(up);
}
/** smallest rotated rectangle round a ring: centre, long axis u, short axis v, half sizes hl >= hw */
function obb(ring) {
  const h = hull(ring); if (h.length < 3) return null; let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length]; let ux = b[0] - a[0], uz = b[1] - a[1]; const l = Math.hypot(ux, uz); if (l < 1e-6) continue; ux /= l; uz /= l;
    const vx = -uz, vz = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of h) { const u = p[0] * ux + p[1] * uz, v = p[0] * vx + p[1] * vz; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v }
    const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) best = { A, ux, uz, vx, vz, u0, u1, v0, v1 };
  }
  if (!best) return null;
  let { ux, uz, vx, vz } = best, hl = (best.u1 - best.u0) / 2, hw = (best.v1 - best.v0) / 2; const cu = (best.u0 + best.u1) / 2, cv = (best.v0 + best.v1) / 2, cx = cu * ux + cv * vx, cz = cu * uz + cv * vz;
  if (hw > hl) { [ux, uz, vx, vz, hl, hw] = [vx, vz, -ux, -uz, hw, hl] }
  return { cx, cz, ux, uz, vx, vz, hl, hw, A: best.A };
}
/** move every vertex of a ring (area > 0) sideways by d: into the solid for an outer ring, away from the hole for a hole ring (mitred, clamped) */
function inset(ring, d, hole) {
  const n = ring.length, s = hole ? -1 : 1;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n]; let e1x = p[0] - a[0], e1z = p[1] - a[1], e2x = b[0] - p[0], e2z = b[1] - p[1]; const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2; const n1x = -e1z * s, n1z = e1x * s, n2x = -e2z * s, n2z = e2x * s, k = Math.min(3, 1 / Math.max(.34, 1 + n1x * n2x + n1z * n2z));
    return [p[0] + (n1x + n2x) * k * d, p[1] + (n1z + n2z) * k * d];
  });
}
const toCol = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b] };
const WALLS = ['#f1e2c0', '#e9d9b4', '#cfe2d0', '#bcd8e6', '#efd3d0', '#f4efe2', '#e6c76a', '#d9ccb0', '#f2e6d2', '#c9d6c1'].map(toCol);
const METALS = ['#cfd3d6', '#b9bcc0', '#a8744f', '#8e9aa6', '#c9b9a0', '#7f8b96'].map(toCol);

const HW = {                                                                       // highway class -> [width m, surface kind]
  motorway: [11, 'a1'], trunk: [10, 'a1'], primary: [9, 'a1'], secondary: [8, 'a1'], tertiary: [7, 'a1'], unclassified: [6, 'a2'], residential: [6, 'a2'], living_street: [5, 'a2'], road: [6, 'a2'],
  service: [4, 'a3'], track: [3.5, 'dirt'], pedestrian: [4, 'pave'], footway: [1.8, 'pave'], path: [1.4, 'dirt'], cycleway: [2, 'pave'], steps: [2, 'pave'], bridleway: [2, 'dirt'],
};
const DIRT = new Set(['unpaved', 'dirt', 'ground', 'earth', 'sand', 'gravel', 'compacted', 'grass', 'mud', 'fine_gravel']);
const PAVE = new Set(['concrete', 'paving_stones', 'concrete:plates', 'concrete:lanes', 'sett', 'cobblestone', 'bricks']);

export async function buildLegon(P, { say = () => {} } = {}) {
  const t0 = performance.now();
  say('Loading OpenStreetMap data…');
  const data = await (await fetch(osmUrl)).json();
  const { RAPIER, world, statics } = P, els = data.elements, group = new THREE.Group();

  // ---------- projection: equirectangular around the Legon Main Entrance ----------
  const ent = els.find(e => e.tags && e.tags.name === 'Legon Main Entrance' && e.bounds);
  const LAT0 = (ent.bounds.minlat + ent.bounds.maxlat) / 2, LON0 = (ent.bounds.minlon + ent.bounds.maxlon) / 2, KX = 111320 * Math.cos(LAT0 * DEG), KZ = 110574;
  const pt = g => [(g.lon - LON0) * KX, -(g.lat - LAT0) * KZ];
  const [bs, bw, bn, be] = data.bbox, [bx0, bz1] = pt({ lat: bs, lon: bw }), [bx1, bz0] = pt({ lat: bn, lon: be });      // world box: x0..x1 (west..east), z0..z1 (north..south)
  const cellOf = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  say('Loading terrain…');
  const terrain = await loadTerrain(elevUrl, { LAT0, LON0, KX, KZ }), gY = terrain ? terrain.gY : () => 0;
  /** every vertex made by tri()/addColl() is raised by LIFT(x, z): the ground height (DRAPE: flat surfaces are also cut small enough to follow it), or one fixed pad height inside a building */
  const groundLift = terrain ? gY : null; let LIFT = groundLift, DRAPE = !!terrain;

  // ---------- materials ----------
  const std = o => new THREE.MeshStandardMaterial(o);
  const off = (m, f) => { m.polygonOffset = true; m.polygonOffsetFactor = f; m.polygonOffsetUnits = f; return m };
  const [kAsph, kAsph2, kLat, kGrass, kPave, kRoof, kPlaster, kConc, kBark, kPalm, kFloor, kCeil, kWood, imPlaster, imConc] = await Promise.all([pbr('asphalt'), pbr('asphalt2'), pbr('laterite'), pbr('grass'), pbr('paver'), pbr('roof_clay'), pbr('plaster'), pbr('concrete'), pbr('bark'), pbr('palm_bark'), pbr('floor'), pbr('ceiling'), pbr('wood'), pbrImage('plaster'), pbrImage('concrete')]);
  const photo = { asphalt: !!kAsph, roof: !!kRoof, plaster: !!kPlaster };
  /** material options from a photo set (with the procedural map as the fallback); roughness comes from the photo's own map */
  const pm = (k, o, ns = .8) => k ? { ...o, map: k.map, normalMap: k.normalMap, roughnessMap: k.roughnessMap, roughness: 1, normalScale: new THREE.Vector2(ns, ns) } : o;
  const asph = T.asphalt(), conc = T.concrete(), lat = T.laterite(), clayT = clayTex(), paverT = paverTex();
  const facadeMat = f => std({ map: f.map, normalMap: f.nrm, normalScale: new THREE.Vector2(.95, .95), vertexColors: true, roughness: .9, side: THREE.DoubleSide });
  const M = {
    wall: facadeMat(facadeTex(imPlaster, false)), wall2: facadeMat(facadeTex(imPlaster, true)),
    clay: std(pm(kRoof, { map: clayT, vertexColors: true, roughness: .72, side: THREE.DoubleSide }, 1)),
    metal: std({ map: T.corrugated(), vertexColors: true, roughness: .6, metalness: .35, side: THREE.DoubleSide }),
    flat: std(pm(kConc, { map: conc, vertexColors: true, roughness: .95, side: THREE.DoubleSide })),
    plain: std(pm(kPlaster, { map: T.stucco(), vertexColors: true, roughness: .92, side: THREE.DoubleSide }, .6)), block: facadeMat(blockTex(imConc)),
    a1: off(std(pm(kAsph, { map: asph, roughness: .93, color: 0x6f6f72 }, .55)), -3), a2: off(std(pm(kAsph2, { map: asph, roughness: .93, color: 0x7a7977 }, .55)), -2.5), a3: off(std(pm(kAsph2, { map: asph, roughness: .95, color: 0x85817b }, .55)), -2),
    dirt: off(std(pm(kLat, { map: lat, roughness: 1, color: 0xb98d78 }, .7)), -1.5), pave: off(std(pm(kPave, { map: paverT, roughness: .9 }, .9)), -3.5),
    bare: off(std(pm(kLat, { map: lat, roughness: 1, color: 0xc9a995 }, .7)), -1), pitch: off(std({ color: 0x4f8a35, roughness: 1 }), -1.2), track: off(std({ color: 0xa4472c, roughness: 1 }), -1.3),
    water: off(std({ color: 0x2c3a2e, roughness: .15, metalness: .2 }), -1.4), paint: off(std({ color: 0xe9e4d2, roughness: .8 }), -5),
    ground: antiTile(std(pm(kGrass, { map: grassTex(), roughness: 1, color: 0xd9e6c4 }, 1))), bark: std({ color: 0x4a3626, roughness: 1 }),
  };
  const rep2 = (k, x, y) => { if (k) for (const t of [k.map, k.normalMap, k.roughnessMap]) if (t) t.repeat.set(x, y) };
  rep2(kBark, 1, 3); rep2(kPalm, 1, 6);

  // ---------- geometry buckets: (250 m cell, material) -> merged mesh ----------
  const buckets = new Map(), coll = new Map();
  const bucket = (cell, mat) => { const k = cell + '|' + mat; let b = buckets.get(k); if (!b) buckets.set(k, b = { cell, mat, p: [], n: [], uv: [], c: [] }); return b };
  const WHITE = [1, 1, 1];
  const MAXE = 6;                                                                // draped flat surfaces are cut into triangles whose edges are no longer than this (metres)
  function tri(b, A, B, C, n, ua, ub, uc, col = WHITE, depth = 0) {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    if (!depth && (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) { [B, C] = [C, B]; [ub, uc] = [uc, ub] }
    if (DRAPE && n[1] > .8 && depth < 40) {                                      // cut the longest edge in two (not all three: long thin road triangles would explode in number)
      const eab = Math.hypot(B[0] - A[0], B[2] - A[2]), ebc = Math.hypot(C[0] - B[0], C[2] - B[2]), eca = Math.hypot(A[0] - C[0], A[2] - C[2]), e = Math.max(eab, ebc, eca);
      if (e > MAXE) {
        const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], mu = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (e === eab) { const m = mid(A, B), um = mu(ua, ub); tri(b, A, m, C, n, ua, um, uc, col, depth + 1); tri(b, m, B, C, n, um, ub, uc, col, depth + 1) }
        else if (e === ebc) { const m = mid(B, C), um = mu(ub, uc); tri(b, A, B, m, n, ua, ub, um, col, depth + 1); tri(b, A, m, C, n, ua, um, uc, col, depth + 1) }
        else { const m = mid(C, A), um = mu(uc, ua); tri(b, A, B, m, n, ua, ub, um, col, depth + 1); tri(b, B, C, m, n, ub, uc, um, col, depth + 1) }
        return;
      }
    }
    const L = LIFT, ya = L ? L(A[0], A[2]) : 0, yb = L ? L(B[0], B[2]) : 0, yc = L ? L(C[0], C[2]) : 0;
    b.p.push(A[0], A[1] + ya, A[2], B[0], B[1] + yb, B[2], C[0], C[1] + yc, C[2]); b.n.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]); b.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    b.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  /** a planar face (3+ vertices, convex), textured with `s` metres per repeat in its own slope plane; normal pointing up/out */
  function face(b, pts, col, s = 1) {
    let nx = 0, ny = 0, nz = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]) }
    let l = Math.hypot(nx, ny, nz); if (l < 1e-6) return; nx /= l; ny /= l; nz /= l; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz }
    let ex = -nz, ez = nx; const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el; const fx = ny * ez, fy = nz * ex - nx * ez, fz = -ny * ex;       // e = along the eave (horizontal), f = up the slope
    const uv = p => [(p[0] * ex + p[2] * ez) / s, (p[0] * fx + p[1] * fy + p[2] * fz) / s], n = [nx, ny, nz];
    for (let i = 1; i < pts.length - 1; i++) tri(b, pts[0], pts[i], pts[i + 1], n, uv(pts[0]), uv(pts[i]), uv(pts[i + 1]), col);
  }
  const addColl = (cell, a, b, c, d) => { let k = coll.get(cell); if (!k) coll.set(cell, k = { v: [], i: [] }); const o = k.v.length / 3, L = LIFT; for (const p of [a, b, c, d]) k.v.push(p[0], p[1] + (L ? L(p[0], p[2]) : 0), p[2]); k.i.push(o, o + 1, o + 2, o, o + 2, o + 3) };
  function fillPoly(b, outer, holes, y, col, s = 3, nrm = [0, 1, 0]) {
    const c = outer.map(p => new THREE.Vector2(p[0], p[1])), hs = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1]))); let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(c, hs) } catch { return }
    const all = c.concat(...hs), V = i => [all[i].x, y, all[i].y], U = i => [all[i].x / s, all[i].y / s];
    for (const t of tris) tri(b, V(t[0]), V(t[1]), V(t[2]), nrm, U(t[0]), U(t[1]), U(t[2]), col);
  }

  // ---------- reading OSM shapes ----------
  const joinRings = segs => {
    const key = g => g.lat + ',' + g.lon, pool = segs.filter(s => s.length > 1).map(s => s.slice()), rings = [];
    while (pool.length) {
      let cur = pool.pop();
      for (let guard = 0; guard < 600; guard++) {
        if (cur.length > 3 && key(cur[0]) === key(cur[cur.length - 1])) break;
        const end = key(cur[cur.length - 1]); let found = -1, rev = false;
        for (let i = 0; i < pool.length; i++) { const s = pool[i]; if (key(s[0]) === end) { found = i; break } if (key(s[s.length - 1]) === end) { found = i; rev = true; break } }
        if (found < 0) break; const s = pool.splice(found, 1)[0]; if (rev) s.reverse(); cur = cur.concat(s.slice(1));
      }
      if (cur.length > 3 && key(cur[0]) === key(cur[cur.length - 1])) rings.push(cur.slice(0, -1).map(pt));
    }
    return rings;
  };
  /** -> [{ outer, holes }] with every ring turned to area > 0 */
  function shapes(el) {
    let outers = [], inners = [];
    if (el.type === 'way') { if (!el.geometry || el.geometry.length < 4) return []; const g = el.geometry; if (g[0].lat !== g[g.length - 1].lat || g[0].lon !== g[g.length - 1].lon) return []; outers = [g.slice(0, -1).map(pt)] }
    else if (el.type === 'relation' && el.members) {
      const by = r => el.members.filter(m => m.type === 'way' && m.geometry && (m.role || 'outer') === r).map(m => m.geometry);
      outers = joinRings(by('outer')); inners = joinRings(by('inner'));
    } else return [];
    const fix = r => { if (area2(r) < 0) r.reverse(); return r };
    outers = outers.filter(r => r.length >= 3).map(fix); inners = inners.filter(r => r.length >= 3).map(fix);
    return outers.map(o => ({ outer: o, holes: inners.filter(h => inside(h[0][0], h[0][1], o)) }));
  }

  // ---------- buildings ----------
  const balmeEl = els.find(e => e.type === 'relation' && e.tags && e.tags.name === 'The Balme Library'); let enter = null;
  /** the level a building stands at on sloping ground: the average ground height round its footprint, and how deep the walls must go down on the low side */
  const footing = (outer, cx, cz) => {
    if (!terrain) return { pad: 0, skirt: 0 };
    const hs = [gY(cx, cz)]; for (let i = 0; i < outer.length; i++) { const a = outer[i], b = outer[(i + 1) % outer.length]; hs.push(gY(a[0], a[1]), gY((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) }
    const pad = hs.reduce((s, v) => s + v, 0) / hs.length; return { pad, skirt: Math.max(0, pad - Math.min(...hs)) + .35 };
  };
  let balmePad = 0;                                                              // the library has a floor to walk on, so the ground round it is levelled first
  if (terrain && balmeEl) { const sh = shapes(balmeEl)[0]; if (sh) { balmePad = footing(sh.outer, ...centroid(sh.outer)).pad; terrain.flatten(sh.outer, balmePad, 29) } }
  const buildings = [], labelSrc = [], stats = { buildings: 0, roads: 0, trees: 0, poles: 0, barriers: 0, failed: 0, tris: 0 };
  const CAMPUS = new Set(['university', 'dormitory', 'college', 'school', 'hospital', 'public', 'civic', 'government', 'church', 'mosque', 'chapel', 'cathedral', 'library', 'kindergarten', 'office', 'apartments', 'hotel', 'sports_hall', 'dormitory', 'religious']);
  const INFORMAL = new Set(['shed', 'kiosk', 'container', 'hut', 'garage', 'garages', 'roof', 'cabin', 'service', 'carport', 'static_caravan', 'toilets', 'construction']);
  const FLAT = new Set(['commercial', 'retail', 'industrial', 'warehouse', 'supermarket']);
  const LEVELS = { hospital: 3, apartments: 3, dormitory: 2, university: 2, college: 2, school: 2, office: 2, hotel: 2, library: 2, public: 2, civic: 2, government: 2 };
  function building(el) {
    const tags = el.tags, R = hash(el.id), R3 = hash(Number(el.id) + 77), t = tags.building;
    for (const sh of shapes(el)) {
      const { outer, holes } = sh, A = area2(outer) - holes.reduce((s, h) => s + area2(h), 0); if (A < 6) continue;
      const bx = obb(outer); if (!bx) continue;
      const informal = INFORMAL.has(t) || A < 28, campus = !informal && (CAMPUS.has(t) || (t === 'yes' && A > 160) || /university of ghana/i.test(tags.operator || '')), flat = tags['roof:shape'] === 'flat' || (!campus && FLAT.has(t) && A > 120) || tags['roof:material'] === 'concrete';
      let lv = parseFloat(tags['building:levels']); if (!(lv > 0)) lv = LEVELS[t] || (informal ? 1 : (t === 'commercial' || t === 'retail') && A > 400 ? 2 : A > 700 ? 2 : 1);
      let H = informal ? 2.7 : lv * 3.3 + .5; const hTag = parseFloat(tags.height); if (hTag > 0) H = hTag;
      const floors = informal ? 1 : Math.max(1, Math.round(H / 3.4));
      let wc = campus ? [.96 + R() * .03, .94 + R() * .03, .89 + R() * .03] : WALLS[(R() * WALLS.length) | 0];
      if (tags['building:colour']) { try { wc = toCol(tags['building:colour']) } catch { /* keep default */ } }
      const block = !informal && lv >= 3, [cx, cz] = centroid(outer), cell = cellOf(cx, cz), { pad, skirt } = el === balmeEl ? { pad: balmePad, skirt: 0 } : footing(outer, cx, cz), bars = !block && !informal && R3() < (campus ? .22 : .55), wb = bucket(cell, block ? 'block' : bars ? 'wall2' : 'wall'), top = flat || block ? H + .45 : H, PB = () => bucket(cell, 'plain');
      if (block && !tags['building:colour']) wc = toCol(['#f3ecd8', '#efe3c8', '#f0e6dc', '#e8efe9'][(R() * 4) | 0]);
      const base = campus && !block && R() < .6, PR = [.62, .17, .13];
      const band = base ? { h: 1.05, c: PR } : !informal && R3() < .85 ? { h: .5, c: [.5 + R3() * .12, .47 + R3() * .1, .42 + R3() * .1] } : null;                        // painted base band, or a plain concrete plinth
      LIFT = terrain ? () => pad : null; DRAPE = false;                          // the whole building is raised to its footing level
      const ring = (r, hole) => {
        const n = r.length;
        for (let i = 0; i < n; i++) {
          const a = r[i], b = r[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < .05) continue;
          const nn = hole ? [-dz / len, 0, dx / len] : [dz / len, 0, -dx / len], u1 = Math.max(1, Math.round(len / 3.4)), v1 = informal ? .8 : floors * top / H;
          const A0 = [a[0], -skirt, a[1]], B0 = [b[0], -skirt, b[1]], B1 = [b[0], top, b[1]], A1 = [a[0], top, a[1]], vs = -skirt * v1 / top;
          tri(wb, A0, B0, B1, nn, [0, vs], [u1, vs], [u1, v1], wc); tri(wb, A0, B1, A1, nn, [0, vs], [u1, v1], [0, v1], wc); addColl(cell, A0, B0, B1, A1);
          if (band) { const o = .03, ox = nn[0] * o, oz = nn[2] * o, hb = band.h; face(PB(), [[a[0] + ox, -skirt, a[1] + oz], [b[0] + ox, -skirt, b[1] + oz], [b[0] + ox, hb, b[1] + oz], [a[0] + ox, hb, a[1] + oz]], band.c, 2) }
          if (flat || block) { const o1 = .06, o2 = .3, y = top + .02; face(PB(), [[a[0] + nn[0] * o1, y, a[1] + nn[2] * o1], [b[0] + nn[0] * o1, y, b[1] + nn[2] * o1], [b[0] - nn[0] * o2, y, b[1] - nn[2] * o2], [a[0] - nn[0] * o2, y, a[1] - nn[2] * o2]], [.8, .78, .74], 2) }                 // parapet coping
        }
      };
      if (el === balmeEl && !tags['building:colour']) enter = { outer, holes, H, wc }; else { ring(outer, false); for (const h of holes) ring(h, true) }
      const kind = flat || block ? 'flat' : (campus || (!informal && R() < .5) || /roof_tiles|tile/.test(tags['roof:material'] || '')) && tags['roof:material'] !== 'metal' ? 'clay' : 'metal';
      const rb = bucket(cell, kind), rc0 = kind === 'metal' ? METALS[(R() * METALS.length) | 0] : kind === 'flat' ? [.62, .6, .58] : kRoof ? [.9 + R() * .1, .84 + R() * .14, .82 + R() * .14] : [.78 + R() * .12, .76 + R() * .12, .76 + R() * .12], wv = kind === 'clay' ? .72 + R3() * .28 : 1, rc = rc0.map(v => v * wv);                                          // older roofs are duller
      const fill = A / bx.A;
      if (flat || block) fillPoly(rb, outer, holes, H, rc, 3);
      else if (!holes.length && fill > .85) {                                      // a real hipped roof on the smallest rectangle round the footprint
        const o = informal ? .3 : .55, L = bx.hl + o, Wd = bx.hw + o, eave = H - .15, rise = Wd * (kind === 'metal' ? .22 : .42), rh = Math.max(bx.hl - bx.hw, 0);
        const Pt = (u, v, y) => [bx.cx + bx.ux * u + bx.vx * v, y, bx.cz + bx.uz * u + bx.vz * v], s = kind === 'metal' ? 1.5 : kind === 'clay' && kRoof ? 1.8 : 1;
        const c1 = Pt(-L, -Wd, eave), c2 = Pt(L, -Wd, eave), c3 = Pt(L, Wd, eave), c4 = Pt(-L, Wd, eave), r1 = Pt(-rh, 0, eave + rise), r2 = Pt(rh, 0, eave + rise);
        face(rb, [c1, c2, r2, r1], rc, s); face(rb, [c3, c4, r1, r2], rc, s); face(rb, [c2, c3, r2], rc, s); face(rb, [c4, c1, r1], rc, s);
        if (!informal) {                                                          // fascia board all round the eaves, a soffit under the overhang, and capped ridge and hips
          const fc = R3() < .65 ? [.92, .9, .85] : [.3, .2, .15], cs = [c1, c2, c3, c4], fy0 = eave - .2, fy1 = eave + .05, cap = kind === 'metal' ? [.55, .56, .58] : [rc[0] * .6, rc[1] * .52, rc[2] * .52], pbk = PB();
          for (let i = 0; i < 4; i++) { const p = cs[i], q = cs[(i + 1) % 4]; face(pbk, [[p[0], fy0, p[2]], [q[0], fy0, q[2]], [q[0], fy1, q[2]], [p[0], fy1, p[2]]], fc, 2) }
          face(pbk, cs.map(p => [p[0], fy0, p[2]]), [.9, .87, .82], 2);
          const strip = (p, q, w) => { const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2; face(rb, [[p[0] + nx, p[1] + .07, p[2] + nz], [q[0] + nx, q[1] + .07, q[2] + nz], [q[0] - nx, q[1] + .07, q[2] - nz], [p[0] - nx, p[1] + .07, p[2] - nz]], cap, 1) };
          if (rh > .05) strip(r1, r2, .32); strip(c1, r1, .26); strip(c2, r2, .26); strip(c3, r2, .26); strip(c4, r1, .26);
        }
      } else {                                                                    // odd shapes (wings, courtyards): a sloped border round every edge and a flat top
        const d = Math.min(2.2, bx.hw * .35), rise = d * .5, io = inset(outer, d, false), ih = holes.map(h => inset(h, d, true));
        const slope = (r, rr, hole) => { for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; face(rb, [[r[i][0], H, r[i][1]], [r[j][0], H, r[j][1]], [rr[j][0], H + rise, rr[j][1]], [rr[i][0], H + rise, rr[i][1]]], rc, 1) } };
        slope(outer, io); holes.forEach((h, i) => slope(h, ih[i])); fillPoly(rb, io, ih, H + rise, rc, kind === 'clay' && kRoof ? 1.8 : 1);
      }
      buildings.push({ el, outer, holes, H, cx, cz, A, bx, name: tags.name, campus, informal, flat, block, floors, pad });
      stats.buildings++;
    }
  }
  for (const el of els) if ((el.type === 'way' || el.type === 'relation') && el.tags && el.tags.building) { try { building(el) } catch (e) { stats.failed++; if (stats.failed < 4) console.warn('building failed', el.id, e) } finally { LIFT = groundLift; DRAPE = !!terrain } }

  // ---------- roads, paths, water, ground patches ----------
  const wayPts = el => el.geometry.map(pt);
  /** cut a polyline into pieces of at most `maxLen` metres, so something laid along it can follow the slope */
  const refine = (pts, maxLen) => {
    if (!terrain) return pts; const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLen)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]) }
    return out;
  };
  function ribbon(mat, pts, w, y, scale) {
    pts = refine(pts, 8); const n = pts.length; if (n < 2) return; const L = [], Rr = []; let dist = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(n - 1, i + 1)]; let e1x = b[0] - a[0], e1z = b[1] - a[1], e2x = c[0] - b[0], e2z = c[1] - b[1]; const l1 = Math.hypot(e1x, e1z), l2 = Math.hypot(e2x, e2z);
      if (!l1) { e1x = e2x; e1z = e2z } else { e1x /= l1; e1z /= l1 } if (!l2) { e2x = e1x; e2z = e1z } else { e2x /= l2; e2z /= l2 }
      const n1x = -e1z, n1z = e1x, n2x = -e2z, n2z = e2x, k = Math.min(2.2, 1 / Math.max(.45, 1 + n1x * n2x + n1z * n2z)), ox = (n1x + n2x) * k * w / 2, oz = (n1z + n2z) * k * w / 2;
      L.push([b[0] + ox, y, b[1] + oz]); Rr.push([b[0] - ox, y, b[1] - oz]);
    }
    const drape = DRAPE; DRAPE = false;                                        // the strip is cut along its length (refine) and tilts across it, so no further cutting
    for (let i = 0; i < n - 1; i++) {
      const d0 = dist / scale; dist += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); const d1 = dist / scale, v = w / scale, b = bucket(cellOf(pts[i][0], pts[i][1]), mat);
      tri(b, L[i], Rr[i], Rr[i + 1], [0, 1, 0], [d0, 0], [d0, v], [d1, v]); tri(b, L[i], Rr[i + 1], L[i + 1], [0, 1, 0], [d0, 0], [d1, v], [d1, 0]);
    }
    DRAPE = drape;
  }
  function dashes(pts) {                                                         // a broken white centre line on the main roads
    let carry = 0; const len = 1.8, gap = 4.2;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .1) continue; const ux = dx / l, uz = dz / l, bk = bucket(cellOf(a[0], a[1]), 'paint');
      for (let s = carry; s < l; s += len + gap) { const e = Math.min(l, s + len); if (e - s < .6) continue; const p = [a[0] + ux * s, a[1] + uz * s], q = [a[0] + ux * e, a[1] + uz * e], hw = .08;
        const A0 = [p[0] - uz * hw, .035, p[1] + ux * hw], A1 = [p[0] + uz * hw, .035, p[1] - ux * hw], B1 = [q[0] + uz * hw, .035, q[1] - ux * hw], B0 = [q[0] - uz * hw, .035, q[1] + ux * hw]; face(bk, [A0, A1, B1, B0], WHITE, 1) }
      carry = ((carry - l) % (len + gap) + (len + gap)) % (len + gap);
    }
  }
  const roadSegs = [], areas = [], parkingAreas = [];                                                              // for the spawn point and the tree map
  for (const el of els) {
    if (el.type !== 'way' || !el.tags || !el.geometry) continue; const t = el.tags;
    if (t.highway && !t.area) {
      const cls = t.highway.replace('_link', ''), def = HW[cls]; if (!def) continue; let [w, kind] = def; const tw = parseFloat(t.width); if (tw > 0) w = tw;
      if (kind === 'a1' || kind === 'a2' || kind === 'a3') { if (DIRT.has(t.surface)) kind = 'dirt'; else if (PAVE.has(t.surface)) kind = 'pave' }
      const pts = wayPts(el); if (kind === 'a1' || kind === 'a2' || kind === 'a3') ribbon('dirt', pts, w + 2.8, 0, 3);       // red earth shoulders
      ribbon(kind, pts, w, .02, kind === 'dirt' ? 3 : kind === 'pave' ? 1.5 : 2.6); stats.roads++;
      if (kind === 'a1' && w >= 7) dashes(pts);
      roadSegs.push({ pts, w, kind, cls, ck: def[1], name: t.name });
    } else if (t.waterway) { const pts = wayPts(el), w = t.waterway === 'river' ? 6 : t.waterway === 'stream' ? 2.4 : 1.6; ribbon('water', pts, w, .01, 6) }
    else if (t.natural === 'water' || t.water || t.landuse === 'reservoir') { const sh = shapes(el); for (const s of sh) { fillPoly(bucket(cellOf(...centroid(s.outer)), 'water'), s.outer, s.holes, .012, WHITE, 6); areas.push(s.outer) } }
    else if (t.leisure === 'pitch' || t.leisure === 'track') { for (const s of shapes(el)) { fillPoly(bucket(cellOf(...centroid(s.outer)), t.leisure === 'track' ? 'track' : 'pitch'), s.outer, s.holes, .02, WHITE, 6); areas.push(s.outer) } }
    else if (['commercial', 'industrial', 'construction', 'brownfield', 'retail', 'farmyard', 'quarry', 'garages'].includes(t.landuse)) { for (const s of shapes(el)) fillPoly(bucket(cellOf(...centroid(s.outer)), 'bare'), s.outer, s.holes, .006, WHITE, 3) }
    else if (t.amenity === 'parking' || (t.highway && t.area === 'yes')) { for (const s of shapes(el)) { fillPoly(bucket(cellOf(...centroid(s.outer)), t.amenity === 'parking' ? 'a3' : 'pave'), s.outer, s.holes, .008, WHITE, t.amenity === 'parking' ? 2.6 : 1.5); areas.push(s.outer); if (t.amenity === 'parking' && s.outer.length >= 4) parkingAreas.push({ outer: s.outer }) } }
  }

  // ---------- walls, fences and gates ----------
  const BAR = { wall: 2.1, retaining_wall: .9, fence: 1.7, gate: 1.6, hedge: 1.1, city_wall: 3, guard_rail: .8, chain: .8, wire_fence: 1.8 };
  for (const el of els) {
    if (el.type !== 'way' || !el.tags || !el.tags.barrier || !el.geometry) continue; const h = BAR[el.tags.barrier]; if (!h) continue; const pts = refine(wayPts(el), 6), solid = el.tags.barrier === 'wall' || el.tags.barrier === 'retaining_wall' || el.tags.barrier === 'city_wall', th = solid ? .28 : .08;
    const wb = bucket(cellOf(pts[0][0], pts[0][1]), 'plain'), col = solid ? [.9, .86, .78] : [.25, .27, .3];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .1) continue; const nx = -dz / l * th / 2, nz = dx / l * th / 2;
      const q = (s, y) => [(s ? b : a)[0], y, (s ? b : a)[1]];
      for (const k of [1, -1]) { const o = [nx * k, 0, nz * k], f = (s, y) => { const p = q(s, y); return [p[0] + o[0], y, p[2] + o[2]] }; face(wb, [f(0, 0), f(1, 0), f(1, h), f(0, h)], col, 3) }
      const tp = (s, k) => { const p = q(s, h); return [p[0] + nx * k, h, p[2] + nz * k] }; face(wb, [tp(0, 1), tp(1, 1), tp(1, -1), tp(0, -1)], col, 3);
      P.box((a[0] + b[0]) / 2, h / 2 + gY((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), (a[1] + b[1]) / 2, l / 2, h / 2 + Math.abs(gY(b[0], b[1]) - gY(a[0], a[1])) / 2, Math.max(th, .16) / 2, Math.atan2(-dz, dx)); stats.barriers++;
    }
  }

  // ---------- poles (instanced) and wires ----------
  const poleNodes = els.filter(e => e.type === 'node' && e.tags && (e.tags.power === 'pole' || e.tags.power === 'tower' || e.tags.power === 'portal')), poleGeo = new THREE.CylinderGeometry(.1, .15, 9, 7).translate(0, 4.5, 0);
  if (poleNodes.length) {
    const im = new THREE.InstancedMesh(poleGeo, std({ color: 0x5b5247, roughness: .95 }), poleNodes.length), m4 = new THREE.Matrix4(); im.castShadow = true;
    poleNodes.forEach((e, i) => { const [x, z] = pt(e), g = gY(x, z); im.setMatrixAt(i, m4.makeTranslation(x, g, z)); world.createCollider(RAPIER.ColliderDesc.cylinder(4.5, .14).setTranslation(x, 4.5 + g, z), statics) }); im.frustumCulled = false; group.add(im); stats.poles = poleNodes.length;
  }
  const wirePts = []; for (const el of els) if (el.type === 'way' && el.tags && (el.tags.power === 'line' || el.tags.power === 'minor_line') && el.geometry) { const p = wayPts(el); for (let i = 0; i < p.length - 1; i++) wirePts.push(p[i][0], 8.6 + gY(p[i][0], p[i][1]), p[i][1], p[i + 1][0], 8.6 + gY(p[i + 1][0], p[i + 1][1]), p[i + 1][1]) }
  if (wirePts.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3)); const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x15151a })); l.frustumCulled = false; group.add(l) }

  // ---------- street furniture (bus shelters at the mapped bus stops, benches, bins, fountains, signals), zebra crossings, road edge lines ----------
  M.prop = std({ vertexColors: true, roughness: .65, metalness: .2, side: THREE.DoubleSide });
  const nearSeg = (x, z, kinds) => {
    let best = null;
    for (const r of roadSegs) { if (kinds && !kinds.includes(r.kind)) continue; const q = r.pts;
      for (let i = 0; i < q.length - 1; i++) { const a = q[i], b = q[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
        if (!best || d < best.d) { const l = Math.sqrt(l2); best = { d, px, pz, tx: dx / l, tz: dz / l, w: r.w, kind: r.kind } } } }
    return best;
  };
  /** an oriented box into the 'prop' bucket: centre, full sizes, yaw (local +z points to world (sin yaw, cos yaw)) */
  const boxF = (bk, cx, cy, cz, sx, sy, sz, yaw, col) => {
    const c = Math.cos(yaw), sn = Math.sin(yaw), P3 = (x, y, z) => [cx + x * c + z * sn, cy + y, cz - x * sn + z * c], N = (x, z) => [x * c + z * sn, 0, -x * sn + z * c], hx = sx / 2, hy = sy / 2, hz = sz / 2, V = q => P3(q[0] * hx, q[1] * hy, q[2] * hz);
    const F = (n, q) => { tri(bk, V(q[0]), V(q[1]), V(q[2]), n, [0, 0], [1, 0], [1, 1], col); tri(bk, V(q[0]), V(q[2]), V(q[3]), n, [0, 0], [1, 1], [0, 1], col) };
    F(N(0, 1), [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]); F(N(0, -1), [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]); F(N(1, 0), [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]);
    F(N(-1, 0), [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]); F([0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]);
  };
  const prism = (bk, cx, y0, cz, r, h, n, col) => {                                                    // an upright n-sided column
    const A = k => [cx + Math.cos(k / n * 6.2832) * r, cz + Math.sin(k / n * 6.2832) * r];
    for (let k = 0; k < n; k++) { const a = A(k), b = A(k + 1), m = (k + .5) / n * 6.2832, nn = [Math.cos(m), 0, Math.sin(m)]; tri(bk, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y0 + h, b[1]], nn, [0, 0], [1, 0], [1, 1], col); tri(bk, [a[0], y0, a[1]], [b[0], y0 + h, b[1]], [a[0], y0 + h, a[1]], nn, [0, 0], [1, 1], [0, 1], col); tri(bk, [cx, y0 + h, cz], [a[0], y0 + h, a[1]], [b[0], y0 + h, b[1]], [0, 1, 0], [0, 0], [1, 0], [1, 1], col) }
  };
  const GREY = [.5, .52, .55], WOOD = [.5, .33, .19];
  const facing = (x, z, kinds) => { const q = nearSeg(x, z, kinds); return q ? { q, yaw: Math.atan2(q.px - x, q.pz - z) } : null };
  const furn = { stops: 0, crossings: 0, benches: 0 }, spots = { stops: [], parking: parkingAreas };                            // spots: where people wait (for the students)
  const bench = (pk, x, z, yaw) => { boxF(pk, x, .45, z, 1.7, .07, .45, yaw, WOOD); boxF(pk, x - Math.cos(yaw) * 0 - Math.sin(yaw) * .2, .75, z - Math.cos(yaw) * .2, 1.7, .4, .05, yaw, WOOD); for (const sd of [-.75, .75]) boxF(pk, x + Math.cos(yaw) * sd, .22, z - Math.sin(yaw) * sd, .08, .44, .4, yaw, GREY); furn.benches++ };
  for (const e of els) {
    if (e.type !== 'node' || !e.tags) continue; const t = e.tags, [x, z] = pt(e), pk = bucket(cellOf(x, z), 'prop');
    if (t.highway === 'bus_stop') {
      const f = facing(x, z, ['a1', 'a2', 'a3']); if (!f || f.q.d > 14) continue; const { q } = f, side = Math.sign((x - q.px) * -q.tz + (z - q.pz) * q.tx) || 1, off = q.w / 2 + 2.6;
      const sx = q.px + -q.tz * side * off, sz = q.pz + q.tx * side * off, yaw = Math.atan2(q.px - sx, q.pz - sz), c = Math.cos(yaw), sn = Math.sin(yaw), at = (lx, lz) => [sx + lx * c + lz * sn, sz - lx * sn + lz * c];
      if (t.shelter === 'yes' || hash(e.id)() < .55) {
        boxF(pk, sx, 2.45, sz, 3, .1, 1.6, yaw, [.2, .38, .55]); for (const [lx, lz] of [[-1.4, -.7], [1.4, -.7], [-1.4, .7], [1.4, .7]]) { const [px2, pz2] = at(lx, lz); boxF(pk, px2, 1.2, pz2, .08, 2.4, .08, yaw, GREY) }
        const [bx2, bz2] = at(0, -.72); boxF(pk, bx2, 1.3, bz2, 3, 1.9, .04, yaw, [.62, .78, .86]); const [qx, qz] = at(0, -.4); boxF(pk, qx, .45, qz, 2.3, .06, .42, yaw, WOOD); for (const lx of [-.9, .9]) { const [lx2, lz2] = at(lx, -.4); boxF(pk, lx2, .22, lz2, .06, .44, .3, yaw, GREY) }
        P.box(bx2, 1 + gY(bx2, bz2), bz2, 1.5, 1, .1, yaw); }
      const [px3, pz3] = at(2, .9); boxF(pk, px3, 1.4, pz3, .06, 2.8, .06, yaw, GREY); boxF(pk, px3, 2.55, pz3, .55, .5, .05, yaw, [.95, .76, .08]); furn.stops++; spots.stops.push([sx, sz, yaw]);
    } else if (t.highway === 'crossing' || t.railway === 'crossing') {
      const q = nearSeg(x, z, ['a1', 'a2', 'a3']); if (!q || q.d > q.w / 2 + 1.5 || q.w < 5) continue; const nx = -q.tz, nz = q.tx, hw = q.w / 2 - .5, pb = bucket(cellOf(q.px, q.pz), 'paint');
      for (let k = -4; k <= 4; k++) { const cx0 = q.px + q.tx * k * .95, cz0 = q.pz + q.tz * k * .95, d = .24, y = .035; face(pb, [[cx0 + nx * hw - q.tx * d, y, cz0 + nz * hw - q.tz * d], [cx0 - nx * hw - q.tx * d, y, cz0 - nz * hw - q.tz * d], [cx0 - nx * hw + q.tx * d, y, cz0 - nz * hw + q.tz * d], [cx0 + nx * hw + q.tx * d, y, cz0 + nz * hw + q.tz * d]], WHITE, 1) } furn.crossings++;
    } else if (t.amenity === 'bench') { const f = facing(x, z); bench(pk, x, z, f ? f.yaw : 0) }
    else if (t.amenity === 'waste_basket') { prism(pk, x, 0, z, .24, .8, 8, [.16, .32, .2]) }
    else if (t.amenity === 'fountain') { prism(pk, x, 0, z, 2.2, .45, 18, [.78, .76, .7]); prism(pk, x, .44, z, 1.95, .03, 18, [.2, .42, .5]); prism(pk, x, .3, z, .3, 1.4, 8, [.72, .7, .65]) }
    else if (t.highway === 'traffic_signals') { boxF(pk, x, 2.6, z, .12, 5.2, .12, 0, GREY); boxF(pk, x, 4.9, z, .3, 1, .28, 0, [.1, .1, .1]); boxF(pk, x, 5.2, z + .15, .16, .16, .02, 0, [.9, .1, .08]); boxF(pk, x, 4.9, z + .15, .16, .16, .02, 0, [.95, .7, .1]); boxF(pk, x, 4.6, z + .15, .16, .16, .02, 0, [.1, .8, .25]) }
    else if (t.barrier === 'bollard') prism(pk, x, 0, z, .09, .9, 6, [.85, .85, .8]);
  }
  for (const r of roadSegs) {                                                                          // benches and bins along the paved walkways, and white edge lines on the main roads
    if (r.kind === 'pave' && r.w >= 1.8) { let carry = 40 + (r.pts[0][0] * 7 | 0) % 40;
      for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .1) continue; const ux = dx / l, uz = dz / l;
        for (let d = carry; d < l; d += 85) { const sd = Math.floor(d / 85 + a[0]) % 2 ? 1 : -1, x = a[0] + ux * d - uz * sd * (r.w / 2 + 1.1), z = a[1] + uz * d + ux * sd * (r.w / 2 + 1.1); bench(bucket(cellOf(x, z), 'prop'), x, z, Math.atan2(uz * sd, -ux * sd)); }
        carry = ((carry - l) % 85 + 85) % 85 } }
    if (r.kind === 'a1' && r.w >= 7) for (const sd of [-1, 1]) { const q = r.pts, o = q.map((p, i) => { const a = q[Math.max(0, i - 1)], c = q[Math.min(q.length - 1, i + 1)], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1; return [p[0] - dz / l * sd * (r.w / 2 - .35), p[1] + dx / l * sd * (r.w / 2 - .35)] }); ribbon('paint', o, .12, .035, 1) }
  }
  stats.furniture = furn;

  // ---------- the Balme Library: real openings, an enterable ground floor ----------
  let interior = null;
  if (enter) {
    say('Building the Balme Library interior…');
    const ig = new THREE.Group(); ig.position.y = balmePad; group.add(ig);                                // everything inside is made at "floor 0" and carried up to the footing level
    const Pi = { ...P, box: (x, y, z, ...r) => P.box(x, y + balmePad, z, ...r) };
    LIFT = terrain ? () => balmePad : null; DRAPE = false;
    try { interior = await buildInterior({ M, std, pm, toCol, bucket, tri, fillPoly, addColl, cellOf, inside, inset, boxF, group: ig, P: Pi, ...enter, textTex, kFloor, kCeil, kWood, kPlaster, ent: { x: 0, z: 0 } }) } catch (err) { console.error('INTERIOR FAIL', err) }
    LIFT = groundLift; DRAPE = !!terrain;
  }

  buildClutter({ buildings, group, hash, inside, cellOf, stats, ground: gY });

  // ---------- ground ----------
  if (terrain) terrain.build(group, M.ground, P, stats);                          // real hills: chunked mesh + Rapier heightfield
  else {
    const gw = bx1 - bx0 + 400, gh = bz1 - bz0 + 400, gcx = (bx0 + bx1) / 2, gcz = (bz0 + bz1) / 2, gg = new THREE.PlaneGeometry(gw, gh), guv = gg.attributes.uv;
    for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * gw / 3, guv.getY(i) * gh / 3); gg.rotateX(-Math.PI / 2); gg.translate(gcx, 0, gcz);
    const ground = new THREE.Mesh(gg, M.ground); ground.receiveShadow = true; group.add(ground);
    P.box(gcx, -.5, gcz, gw / 2, .5, gh / 2);
  }
  stats.terrain = terrain ? { rows: terrain.rows, cols: terrain.cols, step: +terrain.step.toFixed(1), min: +terrain.min.toFixed(1), max: +terrain.max.toFixed(1) } : 'flat';

  // ---------- flush buckets to meshes and wall colliders ----------
  for (const b of buckets.values()) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (M[b.mat].vertexColors) g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, M[b.mat]); m.castShadow = ['wall', 'wall2', 'block', 'clay', 'metal', 'flat', 'plain', 'prop', 'iwall'].includes(b.mat); m.receiveShadow = true; group.add(m); stats.tris += b.p.length / 9; (stats.trisBy ||= {})[b.mat] = (stats.trisBy[b.mat] || 0) + b.p.length / 9;
  }
  for (const k of coll.values()) world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(k.v), new Uint32Array(k.i)), statics);

  // ---------- landmarks ----------
  const balme = els.find(e => e.tags && e.tags.name === 'The Balme Library'), bb = balme && buildings.find(b => b.el === balme);
  if (bb) {                                                                           // the clock tower over the main entrance hall (position approximate: the middle of the footprint)
    const { bx } = bb, y0 = bb.H + bb.pad, rot = Math.atan2(-bx.uz, bx.ux), mt = std({ map: T.stucco(), roughness: .9 }), roofs = std(pm(kRoof, { map: clayT, roughness: .72 }, 1));
    const tier = (w, h, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mt); m.position.set(bb.cx, y + h / 2, bb.cz); m.rotation.y = rot; m.castShadow = true; group.add(m) };
    tier(5.2, 12, y0 - 1); tier(5.8, .5, y0 + 11); tier(4.4, 3.2, y0 + 11.5);
    [[6.4, 1.6, y0 + 14.7], [5, 1.5, y0 + 16.3], [3.4, 1.4, y0 + 17.8]].forEach(([w, h, y]) => { const g = new THREE.ConeGeometry(w * .72, h, 4, 1); g.rotateY(Math.PI / 4); const m = new THREE.Mesh(g, roofs); m.position.set(bb.cx, y + h / 2, bb.cz); m.rotation.y = rot; m.castShadow = true; group.add(m) });
    const ck = std({ map: clockTex(), roughness: .6 }); for (let k = 0; k < 4; k++) { const p = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), ck), a = rot + k * Math.PI / 2; p.position.set(bb.cx + Math.sin(a) * 2.63, y0 + 8, bb.cz + Math.cos(a) * 2.63); p.rotation.y = a; group.add(p) }
    P.box(bb.cx, y0 + 5, bb.cz, 2.6, 6, 2.6, rot);
  }
  // sign wall beside the Main Entrance road: black granite, clay-tile coping, gold lettering
  let spawn = { x: 0, y: gY(0, 0), z: 0 }, heading = 0;
  {
    const target = bb ? [bb.cx, bb.cz] : [-500, -200]; let best = null;
    for (const r of roadSegs) if (['a1', 'a2'].includes(r.kind)) for (const p of r.pts) { const d = Math.hypot(p[0], p[1]); if (d < 90 && (!best || d < best.d) && !buildings.some(b => Math.abs(b.cx - p[0]) < 40 && Math.abs(b.cz - p[1]) < 40 && b.outer.length && inside(p[0], p[1], b.outer))) best = { d, p, r } }
    const sp = best ? best.p : [0, 0]; spawn = { x: sp[0], y: gY(sp[0], sp[1]), z: sp[1] }; heading = Math.atan2(target[0] - sp[0], target[1] - sp[1]);
    const lf = [Math.cos(heading), -Math.sin(heading)], sx = sp[0] - lf[0] * 9 + Math.sin(heading) * 6, sz = sp[1] - lf[1] * 9 + Math.cos(heading) * 6, yaw = Math.atan2(lf[0], lf[1]);     // right of the road, facing across it
    const granite = std({ color: 0x14171b, roughness: .22, metalness: .25 }), gm = new THREE.Mesh(new THREE.BoxGeometry(9, 1.7, .5), granite), cap = new THREE.Mesh(new THREE.BoxGeometry(9.5, .35, 1), std({ map: clayTex(), roughness: .72 }));
    const letters = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.1), new THREE.MeshStandardMaterial({ map: textTex('UNIVERSITY OF GHANA', 1024, 148, '700 96px Georgia, serif', '#d9b24a', null), transparent: true, roughness: .35, metalness: .6 }));
    const sign = new THREE.Group(); gm.position.y = .85; cap.position.y = 1.88; letters.position.set(0, .95, .26); sign.add(gm, cap, letters); const sg = gY(sx, sz); sign.position.set(sx, sg, sz); sign.rotation.y = yaw; gm.castShadow = true; group.add(sign);
    P.box(sx, .85 + sg, sz, 4.5, .85, .3, yaw);
  }

  // ---------- trees: the mapped ones, plus shade trees on every bit of ground nothing else uses ----------
  const CS = 5, gx = Math.ceil((bx1 - bx0) / CS), gz = Math.ceil((bz1 - bz0) / CS), occ = new Uint8Array(gx * gz), ci = (x, z) => Math.floor((x - bx0) / CS) + Math.floor((z - bz0) / CS) * gx;
  const mark = (x, z, r) => { for (let dx = -r; dx <= r; dx += CS) for (let dz = -r; dz <= r; dz += CS) { const px = x + dx, pz = z + dz; if (px >= bx0 && px < bx1 && pz >= bz0 && pz < bz1) occ[ci(px, pz)] = 1 } };
  for (const b of buildings) { const q = b.bx; for (let u = -q.hl - 2; u <= q.hl + 2.01; u += CS * .8) for (let v = -q.hw - 2; v <= q.hw + 2.01; v += CS * .8) mark(q.cx + q.ux * u + q.vx * v, q.cz + q.uz * u + q.vz * v, 0) }
  for (const r of areas) { const xs = r.map(p => p[0]), zs = r.map(p => p[1]); for (let x = Math.min(...xs); x <= Math.max(...xs); x += CS) for (let z = Math.min(...zs); z <= Math.max(...zs); z += CS) if (inside(x, z, r)) mark(x, z, 0) }
  for (const r of roadSegs) for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s <= l; s += CS / 2) mark(a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l, r.w / 2 + 1.5) }
  const R = rng(77), trees = new Map(), hashT = new Map(); let nTrees = 0;
  const addTree = (x, z, s, c, type = 0) => { const k = cellOf(x, z); (trees.get(k) || trees.set(k, [[], [], [], []]).get(k))[type].push([x, z, s, c]); if (type > 2) return; const hk = Math.floor(x / 40) + ',' + Math.floor(z / 40); (hashT.get(hk) || hashT.set(hk, []).get(hk)).push({ x, z, r: [.3, .5, .22][type] * s, col: null }); nTrees++ };
  for (const e of els) if (e.type === 'node' && e.tags && e.tags.natural === 'tree') { const [x, z] = pt(e); addTree(x, z, 1.3, .95, 1) }
  for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) if (!occ[i + j * gx] && R() < .04) { const k = R(); addTree(bx0 + (i + R()) * CS, bz0 + (j + R()) * CS, .8 + R() * .7, .85 + R() * .3, k < .13 ? 2 : k < .5 ? 1 : 0) }
  {                                                                                // ornamental shrubs along the walls of campus buildings (not on roads or paths)
    const rocc = new Uint8Array(gx * gz); let nShrubs = 0;
    for (const r of roadSegs) for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), rr = r.w / 2 + 1.2; for (let q = 0; q <= l; q += CS / 2) { const x = a[0] + (b[0] - a[0]) * q / (l || 1), z = a[1] + (b[1] - a[1]) * q / (l || 1); for (let dx = -rr; dx <= rr; dx += CS / 2) for (let dz = -rr; dz <= rr; dz += CS / 2) { const px = x + dx, pz = z + dz; if (px >= bx0 && px < bx1 && pz >= bz0 && pz < bz1) rocc[ci(px, pz)] = 1 } } }
    for (const b of buildings) {
      if (!b.campus && b.A < 90) continue; const R2 = hash(b.el.id), ring = b.outer, n = ring.length;
      for (let i = 0; i < n; i++) { const a = ring[i], c = ring[(i + 1) % n], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 6) continue; const nx = dz / l, nz = -dx / l;
        for (let d = 2.5; d < l - 1.5; d += 4.2) { if (R2() > .45) continue; const x = a[0] + dx / l * d + nx * 1.4, z = a[1] + dz / l * d + nz * 1.4; if (x < bx0 || x >= bx1 || z < bz0 || z >= bz1 || rocc[ci(x, z)] || (interior && interior.doors.some(q => Math.hypot(q.x - x, q.z - z) < 3.8))) continue; addTree(x, z, .8 + R2() * .7, .85 + R2() * .3, 3); nShrubs++ } }
    }
    stats.shrubs = nShrubs;
  }
  {
    const part = (g, col) => { const q = g.index ? g.toNonIndexed() : g.clone(), c = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) { c[i] = col[0]; c[i + 1] = col[1]; c[i + 2] = col[2] } q.setAttribute('color', new THREE.BufferAttribute(c, 3)); return q };
    const blob = (x, y, z, r, sy, col, d = 1) => part(new THREE.IcosahedronGeometry(r, d).scale(1, sy, 1).translate(x, y, z), toCol(col));
    const Rc = rng(5), eu = new THREE.Euler();
    const crown = (cx, cy, cz, rx, ry, n, size, col) => {                         // leaf cards on an ellipsoid shell, normals pointing outwards so the crown shades like one soft mass
      const out = []; for (let i = 0; i < n; i++) {
        const u = Rc() * 2 - 1, th = Rc() * 6.283, rr = Math.sqrt(1 - u * u), d = new THREE.Vector3(rr * Math.cos(th), u * .8, rr * Math.sin(th)), k = .55 + Rc() * .45;
        const g = new THREE.PlaneGeometry(size * (.8 + Rc() * .5), size * (.8 + Rc() * .5)).toNonIndexed(); eu.set((Rc() - .5) * 1.6, Rc() * 3.14, (Rc() - .5) * 1.6); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(eu)); g.translate(cx + d.x * rx * k, cy + d.y * ry * k, cz + d.z * rx * k);
        const nn = g.attributes.normal, nv = d.clone().normalize(); for (let j = 0; j < nn.count; j++) nn.setXYZ(j, nv.x, nv.y, nv.z); out.push(part(g, col));
      } return out;
    };
    const bark = kBark ? toCol('#d7c2a8') : toCol('#4a3626'), B = g => ({ g }), Lf = g => ({ g, leaf: true });
    const G = (...ps) => ({ geo: mergeGeometries([mergeGeometries(ps.filter(q => !q.leaf).map(q => q.g), false), mergeGeometries(ps.filter(q => q.leaf).map(q => q.g), false)], true), mats: [barkM, leafM] });   // two draw groups per tree: wood and foliage
    const leafM = std({ map: leafTex(), vertexColors: true, alphaTest: .45, alphaToCoverage: true, roughness: .8, side: THREE.DoubleSide }), barkM = std(pm(kBark, { vertexColors: true, roughness: .95, side: THREE.DoubleSide }, 1));
    const round = G(B(part(new THREE.CylinderGeometry(.18, .32, 4.2, 6).translate(0, 2.1, 0), bark)), B(blob(0, 6.2, 0, 1.7, .7, '#557d30', 1)), ...crown(0, 6.3, 0, 3.0, 2.4, 30, 2.8, toCol('#a8c866')).map(Lf), ...crown(1.9, 5.4, .7, 2.0, 1.6, 12, 2.4, toCol('#b4d06e')).map(Lf), ...crown(-1.8, 5.6, -.8, 2.0, 1.6, 12, 2.4, toCol('#98bc5c')).map(Lf));
    const rain = G(                                                               // a big old shade tree with a thick forked trunk and a wide flat crown, like the ones along the avenues
      B(part(new THREE.CylinderGeometry(.34, .6, 6.2, 7).translate(0, 3.1, 0), bark)), B(part(new THREE.CylinderGeometry(.22, .34, 3, 6).translate(0, 7.6, 0), bark)),
      B(blob(0, 9.3, 0, 2.6, .3, '#557d30', 1)), ...[[0, 10, 0, 5], [4.6, 9, 1.6, 3.8], [-4.8, 9.2, -1, 3.9], [1.4, 8.8, -4.6, 3.6], [-1.2, 9, 4.6, 3.5]].flatMap(([x, y, z, r]) => crown(x, y, z, r, r * .42, 26, 3.1, toCol('#a2c460')).map(Lf)));
    const fr = []; for (let k = 0; k < 9; k++) {                                   // a royal palm: tall pale trunk and a crown of arching fronds
      const a = k / 9 * Math.PI * 2, pos = [], nn = [], cc = [], seg = 5, col = toCol(k % 2 ? '#4a8334' : '#3f7a2e');
      for (let i = 0; i <= seg; i++) { const t = i / seg, w = .55 * (1 - t * .55), y = 12.9 + 1.5 * Math.sin(t * 1.5) - 2.8 * t * t, r = 5 * t; for (const sd of [-1, 1]) { pos.push(Math.cos(a) * r - Math.sin(a) * w * sd, y, Math.sin(a) * r + Math.cos(a) * w * sd); nn.push(0, 1, 0); cc.push(...col) } }
      const idx = []; for (let i = 0; i < seg; i++) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2) }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); g.setIndex(idx); fr.push(g.toNonIndexed());
    }
    const tc = kPalm ? toCol('#d9cdbd') : toCol('#bdb7a6'), uv0 = g => { g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g };
    const palmTrunkM = std(pm(kPalm, { vertexColors: true, roughness: .9, side: THREE.DoubleSide }, 1)), frondM = std({ vertexColors: true, roughness: .8, side: THREE.DoubleSide });
    const palm = { geo: mergeGeometries([mergeGeometries([part(new THREE.CylinderGeometry(.17, .27, 12, 7).translate(0, 6, 0), tc), part(new THREE.CylinderGeometry(.22, .22, 1.5, 7).translate(0, 12.6, 0), tc)], false), mergeGeometries(fr.map(uv0), false)], true), mats: [palmTrunkM, frondM] };
    const shrub = G(B(blob(0, .3, 0, .5, .6, '#3d5f26', 0)), ...crown(0, .55, 0, .8, .5, 16, .85, toCol('#a2c460')).map(Lf));
    const types = [round, rain, palm, shrub], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    for (const lists of trees.values()) lists.forEach((list, ty) => {
      if (!list.length) return; const im = new THREE.InstancedMesh(types[ty].geo, types[ty].mats, list.length);
      list.forEach(([x, z, s, k], i) => { e.set(0, R() * 6.28, 0); q.setFromEuler(e); m4.compose(v.set(x, gY(x, z), z), q, sc.set(s, s * (.9 + R() * .25), s)); im.setMatrixAt(i, m4); im.setColorAt(i, c.setRGB(k, k * (.95 + R() * .1), k * .9)) });
      im.instanceMatrix.needsUpdate = true; im.castShadow = true; im.receiveShadow = false; if (im.computeBoundingSphere) im.computeBoundingSphere(); else im.frustumCulled = false; group.add(im);
    });
    stats.trees = nTrees;
  }

  // ---------- street lights along the main roads (tall grey poles with a lamp arm over the carriageway) ----------
  {
    const lights = [], gpart = (g, col) => { const q = g.index ? g.toNonIndexed() : g.clone(), cc = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < cc.length; i += 3) { cc[i] = col[0]; cc[i + 1] = col[1]; cc[i + 2] = col[2] } q.setAttribute('color', new THREE.BufferAttribute(cc, 3)); q.deleteAttribute('uv'); return q };
    let side = 1;
    for (const r of roadSegs) if (r.kind === 'a1') { let carry = 15; for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .1) continue; for (let t = carry; t < l; t += 34) { const nx = -dz / l * side, nz = dx / l * side, off = r.w / 2 + 2.2; lights.push([a[0] + dx * t / l + nx * off, a[1] + dz * t / l + nz * off, Math.atan2(nz, -nx)]); side = -side } carry = (carry - l) % 34; if (carry < 0) carry += 34 } }
    if (lights.length) {
      const gc = toCol('#a5abb0'), lamp = mergeGeometries([gpart(new THREE.CylinderGeometry(.06, .1, 8.6, 6).translate(0, 4.3, 0), gc), gpart(new THREE.BoxGeometry(2.3, .09, .09).translate(1.1, 8.55, 0), gc), gpart(new THREE.BoxGeometry(.7, .12, .3).translate(2.2, 8.45, 0), toCol('#d8dcdf'))]);
      const im = new THREE.InstancedMesh(lamp, std({ vertexColors: true, roughness: .5, metalness: .4 }), lights.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      lights.forEach(([x, z, yaw], i) => { e.set(0, yaw, 0); q.setFromEuler(e); im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, gY(x, z), z), q, new THREE.Vector3(1, 1, 1))) }); im.castShadow = true; im.frustumCulled = false; group.add(im); stats.lights = lights.length;
    }
  }

  // ---------- name labels (made only when you are near them) ----------
  const KEY_AMEN = new Set(['library', 'marketplace', 'hospital', 'university', 'college', 'theatre', 'restaurant', 'fast_food', 'cafe', 'bank', 'place_of_worship', 'food_court', 'bus_station']);
  const seen = new Set();
  for (const b of buildings) if (b.name && (b.A > 300 || b.el.tags.amenity || b.el.tags.tourism) && !seen.has(b.name)) { seen.add(b.name); labelSrc.push({ x: b.cx, z: b.cz, y: b.pad + b.H + (b === bb ? 22 : 3.5), text: b.name, sprite: null }) }
  for (const e of els) if (e.type === 'way' && e.tags && e.tags.name && e.geometry && !e.tags.building && (['hospital', 'university', 'college', 'marketplace', 'food_court'].includes(e.tags.amenity) || ['stadium', 'sports_centre'].includes(e.tags.leisure) || e.tags.landuse === 'university') && !seen.has(e.tags.name)) { seen.add(e.tags.name); const [x, z] = centroid(wayPts(e)); labelSrc.push({ x, z, y: 8 + gY(x, z), text: e.tags.name, sprite: null }) }
  for (const e of els) if (e.type === 'node' && e.tags && e.tags.name && KEY_AMEN.has(e.tags.amenity) && !seen.has(e.tags.name)) { seen.add(e.tags.name); const [x, z] = pt(e); labelSrc.push({ x, z, y: 5 + gY(x, z), text: e.tags.name, sprite: null }) }
  const mkLabel = l => {
    const [, g] = cvs(8, 8); g.font = '600 34px system-ui, sans-serif'; const w = Math.min(900, Math.ceil(g.measureText(l.text).width) + 36), [c2, g2] = cvs(w, 56);
    g2.fillStyle = 'rgba(18,14,12,.62)'; g2.beginPath(); g2.roundRect(0, 0, w, 56, 14); g2.fill(); g2.font = '600 34px system-ui, sans-serif'; g2.fillStyle = '#f7ead2'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(l.text.slice(0, 48), w / 2, 30);
    const tex = canvasTex(c2, true), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, fog: false })); s.scale.set(w / 56 * 1.25, 1.25, 1); s.position.set(l.x, l.y, l.z); s.renderOrder = 5; return s;
  };

  // ---------- per-frame: labels, tree colliders, far cells ----------
  let tick = 9; const treeCols = new Set(), dome = skyDome([26, 34, -20]); group.add(dome);
  function update(dt, p) {
    dome.material.uniforms.uTime.value += dt; if (interior) interior.update(dt, p);
    tick += dt; if (tick < .35) return; tick = 0;
    for (const l of labelSrc) { const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < 150 && !l.sprite) { l.sprite = mkLabel(l); group.add(l.sprite) } else if (d > 190 && l.sprite) { group.remove(l.sprite); l.sprite.material.map.dispose(); l.sprite.material.dispose(); l.sprite = null } }
    const cx = Math.floor(p.x / 40), cz = Math.floor(p.z / 40);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of hashT.get((cx + i) + ',' + (cz + j)) || []) if (!t.col) { t.col = world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, Math.max(.25, t.r)).setTranslation(t.x, 2.5 + gY(t.x, t.z), t.z), statics); treeCols.add(t) }
    for (const t of treeCols) if (Math.abs(t.x - p.x) > 90 || Math.abs(t.z - p.z) > 90) { world.removeCollider(t.col, true); t.col = null; treeCols.delete(t) }
  }
  say('Legon ready');
  console.info(`Legon built in ${Math.round(performance.now() - t0)} ms`, stats);
  return {
    group, spawn, heading, update, stage: 'legon', sky: daySky(), sun: [26, 34, -20],
    nearestRoad(x, z) { let best = null; for (const r of roadSegs) if (r.kind === 'a1' || r.kind === 'a2') for (const p of r.pts) { const d = Math.hypot(p[0] - x, p[1] - z); if (!best || d < best.d) best = { d, x: p[0], z: p[1] } } return best },
    /** the footpaths and road edges people walk along: polylines [x,z], the lane offset from the centre line, and how popular each is */
    walk: roadSegs.filter(r => r.pts.length >= 2).map(r => { const foot = r.kind === 'pave' || r.kind === 'dirt'; return { pts: r.pts, lane: foot ? Math.max(.3, r.w / 2 - .4) : r.w / 2 + .7, weight: foot ? 1 : r.kind === 'a1' ? .15 : .35 } }), spots,
    /** the roads a vehicle can drive on: polylines [x,z] with width and size class (a1 main, a2 minor, a3 service) */
    drive: roadSegs.filter(r => r.pts.length >= 2 && ['a1', 'a2', 'a3'].includes(r.ck)).map(r => ({ pts: r.pts, w: r.w, kind: r.ck })),
    footings: buildings.map(b => [b.cx, b.cz, b.pad]), balme: bb ? { x: bb.cx, z: bb.cz, pad: bb.pad } : null,                    // for the tests
    groundY: gY, terrain: terrain && { min: terrain.min, max: terrain.max, step: terrain.step, rows: terrain.rows, cols: terrain.cols, box: terrain.box },
    places: Object.fromEntries(labelSrc.map(l => [l.text, [l.x, l.z]])), interior: interior && { info: interior.info, doors: interior.doors }, info: { ...stats, photo, labels: labelSrc.length, ms: Math.round(performance.now() - t0) },
    bounds: { x0: bx0 + 10, x1: bx1 - 10, z0: bz0 + 10, z1: bz1 - 10 }, view: { far: 900, fogNear: 110, fogFar: 760 },
    credit: '© OpenStreetMap contributors (ODbL)' + (terrain ? ' · terrain: SRTM (NASA/USGS) via Mapzen/Tilezen' : '') + ' · look based on reference photos and videos supplied by the author',
    dispose() { if (interior) interior.dispose(); for (const l of labelSrc) if (l.sprite) { l.sprite.material.map.dispose(); l.sprite.material.dispose() } },
  };
}
