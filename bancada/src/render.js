import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Renders the scene into a small target and blows it up with nearest filtering,
// ordered dithering and 5-bit colour, like a late-90s console. Can be turned off.
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05060a);
    this.scene.fog = new THREE.Fog(0x07080d, 70, 150);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.8;
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 400);
    this.retro = true;
    this.targetH = 400;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture }, res: { value: new THREE.Vector2(4, 4) }, flash: { value: 0 }, flashCol: { value: new THREE.Color(1, 1, 1) },
        aberr: { value: 0 }, impact: { value: 0 }, center: { value: new THREE.Vector2(0.5, 0.5) }, impactCol: { value: new THREE.Color(1, 1, 1) }, time: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 res; uniform float flash; uniform vec3 flashCol; varying vec2 vUv;
        uniform float aberr; uniform float impact; uniform vec2 center; uniform vec3 impactCol; uniform float time;
        vec3 grab(vec2 px){ return texture2D(tDiffuse, (px+.5)/res).rgb; }
        float bayer(vec2 p){ int x = int(mod(p.x,4.)); int y = int(mod(p.y,4.));
          int i = x + y*4; float m[16];
          m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
          for(int k=0;k<16;k++){ if(k==i) return m[k]/16.; } return 0.; }
        void main(){
          vec2 px = floor(vUv*res);
          vec3 c = grab(px);
          // big hits: colour fringes pushed out from the point of impact
          if (aberr > 0.05) {
            vec2 dir = (vUv - center); float l = length(dir) + 1e-4; vec2 o = dir / l * aberr * (0.4 + l * 1.6);
            c = vec3(grab(floor((vUv)*res + o)).r, c.g, grab(floor((vUv)*res - o)).b);
          }
          c = toneMapping(c);
          c = sRGBTransferOETF(vec4(c, 1.)).rgb;
          c = mix(c, flashCol, flash);
          // impact frame: a couple of frames of high-contrast speed lines around the hit
          if (impact > 0.001) {
            vec2 q = (vUv - center) * vec2(res.x / res.y, 1.);
            float a = atan(q.y, q.x); float r = length(q);
            float lines = step(0.72, fract(sin(floor(a * 40.) * 91.7 + floor(time * 30.)) * 43758.5));
            float ring = smoothstep(0.12, 0.3, r);
            float lum = dot(c, vec3(.299, .587, .114));
            vec3 ink = mix(vec3(0.04), impactCol, step(0.45, lum));
            c = mix(c, ink, impact * 0.85);
            c = mix(c, vec3(1.), lines * ring * impact);
          }
          float d = bayer(px) - .5;
          c = floor(c*31. + d*0.9 + .5)/31.;
          vec2 q = vUv - .5; c *= 1. - dot(q,q)*.55;
          gl_FragColor = vec4(c,1.);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
    this.flash = 0; this.aberr = 0; this.impact = 0; this.time = 0;
    this.baseFov = 36;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    // keep the whole pitch in frame on tall screens
    this.baseFov = w / h < 1.3 ? 36 + (1.3 - w / h) * 34 : 36;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    if (this.retro) {
      const th = Math.min(this.targetH, h); const tw = Math.round(th * w / h);
      this.r.setPixelRatio(1); this.r.setSize(w, h, false);
      this.rt.setSize(tw, th); this.postMat.uniforms.res.value.set(tw, th);
    } else {
      this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(w, h, false);
    }
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
  }
  setRetro(on) { this.retro = on; this.resize(); }
  // a hit: colour split, and optionally an impact frame centred on the screen point c (0..1)
  kick(aberr, impact = 0, c = null, team = -1) {
    this.aberr = Math.max(this.aberr, aberr * 5); this.impact = Math.max(this.impact, impact);
    const u = this.postMat.uniforms;
    if (c) u.center.value.set(clamp01(c.x), clamp01(c.y)); else u.center.value.set(0.5, 0.5);
    u.impactCol.value.setHex(team === 0 ? 0xffb070 : team === 1 ? 0x90c4ff : 0xffffff);
  }
  render(dt) {
    this.flash = Math.max(0, this.flash - dt * 4);
    this.aberr = Math.max(0, this.aberr - dt * 14); this.impact = Math.max(0, this.impact - dt * 6.5); this.time += dt;
    if (this.retro) {
      this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.camera);
      const u = this.postMat.uniforms; u.flash.value = this.flash * 0.6; u.aberr.value = this.aberr; u.impact.value = Math.min(1, this.impact); u.time.value = this.time;
      this.r.setRenderTarget(null); this.r.render(this.postScene, this.postCam);
    } else {
      this.r.setRenderTarget(null); this.r.render(this.scene, this.camera);
    }
  }
}
