import * as THREE from 'three';
import {
  HALF_L, HALF_W, GOAL, CREASE_R, GRAV, PLAYER_R, RUN, CATCH_MAX_SPEED, BALL_R,
  TEAM_COLORS, TEAM_NAMES, clamp, lerp, rand, gauss, goalX, ownGoalX,
} from './consts.js';
import { Player } from './player.js';
import { Ball } from './ball.js';
import { AI } from './ai.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// Goalkeeper skill by CPU level. react: seconds before a shot is read. err: misread of where it crosses (m).
// catchMax: fastest shot held cleanly (faster ones are parried). curveRead: how much of a bender's swing is expected.
const KEEP = [
  { react: 0.3, err: 0.6, catchMax: 17, curveRead: 0.1, speed: 0.88 },
  { react: 0.24, err: 0.45, catchMax: 19, curveRead: 0.3, speed: 1.0 },
  { react: 0.19, err: 0.32, catchMax: 21, curveRead: 0.5, speed: 1.08 },
];

export class Match {
  constructor(app, roster, opts) {
    this.app = app; this.scene = app.r.scene; this.audio = app.audio; this.fx = app.fx; this.ui = app.ui; this.input = app.input; this.arena = app.arena;
    this.opts = opts; // {diff, length, cap}
    this.ball = new Ball(this.scene, app.ballModel);
    this.players = [];
    this.teams = [0, 1].map((t) => ({ id: t, score: 0, meter: 0, players: [], keeper: null }));
    for (const r of roster) {
      const p = new Player(this, r.team, this.teams[r.team].players.length, r.ctrl, r.name);
      this.players.push(p); this.teams[r.team].players.push(p);
    }
    this.keepers = [0, 1].map((t) => {
      const k = new Player(this, t, 2, 'cpu', 'GK', true);
      this.teams[t].keeper = k; return k;
    });
    this.K = KEEP[opts.diff] || KEEP[1];
    this.ai = new AI(this, opts.diff);
    this.clock = opts.length; this.overtime = false;
    this.hitstop = 0; this.slow = 0; this.slowK = 1; this.shake = 0; this.shakeOn = app.settings.shake;
    this.cam = { x: 0, z: 0, look: V(), pos: V(0, 23, 27), zoom: 0 };
    this.state = 'countdown'; this.stateT = 0; this.first = true;
    this.stompT = 0;
    this.kickoff(true);
  }

  teamColor(t) { return TEAM_COLORS[t]; }
  makeModel(team, slot, keeper) { return this.app.makeModel(team, slot, keeper); }
  teamMeterFull(t) { return this.teams[t].meter >= 100; }
  mate(p) { return this.teams[p.team].players.find((q) => q !== p); }
  opponents(p) { return this.teams[1 - p.team].players; }
  get everyone() { return this.players.concat(this.keepers); }
  inCrease(x, z, pad = 0) {
    return Math.hypot(x - HALF_L, z) < CREASE_R + pad ? 1 : Math.hypot(x + HALF_L, z) < CREASE_R + pad ? -1 : 0;
  }

  kickoff(first) {
    this.ball.reset(); this.ball.frozen = true;
    this.fx.setTrail(false);
    for (const p of this.players) {
      p.reset();
      const s = p.team === 0 ? -1 : 1;
      const lead = p.slot === 0;
      p.pos.set(s * (lead ? 5.5 : 12), 0, lead ? (p.team === 0 ? -2.5 : 2.5) : (p.team === 0 ? 3.5 : -3.5));
      if (this.teams[p.team].players.length === 1) p.pos.z = 0;
      p.facing = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      p.setState('frozen');
    }
    for (const k of this.keepers) {
      k.reset(); const s = Math.sign(ownGoalX(k.team));
      k.pos.set(s * (HALF_L - 0.9), 0, 0); k.facing = s > 0 ? -Math.PI / 2 : Math.PI / 2; k.setState('frozen');
    }
    this.state = 'countdown'; this.stateT = first ? 2.4 : 1.4; this.cdShown = -1;
    this.ui.countdown('');
  }

  // ----- main loop -----
  update(rdt) {
    let dt = rdt;
    if (this.hitstop > 0) { this.hitstop -= rdt; dt = 0; }
    if (this.slow > 0) { this.slow -= rdt; dt *= this.slowK; }
    this.stateT -= rdt;
    switch (this.state) {
      case 'countdown': {
        const n = Math.ceil(this.stateT / 0.6);
        if (n !== this.cdShown && n <= 3 && n > 0) { this.cdShown = n; this.ui.countdown(String(n)); this.audio.play('beep'); }
        if (this.stateT <= 0) {
          this.state = 'play'; this.ui.countdown('GO!', true); this.audio.play('whistle'); this.audio.play('toss');
          // jump ball: tossed straight up from the centre spot
          this.ball.frozen = false; this.ball.pos.set(0, 1.2, 0); this.ball.vel.set(rand(-0.8, 0.8), 12.5, rand(-0.8, 0.8));
          for (const p of this.everyone) p.setState('normal');
          if (this.first) { this.audio.say('kickoff'); this.first = false; }
        }
        this.simulate(dt, false);
        break;
      }
      case 'play':
        if (dt > 0) {
          this.clock -= dt;
          if (this.clock <= 0 && !this.overtime) {
            this.clock = 0;
            if (this.teams[0].score === this.teams[1].score) {
              this.overtime = true; this.ui.callout('SUDDEN DEATH', 'NEXT GOAL WINS', '#fff', true); this.audio.play('whistle3'); this.audio.say('overtime', true);
            } else { this.endMatch(); break; }
          }
          this.stomp(dt);
        }
        this.simulate(dt, true);
        break;
      case 'goal':
        this.simulate(dt, false);
        if (this.stateT <= 0) {
          const cap = this.opts.cap;
          if (this.overtime || (cap && Math.max(this.teams[0].score, this.teams[1].score) >= cap) || (this.clock <= 0)) this.endMatch();
          else this.kickoff(false);
        }
        break;
      case 'end':
        this.simulate(dt, false);
        break;
    }
    this.updateCamera(rdt);
    this.ui.updateHUD(this, rdt);
  }

  // a full meter gets the stand stomping on the metal bleachers
  stomp(dt) {
    const full = [0, 1].filter((t) => this.teamMeterFull(t));
    if (!full.length) { this.stompT = 0; return; }
    this.stompT -= dt;
    if (this.stompT <= 0) { this.stompT = 0.46; this.stompN = (this.stompN || 0) + 1; this.audio.play(this.stompN % 3 === 0 ? 'clap' : 'stomp'); this.arena.ooh(0.25); }
  }

  simulate(dt, live) {
    const ball = this.ball;
    for (const p of this.players) {
      const inp = live ? (p.human ? this.humanIntent(p) : this.ai.think(p, dt)) : this.idleIntent;
      p.lastInp = inp;
      if (live && dt > 0) this.actions(p, inp, dt);
      p.update(dt, inp);
    }
    for (const k of this.keepers) {
      const inp = live ? this.keeperThink(k, dt) : this.idleIntent;
      k.lastInp = inp; k.update(dt, inp);
      if (dt > 0) this.keepInCrease(k);
    }
    if (dt > 0) {
      this.collide();
      this.creaseRule();
      if (live) this.tackles();
    }
    // ball
    if (dt > 0) {
      const evs = ball.update(dt, this);
      for (const e of evs) this.ballEvent(e);
      if (live && !ball.holder && !ball.frozen && !ball.inNet) { this.keeperCatches(); if (!ball.holder) this.catches(); }
    } else ball.update(0, this);
    // trail
    const bs = ball.speed();
    if (!ball.holder && ball.shot && bs > 12) {
      this.fx.trailOn || this.fx.setTrail(true, ball.registered ? 0xff3020 : ball.kind === 'express' ? 0xff8a20 : ball.kind === 'bender' ? 0x9fe3ff : ball.kind === 'lob' ? 0xffe080 : 0xffffff);
      this.fx.pushTrail(ball.pos, Math.min(0.32, bs * 0.011));
    } else if (this.fx.trailOn) { this.fx.pushTrail(ball.pos, 0); if (!ball.shot || ball.holder) this.fx.setTrail(false); }
    for (const p of this.everyone) p.render(dt);
    // shoe squeaks on hard cuts
    if (dt > 0) for (const p of this.players) {
      const v = p.vel; const pv = p._pv || (p._pv = V());
      const turn = v.x * pv.x + v.z * pv.z; const sp = Math.hypot(v.x, v.z), sp0 = Math.hypot(pv.x, pv.z);
      if (sp > 5 && sp0 > 5 && turn < sp * sp0 * 0.55 && (p.squeakT || 0) <= 0) { this.audio.play('squeak', p.human ? 1 : 0.5); p.squeakT = 0.35; }
      p.squeakT = (p.squeakT || 0) - dt; pv.copy(v);
    }
  }

  idleIntent = { mx: 0, mz: 0, sprint: false };

  humanIntent(p) {
    const d = this.input.get(p.ctrl);
    if (!d) return this.idleIntent;
    return {
      mx: d.cur.mx, mz: d.cur.mz, sprint: d.held('sprint'),
      passDown: d.pressed('pass'), passHeld: d.held('pass'), passUp: d.released('pass'),
      shootDown: d.pressed('shoot'), shootHeld: d.held('shoot'), shootUp: d.released('shoot'),
      lobDown: d.pressed('lob'), tackleDown: d.pressed('tackle'),
    };
  }

  // ----- actions -----
  actions(p, inp, dt) {
    if (!p.canAct) return;
    if (p.hasBall) {
      if (p.charging === 'drive') {
        if (inp.shootHeld) { p.charge = Math.min(1, p.charge + dt / 0.7); if (p.human && Math.random() < 0.3) this.audio.play('charge', p.charge); }
        else { this.throwDrive(p, p.charge, false); return; }
      } else if (p.charging === 'lob') {
        p.charge += dt / 0.32;
        if (p.charge >= 1) { this.throwLob(p); return; }
      } else {
        if (inp.shootDown) { p.charging = 'drive'; p.charge = 0; return; }
        if (inp.lobDown) { p.charging = 'lob'; p.charge = 0; return; }
        if (inp.passDown) p.passHold = 0;
        if (p.passHold >= 0) {
          if (inp.passHeld) p.passHold += dt;
          if (!inp.passHeld || p.passHold > 0.45) { const lob = p.passHold > 0.2; p.passHold = -1; this.pass(p, inp, lob); return; }
        }
        if (inp.tackleDown && p.state === 'normal') this.spin(p);
      }
    } else {
      p.passHold = -1; p.charging = null;
      if (inp.tackleDown && p.state === 'normal' && p.tackleCD <= 0) this.tackle(p, inp);
      if (inp.shootDown) p.expressArmed = 0.6;
      if (inp.passDown) { p.callT = 1.2; }
    }
  }

  aimPoint(p, lat) {
    const gx = goalX(p.team);
    const zt = clamp(p.pos.z * 0.2 + lat * 1.95, -(GOAL.halfW - 0.45), GOAL.halfW - 0.45);
    return { gx, zt };
  }
  aimPreview(p) {
    const lat = p.lastInp ? p.lastInp.mz : 0;
    let { gx, zt } = this.aimPoint(p, lat);
    const bender = Math.abs(lat) > 0.55 && Math.abs(gx - p.pos.x) > 5.5;
    if (bender) zt = clamp(-Math.sign(lat) * 1.95 + p.pos.z * 0.1, -2.3, 2.3);
    const hx = gx - p.pos.x, hz = zt - p.pos.z, hd = Math.hypot(hx, hz) || 1;
    let ax = hx / hd, az = hz / hd;
    if (bender) {
      const th = 0.42, s = Math.sign(lat);
      let nx = -az, nz = ax; if (nz * s < 0) { nx = -nx; nz = -nz; }
      const bx = ax * Math.cos(th) + nx * Math.sin(th), bz = az * Math.cos(th) + nz * Math.sin(th);
      ax = bx; az = bz;
    }
    return Math.atan2(ax, az);
  }

  throwDrive(p, charge, express) {
    const ball = this.ball; const team = this.teams[p.team];
    const li = p.lastInp || {};
    const lat = li.aimLat !== undefined ? li.aimLat : (li.mz || 0);
    const canBend = !li.noBend;
    const origin = V().set(p.pos.x + p.dir.x * 0.6, 1.75, p.pos.z + p.dir.z * 0.6);
    const registered = team.meter >= 100;
    let speed = express ? 37 : 21 + 13 * charge;
    if (registered) { speed = Math.max(speed, 33); team.meter = 0; }
    const gx = goalX(p.team), sgn = Math.sign(gx);
    let { zt } = this.aimPoint(p, lat);
    const dist = Math.hypot(gx - origin.x, zt - origin.z);
    const bender = canBend && !express && Math.abs(lat) > 0.55 && dist > 5.5;
    if (bender) zt = clamp(-Math.sign(lat) * 1.95 + p.pos.z * 0.1, -2.3, 2.3);
    let sig = (0.1 + dist * 0.021) * (express ? 0.55 : 1) * (p.winded ? 1.9 : 1) * (charge > 0.97 ? 1.2 : 1) * (dist > 28 ? 2 : 1);
    if (!p.human) sig *= this.ai.aimMul;
    zt += gauss() * sig;
    // height: harder shots tend to rise; the top corners are the keeper's blind spot
    const ty = clamp(0.75 + charge * 0.5 + (li.aimHigh || 0) + gauss() * sig * 0.45, 0.45, 2.3);
    const tx = gx + sgn * 0.6;
    const hx = tx - origin.x, hz = zt - origin.z, hd = Math.hypot(hx, hz);
    const ax = hx / hd, az = hz / hd;
    const vel = V(); let curve = null; let T;
    if (bender) {
      const th = 0.42; const s = Math.sign(lat);
      // n: unit perpendicular pointing to the stick side (z)
      let nx = -az, nz = ax; if (nz * s < 0) { nx = -nx; nz = -nz; }
      const along = speed * Math.cos(th); T = hd / along;
      vel.set((ax * Math.cos(th) + nx * Math.sin(th)) * speed, 0, (az * Math.cos(th) + nz * Math.sin(th)) * speed);
      const acc = 2 * speed * Math.sin(th) / T;
      curve = V().set(-nx * acc, 0, -nz * acc);
    } else {
      T = hd / speed; vel.set(ax * speed, 0, az * speed);
    }
    vel.y = (ty - origin.y + 0.5 * GRAV * T * T) / T;
    this.ball.pos.copy(origin);
    const kind = registered ? 'registered' : express ? 'express' : bender ? 'bender' : 'drive';
    ball.release(p, vel, kind, curve); ball.registered = registered;
    p.charging = null; p.charge = 0; p.throwT = 1; p.throwKind = 'drive'; p.pickupCD = 0.35;
    p.stamina = Math.max(0, p.stamina - 6); p.stats.shots = (p.stats.shots || 0) + 1;
    this.audio.play(express ? 'express' : 'throw', 0.6 + charge * 0.6);
    this.shakeIt(express || registered ? 0.35 : 0.12 + charge * 0.15);
    this.fx.dust(p.pos, 5, 0x9a968a, 2.5);
    if (express) { this.ui.callout('ONE-TIMER', '', '#ff8a20'); this.audio.say('express'); this.hitstop = 0.06; }
    if (registered) { this.ui.callout('STOMP SHOT', 'THE STAND BROUGHT IT', '#ff3020'); this.audio.say('registered', true); this.hitstop = 0.08; this.audio.play('stomp'); }
    if (bender) this.ui.ticker(`${p.name}: bender`, p.team);
  }

  // lob: a chip that drops under the bar. Beats a keeper who has come off the line.
  throwLob(p) {
    const ball = this.ball;
    const lat = p.lastInp ? (p.lastInp.aimLat !== undefined ? p.lastInp.aimLat : p.lastInp.mz) : 0;
    const origin = V().set(p.pos.x + p.dir.x * 0.5, 1.3, p.pos.z + p.dir.z * 0.5);
    const gx = goalX(p.team), sgn = Math.sign(gx);
    const d = Math.hypot(gx - origin.x, origin.z);
    let sig = (0.07 + 0.0036 * d * d) * (p.winded ? 1.8 : 1);
    if (!p.human) sig *= this.ai.aimMul;
    const zt = clamp(lat * 1.9, -2.1, 2.1) + gauss() * sig;
    const ty = GOAL.h - 0.72 + gauss() * sig * 0.4;
    const tx = gx - sgn * 0.15;
    const T = 0.5 + d / 19;
    const vel = V((tx - origin.x) / T, (ty - origin.y + 0.5 * GRAV * T * T) / T, (zt - origin.z) / T);
    ball.pos.copy(origin); ball.release(p, vel, 'lob');
    p.charging = null; p.charge = 0; p.throwT = 1; p.throwKind = 'lob'; p.pickupCD = 0.35; p.stats.shots = (p.stats.shots || 0) + 1;
    this.audio.play('throw', 0.5); this.ui.ticker(`${p.name}: lob`, p.team);
    this.arena.ooh(0.8);
  }

  // throw from origin to a moving target; lob loops it over bodies
  launchTo(p, mate, lob, speed = 19) {
    const ball = this.ball;
    const aimAt = mate.pos;
    p.facing = Math.atan2(aimAt.x - p.pos.x, aimAt.z - p.pos.z);
    const origin = V().set(p.pos.x + p.dir.x * 0.55, 1.3, p.pos.z + p.dir.z * 0.55);
    let T = 0.5; const target = mate.pos.clone();
    for (let i = 0; i < 3; i++) {
      const d = Math.hypot(target.x - origin.x, target.z - origin.z);
      T = lob ? 0.5 + d / 13 : d / speed;
      target.set(clamp(mate.pos.x + mate.vel.x * T * 0.85, -HALF_L + 1, HALF_L - 1), 0, clamp(mate.pos.z + mate.vel.z * T * 0.85, -HALF_W + 1, HALF_W - 1));
    }
    const ty = 1.2;
    const vel = V((target.x - origin.x) / T, (ty - origin.y + 0.5 * GRAV * T * T) / T, (target.z - origin.z) / T);
    ball.pos.copy(origin); ball.release(p, vel, 'pass'); ball.intended = mate;
    p.throwT = 1; p.throwKind = 'pass'; p.pickupCD = 0.3; p.stats.passes++;
    this.audio.play('pass');
  }

  pass(p, inp, lob) {
    const ball = this.ball, mate = this.mate(p);
    const sm = Math.hypot(inp.mx, inp.mz);
    let toMate = !!mate;
    if (mate && sm > 0.5) {
      const ang = Math.acos(clamp((inp.mx * (mate.pos.x - p.pos.x) + inp.mz * (mate.pos.z - p.pos.z)) / (sm * (mate.pos.distanceTo(p.pos) || 1)), -1, 1));
      if (ang > 1.25) toMate = false;
    }
    if (toMate) { this.launchTo(p, mate, lob); return; }
    const dx = sm > 0.1 ? inp.mx / sm : p.dir.x, dz = sm > 0.1 ? inp.mz / sm : p.dir.z;
    p.facing = Math.atan2(dx, dz);
    const origin = V().set(p.pos.x + p.dir.x * 0.55, 1.3, p.pos.z + p.dir.z * 0.55);
    const target = V(clamp(p.pos.x + dx * 11, -HALF_L + 1, HALF_L - 1), 0, clamp(p.pos.z + dz * 11, -HALF_W + 1, HALF_W - 1));
    const d = Math.hypot(target.x - origin.x, target.z - origin.z);
    const T = lob ? 0.5 + d / 13 : d / 15;
    const vel = V((target.x - origin.x) / T, (1.2 - origin.y + 0.5 * GRAV * T * T) / T, (target.z - origin.z) / T);
    ball.pos.copy(origin); ball.release(p, vel, 'pass'); ball.intended = null;
    p.throwT = 1; p.throwKind = 'pass'; p.pickupCD = 0.3; p.stats.passes++;
    this.audio.play('pass');
  }

  spin(p) {
    if (p.stamina < 10 || (p.spinCD || 0) > performance.now()) return;
    p.setState('spin', 0.38); p.spinT = 0; p.stamina -= 12; p.spinCD = performance.now() + 700;
    this.audio.play('whiff');
  }

  tackle(p, inp) {
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const sm = Math.hypot(inp.mx, inp.mz);
    if (sm > 0.2) p.facing = Math.atan2(inp.mx, inp.mz);
    const d = p.dir;
    if (inp.sprint && p.stamina >= 18 && sp > RUN * 0.85) {
      p.setState('dive', 0.4); p.stamina -= 24; p.tackleCD = 1.8;
      const v = Math.max(sp, RUN) + 3.6; p.vel.set(d.x * v, 0, d.z * v);
      this.audio.play('whiff'); this.audio.play('squeak', 1.2); this.fx.dust(p.pos, 6, 0x9a968a, 3);
    } else if (p.stamina >= 7) {
      p.setState('bump', 0.27); p.stamina -= 13; p.tackleCD = 1.15;
      const v = Math.max(sp, RUN * 0.9) * 1.22; p.vel.set(d.x * v, 0, d.z * v);
      this.audio.play('whiff');
    }
    p.hitList.clear(); p.stats.tackles++;
  }

  // ----- goalkeepers -----
  keeperThink(k, dt) {
    const b = this.ball, K = this.K, out = { mx: 0, mz: 0, sprint: false };
    const gx = ownGoalX(k.team), s = Math.sign(gx);  // s: which end (+1 = +x)
    const m = k.kmem || (k.kmem = { tz: 0, tx: gx - s, read: null, readAt: -1, dove: false });
    if (b.holder !== k && !k.canAct) return out;
    // holding: wait for a teammate to get open, then throw it out
    if (b.holder === k) {
      k.holdT -= dt;
      const tx = gx - s * 1.6; out.mx = clamp((tx - k.pos.x) * 0.6, -1, 1); out.mz = clamp(-k.pos.z * 0.4, -1, 1);
      if (k.holdT <= 0) this.keeperThrow(k);
      return out;
    }
    let tx, tz, sprint = false; m.fetch = false; m.shuffle = false; m.backpedal = false;
    const toward = !b.holder && !b.frozen && s * b.vel.x > 3;
    if (toward && b.airT >= K.react) {
      // read the shot: where does it cross my line, and when?
      if (!m.read || b.airT - m.readAt > 0.12) {
        const kx = k.pos.x;
        const t = (kx - b.pos.x) / (b.vel.x || 1e-3);
        if (t > 0 && t < 1.6) {
          const cz = b.curve.z * K.curveRead;
          const z = b.pos.z + b.vel.z * t + 0.5 * cz * t * t + gauss() * K.err * (0.45 + t);
          const y = b.pos.y + b.vel.y * t - 0.5 * GRAV * t * t;
          // and where it comes down at the goal line, for balls dropping over the top
          const tL = (gx - s * 0.2 - b.pos.x) / (b.vel.x || 1e-3);
          const yL = b.pos.y + b.vel.y * tL - 0.5 * GRAV * tL * tL;
          const zL = b.pos.z + b.vel.z * tL + gauss() * K.err * 0.5;
          m.read = { z, y, t, at: performance.now(), drop: y > 2.2 && yL < GOAL.h + 0.3 && Math.abs(zL) < GOAL.halfW + 0.5 ? { z: zL, t: tL } : null }; m.readAt = b.airT;
        } else m.read = null;
      }
      if (m.read) {
        const r = m.read; const tl = r.t - (b.airT - m.readAt);
        const dz = r.z - k.pos.z;
        const onTarget = Math.abs(r.z) < GOAL.halfW + 0.9 && r.y < GOAL.h + 0.8;
        if (r.drop) {
          // over my head: back-pedal to the line under it
          tx = gx - s * 0.35; tz = r.drop.z; m.shuffle = true; m.backpedal = true;
        } else if (onTarget) {
          tx = k.pos.x; tz = r.z; m.shuffle = true;
          // too far to step: dive across
          if (!m.dove && k.state === 'normal' && Math.abs(dz) > 0.75 && tl < 0.34 && tl > 0.02) {
            const dir = V(-s * 0.18, 0, Math.sign(dz)).normalize();
            const need = Math.abs(dz) - 0.55;
            const v = clamp(need / Math.max(0.14, tl) + 0.5, 4, 5.4) * K.speed;
            k.facing = Math.atan2(dir.x, dir.z); k.setState('dive', 0.42); k.vel.set(dir.x * v, 0, dir.z * v);
            k.kdive = { dir, high: r.y > 1.5 }; m.dove = true;
            this.audio.play('whiff'); this.audio.play('squeak', 0.9);
          }
        }
      }
    } else { m.read = null; m.dove = false; }
    if (tx === undefined) {
      const loose = !b.holder && !b.frozen && this.inCrease(b.pos.x, b.pos.z, 0.6) === s && b.speed() < 13 && b.pos.y < 2.6;
      m.fetch = loose;
      if (loose) { tx = b.pos.x + b.vel.x * 0.15; tz = b.pos.z + b.vel.z * 0.15; sprint = true; }
      else {
        // stand on the line from goal centre to the ball; come off it as the ball gets close
        const bx = b.pos.x, bz = b.pos.z; const dx = bx - gx, dz = bz; const d = Math.hypot(dx, dz) || 1;
        const carrierClose = b.holder && b.holder.team !== k.team && d < 11;
        let r = d > 15 ? 0.6 : lerp(1.5, 0.6, (d - 5) / 10);
        if (carrierClose) r += 0.3;
        r = clamp(r, 0.5, 1.9);
        tx = gx + dx / d * r; tz = clamp(dz / d * r * 1.15, -(GOAL.halfW - 0.5), GOAL.halfW - 0.5);
        if (s * (gx - tx) < 0.5) tx = gx - s * 0.5;
      }
    }
    const ddx = tx - k.pos.x, ddz = tz - k.pos.z, l = Math.hypot(ddx, ddz);
    // keepers shuffle sideways: slower than a sprint
    if (l > 0.08) { const kk = Math.min(1, l / 0.6) * (sprint ? 1 : (m.backpedal ? 0.52 : 0.72) * K.speed); out.mx = ddx / l * kk; out.mz = ddz / l * kk; }
    out.sprint = sprint;
    // keep facing the play while shuffling (except when running onto a loose ball)
    if (!m.fetch) out.face = Math.atan2(b.pos.x - k.pos.x, b.pos.z - k.pos.z);
    return out;
  }

  keepInCrease(k) {
    const gx = ownGoalX(k.team), s = Math.sign(gx);
    const dx = k.pos.x - gx, dz = k.pos.z, d = Math.hypot(dx, dz), R = CREASE_R - 0.35;
    if (d > R) { k.pos.x = gx + dx / d * R; k.pos.z = dz / d * R; }
    if (s * k.pos.x > HALF_L - 0.4) k.pos.x = s * (HALF_L - 0.4);
  }

  keeperCatches() {
    const b = this.ball;
    for (const k of this.keepers) {
      if (b.holder) return;
      if (b.noCatch.has(k) || ['down', 'celebrate', 'sulk', 'frozen', 'stumble'].includes(k.state)) continue;
      let hit = false; let cap = 2.5;
      const dx = b.pos.x - k.pos.x, dz = b.pos.z - k.pos.z;
      if (k.state === 'dive' || k.state === 'slide') {
        const dir = k.kdive ? k.kdive.dir : k.dir; const len = k.state === 'dive' ? 0.65 : 0.85;
        const t = clamp(dx * dir.x + dz * dir.z, 0, len); const ex = dx - dir.x * t, ez = dz - dir.z * t;
        const ymax = k.state === 'slide' ? 0.85 : (k.kdive && k.kdive.high ? 2.05 : 1.6);
        hit = Math.hypot(ex, ez) < (k.state === 'dive' ? 0.46 : 0.42) && b.pos.y < ymax;
        cap = k.state === 'dive' ? this.K.catchMax - 4 : 10;
      } else {
        const d = Math.hypot(dx, dz);
        // body always blocks; arms only once the shot has been read
        const seen = !b.shot || (k.kmem && k.kmem.read);
        hit = (d < 0.6 && b.pos.y < 2.3) || (seen && d < 0.95 && b.pos.y > 0.6 && b.pos.y < 2.25);
        cap = this.K.catchMax;
      }
      if (!hit) continue;
      const sp = b.speed(), s = Math.sign(ownGoalX(k.team));
      const isShot = b.throwTeam !== k.team && b.throwTeam >= 0 && (b.shot || sp > 14);
      // a stomp shot flattens the keeper: usually it carries on in, sometimes it's palmed out and the keeper is left on the floor
      if (b.registered && b.throwTeam !== k.team) {
        k.knockDown(1.1, V(b.vel.x, 0, b.vel.z).normalize(), 5, true);
        b.noCatch.set(k, 0.6);
        this.hitFX(k.pos, V(-s, 0, 0), 1, false); this.audio.play('hit'); this.hitstop = 0.1; this.shakeIt(0.5);
        if (Math.random() < 0.55) { b.vel.multiplyScalar(0.9); this.ui.ticker('Straight through the keeper', b.throwTeam); continue; }
        b.vel.set(-s * rand(6, 10), rand(4, 7), (Math.sign(b.pos.z - k.pos.z) || 1) * rand(3, 7)); b.curve.set(0, 0, 0);
        b.shot = false; b.kind = 'parry'; b.registered = false; b.lastTouchTeam = k.team; k.stats.saves++;
        this.ui.callout('SAVED', 'and the keeper is down', this.hex(k.team)); this.audio.play('save'); this.arena.ooh(2);
        return;
      }
      if (sp <= cap) {
        b.attachTo(k); k.holdT = rand(0.7, 1.15); k.secureT = 9;
        this.audio.play('catch', Math.min(1.2, 0.4 + sp / 15));
        if (isShot) { k.stats.saves++; this.ui.callout('SAVED', `${TEAM_NAMES[k.team]} keeper holds it`, this.hex(k.team)); this.audio.play('save'); this.arena.ooh(1); this.addMeter(k.team, 6); }
        return;
      }
      // parry: palm it back into play
      const side = Math.sign(b.pos.z - k.pos.z) || (Math.random() < 0.5 ? -1 : 1);
      const out = 3 + sp * 0.18;
      b.vel.set(-s * out * rand(0.6, 1), rand(3, 6.5), side * rand(2, 6) + b.vel.z * 0.2);
      if (b.pos.y > 1.9 && Math.random() < 0.5) { b.vel.y = 7.5; b.vel.x = -s * 1.5; } // tipped over the bar onto the roof of the net
      b.curve.set(0, 0, 0); b.shot = false; b.kind = 'parry'; b.registered = false;
      b.noCatch.set(k, 0.45); b.lastTouchTeam = k.team;
      if (isShot) {
        k.stats.saves++;
        this.ui.callout('SAVED', `${TEAM_NAMES[k.team]} keeper`, this.hex(k.team)); this.audio.play('save'); this.audio.say('block');
        this.hitstop = 0.07; this.shakeIt(0.3); this.fx.sparks(b.pos.clone(), 10, 0xffffff, 6); this.arena.ooh(1.3); this.addMeter(k.team, 8);
      } else this.audio.play('bump');
      return;
    }
  }

  keeperThrow(k) {
    const mates = this.teams[k.team].players.filter((q) => !q.grounded && q.state !== 'frozen');
    if (!mates.length) { k.holdT = 0.3; return; }
    const s = Math.sign(goalX(k.team));
    let best = null, bs = -1e9;
    for (const q of mates) {
      const open = this.ai.nearestOpp(q).d;
      const lane = this.ai.laneClear(k, q.pos.x, q.pos.z, null, 1.4);
      const score = Math.min(open, 6) * 1.2 + s * q.pos.x * 0.15 + (lane ? 3 : 0) - (this.inCrease(q.pos.x, q.pos.z, 1.5) ? 4 : 0);
      if (score > bs) { bs = score; best = q; }
    }
    const lob = !this.ai.laneClear(k, best.pos.x, best.pos.z, null, 1.4);
    this.launchTo(k, best, lob, 20);
    k.stats.passes--; // keeper throws don't count as passes
    k.secureT = 0; k.pickupCD = 0.5;
  }

  // ----- interactions -----
  collide() {
    const P = this.everyone;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a.grounded || b.grounded) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = PLAYER_R * 2;
      if (d < min && d > 1e-4) {
        // keepers are planted: outfield players slide off them
        const wa = a.keeper ? 0 : b.keeper ? 1 : 0.5, wb = 1 - wa;
        const k = (min - d) / d; a.pos.x -= dx * k * wa; a.pos.z -= dz * k * wa; b.pos.x += dx * k * wb; b.pos.z += dz * k * wb;
      }
    }
  }

  // outfield players can't stand in either keeper's area
  creaseRule() {
    for (const p of this.players) {
      for (const s of [-1, 1]) {
        const cx = s * HALF_L, dx = p.pos.x - cx, dz = p.pos.z, d = Math.hypot(dx, dz), R = CREASE_R;
        if (d < R) {
          const nx = d > 1e-3 ? dx / d : -s, nz = d > 1e-3 ? dz / d : 0;
          p.pos.x = cx + nx * R; p.pos.z = nz * R;
          const vn = p.vel.x * nx + p.vel.z * nz; if (vn < 0) { p.vel.x -= vn * nx; p.vel.z -= vn * nz; }
        }
      }
    }
  }

  tackles() {
    for (const t of this.players) {
      const active = (t.state === 'bump' && t.stateT < 0.2 && t.stateT > 0.03) || t.state === 'dive';
      if (!active) continue;
      const d = t.dir;
      const hx = t.pos.x + d.x * 0.7, hz = t.pos.z + d.z * 0.7;
      const reach = t.state === 'dive' ? 1.15 : 0.95;
      for (const v of this.opponents(t)) {
        if (!v.tackleable || t.hitList.has(v) || v.state === 'frozen') continue;
        if (Math.hypot(v.pos.x - hx, v.pos.z - hz) > reach) continue;
        t.hitList.add(v);
        this.resolveHit(t, v);
        if (t.state !== 'bump' && t.state !== 'dive') break;
      }
    }
  }

  strength(t) {
    const d = t.dir;
    let s = Math.max(0, t.vel.x * d.x + t.vel.z * d.z);
    if (t.state === 'dive') s += 3;
    if (t.stamina < 15) s *= 0.75;
    return s;
  }

  resolveHit(t, v) {
    const ball = this.ball;
    const d = t.dir.clone();
    // clean spin = juke
    if (v.state === 'spin' && v.spinT > 0.05 && v.spinT < 0.8) {
      t.setState(t.state === 'dive' ? 'slide' : 'stumble', 0.75); t.vel.multiplyScalar(0.5);
      v.stats.jukes++; this.addMeter(v.team, 11);
      this.ui.callout('JUKED', `${v.name} spun ${t.name}`, this.hex(v.team)); this.audio.play('juke'); this.audio.say('juke');
      this.slowmo(0.35, 0.4); this.arena.ooh(1);
      v.vel.addScaledVector(v.dir, 4);
      return;
    }
    // head-on clash between two tacklers
    if ((v.state === 'bump' || v.state === 'dive') && v.dir.dot(d) < -0.4) {
      const st = this.strength(t), sv = this.strength(v);
      if (Math.abs(st - sv) < Math.max(st, sv) * 0.18) {
        t.setState('stumble', 0.45); v.setState('stumble', 0.45);
        t.vel.set(-d.x * 5, 0, -d.z * 5); v.vel.set(d.x * 5, 0, d.z * 5);
        this.hitFX(t.pos.clone().lerp(v.pos, 0.5), d, 0.6, false); this.ui.ticker('CLASH');
        this.audio.play('bump'); this.hitstop = 0.08; this.shakeIt(0.3);
        return;
      }
      if (sv > st) { v.hitList.add(t); this.resolveHit(v, t); return; }
    }
    if (ball.holder === v && v.secureT > 0) {
      t.setState('stumble', 0.45); t.vel.set(-d.x * 4, 0, -d.z * 4);
      this.audio.play('bump'); this.fx.ring(v.pos, 0xffffff, 2, 0.25); this.ui.ticker(`${v.name} holds on`, v.team);
      return;
    }
    const s = this.strength(t);
    const behind = v.dir.dot(d) > 0.45;
    // carrier squared up to a bump: fend it off
    if (ball.holder === v && t.state === 'bump' && v.dir.dot(d) < -0.35 && !v.winded && v.state !== 'spin') {
      t.setState('stumble', 0.5); t.vel.set(-d.x * 5, 0, -d.z * 5);
      v.setState('stumble', 0.22); v.vel.set(d.x * 4, 0, d.z * 4); v.stamina = Math.max(0, v.stamina - 14);
      this.audio.play('bump'); this.hitstop = 0.06; this.shakeIt(0.2); this.fx.ring(v.pos, 0xffffff, 2.2, 0.25);
      this.ui.ticker(`${v.name} braces`, v.team); v.stats.jukes++;
      return;
    }
    const stamp = (behind && t.state === 'dive') || s > 19;
    const hadBall = ball.holder === v;
    const kb = 3 + s * 0.45;
    v.knockDown(hadBall ? (stamp ? 1.45 : 1.0) : (stamp ? 1.1 : 0.72), d, kb, !behind);
    v.pickupCD = 0.5;
    if (t.state === 'bump') { t.vel.multiplyScalar(0.35); t.stateT = Math.min(t.stateT, 0.08); }
    t.stats.tackles++;
    if (hadBall) {
      const side = V(-d.z, 0, d.x).multiplyScalar(rand(-2.5, 2.5));
      const vel = V(d.x * (4 + s * 0.35), 5.5 + s * 0.15, d.z * (4 + s * 0.35)).add(side);
      ball.release(null, vel, 'fumble'); ball.noCatch.set(v, 0.6); ball.noCatch.set(t, 0.12); ball.pos.y = 1.3;
      ball.lastTouchTeam = v.team;
      t.stats.steals++;
      this.addMeter(t.team, stamp ? 14 : 4);
    } else this.addMeter(t.team, stamp ? 6 : 1);
    if (stamp) {
      t.stats.stamps++;
      this.audio.silenceBeat(130);
      setTimeout(() => this.audio.play('stamp'), 135);
      this.hitstop = 0.17; this.slowmo(0.5, 0.35); this.shakeIt(0.9); this.app.r.flash = 0.6;
      this.ui.callout('WRECKED', `${t.name} on ${v.name}`, this.hex(t.team)); this.audio.say('stamp', true);
      this.hitFX(v.pos, d, 1.5, true); this.arena.ooh(2);
    } else if (hadBall) {
      this.audio.play('hit'); this.hitstop = 0.1; this.shakeIt(0.5);
      this.ui.callout('STRIPPED', `${t.name} takes it off ${v.name}`, this.hex(t.team)); this.audio.say('steal');
      this.hitFX(v.pos, d, 1.1, true); this.arena.ooh(1.2);
    } else {
      this.audio.play('bump'); this.hitstop = 0.06; this.shakeIt(0.25);
      this.hitFX(v.pos, d, 0.6, false);
      this.ui.ticker(`${t.name} flattened ${v.name}`, t.team);
    }
  }

  hitFX(pos, d, k, big) {
    if (big) this.fx.sweat(pos, d, Math.round(6 + k * 8));
    this.fx.ring(pos, 0xffffff, 2 + k * 2.5, 0.3);
    this.fx.sparks(V(pos.x, 1.2, pos.z), Math.round(6 + k * 10), 0xffe2a0, 6 + k * 4);
    this.fx.dust(pos, Math.round(4 + k * 6), 0xb8c4c0, 2 + k * 2);
  }

  catches() {
    const ball = this.ball; const sp = ball.speed();
    if (ball.pos.y > 2.45) return;
    if (this.inCrease(ball.pos.x, ball.pos.z, -0.15)) return; // the keeper's ball
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (['down', 'slide', 'frozen', 'dive', 'celebrate', 'sulk'].includes(p.state)) continue;
      if (p.pickupCD > 0 || ball.noCatch.has(p)) continue;
      if (ball.kind === 'pass' && ball.throwTeam !== p.team && ball.airT < 0.1) continue;
      const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      const reach = (ball.intended === p ? 1.2 : ball.kind === 'pass' && ball.throwTeam !== p.team ? 0.8 : 0.95) + (p.state === 'stumble' ? -0.3 : 0);
      if (d < reach && d < bd) { best = p; bd = d; }
    }
    if (!best) return;
    const p = best;
    if (sp > CATCH_MAX_SPEED || (p.state === 'stumble')) {
      if (bd > 0.8 || ball.pos.y > 2.1) return;
      const n = V(ball.pos.x - p.pos.x, 0, ball.pos.z - p.pos.z).normalize();
      if (ball.registered && ball.throwTeam !== p.team) {
        p.knockDown(1.1, V(ball.vel.x, 0, ball.vel.z).normalize(), 6, true);
        ball.vel.multiplyScalar(0.92); ball.noCatch.set(p, 0.5);
        this.hitFX(p.pos, n.clone().negate(), 1, true); this.audio.play('hit'); this.hitstop = 0.1; this.shakeIt(0.5);
        this.ui.ticker(`${p.name} got run over`, 1 - p.team);
        return;
      }
      const vn = ball.vel.dot(n);
      if (vn < 0) ball.vel.addScaledVector(n, -2 * vn);
      ball.vel.multiplyScalar(0.42); ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 3.5; ball.curve.set(0, 0, 0);
      ball.noCatch.set(p, 0.25); ball.shot = false;
      if (ball.throwTeam !== p.team && ball.throwTeam >= 0) {
        p.stats.blocks++; this.ui.callout('BLOCKED', p.name, this.hex(p.team)); this.audio.play('block'); this.audio.say('block'); this.addMeter(p.team, 6);
        this.hitstop = 0.07; this.shakeIt(0.3); this.fx.sparks(ball.pos.clone(), 12, 0xffffff, 7);
      } else this.audio.play('bump');
      return;
    }
    const intercepted = ball.kind === 'pass' && ball.throwTeam >= 0 && ball.throwTeam !== p.team;
    const completed = ball.kind === 'pass' && ball.throwTeam === p.team;
    const wasPass = completed && p.expressArmed > 0;
    const secure = completed ? 0.5 : 0.85;
    ball.attachTo(p); p.secureT = secure;
    this.audio.play('catch', Math.min(1.2, 0.4 + sp / 15));
    if (intercepted) { this.ui.ticker(`${p.name} intercepts`, p.team); this.addMeter(p.team, 5); this.arena.ooh(0.8); }
    if (completed) this.addMeter(p.team, 1);
    if (wasPass) { p.expressArmed = 0; this.throwDrive(p, 1, true); }
  }

  ballEvent(e) {
    const b = this.ball;
    if (e.type === 'bounce') { this.audio.play('bounce', Math.min(3, e.k / 4)); if (e.k > 8) this.fx.dust(b.pos, 4, 0xb8c4c0, 1.5); }
    if (e.type === 'wall') {
      this.audio.play('wall', Math.min(5, e.k / 5));
      if (e.k > 15) { this.shakeIt(0.15); this.fx.sparks(b.pos.clone(), 8, 0xffffff, 5); if (b.shot && e.end) { this.ui.ticker('Wide'); this.arena.ooh(0.8); } }
    }
    if (e.type === 'post') {
      this.audio.play('post', Math.min(2, e.k / 10)); this.shakeIt(0.25); this.fx.sparks(b.pos.clone(), 10, 0xffffff, 6);
      if (e.shot && this.state === 'play') { this.ui.callout('POST', '', '#ffffff'); this.arena.ooh(1.6); }
    }
    if (e.type === 'net') { this.arena.netHit(e.end, e.z, e.y, Math.min(1.5, e.k / 12)); this.audio.play('net', Math.min(1.5, e.k / 15)); }
    if (e.type === 'goal' && this.state === 'play') this.goal(e.end > 0 ? 0 : 1);
  }

  goal(team) {
    const b = this.ball, T = this.teams[team];
    T.score += 1;
    const scorer = b.thrower && b.thrower.team === team && !b.thrower.keeper ? b.thrower : null;
    if (scorer) { scorer.stats.goals++; scorer.stats.points += 1; }
    const kind = b.kind;
    this.state = 'goal'; this.stateT = 3.2; this.scorer = scorer || null; this.goalEnd = goalX(team);
    this.arena.goal(1 - team);
    this.arena.netHit(Math.sign(goalX(team)), b.pos.z, b.pos.y, 1.2);
    this.audio.play('goal'); this.audio.play('net', 1.4);
    this.audio.say('goal', true);
    const how = kind === 'express' ? ' · ONE-TIMER' : kind === 'bender' ? ' · BENDER' : kind === 'registered' ? ' · STOMP SHOT' : kind === 'lob' ? ' · LOB' : kind === 'parry' ? ' · OFF THE KEEPER' : '';
    const sub = `${TEAM_NAMES[team]}${scorer ? ' · ' + scorer.name : b.thrower && b.thrower.team !== team ? ' · OWN GOAL' : ''}${how}`;
    this.ui.callout('GOAL', sub, this.hex(team), true);
    this.ui.scorePop(team);
    this.slowmo(0.8, 0.3); this.shakeIt(0.8); this.app.r.flash = 0.8;
    const gp = V(goalX(team) * 0.97, 1, 0);
    this.fx.confetti(gp, V(-Math.sign(gp.x), 0, 0), 70, 1.6, TEAM_COLORS[team]);
    this.fx.setTrail(false);
    for (const p of this.everyone) { p.setState(p.team === team ? 'celebrate' : 'sulk'); p.charging = null; }
    if (b.holder) b.holder = null;
  }

  addMeter(team, n) {
    const t = this.teams[team]; const was = t.meter;
    t.meter = Math.min(100, t.meter + n);
    if (was < 100 && t.meter >= 100) { this.ui.ticker(`${TEAM_NAMES[team]}: the stand is stomping. Next shot is a STOMP SHOT`, team); this.audio.play('join'); }
  }

  slowmo(t, k) { this.slow = t; this.slowK = k; }
  shakeIt(k) { this.shake = Math.max(this.shake, k); }
  hex(t) { return '#' + TEAM_COLORS[t].toString(16).padStart(6, '0'); }

  endMatch() {
    this.state = 'end'; this.stateT = 99;
    this.audio.play('horn');
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    const w = a === b ? -1 : a > b ? 0 : 1;
    for (const p of this.everyone) p.setState(w < 0 ? 'sulk' : p.team === w ? 'celebrate' : 'sulk');
    this.ball.frozen = true; this.ball.holder = null;
    this.winner = w;
    this.audio.say('final', true);
    setTimeout(() => this.app.showFinal(this), 1600);
  }

  updateCamera(dt) {
    const c = this.cam, cam = this.app.r.camera, b = this.ball;
    let fx = b.pos.x, fz = b.pos.z, zoom = 0;
    if (this.state === 'goal' && this.stateT < 2.6 && this.scorer) { fx = this.scorer.pos.x; fz = this.scorer.pos.z; zoom = 1; }
    if (this.state === 'end') { fx = 0; fz = 0; zoom = 0.3; }
    if (this.state === 'countdown') { fx = 0; fz = 0; }
    const tx = clamp(fx * 0.85, -12.5, 12.5), tz = clamp(fz * 0.55, -5, 6);
    const k = 1 - Math.exp(-dt * (zoom ? 2.5 : 3.2));
    c.x += (tx - c.x) * k; c.z += (tz - c.z) * k; c.zoom += (zoom - c.zoom) * (1 - Math.exp(-dt * 2));
    const z = c.zoom;
    cam.position.set(c.x, lerp(19.5, 8, z), lerp(19.5, 11, z) + c.z);
    c.look.set(c.x, lerp(0, 1, z), lerp(0.6, 0, z) + c.z);
    if (this.shake > 0 && this.shakeOn) {
      const s = this.shake * this.shake * 0.7;
      cam.position.x += rand(-s, s); cam.position.y += rand(-s, s); c.look.x += rand(-s, s) * 0.5;
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    cam.lookAt(c.look);
  }

  dispose() {
    for (const p of this.everyone) p.dispose();
    this.scene.remove(this.ball.mesh, this.ball.shadow, this.ball.marker);
    this.fx.clear();
  }
}
