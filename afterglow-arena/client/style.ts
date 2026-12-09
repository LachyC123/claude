// Shared look: palette, toon materials with painted gradient ramps, seeded canvas texture helpers.
import * as THREE from 'three';

export const PAL = {
  navy: 0x141a3a, navyDeep: 0x0c1028, cream: 0xf3e6c4, creamDark: 0xd9c79c,
  copper: 0xb5713c, verdigris: 0x5fae9a, teal: 0x4f9d98, tealDark: 0x2f6f73, tealPale: 0x8fcabd,
  burgundy: 0x6a2337, burgundyDeep: 0x451628, coral: 0xe8755a, mustard: 0xd9a441, brass: 0xd8a93b,
  sky: 0x2b3a78, dusk: 0xf29b6b, glass: 0x9fd6d8, wood: 0x8a5a3c, concrete: 0x9aa0a8, water: 0x37e0e6,
};
export const css = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** deterministic rng so every client paints identical textures */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

let ramp3: THREE.DataTexture | null = null, ramp2: THREE.DataTexture | null = null;
function ramp(steps: number[]): THREE.DataTexture {
  const d = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; });
  const t = new THREE.DataTexture(d, steps.length, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
}
/** painted cel shading: burgundy-leaning shadow band, body, highlight */
export function toon(color: number, opts: Partial<THREE.MeshToonMaterialParameters> = {}): THREE.MeshToonMaterial {
  ramp3 ??= ramp([95, 170, 255, 255]);
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp3, ...opts });
}
export function toonSoft(color: number, opts: Partial<THREE.MeshToonMaterialParameters> = {}): THREE.MeshToonMaterial {
  ramp2 ??= ramp([140, 255]);
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp2, ...opts });
}

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** inverted-hull outline for a mesh: the navy ink line of the cabinet-art look (or a team colour on characters) */
export function outlineMat(color = PAL.navy, thickness = 0.03): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uThick: { value: thickness } },
    vertexShader: `uniform float uThick; void main(){ vec4 mv = modelViewMatrix * vec4(position + normalize(normal) * uThick, 1.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }`,
    side: THREE.BackSide,
  });
}
export function addOutline(mesh: THREE.Mesh, mat: THREE.ShaderMaterial): THREE.Mesh {
  const o = new THREE.Mesh(mesh.geometry, mat);
  o.name = 'outline'; o.raycast = () => {};
  mesh.add(o);
  return o;
}
