// Fully procedural WebAudio for AFTERGLOW ARENA. No asset files.
// One-shots are built from three primitives (tone / fm / noise), spatialised with PannerNodes and
// mixed through a master compressor so overlapping ultimates do not clip.

export type Vec3 = { x: number; y: number; z: number };
export type SoundName = 'slug_fire' | 'slug_hit' | 'token_fire' | 'token_ric' | 'token_hit' | 'slip_start' | 'slip_release' | 'bumper_place' | 'bumper_boing' | 'wave_cast' | 'wave_release' | 'wave_crash' | 'pinball_launch' | 'pinball_chime' | 'pinball_hit' | 'pinball_end' | 'hurt' | 'hitmarker' | 'kill' | 'death' | 'cap_ours' | 'cap_theirs' | 'overtime' | 'win' | 'lose' | 'ui_click' | 'ui_hover' | 'count' | 'go' | 'land' | 'jump' | 'respawn' | 'unlock' | 'ult_ready' | 'springboard';

const MAX_VOICES = 24;
const MAX_MOVERS = 8;
const PENTA = [1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093, 2349.32];
const N = { G3: 196, C4: 261.63, D4: 293.66, Eb4: 311.13, F4: 349.23, G4: 392, A4: 440, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.51, G6: 1567.98 };

/** one playing one-shot: owns its nodes and knows when it is finished */
class Voice {
  nodes: AudioNode[] = [];
  srcs: AudioScheduledSourceNode[] = [];
  end = 0;
  out: GainNode;
  constructor(public ctx: AudioContext, public noiseBuf: AudioBuffer, dest: AudioNode, gain: number, public pitch: number) {
    this.out = ctx.createGain(); this.out.gain.value = gain; this.out.connect(dest);
    this.nodes.push(this.out);
    this.end = ctx.currentTime + 0.05;
  }
  private env(g: GainNode, t: number, dur: number, gain: number, attack: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(attack, dur * 0.9));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (t + dur + 0.05 > this.end) this.end = t + dur + 0.05;
  }
  tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0, attack = 0.004) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0 * this.pitch, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * this.pitch), t + dur);
    this.env(g, t, dur, gain, attack);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.03);
    this.srcs.push(o); this.nodes.push(o, g);
    return o;
  }
  /** two-operator FM: bell / e-piano / brass depending on ratio + index */
  fm(fc: number, ratio: number, index: number, dur: number, gain: number, delay = 0, attack = 0.003) {
    const c = this.ctx, t = c.currentTime + delay, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    const f = fc * this.pitch;
    car.frequency.setValueAtTime(f, t); mod.frequency.setValueAtTime(f * ratio, t);
    mg.gain.setValueAtTime(f * ratio * index, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, f * ratio * index * 0.05), t + dur);
    this.env(g, t, dur, gain, attack);
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(this.out);
    car.start(t); mod.start(t); car.stop(t + dur + 0.03); mod.stop(t + dur + 0.03);
    this.srcs.push(car, mod); this.nodes.push(car, mod, mg, g);
  }
  noise(dur: number, ftype: BiquadFilterType, f0: number, f1: number, q: number, gain: number, delay = 0, attack = 0.004) {
    const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true;
    f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, dur, gain, attack);
    s.connect(f); f.connect(g); g.connect(this.out);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.03);
    this.srcs.push(s); this.nodes.push(s, f, g);
  }
  /** warm FM e-piano note with a triangle body: the 90s-arcade stinger voice */
  note(f: number, dur: number, gain: number, delay = 0) {
    this.fm(f, 1, 1.6, dur, gain, delay);
    this.tone('triangle', f * 2, f * 2, dur * 0.6, gain * 0.25, delay);
  }
  arp(notes: number[], step: number, dur: number, gain: number, delay = 0) {
    notes.forEach((f, i) => this.note(f, dur, gain, delay + i * step));
  }
  kill() {
    for (const s of this.srcs) { try { s.stop(); } catch { /* already stopped */ } }
    for (const n of this.nodes) { try { n.disconnect(); } catch { /* ignore */ } }
    this.srcs.length = 0; this.nodes.length = 0;
  }
}

interface Mover {
  op: 'riptide' | 'clank'; pan: PannerNode; gain: GainNode; last: number; nodes: AudioNode[]; srcs: AudioScheduledSourceNode[];
  // riptide
  filt?: BiquadFilterNode; lfo?: OscillatorNode; lfoG?: GainNode; body?: GainNode; nextSlosh: number; lvx: number; lvz: number; lx: number; lz: number; lt: number;
  // clank
  phase: number; foot: number;
}
interface Loop { kind: 'wave' | 'pinball' | 'stream'; pan: PannerNode; gain: GainNode; last: number; nodes: AudioNode[]; srcs: AudioScheduledSourceNode[] }

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.7;
  private voices: Voice[] = [];
  private movers = new Map<number, Mover>();
  private loops = new Map<number, Loop>();
  private amb: { nodes: AudioNode[]; srcs: AudioScheduledSourceNode[]; gain: GainNode; timer: ReturnType<typeof setTimeout> | null } | null = null;
  private ambWanted = false;
  private failed = false;

  constructor() { /* context is created lazily in resume() */ }

  resume(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = (window as any).AudioContext ?? (window as any).webkitAudioContext;
        if (!AC) { this.failed = true; return; }
        const c = new AC();
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
        this.master = c.createGain(); this.master.gain.value = this.volume;
        this.bus = c.createGain(); this.bus.gain.value = 0.8;
        this.bus.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
        const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        this.ctx = c;
        if (this.ambWanted) this.startAmbience();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch { this.failed = true; this.ctx = null; }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  setListener(pos: Vec3, forward: Vec3): void {
    const c = this.ctx; if (!c) return;
    try {
      const l = c.listener;
      if (l.positionX) {
        const t = c.currentTime;
        l.positionX.setTargetAtTime(pos.x, t, 0.02); l.positionY.setTargetAtTime(pos.y, t, 0.02); l.positionZ.setTargetAtTime(pos.z, t, 0.02);
        l.forwardX.setTargetAtTime(forward.x, t, 0.02); l.forwardY.setTargetAtTime(forward.y, t, 0.02); l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
        l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
      } else {
        (l as any).setPosition(pos.x, pos.y, pos.z);
        (l as any).setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
      }
    } catch { /* ignore */ }
    this.sweep();
  }

  /** drop finished one-shots and loops whose owner stopped updating them */
  private sweep() {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    for (let i = this.voices.length - 1; i >= 0; i--) if (this.voices[i].end < t) { this.voices[i].kill(); this.voices.splice(i, 1); }
    for (const [id, m] of this.movers) if (t - m.last > 0.6) this.removeMover(id);
    for (const [id, l] of this.loops) if (t - l.last > 0.4) this.removeEntityLoop(id);
  }

  private panner(pos: Vec3, hrtf: boolean): PannerNode {
    const c = this.ctx!, p = c.createPanner();
    p.panningModel = hrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse'; p.refDistance = 4; p.maxDistance = 45; p.rolloffFactor = 1.3;
    this.setPan(p, pos, true);
    return p;
  }
  private setPan(p: PannerNode, pos: Vec3, snap = false) {
    if (p.positionX) {
      if (snap) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
      else { const t = this.ctx!.currentTime; p.positionX.setTargetAtTime(pos.x, t, 0.03); p.positionY.setTargetAtTime(pos.y, t, 0.03); p.positionZ.setTargetAtTime(pos.z, t, 0.03); }
    } else (p as any).setPosition(pos.x, pos.y, pos.z);
  }

  private voice(dest: AudioNode, gain: number, pitch: number): Voice | null {
    const c = this.ctx; if (!c || !this.noiseBuf || c.state !== 'running') return null;
    while (this.voices.length >= MAX_VOICES) this.voices.shift()!.kill();
    const v = new Voice(c, this.noiseBuf, dest, gain, pitch);
    this.voices.push(v);
    return v;
  }

  play(name: SoundName, pos?: Vec3, opts?: { gain?: number; pitch?: number }): void {
    if (!this.ctx || !this.bus) return;
    try {
      let dest: AudioNode = this.bus, pan: PannerNode | null = null;
      if (pos) { pan = this.panner(pos, false); pan.connect(this.bus); dest = pan; }
      const v = this.voice(dest, opts?.gain ?? 1, opts?.pitch ?? 1);
      if (!v) { pan?.disconnect(); return; }
      if (pan) v.nodes.push(pan);
      this.build(v, name);
    } catch { /* never let audio break the game */ }
  }

  private build(v: Voice, name: SoundName) {
    const r = Math.random;
    switch (name) {
      // --- Riptide ---
      case 'slug_fire':
        v.tone('sine', 560 + r() * 60, 170, 0.1, 0.5);
        v.noise(0.13, 'highpass', 3200, 6500, 0.7, 0.13, 0.035);
        break;
      case 'slug_hit':
        v.noise(0.16, 'bandpass', 1500, 380, 1.2, 0.4);
        v.tone('sine', 320, 110, 0.11, 0.3);
        v.tone('sine', 900 + r() * 500, 1500, 0.05, 0.12, 0.05);
        break;
      case 'slip_start':
        v.noise(0.5, 'bandpass', 380, 2600, 1.5, 0.32, 0, 0.25);
        v.tone('sine', 280, 760, 0.45, 0.16, 0, 0.2);
        break;
      case 'slip_release':
        v.noise(0.65, 'bandpass', 2800, 450, 1.2, 0.38);
        v.tone('sine', 920, 280, 0.5, 0.2);
        for (let i = 0; i < 5; i++) { const f = 600 + r() * 900; v.tone('sine', f, f * 1.6, 0.06, 0.14, 0.08 + i * 0.07 + r() * 0.03); }
        break;
      case 'wave_cast':
        v.noise(0.6, 'lowpass', 180, 2000, 0.8, 0.5, 0, 0.52);
        v.tone('sawtooth', 55, 150, 0.6, 0.16, 0, 0.5);
        v.tone('sine', 240, 620, 0.6, 0.12, 0, 0.5);
        break;
      case 'wave_release':
        v.noise(1.0, 'lowpass', 2800, 500, 0.6, 0.55);
        v.noise(0.5, 'highpass', 4000, 2500, 0.6, 0.12);
        v.tone('sine', 115, 48, 0.75, 0.42);
        break;
      case 'wave_crash':
        v.noise(1.3, 'lowpass', 4500, 260, 0.5, 0.6);
        v.noise(0.9, 'highpass', 3000, 5000, 0.5, 0.2, 0.06, 0.05);
        v.tone('sine', 85, 34, 0.65, 0.48);
        break;
      // --- Clank ---
      case 'token_fire':
        v.fm(1900 + r() * 120, 2.76, 3, 0.13, 0.3);
        v.tone('square', 1250, 1180, 0.04, 0.09);
        v.noise(0.03, 'highpass', 5000, 5000, 0.5, 0.1);
        break;
      case 'token_ric':
        v.tone('triangle', 2700, 680, 0.3, 0.3);
        v.fm(3100, 2.4, 2, 0.09, 0.22);
        break;
      case 'token_hit':
        v.fm(1480, 3.5, 3, 0.11, 0.3);
        v.noise(0.05, 'bandpass', 2600, 2000, 2, 0.22);
        v.tone('sine', 220, 120, 0.07, 0.25);
        break;
      case 'bumper_place':
        v.tone('square', 190, 85, 0.09, 0.25);
        for (let i = 0; i < 4; i++) v.noise(0.025, 'bandpass', 2400 + i * 300, 2400, 4, 0.2, 0.05 + i * 0.045);
        v.fm(1320, 2, 2.5, 0.3, 0.2, 0.24);
        break;
      case 'bumper_boing':
        v.fm(880, 2.4, 4, 1.2, 0.36);
        v.fm(1760, 3.01, 2.5, 0.7, 0.15);
        v.tone('triangle', 130, 440, 0.26, 0.36);
        v.tone('triangle', 440, 190, 0.3, 0.22, 0.2);
        v.noise(0.04, 'bandpass', 1800, 1800, 2, 0.25);
        break;
      case 'pinball_launch':
        v.tone('square', 180, 1250, 0.26, 0.16);
        v.tone('sine', 120, 50, 0.2, 0.45, 0.24);
        v.fm(PENTA[0], 3, 2.5, 0.5, 0.24, 0.24);
        v.fm(PENTA[2], 3, 2.5, 0.5, 0.2, 0.32);
        v.fm(PENTA[4], 3, 2.5, 0.6, 0.2, 0.4);
        break;
      case 'pinball_chime': {
        const f = PENTA[(r() * PENTA.length) | 0];
        v.fm(f, 3, 2.2, 0.55, 0.3);
        v.fm(f * 2, 2, 1.5, 0.25, 0.1);
        break;
      }
      case 'pinball_hit': {
        const f = PENTA[(r() * PENTA.length) | 0];
        v.fm(f, 3, 3, 0.6, 0.32);
        v.fm(f * 1.5, 3, 2, 0.4, 0.16, 0.05);
        v.tone('sine', 150, 55, 0.16, 0.5);
        v.noise(0.06, 'bandpass', 900, 600, 1.5, 0.3);
        break;
      }
      case 'pinball_end':
        v.tone('triangle', 950, 180, 0.36, 0.28);
        v.noise(0.12, 'lowpass', 1800, 300, 0.7, 0.3, 0.3);
        break;
      // --- combat feedback ---
      case 'hurt':
        v.tone('sawtooth', 230, 105, 0.13, 0.22);
        v.noise(0.09, 'lowpass', 900, 400, 0.7, 0.35);
        break;
      case 'hitmarker':
        v.tone('sine', 1750, 1750, 0.045, 0.24);
        v.tone('sine', 2600, 2600, 0.05, 0.16, 0.03);
        break;
      case 'kill':
        v.arp([N.E5, N.A5, N.E6], 0.07, 0.28, 0.26);
        v.noise(0.05, 'highpass', 6000, 6000, 0.5, 0.1);
        break;
      case 'death':
        v.tone('sawtooth', 420, 65, 0.65, 0.22);
        v.tone('sine', 210, 40, 0.7, 0.3);
        v.noise(0.4, 'lowpass', 1200, 150, 0.7, 0.25);
        break;
      case 'land':
        v.noise(0.11, 'lowpass', 340, 120, 0.7, 0.45);
        v.tone('sine', 115, 58, 0.1, 0.35);
        break;
      case 'jump':
        v.noise(0.1, 'bandpass', 600, 1600, 1.2, 0.13);
        break;
      case 'springboard':
        v.tone('sawtooth', 310, 245, 0.2, 0.07);
        v.tone('triangle', 110, 270, 0.2, 0.34, 0.08);
        v.tone('triangle', 270, 95, 0.4, 0.24, 0.26);
        v.noise(0.05, 'bandpass', 700, 500, 2, 0.2, 0.08);
        break;
      case 'respawn':
        v.noise(0.35, 'bandpass', 500, 3000, 1.5, 0.14, 0, 0.2);
        v.arp([N.C5, N.G5], 0.1, 0.35, 0.2, 0.15);
        break;
      // --- match stingers (warm FM arcade) ---
      case 'cap_ours':
        v.arp([N.C5, N.E5, N.G5, N.C6], 0.085, 0.4, 0.26);
        v.note(N.E6, 0.6, 0.14, 0.34);
        break;
      case 'cap_theirs':
        v.arp([N.A4, N.F4, N.D4], 0.12, 0.45, 0.26);
        v.tone('sawtooth', N.D4 / 2, N.D4 / 2, 0.5, 0.08, 0.24);
        break;
      case 'overtime':
        for (let i = 0; i < 6; i++) {
          v.note(i % 2 ? N.F5 : N.E5, 0.16, 0.26, i * 0.13);
          v.tone('sawtooth', (i % 2 ? N.F5 : N.E5) / 2, (i % 2 ? N.F5 : N.E5) / 2, 0.12, 0.07, i * 0.13);
        }
        break;
      case 'win':
        v.arp([N.C5, N.E5, N.G5, N.C6, N.E6], 0.1, 0.5, 0.25);
        for (const f of [N.C5, N.E5, N.G5, N.C6]) v.note(f, 1.4, 0.14, 0.55);
        v.note(N.G6, 1.0, 0.1, 0.7);
        break;
      case 'lose':
        v.arp([N.G4, N.Eb4, N.C4, N.G3], 0.2, 0.7, 0.25);
        for (const f of [N.C4 / 2, N.Eb4 / 2, N.G3]) v.note(f, 1.4, 0.12, 0.8);
        break;
      case 'unlock':
        v.arp([N.D5, N.A5], 0.11, 0.4, 0.24);
        v.noise(0.06, 'highpass', 5000, 5000, 0.5, 0.08);
        break;
      case 'ult_ready':
        v.arp([N.G5, N.C6, N.E6], 0.075, 0.5, 0.22);
        v.fm(N.G6, 2, 1.5, 0.7, 0.1, 0.22);
        break;
      case 'count':
        v.tone('square', 660, 660, 0.09, 0.14);
        v.note(660, 0.12, 0.2);
        break;
      case 'go':
        v.tone('square', 990, 990, 0.3, 0.1);
        v.note(990, 0.4, 0.22); v.note(1320, 0.45, 0.18);
        break;
      case 'ui_click':
        v.tone('square', 900, 700, 0.035, 0.13);
        break;
      case 'ui_hover':
        v.tone('sine', 1400, 1400, 0.025, 0.06);
        break;
    }
  }

  // ---------------------------------------------------------------- character movement cues
  mover(id: number, op: 'riptide' | 'clank', pos: Vec3, speed: number, grounded: boolean, riding: boolean, isLocal: boolean): void {
    const c = this.ctx; if (!c || !this.bus || !this.noiseBuf || c.state !== 'running') return;
    try {
      let m = this.movers.get(id);
      if (m && m.op !== op) { this.removeMover(id); m = undefined; }
      const t = c.currentTime;
      if (!m) {
        if (this.movers.size >= MAX_MOVERS) return;
        const pan = this.panner(pos, true), gain = c.createGain();
        gain.gain.value = 0; pan.connect(gain); gain.connect(this.bus);
        m = { op, pan, gain, last: t, nodes: [pan, gain], srcs: [], nextSlosh: t + 0.5, lvx: 0, lvz: 0, lx: pos.x, lz: pos.z, lt: t, phase: 0, foot: 0 };
        if (op === 'riptide') {
          // rolling skate whoosh: band-passed noise, amplitude-chopped by a wheel-rumble LFO
          const s = c.createBufferSource(), f = c.createBiquadFilter(), body = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
          s.buffer = this.noiseBuf; s.loop = true;
          f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.9;
          body.gain.value = 0; lfo.type = 'triangle'; lfo.frequency.value = 8; lg.gain.value = 0;
          s.connect(f); f.connect(body); body.connect(pan); lfo.connect(lg); lg.connect(body.gain);
          s.start(); lfo.start();
          m.filt = f; m.body = body; m.lfo = lfo; m.lfoG = lg;
          m.nodes.push(s, f, body, lfo, lg); m.srcs.push(s, lfo);
        }
        this.movers.set(id, m);
      }
      const dt = Math.max(0.001, t - m.last);
      m.last = t;
      this.setPan(m.pan, pos);
      m.gain.gain.setTargetAtTime(isLocal ? 0.3 : 1, t, 0.05);
      const sp = Math.min(1.6, speed / 7);
      if (op === 'riptide') {
        const on = (grounded || riding) && speed > 0.8 ? 1 : 0;
        const lvl = on * (0.1 + 0.22 * sp) * (riding ? 1.3 : 1);
        m.body!.gain.setTargetAtTime(lvl, t, 0.08);
        m.lfoG!.gain.setTargetAtTime(lvl * 0.55, t, 0.08);
        m.lfo!.frequency.setTargetAtTime(5 + sp * 13, t, 0.1);
        m.filt!.frequency.setTargetAtTime(380 + sp * 1500 + (riding ? 700 : 0), t, 0.1);
        // tank slosh: on sharp direction changes, otherwise every couple of seconds while moving
        const vx = (pos.x - m.lx) / dt, vz = (pos.z - m.lz) / dt;
        const turn = Math.hypot(vx - m.lvx, vz - m.lvz);
        m.lvx += (vx - m.lvx) * Math.min(1, dt * 8); m.lvz += (vz - m.lvz) * Math.min(1, dt * 8);
        m.lx = pos.x; m.lz = pos.z;
        if (t > m.nextSlosh && speed > 1.5 && (turn > 5 || t > m.nextSlosh + 1.6)) {
          m.nextSlosh = t + 0.45;
          const v = this.voice(m.pan, 1, 0.9 + Math.random() * 0.3);
          if (v) {
            v.tone('sine', 380, 720, 0.09, 0.2);
            v.tone('sine', 620, 340, 0.12, 0.16, 0.08);
            v.noise(0.18, 'bandpass', 900, 500, 3, 0.14);
          }
        }
      } else {
        // clank: discrete footfalls whose rate follows speed, each shaking coins in the hopper
        if (grounded && speed > 0.8) {
          m.phase += dt * (1.6 + sp * 2.6);
          if (m.phase >= 1) {
            m.phase -= 1; m.foot ^= 1;
            const v = this.voice(m.pan, 1, m.foot ? 1 : 0.84);
            if (v) {
              v.tone('square', 150, 70, 0.07, 0.3);
              v.fm(410, 3.7, 4, 0.09, 0.28);
              v.noise(0.04, 'bandpass', 1300, 900, 2, 0.25);
              const n = 2 + ((Math.random() * 2) | 0);
              for (let i = 0; i < n; i++) v.fm(3400 + Math.random() * 2200, 2.3, 1.5, 0.07, 0.09, 0.05 + i * 0.045 + Math.random() * 0.02);
            }
          }
        } else m.phase = 0.6;
      }
    } catch { /* ignore */ }
  }

  removeMover(id: number): void {
    const m = this.movers.get(id); if (!m) return;
    this.movers.delete(id);
    this.dispose(m.srcs, m.nodes);
  }

  // ---------------------------------------------------------------- entity loops
  entityLoop(id: number, kind: 'wave' | 'pinball' | 'stream', pos: Vec3): void {
    const c = this.ctx; if (!c || !this.bus || !this.noiseBuf || c.state !== 'running') return;
    try {
      let l = this.loops.get(id);
      const t = c.currentTime;
      if (!l) {
        if (this.loops.size >= 10) return;
        const pan = this.panner(pos, false), gain = c.createGain();
        gain.gain.value = 0; pan.connect(gain); gain.connect(this.bus);
        l = { kind, pan, gain, last: t, nodes: [pan, gain], srcs: [] };
        const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
        s.buffer = this.noiseBuf; s.loop = true;
        let level = 0.3;
        if (kind === 'wave') { f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 0.6; g.gain.value = 0.7; lfo.frequency.value = 3.1; lg.gain.value = 0.25; level = 0.7; }
        else if (kind === 'pinball') {
          f.type = 'lowpass'; f.frequency.value = 150; f.Q.value = 3; g.gain.value = 1.0; lfo.frequency.value = 11; lg.gain.value = 0.5; level = 0.6;
          const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.value = 62 + (id % 5) * 4; og.gain.value = 0.3;
          o.connect(og); og.connect(pan); o.start(); l.nodes.push(o, og); l.srcs.push(o);
        } else { f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 1.4; g.gain.value = 0.22; lfo.frequency.value = 6.3; lg.gain.value = 0.12; level = 0.5; }
        s.connect(f); f.connect(g); g.connect(pan); lfo.connect(lg); lg.connect(g.gain);
        s.start(0, Math.random()); lfo.start();
        l.nodes.push(s, f, g, lfo, lg); l.srcs.push(s, lfo);
        gain.gain.setTargetAtTime(level, t, 0.08);
        this.loops.set(id, l);
      }
      l.last = t;
      this.setPan(l.pan, pos);
    } catch { /* ignore */ }
  }

  removeEntityLoop(id: number): void {
    const l = this.loops.get(id); if (!l) return;
    this.loops.delete(id);
    this.dispose(l.srcs, l.nodes);
  }

  private dispose(srcs: AudioScheduledSourceNode[], nodes: AudioNode[]) {
    for (const s of srcs) { try { s.stop(); } catch { /* ignore */ } }
    for (const n of nodes) { try { n.disconnect(); } catch { /* ignore */ } }
  }

  // ---------------------------------------------------------------- ambience
  setAmbience(on: boolean): void {
    this.ambWanted = on;
    if (on) this.startAmbience(); else this.stopAmbience();
  }
  private startAmbience() {
    const c = this.ctx; if (!c || !this.bus || !this.noiseBuf || this.amb) return;
    try {
      const gain = c.createGain(); gain.gain.value = 0; gain.connect(this.bus);
      gain.gain.setTargetAtTime(1, c.currentTime, 1.5);
      const nodes: AudioNode[] = [gain], srcs: AudioScheduledSourceNode[] = [];
      const layer = (ftype: BiquadFilterType, freq: number, q: number, level: number, lfoHz: number, depth: number, freqDepth = 0) => {
        const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
        s.buffer = this.noiseBuf; s.loop = true; f.type = ftype; f.frequency.value = freq; f.Q.value = q; g.gain.value = level;
        lfo.frequency.value = lfoHz; lg.gain.value = depth;
        s.connect(f); f.connect(g); g.connect(gain); lfo.connect(lg); lg.connect(g.gain);
        if (freqDepth) { const fg = c.createGain(); fg.gain.value = freqDepth; lfo.connect(fg); fg.connect(f.frequency); nodes.push(fg); }
        s.start(0, Math.random()); lfo.start();
        nodes.push(s, f, g, lfo, lg); srcs.push(s, lfo);
      };
      layer('lowpass', 650, 0.5, 0.07, 0.105, 0.055, 250); // slow surf wash
      layer('bandpass', 320, 0.8, 0.035, 0.043, 0.02, 120); // wind
      // faint arcade mains hum with a slow beat
      for (const [f, lvl] of [[100, 0.012], [150.4, 0.006], [200.7, 0.004]]) {
        const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = lvl;
        o.connect(g); g.connect(gain); o.start(); nodes.push(o, g); srcs.push(o);
      }
      const amb = { nodes, srcs, gain, timer: null as ReturnType<typeof setTimeout> | null };
      const gull = () => {
        if (this.amb !== amb) return;
        amb.timer = setTimeout(gull, 6000 + Math.random() * 9000);
        const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 15;
        const pan = c.createStereoPanner(); pan.pan.value = Math.sin(a) * 0.8; pan.connect(gain);
        const v = this.voice(pan, 0.5 * (20 / d), 0.9 + Math.random() * 0.25);
        if (!v) { pan.disconnect(); return; }
        v.nodes.push(pan);
        const n = 2 + ((Math.random() * 3) | 0);
        for (let i = 0; i < n; i++) { v.tone('sawtooth', 1500, 2100, 0.07, 0.05, i * 0.3, 0.03); v.tone('sawtooth', 2100, 1250, 0.2, 0.06, i * 0.3 + 0.07, 0.02); }
      };
      this.amb = amb;
      amb.timer = setTimeout(gull, 3000 + Math.random() * 4000);
    } catch { /* ignore */ }
  }
  private stopAmbience() {
    const a = this.amb; if (!a) return;
    this.amb = null;
    if (a.timer) clearTimeout(a.timer);
    const c = this.ctx;
    if (c) { try { a.gain.gain.setTargetAtTime(0, c.currentTime, 0.2); } catch { /* ignore */ } }
    setTimeout(() => this.dispose(a.srcs, a.nodes), 900);
  }
}
