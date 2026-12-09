// Operator + ability tuning. Server-authoritative; the client reads it for HUD and local feedback.

export type OpId = 'riptide' | 'clank';
export const OP_IDS: OpId[] = ['riptide', 'clank'];

export interface OpDef {
  id: OpId; name: string; role: string; blurb: string;
  hp: number; speed: number;
  fireInterval: number; projSpeed: number; projDmg: number; projGravity: number; projRadius: number; projLife: number; ricochet: number;
  abilityName: string; abilityCd: number; abilityHelp: string;
  ultName: string; ultHelp: string;
}

export const OPS: Record<OpId, OpDef> = {
  riptide: {
    id: 'riptide', name: 'RIPTIDE', role: 'Rescue skater',
    blurb: 'Lays rideable currents and surfs the team in on a breaker.',
    hp: 220, speed: 6.6,
    fireInterval: 0.3, projSpeed: 46, projDmg: 24, projGravity: 2, projRadius: 0.34, projLife: 1.6, ricochet: 0,
    abilityName: 'Slipstream', abilityCd: 11, abilityHelp: 'E: skate to record a path, E again to release a current anyone can ride. Jump to hop off.',
    ultName: 'Breaker', ultHelp: 'Q: a curling wave carries allies and shoves enemies.',
  },
  clank: {
    id: 'clank', name: 'CLANK', role: 'Change-machine repair bot',
    blurb: 'Banks brass tokens off walls and builds pinball routes.',
    hp: 260, speed: 5.9,
    fireInterval: 0.46, projSpeed: 38, projDmg: 34, projGravity: 7, projRadius: 0.3, projLife: 2.2, ricochet: 1,
    abilityName: 'Bumper', abilityCd: 9, abilityHelp: 'Hold E to preview, wheel to turn the arrow, release to place. Anyone who touches it is launched.',
    ultName: 'Multiball', ultHelp: 'Q: three giant pinballs batter enemies.',
  },
};

export const TEAM_NAMES = ['BLUE', 'RED'];
export const TEAM_COLORS = [0x4aa8ff, 0xff5b4a];
export const TEAM_CSS = ['#4aa8ff', '#ff5b4a'];

// --- Slipstream ---
export const STREAM = { recMax: 2.6, recSpeedMul: 1.35, sample: 0.5, minLen: 3, life: 10, speed: 14.5, halfW: 1.3 };
// --- Bumper ---
export const BUMPER = { r: 0.95, life: 22, range: 9, baseH: 7.5, baseV: 10.5, inH: 0.38, inV: 0.55, inFloor: 7, inCap: 10, cd: 0.7 };
// --- Breaker wave ---
export const WAVE = { cast: 0.55, speed: 16, life: 1.7, halfW: 4, depth: 1.8, dmg: 45, pop: 6.5 };
// --- Multiball ---
export const PINBALL = { cast: 0.5, r: 0.85, speed: 15, life: 7, dmg: 42, knock: 9, hitCapPerTarget: 3, rehit: 0.8, spread: 0.3 };

export const RESPAWN_TIME = 5;
export const REGEN_DELAY = 5;
export const REGEN_RATE = 28;
export const SCORE_TO_WIN = 100;
export const SCORE_PERIOD = 1.25; // seconds per point while owning
export const CAPTURE_TIME = 4.5;
export const MATCH_TIME = 360;
export const POINT_UNLOCK = 8;
export const COUNTDOWN = 4;
export const OVERTIME_FUSE = 3;
