import * as THREE from 'three';
import { buildWorld } from './world.js';
import { FX, glowTexture } from './fx.js';
import { HandRig } from './handrig.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { Gyro } from './gyro.js';
import { Game, EYE } from './game.js';
import { SynthHand } from './synth.js';
import { startCamera, createTracker, TrackedHand, classify } from './tracking.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const canvas = $('view'), video = $('cam');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x1a0830, 0.011);
const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 900);
camera.position.copy(EYE); camera.rotation.order = 'YXZ'; scene.add(camera);
scene.add(new THREE.HemisphereLight(0xaac4ff, 0x331144, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-0.5, 1, 0.7);
camera.add(sun); sun.target.position.set(0, 0, -1); camera.add(sun.target);

const env = buildWorld(scene);
const glowTex = glowTexture();
const fx = new FX(scene, camera, glowTex);
const rig = new HandRig(camera, glowTex);
const hud = new Hud(camera);
const sfx = new Sfx();
const gyro = new Gyro();
const game = new Game({ scene, camera, fx, sfx, hud, rig, gyro, glowTex });

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w < h ? 78 : 60; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let input = null, started = false, paused = false, lostT = 0, prevTrig = false, tap = false, fistT = 0, overShown = false;
const ctl = { visible: false, pose: 'none', fire: false, held: false, tap: false, assist: 0.05,
  aimDir: new THREE.Vector3(0, 0, -1), fireDir: new THREE.Vector3(0, 0, -1), tip: new THREE.Vector3(), palm: new THREE.Vector3() };
const toDir = (aim, out) => out.set(aim.x, aim.y, 0.5).unproject(camera).sub(camera.position).normalize();

// ---- menu / start-up ----
const status = (t) => { $('status').textContent = t; };

function begin(handInput) {
  input = handInput; started = true;
  document.body.classList.toggle('touch', !input.tracked);
  $('btnAR').classList.toggle('hidden', !input.tracked);
  $('btnCenter').classList.toggle('hidden', !gyro.active);
  $('menu').classList.add('hidden'); hud.show(true);
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  game.startReady();
}

$('btnStart').addEventListener('click', async () => {
  const btn = $('btnStart'); btn.disabled = true;
  sfx.init();
  const gyroP = gyro.enable();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocam');
    status('Starting camera…');
    const cam = await startCamera(video);
    status('Loading hand tracking (about 15 MB, first time only)…');
    const tracker = await createTracker(video);
    await gyroP;
    begin(new TrackedHand(tracker, video, camera, cam.mirrored));
  } catch (e) {
    console.error(e);
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    status(denied ? 'Camera access was blocked. Allow the camera for this page and press START again, or play without it below.'
      : e && e.message === 'nocam' ? 'No camera available here (the page must be opened over https). You can still play without it below.'
      : 'Could not start hand tracking: ' + (e && e.message ? e.message : e) + '. You can still play without it below.');
    btn.disabled = false;
  }
});
const startSynth = () => { sfx.init(); begin(new SynthHand(camera, canvas)); };
$('btnNoCam').addEventListener('click', (e) => { e.preventDefault(); startSynth(); });

$('btnMute').addEventListener('click', (e) => { sfx.setMuted(!sfx.muted); e.currentTarget.classList.toggle('off', sfx.muted); });
$('btnAR').addEventListener('click', (e) => { const on = document.body.classList.toggle('ar'); env.visible = !on; e.currentTarget.classList.toggle('off', !on); });
$('btnAR').classList.add('off');
$('btnCenter').addEventListener('click', () => gyro.recenter());
canvas.addEventListener('pointerdown', () => { if (input && input.tracked) tap = true; });

function restart() { overShown = false; fistT = 0; $('over').classList.add('hidden'); game.startReady(); }
$('btnRetry').addEventListener('click', restart);
game.onDead = (score, best, record, wave) => {
  $('overScore').textContent = score.toLocaleString();
  $('overBest').textContent = (record ? 'NEW BEST!  ·  ' : `Best ${best.toLocaleString()}  ·  `) + `reached wave ${wave}`;
  setTimeout(() => { if (game.state === 'dead') { $('over').classList.remove('hidden'); overShown = true; } }, 1100);
};

// ---- frame loop ----
const dbg = params.has('debug') ? $('debug') : null; if (dbg) dbg.classList.remove('hidden');
let last = performance.now(), fps = 60;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;

  if (!gyro.apply(camera)) {
    if (started) camera.rotation.set(0.1 + (input.aim.y || 0) * 0.015, -(input.aim.x || 0) * 0.02, 0);
    else camera.rotation.set(0.12, Math.sin(now * 0.0002) * 0.35, 0);
  }
  fx.applyShake(camera, dt);
  camera.updateMatrixWorld();

  if (started) {
    input.update(now, dt);
    rig.update(input, dt, game.charge);

    ctl.visible = input.visible; ctl.pose = input.visible ? input.pose : 'none';
    ctl.held = input.trigger; ctl.fire = input.trigger && !prevTrig; prevTrig = input.trigger;
    ctl.tap = tap; tap = false; ctl.assist = input.tracked ? 0.05 : 0.012;
    toDir(input.aim, ctl.aimDir); toDir(input.steadyAim(now), ctl.fireDir);
    ctl.tip.copy(input.joints[8]).applyMatrix4(camera.matrixWorld);
    ctl.palm.copy(rig.palmPos).applyMatrix4(camera.matrixWorld);

    // Lowering your hand pauses the fight.
    const fighting = game.state === 'wave' || game.state === 'break';
    if (input.tracked && fighting && !input.visible) { lostT += dt; if (lostT > 1.2) paused = true; } else { lostT = 0; paused = false; }

    if (!paused) { game.update(dt, ctl); fx.update(dt); }
    sfx.music(game.state !== 'dead' && game.state !== 'idle' && !paused);

    if (game.state === 'dead' && overShown) {
      fistT = ctl.pose === 'fist' ? fistT + dt : 0;
      if (fistT > 1) restart();
    }

    let hint = '';
    if (paused) hint = '⏸ PAUSED — raise your hand to continue';
    else if (game.state === 'ready') {
      if (!input.tracked) hint = 'Touch or click the target to fire · hold ✋ / ✊ below (or S / Space)';
      else if (!input.visible) hint = 'Hold your free hand up in front of the back camera';
      else if (ctl.pose !== 'gun') hint = 'Make a finger gun 👉 — index out, other fingers curled, thumb up';
      else hint = 'Put the ring on the target, then drop your thumb (or tap the screen)';
    }
    hud.hint(hint);
    hud.pose(ctl.pose, game.blastCd / 4.5);
    hud.cross(input.aim, ctl.visible && ctl.pose === 'gun' && game.state !== 'dead', game.hot);
    hud.threats(paused ? [] : game.threats());
    hud.update(dt);

    if (dbg) {
      const t = input.tracker;
      dbg.textContent = `fps ${fps.toFixed(0)}  ${t ? `track ${t.ms.toFixed(0)}ms` : 'synth'}\npose ${input.pose}  trig ${input.trigger ? 'DOWN' : 'up'}`
        + (t ? `\nthumb ${input.thumb.toFixed(2)}  [${input.lo.toFixed(2)}..${input.hi.toFixed(2)}]\nstraight ${input.s.map((x) => x.toFixed(2)).join(' ')}\ndepth ${input.depth.toFixed(2)}m  gyro ${gyro.active}` : '');
    }
  } else fx.update(dt);

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__hc = { game, rig, fx, camera, classify, get input() { return input; }, ctl };
if (params.has('nocam')) startSynth();
