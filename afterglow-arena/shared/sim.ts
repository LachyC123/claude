// Shared character movement. The server runs it for every player and bot; the client runs the
// identical step for prediction and replays it on reconciliation.
import { GRAVITY, LADDERS, PLAYER_H, PLAYER_R, moveBody, raycast, type Mover } from './arena';
import { BUMPER, STREAM, WAVE, type OpDef } from './ops';

export const TICK = 60;
export const DT = 1 / TICK;
export const JUMP_V = 7.7;
export const EYE = 1.5;

export const BTN = { JUMP: 1, FIRE: 2 };

export interface Cmd { seq: number; mx: number; mz: number; yaw: number; pitch: number; b: number }

export interface Body extends Mover { bumpCd: number; ride: number; wave: number }

export interface StreamEnt { id: number; team: number; pts: number[]; t0: number; t1: number } // pts: x,y,z triples
export interface BumperEnt { id: number; team: number; owner: number; x: number; y: number; z: number; dx: number; dz: number; t1: number }
export interface WaveEnt { id: number; team: number; owner: number; x: number; y: number; z: number; dx: number; dz: number; t0: number; t1: number }
export interface SimWorld { time: number; streams: StreamEnt[]; bumpers: BumperEnt[]; waves: WaveEnt[] }

export interface StepParams { speed: number; team: number; frozen: boolean; speedMul: number }
export type SimEvent = (kind: 'bump' | 'jump' | 'land', id: number, power: number) => void;

export function newBody(x = 0, y = 0, z = 0): Body {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, bumpCd: 0, ride: 0, wave: 0 };
}
export function copyBody(a: Body, b: Body) {
  a.x = b.x; a.y = b.y; a.z = b.z; a.vx = b.vx; a.vy = b.vy; a.vz = b.vz; a.grounded = b.grounded; a.bumpCd = b.bumpCd; a.ride = b.ride; a.wave = b.wave;
}

/** closest point on a stream polyline; returns lateral distance or -1 if not over the stream */
const _sp = { d: 0, tx: 0, tz: 0, ox: 0, oz: 0, y: 0 };
export function streamProbe(s: StreamEnt, x: number, z: number) {
  let best = 1e9;
  const p = s.pts, n = p.length / 3;
  for (let i = 0; i < n - 1; i++) {
    const ax = p[i * 3], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
    const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
    if (l2 < 1e-6) continue;
    let t = ((x - ax) * ex + (z - az) * ez) / l2;
    // past the last point means the rider has been released
    if (i === n - 2 && t > 1) continue;
    if (t < 0) { if (i > 0) continue; t = 0; }
    if (t > 1) t = 1;
    const cx = ax + ex * t, cz = az + ez * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < best) {
      best = d; const l = Math.sqrt(l2);
      _sp.d = d; _sp.tx = ex / l; _sp.tz = ez / l; _sp.ox = cx - x; _sp.oz = cz - z;
      _sp.y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
    }
  }
  return best < 1e8 ? _sp : null;
}

export function waveFront(w: WaveEnt, time: number) {
  const d = Math.max(0, time - w.t0) * WAVE.speed;
  return { x: w.x + w.dx * d, z: w.z + w.dz * d };
}

export function stepPlayer(b: Body, c: Cmd, p: StepParams, w: SimWorld, dt: number, ev?: SimEvent): void {
  const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
  let mx = p.frozen ? 0 : c.mx, mz = p.frozen ? 0 : c.mz;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  // forward = (-sin, -cos), right = (cos, -sin)
  const wdx = -sy * mz + cy * mx, wdz = -cy * mz - sy * mx;
  const speed = p.speed * p.speedMul;
  const wasGrounded = b.grounded, fallV = b.vy;
  const jump = !p.frozen && (c.b & BTN.JUMP) !== 0;

  // --- Slipstream: either team may ride; jump hops off keeping the current's speed ---
  b.ride = 0;
  if (b.grounded && !jump) {
    for (let i = 0; i < w.streams.length; i++) {
      const s = w.streams[i];
      if (w.time < s.t0 || w.time > s.t1) continue;
      const pr = streamProbe(s, b.x, b.z);
      if (!pr || pr.d > STREAM.halfW || Math.abs(pr.y - b.y) > 1.2) continue;
      b.ride = s.id;
      b.vx = pr.tx * STREAM.speed + pr.ox * 3 + wdx * 2.5;
      b.vz = pr.tz * STREAM.speed + pr.oz * 3 + wdz * 2.5;
      break;
    }
  }
  // --- Breaker wave: allies surf it, enemies get shoved ---
  b.wave = 0;
  for (let i = 0; i < w.waves.length; i++) {
    const wv = w.waves[i];
    if (w.time < wv.t0 || w.time > wv.t1) continue;
    const f = waveFront(wv, w.time);
    const rx = b.x - f.x, rz = b.z - f.z;
    const along = rx * wv.dx + rz * wv.dz, lat = Math.abs(rx * -wv.dz + rz * wv.dx);
    if (lat > WAVE.halfW || along < -WAVE.depth || along > WAVE.depth * 0.6) continue;
    const gy = b.y - wv.y;
    if (gy > 3.2 || gy < -3.5) continue;
    if (wv.team === p.team) {
      if (jump || !b.grounded) continue;
      b.vx = wv.dx * WAVE.speed + wdx * 3; b.vz = wv.dz * WAVE.speed + wdz * 3;
      b.wave = wv.id;
    } else {
      b.vx = wv.dx * WAVE.speed * 1.05; b.vz = wv.dz * WAVE.speed * 1.05;
      b.wave = -wv.id;
    }
    b.ride = 0;
  }

  if (b.ride === 0 && b.wave === 0) {
    if (b.grounded) {
      const tx = wdx * speed, tz = wdz * speed;
      const ddx = tx - b.vx, ddz = tz - b.vz, dl = Math.hypot(ddx, ddz);
      const acc = (ml > 0.01 ? 60 : 45) * dt;
      if (dl <= acc) { b.vx = tx; b.vz = tz; } else { b.vx += (ddx / dl) * acc; b.vz += (ddz / dl) * acc; }
    } else if (ml > 0.01) {
      // air control only ever adds toward the wish direction, so launches keep their momentum
      const cur = b.vx * wdx + b.vz * wdz;
      const addV = Math.min(16 * dt, speed - cur);
      if (addV > 0) { b.vx += wdx * addV; b.vz += wdz * addV; }
    }
  }

  if (jump && b.grounded) { b.vy = JUMP_V; b.grounded = false; ev?.('jump', 0, 0); }
  b.vy -= GRAVITY * dt;

  // ladders: push into the wall or hold jump to climb
  for (let i = 0; i < LADDERS.length; i++) {
    const l = LADDERS[i];
    if (b.x < l.x0 - 0.3 || b.x > l.x1 + 0.3 || b.z < l.z0 || b.z > l.z1 || b.y < l.y0 - 0.1 || b.y > l.y1) continue;
    if (wdx * l.side > 0.3 || jump) { b.vy = 4.6; b.vx *= 0.6; b.vz *= 0.6; if (b.y > l.y1 - 0.5) { b.vx = l.side * 3; } }
  }

  // --- pinball bumpers: launch anyone, incoming speed is converted into extra height ---
  if (b.bumpCd > 0) b.bumpCd -= dt;
  else if (!p.frozen) {
    for (let i = 0; i < w.bumpers.length; i++) {
      const bm = w.bumpers[i];
      if (w.time > bm.t1) continue;
      const dx = b.x - bm.x, dz = b.z - bm.z;
      if (dx * dx + dz * dz > (BUMPER.r + PLAYER_R) ** 2 || b.y < bm.y - 0.6 || b.y > bm.y + 1.3) continue;
      // only speed beyond a normal run (a current, a wave, another bumper) is converted into extra launch
      const inS = Math.max(0, Math.min(BUMPER.inCap, Math.hypot(b.vx, b.vz) - BUMPER.inFloor));
      const h = BUMPER.baseH + BUMPER.inH * inS;
      b.vx = bm.dx * h; b.vz = bm.dz * h; b.vy = BUMPER.baseV + BUMPER.inV * inS;
      b.grounded = false; b.bumpCd = BUMPER.cd; b.ride = 0;
      ev?.('bump', bm.id, inS);
      break;
    }
  }

  moveBody(b, PLAYER_R, PLAYER_H, dt, p.team);
  if (!wasGrounded && b.grounded && fallV < -6) ev?.('land', 0, -fallV);
}

/** Third-person aim: where the crosshair ray from the shoulder pivot lands in the world. */
export function aimDir(yaw: number, pitch: number) {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}
export const SHOULDER = 0.55;
export function cameraPivot(x: number, y: number, z: number, yaw: number) {
  return { x: x + Math.cos(yaw) * SHOULDER, y: y + 1.65, z: z - Math.sin(yaw) * SHOULDER };
}

// ---------------- projectiles (server truth, client visual twin) ----------------
export interface Proj { id: number; owner: number; team: number; kind: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; r: number; life: number; bounces: number; dmg: number }
export type ProjWorldHit = 'none' | 'bounce' | 'dead';

/** advance against the arena only. Returns what happened; position ends at the contact point on hit. */
export function stepProj(p: Proj, dt: number): ProjWorldHit {
  p.vy -= p.g * dt;
  p.life -= dt;
  const h = raycast(p.x, p.y, p.z, p.vx * dt, p.vy * dt, p.vz * dt, 1, { team: p.team, shot: true });
  if (h) {
    p.x += p.vx * dt * h.t + h.nx * 0.05; p.y += p.vy * dt * h.t + h.ny * 0.05; p.z += p.vz * dt * h.t + h.nz * 0.05;
    if (p.bounces > 0) {
      p.bounces--;
      const d = p.vx * h.nx + p.vy * h.ny + p.vz * h.nz;
      p.vx -= 2 * d * h.nx; p.vy -= 2 * d * h.ny; p.vz -= 2 * d * h.nz;
      p.vx *= 0.92; p.vy *= 0.92; p.vz *= 0.92;
      return 'bounce';
    }
    return 'dead';
  }
  p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  return p.life <= 0 ? 'dead' : 'none';
}

/** Shared shot construction: server truth and the client's instant local twin use the same maths. */
export function makeShot(b: Mover, yaw: number, pitch: number, op: OpDef, team: number, owner: number, id: number): Proj {
  const d = aimDir(yaw, pitch), pv = cameraPivot(b.x, b.y, b.z, yaw);
  const h = raycast(pv.x, pv.y, pv.z, d.x, d.y, d.z, 70, { team, shot: true });
  const dist = Math.max(5, h ? h.t : 70);
  const tx = pv.x + d.x * dist, ty = pv.y + d.y * dist, tz = pv.z + d.z * dist;
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let mx = b.x + rx * 0.4 + d.x * 0.6, mz = b.z + rz * 0.4 + d.z * 0.6; const my = b.y + 1.3;
  if (raycast(b.x, my, b.z, mx - b.x, 0, mz - b.z, 1, { team, shot: true })) { mx = b.x; mz = b.z; }
  let dx = tx - mx, dy = ty - my, dz = tz - mz; const l = Math.hypot(dx, dy, dz) || 1;
  dx /= l; dy /= l; dz /= l;
  // lob compensation so arcing tokens still land on the crosshair at mid range
  const flight = Math.min(l, 30) / op.projSpeed;
  return {
    id, owner, team, kind: op.id === 'riptide' ? 0 : 1, x: mx, y: my, z: mz,
    vx: dx * op.projSpeed, vy: dy * op.projSpeed + 0.5 * op.projGravity * flight, vz: dz * op.projSpeed,
    g: op.projGravity, r: op.projRadius, life: op.projLife, bounces: op.ricochet, dmg: op.projDmg,
  };
}
