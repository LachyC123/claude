// DOM menus, lobby, HUD and end screen.
import { OPS, OP_IDS, TEAM_NAMES, type OpId } from '../shared/ops';
import { SPEC, type RoomState, type ServerInfo } from '../shared/protocol';
import { saveSettings, settings } from './settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const OP_ICON: Record<OpId, string> = { riptide: '🌊', clank: '🪙' };
const AB_ICON: Record<OpId, [string, string]> = { riptide: ['〰️', '🌊'], clank: ['🔔', '⚪'] };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface UiHooks {
  create(name: string): void; join(name: string, code: string): void;
  lobby(m: { team?: number; op?: OpId }): void; setDifficulty(d: number): void;
  start(): void; rematch(swap: boolean): void; toLobby(): void; leave(): void;
  resume(): void; settingsChanged(): void; click(): void;
}

export class Ui {
  private screens = ['menu', 'lobby', 'pause', 'end'];
  private bannerT = 0; private toastT = 0;
  private hpSeg = 0;
  myId = 0;
  room: RoomState | null = null;
  info: ServerInfo | null = null;

  constructor(private h: UiHooks) {
    const name = $<HTMLInputElement>('name');
    name.value = settings.name || 'Player' + ((Math.random() * 90 + 10) | 0);
    const nm = () => { settings.name = name.value.trim() || 'Player'; saveSettings(); return settings.name; };
    $('btnCreate').onclick = () => { h.click(); h.create(nm()); };
    const code = $<HTMLInputElement>('code');
    const q = new URLSearchParams(location.search).get('room');
    if (q) code.value = q.toUpperCase().slice(0, 4);
    $('btnJoin').onclick = () => { h.click(); if (code.value.trim().length === 4) h.join(nm(), code.value.trim().toUpperCase()); else this.menuError('Enter the 4-letter room code'); };
    code.onkeydown = (e) => { if (e.key === 'Enter') $('btnJoin').click(); };
    $('btnCopy').onclick = () => { navigator.clipboard?.writeText($('invite').textContent || '').then(() => this.toast('Invite link copied'), () => this.toast('Select the link and copy it')); };
    $('btnStart').onclick = () => { h.click(); h.start(); };
    $('btnSpec').onclick = () => h.lobby({ team: SPEC });
    $('btnSwapTeam').onclick = () => { h.click(); const me = this.room?.players.find((p) => p.id === this.myId); h.lobby({ team: me && me.team === 0 ? 1 : 0 }); };
    $('btnLeave').onclick = $('btnPauseLeave').onclick = () => h.leave();
    $('btnRematch').onclick = () => { h.click(); h.rematch(false); };
    $('btnSwap').onclick = () => { h.click(); h.rematch(true); };
    $('btnEndLobby').onclick = $('btnPauseLobby').onclick = () => h.toLobby();
    $('btnPauseSpec').onclick = () => { h.lobby({ team: SPEC }); h.resume(); };
    $('btnResume').onclick = () => h.resume();
    $('btnSettings0').onclick = $('btnSettings1').onclick = () => this.showPause(true, false);
    $<HTMLSelectElement>('diff').onchange = (e) => h.setDifficulty(+(e.target as HTMLSelectElement).value);
    $('click').onclick = () => h.resume();
    // settings
    const bind = (id: string, vid: string, key: 'sens' | 'volume' | 'shake', fmt: (v: number) => string) => {
      const el = $<HTMLInputElement>(id); el.value = String(settings[key]); $(vid).textContent = fmt(settings[key]);
      el.oninput = () => { settings[key] = +el.value; $(vid).textContent = fmt(settings[key]); saveSettings(); h.settingsChanged(); };
    };
    bind('setSens', 'vSens', 'sens', (v) => v.toFixed(2)); bind('setVol', 'vVol', 'volume', (v) => Math.round(v * 100) + '%'); bind('setShake', 'vShake', 'shake', (v) => Math.round(v * 100) + '%');
    const sq = $<HTMLSelectElement>('setQ'); sq.value = String(settings.quality);
    sq.onchange = () => { settings.quality = +sq.value; saveSettings(); h.settingsChanged(); };
    addEventListener('resize', () => this.fit());
  }

  /** scale the lobby to fit short windows */
  fit() { const w = document.querySelector<HTMLElement>('#lobby .wrap'); if (w) (w.style as any).zoom = String(Math.min(1, innerHeight / 830, innerWidth / 1160)); }
  show(name: string | null) { for (const s of this.screens) $(s).classList.toggle('on', s === name); }
  isOpen(name: string) { return $(name).classList.contains('on'); }
  menuError(msg: string) { $('menuErr').textContent = msg; }
  hud(on: boolean) { $('hud').classList.toggle('on', on); }
  clickToPlay(on: boolean) { $('click').style.display = on ? 'flex' : 'none'; }
  private pauseInGame = false;
  showPause(on: boolean, inGame: boolean) {
    if (on) { this.pauseInGame = inGame; this.prevScreen = this.screens.find((s) => this.isOpen(s)) ?? null; this.show('pause'); }
    else this.show(this.pauseInGame ? null : this.prevScreen === 'pause' ? null : this.prevScreen);
    for (const id of ['btnPauseSpec', 'btnPauseLobby', 'btnPauseLeave', 'pauseOps']) $(id).style.display = inGame ? '' : 'none';
    $('btnResume').textContent = inGame ? 'Resume' : 'Done';
    if (on && inGame) this.renderPauseOps();
  }
  private prevScreen: string | null = null;
  get pauseIsInGame() { return this.pauseInGame; }

  toast(msg: string) { const t = $('toast'); t.textContent = msg; t.style.opacity = '1'; clearTimeout(this.toastT); this.toastT = window.setTimeout(() => (t.style.opacity = '0'), 1800); }

  inviteUrl(): { url: string; note: string } {
    const code = this.room?.code ?? '';
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const i = this.info;
    if (i?.publicUrl) return { url: `${i.publicUrl}/?room=${code}`, note: 'Public address set by the host (PUBLIC_URL).' };
    if (local && i?.lan.length) return { url: `http://${i.lan[0]}:${i.port}/?room=${code}`, note: `You opened the game on localhost, so the link uses this computer's network address. It works for anyone on the same Wi-Fi/LAN. For another house, host the server publicly (see README).` };
    return { url: `${location.origin}/?room=${code}`, note: location.protocol === 'https:' ? 'Secure public link — works from anywhere.' : 'Works for anyone who can reach this address.' };
  }

  renderLobby() {
    const r = this.room; if (!r) return;
    this.fit();
    $('lobCode').textContent = r.code;
    const inv = this.inviteUrl(); $('invite').textContent = inv.url; $('inviteNote').textContent = inv.note;
    const me = r.players.find((p) => p.id === this.myId);
    for (const t of [0, 1]) {
      const list = r.players.filter((p) => p.team === t && !p.bot);
      let html = `<h3 class="disp">${t === 0 ? '●' : '◆'} TEAM ${TEAM_NAMES[t]}</h3>`;
      for (const p of list) html += `<div class="slot ${p.id === this.myId ? 'me' : ''}"><span>${p.id === this.myId ? '👑 ' : ''}${esc(p.name)}${p.id === this.myId ? '<span class="tagb">YOU</span>' : ''}${p.host ? '<span class="tagb host">HOST</span>' : ''}${p.conn ? '' : ' (away)'}</span><small>${OP_ICON[p.op]} ${OPS[p.op].name}</small></div>`;
      for (let i = list.length; i < 3; i++) html += `<div class="slot bot"><span>🤖 BOT</span><span class="tagb">BOT</span></div>`;
      const el = $('team' + t); el.innerHTML = html;
    }
    const specs = r.players.filter((p) => p.team === SPEC);
    $('ops').innerHTML = OP_IDS.map((id) => { const o = OPS[id]; return `<div class="op ${me?.op === id ? 'sel' : ''}" data-op="${id}"><div class="role">${o.role}</div><h4 class="disp">${OP_ICON[id]} ${o.name}</h4><p>${o.blurb}</p><p><b>${o.abilityName}</b> — ${o.abilityHelp}</p><p><b>${o.ultName}</b> — ${o.ultHelp}</p></div>`; }).join('');
    for (const el of document.querySelectorAll<HTMLElement>('#ops .op')) el.onclick = () => this.h.lobby({ op: el.dataset.op as OpId });
    $<HTMLSelectElement>('diff').value = String(r.difficulty);
    $('btnSpec').style.display = me?.team === SPEC ? 'none' : '';
    const humans = r.players.filter((p) => !p.bot && p.team !== SPEC).length;
    $('lobHint').textContent = (me?.team === SPEC ? 'You are spectating. ' : '') + `${humans} player${humans === 1 ? '' : 's'} ready${specs.length ? `, ${specs.length} watching` : ''} · bots fill to 3v3`;
    $('btnStart').textContent = humans === 0 ? 'WATCH BOT MATCH ▶' : 'START MATCH ▶';
    $('btnSwapTeam').innerHTML = me?.team === SPEC ? '⇄<br/>JOIN<br/>A TEAM' : '⇄<br/>SWAP<br/>TEAM';
  }
  private renderPauseOps() {
    const me = this.room?.players.find((p) => p.id === this.myId); if (!me) return;
    $('pauseOps').innerHTML = `<label class="small">Operator (applies on next respawn)</label><div class="row" style="margin-top:6px">` + OP_IDS.map((id) => `<button class="${me.op === id ? 'go' : 'ghost'}" data-op="${id}">${OP_ICON[id]} ${OPS[id].name}</button>`).join('') + `</div>`;
    for (const el of document.querySelectorAll<HTMLElement>('#pauseOps button')) el.onclick = () => { this.h.lobby({ op: el.dataset.op as OpId }); setTimeout(() => this.renderPauseOps(), 150); };
  }

  renderEnd(myTeam: number) {
    const r = this.room; if (!r) return;
    const t = $('endTitle');
    if (myTeam === SPEC || r.winner < 0) { t.textContent = r.winner < 0 ? 'DRAW' : `${TEAM_NAMES[r.winner]} WINS`; t.style.color = r.winner === 0 ? 'var(--blue)' : r.winner === 1 ? 'var(--red)' : ''; }
    else { const w = r.winner === myTeam; t.textContent = w ? 'VICTORY' : 'DEFEAT'; t.style.color = w ? 'var(--brass)' : 'var(--cream2)'; }
    $('endScore').innerHTML = `<span style="color:var(--blue)">BLUE ${r.scores[0]}</span> — <span style="color:var(--red)">${r.scores[1]} RED</span>`;
    let html = '<tr><th>PLAYER</th><th>OPERATOR</th><th>K</th><th>D</th><th>DAMAGE</th><th>ON POINT</th></tr>';
    for (const p of r.players.filter((p) => p.team !== SPEC).sort((a, b) => a.team - b.team || b.k - a.k)) html += `<tr class="t${p.team} ${p.id === this.myId ? 'me' : ''}"><td>${esc(p.name)}</td><td>${OPS[p.op].name}</td><td>${p.k}</td><td>${p.d}</td><td>${p.dmg}</td><td>${p.cap}s</td></tr>`;
    $('endTable').innerHTML = html;
  }

  // ---------------- HUD ----------------
  setOperator(op: OpId, team: number) {
    $('portrait').textContent = OP_ICON[op]; $('portrait').style.borderColor = team === 0 ? 'var(--blue)' : 'var(--red)';
    $('opname').textContent = OPS[op].name;
    $('abE').firstElementChild!.textContent = AB_ICON[op][0]; $('abQ').firstElementChild!.textContent = AB_ICON[op][1];
    this.hpSeg = Math.round(OPS[op].hp / 10);
    $('hpbar').innerHTML = '<i></i>'.repeat(this.hpSeg);
    $('help').innerHTML = `WASD move · Space jump · Mouse aim/fire<br><b>E</b> ${OPS[op].abilityName} · <b>Q</b> ${OPS[op].ultName} · Esc menu`;
    $('bl').style.display = ''; $('ret').style.display = ''; $('spec').style.display = 'none';
  }
  setSpectator(text: string) { $('bl').style.display = 'none'; $('ret').style.display = 'none'; $('help').innerHTML = ''; const s = $('spec'); s.style.display = 'block'; s.innerHTML = text; }
  hp(hp: number, max: number) {
    const on = Math.ceil((hp / max) * this.hpSeg), kids = $('hpbar').children;
    for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('off', i >= on);
    $('hpbar').classList.toggle('low', hp / max < 0.35);
  }
  abilities(abilCd: number, ult: number, active: boolean) {
    const e = $('abE'), q = $('abQ');
    e.classList.toggle('cool', abilCd > 0 && !active); e.classList.toggle('active', active);
    (e.querySelector('.cd') as HTMLElement).textContent = abilCd > 0 ? String(Math.ceil(abilCd)) : '';
    q.classList.toggle('cool', ult < 100); q.classList.toggle('ready', ult >= 100);
    (q.querySelector('.cd') as HTMLElement).textContent = ult < 100 ? ult + '%' : '';
    $('ultfill').style.width = ult + '%';
  }
  match(m: number[], myTeam: number) {
    const [s0, s1, owner, capTeam, capProg, n0, n1, overtime, , timeLeft, unlock] = m;
    $('s0').textContent = String(s0); $('s1').textContent = String(s1);
    $('timer').textContent = overtime ? 'OVERTIME' : `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, '0')}`;
    $('timer').style.color = overtime ? 'var(--brass)' : '';
    const col = (t: number) => (t === 0 ? 'var(--blue)' : t === 1 ? 'var(--red)' : '#888');
    const fill = $('objfill'), label = $('objlabel'), box = $('obj');
    const contested = n0 > 0 && n1 > 0;
    box.style.background = owner >= 0 ? col(owner) : '#0c1028cc';
    fill.style.width = capProg * 100 + '%'; fill.style.background = col(capTeam);
    let txt = '';
    if (unlock > 0) txt = `UNLOCKS IN ${Math.ceil(unlock)}`;
    else if (contested && n0 === n1) txt = 'CONTESTED — PAUSED';
    else if (contested) txt = 'CONTESTED';
    else if (capProg > 0 && capTeam >= 0) txt = `${TEAM_NAMES[capTeam]} CAPTURING`;
    else if (owner >= 0) txt = `${TEAM_NAMES[owner]} HOLDS THE POINT`;
    else txt = 'NEUTRAL — STAND IN THE RING';
    label.textContent = txt;
    $('objpips').innerHTML = unlock > 0 ? '' : `<span style="color:var(--blue)">${'●'.repeat(n0) || '·'}</span> on point <span style="color:var(--red)">${'◆'.repeat(n1) || '·'}</span>`;
    const mt = $('objmarktxt');
    mt.textContent = unlock > 0 ? 'LOCKED' : contested ? 'CONTESTED' : owner < 0 ? 'CAPTURE' : owner === myTeam ? 'DEFEND' : 'ATTACK';
    ($('objmark').firstElementChild as HTMLElement).style.background = owner >= 0 ? col(owner) : 'var(--brass)';
  }
  objMarker(x: number, y: number, vis: boolean, dist: number) { const o = $('objmark'); o.style.display = vis ? '' : 'none'; o.style.left = x + 'px'; o.style.top = y + 'px'; o.style.opacity = dist < 9 ? '0.35' : '1'; }
  banner(big: string, small = '', ms = 2200, color = '') {
    const b = $('banner'); b.innerHTML = `${big}${small ? `<small>${small}</small>` : ''}`; b.style.color = color; b.style.opacity = '1';
    clearTimeout(this.bannerT); this.bannerT = window.setTimeout(() => (b.style.opacity = '0'), ms);
  }
  feed(html: string) {
    const f = $('feed'), d = document.createElement('div'); d.innerHTML = html; f.appendChild(d);
    while (f.children.length > 5) f.firstChild!.remove();
    setTimeout(() => d.remove(), 6000);
  }
  dead(text: string | null) { const d = $('dead'); d.style.display = text ? 'block' : 'none'; if (text) d.textContent = text; }
  hitmarker(kill: boolean) { const h = $('hitm'); h.style.transition = 'none'; h.style.opacity = '1'; h.style.transform = kill ? 'scale(1.6)' : 'scale(1)'; h.style.filter = kill ? 'drop-shadow(0 0 3px #ff5b4a)' : ''; void h.offsetWidth; h.style.transition = 'opacity .35s'; h.style.opacity = '0'; }
  hurt(angle: number | null, amount: number) {
    const v = $('dmgvig'); v.style.transition = 'none'; v.style.opacity = String(Math.min(0.6, 0.15 + amount / 120)); void v.offsetWidth; v.style.transition = 'opacity .6s'; v.style.opacity = '0';
    if (angle !== null) { const i = $('dmgdir').firstElementChild as HTMLElement; i.style.transition = 'none'; i.style.transform = `rotate(${angle}rad)`; i.style.opacity = '0.9'; void i.offsetWidth; i.style.transition = 'opacity 1s'; i.style.opacity = '0'; }
  }
  reticle(spread: number, color = '#fff') { const r = $('ret'); r.style.transform = `scale(${1 + spread})`; for (const i of r.children) (i as HTMLElement).style.background = color; }
  dbg(text: string | null) { const d = $('dbgbox'); d.style.display = text ? 'block' : 'none'; if (text) d.textContent = text; }

  private plates = new Map<number, HTMLElement>();
  plate(id: number, name: string, team: number, x: number, y: number, hpFrac: number, vis: boolean, enemy: boolean) {
    let el = this.plates.get(id);
    if (!el) { el = document.createElement('div'); $('plates').appendChild(el); this.plates.set(id, el); }
    if (!vis) { el.style.display = 'none'; return; }
    el.style.display = ''; el.className = 'plate t' + team; el.style.left = x + 'px'; el.style.top = y + 'px';
    el.innerHTML = `${team === 0 ? '●' : '◆'} ${enemy ? '' : esc(name)}<div class="bar"><i style="width:${Math.max(0, hpFrac * 100)}%"></i></div>`;
  }
  clearPlates(keep?: Set<number>) { for (const [id, el] of this.plates) if (!keep || !keep.has(id)) { el.remove(); this.plates.delete(id); } }
}
