// Procedural WebAudio: granite rumble, brush hiss, stone clack, crowd swell.
// Everything is synthesised from noise buffers and oscillators — no assets.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.rumbleGain = null;
    this.brushGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(ctx.destination);

    // Shared noise buffer, two seconds of white noise.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Stone rumble: looped noise through a low, resonant filter.
    this.rumbleGain = this.loopNoise(90, 1.6, 0);
    // Brush hiss: brighter band, follows sweeping effort.
    this.brushGain = this.loopNoise(2600, 0.7, 0);
    return true;
  }

  loopNoise(freq, q, gain) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = freq < 400 ? 'lowpass' : 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start();
    return g;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  // Called every frame with the running stone's speed and sweep effort.
  update(speed, sweepEffort) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rumble = Math.min(0.34, speed * 0.045);
    this.rumbleGain.gain.setTargetAtTime(rumble, t, 0.08);
    this.brushGain.gain.setTargetAtTime(Math.min(0.20, sweepEffort * 0.20), t, 0.05);
  }

  clack(power) {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = Math.min(0.6, 0.12 + power * 0.14);
    // Granite knock: short filtered noise burst plus a woody body tone.
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900 + Math.random() * 700;
    bp.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.12);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 0.5, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(og).connect(this.master);
    osc.start(t); osc.stop(t + 0.12);
  }

  shout(word) {
    // The skip's call, as a two-note horn-ish blip pitched by urgency.
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const base = word === 'hard' ? 520 : 392;
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = base * (i ? 1.26 : 1);
      const g = ctx.createGain();
      const at = t + i * 0.13;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.10, at + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
      osc.connect(g).connect(this.master);
      osc.start(at); osc.stop(at + 0.2);
    }
  }

  crowd(big) {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.45;
    const g = ctx.createGain();
    const peak = big ? 0.30 : 0.14;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, t + (big ? 2.4 : 1.2));
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 2.6);
  }

  ui() {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 880;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + 0.09);
  }
}
