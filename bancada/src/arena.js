import * as THREE from 'three';
import { HALF_L, HALF_W, GOAL, CREASE_R, TEAM_COLORS, TEAM_NAMES } from './consts.js';

// The Forja: a 15,000-seat bowl with the roof thirty-odd metres up. Hardwood court, LED dasher boards,
// glass above them, two tiers of fans rising into the dark, and the cube hanging over centre court.
// Floor, crowd, logos and sponsor boards are generated images (assets/arena); the rest is built here.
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
const loader = new THREE.TextureLoader();
function imgTex(url, onload) {
  const t = loader.load(url, onload); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function loadImg(url) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }); }

// rounded-rectangle ring around the court, offset outward by o
function ringPath(A, B, R, o, n) {
  const pts = []; const a = A + o, b = B + o, r = R + o;
  const per = 2 * (a - r) * 2 + 2 * (b - r) * 2 + 2 * Math.PI * r;
  for (let i = 0; i < n; i++) {
    let s = (i / n) * per; let x, z;
    const L1 = 2 * (a - r), L2 = Math.PI * r / 2, L3 = 2 * (b - r);
    const segs = [
      [L1, (u) => [-(a - r) + u, -b]], [L2, (u) => { const t = -Math.PI / 2 + u / r; return [(a - r) + Math.cos(t) * r, -(b - r) + Math.sin(t) * r]; }],
      [L3, (u) => [a, -(b - r) + u]], [L2, (u) => { const t = u / r; return [(a - r) + Math.cos(t) * r, (b - r) + Math.sin(t) * r]; }],
      [L1, (u) => [(a - r) - u, b]], [L2, (u) => { const t = Math.PI / 2 + u / r; return [-(a - r) + Math.cos(t) * r, (b - r) + Math.sin(t) * r]; }],
      [L3, (u) => [-a, (b - r) - u]], [L2, (u) => { const t = Math.PI + u / r; return [-(a - r) + Math.cos(t) * r, -(b - r) + Math.sin(t) * r]; }],
    ];
    for (const [L, f] of segs) { if (s <= L) { [x, z] = f(s); break; } s -= L; }
    pts.push([x, z]);
  }
  return pts;
}

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.t = 0;
    this.goalPulse = [0, 0];
    this.cheer = 0; this.cheerTeam = -1;
    this.nets = {};
    this.boardFlash = [0, 0]; this.boardFlashTeam = 0;
    this.logos = { league: loadImg('assets/arena/logo_bancada.png'), t0: loadImg('assets/arena/logo_forge.png'), t1: loadImg('assets/arena/logo_volt.png') };
    this._lights();
    this._floor();
    this._boards();
    this._goals();
    this._bowl();
    this._roof();
    this._cube();
  }

  _lights() {
    const s = this.scene;
    // the court is lit hard from the rig; the bowl falls away into the dark
    s.add(new THREE.HemisphereLight(0xc8d4e8, 0x1a1410, 0.55));
    const d = new THREE.DirectionalLight(0xfff2de, 2.0); d.position.set(-6, 40, 14); s.add(d);
    const d2 = new THREE.DirectionalLight(0x9fc0ff, 0.5); d2.position.set(12, 25, -20); s.add(d2);
    const court = new THREE.PointLight(0xfff0d8, 70, 60, 1.4); court.position.set(0, 22, 0); s.add(court);
  }

  _floor() {
    const PX = 24; const W = Math.round(HALF_L * 2 * PX / 2), H = Math.round(HALF_W * 2 * PX / 2);
    this.floorCanvas = document.createElement('canvas'); this.floorCanvas.width = W; this.floorCanvas.height = H;
    const tex = new THREE.CanvasTexture(this.floorCanvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    this.floorTex = tex;
    const draw = (wood, logos) => {
      const g = this.floorCanvas.getContext('2d'), w = W, h = H;
      const s = 0.5 * PX; const X = (m) => (m + HALF_L) * s, Z = (m) => (m + HALF_W) * s;
      // maple boards (generated), laid along the court
      if (wood) { const pat = g.createPattern(wood, 'repeat'); g.save(); g.scale(0.5, 0.5); g.rotate(Math.PI / 2); g.fillStyle = pat; g.fillRect(0, -w * 2, h * 2, w * 2); g.restore(); }
      else { g.fillStyle = '#c9965a'; g.fillRect(0, 0, w, h); }
      g.fillStyle = 'rgba(255,214,160,.08)'; g.fillRect(0, 0, w, h);
      // painted zones: each team's half-tint by its goal, the boxes solid
      for (const side of [-1, 1]) {
        const team = side < 0 ? 0 : 1; const col = TEAM_COLORS[team];
        const rgb = `${(col >> 16) & 255},${(col >> 8) & 255},${col & 255}`;
        const cx = X(side * HALF_L);
        g.fillStyle = `rgba(${rgb},.85)`; g.beginPath(); g.arc(cx, Z(0), CREASE_R * s, 0, Math.PI * 2); g.fill();
        g.fillStyle = `rgba(${rgb},.18)`; g.beginPath(); g.arc(cx, Z(0), (CREASE_R + 2.6) * s, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#f4f1ea'; g.lineWidth = 4; g.beginPath(); g.arc(cx, Z(0), CREASE_R * s, 0, Math.PI * 2); g.stroke();
        g.setLineDash([8, 8]); g.lineWidth = 3; g.beginPath(); g.arc(cx, Z(0), (CREASE_R + 2.6) * s, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        g.lineWidth = 5; g.beginPath(); g.moveTo(cx - side * 2, Z(-GOAL.halfW)); g.lineTo(cx - side * 2, Z(GOAL.halfW)); g.stroke();
        // team name painted in the box
        g.save(); g.translate(X(side * (HALF_L - 2.6)), Z(0)); g.rotate(side * Math.PI / 2);
        g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `bold italic ${1.25 * s}px Impact, 'Arial Black', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(TEAM_NAMES[team], 0, 0); g.restore();
        // team crest on the wing of each half
        const crest = logos && logos[team + 1];
        if (crest) { const sz = 4.2 * s; g.globalAlpha = 0.5; g.drawImage(crest, X(side * 11) - sz / 2, Z(-7.6) - sz / 2, sz, sz); g.drawImage(crest, X(side * 11) - sz / 2, Z(7.6) - sz / 2, sz, sz); g.globalAlpha = 1; }
      }
      // court lines
      g.strokeStyle = '#f4f1ea'; g.lineWidth = 4;
      g.strokeRect(X(-HALF_L + 0.3), Z(-HALF_W + 0.3), (HALF_L * 2 - 0.6) * s, (HALF_W * 2 - 0.6) * s);
      g.beginPath(); g.moveTo(X(0), Z(-HALF_W)); g.lineTo(X(0), Z(HALF_W)); g.stroke();
      g.fillStyle = 'rgba(14,16,22,.85)'; g.beginPath(); g.arc(X(0), Z(0), 3.4 * s, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(X(0), Z(0), 3.4 * s, 0, Math.PI * 2); g.stroke();
      // league mark at centre court
      const lg = logos && logos[0];
      if (lg) { const lw = 6.2 * s, lh = lw * lg.height / lg.width; g.drawImage(lg, X(0) - lw / 2, Z(0) - lh / 2, lw, lh); }
      // sideline apron text
      g.fillStyle = 'rgba(20,20,26,.55)'; g.fillRect(0, 0, w, 0.3 * s); g.fillRect(0, h - 0.3 * s, w, 0.3 * s);
      tex.needsUpdate = true;
    };
    draw(null, null);
    Promise.all([loadImg('assets/arena/floor.jpg'), this.logos.league, this.logos.t0, this.logos.t1]).then(([wood, a, b, c]) => draw(wood, [a, b, c]));
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2, HALF_W * 2), new THREE.MeshStandardMaterial({ map: tex, color: 0xc4bab0, roughness: 0.3, metalness: 0.08 }));
    pitch.rotation.x = -Math.PI / 2; this.root.add(pitch);
    // the dark run-off around the court and the bowl's floor
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(220, 160), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6, metalness: 0.1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; this.root.add(outer);
  }

  _boards() {
    const R = this.root;
    const shell = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.5, metalness: 0.4, flatShading: true });
    const trim = steel(0xc9ced2, 0.35, 0.7);
    const glass = new THREE.MeshStandardMaterial({ color: 0xbcd6ea, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    const glassEdge = new THREE.MeshBasicMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.35 });
    // LED dasher boards: one long strip of sponsor art scrolling round the court
    const ads = imgTex('assets/arena/ads.jpg');
    ads.wrapS = THREE.RepeatWrapping;
    this.ledMats = [];
    const ledMat = (len, h) => {
      const m = new THREE.ShaderMaterial({
        uniforms: { map: { value: ads }, t: { value: 0 }, len: { value: len }, flash: { value: 0 }, flashCol: { value: new THREE.Color(1, 1, 1) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform sampler2D map; uniform float t, len, flash; uniform vec3 flashCol; varying vec2 vUv;
          void main(){
            float u = vUv.x * len / 4.0 + t;              // one ad is 4 m long
            float ad = floor(mod(u, 4.0));                 // four ads stacked in the atlas
            vec2 uv = vec2(fract(u), (3.0 - ad + vUv.y) / 4.0);
            vec3 c = texture2D(map, uv).rgb * 1.6;
            float px = step(0.25, fract(vUv.y * 24.0)) * step(0.2, fract(vUv.x * len * 6.0));
            c *= 0.75 + 0.25 * px;
            c = mix(c, flashCol * 2.2, flash);
            gl_FragColor = vec4(c, 1.);
          }`,
      });
      m.toneMapped = false; this.ledMats.push(m); return m;
    };
    const BH = 1.05;
    for (const sz of [-1, 1]) {
      const len = HALF_L * 2 + 1.2, z = sz * (HALF_W + 0.22);
      box(len, BH, 0.4, shell, 0, BH / 2, z, R);
      const led = new THREE.Mesh(new THREE.PlaneGeometry(len, BH * 0.78), ledMat(len, BH));
      led.position.set(0, BH * 0.5, z - sz * 0.205); if (sz > 0) led.rotation.y = Math.PI; R.add(led);
      box(len, 0.07, 0.46, trim, 0, BH + 0.035, z, R);
      // glass above the boards (the ball bounces off it all the way up)
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.6), glass); gl.position.set(0, BH + 1.3, z); R.add(gl);
      for (let x = -HALF_L; x <= HALF_L + 0.1; x += 2.2) box(0.04, 2.6, 0.06, glassEdge, x, BH + 1.3, z, R);
      box(len, 0.05, 0.08, glassEdge, 0, BH + 2.6, z, R);
    }
    // end boards: padded walls with the goal mouth cut out, LEDs facing in
    const T = 0.5, H = 3.4;
    for (const s of [-1, 1]) {
      const x = s * (HALF_L + T / 2);
      const lw = HALF_W - GOAL.halfW - GOAL.postR;
      for (const zz of [-1, 1]) {
        box(T, H, lw, shell, x, H / 2, zz * (GOAL.halfW + GOAL.postR + lw / 2), R);
        const led = new THREE.Mesh(new THREE.PlaneGeometry(lw, BH * 0.78), ledMat(lw, BH));
        led.position.set(x - s * 0.255, BH * 0.5, zz * (GOAL.halfW + GOAL.postR + lw / 2)); led.rotation.y = -s * Math.PI / 2; R.add(led);
      }
      box(T, H - GOAL.h - GOAL.postR, GOAL.halfW * 2 + GOAL.postR * 2, shell, x, (H + GOAL.h + GOAL.postR) / 2, 0, R);
      box(T + 0.06, 0.08, HALF_W * 2 + 0.8, trim, x, H + 0.04, 0, R);
      // team stripe along the top of each end wall
      box(T + 0.08, 0.22, HALF_W * 2, new THREE.MeshBasicMaterial({ color: TEAM_COLORS[s < 0 ? 0 : 1] }), x, H - 0.3, 0, R);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 + 0.8, 3), glass); gl.rotation.y = Math.PI / 2; gl.position.set(x, H + 1.5, 0); R.add(gl);
    }
  }

  _goals() {
    const R = this.root;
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
      const bf = steel(0xdedede, 0.5, 0.5); const bx = s * (HALF_L + GOAL.depth);
      box(0.06, 0.06, GOAL.halfW * 2, bf, bx, 0.03, 0, g);
      box(0.06, 0.06, GOAL.halfW * 2, bf, bx, GOAL.h - 0.4, 0, g);
      for (const z of [-GOAL.halfW, GOAL.halfW]) { box(0.06, GOAL.h - 0.4, 0.06, bf, bx, (GOAL.h - 0.4) / 2, z, g); box(GOAL.depth, 0.06, 0.06, bf, s * (HALF_L + GOAL.depth / 2), 0.03, z, g); }
      const gf = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.halfW * 2), flat(0x23262e)); gf.rotation.x = -Math.PI / 2; gf.position.set(s * (HALF_L + GOAL.depth / 2), 0.01, 0); g.add(gf);
      // a lit backing panel in the team colour so the mouth reads from the far end
      const back = new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAM_COLORS[s < 0 ? 0 : 1]).multiplyScalar(0.35) });
      box(0.1, GOAL.h + 0.6, GOAL.halfW * 2 + 0.6, back, s * (HALF_L + GOAL.depth + 0.45), (GOAL.h + 0.6) / 2, 0, g);
      const nt = netTex();
      const nm = new THREE.MeshBasicMaterial({ map: nt, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 });
      const backGeo = new THREE.PlaneGeometry(GOAL.halfW * 2, GOAL.h, 16, 8);
      nt.repeat.set(GOAL.halfW * 2 / 0.22, GOAL.h / 0.22);
      const bn = new THREE.Mesh(backGeo, nm); bn.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; bn.position.set(s * (HALF_L + GOAL.depth), GOAL.h / 2, 0); g.add(bn);
      const side = (z) => { const t2 = nt.clone(); t2.needsUpdate = true; t2.repeat.set(GOAL.depth / 0.22, GOAL.h / 0.22); const m = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.h), new THREE.MeshBasicMaterial({ map: t2, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 })); m.position.set(s * (HALF_L + GOAL.depth / 2), GOAL.h / 2, z); g.add(m); };
      side(-GOAL.halfW); side(GOAL.halfW);
      const t3 = nt.clone(); t3.needsUpdate = true; t3.repeat.set(GOAL.depth / 0.22, GOAL.halfW * 2 / 0.22);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.depth, GOAL.halfW * 2), new THREE.MeshBasicMaterial({ map: t3, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xf4f4f0 }));
      top.rotation.x = -Math.PI / 2; top.position.set(s * (HALF_L + GOAL.depth / 2), GOAL.h - 0.02, 0); g.add(top);
      this.nets[s] = { geo: backGeo, base: Float32Array.from(backGeo.attributes.position.array), hits: [] };
      // goal light on top of the end wall: spins and flashes the scorer's colour
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x331a10 });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.45, 8), lampMat); lamp.position.set(s * (HALF_L + 0.3), 3.7, 0); g.add(lamp);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.5, 12, 10, 1, true), new THREE.MeshBasicMaterial({ color: TEAM_COLORS[s < 0 ? 1 : 0], transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      beam.position.set(s * (HALF_L + 0.3), 9.8, 0); g.add(beam);
      this.goalLamps[s < 0 ? 0 : 1] = { lamp, mat: lampMat, beam, on: new THREE.Color(TEAM_COLORS[s < 0 ? 1 : 0]) };
    }
  }

  // two tiers of seating that follow the court round, rising into the roof
  _bowl() {
    const R = this.root;
    const A = HALF_L + 4.2, B = HALF_W + 3.4, RC = 7, N = 220;
    const crowdA = imgTex('assets/arena/crowd_a.jpg'), crowdB = imgTex('assets/arena/crowd_b.jpg');
    for (const t of [crowdA, crowdB]) { t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; }
    this.crowdMats = [];
    const tierMat = (map) => {
      const m = new THREE.MeshLambertMaterial({ map, color: 0xb8b0a8, side: THREE.DoubleSide });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uT = { value: 0 }; sh.uniforms.uCheer = { value: 0 };
        m.userData.sh = sh;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRow;\nattribute float aTop;\nuniform float uT; uniform float uCheer;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph = aRow * 1.7 + position.x * 0.13 + position.z * 0.11;\ntransformed.y += abs(sin(uT * (2.0 + uCheer * 9.0) + ph)) * (0.03 + uCheer * 0.38) * aTop;');
      };
      this.crowdMats.push(m); return m;
    };
    const concrete = new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.9, metalness: 0.05, flatShading: true, side: THREE.DoubleSide });
    // a tier: rows of (tread, crowd riser). The riser shows a slice of the crowd image.
    const tier = (o0, y0, rows, depth, rise, vOff) => {
      const pos = [], uv = [], row = [], top = [], idx = [], cpos = [], cidx = [];
      const rings = [];
      for (let i = 0; i <= rows; i++) rings.push(ringPath(A, B, RC, o0 + i * depth, N));
      const per = [];
      for (let i = 0; i <= rows; i++) { let L = 0; const r = rings[i]; per.push([0]); for (let j = 1; j <= N; j++) { const a = r[j - 1], b = r[j % N]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); per[i].push(L); } }
      for (let i = 0; i < rows; i++) {
        const r0 = rings[i], y = y0 + i * rise, base = pos.length / 3;
        // crowd riser: vertical face from y to y+rise*1.9 (people sit higher than the step)
        for (let j = 0; j <= N; j++) {
          const p = r0[j % N], u = per[i][j] / 6;
          pos.push(p[0], y, p[1], p[0], y + rise + 0.95, p[1]);
          const v0 = ((i * 0.373 + vOff) % 1) * 0.5;
          uv.push(u, v0, u, v0 + 0.5);
          row.push(i, i); top.push(0, 1);
        }
        for (let j = 0; j < N; j++) { const a = base + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        // concrete tread behind it
        const cb = cpos.length / 3, r1 = rings[i + 1];
        for (let j = 0; j <= N; j++) { const p = r0[j % N], q = r1[j % N]; cpos.push(p[0], y + rise, p[1], q[0], y + rise, q[1]); }
        for (let j = 0; j < N; j++) { const a = cb + j * 2; cidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aRow', new THREE.Float32BufferAttribute(row, 1)); g.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
      g.setIndex(idx); g.computeVertexNormals();
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3)); cg.setIndex(cidx); cg.computeVertexNormals();
      R.add(new THREE.Mesh(cg, concrete));
      return g;
    };
    // home end (FORGE, -x) in orange, away end (VOLT, +x) in blue: split the ring by x
    const split = (g) => {
      const a = g.clone(), b = g.clone();
      const keep = (geo, sign) => { const p = geo.attributes.position, ix = geo.index.array, out = []; for (let i = 0; i < ix.length; i += 3) { const cx = (p.getX(ix[i]) + p.getX(ix[i + 1]) + p.getX(ix[i + 2])) / 3; if (Math.sign(cx || 1) === sign) out.push(ix[i], ix[i + 1], ix[i + 2]); } geo.setIndex(out); };
      keep(a, -1); keep(b, 1);
      R.add(new THREE.Mesh(a, tierMat(crowdA)), new THREE.Mesh(b, tierMat(crowdB)));
    };
    split(tier(0, 1.3, 15, 0.95, 0.55, 0));
    // the ribbon board between the tiers
    const ring = ringPath(A, B, RC, 15 * 0.95 + 0.4, N);
    const rp = [], ru = [], ri = []; let L = 0;
    for (let j = 0; j <= N; j++) { const p = ring[j % N]; if (j) { const q = ring[j - 1]; L += Math.hypot(p[0] - q[0], p[1] - q[1]); } rp.push(p[0], 9.9, p[1], p[0], 11.0, p[1]); ru.push(L / 1.1, 0, L / 1.1, 1); }
    for (let j = 0; j < N; j++) { const a = j * 2; ri.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); rg.setIndex(ri);
    this.ribbonCanvas = document.createElement('canvas'); this.ribbonCanvas.width = 512; this.ribbonCanvas.height = 32;
    this.ribbonTex = new THREE.CanvasTexture(this.ribbonCanvas); this.ribbonTex.colorSpace = THREE.SRGBColorSpace; this.ribbonTex.wrapS = THREE.RepeatWrapping;
    this.ribbonTex.repeat.set(1 / 46, 1);
    const rm = new THREE.MeshBasicMaterial({ map: this.ribbonTex, side: THREE.DoubleSide }); rm.toneMapped = false;
    R.add(new THREE.Mesh(rg, rm));
    this.setRibbon('BANCADA · FORGE vs VOLT · ');
    split(tier(15 * 0.95 + 1.6, 11.2, 18, 0.9, 0.72, 0.43));
    // back wall up into the dark
    const top = ringPath(A, B, RC, 15 * 0.95 + 1.6 + 18 * 0.9, 96);
    const wp = [], wi = [];
    for (let j = 0; j <= 96; j++) { const p = top[j % 96]; wp.push(p[0], 24, p[1], p[0], 34, p[1]); }
    for (let j = 0; j < 96; j++) { const a = j * 2; wi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setIndex(wi); wg.computeVertexNormals();
    R.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ color: 0x0a0b10, side: THREE.DoubleSide })));
    // team benches and the camera wells behind the far boards
    const benchMat = flat(0x2a2d34);
    for (const s of [-1, 1]) {
      const team = s < 0 ? 0 : 1;
      box(8, 0.5, 0.8, benchMat, s * 8, 0.25, -(HALF_W + 1.4), R);
      box(8, 0.9, 0.15, new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team] }), s * 8, 0.75, -(HALF_W + 1.85), R);
      for (let i = 0; i < 4; i++) { // subs in warm-ups
        const sub = new THREE.Group(); sub.position.set(s * 8 - 3 + i * 2, 0.5, -(HALF_W + 1.4)); R.add(sub);
        box(0.5, 0.75, 0.35, flat(TEAM_COLORS[team]), 0, 0.37, 0, sub);
        const hd = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), flat(0xc89a74)); hd.position.y = 0.92; sub.add(hd);
      }
    }
    for (const x of [-18, 0, 18]) { // camera rigs
      const cr = new THREE.Group(); cr.position.set(x, 0, -(HALF_W + 2.6)); R.add(cr);
      box(0.12, 1.5, 0.12, steel(0x30343a), 0, 0.75, 0, cr); box(0.5, 0.35, 0.9, flat(0x17191d), 0, 1.65, 0.1, cr);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.4, 8), flat(0x0a0a0a)); lens.rotation.x = Math.PI / 2; lens.position.set(0, 1.65, 0.65); cr.add(lens);
      box(0.08, 0.08, 0.02, new THREE.MeshBasicMaterial({ color: 0xff2020 }), 0.18, 1.85, 0.56, cr);
    }
  }

  setRibbon(text) {
    const c = this.ribbonCanvas.getContext('2d'), W = 512, H = 32;
    c.fillStyle = '#05060a'; c.fillRect(0, 0, W, H);
    c.font = 'bold 22px Impact, "Arial Black", sans-serif'; c.textBaseline = 'middle';
    let x = 4; let i = 0;
    while (x < W) { c.fillStyle = i % 2 ? '#2f86e8' : '#f07a28'; c.fillText(text, x, H / 2 + 1); x += c.measureText(text).width; i++; }
    c.fillStyle = 'rgba(0,0,0,.35)'; for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
    this.ribbonTex.needsUpdate = true;
  }

  // roof: trusses, catwalk, the light rig and banners
  _roof() {
    const R = this.root;
    const truss = steel(0x3a3f47, 0.5, 0.8);
    const RH = 36;
    for (let x = -48; x <= 48; x += 12) box(0.6, 1.6, 96, truss, x, RH, 0, R);
    for (let z = -40; z <= 40; z += 10) box(100, 0.4, 0.4, truss, 0, RH - 0.8, z, R);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(120, 100), new THREE.MeshBasicMaterial({ color: 0x07080c, side: THREE.DoubleSide })); roof.rotation.x = Math.PI / 2; roof.position.y = RH + 1; R.add(roof);
    // the light ring over the court
    const ringMat = steel(0x24272d, 0.5, 0.7);
    const lm = new THREE.MeshBasicMaterial({ color: 0xfff6e4 }); lm.toneMapped = false;
    const cone = new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.016, depthWrite: false, blending: THREE.AdditiveBlending });
    this.rigLamps = [];
    for (const z of [-HALF_W - 3, HALF_W + 3]) box(HALF_L * 2 + 8, 0.5, 0.8, ringMat, 0, 28, z, R);
    for (const x of [-HALF_L - 4, HALF_L + 4]) box(0.8, 0.5, HALF_W * 2 + 6, ringMat, x, 28, 0, R);
    for (let i = 0; i < 12; i++) {
      const side = i < 6 ? -1 : 1, k = i % 6;
      const x = -HALF_L + 2 + k * (HALF_L * 2 - 4) / 5, z = side * (HALF_W + 3);
      const l = box(1.4, 0.25, 1.0, lm, x, 27.7, z, R); this.rigLamps.push(l);
      const Lp = new THREE.Vector3(x, 27.5, z), Tp = new THREE.Vector3(x * 0.75, 0, z * 0.25), dir = Lp.clone().sub(Tp), len = dir.length();
      const c = new THREE.Mesh(new THREE.ConeGeometry(2.4, len, 10, 1, true), cone);
      c.position.copy(Lp).add(Tp).multiplyScalar(0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); R.add(c);
    }
    // championship banners
    const loadBanner = async (i, x, z, ry) => {
      const team = i % 2;
      const img = await this.logos['t' + team];
      const t = canvasTex(96, 160, (g, w, h) => {
        g.fillStyle = team ? '#0f2a52' : '#4a1c08'; g.fillRect(0, 0, w, h);
        g.fillStyle = team ? '#2f86e8' : '#f07a28'; g.fillRect(0, 0, w, 8); g.fillRect(0, h - 26, w, 26);
        if (img) g.drawImage(img, 12, 22, 72, 72);
        g.fillStyle = '#fff'; g.font = 'bold 15px Impact, sans-serif'; g.textAlign = 'center'; g.fillText(TEAM_NAMES[team], w / 2, 118);
        g.fillStyle = '#111'; g.font = 'bold 12px monospace'; g.fillText(['CHAMPIONS', 'FINALISTS', 'CHAMPIONS'][(i >> 1) % 3], w / 2, h - 9);
      }, false);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.3), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
      m.position.set(x, 30, z); m.rotation.y = ry; R.add(m);
    };
    for (let i = 0; i < 6; i++) loadBanner(i, -10 + i * 4, -(HALF_W + 16), 0);
  }

  // the cube over centre court: four screens, LED rings top and bottom
  _cube() {
    const R = this.root;
    const g = this.cube = new THREE.Group(); g.position.set(0, 21.5, 0); R.add(g);
    const W = 9, H = 5.2, D = 6.2;
    box(W + 0.3, H + 0.3, D + 0.3, steel(0x17191e, 0.5, 0.6), 0, 0, 0, g);
    this.sbCanvas = document.createElement('canvas'); this.sbCanvas.width = 256; this.sbCanvas.height = 144;
    this.sbTex = new THREE.CanvasTexture(this.sbCanvas); this.sbTex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.MeshBasicMaterial({ map: this.sbTex }); scr.toneMapped = false;
    const sideCanvas = document.createElement('canvas'); sideCanvas.width = 192; sideCanvas.height = 144; this.sideCanvas = sideCanvas;
    this.sideTex = new THREE.CanvasTexture(sideCanvas); this.sideTex.colorSpace = THREE.SRGBColorSpace;
    const scr2 = new THREE.MeshBasicMaterial({ map: this.sideTex }); scr2.toneMapped = false;
    for (const [w, x, z, ry, m] of [[W, 0, D / 2 + 0.16, 0, scr], [W, 0, -D / 2 - 0.16, Math.PI, scr], [D, W / 2 + 0.16, 0, Math.PI / 2, scr2], [D, -W / 2 - 0.16, 0, -Math.PI / 2, scr2]]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.3, H - 0.3), m); s.position.set(x, 0, z); s.rotation.y = ry; g.add(s);
    }
    const ringM = new THREE.MeshBasicMaterial({ color: 0xf07a28 }); ringM.toneMapped = false; this.cubeRing = ringM;
    for (const y of [-H / 2 - 0.45, H / 2 + 0.45]) box(W + 0.5, 0.5, D + 0.5, ringM, 0, y, 0, g);
    box(W * 0.7, 1.2, D * 0.7, steel(0x101114, 0.5, 0.6), 0, -H / 2 - 1.2, 0, g);
    for (const x of [-3, 3]) for (const z of [-2, 2]) box(0.06, 12, 0.06, steel(0x50565e), x, H / 2 + 6, z, g);
    this.cubeMsg = null; this.cubeMsgT = 0;
    this.setScore(0, 0, '');
  }

  setScore(a, b, clock) {
    const c = this.sbCanvas.getContext('2d'), W = 256, H = 144;
    c.fillStyle = '#05060a'; c.fillRect(0, 0, W, H);
    if (this.cubeMsg && this.cubeMsgT > 0) {
      const flash = Math.floor(this.t * 8) % 2;
      c.fillStyle = flash ? this.cubeMsgCol : '#05060a'; c.fillRect(0, 0, W, H);
      c.fillStyle = flash ? '#05060a' : this.cubeMsgCol; c.font = 'bold 56px Impact, "Arial Black", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(this.cubeMsg, W / 2, H / 2 + 2);
    } else {
      c.font = 'bold 64px Impact, monospace'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.fillStyle = '#f07a28'; c.fillText(String(a), 52, 98);
      c.fillStyle = '#2f86e8'; c.fillText(String(b), 204, 98);
      c.font = 'bold 30px monospace'; c.fillStyle = '#ffd040'; c.fillText(clock, 128, 84);
      c.font = 'bold 16px Impact, sans-serif'; c.fillStyle = '#d8dde2'; c.fillText(TEAM_NAMES[0], 52, 128); c.fillText(TEAM_NAMES[1], 204, 128);
      c.fillStyle = '#f07a28'; c.fillRect(0, 0, W / 2, 6); c.fillStyle = '#2f86e8'; c.fillRect(W / 2, 0, W / 2, 6);
    }
    c.fillStyle = 'rgba(0,0,0,.3)'; for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
    this.sbTex.needsUpdate = true; this._sb = `${a}|${b}|${clock}|${this.cubeMsgT > 0 ? Math.floor(this.t * 8) : ''}`;
    // side screens: the crests
    const s = this.sideCanvas.getContext('2d');
    s.fillStyle = '#07080c'; s.fillRect(0, 0, 192, 144);
    Promise.all([this.logos.t0, this.logos.t1]).then(([l0, l1]) => {
      if (this._sideDrawn) return; this._sideDrawn = true;
      if (l0) s.drawImage(l0, 8, 32, 80, 80); if (l1) s.drawImage(l1, 104, 32, 80, 80);
      s.fillStyle = '#fff'; s.font = 'bold 18px Impact, sans-serif'; s.textAlign = 'center'; s.fillText('vs', 96, 78);
      this.sideTex.needsUpdate = true;
    });
  }
  cubeFlash(msg, team) { this.cubeMsg = msg; this.cubeMsgT = 2.2; this.cubeMsgCol = team === 1 ? '#2f86e8' : team === 0 ? '#f07a28' : '#ffffff'; }

  goal(team) { this.goalPulse[1 - team] = 3.0; this.cheer = 3.2; this.cubeFlash('GOAL', team); this.flashBoards(team, 2.5); this.setRibbon(`GOAL ${TEAM_NAMES[team]} · `); this._ribbonReset = 4; }
  ooh(k = 1) { this.cheer = Math.max(this.cheer, k); }
  flashBoards(team, t = 0.6) { this.boardFlash = [t, t]; this.boardFlashTeam = team; if (t < 1) this.cubeFlash('WRECKED', team); }
  netHit(end, z, y, k = 1) { const n = this.nets[end]; if (n) n.hits.push({ z, y, k, t: 0 }); }
  boardHit() { this.cheer = Math.max(this.cheer, 1.2); }

  update(dt, match) {
    this.t += dt;
    this.cubeMsgT = Math.max(0, this.cubeMsgT - dt);
    if (this._ribbonReset > 0) { this._ribbonReset -= dt; if (this._ribbonReset <= 0) this.setRibbon('BANCADA · FORGE vs VOLT · '); }
    {
      const sc = match ? match.teams.map((t) => t.score) : [0, 0];
      const c = match ? Math.max(0, match.clock) : 0;
      const clk = !match ? '' : match.overtime ? 'OT' : `${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
      const key = `${sc[0]}|${sc[1]}|${clk}|${this.cubeMsgT > 0 ? Math.floor(this.t * 8) : ''}`;
      if (key !== this._sb) this.setScore(sc[0], sc[1], clk);
    }
    this.cube.rotation.y = Math.sin(this.t * 0.05) * 0.04;
    this.cubeRing.color.setHex(Math.floor(this.t * 0.5) % 2 ? 0xf07a28 : 0x2f86e8);
    this.ribbonTex.offset.x = (this.t * 0.02) % 1;
    // LED boards scroll; flash the hitter's colour on a big hit
    for (let i = 0; i < 2; i++) this.boardFlash[i] = Math.max(0, this.boardFlash[i] - dt);
    const bf = this.boardFlash[0] > 0 ? (Math.floor(this.t * 14) % 2 ? 0.85 : 0.25) * Math.min(1, this.boardFlash[0] * 3) : 0;
    for (const m of this.ledMats) { m.uniforms.t.value = this.t * 0.25; m.uniforms.flash.value = bf; m.uniforms.flashCol.value.setHex(TEAM_COLORS[this.boardFlashTeam]); }
    for (let team = 0; team < 2; team++) {
      const L = this.goalLamps[team]; const p = this.goalPulse[team];
      if (p > 0) { this.goalPulse[team] = Math.max(0, p - dt); const on = Math.sin(this.t * 22) > 0; L.mat.color.copy(on ? L.on : new THREE.Color(0x331a10)); L.lamp.rotation.y += dt * 12; L.beam.material.opacity = on ? 0.12 : 0.04; L.beam.rotation.z = Math.sin(this.t * 6) * 0.4; }
      else { L.mat.color.setHex(0x331a10); L.beam.material.opacity = 0; }
    }
    // net bulge: displaced along the plane normal, damped spring
    for (const s of [-1, 1]) {
      const n = this.nets[s]; if (!n.hits.length && !n.dirty) continue;
      const pos = n.geo.attributes.position, base = n.base;
      for (let i = 0; i < pos.count; i++) {
        const lx = base[i * 3], ly = base[i * 3 + 1];
        let d = 0;
        for (const h of n.hits) {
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
    for (const m of this.crowdMats) { const sh = m.userData.sh; if (sh) { sh.uniforms.uT.value = this.t; sh.uniforms.uCheer.value = ex; } }
  }
}
