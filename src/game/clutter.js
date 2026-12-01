/**
 * clutter.js
 * The small things that stop a building looking like a painted box: water tanks on roofs and on tall stands beside houses, rooftop stair
 * heads, wall-mounted air-conditioner units and rain-water downpipes. Everything is instanced per 250 m cell (one draw call per kind per
 * cell), placed by rule from each building's own id so it is the same every time, and none of it needs a collider.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cvs, canvasTex } from '../core/engine.js';

const tint = (g, col) => { const q = g.index ? g.toNonIndexed() : g.clone(), a = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2] } q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q };
const box = (sx, sy, sz, x, y, z, col) => tint(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), col);

function grilleTex() {                                              // the front of an outdoor split-AC unit: a round fan grille in a white case
  const [c, g] = cvs(128, 96); g.fillStyle = '#e9e9e4'; g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#7d8286'; g.beginPath(); g.arc(48, 48, 38, 0, 7); g.fill(); g.strokeStyle = '#4a4f53'; g.lineWidth = 1.5;
  for (let r = 6; r <= 36; r += 6) { g.beginPath(); g.arc(48, 48, r, 0, 7); g.stroke() } for (let a = 0; a < 12; a++) { g.beginPath(); g.moveTo(48, 48); g.lineTo(48 + Math.cos(a / 12 * 6.283) * 38, 48 + Math.sin(a / 12 * 6.283) * 38); g.stroke() }
  g.fillStyle = '#cfd1cc'; for (let y = 14; y < 84; y += 6) g.fillRect(98, y, 24, 3);
  return canvasTex(c, true);
}

export function buildClutter({ buildings, group, hash, inside, cellOf, stats, ground = () => 0 }) {
  const GREY = [.8, .79, .76], BLACK = [.07, .075, .08], STEEL = [.42, .44, .46], WHITE = [.88, .88, .85];
  // an AC condenser: case + grille face (two materials, one instanced mesh)
  const acBody = tint(new THREE.BoxGeometry(.84, .58, .3).translate(0, 0, .15), WHITE), acFace = tint(new THREE.PlaneGeometry(.76, .5).translate(0, 0, .302), [1, 1, 1]);
  const acGeo = mergeGeometries([acBody, acFace], true);
  const acMats = [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55 }), new THREE.MeshStandardMaterial({ map: grilleTex(), vertexColors: true, roughness: .5 })];
  // water tanks: a black polyethylene tank (rounded drum with a lid) on a steel stand, low for roofs and tall for yards
  const tank = (stand) => {
    const legs = [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]].map(([x, z]) => box(.07, stand, .07, x, stand / 2, z, STEEL)), brace = [box(1.1, .05, .05, 0, stand * .5, -.5, STEEL), box(1.1, .05, .05, 0, stand * .5, .5, STEEL), box(1.1, .05, 1.1, 0, stand + .02, 0, STEEL)];
    const drum = tint(new THREE.CylinderGeometry(.6, .6, 1.2, 18).translate(0, stand + .64, 0), BLACK), shoulder = tint(new THREE.CylinderGeometry(.42, .6, .14, 18).translate(0, stand + 1.31, 0), BLACK), lid = tint(new THREE.CylinderGeometry(.2, .2, .08, 12).translate(0, stand + 1.42, 0), [.12, .13, .14]);
    const ribs = [.3, .65, .95].map(y => tint(new THREE.CylinderGeometry(.615, .615, .045, 18).translate(0, stand + .1 + y, 0), [.1, .105, .11]));
    return mergeGeometries([...legs, ...brace, drum, shoulder, lid, ...ribs], false);
  };
  const stairGeo = mergeGeometries([box(2.8, 2.5, 3.4, 0, 1.25, 0, GREY), box(3.0, .12, 3.6, 0, 2.56, 0, [.7, .69, .66]), box(.95, 2.0, .06, .5, 1.0, 1.72, [.25, .17, .12])], false);
  const pipeGeo = box(.09, 1, .09, 0, .5, 0, WHITE);
  const std = vc => new THREE.MeshStandardMaterial({ vertexColors: vc, roughness: .8 });
  const types = { ac: { geo: acGeo, mat: acMats, shadow: false }, tankLow: { geo: tank(.5), mat: std(true), shadow: true }, tankHigh: { geo: tank(2.4), mat: std(true), shadow: true }, stair: { geo: stairGeo, mat: std(true), shadow: true }, pipe: { geo: pipeGeo, mat: std(true), shadow: false } };
  let PAD = 0;                                                                   // height of the building's floor above the zero level (set per building)
  const lists = new Map(), put = (cell, type, x, y, z, yaw = 0, sy = 1) => { const k = cell + '|' + type; let a = lists.get(k); if (!a) lists.set(k, a = { cell, type, v: [] }); a.v.push(x, y + PAD, z, yaw, sy) };
  const n = { ac: 0, tank: 0, stair: 0, pipe: 0 };

  for (const b of buildings) {
    if (b.informal || b.A < 40) continue;
    PAD = b.pad || 0;
    const R = hash(Number(b.el.id) + 991), cell = cellOf(b.cx, b.cz), bx = b.bx, ring = b.outer, roofY = b.H, tall = b.flat || b.block;
    const free = (x, z) => inside(x, z, ring) && !b.holes.some(h => inside(x, z, h));
    // roof furniture on flat roofs
    if (tall) {
      for (let tries = 0, got = 0; tries < 12 && got < (R() < .7 ? (b.A > 500 ? 2 : 1) : 0); tries++) { const x = bx.cx + bx.ux * (R() - .5) * bx.hl * 1.3 + bx.vx * (R() - .5) * bx.hw * 1.3, z = bx.cz + bx.uz * (R() - .5) * bx.hl * 1.3 + bx.vz * (R() - .5) * bx.hw * 1.3; if (!free(x, z) || !free(x + 1.2, z) || !free(x - 1.2, z) || !free(x, z + 1.2) || !free(x, z - 1.2)) continue; put(cell, 'tankLow', x, roofY, z, R() * 6.28); n.tank++; got++ }
      if (b.A > 150 && R() < .35) for (let tries = 0; tries < 12; tries++) { const x = bx.cx + bx.ux * (R() - .5) * bx.hl + bx.vx * (R() - .5) * bx.hw, z = bx.cz + bx.uz * (R() - .5) * bx.hl + bx.vz * (R() - .5) * bx.hw; if (![[0, 0], [2, 2], [-2, 2], [2, -2], [-2, -2]].every(([dx, dz]) => free(x + dx, z + dz))) continue; put(cell, 'stair', x, roofY, z, Math.atan2(bx.ux, bx.uz)); n.stair++; break }
    } else if (!b.campus && b.A < 420 && R() < .22) {                                   // a house with a tank on a tall stand in the yard
      const i = (R() * ring.length) | 0, a = ring[i], c = ring[(i + 1) % ring.length], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l > 4) { const t = .25 + R() * .5, nx = dz / l, nz = -dx / l, x = a[0] + dx * t + nx * 1.5, z = a[1] + dz * t + nz * 1.5; if (!inside(x, z, ring)) { put(cell, 'tankHigh', x, ground(x, z) - PAD, z, R() * 6.28); n.tank++ } }
    }
    // wall-mounted AC units and downpipes on the walls of the bigger, finished buildings
    if (!(b.campus || b.block || b.flat) || b.A < 90) continue;
    const m = ring.length;
    for (let i = 0; i < m; i++) {
      const a = ring[i], c = ring[(i + 1) % m], dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz); if (len < 6) continue;
      const d = [dx / len, dz / len], nn = [dz / len, -dx / len], nb = Math.max(1, Math.round(len / 3.4)), bw = len / nb, yaw = Math.atan2(nn[0], nn[1]);
      for (let k = 1; k < nb; k++) for (let f = 0; f < b.floors; f++) if (R() < .13) { const u = k * bw; put(cell, 'ac', a[0] + d[0] * u + nn[0] * .02, f * 3.3 + 1.05, a[1] + d[1] * u + nn[1] * .02, yaw); n.ac++ }
      if (R() < .4) { const u = .3; put(cell, 'pipe', a[0] + d[0] * u + nn[0] * .06, 0, a[1] + d[1] * u + nn[1] * .06, 0, Math.max(1, b.H - .25)); n.pipe++ }
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const { type, v: arr } of lists.values()) {
    const t = types[type], cnt = arr.length / 5, im = new THREE.InstancedMesh(t.geo, t.mat, cnt);
    for (let i = 0; i < cnt; i++) { const o = i * 5; q.setFromAxisAngle(up, arr[o + 3]); im.setMatrixAt(i, m4.compose(v.set(arr[o], arr[o + 1], arr[o + 2]), q, s.set(1, arr[o + 4], 1))) }
    im.castShadow = t.shadow; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
  }
  stats.clutter = n;
  return n;
}
