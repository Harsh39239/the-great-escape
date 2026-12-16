'use strict';
// ============================================================================
// THE ESCAPE - engine: canvas, audio, drawing helpers, characters, rooms
// ============================================================================
const W = 960, H = 600;
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const lightCanvas = document.createElement('canvas');
const lctx = lightCanvas.getContext('2d');
let K = 1;          // device pixels per world unit for full-screen "cover" scenes (title)
let DPR = 1, SW = W, SH = H; // device pixel ratio and window size in CSS pixels

// The canvas always fills the whole window; a camera (game.js) decides what part of the world is shown.
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  SW = innerWidth; SH = innerHeight;
  canvas.style.width = SW + 'px';
  canvas.style.height = SH + 'px';
  canvas.width = Math.round(SW * DPR);
  canvas.height = Math.round(SH * DPR);
  lightCanvas.width = canvas.width;
  lightCanvas.height = canvas.height;
  K = DPR * Math.max(SW / W, SH / H);
}
addEventListener('resize', resize);
resize();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b, c, d) => Math.hypot(c - a, d - b);
function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
function ellipse(c, x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }

// ============================================================================
// AUDIO (all synthesized with WebAudio, no files)
// ============================================================================
const Sound = {
  ac: null, master: null, sfx: null, music: null, amb: null, ambFilter: null, muted: false,
  noiseBuf: null, musicTimer: null, mode: 'title', nextChord: 0, chordIdx: 0,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    const ac = this.ac = new A();
    this.master = ac.createGain(); this.master.gain.value = this.muted ? 0 : 0.7; this.master.connect(ac.destination);
    this.sfx = ac.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.music = ac.createGain(); this.music.gain.value = 0.55; this.music.connect(this.master);
    // brown noise buffer
    const len = ac.sampleRate * 3; const buf = ac.createBuffer(1, len, ac.sampleRate); const d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    this.noiseBuf = buf;
    const wbuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const wd = wbuf.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.whiteBuf = wbuf;
    // ambience
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    this.ambFilter = ac.createBiquadFilter(); this.ambFilter.type = 'lowpass'; this.ambFilter.frequency.value = 400;
    this.amb = ac.createGain(); this.amb.gain.value = 0.05;
    src.connect(this.ambFilter); this.ambFilter.connect(this.amb); this.amb.connect(this.master); src.start();
    // low drone
    [55, 55.4, 82.6].forEach((f) => {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ac.createGain(); g.gain.value = 0.018; o.connect(g); g.connect(this.music); o.start();
    });
    this.musicTimer = setInterval(() => this.tickMusic(), 200);
  },
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ac.currentTime, 0.05); },
  setAmbience(room, night) {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    const cfg = night ? [220, 0.035] : room === 'yard' ? [1400, 0.07] : room === 'corridor' ? [520, 0.055] : [320, 0.05];
    this.ambFilter.frequency.setTargetAtTime(cfg[0], t, 0.5);
    this.amb.gain.setTargetAtTime(cfg[1], t, 0.5);
    this.mode = night ? 'night' : 'play';
  },
  tone(freq, dur, type = 'sine', vol = 0.1, slideTo = null, delay = 0, dest = null) {
    if (!this.ac) return;
    const t = this.ac.currentTime + delay;
    const o = this.ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ac.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, freq, q, vol, delay = 0, type = 'bandpass') {
    if (!this.ac) return;
    const t = this.ac.currentTime + delay;
    const s = this.ac.createBufferSource(); s.buffer = this.whiteBuf;
    const f = this.ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t); s.stop(t + dur + 0.05);
  },
  step() { this.noise(0.05, 900 + Math.random() * 500, 1.2, 0.05); },
  pickup() { this.tone(660, 0.12, 'triangle', 0.08); this.tone(990, 0.2, 'triangle', 0.07, null, 0.08); },
  door() { this.tone(90, 0.35, 'square', 0.05, 60); this.noise(0.25, 320, 3, 0.12); this.noise(0.4, 1800, 8, 0.03, 0.05); },
  blip() { this.tone(520 + Math.random() * 160, 0.025, 'square', 0.012); },
  good() { this.tone(523, 0.15, 'triangle', 0.06); this.tone(784, 0.25, 'triangle', 0.06, null, 0.1); },
  bad() { this.tone(220, 0.3, 'sawtooth', 0.04, 140); },
  alert() { this.tone(330, 0.5, 'sawtooth', 0.06, 200); this.tone(336, 0.5, 'sawtooth', 0.05, 205); },
  thud() { this.tone(70, 0.3, 'sine', 0.2, 40); this.noise(0.15, 200, 1, 0.15); },
  sting() { [220, 261.6, 329.6].forEach((f, i) => this.tone(f, 2.5, 'triangle', 0.05, null, i * 0.12, this.music)); },
  tickMusic() {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime;
    if (t < this.nextChord) return;
    const night = this.mode === 'night';
    // A minor - F - C - E (night: Am - Bb - Am - E, tense)
    const prog = night ? [[220, 261.6, 329.6], [233.1, 293.7, 349.2], [220, 261.6, 329.6], [207.7, 246.9, 329.6]]
                       : [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 261.6, 329.6], [164.8, 207.7, 246.9]];
    const ch = prog[this.chordIdx++ % prog.length];
    const len = night ? 3.2 : 5;
    ch.forEach((f) => {
      const o = this.ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f / 2;
      const flt = this.ac.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 700;
      const g = this.ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.022, t + 1.4); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 1.5);
      o.connect(flt); flt.connect(g); g.connect(this.music); o.start(t); o.stop(t + len + 1.6);
    });
    // sparse plucks
    const scale = [440, 523.3, 587.3, 659.3, 784];
    for (let i = 0; i < 3; i++) if (Math.random() < 0.45)
      this.tone(scale[(Math.random() * scale.length) | 0] / (night ? 2 : 1), 1.6, 'sine', 0.02, null, 0.6 + i * 1.3, this.music);
    if (night) for (let i = 0; i < 4; i++) { this.tone(55, 0.18, 'sine', 0.12, 40, i * 0.8); this.tone(55, 0.15, 'sine', 0.08, 40, i * 0.8 + 0.22); }
    this.nextChord = t + len;
  },
};

// ============================================================================
// TEXTURE / DRAW HELPERS
// ============================================================================
function speckle(c, x, y, w, h, n, colors, rng, size = 1.2) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = colors[(rng() * colors.length) | 0];
    c.fillRect(x + rng() * w, y + rng() * h, size * (0.5 + rng()), size * (0.5 + rng()));
  }
}
function stains(c, x, y, w, h, n, rng, color = '0,0,0', a = 0.18) {
  for (let i = 0; i < n; i++) {
    const sx = x + rng() * w, sy = y + rng() * h, r = 10 + rng() * 50;
    const g = c.createRadialGradient(sx, sy, 0, sx, sy, r);
    g.addColorStop(0, `rgba(${color},${a * rng()})`); g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g; c.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
}
function tiles(c, x, y, w, h, ts, base, grout, rng) {
  c.fillStyle = base; c.fillRect(x, y, w, h);
  for (let ty = y; ty < y + h; ty += ts) for (let tx = x; tx < x + w; tx += ts) {
    const v = rng();
    c.fillStyle = v < 0.5 ? `rgba(255,255,255,${v * 0.05})` : `rgba(0,0,0,${(v - 0.5) * 0.22})`;
    c.fillRect(tx, ty, ts, ts);
    if (rng() < 0.08) { // cracked tile
      c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 0.8; c.beginPath();
      c.moveTo(tx + rng() * ts, ty); c.lineTo(tx + rng() * ts, ty + ts * 0.6); c.lineTo(tx + rng() * ts, ty + ts); c.stroke();
    }
  }
  c.strokeStyle = grout; c.lineWidth = 1.2;
  for (let ty = y; ty <= y + h; ty += ts) { c.beginPath(); c.moveTo(x, ty); c.lineTo(x + w, ty); c.stroke(); }
  for (let tx = x; tx <= x + w; tx += ts) { c.beginPath(); c.moveTo(tx, y); c.lineTo(tx, y + h); c.stroke(); }
  speckle(c, x, y, w, h, w * h / 90, ['rgba(0,0,0,.25)', 'rgba(255,255,255,.05)', 'rgba(20,30,20,.2)'], rng);
  stains(c, x, y, w, h, Math.ceil(w * h / 9000), rng);
}
function backWall(c, x, y, w, h, rng) {
  c.fillStyle = '#121513'; c.fillRect(x, y - 16, w, 16);
  c.fillStyle = '#1b1f1c'; c.fillRect(x, y - 3, w, 3);
  const split = y + h * 0.5;
  let g = c.createLinearGradient(0, y, 0, split);
  g.addColorStop(0, '#454a44'); g.addColorStop(1, '#3a3f39');
  c.fillStyle = g; c.fillRect(x, y, w, split - y);
  g = c.createLinearGradient(0, split, 0, y + h);
  g.addColorStop(0, '#3b4b3e'); g.addColorStop(1, '#2d3a2f');
  c.fillStyle = g; c.fillRect(x, split, w, y + h - split);
  c.fillStyle = '#26302a'; c.fillRect(x, split - 2, w, 4);
  c.fillStyle = '#1b201c'; c.fillRect(x, y + h - 7, w, 7);
  // panel seams
  for (let sx = x + 60; sx < x + w; sx += 90 + rng() * 30) {
    c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(sx, y, 1.5, h - 7);
    c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(sx + 1.5, y, 1, h - 7);
  }
  // drips and grime
  for (let i = 0; i < w / 40; i++) {
    const dx = x + rng() * w, dl = 10 + rng() * h * 0.6, dy = y + rng() * 10;
    const dg = c.createLinearGradient(0, dy, 0, dy + dl);
    dg.addColorStop(0, 'rgba(20,18,10,.28)'); dg.addColorStop(1, 'rgba(20,18,10,0)');
    c.fillStyle = dg; c.fillRect(dx, dy, 1.5 + rng() * 3, dl);
  }
  speckle(c, x, y, w, h, w * h / 60, ['rgba(0,0,0,.2)', 'rgba(255,255,255,.04)'], rng);
  // floor contact shadow
  g = c.createLinearGradient(0, y + h, 0, y + h + 34);
  g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(x, y + h, w, 34);
}
function sideWall(c, x, y, w, h) {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#171a18'); g.addColorStop(1, '#222622');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.fillStyle = '#0f1110'; c.fillRect(x, y, w, 3);
}
function bars(c, x1, x2, y, h, gap) {
  for (let x = x1; x <= x2; x += 12) {
    if (gap && x > gap[0] && x < gap[1]) continue;
    const g = c.createLinearGradient(x - 2, 0, x + 3, 0);
    g.addColorStop(0, '#1d211f'); g.addColorStop(0.5, '#6c736c'); g.addColorStop(1, '#202422');
    c.fillStyle = g; c.fillRect(x - 2, y - h, 4.5, h);
  }
  c.fillStyle = '#3a403b'; c.fillRect(x1 - 4, y - h - 4, x2 - x1 + 8, 6);
  c.fillStyle = '#2d322e'; c.fillRect(x1 - 4, y - h * 0.45, x2 - x1 + 8, 4);
  c.fillStyle = '#1e2220'; c.fillRect(x1 - 4, y - 3, x2 - x1 + 8, 5);
}

// ============================================================================
// CHARACTERS
// ============================================================================
const LOOKS = {
  player: { shirt: '#5f6e57', pants: '#4b5745', skin: '#c99a78', hair: '#3b2a1e', hairStyle: 'buzz', patch: true },
  rick: { shirt: '#6e7867', pants: '#56604f', skin: '#b5876a', hair: '#b9b8b0', hairStyle: 'bald-sides', beard: '#a8a69c', patch: true, seed: 2 },
  mike: { shirt: '#56664e', pants: '#46533f', skin: '#d6a985', hair: '#141210', hairStyle: 'slick', patch: true, rolled: true, seed: 4 },
  james: { shirt: '#2b3a50', pants: '#1e2734', skin: '#8a6048', hair: '#1a1410', hairStyle: 'buzz', cap: '#161d2a', badge: true, belt: true, seed: 6 },
  guard: { shirt: '#2a3546', pants: '#1d2531', skin: '#c49473', hair: '#2a2018', hairStyle: 'buzz', cap: '#161d2a', badge: true, belt: true, seed: 8 },
  brick: { shirt: '#5a6652', pants: '#454f40', skin: '#9c7058', hair: '#9c7058', hairStyle: 'bald', patch: true, scale: 1.22, tattoo: true, seed: 9 },
  inmate1: { shirt: '#59654f', pants: '#47513f', skin: '#7a5440', hair: '#0e0c0b', hairStyle: 'buzz', patch: true, seed: 11 },
  inmate2: { shirt: '#626c58', pants: '#4a5444', skin: '#e0b896', hair: '#7a4a28', hairStyle: 'messy', patch: true, seed: 13 },
};

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

function drawPerson(c, x, y, dir, phase, moving, L, t) {
  const s = L.scale || 1;
  c.save(); c.translate(x, y); c.scale(s, s);
  const bob = moving ? Math.abs(Math.sin(phase)) * 1.8 : Math.sin(t * 2 + (L.seed || 0)) * 0.5;
  const sw = moving ? Math.sin(phase) : 0;
  const side = dir === 'left' || dir === 'right';
  const fl = dir === 'left' ? -1 : 1;
  // shadow
  c.fillStyle = 'rgba(0,0,0,.42)'; ellipse(c, 0, 0, 12, 4.5);
  // legs
  c.fillStyle = L.pants;
  if (side) {
    c.fillRect(-3 + sw * 4, -17, 6, 16); c.fillStyle = shade(L.pants, -15); c.fillRect(-3 - sw * 4, -17, 6, 16);
    c.fillStyle = '#121212'; c.fillRect(-3 + sw * 4 + (fl > 0 ? 1 : -2), -3, 7, 3); c.fillRect(-3 - sw * 4 + (fl > 0 ? 1 : -2), -3, 7, 3);
  } else {
    const a = sw * 3;
    c.fillRect(-7, -17 + Math.max(0, a), 6, 16 - Math.max(0, a));
    c.fillRect(1, -17 + Math.max(0, -a), 6, 16 - Math.max(0, -a));
    c.fillStyle = '#121212'; c.fillRect(-7, -3 - Math.max(0, a) * 0.3, 6, 3); c.fillRect(1, -3 - Math.max(0, -a) * 0.3, 6, 3);
  }
  const ty = -37 - bob;
  const armC = shade(L.shirt, -18);
  // arms (back)
  if (!side) {
    c.fillStyle = armC;
    c.fillRect(-13, ty + 3 + sw * 2, 4.5, 15); c.fillRect(8.5, ty + 3 - sw * 2, 4.5, 15);
    c.fillStyle = L.skin;
    c.fillRect(-13, ty + 17 + sw * 2, 4.5, 3.5); c.fillRect(8.5, ty + 17 - sw * 2, 4.5, 3.5);
    if (L.rolled) { c.fillRect(-13, ty + 11 + sw * 2, 4.5, 6); c.fillRect(8.5, ty + 11 - sw * 2, 4.5, 6); }
  }
  // torso
  const tg = c.createLinearGradient(0, ty, 0, ty + 22);
  tg.addColorStop(0, shade(L.shirt, 10)); tg.addColorStop(1, shade(L.shirt, -14));
  c.fillStyle = tg; rr(c, -10, ty, 20, 22, 5); c.fill();
  if (dir === 'down') {
    c.fillStyle = shade(L.shirt, -25); c.beginPath(); c.moveTo(-4, ty); c.lineTo(0, ty + 5); c.lineTo(4, ty); c.fill();
    if (L.patch) { c.fillStyle = '#c8c6b2'; c.fillRect(2.5, ty + 7, 5.5, 3.5); c.fillStyle = '#555'; c.fillRect(3.3, ty + 8.3, 3.8, 0.8); }
    if (L.badge) { c.fillStyle = '#c9a44a'; circle(c, -5, ty + 7, 2); }
  }
  if (L.belt) { c.fillStyle = '#111418'; c.fillRect(-10, ty + 17, 20, 3); c.fillStyle = '#8a8a7a'; c.fillRect(-1.5, ty + 17, 3, 3); }
  if (L.tattoo && !side) { c.fillStyle = 'rgba(30,40,60,.6)'; c.fillRect(-13, ty + 8, 4.5, 5); }
  // arm (front, side view)
  if (side) {
    c.save(); c.translate(0, ty + 4); c.rotate(-sw * 0.55);
    c.fillStyle = armC; c.fillRect(-2.5, 0, 5, 14); c.fillStyle = L.skin; c.fillRect(-2.5, 13, 5, 3.5);
    c.restore();
  }
  // head
  const hy = ty - 9;
  c.fillStyle = L.skin; circle(c, 0, hy, 8.5);
  c.fillStyle = shade(L.skin, -20); c.fillRect(-3, hy + 7, 6, 3); // neck
  c.fillStyle = L.hair;
  const hs = L.hairStyle;
  if (dir === 'up') {
    if (hs !== 'bald') circle(c, 0, hy - 0.5, 8.7);
    if (hs === 'bald-sides') { c.fillStyle = L.skin; circle(c, 0, hy - 3, 6); }
  } else {
    if (hs === 'buzz' || hs === 'slick' || hs === 'messy') {
      c.beginPath(); c.arc(0, hy - 1, 8.9, Math.PI * 1.02, Math.PI * 1.98); c.fill();
      if (side) { c.beginPath(); c.arc(-fl * 2, hy, 8.6, fl > 0 ? Math.PI * 0.6 : Math.PI * 1.9, fl > 0 ? Math.PI * 1.5 : Math.PI * 0.4); c.fill(); }
      if (hs === 'slick') { c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(-4, hy - 8.5, 6, 1.2); }
      if (hs === 'messy') { c.beginPath(); c.moveTo(-8, hy - 4); c.lineTo(-5, hy - 11); c.lineTo(-1, hy - 7); c.lineTo(3, hy - 12); c.lineTo(8, hy - 4); c.fill(); }
    } else if (hs === 'bald-sides') {
      c.fillRect(-8.6, hy - 3, 3, 6); c.fillRect(5.6, hy - 3, 3, 6);
    }
    // face
    c.fillStyle = '#141414';
    if (dir === 'down') { c.fillRect(-3.8, hy, 1.8, 2); c.fillRect(2, hy, 1.8, 2); }
    else { c.fillRect(fl * 4 - 0.9, hy, 1.8, 2); }
    if (L.beard) {
      c.fillStyle = L.beard; c.beginPath();
      if (dir === 'down') c.arc(0, hy + 2, 7.6, Math.PI * 0.05, Math.PI * 0.95);
      else c.arc(fl * 2, hy + 2, 6.8, fl > 0 ? -0.3 : Math.PI * 0.55, fl > 0 ? Math.PI * 0.45 : Math.PI * 1.3);
      c.fill();
    }
    if (L === LOOKS.mike && dir === 'down') { c.fillStyle = '#5a2a20'; c.fillRect(-2.5, hy + 4, 5, 1); }
  }
  if (L.cap) {
    c.fillStyle = L.cap; c.beginPath(); c.arc(0, hy - 2, 9.2, Math.PI, 0); c.fill();
    c.fillRect(-9.2, hy - 3, 18.4, 2.5);
    if (dir === 'down') { c.fillStyle = shade(L.cap, -8); c.fillRect(-8, hy - 1.5, 16, 2.4); c.fillStyle = '#c9a44a'; c.fillRect(-1.2, hy - 8, 2.4, 2.4); }
    else if (side) { c.fillStyle = shade(L.cap, -8); c.fillRect(fl > 0 ? 2 : -12, hy - 1.5, 10, 2.4); }
  }
  c.restore();
}

// ============================================================================
// ITEM ICONS
// ============================================================================
const ITEM_INFO = {
  note: { name: 'Old Note', desc: 'Left by the last guy in Cell 14.' },
  cigarettes: { name: 'Cigarettes', desc: 'Prison currency. Rick loves these.' },
  spoon: { name: 'Bent Spoon', desc: 'Flat enough to turn a screw.' },
  case_file: { name: 'Release Page', desc: 'A release order for #4471. Stamped HOLD.' },
  wrench: { name: 'Wrench', desc: 'Heavy. Good for rusted bolts.' },
  keycard: { name: 'Staff Keycard', desc: 'Opens the laundry door.' },
  guard_jacket: { name: 'Guard Jacket', desc: 'Look like staff in the dark.' },
  map_sketch: { name: "Rick's Map", desc: 'The drain tunnels, in pencil.' },
};
function drawItemIcon(c, key) {
  c.save();
  switch (key) {
    case 'note':
      c.translate(19, 19); c.rotate(-0.15); c.fillStyle = '#d9cfae'; c.fillRect(-11, -14, 22, 28);
      c.fillStyle = '#6b5f45'; for (let i = 0; i < 6; i++) c.fillRect(-8, -10 + i * 4, 12 + (i % 2) * 4, 1.2); break;
    case 'cigarettes':
      c.fillStyle = '#a8483a'; c.fillRect(9, 8, 20, 24); c.fillStyle = '#e4ddc9'; c.fillRect(9, 8, 20, 9);
      c.fillStyle = '#f0e9d8'; c.fillRect(12, 4, 4, 6); c.fillRect(18, 3, 4, 7); c.fillStyle = '#c78a4a'; c.fillRect(18, 3, 4, 2); break;
    case 'spoon':
      c.translate(19, 19); c.rotate(0.7); c.fillStyle = '#a9b0ab'; ellipse(c, 0, -9, 5.5, 8); c.fillRect(-1.5, -2, 3, 16);
      c.fillStyle = 'rgba(255,255,255,.4)'; ellipse(c, -1.5, -11, 1.5, 3); break;
    case 'case_file':
      c.fillStyle = '#ecebe4'; c.fillRect(8, 4, 22, 30); c.fillStyle = '#777'; for (let i = 0; i < 5; i++) c.fillRect(11, 8 + i * 4, 16, 1);
      c.save(); c.translate(19, 26); c.rotate(-0.25); c.strokeStyle = '#b8402f'; c.lineWidth = 1.6; c.strokeRect(-9, -4, 18, 8);
      c.fillStyle = '#b8402f'; c.font = 'bold 6px monospace'; c.fillText('HOLD', -7, 2); c.restore(); break;
    case 'wrench':
      c.translate(19, 19); c.rotate(-0.8); c.fillStyle = '#8f9893'; c.fillRect(-2.5, -6, 5, 20);
      c.beginPath(); c.arc(0, -9, 6.5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#1a1d1b'; c.fillRect(-2, -16, 4, 7); break;
    case 'keycard':
      c.fillStyle = '#9fb1bf'; rr(c, 6, 10, 26, 18, 3); c.fill(); c.fillStyle = '#2b3a50'; c.fillRect(6, 14, 26, 4);
      c.fillStyle = '#d6c27a'; c.fillRect(10, 21, 6, 4); break;
    case 'guard_jacket':
      c.fillStyle = '#2b3a50'; c.beginPath(); c.moveTo(10, 8); c.lineTo(28, 8); c.lineTo(34, 18); c.lineTo(30, 20); c.lineTo(29, 33);
      c.lineTo(9, 33); c.lineTo(8, 20); c.lineTo(4, 18); c.fill(); c.fillStyle = '#c9a44a'; circle(c, 14, 15, 1.8);
      c.fillStyle = '#1a2230'; c.fillRect(18.5, 9, 1.2, 24); break;
    case 'map_sketch':
      c.fillStyle = '#d2c7a4'; c.fillRect(5, 7, 28, 24); c.strokeStyle = '#4a4232'; c.lineWidth = 1.2; c.beginPath();
      c.moveTo(8, 27); c.lineTo(15, 20); c.lineTo(15, 13); c.lineTo(25, 13); c.lineTo(30, 10); c.stroke();
      c.strokeStyle = '#a2402f'; c.beginPath(); c.moveTo(27, 7); c.lineTo(31, 11); c.moveTo(31, 7); c.lineTo(27, 11); c.stroke(); break;
  }
  c.restore();
}
