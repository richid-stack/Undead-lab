// Legon map test: loads ?play=1&map=legon, checks the build (buildings, roads, walls, trees), that the hero stands on the ground at the
// Main Entrance and can walk, and takes screenshots at the entrance and the main landmarks. Writes docs/screens/legon_*.png.
//   npm run build && npm run preview &     then     node tests/legon.cjs      (BASE, Q, W, H, SHOTS as in play.cjs)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4173/', Q = process.env.Q || 'low', W = +(process.env.W || 1280), H = +(process.env.H || 720), SHOTS = process.env.SHOTS !== '0';
const OUT = path.resolve(__dirname, '..', 'docs', 'screens'), IGNORE = /GPU stall|ReadPixels|Automatic fallback|WebGL: INVALID|favicon|deprecated/;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync'] });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  const errors = [], fails = []; page.on('console', m => { const t = m.text(); if (IGNORE.test(t)) return; if (m.type() === 'error' || /Shader Error|WebGLProgram|GAME FAIL|BUILD FAIL|building failed/.test(t)) errors.push(t.slice(0, 800)) });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 500))); page.on('requestfailed', r => errors.push('REQUEST FAILED: ' + r.url()));
  const check = (n, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${info ? '  ' + info : ''}`); if (!ok) fails.push(n) };
  const t0 = Date.now();
  await page.goto(`${BASE}?play=1&map=legon&hero=kwesi&q=${Q}`, { waitUntil: 'load', timeout: 120000 });
  const ok = await page.waitForFunction(() => window.__playing && window.__game && !document.getElementById('load'), null, { timeout: 280000, polling: 200 }).then(() => true).catch(() => false);
  check('Legon loads', ok, `${((Date.now() - t0) / 1000).toFixed(0)}s`); if (!ok) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  const info = await page.evaluate(() => window.__game.level.info); console.log('  ', JSON.stringify(info));
  check('buildings', info.buildings > 2500, String(info.buildings)); check('roads', info.roads > 1000, String(info.roads)); check('no failed buildings', info.failed === 0, String(info.failed)); check('trees', info.trees > 1000, String(info.trees));
  const sim = s => page.evaluate(s => window.__game.simulate(s), s), st = () => page.evaluate(() => { const p = window.__game.player; return { x: p.pos.x, y: p.pos.y - .9 - (window.__game.level.groundY ? window.__game.level.groundY(p.pos.x, p.pos.z) : 0), z: p.pos.z, grounded: p.grounded } });
  await sim(1.5); let a = await st(); check('stands on the ground at the entrance', a.grounded && Math.abs(a.y) < .15, JSON.stringify(a));
  const key = async (k, sec) => { await page.keyboard.down(k); await sim(sec); await page.keyboard.up(k) };
  const b0 = await st(); await key('KeyW', 3); const b1 = await st(); check('walks', Math.hypot(b1.x - b0.x, b1.z - b0.z) > 3, `${Math.hypot(b1.x - b0.x, b1.z - b0.z).toFixed(1)} m`);
  const shot = async n => { if (!SHOTS) return; await page.waitForTimeout(1800); await page.screenshot({ path: path.join(OUT, `legon_${n}.png`) }); console.log('  saved legon_' + n + '.png') };
  const at = async (x, z, yaw, pitch = .12) => { await page.evaluate(({ x, z, yaw, pitch }) => { const g = window.__game; g.player.teleport(x, (g.level.groundY ? g.level.groundY(x, z) : 0) + .05, z); g.player.heading = yaw; g.cam.yaw = yaw; g.cam.pitch = pitch }, { x, z, yaw, pitch }); await sim(1.2) };
  const places = await page.evaluate(() => window.__game.level.places), sp = await page.evaluate(() => ({ ...window.__game.level.spawn, h: window.__game.level.heading }));
  await at(sp.x, sp.z, sp.h); await shot('entrance');
  // stand on the road nearest each landmark and look at it
  const look = async (name, label) => { const p = places[label]; if (!p) { console.log('  (no label for ' + label + ')'); return }
    const r = await page.evaluate(([x, z]) => window.__game.level.nearestRoad(x, z), p); const yaw = Math.atan2(p[0] - r.x, p[1] - r.z); await at(r.x, r.z, yaw, .1); await shot(name) };
  check('Balme Library is on the map', !!places['The Balme Library']);
  for (const [n, l] of [['balme', 'The Balme Library'], ['night_market', 'Night Market'], ['commonwealth', 'Commonwealth Hall Library'], ['volta', 'Volta Hall'], ['great_hall', 'Great Hall'], ['stadium', 'University of Ghana Sports Stadium'], ['hospital', 'University of Ghana Hospital']]) await look(n, l);
  const bal = places['The Balme Library'];
  if (bal) { await page.evaluate(([x, z]) => { const g = window.__game; const gy = g.level.groundY ? g.level.groundY(x, z) : 0; g.player.teleport(x + 140, g.level.groundY(x + 140, z + 230) + .05, z + 230); g.cam.update = () => {}; const c = window.__camera; c.position.set(x + 140, gy + 150, z + 230); c.lookAt(x, gy, z - 40); c.updateMatrixWorld() }, bal); await sim(.5); await shot('aerial') }
  check('no console errors', errors.length === 0, errors.length ? '\n' + errors.slice(0, 6).join('\n') : '');
  await browser.close(); if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1) } console.log('Legon test passed');
})();
