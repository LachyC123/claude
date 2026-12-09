// Walks every nav edge with the real shared mover and reports failures + spawn-to-point travel times.
import { NAV, findPath, navId } from '../shared/nav';
import { DT, newBody, stepPlayer, type SimWorld } from '../shared/sim';
import { SOLIDS, inCapture } from '../shared/arena';

const world: SimWorld = { time: 0, streams: [], bumpers: [], waves: [] };
function walk(a: number, b: number, team: number): number {
  const A = NAV[a], B = NAV[b];
  const body = newBody(A.x, A.y, A.z);
  for (let t = 0; t < 20; t += DT) {
    const dx = B.x - body.x, dz = B.z - body.z;
    if (Math.hypot(dx, dz) < 0.5 && Math.abs(body.y - B.y) < 1.2) return t;
    const yaw = Math.atan2(-dx, -dz);
    stepPlayer(body, { seq: 0, mx: 0, mz: 1, yaw, pitch: 0, b: 0 }, { speed: 6.2, team, frozen: false, speedMul: 1 }, world, DT);
  }
  return -1;
}
let bad = 0;
for (const n of NAV) for (const l of n.links) {
  const team = n.name.endsWith('E') ? 1 : 0;
  const t = walk(n.id, l.to, team);
  if (t < 0) { bad++; console.log(`FAIL ${n.name} -> ${NAV[l.to].name}`); }
  else l.cost = t * 6.2;
}
console.log(`${SOLIDS.length} solids, ${NAV.length} nodes, ${NAV.reduce((a, n) => a + n.links.length, 0)} edges, ${bad} failing`);
for (const [team, sfx] of [[0, 'W'], [1, 'E']] as const) {
  for (const [label, target, via] of [['point (centre lane)', 'pointC', ''], ['balcony', 'balEdge', ''], ['point via flank', 'pointC', 'fl']] as const) {
    const p = findPath(navId('spawn' + sfx), navId(target), via ? (n) => (n.tags.includes('flank') ? 0 : 6) : undefined);
    let t = 0;
    for (let i = 0; i < p.length - 1; i++) t += walk(p[i], p[i + 1], team);
    console.log(`team ${team} spawn -> ${label}: ${t.toFixed(1)}s  [${p.map((i) => NAV[i].name).join(' ')}]`);
  }
}
void inCapture;
process.exit(bad ? 1 : 0);
