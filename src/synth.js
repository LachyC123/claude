import * as THREE from 'three';

// A posable stand-in hand, driven by touch or mouse, for playing without a camera.
const MCP = [[0.026, 0.092, 0], [0.004, 0.097, 0], [-0.017, 0.09, 0], [-0.036, 0.078, 0]];
const LEN = [[0.042, 0.026, 0.021], [0.046, 0.03, 0.022], [0.042, 0.027, 0.021], [0.032, 0.02, 0.018]];
const ANG = [1.4, 1.7, 1.15];
const POSES = { gun: [0, 1, 1, 1], palm: [0, 0, 0, 0], fist: [1, 1, 1, 1] };
const T_OUT = new THREE.Vector3(0.82, 0.55, 0.12).normalize(), T_IN = new THREE.Vector3(0.05, 0.93, 0.36).normalize();

const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3(), tmp = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0), mat = new THREE.Matrix4(), qT = new THREE.Quaternion(), pT = new THREE.Vector3();

export function buildLocal(curls, thumbIn, out) {
  out[0].set(0, 0, 0);
  for (let f = 0; f < 4; f++) {
    const b = 5 + f * 4; let a = 0;
    out[b].set(MCP[f][0], MCP[f][1], MCP[f][2]);
    for (let k = 0; k < 3; k++) {
      a += curls[f] * ANG[k];
      out[b + k + 1].copy(out[b + k]).add(tmp.set(0, Math.cos(a), Math.sin(a)).multiplyScalar(LEN[f][k]));
    }
  }
  out[1].set(0.03, 0.02, 0.012);
  const seg = [0.04, 0.032, 0.027];
  for (let k = 0; k < 3; k++) {
    tmp.copy(T_OUT).lerp(T_IN, Math.min(1, thumbIn * (0.7 + k * 0.3))).normalize().multiplyScalar(seg[k]);
    out[2 + k].copy(out[1 + k]).add(tmp);
  }
}

export class SynthHand {
  constructor(camera, dom) {
    this.camera = camera; this.tracked = false; this.visible = true;
    this.joints = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.local = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.pose = 'gun'; this.trigger = false; this.aim = { x: 0, y: 0.1 };
    this.curls = [0, 1, 1, 1]; this.thumbIn = 0;
    this.q = new THREE.Quaternion(); this.pos = new THREE.Vector3(0.1, -0.12, -0.38);
    this.held = { palm: false, fist: false }; this.t = 0;

    const aimAt = (e) => { this.aim.x = e.clientX / innerWidth * 2 - 1; this.aim.y = 1 - e.clientY / innerHeight * 2; };
    dom.addEventListener('pointerdown', (e) => { aimAt(e); if (e.button === 2) this.held.palm = true; else this.trigger = true; });
    dom.addEventListener('pointermove', aimAt);
    addEventListener('pointerup', (e) => { if (e.button === 2) this.held.palm = false; else this.trigger = false; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (e.code === 'Space') this.held.fist = true; if (e.code === 'KeyS' || e.code === 'ShiftLeft') this.held.palm = true; });
    addEventListener('keyup', (e) => { if (e.code === 'Space') this.held.fist = false; if (e.code === 'KeyS' || e.code === 'ShiftLeft') this.held.palm = false; });
    for (const chip of document.querySelectorAll('.chip')) {
      const p = chip.dataset.pose; if (p === 'gun') continue;
      chip.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.held[p] = true; });
      chip.addEventListener('pointerup', (e) => { e.stopPropagation(); this.held[p] = false; });
      chip.addEventListener('pointerleave', () => { this.held[p] = false; });
    }
  }

  steadyAim() { return this.aim; }

  update(now, dt) {
    this.t += dt;
    this.pose = this.held.fist ? 'fist' : this.held.palm ? 'palm' : 'gun';
    const want = POSES[this.pose], k = 1 - Math.exp(-dt * 16);
    for (let f = 0; f < 4; f++) {
      const idle = this.pose === 'palm' ? Math.sin(this.t * 2.2 + f * 0.9) * 0.05 + 0.06 : 0;
      this.curls[f] += (want[f] + idle - this.curls[f]) * k;
    }
    const tIn = this.pose === 'fist' ? 1 : this.pose === 'gun' && this.trigger ? 1 : 0;
    this.thumbIn += (tIn - this.thumbIn) * (1 - Math.exp(-dt * 30));
    buildLocal(this.curls, this.thumbIn, this.local);

    const cam = this.camera, tanH = Math.tan(cam.fov * Math.PI / 360), ax = this.aim.x, ay = this.aim.y;
    if (this.pose === 'palm') {
      // Palm faces away from the player, held over the aim point.
      vy.set(0.12, 1, -0.2).normalize(); vz.set(0, 0, -1);
      vx.crossVectors(vy, vz).normalize(); vz.crossVectors(vx, vy);
      mat.makeBasis(vx, vy, vz); qT.setFromRotationMatrix(mat);
      pT.set(ax * cam.aspect * tanH * 0.42, ay * tanH * 0.42, -0.42).sub(tmp.set(0, 0.07, 0).applyQuaternion(qT));
    } else {
      // Side-on finger gun from the lower right, index pointing at the crosshair.
      pT.set(0.07 + ax * cam.aspect * 0.09, -0.15 + ay * 0.05, -0.36);
      if (this.pose === 'fist') pT.set(0.03, -0.1, -0.36);
      vy.set(ax * cam.aspect * tanH * 2.2, ay * tanH * 2.2, -2.2).sub(pT).normalize();
      vx.copy(up).addScaledVector(vy, -up.dot(vy)).normalize();
      vz.crossVectors(vx, vy);
      mat.makeBasis(vx, vy, vz); qT.setFromRotationMatrix(mat);
    }
    this.q.slerp(qT, k); this.pos.lerp(pT, k);
    for (let i = 0; i < 21; i++) this.joints[i].copy(this.local[i]).applyQuaternion(this.q).add(this.pos);
  }
}
