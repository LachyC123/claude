// Headless all-bot match at full sim speed: checks the layout plays, the mode resolves and bots do not get stuck.
import { Room } from '../server/room';
import { SPEC } from '../shared/protocol';
import { inCapture } from '../shared/arena';

const room = new Room('TEST', () => ({}), true);
const fakeTimer = setInterval(() => {}, 1e6);
(room as any).startLoop = () => {};
room.difficulty = Number(process.argv[2] ?? 1);
room.startMatch();
const kinds: Record<string, number> = {};
let ticks = 0, balc = 0, pool = 0, flankW = 0, flankE = 0, capFlips = 0, overtime = 0;
const orig = room.ev;
while (room.phase !== 'ended' && ticks < 60 * 60 * 12) {
  room.step(); ticks++;
  for (const p of room.players) {
    if (p.team === SPEC || !p.alive) continue;
    if (p.body.y > 3) balc++;
    if (inCapture(p.body.x, p.body.y, p.body.z)) pool++;
    if (p.body.x < -15.4 && p.body.z < 12 && p.body.z > -16) flankW++;
    if (p.body.x > 15.4 && p.body.z < 12 && p.body.z > -16) flankE++;
  }
}
void orig; clearInterval(fakeTimer);
const s = (n: number) => (n / 60).toFixed(0) + 's';
console.log(`finished=${room.phase === 'ended'} in ${s(ticks)} sim-time, winner=${room.winner}, score ${room.scores.join('-')}`);
console.log(`player-seconds: on point ${s(pool)}, balcony ${s(balc)}, arcade ${s(flankW)}, cabins ${s(flankE)}`);
for (const p of room.players) console.log(`  T${p.team} ${p.op.padEnd(8)} ${p.name.padEnd(14)} K${p.kills} D${p.deaths} dmg ${Math.round(p.dmgDone)} cap ${Math.round(p.capTime)}s`);
console.log(`nav failures: ${room.navFails.length}`);
for (const f of room.navFails.slice(0, 12)) console.log(`  ${f.who} at ${f.x.toFixed(1)},${f.y.toFixed(1)},${f.z.toFixed(1)} -> ${f.to}`);
void kinds; void capFlips; void overtime;
process.exit(room.phase === 'ended' ? 0 : 1);
