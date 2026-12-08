import * as THREE from 'three';

// Neon arena: sky dome, glowing grid floor, stars and a skyline of towers.
export function buildWorld(scene) {
  const env = new THREE.Group(); scene.add(env);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){ float h = normalize(vP).y;
        vec3 top = vec3(0.012,0.008,0.045), mid = vec3(0.16,0.03,0.26), hor = vec3(0.95,0.22,0.55);
        vec3 c = mix(mid, top, smoothstep(0.0,0.55,h));
        c = mix(c, hor, pow(1.0 - clamp(abs(h),0.0,1.0), 9.0) * 0.85);
        if (h < 0.0) c = mix(c, vec3(0.02,0.01,0.05), smoothstep(0.0,-0.08,h));
        gl_FragColor = vec4(c,1.0); }`,
  }));
  env.add(sky);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.ShaderMaterial({
    fog: false,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW;
      void main(){ vec2 c = vW.xz / 3.0; vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
        float line = 1.0 - min(min(g.x, g.y), 1.0); float d = length(vW.xz);
        vec3 base = vec3(0.03,0.012,0.07); vec3 lc = mix(vec3(0.1,0.9,1.0), vec3(1.0,0.2,0.7), smoothstep(10.0,90.0,d));
        vec3 col = base + lc * line * exp(-d * 0.022) * 1.2;
        col = mix(col, vec3(0.5,0.1,0.35), smoothstep(60.0,420.0,d) * 0.7);
        gl_FragColor = vec4(col,1.0); }`,
  }));
  floor.rotation.x = -Math.PI / 2; env.add(floor);

  const n = 700, sp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * 6.283, y = 0.06 + Math.random() * 0.94, r = Math.sqrt(1 - y * y);
    sp[i * 3] = Math.cos(th) * r * 400; sp[i * 3 + 1] = y * 400; sp[i * 3 + 2] = Math.sin(th) * r * 400;
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  env.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));

  const box = new THREE.BoxGeometry(1, 1, 1), edges = new THREE.EdgesGeometry(box);
  const dark = new THREE.MeshBasicMaterial({ color: 0x0a0418, fog: false });
  const neon = [0x29e6ff, 0xff3da0, 0x9a5cff].map((c) => new THREE.LineBasicMaterial({ color: c, fog: false }));
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * 6.283 + Math.random() * 0.1, r = 85 + Math.random() * 70;
    const w = 6 + Math.random() * 10, h = 14 + Math.random() * 60;
    const t = new THREE.Mesh(box, dark); t.scale.set(w, h, w); t.position.set(Math.sin(a) * r, h / 2, -Math.cos(a) * r); t.rotation.y = a;
    const l = new THREE.LineSegments(edges, neon[i % 3]); t.add(l); env.add(t);
  }
  return env;
}
