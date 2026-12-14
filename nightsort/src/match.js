import * as THREE from 'three';
import {
  HALF_L, HALF_W, BELTS, SHIFT_CHANGE_EVERY, GRAV, PLAYER_R, RUN, CATCH_MAX_SPEED, BAY_R, LOITER_MAX,
  TEAM_COLORS, TEAM_NAMES, clamp, lerp, rand, gauss, goalX, ownGoalX,
} from './consts.js';
import { Player } from './player.js';
import { Ball } from './ball.js';
import { AI } from './ai.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmp = V(), tmp2 = V();

export class Match {
  constructor(app, roster, opts) {
    this.app = app; this.scene = app.r.scene; this.audio = app.audio; this.fx = app.fx; this.ui = app.ui; this.input = app.input; this.arena = app.arena;
    this.opts = opts; // {diff, length, cap}
    this.ball = new Ball(this.scene);
    this.players = [];
    this.teams = [0, 1].map((t) => ({ id: t, score: 0, meter: 0, swapCD: 0, players: [] }));
    for (const r of roster) {
      const p = new Player(this, r.team, this.teams[r.team].players.length, r.ctrl, r.name);
      this.players.push(p); this.teams[r.team].players.push(p);
    }
    this.ai = new AI(this, opts.diff);
    this.clock = opts.length; this.overtime = false;
    this.beltDirs = BELTS.map((b) => b.dir); this.beltOn = true; this.beltT = 0; this.beltWarned = false;
    this.hitstop = 0; this.slow = 0; this.slowK = 1; this.shake = 0; this.shakeOn = app.settings.shake;
    this.cam = { x: 0, z: 0, look: V(), pos: V(0, 23, 27), zoom: 0 };
    this.state = 'countdown'; this.stateT = 0; this.first = true;
    this.lastTouchNames = [];
    this.kickoff(true);
  }

  teamColor(t) { return TEAM_COLORS[t]; }
  makeModel(team, slot) { return this.app.makeModel(team, slot); }
  teamMeterFull(t) { return this.teams[t].meter >= 100; }
  mate(p) { return this.teams[p.team].players.find((q) => q !== p); }
  opponents(p) { return this.teams[1 - p.team].players; }

  beltAt(x, z) {
    for (let i = 0; i < BELTS.length; i++) {
      const b = BELTS[i];
      if (x > b.x0 && x < b.x1 && Math.abs(z - b.z) < b.halfW) return this.beltOn ? { dir: this.beltDirs[i] } : null;
    }
    return null;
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
          this.state = 'play'; this.ui.countdown('SORT!', true); this.audio.play('whistle'); this.audio.play('drop');
          this.ball.frozen = false; this.ball.vel.set(rand(-1, 1), 0, rand(-1, 1));
          for (const p of this.players) p.setState('normal');
          if (this.first) { this.audio.say('kickoff'); this.first = false; }
        }
        this.simulate(dt, false);
        break;
      }
      case 'play':
        if (dt > 0) {
          this.clock -= dt;
          this.beltCycle(dt);
          if (this.clock <= 0 && !this.overtime) {
            this.clock = 0;
            if (this.teams[0].score === this.teams[1].score) {
              this.overtime = true; this.ui.callout('SUDDEN DEATH', 'NEXT DELIVERY WINS', '#fff', true); this.audio.play('whistle3'); this.audio.say('overtime', true);
            } else { this.endMatch(); break; }
          }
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

  beltCycle(dt) {
    this.beltT += dt;
    if (this.beltT > SHIFT_CHANGE_EVERY - 3 && !this.beltWarned) { this.beltWarned = true; this.ui.beltWarn(true); this.audio.play('alarm'); this.ui.ticker('Shift change: belts reversing'); }
    if (this.beltT > SHIFT_CHANGE_EVERY - 1 && this.beltOn && this.beltWarned) this.beltOn = false;
    if (this.beltT > SHIFT_CHANGE_EVERY) {
      this.beltT = 0; this.beltWarned = false; this.beltOn = true; this.beltDirs = this.beltDirs.map((d) => -d); this.ui.beltWarn(false);
    }
  }

  simulate(dt, live) {
    const ball = this.ball;
    // team cooldowns
    for (const t of this.teams) t.swapCD = Math.max(0, t.swapCD - dt);
    // intents
    for (const p of this.players) {
      const inp = live ? (p.human ? this.humanIntent(p) : this.ai.think(p, dt)) : this.idleIntent;
      p.lastInp = inp;
      if (live && dt > 0) this.actions(p, inp, dt);
      p.update(dt, inp);
    }
    if (dt > 0) {
      this.collide();
      if (live) { this.tackles(); this.loiter(dt); }
    }
    // ball
    if (dt > 0) {
      const evs = ball.update(dt, this);
      for (const e of evs) this.ballEvent(e);
      if (live && !ball.holder && !ball.frozen) this.catches();
    } else ball.update(0, this);
    // trail
    const bs = ball.speed();
    if (!ball.holder && ball.shot && bs > 12) {
      this.fx.trailOn || this.fx.setTrail(true, ball.registered ? 0xff3020 : ball.kind === 'express' ? 0xff8a20 : ball.kind === 'bender' ? 0x9fe3ff : ball.kind === 'lob' ? 0xffe080 : 0xffffff);
      this.fx.pushTrail(ball.pos, Math.min(0.32, bs * 0.011));
    } else if (this.fx.trailOn) { this.fx.pushTrail(ball.pos, 0); if (!ball.shot || ball.holder) this.fx.setTrail(false); }
    for (const p of this.players) p.render(dt);
  }

  idleIntent = { mx: 0, mz: 0, sprint: false };

  humanIntent(p) {
    const d = this.input.get(p.ctrl);
    if (!d) return this.idleIntent;
    return {
      mx: d.cur.mx, mz: d.cur.mz, sprint: d.held('sprint'),
      passDown: d.pressed('pass'), passHeld: d.held('pass'), passUp: d.released('pass'),
      shootDown: d.pressed('shoot'), shootHeld: d.held('shoot'), shootUp: d.released('shoot'),
      lobDown: d.pressed('lob'), tackleDown: d.pressed('tackle'), swapDown: d.pressed('swap'),
    };
  }

  // ----- actions -----
  actions(p, inp, dt) {
    if (inp.swapDown) this.trySwap(p);
    if (!p.canAct) return;
    const ball = this.ball;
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

  aimPoint(p, lat, express) {
    const gx = goalX(p.team);
    const zt = clamp(p.pos.z * 0.22 + lat * 1.55, -2.0, 2.0);
    return { gx, zt };
  }
  aimPreview(p) {
    const lat = p.lastInp ? p.lastInp.mz : 0;
    let { gx, zt } = this.aimPoint(p, lat);
    const bender = Math.abs(lat) > 0.55 && Math.abs(gx - p.pos.x) > 5.5;
    if (bender) zt = clamp(-Math.sign(lat) * 1.2 + p.pos.z * 0.1, -1.9, 1.9);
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
    let { zt } = this.aimPoint(p, lat, express);
    const dist = Math.hypot(gx - origin.x, zt - origin.z);
    const bender = canBend && !express && Math.abs(lat) > 0.55 && dist > 5.5;
    if (bender) zt = clamp(-Math.sign(lat) * 1.2 + p.pos.z * 0.1, -1.9, 1.9);
    let sig = (0.1 + dist * 0.021) * (express ? 0.55 : 1) * (p.winded ? 1.9 : 1) * (charge > 0.97 ? 1.2 : 1) * (dist > 28 ? 2 : 1);
    if (!p.human) sig *= this.ai.aimMul;
    zt += gauss() * sig;
    let ty = clamp(0.7 + gauss() * sig * 0.35, 0.42, 1.35);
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
    p.stamina = Math.max(0, p.stamina - 6);
    this.audio.play(express ? 'express' : 'throw', 0.6 + charge * 0.6);
    this.shakeIt(express || registered ? 0.35 : 0.12 + charge * 0.15);
    this.fx.dust(p.pos, 5, 0x9a968a, 2.5);
    if (express) { this.ui.callout('EXPRESS', '', '#ff8a20'); this.audio.say('express'); this.hitstop = 0.06; }
    if (registered) { this.ui.callout('REGISTERED', 'SIGNED, SEALED, UNSTOPPABLE', '#ff3020'); this.audio.say('registered', true); this.hitstop = 0.08; }
    if (bender) this.ui.ticker(`${p.name}: bender`, p.team);
  }

  throwLob(p) {
    const ball = this.ball;
    const lat = p.lastInp ? p.lastInp.mz : 0;
    const origin = V().set(p.pos.x + p.dir.x * 0.5, 1.3, p.pos.z + p.dir.z * 0.5);
    const gx = goalX(p.team), sgn = Math.sign(gx);
    const d = Math.hypot(gx - origin.x, origin.z);
    let sig = (0.07 + 0.0036 * d * d) * (p.winded ? 1.8 : 1);
    if (!p.human) sig *= this.ai.aimMul;
    const zt = clamp(lat * 0.5, -0.7, 0.7) + gauss() * sig;
    const ty = 3.62 + gauss() * sig * 0.45;
    const tx = gx + sgn * 0.5;
    const T = 0.55 + d / 17;
    const vel = V((tx - origin.x) / T, (ty - origin.y + 0.5 * GRAV * T * T) / T, (zt - origin.z) / T);
    ball.pos.copy(origin); ball.release(p, vel, 'lob');
    p.charging = null; p.charge = 0; p.throwT = 1; p.throwKind = 'lob'; p.pickupCD = 0.35;
    this.audio.play('throw', 0.5); this.ui.ticker(`${p.name}: airmail`, p.team);
    this.arena.ooh(0.8);
  }

  pass(p, inp, lob) {
    const ball = this.ball, mate = this.mate(p);
    let target;
    const sm = Math.hypot(inp.mx, inp.mz);
    let toMate = !!mate && mate.state !== 'tube';
    if (mate && sm > 0.5) {
      const ang = Math.acos(clamp((inp.mx * (mate.pos.x - p.pos.x) + inp.mz * (mate.pos.z - p.pos.z)) / (sm * (mate.pos.distanceTo(p.pos) || 1)), -1, 1));
      if (ang > 1.25) toMate = false;
    }
    let T;
    // turn to the target and release from that side
    const aimAt = toMate ? mate.pos : V(p.pos.x + (sm > 0.1 ? inp.mx / sm : p.dir.x), 0, p.pos.z + (sm > 0.1 ? inp.mz / sm : p.dir.z));
    p.facing = Math.atan2(aimAt.x - p.pos.x, aimAt.z - p.pos.z);
    const origin = V().set(p.pos.x + p.dir.x * 0.55, 1.3, p.pos.z + p.dir.z * 0.55);
    if (toMate) {
      const sp = lob ? 0 : 19;
      target = mate.pos.clone();
      for (let i = 0; i < 3; i++) {
        const d = Math.hypot(target.x - origin.x, target.z - origin.z);
        T = lob ? 0.5 + d / 13 : d / sp;
        target.set(mate.pos.x + mate.vel.x * T * 0.85, 0, mate.pos.z + mate.vel.z * T * 0.85);
      }
      ball.intended = mate;
    } else {
      const dx = sm > 0.1 ? inp.mx / sm : p.dir.x, dz = sm > 0.1 ? inp.mz / sm : p.dir.z;
      target = V(clamp(p.pos.x + dx * 11, -HALF_L + 1, HALF_L - 1), 0, clamp(p.pos.z + dz * 11, -HALF_W + 1, HALF_W - 1));
      const d = Math.hypot(target.x - origin.x, target.z - origin.z);
      T = lob ? 0.5 + d / 13 : d / 15; ball.intended = null;
    }
    const ty = 1.2;
    const vel = V((target.x - origin.x) / T, (ty - origin.y + 0.5 * GRAV * T * T) / T, (target.z - origin.z) / T);
    ball.pos.copy(origin); ball.release(p, vel, 'pass');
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
      this.audio.play('whiff'); this.fx.dust(p.pos, 6, 0x9a968a, 3);
    } else if (p.stamina >= 7) {
      p.setState('bump', 0.27); p.stamina -= 13; p.tackleCD = 1.15;
      const v = Math.max(sp, RUN * 0.9) * 1.22; p.vel.set(d.x * v, 0, d.z * v);
      this.audio.play('whiff');
    }
    p.hitList.clear(); p.stats.tackles++;
  }

  trySwap(p) {
    const t = this.teams[p.team], m = this.mate(p);
    if (!m || t.swapCD > 0 || p.stamina < 12) return false;
    const bad = ['down', 'dive', 'slide', 'tube', 'frozen', 'celebrate', 'sulk'];
    if (bad.includes(p.state) || bad.includes(m.state)) return false;
    const a = p.pos.clone(), b = m.pos.clone();
    this.fx.tube(a, b);
    p.pos.copy(b); m.pos.copy(a); p.vel.multiplyScalar(0.3); m.vel.multiplyScalar(0.3);
    p.setState('tube', 0.22); m.setState('tube', 0.22);
    p.stamina -= 12; t.swapCD = 7;
    this.audio.play('swap');
    this.fx.ring(a, 0x9fe3ff, 2.2); this.fx.ring(b, 0x9fe3ff, 2.2);
    if (this.ball.holder === p || this.ball.holder === m) this.ui.ticker(`${TEAM_NAMES[p.team]} swap with the parcel`, p.team);
    return true;
  }

  // ----- interactions -----
  collide() {
    const P = this.players;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a.grounded || b.grounded || a.state === 'tube' || b.state === 'tube') continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = PLAYER_R * 2;
      if (d < min && d > 1e-4) { const k = (min - d) / 2 / d; a.pos.x -= dx * k; a.pos.z -= dz * k; b.pos.x += dx * k; b.pos.z += dz * k; }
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
    let s = Math.max(0, (t.vel.x + (t.beltVel || 0)) * d.x + t.vel.z * d.z);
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
      v.stats.jukes++; this.addMeter(v.team, 18);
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
    const beltBoost = (t.beltVel || 0) * d.x > 2;
    // carrier squared up to a bump: fend it off
    if (ball.holder === v && t.state === 'bump' && v.dir.dot(d) < -0.35 && !v.winded && !beltBoost && v.state !== 'spin') {
      t.setState('stumble', 0.5); t.vel.set(-d.x * 5, 0, -d.z * 5);
      v.setState('stumble', 0.22); v.vel.set(d.x * 4, 0, d.z * 4); v.stamina = Math.max(0, v.stamina - 14);
      this.audio.play('bump'); this.hitstop = 0.06; this.shakeIt(0.2); this.fx.ring(v.pos, 0xffffff, 2.2, 0.25);
      this.ui.ticker(`${v.name} braces`, v.team); v.stats.jukes++;
      return;
    }
    const stamp = (behind && (t.state === 'dive' || beltBoost)) || s > 19;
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
      this.addMeter(t.team, stamp ? 24 : 9);
    } else this.addMeter(t.team, stamp ? 10 : 3);
    if (stamp) {
      t.stats.stamps++;
      this.audio.silenceBeat(130);
      setTimeout(() => this.audio.play('stamp'), 135);
      this.hitstop = 0.17; this.slowmo(0.5, 0.35); this.shakeIt(0.9); this.app.r.flash = 0.6;
      this.ui.callout('STAMPED', `${t.name} on ${v.name}`, this.hex(t.team)); this.audio.say('stamp', true);
      this.hitFX(v.pos, d, 1.5, true); this.arena.ooh(2);
    } else if (hadBall) {
      this.audio.play('hit'); this.hitstop = 0.1; this.shakeIt(0.5);
      this.ui.callout('RETURN TO SENDER', `${t.name} strips ${v.name}`, this.hex(t.team)); this.audio.say('steal');
      this.hitFX(v.pos, d, 1.1, true); this.arena.ooh(1.2);
    } else {
      this.audio.play('bump'); this.hitstop = 0.06; this.shakeIt(0.25);
      this.hitFX(v.pos, d, 0.6, false);
      this.ui.ticker(`${t.name} flattened ${v.name}`, t.team);
    }
  }

  hitFX(pos, d, k, envelopes) {
    if (envelopes) this.fx.envelopes(pos, d, Math.round(10 + k * 12), 0.7 + k * 0.4);
    this.fx.ring(pos, 0xffffff, 2 + k * 2.5, 0.3);
    this.fx.sparks(V(pos.x, 1.2, pos.z), Math.round(6 + k * 10), 0xffe2a0, 6 + k * 4);
    this.fx.dust(pos, Math.round(4 + k * 6), 0x9a968a, 2 + k * 2);
  }

  catches() {
    const ball = this.ball; const sp = ball.speed();
    if (ball.pos.y > 2.45) return;
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (['down', 'slide', 'tube', 'frozen', 'dive', 'celebrate', 'sulk'].includes(p.state)) continue;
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
        this.ui.ticker(`${p.name} got signed for`, 1 - p.team);
        return;
      }
      const vn = ball.vel.dot(n);
      if (vn < 0) ball.vel.addScaledVector(n, -2 * vn);
      ball.vel.multiplyScalar(0.42); ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 3.5; ball.curve.set(0, 0, 0);
      ball.noCatch.set(p, 0.25); ball.shot = false;
      if (ball.throwTeam !== p.team && ball.throwTeam >= 0) {
        p.stats.blocks++; this.ui.callout('BLOCKED', p.name, this.hex(p.team)); this.audio.play('block'); this.audio.say('block'); this.addMeter(p.team, 8);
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
    if (intercepted) { this.ui.ticker(`${p.name} intercepts`, p.team); this.addMeter(p.team, 10); this.arena.ooh(0.8); }
    if (completed) this.addMeter(p.team, 4);
    if (wasPass) { p.expressArmed = 0; this.throwDrive(p, 1, true); }
  }

  loiter(dt) {
    for (const p of this.players) {
      const gx = ownGoalX(p.team);
      const inBay = Math.hypot(p.pos.x - gx, p.pos.z) < BAY_R && !p.hasBall && p.state !== 'down';
      p.loiterT = inBay ? p.loiterT + dt : Math.max(0, p.loiterT - dt * 1.5);
      if (p.loiterT > LOITER_MAX) {
        p.loiterT = 0;
        const out = V(-Math.sign(gx), 0, p.pos.z >= 0 ? 0.4 : -0.4).normalize();
        p.setState('stumble', 0.6); p.vel.copy(out.multiplyScalar(11));
        this.audio.play('whistle'); this.ui.callout('MOVE ALONG', `${p.name}: no loitering in the bay`, '#f2d230');
      }
    }
  }

  ballEvent(e) {
    const b = this.ball;
    if (e.type === 'bounce') { this.audio.play('bounce', Math.min(3, e.k / 4)); if (e.k > 8) this.fx.dust(b.pos, 4, 0x9a968a, 1.5); }
    if (e.type === 'wall') {
      this.audio.play('wall', Math.min(5, e.k / 5));
      if (e.k > 15) { this.shakeIt(0.15); this.fx.sparks(b.pos.clone(), 8, 0xffffff, 5); if (b.shot && e.end) { this.ui.ticker('Off the wall'); this.arena.ooh(0.8); } }
    }
    if (e.type === 'goal' && this.state === 'play') this.goal(e.end > 0 ? 0 : 1, e.pts);
  }

  goal(team, pts) {
    const b = this.ball, T = this.teams[team];
    T.score += pts;
    const scorer = b.thrower && b.thrower.team === team ? b.thrower : null;
    if (scorer) { scorer.stats.goals++; scorer.stats.points += pts; }
    const kind = b.kind;
    this.state = 'goal'; this.stateT = 3.2; this.scorer = scorer; this.goalEnd = goalX(team);
    this.arena.goal(1 - team);
    this.audio.play('goal');
    this.audio.say(pts === 2 ? 'firstclass' : 'goal', true);
    const sub = `${TEAM_NAMES[team]} +${pts}${scorer ? ' · ' + scorer.name : ' · OWN DELIVERY'}${kind === 'express' ? ' · EXPRESS' : kind === 'bender' ? ' · BENDER' : kind === 'registered' ? ' · REGISTERED' : ''}`;
    this.ui.callout(pts === 2 ? 'FIRST CLASS' : 'DELIVERED', sub, this.hex(team), true);
    this.ui.scorePop(team);
    this.slowmo(0.8, 0.3); this.shakeIt(0.8); this.app.r.flash = 0.8;
    const gp = V(goalX(team) * 0.97, 1, 0);
    this.fx.envelopes(gp, V(-Math.sign(gp.x), 0, 0), 60, 1.6);
    this.fx.setTrail(false);
    for (const p of this.players) { p.setState(p.team === team ? 'celebrate' : 'sulk'); p.charging = null; }
    if (b.holder) b.holder = null;
  }

  addMeter(team, n) {
    const t = this.teams[team]; const was = t.meter;
    t.meter = Math.min(100, t.meter + n);
    if (was < 100 && t.meter >= 100) { this.ui.ticker(`${TEAM_NAMES[team]}: next shot is REGISTERED`, team); this.audio.play('join'); }
  }

  slowmo(t, k) { this.slow = t; this.slowK = k; }
  shakeIt(k) { this.shake = Math.max(this.shake, k); }
  hex(t) { return '#' + TEAM_COLORS[t].toString(16).padStart(6, '0'); }

  endMatch() {
    this.state = 'end'; this.stateT = 99;
    this.audio.play('horn');
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    const w = a === b ? -1 : a > b ? 0 : 1;
    for (const p of this.players) p.setState(w < 0 ? 'sulk' : p.team === w ? 'celebrate' : 'sulk');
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
    for (const p of this.players) p.dispose();
    this.scene.remove(this.ball.mesh, this.ball.shadow, this.ball.marker);
    this.fx.clear();
  }
}
