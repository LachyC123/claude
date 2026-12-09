// Human-controlled check of the headline route in real browsers: two players on the same team walk out with
// keyboard input, Riptide skates a Slipstream, Clank previews + places a Bumper at its mouth, both ride to the balcony.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://localhost:8080', EXTRA = process.env.EXTRA ?? '&gray=1', SHOTS = process.env.SHOTS || 'shots';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
async function client(name) { const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(name + ': ' + e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(name + ': ' + m.text())); return p; }
const A = await client('A'), B = await client('B');
await A.goto(`${BASE}/?test=1${EXTRA}`); await A.fill('#name', 'Riptide'); await A.click('#btnCreate'); await A.waitForSelector('#lobby.on');
const code = await A.textContent('#lobCode');
await B.goto(`${BASE}/?room=${code}&test=1${EXTRA}`); await B.fill('#name', 'Clank'); await B.click('#btnJoin'); await B.waitForSelector('#lobby.on');
await A.click('#ops .op[data-op=riptide]'); await B.click('#ops .op[data-op=clank]');
await B.click('#btnSwapTeam'); await A.selectOption('#diff', '3'); await A.waitForTimeout(300);
console.log('teams:', await A.evaluate(() => __ui.room.players.map((p) => `${p.name}:${p.team}:${p.op}`).join(' ')));
await A.click('#btnStart'); await A.waitForFunction(() => __game.room?.phase === 'playing', null, { timeout: 15000 });
const state = (p) => p.evaluate(() => ({ x: +__game.body.x.toFixed(2), y: +__game.body.y.toFixed(2), z: +__game.body.z.toFixed(2), alive: __game.alive, hp: __game.myHp }));
// steer like a player would: turn the view toward the waypoint, hold W
async function walk(p, pts) {
  for (const [x, z] of pts) {
    await p.keyboard.down('KeyW');
    await p.evaluate(([x, z]) => new Promise((res) => { const t0 = performance.now(); const f = () => { const g = __game, dx = x - g.body.x, dz = z - g.body.z; g.yaw = Math.atan2(-dx, -dz); g.pitch = 0; if (Math.hypot(dx, dz) < 0.5 || performance.now() - t0 > 12000) res(); else requestAnimationFrame(f); }; f(); }), [x, z]);
    await p.keyboard.up('KeyW');
  }
}
const out = [[-16.3, 21.8], [-13, 18.5], [-10.8, 12.5]];
await Promise.all([walk(A, [...out, [-10.8, 5]]), walk(B, [...out, [-12.4, 9], [-12.9, -3.5]])]);
console.log('A in position', JSON.stringify(await state(A)), 'B', JSON.stringify(await state(B)));
// Riptide: E, skate north, E
await A.evaluate(() => { __game.yaw = 0; __game.pitch = 0; });
await A.keyboard.press('KeyE'); await A.keyboard.down('KeyW'); await A.waitForTimeout(1350); await A.keyboard.press('KeyE'); await A.keyboard.up('KeyW');
await A.waitForTimeout(500);
const stream = await A.evaluate(() => __game.simWorld.streams.filter((s) => Math.abs(s.pts[0] + 10.8) < 1.5 && Math.abs(s.pts[2] - 5) < 2.5).map((s) => ({ n: s.pts.length / 3, z0: s.pts[2], z1: s.pts[s.pts.length - 1], x1: s.pts[s.pts.length - 3] }))[0]);
console.log('slipstream', JSON.stringify(stream));
// Clank: hold E, aim the preview at the mouth of the current, turn the arrow north, release
const tx = stream.x1, tz = stream.z1 - 0.7;
await B.keyboard.down('KeyE');
const aim = await B.evaluate(([tx, tz]) => new Promise((res) => {
  const g = __game; let n = 0;
  g.yaw = Math.atan2(-(tx - g.body.x), -(tz - g.body.z)); g.pitch = -0.3;
  const f = () => { const ex = tx - g.previewPos.x, ez = tz - g.previewPos.z; n++;
    // nudge the mouse like a player lining up the ghost: right/left for sideways error, up/down for distance
    if (n > 3) { g.yaw -= (ex * Math.cos(g.yaw) - ez * Math.sin(g.yaw)) * 0.03; g.pitch = Math.max(-1.2, Math.min(0.2, g.pitch + (ex * -Math.sin(g.yaw) + ez * -Math.cos(g.yaw)) * 0.02)); }
    g.previewRot = -g.yaw;
    if ((n > 5 && Math.hypot(ex, ez) < 0.3 && g.previewOk) || n > 500) res({ ok: g.previewOk, err: +Math.hypot(ex, ez).toFixed(2), n, px: +g.previewPos.x.toFixed(2), pz: +g.previewPos.z.toFixed(2) }); else requestAnimationFrame(f); };
  f(); }), [tx, tz]);
await B.screenshot({ path: `${SHOTS}/route-preview.png` });
await B.keyboard.up('KeyE'); await B.waitForTimeout(400);
console.log('bumper preview', JSON.stringify(aim), 'placed:', JSON.stringify(await B.evaluate(() => __game.simWorld.bumpers.filter((b) => b.x < -8).map((b) => ({ x: b.x, z: b.z, dx: b.dx, dz: b.dz })))));
// both go back to the start of the current and simply hold W into it
async function ride(p, name) {
  await walk(p, [[-13, -5.8], [-13, 4.8], [-13.2, 7], [-10.8, 7.2]]); // step off the current, walk round to its start
  await p.evaluate(() => { __game.yaw = 0; __game.pitch = -0.1; });
  if (process.env.DEBUG) console.log('pre-ride', JSON.stringify(await p.evaluate(() => ({ t: __game.simWorld.time, yaw: __game.yaw, b: __game.body, streams: __game.simWorld.streams.map((s) => [s.t0, s.t1, s.pts[0], s.pts[2]]), bumpers: __game.simWorld.bumpers.map((b) => [b.x, b.y, b.z, b.t1]) }))));
  await p.keyboard.down('KeyW');
  const r = await p.evaluate(() => new Promise((res) => { let maxY = 0, rode = false, bumped = false; const t0 = performance.now(); const f = () => { const b = __game.body; maxY = Math.max(maxY, b.y); rode ||= b.ride !== 0; bumped ||= b.bumpCd > 0; if ((b.grounded && b.y > 3.2) || performance.now() - t0 > 6000) res({ rode, bumped, apex: +maxY.toFixed(2), y: +b.y.toFixed(2), z: +b.z.toFixed(1), secs: +((performance.now() - t0) / 1000).toFixed(2) }); else requestAnimationFrame(f); }; f(); }));
  await p.keyboard.up('KeyW');
  console.log(`${name}: ${r.y > 3.2 ? 'ON THE BALCONY' : 'did not make it'}`, JSON.stringify(r));
  return r.y > 3.2;
}
const [okA, okB] = await Promise.all([ride(A, 'Riptide rides current -> bumper'), ride(B, 'Clank rides current -> bumper')]);
await A.waitForTimeout(300); await A.screenshot({ path: `${SHOTS}/route-balconyA.png` });
console.log('server agrees (other client sees them on the balcony):', await A.evaluate(() => [...__game.players.values()].filter((c) => c.y > 3).map((c) => c.name).join(', ')));
console.log('console errors:', errs.length ? errs : 'none');
await browser.close(); process.exit(okA && okB ? 0 : 1);
