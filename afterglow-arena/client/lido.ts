// THE LAST LIDO — visual world. Collision truth lives in shared/arena.ts; this file only dresses it.
import * as THREE from 'three';
import { BOARD, CAPTURE, LADDERS, POOL, SOLIDS, WORLD, groundAt } from '../shared/arena';
import { TEAM_COLORS, TEAM_NAMES } from '../shared/ops';
import { PAL, addOutline, outlineMat, rng, toon, toonSoft } from './style';
import { Atlas, drawSign, mixc, texDigits } from './lido_tex';
import { Batcher, M, buildStatic, cylBetween, makeMats, quad, tube, type Ctx, type Mats } from './lido_props';

export interface WorldState { time: number; dt: number; scores: [number, number]; owner: number; capTeam: number; capProg: number; n0: number; n1: number; overtime: boolean; unlocked: boolean; timeLeft: number }

const GOLD = 0xffc94a;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class FlipDigit {
  cur = 0; next = 0; t = 1;
  private top: THREE.Mesh; private bot: THREE.Mesh; private flap: THREE.Mesh; private pivot = new THREE.Group();
  constructor(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, private w: number, private h: number) {
    const mk = () => new THREE.Mesh(new THREE.PlaneGeometry(w, h / 2), mat);
    this.top = mk(); this.bot = mk(); this.flap = mk();
    this.top.position.set(x, y + h / 4, z); this.bot.position.set(x, y - h / 4, z);
    this.top.rotation.y = this.bot.rotation.y = this.pivot.rotation.y = Math.PI;
    this.pivot.position.set(x, y, z - 0.01); this.pivot.add(this.flap);
    parent.add(this.top, this.bot, this.pivot);
    this.uv(this.top, 0, true); this.uv(this.bot, 0, false); this.flap.visible = false;
  }
  private uv(m: THREE.Mesh, d: number, top: boolean) {
    const a = m.geometry.attributes.uv as THREE.BufferAttribute, u0 = d / 10 + 0.004, u1 = (d + 1) / 10 - 0.004, v0 = top ? 0.5 : 0, v1 = top ? 1 : 0.5;
    a.setXY(0, u0, v1); a.setXY(1, u1, v1); a.setXY(2, u0, v0); a.setXY(3, u1, v0); a.needsUpdate = true;
  }
  set(d: number) {
    if (d === this.next) return;
    if (this.t < 1) { this.cur = this.next; this.uv(this.bot, this.cur, false); }
    this.next = d; this.t = 0; this.uv(this.top, d, true); this.flap.visible = true; this.uv(this.flap, this.cur, true);
  }
  update(dt: number) {
    if (this.t >= 1) return;
    const before = this.t; this.t = Math.min(1, this.t + dt / 0.32);
    if (before < 0.5 && this.t >= 0.5) this.uv(this.flap, this.next, false);
    if (this.t < 0.5) { this.flap.position.y = this.h / 4; this.flap.position.z = 0; this.pivot.rotation.x = 0; this.flap.rotation.x = 0; this.flap.scale.y = Math.cos(this.t * Math.PI); this.flap.position.y = (this.h / 4) * this.flap.scale.y; }
    else { this.flap.scale.y = Math.max(0.02, -Math.cos(this.t * Math.PI)); this.flap.position.y = (-this.h / 4) * this.flap.scale.y; }
    if (this.t >= 1) { this.cur = this.next; this.uv(this.bot, this.cur, false); this.flap.visible = false; }
  }
}

const RING_VS = `attribute float aAng; attribute float aH; varying float vAng; varying float vH; void main(){ vAng=aAng; vH=aH; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const RING_FS = `uniform vec3 uA; uniform vec3 uB; uniform float uSplit; uniform float uTime; uniform float uAlpha; uniform float uDash; uniform float uMode; varying float vAng; varying float vH;
void main(){ vec3 c = uA; if(uSplit>0.5){ float s = smoothstep(0.45,0.55, abs(fract(vAng*5.0/6.2832 + uTime*0.3)-0.5)*2.0); c = mix(uA,uB,s);} float a = uAlpha;
 if(uMode>1.5) a *= 0.12 + 0.88*pow(vH,4.0); else if(uMode>0.5) a *= pow(1.0-vH,1.5)*(0.88+0.12*sin(vAng*24.0+uTime*2.0));
 if(uDash>0.5) a *= step(0.5, fract(vAng*28.0/6.2832)); gl_FragColor = vec4(c, a);
 #include <colorspace_fragment>
}`;

export class LidoWorld {
  readonly group = new THREE.Group();
  private mats: Mats; private atlas: Atlas;
  private hemi: THREE.HemisphereLight; private sun: THREE.DirectionalLight; private fill: THREE.DirectionalLight; private lights: THREE.PointLight[] = [];
  private sky: THREE.Mesh; private skyU: { uTime: { value: number } };
  private sea: THREE.Mesh; private seaU: { uTime: { value: number }; uCam: { value: THREE.Vector3 } };
  private glowU = { uTime: { value: 0 }, uScale: { value: 600 } };
  private gateU = { uTime: { value: 0 } };
  private digits: FlipDigit[] = []; private lampMat: THREE.MeshBasicMaterial[] = [];
  private ringMats: THREE.ShaderMaterial[] = []; private progress!: THREE.Mesh; private progMat!: THREE.ShaderMaterial; private ringGroup = new THREE.Group();
  private cloth!: THREE.Mesh; private clothBase!: Float32Array; private clothW!: Float32Array; private clothPh!: Float32Array;
  private plank!: THREE.Mesh; private plankBase!: Float32Array; private boardKick = 0; private boardT = 9;
  private wheel = new THREE.Group();
  private outline: THREE.Mesh | null = null;
  private quality = -1;
  private tmp = new THREE.Vector2();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, quality: number) {
    scene.add(this.group);
    scene.background = new THREE.Color(0x0a0f24);
    scene.fog = new THREE.Fog(0x101936, 75, 280);

    // ---- lights: cool moonlit ambient, warm lamp pools ----
    this.hemi = new THREE.HemisphereLight(0x7f96e6, 0x5a3a48, 1.55);
    this.sun = new THREE.DirectionalLight(0xb9c8ff, 1.5);
    this.sun.position.set(-26, 46, -30); this.sun.target.position.set(0, 0, 2);
    const sc = this.sun.shadow.camera; sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 5; sc.far = 130;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    this.fill = new THREE.DirectionalLight(0xb86a80, 0.28); this.fill.position.set(-10, 6, -40);
    this.group.add(this.hemi, this.sun, this.sun.target, this.fill);

    // ---- static world ----
    this.atlas = new Atlas();
    this.mats = makeMats(this.atlas);
    const ctx: Ctx = { b: new Batcher(), m: this.mats, atlas: this.atlas, posts: [], awnings: [], bunting: [], glow: [], lamps: [], board: null };
    buildStatic(ctx);
    this.laneRopes(ctx); this.puddlesAndPools(ctx); this.distant(ctx);
    const meshes = ctx.b.build(this.group);
    this.outline = meshes.find((m) => (m.material as THREE.Material).type === 'ShaderMaterial') ?? null;
    for (const m of meshes) m.updateMatrix();

    // rail posts
    const pg = new THREE.CylinderGeometry(0.04, 0.04, 1, 6); pg.translate(0, 0.5, 0);
    const posts = new THREE.InstancedMesh(pg, this.mats.steel, ctx.posts.length);
    ctx.posts.forEach((m, i) => posts.setMatrixAt(i, m)); posts.castShadow = false; posts.frustumCulled = false; this.group.add(posts);

    this.sky = this.makeSky(); this.skyU = (this.sky.material as THREE.ShaderMaterial).uniforms as any;
    this.sea = this.makeSea(); this.seaU = (this.sea.material as THREE.ShaderMaterial).uniforms as any;
    this.makeGlow(ctx); this.makeCloth(ctx); this.makeGates(); this.makeBoard(ctx); this.makeRing(); this.makeSpringboard();

    // real point lights for the strongest lamps only; the rest are glow sprites + painted pools
    for (const l of [...ctx.lamps].sort((a, b) => b.intensity - a.intensity).slice(0, 6)) {
      const p = new THREE.PointLight(l.color, l.intensity, l.dist, 1.6); p.position.set(l.x, l.y, l.z); this.group.add(p); this.lights.push(p);
    }
    this.setQuality(quality);
  }

  // ------------------------------------------------------------ static extras
  private laneRopes(c: Ctx) {
    // purely visual: two ropes still strung across the deep end (kept above head height so they never hide a fight)
    // and one that has snapped and lies along the floor.
    const P = POOL, mats: THREE.Matrix4[] = [], cols: number[] = [];
    const string = (pts: THREE.Vector3[], n: number) => {
      c.b.add(tube(pts, 0.018, 48, 4), c.m.rubber);
      const curve = new THREE.CatmullRomCurve3(pts);
      for (let i = 0; i < n; i++) { const p = curve.getPoint((i + 0.5) / n), tg = curve.getTangent((i + 0.5) / n); mats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), tg), V(1, 1, 1))); cols.push(Math.floor(i / 4) % 2 ? 0xd9d2bc : 0xb8554a); }
    };
    for (const z of [P.z0 + 1.5, P.z0 + 3.4]) {
      const pts: THREE.Vector3[] = [], low = P.deepY + 2.05;
      for (let i = 0; i <= 24; i++) { const t = i / 24, x = P.x0 + 0.05 + (P.x1 - P.x0 - 0.1) * t, k = 1 - Math.pow(2 * t - 1, 2); pts.push(V(x, -0.15 + (low + 0.15) * k, z + Math.sin(t * 9 + z) * 0.08)); }
      string(pts, 44);
      for (const x of [P.x0, P.x1]) c.b.add(new THREE.TorusGeometry(0.07, 0.02, 4, 8), c.m.steel, M(x + (x < 0 ? 0.04 : -0.04), -0.15, z, Math.PI / 2));
    }
    const fy = P.deepY + 0.08, bx = P.x1 - 0.06, bz = P.z0 + 5.6;
    string([V(bx, -0.15, bz), V(bx - 0.05, fy + 0.5, bz + 0.05), V(bx - 0.5, fy, bz + 0.4), V(bx - 1.6, fy, bz + 1.5), V(bx - 1.9, fy, bz + 3.0), V(bx - 1.2, fy, bz + 4.3), V(bx - 2.0, fy, bz + 5.4)], 26);
    const fg = new THREE.CapsuleGeometry(0.075, 0.2, 2, 6);
    const floats = new THREE.InstancedMesh(fg, toon(0xffffff), mats.length);
    mats.forEach((m, i) => { floats.setMatrixAt(i, m); floats.setColorAt(i, new THREE.Color(cols[i])); });
    floats.frustumCulled = false; this.group.add(floats);
  }

  private puddleMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, 
    vertexShader: `varying vec3 vW; void main(){ vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.0); }`,
    fragmentShader: `varying vec3 vW;
      void main(){ vec3 v = normalize(vW - cameraPosition); vec3 r = reflect(v, vec3(0.0,1.0,0.0)); float f = pow(1.0 - max(-v.y,0.0), 3.0);
        float hz = pow(1.0 - clamp(r.y,0.0,1.0), 5.0); float north = smoothstep(0.2, -0.9, r.z);
        vec3 env = mix(vec3(0.012,0.022,0.07), mix(vec3(0.05,0.07,0.16), vec3(0.42,0.2,0.17), north), hz);
        vec3 c = mix(vec3(0.006,0.012,0.035), env, 0.3+0.7*f);
        gl_FragColor = vec4(c, 0.5+0.45*f);
        #include <colorspace_fragment>
      }`,
  });
  private puddlesAndPools(c: Ctx) {
    const r = rng(123), P = POOL;
    this.puddleMat.polygonOffset = true; this.puddleMat.polygonOffsetFactor = -3; this.puddleMat.polygonOffsetUnits = -6; this.puddleMat.userData.noCast = true;
    let placed = 0;
    for (let tries = 0; tries < 400 && placed < 22; tries++) {
      const inPool = placed < 9;
      const x = inPool ? P.x0 + 1 + r() * (P.x1 - P.x0 - 2) : WORLD.x0 + 16 + r() * (WORLD.x1 - WORLD.x0 - 32);
      const z = inPool ? P.z0 + 1 + r() * (P.rampZ - P.z0 - 1.5) : WORLD.z0 + 2 + r() * (WORLD.z1 - WORLD.z0 - 5);
      const rad = 0.5 + r() * 0.75, y = groundAt(x, z, 0.3);
      if (Math.abs(y - (inPool ? P.deepY : 0)) > 0.001) continue;
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) { const a = (k / 8) * 6.283, px = x + Math.cos(a) * rad * 1.5, pz = z + Math.sin(a) * rad * 1.5; if (Math.abs(groundAt(px, pz, 30) - y) > 0.001) ok = false; }
      if (!ok || groundAt(x, z, 30) !== y) continue;
      const sh = new THREE.Shape(), n = 28, ph = r() * 6;
      for (let k = 0; k <= n; k++) { const a = (k / n) * 6.283, rr = rad * (0.7 + 0.22 * Math.sin(a * 2 + ph) + 0.1 * Math.sin(a * 3 + ph * 2)); k ? sh.lineTo(Math.cos(a) * rr * 1.35, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr * 1.35, Math.sin(a) * rr); }
      const g = new THREE.ShapeGeometry(sh, 4); g.rotateX(-Math.PI / 2);
      c.b.add(g, this.puddleMat, M(x, y + 0.016, z, r() * 3)); placed++;
    }
    // painted light pools under every lamp (cheap stand-in for extra point lights)
    const pm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: false, map: glowDisc() });
    pm.polygonOffset = true; pm.polygonOffsetFactor = -4; pm.polygonOffsetUnits = -8; pm.userData.noCast = true; pm.userData.noRecv = true; pm.color.set(0xffc890);
    for (const l of c.lamps) {
      const y = groundAt(l.x, l.z, l.y);
      if (y < -10) continue;
      const g = new THREE.CircleGeometry(Math.min(6.5, l.dist * 0.36), 20); g.rotateX(-Math.PI / 2);
      c.b.add(g, pm, M(l.x, y + 0.03, l.z));
    }
  }

  /** things beyond the walls: pier, ferris wheel, headland lights */
  private distant(c: Ctx) {
    const dark = new THREE.MeshBasicMaterial({ color: 0x1a2140, fog: false }), lit = new THREE.MeshBasicMaterial({ color: 0xffc27a, fog: false });
    dark.userData.noCast = lit.userData.noCast = true; dark.userData.noRecv = lit.userData.noRecv = true;
    const b = c.b;
    // pier running out to sea, north-west
    const px = -52, z0 = WORLD.z0 - 22, z1 = WORLD.z0 - 95;
    b.add(new THREE.BoxGeometry(5, 0.5, z0 - z1), dark, M(px, 1.6, (z0 + z1) / 2));
    for (let z = z0; z > z1; z -= 6) { for (const dx of [-2.2, 2.2]) b.add(new THREE.BoxGeometry(0.35, 4.5, 0.35), dark, M(px + dx, -0.6, z)); c.glow.push({ x: px + 2.4, y: 3.6, z, size: 3.2, color: 0xffcf90, mode: 0, phase: z }); }
    b.add(new THREE.CylinderGeometry(5, 5, 3, 10), dark, M(px, 3.3, z1 + 6)); b.add(new THREE.ConeGeometry(6, 3, 10), dark, M(px, 6.3, z1 + 6));
    for (let i = 0; i < 10; i++) c.glow.push({ x: px + Math.cos(i * 0.628) * 5.2, y: 4.6, z: z1 + 6 + Math.sin(i * 0.628) * 5.2, size: 2.2, color: 0xffb070, mode: 1, phase: i * 0.5 });
    // ferris wheel
    const wx = -34, wy = 17, wz = WORLD.z0 - 44, R = 13;
    for (const f of [-1, 1]) { b.add(cylBetween(V(wx + f * 7, 0, wz - 1.5), V(wx, wy, wz - 1.5), 0.35, 5), dark); b.add(cylBetween(V(wx + f * 7, 0, wz + 1.5), V(wx, wy, wz + 1.5), 0.35, 5), dark); }
    const dgs: THREE.BufferGeometry[] = [], lgs: THREE.BufferGeometry[] = [];
    for (const dz of [-0.8, 0.8]) { const t = new THREE.TorusGeometry(R, 0.16, 4, 40); t.translate(0, 0, dz); dgs.push(t); const t2 = new THREE.TorusGeometry(R * 0.55, 0.1, 4, 28); t2.translate(0, 0, dz); dgs.push(t2); }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, ex = Math.cos(a) * R, ey = Math.sin(a) * R;
      dgs.push(cylBetween(V(0, 0, 0), V(ex, ey, 0), 0.08, 4));
      const gd = new THREE.BoxGeometry(1.5, 1.3, 1.4); gd.translate(ex, ey - 0.9, 0); dgs.push(gd);
      for (let k = 1; k <= 5; k++) { const s = new THREE.SphereGeometry(0.2, 5, 4); s.translate(Math.cos(a) * R * k / 5, Math.sin(a) * R * k / 5, 0.9); lgs.push(s); }
      const s2 = new THREE.SphereGeometry(0.26, 5, 4); s2.translate(Math.cos(a + 0.196) * R, Math.sin(a + 0.196) * R, 0.9); lgs.push(s2);
    }
    const wb = new Batcher(); for (const g of dgs) wb.add(g, dark); for (const g of lgs) wb.add(g, lit);
    wb.build(this.wheel).forEach((m) => { m.matrixAutoUpdate = true; m.castShadow = false; m.receiveShadow = false; });
    this.wheel.position.set(wx, wy, wz); this.wheel.rotation.y = -0.35; this.group.add(this.wheel);
    c.glow.push({ x: wx, y: wy, z: wz + 1.5, size: 34, color: 0xff9a50 });
    // far headland + town lights along the coast to the east
    const r = rng(8);
    for (let i = 0; i < 26; i++) c.glow.push({ x: 60 + r() * 160, y: 1 + r() * 7, z: WORLD.z0 - 30 - r() * 60, size: 1.6 + r() * 1.6, color: r() < 0.3 ? 0xa8d8ff : 0xffc890, phase: r() * 9 });
  }

  // ------------------------------------------------------------ sky + sea
  private makeSky(): THREE.Mesh {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec3 vD; uniform float uTime;
        float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        void main(){ vec3 d = normalize(vD); float h = d.y;
          vec3 zen = vec3(0.020,0.035,0.105), mid = vec3(0.060,0.095,0.240), hor = vec3(0.180,0.200,0.380);
          vec3 c = mix(hor, mid, smoothstep(0.0,0.22,h)); c = mix(c, zen, smoothstep(0.15,0.75,h));
          // afterglow low over the sea to the north / north-west
          float az = max(dot(normalize(d.xz+1e-4), normalize(vec2(-0.45,-1.0))),0.0);
          float band = exp(-max(h,0.0)*9.0);
          c += vec3(0.95,0.42,0.22)*band*pow(az,2.5)*0.75 + vec3(0.55,0.22,0.35)*exp(-max(h,0.0)*4.5)*pow(az,1.5)*0.35;
          // painted cloud streaks
          vec2 cp = d.xz/(abs(h)+0.18); float cl = smoothstep(0.52,0.8, n2(cp*vec2(0.5,1.6)+vec2(uTime*0.004,0.0))*0.65+n2(cp*vec2(1.3,4.0))*0.35);
          cl *= smoothstep(0.02,0.12,h)*(1.0-smoothstep(0.35,0.7,h));
          c = mix(c, mix(vec3(0.10,0.12,0.26), vec3(0.75,0.36,0.30), band*az*1.6), cl*0.7);
          // first stars
          vec2 sp = d.xz/(h+0.6)*90.0; vec2 id = floor(sp); float st = h21(id);
          float star = step(0.985, st)*smoothstep(0.45,0.0,length(fract(sp)-0.5))*smoothstep(0.1,0.4,h)*(0.6+0.4*sin(uTime*2.0+st*80.0));
          c += vec3(0.9,0.92,1.0)*star*(1.0-cl);
          if(h<0.0) c = mix(vec3(0.03,0.05,0.12), c, exp(h*30.0));
          gl_FragColor = vec4(pow(max(c,0.0), vec3(2.2)),1.0);
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), mat); m.frustumCulled = false; m.renderOrder = -10; this.group.add(m);
    return m;
  }
  private makeSea(): THREE.Mesh {
    const shore = WORLD.z0 - 22;
    const g = new THREE.PlaneGeometry(900, 500, 1, 1); g.rotateX(-Math.PI / 2); g.translate(0, -1.25, shore - 250 + 6);
    const mat = new THREE.ShaderMaterial({
      fog: false, uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uShore: { value: shore } },
      vertexShader: `varying vec3 vW; void main(){ vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.0); }`,
      fragmentShader: `varying vec3 vW; uniform float uTime; uniform vec3 uCam; uniform float uShore;
        float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        void main(){ float d = uShore - vW.z; float dist = length(vW.xz-uCam.xz);
          vec3 c = mix(vec3(0.050,0.095,0.185), vec3(0.150,0.170,0.330), smoothstep(40.0,420.0,dist));
          // breaking wave lines rolling toward the beach
          float wob = n2(vec2(vW.x*0.06, d*0.05+uTime*0.05))*7.0;
          float ph = (d+wob)*0.19 + uTime*0.55; float crest = pow(max(sin(ph),0.0), 9.0);
          float brk = n2(vec2(vW.x*0.35, floor(ph/6.2832)*7.0));
          float foam = crest*smoothstep(0.3,0.6,brk)*(1.0-smoothstep(22.0,95.0,d));
          float wash = smoothstep(7.0,0.0,d+sin(uTime*0.6+vW.x*0.1)*2.0)*0.55*n2(vW.xz*0.8+uTime*0.2);
          c = mix(c, vec3(0.72,0.86,0.90), clamp(foam+wash,0.0,1.0)*0.85);
          // afterglow glitter path
          vec2 dir = normalize(vW.xz-uCam.xz); float az = max(dot(dir, normalize(vec2(-0.45,-1.0))),0.0);
          float sp = step(0.72, n2(vW.xz*vec2(0.5,1.7)+vec2(0.0,uTime*0.5)))*n2(vW.xz*0.13+uTime*0.1);
          c += vec3(0.95,0.48,0.26)*pow(az,10.0)*sp*smoothstep(15.0,160.0,d)*0.9;
          c += vec3(0.12,0.16,0.30)*pow(max(sin((d+wob)*0.19*3.0+uTime),0.0),4.0)*0.25;
          gl_FragColor = vec4(pow(max(c,0.0), vec3(2.2)),1.0);
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; this.group.add(m);
    return m;
  }

  // ------------------------------------------------------------ glow points, cloth, gates
  private makeGlow(c: Ctx) {
    const n = c.glow.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), dat = new Float32Array(n * 3), cc = new THREE.Color();
    c.glow.forEach((g, i) => { pos.set([g.x, g.y, g.z], i * 3); cc.set(g.color); col.set([cc.r, cc.g, cc.b], i * 3); dat.set([g.size, g.mode ?? 0, g.phase ?? i * 1.7], i * 3); });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aDat', new THREE.BufferAttribute(dat, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: this.glowU,
      vertexShader: `attribute vec3 aCol; attribute vec3 aDat; uniform float uTime; uniform float uScale; varying vec3 vC; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(420.0, aDat.x*uScale/max(1.0,-mv.z));
          float f = aDat.y>0.5 ? 0.35+0.65*step(0.5, fract(uTime*1.4+aDat.z*0.5)) : 0.86+0.14*sin(uTime*(2.0+fract(aDat.z)*5.0)+aDat.z*9.0)*step(0.3,fract(aDat.z*3.7));
          vC = aCol; vA = f; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord-0.5)*2.0; float a = pow(max(1.0-d,0.0),2.4); gl_FragColor = vec4(vC*a*vA*0.6, 1.0); }`,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 8; this.group.add(pts);
  }

  private makeCloth(c: Ctx) {
    const pos: number[] = [], col: number[] = [], wt: number[] = [], ph: number[] = [], cc = new THREE.Color();
    const push = (p: THREE.Vector3, color: number, w: number, phase: number) => { pos.push(p.x, p.y, p.z); cc.set(color); col.push(cc.r, cc.g, cc.b); wt.push(w); ph.push(phase); };
    c.awnings.forEach((a, ai) => {
      const nu = Math.max(4, Math.round(a.width / 0.45)), nv = 3, tx = -a.oz, tz = a.ox;
      const P = (u: number, v: number) => { const o = Math.min(v, 1) * a.out, y = a.y - a.drop * Math.min(v, 1) - 0.06 * Math.sin(Math.min(v, 1) * Math.PI) - (v > 1 ? 0.28 + 0.05 * Math.cos(u * nu * Math.PI * 2) : 0); return V(a.x + tx * (u - 0.5) * a.width + a.ox * o, y, a.z + tz * (u - 0.5) * a.width + a.oz * o); };
      for (let i = 0; i < nu; i++) for (let j = 0; j <= nv; j++) {
        const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = j === nv ? 1.5 : (j + 1) / nv, color = i % 2 ? a.c1 : a.c2;
        const q = [[u0, v0], [u0, v1], [u1, v1], [u0, v0], [u1, v1], [u1, v0]];
        for (const [u, v] of q) push(P(u, v), color, Math.min(v, 1.3), ai * 2.1 + u * 5);
      }
      // side struts
      for (const u of [0, 1]) c.b; void ai;
    });
    const flagCols = [PAL.cream, 0xb8483e, 0x3f6fae, PAL.mustard, PAL.teal];
    c.bunting.forEach((bd, bi) => {
      const n = Math.max(6, Math.round(bd.a.distanceTo(bd.b) / 0.7));
      const at = (t: number) => bd.a.clone().lerp(bd.b, t).add(V(0, -bd.sag * (1 - Math.pow(2 * t - 1, 2)), 0));
      for (let i = 0; i < n; i++) {
        const p0 = at((i + 0.1) / n), p1 = at((i + 0.9) / n), tip = p0.clone().lerp(p1, 0.5).add(V(0, -0.48, 0)), color = flagCols[(i + bi) % flagCols.length];
        push(p0, color, 0, 0); push(tip, color, 1.6, 40 + bi * 3 + i * 0.9); push(p1, color, 0, 0);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    geo.computeVertexNormals();
    this.clothBase = new Float32Array(pos); this.clothW = new Float32Array(wt); this.clothPh = new Float32Array(ph);
    this.cloth = new THREE.Mesh(geo, toonSoft(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
    this.cloth.frustumCulled = false; this.cloth.castShadow = true; this.group.add(this.cloth);
    // bunting strings
    const sb = new Batcher();
    for (const bd of c.bunting) { const pts: THREE.Vector3[] = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(bd.a.clone().lerp(bd.b, t).add(V(0, -bd.sag * (1 - Math.pow(2 * t - 1, 2)), 0))); } sb.add(tube(pts, 0.015, 20, 3), this.mats.iron); }
    sb.build(this.group).forEach((m) => (m.castShadow = false));
  }

  private makeGates() {
    for (const t of [0, 1]) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
        uniforms: { uTime: this.gateU.uTime, uC: { value: new THREE.Color(TEAM_COLORS[t]) } },
        vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `varying vec2 vU; uniform float uTime; uniform vec3 uC; void main(){ float s = 0.5+0.5*sin(vU.x*26.0+sin(vU.y*9.0+uTime*2.0)*1.6); float rise = fract(vU.y*3.0-uTime*0.5);
          float a = 0.16 + 0.22*s*rise + 0.35*pow(1.0-vU.y,3.0) + 0.3*step(0.96,max(abs(vU.x-0.5)*2.0, vU.y)); gl_FragColor = vec4(uC*a, 1.0); }`,
      });
      for (const s of SOLIDS) {
        if (s.kind !== 'gate' || s.gate !== t) continue;
        const alongX = s.x1 - s.x0 > s.z1 - s.z0;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? s.x1 - s.x0 : s.z1 - s.z0, s.y1 - s.y0), mat);
        m.position.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2); if (!alongX) m.rotation.y = Math.PI / 2;
        m.renderOrder = 6; this.group.add(m);
      }
    }
  }

  // ------------------------------------------------------------ scoreboard
  private makeBoard(c: Ctx) {
    const b = c.board; if (!b) return;
    const tex = texDigits();
    const dw = b.w * 0.19, dh = Math.min(b.h * 0.72, dw * 1.6), y = b.y - b.h * 0.1;
    for (const t of [0, 1]) {
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: mixc(TEAM_COLORS[t], 0xffffff, 0.55), fog: false });
      // viewer looks south at the board: west (team 0) is on their right, which is -x
      const side = t === 0 ? -1 : 1, x0 = side * (b.w * 0.27);
      for (const k of [0, 1]) this.digits.push(new FlipDigit(this.group, mat, x0 + (k === 0 ? 1 : -1) * (dw * 0.53) * (1), y, b.z, dw, dh));
      const uv = this.atlas.add(256, 64, (g) => drawSign(g, 256, 64, TEAM_NAMES[t], mixc(TEAM_COLORS[t], 0x10142c, 0.35), PAL.cream, { worn: 0.3, border: PAL.creamDark }));
      const lab = new THREE.Mesh(quad(dw * 2.1, dh * 0.26, uv), this.mats.signGlow); lab.position.set(x0, y + dh * 0.5 + dh * 0.2, b.z); lab.rotation.y = Math.PI; this.group.add(lab);
      const lm = new THREE.MeshBasicMaterial({ color: 0x2a2f48, fog: false }); this.lampMat.push(lm);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), lm); lamp.position.set(side * 0.55, y - dh * 0.1, b.z - 0.05); this.group.add(lamp);
    }
    const colon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: PAL.cream, fog: false })); colon.position.set(0, y + dh * 0.3, b.z - 0.03); this.group.add(colon);
  }

  // ------------------------------------------------------------ capture ring
  private makeRing() {
    const C = CAPTURE, N = 128;
    const gy = (x: number, z: number) => Math.max(POOL.deepY, groundAt(x, z, 1.0));
    const mk = (mode: number, alpha: number, add: boolean) => { const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, vertexShader: RING_VS, fragmentShader: RING_FS, uniforms: { uA: { value: new THREE.Color(GOLD) }, uB: { value: new THREE.Color(GOLD) }, uSplit: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: alpha }, uDash: { value: 0 }, uMode: { value: mode } } }); m.polygonOffset = true; m.polygonOffsetFactor = -6; m.polygonOffsetUnits = -12; m.userData.base = alpha; return m; };
    const strip = (r0: number, r1: number, h0: number, h1: number, lift: number, rings = 1, x0 = C.x, z0 = C.z) => {
      const pos: number[] = [], ang: number[] = [], hh: number[] = [];
      for (let j = 0; j < rings; j++) for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, ra = r0 + ((r1 - r0) * j) / rings, rb = r0 + ((r1 - r0) * (j + 1)) / rings, fa = j / rings, fb = (j + 1) / rings;
        const P = (a: number, r: number, f: number) => { const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r, rr = Math.max(0.01, Math.min(r, C.r - 0.02)); const y = gy(x0 + Math.cos(a) * rr, z0 + Math.sin(a) * rr) + lift + h0 + (h1 - h0) * f; pos.push(x, y, z); ang.push(a === a1 && i === N - 1 ? Math.PI * 2 : a); hh.push(f); };
        P(a0, ra, fa); P(a0, rb, fb); P(a1, rb, fb); P(a0, ra, fa); P(a1, rb, fb); P(a1, ra, fa);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1)); g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
      return g;
    };
    const add = (g: THREE.BufferGeometry, m: THREE.ShaderMaterial, order: number) => { const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = order; this.ringGroup.add(me); this.ringMats.push(m); return me; };
    add(strip(0, C.r, 0, 0, 0.035, 10), mk(2, 0.24, false), 2);                  // soft inner fill, stronger toward the edge
    add(strip(C.r - 0.3, C.r, 0, 0, 0.05), mk(0, 1.0, false), 3);
    add(strip(C.r, C.r + 0.9, 0, 0, 0.045), mk(1, 0.55, true), 3);                // soft outer glow on the floor               // the boundary line
    add(strip(C.r - 0.75, C.r - 0.62, 0, 0, 0.05), mk(0, 0.55, false), 3);       // inner echo ring
    add(strip(C.r, C.r, 0, 0.8, 0.05), mk(1, 0.85, true), 4);                    // low shimmer wall for player-height reads
    this.progMat = mk(0, 1, false); this.progress = new THREE.Mesh(strip(C.r + 0.1, C.r + 0.42, 0, 0, 0.055), this.progMat); this.progress.frustumCulled = false; this.progress.renderOrder = 4; this.ringGroup.add(this.progress);
    // marker posts around the rim
    const pm = mk(1, 0.9, true); this.ringMats.push(pm);
    const pos: number[] = [], ang: number[] = [], hh: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.13, x = C.x + Math.cos(a) * C.r, z = C.z + Math.sin(a) * C.r, y = gy(C.x + Math.cos(a) * (C.r - 0.05), C.z + Math.sin(a) * (C.r - 0.05)) + 0.03, w = 0.07, tx = -Math.sin(a) * w, tz = Math.cos(a) * w;
      for (const [sx, sy] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { pos.push(x + tx * sx, y + sy * 1.5, z + tz * sx); ang.push(0); hh.push(sy * 0.8); }
      for (const [sx, sy] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { pos.push(x + Math.cos(a) * w * sx, y + sy * 1.5, z + Math.sin(a) * w * sx); ang.push(0); hh.push(sy * 0.8); }
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1)); pg.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
    const posts = new THREE.Mesh(pg, pm); posts.frustumCulled = false; posts.renderOrder = 4; this.ringGroup.add(posts);
    this.group.add(this.ringGroup);
  }

  private makeSpringboard() {
    const len = BOARD.z1 - BOARD.z0, w = BOARD.x1 - BOARD.x0;
    const g = new THREE.BoxGeometry(w, 0.09, len, 2, 1, 16); g.translate(0, 0, len / 2);
    this.plankBase = new Float32Array(g.attributes.position.array as Float32Array);
    this.plank = new THREE.Mesh(g, toon(0xf6cc42));
    this.plank.position.set((BOARD.x0 + BOARD.x1) / 2, BOARD.y - 0.045, BOARD.z0); this.plank.castShadow = true;
    addOutline(this.plank, outlineMat(PAL.navyDeep, 0.025));
    // grip strip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.012, len * 0.45), toon(0x8a6a2a)); grip.position.set(0, 0.2, len * 0.74); grip.rotation.x = -0.075; this.plank.add(grip);
    this.group.add(this.plank);
    this.bendBoard(0);
  }
  private bendBoard(bend: number) {
    const p = this.plank.geometry.attributes.position as THREE.BufferAttribute, len = BOARD.z1 - BOARD.z0, b = this.plankBase;
    for (let i = 0; i < p.count; i++) { const t = Math.max(0, b[i * 3 + 2] / len - 0.22) / 0.78; p.setY(i, b[i * 3 + 1] + (0.16 + bend) * t * t); }
    p.needsUpdate = true;
    const grip = this.plank.children.find((c) => c.name !== 'outline'); if (grip) { grip.position.y = 0.05 + (0.16 + bend) * 0.44; grip.rotation.x = -(0.16 + bend) * 0.42; }
  }

  // ------------------------------------------------------------ per-frame
  update(s: WorldState, camera: THREE.Camera): void {
    const t = s.time, dt = s.dt;
    this.sky.position.copy(camera.position);
    this.skyU.uTime.value = t; this.seaU.uTime.value = t; this.seaU.uCam.value.copy(camera.position);
    this.glowU.uTime.value = t; this.gateU.uTime.value = t;
    const pc = camera as THREE.PerspectiveCamera;
    this.renderer.getDrawingBufferSize(this.tmp);
    this.glowU.uScale.value = pc.isPerspectiveCamera ? this.tmp.y / (2 * Math.tan((pc.fov * Math.PI) / 360)) : 600;
    this.wheel.rotation.z = t * 0.07;

    // wind through awnings and bunting (gusts roll across the site)
    const p = this.cloth.geometry.attributes.position as THREE.BufferAttribute, b = this.clothBase, w = this.clothW, ph = this.clothPh;
    const gust = 0.6 + 0.4 * Math.sin(t * 0.31) + 0.25 * Math.sin(t * 0.83 + 1.7);
    for (let i = 0; i < w.length; i++) {
      if (w[i] === 0) continue;
      const k = w[i] * gust, a = t * 2.6 + ph[i] + b[i * 3] * 0.25;
      p.setXYZ(i, b[i * 3] + Math.sin(a * 0.7) * 0.035 * k, b[i * 3 + 1] + Math.sin(a) * 0.07 * k + Math.sin(a * 2.3) * 0.02 * k, b[i * 3 + 2] + Math.cos(a * 0.9) * 0.05 * k);
    }
    p.needsUpdate = true;

    // springboard: idle sway + damped bounce
    this.boardT += dt;
    const bounce = this.boardKick * Math.exp(-3.2 * this.boardT) * -Math.sin(this.boardT * 13);
    this.bendBoard(bounce + Math.sin(t * 1.3) * 0.008 * gust);

    // scoreboard
    if (this.digits.length === 4) {
      const a = Math.max(0, Math.min(99, s.scores[0] | 0)), c = Math.max(0, Math.min(99, s.scores[1] | 0));
      this.digits[0].set((a / 10) | 0); this.digits[1].set(a % 10); this.digits[2].set((c / 10) | 0); this.digits[3].set(c % 10);
      for (const d of this.digits) d.update(dt);
      for (const tm of [0, 1]) { const on = s.owner === tm; this.lampMat[tm].color.set(on ? mixc(TEAM_COLORS[tm], 0xffffff, 0.25 + 0.2 * Math.sin(t * 6)) : 0x2a2f48); }
    }

    // capture ring
    const contested = s.n0 > 0 && s.n1 > 0;
    const base = !s.unlocked ? 0xb9ad8a : s.owner >= 0 ? TEAM_COLORS[s.owner] : GOLD;
    const pulse = !s.unlocked ? 0.7 : s.overtime ? 0.75 + 0.45 * Math.abs(Math.sin(t * 9)) : contested ? 0.85 + 0.25 * Math.sin(t * 7) : 0.9 + 0.1 * Math.sin(t * 2.2);
    for (const m of this.ringMats) {
      const u = m.uniforms;
      if (contested && s.unlocked) { u.uA.value.set(TEAM_COLORS[0]); u.uB.value.set(TEAM_COLORS[1]); u.uSplit.value = 1; }
      else { u.uA.value.set(s.overtime ? mixc(base, 0xffffff, 0.35 * Math.abs(Math.sin(t * 9))) : base); u.uSplit.value = 0; }
      u.uTime.value = t; u.uDash.value = s.unlocked ? 0 : 1; u.uAlpha.value = m.userData.base * pulse;
    }
    const prog = s.capTeam >= 0 ? Math.max(0, Math.min(1, s.capProg)) : 0;
    this.progress.visible = prog > 0.005 && s.unlocked;
    if (this.progress.visible) { this.progMat.uniforms.uA.value.set(mixc(TEAM_COLORS[s.capTeam], 0xffffff, 0.25)); this.progMat.uniforms.uAlpha.value = 0.95; this.progress.geometry.setDrawRange(0, Math.ceil(prog * 128) * 6); }
  }

  springboard(power: number): void { this.boardKick = Math.min(0.5, 0.12 + power * 0.03); this.boardT = 0; }

  setQuality(q: number): void {
    q = Math.max(0, Math.min(2, q | 0));
    if (q === this.quality) return;
    this.quality = q;
    this.sun.castShadow = q > 0;
    const size = q === 2 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as any; }
    if (this.outline) this.outline.visible = q > 0;
    this.lights.forEach((l, i) => (l.visible = q > 0 || i < 3));
    this.cloth.castShadow = q === 2;
  }

  dispose(): void {
    this.scene.remove(this.group);
    const seen = new Set<any>();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !seen.has(m.geometry)) { seen.add(m.geometry); m.geometry.dispose(); }
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mt of mats) { if (seen.has(mt)) continue; seen.add(mt); const tx = (mt as any).map as THREE.Texture | undefined; if (tx && !seen.has(tx)) { seen.add(tx); tx.dispose(); } mt.dispose(); }
    });
    this.sun.shadow.map?.dispose();
  }
}

let _disc: THREE.CanvasTexture | null = null;
function glowDisc(): THREE.CanvasTexture {
  if (_disc) return _disc;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (_disc = new THREE.CanvasTexture(c));
}
