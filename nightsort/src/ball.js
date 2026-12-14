import * as THREE from 'three';
import { HALF_L, HALF_W, CEIL, LOW_SLOT, HIGH_SLOT, GRAV, BALL_R, BELTS, BELT_SPEED, CARRY_H } from './consts.js';

// The parcel: brown paper, twine, one red stamp.
function parcelMesh() {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 64; c.height = 32; const x = c.getContext('2d');
  x.fillStyle = '#b48a5a'; x.fillRect(0, 0, 64, 32);
  for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(${90 + Math.random() * 40 | 0},${60 + Math.random() * 30 | 0},30,.25)`; x.fillRect(Math.random() * 64, Math.random() * 32, 2, 1); }
  x.fillStyle = '#c8392b'; x.fillRect(40, 8, 8, 9); x.fillStyle = '#f4f1e6'; x.fillRect(10, 10, 16, 3); x.fillRect(10, 15, 12, 2);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R, 1), new THREE.MeshLambertMaterial({ map: t, flatShading: true }));
  g.add(body);
  const tw = new THREE.MeshLambertMaterial({ color: 0xe9dcb8 });
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 1.01, 0.035, 3, 14), tw); g.add(r1);
  const r2 = r1.clone(); r2.rotation.y = Math.PI / 2; g.add(r2);
  const r3 = r1.clone(); r3.rotation.x = Math.PI / 2; g.add(r3);
  const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R * 1.35, 1), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  g.add(glow);
  return { g, glow, body };
}

export class Ball {
  constructor(scene) {
    const m = parcelMesh();
    this.mesh = m.g; this.glow = m.glow; scene.add(this.mesh);
    // shadow + landing marker
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.1, 10), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; scene.add(this.shadow);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; scene.add(this.marker);
    this.pos = new THREE.Vector3(0, 5, 0);
    this.vel = new THREE.Vector3();
    this.curve = new THREE.Vector3();
    this.spinAxis = new THREE.Vector3(1, 0, 0);
    this.holder = null;
    this.reset();
  }
  reset() {
    this.pos.set(0, 12.2, 0); this.vel.set(0, 0, 0); this.curve.set(0, 0, 0);
    this.holder = null; this.kind = null; this.thrower = null; this.throwTeam = -1; this.intended = null;
    this.slotIn = null; this.noCatch = new Map(); this.registered = false; this.shot = false; this.airT = 0; this.frozen = false;
    this.lastTouchTeam = -1;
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
    this.intended = null; this.lastTouchTeam = p.team; this.noCatch.clear();
  }

  // returns events: [{type:'bounce'|'wall'|'goal', ...}]
  update(dt, game) {
    const ev = [];
    for (const [k, v] of this.noCatch) { if (v - dt <= 0) this.noCatch.delete(k); else this.noCatch.set(k, v - dt); }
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
          this.vel.y *= -0.52; this.vel.x *= 0.86; this.vel.z *= 0.86;
          this.curve.set(0, 0, 0);
          if (this.shot && this.speed() < 12) this.shot = false;
        } else {
          this.vel.y = 0;
          // rolling friction + belts
          const h = Math.hypot(this.vel.x, this.vel.z);
          const dec = 6 * dt; const k = h > dec ? (h - dec) / h : 0;
          this.vel.x *= k; this.vel.z *= k;
          const b = game.beltAt(this.pos.x, this.pos.z);
          if (b) { this.vel.x += (b.dir * BELT_SPEED - this.vel.x) * Math.min(1, 5 * dt); }
          if (this.shot) this.shot = false;
          this.kind = null;
        }
      }
      if (this.pos.y > CEIL) { this.pos.y = CEIL; this.vel.y = -Math.abs(this.vel.y) * 0.5; }
      // side walls
      for (const s of [-1, 1]) {
        if (s * this.pos.z + BALL_R > HALF_W) {
          this.pos.z = s * (HALF_W - BALL_R);
          if (s * this.vel.z > 0) { ev.push({ type: 'wall', k: Math.abs(this.vel.z) }); this.vel.z *= -0.72; this.curve.set(0, 0, 0); }
        }
      }
      // end walls with slots
      for (const s of [-1, 1]) {
        const x = s * this.pos.x;
        if (x + BALL_R > HALF_L) {
          const z = Math.abs(this.pos.z), y = this.pos.y;
          const inLow = z < LOW_SLOT.halfW - BALL_R * 0.4 && y < LOW_SLOT.top - BALL_R * 0.4;
          const inHigh = z < HIGH_SLOT.halfW - BALL_R * 0.4 && y > HIGH_SLOT.bot + BALL_R * 0.4 && y < HIGH_SLOT.top - BALL_R * 0.4;
          if (this.slotIn === undefined || this.slotIn === null) {
            if ((inLow || inHigh) && x < HALF_L + 0.1) this.slotIn = { s, pts: inHigh ? 2 : 1 };
          }
          if (this.slotIn && this.slotIn.s === s) {
            // inside the chute: clamp to the opening so it can't sneak sideways
            if (x > HALF_L + 0.3) { ev.push({ type: 'goal', end: s, pts: this.slotIn.pts }); this.slotIn = null; this.frozen = true; this.vel.set(0, 0, 0); }
          } else {
            this.pos.x = s * (HALF_L - BALL_R);
            if (s * this.vel.x > 0) { ev.push({ type: 'wall', k: Math.abs(this.vel.x), end: s }); this.vel.x *= -0.68; this.curve.set(0, 0, 0); }
          }
        } else if (this.slotIn && this.slotIn.s === s && x < HALF_L - 0.5) this.slotIn = null;
      }
    }
    // visuals
    this.mesh.position.copy(this.pos);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.2 && !this.holder) {
      this.spinAxis.set(this.vel.z, 0, -this.vel.x).normalize();
      this.mesh.rotateOnWorldAxis(this.spinAxis, sp * dt / BALL_R * (this.curve.lengthSq() > 0 ? 1.6 : 1));
    }
    this.shadow.position.set(this.pos.x, 0.03, this.pos.z);
    const hgt = Math.max(0, this.pos.y - BALL_R);
    this.shadow.scale.setScalar(Math.max(0.5, 1 - hgt * 0.06)); this.shadow.material.opacity = Math.max(0.12, 0.45 - hgt * 0.04);
    // landing marker for lobs
    const air = !this.holder && this.pos.y > 2.2 && !this.frozen;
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
