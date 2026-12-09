// One room = one lobby + authoritative match simulation.
import type { WebSocket } from 'ws';
import { CAPTURE, PLAYER_H, PLAYER_R, SPAWNS, groundAt, inCapture, moveBody, raycast, type Mover } from '../shared/arena';
import {
  BUMPER, CAPTURE_TIME, COUNTDOWN, MATCH_TIME, OPS, OP_IDS, OVERTIME_FUSE, PINBALL, POINT_UNLOCK, REGEN_DELAY, REGEN_RATE,
  RESPAWN_TIME, SCORE_PERIOD, SCORE_TO_WIN, STREAM, WAVE, type OpId,
} from '../shared/ops';
import { F, SPEC, type ClientMsg, type Ev, type LobbyPlayer, type Phase, type RoomState, type ServerMsg, type Snap } from '../shared/protocol';
import {
  BTN, DT, makeShot, newBody, stepPlayer, stepProj, waveFront,
  type Body, type BumperEnt, type Cmd, type Proj, type SimWorld, type StreamEnt, type WaveEnt,
} from '../shared/sim';
import { Bot } from './bots';

const BOT_NAMES = ['Dot', 'Skip', 'Marlow', 'Pip', 'Juno', 'Bram', 'Odie', 'Wren', 'Fizz', 'Tully'];

export interface P {
  id: number; name: string; team: number; op: OpId; bot: boolean;
  ws: WebSocket | null; token: string; connected: boolean; goneAt: number; dbg: boolean;
  body: Body; yaw: number; pitch: number; cmd: Cmd; queue: Cmd[]; ack: number;
  hp: number; alive: boolean; respawnT: number; prot: number;
  fireCd: number; abilCd: number; ult: number;
  recT: number; recPts: number[]; castT: number; castKind: string;
  kills: number; deaths: number; dmgDone: number; capTime: number;
  lastHurt: number; lastHitBy: number; lastHitT: number;
  ai: Bot | null; waveHits: Set<number>;
}
interface Ball { id: number; owner: number; team: number; b: Mover; t1: number; hits: Map<number, number>; rehit: Map<number, number> }

const idle = (): Cmd => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, b: 0 });

export class Room {
  players: P[] = [];
  phase: Phase = 'lobby';
  phaseT = 0;
  difficulty = 1;
  round = 0;
  time = 0; tick = 0;
  world: SimWorld = { time: 0, streams: [], bumpers: [], waves: [] };
  projs: Proj[] = []; balls: Ball[] = [];
  ev: Ev[] = [];
  entsDirty = false;
  scores: [number, number] = [0, 0];
  owner = -1; capTeam = -1; capProg = 0; n0 = 0; n1 = 0;
  overtime = false; fuse = 0; timeLeft = MATCH_TIME; unlock = POINT_UNLOCK; scoreAcc = 0;
  winner = -1;
  nextId = 1; nextEnt = 1;
  emptySince = 0;
  navFails: { x: number; y: number; z: number; who: string; to: string; t: number }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private last = 0; private acc = 0;

  constructor(public code: string, private info: () => any, public quiet = false) {}

  // ------------------------------------------------------------ lobby / connections
  humans() { return this.players.filter((p) => !p.bot); }
  team(t: number) { return this.players.filter((p) => p.team === t); }

  join(ws: WebSocket, name: string, token?: string): P | string {
    const back = token ? this.players.find((p) => !p.bot && p.token === token) : undefined;
    if (back) {
      // reconnect: hand the slot (and its score) back
      try { back.ws?.close(); } catch { /* ignore */ }
      back.ws = ws; back.connected = true; back.ai = null; back.queue.length = 0;
      this.welcome(back);
      return back;
    }
    if (this.humans().length >= 8) return 'Room is full';
    const p = this.makePlayer(name.slice(0, 14) || 'Player', false);
    p.ws = ws; p.token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const c0 = this.team(0).filter((q) => !q.bot).length, c1 = this.team(1).filter((q) => !q.bot).length;
    p.team = this.phase === 'lobby' ? (c0 <= c1 ? 0 : 1) : SPEC;
    p.op = this.humans().length % 2 === 0 ? 'riptide' : 'clank';
    this.players.push(p);
    this.welcome(p);
    return p;
  }
  private welcome(p: P) {
    this.send(p, { t: 'welcome', id: p.id, token: p.token, code: this.code, info: this.info() });
    this.broadcastRoom();
    this.send(p, { t: 'ents', s: this.world.streams, b: this.world.bumpers, w: this.world.waves });
  }
  private makePlayer(name: string, bot: boolean): P {
    return {
      id: this.nextId++, name, team: 0, op: 'riptide', bot, ws: null, token: '', connected: !bot, goneAt: 0, dbg: false,
      body: newBody(), yaw: 0, pitch: 0, cmd: idle(), queue: [], ack: 0,
      hp: 1, alive: false, respawnT: 0, prot: 0, fireCd: 0, abilCd: 0, ult: 0,
      recT: 0, recPts: [], castT: 0, castKind: '', kills: 0, deaths: 0, dmgDone: 0, capTime: 0,
      lastHurt: -99, lastHitBy: 0, lastHitT: -99, ai: bot ? new Bot() : null, waveHits: new Set(),
    };
  }
  disconnect(p: P) {
    p.ws = null; p.connected = false; p.goneAt = Date.now();
    if (this.phase === 'lobby' || p.team === SPEC) this.players = this.players.filter((q) => q !== p);
    else p.ai = new Bot(); // a bot keeps the slot warm; score and stats stay with the slot
    this.broadcastRoom();
  }
  private isHost(p: P) { return this.humans().find((q) => q.connected) === p; }

  onMessage(p: P, m: ClientMsg) {
    switch (m.t) {
      case 'lobby': {
        if (m.name) p.name = m.name.slice(0, 14);
        if (m.op && OP_IDS.includes(m.op)) {
          p.op = m.op;
        }
        if (m.team !== undefined && m.team !== p.team && [0, 1, SPEC].includes(m.team)) this.changeTeam(p, m.team);
        this.broadcastRoom();
        break;
      }
      case 'set': this.difficulty = Math.max(0, Math.min(2, m.difficulty | 0)); this.broadcastRoom(); break;
      case 'start': if (this.phase === 'lobby') this.startMatch(); break;
      case 'rematch':
        if (this.phase === 'ended') {
          if (m.swap) for (const q of this.players) if (q.team !== SPEC) q.team = 1 - q.team;
          this.startMatch();
        }
        break;
      case 'toLobby':
        if (this.phase === 'ended' || (this.phase !== 'lobby' && this.isHost(p))) this.toLobby();
        break;
      case 'in':
        if (!Array.isArray(m.c)) break;
        for (const c of m.c) {
          if (typeof c.seq !== 'number' || c.seq <= p.ack) continue;
          p.queue.push({
            seq: c.seq, mx: clamp(+c.mx || 0, -1, 1), mz: clamp(+c.mz || 0, -1, 1), yaw: +c.yaw || 0,
            pitch: clamp(+c.pitch || 0, -1.5, 1.5), b: c.b | 0,
          });
        }
        if (p.queue.length > 30) p.queue.splice(0, p.queue.length - 4);
        break;
      case 'act':
        if (this.phase !== 'playing' || !p.alive) break;
        if (m.a === 'slip') this.actSlip(p);
        else if (m.a === 'ult') this.actUlt(p);
        else if (m.a === 'bumper') this.actBumper(p, +m.x, +m.y, +m.z, +m.dir);
        break;
      case 'dbg': p.dbg = !!m.on; break;
      case 'ping': this.send(p, { t: 'pong', c: m.c, st: this.time }); break;
    }
  }

  private changeTeam(p: P, team: number) {
    if (team !== SPEC && this.team(team).filter((q) => !q.bot).length >= 3) { this.send(p, { t: 'err', msg: 'That team is full' }); return; }
    if (this.phase === 'lobby') { p.team = team; return; }
    // mid-match: leaving a team hands the slot to a bot, joining takes one over
    if (p.team !== SPEC) {
      const b = this.makePlayer(this.botName(), true);
      b.team = p.team; b.op = p.op; b.kills = p.kills; b.deaths = p.deaths; b.dmgDone = p.dmgDone;
      this.players.push(b); this.spawn(b);
    }
    if (team !== SPEC) {
      const bot = this.team(team).find((q) => q.bot);
      if (bot) this.players = this.players.filter((q) => q !== bot);
      p.kills = bot?.kills ?? 0; p.deaths = bot?.deaths ?? 0; p.dmgDone = bot?.dmgDone ?? 0;
      p.team = team; p.ult = bot?.ult ?? 0;
      this.spawn(p);
    } else { p.team = SPEC; p.alive = false; }
  }
  private botName() {
    const used = new Set(this.players.map((p) => p.name));
    return BOT_NAMES.find((n) => !used.has(n + ' (bot)')) + ' (bot)';
  }

  toLobby() {
    this.stopLoop();
    this.phase = 'lobby';
    this.players = this.players.filter((p) => !p.bot && p.connected);
    this.clearField();
    this.broadcastRoom();
  }

  startMatch() {
    this.players = this.players.filter((p) => !p.bot && (p.connected || this.phase !== 'lobby'));
    for (const p of this.players) if (!p.connected && p.team !== SPEC) p.ai = new Bot();
    // fill both teams to 3 with bots, alternating operators so every match shows both kits
    for (const t of [0, 1]) {
      while (this.team(t).length < 3) {
        const b = this.makePlayer(this.botName(), true);
        b.team = t;
        const ops = this.team(t).map((q) => q.op);
        b.op = ops.filter((o) => o === 'riptide').length <= ops.filter((o) => o === 'clank').length ? 'riptide' : 'clank';
        this.players.push(b);
      }
    }
    this.clearField();
    this.round++;
    this.scores = [0, 0]; this.owner = -1; this.capTeam = -1; this.capProg = 0; this.overtime = false; this.fuse = 0;
    this.timeLeft = MATCH_TIME; this.unlock = POINT_UNLOCK; this.scoreAcc = 0; this.winner = -1;
    for (const p of this.players) {
      p.kills = p.deaths = p.dmgDone = p.capTime = 0; p.ult = 0; p.queue.length = 0;
      if (p.ai) p.ai = new Bot();
      if (p.team !== SPEC) this.spawn(p);
    }
    this.phase = 'countdown'; this.phaseT = COUNTDOWN;
    this.broadcastRoom(); this.sendEnts();
    this.startLoop();
  }
  private clearField() {
    this.projs.length = 0; this.balls.length = 0; this.ev.length = 0; this.navFails.length = 0;
    this.world.streams = []; this.world.bumpers = []; this.world.waves = [];
    this.entsDirty = true;
  }

  spawn(p: P) {
    const idx = this.team(p.team).indexOf(p) % 3;
    const s = SPAWNS[p.team][Math.max(0, idx)];
    p.body = newBody(s.x, 0, s.z);
    p.yaw = s.yaw; p.pitch = 0; p.cmd = { ...idle(), yaw: s.yaw };
    p.hp = OPS[p.op].hp; p.alive = true; p.respawnT = 0; p.prot = 2;
    p.fireCd = 0.3; p.recT = 0; p.recPts = []; p.castT = 0; p.waveHits.clear();
    p.ai?.reset();
    this.ev.push(['spawn', p.id, r2(s.x), 0, r2(s.z), r2(s.yaw)]);
  }

  // ------------------------------------------------------------ loop
  startLoop() {
    if (this.timer) return;
    this.last = performance.now(); this.acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      this.acc += Math.min(0.25, (now - this.last) / 1000); this.last = now;
      while (this.acc >= DT) { this.step(); this.acc -= DT; }
    }, 1000 / 120);
  }
  stopLoop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  step() {
    this.time += DT; this.tick++; this.world.time = this.time;
    const playing = this.phase === 'playing';
    if (this.phase === 'countdown') {
      this.phaseT -= DT;
      if (this.phaseT <= 0) { this.phase = 'playing'; this.broadcastRoom(); }
    }
    const frozen = this.phase !== 'playing';
    for (const p of this.players) {
      if (p.team === SPEC) continue;
      let c: Cmd;
      if (p.ai) c = p.ai.think(this, p);
      else {
        if (p.queue.length > 6) p.queue.splice(0, p.queue.length - 2);
        const q = p.queue.shift();
        if (q) { c = q; p.ack = q.seq; } else c = p.cmd;
      }
      p.cmd = c; p.yaw = c.yaw; p.pitch = c.pitch;
      if (!p.alive) {
        if (playing) { p.respawnT -= DT; if (p.respawnT <= 0) this.spawn(p); }
        continue;
      }
      const op = OPS[p.op];
      const speedMul = p.recT > 0 ? STREAM.recSpeedMul : p.castT > 0 ? 0.45 : 1;
      stepPlayer(p.body, c, { speed: op.speed, team: p.team, frozen: frozen, speedMul }, this.world, DT, (k, id, pow) => {
        if (k === 'bump') this.ev.push(['bump', id, p.id, r2(pow)]);
        else if (k === 'land') this.ev.push(['land', p.id, r2(pow)]);
        else if (k === 'jump') this.ev.push(['jump', p.id]);
      });
      if (p.body.y < -20) this.damage(p, 9999, 0, 'fall');
      if (p.prot > 0) p.prot -= DT;
      if (p.fireCd > 0) p.fireCd -= DT;
      if (p.abilCd > 0) p.abilCd -= DT;
      if (!playing) continue;
      p.ult = Math.min(100, p.ult + 0.75 * DT);
      if (this.time - p.lastHurt > REGEN_DELAY && p.hp < op.hp) p.hp = Math.min(op.hp, p.hp + REGEN_RATE * DT);
      if (p.recT > 0) this.updateRecording(p);
      if (p.castT > 0) { p.castT -= DT; if (p.castT <= 0) this.releaseUlt(p); }
      else if ((c.b & BTN.FIRE) && p.fireCd <= 0) this.fire(p);
    }
    if (playing) {
      this.stepProjs(); this.stepBalls(); this.stepWaves(); this.stepCapture();
      const w = this.world;
      const ns = w.streams.length, nb = w.bumpers.length, nw = w.waves.length;
      w.streams = w.streams.filter((s) => s.t1 > this.time);
      w.bumpers = w.bumpers.filter((s) => s.t1 > this.time);
      w.waves = w.waves.filter((s) => s.t1 > this.time);
      if (ns !== w.streams.length || nb !== w.bumpers.length || nw !== w.waves.length) this.entsDirty = true;
    }
    if (this.entsDirty) { this.sendEnts(); this.entsDirty = false; }
    if (this.tick % 2 === 0) this.snapshot();
    if (this.tick % 12 === 0) this.sendDbg();
  }

  // ------------------------------------------------------------ combat
  private fire(p: P) {
    const op = OPS[p.op], b = p.body;
    p.fireCd = op.fireInterval;
    const pr = makeShot(b, p.yaw, p.pitch, op, p.team, p.id, this.nextEnt++);
    const mx = pr.x, my = pr.y, mz = pr.z;
    this.projs.push(pr);
    this.ev.push(['fire', p.id, pr.id, pr.kind, r2(mx), r2(my), r2(mz), r2(pr.vx), r2(pr.vy), r2(pr.vz), p.cmd.seq]);
  }

  private stepProjs() {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      const ox = pr.x, oy = pr.y, oz = pr.z;
      const res = stepProj(pr, DT);
      // players first: sample the travelled segment (generous cylinders, friendly to close range)
      let hitP: P | null = null, hx = 0, hy = 0, hz = 0;
      for (let s = 0; s <= 3 && !hitP; s++) {
        const f = s / 3, sx = ox + (pr.x - ox) * f, sy = oy + (pr.y - oy) * f, sz = oz + (pr.z - oz) * f;
        for (const t of this.players) {
          if (!t.alive || t.team === pr.team || t.team === SPEC || t.prot > 0) continue;
          const rr = PLAYER_R + 0.12 + pr.r;
          const ddx = sx - t.body.x, ddz = sz - t.body.z;
          if (ddx * ddx + ddz * ddz > rr * rr || sy < t.body.y - pr.r || sy > t.body.y + PLAYER_H + pr.r) continue;
          hitP = t; hx = sx; hy = sy; hz = sz; break;
        }
      }
      if (hitP) {
        this.ev.push(['hit', pr.id, r2(hx), r2(hy), r2(hz), hitP.id, pr.kind]);
        this.damage(hitP, pr.dmg, pr.owner, pr.kind === 0 ? 'slug' : 'token');
        this.projs.splice(i, 1);
      } else if (res === 'dead') {
        this.ev.push(['hit', pr.id, r2(pr.x), r2(pr.y), r2(pr.z), 0, pr.kind]);
        this.projs.splice(i, 1);
      }
    }
  }

  damage(t: P, amount: number, fromId: number, how: string) {
    if (!t.alive || this.phase !== 'playing') return;
    const from = this.players.find((p) => p.id === fromId);
    t.hp -= amount; t.lastHurt = this.time;
    if (from) { t.lastHitBy = fromId; t.lastHitT = this.time; from.dmgDone += Math.min(amount, 400); from.ult = Math.min(100, from.ult + amount * 0.085); }
    this.ev.push(['dmg', t.id, Math.round(amount), fromId, r2(t.body.x), r2(t.body.y + 1.2), r2(t.body.z)]);
    if (t.hp <= 0) {
      t.hp = 0; t.alive = false; t.respawnT = RESPAWN_TIME; t.deaths++; t.recT = 0; t.castT = 0;
      if (from && from !== t) from.kills++;
      this.ev.push(['kill', fromId, t.id, how]);
      this.broadcastRoom();
    }
  }

  // ------------------------------------------------------------ abilities
  actSlip(p: P) {
    if (p.op !== 'riptide') return;
    if (p.recT > 0) { this.finishRecording(p); return; }
    if (p.abilCd > 0 || p.castT > 0) return;
    p.recT = STREAM.recMax; p.recPts = [p.body.x, p.body.y, p.body.z];
    this.ev.push(['cast', p.id, 'slip', 0]);
  }
  private updateRecording(p: P) {
    p.recT -= DT;
    const b = p.body, n = p.recPts.length;
    if (b.grounded && Math.hypot(b.x - p.recPts[n - 3], b.z - p.recPts[n - 1]) >= STREAM.sample) p.recPts.push(b.x, b.y, b.z);
    if (p.recT <= 0) this.finishRecording(p);
  }
  private finishRecording(p: P) {
    p.recT = 0;
    const pts = p.recPts; let len = 0;
    for (let i = 3; i < pts.length; i += 3) len += Math.hypot(pts[i] - pts[i - 3], pts[i + 2] - pts[i - 1]);
    if (len < STREAM.minLen) { p.abilCd = 1.5; this.ev.push(['cast', p.id, 'slip', -1]); return; }
    const s: StreamEnt = { id: this.nextEnt++, team: p.team, pts: pts.map(r2), t0: this.time + 0.3, t1: this.time + 0.3 + STREAM.life };
    this.world.streams.push(s); this.entsDirty = true;
    p.abilCd = OPS.riptide.abilityCd;
    this.ev.push(['cast', p.id, 'slip', 1]);
  }

  actBumper(p: P, x: number, y: number, z: number, dir: number): boolean {
    if (p.op !== 'clank' || p.abilCd > 0 || p.castT > 0 || ![x, y, z, dir].every(Number.isFinite)) return false;
    const b = p.body;
    if (Math.hypot(x - b.x, z - b.z) > BUMPER.range + 1.5) return false;
    const g = groundAt(x, z, y + 0.7);
    if (g < -10 || Math.abs(g - y) > 0.9 || groundAt(x, z, g + 2.2) !== g) return false;
    this.world.bumpers = this.world.bumpers.filter((q) => q.owner !== p.id);
    const bm: BumperEnt = { id: this.nextEnt++, team: p.team, owner: p.id, x: r2(x), y: r2(g), z: r2(z), dx: -Math.sin(dir), dz: -Math.cos(dir), t1: this.time + BUMPER.life };
    this.world.bumpers.push(bm); this.entsDirty = true;
    p.abilCd = OPS.clank.abilityCd;
    this.ev.push(['cast', p.id, 'bumper', 1, bm.x, bm.y, bm.z]);
    return true;
  }

  actUlt(p: P) {
    if (p.ult < 100 || p.castT > 0) return;
    if (p.recT > 0) this.finishRecording(p);
    p.ult = 0; p.castKind = p.op; p.castT = p.op === 'riptide' ? WAVE.cast : PINBALL.cast;
    this.ev.push(['cast', p.id, 'ult', 0]);
  }
  private releaseUlt(p: P) {
    p.castT = 0;
    const b = p.body, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    if (p.castKind === 'riptide') {
      const w: WaveEnt = { id: this.nextEnt++, team: p.team, owner: p.id, x: r2(b.x - fx * 1.2), y: r2(b.y), z: r2(b.z - fz * 1.2), dx: fx, dz: fz, t0: this.time, t1: this.time + WAVE.life };
      this.world.waves.push(w); this.entsDirty = true;
      for (const q of this.players) q.waveHits.delete(w.id);
    } else {
      const hits = new Map<number, number>();
      for (let i = -1; i <= 1; i++) {
        const a = p.yaw - i * PINBALL.spread, dx = -Math.sin(a), dz = -Math.cos(a);
        this.balls.push({
          id: this.nextEnt++, owner: p.id, team: p.team, t1: this.time + PINBALL.life, hits, rehit: new Map(),
          b: { x: b.x + dx * 1.3, y: b.y + 0.4, z: b.z + dz * 1.3, vx: dx * PINBALL.speed, vy: 3, vz: dz * PINBALL.speed, grounded: false },
        });
      }
    }
    this.ev.push(['cast', p.id, 'ult', 1]);
  }

  private stepWaves() {
    for (const w of this.world.waves) {
      const f = waveFront(w, this.time);
      const g = groundAt(f.x, f.z, w.y + 1.3);
      if (g > -10) w.y += (g - w.y) * Math.min(1, 12 * DT);
      // a tall wall dead ahead breaks the wave
      if (raycast(f.x, w.y + 1.6, f.z, w.dx, 0, w.dz, 1.2, { shot: true }) && this.time - w.t0 > 0.15) {
        w.t1 = this.time; this.ev.push(['wavecrash', w.id, r2(f.x), r2(w.y), r2(f.z)]);
        continue;
      }
      for (const p of this.players) {
        if (!p.alive || p.team === w.team || p.team === SPEC || p.waveHits.has(w.id) || p.body.wave !== -w.id) continue;
        p.waveHits.add(w.id);
        p.body.vy = WAVE.pop; p.body.grounded = false;
        this.damage(p, WAVE.dmg, w.owner, 'wave');
      }
    }
  }

  private stepBalls() {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const bl = this.balls[i], b = bl.b;
      if (this.time > bl.t1) { this.ev.push(['pbend', bl.id, r2(b.x), r2(b.y), r2(b.z)]); this.balls.splice(i, 1); continue; }
      b.vy -= 24 * DT;
      const sp = Math.hypot(b.vx, b.vz) || 1, want = Math.max(PINBALL.speed, sp - 6 * DT);
      b.vx *= want / sp; b.vz *= want / sp;
      const pvx = b.vx, pvz = b.vz;
      const hit = moveBody(b, PINBALL.r, PINBALL.r * 2, DT, bl.team, 0.35);
      if (hit.hit) {
        const d = pvx * hit.hitX + pvz * hit.hitZ;
        b.vx = pvx - 2 * d * hit.hitX; b.vz = pvz - 2 * d * hit.hitZ;
        this.ev.push(['pbwall', bl.id, r2(b.x - hit.hitX * PINBALL.r), r2(b.y + PINBALL.r), r2(b.z - hit.hitZ * PINBALL.r)]);
      }
      for (const bm of this.world.bumpers) {
        if (Math.hypot(b.x - bm.x, b.z - bm.z) < BUMPER.r + PINBALL.r && Math.abs(b.y - bm.y) < 1.2 && (bl.rehit.get(-bm.id) ?? 0) < this.time) {
          bl.rehit.set(-bm.id, this.time + 0.5);
          b.vx = bm.dx * 20; b.vz = bm.dz * 20; b.vy = 5; b.grounded = false;
          this.ev.push(['bump', bm.id, 0, 16]);
        }
      }
      for (const p of this.players) {
        if (!p.alive || p.team === bl.team || p.team === SPEC || p.prot > 0) continue;
        const dx = p.body.x - b.x, dz = p.body.z - b.z, dy = p.body.y + 0.9 - (b.y + PINBALL.r);
        if (dx * dx + dz * dz > (PINBALL.r + PLAYER_R + 0.15) ** 2 || Math.abs(dy) > 1.5) continue;
        if ((bl.rehit.get(p.id) ?? 0) > this.time) continue;
        bl.rehit.set(p.id, this.time + PINBALL.rehit);
        const l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
        const d = b.vx * nx + b.vz * nz;
        if (d > 0) { b.vx -= 2 * d * nx; b.vz -= 2 * d * nz; }
        p.body.vx = nx * PINBALL.knock; p.body.vz = nz * PINBALL.knock; p.body.vy = 5.5; p.body.grounded = false;
        const n = bl.hits.get(p.id) ?? 0;
        const capped = n >= PINBALL.hitCapPerTarget; // cap repeated hits: later contacts only nudge
        if (!capped) { bl.hits.set(p.id, n + 1); this.damage(p, PINBALL.dmg, bl.owner, 'pinball'); }
        this.ev.push(['pbhit', bl.id, r2(b.x + nx * PINBALL.r), r2(b.y + PINBALL.r), r2(b.z + nz * PINBALL.r), p.id, capped ? 0 : 1]);
      }
    }
  }

  // ------------------------------------------------------------ objective
  private stepCapture() {
    this.timeLeft = Math.max(0, this.timeLeft - DT);
    if (this.unlock > 0) { this.unlock -= DT; if (this.unlock <= 0) this.ev.push(['unlock']); return; }
    let n0 = 0, n1 = 0;
    for (const p of this.players) {
      if (!p.alive || p.team === SPEC || !inCapture(p.body.x, p.body.y, p.body.z)) continue;
      if (p.team === 0) n0++; else n1++;
      p.capTime += DT;
    }
    this.n0 = n0; this.n1 = n1;
    const n = [n0, n1];
    const lead = n0 > n1 ? 0 : n1 > n0 ? 1 : -1;
    const equal = n0 === n1 && n0 > 0; // equal presence pauses everything
    if (!equal) {
      if (lead >= 0 && lead !== this.owner) {
        if (this.capTeam !== lead && this.capProg > 0) { this.capProg -= DT / 1.2; if (this.capProg <= 0) { this.capProg = 0; this.capTeam = lead; } }
        else {
          this.capTeam = lead;
          this.capProg += (DT / CAPTURE_TIME) * (1 + 0.35 * (Math.abs(n0 - n1) - 1));
          if (this.capProg >= 1) {
            this.owner = lead; this.capProg = 0; this.capTeam = -1; this.scoreAcc = 0;
            if (this.overtime) { this.overtime = false; }
            this.ev.push(['cap', lead]);
          }
        }
      } else if (this.capProg > 0) {
        this.capProg -= DT / (lead === this.owner && lead >= 0 ? 1.5 : 4);
        if (this.capProg <= 0) { this.capProg = 0; this.capTeam = -1; }
      }
    }
    if (this.owner >= 0) {
      const o = this.owner, enemyOn = n[1 - o] > 0 || (this.capTeam === 1 - o && this.capProg > 0.02);
      this.scoreAcc += DT;
      if (this.scoreAcc >= SCORE_PERIOD) {
        this.scoreAcc -= SCORE_PERIOD;
        if (this.scores[o] < SCORE_TO_WIN - 1) this.scores[o]++;
        else if (!enemyOn && !this.overtime) this.scores[o] = SCORE_TO_WIN;
        else if (!this.overtime) { this.overtime = true; this.fuse = OVERTIME_FUSE; this.ev.push(['overtime']); }
      }
      if (this.overtime) {
        if (enemyOn) this.fuse = OVERTIME_FUSE; else this.fuse -= DT;
        if (this.fuse <= 0) { if (this.scores[o] >= SCORE_TO_WIN - 1) this.scores[o] = SCORE_TO_WIN; this.overtime = false; if (this.timeLeft <= 0) return this.end(this.leader()); }
      }
      if (this.scores[o] >= SCORE_TO_WIN) return this.end(o);
    }
    if (this.timeLeft <= 0 && !this.overtime) {
      // time: an active contest earns overtime, otherwise the leader takes it
      const anyContest = this.capProg > 0.02 || (n0 > 0 && n1 > 0);
      if (anyContest) { this.overtime = true; this.fuse = OVERTIME_FUSE; this.ev.push(['overtime']); }
      else this.end(this.leader());
    }
  }
  private leader() { return this.scores[0] > this.scores[1] ? 0 : this.scores[1] > this.scores[0] ? 1 : this.owner; }
  private end(winner: number) {
    this.winner = winner; this.phase = 'ended'; this.overtime = false;
    this.ev.push(['end', winner]);
    this.snapshot();
    this.broadcastRoom();
    if (!this.quiet) console.log(`[${this.code}] match over: winner ${winner}, ${this.scores.join('-')}, nav failures ${this.navFails.length}`);
    this.stopLoop();
  }

  // ------------------------------------------------------------ net
  send(p: P, m: ServerMsg) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); }
  state(): RoomState {
    const host = this.humans().find((q) => q.connected);
    const players: LobbyPlayer[] = this.players.map((p) => ({
      id: p.id, name: p.name, team: p.team, op: p.op, bot: p.bot, conn: p.connected, host: p === host,
      k: p.kills, d: p.deaths, dmg: Math.round(p.dmgDone), cap: Math.round(p.capTime),
    }));
    return { code: this.code, phase: this.phase, players, difficulty: this.difficulty, winner: this.winner, scores: this.scores, round: this.round };
  }
  broadcastRoom() { const m: ServerMsg = { t: 'room', r: this.state() }; for (const p of this.players) this.send(p, m); }
  sendEnts() { const m: ServerMsg = { t: 'ents', s: this.world.streams, b: this.world.bumpers, w: this.world.waves }; for (const p of this.players) this.send(p, m); }
  private snapshot() {
    const ps: number[][] = [];
    for (const p of this.players) {
      if (p.team === SPEC) continue;
      const b = p.body;
      const fl = (p.alive ? F.ALIVE : 0) | (b.grounded ? F.GROUND : 0) | (b.ride ? F.RIDE : 0) | (p.recT > 0 ? F.REC : 0) | (p.castT > 0 ? F.CAST : 0) | (b.wave > 0 ? F.SURF : 0) | (p.prot > 0 ? F.PROT : 0);
      ps.push([p.id, r2(b.x), r2(b.y), r2(b.z), r3(p.yaw), r3(p.pitch), Math.ceil(p.hp), fl, r2(b.vx), r2(b.vz), Math.floor(p.ult)]);
    }
    const pb = this.balls.map((b) => [b.id, r2(b.b.x), r2(b.b.y), r2(b.b.z)]);
    const m = [this.scores[0], this.scores[1], this.owner, this.capTeam, r3(this.capProg), this.n0, this.n1, this.overtime ? 1 : 0, r2(this.fuse), Math.ceil(this.timeLeft), r2(Math.max(0, this.unlock)), r2(this.phaseT)];
    const base = { t: 's' as const, k: this.tick, st: r3(this.time), p: ps, pb, m, ev: this.ev };
    for (const p of this.players) {
      if (!p.ws) continue;
      const b = p.body;
      const s: Snap = p.team === SPEC ? { ...base, ack: 0, me: null, mine: null } : {
        ...base, ack: p.ack,
        me: [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.grounded ? 1 : 0, b.bumpCd],
        mine: [r2(p.fireCd), r2(p.abilCd), Math.floor(p.ult), r2(p.recT), r2(p.castT), r2(p.respawnT)],
      };
      this.send(p, s);
    }
    this.ev = [];
  }
  private sendDbg() {
    const watchers = this.players.filter((p) => p.dbg && p.ws);
    if (!watchers.length) return;
    const bots = this.players.filter((p) => p.ai && p.alive).map((p) => ({ id: p.id, path: p.ai!.debugPath(), mode: p.ai!.mode }));
    const fails = this.navFails.slice(-20).map((f) => ({ x: f.x, y: f.y, z: f.z, who: f.who, to: f.to, age: r2(this.time - f.t) }));
    for (const p of watchers) this.send(p, { t: 'dbg', bots, fails });
  }
}

function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }
function r2(v: number) { return Math.round(v * 100) / 100; }
function r3(v: number) { return Math.round(v * 1000) / 1000; }
void CAPTURE;
