/**
 * students.js
 * Ambient students for the Legon map. A dozen different people are built once with the same character system the heroes use (MakeHuman bodies,
 * every garment its own mesh, textures cut to 1024 px because they are only seen from a few metres), then cloned into a pool of 3 each.
 * Only the pool members near the player are alive: they walk along the real footpaths and road edges of the map (alone or in pairs), or wait at
 * bus stops. Each one that is close enough has a capsule the hero cannot walk through; nobody can be shot (the Carried are rescued, not killed).
 * Everything is placed by rule and moves along the OSM path network, so a later elevation layer only has to change `level.groundY`.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { rng, clamp } from '../core/engine.js';
import { makePerson } from '../characters/people.js';

const PER_LOOK = 3, LOOKS = 12, NEAR = 22, SHADOW = 30, FACE = 25, ANIM_FULL = 45, SPAWN_MIN = 24, SPAWN_MAX = 88, DESPAWN = 112, CELL = 40;
export const NPC_GROUPS = 0x00020001;                    // Rapier: member of group 2, collides only with group 1 (the hero, the world); rays use 0x00010001 and pass through
// only these face modifiers (and body shapes) are in the downloaded asset pack, each in one direction: that is all the variety there is, so the faces differ by how much of each is mixed in
const DETAIL_UP = ['nose-width1-decr-incr', 'chin-prominent-decr-incr', 'chin-bones-decr-incr', 'cheek-bones-decr-incr', 'cheek-volume-decr-incr', 'mouth-upperlip-volume-decr-incr', 'mouth-lowerlip-volume-decr-incr', 'eye-scale-decr-incr', 'eye-height1-decr-incr', 'head-oval', 'head-round', 'head-rectangular'], DETAIL_DOWN = ['chin-height-decr-incr', 'nose-scale-vert-decr-incr'];
const M_OUT = ['male_casualsuit06', 'male_casualsuit04', 'male_casualsuit02', 'male_casualsuit01', 'male_casualsuit03', 'male_casualsuit05'], F_OUT = ['female_casualsuit01', 'female_casualsuit02', 'female_elegantsuit01', 'female_sportsuit01'];
const SHOES = ['shoes01', 'shoes03', 'shoes04', 'shoes05', 'shoes06'], M_HAIR = ['short01', 'short02', 'short03', 'short04', 'afro01'], F_HAIR = ['braid01', 'ponytail01', 'long01', 'bob01', 'bob02'];
const TINTS = [0xffffff, 0xf0dcd0, 0xe2cabc, 0xd2b7a8, 0xc4a698];
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** the i-th student's look: even numbers are men, odd women; everything else drawn from a seeded stream so it is the same every time */
export function lookOf(i) {
  const R = rng(1000 + i * 7919), f = i % 2 === 1, pick = a => a[(R() * a.length) | 0], details = {};
  for (let k = 0; k < 4; k++) details[pick(DETAIL_UP)] = .1 + R() * .55; details[pick(DETAIL_DOWN)] = -(.1 + R() * .45);
  return { name: 'student' + i, sex: f ? 'f' : 'm', height: f ? 1.58 + R() * .14 : 1.68 + R() * .17, skinTint: pick(TINTS), eyes: 'darkbrown', hair: pick(f ? F_HAIR : M_HAIR), hairColor: R() < .85 ? 0x0d0907 : 0x2a1a10,
    outfit: f ? F_OUT[(i >> 1) % F_OUT.length] : M_OUT[(i >> 1) % M_OUT.length], shoes: pick(SHOES), hat: null, macro: f ? { weight: .3 + R() * .2 } : { muscle: .5 + R() * .15, weight: .5 + R() * .12 }, details, texSize: 1024 };
}

/** max = how many can be alive at once (a student is about 40,000 triangles, so phones get fewer) */
export function createStudents({ P, level, camera, scene, say = () => {}, max = 24 }) {
  const { RAPIER, world } = P, group = new THREE.Group(); group.name = 'students'; scene.add(group);
  const walk = level.walk || [], stops = (level.spots && level.spots.stops) || [], groundY = level.groundY || (() => 0);

  // ---------- the path network: edges in a 40 m grid, vertices by position so junctions connect ----------
  const edges = [], grid = new Map(), nodes = new Map(), nk = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
  walk.forEach((sg, si) => {
    const q = sg.pts;
    for (let i = 0; i < q.length; i++) { const k = nk(q[i][0], q[i][1]); (nodes.get(k) || nodes.set(k, []).get(k)).push([si, i]) }
    for (let i = 0; i < q.length - 1; i++) {
      const a = q[i], b = q[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < .5) continue; const id = edges.length; edges.push({ si, i, len, w: sg.weight * Math.min(len, 60) });
      for (let d = 0; d <= len + 10; d += 10) { const t = Math.min(1, d / len), k = Math.floor((a[0] + (b[0] - a[0]) * t) / CELL) + ',' + Math.floor((a[1] + (b[1] - a[1]) * t) / CELL); const l = grid.get(k) || grid.set(k, []).get(k); if (l[l.length - 1] !== id) l.push(id) }
    }
  });

  // ---------- the pool ----------
  const slots = [], built = []; let nBuilt = 0, alive = true;
  const GROUND_ANIM = ['Idle', 'Walk'];
  async function buildLook(i) {
    const body = await makePerson(lookOf(i)); if (!alive) return;
    for (let c = 0; c < PER_LOOK; c++) {
      const root = cloneSkinned(body.root), m = root.children[0], mixer = new THREE.AnimationMixer(m), acts = {};
      for (const n of GROUND_ANIM) if (body.acts[n]) acts[n] = mixer.clipAction(body.acts[n].getClip());
      root.visible = false; root.scale.setScalar(.96 + ((i * 3 + c) % 5) * .02); root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false } }); group.add(root);
      slots.push({ look: i, root, mixer, acts, on: false, mode: 'walk', x: 0, z: 0, y: 0, yaw: 0, v: 0, acc: 0, state: '', meshes: (() => { const a = []; root.traverse(o => { if (o.isMesh) a.push(o) }); return a })(), col: null, rb: null, shadow: false, far: false });
    }
    built.push(body.person); nBuilt++;
  }
  // the first few are built while the level loads; the rest while you play, one at a time
  const first = (async () => { for (let i = 0; i < 4; i++) { say(`Gathering students… ${i + 1}/4`); await buildLook(i) } })();
  const rest = first.then(async () => { for (let i = 4; i < LOOKS && alive; i++) { await new Promise(r => setTimeout(r, 900)); await buildLook(i) } });

  // ---------- placing and moving ----------
  const R = rng(4242), fwd = new THREE.Vector3(), cp = new THREE.Vector3(), tmp = new THREE.Vector3(), taken = new Set();
  const lane = (sl, dt) => {                                                         // the point (and heading) of a walker along its edge, lane-offset, smoothed
    const sg = walk[sl.si], A = sg.pts[sl.vi], B = sg.pts[sl.vi + sl.dir], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz) || 1, tx = dx / len, tz = dz / len, t = clamp(sl.s / len, 0, 1);
    const off = sl.side * sg.lane + sl.lat, tx2 = A[0] + dx * t + tz * off, tz2 = A[1] + dz * t - tx * off;
    if (dt === 0) { sl.x = tx2; sl.z = tz2 } else { const k = 1 - Math.exp(-dt * 7); sl.x += (tx2 - sl.x) * k; sl.z += (tz2 - sl.z) * k }
    return Math.atan2(tx, tz);
  };
  const nextEdge = sl => {                                                           // at the end of an edge: carry on along the same way or turn into a side path
    const sg = walk[sl.si], v = sl.vi + sl.dir, p = sg.pts[v], here = nodes.get(nk(p[0], p[1])) || [], opts = []; let tot = 0;
    for (const [si, vi] of here) for (const d of [1, -1]) { const ni = vi + d, q = walk[si].pts[ni]; if (!q || (si === sl.si && ni === sl.vi)) continue; if (Math.hypot(q[0] - p[0], q[1] - p[1]) < .5) continue; const w = walk[si].weight * (si === sl.si ? 1.6 : 1); opts.push([si, vi, d, w]); tot += w }
    if (!opts.length) { sl.vi = v; sl.dir = -sl.dir; sl.side = -sl.side; return }
    let r = R() * tot, o = opts[0]; for (const c of opts) { r -= c[3]; if (r <= 0) { o = c; break } } if (o[0] !== sl.si) sl.side = R() < .5 ? 1 : -1; sl.si = o[0]; sl.vi = o[1]; sl.dir = o[2];
  };
  const edgeNear = (qx, qz) => {                                                      // a random path edge near a point, weighted by popularity
    const cx = Math.floor(qx / CELL), cz = Math.floor(qz / CELL), cand = []; let tot = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const id of grid.get((cx + i) + ',' + (cz + j)) || []) { const e = edges[id], a = walk[e.si].pts[e.i], b = walk[e.si].pts[e.i + 1], vx = b[0] - a[0], vz = b[1] - a[1], t = clamp(((qx - a[0]) * vx + (qz - a[1]) * vz) / (vx * vx + vz * vz), 0, 1); if (Math.hypot(a[0] + vx * t - qx, a[1] + vz * t - qz) < 32) { cand.push(e); tot += e.w } }
    if (!cand.length) return null; let r = R() * tot; for (const e of cand) { r -= e.w; if (r <= 0) return e } return cand[0];
  };
  const inView = (x, z, y = 1) => { tmp.set(x, y, z).sub(camera.position); const d = tmp.length(); if (d < 3) return true; return tmp.dot(fwd) / d > .5 };
  const free = () => slots.filter(s => !s.on);
  const release = sl => { sl.on = false; sl.root.visible = false; if (sl.rb) sl.rb.setEnabled(false); if (sl.stop != null) taken.delete(sl.stop); sl.stop = null; if (sl.state) { sl.acts[sl.state] && sl.acts[sl.state].stop(); sl.state = '' } };
  const setState = (sl, st) => { if (sl.state === st) return; const a = sl.acts[st], o = sl.acts[sl.state]; if (!a) return; if (o) o.fadeOut(.3); a.reset().fadeIn(.3).play(); a.time = R() * (a.getClip().duration || 1); sl.state = st };
  const place = (sl, x, z, yaw) => { sl.x = x; sl.z = z; sl.yaw = yaw; sl.y = groundY(x, z); sl.root.position.set(x, sl.y, z); sl.root.rotation.y = yaw; sl.root.visible = true; sl.on = true; sl.acc = 0 };
  function spawn(p) {
    const sl = free()[(R() * free().length) | 0]; if (!sl) return false;
    for (let tries = 0; tries < 10; tries++) {
      const ang = R() * 6.2832, r = SPAWN_MIN + R() * (SPAWN_MAX - SPAWN_MIN), qx = p.x + Math.cos(ang) * r, qz = p.z + Math.sin(ang) * r;
      if (stops.length && R() < .22) {                                                // wait at a bus stop
        const near = stops.map((s, i) => [Math.hypot(s[0] - p.x, s[1] - p.z), i]).filter(([d, i]) => d > SPAWN_MIN && d < SPAWN_MAX && !taken.has(i)); if (near.length) {
          const [, i] = near[(R() * near.length) | 0], [sx, sz, yaw] = stops[i], c = Math.cos(yaw), sn = Math.sin(yaw), lx = [-.9, .25, 1.05][(R() * 3) | 0], lz = .8 + R() * .3;
          const x = sx + lx * c + lz * sn, z = sz - lx * sn + lz * c; if (inView(x, z)) continue;
          sl.mode = 'wait'; sl.stop = i; taken.add(i); place(sl, x, z, yaw + (R() - .5) * .5); setState(sl, 'Idle'); sl.v = 0; return true;
        }
      }
      const e = edgeNear(qx, qz); if (!e) continue; const sg = walk[e.si], t = R(), dirn = R() < .5 ? 1 : -1;
      sl.mode = 'walk'; sl.si = e.si; sl.vi = dirn > 0 ? e.i : e.i + 1; sl.dir = dirn; sl.s = (dirn > 0 ? t : 1 - t) * e.len; sl.side = R() < .5 ? 1 : -1; sl.lat = 0; sl.v = 1.05 + R() * .45; sl.stop = null;
      const yaw = lane(sl, 0), x = sl.x, z = sl.z; if (Math.hypot(x - p.x, z - p.z) < SPAWN_MIN - 6 || (Math.hypot(x - p.x, z - p.z) < 46 && inView(x, z))) continue;
      place(sl, x, z, yaw); setState(sl, 'Walk');
      if (R() < .4) { const mate = free()[(R() * free().length) | 0]; if (mate) { Object.assign(mate, { mode: 'walk', si: sl.si, vi: sl.vi, dir: sl.dir, s: Math.max(0, sl.s - .2), side: sl.side, lat: sl.side * (sg.lane > 1.5 ? .7 : .45), v: sl.v, stop: null }); const y2 = lane(mate, 0); place(mate, mate.x, mate.z, y2); setState(mate, 'Walk') } }
      return true;
    }
    return false;
  }

  let sweep = 9, frame = 0, nWalk = 0, nWait = 0;
  function update(dt, p) {
    if (!slots.length) return; frame++;
    camera.getWorldDirection(fwd); cp.copy(camera.position);
    for (const sl of slots) {
      if (!sl.on) continue;
      const dxp = p.x - sl.x, dzp = p.z - sl.z, d = Math.hypot(dxp, dzp);
      if (d > DESPAWN) { release(sl); continue }
      if (sl.mode === 'walk') {
        const blocked = d < 1.7 && (() => { const sg = walk[sl.si], A = sg.pts[sl.vi], B = sg.pts[sl.vi + sl.dir], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, ah = (dxp * (B[0] - A[0]) + dzp * (B[1] - A[1])) / l; return ah > 0 })();
        if (blocked) setState(sl, 'Idle'); else {
          setState(sl, 'Walk'); sl.s += sl.v * dt; let g = 6; while (g-- > 0) { const sg = walk[sl.si], A = sg.pts[sl.vi], B = sg.pts[sl.vi + sl.dir], len = Math.hypot(B[0] - A[0], B[1] - A[1]); if (sl.s < len) break; sl.s -= len; nextEdge(sl) }
          const yaw = lane(sl, dt); sl.yaw += angDiff(sl.yaw, yaw) * (1 - Math.exp(-dt * 8));
        }
      }
      sl.y = groundY(sl.x, sl.z); sl.root.position.set(sl.x, sl.y, sl.z); sl.root.rotation.y = sl.yaw;
      const vis = inView(sl.x, sl.z, 1.2) || d < 3; sl.root.visible = vis;
      if (vis && sl.state) { sl.acc += dt; if (d < ANIM_FULL || frame % 3 === 0) { const a = sl.acts[sl.state]; if (a && sl.state === 'Walk') a.timeScale = clamp(sl.v / 1.5, .6, 1.5); sl.mixer.update(sl.acc); sl.acc = 0 } } else sl.acc = 0;
      if (d < NEAR) { if (!sl.rb) { sl.rb = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(sl.x, sl.y + .83, sl.z)); sl.col = world.createCollider(RAPIER.ColliderDesc.capsule(.55, .28).setCollisionGroups(NPC_GROUPS), sl.rb) } sl.rb.setEnabled(true); sl.rb.setNextKinematicTranslation({ x: sl.x, y: sl.y + .83, z: sl.z }) } else if (sl.rb) sl.rb.setEnabled(false);
      const sh = d < SHADOW; if (sh !== sl.shadow) { sl.shadow = sh; for (const m of sl.meshes) m.castShadow = sh }
      const far = d > FACE; if (far !== sl.far) { sl.far = far; for (const m of sl.meshes) if (m.userData.kind === 'eyes' || m.userData.kind === 'eyebrows' || m.userData.kind === 'eyelashes') m.visible = !far }          // faces are not seen from 25 m: three draw calls fewer
    }
    sweep += dt; if (sweep >= .35) {                                                // top the crowd up
      sweep = 0; let on = 0; nWalk = nWait = 0; for (const s of slots) if (s.on) { on++; s.mode === 'walk' ? nWalk++ : nWait++ }
      for (let k = 0; k < 6 && on < Math.min(max, slots.length); k++) if (spawn(p)) on++;
    }
  }
  return {
    group, update, get ready() { return first }, get built() { return rest },
    info: () => ({ looks: nBuilt, slots: slots.length, active: slots.filter(s => s.on).length, walking: nWalk, waiting: nWait, edges: edges.length, stops: stops.length, people: built.map(b => b.outfit + '/' + b.hair) }),
    slots,
    dispose() { alive = false; for (const sl of slots) { sl.mixer.stopAllAction(); if (sl.rb) { try { world.removeRigidBody(sl.rb) } catch { /* the world is already gone */ } } } scene.remove(group) },
  };
}
