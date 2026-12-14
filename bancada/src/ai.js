import * as THREE from 'three';
import { HALF_L, HALF_W, GRAV, RUN, CREASE_R, GOAL, CARRY_H, clamp, rand, goalX, ownGoalX } from './consts.js';

const DIFF = [
  { react: 0.34, tackle: 0.45, aim: 1.35, spin: 0.2, dive: 0.15, express: 0.25, lob: 0.25, smart: 0.4 },
  { react: 0.2, tackle: 0.72, aim: 1.0, spin: 0.45, dive: 0.35, express: 0.6, lob: 0.45, smart: 0.75 },
  { react: 0.12, tackle: 0.9, aim: 0.82, spin: 0.75, dive: 0.5, express: 0.9, lob: 0.6, smart: 1 },
];

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export class AI {
  constructor(game, diff) {
    this.g = game; this.d = DIFF[diff] || DIFF[1]; this.aimMul = this.d.aim;
  }

  mem(p) {
    if (!p.ai) p.ai = { next: 0, tx: p.pos.x, tz: p.pos.z, sprint: false, charge: 0, chargeKind: null, passHold: 0, aimLat: 0, noBend: true, tackleAt: 0, wantTackle: false, armed: false, swapAt: 0, role: '' };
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

  markOf(p) { return p.ai && p.ai.role === 'mark' ? p.ai.mark : null; }

  think(p, dt) {
    const g = this.g, b = g.ball, m = this.mem(p), D = this.d;
    const out = { mx: 0, mz: 0, sprint: false, aimLat: m.aimLat, noBend: m.noBend };
    if (!p.canAct && p.state !== 'bump') { return out; }
    m.next -= dt;
    const mate = g.mate(p);
    const sgn = Math.sign(goalX(p.team));
    const gx = goalX(p.team), ogx = ownGoalX(p.team);
    const holder = b.holder;
    const replan = m.next <= 0;
    if (replan) m.next = D.react * rand(0.7, 1.3);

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
      // incoming tackle? spin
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
        const keeper = g.teams[1 - p.team].keeper;
        const kOff = keeper && !keeper.grounded ? Math.abs(keeper.pos.x - gx) : 0; // how far the keeper has come off the line
        const kDown = !keeper || keeper.grounded || keeper.state === 'dive';
        const mateOpen = mate && !mate.grounded && mate.state !== 'stumble' && this.nearestOpp(mate).d > 3.8;
        const mateAhead = mate && sgn * (mate.pos.x - p.pos.x) > 2.5;
        const lead = mate ? Math.hypot(mate.pos.x - p.pos.x, mate.pos.z - p.pos.z) / 19 : 0;
        const mateLane = mate && this.laneClear(p, mate.pos.x + mate.vel.x * lead, mate.pos.z + mate.vel.z * lead, null, 1.9) && this.laneClear(p, mate.pos.x, mate.pos.z, null, 1.6);
        const mateCalled = mate && mate.human && mate.callT > 0;
        // a mate better placed for a one-timer: give it to them
        const mateDist = mate ? Math.hypot(gx - mate.pos.x, mate.pos.z) : 99;
        const oneTwo = mate && mateOpen && mateLane && mateDist < dist - 2 && mateDist < 12 && Math.random() < D.express * 0.7;
        // shooting: closer and more central is better; the keeper decides where
        const angleOK = Math.abs(p.pos.z) < dist * 0.9;
        if (!oneTwo && (dist < 12.5 || (dist < 17 && (pressured || kDown || Math.random() < 0.25))) && (angleOK || dist < 7)) {
          const lobOK = dist < 13 && dist > 5 && nd > 2.0 && ((kOff > 1.3 && Math.random() < D.lob + (kOff - 1.3) * 0.4) || (keeper && keeper.grounded && Math.random() < D.lob + 0.3));
          if (lobOK) { m.plan = 'lob'; m.aimLat = clamp(-(keeper ? keeper.pos.z : 0) * 0.6, -1, 1); }
          else {
            // go away from the keeper, top corner if we can
            const side = keeper ? (keeper.pos.z > 0.2 ? -1 : keeper.pos.z < -0.2 ? 1 : (Math.random() < 0.5 ? -1 : 1)) : (Math.random() < 0.5 ? -1 : 1);
            const zt = side * (GOAL.halfW - 0.7);
            const clear = this.laneClear(p, gx, zt, null, 0.9);
            if (clear || dist < 8 || pressured || Math.random() < 0.3) {
              m.plan = 'drive';
              m.aimLat = clamp((zt - p.pos.z * 0.2) / 1.95, -1, 1); m.noBend = true; m.aimHigh = Math.random() < D.smart * 0.6 ? 0.55 : 0;
              // a blocker standing in the lane: swing it round
              if (!clear && dist > 8 && Math.random() < D.smart) {
                const blk = g.opponents(p).find((o) => segDist(o.pos.x, o.pos.z, p.pos.x, p.pos.z, gx, zt) < 1.2);
                if (blk) { m.aimLat = blk.pos.z > p.pos.z ? 1 : -1; m.noBend = false; }
              }
              // a bender from range bends round the keeper as well
              if (m.noBend && dist > 9 && Math.random() < D.smart * 0.3) { m.aimLat = -side; m.noBend = false; }
              m.charge = clamp(0.25 + (dist / 17) * 0.6 + rand(-0.1, 0.15), 0.15, 0.85);
            }
          }
        }
        // passing
        if (!m.plan && mate && mateLane && (oneTwo || mateCalled || (pressured && mateOpen) || (mateAhead && mateOpen && Math.random() < 0.55 * D.smart + 0.2) || p.stamina < 22)) {
          m.plan = 'pass';
        }
        if (!m.plan && pressured && mate && !mateLane && Math.random() < 0.3) m.plan = 'lobpass';
        // run line: to the edge of the keeper's area, into the middle
        let tx = gx - sgn * (CREASE_R + 2.2), tz = clamp(p.pos.z * 0.5, -4, 4);
        m.tx = tx; m.tz = tz;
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
        if (o.grounded) continue;
        const ox = p.pos.x - o.pos.x, oz = p.pos.z - o.pos.z, d = Math.hypot(ox, oz);
        if (d < 5.5) { const w = (5.5 - d) / 5.5 * 9; dz += (oz / (d || 1)) * w + (Math.abs(oz) < 0.5 ? (p.pos.z > 0 ? -1 : 1) * w : 0); dx += (ox / (d || 1)) * w * 0.4; }
      }
      const l = Math.hypot(dx, dz) || 1; out.mx = dx / l; out.mz = dz / l;
      out.sprint = p.stamina > 35 && !pressured ? true : p.stamina > 55;
      if (m.plan === 'drive') { out.shootDown = true; out.mx = (gx - p.pos.x); out.mz = -p.pos.z; const l2 = Math.hypot(out.mx, out.mz) || 1; out.mx /= l2; out.mz /= l2; m.plan = null; }
      else if (m.plan === 'lob') { out.lobDown = true; m.plan = null; out.mx = (gx - p.pos.x); out.mz = -p.pos.z; const l2 = Math.hypot(out.mx, out.mz) || 1; out.mx /= l2; out.mz /= l2; }
      else if (m.plan === 'pass') { out.passDown = true; out.passHeld = false; m.plan = null; out.mx = out.mz = 0; }
      else if (m.plan === 'lobpass') { m.passHold = 0.3; m.plan = null; out.passDown = true; out.passHeld = true; }
      if (m.passHold > 0) { m.passHold -= dt; out.passHeld = m.passHold > 0; out.mx = out.mz = 0; }
      out.aimLat = m.aimLat; out.noBend = m.noBend; out.aimHigh = m.aimHigh;
      return out;
    }
    m.passHold = 0;

    // ---- roles ----
    const ownBall = holder && holder.team === p.team;
    const oppBall = holder && holder.team !== p.team;
    let tx = p.pos.x, tz = p.pos.z, sprint = false;

    if (ownBall) {
      m.role = 'support';
      // get ahead of the carrier on the other side, stay open
      tx = clamp(holder.pos.x + sgn * 7.5, -HALF_L + 4, HALF_L - 4);
      if (sgn * (tx - gx) > -(CREASE_R + 1.5)) tx = gx - sgn * (CREASE_R + 1.5);
      tz = holder.pos.z > 0 ? -4.5 : 4.5;
      if (holder.keeper) { tx = holder.pos.x + sgn * 12; tz = p.slot ? 6 : -6; }
      const { o: no, d: nd } = this.nearestOpp(p, tx, tz);
      if (no && nd < 3) tz += (tz - no.pos.z) > 0 ? 2.5 : -2.5;
      sprint = Math.hypot(tx - p.pos.x, tz - p.pos.z) > 6 && p.stamina > 45;
      // screen: flatten whoever is chasing the carrier
      if (replan) {
        for (const o of g.opponents(p)) {
          if (o.grounded) continue;
          const dOp = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
          if (!holder.keeper && p.tackleCD <= 0 && dOp < 2.3 && Math.hypot(o.pos.x - holder.pos.x, o.pos.z - holder.pos.z) < 3.5 && Math.random() < D.smart * 0.3) {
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
    } else if (oppBall && holder.keeper) {
      // their keeper has it: pick up a man and stay goal-side of him
      m.armed = false; m.role = 'mark';
      const opp = g.opponents(p); const other = mate ? (this.markOf(mate) || null) : null;
      let tgt = null, bd = 1e9;
      for (const o of opp) { if (o === other) continue; const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z); if (d < bd) { bd = d; tgt = o; } }
      m.mark = tgt;
      if (tgt) { tx = tgt.pos.x + (ogx - tgt.pos.x) * 0.15; tz = tgt.pos.z + (0 - tgt.pos.z) * 0.15; sprint = bd > 5; }
    } else if (oppBall) {
      m.armed = false;
      const pressers = g.teams[p.team].players.filter((q) => !q.grounded);
      // presser = closest to the carrier
      const dMe = Math.hypot(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z);
      const dMate = mate && !mate.grounded ? Math.hypot(holder.pos.x - mate.pos.x, holder.pos.z - mate.pos.z) : 1e9;
      const amPresser = dMe <= dMate || pressers.length < 2;
      if (amPresser) {
        m.role = 'press';
        const lead = clamp(dMe / 14, 0.1, 0.45);
        tx = holder.pos.x + holder.vel.x * lead; tz = holder.pos.z + holder.vel.z * lead;
        // get goal-side if we're behind
        if (sgn * (p.pos.x - holder.pos.x) > 1.5 && dMe > 3) tx = holder.pos.x - sgn * 1.2;
        sprint = dMe > 3 && p.stamina > 25;
        const facingErr = Math.abs(Math.atan2(Math.sin(Math.atan2(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z) - p.facing), Math.cos(Math.atan2(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z) - p.facing)));
        if (!m.wantTackle && holder.state !== 'spin' && p.tackleCD <= 0 && holder.secureT <= 0.1) {
          if (dMe < 2.4 && facingErr < 0.5) { m.wantTackle = true; m.tackleAt = Math.random() < D.tackle ? rand(0.02, 0.1) : rand(0.25, 0.6); }
          else if (dMe > 3 && dMe < 5.2 && p.sprinting && p.stamina > 30 && facingErr < 0.35 && Math.random() < D.dive * dt * 6) { out.tackleDown = true; out.sprint = true; }
        }
      } else {
        m.role = 'guard';
        // mark the other attacker if they're dangerous, else hold the slot
        const other = g.mate(holder);
        const og = Math.hypot(ogx - holder.pos.x, holder.pos.z);
        if (other && !other.grounded && Math.hypot(ogx - other.pos.x, other.pos.z) < 13 && og > 12) {
          tx = other.pos.x + (ogx - other.pos.x) * 0.25; tz = other.pos.z * 0.75;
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
      let dMate = 1e9;
      if (mate && !mate.grounded) { const mt = this.ballTarget(mate); dMate = Math.hypot(mt.x - mate.pos.x, mt.z - mate.pos.z); }
      // a shot coming at our slot: get in the way
      const shotIn = b.shot && b.throwTeam !== p.team && Math.sign(b.vel.x) === Math.sign(ogx) && b.speed() > 12;
      if (shotIn && Math.abs(p.pos.x - ogx) < CREASE_R + 5 && Math.sign(ogx) * (b.pos.x - p.pos.x) < 0) {
        // step into the line of the shot, just outside the keeper's area
        const bx = ogx - Math.sign(ogx) * (CREASE_R + 0.4);
        const t = (bx - b.pos.x) / (b.vel.x || 1e-3);
        const zi = clamp(b.pos.z + b.vel.z * Math.max(0, t), -HALF_W + 1, HALF_W - 1);
        tx = bx; tz = zi; sprint = true; m.role = 'block';
      } else if (g.inCrease(myT.x, myT.z, 0.3)) {
        // the keeper's ball: wait at the edge of the area
        m.role = 'wait';
        const s = g.inCrease(myT.x, myT.z, 0.3), cx = s * HALF_L, a = Math.atan2(myT.z, myT.x - cx);
        const r = CREASE_R + (s === Math.sign(ogx) ? 2.5 : 1.2);
        tx = cx + Math.cos(a) * r; tz = Math.sin(a) * r;
        if (s !== Math.sign(ogx) && p.slot === 1) { tz += tz > 0 ? -4 : 4; tx -= s * 3; }
      } else if (dMe <= dMate + 1 || (mate && mate.human && dMate > dMe - 3)) {
        m.role = 'chase'; tx = myT.x; tz = myT.z; sprint = true;
        // someone else about to take it: hit them
        const { o, d } = this.nearestOpp(p, b.pos.x, b.pos.z);
        if (o && d < 1.4 && p.tackleCD <= 0 && Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) < 2.2 && replan && Math.random() < D.tackle * 0.35) {
          p.facing = Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z); out.tackleDown = true;
        }
      } else {
        m.role = 'cover';
        tx = ogx + (b.pos.x - ogx) * 0.38; tz = b.pos.z * 0.4;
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
        if (tgt && tgt.state !== 'spin' && Math.hypot(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z) < 3) {
          p.facing = Math.atan2(tgt.pos.x + tgt.vel.x * 0.1 - p.pos.x, tgt.pos.z + tgt.vel.z * 0.1 - p.pos.z);
          out.tackleDown = true;
        }
      }
    }

    let dx = tx - p.pos.x, dz = tz - p.pos.z; const l = Math.hypot(dx, dz);
    if (l > 0.25) { const k = Math.min(1, l / 1.2); out.mx = dx / l * k; out.mz = dz / l * k; }
    out.sprint = out.sprint || (sprint && p.stamina > 20);
    if (out.tackleDown) { out.mx = Math.sin(p.facing); out.mz = Math.cos(p.facing); }
    return out;
  }
}
