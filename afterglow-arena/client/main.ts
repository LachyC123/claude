import * as THREE from 'three';
import { SPEC, type ServerMsg } from '../shared/protocol';
import { GameAudio } from './audio';
import { Game } from './game';
import { GrayWorld } from './graybox';
import { Net } from './net';
import { saveSettings, settings } from './settings';
import { Ui } from './ui';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = settings.quality > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const net = new Net();
const audio = new GameAudio();
const params = new URLSearchParams(location.search);
let pendingHello: { mode: 'create' | 'join'; code?: string; name: string } | null = null;
let code = '';
const tokenKey = () => 'afterglow.token.' + code;

const ui = new Ui({
  click: () => { audio.resume(); audio.play('ui_click'); },
  create: (name) => hello({ mode: 'create', name }),
  join: (name, c) => hello({ mode: 'join', code: c, name }),
  lobby: (m) => net.send({ t: 'lobby', ...m }),
  setDifficulty: (d) => net.send({ t: 'set', difficulty: d }),
  start: () => net.send({ t: 'start' }),
  rematch: (swap) => net.send({ t: 'rematch', swap }),
  toLobby: () => net.send({ t: 'toLobby' }),
  leave: () => { sessionStorage.removeItem(tokenKey()); net.close(); location.href = location.pathname; },
  resume: () => { ui.showPause(false, ui.pauseIsInGame); if (game.inMatch) game.requestLock(); },
  settingsChanged: () => game.applySettings(),
});
const game = new Game(canvas, renderer, net, ui, audio);
(window as any).__game = game; (window as any).__ui = ui; (window as any).__net = net;

async function loadWorld() {
  if (params.has('gray')) { game.world = new GrayWorld(renderer, game.scene, settings.quality); return; }
  try {
    // glob keeps the build working even if the art module is absent (falls back to the collision graybox)
    const mods = (import.meta as any).glob('./lido.ts') as Record<string, () => Promise<any>>;
    const mod = await mods['./lido.ts']();
    game.world = new mod.LidoWorld(renderer, game.scene, settings.quality);
  } catch (e) { console.warn('lido art unavailable, using graybox', e); game.world = new GrayWorld(renderer, game.scene, settings.quality); }
}

async function hello(h: { mode: 'create' | 'join'; code?: string; name: string }) {
  ui.menuError('');
  pendingHello = h;
  try {
    if (!net.open) await net.connect();
    const token = h.code ? sessionStorage.getItem('afterglow.token.' + h.code) ?? undefined : undefined;
    net.send({ t: 'hello', mode: h.mode, code: h.code, name: h.name, token });
  } catch (e) { ui.menuError((e as Error).message); }
}

net.onMsg = (m: ServerMsg) => {
  switch (m.t) {
    case 'welcome':
      code = m.code; game.myId = ui.myId = m.id; ui.info = m.info;
      sessionStorage.setItem(tokenKey(), m.token); sessionStorage.setItem('afterglow.last', JSON.stringify({ code, name: pendingHello?.name ?? settings.name }));
      history.replaceState(null, '', `?room=${code}${params.has('test') ? '&test=1' : ''}${params.has('gray') ? '&gray=1' : ''}`);
      break;
    case 'room': {
      const prev = ui.room?.phase;
      ui.room = m.r; game.onRoom(m.r);
      const ph = m.r.phase;
      game.inMatch = ph !== 'lobby';
      if (ph === 'lobby') { ui.hud(false); ui.clickToPlay(false); if (!ui.isOpen('pause')) ui.show('lobby'); ui.renderLobby(); document.exitPointerLock?.(); audio.setAmbience(true); }
      else if (ph === 'ended') { ui.hud(true); ui.clickToPlay(false); ui.renderEnd(game.myTeam); ui.show('end'); document.exitPointerLock?.(); }
      else {
        ui.hud(true);
        if (prev === 'lobby' || prev === 'ended' || prev === undefined) { ui.show(null); if (!game.locked && !game.testMode) ui.clickToPlay(true); }
        if (ui.isOpen('end')) ui.show(null);
        audio.setAmbience(true);
      }
      break;
    }
    case 'ents': game.onEnts(m); break;
    case 's': game.onSnap(m); break;
    case 'dbg': game.onDbg(m); break;
    case 'err': ui.menuError(m.msg); ui.toast(m.msg); if (!ui.room) net.close(); break;
  }
};
net.onClose = () => {
  if (!ui.room) return;
  // dropped: the server keeps our slot and score; retry with the stored token
  ui.toast('Connection lost — reconnecting…');
  const last = JSON.parse(sessionStorage.getItem('afterglow.last') || 'null');
  let tries = 0;
  const retry = () => { if (net.open || !last) return; tries++; hello({ mode: 'join', code: last.code, name: last.name }).finally(() => { if (!net.open && tries < 20) setTimeout(retry, 1500); }); };
  setTimeout(retry, 800);
};
game.onLockChange = (locked) => {
  if (!game.inMatch || ui.room?.phase === 'ended') return;
  if (locked) { ui.clickToPlay(false); if (ui.isOpen('pause')) ui.showPause(false, true); }
  else if (!ui.isOpen('pause')) ui.showPause(true, true);
};
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && game.inMatch && game.testMode && ui.room?.phase !== 'ended') ui.showPause(!ui.isOpen('pause'), true);
});
document.addEventListener('pointerdown', () => audio.resume(), { once: false });

audio.setVolume(settings.volume);
saveSettings();
loadWorld().then(() => {
  let last = performance.now();
  const loop = (t: number) => { const dt = Math.min(0.1, (t - last) / 1000); last = t; game.frameStep(dt); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  // a reload inside a room rejoins it with the saved slot
  const q = params.get('room');
  if (q) { const last = JSON.parse(sessionStorage.getItem('afterglow.last') || 'null'); if (last && last.code === q.toUpperCase() && sessionStorage.getItem('afterglow.token.' + last.code)) hello({ mode: 'join', code: last.code, name: last.name }); }
});
void SPEC;
