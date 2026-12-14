import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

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
    this.scene.background = new THREE.Color(0x0e1216);
    this.scene.fog = new THREE.Fog(0x0e1216, 55, 120);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.8;
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 300);
    this.retro = true;
    this.targetH = 400;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, res: { value: new THREE.Vector2(4, 4) }, flash: { value: 0 }, flashCol: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 res; uniform float flash; uniform vec3 flashCol; varying vec2 vUv;
        float bayer(vec2 p){ int x = int(mod(p.x,4.)); int y = int(mod(p.y,4.));
          int i = x + y*4; float m[16];
          m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
          for(int k=0;k<16;k++){ if(k==i) return m[k]/16.; } return 0.; }
        void main(){
          vec2 px = floor(vUv*res);
          vec3 c = texture2D(tDiffuse, (px+.5)/res).rgb;
          c = toneMapping(c);
          c = sRGBTransferOETF(vec4(c, 1.)).rgb;
          c = mix(c, flashCol, flash);
          float d = bayer(px) - .5;
          c = floor(c*31. + d*0.9 + .5)/31.;
          vec2 q = vUv - .5; c *= 1. - dot(q,q)*.55;
          gl_FragColor = vec4(c,1.);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
    this.flash = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    // keep the whole pitch in frame on tall screens
    this.camera.fov = w / h < 1.3 ? 36 + (1.3 - w / h) * 34 : 36;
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
  render(dt) {
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.retro) {
      this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.camera);
      this.r.setRenderTarget(null); this.postMat.uniforms.flash.value = this.flash * 0.6; this.r.render(this.postScene, this.postCam);
    } else {
      this.r.setRenderTarget(null); this.r.render(this.scene, this.camera);
    }
  }
}
