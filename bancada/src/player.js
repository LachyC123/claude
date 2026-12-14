import * as THREE from 'three';
import { HALF_L, HALF_W, PLAYER_R, RUN, SPRINT, CARRY_MUL, ACCEL, CARRY_H, GRAV, clamp, angDiff } from './consts.js';

export class Player {
  constructor(game, team, slot, ctrl, name) {
    this.game = game; this.team = team; this.slot = slot; this.ctrl = ctrl; this.name = name;
    this.human = ctrl !== 'cpu';
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.facing = team === 0 ? Math.PI / 2 : -Math.PI / 2; // atan2(dx, dz)
    this.model = game.makeModel(team, slot);
    game.scene.add(this.model.root);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 18), new THREE.MeshBasicMaterial({ color: game.teamColor(team), transparent: true, opacity: this.human ? 0.95 : 0.4, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; game.scene.add(this.ring);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 10), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.4, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; game.scene.add(this.shadow);
    // aim arrow for humans while charging
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 3), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
    this.arrow.rotation.x = Math.PI / 2; this.arrowHolder = new THREE.Group(); this.arrowHolder.add(this.arrow); this.arrow.position.z = 1.4; game.scene.add(this.arrowHolder);
    this.seed = Math.random() * 10;
    this.stats = { goals: 0, points: 0, stamps: 0, steals: 0, tackles: 0, passes: 0, blocks: 0, jukes: 0, saves: 0, hits: 0 };
    this.reset();
  }

  reset() {
    this.vel.set(0, 0, 0); this.state = 'normal'; this.stateT = 0; this.stamina = 100; this.winded = false;
    this.charge = 0; this.charging = null; this.throwT = 0; this.throwKind = null; this.passHold = -1;
    this.pickupCD = 0; this.expressArmed = 0; this.phase = 0; this.hitList = new Set();
    this.spinT = 0; this.getUp = 1; this.fallBack = false; this.callT = 0;
    this.tackleCD = 0; this.secureT = 0; this.holdT = 0; this.kmem = null;
    this.y = 0; this.vy = 0; this.tumble = 0; this.tumbleV = 0; this.flash = 0; this.surgeT = 0;
    this.inBox = false; this.catchT = 0; this.catchCD = 0; this.kdive = null;
    this.leapCD = 0; this.flying = false; this.flyHit = false; this.layoutQ = 0;
  }

  get dir() { return this._dir || (this._dir = new THREE.Vector3()), this._dir.set(Math.sin(this.facing), 0, Math.cos(this.facing)); }
  get hasBall() { return this.game.ball.holder === this; }
  get canAct() { return this.state === 'normal' || this.state === 'spin'; }
  get grounded() { return this.state === 'down' || this.state === 'slide'; }
  get airborne() { return this.y > 0.02; }
  // in their own box they keep goal, and keepers can't be hit
  get tackleable() { return !this.inBox && !['down', 'celebrate', 'sulk'].includes(this.state); }
  get keeper() { return this.inBox; }

  maxSpeed(sprint) {
    let s = sprint && !this.winded && this.stamina > 2 ? SPRINT : RUN;
    if (this.hasBall) s *= CARRY_MUL;
    if (this.winded) s *= 0.78;
    if (this.charging) s *= this.charging === 'lob' ? 0.35 : 0.55;
    if (this.surgeT > 0) s *= 1.12;
    return s;
  }

  ballAnchor(out) {
    const d = this.dir;
    if (this.charging === 'drive') {
      out.set(this.pos.x - d.x * 0.25 + d.z * 0.5, 2.05, this.pos.z - d.z * 0.25 - d.x * 0.5);
    } else if (this.charging === 'lob') {
      out.set(this.pos.x - d.x * 0.3 + d.z * 0.45, 0.75, this.pos.z - d.z * 0.3 - d.x * 0.45);
    } else if (this.state === 'spin') {
      const a = this.facing + this.spinT * Math.PI * 2;
      out.set(this.pos.x + Math.sin(a) * 0.5, CARRY_H, this.pos.z + Math.cos(a) * 0.5);
    } else {
      out.set(this.pos.x + d.x * 0.5, CARRY_H + Math.abs(Math.sin(this.phase)) * 0.06 + this.y, this.pos.z + d.z * 0.5);
    }
    return out;
  }

  setState(s, t = 0) { this.state = s; this.stateT = t; if (s !== 'normal' && s !== 'spin') { this.charging = null; this.charge = 0; } }

  // lift: upward launch speed. A big hit sends them up and over.
  knockDown(t, dir, power, back, lift = 0, spin = 0) {
    const air = lift > 0 ? (2 * lift) / GRAV : 0;
    this.setState('down', t + air); this.getUp = 0; this.fallBack = back;
    this.vel.set(dir.x * power, 0, dir.z * power);
    if (lift > 0) { this.vy = lift; this.y = Math.max(this.y, 0.03); this.tumbleV = spin / Math.max(0.2, air); this.tumble = 0; this.tumbleMax = Math.abs(spin); }
    this.hitList.clear(); this.passHold = -1; this.catchT = 0;
  }

  // in: intent {mx,mz,sprint,...}
  update(dt, inp) {
    const g = this.game;
    this.pickupCD = Math.max(0, this.pickupCD - dt);
    this.expressArmed = Math.max(0, this.expressArmed - dt);
    this.throwT = Math.max(0, this.throwT - dt * 3.2);
    this.callT = Math.max(0, this.callT - dt);
    this.tackleCD = Math.max(0, this.tackleCD - dt);
    this.secureT = Math.max(0, this.secureT - dt);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.surgeT = Math.max(0, this.surgeT - dt);
    this.catchT = Math.max(0, this.catchT - dt);
    this.catchCD = Math.max(0, this.catchCD - dt);
    this.leapCD = Math.max(0, this.leapCD - dt);
    if (this.stateT > 0) this.stateT -= dt;

    // stamina
    const moving = Math.hypot(this.vel.x, this.vel.z);
    const sprinting = inp.sprint && moving > RUN * 0.8 && this.state === 'normal' && !this.winded;
    let ds = 0;
    if (sprinting) ds -= 21;
    else if (this.state === 'normal') ds += moving < 1 ? 26 : 16;
    if (this.hasBall && !this.inBox) ds -= 5.5;
    if (this.inBox) ds += 10;
    this.stamina = clamp(this.stamina + ds * dt, 0, 100);
    if (this.stamina <= 1) this.winded = true;
    if (this.winded && this.stamina > 38) this.winded = false;
    this.sprinting = sprinting;

    let wantX = 0, wantZ = 0, accel = ACCEL;
    switch (this.state) {
      case 'normal': {
        const ms = this.maxSpeed(inp.sprint);
        wantX = inp.mx * ms; wantZ = inp.mz * ms;
        if (this.hasBall) accel *= 0.8;
        if (this.surgeT > 0) accel *= 1.4;
        break;
      }
      case 'bump':
        if (this.stateT <= 0) { this.setState('normal'); this.hitList.clear(); }
        wantX = this.vel.x; wantZ = this.vel.z; accel = 0;
        break;
      case 'dive':
        accel = 0; wantX = this.vel.x; wantZ = this.vel.z;
        if (this.flying) {
          // flying tackle: it ends when you hit the floor. Miss and you're down there a while
          if (this.y <= 0 && this.vy <= 0 && this.stateT < 0.9) {
            this.setState('slide', this.flyHit ? 0.3 : 0.8); this.flying = false; this.flyHit = false;
            g.fx.dust(this.pos, 12, 0xc8a878, 4.5); g.audio.play('skid'); g.audio.play('bodyfall', 0.8); g.landed(this, 6);
          }
        } else if (this.stateT <= 0) { this.setState('slide', this.inBox ? 0.45 : 0.62); g.fx.dust(this.pos, 10, 0xc8a878, 4); g.audio.play('skid'); g.audio.play('bodyfall', 0.5); }
        break;
      case 'jump': {
        // in the air: a little steering, mostly committed
        const ms = this.maxSpeed(false); wantX = inp.mx * ms; wantZ = inp.mz * ms; accel = ACCEL * 0.18;
        if (this.y <= 0 && this.vy <= 0 && this.stateT < 1.1) { this.setState('normal'); g.audio.play('squeak', 0.5); }
        break;
      }
      case 'layout': {
        // full-length dive for a ball going past: lands into a slide
        const k = Math.max(0, 1 - 0.5 * dt); this.vel.x *= k; this.vel.z *= k; wantX = this.vel.x; wantZ = this.vel.z; accel = 0;
        if ((this.y <= 0 && this.vy <= 0 && this.stateT < 0.9) || this.stateT <= 0) {
          this.setState('slide', this.hasBall ? 0.3 : 0.55);
          g.fx.dust(this.pos, 10, 0xc8a878, 4); g.audio.play('skid'); g.audio.play('bodyfall', 0.6);
        }
        break;
      }
      case 'slide': {
        const k = Math.max(0, 1 - 7 * dt); this.vel.x *= k; this.vel.z *= k; wantX = this.vel.x; wantZ = this.vel.z; accel = 0;
        if (this.stateT <= 0) { this.setState('normal'); this.hitList.clear(); this.kdive = null; }
        break;
      }
      case 'down': {
        // flying: little drag. On the floor: skid to a stop
        const k = Math.max(0, 1 - (this.airborne ? 0.6 : 4.2) * dt); this.vel.x *= k; this.vel.z *= k; wantX = this.vel.x; wantZ = this.vel.z; accel = 0;
        this.getUp = this.stateT < 0.35 ? 1 - this.stateT / 0.35 : 0;
        if (!this.airborne && Math.hypot(this.vel.x, this.vel.z) > 3 && Math.random() < dt * 30) g.fx.dust(this.pos, 1, 0xc8a878, 1.2);
        if (this.stateT <= 0) { this.setState('normal'); this.getUp = 1; this.pickupCD = 0.1; }
        break;
      }
      case 'stumble': {
        const k = Math.max(0, 1 - 3 * dt); this.vel.x *= k; this.vel.z *= k; wantX = this.vel.x; wantZ = this.vel.z; accel = 0;
        if (this.stateT <= 0) { this.setState('normal'); this.hitList.clear(); }
        break;
      }
      case 'spin': {
        this.spinT = 1 - Math.max(0, this.stateT) / 0.38;
        const ms = this.maxSpeed(false) * 1.05; wantX = inp.mx * ms; wantZ = inp.mz * ms;
        if (this.stateT <= 0) { this.setState('normal'); this.spinT = 0; }
        break;
      }
      case 'celebrate': case 'sulk': case 'frozen': {
        const k = Math.max(0, 1 - 6 * dt); this.vel.x *= k; this.vel.z *= k; accel = 0; wantX = this.vel.x; wantZ = this.vel.z;
        break;
      }
    }
    if (accel > 0) {
      const dx = wantX - this.vel.x, dz = wantZ - this.vel.z, l = Math.hypot(dx, dz), m = accel * dt;
      if (l <= m) { this.vel.x = wantX; this.vel.z = wantZ; } else { this.vel.x += dx / l * m; this.vel.z += dz / l * m; }
    }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    // vertical: launched by hits, keeper leaps
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAV * dt; this.y += this.vy * dt;
      if (this.tumbleV) this.tumble = clamp(this.tumble + this.tumbleV * dt, -this.tumbleMax, this.tumbleMax);
      if (this.y <= 0) {
        this.y = 0;
        const impact = -this.vy;
        if (impact > 4.5 && this.state === 'down') {
          // bounce once, hard
          this.vy = impact * 0.32; this.y = 0.01;
          g.landed(this, impact);
        } else { this.vy = 0; if (this.state === 'down' && impact > 1) g.landed(this, impact); }
        if (this.vy === 0) { this.tumble = 0; this.tumbleV = 0; }
      }
    }
    // facing
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if ((this.state === 'normal' || this.state === 'spin') && (inp.face !== undefined || Math.abs(inp.mx) + Math.abs(inp.mz) > 0.15)) {
      const target = inp.face !== undefined ? inp.face : Math.atan2(inp.mx, inp.mz);
      const rate = this.charging ? 9 : 15;
      this.facing += clamp(angDiff(this.facing, target), -rate * dt, rate * dt);
    }
    // bounds (a flying body hits the boards)
    const lim = HALF_L - PLAYER_R, limz = HALF_W - PLAYER_R;
    if (this.pos.x > lim) { this.pos.x = lim; this.vel.x = Math.min(0, this.vel.x) * (this.state === 'down' ? -0.3 : 1); }
    if (this.pos.x < -lim) { this.pos.x = -lim; this.vel.x = Math.max(0, this.vel.x) * (this.state === 'down' ? -0.3 : 1); }
    if (this.pos.z > limz) { if (this.state === 'down' && this.vel.z > 5) g.boards(this, this.vel.z); this.pos.z = limz; this.vel.z = Math.min(0, this.vel.z) * (this.state === 'down' ? -0.3 : 1); }
    if (this.pos.z < -limz) { if (this.state === 'down' && this.vel.z < -5) g.boards(this, -this.vel.z); this.pos.z = -limz; this.vel.z = Math.max(0, this.vel.z) * (this.state === 'down' ? -0.3 : 1); }
    this.phase += dt * (4 + sp * 1.25);
    this.speedNow = sp;
  }

  animState() {
    return {
      state: this.state, phase: this.phase, speedN: Math.min(1.4, this.speedNow / RUN), seed: this.seed,
      carry: this.hasBall && !this.charging, charge: this.charging ? Math.max(0.15, this.charge) : 0, chargeKind: this.charging,
      throwT: this.throwT, throwKind: this.throwKind, getUp: this.getUp, fallBack: this.fallBack, spinT: this.spinT,
      keeper: this.inBox, y: this.y, tumble: this.tumble, catchT: this.catchT, surge: this.surgeT,
    };
  }

  render(dt) {
    const m = this.model;
    m.root.position.set(this.pos.x, 0, this.pos.z);
    m.root.rotation.y = this.facing;
    m.update(dt, this.animState());
    const glow = this.game.teamMeterFull(this.team) && this.hasBall ? 0.35 + 0.25 * Math.sin(performance.now() / 60) : 0;
    if (m.setTint) m.setTint(glow, this.flash);
    this.ring.position.set(this.pos.x, 0.05, this.pos.z);
    const s = this.hasBall ? 1.25 : this.inBox ? 1.15 : 1; this.ring.scale.setScalar(s);
    this.ring.material.color.setHex(this.secureT > 0 && this.hasBall ? 0xffffff : this.game.teamColor(this.team));
    this.ring.material.opacity = this.human ? 0.95 : this.inBox ? 0.7 : 0.4;
    this.shadow.position.set(this.pos.x, 0.025, this.pos.z);
    const sh = 1 / (1 + this.y * 0.5);
    this.shadow.scale.set((this.grounded ? 1.6 : 1) * sh, (this.grounded ? 2.6 : 1) * sh, 1);
    this.shadow.material.opacity = 0.4 * sh;
    this.shadow.rotation.z = -this.facing;
    // aim arrow
    const showArrow = this.human && this.charging === 'drive';
    this.arrowHolder.visible = showArrow;
    if (showArrow) {
      const a = this.game.aimPreview(this);
      this.arrowHolder.position.set(this.pos.x, 0.15, this.pos.z);
      this.arrowHolder.rotation.y = a;
      this.arrow.material.color.setHSL(0.12 - this.charge * 0.12, 1, 0.6);
      this.arrow.position.z = 1.2 + this.charge * 1.4;
    }
  }

  dispose() {
    const sc = this.game.scene; sc.remove(this.model.root, this.ring, this.shadow, this.arrowHolder);
  }
}
