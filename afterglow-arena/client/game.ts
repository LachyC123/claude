// The in-match client: prediction + reconciliation, interpolation, camera, input, events, HUD wiring.
import * as THREE from 'three';
import { BOARD, CAPTURE, groundAt, los, raycast } from '../shared/arena';
import { BUMPER, OPS, PINBALL, TEAM_CSS, TEAM_COLORS, TEAM_NAMES, type OpId } from '../shared/ops';
import { F, SPEC, type DbgMsg, type EntsMsg, type Ev, type RoomState, type Snap } from '../shared/protocol';
import { BTN, DT, aimDir, cameraPivot, copyBody, makeShot, newBody, stepPlayer, type Body, type Cmd, type SimWorld } from '../shared/sim';
import { GameAudio } from './audio';
import { OperatorModel } from './characters';
import { Fx } from './fx';
import { collisionDebug } from './graybox';
import type { Net } from './net';
import { InkPost } from './post';
import { settings } from './settings';
import { PAL } from './style';
import type { Ui } from './ui';

interface SnapP { t: number; x: number; y: number; z: number; yaw: number; pitch: number; fl: number; vx: number; vz: number; hp: number }
interface CP {
  id: number; op: OpId; team: number; name: string; model: OperatorModel; buf: SnapP[];
  x: number; y: number; z: number; yaw: number; pitch: number; fl: number; vx: number; vz: number; vy: number; hp: number; ult: number;
  seen: boolean; ghost: number; lastY: number; foamT: number;
}
export interface WorldLike { update(s: any, c: THREE.Camera): void; springboard(p: number): void; setQuality(q: number): void }

const V = new THREE.Vector3(), V2 = new THREE.Vector3();
const lerpAng = (a: number, b: number, t: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

export class Game {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(72, 1, 0.1, 700);
  post: InkPost; fx: Fx;
  players = new Map<number, CP>();
  myId = 0; room: RoomState | null = null;
  // local prediction
  body: Body = newBody(); yaw = 0; pitch = 0; seq = 0; pending: Cmd[] = []; outbox: Cmd[] = []; acc = 0;
  smooth = new THREE.Vector3(); mine = [0, 0, 0, 0, 0, 0]; myFl = 0; myHp = 0; localFireCd = 0; ghostSeq = 0;
  simWorld: SimWorld = { time: 0, streams: [], bumpers: [], waves: [] };
  stOffset: number | null = null; match = [0, 0, -1, -1, 0, 0, 0, 0, 0, 360, 8, 0];
  keys = new Set<string>(); fireHeld = false; locked = false; testMode = new URLSearchParams(location.search).has('test');
  camDist = 4.6; trauma = 0; recoil = 0;
  // clank preview
  previewing = false; previewRot = 0; previewOk = false; previewPos = new THREE.Vector3(); previewCancel = false;
  // spectator
  specFree = true; specTarget = 0; specPos = new THREE.Vector3(0, 9, 24); dbgOn = false; dbgGroup = new THREE.Group(); colGroup: THREE.Group | null = null;
  menuT = 0; lastCount = -1; frame = 0; ballOwner = new Map<number, number>();
  world: WorldLike | null = null;
  inMatch = false;

  constructor(private canvas: HTMLCanvasElement, public renderer: THREE.WebGLRenderer, private net: Net, private ui: Ui, public audio: GameAudio) {
    this.post = new InkPost(renderer);
    this.fx = new Fx(this.scene, settings.quality);
    this.scene.add(this.dbgGroup);
    this.camera.rotation.order = 'YXZ';
    this.bindInput();
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio, settings.quality === 0 ? 1 : 1.5);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.post.setSize(Math.floor(w * pr), Math.floor(h * pr)); this.post.enabled = settings.quality > 0;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  applySettings() { this.audio.setVolume(settings.volume); this.world?.setQuality(settings.quality); this.resize(); }

  get me() { return this.room?.players.find((p) => p.id === this.myId); }
  get myTeam() { return this.me?.team ?? SPEC; }
  get playing() { return this.room?.phase === 'playing'; }
  get alive() { return (this.myFl & F.ALIVE) !== 0; }
  get active() { return this.inMatch && (this.locked || this.testMode) && !this.ui.isOpen('pause'); }
  serverNow() { return performance.now() / 1000 + (this.stOffset ?? 0); }

  // ------------------------------------------------------------------ input
  private bindInput() {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (!this.active) return;
      if (this.myTeam === SPEC) {
        if (e.code === 'KeyF') this.specFree = !this.specFree;
        if (e.code === 'KeyN') { this.dbgOn = !this.dbgOn; this.net.send({ t: 'dbg', on: this.dbgOn }); if (!this.dbgOn) { this.dbgGroup.clear(); this.ui.dbg(null); } }
        if (e.code === 'KeyG') { if (this.colGroup) { this.scene.remove(this.colGroup); this.colGroup = null; } else { this.colGroup = collisionDebug(true); this.colGroup.position.y = 0.02; this.scene.add(this.colGroup); } }
        return;
      }
      if (!this.alive || !this.playing) return;
      const op = this.me?.op;
      if (e.code === 'KeyE') {
        if (op === 'riptide') { if (this.mine[1] <= 0 || this.mine[3] > 0) { this.net.send({ t: 'act', a: 'slip' }); this.audio.play(this.mine[3] > 0 ? 'slip_release' : 'slip_start'); } }
        else if (this.mine[1] <= 0) { this.previewing = true; this.previewCancel = false; this.previewRot = 0; }
      }
      if (e.code === 'KeyQ' && this.mine[2] >= 100) this.net.send({ t: 'act', a: 'ult' });
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyE' && this.previewing) {
        this.previewing = false; this.fx.hidePreview();
        if (!this.previewCancel && this.previewOk) { this.net.send({ t: 'act', a: 'bumper', x: this.previewPos.x, y: this.previewPos.y, z: this.previewPos.z, dir: this.yaw + this.previewRot }); this.players.get(this.myId)?.model.trigger('place'); }
      }
    });
    addEventListener('blur', () => { this.keys.clear(); this.fireHeld = false; });
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.inMatch) return;
      if (!this.locked) { this.requestLock(); return; }
      if (e.button === 0) { if (this.myTeam === SPEC) this.cycleSpec(1); else this.fireHeld = true; }
      if (e.button === 2) { if (this.previewing) { this.previewCancel = true; this.fx.hidePreview(); } }
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.previewing) this.previewRot += Math.sign(e.deltaY) * (Math.PI / 8); }, { passive: true });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const s = 0.0022 * settings.sens;
      this.yaw -= e.movementX * s; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * s));
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.fireHeld = false; this.keys.clear(); }
      this.onLockChange?.(this.locked);
    });
  }
  onLockChange: ((locked: boolean) => void) | null = null;
  requestLock() { this.audio.resume(); try { (this.canvas.requestPointerLock() as any)?.catch?.(() => {}); } catch { /* headless */ } }
  private cycleSpec(d: number) {
    const ids = [...this.players.values()].filter((p) => p.fl & F.ALIVE).map((p) => p.id);
    if (!ids.length) return;
    this.specFree = false; this.specTarget = ids[(ids.indexOf(this.specTarget) + d + ids.length) % ids.length];
  }

  // ------------------------------------------------------------------ room / entities
  onRoom(r: RoomState) {
    const prev = this.room?.phase; this.room = r;
    const live = new Set<number>();
    for (const lp of r.players) {
      if (lp.team === SPEC) continue;
      live.add(lp.id);
      let cp = this.players.get(lp.id);
      if (cp && (cp.op !== lp.op || cp.team !== lp.team)) { this.dropPlayer(cp); cp = undefined; }
      if (!cp) {
        const enemy = this.myTeam !== SPEC && lp.team !== this.myTeam, self = lp.id === this.myId;
        const model = new OperatorModel(lp.op, TEAM_COLORS[lp.team], self ? PAL.navy : TEAM_COLORS[lp.team]);
        model.setOutline(self ? PAL.navy : TEAM_COLORS[lp.team], self ? 0.03 : enemy ? 0.055 : 0.04);
        model.root.visible = false; this.scene.add(model.root);
        cp = { id: lp.id, op: lp.op, team: lp.team, name: lp.name, model, buf: [], x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fl: 0, vx: 0, vz: 0, vy: 0, hp: OPS[lp.op].hp, ult: 0, seen: false, ghost: 1, lastY: 0, foamT: 0 };
        this.players.set(lp.id, cp);
      }
      cp.name = lp.name;
    }
    for (const cp of [...this.players.values()]) if (!live.has(cp.id)) this.dropPlayer(cp);
    this.ui.clearPlates(live);
    if (r.phase === 'countdown' && prev !== 'countdown') { this.fx.clear(); this.pending.length = 0; this.lastCount = -1; this.smooth.set(0, 0, 0); }
    const me = this.me;
    if (me && me.team !== SPEC) this.ui.setOperator(me.op, me.team);
    else this.ui.setSpectator('SPECTATING · click: next player · <b>F</b> free camera · <b>N</b> bot paths &amp; nav failures · <b>G</b> collision view · WASD/Space/Ctrl fly · Esc menu');
  }
  private dropPlayer(cp: CP) { this.scene.remove(cp.model.root); cp.model.dispose(); this.audio.removeMover(cp.id); this.players.delete(cp.id); }

  onEnts(m: EntsMsg) { this.simWorld.streams = m.s; this.simWorld.bumpers = m.b; this.simWorld.waves = m.w; this.fx.setEnts(m.s, m.b, m.w); }

  onDbg(m: DbgMsg) {
    this.dbgGroup.clear();
    const pts: THREE.Vector3[] = [];
    for (const b of m.bots) { const cp = this.players.get(b.id); if (!cp) continue; let px = cp.x, py = cp.y, pz = cp.z; for (let i = 0; i < b.path.length; i += 3) { pts.push(new THREE.Vector3(px, py + 0.4, pz), new THREE.Vector3(b.path[i], b.path[i + 1] + 0.4, b.path[i + 2])); px = b.path[i]; py = b.path[i + 1]; pz = b.path[i + 2]; } }
    this.dbgGroup.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7dffb0, depthTest: false })));
    for (const f of m.fails) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3355, depthTest: false })); s.position.set(f.x, f.y + 1, f.z); this.dbgGroup.add(s); }
    this.ui.dbg(`BOTS\n${m.bots.map((b) => `${(this.players.get(b.id)?.name ?? '?').padEnd(14)} ${b.mode}`).join('\n')}\n\nNAV FAILURES: ${m.fails.length}\n${m.fails.slice(-6).map((f) => `${f.who} -> ${f.to} (${f.age.toFixed(0)}s ago)`).join('\n')}`);
  }

  // ------------------------------------------------------------------ snapshots
  onSnap(s: Snap) {
    const now = performance.now() / 1000, est = s.st - now;
    this.stOffset = this.stOffset === null || Math.abs(est - this.stOffset) > 0.5 ? est : this.stOffset + (est - this.stOffset) * 0.08;
    this.match = s.m;
    for (const a of s.p) {
      const cp = this.players.get(a[0]); if (!cp) continue;
      cp.buf.push({ t: s.st, x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5], hp: a[6], fl: a[7], vx: a[8], vz: a[9] });
      if (cp.buf.length > 30) cp.buf.shift();
      cp.hp = a[6]; cp.ult = a[10];
      if (a[0] === this.myId) { this.myFl = a[7]; this.myHp = a[6]; }
    }
    for (const b of s.pb) if (!this.ballOwner.has(b[0])) this.ballOwner.set(b[0], -1);
    this.fx.setBalls(s.pb, (id) => this.ballOwner.get(id) ?? 0);
    if (s.mine) this.mine = s.mine;
    if (s.me) {
      // reconcile: rewind to the server state, replay inputs it has not seen yet, smooth what is left
      const px = this.body.x, py = this.body.y, pz = this.body.z, b = this.body;
      b.x = s.me[0]; b.y = s.me[1]; b.z = s.me[2]; b.vx = s.me[3]; b.vy = s.me[4]; b.vz = s.me[5]; b.grounded = !!s.me[6]; b.bumpCd = s.me[7];
      while (this.pending.length && this.pending[0].seq <= s.ack) this.pending.shift();
      if (this.alive) { const p = this.params(); for (const c of this.pending) stepPlayer(b, c, p, this.simWorld, DT); }
      V.set(px - b.x, py - b.y, pz - b.z);
      if (V.length() < 4) this.smooth.add(V); else this.smooth.set(0, 0, 0);
      if (this.smooth.length() > 4) this.smooth.set(0, 0, 0);
    }
    for (const e of s.ev) this.onEvent(e);
  }
  private params() {
    const op = OPS[this.me?.op ?? 'riptide'];
    return { speed: op.speed, team: this.myTeam, frozen: !this.playing, speedMul: this.mine[3] > 0 ? 1.35 : this.mine[4] > 0 ? 0.45 : 1 };
  }

  private onEvent(e: Ev) {
    const k = e[0] as string, n = e as number[];
    const P = (id: number) => this.players.get(id);
    switch (k) {
      case 'fire': {
        const cp = P(n[1]), kind = n[3];
        if (n[1] === this.myId && this.fx.confirmGhost(this.myId, n[2])) break; // our instant local twin already exists
        this.fx.spawnProj({ id: n[2], owner: n[1], team: cp?.team ?? 0, kind, x: n[4], y: n[5], z: n[6], vx: n[7], vy: n[8], vz: n[9], g: OPS[kind ? 'clank' : 'riptide'].projGravity, r: 0.3, life: OPS[kind ? 'clank' : 'riptide'].projLife, bounces: kind ? 1 : 0, dmg: 0 }, false);
        cp?.model.trigger('fire');
        this.audio.play(kind ? 'token_fire' : 'slug_fire', { x: n[4], y: n[5], z: n[6] });
        break;
      }
      case 'hit': this.fx.killProj(n[1], n[2], n[3], n[4], n[5] > 0, n[6]); this.audio.play(n[6] ? (n[5] ? 'token_hit' : 'token_ric') : 'slug_hit', { x: n[2], y: n[3], z: n[4] }, { gain: n[5] ? 1 : 0.5 }); break;
      case 'dmg': {
        const t = P(n[1]); t?.model.trigger('hit');
        if (n[3] === this.myId && n[1] !== this.myId) { this.ui.hitmarker(false); this.audio.play('hitmarker'); }
        if (n[1] === this.myId) {
          const from = P(n[3]);
          let ang: number | null = null;
          if (from) ang = Math.atan2(from.x - this.body.x, -(from.z - this.body.z)) + this.yaw;
          this.ui.hurt(ang, n[2]); this.audio.play('hurt'); this.trauma = Math.min(1, this.trauma + n[2] / 90);
        }
        break;
      }
      case 'kill': {
        const kl = P(n[1]), v = P(n[2]); if (!v) break;
        const nm = (c: CP | undefined) => (c ? `<span style="color:${TEAM_CSS[c.team]}">${c.name}</span>` : 'The lido');
        this.ui.feed(`${nm(kl)} <span style="opacity:.7">${e[3]}</span> ${nm(v)}`);
        this.fx.burst('star', v.x, v.y + 1, v.z, 12, 5, 0.6, 0.4, new THREE.Color(TEAM_COLORS[v.team]), { drag: 2 });
        this.audio.play('death', { x: v.x, y: v.y, z: v.z });
        if (n[1] === this.myId && n[2] !== this.myId) { this.ui.hitmarker(true); this.audio.play('kill'); this.ui.banner('', `Eliminated ${v.name}`, 1400); }
        if (n[2] === this.myId) { this.previewing = false; this.fx.hidePreview(); }
        break;
      }
      case 'spawn': {
        if (n[1] === this.myId) { this.yaw = n[5]; this.pitch = 0; this.pending.length = 0; this.smooth.set(0, 0, 0); this.body = newBody(n[2], n[3], n[4]); this.audio.play('respawn'); }
        const cp = P(n[1]); if (cp) { cp.buf.length = 0; cp.ghost = 0; }
        break;
      }
      case 'bump': {
        const ent = this.fx.bumperHit(n[1], n[3]);
        if (ent) this.audio.play('bumper_boing', { x: ent.x, y: ent.y, z: ent.z });
        P(n[2])?.model.trigger('bump');
        if (n[2] === this.myId) this.trauma = Math.min(1, this.trauma + 0.35);
        break;
      }
      case 'land': { const cp = P(n[1]); if (cp) { cp.model.trigger('land', Math.min(1.5, n[2] / 12)); this.fx.dust(cp.x, cp.y, cp.z, 6); this.audio.play('land', { x: cp.x, y: cp.y, z: cp.z }, { gain: Math.min(1, n[2] / 14) }); if (n[1] === this.myId) this.trauma = Math.min(1, this.trauma + n[2] / 60); } break; }
      case 'jump': {
        const cp = P(n[1]); if (!cp) break; cp.model.trigger('jump');
        if (n[1] !== this.myId) this.audio.play('jump', { x: cp.x, y: cp.y, z: cp.z });
        // the springboard creaks for anyone who jumps off it
        if (cp.y > BOARD.y - 0.3 && cp.z > BOARD.z0 && cp.z < BOARD.z1 + 0.5 && Math.abs(cp.x) < 1) { this.world?.springboard(1); this.audio.play('springboard', { x: cp.x, y: cp.y, z: cp.z }); }
        break;
      }
      case 'cast': {
        const cp = P(n[1]); if (!cp) break; const what = e[2], ph = n[3], pos = { x: cp.x, y: cp.y, z: cp.z };
        if (what === 'slip') {
          if (ph === 0) { cp.model.trigger('place'); if (n[1] !== this.myId) this.audio.play('slip_start', pos); }
          else if (ph === 1) { cp.model.trigger('release'); this.fx.splash(cp.x, cp.y + 0.2, cp.z, 1.6); if (n[1] !== this.myId) this.audio.play('slip_release', pos); }
        } else if (what === 'bumper') { if (n[1] !== this.myId) cp.model.trigger('place'); this.audio.play('bumper_place', { x: n[4], y: n[5], z: n[6] }); }
        else if (what === 'ult') {
          if (ph === 0) {
            cp.model.trigger('cast'); this.audio.play(cp.op === 'riptide' ? 'wave_cast' : 'pinball_launch', pos);
            const mineTeam = cp.team === this.myTeam;
            this.ui.feed(`<span style="color:${TEAM_CSS[cp.team]}">${cp.name}</span> — ${OPS[cp.op].ultName.toUpperCase()}!`);
            if (!mineTeam && this.myTeam !== SPEC) this.ui.banner('', `Enemy ${OPS[cp.op].ultName}!`, 1200, TEAM_CSS[cp.team]);
          } else {
            cp.model.trigger('release');
            if (cp.op === 'riptide') { this.audio.play('wave_release', pos); this.fx.splash(cp.x, cp.y + 0.5, cp.z, 2.5); }
            else { this.fx.coins(cp.x, cp.y + 1.2, cp.z, 14); for (const b of this.ballOwner.keys()) if (this.ballOwner.get(b) === -1) this.ballOwner.set(b, cp.team); }
            if (Math.hypot(cp.x - this.body.x, cp.z - this.body.z) < 14) this.trauma = Math.min(1, this.trauma + 0.4);
          }
        }
        break;
      }
      case 'wavecrash': this.fx.waveCrash(n[1]); this.fx.splash(n[2], n[3] + 1, n[4], 3.5); this.audio.play('wave_crash', { x: n[2], y: n[3], z: n[4] }); break;
      case 'pbwall': this.fx.sparks(n[2], n[3], n[4], new THREE.Color(0xfff2b0), 6); this.audio.play('pinball_chime', { x: n[2], y: n[3], z: n[4] }, { gain: 0.6 }); break;
      case 'pbhit': {
        this.fx.starburst(n[2], n[3], n[4], new THREE.Color(0xffe27a), 1.2); this.fx.ballFlash();
        this.audio.play('pinball_hit', { x: n[2], y: n[3], z: n[4] }); this.audio.play('pinball_chime', { x: n[2], y: n[3], z: n[4] });
        if (n[5] === this.myId) this.trauma = Math.min(1, this.trauma + 0.6);
        break;
      }
      case 'pbend': this.fx.starburst(n[2], n[3] + PINBALL.r, n[4], new THREE.Color(0xffffff), 0.7); this.audio.play('pinball_end', { x: n[2], y: n[3], z: n[4] }); this.ballOwner.delete(n[1]); break;
      case 'unlock': this.ui.banner('POINT UNLOCKED', 'Stand in the ring to capture', 2200); this.audio.play('unlock'); break;
      case 'cap': {
        const ours = n[1] === this.myTeam;
        this.ui.banner(`${TEAM_NAMES[n[1]]} CAPTURED THE POINT`, this.myTeam === SPEC ? '' : ours ? 'Hold it!' : 'Take it back!', 2400, TEAM_CSS[n[1]]);
        this.audio.play(ours || this.myTeam === SPEC ? 'cap_ours' : 'cap_theirs');
        break;
      }
      case 'overtime': this.ui.banner('OVERTIME', 'Stay on the point to keep the match alive', 2600, '#d8a93b'); this.audio.play('overtime'); break;
      case 'end': this.audio.play(this.myTeam === SPEC || n[1] === this.myTeam ? 'win' : 'lose'); break;
    }
  }

  // ------------------------------------------------------------------ frame
  frameStep(dt: number) {
    this.frame++;
    const now = this.serverNow();
    this.simWorld.time = now + this.net.rtt / 1000;
    const spec = this.myTeam === SPEC;
    if (this.inMatch && !spec) this.tickLocal(dt);
    this.updatePlayers(dt, now);
    if (!this.inMatch) this.menuCamera(dt); else if (spec) this.specCamera(dt); else this.playerCamera(dt);
    this.audio.setListener(this.camera.position, this.camera.getWorldDirection(V));
    const m = this.match;
    this.world?.update({ time: now, dt, scores: [m[0], m[1]], owner: m[2], capTeam: m[3], capProg: m[4], n0: m[5], n1: m[6], overtime: !!m[7], unlocked: m[10] <= 0, timeLeft: m[9] }, this.camera);
    this.fx.update(dt, now, this.camera, this.renderer.domElement.height);
    for (const w of this.simWorld.waves) { const p = this.fx.wavePos(w.id); if (p) this.audio.entityLoop(w.id, 'wave', p); }
    for (const [id, p] of this.fx.ballPositions()) this.audio.entityLoop(id, 'pinball', p);
    for (const s of this.simWorld.streams) if (now > s.t0 && now < s.t1) { const mid = (Math.floor(s.pts.length / 6)) * 3; this.audio.entityLoop(s.id, 'stream', { x: s.pts[mid], y: s.pts[mid + 1], z: s.pts[mid + 2] }); }
    if (this.inMatch) this.updateHud();
    this.post.render(this.scene, this.camera);
  }

  private tickLocal(dt: number) {
    this.acc = Math.min(0.25, this.acc + dt);
    const act = this.active, k = this.keys;
    while (this.acc >= DT) {
      this.acc -= DT;
      let b = 0;
      if (act && k.has('Space')) b |= BTN.JUMP;
      const wantFire = act && (this.fireHeld || k.has('KeyJ')) && !this.previewing;
      if (wantFire) b |= BTN.FIRE;
      const c: Cmd = { seq: ++this.seq, mx: act ? (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) : 0, mz: act ? (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) : 0, yaw: this.yaw, pitch: this.pitch, b };
      this.outbox.push(c);
      if (this.alive) {
        this.pending.push(c);
        stepPlayer(this.body, c, this.params(), this.simWorld, DT, (kind, id, pow) => {
          // immediate local feedback; the server's matching event only drives other players' views
          if (kind === 'jump') this.audio.play('jump', undefined, { gain: 0.5 });
          if (kind === 'bump') this.fx.bumperHit(id, pow);
        });
        if (this.pending.length > 120) this.pending.shift();
        // instant local shot: muzzle flash, sound and a twin projectile the server confirms a moment later
        if (this.localFireCd > 0) this.localFireCd -= DT;
        if (wantFire && this.localFireCd <= 0 && this.playing && this.mine[4] <= 0) {
          const op = OPS[this.me!.op]; this.localFireCd = op.fireInterval;
          const pr = makeShot(this.body, this.yaw, this.pitch, op, this.myTeam, this.myId, -(++this.ghostSeq));
          this.fx.spawnProj(pr, true);
          this.players.get(this.myId)?.model.trigger('fire'); this.audio.play(pr.kind ? 'token_fire' : 'slug_fire', undefined, { gain: 0.8 });
          this.recoil = 1;
        }
      }
    }
    if (this.outbox.length) { this.net.send({ t: 'in', c: this.outbox }); this.outbox = []; }
    this.smooth.multiplyScalar(Math.exp(-dt * 14));
  }

  private updatePlayers(dt: number, now: number) {
    const rt = now - 0.1;
    for (const cp of this.players.values()) {
      const self = cp.id === this.myId && this.myTeam !== SPEC;
      const prevX = cp.x, prevY = cp.y, prevZ = cp.z;
      if (self) {
        cp.x = this.body.x + this.smooth.x; cp.y = this.body.y + this.smooth.y; cp.z = this.body.z + this.smooth.z;
        cp.yaw = this.yaw; cp.pitch = this.pitch; cp.fl = (this.myFl & ~(F.GROUND | F.RIDE | F.SURF)) | (this.body.grounded ? F.GROUND : 0) | (this.body.ride ? F.RIDE : 0) | (this.body.wave > 0 ? F.SURF : 0);
        cp.vx = this.body.vx; cp.vz = this.body.vz;
      } else if (cp.buf.length) {
        const buf = cp.buf; let i = buf.length - 1;
        while (i > 0 && buf[i - 1].t > rt) i--;
        const a = buf[Math.max(0, i - 1)], b = buf[i];
        const t = b.t > a.t ? Math.max(0, Math.min(1.25, (rt - a.t) / (b.t - a.t))) : 1;
        cp.x = a.x + (b.x - a.x) * t; cp.y = a.y + (b.y - a.y) * t; cp.z = a.z + (b.z - a.z) * t;
        cp.yaw = lerpAng(a.yaw, b.yaw, Math.min(1, t)); cp.pitch = a.pitch + (b.pitch - a.pitch) * Math.min(1, t);
        cp.fl = b.fl; cp.vx = b.vx; cp.vz = b.vz;
      }
      cp.vy = dt > 0 ? (cp.y - prevY) / dt : 0;
      const alive = (cp.fl & F.ALIVE) !== 0, m = cp.model;
      m.root.visible = cp.buf.length > 0 || self;
      m.root.position.set(cp.x, cp.y, cp.z); m.root.rotation.y = cp.yaw;
      const speed = Math.hypot(cp.vx, cp.vz);
      const moveDir = speed > 0.3 ? Math.atan2(-cp.vx, -cp.vz) - cp.yaw : 0;
      m.update({ dt, time: now, speed, vy: cp.vy, grounded: (cp.fl & F.GROUND) !== 0, moveDir, pitch: cp.pitch, riding: (cp.fl & F.RIDE) !== 0, recording: (cp.fl & F.REC) !== 0, casting: (cp.fl & F.CAST) !== 0, surfing: (cp.fl & F.SURF) !== 0, alive });
      // fade: spawn protection shimmer, death, and the local model when the camera is pulled right in
      let ghost = alive ? ((cp.fl & F.PROT) ? 0.55 + 0.25 * Math.sin(now * 20) : 1) : 0.0;
      // fade the local operator progressively as walls push the camera in, so it never blocks the aim point
      if (self && this.camDist < 2.8) ghost = Math.min(ghost, Math.max(0.15, (this.camDist - 1.0) / 1.8));
      cp.ghost += (ghost - cp.ghost) * Math.min(1, dt * (alive ? 12 : 3)); m.setGhost(cp.ghost);
      if (!alive && cp.ghost < 0.03) m.root.visible = false;
      if (alive) {
        this.audio.mover(cp.id, cp.op, cp, speed, (cp.fl & F.GROUND) !== 0, (cp.fl & F.RIDE) !== 0, self);
        cp.foamT -= dt;
        if (cp.foamT <= 0) {
          cp.foamT = 0.03;
          if (cp.fl & F.REC) { this.fx.foamTrail(cp.x, cp.y, cp.z); this.fx.foamTrail(cp.x, cp.y, cp.z); }
          if (cp.fl & (F.RIDE | F.SURF)) this.fx.emit('drop', cp.x, cp.y + 0.1, cp.z, -cp.vx * 0.2 + (Math.random() - 0.5) * 2, 2, -cp.vz * 0.2 + (Math.random() - 0.5) * 2, 0.4, 0.16, 0.03, new THREE.Color(0xf4fffb), 9);
          if (cp.fl & F.CAST) this.fx.swirl(cp.x, cp.y, cp.z, now, new THREE.Color(cp.op === 'riptide' ? 0x37e0e6 : 0xffc94a));
          if (cp.op === 'riptide' && speed > 5 && cp.fl & F.GROUND && Math.random() < 0.3) this.fx.emit('drop', cp.x, cp.y + 0.05, cp.z, 0, 0.8, 0, 0.3, 0.1, 0.02, new THREE.Color(0x9fe8ea), 4);
        }
      } else this.audio.removeMover(cp.id);
      void prevX; void prevZ;
    }
  }

  private playerCamera(dt: number) {
    const cp = this.players.get(this.myId);
    const x = cp?.x ?? this.body.x, y = cp?.y ?? this.body.y, z = cp?.z ?? this.body.z;
    const d = aimDir(this.yaw, this.pitch), pv = cameraPivot(x, y, z, this.yaw);
    const hx = x, hy = y + 1.65, hz = z, team = this.myTeam;
    // keep the shoulder pivot itself out of walls (door frames, pillars)
    const sh = raycast(hx, hy, hz, pv.x - hx, 0, pv.z - hz, 1.35, { cam: true, team });
    if (sh) { const k = Math.max(0, sh.t - 0.35); pv.x = hx + (pv.x - hx) * k; pv.z = hz + (pv.z - hz) * k; }
    const want = 4.6; let best = want;
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    for (const [ox, oy] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.25], [0, -0.25]]) {
      const h = raycast(pv.x + rx * ox, pv.y + oy, pv.z + rz * ox, -d.x, -d.y, -d.z, want + 0.3, { cam: true, team });
      if (h) best = Math.min(best, h.t - 0.3);
    }
    best = Math.max(0.35, best);
    // pull in fast, ease back out: doors and railings never pop the view
    this.camDist += (best - this.camDist) * Math.min(1, dt * (best < this.camDist ? 24 : 4.5));
    this.trauma = Math.max(0, this.trauma - dt * 1.8); this.recoil = Math.max(0, this.recoil - dt * 9);
    const sh2 = this.trauma * this.trauma * settings.shake, t = performance.now() / 1000;
    this.camera.position.set(pv.x - d.x * this.camDist, pv.y - d.y * this.camDist, pv.z - d.z * this.camDist);
    this.camera.rotation.set(this.pitch + Math.sin(t * 47) * 0.02 * sh2 + this.recoil * 0.006 * settings.shake, this.yaw + Math.sin(t * 39 + 2) * 0.02 * sh2, Math.sin(t * 31) * 0.012 * sh2);

    if (this.previewing && !this.previewCancel) {
      const h = raycast(pv.x, pv.y, pv.z, d.x, d.y, d.z, 16, { team, shot: true });
      const dist = h ? h.t : 16; let px = pv.x + d.x * dist, pz = pv.z + d.z * dist, py = pv.y + d.y * dist;
      if (h && h.ny < 0.5) { px += h.nx * 1.1; pz += h.nz * 1.1; }
      const bx = this.body.x, bz = this.body.z, hd = Math.hypot(px - bx, pz - bz);
      if (hd > BUMPER.range) { px = bx + ((px - bx) / hd) * BUMPER.range; pz = bz + ((pz - bz) / hd) * BUMPER.range; py = Math.max(py, this.body.y); }
      const g = groundAt(px, pz, py + 0.7);
      this.previewOk = g > -10 && groundAt(px, pz, g + 2.2) === g && Math.abs(g - this.body.y) < 6;
      this.previewPos.set(px, g, pz);
      this.fx.showPreview(px, g, pz, this.yaw + this.previewRot, this.previewOk);
    }
  }

  private specCamera(dt: number) {
    const tgt = this.players.get(this.specTarget);
    if (!this.specFree && tgt && tgt.fl & F.ALIVE) {
      const d = aimDir(this.yaw, this.pitch), px = tgt.x, py = tgt.y + 1.7, pz = tgt.z;
      const h = raycast(px, py, pz, -d.x, -d.y, -d.z, 6.5, { cam: true });
      const dist = Math.max(0.5, (h ? h.t : 6.5) - 0.3);
      this.camera.position.set(px - d.x * dist, py - d.y * dist, pz - d.z * dist); this.specPos.copy(this.camera.position);
    } else {
      const k = this.keys, sp = (k.has('ShiftLeft') ? 26 : 11) * dt, d = aimDir(this.yaw, this.pitch);
      const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0), r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), u = (k.has('Space') ? 1 : 0) - (k.has('ControlLeft') || k.has('KeyC') ? 1 : 0);
      this.specPos.x += (d.x * f + Math.cos(this.yaw) * r) * sp; this.specPos.y += (d.y * f + u) * sp; this.specPos.z += (d.z * f - Math.sin(this.yaw) * r) * sp;
      this.camera.position.copy(this.specPos);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
  private menuCamera(dt: number) {
    // title vantage from the references: south deck, looking north across the pool to the diving tower and the sea
    this.menuT += dt; const a = Math.sin(this.menuT * 0.12) * 0.12;
    this.camera.position.set(-9.5 + Math.sin(this.menuT * 0.09) * 1.2, 2.4, 17.5);
    this.camera.lookAt(6 + a * 20, 0.2, -14);
  }

  private updateHud() {
    const m = this.match, ui = this.ui, w = innerWidth, h = innerHeight, spec = this.myTeam === SPEC;
    ui.match(m, this.myTeam);
    if (this.room?.phase === 'countdown') { const c = Math.ceil(m[11]); if (c !== this.lastCount && c > 0) { this.lastCount = c; ui.banner(String(c), 'Get ready', 900); this.audio.play('count'); } }
    else if (this.lastCount > 0) { this.lastCount = 0; ui.banner('GO!', 'Capture the point', 1200); this.audio.play('go'); }
    if (!spec) {
      const op = OPS[this.me!.op];
      ui.hp(this.alive ? this.myHp : 0, op.hp);
      ui.abilities(this.mine[1], this.mine[2], this.mine[3] > 0 || this.previewing);
      ui.dead(this.alive || !this.playing ? null : `RESPAWN IN ${Math.max(1, Math.ceil(this.mine[5]))}`);
      if (this.mine[2] >= 100 && !this.ultWas) this.audio.play('ult_ready');
      this.ultWas = this.mine[2] >= 100;
    } else ui.dead(null);
    // nameplates: allies always, enemies only with line of sight (shape + colour + outline carry team identity)
    let aimEnemy = false;
    const cam = this.camera.position;
    for (const cp of this.players.values()) {
      const self = cp.id === this.myId && !spec, alive = (cp.fl & F.ALIVE) !== 0;
      if (self || !alive || !cp.model.root.visible) { ui.plate(cp.id, '', cp.team, 0, 0, 0, false, false); continue; }
      const enemy = !spec && cp.team !== this.myTeam;
      if ((this.frame + cp.id) % 6 === 0) cp.seen = los(cam.x, cam.y, cam.z, cp.x, cp.y + 1.2, cp.z);
      V.set(cp.x, cp.y + cp.model.height + 0.35, cp.z).project(this.camera);
      const vis = V.z < 1 && Math.abs(V.x) < 1.1 && Math.abs(V.y) < 1.1 && (!enemy || cp.seen);
      ui.plate(cp.id, cp.name, cp.team, (V.x * 0.5 + 0.5) * w, (-V.y * 0.5 + 0.5) * h, cp.hp / OPS[cp.op].hp, vis, enemy);
      if (enemy && cp.seen) { V2.set(cp.x, cp.y + 1, cp.z).project(this.camera); if (V2.z < 1 && Math.hypot(V2.x * w, V2.y * h) < 70) aimEnemy = true; }
    }
    ui.reticle(this.recoil * 0.35, aimEnemy ? '#ff7a6a' : '#fff');
    const gy = groundAt(CAPTURE.x, CAPTURE.z, 0.5);
    V.set(CAPTURE.x, gy + 3.2, CAPTURE.z).project(this.camera);
    const px = this.players.get(this.myId);
    ui.objMarker((V.x * 0.5 + 0.5) * w, (-V.y * 0.5 + 0.5) * h, V.z < 1 && !spec, px ? Math.hypot(px.x - CAPTURE.x, px.z - CAPTURE.z) : 99);
  }
  private ultWas = false;
  resetView() { copyBody(this.body, newBody()); this.stOffset = null; }
}
