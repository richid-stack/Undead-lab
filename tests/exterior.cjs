// Exterior detail test: Legon builds with the facade normal maps, roof eaves, plinths and roof/wall clutter, and close views of campus and
// non-campus buildings look right. Writes docs/screens/exterior_*.png.   BASE, Q, W, H as in legon.cjs.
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
  check('Legon loads', ok, `${((Date.now() - t0) / 1000).toFixed(0)}s`); if (!ok) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  const info = await page.evaluate(() => window.__game.level.info); console.log('  ', JSON.stringify(info));
  check('buildings built', info.buildings > 2500 && info.failed === 0, `${info.buildings}, ${info.failed} failed`);
  const c = info.clutter || {}; check('clutter placed', c.ac > 200 && c.tank > 100 && c.pipe > 200, JSON.stringify(c));
  check('triangle budget', info.tris < 560000, String(info.tris));
  const sim = s => page.evaluate(s => window.__game.simulate(s), s), places = await page.evaluate(() => window.__game.level.places);
  const shot = async n => { await page.waitForTimeout(1800); await page.screenshot({ path: path.join(OUT, `exterior_${n}.png`) }); console.log('  saved exterior_' + n + '.png') };
  // stand 20 m from a landmark on the side the nearest road is on, and look at it
  const look = async (name, label, dist = 20, pitch = .06) => {
    const p = places[label]; if (!p) { console.log('  (no label for ' + label + ')'); return }
    const r = await page.evaluate(([x, z]) => window.__game.level.nearestRoad(x, z), p); let dx = r.x - p[0], dz = r.z - p[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const d = Math.min(l, dist), x = p[0] + dx * d, z = p[1] + dz * d, yaw = Math.atan2(p[0] - x, p[1] - z);
    await page.evaluate(({ x, z, yaw, pitch }) => { const g = window.__game; g.player.teleport(x, (g.level.groundY ? g.level.groundY(x, z) : 0) + .05, z); g.player.heading = yaw; g.cam.yaw = yaw; g.cam.pitch = pitch }, { x, z, yaw, pitch }); await sim(1.5); await shot(name)
  };
  for (const [n, l] of [['commonwealth', 'Commonwealth Hall Library'], ['volta', 'Volta Hall'], ['great_hall', 'Great Hall'], ['night_market', 'Night Market'], ['hospital', 'University of Ghana Hospital']]) await look(n, l);
  await look('commonwealth_close', 'Commonwealth Hall Library', 9, .12);
  check('no console errors', errors.length === 0, errors.length ? '\n' + errors.slice(0, 6).join('\n') : '');
  await browser.close(); if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1) } console.log('Exterior test passed');
})();
