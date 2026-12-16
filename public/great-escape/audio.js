'use strict';
// Synthesized sound: no audio files needed.
const Audio = {
  ac: null, sfxOn: true, musicOn: true, master: null, sfx: null, music: null, noiseBuf: null,
  musicTimer: null, step16: 0, nextT: 0, tense: 0, alarmOsc: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ac = new AC();
    this.master = this.ac.createGain(); this.master.gain.value = 0.9; this.master.connect(this.ac.destination);
    this.sfx = this.ac.createGain(); this.sfx.gain.value = this.sfxOn ? 1 : 0; this.sfx.connect(this.master);
    this.music = this.ac.createGain(); this.music.gain.value = this.musicOn ? 0.55 : 0; this.music.connect(this.master);
    const len = this.ac.sampleRate; this.noiseBuf = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.nextT = this.ac.currentTime + 0.1;
    this.musicTimer = setInterval(() => this.schedule(), 50);
    this.ambience();
  },
  setSfx(on) { this.sfxOn = on; if (this.sfx) this.sfx.gain.value = on ? 1 : 0; },
  setMusic(on) { this.musicOn = on; if (this.music) this.music.gain.value = on ? 0.55 : 0; },
  tone(f, dur, type = 'sine', vol = 0.1, slide = null, delay = 0, dest = null) {
    if (!this.ac) return;
    const t = this.ac.currentTime + delay, o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, freq, q, vol, delay = 0, type = 'bandpass', dest = null) {
    if (!this.ac) return;
    const t = this.ac.currentTime + delay, s = this.ac.createBufferSource(), f = this.ac.createBiquadFilter(), g = this.ac.createGain();
    s.buffer = this.noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  },
  step() { this.noise(0.06, 1400 + Math.random() * 600, 1.5, 0.07); },
  guardStep(vol) { if (vol > 0.01) { this.noise(0.08, 380 + Math.random() * 100, 1.2, 0.16 * vol); this.tone(70, 0.06, 'sine', 0.12 * vol); } },
  climb() { this.tone(260 + Math.random() * 60, 0.05, 'square', 0.025); },
  door() { this.noise(0.35, 500, 2, 0.12); this.tone(110, 0.25, 'square', 0.04, 70); this.tone(180, 0.08, 'square', 0.03, null, 0.25); this.noise(0.12, 200, 1, 0.2, 0.28); },
  locked() { this.tone(160, 0.08, 'square', 0.06); this.tone(130, 0.12, 'square', 0.06, null, 0.09); },
  key() { [784, 988, 1319, 1568].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.08, null, i * 0.06)); },
  item() { this.tone(660, 0.1, 'triangle', 0.08); this.tone(990, 0.2, 'triangle', 0.07, null, 0.08); },
  click() { this.tone(900, 0.03, 'square', 0.04); },
  lever() { this.noise(0.15, 900, 3, 0.1); this.tone(220, 0.12, 'square', 0.05, 330, 0.05); },
  hide() { this.noise(0.18, 700, 1, 0.08); this.tone(330, 0.1, 'sine', 0.05, 220); },
  suspicious() { this.tone(520, 0.12, 'triangle', 0.07); this.tone(620, 0.16, 'triangle', 0.07, null, 0.12); },
  spotted() { this.tone(880, 0.1, 'square', 0.08); this.tone(1175, 0.25, 'square', 0.08, null, 0.1); },
  camera() { this.tone(1400, 0.06, 'square', 0.05); this.tone(1400, 0.06, 'square', 0.05, null, 0.1); },
  alarm(on) {
    if (!this.ac) return;
    if (on && !this.alarmOsc) {
      const o = this.ac.createOscillator(), g = this.ac.createGain(), lfo = this.ac.createOscillator(), lg = this.ac.createGain();
      o.type = 'sawtooth'; o.frequency.value = 620; lfo.frequency.value = 1.6; lg.gain.value = 220;
      lfo.connect(lg); lg.connect(o.frequency); g.gain.value = 0.045; o.connect(g); g.connect(this.sfx); o.start(); lfo.start();
      this.alarmOsc = { o, lfo, g };
    } else if (!on && this.alarmOsc) {
      const a = this.alarmOsc; a.g.gain.setTargetAtTime(0.0001, this.ac.currentTime, 0.1); setTimeout(() => { a.o.stop(); a.lfo.stop(); }, 400); this.alarmOsc = null;
    }
  },
  caught() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.25, 'sawtooth', 0.06, null, i * 0.13)); this.noise(0.4, 150, 1, 0.3, 0.5); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, i === 6 ? 0.8 : 0.2, 'triangle', 0.09, null, i * 0.11)); },
  // Warden PA: two-tone chime before announcements
  pa() { this.tone(784, 0.35, 'sine', 0.06); this.tone(587, 0.5, 'sine', 0.06, null, 0.3); this.noise(0.6, 3000, 0.7, 0.012, 0.05); },
  // dialogue blip (pitch wobbles so speech feels alive)
  talk(vol = 1) { this.tone(300 + Math.random() * 180, 0.05, 'square', 0.02 * vol); },
  // prison ambience: a low ventilation hum plus distant drips and clanks, quieter than the music
  ambience() {
    if (!this.ac || this.amb) return;
    const s = this.ac.createBufferSource(), f = this.ac.createBiquadFilter(), g = this.ac.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = 0.05;
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start();
    const hum = this.ac.createOscillator(), hg = this.ac.createGain(); hum.frequency.value = 50; hg.gain.value = 0.012; hum.connect(hg); hg.connect(this.sfx); hum.start();
    this.amb = { s, hum };
  },
  checkpoint() { this.tone(660, 0.12, 'triangle', 0.07); this.tone(880, 0.25, 'triangle', 0.07, null, 0.1); },
  // Background suspense loop: plucked bass ostinato, ticking hats, sneaky melody; gets busier when tense.
  schedule() {
    if (!this.ac) return;
    const spb = 60 / 96 / 4;
    while (this.nextT < this.ac.currentTime + 0.2) {
      const s = this.step16 % 64, t = this.nextT, m = this.music;
      const bassLine = [55, 0, 0, 55, 0, 0, 65.4, 0, 55, 0, 0, 55, 0, 49, 0, 52];
      const b = bassLine[s % 16] * (s >= 32 && s < 48 ? 0.89 : 1);
      if (b) this.toneAt(t, b * 2, 0.22, 'triangle', 0.09, m);
      if (s % 4 === 2) this.noiseAt(t, 0.03, 7000, 0.02 + this.tense * 0.03, m);
      if (this.tense > 0.5 && s % 2 === 1) this.noiseAt(t, 0.02, 9000, 0.02, m);
      const mel = { 0: 440, 3: 523, 6: 494, 8: 440, 22: 392, 24: 415, 27: 440, 40: 523, 43: 587, 46: 523, 48: 494, 56: 440, 59: 415 };
      if (mel[s]) this.toneAt(t, mel[s], 0.3, 'sine', 0.035, m);
      if (s === 13 && Math.random() < 0.35) this.noise(0.05, 2500 + Math.random() * 1500, 8, 0.03, t - this.ac.currentTime);          // drip
      if (s === 37 && Math.random() < 0.2) { this.noise(0.25, 300, 2, 0.06, t - this.ac.currentTime); this.tone(90, 0.3, 'square', 0.015, 60, t - this.ac.currentTime); }   // distant clank
      this.nextT += spb; this.step16++;
    }
  },
  toneAt(t, f, dur, type, vol, dest) {
    const o = this.ac.createOscillator(), g = this.ac.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  },
  noiseAt(t, dur, freq, vol, dest) {
    const s = this.ac.createBufferSource(), f = this.ac.createBiquadFilter(), g = this.ac.createGain();
    s.buffer = this.noiseBuf; f.type = 'highpass'; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  },
};
