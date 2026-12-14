import * as THREE from 'three';
import { HALF_L, HALF_W, CEIL, GOAL, GRAV, BALL_R, CARRY_H } from './consts.js';

// Fallback ball: red and white panels. Replaced by the generated model when it loads.
function panelBall() {
  const geo = new THREE.IcosahedronGeometry(BALL_R, 1).toNonIndexed();
  const n = geo.attributes.position.count; const col = new Float32Array(n * 3);
  for (let f = 0; f < n / 3; f++) {
    const red = ((f >> 2) % 3) === 0; const c = red ? [0.78, 0.1, 0.08] : [0.92, 0.92, 0.9];
    for (let v = 0; v < 3; v++) col.set(c, (f * 3 + v) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

const SEGS = (s) => [
  // posts and crossbar of the goal at end s, as segments
  [new THREE.Vector3(s * HALF_L, 0, -GOAL.halfW), new THREE.Vector3(s * HALF_L, GOAL.h, -GOAL.halfW)],
  [new THREE.Vector3(s * HALF_L, 0, GOAL.halfW), new THREE.Vector3(s * HALF_L, GOAL.h, GOAL.halfW)],
  [new THREE.Vector3(s * HALF_L, GOAL.h, -GOAL.halfW), new THREE.Vector3(s * HALF_L, GOAL.h, GOAL.halfW)],
];
const FRAME = [...SEGS(-1), ...SEGS(1)];
const _c = new THREE.Vector3(), _n = new THREE.Vector3(), _ab = new THREE.Vector3();

export class Ball {
  constructor(scene, model = null) {
    this.mesh = new THREE.Group();
    this.body = model ? model.clone() : panelBall(); this.mesh.add(this.body);
    this.glow = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R * 1.4, 1), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.mesh.add(this.glow);
    scene.add(this.mesh);
    // shadow + landing marker
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.1, 10), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; scene.add(this.shadow);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; scene.add(this.marker);
    this.pos = new THREE.Vector3(0, 5, 0);
    this.vel = new THREE.Vector3();
    this.curve = new THREE.Vector3();
    this.prev = new THREE.Vector3(); // where it was at the start of the step (for swept catches)
    this.spinAxis = new THREE.Vector3(1, 0, 0);
    this.holder = null;
    this.reset();
  }
  reset() {
    this.pos.set(0, BALL_R, 0); this.vel.set(0, 0, 0); this.curve.set(0, 0, 0);
    this.holder = null; this.kind = null; this.thrower = null; this.throwTeam = -1; this.intended = null;
    this.inNet = 0; this.noCatch = new Map(); this.registered = false; this.shot = false; this.airT = 0; this.frozen = false;
    this.lastTouchTeam = -1; this.postCD = 0;
  }
  speed() { return this.vel.length(); }

  release(from, vel, kind, curve = null) {
    this.holder = null; this.vel.copy(vel); this.kind = kind; this.thrower = from; this.throwTeam = from ? from.team : -1;
    this.shot = ['drive', 'bender', 'lob', 'express', 'registered'].includes(kind);
    this.curve.set(0, 0, 0); if (curve) this.curve.copy(curve);
    if (from) { this.noCatch.set(from, 0.28); this.lastTouchTeam = from.team; }
    this.airT = 0;
  }

  attachTo(p) {
    this.holder = p; this.kind = null; this.shot = false; this.curve.set(0, 0, 0); this.vel.set(0, 0, 0);
    this.intended = null; this.lastTouchTeam = p.team; this.noCatch.clear(); this.registered = false;
  }

  // returns events: [{type:'bounce'|'wall'|'post'|'net'|'goal', ...}]
  update(dt, game) {
    const ev = [];
    for (const [k, v] of this.noCatch) { if (v - dt <= 0) this.noCatch.delete(k); else this.noCatch.set(k, v - dt); }
    this.postCD = Math.max(0, this.postCD - dt);
    this.prev.copy(this.pos);
    if (this.holder) {
      this.holder.ballAnchor(this.pos);
      this.vel.copy(this.holder.vel);
    } else if (!this.frozen) {
      this.airT += dt;
      this.vel.y -= GRAV * dt;
      if (this.curve.lengthSq() > 0) this.vel.addScaledVector(this.curve, dt);
      this.pos.addScaledVector(this.vel, dt);
      // floor
      if (this.pos.y < BALL_R) {
        this.pos.y = BALL_R;
        if (this.vel.y < -2.5) {
          ev.push({ type: 'bounce', k: -this.vel.y });
          this.vel.y *= -0.55; this.vel.x *= 0.86; this.vel.z *= 0.86;
          this.curve.set(0, 0, 0);
          if (this.shot && this.speed() < 12) this.shot = false;
        } else {
          this.vel.y = 0;
          const h = Math.hypot(this.vel.x, this.vel.z);
          const dec = 6 * dt; const k = h > dec ? (h - dec) / h : 0;
          this.vel.x *= k; this.vel.z *= k;
          if (this.shot) this.shot = false;
          this.kind = null;
        }
      }
      if (this.pos.y > CEIL) { this.pos.y = CEIL; this.vel.y = -Math.abs(this.vel.y) * 0.5; }
      // posts and crossbar
      for (const [a, b] of FRAME) {
        _ab.subVectors(b, a); const t = Math.max(0, Math.min(1, _n.subVectors(this.pos, a).dot(_ab) / _ab.lengthSq()));
        _c.copy(a).addScaledVector(_ab, t); _n.subVectors(this.pos, _c); const d = _n.length(), min = BALL_R + GOAL.postR;
        if (d < min && d > 1e-5) {
          _n.multiplyScalar(1 / d); this.pos.copy(_c).addScaledVector(_n, min);
          const vn = this.vel.dot(_n);
          if (vn < 0) {
            this.vel.addScaledVector(_n, -1.72 * vn); this.vel.multiplyScalar(0.9); this.curve.set(0, 0, 0);
            if (this.postCD <= 0 && -vn > 3) { ev.push({ type: 'post', k: -vn, shot: this.shot }); this.postCD = 0.25; }
          }
        }
      }
      // side walls
      for (const s of [-1, 1]) {
        if (s * this.pos.z + BALL_R > HALF_W) {
          this.pos.z = s * (HALF_W - BALL_R);
          if (s * this.vel.z > 0) { ev.push({ type: 'wall', k: Math.abs(this.vel.z) }); this.vel.z *= -0.72; this.curve.set(0, 0, 0); }
        }
      }
      // end walls with the goal mouth
      for (const s of [-1, 1]) {
        const x = s * this.pos.x;
        if (this.inNet === s) {
          // inside the net: soft walls that soak the ball up
          const back = HALF_L + GOAL.depth - BALL_R;
          if (x > back) { this.pos.x = s * back; if (s * this.vel.x > 0) { ev.push({ type: 'net', k: Math.abs(this.vel.x), z: this.pos.z, y: this.pos.y, end: s }); this.vel.x *= -0.12; } }
          const zl = GOAL.halfW - BALL_R;
          if (Math.abs(this.pos.z) > zl) { this.pos.z = Math.sign(this.pos.z) * zl; this.vel.z *= -0.15; }
          if (this.pos.y > GOAL.h - BALL_R) { this.pos.y = GOAL.h - BALL_R; this.vel.y = -Math.abs(this.vel.y) * 0.2; }
          const k = Math.exp(-2.5 * dt); this.vel.x *= k; this.vel.z *= k;
          continue;
        }
        if (x + BALL_R > HALF_L) {
          const inMouth = Math.abs(this.pos.z) < GOAL.halfW && this.pos.y < GOAL.h;
          if (inMouth) {
            if (x - BALL_R > HALF_L) { this.inNet = s; this.shot = false; ev.push({ type: 'goal', end: s }); }
          } else {
            this.pos.x = s * (HALF_L - BALL_R);
            if (s * this.vel.x > 0) { ev.push({ type: 'wall', k: Math.abs(this.vel.x), end: s }); this.vel.x *= -0.68; this.curve.set(0, 0, 0); }
          }
        }
      }
    }
    // visuals
    this.mesh.position.copy(this.pos);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.2 && !this.holder) {
      this.spinAxis.set(this.vel.z, 0, -this.vel.x).normalize();
      this.body.rotateOnWorldAxis(this.spinAxis, sp * dt / BALL_R * (this.curve.lengthSq() > 0 ? 1.6 : 1));
    }
    this.shadow.position.set(this.pos.x, 0.03, this.pos.z);
    const hgt = Math.max(0, this.pos.y - BALL_R);
    this.shadow.scale.setScalar(Math.max(0.5, 1 - hgt * 0.06)); this.shadow.material.opacity = Math.max(0.12, 0.45 - hgt * 0.04);
    // landing marker for lobs
    const air = !this.holder && this.pos.y > 2.6 && !this.frozen && !this.inNet;
    this.marker.visible = air;
    if (air) {
      const vy = this.vel.y, y = this.pos.y - CARRY_H;
      const tl = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAV * y))) / GRAV;
      this.marker.position.set(this.pos.x + this.vel.x * tl, 0.04, this.pos.z + this.vel.z * tl);
      this.marker.material.opacity = 0.35 + 0.3 * Math.sin(performance.now() / 80);
    }
    this.glow.material.opacity = this.registered ? 0.55 + Math.sin(performance.now() / 50) * 0.2 : 0;
    return ev;
  }
}
