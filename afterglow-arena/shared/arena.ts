// THE LAST LIDO — single shared collision definition.
// Used by: server movement validation, client prediction, projectiles, bots, camera, and the renderer
// (art is dressed onto these solids by `kind`, so visuals always match collision).
//
// Axes: +x east, -x west, -z north, +z south, +y up. Units are metres.

export interface Solid {
  kind: string;
  x0: number; x1: number; y0: number; y1: number; z0: number; z1: number;
  /** sloped top: top height `a` at the low end of `axis`, `b` at the high end */
  slope?: { axis: 'x' | 'z'; a: number; b: number };
  /** team gate: only this team (and its shots) may pass */
  gate?: number;
  /** thin things the camera should ignore (railings, posts) */
  noCam?: boolean;
  /** blocks movement but lets projectiles through (railings) */
  rail?: boolean;
  n?: number; // index within kind, for numbering props
}

export const PLAYER_R = 0.45;
export const PLAYER_H = 1.8;
export const STEP = 0.5;
export const GRAVITY = 24;

// ---- headline dimensions (art reads these too) ----
export const POOL = { x0: -9, x1: 9, z0: -16, z1: 14, deepY: -2.4, rampZ: -2 };
export const BALCONY = { x0: -12, x1: 12, z0: -23, z1: -15.5, y: 3.4, thick: 0.4 };
export const BOARD = { x0: -0.6, x1: 0.6, z0: -15.6, z1: -10.6, y: 3.45 };
export const ISLAND = { x0: -2.6, x1: 2.6, z0: -5.6, z1: -1.4, top: -0.1 };
export const WORLD = { x0: -30, x1: 30, z0: -23.5, z1: 30 };
export const CAPTURE = { x: 0, z: 0.5, r: 6, yMax: 1.6 };
export const ARCADE = { x0: -30, x1: -15, z0: -16, z1: 12, h: 4.4 };
export const CABINS = { x0: 15, x1: 30, z0: -16, z1: 12, h: 2.8 };
export const HUT = { x0: -30, x1: -18, z0: 16, z1: 28, h: 3.6 };
export const STAIRS = { x0: -20, x1: -12, z0: -23, z1: -19.5 };

export const SOLIDS: Solid[] = [];
const kindCount: Record<string, number> = {};

function add(kind: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, extra: Partial<Solid> = {}): Solid {
  const s: Solid = { kind, x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), ...extra };
  s.n = kindCount[kind] = (kindCount[kind] ?? 0) + 1;
  SOLIDS.push(s);
  return s;
}
/** add a west-side solid and its east mirror (optionally with a different kind / height on the east) */
function mir(kind: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, extra: Partial<Solid> = {}, eastKind?: string, eastY1?: number) {
  add(kind, x0, x1, y0, y1, z0, z1, extra);
  const e: Partial<Solid> = { ...extra };
  if (e.slope && e.slope.axis === 'x') e.slope = { axis: 'x', a: e.slope.b, b: e.slope.a };
  if (e.gate !== undefined) e.gate = 1 - e.gate;
  add(eastKind ?? kind, -x1, -x0, y0, eastY1 ?? y1, z0, z1, e);
}

// ---------------- ground ----------------
mir('deck', -30, -9, -6, 0, WORLD.z0, WORLD.z1);
add('deck', -9, 9, -6, 0, WORLD.z0, -16);
add('deck', -9, 9, -6, 0, 14, WORLD.z1);
add('poolfloor', -9, 9, -6, POOL.deepY, -16, -2);
add('poolramp', -9, 9, -6, 0, -2, 14, { slope: { axis: 'z', a: POOL.deepY, b: 0 } });

// tiled island: tall block breaks pool-floor sightlines, low tier lets you hop up
add('island', ISLAND.x0, ISLAND.x1, -3, ISLAND.top, ISLAND.z0, ISLAND.z1);
add('islandtier', -1.7, 1.7, -3, -1.3, -7.2, ISLAND.z0);

// deep-end corner steps (walkable exits for players and bots)
for (let i = 0; i < 6; i++) {
  const zHi = -9 - i, zLo = i === 5 ? -16 : zHi - 1;
  mir('poolstep', -9, -7, -3, POOL.deepY + 0.4 * (i + 1), zLo, zHi);
}

// ---------------- perimeter ----------------
mir('wallW', -30.6, -30, 0, 14, WORLD.z0, WORLD.z1, { noCam: false }, 'wallE');
add('wallN', -30, 30, 0, 14, WORLD.z0 - 0.5, WORLD.z0 + 0.5);
add('seawall', -30, 30, 0, 1.1, 30, 30.6);
add('skywall', -30, 30, 1.1, 14, 30.2, 30.8, { noCam: true });

// ---------------- north: diving balcony ----------------
const B = BALCONY;
add('balcony', B.x0, B.x1, B.y - B.thick, B.y, B.z0, B.z1);
add('springboard', BOARD.x0, BOARD.x1, BOARD.y - 0.15, BOARD.y, BOARD.z0, BOARD.z1);
mir('rail', B.x0, -1.0, B.y, B.y + 0.95, B.z1 - 0.15, B.z1, { rail: true, noCam: true });
mir('rail', B.x0, B.x0 + 0.15, B.y, B.y + 0.95, -19.5, B.z1, { rail: true, noCam: true });
mir('pillar', -6.3, -5.7, 0, B.y - B.thick, -16.9, -16.3, { noCam: true });
mir('pillar', -11.9, -11.3, 0, B.y - B.thick, -16.9, -16.3, { noCam: true });
mir('stairs', STAIRS.x0, STAIRS.x1, -1, B.y, STAIRS.z0, STAIRS.z1, { slope: { axis: 'x', a: 0, b: B.y } });
// lockers under the balcony: cover on the covered north walkway
mir('lockers', -4.6, -2.2, 0, 2.0, -22.9, -22.1);
add('lockers', -1.2, 1.2, 0, 2.0, -20.4, -19.4);

// ---------------- west: glass-roofed arcade ----------------
const A = ARCADE, T = 0.4, DH = 2.7;
function building(kindWall: string, kindE: string, hE: number) {
  // east wall with two doors
  mir(kindWall, -15 - T, -15, 0, A.h, A.z0, -12, {}, kindE, hE);
  mir(kindWall, -15 - T, -15, 0, A.h, -9, 2, {}, kindE, hE);
  mir(kindWall, -15 - T, -15, 0, A.h, 5, A.z1, {}, kindE, hE);
  // north + south walls with a door each
  for (const z of [A.z0, A.z1 - T]) {
    mir(kindWall, A.x0, -24, 0, A.h, z, z + T, {}, kindE, hE);
    mir(kindWall, -21, -15, 0, A.h, z, z + T, {}, kindE, hE);
  }
}
building('arcadewall', 'fence', CABINS.h);
// lintels + roof only on the arcade
add('lintel', -15 - T, -15, DH, A.h, -12, -9);
add('lintel', -15 - T, -15, DH, A.h, 2, 5);
add('lintel', -24, -21, DH, A.h, A.z0, A.z0 + T);
add('lintel', -24, -21, DH, A.h, A.z1 - T, A.z1);
add('glassroof', A.x0, A.x1, A.h, A.h + 0.3, A.z0, A.z1, { noCam: true });
// interior
add('booth', -24, -21, 0, 2.6, -4, 0);
for (const [z0, z1] of [[-14, -12.4], [-12.2, -10.6], [-8, -6.4], [-6.2, -4.6], [0.4, 2.0], [2.2, 3.8], [7.6, 9.2]]) add('cabinet', -29.6, -28.7, 0, 2.0, z0, z1);
add('cabinetrow', -18.8, -17.2, 0, 2.0, -7.5, -4.2);
add('cabinetrow', -18.8, -17.2, 0, 2.0, -1.8, 1.0);
add('airhockey', -28.3, -26.6, 0, 0.9, 4.2, 7.2);
add('claw', -18.9, -17.5, 0, 2.2, 7.2, 8.6);
add('pintable', -28.0, -26.6, 0, 1.2, -10.4, -8.2);

// ---------------- east: striped changing cabins (open air) ----------------
for (let z = -14.6; z < 10.5; z += 2.3) add('cabin', 27.6, 29.6, 0, 2.6, z, z + 2.1);
add('showers', 21, 24, 0, 2.6, -4, 0);
for (const [x, z] of [[17.2, -7.5], [17.2, -5.3], [17.2, -1.4], [24.8, 5.4], [24.8, 7.6], [21.6, -12.4], [17.4, 7.2]]) add('cabin', x, x + 2, 0, 2.6, z, z + 2.1);
add('bench', 20.5, 23.5, 0, 0.5, 4.2, 5.0);
add('bench', 25.2, 26.0, 0, 0.5, -11.5, -8.5);

// ---------------- spawn huts (team-gated doors) ----------------
const H = HUT;
mir('hutwall', H.x0, -25.5, 0, H.h, H.z0, H.z0 + T);
mir('hutwall', -22.5, H.x1, 0, H.h, H.z0, H.z0 + T);
mir('hutwall', H.x1 - T, H.x1, 0, H.h, H.z0, 20.5);
mir('hutwall', H.x1 - T, H.x1, 0, H.h, 23.5, H.z1);
mir('hutwall', H.x0, H.x1, 0, H.h, H.z1 - T, H.z1);
mir('hutlintel', -25.5, -22.5, DH, H.h, H.z0, H.z0 + T);
mir('hutlintel', H.x1 - T, H.x1, DH, H.h, 20.5, 23.5);
mir('hutroof', H.x0, H.x1, H.h, H.h + 0.3, H.z0, H.z1, { noCam: true });
mir('gate', -25.5, -22.5, 0, DH, H.z0 + 0.1, H.z0 + 0.3, { gate: 0, noCam: true });
mir('gate', H.x1 - 0.3, H.x1 - 0.1, 0, DH, 20.5, 23.5, { gate: 0, noCam: true });

// ---------------- promenades + south deck ----------------
mir('lifeguard', -12.6, -11.6, 0, 2.4, 5.4, 6.4);
mir('planter', -14.6, -13.4, 0, 1.0, -5.2, -2.2);
mir('planter', -14.6, -13.4, 0, 1.0, 7.5, 10.5);
for (let i = 0; i < 4; i++) mir('startblock', -9.95, -9.25, 0, 0.45, -13.9 + i * 2, -13.2 + i * 2);
add('kiosk', -3, 3, 0, 3.0, 20, 23.5);
mir('scorepost', -4.8, -4.2, 0, 9.5, 28.3, 28.9, { noCam: true });
mir('crate', -12, -10.5, 0, 1.3, 24.5, 26);
mir('deckchairs', -7.5, -5.2, 0, 0.9, 25.2, 26.4);

export interface Ladder { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; side: number }
export const LADDERS: Ladder[] = [
  { x0: -9, x1: -8.2, z0: -5.7, z1: -4.3, y0: POOL.deepY, y1: 0.3, side: -1 },
  { x0: 8.2, x1: 9, z0: -5.7, z1: -4.3, y0: POOL.deepY, y1: 0.3, side: 1 },
];

export const SPAWNS: { x: number; z: number; yaw: number }[][] = [
  [{ x: -26, z: 23.5, yaw: -1.4 }, { x: -24, z: 21.5, yaw: -1.57 }, { x: -21.5, z: 23.5, yaw: -1.3 }],
  [{ x: 26, z: 23.5, yaw: 1.4 }, { x: 24, z: 21.5, yaw: 1.57 }, { x: 21.5, z: 23.5, yaw: 1.3 }],
];

// ---------------- queries ----------------
export function topAt(s: Solid, x: number, z: number): number {
  if (!s.slope) return s.y1;
  const sl = s.slope;
  const t = sl.axis === 'x' ? (x - s.x0) / (s.x1 - s.x0) : (z - s.z0) / (s.z1 - s.z0);
  return sl.a + (sl.b - sl.a) * Math.min(1, Math.max(0, t));
}

/** highest walkable surface at (x,z) not above `maxY`. */
export function groundAt(x: number, z: number, maxY: number, team = -1): number {
  let g = -50;
  for (let i = 0; i < SOLIDS.length; i++) {
    const s = SOLIDS[i];
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    if (s.gate !== undefined && s.gate === team) continue;
    const t = topAt(s, x, z);
    if (t <= maxY && t > g) g = t;
  }
  return g;
}

export interface MoveResult { hitX: number; hitZ: number; hit: boolean }
const _mr: MoveResult = { hitX: 0, hitZ: 0, hit: false };

export interface Mover { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean }

/** Swept cylinder mover shared by players, bots and pinballs. Mutates `b`. Returns last horizontal hit normal. */
export function moveBody(b: Mover, r: number, h: number, dt: number, team = -1, stepH = STEP): MoveResult {
  _mr.hit = false; _mr.hitX = 0; _mr.hitZ = 0;
  const dist = Math.hypot(b.vx, b.vz) * dt;
  const n = Math.max(1, Math.ceil(dist / (r * 0.6)));
  const sdt = dt / n;
  for (let k = 0; k < n; k++) {
    b.x += b.vx * sdt; b.z += b.vz * sdt;
    for (let it = 0; it < 3; it++) {
      let any = false;
      for (let i = 0; i < SOLIDS.length; i++) {
        const s = SOLIDS[i];
        if (b.x + r <= s.x0 || b.x - r >= s.x1 || b.z + r <= s.z0 || b.z - r >= s.z1) continue;
        if (b.y + h <= s.y0 || (s.gate !== undefined && s.gate === team)) continue;
        const cx = b.x < s.x0 ? s.x0 : b.x > s.x1 ? s.x1 : b.x;
        const cz = b.z < s.z0 ? s.z0 : b.z > s.z1 ? s.z1 : b.z;
        if (b.y >= topAt(s, cx, cz) - stepH) continue;
        let dx = b.x - cx, dz = b.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        let nx: number, nz: number, pen: number;
        if (d2 > 1e-9) { const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = r - d; }
        else {
          // centre inside the footprint: leave through the nearest face
          const l = b.x - s.x0, rr = s.x1 - b.x, f = b.z - s.z0, bk = s.z1 - b.z;
          const m = Math.min(l, rr, f, bk);
          nx = 0; nz = 0;
          if (m === l) nx = -1; else if (m === rr) nx = 1; else if (m === f) nz = -1; else nz = 1;
          pen = m + r;
        }
        b.x += nx * pen; b.z += nz * pen;
        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) { _mr.hit = true; _mr.hitX = nx; _mr.hitZ = nz; }
        any = true;
      }
      if (!any) break;
    }
  }
  // vertical
  const prevY = b.y;
  b.y += b.vy * dt;
  const g = groundAt(b.x, b.z, prevY + stepH + 0.001, team);
  if (b.y <= g) { b.y = g; if (b.vy < 0) b.vy = 0; b.grounded = true; }
  else if (b.grounded && b.vy <= 0 && b.y - g <= stepH) { b.y = g; b.vy = 0; }
  else b.grounded = false;
  // ceilings
  if (b.vy > 0) {
    for (let i = 0; i < SOLIDS.length; i++) {
      const s = SOLIDS[i];
      if (s.slope || b.x + r * 0.7 <= s.x0 || b.x - r * 0.7 >= s.x1 || b.z + r * 0.7 <= s.z0 || b.z - r * 0.7 >= s.z1) continue;
      if (prevY + h <= s.y0 + 0.01 && b.y + h > s.y0) { b.y = s.y0 - h; b.vy = 0; }
    }
  }
  return _mr;
}

export interface RayHit { t: number; nx: number; ny: number; nz: number; solid: Solid | null }
const _hit: RayHit = { t: Infinity, nx: 0, ny: 1, nz: 0, solid: null };

export interface RayOpts { team?: number; cam?: boolean; shot?: boolean }

/** Ray vs arena. Direction need not be normalised; t is in units of (dx,dy,dz), limited to maxT. */
export function raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, o: RayOpts = {}): RayHit | null {
  let best = maxT, bnx = 0, bny = 0, bnz = 0, bs: Solid | null = null;
  const team = o.team ?? -1;
  for (let i = 0; i < SOLIDS.length; i++) {
    const s = SOLIDS[i];
    if (o.cam && s.noCam) continue;
    if (o.shot && s.rail) continue;
    if (s.gate !== undefined && s.gate === team) continue;
    let t0 = 0, t1 = best, nx = 0, ny = 0, nz = 0;
    // x slab
    if (Math.abs(dx) < 1e-9) { if (ox < s.x0 || ox > s.x1) continue; }
    else {
      let a = (s.x0 - ox) / dx, b = (s.x1 - ox) / dx, sg = -1;
      if (a > b) { const q = a; a = b; b = q; sg = 1; }
      if (a > t0) { t0 = a; nx = sg; ny = 0; nz = 0; }
      if (b < t1) t1 = b;
      if (t0 > t1) continue;
    }
    if (Math.abs(dy) < 1e-9) { if (oy < s.y0 || oy > s.y1) continue; }
    else {
      let a = (s.y0 - oy) / dy, b = (s.y1 - oy) / dy, sg = -1;
      if (a > b) { const q = a; a = b; b = q; sg = 1; }
      if (a > t0) { t0 = a; nx = 0; ny = sg; nz = 0; }
      if (b < t1) t1 = b;
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) { if (oz < s.z0 || oz > s.z1) continue; }
    else {
      let a = (s.z0 - oz) / dz, b = (s.z1 - oz) / dz, sg = -1;
      if (a > b) { const q = a; a = b; b = q; sg = 1; }
      if (a > t0) { t0 = a; nx = 0; ny = 0; nz = sg; }
      if (b < t1) t1 = b;
      if (t0 > t1) continue;
    }
    if (s.slope) {
      // inside the box the surface is y = top(x|z): f(t) = y(t) - top(t) is linear
      const sl = s.slope, len = sl.axis === 'x' ? s.x1 - s.x0 : s.z1 - s.z0;
      const k = (sl.b - sl.a) / len;
      const p0 = sl.axis === 'x' ? ox - s.x0 : oz - s.z0, pd = sl.axis === 'x' ? dx : dz;
      const f0 = oy + dy * t0 - (sl.a + k * (p0 + pd * t0));
      if (f0 > 0) {
        const fd = dy - k * pd;
        if (fd >= 0) continue;
        const th = t0 + f0 / -fd;
        if (th > t1) continue;
        t0 = th;
        const il = 1 / Math.hypot(1, k);
        nx = sl.axis === 'x' ? -k * il : 0; ny = il; nz = sl.axis === 'z' ? -k * il : 0;
      }
    }
    if (t0 < best) { best = t0; bnx = nx; bny = ny; bnz = nz; bs = s; }
  }
  if (!bs) return null;
  _hit.t = best; _hit.nx = bnx; _hit.ny = bny; _hit.nz = bnz; _hit.solid = bs;
  return _hit;
}

/** line of sight between two points (eye to eye) */
export function los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  return raycast(ax, ay, az, bx - ax, by - ay, bz - az, 1, { shot: true }) === null;
}

export function inCapture(x: number, y: number, z: number): boolean {
  const dx = x - CAPTURE.x, dz = z - CAPTURE.z;
  return dx * dx + dz * dz <= CAPTURE.r * CAPTURE.r && y <= CAPTURE.yMax;
}
