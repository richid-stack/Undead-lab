/**
 * game.js
 * Play mode: owns the physics world, level, player, camera and HUD. main.js lazy-loads this file, so the character
 * lab does not pay for Rapier until someone presses Play.
 */
import * as THREE from 'three';
import { scene, camera, controls, floor, ring, key, rim, fill, renderer, setStage, glow, COARSE } from '../core/engine.js';
import { createPhysics, STEP } from './physics.js';
import { buildStreet } from './world.js';
import { buildLegon } from './legon.js';
import { createStudents } from './students.js';
import { createPlayer } from './player.js';
import { FollowCam } from './camera.js';
import { Input } from './input.js';
import { sky } from './textures.js';
import { buildRange } from './range.js';
import { createWeapons } from './weapons.js';
import { createAudio } from './audio.js';

export async function createGame({ onExit, say = () => {}, hero = 'vanguard', map = 'legon' }) {
  say('Starting physics…');
  const P = await createPhysics();
  say(map === 'legon' ? 'Building Legon…' : 'Building the street…');
  const level = map === 'legon' ? await buildLegon(P, { say }) : buildStreet(P);
  say('Loading the hero…');
  const player = await createPlayer(P, level.spawn, level.heading, hero);
  const crowd = map === 'legon' && level.walk ? createStudents({ P, level, camera, scene, say, max: COARSE ? 10 : 24 }) : null;              // ambient students: the first few are built here, the rest while you play
  if (crowd) await crowd.ready;

  // ---- take over the shared stage (and remember what to put back) ----
  const saved = { far: camera.far, near: camera.near, fov: camera.fov };
  const sc = key.shadow.camera, savedBox = { l: sc.left, r: sc.right, t: sc.top, b: sc.bottom, n: sc.near, f: sc.far };
  setStage(level.stage || 'game');
  scene.background = level.sky || sky(); floor.visible = false; ring.visible = false; controls.enabled = false;
  camera.near = .1; camera.far = level.view ? level.view.far : 400; camera.fov = 52; camera.updateProjectionMatrix();
  if (level.view) { scene.fog.near = level.view.fogNear; scene.fog.far = level.view.fogFar }
  Object.assign(sc, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 }); sc.updateProjectionMatrix();
  key.shadow.bias = -.0004; key.shadow.normalBias = .035; scene.add(key.target);
  const sv = level.sun || [18, 15, -22], sunDir = new THREE.Vector3(...sv).normalize(), sunOff = new THREE.Vector3(...sv).multiplyScalar(1.6);
  const sun = glow(0xffd29a, 70), sunCore = glow(0xfff0d0, 22); sun.material.opacity = .85;
  const range = buildRange(P, { empty: map === 'legon' });
  scene.add(level.group, range.group, player.body.root, sun, sunCore);

  const hud = document.createElement('div'); hud.id = 'hud';
  hud.innerHTML = `<button id="back">← Lab</button><div id="hint">${COARSE ? 'Left thumb: move · Right thumb: look' : 'WASD move · Shift run · Space jump · Mouse look (click to capture) · Right-click / Q aim · Click / F fire · R reload · 1 2 3 weapons · Range button: firing range'}</div>`;
  if (level.credit) hud.insertAdjacentHTML('beforeend', `<div id="osm-credit">${level.credit}</div>`);
  document.body.appendChild(hud);
  hud.querySelector('#back').onclick = () => onExit();
  const input = new Input(renderer.domElement, hud, { touch: COARSE || navigator.maxTouchPoints > 0 });
  if (input.touch) document.body.classList.add('touch');
  const cam = new FollowCam(camera, P, level.heading);
  cam.groundY = level.groundY || null;
  const audio = createAudio(), weapons = createWeapons({ P, scene, camera, cam, player, hud, range, audio, input });
  if (map === 'legon') { const rbn = hud.querySelector('#rangebtn'); if (rbn) rbn.remove(); const ht = hud.querySelector('#hint'); if (ht) ht.textContent = ht.textContent.replace(' · Range button: firing range', '') }
  const wake = () => audio.resume(); addEventListener('pointerdown', wake); addEventListener('keydown', wake);

  const g = {
    P, level, player, cam, input, hud, range, weapons, audio, crowd,
    update(dt) {
      const l = input.takeLook(); if (l.x || l.y) cam.look(l.x, l.y);
      const z = input.takeZoom(); if (z) cam.zoom(z);
      const alpha = P.advance(dt, h => { weapons.step(h); range.tick(h); player.step(h, input, cam.yaw) });
      // keep the player inside the walls (belt and braces: the colliders already do this)
      const b = level.bounds; player.pos.x = THREE.MathUtils.clamp(player.pos.x, b.x0, b.x1); player.pos.z = THREE.MathUtils.clamp(player.pos.z, b.z0, b.z1);
      weapons.update(dt); range.update();
      player.render(alpha, dt); if (level.update) level.update(dt, player.view); if (crowd) crowd.update(dt, player.view);
      cam.update(dt, player.view, player.col);
      const p = player.view;
      const gy = level.groundY ? level.groundY(p.x, p.z) : 0; key.target.position.set(p.x, gy, p.z); key.position.set(p.x + sunOff.x, gy + sunOff.y, p.z + sunOff.z); key.target.updateMatrixWorld(); sc.updateMatrixWorld();
      sun.position.copy(camera.position).addScaledVector(sunDir, 300); sunCore.position.copy(sun.position);
    },
    /** advance the simulation by `sec` seconds without rendering (used by the tests; frame-rate independent) */
    simulate(sec) {
      for (let i = 0, n = Math.round(sec / STEP); i < n; i++) { weapons.step(STEP); range.tick(STEP); player.step(STEP, input, cam.yaw); P.world.step(); cam.update(STEP, player.pos, player.col) }
      weapons.update(0); range.update(); player.render(1, 0); if (level.update) level.update(9, player.pos);
      if (crowd) for (let t = 0; t < sec; t += .25) crowd.update(Math.min(.25, sec - t), player.pos);
    },
    dispose() {
      if (crowd) crowd.dispose();
      removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); weapons.dispose(); audio.dispose(); range.dispose(); scene.remove(range.group);
      document.body.classList.remove('touch'); input.dispose(); hud.remove(); player.dispose(); scene.remove(level.group, player.body.root, sun, sunCore, key.target);
      level.group.traverse(o => { if (o.isMesh) { o.geometry.dispose() } }); if (level.dispose) level.dispose();
      P.dispose();
      Object.assign(sc, { left: savedBox.l, right: savedBox.r, top: savedBox.t, bottom: savedBox.b, near: savedBox.n, far: savedBox.f }); sc.updateProjectionMatrix();
      key.target.position.set(0, 0, 0); key.shadow.bias = -.0005; key.shadow.normalBias = .02;
      camera.near = saved.near; camera.far = saved.far; camera.fov = saved.fov; camera.updateProjectionMatrix();
      floor.visible = true; controls.enabled = true;
    },
  };
  return g;
}
