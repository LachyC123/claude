// Input-driven check of the shared movement interactions on the real server room:
// Slipstream -> Bumper -> balcony, bumper alone (must NOT reach), balcony drop vs walking down, wave carry/push.
import { Room, type P } from '../server/room';
import { BALCONY } from '../shared/arena';
import { DT } from '../shared/sim';

const ws = () => ({ readyState: 0, send() {}, close() {} }) as any;
function setup() {
  const room = new Room('SIMC', () => ({}), true);
  (room as any).startLoop = () => {};
  const a = room.join(ws(), 'Rip') as P, b = room.join(ws(), 'Clank') as P;
  room.onMessage(a, { t: 'lobby', op: 'riptide', team: 0 }); room.onMessage(b, { t: 'lobby', op: 'clank', team: 1 });
  room.startMatch();
  while (room.phase !== 'playing') room.step();
  for (const p of room.players) if (p.bot) { p.alive = false; p.respawnT = 1e9; } // keep bots out of the way
  return { room, a, b };
}
let seq = 1;
function drive(room: Room, p: P, secs: number, mz: number, yaw: number, extra: Partial<{ b: number; mx: number }> = {}, until?: () => boolean) {
  for (let t = 0; t < secs; t += DT) {
    room.onMessage(p, { t: 'in', c: [{ seq: seq++, mx: extra.mx ?? 0, mz, yaw, pitch: 0, b: extra.b ?? 0 }] });
    room.step();
    if (until?.()) return t;
  }
  return secs;
}
const place = (p: P, x: number, y: number, z: number) => { p.body.x = x; p.body.y = y; p.body.z = z; p.body.vx = p.body.vy = p.body.vz = 0; p.body.grounded = true; };
let fail = 0;
const check = (name: string, ok: boolean, detail: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); if (!ok) fail++; };

{ // 1. the headline route: current on the west promenade feeding a bumper, rider ends on the balcony
  const { room, a, b } = setup();
  place(a, -10.8, 0, 4); place(b, -12.5, 0, -6);
  room.actSlip(a); drive(room, a, 1.35, 1, 0); room.actSlip(a);
  const s = room.world.streams[0];
  check('slipstream recorded', !!s, s ? `${s.pts.length / 3} points, z ${s.pts[2]} -> ${s.pts[s.pts.length - 1]}` : 'none');
  const endZ = s.pts[s.pts.length - 1];
  const ok = room.actBumper(b, -10.8, 0, endZ - 0.6, 0);
  check('bumper placed at the current\'s mouth', ok, `at z=${(endZ - 0.6).toFixed(1)} pointing north`);
  drive(room, a, 0.5, 0, 0);
  for (const [who, p] of [['Riptide (owner team)', a], ['Clank (other team)', b]] as const) {
    place(p, -10.8, 0, 6.5);
    let maxY = 0, rode = false;
    const t = drive(room, p, 5, 1, 0, {}, () => { maxY = Math.max(maxY, p.body.y); rode ||= p.body.ride !== 0; return p.body.grounded && p.body.y > 3; });
    check(`${who}: current -> bumper -> balcony`, p.body.y > 3.3 && rode, `rode=${rode} apex=${maxY.toFixed(2)}m landed y=${p.body.y.toFixed(2)} z=${p.body.z.toFixed(1)} in ${t.toFixed(2)}s`);
  }
  // rider can hop off mid-current
  place(a, -10.8, 0, 6.5);
  drive(room, a, 0.6, 1, 0); const vz0 = a.body.vz;
  drive(room, a, 0.1, 1, 0, { b: 1 });
  check('jump leaves the current with its speed', a.body.ride === 0 && !a.body.grounded && Math.abs(a.body.vz) > 12, `in-current vz=${vz0.toFixed(1)}, airborne vz=${a.body.vz.toFixed(1)}`);
}
{ // 2. bumper alone must not reach the balcony from the deck (the combo has to matter) but does exit the pool
  const { room, a, b } = setup();
  place(b, -12.5, 0, -6); room.actBumper(b, -10.8, 0, -8.5, 0);
  place(a, -10.8, 0, -6.5);
  let maxY = 0; drive(room, a, 3, 1, 0, {}, () => { maxY = Math.max(maxY, a.body.y); return false; });
  check('bumper alone does not reach the balcony', a.body.y < 1 && maxY < BALCONY.y - 0.4, `apex ${maxY.toFixed(2)}m, ended y=${a.body.y.toFixed(2)}`);
  b.abilCd = 0; place(b, 5, -2.4, -8); room.actBumper(b, 6.5, -2.4, -8, -Math.PI / 2);
  place(a, 4.5, -2.4, -8); drive(room, a, 2.5, 1, -Math.PI / 2);
  check('bumper alone launches out of the deep end', a.body.y > -0.1, `ended y=${a.body.y.toFixed(2)} x=${a.body.x.toFixed(1)}`);
}
{ // 3. dropping off the balcony is faster than walking back down
  const { room, a } = setup();
  place(a, 0, BALCONY.y, -19);
  const drop = drive(room, a, 10, 1, Math.PI, {}, () => a.body.grounded && a.body.y < -1);
  if (drop >= 10) console.log('   stuck at', a.body.x.toFixed(2), a.body.y.toFixed(2), a.body.z.toFixed(2));
  place(a, 0, BALCONY.y, -21);
  let t = drive(room, a, 10, 1, -Math.PI / 2, {}, () => a.body.x > 11.3);            // to the east stair head
  t += drive(room, a, 10, 1, -Math.PI / 2, {}, () => a.body.y < 0.05 && a.body.x > 19);   // down the stairs
  check('balcony drop beats the stairs', drop < t * 0.7, `drop to pool floor ${drop.toFixed(2)}s vs ${t.toFixed(2)}s just to reach the bottom of the stairs`);
}
{ // 4. Breaker: carries an ally, shoves and damages an enemy once
  const { room, a, b } = setup();
  const c = room.players.find((p) => p.bot && p.team === 0)!; c.alive = true; c.hp = 200; c.prot = 0;
  c.ai = null as any; c.cmd = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, b: 0 }; // idle ally
  place(a, -8, 0, 17.2); place(c, -5, 0, 16.5); place(b, -1, 0, 18); b.prot = 0;
  a.ult = 100; room.actUlt(a);
  const c0 = c.body.x, b0 = b.body.x, hp0 = b.hp;
  drive(room, a, 1.5, 0, -Math.PI / 2);
  check('wave carries an ally', c.body.x - c0 > 6, `ally carried ${(c.body.x - c0).toFixed(1)}m east`);
  check('wave shoves and hurts an enemy once', b.body.x - b0 > 6 && hp0 - b.hp === 45, `enemy pushed ${(b.body.x - b0).toFixed(1)}m, took ${hp0 - b.hp} damage`);
}
{ // 5. Multiball: repeated hits per target are capped
  const { room, a, b } = setup();
  place(b, -24, 0, 0); place(a, -24, 0, -2.5); a.prot = 0; // inside the arcade so balls keep bouncing back
  b.ult = 100; b.yaw = 0; room.actUlt(b);
  let dmg = 0; const hp = a.hp;
  for (let t = 0; t < 8; t += DT) { a.hp = hp; a.alive = true; a.lastHurt = -99; const before = a.hp; room.step(); dmg += before - a.hp; place(a, -24, 0, -2.5); }
  check('pinball damage per target is capped', dmg > 0 && dmg <= 3 * 42, `total ${dmg} from one cast (cap ${3 * 42})`);
}
process.exit(fail ? 1 : 0);
