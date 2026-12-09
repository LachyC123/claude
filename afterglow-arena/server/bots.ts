// Bot brain: produces the same input commands a human client would send.
import { CAPTURE, groundAt, inCapture, los } from '../shared/arena';
import { NAV, findPath, navId, nearestNode, type NavNode } from '../shared/nav';
import { BUMPER, OPS } from '../shared/ops';
import { SPEC } from '../shared/protocol';
import { BTN, DT, EYE, type Cmd } from '../shared/sim';
import type { P, Room } from './room';

const ROUTES = ['pool', 'pool', 'flank', 'flank', 'prom', 'balcony'];
const POINT_NODES = ['pointC', 'pointSW', 'pointSE', 'pointN', 'rampMW', 'rampME'];
const DIFF = [
  { err: 0.13, react: 0.6, turn: 4.5, burst: 0.6 },
  { err: 0.075, react: 0.4, turn: 6.5, burst: 0.8 },
  { err: 0.04, react: 0.24, turn: 9, burst: 0.95 },
  { err: 0.1, react: 0.5, turn: 5, burst: 0 }, // practice: bots play the objective but hold fire
];

export class Bot {
  mode = 'objective';
  private path: number[] = []; private pi = 0;
  private route = 'pool';
  private yaw = 0; private pitch = 0;
  private targetId = 0; private seenT = 0; private lostT = 0; private percT = 0;
  private strafe = 1; private strafeT = 0;
  private dwell = 0; private repathT = 0;
  private stuckT = 0; private stuckN = 0; private lx = 0; private lz = 0; private jumpT = 0; private sideT = 0;
  private noise = 0; private noiseV = 0;
  private fresh = true;
  private perchT = 0;

  reset() { this.path = []; this.pi = 0; this.fresh = true; this.mode = 'objective'; this.targetId = 0; this.stuckN = 0; this.stuckT = 0; }
  debugPath(): number[] { const o: number[] = []; for (let i = this.pi; i < this.path.length; i++) { const n = NAV[this.path[i]]; o.push(n.x, n.y, n.z); } return o; }

  think(room: Room, p: P): Cmd {
    const c: Cmd = { seq: 0, mx: 0, mz: 0, yaw: this.yaw, pitch: this.pitch, b: 0 };
    if (!p.alive || room.phase !== 'playing') return c;
    const b = p.body, op = OPS[p.op], d = DIFF[room.difficulty] ?? DIFF[1], t = room.time;
    if (this.fresh) {
      this.fresh = false; this.yaw = p.yaw; this.route = ROUTES[(Math.random() * ROUTES.length) | 0];
      this.lx = b.x; this.lz = b.z; this.dwell = 0; this.perchT = 0;
    }

    // ---- perception ----
    this.percT -= DT;
    let target = room.players.find((q) => q.id === this.targetId && q.alive) ?? null;
    if (this.percT <= 0) {
      this.percT = 0.12 + Math.random() * 0.06;
      let best: P | null = null, bs = 1e9;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      for (const q of room.players) {
        if (!q.alive || q.team === p.team || q.team === SPEC || q.prot > 0) continue;
        const dx = q.body.x - b.x, dz = q.body.z - b.z, dist = Math.hypot(dx, dz);
        if (dist > 38) continue;
        const facing = (dx * fx + dz * fz) / (dist || 1);
        const aware = facing > -0.25 || dist < 7 || (p.lastHitBy === q.id && t - p.lastHitT < 2);
        if (!aware || !los(b.x, b.y + EYE, b.z, q.body.x, q.body.y + 1.1, q.body.z)) continue;
        const score = dist + q.hp * 0.03 + (q.id === this.targetId ? -4 : 0);
        if (score < bs) { bs = score; best = q; }
      }
      if (best) { if (best.id !== this.targetId) { this.targetId = best.id; this.seenT = t; } this.lostT = t; target = best; }
      else if (t - this.lostT > 1.2) { this.targetId = 0; target = null; }
    }

    // ---- mode ----
    const hpF = p.hp / op.hp;
    if (this.mode !== 'retreat' && hpF < 0.34 && t - p.lastHurt < 3) { this.mode = 'retreat'; this.path = []; }
    else if (this.mode === 'retreat' && (hpF > 0.75 || (t - p.lastHurt > 7 && hpF > 0.5))) { this.mode = 'objective'; this.path = []; }

    // ---- pick / refresh path ----
    this.repathT -= DT;
    const onPoint = inCapture(b.x, b.y, b.z);
    if (this.pi >= this.path.length) {
      if (this.mode === 'retreat') this.setPath(p, navId(p.team === 0 ? 'retreatW' : 'retreatE'));
      else if (onPoint || this.dwell > 0) {
        // hold the point: shuffle between positions on it so equal presence gets broken
        this.dwell -= DT;
        if (this.dwell <= 0) { this.dwell = 1.5 + Math.random() * 2.5; this.setPath(p, navId(POINT_NODES[(Math.random() * 4) | 0])); }
      } else if (this.route === 'balcony' && b.y < 2 && this.perchT === 0) {
        this.perchT = 4 + Math.random() * 4;
        this.setPath(p, navId('balEdge'));
      } else if (b.y > 2.5 && this.perchT > 0) {
        // perched on the balcony: hold a moment, then take the fun way down
        this.perchT -= DT;
        if (this.perchT <= 0) { this.perchT = -1; this.setPath(p, navId('pointN')); }
      } else this.setPath(p, navId(POINT_NODES[(Math.random() * POINT_NODES.length) | 0]));
    }

    // ---- follow path ----
    let wx = 0, wz = 0, moving = false;
    if (this.pi < this.path.length) {
      let n = NAV[this.path[this.pi]];
      const prev = this.pi > 0 ? NAV[this.path[this.pi - 1]] : null;
      let dx = n.x - b.x, dz = n.z - b.z, dist = Math.hypot(dx, dz);
      const passed = prev ? (b.x - n.x) * (n.x - prev.x) + (b.z - n.z) * (n.z - prev.z) > 0 && dist < 3 : false;
      if ((dist < 0.75 || passed) && Math.abs(b.y - n.y) < 1.6) {
        this.pi++; this.stuckN = 0;
        if (this.pi < this.path.length) { n = NAV[this.path[this.pi]]; dx = n.x - b.x; dz = n.z - b.z; dist = Math.hypot(dx, dz); this.useSignatureOnRoute(room, p, n); }
      }
      if (this.pi < this.path.length && dist > 0.01) { wx = dx / dist; wz = dz / dist; moving = true; }
    }

    // ---- combat aim ----
    let fire = false;
    if (target) {
      const tb = target.body, dist = Math.hypot(tb.x - b.x, tb.z - b.z);
      const lead = Math.min(0.5, dist / op.projSpeed);
      const ax = tb.x + tb.vx * lead - b.x, az = tb.z + tb.vz * lead - b.z;
      const ay = tb.y + 1.05 - (b.y + 1.55) + (op.projGravity * lead * lead) * 0.2;
      this.noiseV += (Math.random() - 0.5) * 6 * DT; this.noiseV *= 0.96; this.noise = Math.max(-1, Math.min(1, this.noise + this.noiseV * DT * 8));
      const wantYaw = Math.atan2(-ax, -az) + this.noise * d.err;
      const wantPitch = Math.atan2(ay, Math.hypot(ax, az)) + this.noiseV * d.err * 0.5;
      const dy = angDiff(wantYaw, this.yaw);
      this.yaw += Math.max(-d.turn * DT, Math.min(d.turn * DT, dy));
      this.pitch += (wantPitch - this.pitch) * Math.min(1, 10 * DT);
      const visible = t - this.lostT < 0.2;
      fire = visible && Math.abs(dy) < 0.12 + 1.2 / Math.max(2, dist) && t - this.seenT > d.react && Math.random() < d.burst;
      // strafe while fighting; keep heading for the objective unless we are already on it
      this.strafeT -= DT;
      if (this.strafeT <= 0) { this.strafeT = 0.5 + Math.random() * 0.9; this.strafe = Math.random() < 0.5 ? -1 : 1; }
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      if (!moving || onPoint) {
        const nx = b.x + rx * this.strafe * 1.2, nz = b.z + rz * this.strafe * 1.2;
        // don't strafe off ledges or out of the capture circle
        const safe = Math.abs(groundAt(nx, nz, b.y + 0.6) - b.y) < 0.7 && (!onPoint || Math.hypot(nx - CAPTURE.x, nz - CAPTURE.z) < CAPTURE.r - 0.5);
        if (safe) { wx = wx * 0.4 + rx * this.strafe; wz = wz * 0.4 + rz * this.strafe; moving = true; }
      } else if (this.mode !== 'retreat') { wx += rx * this.strafe * 0.45; wz += rz * this.strafe * 0.45; }
      // ultimates when a fight is actually on
      if (d.burst > 0 && p.ult >= 100 && visible && Math.abs(dy) < 0.25 && dist < (p.op === 'riptide' ? 20 : 16) && dist > 3) room.actUlt(p);
    } else if (moving) {
      const dy = angDiff(Math.atan2(-wx, -wz), this.yaw);
      this.yaw += Math.max(-7 * DT, Math.min(7 * DT, dy));
      this.pitch += (0 - this.pitch) * Math.min(1, 6 * DT);
    } else {
      // idle on the point: watch the approaches
      this.yaw += Math.sin(t * 0.7 + p.id) * 0.9 * DT;
    }

    // ---- stuck detection (logged so a spectator can see nav failures) ----
    if (moving && !b.ride && b.wave === 0) {
      this.stuckT += DT;
      if (this.stuckT >= 0.8) {
        const moved = Math.hypot(b.x - this.lx, b.z - this.lz);
        this.lx = b.x; this.lz = b.z; this.stuckT = 0;
        if (moved < 0.9) {
          this.stuckN++; this.jumpT = 0.25; this.sideT = 0.45; this.strafe = Math.random() < 0.5 ? -1 : 1;
          if (this.stuckN === 2) { this.path = []; this.pi = 0; this.dwell = 0; } // quiet repath first
          if (this.stuckN >= 4) {
            const to = this.pi < this.path.length ? NAV[this.path[this.pi]].name : '?';
            room.navFails.push({ x: b.x, y: b.y, z: b.z, who: p.name, to, t });
            if (!room.quiet) console.log(`[${room.code}] nav failure: ${p.name} stuck at ${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)} heading to ${to}`);
            this.path = []; this.pi = 0; this.stuckN = 0; this.dwell = 0;
          }
        } else this.stuckN = 0;
      }
    } else { this.stuckT = 0; this.lx = b.x; this.lz = b.z; }
    if (this.sideT > 0) { this.sideT -= DT; wx += -wz * this.strafe * 1.2; wz += wx * this.strafe * 1.2; }
    if (this.jumpT > 0) { this.jumpT -= DT; c.b |= BTN.JUMP; }

    // world wish -> axes relative to where we are looking
    if (moving) {
      const l = Math.hypot(wx, wz) || 1; wx /= l; wz /= l;
      c.mz = wx * -Math.sin(this.yaw) + wz * -Math.cos(this.yaw);
      c.mx = wx * Math.cos(this.yaw) + wz * -Math.sin(this.yaw);
    }
    if (fire) c.b |= BTN.FIRE;
    c.yaw = this.yaw; c.pitch = this.pitch;
    return c;
  }

  private setPath(p: P, goal: number) {
    const b = p.body;
    const start = nearestNode(b.x, b.y, b.z, (n) => Math.abs(n.y - b.y) < 1.5 && los(b.x, b.y + 1, b.z, n.x, n.y + 1, n.z));
    const pref = this.route, retreat = this.mode === 'retreat';
    const bias = (n: NavNode) => (retreat ? 0 : n.tags.includes(pref) ? 0 : pref === 'pool' ? 0 : 5);
    this.path = findPath(start.id, goal, bias); this.pi = 0;
    if (this.path.length === 0) this.path = [start.id];
  }

  /** Signature abilities used as route tools: currents along long legs, bumpers as launch pads. */
  private useSignatureOnRoute(room: Room, p: P, next: NavNode) {
    if (p.abilCd > 0 || this.targetId) return;
    const b = p.body, dist = Math.hypot(next.x - b.x, next.z - b.z);
    if (dist < 7.5 || Math.abs(next.y - b.y) > 0.8) return;
    if (p.op === 'riptide') { if (p.recT <= 0) room.actSlip(p); }
    else {
      const dx = (next.x - b.x) / dist, dz = (next.z - b.z) / dist;
      const reach = Math.min(BUMPER.range - 1, 3.5);
      room.actBumper(p, b.x + dx * reach, b.y, b.z + dz * reach, Math.atan2(-dx, -dz));
    }
  }
}

function angDiff(a: number, b: number) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
