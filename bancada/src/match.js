import * as THREE from 'three';
import {
  HALF_L, HALF_W, GOAL, CREASE_R, GRAV, PLAYER_R, RUN, CATCH_MAX_SPEED,
  TEAM_COLORS, TEAM_NAMES, clamp, lerp, rand, gauss, goalX, ownGoalX, angDiff,
} from './consts.js';
import { Player } from './player.js';
import { Ball } from './ball.js';
import { AI } from './ai.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// How well a CPU player keeps goal, by CPU level. react: seconds before a shot is read. err: misread of where it crosses (m).
// catchMax: fastest shot held cleanly (faster ones are parried). curveRead: how much of a bender's swing is expected.
const KEEP = [
  { react: 0.3, err: 0.6, catchMax: 17, curveRead: 0.1, speed: 0.88 },
  { react: 0.24, err: 0.45, catchMax: 19, curveRead: 0.3, speed: 1.0 },
  { react: 0.19, err: 0.32, catchMax: 21, curveRead: 0.5, speed: 1.08 },
];
const BOX_HOLD = 6;           // seconds a keeper may hold the ball in the box
const SIDE = (t) => Math.sign(ownGoalX(t)); // which end a team defends

export class Match {
  constructor(app, roster, opts) {
    this.app = app; this.scene = app.r.scene; this.audio = app.audio; this.fx = app.fx; this.ui = app.ui; this.input = app.input; this.arena = app.arena;
    this.opts = opts; // {diff, length, cap, demo}
    this.ball = new Ball(this.scene, app.ballModel);
    this.players = [];
    this.teams = [0, 1].map((t) => ({ id: t, score: 0, meter: 0, players: [], gk: null, order: 'auto', home: null }));
    for (const r of roster) {
      const p = new Player(this, r.team, this.teams[r.team].players.length, r.ctrl, r.name);
      this.players.push(p); this.teams[r.team].players.push(p);
    }
    this.humans = this.players.filter((p) => p.human);
    this.K = KEEP[opts.diff] || KEEP[1];
    this.ai = new AI(this, opts.diff);
    this.clock = opts.length; this.overtime = false;
    this.hitstop = 0; this.slow = 0; this.slowK = 1; this.shake = 0; this.shakeOn = app.settings.shake;
    this.cam = { x: 0, z: 0, look: V(), pos: V(0, 23, 27), zoom: 0, kc: 0, kcHold: 0, kick: V(), kickV: V(), punch: 0, map: false, mapAt: 0 };
    this.state = 'countdown'; this.stateT = 0; this.first = true;
    this.stompT = 0;
    this.intro = opts.demo ? 0 : 1;
    this.kickoff(true);
  }

  teamColor(t) { return TEAM_COLORS[t]; }
  makeModel(team, slot) { return this.app.makeModel(team, slot); }
  teamMeterFull(t) { return this.teams[t].meter >= 100; }
  mates(p) { return this.teams[p.team].players.filter((q) => q !== p); }
  mate(p) { return this.mates(p)[0]; }
  opponents(p) { return this.teams[1 - p.team].players; }
  get everyone() { return this.players; }
  // +1 / -1: inside the box at that end; 0: outside both
  inCrease(x, z, pad = 0) {
    return Math.hypot(x - HALF_L, z) < CREASE_R + pad ? 1 : Math.hypot(x + HALF_L, z) < CREASE_R + pad ? -1 : 0;
  }
  boxDist(p, t = p.team) { return Math.hypot(p.pos.x - ownGoalX(t), p.pos.z); }

  kickoff(first) {
    this.ball.reset(); this.ball.frozen = true;
    this.fx.setTrail(false);
    for (const T of this.teams) { if (T.gk) T.gk.inBox = false; T.gk = null; }
    const spots = [[5.5, -2.5], [9.5, 5], [HALF_L - 1.3, 0]];
    for (const p of this.players) {
      p.reset();
      const s = SIDE(p.team), f = p.team === 0 ? 1 : -1;
      const [x, z] = spots[Math.min(p.slot, 2)];
      p.pos.set(s * x, 0, z * f);
      p.facing = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      p.setState('frozen');
    }
    this.state = 'countdown'; this.stateT = first ? (this.intro ? 4.4 : 2.4) : 1.4; this.cdShown = -1;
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
        if (this.intro && this.stateT < 4.2 && !this.introSaid) { this.introSaid = true; this.audio.say('kickoff', true); this.arena.ooh(2); }
        if (this.stateT <= 0) {
          this.state = 'play'; this.intro = 0; this.ui.countdown('GO!', true); this.audio.play('whistle'); this.audio.play('toss');
          // jump ball: tossed straight up from the centre spot
          this.ball.frozen = false; this.ball.pos.set(0, 1.2, 0); this.ball.vel.set(rand(-0.8, 0.8), 12.5, rand(-0.8, 0.8));
          for (const p of this.players) p.setState('normal');
          this.first = false;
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

  // a full meter gets the building stomping
  stomp(dt) {
    const full = [0, 1].filter((t) => this.teamMeterFull(t));
    this.audio.chant(full.length > 0);
    if (!full.length) { this.stompT = 0; return; }
    this.stompT -= dt;
    if (this.stompT <= 0) { this.stompT = 0.46; this.stompN = (this.stompN || 0) + 1; this.audio.play(this.stompN % 3 === 0 ? 'clap' : 'stomp', 0.6); this.arena.ooh(0.25); }
  }

  simulate(dt, live) {
    const ball = this.ball;
    this.now = (this.now || 0) + dt; // monotonic sim time (the clock stops in overtime)
    for (const p of this.players) {
      let inp = live ? (p.human ? this.humanIntent(p) : this.ai.think(p, dt)) : this.idleIntent;
      if (live && !p.human) inp = this.cpuReflex(p, inp);
      p.lastInp = inp;
      if (live && dt > 0) this.actions(p, inp, dt);
      p.update(dt, inp);
    }
    if (dt > 0) {
      this.collide();
      this.boxRule(live);
      if (live) this.tackles();
    }
    if (dt > 0) {
      if (live) this.passAssist(dt);
      const evs = ball.update(dt, this);
      for (const e of evs) this.ballEvent(e);
      if (live && !ball.holder && !ball.frozen && !ball.inNet) { this.keeperCatches(); if (!ball.holder) this.catches(); }
      if (live) this.boxHold(dt);
    } else ball.update(0, this);
    // trail
    const bs = ball.speed();
    if (!ball.holder && ball.shot && bs > 12) {
      this.fx.trailOn || this.fx.setTrail(true, ball.registered ? 0xff3020 : ball.kind === 'express' ? 0xff8a20 : ball.kind === 'bender' ? 0x9fe3ff : ball.kind === 'lob' ? 0xffe080 : 0xffffff);
      this.fx.pushTrail(ball.pos, Math.min(0.32, bs * 0.011));
    } else if (this.fx.trailOn) { this.fx.pushTrail(ball.pos, 0); if (!ball.shot || ball.holder) this.fx.setTrail(false); }
    for (const p of this.players) p.render(dt);
    // shoe squeaks on hard cuts
    if (dt > 0) for (const p of this.players) {
      const v = p.vel; const pv = p._pv || (p._pv = V());
      const turn = v.x * pv.x + v.z * pv.z; const sp = Math.hypot(v.x, v.z), sp0 = Math.hypot(pv.x, pv.z);
      if (p.state === 'normal' && sp > 5 && sp0 > 5 && turn < sp * sp0 * 0.55 && (p.squeakT || 0) <= 0) { this.audio.play('squeak', p.human ? 1 : 0.5); p.squeakT = 0.35; }
      p.squeakT = (p.squeakT || 0) - dt; pv.copy(v);
    }
  }

  idleIntent = { mx: 0, mz: 0, sprint: false };

  humanIntent(p) {
    const d = this.input.get(p.ctrl);
    if (!d) return this.idleIntent;
    let mx = d.cur.mx, mz = d.cur.mz;
    // behind-the-keeper camera: the stick follows the screen
    // (switch the mapping once the stick is let go, or after a moment, so a held direction doesn't flip under you)
    const c = this.cam, want = c.kc > 0.5 && c.kcP === p, now = performance.now();
    if (want !== c.map) {
      if (!c.mapAt) c.mapAt = now;
      if (Math.hypot(mx, mz) < 0.25 || now - c.mapAt > 600) { c.map = want; c.mapAt = 0; }
    } else c.mapAt = 0;
    if (c.map && c.kcP === p) { const s = SIDE(p.team); const x = s * mz, z = -s * mx; mx = x; mz = z; }
    return {
      mx, mz, sprint: d.held('sprint'),
      passDown: d.pressed('pass'), passHeld: d.held('pass'), passUp: d.released('pass'),
      shootDown: d.pressed('shoot'), shootHeld: d.held('shoot'), shootUp: d.released('shoot'),
      lobDown: d.pressed('lob'), tackleDown: d.pressed('tackle'), cmdDown: d.pressed('cmd'),
    };
  }

  // ----- actions -----
  actions(p, inp, dt) {
    if (inp.cmdDown && p.human) this.giveOrder(p);
    // in the air: TACKLE turns a jump into a flying tackle
    if (p.state === 'jump' && !p.hasBall) { if (inp.tackleDown && p.tackleCD <= 0 && p.stamina >= 10) this.flyingTackle(p, inp); return; }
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
        if (inp.lobDown) {
          // a keeper with the ball punts it long instead
          if (p.inBox) { this.keeperThrow(p, true); return; }
          p.charging = 'lob'; p.charge = 0; return;
        }
        if (inp.passDown) p.passHold = 0;
        if (p.passHold >= 0) {
          if (inp.passHeld) p.passHold += dt;
          if (!inp.passHeld || p.passHold > 0.45) { const lob = p.passHold > 0.2; p.passHold = -1; this.pass(p, inp, lob); return; }
        }
        if (inp.tackleDown && p.state === 'normal' && !p.inBox) this.spin(p);
      }
      return;
    }
    p.passHold = -1; p.charging = null;
    // in your own box: keeper controls
    if (p.inBox && p.human) {
      if (inp.shootDown && p.catchCD <= 0) { p.catchT = 0.34; p.catchCD = 0.5; p.catchAt = this.now; this.audio.play('glove', 0.4); }
      if (inp.lobDown && p.y <= 0 && p.catchCD <= 0) { p.vy = 7.2; p.y = 0.02; p.catchT = 0.55; p.catchCD = 0.85; p.catchAt = this.now; this.audio.play('whiff'); this.audio.play('squeak', 1); }
      if (inp.tackleDown && p.state === 'normal' && p.tackleCD <= 0) this.keeperDive(p, inp);
      return;
    }
    if (inp.tackleDown && p.state === 'normal' && p.tackleCD <= 0) this.tackle(p, inp);
    else if ((inp.lobDown || p.layoutQ > this.now) && p.state === 'normal' && p.leapCD <= 0 && !p.inBox) this.leap(p, inp, !inp.lobDown);
    if (inp.shootDown) p.expressArmed = 0.6;
    if (inp.passDown) { p.callT = 1.2; if (p.human) this.audio.say('call'); }
  }

  // STAY BACK / PUSH UP: tell a CPU teammate to keep goal, or send everyone forward
  giveOrder(p) {
    const T = this.teams[p.team];
    const cpus = T.players.filter((q) => !q.human);
    if (!cpus.length) return;
    if (T.order !== 'hold') {
      T.order = 'hold';
      T.home = cpus.reduce((a, b) => (this.boxDist(a) < this.boxDist(b) ? a : b));
      this.ui.ticker(`${T.home.name}: I'VE GOT THE NET`, p.team); this.ui.shout(T.home, "I'VE GOT THE NET");
      this.audio.say('stay', true);
    } else {
      T.order = 'push'; T.home = null;
      this.ui.ticker('PUSH UP: ALL IN', p.team); for (const q of cpus) this.ui.shout(q, 'PUSHING UP');
      this.audio.say('push', true);
    }
    this.audio.play('join');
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
    if (charge > 0.8 || express || registered) { this.hitstop = Math.max(this.hitstop, 0.04); this.punch(0.25); }
    this.fx.dust(p.pos, 5, 0xc8a878, 2.5);
    if (express) { this.ui.callout('ONE-TIMER', '', '#ff8a20'); this.audio.say('express'); this.hitstop = 0.06; }
    if (registered) { this.ui.callout('STOMP SHOT', 'THE BUILDING BROUGHT IT', '#ff3020'); this.audio.say('registered', true); this.hitstop = 0.08; this.audio.play('stomp'); this.app.r.kick(0.6, 0); }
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

  // the stick picks the teammate; neutral picks whoever is most open
  pickMate(p, inp) {
    const mates = this.mates(p).filter((q) => !q.grounded);
    if (!mates.length) return null;
    const sm = Math.hypot(inp.mx, inp.mz);
    let best = null, bs = -1e9;
    for (const q of mates) {
      const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
      let score;
      if (sm > 0.5) {
        const cos = (inp.mx * dx + inp.mz * dz) / (sm * d);
        if (cos < 0.31) continue; // more than ~72° off the stick
        score = cos * 10 - d * 0.08;
      } else score = Math.min(this.ai.nearestOpp(q).d, 6) + (q.callT > 0 ? 4 : 0) + Math.sign(goalX(p.team)) * dx * 0.08;
      if (score > bs) { bs = score; best = q; }
    }
    return best;
  }

  pass(p, inp, lob) {
    const ball = this.ball, mate = this.pickMate(p, inp);
    if (mate) { this.launchTo(p, mate, lob); if (p.inBox) p.pickupCD = 0.6; return; }
    const sm = Math.hypot(inp.mx, inp.mz);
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
      const v = Math.max(sp, RUN) + 3.6; p.vel.set(d.x * v, 0, d.z * v); p.vy = 2.2; p.y = 0.02;
      this.audio.play('whiff'); this.audio.play('squeak', 1.2); this.fx.dust(p.pos, 6, 0xc8a878, 3);
      if (p.human) this.punch(0.15);
    } else if (p.stamina >= 7) {
      p.setState('bump', 0.27); p.stamina -= 13; p.tackleCD = 1.15;
      const v = Math.max(sp, RUN * 0.9) * 1.22; p.vel.set(d.x * v, 0, d.z * v);
      this.audio.play('whiff');
    }
    p.hitList.clear(); p.stats.tackles++;
  }

  // where the loose ball passes closest to p in the next H seconds (p standing still)
  approach(p, H) {
    const b = this.ball, dt = 1 / 60;
    let x = b.pos.x, y = b.pos.y, z = b.pos.z, vx = b.vel.x, vy = b.vel.y, vz = b.vel.z;
    let best = null;
    for (let t = dt; t <= H; t += dt) {
      vy -= GRAV * dt; vx += b.curve.x * dt; vz += b.curve.z * dt;
      x += vx * dt; y += vy * dt; z += vz * dt;
      if (y < 0.2) { y = 0.2; vy = Math.abs(vy) * 0.55; }
      const d = Math.hypot(x - p.pos.x, z - p.pos.z);
      if (!best || d < best.d) best = { d, t, x, y, z };
    }
    return best;
  }

  // LOB without the ball. A ball about to go past just out of reach: lay out for it.
  // Otherwise: straight up, arms high, for passes over your head and shots you can get in front of.
  // Pressed early, the dive waits (briefly) for the ball to get close.
  leap(p, inp, queued = false) {
    if (p.stamina < 8) return;
    const b = this.ball;
    const pr = !b.holder && !b.frozen && !b.inNet && b.kind && b.speed() > 4 ? this.approach(p, 1.0) : null;
    if (pr && pr.d > 0.8 && pr.d < 3.6 && pr.t > 0.06 && pr.y < 2.7) {
      if (pr.t > 0.46) { if (!queued) p.layoutQ = this.now + 0.5; return; }
      p.layoutQ = 0;
      const tx = pr.x - p.pos.x, tz = pr.z - p.pos.z, L = Math.hypot(tx, tz) || 1;
      let dx = tx / L, dz = tz / L;
      const sm = Math.hypot(inp.mx, inp.mz);
      if (sm > 0.5 && (inp.mx * dx + inp.mz * dz) / sm < -0.2) { dx = inp.mx / sm; dz = inp.mz / sm; } // stick clearly the other way: go where it says
      // stay in the air until the ball gets there, and arrive with the hands on it
      const t = clamp(pr.t, 0.2, 0.46);
      const v = clamp((L - 0.55) / t, 4.5, 10.5);
      p.facing = Math.atan2(dx, dz);
      p.setState('layout', 1.0); p.vel.set(dx * v, 0, dz * v);
      p.vy = clamp(Math.max(GRAV * t * 0.55, 3.6 + (pr.y - 1.1) * 2.4), 3.6, 6.8); p.y = 0.02;
      p.stamina -= 14; p.leapCD = 0.9; p.hitList.clear();
      this.audio.play('whiff'); this.audio.play('squeak', 1.2); this.fx.dust(p.pos, 6, 0xc8a878, 3);
      if (p.human) this.punch(0.12);
      return;
    }
    if (queued) return; // the ball went elsewhere: stay on your feet
    p.layoutQ = 0;
    p.setState('jump', 1.2); p.vy = 6.8; p.y = 0.02; p.stamina -= 8; p.leapCD = 0.55;
    p.vel.multiplyScalar(0.9);
    this.audio.play('squeak', 1); this.audio.play('whiff', 0.6); this.fx.dust(p.pos, 4, 0xc8a878, 1.5);
  }

  // TACKLE in the air: launch at whoever is in front. Lands like a truck, or misses and eats floor.
  flyingTackle(p, inp) {
    const sm = Math.hypot(inp.mx, inp.mz);
    if (sm > 0.2) p.facing = Math.atan2(inp.mx, inp.mz);
    let best = null, bs = 1e9;
    for (const v of this.opponents(p)) {
      if (!v.tackleable || v.state === 'frozen') continue;
      const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
      if (d > 5.5 || (dx * p.dir.x + dz * p.dir.z) / d < 0.55) continue;
      const sc = d - (this.ball.holder === v ? 1.5 : 0);
      if (sc < bs) { bs = sc; best = v; }
    }
    if (best) p.facing = Math.atan2(best.pos.x + best.vel.x * 0.15 - p.pos.x, best.pos.z + best.vel.z * 0.15 - p.pos.z);
    const d = p.dir, sp = Math.max(Math.hypot(p.vel.x, p.vel.z), RUN) + 4.2;
    p.setState('dive', 1.2); p.flying = true; p.flyHit = false;
    p.vel.set(d.x * sp, 0, d.z * sp); p.vy = Math.max(0, p.vy) * 0.3 + 2.4;
    p.stamina -= 18; p.tackleCD = 1.6; p.hitList.clear(); p.stats.tackles++;
    this.audio.play('whiff', 1.3); this.audio.play('squeak', 1.3); this.fx.streaks(V(p.pos.x, 1 + p.y, p.pos.z), d, 6);
    if (p.human) this.punch(0.2);
  }

  // passes bend toward the man they were thrown to, and arrive at a catchable height
  passAssist(dt) {
    const b = this.ball, q = b.intended;
    if (!q || b.holder || b.kind !== 'pass' || q.grounded || q.team !== b.throwTeam) return;
    const dx = q.pos.x - b.pos.x, dz = q.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    const h = Math.hypot(b.vel.x, b.vel.z);
    if (d < 0.4 || d > 28 || h < 3) return;
    if ((dx * b.vel.x + dz * b.vel.z) / (d * h) < 0.45) return; // they're behind it now
    const cur = Math.atan2(b.vel.x, b.vel.z), want = Math.atan2(dx, dz);
    const rate = d < 6 ? 2.8 : 1.5;
    const a = cur + clamp(angDiff(cur, want), -rate * dt, rate * dt);
    b.vel.x = Math.sin(a) * h; b.vel.z = Math.cos(a) * h;
    const t = d / h;
    if (t < 1.3) {
      const yAt = b.pos.y + b.vel.y * t - 0.5 * GRAV * t * t;
      b.vel.y += clamp((1.3 + q.y - yAt) / Math.max(t, 0.15), -8, 8) * Math.min(1, 2.5 * dt);
    }
  }

  // CPU players jump for balls over their heads and lay out for ones going past
  cpuReflex(p, inp) {
    if (p.state !== 'normal' || p.hasBall || p.inBox || p.leapCD > 0 || p.stamina < 20) return inp;
    const b = this.ball;
    if (b.holder || b.frozen || b.inNet || !b.kind || b.speed() < 6) return inp;
    const mine = b.throwTeam === p.team;
    if (mine && (b.shot || b.intended !== p)) return inp;
    if ((p.reflexAt || 0) > this.now) return inp;
    p.reflexAt = this.now + 0.12;
    const pr = this.approach(p, 0.55);
    if (!pr || pr.t < 0.06) return inp;
    const D = this.ai.d;
    const overHead = pr.d < 1.0 && pr.y > 2.25 && pr.y < 3.2 && pr.t < 0.32;
    const wide = pr.d > (mine ? 1.8 : 1.05) && pr.d < 3.0 && pr.y < 2.5 && pr.t < 0.42 && pr.t > 0.14;
    if ((overHead || wide) && Math.random() < (mine ? 0.9 : D.dive + 0.25)) return Object.assign({}, inp, { lobDown: true, tackleDown: false });
    return inp;
  }

  // ----- keeping goal: whoever is in their own box -----
  keeperDive(p, inp) {
    const b = this.ball, s = SIDE(p.team);
    const sm = Math.hypot(inp.mx, inp.mz);
    // where the ball will cross the keeper's line, and how far away that is
    const incoming = b.vel.x * s > 1;
    const t = incoming ? clamp((p.pos.x - b.pos.x) / b.vel.x, 0.12, 1) : 0.4;
    const dz = b.pos.z + b.vel.z * t - p.pos.z;
    const need = clamp((Math.abs(dz) - 0.3) / Math.min(t, 0.42), 3.2, 7.4);
    let dir, v = 7.4;
    if (sm > 0.3) {
      dir = V(inp.mx / sm, 0, inp.mz / sm);
      // a dive the right way only goes as far as it has to (the hands do the rest)
      if (incoming && Math.sign(dir.z) === Math.sign(dz) && Math.abs(dir.z) > 0.4) v = Math.max(need, 4.5);
    } else {
      // neutral: across the line toward where the ball will cross
      dir = V(-s * 0.18, 0, Math.sign(dz) || 1).normalize(); v = need;
    }
    p.facing = Math.atan2(dir.x, dir.z); p.setState('dive', 0.42); p.vel.set(dir.x * v, 0, dir.z * v);
    p.kdive = { dir, high: b.pos.y > 1.4 }; p.tackleCD = 0.9;
    p.vy = p.kdive.high ? 4.8 : 2.4; p.y = 0.02; // off the floor, flying across the goal
    this.audio.play('whiff'); this.audio.play('squeak', 1.1);
    this.punch(0.1);
  }

  keeperThink(k, dt) {
    const b = this.ball, K = this.K, out = { mx: 0, mz: 0, sprint: false };
    const gx = ownGoalX(k.team), s = Math.sign(gx);  // s: which end (+1 = +x)
    const m = k.kmem || (k.kmem = { read: null, readAt: -1, dove: false });
    if (b.holder !== k && !k.canAct) return out;
    // holding: wait for a teammate to get open, then throw it out
    if (b.holder === k) {
      k.holdT -= dt;
      const tx = gx - s * 1.6; out.mx = clamp((tx - k.pos.x) * 0.6, -1, 1); out.mz = clamp(-k.pos.z * 0.4, -1, 1);
      if (k.holdT <= 0) this.keeperThrow(k, false);
      return out;
    }
    let tx, tz, sprint = false; m.fetch = false; m.backpedal = false;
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
          m.read = { z, y, t, drop: y > 2.2 && yL < GOAL.h + 0.3 && Math.abs(zL) < GOAL.halfW + 0.5 ? { z: zL, t: tL } : null }; m.readAt = b.airT;
        } else m.read = null;
      }
      if (m.read) {
        const r = m.read; const tl = r.t - (b.airT - m.readAt);
        const dz = r.z - k.pos.z;
        const onTarget = Math.abs(r.z) < GOAL.halfW + 0.9 && r.y < GOAL.h + 0.8;
        if (r.drop) {
          // over my head: back-pedal to the line under it
          tx = gx - s * 0.35; tz = r.drop.z; m.backpedal = true;
        } else if (onTarget) {
          tx = k.pos.x; tz = r.z;
          // too far to step: dive across
          if (!m.dove && k.state === 'normal' && Math.abs(dz) > 0.75 && tl < 0.34 && tl > 0.02) {
            const dir = V(-s * 0.18, 0, Math.sign(dz)).normalize();
            const need = Math.abs(dz) - 0.55;
            const v = clamp(need / Math.max(0.14, tl) + 0.5, 4, 5.4) * K.speed;
            k.facing = Math.atan2(dir.x, dir.z); k.setState('dive', 0.42); k.vel.set(dir.x * v, 0, dir.z * v);
            k.kdive = { dir, high: r.y > 1.5 }; m.dove = true; k.vy = k.kdive.high ? 4.6 : 2.2; k.y = 0.02;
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
    if (!m.fetch) out.face = Math.atan2(b.pos.x - k.pos.x, b.pos.z - k.pos.z);
    return out;
  }

  // keep a CPU keeper inside the box
  keepInCrease(k) {
    const gx = ownGoalX(k.team), s = Math.sign(gx);
    const dx = k.pos.x - gx, dz = k.pos.z, d = Math.hypot(dx, dz), R = CREASE_R - 0.35;
    if (d > R) { k.pos.x = gx + dx / d * R; k.pos.z = dz / d * R; }
    if (s * k.pos.x > HALF_L - 0.4) k.pos.x = s * (HALF_L - 0.4);
  }

  // one defender at a time in their own box, never an attacker. The one inside keeps goal.
  boxRule(live) {
    for (const T of this.teams) {
      const cx = ownGoalX(T.id);
      if (T.gk && (this.boxDist(T.gk) > CREASE_R + 0.25 || T.gk.state === 'celebrate')) { T.gk.inBox = false; T.gk = null; }
      for (const p of this.players) {
        if (p === T.gk) continue;
        const dx = p.pos.x - cx, dz = p.pos.z, d = Math.hypot(dx, dz), R = CREASE_R;
        if (d >= R) continue;
        // a human stepping into their own box takes the gloves off a CPU mate
        if (p.team === T.id && p.human && T.gk && !T.gk.human && this.ball.holder !== T.gk && !p.grounded && live) {
          const old = T.gk; old.inBox = false; T.gk = null; old.kmem = null;
          this.ui.shout(old, 'ALL YOURS');
        }
        if (p.team === T.id && !T.gk && !p.grounded && !p.airborne && live) {
          T.gk = p; p.inBox = true; p.kmem = null; p.boxHoldT = 0;
          if (p.human) this.ui.ticker(`${p.name} in goal`, p.team);
          continue;
        }
        const s = Math.sign(cx), nx = d > 1e-3 ? dx / d : -s, nz = d > 1e-3 ? dz / d : 0;
        p.pos.x = cx + nx * R; p.pos.z = nz * R;
        const vn = p.vel.x * nx + p.vel.z * nz; if (vn < 0) { p.vel.x -= vn * nx; p.vel.z -= vn * nz; }
      }
      if (T.gk && !T.gk.human && T.gk.ai && T.gk.ai.role === 'keep') this.keepInCrease(T.gk);
    }
  }

  // a keeper can't sit on it: six seconds in the box, then it goes
  boxHold(dt) {
    const h = this.ball.holder;
    if (!h || !h.inBox) return;
    h.boxHoldT = (h.boxHoldT || 0) + dt;
    if (h.human && h.boxHoldT > BOX_HOLD) { this.ui.ticker('Held too long', h.team); this.keeperThrow(h, false); }
  }

  keeperCatches() {
    const b = this.ball;
    for (const T of this.teams) {
      const k = T.gk;
      if (!k || b.holder) continue;
      if (b.noCatch.has(k) || ['down', 'celebrate', 'sulk', 'frozen', 'stumble'].includes(k.state)) continue;
      let hit = false; let cap = 2.5, claimed = false;
      const dx = b.pos.x - k.pos.x, dz = b.pos.z - k.pos.z;
      const reachTop = 2.25 + k.y;
      if (k.state === 'dive' || k.state === 'slide') {
        const dir = k.kdive ? k.kdive.dir : k.dir; const len = k.state === 'dive' ? 0.8 : 0.85;
        const t = clamp(dx * dir.x + dz * dir.z, k.state === 'dive' ? -0.55 : 0, len); const ex = dx - dir.x * t, ez = dz - dir.z * t;
        const ymax = (k.state === 'slide' ? 0.85 : (k.kdive && k.kdive.high ? 2.05 : 1.6)) + k.y;
        hit = Math.hypot(ex, ez) < (k.state === 'dive' ? 0.46 : 0.42) && b.pos.y < ymax;
        cap = k.state === 'dive' ? (k.human ? 15 : this.K.catchMax - 4) : 10;
      } else if (k.human) {
        const d = Math.hypot(dx, dz);
        if (k.catchT > 0) {
          // hands up: a big catching window. Early in it is a clean take
          hit = d < 1.2 && b.pos.y > 0.15 && b.pos.y < reachTop + 0.3;
          const age = this.now - (k.catchAt ?? -9);
          claimed = age < 0.2; cap = claimed ? 30 : 21;
        } else {
          // caught flat-footed: only the body is in the way, and it spills
          hit = d < 0.62 && b.pos.y < 2.0 + k.y; cap = 8;
        }
      } else {
        const d = Math.hypot(dx, dz);
        // body always blocks; arms only once the shot has been read
        const seen = !b.shot || (k.kmem && k.kmem.read);
        hit = (d < 0.6 && b.pos.y < 2.3) || (seen && d < 0.95 && b.pos.y > 0.6 && b.pos.y < 2.25);
        cap = this.K.catchMax;
      }
      if (!hit) continue;
      const sp = b.speed(), s = SIDE(k.team);
      const isShot = b.throwTeam !== k.team && b.throwTeam >= 0 && (b.shot || sp > 14);
      // a stomp shot flattens the keeper: usually it carries on in, sometimes it's palmed out and the keeper is left on the floor
      if (b.registered && b.throwTeam !== k.team) {
        k.knockDown(1.1, V(b.vel.x, 0, b.vel.z).normalize(), 5, true, 3.5, -Math.PI * 1.2);
        b.noCatch.set(k, 0.6); k.flash = 1;
        this.hitFX(k.pos, V(-s, 0, 0), 1, false); this.audio.play('hitHeavy'); this.hitstop = 0.1; this.shakeIt(0.5);
        if (Math.random() < (claimed ? 0.25 : 0.55)) { b.vel.multiplyScalar(0.9); this.ui.ticker('Straight through the keeper', b.throwTeam); return; }
        b.vel.set(-s * rand(6, 10), rand(4, 7), (Math.sign(b.pos.z - k.pos.z) || 1) * rand(3, 7)); b.curve.set(0, 0, 0);
        b.shot = false; b.kind = 'parry'; b.registered = false; b.lastTouchTeam = k.team; k.stats.saves++;
        this.ui.callout('SAVED', 'and the keeper is down', this.hex(k.team)); this.audio.play('save'); this.audio.say('save'); this.arena.ooh(2);
        return;
      }
      if (sp <= cap) {
        b.attachTo(k); k.holdT = rand(0.7, 1.15); k.secureT = 9; k.boxHoldT = 0; k.catchT = 0;
        this.audio.play('catch', Math.min(1.2, 0.4 + sp / 15)); this.audio.play('glove', 1);
        if (isShot) {
          k.stats.saves++; this.addMeter(k.team, claimed ? 9 : 6); this.audio.play('save'); this.arena.ooh(claimed ? 1.5 : 1);
          if (claimed && sp > 18) { this.ui.callout('CLAIMED', `${k.name} takes it clean`, this.hex(k.team)); this.audio.say('save', true); this.hitstop = 0.08; this.punch(0.3); this.rumble(k, 0.4, 0.6, 120); }
          else this.ui.callout('SAVED', `${k.name} holds it`, this.hex(k.team));
        }
        return;
      }
      // parry: palm it back into play
      const side = Math.sign(b.pos.z - k.pos.z) || (Math.random() < 0.5 ? -1 : 1);
      const out = 3 + sp * 0.18;
      b.vel.set(-s * out * rand(0.6, 1), rand(3, 6.5), side * rand(2, 6) + b.vel.z * 0.2);
      if (b.pos.y > 1.9 && Math.random() < 0.5) { b.vel.y = 7.5; b.vel.x = -s * 1.5; } // tipped over the bar onto the roof of the net
      b.curve.set(0, 0, 0); b.shot = false; b.kind = 'parry'; b.registered = false;
      b.noCatch.set(k, 0.45); b.lastTouchTeam = k.team; k.catchT = 0;
      if (isShot) {
        k.stats.saves++;
        this.ui.callout('SAVED', `${k.name}`, this.hex(k.team)); this.audio.play('save'); this.audio.say('save');
        this.hitstop = 0.07; this.shakeIt(0.3); this.punch(0.2); this.fx.sparks(b.pos.clone(), 10, 0xffffff, 6); this.arena.ooh(1.3); this.addMeter(k.team, 8);
        this.rumble(k, 0.5, 0.3, 100);
      } else this.audio.play('bump');
      return;
    }
  }

  keeperThrow(k, long) {
    const mates = this.mates(k).filter((q) => !q.grounded && q.state !== 'frozen');
    if (!mates.length) { k.holdT = 0.3; return; }
    const s = Math.sign(goalX(k.team));
    let best = null, bs = -1e9;
    for (const q of mates) {
      const open = this.ai.nearestOpp(q).d;
      const lane = this.ai.laneClear(k, q.pos.x, q.pos.z, null, 1.4);
      const score = Math.min(open, 6) * 1.2 + s * q.pos.x * (long ? 0.6 : 0.15) + (lane ? 3 : 0) - (this.inCrease(q.pos.x, q.pos.z, 1.5) ? 4 : 0);
      if (score > bs) { bs = score; best = q; }
    }
    const lob = long || !this.ai.laneClear(k, best.pos.x, best.pos.z, null, 1.4);
    this.launchTo(k, best, lob, 20);
    k.stats.passes--; // keeper throws don't count as passes
    k.secureT = 0; k.pickupCD = 0.6;
  }

  // ----- interactions -----
  collide() {
    const P = this.players;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a.grounded || b.grounded || a.airborne || b.airborne) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = PLAYER_R * 2;
      if (d < min && d > 1e-4) {
        // keepers are planted: others slide off them
        const wa = a.inBox ? 0.1 : b.inBox ? 0.9 : 0.5, wb = 1 - wa;
        const k = (min - d) / d; a.pos.x -= dx * k * wa; a.pos.z -= dz * k * wa; b.pos.x += dx * k * wb; b.pos.z += dz * k * wb;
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
        if (!v.tackleable || t.hitList.has(v) || v.state === 'frozen' || (v.airborne && !t.flying)) continue;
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
    if (t.flying) s += 5;
    if (t.stamina < 15) s *= 0.75;
    if (t.surgeT > 0) s += 2;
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
        t.vel.set(-d.x * 6, 0, -d.z * 6); v.vel.set(d.x * 6, 0, d.z * 6);
        const mid = t.pos.clone().lerp(v.pos, 0.5);
        this.hitFX(mid, d, 1, false); this.ui.callout('CLASH', '', '#ffffff');
        this.audio.play('hitMed'); this.hitstop = 0.12; this.shakeIt(0.45); this.punch(0.35); this.app.r.kick(0.5, 0, this.screenOf(mid));
        this.rumble(t, 0.7, 0.4, 160); this.rumble(v, 0.7, 0.4, 160); this.arena.ooh(1.2);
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
    const skyHit = t.flying && v.airborne;
    const stamp = (behind && t.state === 'dive') || s > 19 || (t.flying && s > 13) || skyHit;
    const hadBall = ball.holder === v;
    if (t.flying) t.flyHit = true;
    // the hit: victims go up and over. The harder the hit, the higher and further
    const kb = 4 + s * 0.55;
    const lift = stamp ? 6.8 + s * 0.08 : hadBall ? 4.2 : 3.2;
    const spin = (behind ? 1 : -1) * (stamp ? Math.PI * 2 : Math.PI * 0.9);
    v.knockDown(hadBall ? (stamp ? 1.45 : 1.0) : (stamp ? 1.1 : 0.75), d, kb, !behind, lift, spin);
    v.pickupCD = 0.5; v.flash = 1;
    // the tackler drives through: momentum kept, a burst of speed and breath
    if (t.state === 'bump') { t.vel.multiplyScalar(0.75); t.stateT = Math.min(t.stateT, 0.08); }
    else t.vel.multiplyScalar(0.85);
    t.surgeT = stamp ? 1.1 : 0.7; t.stamina = Math.min(100, t.stamina + (stamp ? 22 : 12));
    t.stats.hits++;
    // chains: hits close together
    t.chain = t.chainAt != null && this.now - t.chainAt < 5 ? (t.chain || 1) + 1 : 1; t.chainAt = this.now;
    const chainTxt = t.chain >= 3 ? ' · TRIPLE' : t.chain === 2 ? ' · DOUBLE' : '';
    if (hadBall) {
      const side = V(-d.z, 0, d.x).multiplyScalar(rand(-2.5, 2.5));
      const vel = V(d.x * (4 + s * 0.35), 5.5 + s * 0.15, d.z * (4 + s * 0.35)).add(side);
      ball.release(null, vel, 'fumble'); ball.noCatch.set(v, 0.6); ball.noCatch.set(t, 0.12); ball.pos.y = 1.3;
      ball.lastTouchTeam = v.team;
      t.stats.steals++;
      this.addMeter(t.team, stamp ? 14 : 4);
    } else this.addMeter(t.team, stamp ? 6 : 2);
    const sc = this.screenOf(v.pos);
    if (stamp) {
      t.stats.stamps++;
      this.audio.silenceBeat(120);
      setTimeout(() => { this.audio.play('stamp'); this.audio.play('hitHeavy', 1.2); }, 125);
      setTimeout(() => this.audio.play('crowdOoh', 1), 260);
      this.hitstop = 0.22; this.slowmo(0.55, 0.32); this.shakeIt(1.0); this.app.r.flash = 0.35; this.punch(1);
      this.kickCam(d, 0.9);
      this.app.r.kick(1, 1, sc, t.team);
      const sub = skyHit ? `${t.name} took ${v.name} out of the sky` : t.flying ? `flying hit by ${t.name}` : `${t.name} on ${v.name}`;
      this.ui.callout(skyHit ? 'SKY HIGH' : 'WRECKED', sub + chainTxt, this.hex(t.team), false, true); this.audio.say('stamp', true);
      this.hitFX(v.pos, d, 1.6, true); this.fx.ring(v.pos, TEAM_COLORS[t.team], 7, 0.45, 0.1); this.arena.ooh(2.5); this.arena.flashBoards(t.team);
      this.rumble(t, 1, 0.8, 260); this.rumble(v, 1, 1, 380);
    } else if (hadBall) {
      this.audio.play('hitMed', 1.1); this.audio.play('hit', 0.6); this.hitstop = 0.13; this.shakeIt(0.6); this.punch(0.55);
      this.kickCam(d, 0.45); this.app.r.kick(0.5, 0, sc);
      this.ui.callout('STRIPPED', `${t.name} takes it off ${v.name}${chainTxt}`, this.hex(t.team)); this.audio.say('steal');
      this.hitFX(v.pos, d, 1.1, true); this.arena.ooh(1.4);
      this.rumble(t, 0.7, 0.5, 180); this.rumble(v, 0.8, 0.6, 240);
    } else {
      this.audio.play('hitMed', 0.8); this.hitstop = 0.08; this.shakeIt(0.35); this.punch(0.3); this.kickCam(d, 0.25);
      this.hitFX(v.pos, d, 0.8, false);
      if (chainTxt) this.ui.callout('FLATTENED', `${t.name}${chainTxt}`, this.hex(t.team));
      else this.ui.ticker(`${t.name} flattened ${v.name}`, t.team);
      this.rumble(t, 0.5, 0.3, 120); this.rumble(v, 0.6, 0.5, 200); this.arena.ooh(0.7);
    }
  }

  // bodies coming back down
  landed(p, impact) {
    if (impact < 3) return;
    const k = Math.min(1.5, impact / 8);
    this.audio.play('bodyfall', k);
    this.fx.dust(p.pos, Math.round(4 + k * 8), 0xc8a878, 1.5 + k * 2);
    if (impact > 6) { this.fx.ring(p.pos, 0xffffff, 1.5 + k * 1.5, 0.25); this.shakeIt(0.25 * k); this.rumble(p, 0.4 * k, 0.6 * k, 90); }
  }
  boards(p, v) {
    this.audio.play('boards', Math.min(1.5, v / 8)); this.shakeIt(0.4); this.arena.ooh(1.4); this.arena.boardHit(p.pos.x, Math.sign(p.pos.z), Math.min(1.5, v / 8));
    this.fx.sparks(V(p.pos.x, 1, p.pos.z), 10, 0xffffff, 5);
    if (v > 8) this.ui.ticker(`${p.name} into the boards`, 1 - p.team);
  }

  hitFX(pos, d, k, big) {
    if (big) this.fx.sweat(pos, d, Math.round(6 + k * 10));
    this.fx.ring(pos, 0xffffff, 2 + k * 2.5, 0.3);
    this.fx.sparks(V(pos.x, 1.2, pos.z), Math.round(6 + k * 12), 0xffe2a0, 6 + k * 5);
    this.fx.dust(pos, Math.round(4 + k * 8), 0xc8a878, 2 + k * 2.5);
    if (k > 1) this.fx.streaks(V(pos.x, 1.1, pos.z), d, Math.round(8 + k * 6));
  }

  rumble(p, strong, weak, ms) {
    if (!p || !p.human || !/^pad/.test(p.ctrl)) return;
    const pad = navigator.getGamepads ? navigator.getGamepads()[+p.ctrl.slice(3)] : null;
    const va = pad && pad.vibrationActuator;
    if (va && va.playEffect) va.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
  }

  catches() {
    const ball = this.ball; const sp = ball.speed();
    if (ball.pos.y > 4.4) return;
    const boxEnd = this.inCrease(ball.pos.x, ball.pos.z, -0.15);
    // swept: the ball's path this step, so a fast shot can't skip through a body
    const A = ball.prev, Bp = ball.pos, hx = Bp.x - A.x, hz = Bp.z - A.z, hl = hx * hx + hz * hz;
    const vh = Math.hypot(ball.vel.x, ball.vel.z) || 1;
    let best = null, bs = 1e9;
    for (const p of this.players) {
      if (['down', 'frozen', 'celebrate', 'sulk'].includes(p.state)) continue;
      if (p.pickupCD > 0 || ball.noCatch.has(p)) continue;
      // a ball in the box belongs to whoever keeps that goal
      if (boxEnd && !(p.inBox && SIDE(p.team) === boxEnd)) continue;
      const mine = ball.throwTeam >= 0 && ball.throwTeam === p.team;
      if (ball.shot && mine) continue; // your own team's shots go through you
      if (ball.kind === 'pass' && !mine && ball.airT < 0.1) continue;
      const t = hl > 1e-6 ? clamp(((p.pos.x - A.x) * hx + (p.pos.z - A.z) * hz) / hl, 0, 1) : 1;
      const cx = A.x + hx * t, cz = A.z + hz * t, cy = A.y + (Bp.y - A.y) * t;
      const stretched = p.state === 'layout' || p.state === 'dive';
      let d, reach, top;
      if (stretched) {
        // a body laid out along the dive: hands well in front, feet behind
        const dir = p.dir, ex = cx - p.pos.x, ez = cz - p.pos.z;
        const u = clamp(ex * dir.x + ez * dir.z, -0.5, 0.95);
        d = Math.hypot(ex - dir.x * u, ez - dir.z * u);
        reach = p.state === 'layout' ? 0.62 : 0.45; top = p.y + 1.35;
      } else {
        d = Math.hypot(cx - p.pos.x, cz - p.pos.z);
        if (ball.kind === 'pass' && mine) reach = ball.intended === p ? 1.6 : 1.05; // passes stick to who they were meant for
        else if (ball.kind === 'pass') reach = 0.8;
        else if (ball.shot) reach = 0.66;
        else reach = 0.95;
        // squared up to it: a bigger target
        if (!mine && sp > 4 && -(p.dir.x * ball.vel.x + p.dir.z * ball.vel.z) / vh > 0.5) reach += 0.15;
        if (p.state === 'jump') reach += 0.15;
        if (p.state === 'stumble') reach -= 0.3;
        if (p.state === 'slide') reach = Math.min(reach, 0.6);
        top = (p.state === 'slide' ? 0.75 : p.state === 'jump' ? 2.75 : 2.35) + p.y;
      }
      const bottom = p.y > 0.5 && !stretched ? p.y - 0.15 : -1;
      // the man it was thrown to gets first claim on it
      const sc = d - (ball.intended === p ? 0.45 : 0);
      if (d < reach && cy < top && cy > bottom && sc < bs) { best = p; bs = sc; }
    }
    if (!best) return;
    const p = best;
    const mine = ball.throwTeam >= 0 && ball.throwTeam === p.team;
    const foe = ball.throwTeam >= 0 && !mine;
    const flying = p.state === 'layout' || p.y > 0.45;
    if (sp > CATCH_MAX_SPEED || ['stumble', 'dive', 'slide'].includes(p.state)) {
      const n = V(ball.pos.x - p.pos.x, 0, ball.pos.z - p.pos.z);
      if (n.lengthSq() < 0.01) n.set(-ball.vel.x, 0, -ball.vel.z);
      n.normalize();
      if (ball.registered && foe) {
        p.knockDown(1.1, V(ball.vel.x, 0, ball.vel.z).normalize(), 7, true, 4, -Math.PI);
        p.flash = 1; ball.vel.multiplyScalar(0.92); ball.noCatch.set(p, 0.5);
        this.hitFX(p.pos, n.clone().negate(), 1.2, true); this.audio.play('hitHeavy'); this.hitstop = 0.12; this.shakeIt(0.6); this.punch(0.5);
        this.ui.ticker(`${p.name} got run over`, 1 - p.team); this.rumble(p, 1, 1, 300);
        return;
      }
      const vn = ball.vel.dot(n);
      if (vn < 0) ball.vel.addScaledVector(n, -2 * vn);
      ball.vel.multiplyScalar(0.42); ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 3.5; ball.curve.set(0, 0, 0);
      ball.noCatch.set(p, 0.25); ball.shot = false; ball.intended = null;
      if (foe) {
        ball.kind = 'deflect';
        const label = p.state === 'layout' ? 'DIVING BLOCK' : p.y > 0.45 ? 'SKY BLOCK' : 'BLOCKED';
        p.stats.blocks++; this.ui.callout(label, p.name, this.hex(p.team)); this.audio.play('block'); this.audio.say('block'); this.addMeter(p.team, flying ? 6 : 4);
        this.hitstop = flying ? 0.1 : 0.07; this.shakeIt(0.3); this.punch(flying ? 0.35 : 0.2); this.fx.sparks(ball.pos.clone(), 12, 0xffffff, 7); this.rumble(p, 0.6, 0.4, 120);
        if (flying) { this.slowmo(0.4, 0.45); this.arena.ooh(1.6); this.app.r.kick(0.4, 0, this.screenOf(ball.pos)); }
      } else this.audio.play('bump');
      return;
    }
    const intercepted = ball.kind === 'pass' && foe;
    const completed = ball.kind === 'pass' && mine;
    const wasPass = completed && p.expressArmed > 0;
    const shotStolen = ball.shot && foe && !p.inBox;
    const secure = p.inBox ? 9 : completed ? 0.5 : 0.85;
    ball.attachTo(p); p.secureT = secure; p.boxHoldT = 0; if (p.inBox) p.holdT = rand(0.8, 1.3);
    this.audio.play('catch', Math.min(1.2, 0.4 + sp / 15));
    if (p.state === 'layout' && (p.human || intercepted || shotStolen)) {
      this.ui.callout(intercepted || shotStolen ? 'DIVING PICK' : 'DIVING CATCH', p.name, this.hex(p.team));
      this.slowmo(0.35, 0.5); this.hitstop = 0.06; this.punch(0.3); this.arena.ooh(1.5); this.audio.play('crowdOoh', 0.7);
      this.addMeter(p.team, intercepted || shotStolen ? 9 : 4); this.rumble(p, 0.4, 0.5, 120);
      if (intercepted || shotStolen) p.stats.steals++;
    } else if (intercepted || shotStolen) {
      p.stats.steals++;
      this.ui.callout(p.y > 0.45 ? 'PICKED OFF' : 'INTERCEPTED', p.name, this.hex(p.team));
      this.hitstop = 0.05; this.punch(0.15); this.addMeter(p.team, 3); this.arena.ooh(0.9); this.rumble(p, 0.3, 0.4, 90);
    } else if (completed) {
      this.addMeter(p.team, 1);
      if (p.state === 'layout') { this.ui.ticker(`${p.name}: diving catch`, p.team); this.arena.ooh(0.8); }
      if (p.y > 0.6) this.ui.ticker(`${p.name} climbs for it`, p.team);
    }
    if (wasPass && !p.inBox) { p.expressArmed = 0; this.throwDrive(p, 1, true); }
  }

  ballEvent(e) {
    const b = this.ball;
    if (e.type === 'bounce') { this.audio.play('bounce', Math.min(3, e.k / 4)); if (e.k > 8) this.fx.dust(b.pos, 4, 0xc8a878, 1.5); }
    if (e.type === 'wall') {
      this.audio.play('wall', Math.min(5, e.k / 5));
      if (e.k > 15) { this.shakeIt(0.15); this.fx.sparks(b.pos.clone(), 8, 0xffffff, 5); if (b.shot && e.end) { this.ui.ticker('Wide'); this.arena.ooh(0.8); } }
      if (!e.end && e.k > 8) this.arena.boardHit(b.pos.x, Math.sign(b.pos.z), Math.min(1, e.k / 20));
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
    const scorer = b.thrower && b.thrower.team === team ? b.thrower : null;
    if (scorer) { scorer.stats.goals++; scorer.stats.points += 1; }
    const kind = b.kind;
    const empty = !this.teams[1 - team].gk;
    this.state = 'goal'; this.stateT = 3.4; this.scorer = scorer || null; this.goalEnd = goalX(team);
    this.arena.goal(team);
    this.arena.netHit(Math.sign(goalX(team)), b.pos.z, b.pos.y, 1.2);
    this.audio.play('goal'); this.audio.play('net', 1.4);
    this.audio.say('goal', true); setTimeout(() => this.audio.say('team' + team, true), 1500);
    const how = kind === 'express' ? ' · ONE-TIMER' : kind === 'bender' ? ' · BENDER' : kind === 'registered' ? ' · STOMP SHOT' : kind === 'lob' ? ' · LOB' : kind === 'parry' ? ' · OFF THE KEEPER' : kind === 'deflect' ? ' · DEFLECTED' : empty ? ' · EMPTY NET' : '';
    const sub = `${TEAM_NAMES[team]}${scorer ? ' · ' + scorer.name : b.thrower && b.thrower.team !== team ? ' · OWN GOAL' : ''}${how}`;
    this.ui.callout('GOAL', sub, this.hex(team), true);
    this.ui.scorePop(team);
    this.slowmo(0.8, 0.3); this.shakeIt(0.8); this.app.r.flash = 0.8; this.punch(0.6); this.app.r.kick(0.5, 0);
    const gp = V(goalX(team) * 0.97, 1, 0);
    this.fx.confetti(gp, V(-Math.sign(gp.x), 0, 0), 90, 1.6, TEAM_COLORS[team]);
    this.fx.setTrail(false);
    for (const p of this.players) { p.setState(p.team === team ? 'celebrate' : 'sulk'); p.charging = null; p.catchT = 0; this.rumble(p, 0.3, 0.6, 400); }
    if (b.holder) b.holder = null;
  }

  addMeter(team, n) {
    const t = this.teams[team]; const was = t.meter;
    t.meter = Math.min(100, t.meter + n);
    if (was < 100 && t.meter >= 100) { this.ui.ticker(`${TEAM_NAMES[team]}: the building is stomping. Next shot is a STOMP SHOT`, team); this.audio.play('join'); }
  }

  slowmo(t, k) { this.slow = t; this.slowK = k; }
  shakeIt(k) { this.shake = Math.max(this.shake, k); }
  punch(k) { this.cam.punch = Math.max(this.cam.punch, k); }
  kickCam(d, k) { if (this.shakeOn) this.cam.kickV.addScaledVector(d, 9 * k); }
  hex(t) { return '#' + TEAM_COLORS[t].toString(16).padStart(6, '0'); }
  screenOf(p) { const v = V(p.x, 1.1, p.z).project(this.app.r.camera); return new THREE.Vector2(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5); }

  endMatch() {
    this.state = 'end'; this.stateT = 99;
    this.audio.play('horn'); this.audio.chant(false);
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    const w = a === b ? -1 : a > b ? 0 : 1;
    for (const p of this.players) p.setState(w < 0 ? 'sulk' : p.team === w ? 'celebrate' : 'sulk');
    this.ball.frozen = true; this.ball.holder = null;
    this.winner = w;
    this.audio.say('final', true);
    setTimeout(() => this.app.showFinal(this), 1600);
  }

  // the human keeping goal gets a camera behind them while the ball is in their half
  keeperCamTarget(dt) {
    const c = this.cam;
    const h = this.humans.length === 1 && this.app.settings.keepcam ? this.humans[0] : null;
    let on = false;
    if (h && h.inBox && this.state === 'play') {
      const s = SIDE(h.team), b = this.ball;
      if (s * b.pos.x > -3 || (b.shot && s * b.vel.x > 0)) c.kcHold = 0.9; else c.kcHold -= dt;
      on = c.kcHold > 0;
    } else c.kcHold = 0;
    c.kcP = on ? h : c.kcP;
    return on;
  }

  updateCamera(dt) {
    const c = this.cam, cam = this.app.r.camera, b = this.ball;
    let fx = b.pos.x, fz = b.pos.z, zoom = 0;
    if (this.state === 'goal' && this.stateT < 2.8 && this.scorer) { fx = this.scorer.pos.x; fz = this.scorer.pos.z; zoom = 1; }
    if (this.state === 'end') { fx = 0; fz = 0; zoom = 0.3; }
    if (this.state === 'countdown') { fx = 0; fz = 0; }
    const tx = clamp(fx * 0.85, -12.5, 12.5), tz = clamp(fz * 0.55, -5, 6);
    const k = 1 - Math.exp(-dt * (zoom ? 2.5 : 3.2));
    c.x += (tx - c.x) * k; c.z += (tz - c.z) * k; c.zoom += (zoom - c.zoom) * (1 - Math.exp(-dt * 2));
    const z = c.zoom;
    const pos = V(c.x, lerp(19.5, 8, z), lerp(19.5, 11, z) + c.z);
    c.look.set(c.x, lerp(0, 1, z), lerp(0.6, 0, z) + c.z);
    // keeper cam blend
    const kcOn = this.keeperCamTarget(dt);
    c.kc += ((kcOn ? 1 : 0) - c.kc) * (1 - Math.exp(-dt * 5));
    let fov = this.app.r.baseFov;
    if (c.kc > 0.001 && c.kcP) {
      const p = c.kcP, s = SIDE(p.team);
      const kx = clamp(p.pos.x + s * 3.4, -(HALF_L + 1.55), HALF_L + 1.55);
      const kz = clamp(p.pos.z * 0.85, -(GOAL.halfW - 0.4), GOAL.halfW - 0.4);
      const kp = V(kx, 2.0 + p.y * 0.3, kz);
      const kl = V(p.pos.x - s * 9, 1.0, lerp(p.pos.z, b.pos.z, 0.45));
      const e = c.kc * c.kc * (3 - 2 * c.kc);
      pos.lerp(kp, e); c.look.lerp(kl, e); fov = lerp(fov, 66, e);
    }
    // the arena intro: down from the rafters
    if (this.intro && this.state === 'countdown') {
      const u = clamp(1 - (this.stateT - 1.2) / 3.2, 0, 1), e = u * u * (3 - 2 * u);
      const a = -0.9 + e * 0.9;
      const ip = V(Math.sin(a) * 30, lerp(30, 19.5, e), Math.cos(a) * 30 * lerp(1, 0.65, e));
      pos.lerp(ip, 1 - e); c.look.lerp(V(0, lerp(14, 0, e), 0), 1 - e); fov = lerp(52, fov, e);
    }
    // impacts: a spring kick in the hit direction and a quick zoom punch
    c.kickV.addScaledVector(c.kick, -dt * 170); c.kickV.multiplyScalar(Math.exp(-dt * 14)); c.kick.addScaledVector(c.kickV, dt);
    pos.add(c.kick); c.look.addScaledVector(c.kick, 0.6);
    c.punch = Math.max(0, c.punch - dt * 3.2);
    fov -= (this.shakeOn ? 7 : 3) * Math.sin(Math.min(1, c.punch) * Math.PI * 0.5);
    cam.position.copy(pos);
    if (this.shake > 0 && this.shakeOn) {
      const s = this.shake * this.shake * 0.7;
      cam.position.x += rand(-s, s); cam.position.y += rand(-s, s); c.look.x += rand(-s, s) * 0.5;
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.lookAt(c.look);
  }

  dispose() {
    for (const p of this.players) p.dispose();
    this.scene.remove(this.ball.mesh, this.ball.shadow, this.ball.marker);
    this.fx.clear(); this.audio.chant(false);
    const cam = this.app.r.camera; cam.fov = this.app.r.baseFov; cam.updateProjectionMatrix();
  }
}
