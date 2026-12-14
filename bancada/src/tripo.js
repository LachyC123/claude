import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { TEAM_COLORS, BALL_R, lerp } from './consts.js';

// Tripo-generated athlete (assets/models/athlete.glb): rigged, with idle / run / throw / celebrate clips.
// Animation clips drive the body; dives, falls and spins are layered on top as whole-body transforms,
// the same way the built-in model does it.
const CLIP_ORDER = ['idle', 'run', 'throw', 'celebrate'];
const HEIGHT = 1.9;

export async function loadAthlete() {
  const head = await fetch('assets/models/athlete.gltf.json', { method: 'HEAD' }).catch(() => null);
  if (!head || !head.ok) return null;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync('assets/models/athlete.gltf.json');
  const scene = gltf.scene;
  const box = new THREE.Box3().setFromObject(scene); const size = box.getSize(new THREE.Vector3());
  const scale = HEIGHT / size.y;
  const clips = {};
  gltf.animations.forEach((c, i) => {
    const key = CLIP_ORDER[i] || c.name;
    // strip horizontal root motion so the game owns movement (keep the vertical bob)
    for (const t of c.tracks) {
      if (!t.name.endsWith('.position') || !/^(hip|boneroot)\b/i.test(t.name.split('.')[0])) continue;
      const v = t.values; const x0 = v[0], z0 = v[2];
      for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
    }
    clips[key] = c;
  });
  // find arm bones so we can hold the ball against the chest
  const bones = {};
  scene.traverse((o) => {
    if (!o.isBone) return;
    const n = o.name.toLowerCase();
    const side = /left|_l\b|\.l\b|l_/.test(n) ? 'L' : /right|_r\b|\.r\b|r_/.test(n) ? 'R' : '';
    if (/upperarm|upper_arm|arm$|shoulder/.test(n) && !/fore|lower/.test(n) && side) bones['upper' + side] = bones['upper' + side] || o.name;
    if (/forearm|lowerarm|lower_arm/.test(n) && !/twist|share/.test(n) && side) bones["fore" + side] = o.name;
    if (/spine/.test(n)) bones.spine = bones.spine || o.name;
  });
  return { scene, clips, scale, minY: box.min.y, bones };
}

export class TripoModel {
  constructor(a, team, variant) {
    this.root = new THREE.Group();
    // tum: pivot at the hips for airborne tumbles
    this.tum = new THREE.Group(); this.tum.position.y = 1.0; this.root.add(this.tum);
    const off = new THREE.Group(); off.position.y = -1.0; this.tum.add(off);
    this.body = new THREE.Group(); off.add(this.body);
    const m = SkeletonUtils.clone(a.scene);
    m.scale.setScalar(a.scale); m.position.y = -a.minY * a.scale;
    this.inner = m;
    const tint = new THREE.Color(TEAM_COLORS[team]); this.tintCol = tint;
    this.mats = [];
    m.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        const src = Array.isArray(o.material) ? o.material : [o.material];
        const cl = src.map((mm) => {
          const c = mm.clone();
          // light team tint over the mostly-white kit
          c.color = new THREE.Color(1, 1, 1).lerp(tint, 0.82);
          if (c.emissive) { c.emissive = tint.clone().multiplyScalar(0.06); }
          c.roughness = 0.75; c.metalness = 0.15; c.flatShading = true; c.needsUpdate = true;
          this.mats.push(c); return c;
        });
        o.material = Array.isArray(o.material) ? cl : cl[0];
      }
    });
    this.body.add(m);
    // team bib so the sides read at a glance even at low resolution
    const bib = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.42, 6, 1, true), new THREE.MeshStandardMaterial({ color: TEAM_COLORS[team], roughness: 0.35, metalness: 0.55, flatShading: true, side: THREE.DoubleSide }));
    bib.position.y = 1.18; this.bib = bib; this.mats.push(bib.material);
    this.spineBone = a.bones.spine ? m.getObjectByName(a.bones.spine) : null;
    if (this.spineBone) {
      // attach to the spine so it follows the animation; convert to bone space
      this.spineBone.updateWorldMatrix(true, false);
      const inv = new THREE.Matrix4().copy(this.spineBone.matrixWorld).invert();
      m.updateWorldMatrix(true, true);
      const world = new THREE.Vector3(0, 1.18, 0);
      this.body.updateWorldMatrix(true, false);
      bib.position.copy(world.applyMatrix4(inv));
      bib.scale.setScalar(1 / a.scale);
      this.spineBone.add(bib);
    } else this.body.add(bib);
    this.mixer = new THREE.AnimationMixer(m);
    this.actions = {};
    for (const [k, c] of Object.entries(a.clips)) {
      const act = this.mixer.clipAction(c); act.enabled = true; act.setEffectiveWeight(0); act.play();
      this.actions[k] = act;
    }
    if (this.actions.throw) { this.actions.throw.setLoop(THREE.LoopOnce, 1); this.actions.throw.clampWhenFinished = true; }
    this.weights = {}; for (const k in this.actions) this.weights[k] = k === 'idle' ? 1 : 0;
    this.arms = ['upperL', 'upperR', 'foreL', 'foreR'].map((k) => a.bones[k] ? m.getObjectByName(a.bones[k]) : null);
    this.t = Math.random() * 10; this.lastThrow = 0;
  }

  update(dt, a) {
    this.t += dt;
    const W = { idle: 0, run: 0, throw: 0, celebrate: 0 };
    let timeScale = 1;
    if (a.state === 'celebrate') W.celebrate = 1;
    else if (a.throwT > 0.05 || a.charge > 0) W.throw = 1;
    else if (a.speedN > 0.08 && !['down', 'slide', 'dive', 'layout', 'jump', 'sulk'].includes(a.state)) { W.run = Math.min(1, a.speedN * 1.4); W.idle = 1 - W.run; timeScale = 0.6 + a.speedN * 0.75; }
    else W.idle = 1;
    // restart the throw clip on a new throw
    if (this.actions.throw) {
      if (a.charge > 0 && this.lastThrow === 0) { this.actions.throw.reset().play(); this.actions.throw.timeScale = 0.0001; this.actions.throw.time = 0.15; }
      if (a.charge > 0) this.actions.throw.time = 0.15 + a.charge * 0.35;
      if (a.throwT > 0.95 && this.lastThrow !== 2) { this.actions.throw.timeScale = 1.8; this.actions.throw.paused = false; this.lastThrow = 2; }
      if (a.charge > 0) this.lastThrow = 1; else if (a.throwT <= 0.05) this.lastThrow = 0;
    }
    const k = 1 - Math.exp(-dt * 12);
    for (const n in this.actions) {
      this.weights[n] = lerp(this.weights[n] ?? 0, W[n] ?? 0, k);
      this.actions[n].setEffectiveWeight(this.weights[n]);
      if (n === 'run') this.actions[n].timeScale = timeScale;
    }
    this.mixer.update(dt);
    // hold the ball: bend both arms forward over whatever the clip does
    const reach = !a.carry && ((a.keeper && a.state === 'normal' && (a.catchT > 0 || a.y > 0.1)) || a.state === 'jump' || a.state === 'layout');
    if (reach) {
      // keeper going up for it: both arms overhead
      const [uL, uR, fL, fR] = this.arms; const q = new THREE.Quaternion();
      if (uL) uL.quaternion.multiply(q.setFromEuler(new THREE.Euler(-2.4, 0, 0.2)));
      if (uR) uR.quaternion.multiply(q.setFromEuler(new THREE.Euler(-2.4, 0, -0.2)));
    } else if (a.carry || (a.keeper && a.state === 'normal' && a.speedN < 0.5 && a.throwT <= 0)) {
      const [uL, uR, fL, fR] = this.arms;
      const q = new THREE.Quaternion();
      if (uL) { uL.quaternion.multiply(q.setFromEuler(new THREE.Euler(-0.9, 0, 0.5))); }
      if (uR) { uR.quaternion.multiply(q.setFromEuler(new THREE.Euler(-0.9, 0, -0.5))); }
      if (fL) fL.quaternion.multiply(q.setFromEuler(new THREE.Euler(0, 0, 0.9)));
      if (fR) fR.quaternion.multiply(q.setFromEuler(new THREE.Euler(0, 0, -0.9)));
    }
    // whole-body layers: dives, tumbles, spins, jumps
    let rx = 0, ry = 0, y = 0, rz = 0;
    switch (a.state) {
      case 'dive': rx = 1.3; y = 0.35; break;
      case 'slide': rx = 1.48; y = 0.2; break;
      case 'layout': rx = 1.45; y = 0.3; break;
      case 'jump': rx = -0.08; break;
      case 'down': { const f = 1 - a.getUp; rx = (a.fallBack ? -1.5 : 1.5) * f; y = 0.2 * f; rz = Math.sin(this.t * 30) * 0.03 * f; break; }
      case 'stumble': rx = 0.55; rz = Math.sin(this.t * 20) * 0.15; break;
      case 'bump': rx = 0.4; ry = -0.5; break;
      case 'spin': ry = a.spinT * Math.PI * 2; break;
      case 'sulk': rx = 0.25; break;
    }
    if (a.state === 'normal' && a.speedN > 0.2) rx = a.speedN * 0.12;
    this.body.rotation.set(rx, ry, rz);
    this.body.position.y = y;
    this.body.position.z = -Math.sin(rx) * 0.85;
    this.tum.position.y = 1.0 + (a.y || 0);
    this.tum.rotation.x = a.tumble || 0;
  }
  setTint(glow, flash) {
    if (glow === this._g && flash === this._f) return; this._g = glow; this._f = flash;
    const t = this.tintCol;
    for (const m of this.mats) if (m.emissive) m.emissive.setRGB(t.r * 0.06 + glow * 0.5 + flash, t.g * 0.06 + glow * 0.25 + flash, t.b * 0.06 + glow * 0.2 + flash);
  }
}

// Static props (the ball): scaled so the model's bounding sphere matches the gameplay radius.
export async function loadBallModel() {
  const head = await fetch('assets/models/ball.gltf.json', { method: 'HEAD' }).catch(() => null);
  if (!head || !head.ok) return null;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync('assets/models/ball.gltf.json');
  const m = gltf.scene;
  const box = new THREE.Box3().setFromObject(m); const c = box.getCenter(new THREE.Vector3()); const sz = box.getSize(new THREE.Vector3());
  const k = (BALL_R * 2) / Math.max(sz.x, sz.y, sz.z);
  const g = new THREE.Group(); m.position.copy(c).multiplyScalar(-k); m.scale.setScalar(k); g.add(m);
  m.traverse((o) => { if (o.isMesh) { o.material.roughness = 0.55; o.material.metalness = 0.0; } });
  return g;
}
