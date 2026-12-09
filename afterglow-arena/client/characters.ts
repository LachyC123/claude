// Procedural operator models + code-driven animation.
// RIPTIDE: long fluid skating poses. CLANK: short, stepped mechanical moves.
// Origin at the feet, facing -Z at rotation 0. Rotations about X: positive tips a hanging limb forward (-Z).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OpId } from '../shared/ops';
import { PAL, addOutline, canvasTex, css, outlineMat, rng, toon, toonSoft } from './style';

export interface CharInput {
  dt: number; time: number; speed: number; vy: number; grounded: boolean;
  /** radians, direction of travel relative to facing, 0 = forward (same sign convention as yaw: positive = to the left) */
  moveDir: number;
  pitch: number; riding: boolean; recording: boolean; casting: boolean; surfing: boolean; alive: boolean;
}
export type CharTrigger = 'fire' | 'cast' | 'release' | 'land' | 'jump' | 'hit' | 'bump' | 'place';

const TRIG_DUR: Record<CharTrigger, number> = { fire: 0.2, cast: 0.3, release: 0.55, land: 0.38, jump: 0.3, hit: 0.3, bump: 0.6, place: 0.5 };
const HALF_PI = Math.PI / 2;
const mg = (g: THREE.BufferGeometry[]) => mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)))!;

const damp = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
/** instant attack, eased decay */
const kick = (t: number, dur: number) => (t < 0 || t > dur ? 0 : Math.min(1, t / 0.035) * (1 - t / dur) ** 2);
/** rise and fall */
const arc = (t: number, dur: number) => (t < 0 || t > dur ? 0 : Math.sin(Math.PI * Math.sqrt(t / dur)));
/** hold-then-snap phase for mechanical motion */
const snap = (x: number, hold = 0.55) => { const f = x - Math.floor(x); const s = Math.min(1, Math.max(0, (f - hold) / (1 - hold))); return Math.floor(x) + s * s * (3 - 2 * s); };

export class OperatorModel {
  readonly root = new THREE.Group();
  readonly muzzle = new THREE.Object3D();
  readonly height: number;

  private rig = new THREE.Group();
  private oMat: THREE.ShaderMaterial;
  private mats: { m: THREE.Material; base: number }[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private texs: THREE.Texture[] = [];
  private outlines: THREE.Mesh[] = [];
  private trig: Record<CharTrigger, number> = { fire: -1, cast: -1, release: -1, land: -1, jump: -1, hit: -1, bump: -1, place: -1 };
  private pow: Record<CharTrigger, number> = { fire: 1, cast: 1, release: 1, land: 1, jump: 1, hit: 1, bump: 1, place: 1 };
  private phase = 0;
  private mv = 0; private crouch = 0; private castW = 0; private surfW = 0; private airW = 0; private recW = 0; private deadW = 0;
  private leanF = 0; private leanS = 0; private hitSign = 1;
  private pose: (i: CharInput) => void;

  constructor(readonly op: OpId, teamColor: number, outlineColor: number) {
    this.oMat = outlineMat(outlineColor, 0.03);
    this.root.add(this.rig);
    if (op === 'riptide') { this.height = 1.84; this.pose = this.buildRiptide(teamColor); }
    else { this.height = 1.65; this.pose = this.buildClank(teamColor); }
  }

  // ------------------------------------------------------------------ build helpers
  private mat<T extends THREE.Material>(m: T): T { this.mats.push({ m, base: m.opacity }); return m; }
  private geo<T extends THREE.BufferGeometry>(g: T): T { this.geos.push(g); return g; }
  private part(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, outline: boolean | THREE.BufferGeometry = true): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z); mesh.castShadow = true;
    parent.add(mesh);
    if (outline) {
      const o = addOutline(mesh, this.oMat);
      if (outline !== true) o.geometry = outline;
      this.outlines.push(o);
    }
    return mesh;
  }
  private group(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

  // ------------------------------------------------------------------ RIPTIDE
  private buildRiptide(team: number): (i: CharInput) => void {
    const HIP = 0.94;
    const JACKET = 0xd8492c, SKIN = 0xd9a27e, HAIR = 0xb3945a, SUIT = 0x27315c, PAD = 0x2b2c38, BOOT = 0x7b5a47, STEEL = 0x7f8790;
    const suit = this.mat(toon(SUIT)), skin = this.mat(toon(SKIN)), hair = this.mat(toon(HAIR)), teamM = this.mat(toon(team));
    const jacket = this.mat(toon(JACKET)), pad = this.mat(toon(PAD)), boot = this.mat(toon(BOOT)), steel = this.mat(toon(STEEL));
    const brass = this.mat(toon(PAL.brass)), wheelM = this.mat(toon(PAL.teal)), creamM = this.mat(toon(PAL.cream));
    const glass = this.mat(toonSoft(0xbfeff0, { transparent: true, opacity: 0.36, depthWrite: false }));
    const water = this.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5fd0d6).lerp(new THREE.Color(team), 0.22), transparent: true, opacity: 0.85 }));
    const rimM = this.mat(new THREE.MeshBasicMaterial({ color: team }));
    // jacket wraps a 4-sided torso: u .25-.5 is the chest (-Z), u .75-1 is the back (+Z)
    const vestTex = canvasTex(512, 256, (g, w, h) => {
      g.fillStyle = css(JACKET); g.fillRect(0, 0, w, h);
      const r = rng(7);
      g.fillStyle = 'rgba(255,190,140,0.16)'; for (let k = 0; k < 40; k++) g.fillRect(r() * w, r() * h, 8 + r() * 30, 2 + r() * 3); // painted highlights
      g.fillStyle = 'rgba(90,20,30,0.22)'; for (let k = 0; k < 70; k++) g.fillRect(r() * w, r() * h, 2 + r() * 10, 1 + r() * 2); // wear
      g.fillStyle = '#b83a26'; g.fillRect(0, h * 0.86, w, h * 0.14); // ribbed hem
      g.strokeStyle = 'rgba(70,15,25,0.5)'; g.lineWidth = 2; for (let x = 0; x < w; x += 9) { g.beginPath(); g.moveTo(x, h * 0.87); g.lineTo(x, h); g.stroke(); }
      g.fillStyle = css(PAD); g.fillRect(0, 0, w, h * 0.1); // dark collar
      // open front: wetsuit chest, zip, harness strap, pockets
      g.fillStyle = css(SUIT); g.beginPath(); g.moveTo(160, 0); g.lineTo(224, 0); g.lineTo(204, h); g.lineTo(180, h); g.fill();
      g.strokeStyle = css(PAL.cream); g.lineWidth = 3; g.beginPath(); g.moveTo(160, 0); g.lineTo(180, h); g.moveTo(224, 0); g.lineTo(204, h); g.stroke();
      g.fillStyle = css(PAD); g.fillRect(128, h * 0.3, 128, 12); g.fillStyle = css(STEEL); g.fillRect(184, h * 0.3 - 3, 16, 18);
      g.strokeStyle = 'rgba(70,15,25,0.6)'; g.lineWidth = 3; g.strokeRect(134, h * 0.5, 30, 34); g.strokeRect(222, h * 0.5, 30, 34);
      // back lettering
      g.fillStyle = css(PAL.cream); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 40px sans-serif'; g.fillText('LIDO', 458, h * 0.5);
      g.font = '900 27px sans-serif'; g.fillText('RESCUE', 452, h * 0.7);
    });
    this.texs.push(vestTex);
    const vest = this.mat(toon(0xffffff, { map: vestTex }));

    const hips = this.group(this.rig, 0, HIP, 0);
    this.part(this.geo(new RoundedBoxGeometry(0.44, 0.22, 0.3, 2, 0.06)), suit, hips, 0, 0.02, 0);

    // legs: wetsuit, chunky knee pads, skate boots with teal wheels and fin blades
    const thighG = this.geo(new THREE.CapsuleGeometry(0.115, 0.22, 3, 8)), shinG = this.geo(new THREE.CapsuleGeometry(0.09, 0.2, 3, 8));
    const kneeG = this.geo(new RoundedBoxGeometry(0.2, 0.2, 0.16, 2, 0.06));
    const bootG = this.geo(mg([new RoundedBoxGeometry(0.18, 0.2, 0.36, 2, 0.05), new RoundedBoxGeometry(0.2, 0.12, 0.2, 2, 0.04).translate(0, 0.12, 0.06)]));
    const frameG = this.geo(new RoundedBoxGeometry(0.07, 0.06, 0.42, 1, 0.02));
    const wheelG = this.geo(mg([-0.16, -0.04, 0.08, 0.2].map((z) => new THREE.CylinderGeometry(0.055, 0.055, 0.06, 10).rotateZ(HALF_PI).translate(0, 0, z))));
    const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.lineTo(0.2, 0.03); finShape.quadraticCurveTo(0.08, 0.1, 0.02, 0.24); finShape.lineTo(0, 0);
    const finG = this.geo(new THREE.ExtrudeGeometry(finShape, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015).rotateY(-HALF_PI));
    const mkLeg = (side: number) => {
      const leg = this.group(hips, side * 0.17, 0, 0);
      this.part(thighG, suit, leg, 0, -0.21, 0);
      const knee = this.group(leg, 0, -0.42, 0);
      this.part(kneeG, pad, knee, 0, -0.02, -0.05);
      this.part(shinG, suit, knee, 0, -0.18, 0);
      this.part(bootG, boot, knee, 0, -0.33, -0.04);
      this.part(frameG, steel, knee, 0, -0.44, -0.05, false);
      this.part(wheelG, wheelM, knee, 0, -0.465, -0.06);
      this.part(finG, teamM, knee, 0, -0.44, 0.1);
      return { leg, knee };
    };
    const L = mkLeg(-1), R = mkLeg(1);

    // torso: broad padded bomber jacket
    const torso = this.group(hips, 0, 0.06, 0);
    const tSmooth = this.geo(new THREE.CylinderGeometry(0.5, 0.4, 0.6, 4, 1, false, Math.PI / 4).scale(1, 1, 0.68));
    const tFlat = this.geo(tSmooth.toNonIndexed()); tFlat.computeVertexNormals();
    this.part(tFlat, vest, torso, 0, 0.3, 0, tSmooth);
    this.part(this.geo(new THREE.CylinderGeometry(0.15, 0.2, 0.1, 10)), pad, torso, 0, 0.62, 0); // collar
    const badge = this.part(this.geo(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10).rotateX(HALF_PI)), teamM, torso, -0.2, 0.42, -0.215, false);
    badge.castShadow = false;

    // head: cropped sandy hair, square jaw
    const head = this.group(torso, 0, 0.78, -0.02);
    this.part(this.geo(new RoundedBoxGeometry(0.25, 0.28, 0.27, 3, 0.09)), skin, head);
    this.part(this.geo(new RoundedBoxGeometry(0.27, 0.12, 0.29, 3, 0.055)), hair, head, 0, 0.11, 0.015);
    const brow = this.part(this.geo(new THREE.BoxGeometry(0.2, 0.025, 0.02)), pad, head, 0, 0.03, -0.136, false); brow.castShadow = false;

    // clear water tank backpack, brass caps, team-tinted rim; hose to the gauntlet
    const tank = this.group(torso, -0.15, 0.47, 0.36);
    const capG = this.geo(mg([new THREE.CylinderGeometry(0.1, 0.17, 0.07, 12).translate(0, 0.25, 0), new THREE.CylinderGeometry(0.06, 0.06, 0.09, 8).translate(0, 0.32, 0), new THREE.CylinderGeometry(0.18, 0.15, 0.09, 12).translate(0, -0.25, 0)]));
    this.part(capG, brass, tank);
    const rim = this.part(this.geo(new THREE.TorusGeometry(0.175, 0.022, 6, 16).rotateX(HALF_PI)), rimM, tank, 0, -0.17, 0, false); rim.castShadow = false;
    const slosh = this.group(tank, 0, -0.05, 0);
    const waterMesh = this.part(this.geo(new THREE.CylinderGeometry(0.135, 0.135, 0.3, 12)), water, slosh, 0, 0, 0, false);
    waterMesh.castShadow = false; waterMesh.renderOrder = 1;
    const glassMesh = this.part(this.geo(new THREE.CapsuleGeometry(0.165, 0.2, 4, 12)), glass, tank, 0, 0.02, 0, false);
    glassMesh.castShadow = false; glassMesh.renderOrder = 2;
    const hoseCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.15, 0.18, 0.4), new THREE.Vector3(0.2, 0.02, 0.42), new THREE.Vector3(0.5, 0.1, 0.3), new THREE.Vector3(0.56, 0.3, 0.12)]);
    this.part(this.geo(new THREE.TubeGeometry(hoseCurve, 10, 0.035, 6)), steel, torso);

    // arms: padded sleeves, bare forearms, watch on the left, nozzle gauntlet on the right
    const upG = this.geo(new THREE.CapsuleGeometry(0.115, 0.17, 3, 8)), foreG = this.geo(new THREE.CapsuleGeometry(0.075, 0.16, 3, 8)), handG = this.geo(new THREE.SphereGeometry(0.085, 8, 6));
    const bandG = this.geo(new THREE.CylinderGeometry(0.125, 0.125, 0.07, 10));
    const mkArm = (side: number) => {
      const arm = this.group(torso, side * 0.47, 0.5, 0);
      this.part(upG, jacket, arm, 0, -0.14, 0);
      this.part(bandG, teamM, arm, 0, -0.12, 0, false);
      const elbow = this.group(arm, 0, -0.31, 0);
      this.part(foreG, skin, elbow, 0, -0.13, 0);
      this.part(handG, skin, elbow, 0, -0.29, 0);
      return { arm, elbow };
    };
    const AL = mkArm(-1), AR = mkArm(1);
    this.part(this.geo(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 8)), creamM, AL.elbow, 0, -0.21, 0, false);
    const nozG = this.geo(mg([new RoundedBoxGeometry(0.2, 0.24, 0.2, 2, 0.04).translate(0, -0.13, 0), new THREE.CylinderGeometry(0.055, 0.07, 0.3, 10).translate(0.1, -0.24, 0)]));
    this.part(nozG, steel, AR.elbow);
    this.part(this.geo(new THREE.CylinderGeometry(0.085, 0.06, 0.09, 10)), brass, AR.elbow, 0.1, -0.42, 0);
    this.muzzle.position.set(0.1, -0.48, 0); AR.elbow.add(this.muzzle);

    return (i) => {
      const t = i.time, T = this.trig;
      this.phase += i.dt * (1.6 + i.speed * 0.62) * (i.recording ? 1.35 : 1) * (this.mv > 0.05 ? 1 : 0.35);
      const s = Math.sin(this.phase), mv = this.mv;
      // eased stride: long glide, soft push
      const pushL = Math.max(0, s) ** 1.5, pushR = Math.max(0, -s) ** 1.5;
      const fire = kick(T.fire, TRIG_DUR.fire), rel = arc(T.release, TRIG_DUR.release), land = kick(T.land, TRIG_DUR.land) * Math.min(1.5, this.pow.land);
      const jump = arc(T.jump, TRIG_DUR.jump), hit = kick(T.hit, TRIG_DUR.hit), bump = arc(T.bump, TRIG_DUR.bump), place = arc(T.place, TRIG_DUR.place);
      const cast = this.castW, surf = this.surfW, air = this.airW * (1 - bump);
      const idle = 1 - mv;

      const crouch = 0.12 + mv * 0.28 + this.recW * 0.18 + surf * 0.55 + cast * 0.35 + land * 0.6 + air * 0.35 + place * 0.4 - bump * 0.3;
      this.crouch = crouch;
      const a = 0.7 * crouch;
      const drop = (0.42 + 0.52) * (1 - Math.cos(a));
      hips.position.y = HIP - drop + Math.sin(t * 1.7) * 0.012 * idle + Math.abs(s) * 0.02 * mv;
      hips.position.x = -s * 0.05 * mv;
      this.rig.scale.set(1 + land * 0.12 - bump * 0.08, 1 - land * 0.16 + jump * 0.07 + bump * 0.14, 1 + land * 0.12 - bump * 0.08);
      this.rig.rotation.y = surf * 0.75 * (1 - cast);

      // legs
      const sweep = 0.5 * mv * (1 - surf) * (1 - air);
      const setLeg = (lg: { leg: THREE.Group; knee: THREE.Group }, side: number, push: number, glide: number) => {
        lg.leg.rotation.x = a - push * 0.45 * sweep * 2 + glide * 0.18 * mv * (1 - surf) + air * 0.25 * side - bump * 0.3;
        lg.leg.rotation.z = side * (push * sweep + 0.05 + surf * 0.28 + land * 0.2 + cast * 0.15);
        lg.knee.rotation.x = -2 * a - push * 0.25 * sweep - air * 0.5 * (side > 0 ? 1 : 0.4) + bump * 0.2;
      };
      setLeg(L, -1, pushL, pushR); setLeg(R, 1, pushR, pushL);

      // torso: lean into travel, rear back for the cast, lunge on release
      const lean = this.leanF + cast * -0.38 + rel * 0.55 + fire * -0.05 + hit * -0.3 + place * 0.45 + surf * 0.1 + bump * -0.15;
      torso.rotation.x = -lean + i.pitch * 0.25;
      torso.rotation.z = this.leanS + s * 0.07 * mv + hit * 0.2 * this.hitSign;
      torso.rotation.y = -s * 0.16 * mv - fire * 0.1;
      head.rotation.x = lean * 0.6 - i.pitch * 0.4;
      head.rotation.y = s * 0.1 * mv;

      // right arm aims the nozzle; left arm counter-swings in long arcs
      const torsoX = torso.rotation.x;
      const aim = HALF_PI + i.pitch - torsoX - 0.12;
      AR.arm.rotation.x = aim * (1 - cast) * (1 - bump) + cast * 2.75 + bump * 2.9 + rel * -0.5 - fire * 0.22 + s * 0.06 * mv;
      AR.arm.rotation.z = 0.08 + surf * 0.25 + cast * 0.3;
      AR.elbow.rotation.x = 0.12 + fire * 0.35 + cast * 0.5;
      AR.elbow.position.y = -0.31 + fire * 0.05;
      AL.arm.rotation.x = (0.15 + s * 0.85 * mv) * (1 - surf) * (1 - cast) * (1 - bump) + cast * 2.75 + bump * 2.9 - rel * 1.6 * (1 - cast) + place * 1.5 + air * 0.4;
      AL.arm.rotation.z = -(0.14 + surf * 1.25 + air * 0.5 + cast * 0.3 + idle * 0.05 * Math.sin(t * 1.7));
      AL.elbow.rotation.x = 0.25 + Math.max(0, s) * 0.5 * mv + cast * 0.5 - place * 0.2;

      // water sloshes against motion
      slosh.rotation.x = damp(slosh.rotation.x, lean * 0.9 + Math.sin(t * 5.1) * 0.05 * (0.3 + mv) + fire * 0.3, 6, i.dt);
      slosh.rotation.z = damp(slosh.rotation.z, -torso.rotation.z * 2 + Math.sin(t * 4.3) * 0.06 * (0.3 + mv), 6, i.dt);
      waterMesh.scale.y = 1 + Math.sin(t * 6.3) * 0.04 * (0.3 + mv) - cast * 0.25 + rel * 0.1;
    };
  }

  // ------------------------------------------------------------------ CLANK
  private buildClank(team: number): (i: CharInput) => void {
    // classic tin-toy robot: upright red box torso, separate boxy head with brass goggle eyes, brass gauntlets
    const LEG = 0.62, RED = 0xb8372f, STEEL = 0x8a8f96, DARK = 0x3a3b45;
    const redTex = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      const r = rng(23);
      g.fillStyle = 'rgba(255,210,190,0.35)'; for (let k = 0; k < 10; k++) g.fillRect(r() * w, r() * h, 10 + r() * 30, 2 + r() * 3); // painted highlights
      for (let k = 0; k < 9; k++) { // rust chips, mostly near edges
        const e = r() < 0.7, x = e ? (r() < 0.5 ? r() * 18 : w - r() * 18) : r() * w, y = r() * h;
        g.fillStyle = r() < 0.5 ? 'rgba(120,70,55,0.55)' : 'rgba(170,170,170,0.55)';
        g.beginPath(); g.ellipse(x, y, 3 + r() * 7, 2 + r() * 4, r() * 3, 0, 7); g.fill();
      }
      g.fillStyle = 'rgba(80,25,30,0.55)'; // rivets
      for (let k = 0; k < 4; k++) for (const [x, y] of [[10 + k * 36, 9], [10 + k * 36, h - 9], [9, 10 + k * 36], [w - 9, 10 + k * 36]]) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
    });
    const panelTex = canvasTex(200, 256, (g, w, h) => {
      g.fillStyle = css(PAL.brass); g.fillRect(0, 0, w, h);
      g.fillStyle = css(PAL.cream); g.fillRect(6, 6, w - 12, h - 12);
      const r = rng(31);
      for (let k = 0; k < 34; k++) { g.fillStyle = r() < 0.5 ? 'rgba(140,80,50,0.55)' : 'rgba(120,125,130,0.5)'; g.beginPath(); g.ellipse(r() < 0.6 ? (r() < 0.5 ? r() * 30 : w - r() * 30) : r() * w, r() * h, 2 + r() * 7, 1.5 + r() * 5, r() * 3, 0, 7); g.fill(); }
      const slot = (x: number, y: number, ww: number, hh: number) => { g.fillStyle = css(PAL.brass); g.fillRect(x, y, ww, hh); g.fillStyle = css(PAL.navyDeep); g.fillRect(x + 6, y + hh / 2 - 3, ww - 12, 6); };
      slot(22, 26, 62, 26); // coin slot
      g.fillStyle = css(PAL.brass); g.fillRect(150, 22, 20, 44); g.fillStyle = css(PAL.navyDeep); g.fillRect(158, 28, 4, 32);
      g.fillStyle = css(PAL.navyDeep); g.fillRect(40, 92, 120, 20); // shadow above the tray
      g.fillStyle = css(PAL.brass); g.fillRect(134, 176, 46, 46); g.fillStyle = css(PAL.navyDeep); g.fillRect(144, 186, 26, 26); g.fillStyle = css(PAL.burgundy); g.fillRect(150, 192, 14, 14); // reject button
      g.fillStyle = css(PAL.navy); for (const [x, y] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
    });
    const burstTex = canvasTex(128, 128, (g, w) => {
      const c = w / 2; g.fillStyle = css(RED); g.fillRect(0, 0, w, w);
      g.fillStyle = css(PAL.cream); g.beginPath();
      for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, rr = k % 2 ? 30 : 56; g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
      g.fill(); g.beginPath(); g.arc(c, c, 24, 0, 7); g.fill();
      g.strokeStyle = css(RED); g.lineWidth = 3; g.beginPath(); g.arc(c, c, 24, 0, 7); g.stroke();
    });
    this.texs.push(redTex, panelTex, burstTex);
    const red = this.mat(toon(RED, { map: redTex })), steel = this.mat(toon(STEEL)), dark = this.mat(toon(DARK)), brass = this.mat(toon(PAL.brass));
    const cream = this.mat(toon(PAL.cream)), teal = this.mat(toon(PAL.teal)), teamM = this.mat(toon(team));
    const panelM = this.mat(toonSoft(0xffffff, { map: panelTex })), burstM = this.mat(toonSoft(0xffffff, { map: burstTex }));
    const glow = this.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8f4f2).lerp(new THREE.Color(team), 0.5) }));
    const lightM = this.mat(new THREE.MeshBasicMaterial({ color: team })), holeM = this.mat(new THREE.MeshBasicMaterial({ color: PAL.navyDeep }));
    const flat = (m: THREE.Mesh) => { m.castShadow = false; return m; };

    const base = this.group(this.rig, 0, LEG, 0);
    const body = this.group(base);
    this.part(this.geo(new RoundedBoxGeometry(0.42, 0.16, 0.3, 2, 0.05)), red, base, 0, 0.02, 0);
    this.part(this.geo(new RoundedBoxGeometry(0.62, 0.66, 0.46, 3, 0.06)), red, body, 0, 0.42, 0);
    // cream enamel front: coin slot, teal plate, reject button; the brass coin tray reads as a mouth
    flat(this.part(this.geo(new THREE.PlaneGeometry(0.42, 0.54).rotateY(Math.PI)), panelM, body, 0, 0.42, -0.236, false));
    const trayG = this.geo(mg([new RoundedBoxGeometry(0.26, 0.05, 0.14, 1, 0.02), new RoundedBoxGeometry(0.26, 0.09, 0.04, 1, 0.015).translate(0, 0.03, -0.06), new RoundedBoxGeometry(0.3, 0.035, 0.05, 1, 0.012).translate(0, 0.075, 0.05)]));
    this.part(trayG, brass, body, 0, 0.44, -0.3);
    this.part(this.geo(new RoundedBoxGeometry(0.17, 0.11, 0.03, 1, 0.012)), teal, body, 0.15, 0.27, -0.245, false);
    flat(this.part(this.geo(new THREE.SphereGeometry(0.035, 8, 6)), lightM, body, -0.25, 0.69, -0.225, false));

    // back: brass-framed window with the coin stack, bumper disc hanging at the left hip
    const frameG = this.geo(mg([[0, 0.17, 0.2, 0.035], [0, -0.17, 0.2, 0.035], [-0.085, 0, 0.035, 0.34], [0.085, 0, 0.035, 0.34]].map(([x, y, w, h]) => new THREE.BoxGeometry(w, h, 0.04).translate(x, y, 0))));
    this.part(frameG, brass, body, 0.1, 0.5, 0.235);
    flat(this.part(this.geo(new THREE.PlaneGeometry(0.15, 0.32)), holeM, body, 0.1, 0.5, 0.2315, false));
    const coinG = this.geo(new THREE.CylinderGeometry(0.058, 0.058, 0.034, 10));
    const coins = [0, 1, 2, 3].map((k) => flat(this.part(coinG, brass, body, 0.1 + (k % 2 ? 0.012 : -0.012), 0.37 + k * 0.04, 0.24, false)));
    const hipB = this.group(body, 0, 0.1, 0);
    this.part(this.geo(new THREE.BoxGeometry(0.05, 0.05, 0.14)), steel, hipB, -0.2, 0, 0.27, false);
    const discG = this.geo(mg([new THREE.CylinderGeometry(0.135, 0.135, 0.06, 16).rotateX(HALF_PI), new THREE.CylinderGeometry(0.1, 0.135, 0.03, 16).rotateX(HALF_PI).translate(0, 0, -0.04)]));
    this.part(discG, red, hipB, -0.2, 0, 0.37);
    flat(this.part(this.geo(new THREE.CircleGeometry(0.125, 16)), burstM, hipB, -0.2, 0, 0.402, false));

    // head: small red box, cream face plate, brass-rimmed goggle eyes under heavy brow lids
    flat(this.part(this.geo(new THREE.CylinderGeometry(0.07, 0.085, 0.07, 8)), steel, body, 0, 0.775, 0, false));
    const head = this.group(body, 0, 0.8, 0);
    this.part(this.geo(new RoundedBoxGeometry(0.38, 0.28, 0.3, 3, 0.05)), red, head, 0, 0.14, 0);
    this.part(this.geo(new RoundedBoxGeometry(0.31, 0.2, 0.03, 1, 0.012)), cream, head, 0.01, 0.14, -0.15, false);
    const EX = 0.082, EY = 0.14;
    this.part(this.geo(mg([-1, 1].map((sd) => new THREE.TorusGeometry(0.066, 0.02, 6, 14).translate(sd * EX, 0, 0)))), brass, head, 0, EY, -0.175, false);
    flat(this.part(this.geo(mg([-1, 1].map((sd) => new THREE.CircleGeometry(0.06, 12).rotateY(Math.PI).translate(sd * EX, 0, 0)))), glow, head, 0, EY, -0.176, false));
    flat(this.part(this.geo(mg([-1, 1].map((sd) => new THREE.CircleGeometry(0.02, 8).rotateY(Math.PI).translate(sd * EX, -0.012, 0)))), holeM, head, 0, EY, -0.178, false));
    const brows = this.part(this.geo(mg([-1, 1].map((sd) => new THREE.BoxGeometry(0.15, 0.04, 0.07).rotateZ(sd * 0.3).translate(sd * EX, 0, 0)))), brass, head, 0, EY + 0.075, -0.19, false);
    this.part(this.geo(mg([-1, 1].map((sd) => new THREE.CylinderGeometry(0.055, 0.055, 0.03, 10).rotateZ(HALF_PI).translate(sd * 0.195, 0, 0)))), brass, head, 0, 0.14, 0.02, false);

    // jointed steel legs, red shin plates, brass knee discs and toe caps
    const thighG = this.geo(mg([new THREE.SphereGeometry(0.085, 8, 6), new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8).translate(0, -0.15, 0)]));
    const kneeG = this.geo(new THREE.CylinderGeometry(0.075, 0.075, 0.17, 10).rotateZ(HALF_PI));
    const shinG = this.geo(new RoundedBoxGeometry(0.15, 0.24, 0.16, 2, 0.04)), bootG = this.geo(new RoundedBoxGeometry(0.2, 0.13, 0.32, 2, 0.05));
    const toeG = this.geo(new RoundedBoxGeometry(0.21, 0.1, 0.11, 1, 0.03));
    const legs = [-1, 1].map((sd) => {
      const leg = this.group(base, sd * 0.15, 0, 0);
      this.part(thighG, steel, leg);
      const knee = this.group(leg, 0, -0.28, 0);
      this.part(kneeG, brass, knee);
      this.part(shinG, red, knee, 0, -0.14, 0);
      this.part(bootG, dark, knee, 0, -0.275, -0.05);
      this.part(toeG, brass, knee, 0, -0.285, -0.2, false);
      return { leg, knee };
    });

    // arms: red shoulder caps with a slotted brass screw, exposed pistons, brass gauntlets, grey claws
    const capG = this.geo(new THREE.SphereGeometry(0.13, 10, 8).scale(0.9, 1, 1.05));
    const pistG = this.geo(mg([new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6), ...[-0.07, -0.02, 0.03, 0.08].map((y) => new THREE.TorusGeometry(0.05, 0.014, 4, 8).rotateX(HALF_PI).translate(0, y, 0))]));
    const gaunG = this.geo(new RoundedBoxGeometry(0.2, 0.3, 0.2, 2, 0.05)), bandG = this.geo(new RoundedBoxGeometry(0.22, 0.055, 0.22, 1, 0.015));
    const clawG = this.geo(mg([new THREE.BoxGeometry(0.13, 0.07, 0.1), ...[-0.045, 0, 0.045].map((x) => new THREE.BoxGeometry(0.03, 0.11, 0.04).translate(x, -0.08, -0.03)), new THREE.BoxGeometry(0.03, 0.09, 0.04).translate(0, -0.07, 0.045)]));
    const mkArm = (sd: number) => {
      const arm = this.group(body, sd * 0.385, 0.62, 0);
      this.part(capG, red, arm);
      this.part(this.geo(new THREE.TorusGeometry(0.125, 0.028, 6, 14).rotateY(HALF_PI)), teamM, arm, sd * -0.03, 0, 0, false);
      this.part(this.geo(mg([new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10).rotateZ(HALF_PI), new THREE.BoxGeometry(0.012, 0.1, 0.022).translate(sd * 0.014, 0, 0)])), brass, arm, sd * 0.115, 0, 0, false);
      this.part(pistG, steel, arm, 0, -0.2, 0, false);
      const elbow = this.group(arm, 0, -0.3, 0);
      this.part(gaunG, brass, elbow, 0, -0.14, 0);
      this.part(bandG, teamM, elbow, 0, -0.02, 0, false);
      // "T" coin slot on the outer face
      flat(this.part(this.geo(mg([new THREE.BoxGeometry(0.01, 0.03, 0.1).translate(0, 0.05, 0), new THREE.BoxGeometry(0.01, 0.12, 0.03)])), holeM, elbow, sd * 0.102, -0.16, 0, false));
      this.part(clawG, steel, elbow, 0, -0.33, 0);
      return { arm, elbow };
    };
    const AL = mkArm(-1), AR = mkArm(1);
    this.muzzle.position.set(0, -0.46, 0); AR.elbow.add(this.muzzle);

    let blink = 0;
    return (i) => {
      const t = i.time, T = this.trig, mv = this.mv;
      this.phase += i.dt * i.speed * 1.75;
      // quantised gait: each step holds, then snaps
      const ph = snap(this.phase / Math.PI) * Math.PI;
      const s = Math.sin(ph), tick = snap(t * 2.2, 0.7);
      const fire = kick(T.fire, TRIG_DUR.fire), rel = kick(T.release, TRIG_DUR.release), land = kick(T.land, TRIG_DUR.land) * Math.min(1.5, this.pow.land);
      const jump = arc(T.jump, TRIG_DUR.jump), hit = kick(T.hit, TRIG_DUR.hit), bump = arc(T.bump, TRIG_DUR.bump), place = arc(T.place, TRIG_DUR.place);
      const cast = this.castW, air = this.airW, surf = this.surfW;

      const idleBob = (Math.sin(tick * Math.PI) > 0 ? 0.012 : 0) * (1 - mv);
      const sq = land * 0.5 + cast * 0.25 + place * 0.3 + surf * 0.4; // knee bend
      base.position.y = LEG + Math.abs(s) * 0.04 * mv + idleBob - sq * 0.12;
      this.rig.scale.set(1 + land * 0.14 - bump * 0.05, 1 - land * 0.18 + jump * 0.06 + bump * 0.1, 1 + land * 0.14 - bump * 0.05);
      body.rotation.z = s * 0.09 * mv + this.leanS * 0.6 + hit * 0.18 * this.hitSign;
      body.rotation.x = -this.leanF * 0.6 + i.pitch * 0.2 + fire * 0.07 + cast * 0.28 - rel * 0.45 - place * 0.2 + hit * 0.2 + surf * 0.1;
      body.rotation.y = -s * 0.1 * mv - fire * 0.06 + place * 0.35;
      head.rotation.x = -i.pitch * 0.5 - body.rotation.x * 0.6 + hit * 0.3;
      head.rotation.y = Math.round(Math.sin(tick * 0.9) * 2) * 0.12 * (1 - mv) + s * 0.08 * mv;
      head.position.y = 0.8 + land * -0.03 + fire * 0.015 + cast * 0.03;

      for (let k = 0; k < 2; k++) {
        const sd = k ? -1 : 1, sw = s * sd;
        legs[k].leg.rotation.x = sw * 0.6 * mv * (1 - air) + sq * 0.6 + air * (k ? 0.5 : -0.2) - bump * 0.2;
        legs[k].knee.rotation.x = -Math.max(0, -sw) * 0.8 * mv * (1 - air) - sq * 1.2 - air * (k ? 0.9 : 0.3);
        legs[k].leg.rotation.z = (k ? 1 : -1) * (land * 0.2 + surf * 0.25 + 0.02);
      }

      const bx = body.rotation.x;
      const aim = HALF_PI + i.pitch - bx - 0.05;
      AR.arm.rotation.x = aim * (1 - cast) * (1 - bump) + cast * 2.9 + bump * 3.0 - rel * 1.3 - fire * 0.3;
      AR.arm.rotation.z = 0.04 + cast * 0.3;
      AR.elbow.position.y = -0.3 + fire * 0.09 - rel * 0.07; // piston punch
      AL.arm.rotation.x = (-s * 0.45 * mv + 0.08) * (1 - cast) * (1 - bump) + cast * 2.9 + bump * 3.0 - rel * 1.3 + place * 1.3 + air * 0.5;
      AL.arm.rotation.z = -(0.06 + air * 0.5 + surf * 1.0 + cast * 0.3 + place * 0.3);
      AL.elbow.position.y = -0.3 - place * 0.08 - rel * 0.07;

      // 'place': the hip bumper swings round the left side to the front
      hipB.rotation.y = -place * 2.5; hipB.position.y = 0.1 + place * 0.12;
      hipB.rotation.z = s * 0.05 * mv;

      // coin stack rattles in the back window; it leaps during the cast
      for (let k = 0; k < coins.length; k++) {
        const j = Math.abs(Math.sin(t * (9 + k * 2.3) + k * 1.7)) * (0.006 + mv * 0.02) * (k + 1) * 0.5 + fire * 0.03 * (k + 1) * 0.5 + cast * 0.02 * (k + 1) + land * 0.03;
        coins[k].position.y = 0.37 + k * 0.04 + Math.min(j, 0.26 - k * 0.04);
      }
      blink -= i.dt; if (blink < -0.12) blink = 1.5 + Math.random() * 3;
      // heavy lids: drop to blink, lift wide for the cast, scrunch on a hit
      brows.position.y = EY + 0.075 - (blink < 0 ? 0.06 : 0) + cast * 0.03 - hit * 0.03 - fire * 0.01;
    };
  }

  // ------------------------------------------------------------------ public
  update(i: CharInput): void {
    const dt = Math.min(0.1, i.dt), fluid = this.op === 'riptide';
    for (const k in this.trig) { const kk = k as CharTrigger; if (this.trig[kk] >= 0) { this.trig[kk] += dt; if (this.trig[kk] > TRIG_DUR[kk]) this.trig[kk] = -1; } }
    const r = fluid ? 7 : 22;
    const mvT = Math.min(1, i.speed / 5.5);
    this.mv = damp(this.mv, mvT, r, dt);
    this.castW = damp(this.castW, i.casting ? 1 : 0, fluid ? 9 : 26, dt);
    this.surfW = damp(this.surfW, i.riding || i.surfing ? 1 : 0, fluid ? 8 : 20, dt);
    this.airW = damp(this.airW, i.grounded ? 0 : 1, fluid ? 10 : 22, dt);
    this.recW = damp(this.recW, i.recording ? 1 : 0, 8, dt);
    this.deadW = damp(this.deadW, i.alive ? 0 : 1, 9, dt);
    const lean = (fluid ? 0.14 + 0.3 * mvT + (i.recording ? 0.16 : 0) : 0.22 * mvT);
    this.leanF = damp(this.leanF, lean * (mvT > 0.05 ? Math.cos(i.moveDir) : 1) * (fluid ? 1 : mvT), r, dt);
    this.leanS = damp(this.leanS, lean * 0.7 * Math.sin(i.moveDir) * mvT, r, dt);
    this.pose({ ...i, dt });
    // knocked out: topple backwards
    this.rig.rotation.x = this.deadW * 1.45;
    this.rig.position.y = this.deadW * 0.25;
  }

  trigger(kind: CharTrigger, power = 1): void {
    this.trig[kind] = 0; this.pow[kind] = power;
    if (kind === 'hit') this.hitSign = Math.random() < 0.5 ? -1 : 1;
  }

  setOutline(color: number, thickness: number): void {
    (this.oMat.uniforms.uColor.value as THREE.Color).setHex(color);
    this.oMat.uniforms.uThick.value = thickness;
  }

  setGhost(alpha: number): void {
    const solid = alpha >= 0.99;
    for (const { m, base } of this.mats) {
      const tr = !solid || base < 1;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = base * alpha;
    }
    const show = alpha > 0.55;
    for (const o of this.outlines) o.visible = show;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const { m } of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    this.oMat.dispose();
  }
}
