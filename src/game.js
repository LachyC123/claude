import * as THREE from 'three';

export const EYE = new THREE.Vector3(0, 1.6, 0);
const TYPES = {
  start: { hp: 1, r: 0.75, score: 0, color: 0x22e8ff },
  swarmer: { hp: 1, r: 0.5, score: 50, color: 0xff6a2a },
  shooter: { hp: 2, r: 0.68, score: 100, color: 0xd24bff },
  tank: { hp: 6, r: 1.05, score: 250, color: 0x4dff9a },
  boss: { hp: 36, r: 2.3, score: 1500, color: 0xff2a55 },
};
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);

function makeMesh(type, glowTex) {
  const T = TYPES[type], g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x18122a, emissive: T.color, emissiveIntensity: 0.8, roughness: 0.5, metalness: 0.2, flatShading: true });
  const core = new THREE.MeshBasicMaterial({ color: T.color });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: T.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const spin = [];
  if (type === 'swarmer') {
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), mat); body.scale.set(0.75, 0.75, 1.5); g.add(body); spin.push([body, 'z', 7]);
    const fin = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 4, 3), mat); g.add(fin); spin.push([fin, 'z', -4]);
    glow.scale.setScalar(1.5); glow.position.z = 0.45;
  } else if (type === 'shooter') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.1, 6, 18), mat); g.add(ring); spin.push([ring, 'z', 1.5]);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 6, 14), mat); g.add(ring2); spin.push([ring2, 'x', 2.4]);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), core)); glow.scale.setScalar(1.7);
  } else if (type === 'tank' || type === 'boss') {
    const s = type === 'boss' ? 2.1 : 1;
    const geo = new THREE.IcosahedronGeometry(0.98 * s, type === 'boss' ? 1 : 0);
    const body = new THREE.Mesh(geo, mat); mat.emissiveIntensity = 0.18; g.add(body); spin.push([body, 'y', 0.5]);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: T.color })); body.add(edge);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35 * s, 0.05 * s, 6, 28), core); g.add(ring); spin.push([ring, 'x', 1.1]);
    if (type === 'boss') { const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.6 * s, 0.04 * s, 6, 28), core); g.add(r2); spin.push([r2, 'y', -0.9]); }
    glow.scale.setScalar(3.4 * s); glow.material.opacity = 0.55;
  } else {
    const a = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.06, 6, 28), core); g.add(a);
    const b = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 24), core); g.add(b); spin.push([b, 'z', -1.5]); spin.push([a, 'z', 0.8]);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), core)); glow.scale.setScalar(2.2);
  }
  g.add(glow);
  return { g, mat, glow, spin, baseE: mat.emissiveIntensity, glowS: glow.scale.x };
}

export class Game {
  constructor({ scene, camera, fx, sfx, hud, rig, gyro, glowTex }) {
    Object.assign(this, { scene, camera, fx, sfx, hud, rig, gyro, glowTex });
    this.enemies = []; this.orbs = []; this.state = 'idle';
    this.best = +(localStorage.getItem('handcannon.best') || 0);
    this.hot = false; this.charge = 0; this.blastCd = 0; this.onDead = null;
    this.reset();
  }

  reset() {
    for (const e of this.enemies) this.scene.remove(e.mesh.g);
    for (const o of this.orbs) this.scene.remove(o.g);
    this.enemies.length = 0; this.orbs.length = 0;
    this.hp = 100; this.score = 0; this.combo = 0; this.comboT = 0; this.waveN = 0; this.queue = [];
    this.spawnT = 0; this.breakT = 0; this.fireCd = 0; this.charge = 0; this.blastCd = 0; this.slow = 0; this.freeze = 0;
    this.hud.hp(1); this.hud.score(0); this.hud.combo(0, 1); this.hud.wave('');
  }

  startReady() {
    this.reset(); this.state = 'ready';
    const e = this.spawn('start'); e.dist = 9; e.yaw = 0; e.pitch = this.arc().pitchMid;
    this.hud.banner('READY?', 'Shoot the target to begin', 3);
  }

  // The slice of sky enemies may occupy: wide when the player can turn, otherwise what is on screen.
  arc() {
    if (this.gyro.active) return { yaw: 1.05, pMin: -0.03, pMax: 0.5, pitchMid: 0.12 };
    const cam = this.camera, tanH = Math.tan(cam.fov * Math.PI / 360), vHalf = cam.fov * Math.PI / 360;
    const tilt = 0.1;
    return { yaw: Math.atan(tanH * cam.aspect) * 0.78, pMin: Math.max(-0.045, tilt - vHalf * 0.5), pMax: tilt + vHalf * 0.6, pitchMid: tilt + 0.05 };
  }

  spawn(type) {
    const T = TYPES[type], a = this.arc(), sp = 1 + (this.waveN - 1) * 0.05;
    const e = { type, T, hp: T.hp, r: T.r, mesh: makeMesh(type, this.glowTex), pos: new THREE.Vector3(), t: 0, ph: rand(0, 6.28),
      flash: 0, dist: rand(30, 38), baseYaw: rand(-a.yaw, a.yaw), basePitch: rand(a.pMin + 0.03, a.pMax), yaw: 0, pitch: 0, dead: false };
    if (type === 'swarmer') e.speed = rand(5.2, 7) * sp;
    if (type === 'shooter') { e.speed = 9; e.hold = rand(13, 18); e.rate = Math.max(1.7, 3.3 - this.waveN * 0.1); e.cool = rand(1.2, 2.4); e.sway = Math.min(0.25, a.yaw * 0.3); }
    if (type === 'tank') { e.speed = 3; e.hold = rand(9, 12); e.rate = 3.8; e.cool = 2.5; e.sway = Math.min(0.12, a.yaw * 0.2); }
    if (type === 'boss') { e.speed = 4; e.hold = 19; e.rate = 3.2; e.cool = 2.5; e.sway = a.yaw * 0.4; e.baseYaw = 0; e.basePitch = a.pitchMid + 0.1; e.burst = 0; e.brood = 5; e.hp = T.hp + this.waveN * 2; }
    if (e.sway) e.baseYaw = THREE.MathUtils.clamp(e.baseYaw, -a.yaw + e.sway, a.yaw - e.sway);
    e.maxHp = e.hp; e.yaw = e.baseYaw; e.pitch = e.basePitch;
    this.place(e); this.scene.add(e.mesh.g); this.enemies.push(e);
    if (type !== 'start') this.fx.ring(e.pos, T.color, e.r * 3, 0.5);
    return e;
  }

  place(e) {
    const cp = Math.cos(e.pitch);
    e.pos.set(Math.sin(e.yaw) * cp, Math.sin(e.pitch), -Math.cos(e.yaw) * cp).multiplyScalar(e.dist).add(EYE);
    if (e.pos.y < e.r + 0.15) e.pos.y = e.r + 0.15;
    e.mesh.g.position.copy(e.pos); e.mesh.g.lookAt(EYE);
  }

  startWave(n) {
    this.waveN = n; this.state = 'wave'; this.spawnT = 1.2;
    const q = [], sw = 3 + Math.floor(n * 1.6), sh = n >= 2 ? Math.min(6, Math.floor(n / 1.5)) : 0, tk = n >= 4 ? Math.min(4, Math.floor((n - 2) / 2)) : 0;
    for (let i = 0; i < sw; i++) q.push('swarmer');
    for (let i = 0; i < sh; i++) q.push('shooter');
    for (let i = 0; i < tk; i++) q.push('tank');
    for (let i = q.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [q[i], q[j]] = [q[j], q[i]]; }
    if (n % 5 === 0) q.unshift('boss');
    this.queue = q;
    const tips = { 1: 'Point 👉 and drop your thumb to fire', 2: 'Shooters incoming — cover their shots with an open ✋ to bounce them back',
      3: 'Make a ✊ to charge, then open your hand to BLAST', 4: 'Heavies take six hits — or one full blast' };
    this.hud.wave(`WAVE ${n}`);
    this.hud.banner(n % 5 === 0 ? 'OVERSEER' : `WAVE ${n}`, tips[n] || '', 2.6);
    this.sfx.wave();
  }

  targets() { return this._targets; }

  pick(dir, assist) {
    let best = null, bs = 1e9;
    const test = (t, r) => {
      tmp.subVectors(t.pos, EYE); const d = tmp.length();
      const ang = Math.acos(Math.min(1, tmp.dot(dir) / d)), allow = Math.atan(r / d) + assist;
      if (ang < allow) { const s = ang / allow + d * 0.004; if (s < bs) { bs = s; best = t; } }
    };
    for (const e of this.enemies) test(e, e.r);
    for (const o of this.orbs) if (o.hostile) test(o, 0.45);
    return best;
  }

  shoot(ctl) {
    const t = this.pick(ctl.fireDir, ctl.assist) || this.pick(ctl.aimDir, ctl.assist);
    const end = t ? tmp2.copy(t.pos) : tmp2.copy(EYE).addScaledVector(ctl.fireDir, 70);
    this.fx.tracer(ctl.tip, end, 0x7ff6ff); this.fx.flash(ctl.tip, 0x9ffaff, 0.12, 0.08);
    this.sfx.shoot(); this.rig.kick = 1; this.hud.crossKick(); this.fx.shake(0.12);
    if (navigator.vibrate) navigator.vibrate(12);
    if (!t) return;
    if (t.isOrb) { this.killOrb(t, true); return; }
    this.damage(t, 1);
  }

  damage(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg; e.flash = 1; e.dist += 0.5;
    this.fx.burst(e.pos, 0xffffff, 6, 5, 0.25); this.fx.flash(e.pos, e.T.color, e.r * 2.2, 0.12);
    if (e.hp <= 0) this.kill(e); else this.sfx.hit();
  }

  kill(e, scored = true) {
    if (e.dead) return;
    e.dead = true; this.scene.remove(e.mesh.g);
    const big = e.type === 'tank' || e.type === 'boss';
    this.fx.burst(e.pos, e.T.color, big ? 70 : 28, big ? 16 : 10, big ? 1.1 : 0.7, 4);
    this.fx.burst(e.pos, 0xffffff, big ? 20 : 8, big ? 9 : 6, 0.4);
    this.fx.ring(e.pos, e.T.color, e.r * (big ? 7 : 4.5), big ? 0.6 : 0.4); this.fx.flash(e.pos, 0xffffff, e.r * 5, 0.18);
    this.sfx.kill(big); this.fx.shake(big ? 0.8 : 0.3); if (big) this.freeze = 0.07;
    if (e.type === 'start') { this.startWave(1); return; }
    if (!scored) return;
    this.combo++; this.comboT = 3;
    const mult = this.mult(), pts = e.T.score * mult;
    this.score += pts; this.hud.score(this.score); this.hud.combo(this.combo, mult);
    this.hud.popup(e.pos, `+${pts}`);
    if (e.type === 'tank') this.heal(10);
    if (e.type === 'boss') { this.heal(35); this.slow = 1.2; }
  }

  mult() { return Math.min(8, 1 + Math.floor(this.combo / 3)); }
  heal(n) { this.hp = Math.min(100, this.hp + n); this.hud.hp(this.hp / 100); }

  hurt(n) {
    if (this.state === 'dead') return;
    this.hp -= n; this.combo = 0; this.hud.combo(0, 1); this.hud.hp(this.hp / 100); this.hud.damage();
    this.sfx.hurt(); this.fx.shake(0.9); if (navigator.vibrate) navigator.vibrate(60);
    if (this.hp <= 0) this.die();
  }

  die() {
    this.state = 'dead'; this.charge = 0; this.sfx.charge(0); this.sfx.over();
    for (const e of this.enemies) { e.dead = true; this.scene.remove(e.mesh.g); this.fx.burst(e.pos, e.T.color, 10, 6, 0.6); }
    for (const o of this.orbs) this.scene.remove(o.g);
    this.enemies.length = 0; this.orbs.length = 0;
    const record = this.score > this.best;
    if (record) { this.best = this.score; localStorage.setItem('handcannon.best', this.best); }
    if (this.onDead) this.onDead(this.score, this.best, record, this.waveN);
  }

  fireOrb(e, big) {
    const g = new THREE.Group(), c = big ? 0xff7a2a : 0xff3366;
    const mk = (color, s) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.setScalar(s); g.add(sp); return sp; };
    const outer = mk(c, big ? 2.6 : 1.9); mk(0xffffff, big ? 0.9 : 0.65);
    const o = { isOrb: true, g, outer, pos: e.pos.clone(), vel: new THREE.Vector3(), hostile: true, dmg: big ? 18 : 11, owner: e, life: 6, dead: false };
    o.vel.subVectors(EYE, o.pos).normalize().multiplyScalar((big ? 7 : 8.5) + this.waveN * 0.25);
    g.position.copy(o.pos); this.scene.add(g); this.orbs.push(o);
    this.sfx.enemyShot(); this.fx.flash(e.pos, c, e.r * 2.5, 0.15);
  }

  killOrb(o, scored) {
    if (o.dead) return;
    o.dead = true; this.scene.remove(o.g);
    this.fx.burst(o.pos, o.hostile ? 0xff5577 : 0x7ff6ff, 12, 6, 0.4); this.sfx.hit();
    if (scored) { this.score += 20 * this.mult(); this.hud.score(this.score); this.hud.popup(o.pos, '+20', '#f8a'); }
  }

  shielded(ctl, pos) {
    if (ctl.pose !== 'palm' || !ctl.visible) return false;
    tmp.subVectors(pos, EYE).normalize(); tmp2.subVectors(ctl.palm, EYE).normalize();
    return tmp.dot(tmp2) > Math.cos(0.34);
  }

  blast(ctl, power) {
    const dir = tmp2.subVectors(ctl.palm, EYE).normalize().clone();
    const dmg = 2 + Math.round(power * 3), cos = Math.cos(0.62);
    this.fx.ring(ctl.palm, 0xffc060, 1.2, 0.35); this.fx.flash(ctl.palm, 0xffd080, 1.4, 0.25);
    const far = EYE.clone().addScaledVector(dir, 9);
    this.fx.ring(far, 0xffa030, 9, 0.5); this.fx.burst(far, 0xffb040, 60, 26, 0.8);
    this.sfx.blast(power); this.fx.shake(1.3); if (navigator.vibrate) navigator.vibrate(90);
    let n = 0;
    for (const e of [...this.enemies]) {
      tmp.subVectors(e.pos, EYE); const d = tmp.length();
      if (d < 7 || tmp.dot(dir) / d > cos) { e.dist += 5; this.damage(e, dmg); n++; }
    }
    for (const o of this.orbs) if (o.hostile) { tmp.subVectors(o.pos, EYE); if (tmp.dot(dir) / tmp.length() > cos || tmp.length() < 7) this.killOrb(o, true); }
    if (n >= 3) this.hud.banner(`${n}× BLAST!`, '', 0.9);
    this.blastCd = 4.5;
  }

  update(realDt, ctl) {
    let dt = realDt;
    if (this.freeze > 0) { this.freeze -= realDt; dt = 0; }
    if (this.slow > 0) { this.slow -= realDt; dt *= 0.3; }
    this.hot = false;
    if (this.state === 'idle' || this.state === 'dead') return;

    // --- player actions ---
    this.fireCd -= dt; this.blastCd = Math.max(0, this.blastCd - dt);
    if (ctl.visible) {
      if (ctl.pose === 'gun') {
        this.hot = !!this.pick(ctl.aimDir, ctl.assist);
        if ((ctl.fire && this.fireCd <= 0.14) || (ctl.held && this.fireCd <= 0)) { this.shoot(ctl); this.fireCd = 0.25; }
      } else if (ctl.tap && this.fireCd <= 0.14 && ctl.pose !== 'fist') { this.shoot(ctl); this.fireCd = 0.25; }
      if (ctl.pose === 'fist' && this.blastCd <= 0 && this.state !== 'ready') {
        this.charge = Math.min(1, this.charge + dt / 1.1);
        if (Math.random() < 0.5) this.fx.burst(ctl.palm, 0xffa030, 1, 0.5, 0.3);
      } else if (this.charge > 0) {
        if (ctl.pose === 'palm' || ctl.pose === 'gun') {
          if (this.charge >= 0.3) this.blast(ctl, this.charge); else this.sfx.fizzle();
          this.charge = 0;
        } else this.charge = Math.max(0, this.charge - dt);
      }
    } else this.charge = Math.max(0, this.charge - dt);
    this.sfx.charge(this.charge);

    // --- enemies ---
    for (const e of this.enemies) {
      e.t += dt; e.flash = Math.max(0, e.flash - dt * 6);
      const m = e.mesh;
      if (e.type === 'swarmer') {
        e.dist -= e.speed * dt; const w = Math.min(1, e.dist / 18);
        e.yaw = e.baseYaw + Math.sin(e.t * 2.1 + e.ph) * 0.1 * w; e.pitch = e.basePitch + Math.cos(e.t * 2.7 + e.ph) * 0.06 * w;
        if (e.dist < 1.3) {
          this.place(e);
          if (this.shielded(ctl, e.pos)) { this.rig.shieldFlash = 1; this.sfx.block(); this.hud.popup(e.pos, 'BASH!', '#9cf'); this.kill(e); }
          else { this.kill(e, false); this.hurt(10); }
          continue;
        }
      } else if (e.type === 'start') {
        e.pitch = this.arc().pitchMid + Math.sin(e.t * 1.6) * 0.012;
      } else {
        const arrived = e.dist <= e.hold + 0.01;
        e.dist = Math.max(e.hold, e.dist - e.speed * dt);
        e.yaw = e.baseYaw + Math.sin(e.t * (e.type === 'shooter' ? 0.6 : 0.3) + e.ph) * e.sway;
        e.pitch = e.basePitch + Math.sin(e.t * 0.9 + e.ph) * 0.035;
        if (arrived) {
          e.cool -= dt;
          const tele = Math.max(0, 1 - e.cool / 0.7);
          m.glow.scale.setScalar(m.glowS * (1 + tele * 0.9));
          if (e.type === 'boss') {
            if (e.cool <= 0) { this.fireOrb(e, e.burst === 2); e.burst++; e.cool = e.burst >= 3 ? (e.burst = 0, e.rate) : 0.35; }
            e.brood -= dt;
            if (e.brood <= 0 && this.enemies.length < 9) { e.brood = 5.5; for (let i = 0; i < 2; i++) { const s = this.spawn('swarmer'); s.dist = e.dist - 2; s.baseYaw = e.yaw + rand(-0.1, 0.1); s.basePitch = e.pitch; } }
          } else if (e.cool <= 0) { this.fireOrb(e, e.type === 'tank'); e.cool = e.rate; }
        }
      }
      this.place(e);
      for (const s of m.spin) s[0].rotation[s[1]] += s[2] * dt;
      m.mat.emissiveIntensity = m.baseE + e.flash * 4;
      m.g.scale.setScalar(1 + e.flash * 0.18);
    }
    this.enemies = this.enemies.filter((e) => !e.dead);

    // --- shots in flight ---
    for (const o of this.orbs) {
      if (o.dead) continue;
      if (o.hostile) {
        o.pos.addScaledVector(o.vel, dt);
        if (o.pos.distanceTo(EYE) < 1.05) {
          if (this.shielded(ctl, o.pos)) {
            o.hostile = false; o.outer.material.color.set(0x55e8ff); o.life = 3;
            o.target = o.owner && !o.owner.dead ? o.owner : null;
            this.rig.shieldFlash = 1; this.sfx.block(); this.fx.burst(o.pos, 0x9fd0ff, 14, 5, 0.35);
            this.hud.popup(o.pos, 'REFLECT!', '#9cf'); if (navigator.vibrate) navigator.vibrate(25);
          } else { this.killOrb(o, false); this.hurt(o.dmg); }
        }
      } else {
        if (!o.target || o.target.dead) o.target = this.enemies.find((e) => e.type !== 'start') || null;
        if (o.target) {
          tmp.subVectors(o.target.pos, o.pos); const d = tmp.length();
          if (d < o.target.r + 0.6) { const t = o.target; this.killOrb(o, false); this.damage(t, 4); continue; }
          o.vel.copy(tmp).multiplyScalar(36 / d);
        } else { o.life -= dt; if (o.life <= 0) { this.killOrb(o, false); continue; } }
        o.pos.addScaledVector(o.vel, dt);
        if (Math.random() < 0.6) this.fx.burst(o.pos, 0x55e8ff, 1, 1, 0.3);
      }
      o.g.position.copy(o.pos);
    }
    this.orbs = this.orbs.filter((o) => !o.dead);
    if (this.state === 'dead') return;

    // --- waves ---
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) { this.combo = 0; this.hud.combo(0, 1); } }
    if (this.state === 'wave') {
      this.spawnT -= dt;
      const cap = Math.min(12, 3 + this.waveN);
      if (this.queue.length && this.spawnT <= 0 && this.enemies.length < cap) { this.spawn(this.queue.shift()); this.spawnT = Math.max(0.4, 1.3 - this.waveN * 0.08); }
      const boss = this.enemies.find((e) => e.type === 'boss');
      if (boss) this.hud.wave(`OVERSEER ${Math.ceil(boss.hp / boss.maxHp * 100)}%`);
      if (!this.queue.length && !this.enemies.length) {
        this.state = 'break'; this.breakT = 3; this.heal(15); this.sfx.clear(); this.slow = 0.5;
        this.hud.banner('WAVE CLEAR', '+15 hull', 1.8); this.hud.wave(`WAVE ${this.waveN}`);
      }
    } else if (this.state === 'break') {
      this.breakT -= dt; if (this.breakT <= 0) this.startWave(this.waveN + 1);
    }
    this.sfx.intensity = Math.min(1, this.enemies.length / 7 + (this.waveN > 3 ? 0.3 : 0));
  }

  threats() { return this.state === 'wave' ? [...this.enemies, ...this.orbs.filter((o) => o.hostile)] : []; }
}
