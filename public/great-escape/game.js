'use strict';
// THE GREAT ESCAPE: a side-view stealth platformer.
const $ = (id) => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
const lcv = document.createElement('canvas'), lctx = lcv.getContext('2d');
let DPR = 1, SW = 0, SH = 0;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); SW = window.innerWidth; SH = window.innerHeight;
  cv.width = Math.round(SW * DPR); cv.height = Math.round(SH * DPR); lcv.width = cv.width; lcv.height = cv.height;
}
window.addEventListener('resize', resize); resize();

// ───────── constants ─────────
const SPEED = 145, ACCEL = 1400, CLIMB_SPEED = 135, PR = 14, CONE = 240, CAM_HALF = 0.2, CAM_EXPOSE = 0.5;   // a camera needs half a second to lock on: dash through, don't linger
const TOP = 64, SLAB = 26, DOOR_H = 118, REACH = 36;
// Per-level difficulty: later levels have faster, sharper guards who glance back more often.
const DIFF = [
  { speed: 1, vision: 1, react: 1, cam: 1, look: 0 },
  { speed: 1, vision: 1, react: 1, cam: 1, look: 0 },
  { speed: 1, vision: 1, react: 1.05, cam: 1, look: 0 },
  { speed: 1.06, vision: 1, react: 1.12, cam: 1.1, look: 0.25 },
  { speed: 1.12, vision: 1.04, react: 1.22, cam: 1.2, look: 0.4 },
  { speed: 1.2, vision: 1.08, react: 1.32, cam: 1.3, look: 0.55 },
];
const KEY_COLORS ={ yellow: '#ffd23f', blue: '#4aa8ff', red: '#ff4b3e', green: '#5ee07a' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const clone = (o) => JSON.parse(JSON.stringify(o));

// ───────── progress & settings ─────────
const SAVE_KEY = 'great-escape-v1';
let prog = { unlocked: 1, stars: [], times: [], sfx: true, music: true, hints: true, voice: true, talkVoice: true };
try { Object.assign(prog, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* fresh start */ }
prog.tele = fixTelemetry(Object.assign(newTelemetry(), prog.tele || {}));
function saveProg() { try { localStorage.setItem(Account.key(), JSON.stringify(prog)); } catch (e) { /* storage full or blocked */ } Account.sync(); }
Audio.sfxOn = prog.sfx; Audio.musicOn = prog.music;

// ───────── state ─────────
let mode = 'menu';           // menu | intro | play | pause | caught | win | modal
let S = null;                // current level run
let gameTime = 0;
const view = { x: 0, y: 0, s: 1 };
let staticCanvas = null, staticScale = 1;
const input = { L: false, R: false };

function newWorld() { return { keys: [], card: false, codes: [], opened: [], taken: [], searched: [], levers: [], fuses: [], camsOff: [] }; }

function startLevel(i, demo = false) {
  const L = LEVELS[i];
  S = {
    i, L, demo, time: 0, detections: 0, caughts: 0, alarm: 0, shake: 0,
    world: newWorld(), doors: L.doors.map((d) => ({ ...d, anim: 0, shake: 0 })),
    P: null, guards: [], cams: [], cp: null, cpIndex: -1, parts: [], lamps: [], tip: null, target: null,
  };
  S.diff = DIFF[i] || DIFF[DIFF.length - 1];
  S.plan = null; S.tac = { ...NEUTRAL_TACTICS }; S.idleT = 6; S.route = null; S.flags = {}; S.stones = i >= 4 ? 3 : 0; S.stoneFx = null; S.seed = (Math.random() * 4294967296) >>> 0;
  if (!demo) Story.onLevelStart(i);
  buildStatic(L);
  S.cp = { x: L.start.x, p: L.start.p, world: clone(S.world) };
  resetActors();
  updateView(0, true);
  if (!demo) {
    Audio.alarm(false);
    $('hudLevelNum').textContent = i + 1; $('hudLevelName').textContent = L.name;
    hudCache = {}; updateHUD();
    showIntro();
    AI.requestPlan(i, prog.tele).then((plan) => { if (S && S.i === i && !S.demo) applyPlan(plan); });
  }
}
// The AI Warden's orders: bounded multipliers on top of the level's own difficulty.
// The Warden's grip tightens as you go deeper: no say on Level 1, a light touch on Level 2, full control from Level 3.
const WARDEN_WEIGHT = [0, 0.3, 0.5, 1, 1, 1];
function wardenTactics(t, i) {
  const w = WARDEN_WEIGHT[i] ?? 1, out = { ...NEUTRAL_TACTICS };
  for (const k of ['guard_speed', 'vision', 'reaction', 'camera_speed']) out[k] = 1 + ((t[k] ?? 1) - 1) * w;
  out.lookback = i >= 3 && !!t.lookback;
  out.inspect_hide_kind = i >= 3 ? t.inspect_hide_kind || 'none' : 'none';
  out.patrol_shift = i >= 3 ? t.patrol_shift || 'none' : 'none';
  out.unpredictable = i >= 2 && !!t.unpredictable;
  out.extra_security = i >= 3 ? t.extra_security || 'none' : 'none';
  // Hard limit, whatever the AI asks for: a level can only stack so many counter-measures.
  const budget = [0, 1, 2, 4, 5, 5][i] ?? 5;
  const counters = [
    ['inspect_hide_kind', (o) => o.inspect_hide_kind !== 'none', (o) => (o.inspect_hide_kind = 'none')],
    ['lookback', (o) => o.lookback, (o) => (o.lookback = false)],
    ['unpredictable', (o) => o.unpredictable, (o) => (o.unpredictable = false)],
    ['guard_speed', (o) => o.guard_speed > 1.05, (o) => (o.guard_speed = 1)],
    ['reaction', (o) => o.reaction > 1.08, (o) => (o.reaction = 1)],
    ['patrol_shift', (o) => o.patrol_shift !== 'none', (o) => (o.patrol_shift = 'none')],
    ['camera_speed', (o) => o.camera_speed > 1.08, (o) => (o.camera_speed = 1)],
    ['vision', (o) => o.vision > 1.02, (o) => (o.vision = 1)],
    ['extra_security', (o) => o.extra_security !== 'none', (o) => (o.extra_security = 'none')],
  ];
  let used = 0;
  for (const [, on, off] of counters) if (on(out)) { if (used < budget) used++; else off(out); }
  return out;
}
function applyPlan(plan) {

  S.plan = plan; S.tac = wardenTactics(plan.tactics, S.i);
  AI.lastPlan = plan;
  for (const g of S.guards) { if (!g.d.responder) { g.d = S.L.guards[g.k] || g.d; wardenPatrol(g); } }
  Story.onPlan(plan);
  renderOrders();
  hudCache.warden = null;
  if (mode === 'play' && S.i >= 3 && (plan.habits || []).length) { toast('🧠 THE WARDEN IS LEARNING', 'pa'); }
}
const guardSpeed = (g) => (g.d.speed || 60) * Math.min(1.45, S.diff.speed * S.tac.guard_speed * (S.mods ? S.mods.speed : 1));
const coneLen = () => CONE * S.diff.vision * S.tac.vision * (S.alarm > 0 ? 1.15 : 1);
function radioLine(kind) {
  const mine = S.plan && S.plan.radio && S.plan.radio[kind];
  const pool = (mine && mine.length ? mine : DEFAULT_RADIO[kind]) || [];
  if (!pool.length) return '';
  S.radioIdx = S.radioIdx || {}; const k = (S.radioIdx[kind] = ((S.radioIdx[kind] ?? Math.floor(Math.random() * pool.length)) + 1) % pool.length);
  return pool[k];
}
function say(g, kind) { const t = radioLine(kind); if (t) g.radio = { text: t, t: 2.8 }; }
function resetActors() {
  const L = S.L, cp = S.cp;
  S.P = { x: cp.x, p: cp.p, y: L.plats[cp.p].y, dir: 1, face: 1, vx: 0, walkT: 0, stepT: 0, hidden: null, climb: null, moving: false, squash: 0, hideAnim: 0 };
  S.guards = L.guards.map((d, k) => ({
    d, k, p: d.p, x: d.x, dir: d.dir || 1, face: d.dir || 1, state: d.sleep ? 'sleep' : d.turn ? 'turner' : 'patrol', t: d.turn || 0,
    meter: 0, sawHide: false, counted: false, tx: d.x, last: d.x, walkT: 0, stepT: 0, bubble: d.sleep ? 'z' : null, bubbleT: 0, flip: 0,
    lookAt: null, checked: [], inspecting: null, radio: null, tilt: 0, follow: 0, followed: false, moving: false,
  }));
  S.guards.forEach(planLookback);
  S.cams = L.cameras.map((c) => {
    const a1 = c.a1 * Math.PI, a2 = c.a2 * Math.PI;
    return { ...c, a1, a2, ang: lerp(a1, a2, c.start || 0), dir: 1, hold: 0, expose: 0, my: ceilingAt(c.p, c.x) + 10, fy: L.plats[c.p].y };
  });
  S.alarm = 0; S.grace = 1.5; Audio.alarm(false);
  for (const d of S.doors) d.anim = isOpen(d) ? 1 : 0;
  for (const g of S.guards) wardenPatrol(g);
  if (!S.demo) Story.onReset();
}
// The Warden can reshape patrols (within safe bounds): lengthen them a little, or send guards the other way.
function wardenPatrol(g) {
  const t = S.tac || {}, d = g.d;
  if (d.sleep || d.turn || d.x1 === undefined || d.responder) return;
  const nd = { ...d };
  if (t.patrol_shift === 'extend') { const [a, z] = zoneBounds(d.p, d.x, 0); nd.x1 = Math.max(a + 40, d.x1 - 40); nd.x2 = Math.min(z - 40, d.x2 + 40); }
  g.d = nd;
  if (t.patrol_shift === 'reverse' && g.state === 'patrol' && !g.reversed) { g.dir = -(d.dir || 1); g.face = g.dir; g.reversed = true; }
}

// ───────── world helpers ─────────
const plat = (id) => S.L.plats[id];
const isOpen = (d) => S.world.opened.includes(d.id);
const camOff = (c) => S.world.camsOff.includes(c.id) || !!(S.ev && S.ev.camsDown > 0);
function ceilingAt(p, x) {
  const L = S.L, y0 = L.plats[p].y; let best = TOP;
  for (const id in L.plats) {
    const q = L.plats[id];
    if (q.thin || q.y >= y0) continue;
    if (x >= q.x1 && x <= q.x2 && q.y + SLAB > best) best = q.y + SLAB;
  }
  return best;
}
function blockersOn(p) {
  const out = [];
  for (const w of S.L.walls) if (w.p === p) out.push(w.x);
  for (const d of S.doors) if (d.p === p && !isOpen(d)) out.push(d.x);
  return out;
}
function zoneBounds(p, x, r) {
  const pl = plat(p); let a = pl.x1 + r, z = pl.x2 - r;
  for (const b of blockersOn(p)) { if (x <= b) z = Math.min(z, b - 9 - r); else a = Math.max(a, b + 9 + r); }
  return [a, z];
}
function clearBetween(p, xa, xb) {
  const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
  for (const b of blockersOn(p)) if (b > lo && b < hi) return false;
  return true;
}
function cond(c) {
  if (!c) return true;
  if (c.includes('|')) return c.split('|').some(cond);
  const w = S.world, [k, v, n] = c.split(':');
  if (k === 'on') return !S.P.climb && S.P.p === v;
  if (k === 'flag') return !!(S.flags && S.flags[v]);
  if (k === 'past') return !S.P.climb && S.P.p === v && S.P.x >= +n;
  if (k === 'key') return w.keys.includes(v);
  if (k === 'open') return w.opened.includes(v);
  if (k === 'code') return w.codes.includes(v);
  if (k === 'lever') return w.levers.includes(v);
  if (k === 'fuse') return w.fuses.includes(v);
  if (k === 'card') return w.card;
  return false;
}

// the first goal that isn't finished yet (the last goal has no "done": it's the exit)
function goalIndex() {
  const gs = (S && S.L.goals) || [];
  for (let k = 0; k < gs.length; k++) if (!gs[k].done || !cond(gs[k].done)) return k;
  return -1;
}

// ───────── player ─────────
function updatePlayer(dt) {
  const P = S.P;
  if (P.climb) {
    const c = P.climb; c.t += dt;
    const k = Math.min(1, c.t / c.dur);
    P.y = lerp(c.y0, c.y1, k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
    P.walkT += dt; P.stepT -= dt; if (P.stepT <= 0) { Audio.climb(); P.stepT = 0.16; }
    if (k >= 1) { P.p = c.to; P.y = plat(c.to).y; P.climb = null; P.squash = 0.18; dust(P.x, P.y, 5); }
    return;
  }
  P.squash = Math.max(0, P.squash - dt * 1.2);
  P.hideAnim = P.hidden ? Math.min(1, P.hideAnim + dt * 6) : 0;
  const dir = (input.R ? 1 : 0) - (input.L ? 1 : 0);
  const tele = prog.tele;
  if (P.hidden) { if (dir) unhide(); else { P.vx = 0; P.moving = false; tele.idle += dt; return; } }
  const target = dir * SPEED;
  P.vx = P.vx < target ? Math.min(target, P.vx + ACCEL * dt) : Math.max(target, P.vx - ACCEL * dt);
  if (dir) P.dir = dir;
  P.face += (P.dir - P.face) * Math.min(1, dt * 14);
  const [a, z] = zoneBounds(P.p, P.x, PR);
  const nx = clamp(P.x + P.vx * dt, a, z);
  const moved = Math.abs(nx - P.x);
  P.moving = moved > 0.05;
  if (!P.moving && !dir) P.vx = 0;
  P.x = nx; P.y = plat(P.p).y;
  if (P.moving) {
    tele.moving += dt;
    const before = Math.floor(P.walkT / Math.PI);
    P.walkT += moved * 0.085;                       // stride follows distance, so feet don't slide
    if (Math.floor(P.walkT / Math.PI) !== before) { Audio.step(); dust(P.x - P.dir * 6, P.y, 2); }
  } else tele.idle += dt;
}
function dust(x, y, n) {
  for (let i = 0; i < n; i++) S.parts.push({ x: x + (Math.random() - 0.5) * 10, y: y - 2, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 25, life: 0.45, t: 0, color: 'rgba(170,175,185,.7)', r: 3 + Math.random() * 3, dust: true });
}
function startClimb(l, to) {
  const P = S.P;
  P.x = l.x; P.vx = 0;
  const y0 = P.y, y1 = plat(to).y;
  P.climb = { from: P.p, to, y0, y1, t: 0, dur: Math.abs(y1 - y0) / CLIMB_SPEED };
}
function hideIn(h) {
  const P = S.P;
  for (const g of S.guards) if (g.state !== 'sleep' && guardSees(g) && (g.state === 'chase' || g.meter > 0.45)) g.sawHide = true;
  P.hidden = h; P.x = h.x; P.vx = 0; P.hideAnim = 0; Audio.hide(); if (S.flags) S.flags.hid = true;
  prog.tele.hides[h.k] = (prog.tele.hides[h.k] || 0) + 1; S.hidesHere = (S.hidesHere || 0) + 1;
  if (!S.demo && S.live) { Live.onHide(h); S.hidesUsed[h.k] = (S.hidesUsed[h.k] || 0) + 1; }
  burst(h.x, plat(h.p).y - 50, '#9aa3ad', 6);
}
function unhide() { if (!S.P.hidden) return; S.P.hidden = null; Audio.hide(); }

function candidates() {
  const P = S.P, out = [];
  if (P.climb) return out;
  if (P.hidden) { out.push({ d: 0, x: P.x, label: 'LEAVE', act: unhide }); return out; }
  const L = S.L, p = P.p, x = P.x, w = S.world;
  const add = (tx, range, o) => { const d = Math.abs(tx - x); if (d < range && clearBetween(p, x, tx)) out.push({ d, x: tx, ...o }); };
  for (const l of L.ladders) if (l.a === p || l.b === p) {
    const to = l.a === p ? l.b : l.a, up = plat(to).y < plat(p).y;
    add(l.x, 24, { label: up ? 'CLIMB ▲' : 'CLIMB ▼', ladder: up ? 'up' : 'down', act: () => startClimb(l, to) });
  }
  for (const h of L.hides) if (h.p === p) add(h.x, 34, { label: 'HIDE', act: () => hideIn(h) });
  L.items.forEach((it, k) => { if (it.p === p && it.t === 'note' && !w.taken.includes(k)) add(it.x, 36, { label: 'READ', act: () => readNote(it, k), y: 'note' }); });
  L.items.forEach((it, k) => { if (it.p === p && it.t !== 'note' && !w.taken.includes(k)) add(it.x, 40, { label: 'COLLECT', act: () => take(it, k) }); });
  L.search.forEach((s, k) => { if (s.p === p && !w.searched.includes(k)) add(s.x, 38, { label: 'SEARCH', act: () => searchObj(s, k) }); });
  for (const lv of L.levers) if (lv.p === p && !w.levers.includes(lv.id)) add(lv.x, 32, { label: 'PULL', act: () => pullLever(lv) });
  for (const f of L.fuses) if (f.p === p && !w.fuses.includes(f.id)) add(f.x, 36, { label: 'FIX', act: () => openFuse(f) });
  for (const d of S.doors) if (d.p === p && !isOpen(d)) {
    let label = 'OPEN';
    if (d.lock === 'key') label = w.keys.includes(d.key) ? 'OPEN' : 'LOCKED';
    else if (d.lock === 'code') label = 'USE KEYPAD';
    else if (d.lock === 'card') label = w.card ? 'SWIPE CARD' : 'LOCKED';
    else if (d.lock === 'switch') label = 'LOCKED';
    else if (d.lock === 'power') label = 'NO POWER';
    const dd = Math.abs(d.x - x); if (dd < 46) out.push({ d: dd, x: d.x, label, door: d, act: () => useDoor(d) });
  }
  if (!S.demo) Story.addCandidates(out, add);
  out.sort((a, b) => a.d - b.d);
  return out;
}
function interact() {
  if (mode !== 'play') return;
  const c = candidates()[0];
  if (c) c.act();
}
function climbKey(dir) {
  if (mode !== 'play') return;
  const c = candidates().find((o) => o.ladder === dir);
  if (c) c.act();
}

// ───────── objects ─────────
function openDoor(d) {
  if (isOpen(d)) return;
  if (!S.demo) pop('DOOR UNLOCKED!', 'good');
  S.world.opened.push(d.id); Audio.door();
  for (let k = 0; k < 3; k++) setTimeout(() => S && burst(d.x, plat(d.p).y - 30 - k * 30, k === 1 ? '#ffe9a6' : '#9aa3ad', 10), k * 90);
  burst(d.x, plat(d.p).y - 10, '#7d8794', 10);
}
function useDoor(d) {
  const w = S.world;
  if (d.lock === 'key') {
    if (w.keys.includes(d.key)) { openDoor(d); toast(cap(d.key) + ' door unlocked', 'good'); }
    else { lockedDoor(d, `Locked. You need the ${d.key} key.`); }
  } else if (d.lock === 'card') {
    if (w.card) { openDoor(d); toast('Access granted', 'good'); } else lockedDoor(d, 'Locked. It needs a keycard.');
  } else if (d.lock === 'code') openKeypad(d);
  else if (d.lock === 'switch') lockedDoor(d, 'Locked tight. There must be a switch somewhere.');
  else if (d.lock === 'power') lockedDoor(d, 'No power. Find the fuse box.');
  else openDoor(d);
}
function lockedDoor(d, msg) { Audio.locked(); d.shake = 0.3; toast(msg, 'bad'); }
function take(it, k) {
  S.world.taken.push(k);
  if (it.t === 'key') { S.world.keys.push(it.key); pop('KEY COLLECTED!', 'good'); flyToHud(it.x, plat(it.p).y - 40, keySvg(KEY_COLORS[it.key])); }
  if (it.t === 'card') { S.world.card = true; pop('KEYCARD COLLECTED!', 'good'); }
  Audio.key(); burst(it.x, plat(it.p).y - 40, it.t === 'key' ? KEY_COLORS[it.key] : '#9be7ff', 14);
}
function searchObj(s, k) {
  S.world.searched.push(k);
  Audio.item();
  if (s.gives && s.gives.t === 'key') { S.world.keys.push(s.gives.key); Audio.key(); toast(`Found the ${s.gives.key} key!`, 'key'); burst(s.x, plat(s.p).y - 60, KEY_COLORS[s.gives.key], 14); }
  else if (s.gives && s.gives.t === 'card') { S.world.card = true; Audio.key(); toast('Found a hidden keycard!', 'key'); burst(s.x, plat(s.p).y - 60, '#9be7ff', 14); }
  else toast(s.text || 'Nothing useful here.', '');
}
function pullLever(lv) {
  S.world.levers.push(lv.id); Audio.lever();
  for (const id of lv.opens || []) { const d = S.doors.find((o) => o.id === id); if (d) openDoor(d); }
  for (const id of lv.camsOff || []) S.world.camsOff.push(id);
  toast(lv.camsOff ? 'Cameras powered down!' : 'Clunk! A gate opened somewhere.', 'good');
}
function solveFuse(f) {
  S.world.fuses.push(f.id);
  for (const id of f.opens || []) { const d = S.doors.find((o) => o.id === id); if (d) openDoor(d); }
  for (const id of f.camsOff || []) S.world.camsOff.push(id);
  toast('Power rerouted! Doors are live.', 'good');
}
function touchCheckpoint(k) {
  const c = S.L.checkpoints[k];
  S.cpIndex = k; S.cp = { x: c.x, p: c.p, world: clone(S.world) };
  Audio.checkpoint(); toast('Checkpoint!', 'good'); burst(c.x, plat(c.p).y - 70, '#5ee07a', 12);
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

function autoTriggers() {
  const P = S.P, L = S.L, w = S.world;
  if (P.climb || P.hidden) return;

  Story.autoPickup();
  L.checkpoints.forEach((c, k) => { if (k > S.cpIndex && c.p === P.p && Math.abs(c.x - P.x) < 30) touchCheckpoint(k); });
  const e = L.exit;
  if (e.p === P.p && Math.abs(e.x - P.x) < 26 && clearBetween(P.p, P.x, e.x)) winLevel();
}

// ───────── guards ─────────
function guardSees(g) {
  const P = S.P;
  if (g.state === 'sleep' || g.state === 'winded' || P.hidden || P.climb || P.p !== g.p || S.grace > 0) return false;
  const dx = P.x - g.x, len = coneLen();
  if (dx * g.dir < -6 || Math.abs(dx) > len) return false;
  return clearBetween(g.p, g.x, P.x);
}
function bubble(g, b) { g.bubble = b; g.bubbleT = 1.6; }
// Some guards glance over their shoulder partway along a patrol leg (more in later levels).
// Repeatable per guard, patrol leg and spot: random-looking, but fixed once a leg begins.
function legRoll(g, salt) { let h = (S.seed ^ (g.k * 2654435761) ^ ((g.leg || 0) * 40503) ^ (salt * 2246822519)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function planLookback(g) {
  const d = g.d;
  g.lookAt = null; g.checked = [];
  if (d.sleep || d.turn || d.x1 === undefined) return;
  const chance = Math.min(0.85, S.diff.look + (S.tac.lookback ? 0.35 : 0));
  if (Math.random() < chance) g.lookAt = lerp(d.x1, d.x2, 0.3 + Math.random() * 0.4);
  planInspection(g);
}
// The Warden's orders: search the player's favourite kind of hiding spot. Chosen when a patrol leg STARTS,
// only for spots well ahead, and marked with a flashlight icon, so the player always gets several seconds' warning.
function planInspection(g) {
  g.inspectNext = null;
  const K = S.tac && S.tac.inspect_hide_kind, d = g.d;
  if (!K || K === 'none' || S.i < 3 || d.x1 === undefined) return;
  const tx = g.dir > 0 ? d.x2 : d.x1;
  // never the spot the prisoner is already in: that would be a no-win trap
  const cands = S.L.hides.filter((h) => h !== (S.P && S.P.hidden) && h.p === g.p && h.k === K && (h.x - g.x) * g.dir >= 120 && (tx - h.x) * g.dir >= -30 && clearBetween(g.p, g.x, h.x));
  for (const h of cands) if (legRoll(g, S.L.hides.indexOf(h)) < (S.inspectBoost || 0.45)) { g.inspectNext = h; say(g, 'inspect'); break; }
}
function moveGuard(g, tx, speed, dt) {
  const dx = tx - g.x;
  if (Math.abs(dx) < 2) { g.moving = false; return true; }
  g.dir = Math.sign(dx);
  const [a, z] = zoneBounds(g.p, g.x, 10);
  const nx = clamp(g.x + g.dir * Math.min(Math.abs(dx), speed * dt), a, z);
  const moved = Math.abs(nx - g.x);
  g.x = nx; g.moving = moved > 0.01;
  const before = Math.floor(g.walkT / Math.PI);
  g.walkT += moved * 0.075;
  if (Math.floor(g.walkT / Math.PI) !== before) { guardStepSound(g); if (g.state === 'chase') dust(g.x - g.dir * 8, plat(g.p).y, 2); }
  return moved < 0.01 || Math.abs(tx - g.x) < 2;
}
function guardStepSound(g) {
  const P = S.P, d = Math.hypot(P.x - g.x, (P.y - plat(g.p).y) * 1.5);
  Audio.guardStep(clamp(1 - d / 650, 0, 1) * (g.state === 'chase' ? 1.3 : 1));
}
function updateGuard(g, dt) {
  if (g.bubbleT > 0) { g.bubbleT -= dt; if (g.bubbleT <= 0 && g.state !== 'sleep') g.bubble = null; }
  if (g.radio) { g.radio.t -= dt; if (g.radio.t <= 0) g.radio = null; }
  if (g.bumpT > 0) g.bumpT -= dt;
  if (g.d.responder) g.fade = Math.min(1, Math.abs(g.x - g.d.x) / 40);
  if (g.state !== 'chase') g.chaseT = 0;
  g.face += (g.dir - g.face) * Math.min(1, dt * 10);
  if (g.state === 'sleep') return;
  const P = S.P, d = g.d, spd = guardSpeed(g), len = coneLen();
  const sees = guardSees(g), dist = Math.abs(P.x - g.x);
  const react = S.diff.react * S.tac.reaction * (S.mods ? S.mods.react : 1);
  if (sees) { g.last = P.x; g.meter = Math.min(1.25, g.meter + dt * react * (1.5 + 2.6 * (1 - dist / len))); }
  else if (g.state !== 'chase') g.meter = Math.max(0, g.meter - dt * 0.4);

  if (g.meter >= 1 && !['chase', 'startled', 'winded'].includes(g.state)) {
    g.state = 'chase'; bubble(g, '!'); Audio.spotted(); flash(); say(g, 'chase'); S.shake = Math.max(S.shake, 0.18); if ((gameTime - (S.lastAlertPop || -9)) > 4) { S.lastAlertPop = gameTime; pop('GUARD ALERT!', 'bad'); }
    if (!g.counted) { g.counted = true; S.detections++; }
  } else if (g.meter >= 0.3 && ['patrol', 'pause', 'turner', 'return', 'look', 'prelook', 'inspect', 'checkhide'].includes(g.state)) {
    g.state = 'investigate'; g.tx = g.last; bubble(g, '?'); Audio.suspicious(); say(g, 'suspicious');
  }

  // telemetry: is the player tailing this guard closely from behind?
  if (!g.followed && g.state === 'patrol' && P.p === g.p && !P.hidden && P.moving && Math.sign(P.vx) === g.dir) {
    const behind = (g.x - P.x) * g.dir;
    if (behind > 40 && behind < 230) { g.follow += dt; if (g.follow > 1.5) { g.followed = true; prog.tele.follows++; } }
  }

  const run = S.alarm > 0 ? 1.7 : 1;
  g.tilt *= Math.max(0, 1 - dt * 4);
  switch (g.state) {
    case 'patrol': {
      const tx = g.dir > 0 ? d.x2 : d.x1;
      // glance back
      if (g.lookAt !== null && (g.lookAt - g.x) * g.dir <= 0) { g.lookAt = null; g.state = 'prelook'; g.t = 0.55; g.moving = false; bubble(g, '…'); break; }
      // the Warden's orders: search hiding spots of the player's favourite kind
      const K = S.tac.inspect_hide_kind;
      if (K && K !== 'none' && S.i >= 3) {
        const h = g.inspectNext;
        if (h && Math.abs(h.x - g.x) < 6) { g.inspectNext = null; g.state = 'inspect'; g.t = 1.4; g.inspecting = h; g.moving = false; bubble(g, '?'); break; }
      }
      if (moveGuard(g, tx, spd, dt)) { g.state = 'pause'; g.t = d.wait * (g.waitK || 1); g.leg = (g.leg || 0) + 1; g.waitK = S.tac.unpredictable ? 0.8 + legRoll(g, 99) * 0.7 : 1; g.dir = tx === d.x2 ? 1 : -1; g.moving = false; }
      break;
    }
    case 'prelook':
      g.t -= dt; if (g.t <= 0) { g.state = 'look'; g.t = 1.0; g.dir = -g.dir; }
      break;
    case 'look':
      g.t -= dt; if (g.t <= 0) { g.dir = -g.dir; g.state = 'patrol'; }
      break;
    case 'winded':
      g.t -= dt; if (g.t <= 0) { g.state = 'search'; g.t = 2.4; g.flip = 0.9; g.meter = 0.5; }
      break;
    case 'startled':
      g.t -= dt; if (g.t <= 0) { g.state = 'chase'; g.tx = P.x; }
      break;
    case 'inspect':
      g.t -= dt; g.tilt = 1;
      if (g.t <= 0) {
        const h = g.inspecting; g.inspecting = null;
        if (P.hidden === h) {
          // found! you're pulled out, and you have a moment to run before he gives chase
          prog.tele.caught.inspected++; unhide(); P.vx = 0;
          g.state = 'startled'; g.t = 0.8; g.meter = 1.25; g.sawHide = false; bubble(g, '!'); Audio.spotted(); flash(); S.shake = 0.25;
          if (!g.counted) { g.counted = true; S.detections++; }
          toast('Found you! RUN!', 'bad'); say(g, 'chase');
          return;
        }
        g.state = g.d.responder ? 'return' : 'patrol';
      }
      break;
    case 'pause':
      g.t -= dt; if (g.t <= 0) { g.dir = -g.dir; g.state = 'patrol'; g.followed = false; g.follow = 0; planLookback(g); }
      break;
    case 'turner':
      g.t -= dt; if (g.t <= 0) { g.dir = -g.dir; g.t = d.turn; }
      break;
    case 'investigate':
      if (sees) g.tx = P.x;
      if (moveGuard(g, g.tx, spd * 1.3 * run, dt)) { g.state = 'search'; g.t = 2.4; g.flip = 0.8; g.moving = false; }
      break;
    case 'chase': {
      const tracking = sees || (g.sawHide && P.p === g.p);
      if (tracking) g.tx = P.x;
      const arrived = moveGuard(g, g.tx, Math.min(SPEED * 0.94, spd * 2.6), dt);
      g.chaseT = (g.chaseT || 0) + dt;
      if (g.chaseT > 4.5 && Math.abs(P.x - g.x) > 70) {   // out of breath: keep running and you get away
        g.state = 'winded'; g.t = 1.3; g.moving = false; g.meter = 0; g.sawHide = false; bubble(g, '…'); say(g, 'lost'); break;
      }
      if (arrived && !tracking) { g.state = 'search'; g.t = 3; g.flip = 0.8; g.meter = 0.6; g.moving = false; }
      break;
    }
    case 'search':
      g.t -= dt; g.flip -= dt;
      if (g.flip <= 0) { g.dir = -g.dir; g.flip = 0.9; }
      if (g.t <= 0) {
        if (!g.d.responder && !g.distracted) prog.tele.closeCalls++;
        g.distracted = false;
        g.meter = 0; g.sawHide = false; g.counted = false;
        const h = g.d.responder && !g.didCheck ? nearestHideTo(g.p, g.x, 160) : null;
        if (h) { g.didCheck = true; g.state = 'checkhide'; g.tx = h.x; g.inspectNext = h; bubble(g, '?'); }
        else { g.state = 'return'; say(g, 'lost'); }
      }
      break;
    case 'checkhide':
      if (moveGuard(g, g.tx, spd, dt)) { const h = g.inspectNext; g.inspectNext = null; g.state = 'inspect'; g.t = 1.4; g.inspecting = h; g.moving = false; say(g, 'inspect'); }
      break;
    case 'return': {
      const home = d.turn ? d.x : clamp(g.x, d.x1, d.x2);
      const home_ = moveGuard(g, home, spd, dt);
      if (home_ && d.responder) { g.gone = true; break; }
      if (home_) {
        if (d.turn) { g.state = 'turner'; g.t = d.turn; g.dir = d.dir || 1; } else { g.state = 'patrol'; planLookback(g); }
      }
      break;
    }
  }
  // catching
  if (!P.climb && P.p === g.p && Math.abs(P.x - g.x) < 26 && clearBetween(g.p, g.x, P.x)) {
    const hunting = g.state === 'chase' || g.state === 'investigate';
    const behind = (P.x - g.x) * g.dir < 0;
    if (!P.hidden && behind && !hunting && g.state !== 'startled') {
      // bumped into his back: he feels it and spins round, so you get a split second to react
      g.dir = -g.dir; g.state = 'investigate'; g.tx = P.x; g.meter = Math.max(g.meter, 0.55); g.bumpT = 0.7; bubble(g, '?'); Audio.suspicious(); say(g, 'suspicious');
    } else if (g.state !== 'startled' && !(g.bumpT > 0) && (!P.hidden || (hunting && g.sawHide))) caught(g, 'guard');
  }
}
// occasional bored chatter from a patrolling guard the player can see
function idleChatter(dt) {
  S.idleT -= dt;
  if (S.idleT > 0) return;
  S.idleT = 10 + Math.random() * 8;
  const vw = SW / view.s;
  const near = S.guards.filter((g) => g.state === 'patrol' && !g.radio && g.x > view.x && g.x < view.x + vw);
  if (near.length) say(near[Math.floor(Math.random() * near.length)], 'idle');
}

// ───────── cameras ─────────
function camTri(c) {
  const pts = [[c.x, c.my]];
  for (const a of [c.ang - CAM_HALF, c.ang + CAM_HALF]) {
    const t = (c.fy - c.my) / Math.max(0.15, Math.sin(a));
    pts.push([c.x + Math.cos(a) * t, c.my + Math.sin(a) * t]);
  }
  return pts;
}
function inTri(px, py, t) {
  const s = (a, b, c) => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]);
  const p = [px, py], d1 = s(p, t[0], t[1]), d2 = s(p, t[1], t[2]), d3 = s(p, t[2], t[0]);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
function camSees(c) {
  const P = S.P;
  if (P.hidden || S.grace > 0) return false;
  const onPlat = P.climb ? (P.climb.from === c.p || P.climb.to === c.p) : P.p === c.p;
  if (!onPlat) return false;
  const [a, z] = zoneBounds(c.p, c.x, 0);
  if (P.x < a - PR || P.x > z + PR) return false;
  const tri = camTri(c);
  return [10, 40, 70].some((h) => inTri(P.x, P.y - h, tri));
}
function updateCam(c, dt) {
  if (camOff(c)) { c.expose = 0; return; }
  if (c.hold > 0) c.hold -= dt;
  else {
    c.ang += c.dir * c.speed * Math.min(1.6, S.diff.cam * S.tac.camera_speed) * dt;
    const hold = c.pause * (S.tac.extra_security === 'erratic_cameras' ? 0.5 + Math.random() * 1.1 : 1);
    if (c.ang >= c.a2) { c.ang = c.a2; c.dir = -1; c.hold = hold; }
    else if (c.ang <= c.a1) { c.ang = c.a1; c.dir = 1; c.hold = hold; }
  }
  if (camSees(c)) {
    c.expose += dt;
    if (c.expose > CAM_EXPOSE) triggerAlarm(c);
  } else c.expose = Math.max(0, c.expose - dt * 1.6);
}
function triggerAlarm(c) {
  if (S.alarm <= 0) {
    S.detections++; prog.tele.alarms++; S.alarmsHere = (S.alarmsHere || 0) + 1; Audio.camera(); Audio.alarm(true); flash(); toast('ALARM! The camera spotted you!', 'bad');
    const near = S.guards.filter((g) => g.state !== 'sleep').sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0];
    if (near) say(near, 'alarm');
  }
  S.alarm = 7;
  const P = S.P;
  dispatchResponder(c.p, P.climb ? c.x : P.x);
  for (const g of S.guards) {
    if (g.state === 'sleep' || g.p !== c.p || !clearBetween(g.p, g.x, P.x)) continue;
    if (g.state !== 'chase') { g.state = 'investigate'; g.tx = P.x; g.meter = Math.max(g.meter, 0.6); if (g.bubble !== '?') bubble(g, '?'); }
  }
}

// Security response: an officer comes through the nearest doorway on that floor, searches where the
// camera saw you, checks the closest hiding spot, then goes back the way he came.
function dispatchResponder(p, spot, nearEntry) {
  if (S.guards.some((g) => g.d.responder && !g.gone)) { const r = S.guards.find((g) => g.d.responder); if (r.state !== 'chase') { r.state = 'investigate'; r.tx = spot; } return; }
  const [a, z] = zoneBounds(p, spot, 10);
  // enter from the far end of this room (more time to hide), but never from more than ~650px away
  let fromRight = Math.abs(z - spot) >= Math.abs(spot - a);
  if (nearEntry) fromRight = !fromRight;   // inspections walk in through the closest door
  let x = fromRight ? Math.min(z - 4, spot + 650) : Math.max(a + 4, spot - 650);
  if (Math.abs(x - spot) < 160) x = fromRight ? Math.max(a + 4, spot - 650) : Math.min(z - 4, spot + 650);
  // never walk in right next to the prisoner
  if (S.P && S.P.p === p && Math.abs(x - S.P.x) < 260) { const alt = fromRight ? Math.max(a + 4, spot - 650) : Math.min(z - 4, spot + 650); if (Math.abs(alt - S.P.x) > Math.abs(x - S.P.x)) x = alt; }
  const d = { p, x, x1: x, x2: x, speed: S.tac.extra_security === 'faster_response' ? 78 : 66, responder: true, spot };
  const g = {
    d, k: 2 + S.guards.length, p, x, dir: Math.sign(spot - x) || 1, face: Math.sign(spot - x) || 1, state: 'investigate', t: 0,
    meter: 0.35, sawHide: false, counted: false, tx: spot, last: spot, walkT: 0, stepT: 0, bubble: null, bubbleT: 0, flip: 0,
    lookAt: null, checked: [], inspecting: null, radio: null, tilt: 0, follow: 0, followed: false, moving: false, fade: 0, didCheck: false,
  };
  S.guards.push(g);
  g.radio = { text: 'Control, I\'m checking that camera!', t: 2.8 };
  toast('🚨 Security is coming to check the area!', 'bad');
}
function nearestHideTo(p, x, range) {
  let best = null;
  for (const h of S.L.hides) if (h.p === p && Math.abs(h.x - x) < range && clearBetween(p, x, h.x) && (!best || Math.abs(h.x - x) < Math.abs(best.x - x))) best = h;
  return best;
}

// ───────── caught / win ─────────
function caught(g, why) {
  if (mode !== 'play') return;
  mode = 'caught'; S.caughts++;
  if (why !== 'inspected') { if (S.alarm > 0 && (!g || g.state !== 'chase')) prog.tele.caught.camera++; else prog.tele.caught.guard++; }
  saveProg();
  if (g && !g.counted) S.detections++;
  Audio.alarm(false); Audio.caught(); S.shake = 0.5; flash();
  if (Story.onCaught(why, g)) { $('caughtSub').textContent = 'The Warden saw it coming…'; show('caught'); return; }
  $('caughtWarden').textContent = caughtQuip(why, g);
  $('caughtSub').textContent = why === 'inspected' ? 'The Warden knew where you\'d hide…' : S.cpIndex >= 0 ? 'Back to the last checkpoint…' : 'Back to the start…';
  show('caught');
  setTimeout(() => {
    if (mode !== 'caught') return;
    fade(() => {
      hide('caught');
      S.world = clone(S.cp.world);
      resetActors(); updateView(0, true);
      mode = 'play';
    });
  }, 1400);
}
const QUIPS = {
  inspected: ['I knew you would pick that spot.', 'Predictable. I logged every hiding place you ever used.', 'Hide-and-seek is my favourite game, 427.'],
  camera: ['Smile, 427. You are on my favourite channel.', 'My cameras never blink.', 'Caught on tape. Again.'],
  guard: ['Right into his flashlight. Delightful.', 'My guards thank you for the exercise.', 'Every capture makes me smarter, 427.'],
};
function caughtQuip(why, g) {
  const k = why === 'inspected' ? 'inspected' : S.alarm > 0 && (!g || g.state !== 'chase') ? 'camera' : 'guard';
  const a = QUIPS[k]; return '🧠 WARDEN: "' + a[(S.caughts + S.i) % a.length] + '"';
}
// a small celebration as you slip out
function escapeFx() {
  const P = S.P; for (let k = 0; k < 4; k++) setTimeout(() => S && burst(P.x + (Math.random() - 0.5) * 60, P.y - 60 - Math.random() * 40, ['#5ee07a', '#ffd23f', '#9be7ff'][k % 3], 16), k * 120);
  $('vignette').classList.add('win'); setTimeout(() => $('vignette').classList.remove('win'), 1400);
}
function winLevel() {
  if (mode !== 'play') return;
  mode = 'win'; Audio.alarm(false); Audio.win();
  const d = S.detections, stars = d === 0 ? 3 : d <= 2 ? 2 : 1, i = S.i;
  prog.stars[i] = Math.max(prog.stars[i] || 0, stars);
  prog.times[i] = prog.times[i] ? Math.min(prog.times[i], S.time) : S.time;
  prog.unlocked = Math.max(prog.unlocked, Math.min(LEVELS.length, i + 2));
  prog.tele.levels.push({ level: i + 1, seconds: Math.round(S.time), detections: d, caught: S.caughts, stars });
  Story.run.levels[i + 1] = { seconds: Math.round(S.time), detections: d, caught: S.caughts, alarms: S.alarmsHere || 0, countered: !!(S.plan && S.plan.habits && S.plan.habits.length) };
  if (d === 0) { unlockAch('ghost'); const m = mem(), top = Object.entries(S.hidesUsed || {}).sort((a, b) => b[1] - a[1])[0]; const k = top ? `hiding in ${plural2(top[0])}` : 'moving fast and never hiding'; m.worked[k] = (m.worked[k] || 0) + 1; }
  escapeFx();
  const route = S.route || 'gate';
  if (i === LEVELS.length - 1) S.endings = finishRun(route);
  prog.tele.levels = prog.tele.levels.slice(-10);
  saveProg();
  AI.invalidate();
  if (i + 1 < LEVELS.length) AI.requestPlan(i + 1, prog.tele);
  loadDebrief(i, { seconds: Math.round(S.time), detections: d, caught: S.caughts, stars, alarms: S.alarmsHere || 0, hides_used: S.hidesHere || 0 });
  const last = i === LEVELS.length - 1;
  document.querySelector('.win-title').textContent = last ? 'YOU ESCAPED!' : 'LEVEL COMPLETED!';
  $('winAI').classList.toggle('hidden', i < 3);
  $('winTime').textContent = fmtTime(S.time); $('winDetect').textContent = d;
  [...$('winStars').children].forEach((el, k) => { el.className = ''; void el.offsetWidth; if (k < stars) el.className = 'on'; });
  $('winNote').textContent = stars === 3 ? 'Nobody saw you!' : stars === 2 ? 'Spotted a little.' : 'Messy, but out!';

  $('btnNext').textContent = last ? 'SEE YOUR ENDING' : 'NEXT LEVEL';
  if (last) $('winNote').textContent = `Escaped via the ${ROUTE_NAMES[route]}. ` + $('winNote').textContent;
  setTimeout(() => show('win'), 500);
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ───────── main update ─────────
function update(dt) {
  gameTime += dt;
  if (!S) return;
  for (const d of S.doors) { d.anim = clamp(d.anim + (isOpen(d) ? dt * 2.2 : -dt * 3), 0, 1); d.shake = Math.max(0, d.shake - dt); }
  S.shake = Math.max(0, S.shake - dt);
  updateParts(dt);
  if (S.demo) { for (const g of S.guards) updateGuard(g, dt); for (const c of S.cams) updateCam(c, dt); updateDemoView(dt); return; }
  if (mode !== 'play') { updateView(dt); return; }
  S.time += dt;
  S.grace = Math.max(0, (S.grace || 0) - dt);
  updatePlayer(dt);
  for (const g of S.guards) { updateGuard(g, dt); if (mode !== 'play') return; }
  if (S.guards.some((g) => g.gone)) S.guards = S.guards.filter((g) => !g.gone);
  for (const c of S.cams) updateCam(c, dt);
  updateStone(dt);
  Story.tick(dt);
  if (S.P.moving) prog.tele.floors[S.P.p] = (prog.tele.floors[S.P.p] || 0) + dt;
  if (S.alarm > 0) { S.alarm -= dt; if (S.alarm <= 0) { Audio.alarm(false); toast('Alarm cleared', ''); } }
  Audio.tense = S.alarm > 0 || S.guards.some((g) => g.state === 'chase') ? 1 : 0;
  idleChatter(dt);
  autoTriggers();
  S.target = candidates()[0] || null;
  updateView(dt);
}

// ───────── view ─────────
function updateView(dt, snap) {
  const L = S.L, P = S.P;
  let s = SH / L.h; const minW = SH > SW ? 460 : 620, maxW = 1500;
  if (SW / s < minW) s = SW / minW;
  if (SW / s > maxW) s = SW / maxW;
  view.s = s;
  const vw = SW / s, vh = SH / s;
  view.look = snap ? P.dir * 80 : lerp(view.look || 0, P.hidden ? 0 : P.dir * 80, Math.min(1, dt * 1.6));
  const tx = vw >= L.w ? (L.w - vw) / 2 : clamp(P.x + view.look - vw / 2, 0, L.w - vw);
  const ty = vh >= L.h ? (L.h - vh) / 2 : clamp(P.y - 50 - vh * 0.55, 0, L.h - vh);
  if (snap) { view.x = tx; view.y = ty; view.vx = view.vy = 0; return; }
  view.x = smoothDamp(view.x, tx, 'vx', 0.32, dt); view.y = smoothDamp(view.y, ty, 'vy', 0.4, dt);
}
function smoothDamp(cur, target, key, smooth, dt) {
  const o = 2 / smooth, x = o * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const ch = cur - target, tmp = ((view[key] || 0) + o * ch) * dt;
  view[key] = ((view[key] || 0) - o * tmp) * e;
  return target + (ch + tmp) * e;
}
function updateDemoView(dt) {
  const L = S.L; let s = SH / L.h; const minW = SH > SW ? 460 : 620; if (SW / s < minW) s = SW / minW; if (SW / s > 1500) s = SW / 1500;
  view.s = s; const vw = SW / s, vh = SH / s;
  const span = Math.max(0, L.w - vw);
  view.x = span * (0.5 - 0.5 * Math.cos(gameTime * 0.05));
  view.y = vh >= L.h ? (L.h - vh) / 2 : (L.h - vh) / 2;
}

// ───────── particles & feedback ─────────
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 120;
    S.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.6 + Math.random() * 0.4, t: 0, color, r: 2 + Math.random() * 3 });
  }
}
function updateParts(dt) {
  for (const p of S.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.dust) { p.vy *= 0.92; p.vx *= 0.9; p.r += dt * 6; } else { p.vy += 260 * dt; p.vx *= 0.98; } }
  S.parts = S.parts.filter((p) => p.t < p.life);
}
let flashTimer = null;
function flash() { const f = $('flash'); f.classList.add('on'); clearTimeout(flashTimer); flashTimer = setTimeout(() => f.classList.remove('on'), 350); }
// a little icon flies from the world into the HUD (screen space)
function flyToHud(wx, wy, html) {
  const sx = (wx - view.x) * view.s, sy = (wy - view.y) * view.s, t = $('hudKeys').getBoundingClientRect();
  const el = document.createElement('div'); el.className = 'fly'; el.innerHTML = html; el.style.left = sx + 'px'; el.style.top = sy + 'px';
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.left = (t.left + t.width / 2) + 'px'; el.style.top = (t.top + t.height / 2) + 'px'; el.style.transform = 'translate(-50%,-50%) scale(.8)'; el.style.opacity = '.2'; });
  setTimeout(() => el.remove(), 750);
}
let popT = null;
function pop(text, cls) {
  const el = $('pop'); el.textContent = text; el.className = 'show ' + (cls || '');
  clearTimeout(popT); popT = setTimeout(() => (el.className = ''), 1300);
}
// ───────── pebbles (Level 5+): throw one to make a noise; nearby guards go to check it out ─────────
function throwStone() {
  if (mode !== 'play' || !S.stones || S.P.climb || S.P.hidden) return;
  const P = S.P, [a, z] = zoneBounds(P.p, P.x, 0);
  S.stones--; S.flags.thrown = true;
  const tx = clamp(P.x + P.dir * 260, a + 20, z - 20);
  S.stoneFx = { x0: P.x, y0: P.y - 60, x1: tx, p: P.p, t: 0, landed: false };
  Audio.click();
}
function updateStone(dt) {
  const f = S.stoneFx; if (!f) return;
  f.t += dt;
  if (!f.landed && f.t >= 0.45) {
    f.landed = true; Audio.locked(); burst(f.x1, plat(f.p).y - 6, '#c9c2b3', 8);
    for (const g of S.guards) {
      if (g.state === 'sleep' || g.state === 'chase' || g.p !== f.p || Math.abs(g.x - f.x1) > 520 || !clearBetween(g.p, g.x, f.x1)) continue;
      g.state = 'investigate'; g.tx = f.x1; g.meter = Math.min(g.meter, 0.25); g.distracted = true; bubble(g, '?');
    }
  }
  if (f.t > 1.4) S.stoneFx = null;
}
function drawStone(c) {
  const f = S.stoneFx; if (!f) return;
  const y1 = plat(f.p).y - 6;
  if (!f.landed) { const k = f.t / 0.45, x = lerp(f.x0, f.x1, k), y = lerp(f.y0, y1, k) - Math.sin(k * Math.PI) * 70; c.fillStyle = '#c9c2b3'; c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.fill(); }
  else { c.globalAlpha = Math.max(0, 1 - (f.t - 0.45)); c.font = '400 20px "Luckiest Guy", Impact'; c.textAlign = 'center'; c.fillStyle = '#ffd23f'; c.fillText('CLINK!', f.x1, y1 - 40 - (f.t - 0.45) * 30); c.globalAlpha = 1; }
}
function toast(msg, cls) {
  const el = document.createElement('div'); el.textContent = msg; if (cls) el.className = cls;
  const box = $('toast'); box.appendChild(el); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), 2300);
}
function fade(mid) {
  const f = $('fade'), hold = f.dataset.label ? 700 : 60; f.classList.add('on');
  setTimeout(() => { mid(); setTimeout(() => { f.classList.remove('on'); setTimeout(() => { f.dataset.label = ''; }, 300); }, hold); }, 320);
}

// ───────── static level art ─────────
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function brickPattern(c, base) {
  const p = document.createElement('canvas'); p.width = 96; p.height = 48;
  const g = p.getContext('2d'); g.fillStyle = shade(base, -16); g.fillRect(0, 0, 96, 48);
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let r = 0; r < 3; r++) for (let k = -1; k < 4; k++) {
    const bx = k * 32 + (r % 2 ? 16 : 0);
    g.fillStyle = shade(base, Math.round(rnd() * 12 - 6)); g.fillRect(bx + 1.5, r * 16 + 1.5, 29, 13);
    g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(bx + 1.5, r * 16 + 1.5, 29, 2);
  }
  return c.createPattern(p, 'repeat');
}
function buildStatic(L) {
  staticScale = Math.min(2, Math.max(1, DPR * 1.25), 8000 / L.w, 4000 / L.h);
  staticCanvas = document.createElement('canvas');
  staticCanvas.width = Math.ceil(L.w * staticScale); staticCanvas.height = Math.ceil(L.h * staticScale);
  const c = staticCanvas.getContext('2d'); c.scale(staticScale, staticScale);
  const th = L.theme, thick = Object.entries(L.plats).filter(([, q]) => !q.thin);
  // outer mass
  c.fillStyle = '#0d1016'; c.fillRect(0, 0, L.w, L.h);
  // brick wall interior
  c.fillStyle = brickPattern(c, th.wall); c.fillRect(60, TOP, L.w - 120, L.h - TOP);
  // painted lower band per floor
  for (const [, q] of thick) {
    c.fillStyle = th.paint; c.fillRect(q.x1, q.y - 74, q.x2 - q.x1, 74);
    c.fillStyle = th.stripe; c.fillRect(q.x1, q.y - 78, q.x2 - q.x1, 5);
    c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(q.x1, q.y - 73, q.x2 - q.x1, 3);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(q.x1, q.y - 10, q.x2 - q.x1, 10);
  }
  // vignette at top of each room (ceiling shadow)
  for (const [id, q] of thick) {
    for (let x = q.x1; x < q.x2; x += 40) {
      const cy = ceilingAt(id, x + 20); const gr = c.createLinearGradient(0, cy, 0, cy + 60);
      gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(x, cy, 40, 60);
    }
  }
  // wear and tear: grime, water stains, cracks and a soft shadow where wall meets floor
  const rr_ = rng(L.w * 7 + L.h);
  for (const [id, q] of thick) {
    const top = ceilingAt(id, (q.x1 + q.x2) / 2), span = q.x2 - q.x1;
    for (let k = 0; k < span / 45; k++) {
      const x = q.x1 + rr_() * span, yy = top + rr_() * (q.y - top), r = 10 + rr_() * 40, al = 0.06 + rr_() * 0.1;
      const gr = c.createRadialGradient(x, yy, 0, x, yy, r); gr.addColorStop(0, `rgba(22,18,12,${al})`); gr.addColorStop(1, 'rgba(22,18,12,0)');
      c.fillStyle = gr; c.fillRect(x - r, yy - r, r * 2, r * 2);
    }
    for (let k = 0; k < span / 200; k++) {
      const x = q.x1 + rr_() * span, len = 30 + rr_() * 100, w = 3 + rr_() * 7;
      const gr = c.createLinearGradient(0, top, 0, top + len); gr.addColorStop(0, 'rgba(34,28,18,.3)'); gr.addColorStop(1, 'rgba(34,28,18,0)');
      c.fillStyle = gr; c.fillRect(x, top, w, len);
    }
    c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 1;
    for (let k = 0; k < span / 320; k++) {
      let x = q.x1 + rr_() * span, yy = top + 20 + rr_() * Math.max(10, q.y - top - 130);
      c.beginPath(); c.moveTo(x, yy); for (let j = 0; j < 5; j++) { x += (rr_() - 0.5) * 18; yy += 6 + rr_() * 10; c.lineTo(x, yy); } c.stroke();
    }
    const ao = c.createLinearGradient(0, q.y - 30, 0, q.y); ao.addColorStop(0, 'rgba(0,0,0,0)'); ao.addColorStop(1, 'rgba(0,0,0,.38)');
    c.fillStyle = ao; c.fillRect(q.x1, q.y - 30, span, 30);
  }
  // props behind
  for (const pr of L.props) drawProp(c, pr, L);
  for (const s of L.search) drawSearchObj(c, s, L);
  // slabs
  for (const [, q] of thick) {
    const ground = q.y === Math.max(...thick.map(([, o]) => o.y));
    c.fillStyle = '#5b6370'; c.fillRect(q.x1, q.y, q.x2 - q.x1, ground ? L.h - q.y : SLAB);
    c.fillStyle = '#737c8a'; c.fillRect(q.x1, q.y, q.x2 - q.x1, 5);
    c.fillStyle = '#454c57'; for (let x = q.x1 + 30; x < q.x2; x += 90) c.fillRect(x, q.y + 6, 2, ground ? 30 : SLAB - 8);
    c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(q.x1, q.y + (ground ? 40 : SLAB - 5), q.x2 - q.x1, ground ? L.h : 5);
    const sh = c.createLinearGradient(0, q.y + 5, 0, q.y + 22); sh.addColorStop(0, 'rgba(255,255,255,.1)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sh; c.fillRect(q.x1, q.y + 5, q.x2 - q.x1, 17);   // polished concrete
  }
  // partition walls
  for (const w of L.walls) {
    const top = ceilingAt(w.p, w.x), y = L.plats[w.p].y;
    c.fillStyle = '#4a515d'; c.fillRect(w.x - 11, top, 22, y - top);
    c.fillStyle = '#5c6470'; c.fillRect(w.x - 11, top, 5, y - top);
    c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(w.x + 7, top, 4, y - top);
    for (let yy = top + 20; yy < y; yy += 26) { c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(w.x - 11, yy, 22, 2); }
  }
  // ladders
  for (const l of L.ladders) drawLadder(c, l, L);
  // borders
  c.fillStyle = '#151a22'; c.fillRect(0, 0, 60, L.h); c.fillRect(L.w - 60, 0, 60, L.h); c.fillRect(0, 0, L.w, TOP);
  c.fillStyle = '#20262f'; c.fillRect(54, TOP, 6, L.h); c.fillRect(L.w - 60, TOP, 6, L.h); c.fillRect(60, TOP - 6, L.w - 120, 6);
  // lamps
  S.lamps = [];
  for (const [id, q] of thick) {
    const blocks = L.walls.filter((w) => w.p === id).map((w) => w.x).concat(L.doors.filter((d) => d.p === id).map((d) => d.x));
    for (let x = q.x1 + 140; x < q.x2 - 60; x += 300) {
      if (blocks.some((b) => Math.abs(b - x) < 50)) continue;
      const y = ceilingAt(id, x);
      c.fillStyle = '#2a2f37'; c.fillRect(x - 2, y, 4, 10);
      c.fillStyle = '#3a414c'; rr(c, x - 22, y + 10, 44, 9, 4); c.fill();
      c.fillStyle = '#fff2c4'; c.fillRect(x - 17, y + 18, 34, 3);
      S.lamps.push({ x, y: y + 20, r: 250, fy: q.y });
      // the lamp's reflection on the polished floor
      c.save(); c.translate(x, q.y + 9); c.scale(1, 0.16);
      const rf = c.createRadialGradient(0, 0, 0, 0, 0, 120); rf.addColorStop(0, 'rgba(255,240,200,.16)'); rf.addColorStop(1, 'rgba(255,240,200,0)');
      c.fillStyle = rf; c.beginPath(); c.arc(0, 0, 120, 0, Math.PI * 2); c.fill(); c.restore();
    }
  }
  const real = S.lamps.filter((lp) => !lp.moon);
  if (real.length > 2) real[Math.floor(rr_() * real.length)].flicker = true;   // one tired tube per level
  S.motes = real.flatMap((lp) => Array.from({ length: 6 }, () => ({ lp, ph: rr_() * 10, dx: (rr_() - 0.5) * 140 })));
  for (const pr of L.props) if (pr.t === 'window') S.lamps.push({ x: pr.x, y: L.plats[pr.p].y - (pr.up || 200), r: 150, moon: true });
}
function drawLadder(c, l, L) {
  const a = L.plats[l.a], b = L.plats[l.b], thin = b.thin;
  const top = thin ? b.y - 6 : b.y - 46, bot = a.y;
  if (!thin) { c.fillStyle = '#1b2028'; c.fillRect(l.x - 20, b.y, 40, SLAB); }
  c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(l.x - 10, top + 4, 26, bot - top);
  c.strokeStyle = '#b8862c'; c.lineWidth = 3;
  for (let y = bot - 14; y > top; y -= 17) { c.beginPath(); c.moveTo(l.x - 12, y); c.lineTo(l.x + 12, y); c.stroke(); }
  c.fillStyle = '#d9a441'; c.fillRect(l.x - 15, top, 5, bot - top); c.fillRect(l.x + 10, top, 5, bot - top);
  c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(l.x - 15, top, 2, bot - top); c.fillRect(l.x + 10, top, 2, bot - top);
}
function wrapText(c, text, x, y, lh) { text.split('\n').forEach((ln, k) => c.fillText(ln, x, y + k * lh)); }
function drawProp(c, pr, L) {
  const y = L.plats[pr.p].y, x = pr.x;
  c.save();
  switch (pr.t) {
    case 'bunkbed': {
      const bunk = Object.values(L.plats).find((q) => q.thin === 'bunk' && q.x1 >= pr.x - 5 && q.x2 <= pr.x2 + 5);
      c.fillStyle = '#5c6672'; c.fillRect(pr.x, (bunk ? bunk.y : y - 70) - 30, 7, y - (bunk ? bunk.y : y - 70) + 30); c.fillRect(pr.x2 - 7, (bunk ? bunk.y : y - 70) - 30, 7, y - (bunk ? bunk.y : y - 70) + 30);
      const bed = (by) => {
        c.fillStyle = '#4a535e'; c.fillRect(pr.x, by, pr.x2 - pr.x, 10);
        c.fillStyle = '#c9c2ae'; rr(c, pr.x + 6, by - 14, pr.x2 - pr.x - 12, 16, 6); c.fill();
        c.fillStyle = '#e9e4d3'; rr(c, pr.x + 10, by - 22, 46, 12, 6); c.fill();
        c.fillStyle = '#7d8a6b'; rr(c, pr.x + 60, by - 15, pr.x2 - pr.x - 70, 12, 5); c.fill();
      };
      bed(y - 34);
      if (bunk) bed(bunk.y + 14 - 14);
      break;
    }
    case 'bed':
      c.fillStyle = '#7b8794'; c.fillRect(x - 60, y - 40, 6, 40); c.fillRect(x + 54, y - 40, 6, 40); c.fillRect(x - 60, y - 70, 6, 70);
      c.fillStyle = '#e9eef2'; rr(c, x - 56, y - 50, 112, 16, 5); c.fill(); c.fillStyle = '#9fc3d8'; rr(c, x - 20, y - 52, 70, 14, 5); c.fill();
      break;
    case 'toilet':
      c.fillStyle = '#d5dbe0'; rr(c, x - 16, y - 48, 14, 30, 3); c.fill(); rr(c, x - 18, y - 24, 36, 12, 6); c.fill(); c.fillRect(x - 8, y - 14, 16, 14);
      c.fillStyle = '#aab3bb'; c.fillRect(x - 18, y - 26, 36, 3);
      break;
    case 'window': {
      const wy = y - (pr.up || 200);
      c.fillStyle = '#20262f'; c.fillRect(x - 40, wy - 34, 80, 68);
      const gr = c.createLinearGradient(0, wy - 30, 0, wy + 30); gr.addColorStop(0, '#1f3a5c'); gr.addColorStop(1, '#3b6a8f');
      c.fillStyle = gr; c.fillRect(x - 34, wy - 28, 68, 56);
      c.fillStyle = '#f4f1d6'; c.beginPath(); c.arc(x + 14, wy - 10, 8, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#8b939e'; for (let k = -2; k <= 2; k++) c.fillRect(x + k * 13 - 2, wy - 28, 4, 56);
      break;
    }
    case 'tally':
      c.strokeStyle = 'rgba(230,230,210,.55)'; c.lineWidth = 2;
      for (let g = 0; g < 3; g++) { for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(x + g * 22 + k * 4, y - 150); c.lineTo(x + g * 22 + k * 4, y - 132); c.stroke(); } c.beginPath(); c.moveTo(x + g * 22 - 2, y - 136); c.lineTo(x + g * 22 + 15, y - 147); c.stroke(); }
      break;
    case 'poster': {
      c.translate(x, y - 150); c.rotate(-0.04);
      c.fillStyle = '#efe6c8'; c.fillRect(-30, -38, 60, 76); c.fillStyle = '#c94c3a'; c.fillRect(-30, -38, 60, 10);
      c.fillStyle = '#2a2a2a'; c.font = '900 11px Nunito, sans-serif'; c.textAlign = 'center'; wrapText(c, pr.text, 0, -6, 14);
      c.fillStyle = '#9aa3ad'; c.beginPath(); c.arc(0, -42, 3, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'bench':
      c.fillStyle = '#6b4b2e'; c.fillRect(x - 50, y - 30, 100, 8); c.fillStyle = '#4b3420'; c.fillRect(x - 44, y - 22, 6, 22); c.fillRect(x + 38, y - 22, 6, 22);
      break;
    case 'clock':
      c.fillStyle = '#e9e4d3'; c.beginPath(); c.arc(x, y - 175, 16, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#2a2a2a'; c.lineWidth = 3; c.stroke(); c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 175); c.lineTo(x, y - 186); c.moveTo(x, y - 175); c.lineTo(x + 8, y - 172); c.stroke();
      break;
    case 'chair':
      c.fillStyle = '#3f4652'; c.fillRect(x - 16, y - 40, 32, 6); c.fillRect(x - 16, y - 72, 6, 38); c.fillRect(x - 14, y - 34, 4, 34); c.fillRect(x + 10, y - 34, 4, 34);
      break;
    case 'board':
      c.fillStyle = '#7a5634'; c.fillRect(x - 50, y - 180, 100, 70); c.fillStyle = '#b08a5a'; c.fillRect(x - 45, y - 175, 90, 60);
      ['#efe6c8', '#c9e4f2', '#f2c9c9', '#efe6c8'].forEach((col, k) => { c.fillStyle = col; c.fillRect(x - 40 + k * 21, y - 170 + (k % 2) * 12, 18, 22); });
      break;
    case 'pipe': {
      const py = ceilingAt(pr.p, pr.x1) + 14;
      c.fillStyle = '#4e5a63'; c.fillRect(pr.x1, py, pr.x2 - pr.x1, 9); c.fillStyle = '#6a7882'; c.fillRect(pr.x1, py, pr.x2 - pr.x1, 3);
      c.fillStyle = '#3b444b'; for (let px = pr.x1 + 40; px < pr.x2; px += 160) c.fillRect(px, py - 2, 8, 13);
      break;
    }
    case 'cooler':
      c.fillStyle = '#d5dbe0'; rr(c, x - 14, y - 64, 28, 64, 4); c.fill(); c.fillStyle = 'rgba(120,190,240,.85)'; rr(c, x - 12, y - 100, 24, 36, 8); c.fill();
      c.fillStyle = '#3b6a8f'; c.fillRect(x - 6, y - 50, 4, 6); c.fillStyle = '#c94c3a'; c.fillRect(x + 2, y - 50, 4, 6);
      break;
    case 'sofa':
      c.fillStyle = '#7a3b3b'; rr(c, x - 60, y - 48, 120, 30, 10); c.fill(); rr(c, x - 66, y - 40, 16, 36, 6); c.fill(); rr(c, x + 50, y - 40, 16, 36, 6); c.fill();
      c.fillStyle = '#5e2c2c'; c.fillRect(x - 56, y - 22, 112, 18);
      break;
    case 'tv':
      c.fillStyle = '#1b1f26'; rr(c, x - 34, y - 165, 68, 44, 4); c.fill(); c.fillStyle = '#3b8fd9'; c.fillRect(x - 29, y - 160, 58, 34);
      c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(x - 25, y - 155, 20, 4);
      break;
    case 'vend':
      c.fillStyle = '#b8352f'; rr(c, x - 28, y - 118, 56, 118, 5); c.fill(); c.fillStyle = '#1d2a36'; c.fillRect(x - 22, y - 108, 32, 70);
      ['#ffd23f', '#5ee07a', '#4aa8ff', '#ff8a2a'].forEach((col, k) => { c.fillStyle = col; for (let j = 0; j < 3; j++) c.fillRect(x - 19 + j * 10, y - 102 + k * 17, 7, 10); });
      c.fillStyle = '#e9e4d3'; c.fillRect(x + 14, y - 100, 8, 20);
      break;
    case 'sign': {
      const sy = y - (pr.up || 160);
      c.font = '400 15px "Luckiest Guy", Impact, sans-serif'; const w = c.measureText(pr.text).width + 24;
      c.fillStyle = '#1d232c'; rr(c, x - w / 2, sy - 14, w, 28, 6); c.fill();
      c.strokeStyle = '#8b939e'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#e9e4d3'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(pr.text, x, sy + 2);
      break;
    }
    case 'shelf':
      c.fillStyle = '#5c4630'; c.fillRect(x - 40, y - 120, 6, 120); c.fillRect(x + 34, y - 120, 6, 120);
      for (let k = 0; k < 3; k++) { c.fillStyle = '#6e5539'; c.fillRect(x - 40, y - 40 - k * 38, 80, 5); ['#a8865a', '#8a6c46', '#c4a172'].forEach((col, j) => { c.fillStyle = col; c.fillRect(x - 34 + j * 24, y - 64 - k * 38, 20, 24 - (j * 5 + k * 3) % 8); }); }
      break;
    case 'shower':
      c.fillStyle = '#c6d3dc'; c.fillRect(x - 40, y - 150, 80, 150); c.strokeStyle = 'rgba(0,0,0,.08)'; c.lineWidth = 1;
      for (let yy = y - 150; yy < y; yy += 16) { c.beginPath(); c.moveTo(x - 40, yy); c.lineTo(x + 40, yy); c.stroke(); }
      c.fillStyle = '#7d8894'; c.fillRect(x - 3, y - 150, 6, 30); c.beginPath(); c.ellipse(x, y - 118, 12, 5, 0, 0, Math.PI * 2); c.fill();
      break;
    case 'bucket':
      c.fillStyle = '#e0b52f'; c.beginPath(); c.moveTo(x - 18, y - 30); c.lineTo(x + 18, y - 30); c.lineTo(x + 14, y); c.lineTo(x - 14, y); c.fill();
      c.strokeStyle = '#8a6c46'; c.lineWidth = 4; c.beginPath(); c.moveTo(x + 4, y - 28); c.lineTo(x + 24, y - 110); c.stroke();
      break;
    case 'monitors':
      for (let k = 0; k < 3; k++) {
        const mx = x - 52 + k * 36, my = y - 150 + (k === 1 ? -8 : 0);
        c.fillStyle = '#171b21'; rr(c, mx, my, 32, 26, 3); c.fill(); c.fillStyle = k === 1 ? '#3fae6a' : '#2f6f9e'; c.fillRect(mx + 3, my + 3, 26, 20);
        c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(mx + 5, my + 15, 8, 6);
      }
      break;
    case 'desk':
      c.fillStyle = '#6b4b2e'; c.fillRect(x - 46, y - 46, 92, 8); c.fillStyle = '#4b3420'; c.fillRect(x - 42, y - 38, 30, 38); c.fillRect(x + 36, y - 38, 6, 38);
      c.fillStyle = '#5c4029'; c.fillRect(x - 38, y - 32, 22, 12); c.fillRect(x - 38, y - 16, 22, 12);
      break;
    case 'generator':
      c.fillStyle = '#4b6b4f'; rr(c, x - 40, y - 70, 80, 70, 6); c.fill(); c.fillStyle = '#ffd23f'; c.fillRect(x - 40, y - 70, 80, 8);
      c.fillStyle = '#2a3a2c'; for (let k = 0; k < 5; k++) c.fillRect(x - 30 + k * 13, y - 50, 6, 36);
      break;
    case 'table':
      c.fillStyle = '#8a8f99'; c.fillRect(x - 70, y - 40, 140, 7); c.fillRect(x - 60, y - 33, 6, 33); c.fillRect(x + 54, y - 33, 6, 33);
      c.fillStyle = '#6b7380'; c.fillRect(x - 50, y - 46, 30, 6); c.fillRect(x + 10, y - 46, 30, 6);
      c.fillStyle = '#6b4b2e'; c.fillRect(x - 80, y - 22, 160, 6);
      break;
  }
  c.restore();
}
function drawSearchObj(c, s, L) {
  const y = L.plats[s.p].y, x = s.x;
  if (s.k === 'desk') drawProp(c, { t: 'desk', x, p: s.p }, L);
  if (s.k === 'bin') {
    c.fillStyle = '#56606b'; rr(c, x - 15, y - 40, 30, 40, 4); c.fill(); c.fillStyle = '#6c7783'; c.fillRect(x - 17, y - 44, 34, 6);
    c.fillStyle = '#3e464f'; for (let k = 0; k < 3; k++) c.fillRect(x - 9 + k * 8, y - 34, 3, 28);
  }
}

// ───────── dynamic drawing ─────────
function drawDoor(c, d) {
  const y = plat(d.p).y, x = d.x + (d.shake > 0 ? Math.sin(gameTime * 80) * 3 : 0);
  // frame
  c.fillStyle = '#2a3039'; c.fillRect(d.x - 18, y - DOOR_H - 8, 36, 8); c.fillRect(d.x - 18, y - DOOR_H, 5, DOOR_H); c.fillRect(d.x + 13, y - DOOR_H, 5, DOOR_H);
  c.save(); c.beginPath(); c.rect(d.x - 14, y - DOOR_H, 28, DOOR_H); c.clip();
  const oy = -d.anim * (DOOR_H - 6);
  c.translate(x, y + oy);
  if (d.look === 'bars') {
    c.fillStyle = '#7d8794'; c.fillRect(-13, -DOOR_H, 26, 6); c.fillRect(-13, -60, 26, 5); c.fillRect(-13, -8, 26, 6);
    for (let k = 0; k < 4; k++) { c.fillStyle = '#9aa3ad'; c.fillRect(-11 + k * 7, -DOOR_H, 4, DOOR_H); }
  } else {
    const col = d.lock === 'key' ? KEY_COLORS[d.key] : null;
    c.fillStyle = '#6b7582'; c.fillRect(-13, -DOOR_H, 26, DOOR_H);
    c.fillStyle = '#7d8794'; c.fillRect(-13, -DOOR_H, 26, 4);
    c.fillStyle = '#56606c'; c.fillRect(-9, -DOOR_H + 12, 18, 30); c.fillRect(-9, -50, 18, 36);
    c.fillStyle = '#1d2a36'; c.fillRect(-6, -DOOR_H + 16, 12, 18);
    if (d.lock === 'switch') { for (let k = 0; k < 4; k++) { c.fillStyle = k % 2 ? '#222' : '#e0b52f'; c.fillRect(-13, -26 + k * 0, 26, 0); } c.fillStyle = '#e0b52f'; c.fillRect(-13, -14, 26, 6); c.fillStyle = '#222'; for (let k = 0; k < 4; k++) c.fillRect(-12 + k * 7, -14, 3, 6); }
    if (d.lock === 'power') { c.fillStyle = '#2a3039'; c.fillRect(-7, -70, 14, 16); c.fillStyle = S.world.fuses.length ? '#5ee07a' : '#ffd23f'; c.font = '900 13px Nunito'; c.textAlign = 'center'; c.fillText('⚡', 0, -57); }
    if (col) { c.fillStyle = col; rr(c, -6, -66, 12, 14, 3); c.fill(); c.fillStyle = '#222'; c.fillRect(-1.5, -62, 3, 6); }
  }
  c.restore();
  // side panels (keypad / reader / light)
  const locked = !isOpen(d);
  if (d.lock === 'code' || d.lock === 'card') {
    c.fillStyle = '#20262f'; rr(c, d.x - 36, y - 82, 16, 24, 3); c.fill();
    if (d.lock === 'code') { c.fillStyle = locked ? '#ff4b3e' : '#5ee07a'; c.fillRect(d.x - 33, y - 79, 10, 5); c.fillStyle = '#8b939e'; for (let k = 0; k < 6; k++) c.fillRect(d.x - 33 + (k % 2) * 6, y - 72 + Math.floor(k / 2) * 4, 4, 3); }
    else { c.fillStyle = '#8b939e'; c.fillRect(d.x - 33, y - 76, 10, 3); c.fillStyle = locked ? '#ff4b3e' : '#5ee07a'; c.fillRect(d.x - 31, y - 66, 6, 4); }
  }
  c.fillStyle = locked ? '#ff4b3e' : '#5ee07a'; c.beginPath(); c.arc(d.x, y - DOOR_H - 14, 3.5, 0, Math.PI * 2); c.fill();
}
function drawExit(c, e) {
  const y = plat(e.p).y, x = e.x, pulse = 0.6 + 0.4 * Math.sin(gameTime * 3);
  c.fillStyle = '#20262f'; c.fillRect(x - 40, y - 130, 80, 130);
  const gr = c.createLinearGradient(0, y - 124, 0, y);
  gr.addColorStop(0, e.final ? '#1d3a5f' : '#2a3f52'); gr.addColorStop(1, e.final ? '#3d6d8a' : '#34495c');
  c.fillStyle = gr; c.fillRect(x - 32, y - 124, 64, 124);
  if (e.final) { c.fillStyle = '#f4f1d6'; [[-18, -100], [10, -86], [-4, -110], [20, -112], [-14, -72]].forEach(([sx, sy]) => c.fillRect(x + sx, y + sy, 2, 2)); c.fillStyle = '#2e5a3a'; c.fillRect(x - 32, y - 22, 64, 22); }
  c.fillStyle = `rgba(94,224,122,${0.25 * pulse})`; c.fillRect(x - 32, y - 124, 64, 124);
  c.fillStyle = '#123a1d'; rr(c, x - 34, y - 160, 68, 24, 5); c.fill();
  c.fillStyle = `rgba(120,255,150,${0.7 + 0.3 * pulse})`; c.font = '400 16px "Luckiest Guy", Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('EXIT', x, y - 146);
  c.fillStyle = 'rgba(233,228,211,.8)'; c.font = '900 10px Nunito'; c.fillText(e.label || '', x, y - 172);
  // arrow
  c.fillStyle = `rgba(94,224,122,${pulse})`; c.beginPath(); c.moveTo(x - 8, y - 60); c.lineTo(x + 10, y - 50); c.lineTo(x - 8, y - 40); c.fill();
}
function drawHide(c, h, hiddenHere) {
  const y = plat(h.p).y, x = h.x, t = gameTime;
  const eyes = (ex, ey) => {
    const blink = Math.sin(t * 2.3) > 0.96 ? 0.2 : 1;
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(ex - 5, ey, 3.5, 4 * blink, 0, 0, Math.PI * 2); c.ellipse(ex + 5, ey, 3.5, 4 * blink, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(ex - 4 + S.P.dir, ey, 1.6, 0, Math.PI * 2); c.arc(ex + 6 + S.P.dir, ey, 1.6, 0, Math.PI * 2); c.fill();
  };
  c.save();
  if (hiddenHere) { c.shadowColor = 'rgba(94,224,122,.9)'; c.shadowBlur = 14 + Math.sin(t * 5) * 4; }
  switch (h.k) {
    case 'locker':
      c.fillStyle = '#5e7a73'; rr(c, x - 22, y - 98, 44, 98, 3); c.fill(); c.shadowBlur = 0;
      c.fillStyle = '#4b625c'; c.fillRect(x - 1, y - 96, 2, 94); c.fillStyle = '#6f8f86'; c.fillRect(x - 22, y - 98, 44, 4);
      c.fillStyle = '#26322f'; for (let k = 0; k < 3; k++) { c.fillRect(x - 17, y - 86 + k * 6, 12, 2.5); c.fillRect(x + 5, y - 86 + k * 6, 12, 2.5); }
      c.fillStyle = '#c9cfd4'; c.fillRect(x - 6, y - 52, 3, 10); c.fillRect(x + 3, y - 52, 3, 10);
      if (hiddenHere) eyes(x, y - 80);
      break;
    case 'crate':
      if (hiddenHere) { c.shadowBlur = 0; c.fillStyle = '#2b2f36'; c.beginPath(); c.arc(x, y - 58, 13, Math.PI, 0); c.fill(); eyes(x, y - 60); c.shadowBlur = 14; }
      c.fillStyle = '#a8784a'; c.fillRect(x - 30, y - 54, 60, 54); c.shadowBlur = 0;
      c.strokeStyle = '#7a5332'; c.lineWidth = 4; c.strokeRect(x - 28, y - 52, 56, 50); c.beginPath(); c.moveTo(x - 26, y - 50); c.lineTo(x + 26, y - 4); c.stroke();
      c.fillStyle = '#c4946a'; c.fillRect(x - 30, y - 54, 60, 3);
      break;
    case 'barrel':
      if (hiddenHere) { c.shadowBlur = 0; c.fillStyle = '#2b2f36'; c.beginPath(); c.arc(x, y - 64, 12, Math.PI, 0); c.fill(); eyes(x, y - 66); c.shadowBlur = 14; }
      c.fillStyle = '#3d6fa3'; rr(c, x - 22, y - 62, 44, 62, 10); c.fill(); c.shadowBlur = 0;
      c.fillStyle = '#2d5a86'; c.fillRect(x - 22, y - 48, 44, 5); c.fillRect(x - 22, y - 18, 44, 5);
      c.fillStyle = '#5a8fc4'; c.beginPath(); c.ellipse(x, y - 61, 20, 4, 0, 0, Math.PI * 2); c.fill();
      break;
    case 'plant':
      c.shadowBlur = 0; c.fillStyle = '#2f7a44';
      for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + (k - 3) * 0.38 + Math.sin(t * 1.5 + k) * 0.03; c.save(); c.translate(x, y - 30); c.rotate(a); c.beginPath(); c.ellipse(36, 0, 36, 11, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
      c.fillStyle = '#3d9a58'; for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.45; c.save(); c.translate(x, y - 30); c.rotate(a); c.beginPath(); c.ellipse(26, 0, 24, 8, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
      if (hiddenHere) { c.shadowColor = 'rgba(94,224,122,.9)'; c.shadowBlur = 12; eyes(x, y - 62); c.shadowBlur = 0; }
      c.fillStyle = '#c0663a'; c.beginPath(); c.moveTo(x - 18, y - 32); c.lineTo(x + 18, y - 32); c.lineTo(x + 13, y); c.lineTo(x - 13, y); c.fill();
      c.fillStyle = '#d98050'; c.fillRect(x - 19, y - 34, 38, 6);
      break;
    case 'shadow': {
      c.shadowBlur = 0;
      const gr = c.createRadialGradient(x, y - 40, 5, x, y - 50, 60); gr.addColorStop(0, 'rgba(0,0,0,.92)'); gr.addColorStop(0.7, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr; c.beginPath(); c.moveTo(x - 30, y); c.lineTo(x - 30, y - 90); c.quadraticCurveTo(x, y - 125, x + 30, y - 90); c.lineTo(x + 30, y); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 3; c.stroke();
      if (hiddenHere) { c.shadowColor = 'rgba(94,224,122,.9)'; c.shadowBlur = 12; eyes(x, y - 76); }
      break;
    }
  }
  c.restore();
  if (hiddenHere) {
    c.fillStyle = 'rgba(94,224,122,.95)'; c.font = '400 13px "Luckiest Guy", Impact, sans-serif'; c.textAlign = 'center';
    c.fillText('HIDDEN', x, y - (h.k === 'locker' ? 110 : 90) + Math.sin(t * 4) * 2);
  }
}
function drawKeyIcon(c, x, y, col, s = 1) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(-8, 0, 7, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillRect(-2, -2.5, 16, 5); c.strokeRect(-2, -2.5, 16, 5); c.fillRect(9, 2, 3, 5); c.fillRect(4, 2, 3, 4);
  c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(-8, 0, 2.5, 0, Math.PI * 2); c.fill();
  c.restore();
}
function drawItems(c) {
  const w = S.world;
  S.L.items.forEach((it, k) => {
    if (w.taken.includes(k) && it.t !== 'note') return;
    const y = plat(it.p).y;
    if (it.t === 'note') {
      const read = w.taken.includes(k);
      c.save(); c.translate(it.x, y - 120); c.rotate(0.05);
      c.fillStyle = read ? '#bdb59a' : '#fff6c9'; c.fillRect(-14, -18, 28, 34);
      c.fillStyle = 'rgba(58,42,18,.6)'; for (let j = 0; j < 4; j++) c.fillRect(-9, -10 + j * 7, 18 - (j % 2) * 6, 2);
      c.fillStyle = '#c94c3a'; c.beginPath(); c.arc(0, -18, 3, 0, Math.PI * 2); c.fill(); c.restore();
      if (!read) { c.fillStyle = '#ffd23f'; c.font = '400 18px "Luckiest Guy", Impact'; c.textAlign = 'center'; c.fillText('!', it.x, y - 150 + Math.sin(gameTime * 4) * 3); }
      return;
    }
    const bob = Math.sin(gameTime * 3 + k) * 4, iy = y - 40 + bob;
    const col = it.t === 'key' ? KEY_COLORS[it.key] : '#9be7ff';
    const gr = c.createRadialGradient(it.x, iy, 2, it.x, iy, 26); gr.addColorStop(0, col + '88'); gr.addColorStop(1, col + '00');
    c.fillStyle = gr; c.beginPath(); c.arc(it.x, iy, 26, 0, Math.PI * 2); c.fill();
    if (it.t === 'key') {
      // big, bright and labelled so it's impossible to miss
      const pulse = 0.5 + 0.5 * Math.sin(gameTime * 4);
      c.strokeStyle = col; c.globalAlpha = 0.35 + 0.4 * pulse; c.lineWidth = 3; c.beginPath(); c.arc(it.x, iy, 30 + pulse * 8, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1;
      drawKeyIcon(c, it.x, iy, col, 1.6);
      c.font = '400 15px "Luckiest Guy", Impact'; c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = 'rgba(10,12,16,.85)';
      const lbl = it.key.toUpperCase() + ' KEY'; c.strokeText(lbl, it.x, iy - 40); c.fillStyle = col; c.fillText(lbl, it.x, iy - 40);
    }
    else { c.fillStyle = col; rr(c, it.x - 12, iy - 8, 24, 16, 3); c.fill(); c.fillStyle = '#1d2a36'; c.fillRect(it.x - 12, iy - 3, 24, 4); }
    if (Math.sin(gameTime * 5 + k) > 0.8) { c.fillStyle = '#fff'; c.fillRect(it.x + 10, iy - 14, 3, 3); }
  });
  S.L.search.forEach((s, k) => {
    if (w.searched.includes(k)) return;
    const y = plat(s.p).y;
    c.fillStyle = `rgba(255,210,63,${0.6 + 0.4 * Math.sin(gameTime * 4 + k)})`; c.font = '400 16px "Luckiest Guy", Impact'; c.textAlign = 'center';
    c.fillText('?', s.x, y - 64 + Math.sin(gameTime * 3) * 2);
  });
}
function drawLever(c, lv) {
  const y = plat(lv.p).y - 70, x = lv.x, on = S.world.levers.includes(lv.id);
  c.fillStyle = '#2a3039'; rr(c, x - 14, y - 22, 28, 44, 4); c.fill();
  c.fillStyle = '#e0b52f'; c.fillRect(x - 14, y + 16, 28, 4);
  c.strokeStyle = '#9aa3ad'; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (on ? 10 : -10), y + (on ? 16 : -16)); c.stroke();
  c.fillStyle = on ? '#5ee07a' : '#ff4b3e'; c.beginPath(); c.arc(x + (on ? 10 : -10), y + (on ? 16 : -16), 5, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#1b2028'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 22); c.lineTo(x, ceilingAt(lv.p, x)); c.stroke();
}
function drawFuse(c, f) {
  const y = plat(f.p).y - 80, x = f.x, ok = S.world.fuses.includes(f.id);
  c.fillStyle = '#56606b'; rr(c, x - 20, y - 26, 40, 52, 4); c.fill();
  c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(x - 10, y - 26); c.lineTo(x, y - 36); c.lineTo(x + 10, y - 26); c.fill();
  c.fillStyle = '#1d232c'; c.fillRect(x - 14, y - 18, 28, 34);
  c.fillStyle = ok ? '#5ee07a' : '#ffd23f'; c.font = '900 18px Nunito'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('⚡', x, y);
  c.strokeStyle = '#1b2028'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 14, y - 20); c.lineTo(x + 14, ceilingAt(f.p, x)); c.stroke();
  if (!ok && Math.random() < 0.08) burst(x + (Math.random() - 0.5) * 30, y + 20, '#ffd23f', 2);
}
function drawCheckpoints(c) {
  S.L.checkpoints.forEach((cp, k) => {
    const y = plat(cp.p).y, x = cp.x, on = k <= S.cpIndex;
    c.fillStyle = '#8b939e'; c.fillRect(x - 2, y - 80, 4, 80);
    c.fillStyle = on ? '#5ee07a' : '#56606b';
    c.beginPath(); c.moveTo(x + 2, y - 80);
    for (let i = 0; i <= 6; i++) c.lineTo(x + 2 + i * 5, y - 80 + Math.sin(gameTime * 6 + i) * (on ? 2.5 : 0.8));
    c.lineTo(x + 32, y - 60); for (let i = 6; i >= 0; i--) c.lineTo(x + 2 + i * 5, y - 60 + Math.sin(gameTime * 6 + i) * (on ? 2.5 : 0.8)); c.fill();
  });
}
function drawCamBody(c, cm) {
  const off = camOff(cm);
  c.fillStyle = '#2a3039'; c.fillRect(cm.x - 10, cm.my - 10, 20, 6);
  c.save(); c.translate(cm.x, cm.my); c.rotate(cm.ang);
  c.fillStyle = '#c9cfd4'; rr(c, -4, -7, 26, 14, 3); c.fill(); c.fillStyle = '#8b939e'; c.fillRect(18, -5, 6, 10);
  c.fillStyle = off ? '#333' : cm.expose > 0.02 || S.alarm > 0 ? '#ff4b3e' : (Math.sin(gameTime * 4) > 0 ? '#ff4b3e' : '#5a2020');
  c.beginPath(); c.arc(4, -3, 2.2, 0, Math.PI * 2); c.fill();
  c.restore();
  if (!off && cm.expose > 0.01 && S.alarm <= 0) {
    const k = Math.min(1, cm.expose / CAM_EXPOSE), rx = cm.x + 26, ry = cm.my - 4;
    c.save(); c.lineWidth = 4; c.lineCap = 'round';
    c.strokeStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(rx, ry, 10, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = k > 0.6 ? '#ff4b3e' : '#ffb03a'; c.beginPath(); c.arc(rx, ry, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.stroke();
    c.fillStyle = '#fff'; c.font = '900 11px Nunito'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', rx, ry + 0.5);
    c.restore();
  }
}

// ── characters ──
function limb(c, x, y, len, ang, w, col, endCol, endR) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.fillStyle = col; rr(c, -w / 2, 0, w, len, w / 2); c.fill();
  if (endCol) { c.fillStyle = endCol; c.beginPath(); c.ellipse(endR > 0 ? 2 : 0, len, Math.abs(endR), Math.abs(endR) * 0.75, 0, 0, Math.PI * 2); c.fill(); }
  c.restore();
}

// Two-segment limbs (thigh + shin, upper arm + forearm) so knees and elbows bend clearly.
function seg(c, len, w, col) { c.fillStyle = col; rr(c, -w / 2, -w / 2, w, len + w / 2, w / 2); c.fill(); }
function leg2(c, hx, hy, phase, amp, l1, l2, w, col, shoe, lift = 1) {
  const th = -Math.sin(phase) * amp;                         // forward swing is negative rotation
  const kn = (Math.max(0, Math.cos(phase)) * amp * 1.5 + 0.05) * lift; // knee bends while the leg swings through
  c.save(); c.translate(hx, hy); c.rotate(th); seg(c, l1, w, col);
  c.translate(0, l1); c.rotate(kn); seg(c, l2, w - 1, col);
  c.translate(0, l2); c.rotate(-th - kn);
  c.fillStyle = shoe; c.beginPath(); c.ellipse(3, 0, w * 0.8, w * 0.48, 0, 0, Math.PI * 2); c.fill();
  c.restore();
}
function arm2(c, sx, sy, ang, bend, l1, l2, w, col, hand) {
  c.save(); c.translate(sx, sy); c.rotate(ang); seg(c, l1, w, col);
  c.translate(0, l1); c.rotate(-bend); seg(c, l2, w - 1, col);
  c.fillStyle = hand; c.beginPath(); c.arc(0, l2 + 1, w * 0.62, 0, Math.PI * 2); c.fill();
  c.restore();
}
function faceScale(c, face) { const f = Math.sign(face || 1) * Math.max(0.18, Math.abs(face)); c.scale(f, 1); }

function drawPrisoner(c, P) {
  const x = P.x, y = P.y, t = gameTime;
  if (P.hidden) return;
  const orange = '#ff8a2a', dark = '#d9661f', skin = '#f2c39b', shoe = '#1f1f22';
  c.save(); c.translate(x, y);
  if (S.grace > 0 && Math.floor(S.grace * 8) % 2) c.globalAlpha = 0.45;   // just respawned: safe for a moment
  if (!P.climb) { c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(0, 0, 18 + Math.abs(Math.sin(P.walkT)) * 2, 4, 0, 0, Math.PI * 2); c.fill(); }
  if (P.climb) {
    const ph = P.walkT * 9, s1 = Math.sin(ph);
    leg2(c, -6, -32, ph, 0.25, 15, 15, 10, dark, shoe, 2); leg2(c, 6, -32, ph + Math.PI, 0.25, 15, 15, 10, dark, shoe, 2);
    c.fillStyle = orange; rr(c, -15, -64, 30, 36, 10); c.fill(); c.fillStyle = dark; c.fillRect(-1, -62, 2, 32);
    arm2(c, -13, -58, Math.PI + 0.3 + s1 * 0.35, -0.5, 13, 13, 8, orange, skin);
    arm2(c, 13, -58, Math.PI - 0.3 - s1 * 0.35, 0.5, 13, 13, 8, orange, skin);
    c.fillStyle = skin; c.beginPath(); c.arc(0, -80, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#2b2f36'; c.beginPath(); c.arc(0, -82, 16.5, Math.PI * 0.95, Math.PI * 2.05); c.fill(); c.fillRect(-17, -84, 34, 6);
    c.restore(); return;
  }
  // squash after landing, slight lean into the run
  const sq = P.squash || 0; c.scale(1 + sq, 1 - sq);
  const speed = Math.abs(P.vx) / SPEED;
  faceScale(c, P.face);
  const ph = P.walkT, amp = 0.62 * speed;
  const bob = P.moving ? -Math.abs(Math.cos(ph)) * 3.5 * speed : Math.sin(t * 2.2) * 0.9;
  const lean = 0.09 * speed;
  // back limbs
  arm2(c, -3, -58 + bob, -Math.sin(ph) * -0.8 * speed + 0.1, 0.35 + 0.3 * speed, 12, 12, 8, dark, skin);
  leg2(c, -3, -31 + bob, ph + Math.PI, amp, 14, 14, 10, dark, shoe);
  // torso
  c.save(); c.translate(0, -30 + bob); c.rotate(lean);
  c.fillStyle = orange; rr(c, -15, -34, 30, 37, 11); c.fill();
  c.fillStyle = dark; c.beginPath(); c.moveTo(-4, -34); c.lineTo(5, -24); c.lineTo(10, -34); c.fill();
  c.fillStyle = '#fff4e6'; rr(c, -11, -22, 13, 9, 2); c.fill(); c.fillStyle = '#2a2a2a'; c.font = '900 7px Nunito'; c.textAlign = 'center'; c.fillText('427', -4.5, -15.5);
  // head
  const hy = -50 + Math.sin(t * 2.2 + 1) * 0.5;
  c.fillStyle = skin; c.beginPath(); c.arc(2, hy, 16.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#e0aa82'; c.beginPath(); c.arc(-9, hy + 2, 4, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(80,60,50,.25)'; for (let k = 0; k < 6; k++) c.fillRect(4 + (k % 3) * 4, hy + 9 + Math.floor(k / 3) * 3, 1.5, 1.5);
  c.fillStyle = '#2b2f36'; c.beginPath(); c.arc(2, hy - 2, 17, Math.PI * 1.02, Math.PI * 1.98); c.fill(); c.fillRect(-15, hy - 6, 34, 6);
  c.fillStyle = '#3c424b'; c.fillRect(-15, hy - 6, 34, 2);
  const scared = S.guards.some((g) => g.state === 'chase'), worried = scared || S.guards.some((g) => g.meter > 0.2);
  const blink = Math.sin(t * 1.7) > 0.985 ? 0.15 : 1;
  const eh = (scared ? 6.6 : 5.6) * blink;
  c.fillStyle = '#fff'; c.beginPath(); c.ellipse(8, hy + 1, 4.6, eh, 0, 0, Math.PI * 2); c.ellipse(16, hy + 1, 4.2, eh * 0.97, 0, 0, Math.PI * 2); c.fill();
  const look = scared ? 1.6 : P.moving ? 1 : Math.sin(t * 0.7) * 1.2;
  c.fillStyle = '#16181c'; c.beginPath(); c.arc(9.5 + look, hy + 1.5, scared ? 1.6 : 2.1, 0, Math.PI * 2); c.arc(17.2 + look, hy + 1.5, scared ? 1.5 : 2, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#3a2a1e'; c.lineWidth = 1.6; c.beginPath();
  if (scared) { c.ellipse(15, hy + 10.5, 2.6, 2.2, 0, 0, Math.PI * 2); }
  else if (worried) { c.moveTo(12, hy + 10); c.lineTo(18, hy + 10); }
  else { c.moveTo(12, hy + 10); c.quadraticCurveTo(15, hy + 12, 18, hy + 9); }
  c.stroke();
  if (worried) { c.beginPath(); c.moveTo(5, hy - 6); c.lineTo(11, hy - 7.5); c.moveTo(14, hy - 7.5); c.lineTo(20, hy - 6); c.stroke(); }
  if (scared) { c.fillStyle = 'rgba(140,200,255,.85)'; c.beginPath(); c.ellipse(-6, hy - 6 + Math.sin(t * 8) * 1.5, 2, 3, 0, 0, Math.PI * 2); c.fill(); }
  c.restore();
  // front limbs
  leg2(c, 3, -31 + bob, ph, amp, 14, 14, 10, orange, '#26262a');
  arm2(c, 6, -58 + bob, -Math.sin(ph) * 0.8 * speed - 0.05, 0.35 + 0.3 * speed, 12, 12, 8, orange, skin);
  c.restore();
}

function drawDoorway(c, g) {
  const y = plat(g.p).y, x = g.d.x;
  c.save();
  c.fillStyle = '#3a414c'; c.fillRect(x - 30, y - 104, 60, 104);
  c.fillStyle = '#0b0e13'; c.fillRect(x - 24, y - 98, 48, 98);
  const gl = c.createLinearGradient(x, y - 98, x, y); gl.addColorStop(0, 'rgba(255,230,160,.25)'); gl.addColorStop(1, 'rgba(255,230,160,.05)');
  c.fillStyle = gl; c.fillRect(x - 24, y - 98, 48, 98);
  c.fillStyle = '#ff4b3e'; c.globalAlpha = 0.6 + 0.4 * Math.sin(gameTime * 10); c.beginPath(); c.arc(x, y - 112, 5, 0, Math.PI * 2); c.fill();
  c.restore();
}
function drawGuard(c, g) {
  const y = plat(g.p).y, x = g.x, t = gameTime;
  if (g.d.responder && g.fade < 1) { c.save(); c.globalAlpha = Math.max(0.15, g.fade); drawGuardBody(c, g, y, x, t); c.restore(); return; }
  drawGuardBody(c, g, y, x, t);
}
function drawGuardBody(c, g, y, x, t) {
  const skins = ['#e8b48f', '#c98d63', '#f0c9a8', '#a8714f'];
  const skin = skins[g.k % skins.length], navy = '#2c4677', navyD = '#1f3358';
  c.save(); c.translate(x, y);
  c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(0, 0, 22, 5, 0, 0, Math.PI * 2); c.fill();
  if (g.state === 'sleep') {
    c.scale(g.dir, 1);
    limb(c, -4, -36, 22, -1.2, 11, navyD, '#111', 7); limb(c, 6, -36, 22, -1.1, 11, navyD, '#111', 7);
    const br = Math.sin(t * 1.6) * 1.5;
    c.fillStyle = navy; c.beginPath(); c.ellipse(-2, -56, 22 + br * 0.5, 24 + br, -0.15, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#16213a'; c.fillRect(-22, -42, 42, 5);
    c.save(); c.translate(4, -84); c.rotate(0.25 + Math.sin(t * 1.6) * 0.05);
    c.fillStyle = skin; c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.fill();
    c.fillStyle = navyD; c.beginPath(); c.arc(0, -4, 15, Math.PI, Math.PI * 2); c.fill(); c.fillRect(-16, -6, 34, 5); c.fillRect(6, -4, 14, 4);
    c.strokeStyle = '#3a2a1e'; c.lineWidth = 2; c.beginPath(); c.moveTo(2, 2); c.lineTo(7, 2); c.moveTo(10, 2); c.lineTo(14, 2); c.stroke();
    c.fillStyle = '#5a3a24'; rr(c, 2, 7, 16, 5, 3); c.fill();
    c.restore(); c.restore();
    c.fillStyle = 'rgba(200,220,255,.85)'; c.font = '400 14px "Luckiest Guy", Impact'; c.textAlign = 'center';
    for (let k = 0; k < 3; k++) { const ph = (t * 0.6 + k / 3) % 1; c.globalAlpha = 1 - ph; c.fillText('z', x + 14 + ph * 20, y - 100 - ph * 40); }
    c.globalAlpha = 1;
    return;
  }
  faceScale(c, g.face);
  const st = g.state, chase = st === 'chase', inv = st === 'investigate', looking = st === 'search' || st === 'look' || st === 'pause' || st === 'prelook';
  const amp = !g.moving ? 0 : chase ? 0.95 : inv ? 0.4 : 0.52;
  const ph = g.walkT;
  const bob = g.moving ? -Math.abs(Math.cos(ph)) * (chase ? 4 : 2.5) : Math.sin(t * 1.8 + g.k) * 0.8;
  const lean = chase ? 0.22 : inv ? 0.12 : st === 'inspect' ? 0.28 : st === 'startled' ? -0.18 : st === 'winded' ? 0.42 : 0;
  const crouch = inv ? 4 : st === 'inspect' ? 6 : st === 'winded' ? 8 : 0;
  // back limbs
  arm2(c, -8, -66 + bob + crouch, chase ? Math.sin(ph) * 1.1 : Math.sin(ph) * 0.6 * (amp ? 1 : 0) + 0.12, chase ? 1.4 : 0.3, 13, 13, 10, navyD, skin);
  leg2(c, -5, -33 + bob + crouch, ph + Math.PI, amp, 15, 16, 12, navyD, '#111');
  c.save(); c.translate(0, -33 + bob + crouch); c.rotate(lean);
  c.fillStyle = navy; c.beginPath(); c.ellipse(0, -19, 22, 25, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#3a5a94'; c.beginPath(); c.ellipse(-6, -27, 10, 12, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#16213a'; c.fillRect(-22, -3, 44, 6); c.fillStyle = '#e0b52f'; c.fillRect(6, -3, 7, 6);
  c.fillStyle = '#e0b52f'; c.beginPath(); c.arc(8, -27, 3.5, 0, Math.PI * 2); c.fill();
  // head turns while searching
  const turn = looking ? Math.sin(t * (st === 'search' ? 5 : 2) + g.k) : 0;
  const hy = -53;
  c.save(); c.translate(3, hy); c.scale(1 - Math.abs(turn) * 0.12, 1); c.translate(turn * 3, 0);
  c.fillStyle = skin; c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.fill();
  c.fillStyle = navyD; c.beginPath(); c.arc(0, -4, 15.5, Math.PI, Math.PI * 2); c.fill();
  c.fillRect(-16, -7, 32, 6); c.fillStyle = '#111'; rr(c, 5, -4, 16, 4, 2); c.fill();
  c.fillStyle = '#e0b52f'; c.fillRect(-2, -16, 5, 5);
  const ex = 8 + turn * 2;
  c.fillStyle = '#fff'; c.beginPath(); c.arc(ex, 2, chase ? 3.8 : 3.4, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#111'; c.beginPath(); c.arc(ex + 1 + (inv ? 0.8 : 0), 2.3, chase ? 1.4 : 1.7, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#222'; c.lineWidth = 2.2; c.beginPath();
  if (chase) { c.moveTo(ex - 5, -3.5); c.lineTo(ex + 4, -0.5); } else if (inv || st === 'inspect') { c.moveTo(ex - 5, -2); c.lineTo(ex + 4, -4); } else { c.moveTo(ex - 4, -3); c.lineTo(ex + 4, -3); }
  c.stroke();
  c.fillStyle = ['#4a3020', '#2a2a2a', '#7a5a3a', '#3a2418'][g.k % 4];
  c.beginPath(); c.ellipse(10 + turn * 2, 8, 8, 3.5, 0, 0, Math.PI * 2); c.fill();
  if (chase) { c.fillStyle = '#5a1e1e'; c.beginPath(); c.ellipse(12, 13, 3, 2.5, 0, 0, Math.PI * 2); c.fill(); }
  c.restore();
  c.restore();
  leg2(c, 5, -33 + bob + crouch, ph, amp, 15, 16, 12, navy, '#151515');
  // flashlight arm: steady forward, sweeping when searching, pointing down when inspecting
  const sweep = st === 'search' ? Math.sin(t * 5) * 0.35 : st === 'look' ? Math.sin(t * 3) * 0.2 : 0;
  const armA = -1.35 + (st === 'inspect' ? 0.55 : 0) + sweep + (chase ? Math.sin(ph) * 0.15 : 0);
  c.save(); c.translate(8, -66 + bob + crouch); c.rotate(armA);
  seg(c, 22, 10, navy);
  c.fillStyle = skin; c.beginPath(); c.arc(0, 23, 6, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#3a3f47'; rr(c, -4, 22, 8, 18, 3); c.fill(); c.fillStyle = '#fff6c4'; c.fillRect(-3, 38, 6, 3);
  c.restore();
  g.armA = armA;
  c.restore();
  if ((g.state === 'pause' && g.t < 0.9) || (g.state === 'turner' && g.t < 0.9)) {
    const k = 1 - g.t / 0.9, cx = x, cy = y - 122;
    c.save(); c.lineWidth = 3.5; c.lineCap = 'round';
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(cx, cy, 9, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = k > 0.7 ? '#ff8a2a' : '#ffd23f'; c.beginPath(); c.arc(cx, cy, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.stroke();
    c.fillStyle = '#fff'; c.font = '900 11px Nunito'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(g.dir > 0 ? '◀' : '▶', cx, cy + 0.5);
    c.restore();
  }
  if (g.bubble && g.bubble !== 'z') {
    const by = y - 128, pop = Math.min(1, (1.6 - g.bubbleT) * 8), wob = 1 + Math.sin((1.6 - g.bubbleT) * 20) * 0.08 * Math.max(0, g.bubbleT - 1);
    c.save(); c.translate(x, by); c.scale(pop * wob, pop * wob);
    c.fillStyle = '#fff'; rr(c, -14, -16, 28, 30, 10); c.fill(); c.beginPath(); c.moveTo(-4, 13); c.lineTo(0, 22); c.lineTo(5, 13); c.fill();
    c.fillStyle = g.bubble === '!' ? '#ff4b3e' : '#e0a21a'; c.font = '400 24px "Luckiest Guy", Impact'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(g.bubble, 0, 1);
    c.restore();
  }
  if (g.meter > 0.02 && g.state !== 'chase') {
    c.fillStyle = 'rgba(0,0,0,.5)'; rr(c, x - 18, y - 110, 36, 5, 2); c.fill();
    c.fillStyle = g.meter > 0.6 ? '#ff8a2a' : '#ffd23f'; rr(c, x - 18, y - 110, 36 * Math.min(1, g.meter), 5, 2); c.fill();
  }
}
// A bouncing arrow over the current goal, or an arrow at the screen edge when it's off-screen.
function drawGoalArrow(c) {
  if (!S || S.demo || mode !== 'play') return;
  const gi = goalIndex(); if (gi < 0) return;
  const g = S.L.goals[gi], P = S.P, vw = SW / view.s, vh = SH / view.s;
  const gy = plat(g.p).y - 118, bob = Math.sin(gameTime * 5) * 6;
  const on = g.x > view.x + 24 && g.x < view.x + vw - 24 && gy > view.y + 70 && gy < view.y + vh - 20;
  const arrow = (x, y, ang, sz) => {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); c.moveTo(sz, 0); c.lineTo(-sz * 0.6, -sz * 0.75); c.lineTo(-sz * 0.25, 0); c.lineTo(-sz * 0.6, sz * 0.75); c.closePath();
    c.lineWidth = 4; c.strokeStyle = 'rgba(20,14,4,.85)'; c.stroke(); c.fillStyle = '#ffd23f'; c.fill();
    c.restore();
  };
  if (on) {
    if (Math.abs(g.x - P.x) < 40 && g.p === P.p) return;   // you're there: the action prompt takes over
    arrow(g.x, gy + bob, Math.PI / 2, 16);
  } else {
    const ex = clamp(g.x, view.x + 30, view.x + vw - 30), ey = clamp(gy, view.y + 120, view.y + vh - 50);
    const ang = Math.atan2(gy - ey, g.x - ex) || (g.x > P.x ? 0 : Math.PI);
    arrow(ex + Math.cos(ang) * bob, ey + Math.sin(ang) * bob, ang, 18);
  }
}
// radio chatter speech bubble (lines may be written live by the AI Warden)
function drawRadio(c, g) {
  if (!g.radio) return;
  const y = plat(g.p).y, a = Math.min(1, g.radio.t * 3, (2.8 - g.radio.t) * 6);
  c.save(); c.globalAlpha = Math.max(0, a);
  c.font = '800 12px Nunito, sans-serif';
  const w = Math.min(220, c.measureText(g.radio.text).width + 22), bx = clamp(g.x - w / 2, view.x + 6, view.x + SW / view.s - w - 6), by = y - (g.bubble && g.bubble !== 'z' ? 182 : 150);
  c.fillStyle = 'rgba(255,248,225,.97)'; rr(c, bx, by, w, 24, 9); c.fill();
  c.beginPath(); c.moveTo(clamp(g.x, bx + 10, bx + w - 10) - 5, by + 24); c.lineTo(clamp(g.x, bx + 10, bx + w - 10), by + 31); c.lineTo(clamp(g.x, bx + 10, bx + w - 10) + 5, by + 24); c.fill();
  c.fillStyle = '#24180c'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('📻 ' + g.radio.text, bx + 8, by + 12.5, w - 14);
  c.restore();
}

// ── cones ──
// The beam follows the guard's (smoothly turning) facing; detection itself uses the exact facing.
function guardCone(g) {
  const y = plat(g.p).y, f = clamp(g.face, -1, 1), sgn = Math.sign(f) || g.dir;
  const inspect = g.state === 'inspect' || g.state === 'winded';   // looking at the floor
  const ox = g.x + f * 38, oy = y - (inspect ? 52 : 62);
  const len = (inspect ? 70 : coneLen()) * (0.25 + 0.75 * Math.abs(f));
  const [a, z] = zoneBounds(g.p, g.x, 0);
  const ex = sgn > 0 ? Math.min(g.x + len, z) : Math.max(g.x - len, a);
  const sweep = g.state === 'search' ? Math.sin(gameTime * 5) * 45 : g.state === 'look' ? Math.sin(gameTime * 3) * 25 : 0;
  return { ox, oy, ex, y, sgn, top: inspect ? y - 30 : y - 120 + sweep };
}
function traceGuardCone(c, g) {
  const k = guardCone(g);
  c.beginPath(); c.moveTo(k.ox, k.oy - 3); c.lineTo(k.ex, k.top); c.lineTo(k.ex, k.y); c.lineTo(k.ox + k.sgn * 24, k.y); c.lineTo(k.ox, k.oy + 3); c.closePath();
}
function traceCamCone(c, cm) {
  const t = camTri(cm), [a, z] = zoneBounds(cm.p, cm.x, 0);
  c.save(); c.beginPath(); c.rect(a, 0, z - a, cm.fy); c.clip();
  c.beginPath(); c.moveTo(t[0][0], t[0][1]); c.lineTo(t[1][0], t[1][1]); c.lineTo(t[2][0], t[2][1]); c.closePath();
}

// ───────── render ─────────
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!S) return;
  const s = view.s * DPR;
  const shx = S.shake > 0 ? (Math.random() - 0.5) * 12 * S.shake : 0, shy = S.shake > 0 ? (Math.random() - 0.5) * 12 * S.shake : 0;
  const T = [s, 0, 0, s, -view.x * s + shx * DPR, -view.y * s + shy * DPR];
  ctx.setTransform(...T);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(staticCanvas, 0, 0, S.L.w, S.L.h);
  const L = S.L, P = S.P;
  drawExit(ctx, L.exit);
  drawCheckpoints(ctx);
  for (const lv of L.levers) drawLever(ctx, lv);
  for (const f of L.fuses) drawFuse(ctx, f);
  drawItems(ctx);
  if (!S.demo) Story.drawWorld(ctx);
  for (const h of L.hides) drawHide(ctx, h, P && P.hidden === h);
  for (const d of S.doors) drawDoor(ctx, d);
  for (const cm of S.cams) drawCamBody(ctx, cm);
  for (const g of S.guards) if (g.d.responder) drawDoorway(ctx, g);
  for (const g of S.guards) drawGuard(ctx, g);
  if (P && !S.demo) drawPrisoner(ctx, P);
  if (S.motes) {
    ctx.fillStyle = 'rgba(255,245,215,.35)';
    for (const m of S.motes) {
      const life = (gameTime * 0.12 + m.ph) % 1, x = m.lp.x + m.dx + Math.sin(gameTime * 0.5 + m.ph) * 12, y = m.lp.y + 20 + life * (m.lp.fy - m.lp.y - 30);
      ctx.globalAlpha = Math.sin(life * Math.PI) * 0.8; ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
  }
  for (const p of S.parts) { ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.color; ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r); }
  ctx.globalAlpha = 1;

  // lighting
  lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, lcv.width, lcv.height);
  const lock = S.ev && S.ev.lockdown > 0;
  const dark = S.alarm > 0 || lock ? 0.5 + 0.12 * Math.sin(gameTime * 9) : 0.56 + S.i * 0.025;
  lctx.fillStyle = S.alarm > 0 || lock ? `rgba(40,4,6,${dark})` : `rgba(6,9,16,${dark})`; lctx.fillRect(0, 0, lcv.width, lcv.height);
  lctx.setTransform(...T); lctx.globalCompositeOperation = 'destination-out';
  for (const lp of S.lamps) {
    let k = 1;
    if (lp.flicker) { const ft = gameTime % 6.5; if (ft < 0.6) k = Math.sin(ft * 70) > 0.2 ? 0.2 : 0.9; }
    const gr = lctx.createRadialGradient(lp.x, lp.y, 4, lp.x, lp.y + 20, lp.r);
    gr.addColorStop(0, lp.moon ? 'rgba(0,0,0,.5)' : `rgba(0,0,0,${0.95 * k})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = gr; lctx.beginPath(); lctx.arc(lp.x, lp.y + 20, lp.r, 0, Math.PI * 2); lctx.fill();
  }
  const ex = L.exit, ey = plat(ex.p).y - 60, eg = lctx.createRadialGradient(ex.x, ey, 5, ex.x, ey, 160);
  eg.addColorStop(0, 'rgba(0,0,0,.9)'); eg.addColorStop(1, 'rgba(0,0,0,0)'); lctx.fillStyle = eg; lctx.beginPath(); lctx.arc(ex.x, ey, 160, 0, Math.PI * 2); lctx.fill();
  if (P && !S.demo) { const pg = lctx.createRadialGradient(P.x, P.y - 45, 5, P.x, P.y - 45, 110); pg.addColorStop(0, 'rgba(0,0,0,.6)'); pg.addColorStop(1, 'rgba(0,0,0,0)'); lctx.fillStyle = pg; lctx.beginPath(); lctx.arc(P.x, P.y - 45, 110, 0, Math.PI * 2); lctx.fill(); }
  lctx.fillStyle = 'rgba(0,0,0,.85)';
  for (const g of S.guards) if (g.state !== 'sleep') { traceGuardCone(lctx, g); lctx.fill(); }
  for (const cm of S.cams) if (!camOff(cm)) { traceCamCone(lctx, cm); lctx.fill(); lctx.restore(); }
  lctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(lcv, 0, 0);
  ctx.setTransform(...T);

  // coloured beams
  for (const g of S.guards) {
    if (g.state === 'sleep') continue;
    const col = g.state === 'chase' ? '255,70,50' : g.state === 'investigate' || g.meter > 0.05 ? '255,170,60' : '255,236,150';
    const k = guardCone(g), gr = ctx.createLinearGradient(k.ox, 0, k.ex, 0);
    gr.addColorStop(0, `rgba(${col},.42)`); gr.addColorStop(1, `rgba(${col},.06)`);
    ctx.fillStyle = gr; traceGuardCone(ctx, g); ctx.fill();
  }
  for (const cm of S.cams) {
    if (camOff(cm)) continue;
    const hot = cm.expose > 0.02;
    const gr = ctx.createLinearGradient(cm.x, cm.my, cm.x, cm.fy);
    gr.addColorStop(0, hot ? 'rgba(255,60,50,.5)' : 'rgba(130,210,255,.42)'); gr.addColorStop(1, hot ? 'rgba(255,60,50,.15)' : 'rgba(130,210,255,.1)');
    ctx.fillStyle = gr; traceCamCone(ctx, cm); ctx.fill(); ctx.restore();
    const t = camTri(cm); ctx.fillStyle = hot ? 'rgba(255,80,60,.35)' : 'rgba(160,220,255,.25)';
    ctx.beginPath(); ctx.ellipse((t[1][0] + t[2][0]) / 2, cm.fy - 1, Math.abs(t[2][0] - t[1][0]) / 2, 5, 0, 0, Math.PI * 2); ctx.fill();
  }
  for (const g of S.guards) drawRadio(ctx, g);
  drawGoalArrow(ctx);
  if (!S.demo) { Story.drawFileHint(ctx); drawStone(ctx); }
  // target marker
  if (!S.demo && mode === 'play' && S.target && !P.hidden) {
    const tg = S.target, ty = P.y - 120 + Math.sin(gameTime * 6) * 3;
    const fy = plat(P.p).y, pul = 0.5 + 0.5 * Math.sin(gameTime * 6);
    const tall = tg.door || tg.ladder ? 130 : tg.label === 'COLLECT' ? 80 : 104;
    ctx.save(); ctx.strokeStyle = `rgba(255,214,90,${0.35 + 0.35 * pul})`; ctx.lineWidth = 3; ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 14; rr(ctx, tg.x - 30, fy - tall, 60, tall - 4, 10); ctx.stroke(); ctx.restore();
    ctx.save(); ctx.translate(tg.x, fy - 2); ctx.scale(1, 0.28); ctx.strokeStyle = `rgba(255,214,90,${0.5 + 0.4 * pul})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 34 + pul * 6, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    ctx.fillStyle = 'rgba(255,248,225,.95)'; ctx.beginPath(); ctx.moveTo(tg.x - 7, ty - 8); ctx.lineTo(tg.x + 7, ty - 8); ctx.lineTo(tg.x, ty); ctx.fill();
  }
}

// ───────── HUD ─────────
let hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
const keySvg = (col) => `<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="7" cy="12" r="5" fill="${col}"/><rect x="10" y="10" width="12" height="4" fill="${col}"/><rect x="18" y="14" width="2.5" height="4" fill="${col}"/><rect x="14" y="14" width="2.5" height="3" fill="${col}"/><circle cx="7" cy="12" r="1.8" fill="#161c25"/></svg>`;
function updateHUD() {
  if (!S || S.demo) return;
  setText('hudTime', fmtTime(S.time));
  const w = S.world;
  const sig = w.keys.join() + '|' + w.card + '|' + w.codes.join() + '|' + S.stones;
  if (hudCache.inv !== sig) {
    hudCache.inv = sig;
    let h = w.keys.map((k) => `<div class="k" title="${k} key">${keySvg(KEY_COLORS[k])}</div>`).join('');
    if (w.card) h += `<div class="k" title="Keycard"><svg viewBox="0 0 24 24" width="18" height="18"><rect x="2" y="6" width="20" height="13" rx="2" fill="#9be7ff"/><rect x="2" y="9" width="20" height="3" fill="#1d2a36"/></svg></div>`;
    h += w.codes.map((cd) => `<div class="k" style="width:auto;padding:0 8px;font-weight:900;font-size:13px;color:#ffd23f">#${cd}</div>`).join('');
    if (S.stones) h += `<div class="k" style="width:auto;padding:0 8px;font-weight:900;font-size:13px" title="Pebbles: press Q">🪨 ${S.stones}</div>`;
    $('hudKeys').innerHTML = h; $('hudKeys').classList.toggle('hidden', !h);
  }
  const inv = Story.hud();
  if (hudCache.run !== inv) { hudCache.run = inv; $('hudRun').innerHTML = inv; }
  // detection
  let st = 'safe', label = 'UNSEEN', fill = 0;
  const chase = S.guards.some((g) => g.state === 'chase');
  const m = Math.max(0, ...S.guards.map((g) => g.meter), ...S.cams.map((c) => c.expose / CAM_EXPOSE));
  if (S.alarm > 0) { st = 'alarm'; label = 'ALARM!'; fill = S.alarm / 7; }
  else if (chase) { st = 'alarm'; label = 'SPOTTED!'; fill = 1; }
  else if (m > 0.04) { st = 'warn'; label = 'SUSPICIOUS'; fill = Math.min(1, m); }
  else if (S.P.hidden) { st = 'hidden-st'; label = 'HIDDEN'; fill = 0; }
  if (hudCache.det !== st + label) { hudCache.det = st + label; $('hudDetect').className = 'detect ' + st; $('detectLabel').textContent = label; $('vignette').classList.toggle('alert', st === 'alarm'); $('vignette').classList.toggle('warn', st === 'warn'); }
  $('detectFill').style.width = Math.round(fill * 100) + '%';
  // prompt
  const tg = S.target;
  const txt = tg ? tg.label : '';
  if (hudCache.prompt !== txt) {
    hudCache.prompt = txt;
    const hint = $('hint');
    const locked = /^(LOCKED|NO POWER)$/.test(txt);
    if (txt && !(isTouch || prog.touchAlways)) { hint.innerHTML = locked ? `🔒 ${txt}` : `PRESS <kbd>E</kbd> TO ${txt}`; hint.classList.remove('hidden'); } else hint.classList.add('hidden');
    $('mActLabel').textContent = txt ? (locked ? '🔒' : txt.replace('USE ', '').split(' ')[0]) : 'USE';
    $('mThrow').classList.toggle('hidden', !S.stones);
    $('mAct').classList.toggle('idle', !txt);
  }
  // current goal
  const gi = goalIndex(), gs = S.L.goals || [];
  const gkey = gi >= 0 ? gi + '|' + gs[gi].text : '';
  if (hudCache.goal !== gkey) {
    const advanced = hudCache.goal !== undefined && gi > (hudCache.goalI ?? -1);
    hudCache.goal = gkey; hudCache.goalI = gi;
    const el = $('goal');
    el.innerHTML = gi >= 0 ? `<b>GOAL ${gi + 1}/${gs.length}</b><span>${esc(gs[gi].text)}</span>` : '';
    el.classList.toggle('hidden', gi < 0);
    if (advanced) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); Audio.checkpoint(); }
  }
  // Warden's current orders
  const wtxt = false && S.plan ? (S.tac.inspect_hide_kind !== 'none' ? `🧠 Guards are searching ${hideName(S.tac.inspect_hide_kind)}` : `🧠 ${S.plan.player_profile}`) : '';
  if (hudCache.warden !== wtxt) { hudCache.warden = wtxt; const el = $('hudWarden'); el.textContent = wtxt; el.classList.toggle('hidden', !wtxt); }
  // tips
  let tip = null;
  if (false) {   // one-line objective only: no extra tip bubbles during play
    for (const tp of S.L.tips) if (tp.p === S.P.p && S.P.x >= tp.x1 && S.P.x <= tp.x2 && cond(tp.when) && !(tp.until && cond(tp.until))) { tip = tp.text; break; }
  }
  if (hudCache.tip !== tip) { hudCache.tip = tip; const el = $('tip'); if (tip) { el.textContent = (isTouch || prog.touchAlways) ? tip.replace('← → or A D', prog.joystick === false ? '◀ ▶' : 'the joystick').replace(/SPACE/g, 'the action button') : tip; el.classList.remove('hidden'); } else el.classList.add('hidden'); }
}

// ───────── modals (note, keypad, fuse box) ─────────
let modalKey = null;
function openModal(html, onKey) {
  mode = 'modal'; input.L = input.R = false; modalKey = onKey || null;
  $('modalBody').innerHTML = html; show('modal');
}
function closeModal() { hide('modal'); modalKey = null; if (mode === 'modal') mode = 'play'; }
function readNote(it, k) {
  Audio.item();
  openModal(`<h3>A NOTE</h3><div class="note-paper"></div><button class="btn big" id="mClose">GOT IT</button>`);
  $('modalBody').querySelector('.note-paper').textContent = it.text;
  $('mClose').onclick = () => {
    closeModal();
    if (!S.world.taken.includes(k)) S.world.taken.push(k);
    if (it.code && !S.world.codes.includes(it.code)) { S.world.codes.push(it.code); toast(`Code noted: ${it.code}`, 'key'); Audio.key(); }
  };
}
function openKeypad(d) {
  let entry = '';
  const known = S.world.codes.length ? `You noted: <b style="color:#ffd23f">${S.world.codes.join(', ')}</b>` : 'You don\'t know the code yet.';
  openModal(`<h3>KEYPAD</h3><p>${known}</p><div class="keypad-screen" id="kpScreen">····</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n="${n}">${n}</button>`).join('')}<button class="clr" data-n="C">C</button><button data-n="0">0</button><button class="ok" data-n="OK">OK</button></div>
    <button class="btn" id="mClose">WALK AWAY</button>`, (e) => {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('C');
    else if (e.key === 'Enter') press('OK');
  });
  const scr = $('kpScreen');
  const draw = () => { scr.textContent = (entry + '····').slice(0, 4); scr.className = 'keypad-screen'; };
  function press(n) {
    Audio.click();
    if (n === 'C') entry = '';
    else if (n === 'OK') {
      if (entry === d.code) { scr.textContent = 'OPEN'; scr.className = 'keypad-screen ok'; Audio.key(); setTimeout(() => { closeModal(); openDoor(d); toast('Door unlocked', 'good'); }, 450); return; }
      scr.textContent = 'NOPE'; scr.className = 'keypad-screen err'; Audio.locked(); entry = ''; setTimeout(draw, 600); return;
    } else if (entry.length < 4) entry += n;
    draw();
  }
  $('modalBody').querySelectorAll('.keypad button').forEach((b) => (b.onclick = () => press(b.dataset.n)));
  $('mClose').onclick = closeModal;
}
// fuse box: rotate wire tiles to connect the power source to the output
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const N = 1, E = 2, So = 4, W = 8;
const rotBits = (b) => ((b << 1) | (b >> 3)) & 15;
function makeCircuit(f) {
  const R = rng(f.seed), rows = f.rows, cols = f.cols;
  const r0 = Math.floor(R() * rows), r1 = Math.floor(R() * rows);
  // random path from (r0,0) to (r1,cols-1) moving E/N/S without revisiting
  let path = null;
  for (let tries = 0; tries < 200 && !path; tries++) {
    const seen = new Set([`${r0},0`]); const p = [[r0, 0]]; let r = r0, c = 0, ok = true;
    while (!(c === cols - 1 && r === r1)) {
      const opts = [];
      if (c < cols - 1) opts.push([r, c + 1], [r, c + 1]);
      if (r > 0 && !seen.has(`${r - 1},${c}`)) opts.push([r - 1, c]);
      if (r < rows - 1 && !seen.has(`${r + 1},${c}`)) opts.push([r + 1, c]);
      const good = opts.filter(([rr2, cc]) => !seen.has(`${rr2},${cc}`) && !(cc === cols - 1 && c === cols - 1 && false));
      if (!good.length) { ok = false; break; }
      const [nr, nc] = good[Math.floor(R() * good.length)];
      r = nr; c = nc; seen.add(`${r},${c}`); p.push([r, c]);
      if (p.length > rows * cols) { ok = false; break; }
    }
    if (ok) path = p;
  }
  const grid = [...Array(rows)].map(() => Array(cols).fill(0));
  const dirBit = (a, b) => (b[0] < a[0] ? N : b[0] > a[0] ? So : b[1] > a[1] ? E : W);
  path.forEach((cell, k) => {
    let bits = 0;
    bits |= k === 0 ? W : dirBit(cell, path[k - 1]);
    bits |= k === path.length - 1 ? E : dirBit(cell, path[k + 1]);
    grid[cell[0]][cell[1]] = bits;
  });
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!grid[r][c]) grid[r][c] = R() < 0.5 ? (W | E) : (N | E);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const n = 1 + Math.floor(R() * 3); for (let k = 0; k < n; k++) grid[r][c] = rotBits(grid[r][c]); }
  return { rows, cols, r0, r1, grid };
}
function powered(cx) {
  const on = new Set(), { rows, cols, r0, grid } = cx;
  if (!(grid[r0][0] & W)) return on;
  const q = [[r0, 0]]; on.add(`${r0},0`);
  const step = [[N, -1, 0, So], [E, 0, 1, W], [So, 1, 0, N], [W, 0, -1, E]];
  while (q.length) {
    const [r, c] = q.shift();
    for (const [b, dr, dc, back] of step) {
      const nr = r + dr, nc = c + dc;
      if (!(grid[r][c] & b) || nr < 0 || nc < 0 || nr >= rows || nc >= cols || on.has(`${nr},${nc}`)) continue;
      if (grid[nr][nc] & back) { on.add(`${nr},${nc}`); q.push([nr, nc]); }
    }
  }
  return on;
}
const circuitSolved = (cx) => powered(cx).has(`${cx.r1},${cx.cols - 1}`) && (cx.grid[cx.r1][cx.cols - 1] & E);
function tileSvg(bits, lit) {
  const col = lit ? '#ffd23f' : '#4a5563', seg = [];
  if (bits & N) seg.push('M32 32 L32 0'); if (bits & E) seg.push('M32 32 L64 32'); if (bits & So) seg.push('M32 32 L32 64'); if (bits & W) seg.push('M32 32 L0 32');
  return `<svg viewBox="0 0 64 64"><path d="${seg.join(' ')}" stroke="${col}" stroke-width="10" stroke-linecap="round" fill="none"${lit ? ' style="filter:drop-shadow(0 0 4px #ffd23f)"' : ''}/><circle cx="32" cy="32" r="7" fill="${col}"/></svg>`;
}
function openFuse(f) {
  const cx = makeCircuit(f);
  if (circuitSolved(cx)) cx.grid[cx.r0][0] = rotBits(cx.grid[cx.r0][0]);
  openModal(`<h3>FUSE BOX</h3><p>Tap the tiles to rotate the wires. Link ⚡ to the output.</p><div class="circuit" id="circ"></div><button class="btn" id="mClose">WALK AWAY</button>`);
  const box = $('circ');
  box.style.gridTemplateColumns = `repeat(${cx.cols}, 64px)`;
  let done = false;
  function draw() {
    const on = powered(cx), solved = circuitSolved(cx);
    let h = '';
    for (let r = 0; r < cx.rows; r++) for (let c = 0; c < cx.cols; c++) h += `<button class="cell" data-r="${r}" data-c="${c}">${tileSvg(cx.grid[r][c], on.has(`${r},${c}`))}</button>`;
    h += `<span class="src" style="top:${cx.r0 * 70 + 21}px"></span><span class="dst${solved ? ' on' : ''}" style="top:${cx.r1 * 70 + 21}px"></span>`;
    box.innerHTML = h;
    box.querySelectorAll('.cell').forEach((b) => (b.onclick = () => {
      if (done) return;
      const r = +b.dataset.r, c = +b.dataset.c; cx.grid[r][c] = rotBits(cx.grid[r][c]); Audio.click(); draw();
      if (circuitSolved(cx)) { done = true; Audio.win(); setTimeout(() => { closeModal(); solveFuse(f); }, 700); }
    }));
  }
  draw();
  $('mClose').onclick = closeModal;
}

// ───────── screens ─────────
const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const SCREENS = ['menu', 'levels', 'how', 'settings', 'warden', 'pause', 'intro', 'caught', 'win', 'modal', 'talk', 'ending', 'cine', 'login', 'feedback'];
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function only(id) { SCREENS.forEach((s) => (s === id ? show(s) : hide(s))); }
let screenBack = 'menu';
function setPlayUI(on) {
  $('hud').classList.toggle('hidden', !on);
  const touch = isTouch || prog.touchAlways;
  $('mobile').classList.toggle('hidden', !(on && touch));
  $('joy').classList.toggle('hidden', prog.joystick === false); $('pad').classList.toggle('hidden', prog.joystick !== false);
  if (!on) { hide('hint'); hide('tip'); }
}
function goMenu() {
  Audio.alarm(false); mode = 'menu'; setPlayUI(false); only('menu');
  startLevel(1, true);
}
function playLevel(i) {
  Audio.init();
  $('fade').dataset.label = `LEVEL ${i + 1}`;
  fade(() => { only(null); setPlayUI(true); startLevel(i); });
}
function showIntro() {
  if (S.i === 0) { mode = 'play'; return; }   // one click and you're playing
  mode = 'intro'; const L = S.L;
  $('introNum').textContent = `LEVEL ${S.i + 1}`; $('introName').textContent = L.name; $('introSub').textContent = L.sub;
  $('introOrders').innerHTML = '';
  show('intro');
  clearTimeout(showIntro.t); showIntro.t = setTimeout(endIntro, 1800);
}
function endIntro() { if (mode !== 'intro') return; hide('intro'); mode = 'play'; }
function pauseGame() {
  if (mode !== 'play') return; mode = 'pause'; input.L = input.R = false;
  const gi = goalIndex(), goal = gi >= 0 ? S.L.goals[gi].text : 'Reach the exit';
  const live = S.live ? S.live.adapts.map((a) => a.replace(/_/g, ' ')) : [];
  $('pauseInfo').innerHTML = `<div><span>LEVEL ${S.i + 1}</span><b>${esc(S.L.name)}</b></div><div><span>OBJECTIVE</span><b>${esc(goal)}</b></div>
    <div><span>WARDEN'S PROFILE OF YOU</span><b>${esc(S.plan ? S.plan.player_profile : 'Still studying you')}</b></div>
    <div><span>SECURITY</span><b>${tacticTags(S.tac).map(esc).join(' · ')}</b></div>
    ${live.length ? `<div><span>LIVE CHANGES THIS LEVEL</span><b>${esc(live.join(', '))}</b></div>` : ''}
    <div><span>RUN</span><b>${Story.hud().replace(/<[^>]+>/g, ' ')}</b></div>`;
  $('btnPauseSound').textContent = (prog.sfx || prog.music) ? '🔊 SOUND: ON' : '🔇 SOUND: OFF';
  show('pause'); Audio.alarm(false);
}
function resumeGame() { if (mode !== 'pause') return; hide('pause'); mode = 'play'; if (S.alarm > 0) Audio.alarm(true); }
function restartLevel() { if (!S || S.demo) return; hide('pause'); hide('win'); hide('caught'); hide('modal'); fade(() => startLevel(S.i)); }
function renderLevelGrid() {
  $('levelGrid').innerHTML = LEVELS.map((L, i) => {
    const locked = i + 1 > prog.unlocked, st = prog.stars[i] || 0;
    return `<button class="level-card" data-i="${i}" ${locked ? 'disabled' : ''}>${locked ? '<span class="lock">🔒</span>' : ''}<div class="n">${i + 1}</div><div class="t">${L.name}</div><div class="s">${[0, 1, 2].map((k) => `<i class="${k < st ? 'on' : ''}">★</i>`).join('')}</div></button>`;
  }).join('');
  $('levelGrid').querySelectorAll('.level-card').forEach((b) => (b.onclick = () => { Audio.click(); playLevel(+b.dataset.i); }));
}
function syncSoundButtons() {
  const on = prog.sfx || prog.music;
  ['btnSound', 'btnSoundMenu'].forEach((id) => $(id).classList.toggle('off', !on));
  $('setSfx').checked = prog.sfx; $('setMusic').checked = prog.music; $('setVoice').checked = !!prog.voice; $('setJoystick').checked = prog.joystick !== false; $('setTouchAlways').checked = !!prog.touchAlways; $('setTalkVoice').checked = $('talkVoice').checked = !!prog.talkVoice;
}
function toggleSound() {
  Audio.init();
  const on = !(prog.sfx || prog.music);
  prog.sfx = prog.music = on; Audio.setSfx(on); Audio.setMusic(on); saveProg(); syncSoundButtons();
}

// buttons
$('btnPlay').onclick = () => { Audio.init(); Audio.click(); const i = Math.min(prog.unlocked, LEVELS.length) - 1; playLevel(prog.stars[i] && i < LEVELS.length - 1 ? i + 1 : i); };
$('btnMore').onclick = () => { Audio.click(); $('menuMore').classList.toggle('hidden'); $('btnMore').textContent = $('menuMore').classList.contains('hidden') ? 'MORE ▾' : 'LESS ▴'; };
$('btnPauseSound').onclick = () => { toggleSound(); $('btnPauseSound').textContent = (prog.sfx || prog.music) ? '🔊 SOUND: ON' : '🔇 SOUND: OFF'; };
$('btnCine').onclick = () => { Audio.init(); Audio.click(); playCinematic(() => goMenu()); };
$('cine').onclick = endCinematic;
$('talkSend').onclick = () => sendTalk($('talkInput').value);
$('talkClose').onclick = closeTalk;
$('btnEndNew').onclick = () => { Audio.click(); const victory = $('btnEndRetry').classList.contains('hidden') === false; hide('ending'); if (!victory) prog.run = newRun(); saveProg(); goMenu(); };
$('btnEndRetry').onclick = () => { Audio.click(); hide('ending'); playLevel(LEVELS.length - 1); };
$('btnNewRun').onclick = () => { if (confirm('Start a new escape run? Your items, friendships and files from this run are cleared (stars stay).')) { prog.run = newRun(); saveProg(); toast('New run started', ''); } };
$('setVoice').onchange = (e) => { prog.voice = e.target.checked; saveProg(); };
$('setTalkVoice').onchange = $('talkVoice').onchange = (e) => { prog.talkVoice = e.target.checked; $('setTalkVoice').checked = $('talkVoice').checked = prog.talkVoice; saveProg(); };
$('talkMic').onclick = toggleMic;
$('btnLevels').onclick = () => { Audio.init(); Audio.click(); screenBack = mode === 'pause' ? 'pause' : 'menu'; renderLevelGrid(); only('levels'); };
$('btnWarden').onclick = () => { Audio.init(); Audio.click(); screenBack = 'menu'; renderWardenFile(); only('warden'); };
$('btnForget').onclick = () => { prog.tele = newTelemetry(); prog.wardenLog = []; AI.lastPlan = null; saveProg(); AI.invalidate(); AI.plans = {}; renderWardenFile(); toast('Your file has been shredded', ''); };
$('aiBadge').onclick = () => $('btnWarden').onclick();
$('btnHow').onclick = () => { Audio.init(); Audio.click(); screenBack = 'menu'; only('how'); };
$('btnSettings').onclick = () => { Audio.init(); Audio.click(); screenBack = 'menu'; syncSoundButtons(); only('settings'); };
document.querySelectorAll('[data-back]').forEach((b) => (b.onclick = () => { Audio.click(); if (screenBack === 'play') { only(null); mode = 'play'; } else only(screenBack); }));
$('btnSoundMenu').onclick = toggleSound; $('btnSound').onclick = toggleSound;
$('setSfx').onchange = (e) => { prog.sfx = e.target.checked; Audio.setSfx(prog.sfx); saveProg(); syncSoundButtons(); };
$('setMusic').onchange = (e) => { prog.music = e.target.checked; Audio.setMusic(prog.music); saveProg(); syncSoundButtons(); };

$('btnReset').onclick = () => { if (confirm('Reset all level progress and stars?')) { prog.unlocked = 1; prog.stars = []; prog.times = []; prog.run = newRun(); saveProg(); toast('Progress reset', ''); } };
$('btnPause').onclick = () => (mode === 'pause' ? resumeGame() : pauseGame());
$('btnRestart').onclick = restartLevel;
$('btnResume').onclick = resumeGame;
$('btnPauseRestart').onclick = restartLevel;
$('btnPauseLevels').onclick = () => { hide('pause'); setPlayUI(false); screenBack = 'menu'; mode = 'menu'; Audio.alarm(false); renderLevelGrid(); only('levels'); startLevel(1, true); };
$('btnPauseMenu').onclick = () => { hide('pause'); goMenu(); };
$('btnNext').onclick = () => { Audio.click(); hide('win'); if (S.i >= LEVELS.length - 1) showEnding(S.endings[0], S.endings, S.route || 'gate'); else playLevel(S.i + 1); };
$('btnReplay').onclick = () => { Audio.click(); hide('win'); playLevel(S.i); };
$('btnWinMenu').onclick = () => { Audio.click(); hide('win'); goMenu(); };
$('intro').onclick = endIntro;

// tip bubble element
(() => { const t = document.createElement('div'); t.id = 'tip'; t.className = 'hidden'; document.body.appendChild(t); })();

// ───────── AI Warden UI ─────────
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const hideName = (k) => ({ locker: 'LOCKERS', crate: 'CRATES', plant: 'PLANTS', shadow: 'SHADOWS', barrel: 'BARRELS' }[k] || k.toUpperCase());
function tacticTags(t) {
  const tags = [];
  if (t.inspect_hide_kind !== 'none') tags.push('🔦 Searching ' + hideName(t.inspect_hide_kind).toLowerCase());
  if (t.guard_speed > 1.04) tags.push('🏃 Faster patrols'); else if (t.guard_speed < 0.96) tags.push('🐢 Slower patrols');
  if (t.reaction > 1.05) tags.push('⚡ Sharper reflexes'); else if (t.reaction < 0.95) tags.push('😴 Slow reflexes');
  if (t.vision > 1.02) tags.push('🔭 Longer flashlights');
  if (t.camera_speed > 1.05) tags.push('📹 Faster cameras');
  if (t.lookback) tags.push('👀 Glancing back');
  if (t.unpredictable) tags.push('🎲 Irregular pauses');
  if (t.patrol_shift === 'extend') tags.push('↔️ Longer patrols'); else if (t.patrol_shift === 'reverse') tags.push('🔄 Reversed patrols');
  if (t.extra_security === 'faster_response') tags.push('🚓 Faster response teams'); else if (t.extra_security === 'erratic_cameras') tags.push('📹 Erratic cameras'); else if (t.extra_security === 'sharper_night_shift') tags.push('☕ Sharper night shift');
  if (!tags.length) tags.push('Standard tactics');
  return tags;
}
const srcLabel = (p) => (p.source === 'claude' ? `LIVE · ${esc(AI.model || 'Claude')}` : 'BUILT-IN WARDEN · Claude offline');
function renderOrders() {
  return;   // the Warden's orders now live on the Meet Your Warden screen, not in the way of play
  const el = $('introOrders'); if (!el || !S || S.demo) return;
  if (S.i < 2) { el.innerHTML = S.plan && S.plan.warden_briefing ? `<div class="o-brief">🧠 "${esc(S.plan.warden_briefing)}"</div>` : ''; return; }   // keep the early levels simple
  if (!S.plan) { el.innerHTML = `<div class="o-head">📡 THE WARDEN'S ORDERS</div><div class="o-wait"><span class="spin"></span> The Warden is reading your file…</div>`; return; }
  const p = S.plan;
  el.innerHTML = `<div class="o-head"><span>📡 THE WARDEN'S ORDERS</span><span class="o-src">${srcLabel(p)}</span></div>
    <div class="o-brief">"${esc(p.warden_briefing)}"</div>
    ${p.habits && p.habits[0] ? `<div class="o-habit"><b>HABIT DETECTED:</b> ${esc(p.habits[0].habit)} → <b>RESPONSE:</b> ${esc(p.habits[0].response)}</div>` : ''}
    <div class="o-tags"><span>👤 ${esc(p.player_profile)}${p.nickname ? ' · “' + esc(p.nickname) + '”' : ''}</span>${tacticTags(S.tac).slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join('')}</div>`;
}
function loadDebrief(i, stats) {
  const el = $('winAI');
  el.innerHTML = `<div class="a-head"><span class="spin"></span><div><div class="a-src">AI WARDEN REPORT</div><div class="a-title">Reviewing the security tapes…</div></div></div>`;
  const tactics = S.plan ? S.plan.tactics : null;
  AI.debrief(i, stats, tactics).then((r) => {
    if (mode !== 'win' || !S || S.i !== i) return;
    el.innerHTML = `<div class="a-head"><div class="grade">${esc(r.grade)}</div><div><div class="a-src">AI WARDEN REPORT · ${r.source === 'claude' ? 'LIVE' : 'BUILT-IN'}</div><div class="a-title">${esc(r.title)}</div></div></div>
      <div class="a-report">${esc(r.report)}</div><div class="a-tip">💡 ${esc(r.tip)}</div>`;
  });
}
const PROFILE_DESC = {
  'The New Arrival': 'Not enough data yet. The Warden is watching your first moves.',
  'The Silent Strategist': 'Patient and careful. Waits for the right moment.',
  'The Speed Demon': 'Always moving. Fast, but takes risks near flashlights.',
  'The Shadow Walker': 'Lives in hiding spots and shadows, rarely seen.',
  'The Master Deceiver': 'Talks, bribes and bluffs past problems.',
  'The Reckless Prisoner': 'Gets spotted often and runs for it.',
};
const EXEC = {
  inspect_hide_kind: (v) => `Guards search ${v}s on patrol (marked 🔦).`, lookback: () => 'Guards glance back mid-patrol.', unpredictable: () => 'Patrol pauses are irregular.',
  guard_speed: () => 'Guards walk faster.', reaction: () => 'Guards notice movement sooner.', vision: () => 'Flashlights reach further.', camera_speed: () => 'Cameras sweep faster.',
  patrol_shift: (v) => (v === 'reverse' ? 'Patrols start the other way.' : 'Patrol routes are longer.'), extra_security: (v) => `Extra security: ${String(v).replace(/_/g, ' ')}.`,
};
function odeRows(log) {
  const rows = [];
  for (const e of log.slice(-8).reverse()) {
    const tag = `<i class="${e.source === 'claude' ? 'on' : ''}">${e.source === 'claude' ? 'LIVE AI' : 'BUILT-IN'}</i> L${e.level}${e.live ? ' · during play' : ' · before level'}`;
    if (e.live) rows.push(`<div class="ode"><div class="o"><span>OBSERVATION</span>${esc(e.observation)}</div><div class="d"><span>DECISION</span>${esc(e.decision)}</div><div class="x"><span>EXECUTION</span>${esc(e.execution)}</div><em>${tag}</em></div>`);
    else for (const h of (e.habits || []).slice(0, 2)) rows.push(`<div class="ode"><div class="o"><span>OBSERVATION</span>${esc(h.habit)}</div><div class="d"><span>DECISION</span>${esc(h.response)}</div><div class="x"><span>EXECUTION</span>${esc(tacticTags(e.tactics).join(', '))}</div><em>${tag}</em></div>`);
    if (rows.length >= 6) break;
  }
  return rows;
}
function predictions() {
  const t = prog.tele, m = prog.memory || {}, out = [];
  const fav = Object.entries(t.hides).sort((a, b) => b[1] - a[1])[0];
  if (fav && fav[1] >= 3) out.push(`You will reach for a ${fav[0]} the moment a guard appears.`);
  const tot = t.idle + t.moving; if (tot > 30) out.push(t.idle / tot > 0.5 ? 'You will wait for patrols to pass before moving.' : 'You will keep moving and take risks near flashlights.');
  if (t.follows >= 3) out.push('You will walk right behind a guard\'s back.');
  if (m.lastRoute) out.push(`You will try the ${ROUTE_NAMES[m.lastRoute]} again.`);
  if (m.leakedRoute) out.push(`You plan to use the ${ROUTE_NAMES[m.leakedRoute]}. (Someone told me.)`);
  const fail = Object.entries(m.failed || {}).sort((a, b) => b[1] - a[1])[0]; if (fail) out.push(`You will get caught ${fail[0]} again: it has happened ${fail[1]} times.`);
  return out.length ? out : ['Not enough data. Every move you make teaches me more.'];
}
function renderDash() {
  const log = prog.wardenLog || [], p = AI.lastPlan || (log.length ? { ...log[log.length - 1], player_profile: log[log.length - 1].profile } : null);
  const now = log[log.length - 1], before = log.length > 1 ? log[log.length - 2] : null;
  const live = AI.online;
  const t = now ? now.tactics : NEUTRAL_TACTICS, sec = securityLevel(t);
  const row = (label, a, b) => `<tr><td>${label}</td><td>${a}</td><td class="${a === b ? '' : 'chg'}">${b}</td></tr>`;
  const fmt = (v) => (typeof v === 'number' ? '×' + v.toFixed(2) : v === true ? 'yes' : v === false ? 'no' : String(v).replace('_', ' '));
  const keys = [['Patrol speed', 'guard_speed'], ['Reflexes', 'reaction'], ['Flashlight range', 'vision'], ['Camera speed', 'camera_speed'], ['Searching', 'inspect_hide_kind'], ['Glance back', 'lookback'], ['Irregular pauses', 'unpredictable'], ['Patrol routes', 'patrol_shift'], ['Extra security', 'extra_security']];
  const run = Story.run;
  const rel = Object.keys(CHARS).map((k) => { const n = run.npc[k]; return `<div class="rel"><b>${CHARS[k].name}</b><span>${n ? `trust ${n.trust > 0 ? '+' : ''}${n.trust} · suspicion ${n.suspicion}${run.promises[k] ? ' · promised' : ''}${n.betrayed ? ' · betrayed' : ''}` : 'not met yet'}</span></div>`; }).join('');
  $('wardenDash').innerHTML = `
    <div class="d-top">
      <div class="d-card d-status ${live ? 'on' : 'off'}"><span>AI STATUS</span><b>${live ? 'LIVE AI' : 'BUILT-IN'}</b><i>${live ? esc(AI.model) : 'Claude offline: rule-based Warden'}</i></div>
      <div class="d-card d-profile"><span>YOUR PROFILE</span><b>${p ? esc(p.player_profile) : 'The New Arrival'}</b><i>${p && p.nickname ? '“' + esc(p.nickname) + '” · ' : ''}${esc(PROFILE_DESC[p ? p.player_profile : 'The New Arrival'] || '')}</i></div>
      <div class="d-card d-sec"><span>SECURITY LEVEL</span><b>${'▮'.repeat(sec)}<em>${'▮'.repeat(5 - sec)}</em></b><i>${sec}/5 · ${now ? 'set for Level ' + now.level : 'no orders yet'}</i></div>
    </div>
    ${now && now.briefing ? `<div class="d-brief">📢 “${esc(now.briefing)}”</div>` : ''}
    <h4>OBSERVATION → DECISION → EXECUTION</h4>
    <div class="d-ode">${odeRows(log).join('') || '<div class="d-empty">Nothing observed yet. Play a level: the Warden adapts before and DURING every level.</div>'}</div>
    <h4>PREDICTIONS: WHAT IT EXPECTS YOU TO DO NEXT</h4>
    <ul class="d-pred">${predictions().map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>WHAT IT LEARNED · WHAT IT DID · WHY</h4>
    <div class="d-habits">${now && now.habits.length ? now.habits.map((h) => `<div class="d-habit"><div><span>PLAYER HABIT DETECTED</span>${esc(h.habit)}</div><div><span>WARDEN RESPONSE</span>${esc(h.response)}</div><div><span>AI REASONING</span>${esc(h.why)}</div></div>`).join('') : '<div class="d-empty">No habits detected yet. Play a level and the Warden will start building your profile.</div>'}</div>
    <h4>SECURITY STRATEGY: BEFORE vs NOW</h4>
    <table class="d-table"><tr><th></th><th>${before ? 'Level ' + before.level : 'Standard'}</th><th>${now ? 'Level ' + now.level + ' (now)' : 'Now'}</th></tr>
      ${keys.map(([l, k]) => row(l, fmt((before ? before.tactics : NEUTRAL_TACTICS)[k] ?? NEUTRAL_TACTICS[k]), fmt(t[k] ?? NEUTRAL_TACTICS[k]))).join('')}</table>
    <h4>RECENT WARDEN DECISIONS</h4>
    <div class="d-log">${log.length ? log.slice(-6).reverse().map((e) => `<div><b>Level ${e.level}</b> <i class="${e.source === 'claude' ? 'on' : ''}">${e.source === 'claude' ? 'LIVE' : 'BUILT-IN'}</i> Profiled you as <b>${esc(e.profile)}</b>. ${tacticTags(e.tactics).map(esc).join(', ')}.${e.events.length ? ' Staged: ' + e.events.map((x) => x.replace(/_/g, ' ')).join(', ') + '.' : ''}</div>`).join('') : '<div class="d-empty">No decisions yet.</div>'}</div>
    <h4>HOW TO OUTSMART IT</h4>
    <ul class="d-tips">${(now && now.tips && now.tips.length ? now.tips : ['Vary your habits: the Warden only counters what it sees you repeat.']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>PEOPLE YOU KNOW</h4><div class="d-rel">${rel}</div>
    <h4>ACHIEVEMENTS · ENDINGS ${(prog.endings || []).length}/6</h4><div class="end-ach">${ACH.map((a) => `<span class="${(prog.ach || []).includes(a.id) ? 'on' : ''}" title="${esc(a.desc)}">${a.icon} ${esc(a.name)}</span>`).join('')}</div>`;
}
function renderWardenFile() {
  renderDash();
  const t = prog.tele, hides = Object.entries(t.hides).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...hides.map((h) => h[1]));
  const total = t.idle + t.moving, idle = total > 5 ? Math.round((t.idle / total) * 100) + '%' : '–';
  const p = AI.lastPlan;
  $('wardenFile').innerHTML = `<h4>YOUR FILE (WHAT THE AI SEES)</h4>
    ${hides.length ? hides.map(([k, n]) => `<div class="bar">${hideName(k).padEnd(8)} <i style="width:${Math.round((n / max) * 140)}px"></i> ${n}</div>`).join('') : '<div>No hiding habits recorded yet.</div>'}
    <div>Time spent waiting: <b>${idle}</b> · Tailed guards: <b>${t.follows}</b> · Caught by guards: <b>${t.caught.guard}</b> · by alarms: <b>${t.caught.camera}</b> · in a searched hiding spot: <b>${t.caught.inspected}</b></div>
    ${p ? `<h4 style="margin-top:10px">LAST ORDERS (${srcLabel(p)})</h4><div><b>${esc(p.player_profile)}</b>: ${esc(p.reasoning || p.warden_briefing)}</div><div>${tacticTags(p.tactics).map(esc).join(' · ')}</div>` : ''}`;
}
async function initAI() {
  const b = $('aiBadge');
  const on = await AI.checkStatus();
  b.className = 'ai-badge ' + (on ? 'on' : 'off');
  b.querySelector('span').textContent = on ? `AI WARDEN · LIVE (${AI.model})` : 'AI WARDEN · BUILT-IN (Claude offline)';
  AI.requestPlan(Math.min(prog.unlocked, LEVELS.length) - 1, prog.tele);
}

// ───────── input ─────────
const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'], ACT = ['Space', 'KeyE', 'Enter'], UP = ['ArrowUp', 'KeyW'], DOWN = ['ArrowDown', 'KeyS'];
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') && mode !== 'talk') return;   // typing in a form
  Audio.init();
  if (mode === 'modal') { if (e.code === 'Escape') closeModal(); else if (modalKey) modalKey(e); return; }
  if (mode === 'talk') { if (e.code === 'Escape') closeTalk(); return; }
  if (mode === 'cine') { if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter') endCinematic(); return; }
  if (mode === 'ending') return;
  if ([...LEFT, ...RIGHT, ...UP, ...DOWN, 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play') pauseGame(); else if (mode === 'pause') resumeGame(); return; }
  if (mode === 'intro' && (ACT.includes(e.code) || LEFT.includes(e.code) || RIGHT.includes(e.code))) endIntro();
  if (LEFT.includes(e.code)) input.L = true;
  if (RIGHT.includes(e.code)) input.R = true;
  if (e.repeat) return;
  if (mode === 'play') {
    if (ACT.includes(e.code)) interact();
    if (e.code === 'KeyQ' || e.code === 'KeyF') throwStone();
    if (UP.includes(e.code)) climbKey('up');
    if (DOWN.includes(e.code)) climbKey('down');
    if (e.code === 'KeyR') restartLevel();
  }
});
window.addEventListener('keyup', (e) => {
  if (LEFT.includes(e.code)) input.L = false;
  if (RIGHT.includes(e.code)) input.R = false;
});
window.addEventListener('blur', () => { input.L = input.R = false; if (mode === 'play') pauseGame(); });
window.addEventListener('keydown', (e) => { if (mode === 'talk' && e.code === 'Enter' && document.activeElement === $('talkInput')) { e.preventDefault(); sendTalk($('talkInput').value); } });
function holdButton(id, on, off) {
  const b = $(id);
  const down = (e) => { e.preventDefault(); Audio.init(); b.classList.add('down'); on(); };
  const up = (e) => { e.preventDefault(); b.classList.remove('down'); off && off(); };
  b.addEventListener('pointerdown', down); ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => b.addEventListener(ev, up));
}
holdButton('mLeft', () => (input.L = true), () => (input.L = false));
holdButton('mRight', () => (input.R = true), () => (input.R = false));
holdButton('mAct', () => { if (mode === 'intro') endIntro(); else interact(); });
holdButton('mThrow', () => throwStone());
// Virtual joystick: drag sideways to walk, push up/down to climb ladders. Works with touch, pen or mouse.
(() => {
  const base = $('joy'), knob = $('joyKnob'), R = 46, DEAD = 12;
  let id = null, cx = 0, cy = 0, climbed = '';
  const set = (dx, dy) => {
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    if (mode === 'intro' && Math.abs(dx) > DEAD) endIntro();
    input.L = dx < -DEAD; input.R = dx > DEAD;
    const vert = Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) * 0.9 ? (dy < 0 ? 'up' : 'down') : '';
    if (vert && vert !== climbed && mode === 'play') { const before = S && S.P.climb; climbKey(vert); if (S && S.P.climb && !before && navigator.vibrate) navigator.vibrate(12); }
    climbed = vert;
    base.classList.toggle('l', input.L); base.classList.toggle('r', input.R); base.classList.toggle('u', vert === 'up'); base.classList.toggle('d', vert === 'down');
  };
  const end = () => { id = null; climbed = ''; input.L = input.R = false; knob.style.transform = ''; base.className = 'joy'; };
  base.addEventListener('pointerdown', (e) => {
    e.preventDefault(); Audio.init(); id = e.pointerId; base.setPointerCapture(id);
    const r = base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    base.classList.add('on'); set(e.clientX - cx, e.clientY - cy);
  });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === id) { e.preventDefault(); set(e.clientX - cx, e.clientY - cy); } });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => base.addEventListener(ev, (e) => { if (e.pointerId === id) end(); }));
})();
$('setJoystick').onchange = (e) => { prog.joystick = e.target.checked; saveProg(); };
$('setTouchAlways').onchange = (e) => { prog.touchAlways = e.target.checked; saveProg(); };
document.addEventListener('pointerdown', () => Audio.init(), { once: true });

// ───────── loop ─────────
// Fixed 120 Hz simulation steps keep motion identical on every screen; rendering runs every display frame.
let last = performance.now(), acc = 0;
const STEP = 1 / 120;
function frame(now) {
  acc += Math.min(0.1, (now - last) / 1000); last = now;
  let n = 0;
  while (acc >= STEP && n < 12) { update(STEP); acc -= STEP; n++; }
  if (n === 12) acc = 0;
  render(); updateHUD();
  requestAnimationFrame(frame);
}
syncSoundButtons();
goMenu();
initAI();
Account.init();
$('btnLogin').onclick = () => Account.submit('login');
$('btnFeedbackMenu').onclick = () => { Audio.click(); Feedback.open('menu'); };
$('btnPauseFeedback').onclick = () => { Audio.click(); Feedback.open('pause'); };
$('btnWinFeedback').onclick = () => { Audio.click(); Feedback.open('win'); };
$('btnFbSend').onclick = () => Feedback.send();
$('btnFbClose').onclick = () => Feedback.close();
[...$('fbStars').children].forEach((b) => (b.onclick = () => { Feedback.rating = +b.dataset.n; Feedback.paint(); Audio.click(); }));
$('btnRegister').onclick = () => Account.submit('register');
$('btnGuest').onclick = () => Account.guest();
$('loginPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') Account.submit('login'); });
requestAnimationFrame(frame);
