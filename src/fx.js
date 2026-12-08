import * as THREE from 'three';

export function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

const N = 900, col = new THREE.Color();

// Pooled sparks, laser tracers, shock rings and flashes.
export class FX {
  constructor(scene, camera, glowTex) {
    this.camera = camera; this.shakeAmt = 0;
    this.pos = new Float32Array(N * 3).fill(-999); this.colr = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3); this.base = new Float32Array(N * 3);
    this.life = new Float32Array(N); this.max = new Float32Array(N); this.grav = new Float32Array(N); this.next = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colr, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.42, map: glowTex, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    this.points.frustumCulled = false; scene.add(this.points);

    const beam = new THREE.CylinderGeometry(0.07, 0.005, 1, 6, 1, true); beam.rotateX(Math.PI / 2); beam.translate(0, 0, 0.5);
    this.tracers = Array.from({ length: 10 }, () => {
      const m = new THREE.Mesh(beam, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.visible = false; m.frustumCulled = false; scene.add(m); return { m, t: 0 };
    });
    const ringGeo = new THREE.RingGeometry(0.86, 1, 48);
    this.rings = Array.from({ length: 10 }, () => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.visible = false; m.frustumCulled = false; scene.add(m); return { m, t: 0, dur: 1, size: 1 };
    });
    this.flashes = Array.from({ length: 12 }, () => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      m.visible = false; scene.add(m); return { m, t: 0, dur: 1, size: 1 };
    });
    this.ti = 0; this.ri = 0; this.fi = 0;
  }

  burst(p, color, n, speed, life, grav = 0) {
    col.set(color);
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (this.next + 1) % N;
      const th = Math.random() * 6.283, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z), s = speed * (0.25 + Math.random() * 0.75);
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = r * Math.cos(th) * s; this.vel[i * 3 + 1] = r * Math.sin(th) * s; this.vel[i * 3 + 2] = z * s;
      this.base[i * 3] = col.r; this.base[i * 3 + 1] = col.g; this.base[i * 3 + 2] = col.b;
      this.life[i] = this.max[i] = life * (0.5 + Math.random() * 0.5); this.grav[i] = grav;
    }
  }

  tracer(a, b, color) {
    const t = this.tracers[this.ti++ % this.tracers.length];
    t.m.position.copy(a); t.m.lookAt(b); t.m.scale.set(1, 1, a.distanceTo(b));
    t.m.material.color.set(color); t.m.visible = true; t.t = 1;
  }

  ring(p, color, size, dur) {
    const r = this.rings[this.ri++ % this.rings.length];
    r.m.position.copy(p); r.m.material.color.set(color); r.m.visible = true; r.t = 0; r.dur = dur; r.size = size;
  }

  flash(p, color, size, dur) {
    const f = this.flashes[this.fi++ % this.flashes.length];
    f.m.position.copy(p); f.m.material.color.set(color); f.m.visible = true; f.t = 0; f.dur = dur; f.size = size;
  }

  shake(a) { this.shakeAmt = Math.min(1.4, Math.max(this.shakeAmt, a)); }

  // Call after the camera's look direction is set for this frame.
  applyShake(camera, dt) {
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt * 0.035;
      camera.rotateX((Math.random() - 0.5) * s); camera.rotateY((Math.random() - 0.5) * s); camera.rotateZ((Math.random() - 0.5) * s);
    }
    this.shakeAmt *= Math.exp(-dt * 7);
  }

  update(dt) {
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) { this.pos[j + 1] = -999; continue; }
      this.vel[j + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-dt * 1.6);
      this.vel[j] *= drag; this.vel[j + 1] *= drag; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.max[i];
      this.colr[j] = this.base[j] * f; this.colr[j + 1] = this.base[j + 1] * f; this.colr[j + 2] = this.base[j + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    for (const t of this.tracers) {
      if (!t.m.visible) continue;
      t.t -= dt * 8; t.m.material.opacity = Math.max(0, t.t);
      if (t.t <= 0) t.m.visible = false;
    }
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.t += dt / r.dur; const e = 1 - Math.pow(1 - Math.min(1, r.t), 3);
      r.m.scale.setScalar(0.1 + e * r.size); r.m.material.opacity = 1 - r.t; r.m.quaternion.copy(this.camera.quaternion);
      if (r.t >= 1) r.m.visible = false;
    }
    for (const f of this.flashes) {
      if (!f.m.visible) continue;
      f.t += dt / f.dur; f.m.scale.setScalar(f.size * (0.6 + f.t * 0.8)); f.m.material.opacity = 1 - f.t;
      if (f.t >= 1) f.m.visible = false;
    }
  }
}
