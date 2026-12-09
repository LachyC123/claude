// Hand-authored bot routes over THE LAST LIDO. West side is authored, east side mirrored.
import { groundAt } from './arena';

export interface NavNode { id: number; name: string; x: number; y: number; z: number; links: { to: number; cost: number; drop?: boolean }[]; tags: string[] }
export const NAV: NavNode[] = [];
const byName: Record<string, number> = {};

function node(name: string, x: number, z: number, tags: string[] = [], hi = false) {
  const y = groundAt(x, z, hi ? 5 : 0.6);
  byName[name] = NAV.length;
  NAV.push({ id: NAV.length, name, x, y, z, links: [], tags });
}
function link(a: string, b: string, oneWay = false, drop = false) {
  const A = NAV[byName[a]], Bn = NAV[byName[b]];
  if (!A || !Bn) throw new Error(`nav: missing ${a} or ${b}`);
  const cost = Math.hypot(A.x - Bn.x, A.z - Bn.z, A.y - Bn.y);
  A.links.push({ to: Bn.id, cost, drop });
  if (!oneWay) Bn.links.push({ to: A.id, cost });
}

// [name, x, z, tags, high?]
const SIDE: [string, number, number, string[], boolean?][] = [
  ['spawn', -24, 22, ['spawn']],
  ['hutN', -24, 14, []],
  ['hutE', -16.3, 22, []],
  ['sdeck', -8, 17.2, []],
  ['beach', -5, 14.5, ['pool']],
  ['alleyE', -13.5, 14, []],
  ['alleyP', -10.8, 12.5, []],
  ['promS', -10.8, 3.5, ['prom']],
  ['promM', -10.8, -4, ['prom']],
  ['promN', -10.8, -10.5, ['prom']],
  ['promF', -12.6, -17.9, []],
  ['doorSo', -13.8, 3.5, []],
  ['doorSi', -16.6, 3.5, ['flank']],
  ['doorNo', -13.8, -10.5, []],
  ['doorNi', -16.6, -10.5, ['flank']],
  ['flS', -22.5, 10, ['flank']],
  ['flSd', -22.5, 12.6, []],
  ['flWs', -25.3, 2, ['flank']],
  ['flWn', -25.3, -6.5, ['flank']],
  ['flEs', -20, 3.5, ['flank']],
  ['flEn', -20, -10.5, ['flank']],
  ['flN', -22.5, -13.5, ['flank']],
  ['flNd', -22.5, -17.6, []],
  ['stairB', -20.9, -21.2, []],
  ['stairT', -11.4, -21.2, ['balcony'], true],
  ['balS', -6.5, -18.5, ['balcony', 'perch'], true],
  ['underS', -8, -19.8, ['under']],
  ['rampM', -5.5, 7, ['pool']],
  ['pointS', -4.2, -0.5, ['pool', 'point']],
  ['deep', -5.5, -9.2, ['pool']],
  ['stepB', -8, -8.2, ['pool']],
  ['stepT', -8, -15.2, []],
  ['stepO', -10.8, -15.2, []],
  ['retreat', -13, 19, ['retreat']],
];
for (const side of [-1, 1]) {
  const sfx = side < 0 ? 'W' : 'E';
  for (const [n, x, z, tags, hi] of SIDE) node(n + sfx, side < 0 ? x : -x, z, tags, hi);
}
node('rampC', 0, 12, ['pool']);
node('pointC', 0, 4.5, ['pool', 'point']);
node('pointN', 0, -9.6, ['pool']);
node('deepN', 0, -13.5, ['pool']);
node('sdeckC', 0, 17.2, []);
node('underC', 0, -17.8, ['under']);
node('balC', 0, -19, ['balcony'], true);
node('balEdge', 0, -16.2, ['balcony', 'perch'], true);
node('boardTip', 0, -11.4, ['balcony'], true);

for (const s of ['W', 'E']) {
  const L = (a: string, b: string, ow = false, drop = false) => link(a.replace(/\$/g, s), b.replace(/\$/g, s), ow, drop);
  L('spawn$', 'hutN$'); L('spawn$', 'hutE$');
  L('hutE$', 'sdeck$'); L('hutE$', 'retreat$'); L('retreat$', 'sdeck$'); L('retreat$', 'alleyE$');
  L('sdeck$', 'beach$'); L('sdeck$', 'sdeckC'); L('sdeck$', 'alleyP$');
  L('hutN$', 'alleyE$'); L('hutN$', 'flSd$'); L('flSd$', 'flS$');
  L('alleyE$', 'alleyP$'); L('alleyP$', 'beach$'); L('alleyP$', 'promS$');
  L('promS$', 'promM$'); L('promM$', 'promN$'); L('promN$', 'promF$');
  L('promS$', 'doorSo$'); L('doorSo$', 'doorSi$'); L('doorSi$', 'flEs$');
  L('promN$', 'doorNo$'); L('doorNo$', 'doorNi$'); L('doorNi$', 'flEn$');
  L('flS$', 'flEs$'); L('flS$', 'flWs$'); L('flWs$', 'flWn$'); L('flEs$', 'flEn$');
  L('flWn$', 'flN$'); L('flEn$', 'flN$'); L('flN$', 'flNd$');
  L('flNd$', 'stairB$'); L('flNd$', 'promF$'); L('promF$', 'stairB$');
  L('stairB$', 'stairT$'); L('stairT$', 'balS$'); L('stairT$', 'balC'); L('balS$', 'balC'); L('balS$', 'balEdge');
  L('promF$', 'underS$'); L('underS$', 'underC');
  L('beach$', 'rampC'); L('beach$', 'rampM$'); L('rampM$', 'pointC'); L('rampM$', 'pointS$');
  L('pointS$', 'pointC'); L('pointS$', 'deep$'); L('deep$', 'pointN'); L('deep$', 'stepB$'); L('deep$', 'deepN');
  L('stepB$', 'stepT$'); L('stepT$', 'stepO$'); L('stepO$', 'promN$'); L('stepO$', 'promF$');
  // pool edge drops from the promenade
  L('promM$', 'pointS$', true, true); L('promN$', 'deep$', true, true); L('promS$', 'rampM$', true, true);
}
link('rampC', 'pointC'); link('rampC', 'sdeckC'); link('pointN', 'deepN');
link('balC', 'balEdge'); link('balEdge', 'boardTip'); link('boardTip', 'pointN', true, true);

export function navId(name: string) { return byName[name]; }

export function nearestNode(x: number, y: number, z: number, filter?: (n: NavNode) => boolean): NavNode {
  let best = NAV[0], bd = 1e9;
  for (const n of NAV) {
    if (filter && !filter(n)) continue;
    const d = Math.hypot(n.x - x, n.z - z) + Math.abs(n.y - y) * 4;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

/** A* with optional per-node cost bias (used to push bots onto different routes). */
export function findPath(from: number, to: number, bias?: (n: NavNode) => number): number[] {
  const g = new Float64Array(NAV.length).fill(1e9), came = new Int32Array(NAV.length).fill(-1);
  const open = new Set<number>([from]); g[from] = 0;
  const T = NAV[to];
  const hf = (n: NavNode) => Math.hypot(n.x - T.x, n.z - T.z);
  while (open.size) {
    let cur = -1, cf = 1e9;
    for (const i of open) { const f = g[i] + hf(NAV[i]); if (f < cf) { cf = f; cur = i; } }
    if (cur === to) break;
    open.delete(cur);
    for (const l of NAV[cur].links) {
      const c = g[cur] + l.cost + (bias ? Math.max(0, bias(NAV[l.to])) : 0);
      if (c < g[l.to]) { g[l.to] = c; came[l.to] = cur; open.add(l.to); }
    }
  }
  const path: number[] = [];
  if (g[to] >= 1e9) return path;
  for (let c = to; c !== -1; c = came[c]) path.unshift(c);
  return path;
}
