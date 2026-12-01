// Balme Library interior test: the building builds, doors exist, the hero can walk in through the main door and stand on the floor,
// and screenshots show the doorway, the corridor, a reading hall and a plan view (roof and upper floor clipped away).
// Writes docs/screens/interior_*.png.   BASE, Q, W, H as in legon.cjs.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4173/', Q = process.env.Q || 'low', W = +(process.env.W || 1280), H = +(process.env.H || 720);
const OUT = path.resolve(__dirname, '..', 'docs', 'screens'), IGNORE = /GPU stall|ReadPixels|Automatic fallback|WebGL: INVALID|favicon|deprecated/;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync'] });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  const errors = [], fails = []; page.on('console', m => { const t = m.text(); if (IGNORE.test(t)) return; if (m.type() === 'error' || /Shader Error|WebGLProgram|INTERIOR FAIL|prop failed/.test(t)) errors.push(t.slice(0, 800)) });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 500)));
  const check = (n, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${info ? '  ' + info : ''}`); if (!ok) fails.push(n) };
  await page.goto(`${BASE}?play=1&map=legon&hero=kwesi&q=${Q}`, { waitUntil: 'load', timeout: 120000 });
  const ok = await page.waitForFunction(() => window.__playing && window.__game && !document.getElementById('load'), null, { timeout: 280000, polling: 200 }).then(() => true).catch(() => false);
  check('Legon loads', ok); if (!ok) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  const it = await page.evaluate(() => window.__game.level.interior); check('interior built', !!it); if (!it) { console.log(errors.join('\n')); await browser.close(); process.exit(1) }
  console.log('  ', JSON.stringify(it.info));
  check('doors', it.info.doors >= 4, String(it.info.doors)); check('no sealed rooms', it.info.sealed === 0, `${it.info.sealed} sealed`); check('rooms and furniture', it.info.shelves > 20 && it.info.tables > 3 && it.info.chairs > 10, `${it.info.shelves} shelves, ${it.info.tables} tables, ${it.info.chairs} chairs`);
  const sim = s => page.evaluate(s => window.__game.simulate(s), s), st = () => page.evaluate(() => { const p = window.__game.player; return { x: p.pos.x, y: p.pos.y - .9 - (window.__game.level.groundY ? window.__game.level.groundY(p.pos.x, p.pos.z) : 0), z: p.pos.z, grounded: p.grounded } });
  const shot = async n => { await page.waitForTimeout(2000); await page.screenshot({ path: path.join(OUT, `interior_${n}.png`) }); console.log('  saved interior_' + n + '.png') };
  const at = async (x, z, yaw, pitch = .08) => { await page.evaluate(({ x, z, yaw, pitch }) => { const g = window.__game; g.player.teleport(x, (g.level.groundY ? g.level.groundY(x, z) : 0) + .05, z); g.player.heading = yaw; g.cam.yaw = yaw; g.cam.pitch = pitch }, { x, z, yaw, pitch }); await sim(1.5) };
  const doors = it.doors.filter(d => !d.hole), main = doors.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0], inYaw = Math.atan2(-main.nx, -main.nz);
  await at(main.x + main.nx * 6, main.z + main.nz * 6, inYaw); await shot('door');
  await at(main.x + main.nx * 2, main.z + main.nz * 2, inYaw); await sim(1); const walk = async s => { await page.keyboard.down('KeyW'); await sim(s); await page.keyboard.up('KeyW') };
  await walk(2.5); const a = await st(); const entered = await page.evaluate(([x, z, nx, nz]) => { const p = window.__game.player.pos; return -((p.x - x) * nx + (p.z - z) * nz) }, [main.x, main.z, main.nx, main.nz]);
  check('walks in through the main door', entered > 1.5, `${entered.toFixed(1)} m inside`); check('stands on the floor inside', a.grounded && Math.abs(a.y) < .2, JSON.stringify(a)); await shot('inside_door');
  await walk(4); await shot('inside_deeper'); await walk(5); await shot('inside_far');
  // one shot in the middle of the biggest room of each kind
  const spots = it.info.spots; console.log('  rooms', JSON.stringify(it.info.rooms), 'spots', JSON.stringify(spots));
  for (const kind of Object.keys(spots)) { const [x, z] = spots[kind]; await at(x, z, .6, .1); const s = await st(); check(`standing in a ${kind}`, s.grounded && Math.abs(s.y) < .2, `${spots[kind][2]} m², y ${s.y.toFixed(2)}`); await shot('room_' + kind) }
  // plan view: clip everything above the ground-floor ceiling and look straight down
  const planPad = await page.evaluate(({ mid, storey }) => {
    const g = window.__game, r = window.__renderer, c = window.__camera; const pad = g.level.groundY ? g.level.groundY(mid[0], mid[1]) : 0; g.player.teleport(mid[0], pad + .05, mid[1]); g.cam.update = () => {};
    r.localClippingEnabled = true; r.clippingPlanes = [{ normal: { x: 0, y: -1, z: 0 }, constant: pad + storey - .2 }];
    return pad;
  }, { mid: it.info.mid, storey: it.info.storey });
  await sim(.5);
  for (const [name, cx, cz, h] of [['plan_west', it.info.mid[0] - 55, it.info.mid[1], 75], ['plan_east', it.info.mid[0] + 55, it.info.mid[1], 75]]) {
    await page.evaluate(({ cx, cz, h, pad }) => { const c = window.__camera; c.position.set(cx, pad + h, cz); c.up.set(0, 0, -1); c.lookAt(cx, pad, cz); c.updateMatrixWorld() }, { cx, cz, h, pad: planPad });
    await shot(name);
  }
  check('no console errors', errors.length === 0, errors.length ? '\n' + errors.slice(0, 6).join('\n') : '');
  await browser.close(); if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1) } console.log('Interior test passed');
})();
