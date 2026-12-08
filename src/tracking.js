import * as THREE from 'three';
import { OneEuro } from './filter.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
  });
  video.srcObject = stream;
  await video.play();
  const facing = stream.getVideoTracks()[0].getSettings().facingMode;
  // A laptop webcam faces the player, so treat it as a mirror.
  const mirrored = facing ? facing === 'user' : !/Android|iPhone|iPad/i.test(navigator.userAgent);
  video.classList.toggle('mirror', mirrored);
  return { mirrored };
}

export async function createTracker(video) {
  const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ `${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO', numHands: 1,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let lm;
  try { lm = await HandLandmarker.createFromOptions(files, opts('GPU')); }
  catch { lm = await HandLandmarker.createFromOptions(files, opts('CPU')); }

  const tracker = { latest: null, fresh: false, ms: 0, frames: 0 };
  let lastTime = -1;
  const step = () => {
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      const t0 = performance.now();
      try {
        const r = lm.detectForVideo(video, t0);
        tracker.latest = r.landmarks && r.landmarks.length ? { image: r.landmarks[0], world: r.worldLandmarks[0] } : null;
        tracker.fresh = true; tracker.frames++;
      } catch (e) { console.warn('track', e); }
      tracker.ms += (performance.now() - t0 - tracker.ms) * 0.1;
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(step); else requestAnimationFrame(step);
  };
  step();
  return tracker;
}

// ---- gestures ---------------------------------------------------------

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// 1 = finger dead straight, ~0.4 = fully curled. Works from any viewing angle.
function straightness(p, base) {
  const chord = d3(p[base], p[base + 3]);
  const len = d3(p[base], p[base + 1]) + d3(p[base + 1], p[base + 2]) + d3(p[base + 2], p[base + 3]);
  return len > 1e-6 ? chord / len : 0;
}

export function classify(p) {
  const s = [straightness(p, 5), straightness(p, 9), straightness(p, 13), straightness(p, 17)];
  const palm = d3(p[0], p[9]) || 1;
  // How far the thumb tip sits from the side of the hand: big = cocked, small = dropped.
  const thumb = Math.min(d3(p[4], p[5]), d3(p[4], p[6]), d3(p[4], p[10])) / palm;
  let pose = 'none';
  if (s[0] > 0.84 && s[1] > 0.85 && s[2] > 0.84 && s[3] > 0.78) pose = 'palm';
  else if (s[0] < 0.74 && s[1] < 0.74 && s[2] < 0.77) pose = 'fist';
  else if (s[0] > 0.84 && s[2] < 0.8 && s[3] < 0.86) pose = 'gun';
  return { pose, thumb, s };
}

// ---- tracked hand: turns camera landmarks into a 3D hand in view space -----

const PALM_PTS = [0, 1, 5, 9, 13, 17];

export class TrackedHand {
  constructor(tracker, video, camera, mirrored) {
    this.tracker = tracker; this.video = video; this.camera = camera; this.mirrored = mirrored;
    this.tracked = true;
    this.visible = false;
    this.joints = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.target = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.filters = Array.from({ length: 63 }, () => new OneEuro(2.5, 25, 1));
    this.pose = 'none'; this.trigger = false;
    this.aim = { x: 0, y: 0 };
    this.aimFx = new OneEuro(1.1, 4, 1); this.aimFy = new OneEuro(1.1, 4, 1);
    this.aimHist = [];
    this.depth = 0.4;
    this.lastSeen = -1e9; this.lastT = 0; this.snap = true;
    this.cand = 'none'; this.candT = 0; this.lastPoseT = 0;
    this.hi = 0.7; this.lo = 0.32; this.thumb = 0; this.s = [0, 0, 0, 0];
    this._uv = Array.from({ length: 21 }, () => ({ u: 0, v: 0, z: 0 }));
  }

  update(now, dt) {
    const tr = this.tracker;
    if (tr.fresh) {
      tr.fresh = false;
      if (tr.latest) this.ingest(tr.latest, now);
    }
    const was = this.visible;
    this.visible = now - this.lastSeen < 300;
    if (!this.visible) { this.trigger = false; this.snap = true; if (was) this.pose = 'none'; return; }
    const k = 1 - Math.exp(-dt * 40);
    for (let i = 0; i < 21; i++) this.joints[i].lerp(this.target[i], k);
  }

  ingest(res, now) {
    const cam = this.camera, v = this.video;
    const W = innerWidth, H = innerHeight, vw = v.videoWidth || 640, vh = v.videoHeight || 480;
    const sc = Math.max(W / vw, H / vh), dw = vw * sc, dh = vh * sc, ox = (W - dw) / 2, oy = (H - dh) / 2;
    const tanH = Math.tan(cam.fov * Math.PI / 360), aspect = cam.aspect, m = this.mirrored ? -1 : 1;
    const uv = this._uv;

    // Where each joint lands on screen (the video is cropped to cover it).
    for (let i = 0; i < 21; i++) {
      const l = res.image[i], lx = this.mirrored ? 1 - l.x : l.x;
      uv[i].u = ((ox + lx * dw) / W * 2 - 1) * aspect;
      uv[i].v = 1 - (oy + l.y * dh) / H * 2;
      uv[i].z = -res.world[i].z; // towards the viewer = positive
    }
    // Distance from the lens, from how big the palm looks compared to its real size.
    let sumD = 0, sumd = 0, cz = 0;
    for (let a = 0; a < PALM_PTS.length; a++) {
      const i = PALM_PTS[a]; cz += uv[i].z;
      for (let b = a + 1; b < PALM_PTS.length; b++) {
        const j = PALM_PTS[b];
        sumD += Math.hypot((res.world[i].x - res.world[j].x) * m, res.world[i].y - res.world[j].y);
        sumd += Math.hypot(uv[i].u - uv[j].u, uv[i].v - uv[j].v);
      }
    }
    cz /= PALM_PTS.length;
    if (sumd < 1e-4) return;
    const z = Math.min(1.2, Math.max(0.1, sumD / (sumd * tanH)));
    const dt = this.snap ? 0 : Math.min(0.1, (now - this.lastT) / 1000);
    this.depth = this.snap ? z : this.depth + (z - this.depth) * Math.min(1, dt * 8);
    this.lastT = now;

    for (let i = 0; i < 21; i++) {
      const depth = Math.max(0.08, this.depth - (uv[i].z - cz));
      const f = this.filters, t = this.target[i];
      if (this.snap) { f[i * 3].reset(); f[i * 3 + 1].reset(); f[i * 3 + 2].reset(); }
      t.set(
        f[i * 3].filter(uv[i].u * depth * tanH, dt),
        f[i * 3 + 1].filter(uv[i].v * depth * tanH, dt),
        f[i * 3 + 2].filter(-depth, dt));
      if (this.snap) this.joints[i].copy(t);
    }

    // Aim: carry on along the index finger, on screen.
    const k = 0.9;
    let ax = (uv[8].u + k * (uv[8].u - uv[5].u)) / aspect, ay = uv[8].v + k * (uv[8].v - uv[5].v);
    ax = Math.max(-0.97, Math.min(0.97, ax)); ay = Math.max(-0.97, Math.min(0.97, ay));
    if (this.snap) { this.aimFx.reset(); this.aimFy.reset(); this.aimHist.length = 0; }
    this.aim.x = this.aimFx.filter(ax, dt); this.aim.y = this.aimFy.filter(ay, dt);
    this.aimHist.push({ t: now, x: this.aim.x, y: this.aim.y });
    while (this.aimHist.length > 12) this.aimHist.shift();

    // Pose, with a short hold so one bad frame cannot flip it.
    const c = classify(res.world);
    this.thumb = c.thumb; this.s = c.s;
    if (c.pose !== this.cand) { this.cand = c.pose; this.candT = now; }
    if (this.cand !== 'none') {
      if (now - this.candT > 70 || this.snap) { this.pose = this.cand; }
      if (this.cand === this.pose) this.lastPoseT = now;
    } else if (now - this.lastPoseT > 350) this.pose = 'none';

    // Thumb trigger. The cocked/dropped range adapts to the player's hand.
    if (this.pose === 'gun' && c.pose !== 'palm' && c.pose !== 'fist') {
      this.hi = Math.max(0.55, c.thumb, this.hi - dt * 0.03);
      this.lo = Math.min(0.45, c.thumb, this.lo + dt * 0.03);
      const range = this.hi - this.lo;
      if (!this.trigger && c.thumb < this.lo + range * 0.36) this.trigger = true;
      else if (this.trigger && c.thumb > this.lo + range * 0.58) this.trigger = false;
    } else this.trigger = false;

    this.lastSeen = now; this.snap = false;
  }

  // Dropping the thumb jerks the hand, so fire where the aim was a moment before.
  steadyAim(now) {
    const h = this.aimHist;
    for (let i = h.length - 1; i >= 0; i--) if (now - h[i].t >= 90) return h[i];
    return h[0] || this.aim;
  }
}
