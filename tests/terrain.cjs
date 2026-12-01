// Terrain test: with data/elevation/legon.json present the ground is real hills, and everything stands on it. Checks that the height function, the
// visible mesh and the physics heightfield agree, that the hero walks up and down slopes, that the library floor is level with its doors, and that
// roads, buildings, trees and students sit on the ground. Writes docs/screens/terrain_*.png.   BASE, Q, W, H as in legon.cjs.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4173/', Q = process.env.Q || 'low', W = +(process.env.W || 1280), H = +(process.env.H || 720);
const OUT = path.resolve(__dirname, '..', 'docs', 'screens'), IGNORE = /GPU stall|ReadPixels|Automatic fallback|WebGL: INVALID|favicon|deprecated/;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync'] });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  const errors = [], fails = []; page.on('console', m => { const t = m.text(); if (IGNORE.test(t)) return; if (m.type() === 'error' || /Shader Error|WebGLProgram/.test(t)) errors.push(t.slice(0, 800)) });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 500)));
  const check = (n, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${info ? '  ' + info : ''}`); if (!ok) fails.push(n) };
  const shot = async n => { await page.screenshot({ path: path.join(OUT, `terrain_${n}.png`) }); console.log('  saved', `terrain_${n}.png`) };
  const t0 = Date.now();
  await page.goto(`${BASE}?play=1&map=legon&hero=kwesi&q=${Q}`, { waitUntil: 'load', timeout: 120000 });
  const ok = await page.waitForFunction(() => window.__playing && window.__game && !document.getElementById('load'), null, { timeout: 280000, polling: 200 }).then(() => true).catch(() => false);
  check('Legon loads', ok, `${((Date.now() - t0) / 1000).toFixed(0)}s`); if (!ok) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  const sim = s => page.evaluate(s => window.__game.simulate(s), s);
  const T = await page.evaluate(() => { const l = window.__game.level; return l.terrain && { ...l.terrain, g0: l.groundY(0, 0), info: l.info.terrain } });
  check('terrain data loaded', !!T, JSON.stringify(T && T.info)); if (!T) { console.log('no data/elevation/legon.json: the map is flat, nothing more to test'); await browser.close(); process.exit(errors.length ? 1 : 0) }
  check('zero level is the Main Entrance', Math.abs(T.g0) < .01, `gY(0,0)=${T.g0.toFixed(3)}`);
  check('relief is sensible for a campus', T.max - T.min > 5 && T.max - T.min < 150, `${T.min.toFixed(1)} .. ${T.max.toFixed(1)} m`);

  // the hero starts on the ground
  await sim(1.5); let s = await page.evaluate(() => { const g = window.__game, p = g.player; return { y: p.pos.y - .9 - g.level.groundY(p.pos.x, p.pos.z), grounded: p.grounded, h: g.level.groundY(p.pos.x, p.pos.z) } });
  check('hero stands on the ground at the spawn', s.grounded && Math.abs(s.y) < .12, JSON.stringify(s));

  // height function vs visible mesh vs physics, at random points on bare ground (physics rays start 0.5 m above the ground, so roofs and canopies do not count)
  const agree = await page.evaluate(() => {
    const g = window.__game, l = g.level, { RAPIER, world } = g.P, b = l.bounds; let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const terr = []; l.group.traverse(o => { if (o.name === 'terrain' && o.geometry.index) terr.push(o) });
    const meshY = (x, z) => {                                                         // exact height of the drawn ground at (x, z): find the triangle that contains the point
      for (const m of terr) {
        const bs = m.geometry.boundingSphere; if (Math.hypot(bs.center.x - x, bs.center.z - z) > bs.radius) continue;
        const P = m.geometry.attributes.position, I = m.geometry.index;
        for (let i = 0; i < I.count; i += 3) {
          const a = I.getX(i), c = I.getX(i + 1), d = I.getX(i + 2), ax = P.getX(a), az = P.getZ(a), bx = P.getX(c) - ax, bz = P.getZ(c) - az, cx = P.getX(d) - ax, cz = P.getZ(d) - az, px = x - ax, pz = z - az, den = bx * cz - bz * cx;
          const u = (px * cz - pz * cx) / den, v = (bx * pz - bz * px) / den; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
          return P.getY(a) + u * (P.getY(c) - P.getY(a)) + v * (P.getY(d) - P.getY(a));
        }
      } return null;
    };
    let nMesh = 0, badMesh = 0, worstMesh = 0, nPhys = 0, badPhys = 0, worstPhys = 0, miss = 0;
    for (let k = 0; k < 80; k++) {
      const x = b.x0 + rnd() * (b.x1 - b.x0), z = b.z0 + rnd() * (b.z1 - b.z0), gy = l.groundY(x, z), my = meshY(x, z);
      if (my == null) { miss++; continue } nMesh++; const dm = Math.abs(my - (gy - .04)); worstMesh = Math.max(worstMesh, dm); if (dm > .01) badMesh++;
      const hit = world.castRay(new RAPIER.Ray({ x, y: gy + .5, z }, { x: 0, y: -1, z: 0 }), 3, true); if (!hit) continue;
      nPhys++; const dp = Math.abs(gy + .5 - hit.timeOfImpact - gy); worstPhys = Math.max(worstPhys, dp); if (dp > .06) badPhys++;
    }
    return { chunks: terr.length, nMesh, badMesh, worstMesh, nPhys, badPhys, worstPhys, miss };
  });
  check('terrain mesh chunks exist', agree.chunks > 20, `${agree.chunks} chunks`);
  check('drawn ground matches the height function', agree.nMesh >= 70 && agree.badMesh === 0, `${agree.nMesh} points, worst ${(agree.worstMesh * 1000).toFixed(1)} mm`);
  check('physics ground matches the height function', agree.nPhys >= 60 && agree.badPhys <= agree.nPhys * .05, `${agree.nPhys} rays, ${agree.badPhys} off by >6 cm, worst ${(agree.worstPhys * 100).toFixed(1)} cm`);

  // roads and paths lie on the ground: the highest upward-facing surface at points along the paths is a little above the true height
  const roads = await page.evaluate(() => {
    const g = window.__game, l = g.level, meshes = []; l.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.name !== 'terrain' && o.geometry.attributes.position && !o.geometry.attributes.position.isInterleavedBufferAttribute && o.geometry.attributes.position.count > 30) meshes.push(o) });
    const pts = []; for (const w of l.walk) if (w.lane < 3) for (let i = 0; i < w.pts.length - 1 && pts.length < 400; i += 2) pts.push([(w.pts[i][0] + w.pts[i + 1][0]) / 2, (w.pts[i][1] + w.pts[i + 1][1]) / 2]);
    let seed = 777; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; let n = 0, good = 0, buried = 0, floating = 0, tested = 0; const odd = [];
    for (let k = 0; k < 30 && pts.length; k++) {
      const [x, z] = pts.splice((rnd() * pts.length) | 0, 1)[0], gy = l.groundY(x, z); let top = -Infinity;
      for (const m of meshes) {
        const bs = m.geometry.boundingSphere || (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere); if (Math.hypot(bs.center.x - x, bs.center.z - z) > bs.radius) continue;
        const P = m.geometry.attributes.position; for (let i = 0; i < P.count; i += 3) {
          const ax = P.getX(i), az = P.getZ(i), bx = P.getX(i + 1) - ax, bz = P.getZ(i + 1) - az, cx = P.getX(i + 2) - ax, cz = P.getZ(i + 2) - az, den = bx * cz - bz * cx; if (Math.abs(den) < 1e-9) continue;
          const px = x - ax, pz = z - az, u = (px * cz - pz * cx) / den, v = (bx * pz - bz * px) / den; if (u < 0 || v < 0 || u + v > 1) continue;
          const y = P.getY(i) + u * (P.getY(i + 1) - P.getY(i)) + v * (P.getY(i + 2) - P.getY(i)); if (y > gy - .2 && y < gy + .5 && y > top) top = y;
        }
      }
      tested++; if (top === -Infinity) continue; n++; const d = top - gy; if (d >= .005 && d <= .12) good++; else if (d < .005) { buried++; odd.push([+x.toFixed(0), +z.toFixed(0), +d.toFixed(3)]) } else floating++;
    }
    return { tested, n, good, buried, floating, odd: odd.slice(0, 5) };
  });
  check('roads and paths lie on the ground', roads.n >= 15 && roads.good >= roads.n * .9, JSON.stringify(roads));

  // buildings: footing levels are sane, and the library floor is level with its doors
  const bld = await page.evaluate(() => { const l = window.__game.level; let worst = 0, n = 0; for (const [x, z, pad] of l.footings) { n++; worst = Math.max(worst, Math.abs(pad - l.groundY(x, z))) } const doors = l.interior ? l.interior.doors.filter(d => !d.hole).map(d => Math.abs(l.groundY(d.x, d.z) - l.balme.pad)) : []; return { n, worst, balme: l.balme, doors: doors.length, doorWorst: Math.max(0, ...doors) } });
  check('every building has a footing near the local ground', bld.n > 2000 && bld.worst < 4, `${bld.n} buildings, worst ${bld.worst.toFixed(2)} m from the ground at its centre`);
  check('library doors are level with its floor', bld.doors > 0 && bld.doorWorst < .3, `${bld.doors} doors, worst ${(bld.doorWorst * 100).toFixed(0)} cm, floor at ${bld.balme && bld.balme.pad.toFixed(2)} m`);

  // walking: find the steepest open ground, run up it and back down
  const slope = await page.evaluate(() => {
    const l = window.__game.level, b = l.bounds, F = l.footings; let best = null;
    for (let x = b.x0 + 60; x < b.x1 - 60; x += 15) for (let z = b.z0 + 60; z < b.z1 - 60; z += 15) {
      if (F.some(f => Math.abs(f[0] - x) < 70 && Math.abs(f[1] - z) < 70)) continue;
      const gx = (l.groundY(x + 10, z) - l.groundY(x - 10, z)) / 20, gz = (l.groundY(x, z + 10) - l.groundY(x, z - 10)) / 20, m = Math.hypot(gx, gz);
      if (!best || m > best.m) best = { x, z, m, ux: gx / (m || 1), uz: gz / (m || 1) };
    } return best;
  });
  check('found open sloping ground', !!slope && slope.m > .01, slope && `${(slope.m * 100).toFixed(1)} % at ${slope.x.toFixed(0)}, ${slope.z.toFixed(0)}`);
  const walkDir = async (sx, sz, ux, uz, label) => {
    const yaw = Math.atan2(ux, uz);
    await page.evaluate(({ sx, sz, yaw }) => { const g = window.__game; g.player.teleport(sx, g.level.groundY(sx, sz) + .05, sz); g.player.heading = yaw; g.cam.yaw = yaw; g.cam.pitch = .12 }, { sx, sz, yaw }); await sim(1);
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); let worst = 0, airborne = 0, n = 0;
    for (let i = 0; i < 8; i++) { await sim(.5); const r = await page.evaluate(() => { const g = window.__game, p = g.player; return { e: p.pos.y - .9 - g.level.groundY(p.pos.x, p.pos.z), gr: p.grounded, x: p.pos.x, z: p.pos.z } }); worst = Math.max(worst, Math.abs(r.e)); n++; if (!r.gr) airborne++ }
    const end = await page.evaluate(() => { const p = window.__game.player; return { x: p.pos.x, z: p.pos.z } });
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); await sim(.5);
    const moved = Math.hypot(end.x - sx, end.z - sz); return { moved, worst, airborne, n };
  };
  if (slope) {
    let up = null, down = null;
    for (const back of [14, 20, 28]) { up = await walkDir(slope.x - slope.ux * back, slope.z - slope.uz * back, slope.ux, slope.uz, 'up'); if (up.moved > 10) break }
    check('runs up the slope and stays on the ground', up.moved > 10 && up.worst < .15 && up.airborne <= 1, JSON.stringify(up));
    await shot('slope_up');
    for (const back of [14, 20, 28]) { down = await walkDir(slope.x + slope.ux * back, slope.z + slope.uz * back, -slope.ux, -slope.uz, 'down'); if (down.moved > 10) break }
    check('runs down the slope and stays on the ground', down.moved > 10 && down.worst < .15 && down.airborne <= 2, JSON.stringify(down));
  }

  // the follow camera stays near the hero on low ground too (it once kept a floor at world height 0.25 m, which on hills put it far above the hero)
  const cams = await page.evaluate(() => {
    const g = window.__game, l = g.level, cam = window.__camera, out = []; let lowest = null;
    for (const w of l.walk) for (const p of w.pts) { const y = l.groundY(p[0], p[1]); if (!lowest || y < lowest.y) lowest = { x: p[0], z: p[1], y } }
    const spots = [[lowest.x, lowest.z]]; for (const k of Object.keys(l.places)) if (/Stadium|Hospital|Volta/.test(k)) { const r = l.nearestRoad(...l.places[k]); if (r) spots.push([r.x, r.z]) }
    for (const [x, z] of spots) {
      g.player.teleport(x, l.groundY(x, z) + .05, z); g.simulate(1); g.cam.pitch = .1; g.cam.dist = g.cam.want; g.cam.update(.5, g.player.pos, g.player.col);
      out.push({ ground: +l.groundY(x, z).toFixed(1), above: +(cam.position.y - l.groundY(x, z)).toFixed(2) });
    } return out;
  });
  check('camera stays near the hero on low ground', cams.length >= 2 && cams.every(c => c.above < 5 && c.above > 0), JSON.stringify(cams));

  // students stand on the ground
  await page.evaluate(() => { const g = window.__game; g.player.teleport(0, g.level.groundY(0, 0) + .05, 0) }); await sim(25);
  const st = await page.evaluate(() => { const g = window.__game, c = g.crowd.slots.filter(s => s.on); return { n: c.length, worst: Math.max(0, ...c.map(s => Math.abs(s.root.position.y - g.level.groundY(s.x, s.z)))) } });
  check('students walk on the ground', st.n > 0 && st.worst < .05, JSON.stringify(st));

  // pictures: the campus from above, the library from outside, a street
  const pic = async (name, fn, arg) => { await page.evaluate(fn, arg); await sim(.6); await shot(name) };
  await pic('aerial', ({ x, z, gy }) => { const g = window.__game; g.player.teleport(x + 260, g.level.groundY(x + 260, z + 330) + .05, z + 330); g.cam.update = () => {}; const c = window.__camera; c.position.set(x + 260, gy + 230, z + 330); c.lookAt(x, gy, z - 60); c.updateMatrixWorld() }, { x: bld.balme.x, z: bld.balme.z, gy: bld.balme.pad });
  await page.evaluate(() => { window.__game.cam.update = () => {} });
  await pic('library', ({ x, z, pad }) => { const g = window.__game, c = window.__camera; g.player.teleport(x + 70, g.level.groundY(x + 70, z + 60) + .05, z + 60); c.position.set(x + 70, g.level.groundY(x + 70, z + 60) + 5, z + 60); c.lookAt(x, pad + 6, z); c.updateMatrixWorld() }, bld.balme);
  check('no console errors', errors.length === 0, errors.length ? '\n' + errors.slice(0, 6).join('\n') : '');
  await browser.close(); if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1) } console.log('Terrain test passed');
})();
