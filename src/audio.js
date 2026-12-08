// All sound is synthesised, so there are no audio files to load.
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.step = 0; this.nextT = 0; this.intensity = 0; this.chargeOsc = null; }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(ctx.destination);
    this.musicGain = ctx.createGain(); this.musicGain.gain.value = 0.5; this.musicGain.connect(this.master);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    ctx.resume();
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; }

  tone(type, f0, f1, dur, vol, delay = 0, dest = null) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest || this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur, vol, f0, f1, type = 'lowpass', delay = 0, dest = null) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }

  shoot() { this.tone('square', 1100, 160, 0.11, 0.22); this.tone('sawtooth', 420, 60, 0.14, 0.2); this.noise(0.07, 0.25, 6000, 1500, 'highpass'); }
  hit() { this.tone('triangle', 1500, 700, 0.06, 0.25); }
  kill(big) {
    this.noise(big ? 0.7 : 0.32, big ? 0.7 : 0.45, big ? 2400 : 3200, 90);
    this.tone('sine', big ? 150 : 240, 35, big ? 0.6 : 0.28, 0.55);
  }
  hurt() { this.tone('sawtooth', 190, 45, 0.32, 0.5); this.noise(0.22, 0.4, 900, 100); }
  block() { this.tone('triangle', 1900, 2500, 0.12, 0.3); this.tone('sine', 950, 1400, 0.2, 0.25); }
  enemyShot() { this.tone('sine', 300, 720, 0.18, 0.13); }
  blast(p) {
    this.noise(0.9, 0.8, 5000, 60); this.tone('sine', 220, 28, 0.8, 0.8);
    this.tone('sawtooth', 90 + p * 200, 40, 0.4, 0.3);
  }
  fizzle() { this.noise(0.15, 0.15, 800, 200); }
  wave() { [392, 523, 659, 784].forEach((f, i) => this.tone('square', f, f, 0.16, 0.13, i * 0.09)); }
  clear() { [784, 988, 1175].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.2, i * 0.08)); }
  over() { [392, 311, 233, 155].forEach((f, i) => this.tone('sawtooth', f, f * 0.94, 0.4, 0.22, i * 0.2)); }

  // Rising whine while a fist is held.
  charge(p) {
    const c = this.ctx; if (!c) return;
    if (p <= 0) {
      if (this.chargeOsc) { this.chargeOsc.g.gain.setTargetAtTime(0, c.currentTime, 0.03); this.chargeOsc.o.stop(c.currentTime + 0.2); this.chargeOsc = null; }
      return;
    }
    if (!this.chargeOsc) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; g.gain.value = 0; o.connect(g); g.connect(this.master); o.start();
      this.chargeOsc = { o, g };
    }
    this.chargeOsc.o.frequency.setTargetAtTime(90 + p * 520, c.currentTime, 0.04);
    this.chargeOsc.g.gain.setTargetAtTime(0.05 + p * 0.09, c.currentTime, 0.04);
  }

  // Tiny step sequencer: kick, bass and hats that thicken as the fight heats up.
  music(playing) {
    const c = this.ctx; if (!c) return;
    if (!playing) { this.nextT = 0; return; }
    if (this.nextT < c.currentTime) this.nextT = c.currentTime + 0.05;
    const spb = 60 / 126 / 4, bass = [55, 55, 82.4, 55, 65.4, 55, 98, 82.4];
    while (this.nextT < c.currentTime + 0.15) {
      const s = this.step++ % 32, d = this.nextT - c.currentTime, m = this.musicGain;
      if (s % 4 === 0) this.tone('sine', 150, 38, 0.2, 0.75, d, m);
      if (s % 2 === 0 || this.intensity > 0.5) this.tone('sawtooth', bass[(s >> 1) % 8] * (s >= 24 ? 1.19 : 1), bass[(s >> 1) % 8], 0.1, 0.16, d, m);
      if (s % 4 === 2) this.noise(0.04, 0.12 + this.intensity * 0.1, 9000, 7000, 'highpass', d, m);
      if (this.intensity > 0.6 && s % 8 === 4) this.noise(0.12, 0.25, 2500, 900, 'bandpass', d, m);
      this.nextT += spb;
    }
  }
}
