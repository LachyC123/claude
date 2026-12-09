// Collision debug view: every shared solid drawn as a flat box coloured by kind. Also the pass-1 graybox world.
import * as THREE from 'three';
import { CAPTURE, LADDERS, SOLIDS, groundAt } from '../shared/arena';
import { NAV } from '../shared/nav';

const COLORS: Record<string, number> = { deck: 0xb9b3a2, poolfloor: 0x6fb3b0, poolramp: 0x7cbdb8, island: 0xd9c79c, islandtier: 0xc9b78c, poolstep: 0x8fcabd, balcony: 0xa9a9b5, springboard: 0xe6c23a, stairs: 0x9a9aa8, rail: 0x333a66, gate: 0xffffff, glassroof: 0x9fd6d8 };
export function collisionDebug(withNav = false): THREE.Group {
  const g = new THREE.Group();
  for (const s of SOLIDS) {
    if (s.kind === 'skywall') continue;
    const tall = s.y1 > 9, y1 = tall ? 5 : s.y1, y0 = Math.max(s.y0, -3.2);
    const col = COLORS[s.kind] ?? (0x6a6f9a + ((s.kind.length * 2654435) & 0x3f3f3f));
    const mat = new THREE.MeshLambertMaterial({ color: col, transparent: s.kind === 'glassroof' || s.gate !== undefined, opacity: s.gate !== undefined ? 0.3 : s.kind === 'glassroof' ? 0.15 : 1 });
    let geo: THREE.BufferGeometry = new THREE.BoxGeometry(s.x1 - s.x0, y1 - y0, s.z1 - s.z0);
    const m = new THREE.Mesh(geo, mat); m.position.set((s.x0 + s.x1) / 2, (y0 + y1) / 2, (s.z0 + s.z1) / 2);
    if (s.slope) {
      // shear the top face to the slope
      const p = geo.getAttribute('position') as THREE.BufferAttribute, h = y1 - y0;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { const t = s.slope.axis === 'x' ? p.getX(i) / (s.x1 - s.x0) + 0.5 : p.getZ(i) / (s.z1 - s.z0) + 0.5; p.setY(i, s.slope.a + (s.slope.b - s.slope.a) * t - y0 - h / 2); }
      geo.computeVertexNormals();
    }
    m.receiveShadow = true; m.castShadow = s.kind !== 'deck';
    g.add(m);
  }
  for (const l of LADDERS) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, l.y1 - l.y0, l.z1 - l.z0), new THREE.MeshBasicMaterial({ color: 0xffe066 })); m.position.set(l.side < 0 ? l.x0 + 0.1 : l.x1 - 0.1, (l.y0 + l.y1) / 2, (l.z0 + l.z1) / 2); g.add(m); }
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2, x = CAPTURE.x + Math.cos(a) * CAPTURE.r, z = CAPTURE.z + Math.sin(a) * CAPTURE.r; pts.push(new THREE.Vector3(x, groundAt(x, z, 0.5) + 0.08, z)); }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd34a })));
  if (withNav) {
    const lp: THREE.Vector3[] = [];
    for (const n of NAV) for (const l of n.links) lp.push(new THREE.Vector3(n.x, n.y + 0.3, n.z), new THREE.Vector3(NAV[l.to].x, NAV[l.to].y + 0.3, NAV[l.to].z));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: 0x66ff99 })));
  }
  return g;
}

export interface WorldState { time: number; dt: number; scores: [number, number]; owner: number; capTeam: number; capProg: number; n0: number; n1: number; overtime: boolean; unlocked: boolean; timeLeft: number }
export class GrayWorld {
  readonly group = new THREE.Group();
  constructor(_r: THREE.WebGLRenderer, scene: THREE.Scene, _q: number) {
    scene.background = new THREE.Color(0x1a2350);
    scene.add(new THREE.HemisphereLight(0xaab8ff, 0x553344, 1.6));
    const d = new THREE.DirectionalLight(0xffd0a0, 1.4); d.position.set(-20, 30, 25); scene.add(d);
    this.group.add(collisionDebug(true)); scene.add(this.group);
  }
  update(_s: WorldState, _c: THREE.Camera) {}
  springboard(_p: number) {}
  setQuality(_q: number) {}
  dispose() {}
}
