// Pitch: x runs goal to goal, z across, y up. BIBS (team 0) defend -x and attack +x.
export const HALF_L = 22;
export const HALF_W = 13;
export const WALL_TOP = 9;          // invisible containment height
export const CEIL = 12;

// Goals sit in the end walls, mouth on the line x = ±HALF_L.
export const GOAL = { halfW: 2.7, h: 2.4, depth: 1.8, postR: 0.1 };
export const CREASE_R = 4.4;        // keeper's area: outfield players can't stand in it

export const GRAV = 24;
export const BALL_R = 0.38;
export const PLAYER_R = 0.55;
export const CARRY_H = 1.15;

export const RUN = 7.6;
export const SPRINT = 10.6;
export const CARRY_MUL = 0.96;
export const ACCEL = 46;

export const CATCH_MAX_SPEED = 23;  // faster balls deflect off bodies instead of being caught

export const TEAM_COLORS = [0xe2a43a, 0x39a6d6];
export const TEAM_DARK = [0x5a3a0a, 0x0e3a52];
export const KEEPER_COLORS = [0x52c25a, 0xd8508f];
export const TEAM_NAMES = ['BIBS', 'SHIRTS'];

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const gauss = () => { // approx standard normal
  let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) * 1.73;
};
export const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
export const goalX = (team) => (team === 0 ? HALF_L : -HALF_L);   // the goal this team attacks
export const ownGoalX = (team) => (team === 0 ? -HALF_L : HALF_L);
