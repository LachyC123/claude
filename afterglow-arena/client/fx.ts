// Effects: pooled particles, projectile twins, Slipstream ribbons, bumpers, Breaker waves, pinballs.
import * as THREE from 'three';
import { groundAt } from '../shared/arena';
import { BUMPER, PINBALL, STREAM, TEAM_COLORS, WAVE } from '../shared/ops';
import { stepProj, waveFront, type BumperEnt, type Proj, type StreamEnt, type WaveEnt } from '../shared/sim';
import { PAL, addOutline, canvasTex, outlineMat, toon } from './style';

const WATER = new THREE.Color(0x37e0e6), FOAM = new THREE.Color(0xf4fffb), BRASS = new THREE.Color(0xffc94a);
export type PKind = 'soft' | 'drop' | 'star' | 'ring' | 'spark' | 'glow';
const TYPE: Record<PKind, number> = { soft: 0, drop: 1, star: 12, ring: 13, spark: 10, glow: 10 };

interface ProjVis { p: Proj; mesh: THREE.Object3D; ghost: boolean; age: number }
interface BumperVis { g: THREE.Group; cap: THREE.Object3D; spring: THREE.Object3D; arrows: THREE.Mesh; hit: number; born: number; ent: BumperEnt; dying: number }
interface WaveVis { g: THREE.Group; mat: THREE.ShaderMaterial; ent: WaveEnt; y: number; dying: number; lastFoam: number }
interface StreamVis { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; ent: StreamEnt }
interface BallVis { g: THREE.Group; ball: THREE.Mesh; ring: THREE.Mesh; tx: number; ty: number; tz: number; seen: number }

export class Fx {
  private N: number;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private alpha: Float32Array; private type: Float32Array;
  private vel: Float32Array; private life: Float32Array; private maxLife: Float32Array; private grav: Float32Array; private drag: Float32Array; private s0: Float32Array; private s1: Float32Array;
  private head = 0;
  private points: THREE.Points; private geo: THREE.BufferGeometry;
  private projs: ProjVis[] = [];
  private bumpers = new Map<number, BumperVis>();
  private waves = new Map<number, WaveVis>();
  private streams = new Map<number, StreamVis>();
  private balls = new Map<number, BallVis>();
  private slugGeo = new THREE.SphereGeometry(0.2, 10, 8); private tokenGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 14);
  private slugMat = new THREE.MeshBasicMaterial({ color: 0x9ff6ff }); private tokenMat = toon(0xffc94a, { emissive: 0x6a4a00 });
  private ink = outlineMat(PAL.navy, 0.035);
  private preview: THREE.Group; private previewArc: THREE.Line; private previewMat: THREE.MeshBasicMaterial;
  private waveGeo: THREE.BufferGeometry;
  private ballGeo = new THREE.SphereGeometry(PINBALL.r, 24, 16);
  private ballMat: THREE.ShaderMaterial;
  time = 0;

  constructor(private scene: THREE.Scene, quality: number) {
    const N = (this.N = [700, 1600, 2800][quality] ?? 1600);
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3); this.size = new Float32Array(N); this.alpha = new Float32Array(N); this.type = new Float32Array(N);
    this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.maxLife = new Float32Array(N).fill(1); this.grav = new Float32Array(N); this.drag = new Float32Array(N); this.s0 = new Float32Array(N); this.s1 = new Float32Array(N);
    const g = (this.geo = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1)); g.setAttribute('aType', new THREE.BufferAttribute(this.type, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aType; uniform float uScale;
        varying vec3 vC; varying float vA; varying float vT;
        void main(){ vC=aColor; vA=aAlpha; vT=aType; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize = aAlpha<=0.0 ? 0.0 : aSize*uScale/max(0.3,-mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vT;
        void main(){ vec2 p=gl_PointCoord*2.0-1.0; float r=length(p); float a=0.0; vec3 c=vC; float add=step(9.5,vT); float t=vT-add*10.0;
          if(t<0.5){ a=smoothstep(1.0,0.35,r); }
          else if(t<1.5){ a=step(r,0.95); float rim=step(0.68,r); c=mix(c,vec3(0.08,0.1,0.23),rim); float hl=step(length(p-vec2(-0.3,-0.3)),0.22); c=mix(c,vec3(1.0),hl*(1.0-rim)); }
          else if(t<2.5){ float s=abs(p.x)*abs(p.y); a=smoothstep(0.07,0.0,s)*smoothstep(1.0,0.6,r)+smoothstep(0.35,0.0,r); a=min(a,1.0); }
          else { a=smoothstep(0.12,0.0,abs(r-0.82)); }
          a*=vA; if(a<0.01) discard; gl_FragColor=vec4(c*a, a*(1.0-add)); }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 20;
    scene.add(this.points);

    // bumper placement preview
    this.preview = new THREE.Group(); this.preview.visible = false;
    this.previewMat = new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.55, depthWrite: false });
    const pd = new THREE.Mesh(new THREE.CylinderGeometry(BUMPER.r, BUMPER.r * 1.08, 0.5, 20), this.previewMat); pd.position.y = 0.25; this.preview.add(pd);
    const pa = new THREE.Mesh(arrowGeo(), this.previewMat); pa.position.y = 0.06; this.preview.add(pa);
    this.previewArc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3)), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.9 }));
    this.previewArc.frustumCulled = false; this.previewArc.visible = false;
    scene.add(this.preview, this.previewArc);

    this.waveGeo = waveGeometry();
    this.ballMat = new THREE.ShaderMaterial({
      uniforms: { uFlash: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV; uniform float uFlash;
        void main(){ vec3 n=normalize(vN); vec3 r=reflect(-vV,n); float y=r.y;
          vec3 sky=mix(vec3(0.95,0.62,0.45),vec3(0.13,0.17,0.42),smoothstep(0.0,0.6,y)); vec3 gnd=mix(vec3(0.55,0.72,0.7),vec3(0.1,0.1,0.2),smoothstep(0.0,-0.7,y));
          vec3 c=y>0.0?sky:gnd; c=mix(c,vec3(1.0),smoothstep(0.06,0.0,abs(y))*0.8);
          float sp=pow(max(dot(r,normalize(vec3(-0.4,0.8,0.3))),0.0),40.0); c+=sp*1.5;
          float f=pow(1.0-max(dot(n,vV),0.0),2.5); c=mix(c,vec3(0.06,0.08,0.2),f*0.75);
          gl_FragColor=vec4(c+uFlash,1.0); }`,
    });
  }

  // ---------------------------------------------------------------- particles
  emit(kind: PKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, c: THREE.Color, grav = 0, drag = 0) {
    const i = this.head; this.head = (this.head + 1) % this.N;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.grav[i] = grav; this.drag[i] = drag; this.type[i] = TYPE[kind];
    this.alpha[i] = 1; this.size[i] = s0;
  }
  burst(kind: PKind, x: number, y: number, z: number, n: number, speed: number, life: number, size: number, c: THREE.Color, o: { up?: number; grav?: number; drag?: number; dx?: number; dy?: number; dz?: number; cone?: number; grow?: number } = {}) {
    for (let k = 0; k < n; k++) {
      let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 1, vz = Math.random() * 2 - 1;
      const l = Math.hypot(vx, vy, vz) || 1, sp = speed * (0.4 + Math.random() * 0.6);
      vx = (vx / l) * sp; vy = (vy / l) * sp; vz = (vz / l) * sp;
      if (o.dx !== undefined) { const cn = o.cone ?? 0.5; vx = vx * cn + o.dx * speed; vy = vy * cn + (o.dy ?? 0) * speed; vz = vz * cn + (o.dz ?? 0) * speed; }
      this.emit(kind, x, y, z, vx, vy + (o.up ?? 0), vz, life * (0.6 + Math.random() * 0.4), size * (0.7 + Math.random() * 0.6), size * (o.grow ?? 0.2), c, o.grav ?? 0, o.drag ?? 0);
    }
  }
  splash(x: number, y: number, z: number, power = 1) {
    this.burst('drop', x, y, z, Math.round(9 * power), 4.5 * power, 0.55, 0.16, WATER, { up: 2.5, grav: 14 });
    this.burst('drop', x, y, z, Math.round(4 * power), 2.5, 0.45, 0.12, FOAM, { up: 2, grav: 12 });
    this.emit('ring', x, y, z, 0, 0, 0, 0.3, 0.3, 1.6 * power, FOAM);
  }
  sparks(x: number, y: number, z: number, c: THREE.Color = BRASS, n = 8) {
    this.burst('spark', x, y, z, n, 6, 0.35, 0.12, c, { grav: 10, drag: 2 });
    this.emit('star', x, y, z, 0, 0, 0, 0.16, 0.9, 0.3, FOAM);
  }
  starburst(x: number, y: number, z: number, c: THREE.Color, scale = 1) {
    this.emit('star', x, y, z, 0, 0, 0, 0.28, 2.6 * scale, 0.6, FOAM);
    this.emit('ring', x, y, z, 0, 0, 0, 0.35, 0.5, 3.4 * scale, c);
    this.burst('star', x, y, z, 10, 7 * scale, 0.5, 0.4, c, { drag: 3 });
    this.burst('spark', x, y, z, 8, 5 * scale, 0.5, 0.14, BRASS, { grav: 9 });
  }
  dust(x: number, y: number, z: number, n = 5) { this.burst('soft', x, y + 0.1, z, n, 1.6, 0.5, 0.35, new THREE.Color(0xcfc6b0), { up: 0.6, drag: 2, grow: 1.6 }); }
  foamTrail(x: number, y: number, z: number) { this.emit('drop', x + (Math.random() - 0.5) * 0.7, y + 0.08, z + (Math.random() - 0.5) * 0.7, 0, 0.6, 0, 0.7, 0.2, 0.02, Math.random() < 0.5 ? FOAM : WATER); }
  swirl(x: number, y: number, z: number, t: number, c: THREE.Color = WATER) {
    for (let k = 0; k < 3; k++) { const a = t * 9 + k * 2.1, r = 1.3 - (t % 0.5); this.emit('drop', x + Math.cos(a) * r, y + 0.2 + (t % 0.5) * 2.6, z + Math.sin(a) * r, -Math.sin(a) * 2, 2.5, Math.cos(a) * 2, 0.4, 0.2, 0.05, c, 6); }
  }
  coins(x: number, y: number, z: number, n = 6) { this.burst('drop', x, y, z, n, 3.5, 0.7, 0.13, BRASS, { up: 3.5, grav: 16 }); }
  heal(x: number, y: number, z: number) { this.emit('glow', x + (Math.random() - 0.5) * 0.6, y + Math.random() * 1.4, z + (Math.random() - 0.5) * 0.6, 0, 0.8, 0, 0.6, 0.12, 0.02, new THREE.Color(0x9dffb5)); }

  // ---------------------------------------------------------------- projectiles
  spawnProj(p: Proj, ghost: boolean) {
    let mesh: THREE.Object3D;
    if (p.kind === 0) { const m = new THREE.Mesh(this.slugGeo, this.slugMat); m.scale.set(1, 1, 2.6); addOutline(m, this.ink); mesh = m; }
    else { const m = new THREE.Mesh(this.tokenGeo, this.tokenMat); addOutline(m, this.ink); mesh = m; }
    mesh.position.set(p.x, p.y, p.z);
    this.scene.add(mesh);
    this.projs.push({ p, mesh, ghost, age: 0 });
  }
  /** the server confirmed one of our locally predicted shots */
  confirmGhost(owner: number, id: number): boolean {
    const g = this.projs.find((v) => v.ghost && v.p.owner === owner && v.p.id < 0);
    if (!g) return false;
    g.p.id = id; return true;
  }
  killProj(id: number, x: number, y: number, z: number, hitPlayer: boolean, kind: number) {
    const i = this.projs.findIndex((v) => v.p.id === id);
    if (i >= 0) { this.scene.remove(this.projs[i].mesh); this.projs.splice(i, 1); }
    if (kind === 0) this.splash(x, y, z, hitPlayer ? 1.2 : 0.8); else { this.sparks(x, y, z); if (hitPlayer) this.coins(x, y, z, 3); }
  }
  hasProj(id: number) { return this.projs.some((v) => v.p.id === id); }

  // ---------------------------------------------------------------- entities
  setEnts(streams: StreamEnt[], bumpers: BumperEnt[], waves: WaveEnt[]) {
    for (const s of streams) if (!this.streams.has(s.id)) this.addStream(s);
    for (const [id, v] of this.streams) if (!streams.some((s) => s.id === id)) { this.scene.remove(v.mesh); v.mesh.geometry.dispose(); this.streams.delete(id); }
    for (const b of bumpers) if (!this.bumpers.has(b.id)) this.addBumper(b);
    for (const [id, v] of this.bumpers) if (!bumpers.some((b) => b.id === id) && !v.dying) v.dying = 0.001;
    for (const w of waves) { const v = this.waves.get(w.id); if (!v) this.addWave(w); else v.ent = w; }
    for (const [id, v] of this.waves) if (!waves.some((w) => w.id === id) && !v.dying) v.dying = 0.001;
  }
  private addStream(s: StreamEnt) {
    const n = s.pts.length / 3, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    let len = 0;
    for (let i = 0; i < n; i++) {
      const x = s.pts[i * 3], y = s.pts[i * 3 + 1], z = s.pts[i * 3 + 2];
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = s.pts[b * 3] - s.pts[a * 3], tz = s.pts[b * 3 + 2] - s.pts[a * 3 + 2]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (i > 0) len += Math.hypot(x - s.pts[i * 3 - 3], z - s.pts[i * 3 - 1]);
      const w = STREAM.halfW * (i === 0 ? 0.55 : i === n - 1 ? 0.75 : 1);
      pos.push(x - tz * w, y + 0.07, z + tx * w, x + tz * w, y + 0.07, z - tx * w); uv.push(0, len, 1, len);
      if (i > 0) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uTime: { value: 0 }, uIn: { value: 0 }, uOut: { value: 1 }, uLen: { value: len } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float uTime,uIn,uOut,uLen;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        void main(){ float e=abs(vUv.x-0.5)*2.0; float ph=vUv.y*0.62-uTime*2.6+e*0.55; float c=fract(ph);
          float chev=smoothstep(0.0,0.06,c)*(1.0-smoothstep(0.26,0.34,c))*(1.0-smoothstep(0.7,0.95,e));
          float n=h(floor(vec2(vUv.x*9.0,vUv.y*3.0-uTime*5.0)));
          float edge=smoothstep(0.72,0.9,e+n*0.22);
          float ripple=0.5+0.5*sin(vUv.y*5.0-uTime*9.0+e*3.0);
          vec3 col=mix(vec3(0.10,0.62,0.78),vec3(0.22,0.88,0.90),ripple*0.6); col=mix(col,vec3(0.96,1.0,0.98),max(chev,edge));
          float reveal=smoothstep(uIn*uLen+0.01,uIn*uLen-1.2,vUv.y)*step(0.001,uIn);
          float a=(0.5+0.45*max(chev,edge))*reveal*uOut*smoothstep(0.0,0.6,vUv.y)*smoothstep(uLen,uLen-0.8,vUv.y);
          if(a<0.01) discard; gl_FragColor=vec4(col,a); }`,
    });
    const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 5; mesh.frustumCulled = false;
    this.scene.add(mesh); this.streams.set(s.id, { mesh, mat, ent: s });
  }
  streamEnd(id: number): THREE.Vector3 | null { const v = this.streams.get(id); if (!v) return null; const p = v.ent.pts, n = p.length; return new THREE.Vector3(p[n - 3], p[n - 2], p[n - 1]); }

  private addBumper(b: BumperEnt) {
    const g = new THREE.Group(); g.position.set(b.x, b.y, b.z); g.rotation.y = Math.atan2(-b.dx, -b.dz);
    const tc = TEAM_COLORS[b.team];
    const base = new THREE.Mesh(new THREE.CylinderGeometry(BUMPER.r * 1.05, BUMPER.r * 1.15, 0.22, 20), toon(PAL.navy)); base.position.y = 0.11;
    const spring = new THREE.Mesh(new THREE.TorusKnotGeometry(0.42, 0.07, 48, 6, 1, 9), toon(0xc9ced6)); spring.rotation.x = Math.PI / 2; spring.position.y = 0.42; spring.scale.set(1, 1, 0.55);
    const cap = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(BUMPER.r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xffffff, { map: bumperCapTex() })); dome.scale.y = 0.5;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(BUMPER.r * 1.04, BUMPER.r * 1.04, 0.16, 20), new THREE.MeshBasicMaterial({ color: tc })); ring.position.y = -0.06;
    const top = new THREE.Mesh(new THREE.CircleGeometry(BUMPER.r * 0.62, 20), new THREE.MeshBasicMaterial({ map: bumperTopTex(), transparent: true })); top.rotation.x = -Math.PI / 2; top.position.y = BUMPER.r * 0.5 * 0.9; top.scale.setScalar(0.62);
    addOutline(dome, this.ink); addOutline(ring, this.ink); addOutline(base, this.ink);
    cap.add(dome, ring, top); cap.position.y = 0.72;
    // launch direction: big chevrons marching along the floor away from the bumper
    const arrows = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(tc) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
        void main(){ float e=abs(vUv.x-0.5)*2.0; float c=fract(vUv.y*3.0-uTime*1.6+e*0.5); float ch=smoothstep(0.0,0.05,c)*(1.0-smoothstep(0.32,0.38,c))*(1.0-smoothstep(0.85,1.0,e));
          float a=ch*smoothstep(1.0,0.35,vUv.y)*0.95; if(a<0.02) discard; vec3 col=mix(vec3(1.0,0.97,0.85),uColor,step(0.16,c)*0.0+0.25); gl_FragColor=vec4(col,a); }`,
    }));
    arrows.rotation.x = -Math.PI / 2; arrows.position.set(0, 0.05, -BUMPER.r - 1.7);
    const fin = new THREE.Mesh(arrowGeo(0.55), new THREE.MeshBasicMaterial({ color: 0xffe9a8 })); fin.position.set(0, 0.74 + BUMPER.r * 0.42 + 0.02, 0); fin.visible = false;
    g.add(base, spring, cap, arrows, fin);
    this.scene.add(g);
    this.bumpers.set(b.id, { g, cap, spring, arrows, hit: 9, born: 0, ent: b, dying: 0 });
    this.dust(b.x, b.y, b.z, 8);
  }
  bumperHit(id: number, power: number) {
    const v = this.bumpers.get(id); if (!v) return null;
    v.hit = 0;
    this.starburst(v.ent.x, v.ent.y + 1.0, v.ent.z, new THREE.Color(TEAM_COLORS[v.ent.team]), 0.8 + power / 22);
    return v.ent;
  }
  bumperPos(id: number) { return this.bumpers.get(id)?.ent ?? null; }

  private addWave(w: WaveEnt) {
    const tc = new THREE.Color(TEAM_COLORS[w.team]);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uTeam: { value: tc }, uFade: { value: 1 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime;
        void main(){ vUv=uv; vec3 p=position; p.y*=1.0+0.06*sin(uv.x*24.0+uTime*7.0); vec4 w=modelMatrix*vec4(p,1.0); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime,uFade; uniform vec3 uTeam;
        float h(vec2 p){ return fract(sin(dot(p,vec2(27.1,113.7)))*43758.5); }
        void main(){ float v=vUv.y; float side=abs(vUv.x-0.5)*2.0;
          float n=h(floor(vec2(vUv.x*26.0+uTime*3.0, v*9.0-uTime*6.0)));
          float lip=smoothstep(0.74,0.86,v+n*0.12);            // curling foam lip
          float base=smoothstep(0.1,0.0,v-n*0.05);             // foam where it meets the floor
          float ends=smoothstep(0.86,0.97,side+n*0.05);        // thick illustrated outline at both ends: readable edge-on
          float band=smoothstep(0.03,0.0,abs(fract(v*4.0-uTime*1.5+n*0.1)-0.5)-0.44)*0.35;
          float fres=pow(1.0-abs(dot(normalize(vN),vV)),1.6);  // silhouette thickens when seen edge-on
          vec3 body=mix(vec3(0.07,0.52,0.72),vec3(0.24,0.9,0.92),v); body=mix(body,uTeam,0.16);
          float foam=max(max(lip,base),max(ends,band));
          vec3 col=mix(body,vec3(0.97,1.0,0.98),foam);
          float a=mix(0.30,0.98,max(foam,fres*0.8))*uFade;     // translucent centre keeps targets readable through it
          gl_FragColor=vec4(col,a); }`,
    });
    const g = new THREE.Group();
    const m = new THREE.Mesh(this.waveGeo, mat); m.renderOrder = 8; m.frustumCulled = false;
    g.add(m); g.rotation.y = Math.atan2(-w.dx, -w.dz);
    this.scene.add(g);
    this.waves.set(w.id, { g, mat, ent: w, y: w.y, dying: 0, lastFoam: 0 });
  }
  waveCrash(id: number) { const v = this.waves.get(id); if (v && !v.dying) v.dying = 0.001; }
  wavePos(id: number) { const v = this.waves.get(id); return v ? v.g.position : null; }

  setBalls(list: number[][], team: (id: number) => number) {
    for (const [id, x, y, z] of list) {
      let v = this.balls.get(id);
      if (!v) {
        const g = new THREE.Group();
        const ball = new THREE.Mesh(this.ballGeo, this.ballMat); ball.position.y = PINBALL.r; addOutline(ball, this.ink);
        const ring = new THREE.Mesh(new THREE.RingGeometry(PINBALL.r * 0.9, PINBALL.r * 1.35, 24), new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team(id)] ?? 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
        g.add(ball, ring); g.position.set(x, y, z); this.scene.add(g);
        v = { g, ball, ring, tx: x, ty: y, tz: z, seen: 0 }; this.balls.set(id, v);
        this.starburst(x, y + PINBALL.r, z, BRASS, 0.7);
      }
      v.tx = x; v.ty = y; v.tz = z; v.seen = this.time;
    }
    for (const [id, v] of this.balls) if (!list.some((b) => b[0] === id)) { this.scene.remove(v.g); this.balls.delete(id); }
  }
  ballPositions(): [number, THREE.Vector3][] { return [...this.balls].map(([id, v]) => [id, v.g.position]); }

  showPreview(x: number, y: number, z: number, dir: number, valid: boolean) {
    this.preview.visible = true; this.preview.position.set(x, y, z); this.preview.rotation.y = dir;
    this.previewMat.color.set(valid ? 0x7dffb0 : 0xff6a5a);
    const a = this.previewArc.geometry.getAttribute('position') as THREE.BufferAttribute;
    const dx = -Math.sin(dir), dz = -Math.cos(dir);
    for (let i = 0; i < 40; i++) { const t = i * 0.035; a.setXYZ(i, x + dx * BUMPER.baseH * t, y + 0.3 + BUMPER.baseV * t - 12 * t * t, z + dz * BUMPER.baseH * t); }
    a.needsUpdate = true; this.previewArc.computeLineDistances(); this.previewArc.visible = valid;
  }
  hidePreview() { this.preview.visible = false; this.previewArc.visible = false; }

  // ---------------------------------------------------------------- frame
  update(dt: number, time: number, camera: THREE.PerspectiveCamera, viewH: number) {
    this.time = time;
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = viewH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { pos, vel, life, maxLife, grav, drag, s0, s1, size, alpha } = this;
    for (let i = 0; i < this.N; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      const k = 1 - life[i] / maxLife[i], d = Math.max(0, 1 - drag[i] * dt);
      vel[i * 3] *= d; vel[i * 3 + 1] = vel[i * 3 + 1] * d - grav[i] * dt; vel[i * 3 + 2] *= d;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] = s0[i] + (s1[i] - s0[i]) * k; alpha[i] = k < 0.7 ? 1 : (1 - k) / 0.3;
    }
    for (const n of ['position', 'aSize', 'aAlpha', 'aColor', 'aType']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;

    // projectiles: same step function as the server
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const v = this.projs[i], p = v.p;
      v.age += dt;
      const res = stepProj(p, dt);
      v.mesh.position.set(p.x, p.y, p.z);
      if (p.kind === 0) { v.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz); if (Math.random() < 0.6) this.emit('drop', p.x, p.y, p.z, 0, 0, 0, 0.22, 0.13, 0.02, WATER); }
      else { v.mesh.rotation.x += dt * 22; v.mesh.rotation.z += dt * 9; if (Math.random() < 0.4) this.emit('spark', p.x, p.y, p.z, 0, 0, 0, 0.18, 0.1, 0.02, BRASS); }
      if (res === 'bounce') this.sparks(p.x, p.y, p.z);
      // unconfirmed ghosts and long-dead twins clean themselves up; confirmed shots wait briefly for the server's hit
      if (res === 'dead' || v.age > 3) { if (res === 'dead') { if (p.kind === 0) this.splash(p.x, p.y, p.z, 0.7); else this.sparks(p.x, p.y, p.z, BRASS, 5); } this.scene.remove(v.mesh); this.projs.splice(i, 1); }
    }

    for (const v of this.streams.values()) {
      const s = v.ent, u = v.mat.uniforms;
      u.uTime.value = time; u.uIn.value = Math.max(0, Math.min(1.2, (time - (s.t0 - 0.3)) / 0.45)); u.uOut.value = Math.max(0, Math.min(1, (s.t1 - time) / 1.2));
      if (Math.random() < 0.5 && time > s.t0) { const n = s.pts.length / 3, i = (Math.random() * n) | 0; this.emit('drop', s.pts[i * 3] + (Math.random() - 0.5) * 2, s.pts[i * 3 + 1] + 0.1, s.pts[i * 3 + 2] + (Math.random() - 0.5) * 2, 0, 1.2, 0, 0.5, 0.1, 0.02, FOAM); }
    }
    for (const [id, v] of this.bumpers) {
      v.born += dt; v.hit += dt;
      // spawn: drop in with a bounce. hit: cap slams down on the spring then rings back up. decay: blink out
      const drop = v.born < 0.35 ? 1 - easeOutBack(v.born / 0.35) : 0;
      let comp = 0;
      if (v.hit < 0.08) comp = v.hit / 0.08; else if (v.hit < 0.6) comp = Math.cos((v.hit - 0.08) * 26) * Math.exp(-(v.hit - 0.08) * 7);
      v.cap.position.y = 0.72 - comp * 0.3 + drop * 2.5; v.spring.scale.z = 0.55 * (1 - comp * 0.6); v.spring.position.y = 0.42 - comp * 0.1;
      const flash = Math.max(0, 1 - v.hit / 0.25);
      v.cap.scale.setScalar(1 + flash * 0.18);
      (v.arrows.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
      const left = v.ent.t1 - time;
      v.g.visible = v.dying ? true : left > 3 || Math.sin(time * 18) > -0.3;
      if (v.dying) { v.dying += dt; v.g.scale.setScalar(Math.max(0.01, 1 - v.dying / 0.25)); if (v.dying > 0.25) { this.scene.remove(v.g); this.bumpers.delete(id); this.dust(v.ent.x, v.ent.y, v.ent.z, 6); } }
    }
    for (const [id, v] of this.waves) {
      const w = v.ent, age = time - w.t0, f = waveFront(w, Math.min(time, w.t1));
      const g = groundAt(f.x, f.z, v.y + 1.3); if (g > -10) v.y += (g - v.y) * Math.min(1, 12 * dt);
      v.g.position.set(f.x, v.y, f.z);
      // release: surges up out of the cast; decay: the curl collapses forward into foam
      const rise = Math.min(1, age / 0.28), grow = easeOutBack(Math.max(0, rise));
      let sy = grow, sz = 1;
      if (v.dying) { v.dying += dt; const k = Math.min(1, v.dying / 0.4); sy = (1 - k) * (1 - k); sz = 1 + k * 0.8; v.mat.uniforms.uFade.value = 1 - k; if (k >= 1) { this.scene.remove(v.g); this.waves.delete(id); continue; } }
      v.g.scale.set(1, Math.max(0.01, sy), sz);
      v.mat.uniforms.uTime.value = time;
      if (time - v.lastFoam > 0.03) {
        v.lastFoam = time;
        const px = -w.dz, pz = w.dx;
        for (let k = 0; k < 3; k++) { const s = (Math.random() * 2 - 1) * WAVE.halfW; this.emit('drop', f.x + px * s + w.dx * 0.9, v.y + 0.2 + Math.random() * 2.2 * sy, f.z + pz * s + w.dz * 0.9, w.dx * 9 + (Math.random() - 0.5) * 3, 2 + Math.random() * 3, w.dz * 9 + (Math.random() - 0.5) * 3, 0.5, 0.22, 0.04, Math.random() < 0.6 ? FOAM : WATER, 12); }
        for (const s of [-1, 1]) this.emit('soft', f.x + px * s * WAVE.halfW, v.y + 0.3, f.z + pz * s * WAVE.halfW, px * s * 2, 1.5, pz * s * 2, 0.5, 0.5, 1.1, FOAM, 0, 1);
      }
    }
    for (const v of this.balls.values()) {
      const p = v.g.position, k = Math.min(1, 18 * dt);
      const dx = (v.tx - p.x) * k, dz = (v.tz - p.z) * k;
      p.x += dx; p.y += (v.ty - p.y) * k; p.z += dz;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) { const ax = new THREE.Vector3(dz / d, 0, -dx / d); v.ball.rotateOnWorldAxis(ax, d / PINBALL.r); }
      const gy = groundAt(p.x, p.z, p.y + 0.5); v.ring.position.y = Math.max(-5, gy - p.y) + 0.07; v.ring.scale.setScalar(1 + 0.12 * Math.sin(time * 14));
      if (Math.random() < 0.5) this.emit('spark', p.x, p.y + 0.2, p.z, 0, 1, 0, 0.3, 0.12, 0.02, BRASS, 6);
    }
    this.ballMat.uniforms.uFlash.value = Math.max(0, this.ballMat.uniforms.uFlash.value - dt * 5);
  }
  ballFlash() { this.ballMat.uniforms.uFlash.value = 0.9; }

  clear() {
    for (const v of this.projs) this.scene.remove(v.mesh); this.projs.length = 0;
    this.setEnts([], [], []); this.setBalls([], () => 0);
    for (const v of this.bumpers.values()) this.scene.remove(v.g); this.bumpers.clear();
    for (const v of this.waves.values()) this.scene.remove(v.g); this.waves.clear();
    this.hidePreview();
  }
}

function easeOutBack(x: number) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

function arrowGeo(s = 1): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 2.6 * s); sh.lineTo(0.75 * s, 1.5 * s); sh.lineTo(0.3 * s, 1.5 * s); sh.lineTo(0.3 * s, 0.9 * s); sh.lineTo(-0.3 * s, 0.9 * s); sh.lineTo(-0.3 * s, 1.5 * s); sh.lineTo(-0.75 * s, 1.5 * s); sh.closePath();
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); // points toward -z (forward)
  return g;
}
let _bc: THREE.Texture | null = null;
/** red and cream fairground stripes wrapping the mushroom cap */
function bumperCapTex() {
  return (_bc ??= canvasTex(256, 64, (g, w, h) => {
    for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? '#f3e6c4' : '#d8402f'; g.fillRect((i * w) / 12, 0, w / 12 + 1, h); }
    g.fillStyle = '#8f2318'; g.fillRect(0, h - 8, w, 8);
  }));
}
let _bt: THREE.Texture | null = null;
function bumperTopTex() {
  return (_bt ??= canvasTex(128, 128, (g) => {
    g.translate(64, 64); g.fillStyle = '#b5713c'; g.beginPath(); g.arc(0, 0, 62, 0, 7); g.fill();
    g.fillStyle = '#f3e6c4'; g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 24 : 56; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
    g.fillStyle = '#141a3a'; g.beginPath(); g.moveTo(0, -40); g.lineTo(22, -6); g.lineTo(8, -6); g.lineTo(8, 26); g.lineTo(-8, 26); g.lineTo(-8, -6); g.lineTo(-22, -6); g.closePath(); g.fill();
  }));
}
/** curling breaker: u across the width, v up the face and over the lip. Faces -z (direction of travel). */
function waveGeometry(): THREE.BufferGeometry {
  const U = 28, V = 14, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const prof = (t: number): [number, number] => {
    // (forward, up): trailing slope -> crest -> lip curling forward and down
    if (t < 0.55) { const k = t / 0.55; return [-2.6 + k * 2.4, Math.pow(k, 1.6) * 2.5]; }
    const a = ((t - 0.55) / 0.45) * Math.PI * 1.05;
    return [-0.2 + Math.sin(a) * 1.15, 2.5 - (1 - Math.cos(a)) * 0.62];
  };
  for (let i = 0; i <= U; i++) {
    const u = i / U, s = u * 2 - 1, taper = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 5)), 0.5);
    for (let j = 0; j <= V; j++) { const v = j / V, [f, h] = prof(v); pos.push(s * WAVE.halfW, h * (0.35 + 0.65 * taper), -f * (0.6 + 0.4 * taper)); uv.push(u, v); }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const a = i * (V + 1) + j, b = a + V + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
