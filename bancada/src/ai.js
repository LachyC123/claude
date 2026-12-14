import { HALF_L, HALF_W, GRAV, CREASE_R, GOAL, CARRY_H, clamp, rand, goalX, ownGoalX } from './consts.js';

const DIFF = [
  { react: 0.34, tackle: 0.45, aim: 1.35, spin: 0.2, dive: 0.15, express: 0.25, lob: 0.25, smart: 0.4, rotate: 0.6 },
  { react: 0.2, tackle: 0.72, aim: 1.0, spin: 0.45, dive: 0.35, express: 0.6, lob: 0.45, smart: 0.75, rotate: 0.85 },
  { react: 0.12, tackle: 0.9, aim: 0.82, spin: 0.75, dive: 0.5, express: 0.9, lob: 0.6, smart: 1, rotate: 1 },
];

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// CPU players. Three a side and no fixed keeper: each team keeps someone home.
// 'auto': whoever is nearest drops into the box when the other side has it, and steps out to sweep when we have it.
// 'hold' (STAY BACK): one player lives in the box. 'push' (PUSH UP): nobody hangs back while we attack.
export class AI {
  constructor(game, diff) {
    this.g = game; this.d = DIFF[diff] || DIFF[1]; this.aimMul = this.d.aim;
    this.plans = [{}, {}];
  }

  mem(p) {
    if (!p.ai) p.ai = { next: 0, tx: p.pos.x, tz: p.pos.z, charge: 0, passHold: 0, aimLat: 0, noBend: true, tackleAt: 0, wantTackle: false, armed: false, role: '' };
    return p.ai;
  }

  // where the loose ball can be taken: airborne → where it comes down to hand height
  ballTarget(p) {
    const b = this.g.ball;
    if (b.pos.y > CARRY_H + 0.3 || b.vel.y > 1) {
      const vy = b.vel.y, y = b.pos.y - CARRY_H;
      const t = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAV * y))) / GRAV;
      return { x: clamp(b.pos.x + b.vel.x * t, -HALF_L + 0.5, HALF_L - 0.5), z: clamp(b.pos.z + b.vel.z * t, -HALF_W + 0.5, HALF_W - 0.5), t };
    }
    const t = Math.min(0.6, Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) / 10);
    return { x: b.pos.x + b.vel.x * t, z: b.pos.z + b.vel.z * t, t };
  }

  laneClear(p, tx, tz, ignore = null, w = 1.15) {
    for (const o of this.g.opponents(p)) {
      if (o === ignore || o.grounded) continue;
      if (segDist(o.pos.x, o.pos.z, p.pos.x, p.pos.z, tx, tz) < w) return false;
    }
    return true;
  }
  nearestOpp(p, x = p.pos.x, z = p.pos.z) {
    let best = null, bd = 1e9;
    for (const o of this.g.opponents(p)) { if (o.grounded) continue; const d = Math.hypot(o.pos.x - x, o.pos.z - z); if (d < bd) { bd = d; best = o; } }
    return { o: best, d: bd };
  }

  // who stays home, once per team per frame
  plan(t) {
    const g = this.g, T = g.teams[t], b = g.ball, now = g.now;
    const P = this.plans[t];
    if (P.at === now && P.ball === b.holder) return P;
    P.at = now; P.ball = b.holder;
    const sgn = Math.sign(goalX(t)), ogx = ownGoalX(t);
    const holder = b.holder;
    const ownBall = holder && holder.team === t, oppBall = holder && holder.team !== t;
    const cpus = T.players.filter((q) => !q.human && q !== holder);
    // danger: they have it, it's loose in our half, or a shot is coming
    const danger = oppBall || (!holder && (sgn * b.pos.x < 3 || (b.shot && b.throwTeam !== t)));
    P.home = null; P.safety = null;
    if (T.gk && T.gk.human) return P;               // a person is keeping goal
    if (T.order === 'hold') {
      if (!T.home || T.home.human || !T.players.includes(T.home)) T.home = cpus.reduce((a, q) => (!a || g.boxDist(q) < g.boxDist(a) ? q : a), null);
      P.home = T.home === holder ? null : T.home; return P;
    }
    if (!cpus.length) return P;
    const ranked = cpus.filter((q) => q.state !== 'down').sort((a, q) => g.boxDist(a) - g.boxDist(q));
    const nearest = ranked[0] || cpus[0];
    let cur = T.autoHome && cpus.includes(T.autoHome) ? T.autoHome : null;
    if (T.gk && cpus.includes(T.gk)) cur = T.gk;   // whoever is already in there
    // swap only when someone is clearly better placed
    if (!cur || (nearest !== cur && g.boxDist(cur) > g.boxDist(nearest) + 6 && Math.random() < this.d.rotate)) cur = nearest;
    T.autoHome = cur;
    if (danger) P.home = cur;
    else if (T.order === 'auto' && !ownBall) P.home = cur;              // loose in their half: stay put
    else if (T.order === 'auto') P.safety = cur;                         // we have it: sweep from the back
    return P;
  }

  think(p, dt) {
    const g = this.g, b = g.ball, m = this.mem(p), D = this.d;
    const out = { mx: 0, mz: 0, sprint: false, aimLat: m.aimLat, noBend: m.noBend };
    if (!p.canAct && p.state !== 'bump') { return out; }
    m.next -= dt;
    const T = g.teams[p.team];
    const mates = g.mates(p);
    const sgn = Math.sign(goalX(p.team));
    const gx = goalX(p.team), ogx = ownGoalX(p.team);
    const holder = b.holder;
    const replan = m.next <= 0;
    if (replan) m.next = D.react * rand(0.7, 1.3);
    const P = this.plan(p.team);

    // keeper with the ball in the box: hold, then throw
    if (holder === p && p.inBox) { m.role = 'keep'; return g.keeperThink(p, dt); }

    // ---- carrying ----
    if (holder === p) {
      m.role = 'carry';
      if (p.charging === 'drive') {
        m.charge -= dt; out.shootHeld = m.charge > 0; out.mx = (gx - p.pos.x) * 0.02; out.aimLat = m.aimLat; out.noBend = m.noBend; out.aimHigh = m.aimHigh; return out;
      }
      if (p.charging === 'lob') { out.aimLat = m.aimLat; return out; }
      const dist = Math.hypot(gx - p.pos.x, p.pos.z);
      const { o: near, d: nd } = this.nearestOpp(p);
      const pressured = nd < 2.8;
      // spin: react to a tackle that's already coming, or read one that's about to
      if (!m.spunAt && near && p.secureT <= 0) {
        const facingMe = near.dir.x * (p.pos.x - near.pos.x) + near.dir.z * (p.pos.z - near.pos.z) > nd * 0.7;
        const coming = (near.state === 'bump' || near.state === 'dive') && nd < 3.2;
        const reading = facingMe && nd < 2.6 && near.tackleCD <= 0 && Math.random() < D.spin * dt * 3;
        if ((coming && Math.random() < D.spin) || reading) { m.spunAt = 1; out.tackleDown = true; }
        else if (coming) m.spunAt = 1;
        if (m.spunAt) setTimeout(() => { m.spunAt = 0; }, 700);
      }
      if (replan) {
        m.plan = null;
        const keeper = g.teams[1 - p.team].gk;
        const empty = !keeper;
        const kOff = keeper && !keeper.grounded ? Math.abs(keeper.pos.x - gx) : 0; // how far the keeper has come off the line
        const kDown = !keeper || keeper.grounded || keeper.state === 'dive';
        // the best mate to give it to
        let mate = null, mScore = -1e9;
        for (const q of mates) {
          if (q.grounded || q.state === 'stumble' || q.inBox) continue;
          const open = this.nearestOpp(q).d;
          const lead = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) / 19;
          const lane = this.laneClear(p, q.pos.x + q.vel.x * lead, q.pos.z + q.vel.z * lead, null, 1.9) && this.laneClear(p, q.pos.x, q.pos.z, null, 1.6);
          if (!lane) continue;
          const sc = Math.min(open, 7) + sgn * (q.pos.x - p.pos.x) * 0.25 + (q.human && q.callT > 0 ? 6 : 0);
          if (sc > mScore) { mScore = sc; mate = q; }
        }
        const mateOpen = mate && this.nearestOpp(mate).d > 3.8;
        const mateAhead = mate && sgn * (mate.pos.x - p.pos.x) > 2.5;
        const mateCalled = mate && mate.human && mate.callT > 0;
        // a mate better placed for a one-timer: give it to them
        const mateDist = mate ? Math.hypot(gx - mate.pos.x, mate.pos.z) : 99;
        const oneTwo = mate && mateOpen && mateDist < dist - 2 && mateDist < 12 && Math.random() < D.express * 0.7;
        // shooting: closer and more central is better; the keeper decides where. An empty net: just hit it
        const angleOK = Math.abs(p.pos.z) < dist * 0.9;
        const range = empty ? 22 : 12.5;
        if (!oneTwo && (dist < range || (dist < 17 && (pressured || kDown || Math.random() < 0.25))) && (angleOK || dist < 7)) {
          const lobOK = !empty && dist < 13 && dist > 5 && nd > 2.0 && ((kOff > 1.3 && Math.random() < D.lob + (kOff - 1.3) * 0.4) || (keeper && keeper.grounded && Math.random() < D.lob + 0.3));
          if (lobOK) { m.plan = 'lob'; m.aimLat = clamp(-(keeper ? keeper.pos.z : 0) * 0.6, -1, 1); }
          else {
            // go away from the keeper, top corner if we can
            const side = keeper ? (keeper.pos.z > 0.2 ? -1 : keeper.pos.z < -0.2 ? 1 : (Math.random() < 0.5 ? -1 : 1)) : (Math.random() < 0.5 ? -1 : 1);
            const zt = empty ? side * 0.8 : side * (GOAL.halfW - 0.7);
            const clear = this.laneClear(p, gx, zt, null, 0.9);
            if (clear || dist < 8 || pressured || Math.random() < 0.3) {
              m.plan = 'drive';
              m.aimLat = clamp((zt - p.pos.z * 0.2) / 1.95, -1, 1); m.noBend = true; m.aimHigh = !empty && Math.random() < D.smart * 0.6 ? 0.55 : 0;
              // a blocker standing in the lane: swing it round
              if (!clear && dist > 8 && Math.random() < D.smart) {
                const blk = g.opponents(p).find((o) => segDist(o.pos.x, o.pos.z, p.pos.x, p.pos.z, gx, zt) < 1.2);
                if (blk) { m.aimLat = blk.pos.z > p.pos.z ? 1 : -1; m.noBend = false; }
              }
              // a bender from range bends round the keeper as well
              if (m.noBend && !empty && dist > 9 && Math.random() < D.smart * 0.3) { m.aimLat = -side; m.noBend = false; }
              m.charge = clamp(0.25 + (dist / 17) * 0.6 + rand(-0.1, 0.15), 0.15, empty ? 1 : 0.85);
            }
          }
        }
        // passing
        if (!m.plan && mate && (oneTwo || mateCalled || (pressured && mateOpen) || (mateAhead && mateOpen && Math.random() < 0.55 * D.smart + 0.2) || p.stamina < 22)) {
          m.plan = 'pass'; m.passTo = mate;
        }
        if (!m.plan && pressured && !mate && mates.length && Math.random() < 0.3) { m.plan = 'lobpass'; m.passTo = mates.find((q) => !q.inBox && !q.grounded) || null; }
        // run line: to the edge of their box, into the middle
        m.tx = gx - sgn * (CREASE_R + 2.2); m.tz = clamp(p.pos.z * 0.5, -4, 4);
      }
      let dx = m.tx - p.pos.x, dz = m.tz - p.pos.z;
      // boxed in with no out: square up to the presser and brace
      if (near && nd < 3 && !m.plan && near.tackleCD <= 0 && Math.random() < D.smart) {
        const fx = near.pos.x - p.pos.x, fz = near.pos.z - p.pos.z, fl = Math.hypot(fx, fz) || 1;
        out.mx = fx / fl * 0.3; out.mz = fz / fl * 0.3; out.sprint = false; out.aimLat = m.aimLat; out.noBend = m.noBend;
        return out;
      }
      // avoidance
      for (const o of g.opponents(p)) {
        if (o.grounded || o.inBox) continue;
        const ox = p.pos.x - o.pos.x, oz = p.pos.z - o.pos.z, d = Math.hypot(ox, oz);
        if (d < 5.5) { const w = (5.5 - d) / 5.5 * 9; dz += (oz / (d || 1)) * w + (Math.abs(oz) < 0.5 ? (p.pos.z > 0 ? -1 : 1) * w : 0); dx += (ox / (d || 1)) * w * 0.4; }
      }
      const l = Math.hypot(dx, dz) || 1; out.mx = dx / l; out.mz = dz / l;
      out.sprint = p.stamina > 35 && !pressured ? true : p.stamina > 55;
      const toward = (tx, tz) => { const ax = tx - p.pos.x, az = tz - p.pos.z, al = Math.hypot(ax, az) || 1; out.mx = ax / al; out.mz = az / al; };
      if (m.plan === 'drive') { out.shootDown = true; toward(gx, 0); m.plan = null; }
      else if (m.plan === 'lob') { out.lobDown = true; m.plan = null; toward(gx, 0); }
      else if (m.plan === 'pass') { out.passDown = true; out.passHeld = false; m.plan = null; if (m.passTo) toward(m.passTo.pos.x, m.passTo.pos.z); else out.mx = out.mz = 0; }
      else if (m.plan === 'lobpass') { m.passHold = 0.3; m.plan = null; out.passDown = true; out.passHeld = true; if (m.passTo) toward(m.passTo.pos.x, m.passTo.pos.z); }
      if (m.passHold > 0) { m.passHold -= dt; out.passHeld = m.passHold > 0; if (m.passTo) toward(m.passTo.pos.x, m.passTo.pos.z); }
      out.aimLat = m.aimLat; out.noBend = m.noBend; out.aimHigh = m.aimHigh;
      return out;
    }
    m.passHold = 0;

    // ---- keeping goal ----
    if (P.home === p) {
      if (p.inBox) {
        // sweep: a loose ball just outside the box with nobody nearer
        const bt = this.ballTarget(p), dB = Math.hypot(bt.x - p.pos.x, bt.z - p.pos.z);
        const outside = !holder && !g.inCrease(bt.x, bt.z, 0) && Math.hypot(bt.x - ogx, bt.z) < CREASE_R + 3 && b.pos.y < 2.4;
        const nearestOther = Math.min(...g.players.filter((q) => q !== p && !q.grounded).map((q) => Math.hypot(bt.x - q.pos.x, bt.z - q.pos.z)));
        if (outside && dB + 1.5 < nearestOther && T.order !== 'hold') {
          m.role = 'sweep'; return this.go(p, out, bt.x, bt.z, true);
        }
        m.role = 'keep'; return g.keeperThink(p, dt);
      }
      // get back in there
      m.role = 'drop';
      const tz = clamp(b.pos.z * 0.15, -1.5, 1.5);
      if (T.gk && T.gk !== p) { return this.go(p, out, ogx + sgn * (CREASE_R + 1.2), tz, true); }
      return this.go(p, out, ogx + sgn * 1.2, tz, true);
    }
    if (p.inBox && T.gk === p && P.home !== p && !(holder && holder.team === p.team)) {
      // in the box but not on keeping duty: a shot coming in still gets stopped
      if (b.shot && b.throwTeam !== p.team) { m.role = 'keep'; return g.keeperThink(p, dt); }
    }

    // ---- roles ----
    const ownBall = holder && holder.team === p.team;
    const oppBall = holder && holder.team !== p.team;
    const field = mates.filter((q) => q !== P.home && !q.inBox);   // teammates out in the field
    let tx = p.pos.x, tz = p.pos.z, sprint = false;

    if (P.safety === p && ownBall) {
      // last one back: sit in front of our box, ready to drop in
      m.role = 'safety';
      tx = ogx + sgn * (CREASE_R + 7); tz = clamp(b.pos.z * 0.3, -4, 4);
      sprint = Math.hypot(tx - p.pos.x, tz - p.pos.z) > 8;
    } else if (ownBall) {
      m.role = 'support';
      // spread around the carrier: one each side, ahead of the ball
      const sup = [p, ...field.filter((q) => q !== holder && !q.human)].sort((a, q) => a.slot - q.slot);
      const idx = sup.indexOf(p), n = sup.length;
      const lane = n > 1 ? (idx === 0 ? -1 : 1) : (holder.pos.z > 0 ? -1 : 1);
      tx = clamp(holder.pos.x + sgn * (n > 1 && idx === 1 ? 4.5 : 7.5), -HALF_L + 4, HALF_L - 4);
      if (sgn * (tx - gx) > -(CREASE_R + 1.5)) tx = gx - sgn * (CREASE_R + 1.5);
      tz = lane * (n > 1 ? 5.5 : 4.5) + holder.pos.z * 0.2;
      if (holder.inBox) { tx = holder.pos.x + sgn * (10 + idx * 4); tz = lane * 6; }
      const { o: no, d: nd } = this.nearestOpp(p, tx, tz);
      if (no && nd < 3) tz += (tz - no.pos.z) > 0 ? 2.5 : -2.5;
      sprint = Math.hypot(tx - p.pos.x, tz - p.pos.z) > 6 && p.stamina > 45;
      // screen: flatten whoever is chasing the carrier
      if (replan && !holder.inBox) {
        for (const o of g.opponents(p)) {
          if (o.grounded || !o.tackleable) continue;
          const dOp = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
          if (p.tackleCD <= 0 && dOp < 2.3 && Math.hypot(o.pos.x - holder.pos.x, o.pos.z - holder.pos.z) < 3.5 && Math.random() < D.smart * 0.3) {
            p.facing = Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z); out.tackleDown = true; break;
          }
        }
      }
    } else if (b.intended === p && !holder) {
      m.role = 'receive';
      const t = this.ballTarget(p); tx = t.x; tz = t.z; sprint = true;
      const dg = Math.hypot(gx - p.pos.x, p.pos.z);
      if (!m.armed && dg < 15 && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 6 && Math.random() < D.express && this.laneClear(p, gx, 0, null, 0.8)) {
        m.armed = true; out.shootDown = true; m.aimLat = 0; m.noBend = true;
      }
    } else if (oppBall && holder.inBox) {
      // their keeper has it: pick up a man and stay goal-side of him
      m.armed = false; m.role = 'mark';
      const taken = new Set(field.map((q) => q.ai && q.ai.role === 'mark' && q.ai.mark).filter(Boolean));
      let tgt = null, bd = 1e9;
      for (const o of g.opponents(p)) { if (o.inBox || taken.has(o)) continue; const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z); if (d < bd) { bd = d; tgt = o; } }
      m.mark = tgt;
      if (tgt) { tx = tgt.pos.x + (ogx - tgt.pos.x) * 0.15; tz = tgt.pos.z + (0 - tgt.pos.z) * 0.15; sprint = bd > 5; }
    } else if (oppBall) {
      m.armed = false;
      // presser = closest outfielder to the carrier (people count too)
      const dMe = Math.hypot(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z);
      const closer = field.some((q) => !q.grounded && Math.hypot(holder.pos.x - q.pos.x, holder.pos.z - q.pos.z) < dMe - 0.3);
      if (!closer) {
        m.role = 'press';
        const lead = clamp(dMe / 14, 0.1, 0.45);
        tx = holder.pos.x + holder.vel.x * lead; tz = holder.pos.z + holder.vel.z * lead;
        // get goal-side if we're behind
        if (sgn * (p.pos.x - holder.pos.x) > 1.5 && dMe > 3) tx = holder.pos.x - sgn * 1.2;
        sprint = dMe > 3 && p.stamina > 25;
        const ang = Math.atan2(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z);
        const facingErr = Math.abs(Math.atan2(Math.sin(ang - p.facing), Math.cos(ang - p.facing)));
        if (!m.wantTackle && holder.state !== 'spin' && p.tackleCD <= 0 && holder.secureT <= 0.1) {
          if (dMe < 2.4 && facingErr < 0.5) { m.wantTackle = true; m.tackleAt = Math.random() < D.tackle ? rand(0.02, 0.1) : rand(0.25, 0.6); }
          else if (dMe > 3 && dMe < 5.2 && p.sprinting && p.stamina > 30 && facingErr < 0.35 && Math.random() < D.dive * dt * 6) { out.tackleDown = true; out.sprint = true; }
        }
      } else {
        m.role = 'guard';
        // mark the most dangerous attacker who isn't the carrier
        const others = g.opponents(p).filter((o) => o !== holder && !o.inBox && !o.grounded);
        const taken = new Set(field.map((q) => q.ai && q.ai.role === 'guard' && q.ai.mark).filter(Boolean));
        let tgt = null, bd = 1e9;
        for (const o of others) { if (taken.has(o)) continue; const d = Math.hypot(ogx - o.pos.x, o.pos.z); if (d < bd) { bd = d; tgt = o; } }
        m.mark = tgt;
        const og = Math.hypot(ogx - holder.pos.x, holder.pos.z);
        if (tgt && bd < 15 && og > 10) {
          tx = tgt.pos.x + (ogx - tgt.pos.x) * 0.25; tz = tgt.pos.z * 0.75;
        } else {
          const ang = Math.atan2(holder.pos.z, holder.pos.x - ogx);
          const r = CREASE_R + 0.7; tx = ogx + Math.cos(ang) * r; tz = Math.sin(ang) * r;
          if (Math.abs(tx) > HALF_L - 0.6) tx = Math.sign(tx) * (HALF_L - 0.6);
        }
        // step up if the carrier is right on top of us
        if (Math.hypot(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z) < 2.3 && !m.wantTackle && p.tackleCD <= 0 && holder.secureT <= 0.1 && replan && Math.random() < D.tackle * 0.5) { m.wantTackle = true; m.tackleAt = rand(0.05, 0.25); }
        sprint = Math.hypot(tx - p.pos.x, tz - p.pos.z) > 5;
      }
    } else {
      // loose ball (or in flight)
      m.armed = false;
      const myT = this.ballTarget(p);
      const dMe = Math.hypot(myT.x - p.pos.x, myT.z - p.pos.z);
      let dBest = 1e9;
      for (const q of field) { if (q.grounded) continue; const t = this.ballTarget(q); dBest = Math.min(dBest, Math.hypot(t.x - q.pos.x, t.z - q.pos.z) - (q.human ? 3 : 0)); }
      // a shot coming at our goal: get in the way
      const shotIn = b.shot && b.throwTeam !== p.team && Math.sign(b.vel.x) === Math.sign(ogx) && b.speed() > 12;
      const boxEnd = g.inCrease(myT.x, myT.z, 0.3);
      if (shotIn && Math.abs(p.pos.x - ogx) < CREASE_R + 5 && Math.sign(ogx) * (b.pos.x - p.pos.x) < 0) {
        // step into the line of the shot, just outside the box
        const bx = ogx - Math.sign(ogx) * (CREASE_R + 0.4);
        const t = (bx - b.pos.x) / (b.vel.x || 1e-3);
        const zi = clamp(b.pos.z + b.vel.z * Math.max(0, t), -HALF_W + 1, HALF_W - 1);
        tx = bx; tz = zi; sprint = true; m.role = 'block';
      } else if (boxEnd && boxEnd !== Math.sign(ogx)) {
        // in their box: wait at the edge for the spill
        m.role = 'wait';
        const cx = boxEnd * HALF_L, a = Math.atan2(myT.z, myT.x - cx);
        tx = cx + Math.cos(a) * (CREASE_R + 1.2); tz = Math.sin(a) * (CREASE_R + 1.2);
        if (p.slot === 1) { tz += tz > 0 ? -4 : 4; tx -= boxEnd * 3; }
      } else if (boxEnd && T.gk && T.gk !== p) {
        // our box, our keeper's ball: give them room
        m.role = 'wait';
        const cx = boxEnd * HALF_L, a = Math.atan2(myT.z, myT.x - cx);
        tx = cx + Math.cos(a) * (CREASE_R + 2.5); tz = Math.sin(a) * (CREASE_R + 2.5);
      } else if (dMe <= dBest + 1) {
        m.role = 'chase'; tx = myT.x; tz = myT.z; sprint = true;
        // someone else about to take it: hit them
        const { o, d } = this.nearestOpp(p, b.pos.x, b.pos.z);
        if (o && o.tackleable && d < 1.4 && p.tackleCD <= 0 && Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) < 2.2 && replan && Math.random() < D.tackle * 0.35) {
          p.facing = Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z); out.tackleDown = true;
        }
      } else {
        m.role = 'cover';
        const ahead = sgn * (b.pos.x - p.pos.x) > 0;
        tx = ahead ? b.pos.x - sgn * 6 : ogx + (b.pos.x - ogx) * 0.45; tz = b.pos.z * 0.4 + (p.slot % 2 ? 3 : -3);
        if (Math.hypot(tx - ogx, tz) < CREASE_R + 0.4) { const a = Math.atan2(tz, tx - ogx); tx = ogx + Math.cos(a) * (CREASE_R + 0.6); tz = Math.sin(a) * (CREASE_R + 0.6); }
        sprint = Math.hypot(tx - p.pos.x, tz - p.pos.z) > 7;
      }
      // intercept an opponent pass that comes near
      if (b.kind === 'pass' && b.throwTeam !== p.team && b.throwTeam >= 0) {
        const t = this.ballTarget(p);
        if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 5) { tx = t.x; tz = t.z; sprint = true; }
      }
    }

    // timed tackle
    if (m.wantTackle) {
      m.tackleAt -= dt;
      if (m.tackleAt <= 0) {
        m.wantTackle = false;
        const tgt = holder && holder.team !== p.team ? holder : null;
        if (tgt && tgt.tackleable && tgt.state !== 'spin' && Math.hypot(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z) < 3) {
          p.facing = Math.atan2(tgt.pos.x + tgt.vel.x * 0.1 - p.pos.x, tgt.pos.z + tgt.vel.z * 0.1 - p.pos.z);
          out.tackleDown = true;
        }
      }
    }
    // out of the box when we're not keeping (unless the ball is ours in there)
    if (p.inBox && !(holder === p)) { const a = Math.atan2(p.pos.z, p.pos.x - ogx); if (Math.hypot(tx - ogx, tz) < CREASE_R + 0.5) { tx = ogx + Math.cos(a) * (CREASE_R + 1); tz = Math.sin(a) * (CREASE_R + 1); } }
    this.go(p, out, tx, tz, sprint);
    if (out.tackleDown) { out.mx = Math.sin(p.facing); out.mz = Math.cos(p.facing); }
    return out;
  }

  go(p, out, tx, tz, sprint) {
    const dx = tx - p.pos.x, dz = tz - p.pos.z, l = Math.hypot(dx, dz);
    if (l > 0.25) { const k = Math.min(1, l / 1.2); out.mx = dx / l * k; out.mz = dz / l * k; }
    out.sprint = out.sprint || (sprint && p.stamina > 20);
    return out;
  }
}
