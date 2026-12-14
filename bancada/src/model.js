import * as THREE from 'three';
import { TEAM_COLORS, TEAM_DARK, lerp } from './consts.js';

// Low-poly player built from primitives, animated procedurally.
// Every pose is a function of the player's state so it never fights the gameplay.
const SKINS = [0xe0b48f, 0xc68e64, 0x9c6a45, 0x6e4a31, 0xf0c9a5];
const HAIR = [0x1d1612, 0x3b2a1e, 0x6b4a2a, 0xb08850, 0x222222];

function limb(len, r0, r1, mat, sides = 5) {
  const g = new THREE.CylinderGeometry(r0, r1, len, sides); g.translate(0, -len / 2, 0);
  return new THREE.Mesh(g, mat);
}

export class ProcModel {
  constructor(team, variant = 0) {
    const tc = TEAM_COLORS[team];
    const L = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const vest = new THREE.MeshStandardMaterial({ color: tc, roughness: 0.35, metalness: 0.55, flatShading: true });
    const shirt = L(team === 0 ? 0x3a3128 : 0x26323b);
    const skin = L(SKINS[(variant * 3 + team) % SKINS.length]);
    const shorts = L(TEAM_DARK[team]);
    const shoe = L(0xe9edf0);
    const pad = L(0xf2f2ee);
    const hair = L(HAIR[(variant * 2 + team * 3) % HAIR.length]);
    this.vestMat = vest;

    const root = this.root = new THREE.Group(); root.scale.setScalar(1.22);
    // tum: pivot at the hips for airborne tumbles; body: pitch/roll for dives & falls
    this.tum = new THREE.Group(); this.tum.position.y = 0.95; root.add(this.tum);
    const off = new THREE.Group(); off.position.y = -0.95; this.tum.add(off);
    const body = this.body = new THREE.Group(); off.add(body);
    const hips = this.hips = new THREE.Group(); hips.position.y = 0.92; body.add(hips);
    const torso = this.torso = new THREE.Group(); hips.add(torso);
    const tg = new THREE.CylinderGeometry(0.4, 0.3, 0.72, 6); tg.translate(0, 0.36, 0);
    const tMesh = new THREE.Mesh(tg, shirt); torso.add(tMesh);
    const vg = new THREE.CylinderGeometry(0.43, 0.33, 0.56, 6); vg.translate(0, 0.38, 0);
    torso.add(new THREE.Mesh(vg, vest));
    // big back number plate
    const num = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.04), L(0xe9edf0)); num.position.set(0, 0.45, -0.36); torso.add(num);
    const hg = new THREE.CylinderGeometry(0.3, 0.32, 0.2, 6); hg.translate(0, -0.05, 0);
    hips.add(new THREE.Mesh(hg, shorts));
    const head = this.head = new THREE.Group(); head.position.y = 0.8; torso.add(head);
    const hm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), skin); hm.position.y = 0.2; hm.scale.set(1, 1.1, 1); head.add(hm);
    const hair1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.27, 0), hair); hair1.position.set(0, 0.28, -0.03); hair1.scale.set(1, 0.7, 1); head.add(hair1);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.08, 7), vest); band.position.y = 0.24; head.add(band);
    const neck = limb(0.12, 0.1, 0.12, skin); neck.position.y = 0.05; head.add(neck);

    const mkArm = (s) => {
      const sh = new THREE.Group(); sh.position.set(s * 0.44, 0.66, 0); torso.add(sh);
      const up = limb(0.36, 0.11, 0.09, s > 0 ? shirt : shirt); sh.add(up);
      const el = new THREE.Group(); el.position.y = -0.36; sh.add(el);
      el.add(limb(0.34, 0.085, 0.07, skin));
      const hs = 0.17; const hand = new THREE.Mesh(new THREE.BoxGeometry(hs, hs, hs * 0.7), pad); hand.position.y = -0.38; el.add(hand);
      const cap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), vest); sh.add(cap);
      return { sh, el, hand };
    };
    this.armL = mkArm(-1); this.armR = mkArm(1);
    const mkLeg = (s) => {
      const hp = new THREE.Group(); hp.position.set(s * 0.17, -0.02, 0); hips.add(hp);
      hp.add(limb(0.46, 0.14, 0.11, shorts));
      const kn = new THREE.Group(); kn.position.y = -0.46; hp.add(kn);
      kn.add(limb(0.42, 0.1, 0.08, skin));
      const kp = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.16, 0.08), pad); kp.position.set(0, -0.06, 0.08); kn.add(kp);
      const ft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.34), shoe); ft.position.set(0, -0.46, 0.07); kn.add(ft);
      return { hp, kn };
    };
    this.legL = mkLeg(-1); this.legR = mkLeg(1);
    this.mats = new Set();
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = false; this.mats.add(o.material); } });
    this.t = 0;
  }

  // a: animation params from Player.animState()
  update(dt, a) {
    this.t += dt;
    const { armL, armR, legL, legR, torso, hips, body, head } = this;
    const ph = a.phase, sp = a.speedN; // run phase, normalised speed 0..1.4
    // defaults
    let lean = sp * 0.22, twist = 0, bob = Math.abs(Math.sin(ph)) * 0.08 * Math.min(1, sp);
    let lUp = Math.sin(ph) * 0.9 * sp, rUp = -Math.sin(ph) * 0.9 * sp;
    let lKn = Math.max(0, -Math.cos(ph)) * 1.2 * sp + 0.1, rKn = Math.max(0, Math.cos(ph)) * 1.2 * sp + 0.1;
    let aL = { x: -Math.sin(ph) * 0.8 * sp, z: 0.12, e: -0.4 - sp * 0.5 }, aR = { x: Math.sin(ph) * 0.8 * sp, z: -0.12, e: -0.4 - sp * 0.5 };
    let bodyRX = 0, bodyRZ = 0, bodyY = 0, rootY = 0, headX = 0;
    if (sp < 0.05) { // idle sway
      const s = Math.sin(this.t * 2.4 + a.seed);
      bob = s * 0.015; aL.x = 0.05 + s * 0.03; aR.x = 0.05 - s * 0.03; aL.e = aR.e = -0.25; lKn = rKn = 0.12;
    }
    if (a.keeper && sp < 0.5 && a.state === 'normal' && !a.carry && a.throwT <= 0) { // keeper's ready stance
      aL = { x: -0.7, z: 0.75, e: -0.6 }; aR = { x: -0.7, z: -0.75, e: -0.6 }; lKn += 0.35; rKn += 0.35; lUp += 0.25; rUp += 0.25; lean = 0.3; bob -= 0.1;
    }
    if (((a.keeper && (a.catchT > 0 || a.y > 0.1) && a.state === 'normal') || a.state === 'jump') && !a.carry) { // hands up for the catch
      aL = { x: -2.7, z: 0.45, e: -0.3 }; aR = { x: -2.7, z: -0.45, e: -0.3 }; lean = -0.1; lKn = rKn = 0.3;
    }
    if (a.carry) { // ball held at the chest
      aL = { x: -1.05, z: -0.25, e: -1.3 }; aR = { x: -1.05, z: 0.25, e: -1.3 };
    }
    if (a.charge > 0) {
      const c = a.charge;
      if (a.chargeKind === 'lob') { aR = { x: lerp(-1.0, 0.9, c), z: -0.15, e: -0.2 }; aL = { x: -0.6, z: 0.2, e: -0.8 }; lean = 0.25; twist = -0.2 * c; lKn = rKn = 0.35 * c + 0.1; }
      else { aR = { x: lerp(-1.0, -2.9, c), z: -0.35, e: lerp(-1.3, -1.9, c) }; aL = { x: -1.1, z: 0.35, e: -0.6 }; twist = 0.6 * c; lean = 0.05; }
    }
    if (a.throwT > 0) { // follow-through, 1 → 0
      const k = a.throwT;
      if (a.throwKind === 'lob') { aR = { x: lerp(-2.3, 0.6, 1 - k) , z: -0.1, e: -0.1 }; lean = 0.1; }
      else if (a.throwKind === 'pass') { aL = { x: -1.5, z: 0.1, e: -0.1 }; aR = { x: -1.5, z: -0.1, e: -0.1 }; lean = 0.25; }
      else { aR = { x: lerp(-2.9, -0.7, Math.pow(1 - k, 0.4)), z: -0.2, e: -0.2 }; aL = { x: 0.4, z: 0.3, e: -0.4 }; twist = lerp(0.6, -0.5, Math.pow(1 - k, 0.4)); lean = 0.35; }
    }
    switch (a.state) {
      case 'bump': lean = 0.55; twist = -0.7; aL = { x: -0.4, z: 0.1, e: -1.8 }; aR = { x: -0.3, z: -0.4, e: -1.5 }; break;
      case 'dive': {
        bodyRX = 1.3; bodyY = 0.35; aL = { x: -2.9, z: 0.25, e: 0 }; aR = { x: -2.9, z: -0.25, e: 0 }; lUp = rUp = 0.15; lKn = rKn = 0.2; lean = 0; break;
      }
      case 'jump': lKn = rKn = 0.8; lUp = rUp = 0.45; break;
      case 'layout': bodyRX = 1.45; bodyY = 0.3; aL = { x: -3.0, z: 0.2, e: 0 }; aR = { x: -3.0, z: -0.2, e: 0 }; lUp = rUp = -0.1; lKn = rKn = 0.25; lean = 0; break;
      case 'slide': bodyRX = 1.48; bodyY = 0.2; aL = { x: -2.8, z: 0.4, e: 0 }; aR = { x: -2.8, z: -0.4, e: 0 }; lUp = rUp = 0.1; lKn = rKn = 0.15; lean = 0; break;
      case 'down': {
        const up = a.getUp; // 0 lying .. 1 standing
        const flatK = 1 - up;
        bodyRX = (a.fallBack ? -1.5 : 1.5) * flatK; bodyY = 0.2 * flatK; bodyRZ = Math.sin(this.t * 30) * 0.03 * flatK;
        aL = { x: lerp(-0.4, 0, up), z: lerp(1.2, 0.1, up), e: -0.3 }; aR = { x: lerp(-0.4, 0, up), z: lerp(-1.2, -0.1, up), e: -0.3 };
        lUp = lerp(0.3, 0, up); rUp = lerp(-0.2, 0, up); lKn = lerp(0.5, 0.2, up); rKn = lerp(0.2, 0.2, up); lean = 0; headX = flatK * 0.3;
        break;
      }
      case 'stumble': lean = 0.9; aL = { x: -2.2, z: 0.9, e: -0.2 }; aR = { x: -1.0, z: -1.2, e: -0.3 }; lUp = -0.6; rUp = 0.8; break;
      case 'spin': rootY = a.spinT * Math.PI * 2; lean = 0.15; break;
      case 'celebrate': {
        const j = Math.abs(Math.sin(this.t * 7 + a.seed)); bodyY = j * 0.45; aL = { x: -2.9, z: 0.5, e: -0.2 - j * 0.3 }; aR = { x: -2.9, z: -0.5, e: -0.2 - j * 0.3 }; lean = -0.15; lKn = rKn = 0.4 * (1 - j); lUp = rUp = -0.2 * (1 - j); break;
      }
      case 'sulk': lean = 0.45; headX = 0.5; aL = { x: 0.1, z: 0.05, e: -0.1 }; aR = { x: 0.1, z: -0.05, e: -0.1 }; lUp = rUp = 0; lKn = rKn = 0.1; bob = 0; break;
      case 'tube': bodyY = -0.1; break;
    }
    hips.position.y = 0.92 + bob;
    torso.rotation.set(lean, twist, 0);
    head.rotation.x = -lean * 0.6 + headX;
    armL.sh.rotation.set(aL.x, 0, aL.z + 0.08); armL.el.rotation.x = aL.e;
    armR.sh.rotation.set(aR.x, 0, aR.z - 0.08); armR.el.rotation.x = aR.e;
    legL.hp.rotation.x = -lUp; legL.kn.rotation.x = lKn;
    legR.hp.rotation.x = -rUp; legR.kn.rotation.x = rKn;
    body.rotation.set(bodyRX, rootY, bodyRZ); body.position.y = bodyY;
    body.position.z = -Math.sin(bodyRX) * 0.85; // keep a lying body centred on the player
    this.tum.position.y = 0.95 + (a.y || 0) / 1.22;
    this.tum.rotation.x = a.tumble || 0;
  }
  setTint(glow, flash) {
    if (glow === this._g && flash === this._f) return; this._g = glow; this._f = flash;
    for (const m of this.mats) if (m.emissive) m.emissive.setRGB(flash, flash, flash);
    this.vestMat.emissive.setRGB(glow + flash, glow + flash, glow * 0.9 + flash);
  }
}
