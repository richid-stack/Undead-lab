// Ambient students test: the pool builds, students appear near the hero, walk along the footpaths, wait at stops, block the hero's way and
// are not hit by the camera or weapon rays. Writes docs/screens/students_*.png.   BASE, Q, W, H as in legon.cjs.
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
  const t0 = Date.now();
  await page.goto(`${BASE}?play=1&map=legon&hero=kwesi&q=${Q}`, { waitUntil: 'load', timeout: 120000 });
  const ok = await page.waitForFunction(() => window.__playing && window.__game && !document.getElementById('load'), null, { timeout: 280000, polling: 200 }).then(() => true).catch(() => false);
  check('Legon loads with the first students', ok, `${((Date.now() - t0) / 1000).toFixed(0)}s`); if (!ok) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  const info0 = await page.evaluate(() => window.__game.crowd && window.__game.crowd.info()); check('crowd exists', !!info0, JSON.stringify(info0)); if (!info0) { await browser.close(); process.exit(1) }
  check('path network', info0.edges > 1000, `${info0.edges} edges, ${info0.stops} stops`);
  const sim = s => page.evaluate(s => window.__game.simulate(s), s), snap = () => page.evaluate(() => window.__game.crowd.slots.filter(s => s.on).map(s => [s.x, s.z, s.mode, s.state]));
  const shot = async n => { await page.waitForTimeout(1800); await page.screenshot({ path: path.join(OUT, `students_${n}.png`) }); console.log('  saved students_' + n + '.png') };
  const at = async (x, z, yaw, pitch = .1) => { await page.evaluate(({ x, z, yaw, pitch }) => { const g = window.__game; g.player.teleport(x, (g.level.groundY ? g.level.groundY(x, z) : 0) + .05, z); g.player.heading = yaw; g.cam.yaw = yaw; g.cam.pitch = pitch }, { x, z, yaw, pitch }); await sim(1) };
  const places = await page.evaluate(() => window.__game.level.places), bal = places['The Balme Library'], nm = places['Night Market'];
  // students appear and walk
  await at(bal[0] + 25, bal[1] + 40, 0); await sim(8); const a = await snap(); check('students appear near the hero', a.length >= 6, `${a.length} active`);
  const dist = a.map(s => Math.hypot(s[0] - (bal[0] + 25), s[1] - (bal[1] + 40))); check('they stay within sight range', Math.max(...dist) < 115, `max ${Math.max(...dist).toFixed(0)} m, min ${Math.min(...dist).toFixed(0)} m`);
  check('most are walking', a.filter(s => s[2] === 'walk').length >= a.length * .5, `${a.filter(s => s[2] === 'walk').length} walking, ${a.filter(s => s[2] === 'wait').length} waiting`);
  const b0 = await snap(); await sim(4); const b1 = await snap(); let moved = 0; const ids = await page.evaluate(() => window.__game.crowd.slots.map(s => s.on)); void ids;
  const mv = await page.evaluate(async () => { const c = window.__game.crowd, before = c.slots.map(s => [s.x, s.z, s.on]); window.__game.simulate(4); return c.slots.map((s, i) => before[i][2] && s.on ? Math.hypot(s.x - before[i][0], s.z - before[i][1]) : 0).filter(d => d > 0) });
  moved = mv.filter(d => d > 2).length; check('walkers cover ground (4 s)', moved >= 3, `${moved} moved more than 2 m, median ${mv.sort((p, q) => p - q)[mv.length >> 1]?.toFixed(1)} m`); void b0; void b1;
  // all twelve looks arrive while playing
  const done = await page.evaluate(() => Promise.race([window.__game.crowd.built.then(() => true), new Promise(r => setTimeout(() => r(false), 200000))])); const info = await page.evaluate(() => window.__game.crowd.info());
  check('all looks built in the background', done && info.looks === 12 && info.slots === 36, JSON.stringify({ looks: info.looks, slots: info.slots }));
  const kinds = new Set(info.people); check('different outfits and hair', kinds.size >= 10, `${kinds.size} different`);
  // stand 7 m in front of a walking student, looking at them
  const meet = async () => { const s = await page.evaluate(() => { const c = window.__game.crowd.slots.filter(s => s.on && s.mode === 'walk'); const p = window.__game.player.pos; c.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)); const s = c[0]; return s && { x: s.x, z: s.z, yaw: s.yaw } });
    if (!s) return null; const hx = s.x + Math.sin(s.yaw) * 7, hz = s.z + Math.cos(s.yaw) * 7, yaw = Math.atan2(s.x - hx, s.z - hz); await at(hx, hz, yaw, .08); return { hx, hz } };
  await at(bal[0] + 25, bal[1] + 40, 0); await sim(8); const spot = await meet(); check('found a student to meet', !!spot);
  const caps = await page.evaluate(() => window.__game.crowd.slots.filter(s => s.on && s.rb && s.rb.isEnabled()).length); check('nearby students have capsules', caps >= 1, `${caps}`);
  const pass = await page.evaluate(() => { const g = window.__game, c = g.crowd.slots.find(s => s.on && s.rb && s.rb.isEnabled()); if (!c) return null; const { RAPIER, world } = g.P, ray = new RAPIER.Ray({ x: c.x - 3, y: c.y + .9, z: c.z }, { x: 1, y: 0, z: 0 });
    const own = world.castRay(ray, 6, true, undefined, 0x00010001), all = world.castRay(ray, 6, true); return { filtered: own ? own.timeOfImpact : null, unfiltered: all ? all.timeOfImpact : null } });
  check('capsules are solid for the hero but not for rays', !!pass && pass.unfiltered != null && (pass.filtered == null || pass.filtered > pass.unfiltered + .5), JSON.stringify(pass));
  await shot('close'); const ri = await page.evaluate(() => { const r = window.__renderer.info.render; return { calls: r.calls, tris: r.triangles } }); console.log('  one frame with the crowd:', JSON.stringify(ri));
  // pictures
  const look = async (name, x, z, tx, tz, wait = 6) => { const yaw = Math.atan2(tx - x, tz - z); await at(x, z, yaw, .1); await sim(wait); await shot(name) };
  await look('wide', bal[0] + 25, bal[1] + 40, bal[0], bal[1], 4); await look('night_market', nm[0] + 20, nm[1] + 25, nm[0], nm[1], 8);
  const stop = await page.evaluate(() => window.__game.level.spots.stops[5] || window.__game.level.spots.stops[0]); if (stop) { await look('bus_stop', stop[0] - Math.sin(stop[2]) * 10, stop[1] - Math.cos(stop[2]) * 10, stop[0], stop[1], 10) }
  check('no console errors', errors.length === 0, errors.length ? '\n' + errors.slice(0, 6).join('\n') : '');
  await browser.close(); if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1) } console.log('Students test passed');
})();
