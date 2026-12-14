import * as THREE from 'three';
import { Renderer } from './render.js';
import { Arena } from './arena.js';
import { FX } from './fx.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Match } from './match.js';
import { ProcModel } from './model.js';
import { loadAthlete, loadBallModel, TripoModel } from './tripo.js';
import { TEAM_NAMES, TEAM_SIZE } from './consts.js';

const $ = (id) => document.getElementById(id);
const CPU_NAMES = ['RUI', 'TÂNIA', 'ZÉ', 'FILIPA', 'NUNO', 'SARA', 'BETO', 'INÊS', 'JOCA', 'MARTA', 'TIAGO', 'LENA', 'DUDA', 'KIKO', 'BIA', 'VASCO'];

class App {
  constructor() {
    this.settings = Object.assign({ retro: true, shake: true, voice: true, vol: 0.8, models: 'auto', keepcam: true }, JSON.parse(localStorage.getItem('bancada.settings') || '{}'));
    this.r = new Renderer($('view'));
    this.r.setRetro(this.settings.retro);
    this.arena = new Arena(this.r.scene);
    this.fx = new FX(this.r.scene);
    this.audio = new Audio(); this.audio.setVolume(this.settings.vol); this.audio.voiceOn = this.settings.voice;
    this.input = new Input();
    this.ui = new UI(this.r.camera);
    this.athlete = null; this.ballModel = null;
    this.screen = 'menu'; this.focusIdx = 0;
    this.joined = []; // {dev, team}
    this.match = null; this.demo = true; this.paused = false;
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    if (this.isTouch) this.input.bindTouch($('touch'), $('stick'));
    this.bindDOM();
    this.applySettingsUI();
    this.last = performance.now();
    // generated models load in the background; the attract match restarts with them when they arrive
    Promise.all([loadAthlete().catch(() => null), loadBallModel().catch(() => null)]).then(([a, b]) => {
      this.athlete = a; this.ballModel = b;
      if ((a || b) && this.demo) this.startDemo();
    });
    this.startDemo();
    this.updateFocus();
    setTimeout(() => $('loading').classList.add('hidden'), 900);
    requestAnimationFrame((t) => this.loop(t));
  }

  makeModel(team, slot) {
    if (this.athlete && this.settings.models === 'auto') return new TripoModel(this.athlete, team, slot);
    return new ProcModel(team, slot);
  }

  // ---------- screens ----------
  show(name) {
    for (const s of ['menu', 'lobby', 'how', 'settings', 'pause', 'final']) $(s).classList.toggle('hidden', s !== name);
    this.screen = name;
    this.focusIdx = 0; this.updateFocus();
  }
  buttons() { const el = $(this.screen); return el ? [...el.querySelectorAll('button')] : []; }
  updateFocus() { const b = this.buttons(); b.forEach((x, i) => x.classList.toggle('focus', i === this.focusIdx)); }

  bindDOM() {
    const click = (id, f) => $(id).addEventListener('click', () => { this.audio.init(); this.audio.play('blip'); f(); });
    click('btnPlay', () => this.openLobby());
    click('btnHow', () => this.show('how'));
    click('btnHowBack', () => this.show('menu'));
    click('btnSettings', () => this.show('settings'));
    click('btnSetBack', () => { this.saveSettings(); this.show('menu'); });
    click('btnBack', () => this.show('menu'));
    click('btnStart', () => this.startMatch());
    click('btnResume', () => this.setPause(false));
    click('btnRestart', () => { this.setPause(false); this.startMatch(); });
    click('btnQuit', () => { this.setPause(false); this.toMenu(); });
    click('btnAgain', () => this.startMatch());
    click('btnFinalMenu', () => this.toMenu());
    $('pausebtn').addEventListener('click', () => this.setPause(true));
    for (const id of ['setRetro', 'setShake', 'setKeepcam', 'setVoice', 'setVol', 'setModels']) $(id).addEventListener('input', () => this.saveSettings());
    addEventListener('pointerdown', () => this.audio.init(), { once: false });
    addEventListener('keydown', () => this.audio.init());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.match && !this.demo && this.match.state !== 'end') this.setPause(true); });
  }
  applySettingsUI() {
    const s = this.settings;
    $('setRetro').checked = s.retro; $('setShake').checked = s.shake; $('setKeepcam').checked = s.keepcam; $('setVoice').checked = s.voice; $('setVol').value = s.vol; $('setModels').value = s.models;
  }
  saveSettings() {
    const s = this.settings;
    s.retro = $('setRetro').checked; s.shake = $('setShake').checked; s.keepcam = $('setKeepcam').checked; s.voice = $('setVoice').checked; s.vol = +$('setVol').value;
    const prevModels = s.models; s.models = $('setModels').value;
    localStorage.setItem('bancada.settings', JSON.stringify(s));
    this.r.setRetro(s.retro); this.audio.setVolume(s.vol); this.audio.voiceOn = s.voice;
    if (this.match) this.match.shakeOn = s.shake;
    if (prevModels !== s.models && this.demo) this.startDemo();
  }

  openLobby() {
    this.joined = [];
    if (this.isTouch) this.joined.push({ dev: 'touch', team: 0 });
    this.show('lobby'); this.renderLobby();
  }
  renderLobby() {
    for (let t = 0; t < 2; t++) {
      const list = $('list' + t); list.innerHTML = '';
      const hum = this.joined.filter((j) => j.team === t);
      hum.forEach((j) => {
        const i = this.joined.indexOf(j);
        list.insertAdjacentHTML('beforeend', `<div class="slot human"><span>P${i + 1}</span><span class="dev">${this.input.get(j.dev).label} · ◀ ▶ to switch</span></div>`);
      });
      for (let k = hum.length; k < TEAM_SIZE; k++) list.insertAdjacentHTML('beforeend', `<div class="slot cpu"><span>CPU</span><span class="dev">${['Casual', 'Regular', 'Ringer'][$('optDiff').value]}</span></div>`);
    }
    $('lobbyHint').textContent = this.joined.length ? 'Start: Enter / Start button' : 'Nobody has joined. Press J (keyboard) or A (gamepad), or just START to play on Keyboard A.';
  }
  lobbyInput() {
    for (const d of this.input.list()) {
      const j = this.joined.find((x) => x.dev === d.id);
      if (!j && d.anyAction() && d.id !== 'touch') {
        const c = [0, 1].map((t) => this.joined.filter((x) => x.team === t).length);
        if (c[0] < TEAM_SIZE || c[1] < TEAM_SIZE) { this.joined.push({ dev: d.id, team: c[0] <= c[1] ? 0 : 1 }); this.audio.play('join'); this.renderLobby(); }
      } else if (j) {
        if (d.pressed('left') && j.team === 1 && this.joined.filter((x) => x.team === 0).length < TEAM_SIZE) { j.team = 0; this.audio.play('blip'); this.renderLobby(); }
        if (d.pressed('right') && j.team === 0 && this.joined.filter((x) => x.team === 1).length < TEAM_SIZE) { j.team = 1; this.audio.play('blip'); this.renderLobby(); }
        if (d.pressed('back')) { this.joined.splice(this.joined.indexOf(j), 1); this.renderLobby(); }
      }
      if (d.pressed('start')) { this.startMatch(); return; }
    }
    if (!this.joined.length && this.input.any('back')) this.show('menu');
  }

  roster() {
    const names = [...CPU_NAMES].sort(() => Math.random() - 0.5);
    const out = [];
    let joined = this.joined;
    if (!joined.length) joined = [{ dev: 'kbA', team: 0 }];
    this.lastJoined = joined;
    for (let t = 0; t < 2; t++) {
      const hum = joined.filter((j) => j.team === t);
      for (const j of hum) out.push({ team: t, ctrl: j.dev, name: 'P' + (joined.indexOf(j) + 1) });
      for (let k = hum.length; k < TEAM_SIZE; k++) out.push({ team: t, ctrl: 'cpu', name: names.pop() });
    }
    return out;
  }

  startDemo() {
    if (this.match) this.match.dispose();
    this.ui.reset();
    const names = [...CPU_NAMES].sort(() => Math.random() - 0.5);
    const roster = [0, 0, 0, 1, 1, 1].map((t) => ({ team: t, ctrl: 'cpu', name: names.pop() }));
    this.demo = true;
    this.match = new Match(this, roster, { diff: 1, length: 9999, cap: 0, demo: true });
    this.match.shakeOn = false;
    this.audio.voiceOn = false; this.audio.demo(true);
    $('hud').classList.add('hidden');
  }

  startMatch() {
    this.audio.init();
    if (this.match) this.match.dispose();
    this.ui.reset();
    this.demo = false; this.audio.voiceOn = this.settings.voice; this.audio.demo(false);
    const roster = this.screen === 'final' && this.lastJoined ? (this.joined = this.lastJoined, this.roster()) : this.roster();
    this.match = new Match(this, roster, { diff: +$('optDiff').value, length: +$('optLen').value, cap: +$('optCap').value });
    this.match.shakeOn = this.settings.shake;
    this.show('none');
    $('hud').classList.remove('hidden');
    $('touch').classList.toggle('hidden', !roster.some((r) => r.ctrl === 'touch'));
    this.audio.ambience(true);
  }

  toMenu() { this.startDemo(); this.show('menu'); this.audio.ambience(false); }

  setPause(on) {
    if (this.demo || !this.match) return;
    this.paused = on; this.show(on ? 'pause' : 'none');
  }

  showFinal(m) {
    if (this.match !== m) return;
    const [a, b] = [m.teams[0].score, m.teams[1].score];
    $('finalWho').innerHTML = m.winner < 0 ? '<span>ALL</span><span>SQUARE</span>' : `<span>${TEAM_NAMES[m.winner]}</span><span>WIN</span>`;
    $('finalWho').querySelector('span:last-child').style.color = m.winner === 1 ? 'var(--night)' : 'var(--day)';
    $('finalScore').innerHTML = `<span style="color:var(--day)">${a}</span> – <span style="color:var(--night)">${b}</span>`;
    const val = (p) => p.stats.points * 3 + p.stats.stamps * 2 + p.stats.steals + p.stats.saves * 1.5 + p.stats.hits * 0.5;
    const rows = [...m.players].sort((x, y) => val(y) - val(x));
    const mvp = rows[0];
    let h = '<div class="h">PLAYER</div><div class="h">GOALS · WRECKS · STEALS</div><div class="h">SAVES · BLOCKS · JUKES</div>';
    for (const p of rows) {
      const col = p.team ? 'var(--night)' : 'var(--day)';
      h += `<div style="color:${col}">${p.name}${p === mvp ? ' ★ PLAYER OF THE GAME' : ''}</div><div>${p.stats.points} · ${p.stats.stamps} · ${p.stats.steals}</div><div>${p.stats.saves} · ${p.stats.blocks} · ${p.stats.jukes}</div>`;
    }
    $('finalStats').innerHTML = h;
    this.show('final');
  }

  menuNav() {
    const b = this.buttons(); if (!b.length) return;
    const n = this.input.any('down') || this.input.any('right'), p = this.input.any('up') || this.input.any('left');
    if (n) { this.focusIdx = (this.focusIdx + 1) % b.length; this.updateFocus(); this.audio.play('blip'); }
    if (p) { this.focusIdx = (this.focusIdx - 1 + b.length) % b.length; this.updateFocus(); }
    const go = this.input.any('start') || this.input.any('pass');
    if (go) b[this.focusIdx].click();
    if (this.input.any('back')) {
      if (this.screen === 'pause') this.setPause(false);
      else if (this.screen !== 'menu' && this.screen !== 'final') this.show('menu');
    }
  }

  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    const dt = Math.min(1 / 30, (t - this.last) / 1000); this.last = t;
    this.input.update();
    if (this.screen === 'lobby') this.lobbyInput();
    else if (['menu', 'how', 'settings', 'pause', 'final'].includes(this.screen)) this.menuNav();
    else if (this.match && !this.demo && (this.input.any('start') || this.input.any('back'))) this.setPause(true);
    if (this.match && !this.paused) {
      this.match.update(dt);
      if (this.demo) {
        // keep the attract-mode match going forever and frame it a bit wider
        if (this.match.state === 'end') this.startDemo();
        // slow orbit high over the court so the building shows
        const cam = this.r.camera, a = t / 1000 * 0.06, b = this.match.ball.pos;
        cam.position.set(Math.sin(a) * 30, 15 + Math.sin(a * 0.7) * 3, Math.cos(a) * 26);
        cam.lookAt(b.x * 0.4, 2.5, b.z * 0.3);
      }
    }
    this.arena.update(this.paused ? 0 : dt, this.match && !this.demo ? this.match : null);
    this.fx.update(this.paused ? 0 : dt);
    this.r.render(dt);
  }
}

window.app = new App();
