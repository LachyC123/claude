// Two independent browser sessions: create a room, join by invite link, play, finish, rematch.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
const EXTRA = process.env.EXTRA ?? '&gray=1';
const SHOTS = process.env.SHOTS || 'shots';
const log = (...a) => console.log(...a);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
async function client(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); // separate context = separate session storage
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errs.push(`${name}: ${e.message}`));
  return page;
}
const A = await client('A'), B = await client('B');
await A.goto(`${BASE}/?test=1${EXTRA}`);
await A.fill('#name', 'Lachy'); await A.click('#btnCreate');
await A.waitForSelector('#lobby.on');
const code = await A.textContent('#lobCode'); const invite = await A.textContent('#invite');
log('room', code, 'invite', invite);
await B.goto(`${BASE}/?room=${code}&test=1${EXTRA}`);
await B.fill('#name', 'Brother'); await B.click('#btnJoin');
await B.waitForSelector('#lobby.on');
await B.click('#ops .op[data-op=clank]'); await A.click('#ops .op[data-op=riptide]');
await A.waitForTimeout(300);
log('lobby A teams:', await A.evaluate(() => __ui.room.players.map((p) => `${p.name}:${p.team}:${p.op}`).join(' ')));
await A.screenshot({ path: `${SHOTS}/e2e-lobby.png` });
await A.click('#btnStart');
await A.waitForFunction(() => __game.room?.phase === 'playing', null, { timeout: 15000 });
const pos = (p) => p.evaluate(() => { const g = __game; return { x: +g.body.x.toFixed(2), y: +g.body.y.toFixed(2), z: +g.body.z.toFixed(2), alive: g.alive, team: g.myTeam, others: [...g.players.values()].map((c) => `${c.name}@${c.x.toFixed(1)},${c.z.toFixed(1)}`).join(' ') }; });
log('A start', JSON.stringify(await pos(A))); log('B start', JSON.stringify(await pos(B)));
await A.keyboard.down('KeyW'); await B.keyboard.down('KeyW');
await A.waitForTimeout(1500);
await A.keyboard.up('KeyW'); await B.keyboard.up('KeyW');
await A.waitForTimeout(300);
log('A moved', JSON.stringify(await pos(A))); log('B moved', JSON.stringify(await pos(B)));
await A.screenshot({ path: `${SHOTS}/e2e-playA.png` }); await B.screenshot({ path: `${SHOTS}/e2e-playB.png` });
if (process.env.FULL) {
  // let the bots finish the match while both humans idle/shoot, then rematch with swapped teams
  await A.keyboard.down('KeyJ');
  await A.waitForFunction(() => __game.room?.phase === 'ended', null, { timeout: 420000, polling: 1000 });
  log('ended', await A.evaluate(() => JSON.stringify({ w: __ui.room.winner, s: __ui.room.scores })), 'B sees', await B.evaluate(() => JSON.stringify({ w: __ui.room.winner, s: __ui.room.scores })));
  await A.screenshot({ path: `${SHOTS}/e2e-end.png` });
  const teamsBefore = await A.evaluate(() => __ui.room.players.filter((p) => !p.bot).map((p) => p.name + p.team).join(','));
  await B.click('#btnSwap');
  await A.waitForFunction(() => __game.room?.phase === 'playing', null, { timeout: 15000 });
  log('rematch teams', teamsBefore, '->', await A.evaluate(() => __ui.room.players.filter((p) => !p.bot).map((p) => p.name + p.team).join(',')), 'round', await A.evaluate(() => __ui.room.round));
  // drop B and reconnect: slot and room persist
  await B.reload(); await B.waitForFunction(() => window.__game?.room?.phase === 'playing' && __game.myTeam < 2, null, { timeout: 15000 });
  log('B reconnected as', await B.evaluate(() => __ui.room.players.find((p) => p.id === __ui.myId).name), 'humans:', await A.evaluate(() => __ui.room.players.filter((p) => !p.bot).length));
}
log('console errors:', errs.length ? errs : 'none');
await browser.close();
