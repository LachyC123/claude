import * as THREE from 'three';
import { rand } from './consts.js';

// Particles: burst envelopes on hits, dust puffs, impact rings, ball trails, swap tubes.
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.max = 500;
    // envelopes (instanced quads)
    const eg = new THREE.PlaneGeometry(0.34, 0.22);
    const etex = (() => {
      const c = document.createElement('canvas'); c.width = 32; c.height = 20; const g = c.getContext('2d');
      g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, 32, 20); g.strokeStyle = '#9a917c'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(16, 11); g.lineTo(32, 0); g.stroke();
      g.fillStyle = '#c8392b'; g.fillRect(24, 3, 5, 6);
      const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    this.env = new THREE.InstancedMesh(eg, new THREE.MeshLambertMaterial({ map: etex, side: THREE.DoubleSide }), this.max);
    this.env.frustumCulled = false; scene.add(this.env);
    this.envs = [];
    // generic sprite-ish cubes (dust, sparks)
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }), this.max);
    this.bits.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.bits.frustumCulled = false; scene.add(this.bits);
    this.bitList = [];
    this.rings = [];
    this.tubes = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this._c = new THREE.Color();
    // trail
    this.trailN = 22;
    this.trailPts = [];
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.trailN * 2 * 3), 3));
    const idx = []; for (let i = 0; i < this.trailN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } tg.setIndex(idx);
    tg.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(this.trailN * 2), 1));
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color(1, 1, 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 col; varying float vA; void main(){ gl_FragColor = vec4(col*vA, vA); }',
    });
    this.trail = new THREE.Mesh(tg, this.trailMat); this.trail.frustumCulled = false; scene.add(this.trail);
    this.trailOn = 0;
  }

  envelopes(pos, dir, n = 14, power = 1) {
    for (let i = 0; i < n && this.envs.length < this.max; i++) {
      this.envs.push({
        p: new THREE.Vector3(pos.x, pos.y + rand(0.6, 1.4), pos.z),
        v: new THREE.Vector3(dir.x * rand(2, 7) * power + rand(-3, 3), rand(4, 10) * power, dir.z * rand(2, 7) * power + rand(-3, 3)),
        r: new THREE.Vector3(rand(0, 6), rand(0, 6), rand(0, 6)), w: new THREE.Vector3(rand(-12, 12), rand(-12, 12), rand(-12, 12)),
        life: rand(1.6, 2.6), ground: false,
      });
    }
  }
  dust(pos, n = 6, col = 0x8d8a80, speed = 2, size = 0.18) {
    for (let i = 0; i < n && this.bitList.length < this.max; i++) {
      const a = Math.random() * Math.PI * 2;
      this.bitList.push({ p: new THREE.Vector3(pos.x, (pos.y || 0) + 0.1, pos.z), v: new THREE.Vector3(Math.cos(a) * speed * rand(0.4, 1), rand(0.5, 2) * speed * 0.5, Math.sin(a) * speed * rand(0.4, 1)), life: rand(0.35, 0.7), max: 0.7, s: size * rand(0.7, 1.4), col: new THREE.Color(col), g: 3 });
    }
  }
  sparks(pos, n = 10, col = 0xffd27a, speed = 8) {
    for (let i = 0; i < n && this.bitList.length < this.max; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1));
      this.bitList.push({ p: pos.clone(), v, life: rand(0.2, 0.45), max: 0.45, s: rand(0.06, 0.12), col: new THREE.Color(col), g: 12 });
    }
  }
  ring(pos, col = 0xffffff, size = 3, life = 0.35, y = 0.08) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 20), new THREE.MeshBasicMaterial({ color: col, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, y, pos.z); this.scene.add(m);
    this.rings.push({ m, life, max: life, size });
  }
  tube(a, b) {
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y = 7 + a.distanceTo(b) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(a.x, 1, a.z), mid, new THREE.Vector3(b.x, 1, b.z));
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.45, 6), new THREE.MeshBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(m);
    const caps = [0, 1].map(() => { const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.6, 2, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); this.scene.add(c); return c; });
    this.tubes.push({ m, curve, caps, life: 0.55, max: 0.55 });
  }
  setTrail(on, col) { this.trailOn = on; if (col !== undefined) this.trailMat.uniforms.col.value.setHex(col); if (!on) this.trailPts.length = 0; }
  pushTrail(p, w) { if (!this.trailOn) return; this.trailPts.unshift({ x: p.x, y: p.y, z: p.z, w }); if (this.trailPts.length > this.trailN) this.trailPts.pop(); }

  clear() {
    this.envs.length = 0; this.bitList.length = 0;
    for (const r of this.rings) { this.scene.remove(r.m); r.m.geometry.dispose(); } this.rings.length = 0;
    for (const t of this.tubes) { this.scene.remove(t.m, ...t.caps); } this.tubes.length = 0;
    this.trailPts.length = 0;
  }

  update(dt, camPos) {
    const m = this._m;
    let n = 0;
    for (let i = this.envs.length - 1; i >= 0; i--) {
      const e = this.envs[i]; e.life -= dt;
      if (e.life <= 0) { this.envs.splice(i, 1); continue; }
      if (!e.ground) {
        e.v.y -= 9 * dt; e.v.multiplyScalar(1 - 1.6 * dt); // paper flutters: heavy drag
        e.v.x += Math.sin(e.life * 9 + i) * 3 * dt;
        e.p.addScaledVector(e.v, dt); e.r.addScaledVector(e.w, dt);
        if (e.p.y < 0.03) { e.p.y = 0.03; e.ground = true; e.r.set(-Math.PI / 2, 0, e.r.z); }
      }
    }
    for (const e of this.envs) {
      const s = Math.min(1, e.life * 3);
      this._q.setFromEuler(this._e.set(e.r.x, e.r.y, e.r.z)); this._s.set(s, s, s);
      m.compose(e.p, this._q, this._s); this.env.setMatrixAt(n++, m);
    }
    this.env.count = n; this.env.instanceMatrix.needsUpdate = true;
    n = 0;
    for (let i = this.bitList.length - 1; i >= 0; i--) {
      const b = this.bitList[i]; b.life -= dt;
      if (b.life <= 0) { this.bitList.splice(i, 1); continue; }
      b.v.y -= b.g * dt; b.p.addScaledVector(b.v, dt); if (b.p.y < 0.02) { b.p.y = 0.02; b.v.y *= -0.3; b.v.x *= 0.7; b.v.z *= 0.7; }
    }
    for (const b of this.bitList) {
      const s = b.s * Math.min(1, b.life / b.max * 2);
      this._q.identity(); this._s.set(s, s, s); m.compose(b.p, this._q, this._s);
      this.bits.setMatrixAt(n, m); this.bits.setColorAt(n, b.col); n++;
    }
    this.bits.count = n; this.bits.instanceMatrix.needsUpdate = true; if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life -= dt; const k = 1 - r.life / r.max;
      if (r.life <= 0) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); continue; }
      const s = 0.3 + k * r.size; r.m.scale.set(s, s, s); r.m.material.opacity = 1 - k;
    }
    for (let i = this.tubes.length - 1; i >= 0; i--) {
      const t = this.tubes[i]; t.life -= dt; const k = 1 - t.life / t.max;
      if (t.life <= 0) { this.scene.remove(t.m, ...t.caps); t.m.geometry.dispose(); this.tubes.splice(i, 1); continue; }
      t.m.material.opacity = 0.5 * (1 - k * k);
      const u = Math.min(1, k * 1.6);
      t.curve.getPoint(u, t.caps[0].position); t.curve.getPoint(1 - u, t.caps[1].position);
      for (const c of t.caps) c.visible = u < 1;
    }
    // ball trail ribbon (camera-facing-ish: widen along view-perpendicular axis)
    const pos = this.trail.geometry.attributes.position, al = this.trail.geometry.attributes.alpha;
    const P = this.trailPts;
    for (let i = 0; i < this.trailN; i++) {
      const p = P[Math.min(i, P.length - 1)];
      if (!p) { pos.setXYZ(i * 2, 0, -50, 0); pos.setXYZ(i * 2 + 1, 0, -50, 0); al.setX(i * 2, 0); al.setX(i * 2 + 1, 0); continue; }
      const q = P[Math.min(i + 1, P.length - 1)];
      let dx = p.x - q.x, dz = p.z - q.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const w = p.w * (1 - i / this.trailN);
      pos.setXYZ(i * 2, p.x - dz * w, p.y + w * 0.4, p.z + dx * w); pos.setXYZ(i * 2 + 1, p.x + dz * w, p.y - w * 0.4, p.z - dx * w);
      const a = (1 - i / this.trailN) * (i < P.length ? 0.9 : 0);
      al.setX(i * 2, a); al.setX(i * 2 + 1, a);
    }
    pos.needsUpdate = true; al.needsUpdate = true;
  }
}
