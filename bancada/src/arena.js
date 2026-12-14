import * as THREE from 'three';
import { HALF_L, HALF_W, GOAL, CREASE_R, TEAM_COLORS } from './consts.js';

// The municipal pavilion after the futsal kids go home: a multi-sport floor with
// everyone's lines painted over each other, padded boards, metal bleachers, a tin roof.
const steel = (c = 0x6f7880, rough = 0.45, metal = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, flatShading: true });
const flat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });

function box(w, h, d, mat, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m;
}

function canvasTex(w, h, draw, nearest = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  t.anisotropy = 4; return t;
}

const netTex = () => {
  const t = canvasTex(32, 32, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(240,240,236,1)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 1); g.lineTo(w, 1); g.moveTo(1, 0); g.lineTo(1, h); g.stroke();
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.t = 0;
    this.goalPulse = [0, 0];
    this.cheer = 0;
    this.nets = {};
    this._lights();
    this._floor();
    this._boards();
    this._goals();
    this._hall();
    this._crowd();
  }

  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xdde6ee, 0x2c3a33, 0.95));
    const d = new THREE.DirectionalLight(0xfff4e2, 1.8); d.position.set(-6, 30, 16); s.add(d);
    const d2 = new THREE.DirectionalLight(0x9fc0ff, 0.45); d2.position.set(10, 12, -20); s.add(d2);
  }

  _floor() {
    const PX = 20; const W = HALF_L * 2 * PX, H = HALF_W * 2 * PX;
    const tex = canvasTex(W / 2, H / 2, (g, w, h) => {
      const s = 0.5 * PX; // px per metre after halving
      const X = (m) => (m + HALF_L) * s, Z = (m) => (m + HALF_W) * s;
      g.fillStyle = '#2d6a5a'; g.fillRect(0, 0, w, h);
      // scuffs and sole marks
      for (let i = 0; i < 2200; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(20,40,34,.25)' : 'rgba(80,120,108,.18)'; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1); }
      for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(12,16,14,.22)'; const x = Math.random() * w, y = Math.random() * h; g.fillRect(x, y, 2 + Math.random() * 6, 1); }
      // other sports' lines, painted over years: basketball (yellow), volleyball (blue)
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(232,196,64,.32)';
      g.strokeRect(X(-14), Z(-7.5), 28 * s, 15 * s);
      for (const sd of [-1, 1]) { g.beginPath(); g.arc(X(sd * 14), Z(0), 6.75 * s, sd < 0 ? -Math.PI / 2 : Math.PI / 2, sd < 0 ? Math.PI / 2 : Math.PI * 1.5); g.stroke(); g.strokeRect(sd < 0 ? X(-14) : X(14 - 5.8), Z(-2.45), 5.8 * s, 4.9 * s); }
      g.strokeStyle = 'rgba(80,150,230,.3)';
      g.strokeRect(X(-9), Z(-4.5), 18 * s, 9 * s); g.beginPath(); g.moveTo(X(-3), Z(-4.5)); g.lineTo(X(-3), Z(4.5)); g.moveTo(X(3), Z(-4.5)); g.lineTo(X(3), Z(4.5)); g.stroke();
      // ours, on top, in white
      g.strokeStyle = '#eef0ea'; g.lineWidth = 3;
      g.strokeRect(X(-HALF_L + 0.3), Z(-HALF_W + 0.3), (HALF_L * 2 - 0.6) * s, (HALF_W * 2 - 0.6) * s);
      g.beginPath(); g.moveTo(X(0), Z(-HALF_W)); g.lineTo(X(0), Z(HALF_W)); g.stroke();
      g.beginPath(); g.arc(X(0), Z(0), 3.2 * s, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#eef0ea'; g.beginPath(); g.arc(X(0), Z(0), 0.3 * s, 0, Math.PI * 2); g.fill();
      for (const side of [-1, 1]) {
        const cx = X(side * HALF_L);
        // keeper's area: solid, darker, the one zone only the keeper stands in
        g.fillStyle = side < 0 ? 'rgba(160,110,30,.55)' : 'rgba(30,100,150,.55)';
        g.beginPath(); g.arc(cx, Z(0), CREASE_R * s, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#eef0ea'; g.lineWidth = 3; g.beginPath(); g.arc(cx, Z(0), CREASE_R * s, 0, Math.PI * 2); g.stroke();
        // dashed free-throw arc
        g.setLineDash([6, 6]); g.lineWidth = 2; g.beginPath(); g.arc(cx, Z(0), (CREASE_R + 2.6) * s, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        // goal line between the posts
        g.lineWidth = 4; g.beginPath(); g.moveTo(cx - side * 2, Z(-GOAL.halfW)); g.lineTo(cx - side * 2, Z(GOAL.halfW)); g.stroke();
      }
      // club crest in the centre circle
      g.save(); g.globalAlpha = 0.12; g.fillStyle = '#eef0ea'; g.font = `bold ${1.6 * s}px Impact, sans-serif`; g.textAlign = 'center';
      g.fillText('PAVILHÃO MUNICIPAL', X(0), Z(-5.2)); g.restore();
    });
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2, HALF_W * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.12 }));
    pitch.rotation.x = -Math.PI / 2; this.root.add(pitch);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(160, 90), new THREE.MeshStandardMaterial({ color: 0x8a4a2c, roughness: 0.5, metalness: 0.1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; this.root.add(outer);
  }

  _boards() {
    const R = this.root;
    const pad = new THREE.MeshStandardMaterial({ color: 0x1f4f8a, roughness: 0.75, metalness: 0.05, flatShading: true });
    const trim = steel(0xd9dde0, 0.4, 0.6);
    // near side: a low board you can see over
    box(HALF_L * 2 + 1.2, 0.9, 0.4, pad, 0, 0.45, HALF_W + 0.2, R);
    box(HALF_L * 2 + 1.2, 0.08, 0.46, trim, 0, 0.92, HALF_W + 0.2, R);
    // far side: tall padded boards with ad panels, protective netting above
    const H2 = 2.2;
    box(HALF_L * 2 + 1.2, H2, 0.4, pad, 0, H2 / 2, -HALF_W - 0.2, R);
    box(HALF_L * 2 + 1.2, 0.1, 0.46, trim, 0, H2 + 0.05, -HALF_W - 0.2, R);
    const ads = [
      ['CAFÉ CENTRAL', 'BIFANAS · IMPERIAIS', '#f2d230', '#2a1e12'],
      ['TALHO SILVA', 'DESDE 1974', '#ffffff', '#8a1d1d'],
      ['AUTO-ESCOLA RIBEIRO', 'CARTA EM 30 DIAS', '#ffffff', '#1c4f8f'],
      ['FARMÁCIA NOVA', 'ABERTA ATÉ ÀS 22H', '#ffffff', '#1f7a3a'],
      ['PADARIA ROSA', 'PÃO QUENTE ÀS 6H', '#3a1b10', '#f0c9a0'],
      ['JUNTA DE FREGUESIA', 'DESPORTO PARA TODOS', '#ffffff', '#30343a'],
    ];
    ads.forEach(([a, b, fg, bg], i) => {
      const t = canvasTex(256, 64, (c, W, Hh) => {
        c.fillStyle = bg; c.fillRect(0, 0, W, Hh);
        c.fillStyle = fg; c.font = 'bold 26px Impact, sans-serif'; c.textAlign = 'center'; c.fillText(a, W / 2, 32);
        c.font = 'bold 13px monospace'; c.globalAlpha = 0.8; c.fillText(b, W / 2, 52);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.6), new THREE.MeshBasicMaterial({ map: t }));
      m.position.set(-18.5 + i * 7.4, 1.15, -HALF_W + 0.01); R.add(m);
    });
    // netting screens above the far boards and the ends
    const nt = netTex(); const screen = new THREE.MeshBasicMaterial({ map: nt, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0x9aa4aa, opacity: 0.6 });
    const sf = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2 + 1.2, 5), screen.clone()); sf.material.map = nt.clone(); sf.material.map.needsUpdate = true; sf.material.map.repeat.set(HALF_L * 2 / 0.5, 10);
    sf.position.set(0, H2 + 2.5, -HALF_W - 0.25); R.add(sf);
    // end boards: padded, with the goal mouth cut out
    const T = 0.5, H = 3.4;
    for (const s of [-1, 1]) {
      const x = s * (HALF_L + T / 2);
      const lw = HALF_W - GOAL.halfW - GOAL.postR;
      box(T, H, lw, pad, x, H / 2, -(GOAL.halfW + GOAL.postR + lw / 2), R);
      box(T, H, lw, pad, x, H / 2, GOAL.halfW + GOAL.postR + lw / 2, R);
      box(T, H - GOAL.h - GOAL.postR, GOAL.halfW * 2 + GOAL.postR * 2, pad, x, (H + GOAL.h + GOAL.postR) / 2, 0, R);
      box(T + 0.06, 0.08, HALF_W * 2 + 0.8, trim, x, H + 0.04, 0, R);
      const es = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 + 0.8, 6), screen.clone());
      es.material.map = nt.clone(); es.material.map.needsUpdate = true; es.material.map.repeat.set(HALF_W * 2 / 0.5, 12);
      es.position.set(x, H + 3, 0); es.rotation.y = Math.PI / 2; R.add(es);
      // team stripe along the top of each end board
      box(T + 0.08, 0.22, HALF_W * 2, new THREE.MeshBasicMaterial({ color: TEAM_COLORS[s < 0 ? 0 : 1] }), x, H - 0.3, 0, R);
    }
    // corner posts
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, 8.6, 0.3, steel(0x9aa3ab, 0.35, 0.9), sx * (HALF_L + 0.5), 4.3, sz * (HALF_W + 0.4), R);
  }

  _goals() {
    const R = this.root;
    // handball-style posts: red and white bands
    const stripe = canvasTex(4, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f2f2ee' : '#d42a20'; g.fillRect(0, i * 4, w, 4); } });
    stripe.wrapT = THREE.RepeatWrapping;
    const postMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.35, metalness: 0.3 });
    const barTex = stripe.clone(); barTex.needsUpdate = true; barTex.repeat.set(1, (GOAL.halfW * 2) / GOAL.h);
    const barMat = new THREE.MeshStandardMaterial({ map: barTex, roughness: 0.35, metalness: 0.3 });
    const r = GOAL.postR;
    this.goalLamps = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); R.add(g);
      const x = s * HALF_L;
      for (const z of [-GOAL.halfW, GOAL.halfW]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL.h + r, 8), postMat); p.position.set(x, (GOAL.h + r) / 2, z); g.add(p);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL.halfW * 2 + r * 2, 8), barMat); bar.rotation.x = Math.PI / 2; bar.position.set(x, GOAL.h, 0); g.add(bar);
      // back frame
      const bf = steel(0xdedede, 0.5, 0.5); const bx = s * (HALF_L + GOAL.depth);
      box(0.06, 0.06, GOAL.halfW * 2, bf, bx, 0.03, 0, g);
      box(0.06, 0.06, GOAL.halfW * 2, bf, bx, GOAL.h - 0.4, 0, g);
      for (const z of [-GOAL.halfW, GOAL.halfW]) { box(0.06, GOAL.h - 0.4, 0.06, bf, bx, (GOAL.h - 0.4) / 2, z, g); box(GOAL.depth, 0.06, 0.06, bf, s * (HALF_L + GOAL.depth / 2), 0.03, z, g); }
      // dark floor inside the goal and a backing panel so the mouth reads
      const gf = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.halfW * 2), flat(0x1d2a26)); gf.rotation.x = -Math.PI / 2; gf.position.set(s * (HALF_L + GOAL.depth / 2), 0.01, 0); g.add(gf);
      box(0.1, GOAL.h + 0.6, GOAL.halfW * 2 + 0.6, flat(0x56656f), s * (HALF_L + GOAL.depth + 0.4), (GOAL.h + 0.6) / 2, 0, g);
      // nets: back panel bulges when the ball hits it
      const nt = netTex();
      const nm = new THREE.MeshBasicMaterial({ map: nt, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 });
      const backGeo = new THREE.PlaneGeometry(GOAL.halfW * 2, GOAL.h, 16, 8);
      nt.repeat.set(GOAL.halfW * 2 / 0.22, GOAL.h / 0.22);
      const back = new THREE.Mesh(backGeo, nm); back.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; back.position.set(s * (HALF_L + GOAL.depth), GOAL.h / 2, 0); g.add(back);
      const side = (z) => { const t2 = nt.clone(); t2.needsUpdate = true; t2.repeat.set(GOAL.depth / 0.22, GOAL.h / 0.22); const m = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.h), new THREE.MeshBasicMaterial({ map: t2, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 })); m.position.set(s * (HALF_L + GOAL.depth / 2), GOAL.h / 2, z); g.add(m); };
      side(-GOAL.halfW); side(GOAL.halfW);
      const t3 = nt.clone(); t3.needsUpdate = true; t3.repeat.set(GOAL.depth / 0.22, GOAL.halfW * 2 / 0.22);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.halfW * 2), new THREE.MeshBasicMaterial({ map: t3, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 }));
      top.rotation.x = -Math.PI / 2; top.position.set(s * (HALF_L + GOAL.depth / 2), GOAL.h - 0.02, 0); g.add(top);
      this.nets[s] = { geo: backGeo, base: Float32Array.from(backGeo.attributes.position.array), hits: [] };
      // goal lamp above each goal: flashes the scorer's colour
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x332a1a });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.45, 8), lampMat); lamp.position.set(s * (HALF_L + 0.3), 3.7, 0); g.add(lamp);
      this.goalLamps[s < 0 ? 0 : 1] = { lamp, mat: lampMat, on: new THREE.Color(TEAM_COLORS[s < 0 ? 1 : 0]) };
    }
  }

  _hall() {
    const R = this.root;
    const wall = new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.9, metalness: 0.0, flatShading: true });
    const lowWall = new THREE.MeshStandardMaterial({ color: 0x3d6f8f, roughness: 0.85, metalness: 0.0, flatShading: true });
    box(150, 30, 1, wall, 0, 15, -40, R);
    box(150, 3, 1.05, lowWall, 0, 1.5, -40, R);
    box(1, 30, 90, wall, -36, 15, 0, R); box(1, 30, 90, wall, 36, 15, 0, R);
    box(1.05, 3, 90, lowWall, -36, 1.5, 0, R); box(1.05, 3, 90, lowWall, 36, 1.5, 0, R);
    // high window band: night outside
    const glass = new THREE.MeshBasicMaterial({ color: 0x0d1a2c });
    const mull = steel(0x5b646b, 0.5, 0.8);
    box(70, 3.4, 0.2, glass, 0, 21, -39.4, R);
    for (let x = -35; x <= 35; x += 2.5) box(0.18, 3.4, 0.3, mull, x, 21, -39.3, R);
    for (const z of [-30, -15, 0, 15]) { box(0.2, 3.4, 12, glass, -35.4, 21, z, R); box(0.2, 3.4, 12, glass, 35.4, 21, z, R); }
    // roof trusses and the lamp boxes
    const truss = steel(0x7d868d, 0.45, 0.9);
    this.lampMats = [];
    for (let x = -30; x <= 30; x += 10) {
      box(0.4, 0.9, 60, truss, x, 24, -12, R);
      for (let z = -32; z <= 10; z += 2.6) box(0.12, 1.4, 0.12, truss, x, 23.3, z, R);
      const lm = new THREE.MeshBasicMaterial({ color: 0xf6f2e2 });
      for (const z of [-14, -4]) {
        box(1.6, 0.3, 1.6, steel(0x3a4046, 0.5, 0.8), x, 22.5, z, R);
        box(1.3, 0.06, 1.3, lm, x, 22.33, z, R);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 16, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff6dc, transparent: true, opacity: 0.03, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        cone.position.set(x, 14, z); R.add(cone);
      }
    }
    // bleachers behind the far boards: concrete steps, plastic seats
    const conc = new THREE.MeshStandardMaterial({ color: 0x8f918c, roughness: 0.95, metalness: 0, flatShading: true });
    const seatCols = [0xd23b2a, 0xe7c33a, 0x2f78c4, 0xd23b2a];
    this.tiers = [];
    for (let i = 0; i < 7; i++) {
      const z = -16 - i * 1.6, y = 0.6 + i * 0.95;
      box(64, y, 1.6, conc, 0, y / 2, z, R);
      const seat = flat(seatCols[i % seatCols.length]);
      for (let x = -30; x <= 30; x += 1.1) if (Math.random() < 0.9) box(0.7, 0.18, 0.5, seat, x, y + 0.09, z + 0.3, R);
      this.tiers.push({ z: z + 0.2, y });
    }
    // railing in front of the stand
    const rail = steel(0xc0c6cb, 0.35, 1);
    box(64, 0.08, 0.08, rail, 0, 3.6, -15.1, R);
    for (let x = -32; x <= 32; x += 2) box(0.07, 1.1, 0.07, rail, x, 3.05, -15.1, R);
    box(64, 2.5, 0.3, conc, 0, 1.25, -15.2, R);
    // basketball backboards folded up at each end of the hall
    for (const s of [-1, 1]) {
      const bb = new THREE.Group(); bb.position.set(s * 33.8, 11, 0); R.add(bb);
      box(0.15, 1.2, 1.8, new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4, metalness: 0.1 }), 0, 0, 0, bb);
      box(0.18, 0.5, 0.6, new THREE.MeshBasicMaterial({ color: 0xd2492a }), -s * 0.02, -0.2, 0, bb);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.03, 4, 12), new THREE.MeshBasicMaterial({ color: 0xe0582a })); rim.rotation.x = Math.PI / 2; rim.position.set(-s * 0.35, -0.55, 0); bb.add(rim);
      box(1.8, 0.12, 0.12, truss, s * 0.9, 0.5, 0, bb);
    }
    // scoreboard on the back wall
    this.sbCanvas = document.createElement('canvas'); this.sbCanvas.width = 256; this.sbCanvas.height = 96;
    this.sbTex = new THREE.CanvasTexture(this.sbCanvas); this.sbTex.colorSpace = THREE.SRGBColorSpace; this.sbTex.magFilter = THREE.NearestFilter; this.sbTex.minFilter = THREE.NearestFilter; this.sbTex.generateMipmaps = false;
    const sb = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.75), new THREE.MeshBasicMaterial({ map: this.sbTex }));
    sb.position.set(0, 16.5, -39.3); R.add(sb);
    box(10.6, 4.3, 0.4, steel(0x22272b, 0.5, 0.6), 0, 16.5, -39.6, R);
    this.setScore(0, 0, '');
    // banner
    const st = canvasTex(512, 96, (c, W, Hh) => {
      c.fillStyle = '#101417'; c.fillRect(0, 0, W, Hh);
      c.fillStyle = '#eef0ea'; c.font = 'bold 72px Impact, sans-serif'; c.textAlign = 'center'; c.fillText('BANCADA', W / 2, 76);
      c.fillStyle = '#e2a43a'; c.fillRect(0, 0, W / 2, 8); c.fillStyle = '#39a6d6'; c.fillRect(W / 2, 0, W / 2, 8);
    });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshBasicMaterial({ map: st }));
    sg.position.set(0, 12.2, -27.5); R.add(sg);
    box(0.05, 6, 0.05, truss, -6.5, 16, -27.5, R); box(0.05, 6, 0.05, truss, 6.5, 16, -27.5, R);
  }

  setScore(a, b, clock) {
    const c = this.sbCanvas.getContext('2d'), W = 256, H = 96;
    c.fillStyle = '#07090a'; c.fillRect(0, 0, W, H);
    c.font = 'bold 56px monospace'; c.textAlign = 'center';
    c.fillStyle = '#e2a43a'; c.fillText(String(a), 52, 66);
    c.fillStyle = '#39a6d6'; c.fillText(String(b), 204, 66);
    c.font = 'bold 26px monospace'; c.fillStyle = '#ff5a2a'; c.fillText(clock, 128, 58);
    c.font = 'bold 11px monospace'; c.fillStyle = '#8d97a0'; c.fillText('BIBS', 52, 86); c.fillText('SHIRTS', 204, 86);
    this.sbTex.needsUpdate = true; this._sb = `${a}|${b}|${clock}`;
  }

  _crowd() {
    // locals on the bleachers: instanced boxes with heads
    const n = 120;
    const geo = new THREE.BoxGeometry(0.55, 0.9, 0.35); geo.translate(0, 0.45, 0);
    const head = new THREE.IcosahedronGeometry(0.2, 0); head.translate(0, 1.12, 0);
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.crowdBody = new THREE.InstancedMesh(geo, mat, n);
    this.crowdHead = new THREE.InstancedMesh(head, flat(0xc89a74), n);
    const cols = [0xe2a43a, 0xe2a43a, 0x39a6d6, 0x39a6d6, 0x2a2d31, 0x8a1d1d, 0xd9dcd6, 0x4a5560, 0x6b4a2a];
    this.crowd = [];
    for (let i = 0; i < n; i++) {
      const tier = this.tiers[(Math.random() * this.tiers.length) | 0];
      const p = { x: -30 + Math.random() * 60, y: tier.y + 0.1, z: tier.z, ph: Math.random() * 6, sp: 0.8 + Math.random() * 0.6 };
      this.crowd.push(p);
      this.crowdBody.setColorAt(i, new THREE.Color(cols[(Math.random() * cols.length) | 0]));
    }
    this.crowdBody.instanceColor.needsUpdate = true;
    this.root.add(this.crowdBody, this.crowdHead);
    this._m4 = new THREE.Matrix4();
  }

  goal(team) { this.goalPulse[team] = 3.0; this.cheer = 3; }
  ooh(k = 1) { this.cheer = Math.max(this.cheer, k); }
  netHit(end, z, y, k = 1) { const n = this.nets[end]; if (n) n.hits.push({ z, y, k, t: 0 }); }

  update(dt, match) {
    this.t += dt;
    if (match) {
      const c = Math.max(0, match.clock); const clk = match.overtime ? 'OT' : `${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
      const key = `${match.teams[0].score}|${match.teams[1].score}|${clk}`;
      if (key !== this._sb) this.setScore(match.teams[0].score, match.teams[1].score, clk);
    }
    for (let team = 0; team < 2; team++) {
      const L = this.goalLamps[team]; const p = this.goalPulse[team];
      if (p > 0) { this.goalPulse[team] = Math.max(0, p - dt); const on = Math.sin(this.t * 22) > 0; L.mat.color.copy(on ? L.on : new THREE.Color(0x332a1a)); L.lamp.rotation.y += dt * 12; }
      else L.mat.color.setHex(0x332a1a);
    }
    // net bulge: displaced along the plane normal, damped spring
    for (const s of [-1, 1]) {
      const n = this.nets[s]; if (!n.hits.length && !n.dirty) continue;
      const pos = n.geo.attributes.position, base = n.base;
      for (let i = 0; i < pos.count; i++) {
        const lx = base[i * 3], ly = base[i * 3 + 1];
        let d = 0;
        for (const h of n.hits) {
          // the plane is rotated: local x maps to world z (flipped on one end), local y to height
          const wz = s > 0 ? lx : -lx; const wy = ly + 1.2;
          const f = Math.exp(-((wz - h.z) ** 2 + (wy - h.y) ** 2) / 0.9);
          d += h.k * 0.55 * f * Math.exp(-h.t * 4) * Math.cos(h.t * 16);
        }
        pos.setZ(i, base[i * 3 + 2] - Math.max(-0.2, d));
      }
      pos.needsUpdate = true;
      for (const h of n.hits) h.t += dt;
      n.hits = n.hits.filter((h) => h.t < 1.2); n.dirty = n.hits.length > 0;
      if (!n.dirty) { pos.array.set(base); pos.needsUpdate = true; }
    }
    this.cheer = Math.max(0, this.cheer - dt);
    const ex = Math.min(1, this.cheer);
    for (let i = 0; i < this.crowd.length; i++) {
      const p = this.crowd[i];
      const bob = Math.abs(Math.sin(this.t * (2 + ex * 7) * p.sp + p.ph)) * (0.04 + ex * 0.5);
      this._m4.makeTranslation(p.x, p.y + bob, p.z); this.crowdBody.setMatrixAt(i, this._m4); this.crowdHead.setMatrixAt(i, this._m4);
    }
    this.crowdBody.instanceMatrix.needsUpdate = true; this.crowdHead.instanceMatrix.needsUpdate = true;
  }
}
