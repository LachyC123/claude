// Synthesised WebAudio layers under generated samples (assets/sfx: hits, crowd, horn) and the announcer (assets/voice).
const SFX = ['hit_heavy', 'hit_med', 'crowd_ooh', 'horn', 'whistle', 'net', 'post', 'roar', 'amb_crowd', 'chant'];
export class Audio {
  constructor() {
    this.ctx = null; this.vol = 0.8; this.voiceOn = true; this.voice = {}; this.lastVoice = 0; this.smp = {};
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    this.duck = ctx.createGain(); // used for the silence beat before a big hit
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.duck.connect(comp); comp.connect(this.master); this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.duck); this.sfx.gain.value = this.isDemo ? 0.18 : 1;
    this.amb = ctx.createGain(); this.amb.gain.value = 0; this.amb.connect(this.duck);
    // noise buffer
    const len = ctx.sampleRate * 2; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this._ambience();
    this._loadVoice();
    this._loadSfx();
  }
  demo(on) { this.isDemo = on; if (this.sfx) this.sfx.gain.value = on ? 0.18 : 1; }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }

  _noise(dur, { type = 'lowpass', f0 = 1000, f1 = f0, q = 1, gain = 0.5, attack = 0.005, out = this.sfx, when = 0 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  _tone(dur, { type = 'sine', f0 = 440, f1 = f0, gain = 0.3, attack = 0.005, out = this.sfx, when = 0 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }

  async _loadSfx() {
    await Promise.all(SFX.map(async (n) => {
      try { const ab = await (await fetch(`assets/sfx/${n}.mp3`)).arrayBuffer(); this.smp[n] = await this.ctx.decodeAudioData(ab); } catch (e) { /* synth only */ }
    }));
    if (this.smp.amb_crowd) {
      const s = this.ctx.createBufferSource(); s.buffer = this.smp.amb_crowd; s.loop = true;
      const g = this.ctx.createGain(); g.gain.value = 0.55; s.connect(g); g.connect(this.amb); s.start();
      this.murmur.gain.value = 0.015;
    }
    if (this.smp.chant) {
      const s = this.ctx.createBufferSource(); s.buffer = this.smp.chant; s.loop = true;
      this.chantG = this.ctx.createGain(); this.chantG.gain.value = 0; s.connect(this.chantG); this.chantG.connect(this.sfx); s.start();
    }
  }
  // returns false if the sample isn't loaded, so callers can fall back to synthesis
  sample(n, gain = 1, rate = 1, when = 0) {
    const b = this.smp[n]; if (!b || !this.ctx) return false;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = this.ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(this.sfx); s.start(this.ctx.currentTime + when);
    return true;
  }
  chant(on) {
    if (!this.chantG) return;
    const want = on ? 0.5 : 0;
    if (this._chantOn === want) return; this._chantOn = want;
    this.chantG.gain.setTargetAtTime(want, this.ctx.currentTime, on ? 0.6 : 0.4);
  }

  play(name, k = 1) {
    if (!this.ctx) return;
    switch (name) {
      case 'hitHeavy':
        this.sample('hit_heavy', 1.1 * k, 0.92);
        this._tone(0.5, { f0: 90, f1: 26, gain: 0.9 }); this._noise(0.08, { type: 'highpass', f0: 2500, gain: 0.35 });
        break;
      case 'hitMed':
        if (!this.sample('hit_med', 0.95 * k, 0.9 + Math.random() * 0.2)) this.play('hit');
        this._tone(0.2, { f0: 120, f1: 40, gain: 0.55 * k });
        break;
      case 'bodyfall': // a body landing on hardwood
        this._tone(0.18, { f0: 95, f1: 38, gain: 0.55 * k }); this._noise(0.14, { f0: 900, f1: 150, gain: 0.3 * k });
        this.sample('hit_med', 0.35 * k, 0.62);
        break;
      case 'boards': // into the dasher boards: thump plus glass rattle
        this.sample('hit_med', 0.9 * k, 0.7); this._noise(0.5, { type: 'bandpass', f0: 2400, f1: 1500, q: 3, gain: 0.25 * k, attack: 0.01 });
        this._tone(0.35, { type: 'triangle', f0: 70, f1: 45, gain: 0.5 * k }); this._crowd(1, 1);
        break;
      case 'glove': this._noise(0.06, { type: 'bandpass', f0: 1200, f1: 700, q: 1.2, gain: 0.35 * k }); this._tone(0.06, { f0: 220, f1: 120, gain: 0.25 * k }); break;
      case 'crowdOoh': if (!this.sample('crowd_ooh', 0.9 * k)) this._crowd(1.2, 1.4); break;
      case 'catch': this._tone(0.12, { f0: 190, f1: 90, gain: 0.35 * k }); this._noise(0.05, { f0: 2500, gain: 0.12 * k }); break;
      case 'pass': this._noise(0.18, { type: 'bandpass', f0: 600, f1: 2200, q: 2, gain: 0.25 }); break;
      case 'throw': this._noise(0.28, { type: 'bandpass', f0: 400, f1: 3000, q: 1.5, gain: 0.45 * k }); this._tone(0.1, { f0: 140, f1: 70, gain: 0.3 }); break;
      case 'express': this._noise(0.4, { type: 'bandpass', f0: 300, f1: 5000, q: 2, gain: 0.6 }); this._tone(0.25, { type: 'sawtooth', f0: 90, f1: 40, gain: 0.25 }); break;
      case 'bounce': this._tone(0.08, { f0: 130 * k + 60, f1: 60, gain: Math.min(0.3, 0.08 + 0.02 * k) }); break;
      case 'wall': this._noise(0.12, { f0: 900, f1: 200, gain: Math.min(0.5, 0.1 + 0.03 * k) }); this._tone(0.25, { type: 'triangle', f0: 220, f1: 180, gain: 0.08 }); break;
      case 'bump': this._tone(0.16, { f0: 120, f1: 50, gain: 0.6 }); this._noise(0.12, { f0: 1800, f1: 300, gain: 0.35 }); break;
      case 'hit': this._tone(0.22, { f0: 110, f1: 35, gain: 0.8 }); this._noise(0.2, { f0: 3000, f1: 250, gain: 0.55 }); break;
      case 'stamp':
        this._tone(0.45, { type: 'square', f0: 85, f1: 28, gain: 0.55 }); this._tone(0.3, { f0: 160, f1: 40, gain: 0.9 });
        this._noise(0.45, { f0: 5000, f1: 120, gain: 0.8 }); this._crowd(0.9, 1.6); break;
      case 'whiff': this._noise(0.22, { type: 'bandpass', f0: 1800, f1: 500, q: 3, gain: 0.25 }); break;
      case 'juke': this._noise(0.25, { type: 'bandpass', f0: 800, f1: 4000, q: 4, gain: 0.3 }); this._crowd(0.35, 0.9); break;
      case 'skid': this._noise(0.35, { type: 'bandpass', f0: 2400, f1: 900, q: 6, gain: 0.18 }); break;
      case 'squeak': { // rubber sole on a sports floor
        const f = 2200 + Math.random() * 1600;
        this._tone(0.09, { type: 'sine', f0: f, f1: f * 1.25, gain: 0.05 * k }); this._tone(0.07, { type: 'triangle', f0: f * 0.5, f1: f * 0.62, gain: 0.03 * k, when: 0.02 }); break;
      }
      case 'post': this.sample('post', 0.7 * k); this._tone(0.9, { type: 'triangle', f0: 880, f1: 860, gain: 0.22 * k }); this._tone(0.7, { type: 'sine', f0: 1320, f1: 1290, gain: 0.12 * k }); this._tone(0.12, { f0: 200, f1: 80, gain: 0.4 }); break;
      case 'net': this.sample('net', 0.6 * k); this._noise(0.45, { type: 'bandpass', f0: 2600, f1: 900, q: 1.2, gain: 0.25 * k, attack: 0.02 }); break;
      case 'save': this._tone(0.14, { f0: 150, f1: 60, gain: 0.6 }); this._noise(0.1, { f0: 2200, f1: 500, gain: 0.3 }); this._crowd(0.9, 1.2); break;
      case 'toss': this._noise(0.3, { type: 'bandpass', f0: 500, f1: 2000, q: 2, gain: 0.2 }); break;
      case 'stomp': this._tone(0.18, { f0: 70, f1: 38, gain: 0.5 }); this._noise(0.12, { f0: 400, f1: 120, gain: 0.35 }); this._noise(0.08, { type: 'highpass', f0: 3000, gain: 0.05 }); break;
      case 'clap': for (let i = 0; i < 6; i++) this._noise(0.06, { type: 'bandpass', f0: 1400 + Math.random() * 900, q: 1.5, gain: 0.12, when: Math.random() * 0.04 }); break;
      case 'whistle': if (!this.sample('whistle', 0.6)) this._whistle(0.5); break;
      case 'whistle3': this._whistle(0.18); this._whistle(0.18, 0.25); this._whistle(0.6, 0.5); break;
      case 'goal': if (!this.sample('horn', 0.7)) this._klaxon(); if (!this.sample('roar', 0.9)) this._crowd(2.6, 2.2); break;
      case 'block': this._tone(0.12, { f0: 160, f1: 60, gain: 0.5 }); this._noise(0.1, { f0: 1500, f1: 400, gain: 0.3 }); this._crowd(0.5, 0.8); break;
      case 'blip': this._tone(0.06, { type: 'square', f0: 880, gain: 0.06 }); break;
      case 'join': this._tone(0.08, { type: 'square', f0: 660, gain: 0.08 }); this._tone(0.12, { type: 'square', f0: 990, gain: 0.08, when: 0.08 }); break;
      case 'beep': this._tone(0.15, { type: 'square', f0: 520, gain: 0.1 }); break;
      case 'go': this._tone(0.4, { type: 'square', f0: 1040, gain: 0.12 }); break;
      case 'charge': this._tone(0.06, { type: 'triangle', f0: 300 + k * 700, gain: 0.05 }); break;
      case 'horn': if (!this.sample('horn', 0.8)) this._klaxon(1.6); if (!this.sample('roar', 0.7)) this._crowd(2.5, 1.6); break;
      case 'ooh': this._crowd(1.1, 0.8); break;
    }
  }

  // the hit lands into silence: drop everything, then the crunch
  silenceBeat(ms = 150) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = this.duck.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.0, t + 0.015);
    g.setValueAtTime(0, t + ms / 1000); g.linearRampToValueAtTime(1, t + ms / 1000 + 0.01);
  }

  _whistle(dur, when = 0) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.frequency.value = 2650;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 34; const lg = ctx.createGain(); lg.gain.value = 140;
    lfo.connect(lg); lg.connect(o.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.02);
    g.gain.setValueAtTime(0.13, t + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }
  _klaxon(dur = 1.1) {
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [196, 247]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1400;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
      g.gain.setValueAtTime(0.16, t + dur - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(fl); fl.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  _crowd(dur, k = 1) {
    // a roar: band of noise that swells
    this._noise(dur, { type: 'bandpass', f0: 700, f1: 500, q: 0.7, gain: 0.22 * k, attack: dur * 0.25 });
    this._noise(dur * 0.9, { type: 'bandpass', f0: 1600, f1: 1100, q: 1.2, gain: 0.1 * k, attack: dur * 0.3 });
  }
  _ambience() {
    const ctx = this.ctx;
    // the building: a low hum from the rig, a crowd murmur under the roof (replaced by the recorded crowd when it loads)
    for (const [f, gv] of [[100, 0.008], [200.5, 0.003]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 300;
      const g = ctx.createGain(); g.gain.value = gv; o.connect(fl); fl.connect(g); g.connect(this.amb); o.start();
    }
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.17; const lg = ctx.createGain(); lg.gain.value = 0.02;
    const g = this.murmur = ctx.createGain(); g.gain.value = 0.06; lfo.connect(lg); lg.connect(g.gain);
    s.connect(f); f.connect(g); g.connect(this.amb); s.start(); lfo.start();
  }
  ambience(on) { if (!this.ctx) return; this.amb.gain.setTargetAtTime(on ? 1 : 0.35, this.ctx.currentTime, 0.4); }

  async _loadVoice() {
    try {
      const r = await fetch('assets/voice/manifest.json'); if (!r.ok) return;
      const list = await r.json();
      for (const [key, files] of Object.entries(list)) {
        this.voice[key] = [];
        for (const fn of files) {
          try { const ab = await (await fetch('assets/voice/' + fn)).arrayBuffer(); this.voice[key].push(await this.ctx.decodeAudioData(ab)); } catch (e) { /* skip */ }
        }
      }
    } catch (e) { /* no voice pack */ }
  }
  say(key, force = false) {
    if (!this.ctx || !this.voiceOn) return;
    const list = this.voice[key]; if (!list || !list.length) return;
    const now = performance.now();
    if (!force && now - this.lastVoice < 1400) return;
    this.lastVoice = now;
    const s = this.ctx.createBufferSource(); s.buffer = list[(Math.random() * list.length) | 0];
    const g = this.ctx.createGain(); g.gain.value = 1.1; s.connect(g); g.connect(this.master); s.start();
  }
}
