import * as THREE from 'three';
import { TEAM_COLORS } from './consts.js';

const hex = (c) => '#' + c.toString(16).padStart(6, '0');

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(camera) {
    this.camera = camera;
    this.tagsEl = $('tags'); this.tags = new Map();
    this.cMain = $('calloutMain'); this.cSub = $('calloutSub');
    this.tickerEl = $('ticker'); this.cdEl = $('countdown');
    this.s = [$('s0'), $('s1')]; this.clockEl = $('clock'); this.periodEl = $('period');
    // stomp meters under the board: the stand gets going on big plays
    const board = $('board');
    this.meters = [0, 1].map((t) => {
      const el = document.createElement('div'); el.className = 'meter m' + t;
      el.innerHTML = '<i></i><span>STOMP</span>';
      el.style.cssText = `position:absolute;top:100%;${t ? 'right:0' : 'left:0'};width:42%;height:8px;margin-top:4px;background:rgba(0,0,0,.6);border:1px solid #444;`;
      el.querySelector('i').style.cssText = `display:block;height:100%;width:0;background:${hex(TEAM_COLORS[t])};transition:width .2s;`;
      el.querySelector('span').style.cssText = `position:absolute;${t ? 'right' : 'left'}:0;top:9px;font:500 9px var(--mono);letter-spacing:.2em;color:#8d97a0;`;
      board.appendChild(el); return el;
    });
    board.style.position = 'absolute';
    this.v = new THREE.Vector3();
    this.cTimer = 0;
    this.ordersEl = $('orders'); this.gkHint = $('gkhint');
  }

  reset() { this.tagsEl.innerHTML = ''; this.tags.clear(); if (this.ordersEl) this.ordersEl.textContent = ''; if (this.gkHint) this.gkHint.classList.remove('on'); this.tickerEl.innerHTML = ''; this.cMain.className = ''; this.cSub.className = ''; this.cdEl.textContent = ''; }

  callout(main, sub = '', color = '#fff', long = false, impact = false) {
    const m = this.cMain, s = this.cSub;
    m.className = ''; s.className = ''; void m.offsetWidth;
    m.parentElement.classList.toggle('impact', impact);
    m.textContent = main;
    m.parentElement.classList.toggle('big', long);
    if (long) { m.style.color = color; m.style.webkitTextStrokeColor = ''; m.style.textShadow = `6px 6px 0 rgba(0,0,0,.55), 0 0 40px ${color}55`; }
    else { m.style.color = color; m.style.webkitTextStrokeColor = color; m.style.textShadow = 'none'; }
    s.textContent = sub;
    m.className = 'show' + (long ? ' long' : impact ? ' slam' : ' hollow'); if (sub) s.className = 'show';
    if (impact) { m.style.color = '#fff'; m.style.webkitTextStrokeColor = color; m.style.textShadow = `0 0 0 ${color}, 5px 5px 0 ${color}, 10px 10px 0 rgba(0,0,0,.6)`; }
  }
  ticker(text, team = -1) {
    const d = document.createElement('div'); d.textContent = text; if (team >= 0) d.className = 't' + team;
    this.tickerEl.prepend(d); setTimeout(() => d.remove(), 4000);
    while (this.tickerEl.children.length > 5) this.tickerEl.lastChild.remove();
  }
  countdown(t, go = false) {
    this.cdEl.textContent = t; this.cdEl.style.color = go ? '#f2d230' : '#fff';
    this.cdClear = go ? 0.7 : 0;
  }
  tick(dt) { if (this.cdClear > 0) { this.cdClear -= dt; if (this.cdClear <= 0) this.cdEl.textContent = ''; } }
  scorePop(t) { const e = this.s[t]; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); }

  tagFor(p) {
    let t = this.tags.get(p);
    if (!t) {
      const el = document.createElement('div'); el.className = `ptag t${p.team}` + (p.human ? '' : ' cpu');
      el.innerHTML = `<div class="sh"></div><div class="nm">${p.name}</div><div class="ch"><i></i></div><div class="st"><i></i></div>`;
      this.tagsEl.appendChild(el);
      t = { el, st: el.querySelector('.st'), sti: el.querySelector('.st i'), ch: el.querySelector('.ch'), chi: el.querySelector('.ch i'), nm: el.querySelector('.nm'), sh: el.querySelector('.sh'), shT: 0, gk: false };
      this.tags.set(p, t);
    }
    return t;
  }

  // a speech bubble over a player
  shout(p, text) { const t = this.tagFor(p); t.sh.textContent = text; t.shT = 1.8; t.sh.classList.add('on'); }

  updateHUD(m, dt = 0) {
    this.tick(dt);
    // orders and keeper hint for the people playing
    const hum = m.humans || [];
    if (this.ordersEl) {
      const teams = [...new Set(hum.map((p) => p.team))];
      const oh = teams.map((t) => { const o = m.teams[t].order; return `<span class="t${t}">${o === 'hold' ? 'STAY BACK' : o === 'push' ? 'PUSH UP' : 'AUTO'}</span>`; }).join('');
      if (oh !== this._oh) { this._oh = oh; this.ordersEl.innerHTML = oh; }
    }
    if (this.gkHint) {
      const k = hum.find((p) => p.inBox);
      this.gkHint.classList.toggle('on', !!k && m.state === 'play');
      if (k) {
        const left = k.hasBall ? Math.max(0, Math.ceil(6 - (k.boxHoldT || 0))) : 0;
        const gh = k.hasBall ? `<b>IN GOAL</b> PASS throw · LOB punt · ${left}s` : `<b>IN GOAL</b> SHOOT catch · LOB leap · TACKLE dive`;
        if (gh !== this._gh) { this._gh = gh; this.gkHint.innerHTML = gh; }
      }
    }
    this.s[0].textContent = m.teams[0].score; this.s[1].textContent = m.teams[1].score;
    const c = Math.max(0, m.clock); const mm = Math.floor(c / 60), ss = Math.floor(c % 60);
    this.clockEl.textContent = m.overtime ? 'OT' : `${mm}:${String(ss).padStart(2, '0')}`;
    this.clockEl.classList.toggle('low', !m.overtime && c < 20);
    this.periodEl.textContent = m.overtime ? 'SUDDEN DEATH' : m.opts.cap ? `FIRST TO ${m.opts.cap}` : '';
    for (let t = 0; t < 2; t++) {
      const full = m.teams[t].meter >= 100;
      this.meters[t].querySelector('i').style.width = m.teams[t].meter + '%';
      this.meters[t].querySelector('i').style.boxShadow = full ? '0 0 10px #ff3020' : 'none';
      this.meters[t].querySelector('span').textContent = full ? 'STOMP SHOT READY' : 'STOMP';
      this.meters[t].querySelector('span').style.color = full ? '#ff6040' : '#8d97a0';
    }
    const W = innerWidth, H = innerHeight;
    for (const p of m.everyone) {
      const t = this.tagFor(p);
      this.v.set(p.pos.x, (p.grounded ? 1.3 : 2.55) + p.y, p.pos.z).project(this.camera);
      t.el.style.visibility = this.v.z > 1 ? 'hidden' : '';
      const x = (this.v.x * 0.5 + 0.5) * W, y = (-this.v.y * 0.5 + 0.5) * H;
      t.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      t.el.style.left = '0'; t.el.style.top = '0';
      t.sti.style.width = p.stamina + '%'; t.st.classList.toggle('low', p.winded);
      const showCh = p.charging === 'drive' || p.charging === 'lob';
      t.ch.classList.toggle('on', showCh); if (showCh) t.chi.style.width = Math.min(100, p.charge * 100) + '%';
      t.nm.textContent = p.callT > 0 && !p.hasBall ? p.name + ' !' : p.name;
      if (t.gk !== p.inBox) { t.gk = p.inBox; t.el.classList.toggle('gk', p.inBox); }
      if (t.shT > 0) { t.shT -= dt; if (t.shT <= 0) t.sh.classList.remove('on'); }
    }
  }
}
