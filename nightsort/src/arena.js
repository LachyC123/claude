import * as THREE from 'three';
import { HALF_L, HALF_W, LOW_SLOT, HIGH_SLOT, BAY_R, BELTS, TEAM_COLORS } from './consts.js';

const steel = (c = 0x6f7880, rough = 0.45, metal = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, flatShading: true });
const flat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const glow = (c) => new THREE.MeshBasicMaterial({ color: c });

function box(w, h, d, mat, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m;
}

function canvasTex(w, h, draw, nearest = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  t.anisotropy = 4; return t;
}

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.t = 0;
    this._lights();
    this._floor();
    this._walls();
    this._belts();
    this._hall();
    this._crowd();
    this._chute();
    this.goalPulse = [0, 0];
    this.cheer = 0;
  }

  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xc8d8e8, 0x3a2e22, 0.95));
    const d = new THREE.DirectionalLight(0xfff1d8, 1.9); d.position.set(-8, 30, 18); s.add(d);
    const d2 = new THREE.DirectionalLight(0x8fb8ff, 0.5); d2.position.set(10, 12, -20); s.add(d2);
  }

  _floor() {
    const PX = 20; const W = HALF_L * 2 * PX, H = HALF_W * 2 * PX;
    const tex = canvasTex(W / 2, H / 2, (g, w, h) => {
      const s = 0.5 * PX; // px per metre after halving
      g.fillStyle = '#3b3f42'; g.fillRect(0, 0, w, h);
      // concrete slabs + grime
      for (let i = 0; i < 2600; i++) { const v = 60 + Math.random() * 30 | 0; g.fillStyle = `rgba(${v},${v + 2},${v + 4},.35)`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2); }
      g.strokeStyle = 'rgba(20,22,24,.5)'; g.lineWidth = 1;
      for (let x = 0; x < w; x += 4 * s) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y < h; y += 4 * s) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      const X = (m) => (m + HALF_L) * s, Z = (m) => (m + HALF_W) * s;
      g.strokeStyle = '#e8e2cf'; g.lineWidth = 2;
      g.strokeRect(X(-HALF_L + 0.4), Z(-HALF_W + 0.4), (HALF_L * 2 - 0.8) * s, (HALF_W * 2 - 0.8) * s);
      g.beginPath(); g.moveTo(X(0), Z(-HALF_W)); g.lineTo(X(0), Z(HALF_W)); g.stroke();
      g.beginPath(); g.arc(X(0), Z(0), 3.2 * s, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#e8e2cf'; g.beginPath(); g.arc(X(0), Z(0), 0.35 * s, 0, Math.PI * 2); g.fill();
      // sorting bays: yellow hatched semicircles
      for (const side of [-1, 1]) {
        const cx = X(side * HALF_L);
        g.save(); g.beginPath(); g.arc(cx, Z(0), BAY_R * s, 0, Math.PI * 2); g.clip();
        g.strokeStyle = 'rgba(242,210,48,.45)'; g.lineWidth = 3;
        for (let k = -60; k < 60; k++) { g.beginPath(); g.moveTo(cx + k * 6, Z(-5)); g.lineTo(cx + k * 6 + 40, Z(5)); g.stroke(); }
        g.restore();
        g.strokeStyle = '#f2d230'; g.lineWidth = 2; g.beginPath(); g.arc(cx, Z(0), BAY_R * s, 0, Math.PI * 2); g.stroke();
        // team colour stripe along the goal line
        g.fillStyle = side < 0 ? '#e2a43a' : '#39a6d6'; g.fillRect(side < 0 ? 0 : w - 4, Z(-LOW_SLOT.halfW), 4, LOW_SLOT.halfW * 2 * s);
      }
      // stencilled floor text
      g.save(); g.fillStyle = 'rgba(232,226,207,.28)'; g.font = `bold ${2.2 * s}px Impact, sans-serif`; g.textAlign = 'center';
      g.fillText('SORT 4', X(-10), Z(1)); g.fillText('SORT 5', X(10), Z(1));
      g.font = `bold ${0.9 * s}px monospace`; g.fillText('NO LOITERING IN BAY', X(-HALF_L + 6.4), Z(HALF_W - 1.4)); g.fillText('NO LOITERING IN BAY', X(HALF_L - 6.4), Z(HALF_W - 1.4));
      g.restore();
    });
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2, HALF_W * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.05 }));
    pitch.rotation.x = -Math.PI / 2; this.root.add(pitch);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(160, 90), flat(0x24282b)); outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; this.root.add(outer);
  }

  _walls() {
    const R = this.root;
    const panel = steel(0x77828b, 0.5, 0.8);
    const dark = steel(0x3b4248, 0.6, 0.7);
    const brass = steel(0xc0913c, 0.3, 1.0);
    const T = 0.6;
    this.slotLamps = [];
    for (const side of [-1, 1]) {
      const x = side * (HALF_L + T / 2), H = 7;
      const team = side < 0 ? 0 : 1; // the team that defends this end
      const g = new THREE.Group(); R.add(g);
      const lw = HALF_W - LOW_SLOT.halfW;
      box(T, H, lw, panel, x, H / 2, -(LOW_SLOT.halfW + lw / 2), g);
      box(T, H, lw, panel, x, H / 2, LOW_SLOT.halfW + lw / 2, g);
      box(T, HIGH_SLOT.bot - LOW_SLOT.top, LOW_SLOT.halfW * 2, panel, x, (HIGH_SLOT.bot + LOW_SLOT.top) / 2, 0, g);
      const sw = LOW_SLOT.halfW - HIGH_SLOT.halfW;
      box(T, HIGH_SLOT.top - HIGH_SLOT.bot, sw, panel, x, (HIGH_SLOT.top + HIGH_SLOT.bot) / 2, -(HIGH_SLOT.halfW + sw / 2), g);
      box(T, HIGH_SLOT.top - HIGH_SLOT.bot, sw, panel, x, (HIGH_SLOT.top + HIGH_SLOT.bot) / 2, HIGH_SLOT.halfW + sw / 2, g);
      box(T, H - HIGH_SLOT.top, LOW_SLOT.halfW * 2, panel, x, (H + HIGH_SLOT.top) / 2, 0, g);
      // vertical ribs
      for (let z = -12; z <= 12; z += 3) if (Math.abs(z) > LOW_SLOT.halfW + 0.5) box(0.25, H, 0.3, dark, x - side * 0.35, H / 2, z, g);
      // brass frames
      const fx = x - side * 0.32;
      box(0.12, 0.16, LOW_SLOT.halfW * 2 + 0.3, brass, fx, LOW_SLOT.top + 0.08, 0, g);
      box(0.12, LOW_SLOT.top, 0.16, brass, fx, LOW_SLOT.top / 2, -LOW_SLOT.halfW - 0.08, g);
      box(0.12, LOW_SLOT.top, 0.16, brass, fx, LOW_SLOT.top / 2, LOW_SLOT.halfW + 0.08, g);
      const hh = HIGH_SLOT.top - HIGH_SLOT.bot;
      box(0.12, 0.16, HIGH_SLOT.halfW * 2 + 0.32, brass, fx, HIGH_SLOT.top + 0.08, 0, g);
      box(0.12, 0.16, HIGH_SLOT.halfW * 2 + 0.32, brass, fx, HIGH_SLOT.bot - 0.08, 0, g);
      box(0.12, hh, 0.16, brass, fx, HIGH_SLOT.bot + hh / 2, -HIGH_SLOT.halfW - 0.08, g);
      box(0.12, hh, 0.16, brass, fx, HIGH_SLOT.bot + hh / 2, HIGH_SLOT.halfW + 0.08, g);
      // chutes behind (dark mouths)
      const chuteMat = new THREE.MeshBasicMaterial({ color: 0x050607 });
      box(2.5, LOW_SLOT.top, LOW_SLOT.halfW * 2, chuteMat, x + side * 1.5, LOW_SLOT.top / 2, 0, g);
      box(2.5, hh, HIGH_SLOT.halfW * 2, chuteMat, x + side * 1.5, HIGH_SLOT.bot + hh / 2, 0, g);
      // lamps that light on a delivery
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x332211 });
      const lamps = [];
      for (let i = -3; i <= 3; i++) lamps.push(box(0.15, 0.3, 0.5, lampMat, fx - side * 0.05, 5.4, i * 0.75, g));
      this.slotLamps[team] = { mat: lampMat, base: new THREE.Color(0x332211), on: new THREE.Color(TEAM_COLORS[1 - team]) };
      // signs
      const sign = (txt, sub, y, w) => {
        const t = canvasTex(256, 64, (c, W, Hh) => {
          c.fillStyle = '#15191c'; c.fillRect(0, 0, W, Hh); c.fillStyle = '#f2d230'; c.fillRect(0, 0, W, 6); c.fillRect(0, Hh - 6, W, 6);
          c.fillStyle = '#e9edf0'; c.font = 'bold 34px Impact, sans-serif'; c.textAlign = 'center'; c.fillText(txt, W / 2, 42);
          c.font = 'bold 13px monospace'; c.fillStyle = '#f2d230'; c.fillText(sub, W / 2, 56);
        });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: t }));
        m.position.set(fx - side * 0.08, y, 0); m.rotation.y = -side * Math.PI / 2; g.add(m);
      };
      sign('FIRST CLASS', '2 POINTS', 4.85, 2.6);
      sign('FLOOR', '1 POINT', 2.25, 2.2);
      // beacon
      const bea = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.5, 6), new THREE.MeshBasicMaterial({ color: 0x552200 }));
      bea.position.set(x, 7.3, 0); g.add(bea);
      this.slotLamps[team].beacon = bea;
    }
    // side boards: low on camera side, taller at the back
    const board = steel(0x5d666e, 0.5, 0.8);
    const H1 = 0.9, H2 = 2.2;
    box(HALF_L * 2 + 1.2, H1, 0.4, board, 0, H1 / 2, HALF_W + 0.2, R);
    box(HALF_L * 2 + 1.2, 0.12, 0.5, steel(0xf2d230, 0.6, 0.2), 0, H1 + 0.06, HALF_W + 0.2, R);
    box(HALF_L * 2 + 1.2, H2, 0.4, board, 0, H2 / 2, -HALF_W - 0.2, R);
    // ad / safety panels on back board
    const msgs = ['MIND THE BELTS', 'LIFT WITH YOUR LEGS', 'LAST VAN 22:40', 'SORT 4 / SORT 5', 'KEEP BAYS CLEAR', 'PARCELS ARE NOT FOOTBALLS'];
    for (let i = 0; i < 6; i++) {
      const t = canvasTex(256, 48, (c, W, Hh) => {
        c.fillStyle = i % 2 ? '#1e2a33' : '#2a2214'; c.fillRect(0, 0, W, Hh);
        c.fillStyle = i % 2 ? '#9fe3ff' : '#ffd27a'; c.font = 'bold 22px Impact, sans-serif'; c.textAlign = 'center'; c.fillText(msgs[i], W / 2, 32);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 1.25), new THREE.MeshBasicMaterial({ map: t }));
      m.position.set(-18.5 + i * 7.4, 1.3, -HALF_W + 0.01); this.root.add(m);
    }
  }

  _belts() {
    this.belts = [];
    const tex0 = canvasTex(64, 64, (g, w, h) => {
      g.fillStyle = '#1b1d1f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#26292c'; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
      g.strokeStyle = '#5b6168'; g.lineWidth = 5; g.beginPath(); g.moveTo(14, 8); g.lineTo(40, 32); g.lineTo(14, 56); g.stroke();
    });
    tex0.wrapS = tex0.wrapT = THREE.RepeatWrapping;
    const hazard = canvasTex(64, 8, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#111' : '#f2d230'; g.beginPath(); g.moveTo(i * 8, h); g.lineTo(i * 8 + 8, 0); g.lineTo(i * 8 + 16, 0); g.lineTo(i * 8 + 8, h); g.fill(); } });
    hazard.wrapS = THREE.RepeatWrapping;
    for (const b of BELTS) {
      const len = b.x1 - b.x0, w = b.halfW * 2;
      const tex = tex0.clone(); tex.needsUpdate = true; tex.repeat.set(len / 1.6, w / 1.6 * 0.5);
      const g = new THREE.Group(); g.position.set((b.x0 + b.x1) / 2, 0, b.z); this.root.add(g);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(len, w), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.2 }));
      top.rotation.x = -Math.PI / 2; top.position.y = 0.06; g.add(top);
      const ht = hazard.clone(); ht.needsUpdate = true; ht.repeat.set(len / 1.2, 1);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.22), new THREE.MeshLambertMaterial({ map: ht }));
        rail.position.set(0, 0.05, s * (b.halfW + 0.11)); g.add(rail);
      }
      for (const s of [-1, 1]) {
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, w + 0.4, 8), steel(0x9aa3ab, 0.3, 1));
        roller.rotation.x = Math.PI / 2; roller.position.set(s * (len / 2 + 0.15), 0.08, 0); g.add(roller);
      }
      this.belts.push({ def: b, tex, top });
    }
  }

  setBeltDir(dirs) {
    for (let i = 0; i < this.belts.length; i++) this.belts[i].top.rotation.z = dirs[i] > 0 ? 0 : Math.PI;
  }

  _hall() {
    const R = this.root;
    const wall = steel(0x343c43, 0.7, 0.6);
    box(150, 30, 1, wall, 0, 15, -36, R);
    box(1, 30, 80, wall, -62, 15, 0, R); box(1, 30, 80, wall, 62, 15, 0, R);
    // columns
    const col = steel(0x8a6a2a, 0.5, 0.9);
    for (let x = -48; x <= 48; x += 16) { box(1.2, 22, 1.2, col, x, 11, -26, R); }
    // roof trusses + lights
    const truss = steel(0x4c555c, 0.5, 0.9);
    this.lightMats = [];
    for (let x = -36; x <= 36; x += 12) {
      box(0.4, 0.8, 40, truss, x, 19, -22, R);
      const lm = new THREE.MeshBasicMaterial({ color: 0xfff4d6 });
      for (const z of [-8, -2]) {
        box(0.6, 0.15, 3.2, lm, x, 18.2, z - 8, R);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 14, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1c8, transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        cone.position.set(x, 9.5, z - 4); cone.scale.set(1.2, 1.3, 1.2); R.add(cone);
      }
    }
    // mezzanine catwalk behind the far board
    const deck = steel(0x5a636a, 0.6, 0.7);
    box(70, 0.3, 4, deck, 0, 4.2, -18.5, R);
    for (let x = -34; x <= 34; x += 4) box(0.3, 4.2, 0.3, steel(0xf2d230, 0.6, 0.2), x, 2.1, -16.8, R);
    box(70, 0.12, 0.12, steel(0xf2d230, 0.6, 0.2), 0, 5.3, -16.6, R);
    box(70, 0.12, 0.12, steel(0xf2d230, 0.6, 0.2), 0, 4.75, -16.6, R);
    // parcel shelving
    const parcel = [flat(0xa77b4f), flat(0x8c6440), flat(0xc19a6b), flat(0x6e5236)];
    const rack = steel(0x2d6aa8, 0.5, 0.6);
    for (const x of [-44, -32, 32, 44]) {
      for (let lv = 0; lv < 4; lv++) {
        box(10, 0.15, 3, rack, x, 7 + lv * 2.4, -30, R);
        for (let i = 0; i < 7; i++) if (Math.random() < 0.8) { const s = 0.7 + Math.random() * 0.8; box(s * 1.2, s, s, parcel[i % 4], x - 4.2 + i * 1.4, 7.1 + lv * 2.4 + s / 2, -30 + Math.random() * 0.6, R); }
      }
      for (const dx of [-5, 5]) box(0.2, 10, 0.2, rack, x + dx, 11, -30, R);
    }
    // stacks of parcels on the floor beside the pitch
    for (let i = 0; i < 40; i++) {
      const s = 0.6 + Math.random() * 0.9; const side = i % 2 ? 1 : -1;
      box(s * 1.3, s, s, parcel[i % 4], side * (26 + Math.random() * 9), s / 2 + (Math.random() < 0.3 ? s : 0), -14 + Math.random() * 26, R);
    }
    // giant wall fans
    this.fans = [];
    const fanHousing = steel(0x5b646b, 0.4, 0.9);
    for (const x of [-24, 0, 24]) {
      const g = new THREE.Group(); g.position.set(x, 17, -35.3); R.add(g);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.45, 6, 16), fanHousing); g.add(ring);
      const back = new THREE.Mesh(new THREE.CircleGeometry(4.0, 16), new THREE.MeshBasicMaterial({ color: 0x0b0d0f })); back.position.z = -0.2; g.add(back);
      const rot = new THREE.Group(); g.add(rot);
      for (let i = 0; i < 5; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.6, 0.1), fanHousing); blade.position.y = 1.9; blade.rotation.y = 0.35;
        const arm = new THREE.Group(); arm.rotation.z = (i / 5) * Math.PI * 2; arm.add(blade); rot.add(arm);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.5, 8), steel(0xc0913c, 0.3, 1)); hub.rotation.x = Math.PI / 2; rot.add(hub);
      for (let k = -3; k <= 3; k++) box(8.2, 0.08, 0.08, fanHousing, 0, k * 1.1, 0.35, g);
      this.fans.push(rot);
    }
    // overhead pneumatic tube runs
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false });
    for (const z of [-24]) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-40, 9, z), new THREE.Vector3(-20, 10.5, z * 0.8), new THREE.Vector3(0, 11, z), new THREE.Vector3(20, 10.5, z * 0.8), new THREE.Vector3(40, 9, z)]);
      R.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.35, 6), tubeMat));
    }
    // big hanging sign
    const st = canvasTex(512, 96, (c, W, Hh) => {
      c.fillStyle = '#101417'; c.fillRect(0, 0, W, Hh);
      c.fillStyle = '#e9edf0'; c.font = 'bold 70px Impact, sans-serif'; c.textAlign = 'center'; c.fillText('NIGHT SORT', W / 2, 74);
      c.fillStyle = '#e2a43a'; c.fillRect(0, 0, W / 2, 8); c.fillStyle = '#39a6d6'; c.fillRect(W / 2, 0, W / 2, 8);
    });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshBasicMaterial({ map: st }));
    sg.position.set(0, 12.5, -22); R.add(sg);
  }

  _crowd() {
    // workers from other shifts, standing on the catwalk
    const n = 70;
    const geo = new THREE.BoxGeometry(0.55, 1.1, 0.35); geo.translate(0, 0.55, 0);
    const head = new THREE.IcosahedronGeometry(0.2, 0); head.translate(0, 1.32, 0);
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.crowdBody = new THREE.InstancedMesh(geo, mat, n);
    this.crowdHead = new THREE.InstancedMesh(head, flat(0xc89a74), n);
    const cols = [0xf28c28, 0xd9e021, 0x9aa3ab, 0x4a5560, 0xe2a43a, 0x39a6d6, 0x3a3f44];
    this.crowd = [];
    for (let i = 0; i < n; i++) {
      const p = { x: -33 + Math.random() * 66, y: 4.35, z: -19.6 + Math.random() * 2, ph: Math.random() * 6, sp: 0.8 + Math.random() * 0.6 };
      if (i > 58) { p.x = (i % 2 ? 1 : -1) * (25.5 + Math.random() * 3); p.y = 0; p.z = -12 + Math.random() * 10; }
      this.crowd.push(p);
      this.crowdBody.setColorAt(i, new THREE.Color(cols[(Math.random() * cols.length) | 0]));
    }
    this.crowdBody.instanceColor.needsUpdate = true;
    this.root.add(this.crowdBody, this.crowdHead);
    this._m4 = new THREE.Matrix4();
  }

  _chute() {
    const g = new THREE.Group(); g.position.set(0, 0, 0); this.root.add(g);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.55, 1.4, 8, 1, true), steel(0x9aa3ab, 0.35, 1));
    funnel.position.y = 12.6; g.add(funnel);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 6, 8), steel(0x6f7880, 0.4, 0.9)); pipe.position.y = 16.2; g.add(pipe);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.1, 4, 12), new THREE.MeshBasicMaterial({ color: 0xf2d230 })); ring.rotation.x = Math.PI / 2; ring.position.y = 13.3; g.add(ring);
    this.chuteRing = ring;
  }

  goal(team) { this.goalPulse[team] = 3.0; this.cheer = 3; }
  ooh(k = 1) { this.cheer = Math.max(this.cheer, k); }

  update(dt, beltDirs, beltOn) {
    this.t += dt;
    for (let i = 0; i < this.belts.length; i++) {
      const b = this.belts[i];
      if (beltOn) b.tex.offset.x -= dt * 4.2 / 1.6;
      b.top.rotation.z = beltDirs[i] > 0 ? 0 : Math.PI;
    }
    for (const f of this.fans) f.rotation.z += dt * 2.2;
    for (let team = 0; team < 2; team++) {
      const L = this.slotLamps[team]; const p = this.goalPulse[team];
      if (p > 0) { this.goalPulse[team] = Math.max(0, p - dt); const on = Math.sin(this.t * 22) > 0; L.mat.color.copy(on ? L.on : L.base); L.beacon.material.color.setHex(on ? 0xff7a00 : 0x552200); L.beacon.rotation.y += dt * 12; }
      else { L.mat.color.copy(L.base); L.beacon.material.color.setHex(0x552200); }
    }
    this.cheer = Math.max(0, this.cheer - dt);
    const ex = Math.min(1, this.cheer);
    for (let i = 0; i < this.crowd.length; i++) {
      const p = this.crowd[i];
      const bob = Math.abs(Math.sin(this.t * (2 + ex * 7) * p.sp + p.ph)) * (0.05 + ex * 0.55);
      this._m4.makeTranslation(p.x, p.y + bob, p.z); this.crowdBody.setMatrixAt(i, this._m4); this.crowdHead.setMatrixAt(i, this._m4);
    }
    this.crowdBody.instanceMatrix.needsUpdate = true; this.crowdHead.instanceMatrix.needsUpdate = true;
    this.chuteRing.material.color.setHex(Math.sin(this.t * 6) > 0 ? 0xf2d230 : 0x6a5a10);
  }
}
