// Pass-4 screenshots through the normal player flow: player height in the pool, then a contested fight.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://localhost:8080', SHOTS = process.env.SHOTS || 'shots', OP = process.env.OP || 'riptide';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`${BASE}/?test=1`); await p.fill('#name', 'Lachy'); await p.click('#btnCreate'); await p.waitForSelector('#lobby.on');
await p.click(`#ops .op[data-op=${OP}]`); await p.waitForTimeout(200); if (process.env.PRACTICE) await p.selectOption('#diff', '3');
await p.click('#btnStart');
await p.waitForFunction(() => __game.room?.phase === 'playing', null, { timeout: 20000 });
async function walk(pts) { for (const [x, z] of pts) { await p.keyboard.down('KeyW'); await p.evaluate(([x, z]) => new Promise((res) => { const t0 = performance.now(); const f = () => { const g = __game, dx = x - g.body.x, dz = z - g.body.z; g.yaw = Math.atan2(-dx, -dz); g.pitch = -0.05; if (Math.hypot(dx, dz) < 0.6 || performance.now() - t0 > 9000 || !g.alive) res(); else requestAnimationFrame(f); }; f(); }), [x, z]); await p.keyboard.up('KeyW'); } }
await walk([[-16.3, 21.8], [-8, 17.2], [-5, 14.5], [-5.5, 8], [-6, -9.5]]);
await p.evaluate(() => { __game.yaw = Math.atan2(-(1 - __game.body.x), -(4 - __game.body.z)); __game.pitch = 0.02; });
await p.waitForTimeout(600);
if (process.env.PRACTICE) { await p.screenshot({ path: `${SHOTS}/pool-player-height.png` }); console.log('pool shot at', await p.evaluate(() => JSON.stringify([__game.body.x.toFixed(1), __game.body.y.toFixed(1), __game.body.z.toFixed(1)]))); }
if (process.env.PRACTICE) { await browser.close(); process.exit(0); }
console.log('pool shot at', await p.evaluate(() => JSON.stringify([__game.body.x.toFixed(1), __game.body.y.toFixed(1), __game.body.z.toFixed(1)])));
// go fight on the point: face the nearest visible enemy, strafe, shoot, use abilities
await walk([[-4.2, -0.5]]);
await p.evaluate(() => { window.__auto = setInterval(() => { const g = __game; let best = null, bd = 1e9; for (const c of g.players.values()) { if (c.team === g.myTeam || !(c.fl & 1)) continue; const d = Math.hypot(c.x - g.body.x, c.z - g.body.z); if (d < bd) { bd = d; best = c; } } if (best) { const dx = best.x - g.body.x, dz = best.z - g.body.z; g.yaw = Math.atan2(-dx, -dz) - 0.08; g.pitch = Math.atan2(best.y + 1.0 - g.body.y - 1.6, bd); } }, 50); });
await p.keyboard.down('KeyJ');
let n = 0;
for (let i = 0; i < 60 && n < 8; i++) {
  await p.keyboard.down(i % 2 ? 'KeyA' : 'KeyD'); await p.waitForTimeout(700); await p.keyboard.up(i % 2 ? 'KeyA' : 'KeyD');
  if (i % 5 === 2) await p.keyboard.press('KeyE');
  await p.keyboard.press('KeyQ');
  const s = await p.evaluate(() => { const g = __game, m = g.match; let near = 0; for (const c of g.players.values()) if (c.team !== g.myTeam && (c.fl & 1) && Math.hypot(c.x - g.body.x, c.z - g.body.z) < 14) near++; return { n0: m[5], n1: m[6], near, alive: g.alive, ents: g.simWorld.streams.length + g.simWorld.bumpers.length + g.simWorld.waves.length }; });
  if (!s.alive) { await p.waitForFunction(() => __game.alive, null, { timeout: 9000 }).catch(() => {}); await walk([[-16.3, 21.8], [-8, 17.2], [-5, 14.5], [-4.5, 3]]); continue; }
  if (s.n0 > 0 && s.n1 > 0 && s.near > 0) { n++; await p.screenshot({ path: `${SHOTS}/fight-${n}.png` }); console.log('fight shot', n, JSON.stringify(s)); }
}
await browser.close();
