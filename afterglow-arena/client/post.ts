// Full-screen ink pass: navy outlines from depth discontinuities + a gentle painted grade.
import * as THREE from 'three';

export class InkPost {
  enabled = true;
  private rt: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh; private qs = new THREE.Scene(); private qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer) {
    this.rt = this.make(4, 4);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uPx: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 300 }, uInk: { value: new THREE.Color(0x0e1330) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uPx; uniform float uNear,uFar; uniform vec3 uInk;
        float lin(vec2 uv){ float d=texture2D(tDepth,uv).x; float z=d*2.0-1.0; return 2.0*uNear*uFar/(uFar+uNear-z*(uFar-uNear)); }
        void main(){ vec4 c=texture2D(tColor,vUv); float d=lin(vUv);
          float w=1.3; float l=lin(vUv-vec2(uPx.x*w,0.0)), r=lin(vUv+vec2(uPx.x*w,0.0)), u=lin(vUv+vec2(0.0,uPx.y*w)), b=lin(vUv-vec2(0.0,uPx.y*w));
          float lap=abs(l+r-2.0*d)+abs(u+b-2.0*d);            // second derivative: ignores smooth slopes, catches silhouettes
          float e=smoothstep(0.012,0.05,lap/d)*smoothstep(120.0,40.0,d);
          vec3 col=mix(c.rgb,uInk,e*0.9);
          vec2 q=vUv-0.5; col*=1.0-dot(q,q)*0.55;                // vignette
          gl_FragColor=vec4(col,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false; this.qs.add(this.quad);
  }
  private make(w: number, h: number) {
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h) });
    rt.depthTexture!.type = THREE.UnsignedIntType;
    return rt;
  }
  setSize(w: number, h: number) { this.rt.dispose(); this.rt = this.make(w, h); this.mat.uniforms.uPx.value.set(1 / w, 1 / h); }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (!this.enabled) { this.r.setRenderTarget(null); this.r.render(scene, cam); return; }
    this.r.setRenderTarget(this.rt); this.r.render(scene, cam);
    this.r.setRenderTarget(null);
    const u = this.mat.uniforms; u.tColor.value = this.rt.texture; u.tDepth.value = this.rt.depthTexture; u.uNear.value = cam.near; u.uFar.value = cam.far;
    this.r.render(this.qs, this.qc);
  }
}
