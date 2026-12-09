// Static dressing for THE LAST LIDO. Every prop is placed from shared/arena.ts solids, so art == collision.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARCADE, BALCONY, BOARD, CABINS, HUT, LADDERS, POOL, SOLIDS, WORLD, groundAt, topAt, type Solid } from '../shared/arena';
import { TEAM_COLORS, TEAM_NAMES } from '../shared/ops';
import { PAL, outlineMat, rng, toon, toonSoft } from './style';
import {
  Atlas, FONT, drawScreen, drawSign, mixc, texBrick, texCarpet, texClapboard, texConcrete, texCopper, texCoping, texFence, texLockers,
  texMosaic, texMosaicSmall, texPaving, texPlanks, texPlaster, texPoolFloor, texSideArt, texSlate, texStripes, texWallTile, type UV,
} from './lido_tex';

// ------------------------------------------------------------------ batching
export class Batcher {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private outl: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, mat: THREE.Material, m?: THREE.Matrix4, outline = false) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups(); g.morphAttributes = {};
    if (m) g.applyMatrix4(m);
    let list = this.map.get(mat); if (!list) this.map.set(mat, (list = []));
    list.push(g);
    if (outline) this.outl.push(g);
  }
  build(parent: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.map) {
      const geo = mergeGeometries(list, false); if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !mat.userData.noCast && !mat.transparent; mesh.receiveShadow = !mat.userData.noRecv;
      mesh.renderOrder = mat.userData.order ?? 0;
      mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
      parent.add(mesh); out.push(mesh);
    }
    if (this.outl.length) {
      // ink outline for hero props: weld + smooth normals so the inverted hull has no cracks
      let g = mergeGeometries(this.outl.map((q) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', q.attributes.position.clone()); return c; }), false)!;
      g = mergeVertices(g, 1e-3); g.computeVertexNormals();
      const o = new THREE.Mesh(g, outlineMat(PAL.navyDeep, 0.03));
      o.matrixAutoUpdate = false; o.frustumCulled = false; parent.add(o); out.push(o);
    }
    for (const l of this.map.values()) for (const g of l) g.dispose();
    this.map.clear(); this.outl = [];
    return out;
  }
}

export function M(x: number, y: number, z: number, ry = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
}
export function ME(x: number, y: number, z: number, rx: number, ry: number, rz: number, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
}

/** box with world-scaled UVs (tu, tv metres per texture repeat) */
export function box(w: number, h: number, d: number, tu = 1, tv = tu): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, (uv.getX(k) * dims[f][0]) / tu, (uv.getY(k) * dims[f][1]) / tv); }
  return g;
}
export function quad(w: number, h: number, uv?: UV): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (uv) { const a = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < 4; i++) a.setXY(i, uv.u0 + a.getX(i) * (uv.u1 - uv.u0), uv.v0 + a.getY(i) * (uv.v1 - uv.v0)); }
  return g;
}
/** flat horizontal rectangle with world-space UVs */
export function topPlane(x0: number, x1: number, z0: number, z1: number, y: number, tu = 1, tv = tu, y1 = y): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // y at z0 = y, y at z1 = y1 (lets the ramp share this helper)
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, y, z0, x0, y1, z1, x1, y1, z1, x0, y, z0, x1, y1, z1, x1, y, z0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([x0 / tu, -z0 / tv, x0 / tu, -z1 / tv, x1 / tu, -z1 / tv, x0 / tu, -z0 / tv, x1 / tu, -z1 / tv, x1 / tu, -z0 / tv]), 2));
  g.computeVertexNormals();
  return g;
}
export function rrShape(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
  r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r); s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d); s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
/** vertical prism from a plan shape (shape y -> world -z ... flipped so shape y = +z), base at y=0 */
export function prism(shape: THREE.Shape, h: number, bevel = 0, seg = 8): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: seg });
  g.rotateX(-Math.PI / 2); g.scale(1, 1, -1); g.translate(0, bevel, 0);
  flip(g);
  return g;
}
function flip(g: THREE.BufferGeometry) {
  // scale(-1) mirrored the winding; swap two verts of each tri
  const p = g.attributes.position as THREE.BufferAttribute, u = g.attributes.uv as THREE.BufferAttribute | undefined;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i); p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)); p.setXYZ(i + 1, ax, ay, az);
    if (u) { const ux = u.getX(i), uy = u.getY(i); u.setXY(i, u.getX(i + 1), u.getY(i + 1)); u.setXY(i + 1, ux, uy); }
  }
  g.computeVertexNormals();
}
export function bevelBox(w: number, h: number, d: number, r = 0.08, bevel = 0.03): THREE.BufferGeometry { return prism(rrShape(w, d, r), h, bevel, 4); }
/** profile (z,y) extruded along x by `width`; front is +z */
export function profileX(pts: [number, number][], width: number): THREE.BufferGeometry {
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2); g.rotateY(-Math.PI / 2);
  return g;
}
export function splitGroups(g: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const gr of g.groups) {
    const o = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) {
      const a = g.attributes[k] as THREE.BufferAttribute; if (!a) continue;
      o.setAttribute(k, new THREE.BufferAttribute((a.array as Float32Array).slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
    }
    out[gr.materialIndex ?? 0] = o;
  }
  return out;
}
export function tube(pts: THREE.Vector3[], r: number, seg = 16, radial = 6, tension = 0.5): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', tension), seg, r, radial, false);
}
export function cylBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6, r2 = r): THREE.BufferGeometry {
  const d = b.clone().sub(a), l = d.length();
  const g = new THREE.CylinderGeometry(r2, r, l, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ context
export interface AwningDef { x: number; y: number; z: number; ox: number; oz: number; width: number; out: number; drop: number; c1: number; c2: number }
export interface BuntDef { a: THREE.Vector3; b: THREE.Vector3; sag: number }
export interface GlowDef { x: number; y: number; z: number; size: number; color: number; mode?: number; phase?: number }
export interface LampDef { x: number; y: number; z: number; color: number; intensity: number; dist: number }

export function makeMats(atlas: Atlas) {
  const floor = (m: THREE.Material) => { m.userData.noCast = true; return m; };
  const over = <T extends THREE.Material>(m: T, o = 1) => { m.polygonOffset = true; m.polygonOffsetFactor = -o; m.polygonOffsetUnits = -o * 2; m.userData.noCast = true; return m; };
  const teamTint = (t: number) => mixc(mixc(TEAM_COLORS[t], 0xd9c79c, 0.45), 0x556070, 0.25);
  const m = {
    paving: floor(toonSoft(0xffffff, { map: texPaving() })),
    pool: floor(toonSoft(0xffffff, { map: texPoolFloor(POOL.x1 - POOL.x0, POOL.z1 - POOL.z0, (POOL.rampZ - POOL.z0) / (POOL.z1 - POOL.z0)) })),
    poolWall: toonSoft(0xffffff, { map: texWallTile() }),
    coping: over(toonSoft(0xffffff, { map: texCoping() })),
    planks: toonSoft(0xffffff, { map: texPlanks() }),
    planksOver: over(toonSoft(0xffffff, { map: texPlanks(33, 0x9a8a72) })),
    carpet: over(toonSoft(0xffffff, { map: texCarpet() })),
    plaster: toonSoft(0xffffff, { map: texPlaster() }),
    plasterWarm: toonSoft(0xffffff, { map: texPlaster(52, 0xe2c79a, 0x7a3a34) }),
    render: toonSoft(0xffffff, { map: texPlaster(53, 0xbdb39c, 0x8f8a82) }),
    brick: toonSoft(0xffffff, { map: texBrick() }),
    stripeA: toonSoft(0xffffff, { map: texStripes(0x3f6fae, 0xe6dfcc, 1) }),
    stripeB: toonSoft(0xffffff, { map: texStripes(0xb8483e, 0xe6dfcc, 2) }),
    fence: toonSoft(0xffffff, { map: texFence() }),
    hut: [toonSoft(0xffffff, { map: texClapboard(teamTint(0), 3) }), toonSoft(0xffffff, { map: texClapboard(teamTint(1), 4) })],
    hutFloor: [over(toonSoft(mixc(TEAM_COLORS[0], 0x8a8a90, 0.6), { map: texPaving() })), over(toonSoft(mixc(TEAM_COLORS[1], 0x8a8a90, 0.6), { map: texPaving() }))],
    teamTrim: [toon(mixc(TEAM_COLORS[0], 0x30344a, 0.15)), toon(mixc(TEAM_COLORS[1], 0x30344a, 0.15))],
    lockers: toonSoft(0xffffff, { map: texLockers() }),
    concrete: toonSoft(0xffffff, { map: texConcrete() }),
    concretePale: toonSoft(0xffffff, { map: texConcrete(92, 0xb4b6b4) }),
    copper: toon(0xffffff, { map: texCopper() }),
    mosaic: over(toonSoft(0xffffff, { map: texMosaic() })),
    mosaicSm: toonSoft(0xffffff, { map: texMosaicSmall() }),
    slate: toonSoft(0xffffff, { map: texSlate() }),
    sideArt: [0, 1, 2].map((i) => toonSoft(0xffffff, { map: texSideArt(i) })),
    cabBody: [toon(0x2a3358), toon(0x53283a), toon(0x24484c)],
    cream: toon(PAL.cream), creamDark: toon(PAL.creamDark), navy: toon(0x1c2448), iron: toon(0x232a3c),
    steel: toon(0x9aa6ae), brass: toon(PAL.brass), burgundy: toon(PAL.burgundy), teal: toon(PAL.teal), tealDark: toon(PAL.tealDark),
    wood: toon(0x7a5640), woodDark: toon(0x4d3a38), yellow: toon(0xe0b53a), coral: toon(mixc(PAL.coral, 0x9a7a70, 0.3)),
    plant: toon(0x3f6a58), plantDark: toon(0x2a4a48), rubber: toon(0x2a2c3a), white: toon(0xe8e4d8),
    dune: new THREE.MeshBasicMaterial({ color: 0x0d1428 }),
    sign: over(toonSoft(0xffffff, { map: atlas.tex, transparent: false }), 2),
    signGlow: over(new THREE.MeshBasicMaterial({ map: atlas.tex }), 2),
    sand: floor(toonSoft(0x8f8a86, { map: texConcrete(93, 0xa59c8c) })),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xffe6b8 }),
    glass: new THREE.MeshBasicMaterial({ color: 0xa8d8dc, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
    glassWarm: new THREE.MeshBasicMaterial({ color: 0xffc890, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
  };
  m.glass.userData.order = 5; m.glassWarm.userData.order = 5;
  m.signGlow.userData.noRecv = true; m.lampGlow.userData.noRecv = true; m.lampGlow.userData.noCast = true; m.dune.userData.noCast = true;
  return m;
}
export type Mats = ReturnType<typeof makeMats>;

export interface Ctx {
  b: Batcher; m: Mats; atlas: Atlas;
  posts: THREE.Matrix4[]; awnings: AwningDef[]; bunting: BuntDef[]; glow: GlowDef[]; lamps: LampDef[];
  board: { x: number; y: number; z: number; w: number; h: number } | null;
}

const kinds = (k: string) => SOLIDS.filter((s) => s.kind === k);
const cx = (s: Solid) => (s.x0 + s.x1) / 2, cz = (s: Solid) => (s.z0 + s.z1) / 2, sw = (s: Solid) => s.x1 - s.x0, sd = (s: Solid) => s.z1 - s.z0, sh = (s: Solid) => s.y1 - s.y0;
function solidBox(c: Ctx, s: Solid, mat: THREE.Material, tu = 1, tv = tu, y0 = s.y0, y1 = s.y1, outline = false) {
  c.b.add(box(sw(s), y1 - y0, sd(s), tu, tv), mat, M(cx(s), (y0 + y1) / 2, cz(s)), outline);
}
/** place a +z-facing quad on a wall: position + outward normal in xz */
function decal(c: Ctx, uv: UV, w: number, h: number, x: number, y: number, z: number, nx: number, nz: number, glow = false, lift = 0.02) {
  c.b.add(quad(w, h, uv), glow ? c.m.signGlow : c.m.sign, M(x + nx * lift, y, z + nz * lift, Math.atan2(nx, nz)));
}
function floorDecal(c: Ctx, uv: UV, w: number, h: number, x: number, y: number, z: number, ry = 0) {
  const g = quad(w, h, uv); g.rotateX(-Math.PI / 2);
  c.b.add(g, c.m.sign, M(x, y + 0.02, z, ry));
}
const sign = (c: Ctx, text: string, w: number, h: number, bg: number, fg: number, o: Parameters<typeof drawSign>[6] = {}) => c.atlas.add(w, h, (g) => drawSign(g, w, h, text, bg, fg, o));

// ------------------------------------------------------------------ build everything static
export function buildStatic(c: Ctx) {
  ground(c); pool(c); island(c); balcony(c); arcade(c); cabins(c); huts(c); promenade(c); perimeter(c);
}

function ground(c: Ctx) {
  const { b, m } = c;
  for (const s of kinds('deck')) b.add(topPlane(s.x0, s.x1, s.z0, s.z1, s.y1, 2), m.paving);
  b.add(topPlane(ARCADE.x0, ARCADE.x1, ARCADE.z0, ARCADE.z1, 0.012, 2.5), m.carpet);
  b.add(topPlane(CABINS.x0, CABINS.x1, CABINS.z0, CABINS.z1, 0.012, 2), m.planksOver);
  for (const t of [0, 1]) { const f = t ? -1 : 1; b.add(topPlane(Math.min(HUT.x0 * f, HUT.x1 * f), Math.max(HUT.x0 * f, HUT.x1 * f), HUT.z0, HUT.z1, 0.012, 2), m.hutFloor[t]); }
}

function pool(c: Ctx) {
  const { b, m } = c, P = POOL, W = P.x1 - P.x0, L = P.z1 - P.z0;
  // floor + ramp share one authored plan texture
  const fl = (z0: number, z1: number, y0: number, y1: number) => {
    const g = topPlane(P.x0, P.x1, z0, z1, y0, 1, 1, y1), uv = g.attributes.uv as THREE.BufferAttribute, p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) - P.x0) / W, 1 - (p.getZ(i) - P.z0) / L);
    b.add(g, m.pool);
  };
  fl(P.z0, P.rampZ, P.deepY, P.deepY); fl(P.rampZ, P.z1, P.deepY, 0);
  // walls: v=1 at the coping, texture is 2.4 m tall
  const wall = (pts: number[]) => { // pts: x,y,z quads (4 verts each, CCW seen from inside the pool)
    const pos: number[] = [], uv: number[] = [];
    for (let i = 0; i < pts.length; i += 12) {
      const q = [0, 1, 2, 0, 2, 3];
      for (const k of q) { const x = pts[i + k * 3], y = pts[i + k * 3 + 1], z = pts[i + k * 3 + 2]; pos.push(x, y, z); uv.push((x + z) / 2.4, 1 + y / 2.4); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
    b.add(g, m.poolWall);
  };
  const dY = P.deepY;
  wall([P.x0, dY, P.z0, P.x1, dY, P.z0, P.x1, 0, P.z0, P.x0, 0, P.z0]);
  for (const x of [P.x0, P.x1]) {
    const f = x < 0;
    const a = [x, dY, f ? P.rampZ : P.z0, x, dY, f ? P.z0 : P.rampZ, x, 0, f ? P.z0 : P.rampZ, x, 0, f ? P.rampZ : P.z0];
    const r = f ? [x, 0, P.z1, x, dY, P.rampZ, x, 0, P.rampZ, x, 0, P.rampZ] : [x, dY, P.rampZ, x, 0, P.z1, x, 0, P.rampZ, x, 0, P.rampZ];
    wall(a); wall(r);
  }
  for (const s of kinds('poolstep')) solidBox(c, s, m.poolWall, 2.4, 2.4, Math.max(s.y0, dY - 0.01));
  // darker coping edge around the rim
  const cw = 0.55, strip = (x0: number, x1: number, z0: number, z1: number, alongZ: boolean) => {
    const g = topPlane(x0, x1, z0, z1, 0.014), uv = g.attributes.uv as THREE.BufferAttribute, p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      // v=1 is the pool-side edge (where the chips are drawn)
      if (alongZ) uv.setXY(i, z / 2.2, x0 < 0 ? (x - x0) / cw : 1 - (x - x0) / cw); else uv.setXY(i, x / 2.2, z0 < 0 ? (z - z0) / cw : 1 - (z - z0) / cw);
    }
    b.add(g, m.coping);
  };
  strip(P.x0 - cw, P.x0, P.z0 - cw, P.z1, true); strip(P.x1, P.x1 + cw, P.z0 - cw, P.z1, true); strip(P.x0, P.x1, P.z0 - cw, P.z0, false);
  // painted markings on the deck
  const nd = sign(c, 'NO DIVING', 256, 48, 0x8f8a82, PAL.burgundy, { worn: 1.4, border: 0x8f8a82 });
  const d24 = sign(c, '2.4m', 128, 48, PAL.creamDark, PAL.navy, { worn: 1 }), d12 = sign(c, '1.2m', 128, 48, PAL.creamDark, PAL.navy, { worn: 1 });
  for (const f of [-1, 1]) {
    const x = f * (P.x1 + cw + 0.55);
    floorDecal(c, nd, 2.6, 0.5, x, 0, P.rampZ + (P.z1 - P.rampZ) * 0.8, f * Math.PI / 2);
    floorDecal(c, d24, 1.1, 0.42, x, 0, P.z0 + 3.2, f * Math.PI / 2);
    floorDecal(c, d12, 1.1, 0.42, x, 0, P.rampZ + (P.z1 - P.rampZ) * 0.5, f * Math.PI / 2);
    // wall-mounted grab rail + round wall lights along the deep sides
    const wx = f * (P.x1 - 0.09);
    for (const [za, zb] of [[P.z0 + 1.2, LADDERS[0].z0 - 0.5], [LADDERS[0].z1 + 0.6, P.rampZ + 5]]) {
      const ya = Math.min(-0.45, groundAt(0, za, 1) + 1.1), yb = Math.min(-0.45, groundAt(0, zb, 1) + 1.1);
      if (za > -9 || zb < -9.2) b.add(cylBetween(V(wx, ya, za), V(wx, yb, zb), 0.035, 5), m.steel);
    }
    for (const z of [P.z0 + 3.5, P.rampZ - 0.6, P.rampZ + 3.5]) {
      const y = Math.min(-0.7, groundAt(0, z, 1) + 1.25); if (y - groundAt(0, z, 1) < 0.5) continue;
      const g = new THREE.CylinderGeometry(0.2, 0.22, 0.06, 12); g.rotateZ(Math.PI / 2);
      b.add(g, m.steel, M(f * (P.x1 - 0.03), y, z));
      const l = new THREE.CircleGeometry(0.14, 12); b.add(l, m.lampGlow, M(f * (P.x1 - 0.07), y, z, -f * Math.PI / 2));
      c.glow.push({ x: f * (P.x1 - 0.2), y, z, size: 1.4, color: 0xbfe8d8 });
    }
  }
  for (const x of [-4.5, 4.5]) { const g = new THREE.CylinderGeometry(0.2, 0.22, 0.06, 12); g.rotateX(Math.PI / 2); b.add(g, m.steel, M(x, -1.2, P.z0 + 0.03)); c.glow.push({ x, y: -1.2, z: P.z0 + 0.2, size: 1.4, color: 0xbfe8d8 }); b.add(new THREE.CircleGeometry(0.14, 12), m.lampGlow, M(x, -1.2, P.z0 + 0.07)); }
  // curved ladders: bent handrails that arc over the coping
  for (const l of LADDERS) {
    const f = l.side, xw = f * P.x1, zc = (l.z0 + l.z1) / 2;
    for (const dz of [-0.3, 0.3]) {
      const z = zc + dz;
      b.add(tube([V(xw - f * 0.12, l.y0 + 0.15, z), V(xw - f * 0.12, -0.3, z), V(xw - f * 0.16, 0.55, z), V(xw + f * 0.1, 0.98, z), V(xw + f * 0.5, 0.8, z), V(xw + f * 0.72, 0.02, z)], 0.04, 24, 6), m.steel, undefined, true);
    }
    for (let y = l.y0 + 0.35; y < -0.1; y += 0.32) b.add(cylBetween(V(xw - f * 0.12, y, zc - 0.3), V(xw - f * 0.12, y, zc + 0.3), 0.03, 5), m.steel);
  }
  // numbered starting blocks: wedge with number plate, facing the water
  for (const s of kinds('startblock')) {
    const f = cx(s) < 0 ? 1 : -1, w = sd(s), d = sw(s), h = sh(s);
    const g = profileX([[-d / 2, 0], [d / 2, 0], [d / 2, h * 0.62], [-d / 2, h]], w);
    c.b.add(g, c.m.white, M(cx(s), 0, cz(s), f * Math.PI / 2), true);
    const top = quad(w * 0.8, d * 0.8); top.rotateX(-Math.PI / 2 + Math.atan2(h * 0.38, d));
    c.b.add(top, c.m.rubber, M(cx(s), h * 0.82, cz(s), f * Math.PI / 2));
    const n = ((s.n ?? 1) + 1) >> 1;
    const uv = c.atlas.add(48, 32, (g2) => drawSign(g2, 48, 32, String(n), PAL.navy, PAL.cream, { worn: 0.4, border: PAL.creamDark }));
    decal(c, uv, w * 0.7, h * 0.5, cx(s) + f * d / 2, h * 0.32, cz(s), f, 0);
  }
}

function island(c: Ctx) {
  const { b, m } = c;
  for (const s of [...kinds('island'), ...kinds('islandtier')]) {
    const tier = s.kind === 'islandtier', w = sw(s), d = sd(s), base = POOL.deepY - 0.02, h = s.y1 - base;
    const r = tier ? Math.min(w, d) * 0.45 : 1.25;
    const body = splitGroups(prism(rrShape(w - 0.12, d - 0.12, r), h - 0.16, 0, 10));
    b.add(body[1], m.mosaicSm, M(cx(s), base, cz(s)));
    // cream rounded coping lip
    const cop = prism(rrShape(w, d, r + 0.06), 0.2, 0.06, 10);
    b.add(cop, m.cream, M(cx(s), s.y1 - 0.2, cz(s)), true);
    // top surface
    const top = new THREE.ShapeGeometry(rrShape(w - 0.5, d - 0.5, r - 0.2), 10); top.rotateX(-Math.PI / 2);
    const uv = top.attributes.uv as THREE.BufferAttribute, p = top.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) tier ? uv.setXY(i, p.getX(i), p.getZ(i)) : uv.setXY(i, p.getX(i) / (w - 0.5) + 0.5, 0.5 - p.getZ(i) / (d - 0.5));
    b.add(top, tier ? m.mosaicSm : m.mosaic, M(cx(s), s.y1 + 0.012, cz(s)));
    if (!tier) {
      // grab rails on the island, like a paddling pool exit
      for (const dx of [-0.35, 0.35]) b.add(tube([V(s.x1 - 0.5, s.y1 - 0.02, cz(s) + dx), V(s.x1 - 0.45, s.y1 + 0.75, cz(s) + dx), V(s.x1 + 0.02, s.y1 + 0.8, cz(s) + dx), V(s.x1 + 0.1, s.y1 - 0.9, cz(s) + dx)], 0.04, 20, 6), m.steel, undefined, true);
    }
  }
}

function balcony(c: Ctx) {
  const { b, m } = c, B = BALCONY;
  for (const s of kinds('balcony')) {
    solidBox(c, s, m.concretePale, 2.5);
    // weathered fascia + drip stains
    b.add(box(sw(s) + 0.1, 0.5, 0.12, 2, 0.5), m.concrete, M(cx(s), s.y1 - 0.2, s.z1 + 0.03));
    const uv = sign(c, 'DIVING  PLATFORM', 512, 64, 0xb4b6b4, PAL.navy, { worn: 1.6, border: 0x8d8f9c });
    decal(c, uv, 6, 0.36, -5.5, s.y1 - 0.2, s.z1 + 0.09, 0, 1); decal(c, uv, 6, 0.36, 5.5, s.y1 - 0.2, s.z1 + 0.09, 0, 1);
  }
  for (const s of kinds('pillar')) {
    const r = sw(s) / 2, h = sh(s);
    b.add(new THREE.LatheGeometry([[r * 1.25, 0], [r * 1.25, 0.25], [r * 0.85, 0.4], [r * 0.8, h - 0.45], [r * 1.2, h - 0.2], [r * 1.3, h]].map(([x, y]) => new THREE.Vector2(x, y)), 10), m.concretePale, M(cx(s), 0, cz(s)));
    c.glow.push({ x: cx(s), y: h - 0.35, z: cz(s) + r + 0.2, size: 2.2, color: 0xffd9a0 });
  }
  // tubular steel railings
  for (const s of kinds('rail')) rail(c, s.x0, s.x1, s.z0, s.z1, s.y0, sh(s));
  // stairs: real steps under the collision slope, with a tubular hand rail on the open side
  for (const s of kinds('stairs')) {
    if (!s.slope) continue;
    const up = s.slope.b > s.slope.a ? 1 : -1, rise = Math.abs(s.slope.b - s.slope.a), n = Math.round(rise / 0.2), len = sw(s);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, xa = up > 0 ? s.x0 + len * t0 : s.x1 - len * t0, xb = up > 0 ? s.x0 + len * t1 : s.x1 - len * t1;
      const top = rise * (i + 0.5) / n;
      b.add(box(Math.abs(xb - xa), top, sd(s), 1.5), m.concretePale, M((xa + xb) / 2, top / 2, cz(s)));
    }
    const lo = up > 0 ? s.x0 : s.x1, hi = up > 0 ? s.x1 : s.x0;
    for (const h of [0.5, 0.95]) b.add(cylBetween(V(lo, h, s.z1 - 0.06), V(hi, rise + h, s.z1 - 0.06), 0.035, 5), m.steel);
    for (let i = 0; i <= 5; i++) { const t = i / 5; c.posts.push(M(lo + (hi - lo) * t, rise * t, s.z1 - 0.06, 0, 1, 0.95, 1)); }
  }
  for (const s of kinds('lockers')) {
    const alongX = sw(s) > sd(s);
    solidBox(c, s, m.navy, 1, 1, s.y0, s.y1, true);
    const n = Math.round((alongX ? sw(s) : sd(s)) / 0.4), uvw = n / 2;
    for (const f of [-1, 1]) {
      const g = quad(alongX ? sw(s) - 0.06 : sd(s) - 0.06, sh(s) - 0.1); const uv = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < 4; i++) uv.setX(i, uv.getX(i) * uvw);
      const mt = c.m.lockers;
      if (alongX) b.add(g, mt, M(cx(s), s.y0 + sh(s) / 2, f > 0 ? s.z1 + 0.012 : s.z0 - 0.012, f > 0 ? 0 : Math.PI));
      else b.add(g, mt, M(f > 0 ? s.x1 + 0.012 : s.x0 - 0.012, s.y0 + sh(s) / 2, cz(s), f * Math.PI / 2));
    }
  }
  // springboard stand (the plank itself is animated in lido.ts)
  const bz = BOARD.z0, by = BOARD.y;
  b.add(box(1.0, 0.5, 1.6), m.concretePale, M(0, B.y + 0.02 - 0.25 + (by - B.y) - 0.3 + 0.25, bz + 1.0));
  const roll = new THREE.CylinderGeometry(0.09, 0.09, 1.3, 8); roll.rotateZ(Math.PI / 2);
  b.add(roll, m.steel, M(0, by - 0.19, B.z1 + 0.5));
  for (const f of [-1, 1]) b.add(tube([V(f * 0.62, B.y, bz + 0.5), V(f * 0.62, B.y + 1.0, bz + 0.6), V(f * 0.62, B.y + 1.0, B.z1 + 0.9), V(f * 0.62, by - 0.1, B.z1 + 1.5)], 0.035, 16, 5), m.steel);
}

function rail(c: Ctx, x0: number, x1: number, z0: number, z1: number, y: number, h: number) {
  const alongX = x1 - x0 > z1 - z0, len = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(len / 1.3));
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  for (const t of [1, 0.52]) c.b.add(alongX ? cylBetween(V(x0, y + h * t, mz), V(x1, y + h * t, mz), 0.035, 5) : cylBetween(V(mx, y + h * t, z0), V(mx, y + h * t, z1), 0.035, 5), c.m.steel);
  for (let i = 0; i <= n; i++) c.posts.push(alongX ? M(x0 + (len * i) / n, y, mz, 0, 1, h, 1) : M(mx, y, z0 + (len * i) / n, 0, 1, h, 1));
}

// ------------------------------------------------------------------ arcade
const CAB_PROFILE: [number, number][] = [[-0.4, 0], [0.28, 0], [0.28, 0.82], [0.4, 0.9], [0.4, 1.0], [0.1, 1.07], [-0.05, 1.6], [0.22, 1.68], [0.25, 1.95], [-0.4, 2.0]];
let screenUV: UV[] = [], marqUV: UV[] = [], coinUV: UV | null = null;
function cabinet(c: Ctx, x: number, z: number, ry: number, w: number, d: number, h: number, i: number) {
  const { b, m } = c, sx = d / 0.8, syh = h / 2.0;
  const parts = splitGroups(profileX(CAB_PROFILE, w - 0.04));
  const caps = parts[0], uv = caps.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + 0.4) / 0.8, uv.getY(k) / 2);
  const mm = M(x, 0, z, ry, 1, syh, sx);
  b.add(caps, m.sideArt[i % 3], mm, true); b.add(parts[1], m.cabBody[i % 3], mm);
  // screen on the slanted face, marquee, coin door, joystick
  const P = (lz: number, ly: number, lx = 0) => new THREE.Vector3(lx, ly * syh, lz * sx).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, 0, z));
  const tilt = Math.atan2(0.15, 0.53);
  const sp = P(0.035, 1.335), sq = quad(w - 0.22, 0.48 * syh, screenUV[i % screenUV.length]);
  b.add(sq, m.signGlow, ME(sp.x, sp.y, sp.z, -tilt, ry, 0));
  const mp = P(0.25, 1.815); b.add(quad(w - 0.12, 0.22 * syh, marqUV[i % marqUV.length]), m.signGlow, ME(mp.x, mp.y, mp.z, 0.1, ry, 0));
  const cp = P(0.295, 0.42); b.add(quad(0.36, 0.5 * syh, coinUV!), m.sign, ME(cp.x, cp.y, cp.z, 0, ry, 0));
  const jp = P(0.26, 1.06, -0.12); b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 5), m.steel, M(jp.x, jp.y + 0.04, jp.z)); b.add(new THREE.SphereGeometry(0.035, 8, 6), m.burgundy, M(jp.x, jp.y + 0.11, jp.z));
  const gp = P(0.5, 1.4); c.glow.push({ x: gp.x, y: gp.y, z: gp.z, size: 2.6, color: [0x7fe0d8, 0xffb07a, 0xf3e6c4, 0xe8755a][i % 4], phase: i * 0.37 });
}

function arcade(c: Ctx) {
  const { b, m } = c, A = ARCADE, acx = (A.x0 + A.x1) / 2;
  screenUV = [0, 1, 2, 3].map((i) => c.atlas.add(64, 48, (g, w, h) => drawScreen(g, w, h, i)));
  marqUV = ['SURF KING', 'ASTRO', 'ZAP!', 'TIDE RUN'].map((t, i) => sign(c, t, 128, 28, [0xffd27a, 0xffa27a, 0x9fe8d8, 0xfff0c8][i], PAL.navy, { worn: 0.2, border: PAL.burgundyDeep }));
  coinUV = c.atlas.add(48, 64, (g, w, h) => { g.fillStyle = '#232a3c'; g.fillRect(0, 0, w, h); g.strokeStyle = '#9aa6ae'; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = '#ffb07a'; g.fillRect(12, 14, 8, 12); g.fillRect(28, 14, 8, 12); g.fillStyle = '#0c1028'; g.fillRect(14, 17, 4, 6); g.fillRect(30, 17, 4, 6); g.fillStyle = '#9aa6ae'; g.fillRect(14, 40, 20, 12); });
  const amuse = sign(c, 'AMUSEMENTS', 512, 96, PAL.cream, PAL.burgundy, { worn: 0.5, border: PAL.copper });
  const winUV = c.atlas.add(128, 160, (g, w, h) => {
    // warm arched window with silhouettes of the machines inside
    g.fillStyle = '#3a2a30'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffd9a0'); gr.addColorStop(1, '#e8905a'); g.fillStyle = gr;
    g.beginPath(); g.moveTo(8, h - 6); g.lineTo(8, 60); g.arc(w / 2, 60, w / 2 - 8, Math.PI, 0); g.lineTo(w - 8, h - 6); g.closePath(); g.fill();
    g.fillStyle = 'rgba(90,40,40,0.55)'; g.fillRect(20, 96, 26, 58); g.fillRect(56, 104, 22, 50); g.fillRect(86, 92, 24, 62); g.fillStyle = 'rgba(160,240,230,0.7)'; g.fillRect(24, 104, 18, 12); g.fillRect(90, 100, 16, 12);
    g.strokeStyle = '#232a3c'; g.lineWidth = 5; g.beginPath(); g.moveTo(w / 2, 6); g.lineTo(w / 2, h - 6); g.moveTo(8, 60); g.lineTo(w - 8, 60); g.moveTo(8, 108); g.lineTo(w - 8, 108); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(8, h - 6); g.lineTo(8, 60); g.arc(w / 2, 60, w / 2 - 8, Math.PI, 0); g.lineTo(w - 8, h - 6); g.stroke();
  });
  for (const s of kinds('arcadewall')) {
    solidBox(c, s, m.plasterWarm, 3, sh(s));
    const alongZ = sd(s) > sw(s), len = alongZ ? sd(s) : sw(s);
    // glowing arched windows on both faces of each wall run
    const n = Math.floor(len / 2.6);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      if (alongZ) { const z = s.z0 + len * t; decal(c, winUV, 1.7, 2.3, s.x1, 1.75, z, 1, 0, true); decal(c, winUV, 1.7, 2.3, s.x0, 1.75, z, -1, 0, true); c.glow.push({ x: s.x1 + 0.5, y: 2, z, size: 4.5, color: 0xffb070 }); }
      else { const x = s.x0 + len * t, out = cz(s) < (A.z0 + A.z1) / 2 ? -1 : 1; decal(c, winUV, 1.7, 2.3, x, 1.75, out < 0 ? s.z0 : s.z1, 0, out, true); decal(c, winUV, 1.7, 2.3, x, 1.75, out < 0 ? s.z1 : s.z0, 0, -out, true); }
    }
  }
  // doors: iron frames, cream AMUSEMENTS boards, striped awnings outside
  for (const s of kinds('lintel')) {
    solidBox(c, s, m.plasterWarm, 3, 3);
    const alongZ = sd(s) > sw(s), len = alongZ ? sd(s) : sw(s);
    const out = alongZ ? 1 : (cz(s) < (A.z0 + A.z1) / 2 ? -1 : 1);
    for (const e of [0, 1]) {
      const px = alongZ ? cx(s) : (e ? s.x1 : s.x0), pz = alongZ ? (e ? s.z1 : s.z0) : cz(s);
      b.add(box(alongZ ? sw(s) + 0.12 : 0.14, s.y0, alongZ ? 0.14 : sd(s) + 0.12), m.iron, M(px, s.y0 / 2, pz));
    }
    b.add(box(alongZ ? sw(s) + 0.14 : len, 0.14, alongZ ? len : sd(s) + 0.14), m.iron, M(cx(s), s.y0 + 0.02, cz(s)));
    const sy = s.y0 + (s.y1 - s.y0) * 0.52, w = Math.min(len - 0.2, 2.9), h = Math.min(0.62, sh(s) - 0.3);
    if (alongZ) { decal(c, amuse, w, h, s.x1, sy, cz(s), 1, 0, false, 0.03); decal(c, amuse, w, h, s.x0, sy, cz(s), -1, 0, false, 0.03); c.awnings.push({ x: s.x1, y: s.y0 + 0.25, z: cz(s), ox: 1, oz: 0, width: len + 0.6, out: 1.3, drop: 0.55, c1: 0xb8483e, c2: PAL.cream }); c.glow.push({ x: s.x1 - 0.2, y: 1.6, z: cz(s), size: 7, color: 0xff9a55 }); }
    else { const zf = out < 0 ? s.z0 : s.z1; decal(c, amuse, w, h, cx(s), sy, zf, 0, out, false, 0.03); decal(c, amuse, w, h, cx(s), sy, out < 0 ? s.z1 : s.z0, 0, -out, false, 0.03); c.awnings.push({ x: cx(s), y: s.y0 + 0.25, z: zf, ox: 0, oz: out, width: len + 0.6, out: 1.1, drop: 0.5, c1: 0xb8483e, c2: PAL.cream }); c.glow.push({ x: cx(s), y: 1.6, z: zf - out * 0.2, size: 7, color: 0xff9a55 }); }
  }
  // victorian iron-and-glass barrel vault over the collision roof
  for (const s of kinds('glassroof')) {
    const R = 3.2, hw = sw(s) / 2, y0 = s.y0, arc = (t: number, z: number) => V(cx(s) - Math.cos(t * Math.PI) * hw, y0 + Math.sin(t * Math.PI) * R, z);
    const nr = Math.round(sd(s) / 2.33);
    for (let i = 0; i <= nr; i++) {
      const z = s.z0 + (sd(s) * i) / nr, pts: THREE.Vector3[] = []; for (let k = 0; k <= 12; k++) pts.push(arc(k / 12, z));
      b.add(tube(pts, i === 0 || i === nr ? 0.11 : 0.07, 24, 5), m.iron);
      // ridge cresting
      if (i < nr) for (let k = 0; k < 3; k++) b.add(new THREE.ConeGeometry(0.06, 0.4, 4), m.iron, M(cx(s), y0 + R + 0.2, z + (sd(s) / nr) * (k + 0.5) / 3));
    }
    for (const t of [0.14, 0.32, 0.5, 0.68, 0.86]) b.add(cylBetween(arc(t, s.z0), arc(t, s.z1), 0.045, 5), m.iron);
    // glass skin
    const pos: number[] = [], seg = 14;
    for (let k = 0; k < seg; k++) { const a = arc(k / seg, s.z0), bb = arc((k + 1) / seg, s.z0); pos.push(a.x, a.y, s.z0, a.x, a.y, s.z1, bb.x, bb.y, s.z1, a.x, a.y, s.z0, bb.x, bb.y, s.z1, bb.x, bb.y, s.z0); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals(); b.add(gg, m.glass);
    // fan-light gable ends
    for (const z of [s.z0 + 0.05, s.z1 - 0.05]) {
      const sh2 = new THREE.Shape(); sh2.moveTo(-hw, 0); for (let k = 0; k <= 16; k++) sh2.lineTo(-Math.cos((k / 16) * Math.PI) * hw, Math.sin((k / 16) * Math.PI) * R);
      b.add(new THREE.ShapeGeometry(sh2), m.glassWarm, M(cx(s), y0, z));
      for (let k = 1; k < 8; k++) b.add(cylBetween(V(cx(s), y0, z), arc(k / 8, z), 0.035, 4), m.iron);
      const hub: THREE.Vector3[] = []; for (let k = 0; k <= 8; k++) hub.push(V(cx(s) - Math.cos((k / 8) * Math.PI) * 1.6, y0 + Math.sin((k / 8) * Math.PI) * 0.7, z)); b.add(tube(hub, 0.035, 12, 4), m.iron);
      b.add(box(sw(s), 0.16, 0.16), m.iron, M(cx(s), y0 + 0.08, z));
    }
    // iron columns + filigree brackets along the pool-facing eave
    const ex = s.x1 + 0.16, nc = Math.round(sd(s) / 4.66);
    b.add(box(1.0, 0.1, sd(s)), m.iron, M(s.x1 + 0.45, y0 - 0.05, cz(s)));
    b.add(box(0.06, 0.3, sd(s)), m.iron, M(s.x1 + 0.93, y0 - 0.22, cz(s)));
    for (let i = 0; i <= nc; i++) {
      const z = s.z0 + (sd(s) * i) / nc;
      // keep columns out of the doorways
      if (kinds('lintel').some((l) => sd(l) > sw(l) && z > l.z0 - 0.2 && z < l.z1 + 0.2)) continue;
      b.add(new THREE.LatheGeometry([[0.13, 0], [0.13, 0.3], [0.07, 0.42], [0.06, y0 - 0.7], [0.1, y0 - 0.6], [0.12, y0 - 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 6), m.iron, M(ex, 0, z));
      for (const f of [-1, 1]) {
        b.add(tube([V(ex, y0 - 1.3, z + f * 0.05), V(ex, y0 - 0.55, z + f * 0.55), V(ex, y0 - 0.12, z + f * 1.25)], 0.03, 10, 4), m.iron);
        const ring = new THREE.TorusGeometry(0.2, 0.025, 4, 10); ring.rotateY(Math.PI / 2); b.add(ring, m.iron, M(ex, y0 - 0.42, z + f * 0.32));
      }
      b.add(tube([V(ex, y0 - 1.1, z), V(ex + 0.4, y0 - 0.5, z), V(ex + 0.75, y0 - 0.12, z)], 0.03, 8, 4), m.iron);
      c.glow.push({ x: ex + 0.5, y: y0 - 0.5, z, size: 2.6, color: 0xffd9a0 });
      b.add(new THREE.SphereGeometry(0.11, 8, 6), m.lampGlow, M(ex + 0.5, y0 - 0.5, z));
    }
    // hanging globe lamps down the nave
    for (let i = 1; i < nr; i += 2) { const z = s.z0 + (sd(s) * i) / nr; b.add(cylBetween(V(cx(s), y0 + R, z), V(cx(s), y0 - 0.4, z), 0.015, 4), m.iron); b.add(new THREE.SphereGeometry(0.2, 10, 8), m.lampGlow, M(cx(s), y0 - 0.55, z)); c.glow.push({ x: cx(s), y: y0 - 0.55, z, size: 6, color: 0xffc080 }); }
    c.lamps.push({ x: cx(s), y: 3.4, z: s.z0 + sd(s) * 0.28, color: 0xffa860, intensity: 55, dist: 22 }, { x: cx(s), y: 3.4, z: s.z0 + sd(s) * 0.74, color: 0xffa860, intensity: 55, dist: 22 });
  }
  // cabinets
  let ci = 0;
  for (const s of kinds('cabinet')) {
    const alongZ = sd(s) > sw(s), len = alongZ ? sd(s) : sw(s), dep = alongZ ? sw(s) : sd(s), n = Math.max(1, Math.round(len / 0.8)), w = len / n;
    const f = alongZ ? (cx(s) < acx ? 1 : -1) : 1;
    for (let i = 0; i < n; i++) alongZ ? cabinet(c, cx(s), s.z0 + w * (i + 0.5), f * Math.PI / 2, w, dep, sh(s), ci++) : cabinet(c, s.x0 + w * (i + 0.5), cz(s), 0, w, dep, sh(s), ci++);
  }
  for (const s of kinds('cabinetrow')) {
    const alongZ = sd(s) > sw(s), len = alongZ ? sd(s) : sw(s), dep = (alongZ ? sw(s) : sd(s)) / 2, n = Math.max(1, Math.round(len / 0.82)), w = len / n;
    for (let i = 0; i < n; i++) for (const f of [-1, 1]) alongZ ? cabinet(c, cx(s) + f * dep / 2, s.z0 + w * (i + 0.5), f * Math.PI / 2, w, dep, sh(s), ci++) : cabinet(c, s.x0 + w * (i + 0.5), cz(s) + f * dep / 2, f > 0 ? 0 : Math.PI, w, dep, sh(s), ci++);
  }
  // change booth (Clank's home)
  const change = sign(c, 'CHANGE', 256, 64, PAL.cream, PAL.burgundy, { worn: 0.6, border: PAL.brass });
  for (const s of kinds('booth')) {
    const w = sw(s), d = sd(s), h = sh(s);
    b.add(box(w, 1.1, d, 1.2), m.planks, M(cx(s), 0.55, cz(s)), true);
    b.add(bevelBox(w + 0.14, 0.1, d + 0.14, 0.06, 0.02), m.brass, M(cx(s), 1.1, cz(s)));
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(box(0.14, h - 1.2, 0.14), m.burgundy, M(cx(s) + ix * (w / 2 - 0.07), 1.2 + (h - 1.2) / 2, cz(s) + iz * (d / 2 - 0.07)));
    b.add(box(w - 0.1, h - 1.5, d - 0.1), m.glassWarm, M(cx(s), 1.2 + (h - 1.5) / 2, cz(s)));
    b.add(bevelBox(w + 0.3, 0.32, d + 0.3, 0.1, 0.04), m.burgundy, M(cx(s), h - 0.32, cz(s)), true);
    b.add(box(0.8, 1.0, 0.6), m.brass, M(cx(s), 1.6, cz(s)));
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) decal(c, change, 1.5, 0.3, cx(s) + nx * (w / 2 + 0.19), h - 0.15, cz(s) + nz * (d / 2 + 0.19), nx, nz, true, 0.012);
    c.glow.push({ x: cx(s), y: 1.9, z: cz(s), size: 6, color: 0xffc070 });
  }
  for (const s of kinds('airhockey')) {
    const w = sw(s), d = sd(s), h = sh(s);
    b.add(bevelBox(w, 0.3, d, 0.15, 0.04), m.burgundy, M(cx(s), h - 0.3, cz(s)), true);
    b.add(box(w - 0.3, 0.02, d - 0.3), m.white, M(cx(s), h + 0.005, cz(s)));
    b.add(box(w - 0.3, 0.025, 0.05), m.coral, M(cx(s), h + 0.008, cz(s)));
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(box(0.14, h - 0.3, 0.14), m.iron, M(cx(s) + ix * (w / 2 - 0.2), (h - 0.3) / 2, cz(s) + iz * (d / 2 - 0.25)));
    b.add(new THREE.CylinderGeometry(0.09, 0.11, 0.07, 10), m.coral, M(cx(s) + 0.2, h + 0.05, cz(s) - 0.7)); b.add(new THREE.CylinderGeometry(0.09, 0.11, 0.07, 10), m.teal, M(cx(s) - 0.2, h + 0.05, cz(s) + 0.8));
  }
  for (const s of kinds('claw')) {
    const w = sw(s), d = sd(s), h = sh(s);
    b.add(box(w, 0.9, d), m.cabBody[1], M(cx(s), 0.45, cz(s)), true);
    b.add(box(w - 0.08, h - 1.15, d - 0.08), m.glass, M(cx(s), 0.9 + (h - 1.15) / 2, cz(s)));
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(box(0.07, h - 1.1, 0.07), m.brass, M(cx(s) + ix * (w / 2 - 0.035), 0.9 + (h - 1.1) / 2, cz(s) + iz * (d / 2 - 0.035)));
    b.add(bevelBox(w + 0.06, 0.25, d + 0.06, 0.06, 0.03), m.cabBody[1], M(cx(s), h - 0.25, cz(s)), true);
    b.add(cylBetween(V(cx(s) + 0.1, h - 0.25, cz(s)), V(cx(s) + 0.1, 1.55, cz(s)), 0.015, 4), m.steel); b.add(new THREE.ConeGeometry(0.1, 0.16, 3), m.steel, M(cx(s) + 0.1, 1.5, cz(s)));
    const r = rng(7); for (let i = 0; i < 9; i++) b.add(new THREE.IcosahedronGeometry(0.11 + r() * 0.05, 0), [m.coral, m.teal, m.yellow, m.cream][i % 4], M(cx(s) + (r() - 0.5) * (w - 0.4), 1.0 + r() * 0.12, cz(s) + (r() - 0.5) * (d - 0.4)));
    c.glow.push({ x: cx(s), y: 1.5, z: cz(s), size: 3.5, color: 0xffe0a0 });
  }
  const pinUV = c.atlas.add(64, 128, (g, w, h) => { g.fillStyle = '#24484c'; g.fillRect(0, 0, w, h); const r = rng(5); for (let i = 0; i < 7; i++) { g.fillStyle = ['#ffb07a', '#f3e6c4', '#d9a441', '#e8755a'][i % 4]; g.beginPath(); g.arc(10 + r() * 44, 14 + r() * 80, 4 + r() * 4, 0, 6.3); g.fill(); g.strokeStyle = '#141a3a'; g.lineWidth = 2; g.stroke(); } g.strokeStyle = '#f3e6c4'; g.lineWidth = 3; g.beginPath(); g.moveTo(14, 110); g.lineTo(28, 118); g.moveTo(50, 110); g.lineTo(36, 118); g.stroke(); });
  for (const s of kinds('pintable')) {
    const w = sw(s), d = sd(s), h = sh(s), tilt = 0.1;
    b.add(box(w, 0.28, d - 0.4), m.cabBody[2], ME(cx(s), h - 0.36, cz(s) + 0.2, tilt, 0, 0), true);
    const t = quad(w - 0.12, d - 0.5, pinUV); t.rotateX(-Math.PI / 2); b.add(t, m.signGlow, ME(cx(s), h - 0.2, cz(s) + 0.2, tilt, 0, 0));
    b.add(box(w, 0.75, 0.4), m.cabBody[2], M(cx(s), h + 0.1, s.z0 + 0.2), true);
    decal(c, marqUV[2], w - 0.15, 0.5, cx(s), h + 0.12, s.z0 + 0.4, 0, 1, true);
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(box(0.08, h - 0.4, 0.08), m.steel, M(cx(s) + ix * (w / 2 - 0.1), (h - 0.4) / 2, cz(s) + iz * (d / 2 - 0.25)));
  }
}

// ------------------------------------------------------------------ cabins side
function cabins(c: Ctx) {
  const { b, m } = c, ccx = (CABINS.x0 + CABINS.x1) / 2;
  const doorUV = (n: number, red: boolean) => c.atlas.add(48, 112, (g, w, h) => {
    g.fillStyle = red ? '#b8483e' : '#3f6fae'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(3, 3, 6, h - 6);
    g.strokeStyle = '#141a3a'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = 'rgba(12,16,40,0.55)'; for (let k = 0; k < 5; k++) g.fillRect(10, 40 + k * 7, w - 20, 3);
    g.fillStyle = '#f3e6c4'; g.beginPath(); g.arc(w / 2, 20, 11, 0, 6.3); g.fill(); g.fillStyle = '#141a3a'; g.font = `15px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), w / 2, 21);
    g.fillStyle = '#d8a93b'; g.fillRect(w - 13, 62, 5, 9);
    const gr = g.createLinearGradient(0, h - 30, 0, h); gr.addColorStop(0, 'rgba(12,16,40,0)'); gr.addColorStop(1, 'rgba(12,16,40,0.5)'); g.fillStyle = gr; g.fillRect(0, h - 30, w, 30);
  });
  for (const s of kinds('cabin')) {
    const n = s.n ?? 1, red = n % 2 === 0, f = cx(s) > ccx ? -1 : 1, w = sd(s), d = sw(s), h = sh(s), wallH = h - 0.25;
    b.add(box(d, wallH, w, 1, 1), red ? m.stripeB : m.stripeA, M(cx(s), wallH / 2, cz(s)));
    // peaked slate roof: gable faces the door
    const roof = profileX([[-w / 2 - 0.12, 0], [w / 2 + 0.12, 0], [0, 0.85]], d + 0.3);
    const parts = splitGroups(roof), ruv = parts[1].attributes.uv as THREE.BufferAttribute; for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 1.2, ruv.getY(i) * 1.2);
    const rm = M(cx(s), wallH, cz(s), 0);
    b.add(parts[1], m.slate, rm, true);
    b.add(parts[0], red ? m.stripeB : m.stripeA, rm);
    // white barge boards + finial on the door gable
    const gx = cx(s) + f * (d / 2 + 0.16);
    for (const sgn of [-1, 1]) b.add(cylBetween(V(gx, wallH - 0.02, cz(s) + sgn * (w / 2 + 0.14)), V(gx, wallH + 0.87, cz(s)), 0.05, 4), m.white);
    b.add(new THREE.ConeGeometry(0.07, 0.42, 5), m.white, M(gx, wallH + 1.05, cz(s)));
    decal(c, doorUV(n, red), 0.82, 1.9, cx(s) + f * d / 2, 0.97, cz(s), f, 0);
  }
  const shw = sign(c, 'SHOWERS', 256, 64, PAL.cream, PAL.tealDark, { worn: 0.8 });
  for (const s of kinds('showers')) {
    solidBox(c, s, m.poolWall, 2.4, s.y1 - 0.2, 0, s.y1 - 0.2);
    b.add(bevelBox(sw(s) + 0.3, 0.2, sd(s) + 0.3, 0.08, 0.04), m.concretePale, M(cx(s), s.y1 - 0.2, cz(s)), true);
    for (const f of [-1, 1]) {
      const x = f > 0 ? s.x1 : s.x0;
      decal(c, shw, 1.6, 0.4, x, 2.05, cz(s), f, 0);
      for (const dz of [-1.1, 1.1]) { b.add(tube([V(x, 1.0, cz(s) + dz), V(x + f * 0.06, 1.9, cz(s) + dz), V(x + f * 0.3, 2.05, cz(s) + dz), V(x + f * 0.38, 1.9, cz(s) + dz)], 0.03, 12, 5), m.steel); b.add(new THREE.ConeGeometry(0.09, 0.1, 8), m.steel, M(x + f * 0.38, 1.86, cz(s) + dz)); }
    }
  }
  for (const s of kinds('bench')) {
    const alongX = sw(s) > sd(s);
    for (let i = 0; i < 3; i++) { const o = (i - 1) * 0.27; b.add(box(alongX ? sw(s) : 0.22, 0.06, alongX ? 0.22 : sd(s), 0.5), m.planks, M(cx(s) + (alongX ? 0 : o), s.y1 - 0.03, cz(s) + (alongX ? o : 0))); }
    for (const e of [-0.8, 0.8]) b.add(box(alongX ? 0.1 : sw(s) * 0.85, s.y1 - 0.06, alongX ? sd(s) * 0.85 : 0.1), m.iron, M(cx(s) + (alongX ? e * sw(s) / 2 : 0), (s.y1 - 0.06) / 2, cz(s) + (alongX ? 0 : e * sd(s) / 2)));
  }
  for (const s of kinds('fence')) {
    solidBox(c, s, m.fence, 1, sh(s));
    b.add(box(sw(s) + 0.1, 0.1, sd(s) + 0.1), m.woodDark, M(cx(s), s.y1 + 0.03, cz(s)));
  }
  // cabin-side door posts with lanterns, bunting across the yard
  c.lamps.push({ x: ccx, y: 3.6, z: (CABINS.z0 + CABINS.z1) / 2, color: 0xffd0a0, intensity: 26, dist: 20 });
  c.bunting.push({ a: V(CABINS.x0 + 0.2, CABINS.h + 0.2, CABINS.z0 + 4), b: V(CABINS.x1 - 2.4, 3.6, CABINS.z0 + 9), sag: 0.8 }, { a: V(CABINS.x0 + 0.2, CABINS.h + 0.2, CABINS.z1 - 3), b: V(CABINS.x1 - 2.4, 3.6, CABINS.z1 - 9), sag: 0.8 });
}

// ------------------------------------------------------------------ spawn huts
function huts(c: Ctx) {
  const { b, m } = c;
  const team = (s: Solid) => (cx(s) < 0 ? 0 : 1);
  for (const s of kinds('hutwall')) { solidBox(c, s, m.hut[team(s)], 1.4, 1.4); b.add(box(sw(s) + 0.06, 0.22, sd(s) + 0.06), m.white, M(cx(s), s.y1 - 0.4, cz(s))); }
  for (const s of kinds('hutlintel')) {
    const t = team(s); solidBox(c, s, m.hut[t], 1.4, 1.4);
    const alongZ = sd(s) > sw(s), len = alongZ ? sd(s) : sw(s);
    const out = alongZ ? (cx(s) < 0 ? 1 : -1) : -1; // east/west door faces the centre line, north door faces north
    const uv = sign(c, TEAM_NAMES[t], 256, 72, mixc(TEAM_COLORS[t], 0x20243a, 0.25), PAL.cream, { worn: 0.3, border: PAL.cream });
    for (const e of [0, 1]) b.add(box(alongZ ? sw(s) + 0.1 : 0.16, s.y0, alongZ ? 0.16 : sd(s) + 0.1), m.teamTrim[t], M(alongZ ? cx(s) : (e ? s.x1 : s.x0), s.y0 / 2, alongZ ? (e ? s.z1 : s.z0) : cz(s)));
    if (alongZ) { const x = out > 0 ? s.x1 : s.x0; decal(c, uv, 2.2, 0.6, x, s.y0 + sh(s) / 2, cz(s), out, 0, true, 0.03); c.awnings.push({ x, y: s.y0 + 0.2, z: cz(s), ox: out, oz: 0, width: len + 0.5, out: 1.1, drop: 0.5, c1: mixc(TEAM_COLORS[t], 0x555a70, 0.25), c2: PAL.cream }); c.glow.push({ x: x + out * 0.6, y: 2.2, z: cz(s), size: 5, color: TEAM_COLORS[t] }); }
    else { const z = s.z0; decal(c, uv, 2.2, 0.6, cx(s), s.y0 + sh(s) / 2, z, 0, out, true, 0.03); c.awnings.push({ x: cx(s), y: s.y0 + 0.2, z, ox: 0, oz: out, width: len + 0.5, out: 1.1, drop: 0.5, c1: mixc(TEAM_COLORS[t], 0x555a70, 0.25), c2: PAL.cream }); c.glow.push({ x: cx(s), y: 2.2, z: z + out * 0.6, size: 5, color: TEAM_COLORS[t] }); }
  }
  for (const s of kinds('hutroof')) {
    const t = team(s);
    b.add(box(sw(s) + 0.5, 0.2, sd(s) + 0.5), m.white, M(cx(s), s.y0 + 0.1, cz(s)));
    const roof = splitGroups(profileX([[-sd(s) / 2 - 0.3, 0], [sd(s) / 2 + 0.3, 0], [0, 1.5]], sw(s) + 0.6));
    const ruv = roof[1].attributes.uv as THREE.BufferAttribute; for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 0.8, ruv.getY(i) * 0.8);
    b.add(roof[1], m.slate, M(cx(s), s.y0 + 0.2, cz(s))); b.add(roof[0], m.hut[t], M(cx(s), s.y0 + 0.2, cz(s)));
    // team beacon on the ridge
    b.add(new THREE.CylinderGeometry(0.05, 0.07, 1.2, 6), m.iron, M(cx(s), s.y0 + 2.2, cz(s)));
    b.add(new THREE.SphereGeometry(0.22, 10, 8), m.teamTrim[t], M(cx(s), s.y0 + 2.9, cz(s)));
    c.glow.push({ x: cx(s), y: s.y0 + 2.9, z: cz(s), size: 5, color: TEAM_COLORS[t] });
    c.lamps.push({ x: cx(s), y: 2.9, z: cz(s), color: mixc(TEAM_COLORS[t], 0xffe0b0, 0.6), intensity: 14, dist: 13 });
  }
}

// ------------------------------------------------------------------ promenades, south deck
function promenade(c: Ctx) {
  const { b, m } = c;
  for (const s of kinds('lifeguard')) {
    const f = cx(s) < 0 ? 1 : -1, x = cx(s), z = cz(s), h = sh(s), seat = h * 0.62;
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(cylBetween(V(x + ix * 0.46, 0, z + iz * 0.46), V(x + ix * 0.3, seat, z + iz * 0.3), 0.045, 5), m.white, undefined, true);
    b.add(box(0.8, 0.08, 0.8), m.white, M(x, seat, z), true);
    b.add(box(0.08, h - seat, 0.8), m.coral, M(x - f * 0.38, seat + (h - seat) / 2, z), true);
    for (const iz of [-1, 1]) b.add(box(0.7, 0.06, 0.07), m.white, M(x, seat + 0.35, z + iz * 0.38));
    for (let y = 0.3; y < seat; y += 0.32) b.add(cylBetween(V(x + f * 0.42, y, z - 0.38 + y * 0.09), V(x + f * 0.42, y, z + 0.38 - y * 0.09), 0.03, 4), m.white);
    const ring = new THREE.TorusGeometry(0.27, 0.085, 6, 14); ring.rotateY(Math.PI / 2 * 0); b.add(ring, m.coral, M(x, seat - 0.5, z + 0.5), true);
    // little parasol
    b.add(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 4), m.steel, M(x - f * 0.3, h + 0.5, z));
    b.add(new THREE.ConeGeometry(0.85, 0.35, 8), m.creamDark, M(x - f * 0.3, h + 1.1, z), true);
  }
  let pi = 0;
  for (const s of kinds('planter')) {
    const w = sw(s), d = sd(s), h = sh(s), r = rng(40 + pi);
    b.add(bevelBox(w, h, d, 0.12, 0.05), m.concretePale, M(cx(s), 0, cz(s)), true);
    b.add(box(w - 0.2, 0.04, d - 0.2), m.woodDark, M(cx(s), h - 0.01, cz(s)));
    for (let i = 0; i < 6; i++) {
      const px = cx(s) + (r() - 0.5) * (w - 0.5), pz = cz(s) + (r() - 0.5) * (d - 0.6), sc = 0.28 + r() * 0.22;
      const g = new THREE.IcosahedronGeometry(sc, 0); g.scale(1, 0.8 + r() * 0.5, 1); b.add(g, i % 2 ? m.plant : m.plantDark, M(px, h + sc * 0.6, pz, r() * 3), i % 3 === 0);
      if (i % 2) b.add(new THREE.ConeGeometry(0.07, 0.7 + r() * 0.4, 4), m.plant, ME(px + 0.2, h + 0.3, pz + 0.1, (r() - 0.5) * 0.6, 0, (r() - 0.5) * 0.6));
    }
    // gooseneck lamp rising from the planter, leaning toward the pool
    const f = cx(s) < 0 ? 1 : -1, lx = cx(s), lz = cz(s);
    b.add(tube([V(lx, h, lz), V(lx, 3.2, lz), V(lx + f * 0.15, 3.85, lz), V(lx + f * 0.7, 4.1, lz), V(lx + f * 1.15, 3.85, lz)], 0.055, 20, 6), m.iron, undefined, true);
    const shade = new THREE.ConeGeometry(0.32, 0.26, 10, 1, true); b.add(shade, m.iron, M(lx + f * 1.15, 3.78, lz));
    b.add(new THREE.SphereGeometry(0.13, 8, 6), m.lampGlow, M(lx + f * 1.15, 3.66, lz));
    c.glow.push({ x: lx + f * 1.15, y: 3.62, z: lz, size: 8, color: 0xffd9a0 });
    c.lamps.push({ x: lx + f * 1.3, y: 3.4, z: lz, color: 0xffd0a0, intensity: 22, dist: 15 });
    pi++;
  }
  const menu = c.atlas.add(128, 160, (g, w, h) => { drawSign(g, w, h, '', PAL.navy, PAL.cream, { worn: 0.5, border: PAL.creamDark }); g.fillStyle = '#f3e6c4'; g.textAlign = 'center'; g.font = `22px ${FONT}`; g.fillText('ICES', w / 2, 30); g.font = `13px ${FONT}`; g.textAlign = 'left'; ['99 FLAKE   60p', 'LOLLY      40p', 'CHOC ICE  55p', 'SLUSH      70p', 'TEA         30p'].forEach((t, i) => g.fillText(t, 14, 62 + i * 20)); });
  const ices = sign(c, 'ICE CREAM', 256, 64, PAL.cream, PAL.burgundy, { worn: 0.5, border: PAL.coral });
  for (const s of kinds('kiosk')) {
    const w = sw(s), d = sd(s), h = sh(s), fz = s.z0; // serving hatch faces the pool (north)
    b.add(box(w, 1.05, d, 1, 1), m.stripeB, M(cx(s), 0.525, cz(s)));
    b.add(box(w, h - 1.05, d, 3, h - 1.05), m.plaster, M(cx(s), 1.05 + (h - 1.05) / 2, cz(s)));
    b.add(box(w * 0.55, 1.1, 0.05), m.navy, M(cx(s) - w * 0.1, 1.75, fz - 0.01));
    decal(c, c.atlas.add(96, 48, (g, ww, hh) => { const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#ffe0a8'); gr.addColorStop(1, '#d98a5a'); g.fillStyle = gr; g.fillRect(0, 0, ww, hh); g.fillStyle = 'rgba(60,30,40,0.6)'; g.fillRect(10, 22, 14, 26); g.fillRect(40, 18, 20, 30); g.fillRect(70, 26, 12, 22); }), w * 0.5, 1.0, cx(s) - w * 0.1, 1.75, fz - 0.03, 0, -1, true);
    b.add(box(w * 0.62, 0.08, 0.45), m.wood, M(cx(s) - w * 0.1, 1.12, fz - 0.16), true);
    decal(c, menu, 0.95, 1.2, cx(s) + w * 0.36, 1.75, fz, 0, -1);
    decal(c, ices, 2.6, 0.55, cx(s), 2.62, s.z1, 0, 1); decal(c, ices, 2.2, 0.5, s.x0, 2.3, cz(s), -1, 0); decal(c, ices, 2.2, 0.5, s.x1, 2.3, cz(s), 1, 0);
    b.add(bevelBox(w + 0.5, 0.22, d + 0.5, 0.15, 0.05), m.burgundy, M(cx(s), h - 0.05, cz(s)), true);
    c.awnings.push({ x: cx(s), y: h - 0.25, z: fz, ox: 0, oz: -1, width: w, out: 1.5, drop: 0.7, c1: 0xb8483e, c2: PAL.cream });
    // giant cone on the roof
    const cy = h + 0.17;
    // giant cone as a bracket sign on the west wall (above head height, clear of the scoreboard sightline)
    const kx = s.x0 - 0.55, kz = s.z0 + 0.8; void cy;
    b.add(box(0.6, 0.07, 0.07), m.iron, M(s.x0 - 0.3, 3.05, kz));
    b.add(new THREE.ConeGeometry(0.3, 0.8, 10), m.yellow, ME(kx, 2.2, kz, Math.PI, 0, 0), true);
    b.add(new THREE.SphereGeometry(0.33, 12, 9), m.cream, M(kx, 2.72, kz), true);
    b.add(new THREE.SphereGeometry(0.25, 12, 9), m.coral, M(kx, 3.06, kz), true);
    c.glow.push({ x: cx(s) - w * 0.1, y: 1.8, z: fz - 0.7, size: 7, color: 0xffc080 });
    c.lamps.push({ x: cx(s) - w * 0.1, y: 2.3, z: fz - 1.6, color: 0xffc890, intensity: 20, dist: 14 });
    for (let i = 0; i <= 10; i++) c.glow.push({ x: s.x0 - 0.2 + ((w + 0.4) * i) / 10, y: h + 0.26, z: fz - 0.25, size: 1.1, color: 0xffe2a8, mode: 1, phase: i * 0.5 });
  }
  for (const s of kinds('crate')) {
    solidBox(c, s, m.planks, 0.9, 0.9, s.y0, s.y1, true);
    const w = sw(s), d = sd(s), h = sh(s);
    for (const iy of [0.06, h - 0.06]) b.add(box(w + 0.06, 0.12, d + 0.06), m.woodDark, M(cx(s), iy, cz(s)));
    for (const ix of [-1, 1]) for (const iz of [-1, 1]) b.add(box(0.12, h, 0.12), m.woodDark, M(cx(s) + ix * w / 2, h / 2, cz(s) + iz * d / 2));
  }
  for (const s of kinds('deckchairs')) {
    const n = 4, w = sw(s), d = sd(s), h = sh(s);
    for (let i = 0; i < n; i++) {
      const x = s.x0 + 0.25 + ((w - 0.5) * i) / (n - 1);
      b.add(box(0.07, h * 1.1, d * 0.9), i % 2 ? m.stripeA : m.stripeB, ME(x, h * 0.5, cz(s), 0, 0, 0.42), i === n - 1);
      b.add(box(0.05, h * 1.15, 0.05), m.wood, ME(x - 0.04, h * 0.5, s.z0 + 0.08, 0, 0, 0.42)); b.add(box(0.05, h * 1.15, 0.05), m.wood, ME(x - 0.04, h * 0.5, s.z1 - 0.08, 0, 0, 0.42));
    }
  }
  // scoreboard structure (digits are dynamic, in lido.ts)
  const posts = kinds('scorepost');
  if (posts.length >= 2) {
    const x0 = Math.min(...posts.map(cx)), x1 = Math.max(...posts.map(cx)), z = cz(posts[0]), top = posts[0].y1;
    for (const s of posts) {
      b.add(new THREE.CylinderGeometry(0.2, 0.3, sh(s), 8), m.iron, M(cx(s), sh(s) / 2, cz(s)));
      for (let y = 1; y < 4.6; y += 1.2) { const ring = new THREE.TorusGeometry(0.27, 0.05, 4, 10); ring.rotateX(Math.PI / 2); b.add(ring, m.copper, M(cx(s), y, cz(s))); }
      b.add(new THREE.SphereGeometry(0.3, 10, 8), m.copper, M(cx(s), top + 0.15, cz(s)));
    }
    const bw = x1 - x0 + 1.4, bh = 4.3, by = top - bh / 2 - 0.2, bz = z - 0.42;
    // arched weathered cabinet
    const sh2 = new THREE.Shape(); sh2.moveTo(-bw / 2, -bh / 2); sh2.lineTo(bw / 2, -bh / 2); sh2.lineTo(bw / 2, bh / 2 - 0.5); sh2.quadraticCurveTo(0, bh / 2 + 0.9, -bw / 2, bh / 2 - 0.5); sh2.closePath();
    const cab = new THREE.ExtrudeGeometry(sh2, { depth: 0.5, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 10 });
    const cu = cab.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < cu.count; i++) cu.setXY(i, cu.getX(i) * 0.4, cu.getY(i) * 0.4);
    b.add(cab, m.copper, M(0, by, bz + 0.25, Math.PI), true);
    b.add(box(bw - 0.5, bh - 0.9, 0.06), m.navy, M(0, by - 0.15, bz - 0.36));
    const title = sign(c, 'THE LAST LIDO', 512, 64, PAL.cream, PAL.burgundy, { worn: 0.7, border: PAL.copper });
    decal(c, title, 5.6, 0.62, 0, by + bh / 2 - 0.25, bz - 0.36, 0, -1);
    for (let i = 0; i <= 14; i++) c.glow.push({ x: -bw / 2 + 0.4 + ((bw - 0.8) * i) / 14, y: by - bh / 2 + 0.12, z: bz - 0.5, size: 1.2, color: 0xffe2a8, mode: 1, phase: i * 0.5 });
    c.board = { x: 0, y: by - 0.2, z: bz - 0.4, w: bw - 0.6, h: bh - 1.3 };
    c.bunting.push({ a: V(x0, top - 0.2, z), b: V(-HUT.x1 * -1 - 0.2, HUT.h + 1.2, HUT.z0 + 6), sag: 1.4 }, { a: V(x1, top - 0.2, z), b: V(-HUT.x1 + 0.2, HUT.h + 1.2, HUT.z0 + 6), sag: 1.4 });
  }
}

// ------------------------------------------------------------------ perimeter + beyond
function perimeter(c: Ctx) {
  const { b, m } = c, r = rng(99);
  // west: back of the arcade / service wall. east: slatted fence so the sky reads above the cabins
  for (const s of kinds('wallW')) b.add(box(sw(s), 6.2, sd(s), 3, 6.2), m.plasterWarm, M(cx(s), 3.1, cz(s)));
  for (const s of kinds('wallE')) { b.add(box(sw(s), 3.4, sd(s), 1, 3.4), m.fence, M(cx(s), 1.7, cz(s))); b.add(box(sw(s) + 0.1, 0.12, sd(s)), m.woodDark, M(cx(s), 3.44, cz(s))); }
  // north: low weathered rendered wall, crumbled in places with brick showing; the sea is beyond it
  for (const s of kinds('wallN')) {
    const zf = s.z1, th = 0.5, segW = 1.5, n = Math.ceil(sw(s) / segW);
    const hAt = (x: number) => {
      const breaks = [[-17, 4.2, 2.3], [16.5, 4.6, 2.1], [-4, 2, 0.6]]; // x, half width, depth of the bite
      let h = 3.9 + Math.sin(x * 0.7) * 0.1;
      for (const [bx, bw, bd] of breaks) { const t = Math.abs(x - bx) / bw; if (t < 1) h -= bd * (1 - t * t) * (0.85 + 0.3 * Math.sin(x * 9)); }
      return Math.max(1.7, h);
    };
    for (let i = 0; i < n; i++) {
      const xa = s.x0 + i * segW, xb = Math.min(s.x1, xa + segW), h = hAt((xa + xb) / 2), ragged = h < 3.7;
      b.add(box(xb - xa, h, th, 3, 3.9), m.render, M((xa + xb) / 2, h / 2, zf - th / 2));
      if (ragged) { // exposed brick courses stepping at the breaks
        b.add(box(xb - xa + 0.02, 0.7, th + 0.03, 1.6), m.brick, M((xa + xb) / 2, h - 0.33, zf - th / 2));
        for (let k = 0; k < 2; k++) b.add(box(0.3 + r() * 0.5, 0.16 + r() * 0.2, th * 0.8, 1.6), m.brick, M(xa + r() * (xb - xa), h + 0.08, zf - th / 2));
      } else b.add(box(xb - xa, 0.14, th + 0.16), m.concretePale, M((xa + xb) / 2, h + 0.07, zf - th / 2));
    }
    // rubble at the foot of the breaks
    for (const bx of [-17, 16.5]) for (let i = 0; i < 9; i++) { const g = new THREE.DodecahedronGeometry(0.14 + r() * 0.2, 0); g.scale(1.3, 0.7, 1); b.add(g, i % 2 ? m.brick : m.render, M(bx + (r() - 0.5) * 5, 0.1, zf + 0.25 + r() * 0.9, r() * 3)); }
    const lido = sign(c, 'THE LAST LIDO', 512, 72, 0xbdb39c, 0x4a6a8a, { worn: 2.2, border: 0xbdb39c });
    decal(c, lido, 7, 0.95, 5.5, 2.2, zf, 0, 1);
    // promenade beyond the wall: paving strip, railing, lamp standards
    const pz0 = zf - th - 7, pz1 = zf - th;
    b.add(topPlane(-70, 70, pz0, pz1, -0.02, 2.5), m.paving);
    b.add(box(140, 0.6, 0.3, 3), m.concrete, M(0, -0.3, pz0));
    rail(c, -60, 60, pz0 + 0.2, pz0 + 0.26, 0, 1.0);
    for (let x = -52; x <= 52; x += 13) {
      const lz = pz0 + 0.9;
      b.add(new THREE.LatheGeometry([[0.14, 0], [0.14, 0.4], [0.06, 0.6], [0.05, 4.2], [0.12, 4.3]].map(([px, py]) => new THREE.Vector2(px, py)), 6), m.iron, M(x, 0, lz));
      b.add(new THREE.SphereGeometry(0.22, 8, 6), m.lampGlow, M(x, 4.5, lz));
      c.glow.push({ x, y: 4.5, z: lz, size: 9, color: 0xffcf90 });
    }
    for (const x of [-9, 22]) { for (let i = 0; i < 3; i++) b.add(box(1.8, 0.06, 0.16), m.woodDark, M(x, 0.45, pz0 + 2 + i * 0.2)); b.add(box(1.8, 0.4, 0.06), m.woodDark, M(x, 0.75, pz0 + 2.5)); for (const e of [-0.8, 0.8]) b.add(box(0.08, 0.45, 0.5), m.iron, M(x + e, 0.22, pz0 + 2.2)); }
    // beach
    const beach = topPlane(-90, 90, pz0 - 16, pz0, -1.4, 6, 6, -0.6); b.add(beach, m.sand);
  }
  // south: sea wall backing onto dark dunes and hedges
  for (const s of kinds('seawall')) {
    solidBox(c, s, m.concrete, 2);
    b.add(box(sw(s), 0.12, sd(s) + 0.2), m.concretePale, M(cx(s), s.y1 + 0.03, cz(s)));
    rail(c, s.x0, s.x1, cz(s) - 0.03, cz(s) + 0.03, s.y1, 0.6);
    for (let x = -24; x <= 24; x += 12) { const ring = new THREE.TorusGeometry(0.3, 0.09, 6, 14); b.add(ring, m.coral, M(x + 6, 0.62, s.z0 - 0.1), true); }
    for (let i = 0; i < 26; i++) {
      const x = -52 + i * 4.2 + r() * 2, z = s.z1 + 1.5 + r() * 9, sc = 2.2 + r() * 2.6;
      const g = new THREE.IcosahedronGeometry(sc, 1); g.scale(1.5, 0.75 + r() * 0.5, 1.1); b.add(g, i % 3 ? m.plantDark : m.dune, M(x, 0.3 + r() * 0.5, z, r() * 3));
    }
    b.add(topPlane(-90, 90, s.z1, s.z1 + 40, 0.2, 6, 6, 3.5), m.dune);
  }
  // dark land wrapping the sides (the lido sits in dunes; the sea lies north)
  for (const f of [-1, 1]) {
    const x0 = f < 0 ? -110 : WORLD.x1 + 0.6, x1 = f < 0 ? WORLD.x0 - 0.6 : 110;
    b.add(topPlane(x0, x1, WORLD.z0 - 0.5, WORLD.z1 + 40, -0.1, 6), m.dune);
    for (let i = 0; i < 14; i++) { const x = f * (WORLD.x1 + 3 + r() * 16), z = WORLD.z0 + 2 + i * 4.4 + r() * 2, sc = 2 + r() * 2.5; const g = new THREE.IcosahedronGeometry(sc, 1); g.scale(1.3, 0.9 + r() * 0.5, 1.3); b.add(g, i % 2 ? m.plantDark : m.dune, M(x, 0.5, z, r() * 3)); }
  }
  void BOARD; void topAt;
}
