'use strict';
// THE GREAT ESCAPE - the story layer: the escape run, people you can talk to, prison events,
// alternative escape routes, endings, achievements and the opening cinematic.
// The AI proposes (what a character does, which events to stage, how to narrate the ending);
// this file validates every proposal against the real game state before anything happens.

// ───────── where things are ─────────
const EXTRAS = [
  { npcs: [{ id: 'rick', p: 'g', x: 690 }], loot: [{ t: 'smokes', p: 'g', x: 300 }, { t: 'file', n: 1, p: 'g', x: 140 }] },
  { npcs: [{ id: 'dale', p: 'u', x: 2430 }], loot: [{ t: 'smokes', p: 'g', x: 880 }, { t: 'file', n: 2, p: 'u', x: 2500 }] },
  { npcs: [{ id: 'mags', p: 'g', x: 1760 }], loot: [{ t: 'smokes', p: 'g', x: 700 }, { t: 'file', n: 3, p: 'u', x: 600 }] },
  { npcs: [{ id: 'doc', p: 'f1', x: 1060 }], loot: [{ t: 'smokes', p: 'f0', x: 600 }, { t: 'file', n: 4, p: 'f2', x: 1080 }] },
  {
    npcs: [{ id: 'rick', p: 'f0', x: 2060, onlyIf: 'promised' }], loot: [{ t: 'file', n: 5, p: 'f2', x: 2470 }],
    routes: [
      { id: 'drain', name: 'Storm Drain', p: 'f0', x: 2130, needs: ['clue:drain', 'item:wrench'], hint: 'Rick knows about this drain, and he has a wrench.' },
      { id: 'tunnel', name: 'Maintenance Tunnel', p: 'f1', x: 1400, needs: ['item:maint_key'], hint: 'Doc the librarian has the tunnel key.' },
      { id: 'laundry', name: 'Laundry Van', p: 'f1', x: 3310, needs: ['item:uniform'], hint: 'You need a laundry-crew uniform. Ask Mags.' },
      { id: 'bus', name: 'Transport Bus', p: 'f2', x: 1100, needs: ['clue:transport_code', 'card'], hint: 'Needs a guard\'s terminal code and a keycard. Officer Dale might help.' },
    ],
  },
];
const ROUTE_NAMES = { gate: 'Main Gate', drain: 'Storm Drain', tunnel: 'Maintenance Tunnel', laundry: 'Laundry Van', bus: 'Transport Bus' };
const ITEM_NAMES = { wrench: '🔧 Wrench', uniform: '👕 Laundry uniform', maint_key: '🗝️ Tunnel key' };
const CHARS = {
  rick: { name: 'Rick', role: 'Old-timer, cell block C', skin: '#c99a76', shirt: '#e07a26', hair: '#d9d9d9', hat: '#3d4a5c', beard: true },
  dale: { name: 'Officer Dale', role: 'Night-shift guard', skin: '#e0b48f', shirt: '#2c4a7a', hair: '#5a3b22', cap: true },
  mags: { name: 'Mags', role: 'Laundry crew', skin: '#8d5a3b', shirt: '#e07a26', hair: '#1d1410', bandana: '#d23d3d' },
  doc: { name: 'Doc', role: 'Prison librarian', skin: '#e3c0a0', shirt: '#4d6b4a', hair: '#f2f2f2', glasses: true },
};
const CHIPS = {
  rick: ['How long have you been in here?', 'Here, have some smokes.', 'Do you know a way out?', 'I promise I\'ll take you with me.'],
  dale: ['Rough night?', 'Here, smokes. Look the other way?', 'The Warden sent me. Let me through.', 'Help me and we both win.'],
  mags: ['What\'s the laundry gossip?', 'Can you start a distraction?', 'How do I get on the laundry van?', 'Let\'s stick it to the Warden together.'],
  doc: ['What are you reading?', 'What is this place really?', 'Is there a way out nobody watches?', 'I\'ll be honest with you.'],
};

// ───────── the run (persists across levels and sessions) ─────────
function newRun() {
  return {
    id: Date.now().toString(36), smokes: 1, items: [], clues: [], files: [], picked: [],
    npc: {}, promises: {}, flags: {}, done: {}, levels: {}, events: [], routesTried: [], victory: 0,
  };
}
const Story = {
  get run() {
    if (!prog.run) prog.run = newRun();
    return prog.run;
  },
  npcState(id) {
    const r = this.run;
    if (!r.npc[id]) r.npc[id] = { trust: 0, suspicion: 0, history: [], memory: [], betrayed: false };
    return r.npc[id];
  },
  has(req) {
    const [k, v] = req.split(':'), r = this.run;
    if (k === 'item') return r.items.includes(v);
    if (k === 'clue') return r.clues.includes(v);
    if (k === 'card') return !!(S && S.world.card);
    return false;
  },

  // ── level lifecycle ──
  onLevelStart(i) {
    const ex = EXTRAS[i] || {}, r = this.run;
    S.npcs = (ex.npcs || []).filter((n) => !(n.onlyIf === 'promised' && !(r.promises[n.id] && !this.npcState(n.id).betrayed))).map((n) => ({ ...n, bob: Math.random() * 6 }));
    S.loot = (ex.loot || []).map((l, k) => ({ ...l, key: `L${i}:${l.t}:${k}` })).filter((l) => !r.picked.includes(l.key));
    S.routes = ex.routes || [];
    S.ev = { queue: [], next: 22, active: null, t: 0, away: [], camsDown: 0, lockdown: 0, meeting: 0, fileHint: 0, staged: 0, warn: 0 };
    S.assist = 0; S.mods = { speed: 1, react: 1 };
    S.warnedVictory = false;
  },
  onReset() {
    if (!S || !S.ev) return;
    S.ev.away = []; S.ev.meeting = 0; S.ev.lockdown = 0; S.ev.active = null;
    this.applyMods();
  },
  onPlan(plan) {
    if (!S || S.demo || !S.ev) return;
    S.ev.queue = [...(plan.events || [])];
    if (S.assist && !S.ev.queue.includes('informant_tip')) S.ev.queue.push('informant_tip');
    // remember what the Warden decided, for the dashboard's before/after view
    prog.wardenLog = prog.wardenLog || [];
    const last = prog.wardenLog[prog.wardenLog.length - 1];
    const entry = { level: S.i + 1, profile: plan.player_profile, nickname: plan.nickname, tactics: S.tac, habits: plan.habits || [], events: plan.events || [], tips: plan.counter_tips || [], source: plan.source, briefing: plan.warden_briefing, run: this.run.id, at: Date.now() };
    if (!last || last.level !== entry.level || last.run !== entry.run || JSON.stringify(last.tactics) !== JSON.stringify(entry.tactics)) prog.wardenLog.push(entry);
    prog.wardenLog = prog.wardenLog.slice(-14);
    this.applyMods();
    saveProg();
  },
  applyMods() {
    const t = S.tac || {}, a = S.assist || 0;
    S.mods = {
      speed: (1 - 0.05 * a) * (S.ev && S.ev.lockdown > 0 ? 1.1 : 1),
      react: (1 - 0.1 * a) * (t.extra_security === 'sharper_night_shift' ? 1.08 : 1),
    };
  },

  // ── interactions ──
  addCandidates(out, add) {
    if (!S.npcs) return;
    const p = S.P.p;
    for (const n of S.npcs) if (n.p === p) add(n.x, 44, { label: 'TALK', act: () => openTalk(n.id) });
    for (const r of S.routes) if (r.p === p) add(r.x, 40, { label: ROUTE_NAMES[r.id].toUpperCase(), act: () => this.useRoute(r) });
  },
  autoPickup() {
    if (!S.loot) return;
    const P = S.P, r = this.run;
    for (const l of S.loot) {
      if (l.got || l.p !== P.p || Math.abs(l.x - P.x) > 26 || !clearBetween(P.p, P.x, l.x)) continue;
      l.got = true; r.picked.push(l.key); Audio.item();
      if (l.t === 'smokes') { r.smokes++; toast('🚬 Found smokes. Prison currency!', 'key'); }
      else {
        if (!r.files.includes(l.n)) r.files.push(l.n);
        toast(`📁 WARDEN FILE ${r.files.length}/5: ${FILE_TEXT[l.n - 1]}`, 'key');
        if (r.files.length === 5) unlockAch('truth');
      }
      burst(l.x, plat(l.p).y - 40, l.t === 'file' ? '#ff6b6b' : '#ffd23f', 12);
      saveProg();
    }
    S.loot = S.loot.filter((l) => !l.got);
  },
  useRoute(r) {
    const missing = r.needs.filter((n) => !this.has(n));
    if (!this.run.routesTried.includes(r.id)) this.run.routesTried.push(r.id);
    if (missing.length) { Audio.locked(); toast(`🔒 ${ROUTE_NAMES[r.id]}: ${r.hint}`, 'bad'); return; }
    if (r.id === 'drain' && S.npcs.some((n) => n.id === 'rick')) { this.run.flags.rickSaved = true; toast('Rick squeezes into the drain behind you. "Twenty years… let\'s go!"', 'good'); }
    S.route = r.id; winLevel();
  },

  // ── events: the Warden picks them, the engine decides when (never during a chase) ──
  tick(dt) {
    const ev = S.ev; if (!ev) return;
    ev.t += dt;
    if (ev.camsDown > 0) ev.camsDown -= dt;
    if (ev.fileHint > 0) ev.fileHint -= dt;
    if (ev.fight) { ev.fight.t -= dt; if (ev.fight.t <= 0) ev.fight = null; }
    if (ev.lockdown > 0) { ev.lockdown -= dt; if (ev.lockdown <= 0) { toast('Lockdown drill over.', ''); this.applyMods(); } }
    if (ev.meeting > 0) {
      ev.meeting -= dt;
      if (ev.meeting < 3 && !ev.warn) { ev.warn = 1; toast('⏱️ The guards\' meeting is almost over!', 'bad'); }
      if (ev.meeting <= 0) this.returnGuards('Meeting over. The guards are back.');
    }
    if (ev.away.length && ev.awayT !== undefined) { ev.awayT -= dt; if (ev.awayT <= 0 && ev.meeting <= 0) this.returnGuards('Shift change over.'); }
    if (ev.pending) { ev.pending.t -= dt; if (ev.pending.t <= 0) { const p = ev.pending; ev.pending = null; p.go(); } }
    // adaptive difficulty: being caught a lot quietly eases things, and buys an informant tip
    ev.next -= dt;
    if (ev.next > 0 || ev.pending) return;
    const busy = S.alarm > 0 || S.guards.some((g) => g.state === 'chase' || g.state === 'investigate') || ev.meeting > 0 || ev.away.length;
    if (busy) { ev.next = 4; return; }
    const kind = ev.queue.shift();
    if (!kind) { ev.next = 9999; return; }
    ev.next = 35 + Math.random() * 15;
    this.stage(kind);
  },
  stage(kind) {
    const ev = S.ev, P = S.P;
    const log = (txt) => { this.run.events.push({ level: S.i + 1, kind, txt }); this.run.events = this.run.events.slice(-30); prog.tele.events++; };
    if (kind === 'shift_change') {
      const g = S.guards.filter((g) => !g.d.responder && g.state === 'patrol' && (g.p !== P.p || Math.abs(g.x - P.x) > 350))[0];
      if (!g) return;
      S.guards = S.guards.filter((o) => o !== g); ev.away = [g]; ev.awayT = 14;
      announce('🔁 SHIFT CHANGE: a guard has gone off duty for a few seconds. Move!'); log('A guard went off shift');
    } else if (kind === 'camera_malfunction') {
      if (!S.cams.length) return this.stage('informant_tip');
      ev.camsDown = 9; Audio.lever(); announce('⚡ SECURITY MALFUNCTION: every camera is down for 9 seconds!'); log('Cameras malfunctioned');
    } else if (kind === 'inmate_fight') {
      const spot = this.fightSpot(); if (!spot) return;
      this.distract(spot, '🥊 A FIGHT broke out! The guards are going to break it up.'); log('A fight broke out');
    } else if (kind === 'lockdown_drill') {
      announce('🚨 LOCKDOWN DRILL in 3 seconds. Guards will move faster!');
      ev.pending = { t: 3, go: () => { ev.lockdown = 12; this.applyMods(); Audio.camera(); } }; log('Lockdown drill');
    } else if (kind === 'informant_tip') {
      const r = this.run, file = S.loot.find((l) => l.t === 'file');
      if (file) { ev.fileHint = 14; announce(`🤫 An inmate whispers: "There's a WARDEN FILE hidden on this floor plan. Follow the red marker."`); }
      else if (S.routes.length) { const ok = S.routes.find((rt) => rt.needs.every((n) => this.has(n))); announce(ok ? `🤫 An inmate whispers: "Your ${ROUTE_NAMES[ok.id]} is ready. Go!"` : '🤫 An inmate whispers: "There are other ways out of this wing. The people you met know them."'); }
      else announce(`🤫 An inmate whispers: "${S.L.goals[goalIndex()] ? S.L.goals[goalIndex()].text : 'Keep moving'}. Watch the turn rings."`);
      if (Math.random() < 0.5) { r.smokes++; toast('🚬 They slipped you some smokes, too.', 'key'); }
      log('An informant shared a tip');
    } else if (kind === 'surprise_inspection') {
      // Fair by design: the guard sweeps the kind of hiding spot you favour, somewhere you are NOT standing.
      const kind = (S.tac && S.tac.inspect_hide_kind !== 'none') ? S.tac.inspect_hide_kind : null;
      const spots = S.L.hides.filter((h) => (!kind || h.k === kind) && (h.p !== P.p || Math.abs(h.x - P.x) > 320) && h !== P.hidden);
      if (!spots.length) return this.stage('shift_change');
      const h = spots.sort((a, b) => (a.p === P.p ? Math.abs(a.x - P.x) : 9999) - (b.p === P.p ? Math.abs(b.x - P.x) : 9999))[0];
      announce(`🔦 SURPRISE INSPECTION: the Warden sent a guard to search the ${kind ? hideName(kind).toLowerCase() : 'hiding spots'}. He knows your habits!`);
      dispatchResponder(h.p, h.x, true); log('Surprise inspection');
    }
  },
  fightSpot() {
    const P = S.P, [a, z] = zoneBounds(P.p, P.x, 0);
    const opts = [P.x - 420, P.x + 420].filter((x) => x > a + 40 && x < z - 40);
    if (!opts.length) return null;
    return { p: P.p, x: opts[Math.floor(Math.random() * opts.length)] };
  },
  distract(spot, msg) {
    announce(msg); Audio.suspicious();
    burst(spot.x, plat(spot.p).y - 50, '#ffd23f', 18);
    S.ev.fight = { ...spot, t: 6 };
    for (const g of S.guards) {
      if (g.state === 'sleep' || g.state === 'chase' || g.p !== spot.p || !clearBetween(g.p, g.x, spot.x)) continue;
      g.state = 'investigate'; g.tx = spot.x; g.meter = Math.min(g.meter, 0.25); g.distracted = true; bubble(g, '!');
    }
  },
  sendGuardsAway(secs, msg) {
    const ev = S.ev;
    const leaving = S.guards.filter((g) => g.state !== 'sleep' && g.state !== 'chase' && !g.d.responder);
    if (!leaving.length) return false;
    S.guards = S.guards.filter((g) => !leaving.includes(g)); ev.away = leaving; ev.meeting = secs; ev.warn = 0;
    announce(msg); return true;
  },
  returnGuards(msg) {
    const ev = S.ev;
    for (const g of ev.away) { g.state = 'patrol'; g.meter = 0; g.bubble = null; S.guards.push(g); }
    if (ev.away.length) { S.grace = Math.max(S.grace || 0, 1.2); toast(msg, ''); }
    ev.away = []; ev.awayT = undefined; ev.meeting = 0;
  },

  // ── adaptive difficulty inside a level ──
  onCaught() {
    const r = this.run;
    if (S.i === LEVELS.length - 1) {
      if (S.caughts >= 4) { r.victory++; prog.endings = prog.endings || []; if (!prog.endings.includes('victory')) prog.endings.push('victory'); saveProg(); setTimeout(() => showEnding('victory'), 1300); return true; }
      if (S.caughts === 3 && !S.warnedVictory) { S.warnedVictory = true; setTimeout(() => announce('🧠 WARDEN: "I can predict you now, 427. One more mistake and this ends."'), 1700); }
    }
    if (S.caughts === 3 || S.caughts === 5) {
      S.assist = Math.min(2, S.assist + 1); this.applyMods();
      setTimeout(() => { toast('😮‍💨 Word in the block: the guards are getting tired tonight.', 'good'); if (S.ev) S.ev.queue.unshift('informant_tip'), (S.ev.next = Math.min(S.ev.next, 8)); }, 1800);
    }
    return false;
  },

  // ── drawing ──
  drawWorld(c) {
    if (!S.npcs) return;
    for (const r of S.routes) drawRoute(c, r, this.has.bind(this));
    for (const l of S.loot) drawLoot(c, l);
    for (const n of S.npcs) drawNpc(c, n);
    if (S.ev && S.ev.fight && S.ev.fight.t > 0) {
      const f = S.ev.fight, y = plat(f.p).y;
      c.fillStyle = '#ffd23f'; c.font = '400 22px "Luckiest Guy", Impact'; c.textAlign = 'center';
      c.fillText(['POW!', 'HEY!', 'OI!'][Math.floor(gameTime * 3) % 3], f.x + Math.sin(gameTime * 9) * 8, y - 90);
      for (let k = 0; k < 3; k++) { c.fillStyle = 'rgba(200,190,170,.5)'; c.beginPath(); c.arc(f.x + Math.sin(gameTime * 7 + k * 2) * 26, y - 30 - k * 12, 14, 0, Math.PI * 2); c.fill(); }
    }
  },
  drawFileHint(c) {
    // flashlight markers over hiding spots a guard is about to search
    for (const g of S.guards) {
      const h = g.inspectNext; if (!h || g.state === 'inspect') continue;
      const y = plat(h.p).y - 150 + Math.sin(gameTime * 6) * 4;
      c.globalAlpha = 0.65 + 0.35 * Math.sin(gameTime * 8); c.font = '22px sans-serif'; c.textAlign = 'center'; c.fillText('🔦', h.x, y);
      c.font = '900 10px Nunito'; c.fillStyle = '#ffb35c'; c.fillText('SEARCH', h.x, y + 14); c.globalAlpha = 1;
    }
    if (!S.ev || S.ev.fileHint <= 0) return;
    for (const l of S.loot) if (l.t === 'file') { const y = plat(l.p).y - 110 + Math.sin(gameTime * 5) * 6; c.fillStyle = '#ff6b6b'; c.beginPath(); c.moveTo(l.x - 12, y - 14); c.lineTo(l.x + 12, y - 14); c.lineTo(l.x, y); c.fill(); }
  },
  hud() {
    const r = this.run;
    const parts = [`<span title="Smokes (prison currency)">🚬 ${r.smokes}</span>`];
    for (const it of r.items) parts.push(`<span>${ITEM_NAMES[it] ? ITEM_NAMES[it].split(' ')[0] : it}</span>`);
    if (r.clues.includes('transport_code')) parts.push('<span title="Transport code">🔢</span>');
    if (r.clues.includes('drain')) parts.push('<span title="Storm drain clue">🗺️</span>');
    parts.push(`<span title="Warden files">📁 ${r.files.length}/5</span>`);
    const sec = securityLevel(S.tac || NEUTRAL_TACTICS) + (S.ev && S.ev.lockdown > 0 ? 1 : 0);
    parts.push(`<span class="sec" title="Security level">SEC ${'▮'.repeat(Math.min(5, sec))}${'▯'.repeat(Math.max(0, 5 - sec))}</span>`);
    return parts.join('');
  },
};
const FILE_TEXT = [
  '"Subject 427: release date reached. Recommendation: HOLD. Behavioural data too valuable."',
  '"Guard efficiency scores attached. Officer D. Pruitt flagged: sympathetic to inmates."',
  '"Project WARDEN: prediction accuracy 94%. Target: 100%. Inmates are training data."',
  '"Parole hearings now decided by WARDEN risk score. Human review: discontinued."',
  '"If subject 427 escapes, WARDEN learns nothing. Prevent at all costs."',
];

function securityLevel(t) {
  let n = 1;
  if (t.guard_speed > 1.05) n++; if (t.reaction > 1.08) n++; if (t.vision > 1.02 || t.camera_speed > 1.08) n++;
  if (t.inspect_hide_kind && t.inspect_hide_kind !== 'none') n++; if (t.lookback || t.unpredictable) n++;
  if (t.extra_security && t.extra_security !== 'none') n++; if (t.patrol_shift && t.patrol_shift !== 'none') n++;
  return Math.max(1, Math.min(5, Math.round(1 + (n - 1) * 0.6)));
}
function announce(text) { Audio.pa && Audio.pa(); toast(text, 'pa'); }

// ───────── drawing helpers ─────────
function drawNpc(c, n) {
  const ch = CHARS[n.id], y = plat(n.p).y, x = n.x, st = Story.npcState(n.id), t = gameTime;
  const mood = st.trust >= 3 ? 'happy' : st.trust <= -2 || st.suspicion >= 4 ? 'angry' : 'neutral';
  const breathe = Math.sin(t * 2 + n.bob) * 1.5, face = S.P && S.P.x < x ? -1 : 1;
  c.save(); c.translate(x, y);
  c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(0, 0, 20, 5, 0, 0, Math.PI * 2); c.fill();
  // legs
  c.fillStyle = ch.cap ? '#1d2b44' : shade(ch.shirt, -25); rr(c, -11, -30, 9, 30, 3); c.fill(); rr(c, 2, -30, 9, 30, 3); c.fill();
  c.fillStyle = '#222'; rr(c, -13, -4, 12, 5, 2); c.fill(); rr(c, 1, -4, 12, 5, 2); c.fill();
  // body
  c.fillStyle = ch.shirt; rr(c, -15, -66 + breathe, 30, 40, 8); c.fill();
  if (ch.cap) { c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(-7, -56 + breathe, 3, 0, Math.PI * 2); c.fill(); }
  else if (n.id === 'doc') { c.fillStyle = '#e8e2d0'; c.fillRect(-4, -64 + breathe, 8, 22); }
  else { c.fillStyle = 'rgba(0,0,0,.25)'; c.font = '900 8px Nunito'; c.textAlign = 'center'; c.fillText(n.id === 'rick' ? '1127' : '0882', 0, -48 + breathe); }
  // arms
  c.fillStyle = ch.shirt; rr(c, -21, -62 + breathe, 8, 26, 4); c.fill(); rr(c, 13, -62 + breathe, 8, 26, 4); c.fill();
  c.fillStyle = ch.skin; c.beginPath(); c.arc(-17, -35 + breathe, 4, 0, Math.PI * 2); c.arc(17, -35 + breathe, 4, 0, Math.PI * 2); c.fill();
  // head
  const hy = -82 + breathe;
  c.fillStyle = ch.skin; c.beginPath(); c.arc(0, hy, 15, 0, Math.PI * 2); c.fill();
  c.fillStyle = ch.hair;
  if (ch.beard) { c.beginPath(); c.arc(0, hy + 6, 12, 0.1, Math.PI - 0.1); c.fill(); }
  if (ch.hat) { c.fillStyle = ch.hat; c.beginPath(); c.arc(0, hy - 4, 15, Math.PI, 0); c.fill(); c.fillRect(-15, hy - 6, 30, 4); }
  else if (ch.cap) { c.fillStyle = '#1d2b44'; c.beginPath(); c.arc(0, hy - 4, 15, Math.PI, 0); c.fill(); c.fillRect(face > 0 ? 0 : -22, hy - 6, 22, 4); c.fillStyle = '#ffd23f'; c.fillRect(-3, hy - 14, 6, 5); }
  else if (ch.bandana) { c.fillStyle = ch.hair; c.beginPath(); c.arc(0, hy - 2, 16, Math.PI * 0.9, Math.PI * 2.1); c.fill(); c.fillStyle = ch.bandana; c.fillRect(-16, hy - 9, 32, 6); }
  else { c.beginPath(); c.arc(0, hy - 5, 14, Math.PI * 1.05, Math.PI * 1.95); c.lineWidth = 6; c.strokeStyle = ch.hair; c.stroke(); }
  // face (expression follows trust)
  const ex = face * 4;
  c.fillStyle = '#1b1b1b'; c.beginPath(); c.arc(ex - 5, hy - 1, 2, 0, Math.PI * 2); c.arc(ex + 5, hy - 1, 2, 0, Math.PI * 2); c.fill();
  if (ch.glasses) { c.strokeStyle = '#333'; c.lineWidth = 1.5; c.beginPath(); c.arc(ex - 5, hy - 1, 4.5, 0, Math.PI * 2); c.moveTo(ex + 9.5, hy - 1); c.arc(ex + 5, hy - 1, 4.5, 0, Math.PI * 2); c.stroke(); }
  c.strokeStyle = '#3a1f14'; c.lineWidth = 2; c.beginPath();
  if (mood === 'happy') c.arc(ex, hy + 4, 5, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (mood === 'angry') { c.arc(ex, hy + 10, 5, 1.2 * Math.PI, 1.8 * Math.PI); c.moveTo(ex - 8, hy - 7); c.lineTo(ex - 2, hy - 4); c.moveTo(ex + 8, hy - 7); c.lineTo(ex + 2, hy - 4); }
  else { c.moveTo(ex - 4, hy + 7); c.lineTo(ex + 4, hy + 7); }
  c.stroke();
  // name tag + talk prompt
  c.font = '900 11px Nunito'; c.textAlign = 'center';
  const tw = c.measureText(ch.name).width + 14;
  c.fillStyle = 'rgba(14,18,24,.85)'; rr(c, -tw / 2, -128, tw, 17, 8); c.fill();
  c.fillStyle = st.trust >= 3 ? '#5ee07a' : st.trust <= -2 ? '#ff6b6b' : '#ffd23f'; c.fillText(ch.name, 0, -116);
  if (Math.abs(S.P.x - x) < 160 && S.P.p === n.p) { c.font = '18px sans-serif'; c.fillText('💬', 0, -138 + Math.sin(t * 4) * 3); }
  c.restore();
}
function drawLoot(c, l) {
  const y = plat(l.p).y - 40 + Math.sin(gameTime * 3 + l.x) * 4, file = l.t === 'file';
  const glow = c.createRadialGradient(l.x, y, 2, l.x, y, 34); glow.addColorStop(0, file ? 'rgba(255,107,107,.75)' : 'rgba(255,210,63,.7)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = glow; c.beginPath(); c.arc(l.x, y, 34, 0, Math.PI * 2); c.fill();
  c.save(); c.translate(l.x, y); c.rotate(Math.sin(gameTime * 2 + l.x) * 0.12); c.scale(1.5, 1.5);
  if (!file) { c.fillStyle = '#f7f3ea'; rr(c, -8, -6, 16, 12, 2); c.fill(); c.fillStyle = '#d23d3d'; c.fillRect(-8, -6, 16, 4); c.fillStyle = '#f7f3ea'; c.fillRect(-5, -9, 2, 4); c.fillRect(-1, -10, 2, 5); c.fillRect(3, -9, 2, 4); }
  else { c.fillStyle = '#c9a35b'; rr(c, -11, -8, 22, 16, 2); c.fill(); c.fillStyle = '#b08840'; c.fillRect(-11, -8, 9, 3); c.fillStyle = '#d23d3d'; c.font = '900 5px Nunito'; c.textAlign = 'center'; c.fillText('TOP SECRET', 0, 2); }
  c.restore();
  if (Math.sin(gameTime * 5 + l.x) > 0.75) { c.fillStyle = '#fff'; c.fillRect(l.x + 12, y - 14, 3, 3); }
}
function drawRoute(c, r, has) {
  const y = plat(r.p).y, ready = r.needs.every(has);
  c.save(); c.translate(r.x, y);
  if (r.id === 'drain') { c.fillStyle = '#2a2f36'; rr(c, -26, -8, 52, 10, 3); c.fill(); c.strokeStyle = '#555d66'; c.lineWidth = 3; for (let k = -20; k <= 20; k += 8) { c.beginPath(); c.moveTo(k, -7); c.lineTo(k, 1); c.stroke(); } }
  else if (r.id === 'tunnel') { c.fillStyle = '#3a3f46'; rr(c, -22, -60, 44, 60, 4); c.fill(); c.fillStyle = '#ffd23f'; c.fillRect(-22, -60, 44, 6); c.fillStyle = '#1d2026'; c.fillRect(-16, -50, 32, 50); }
  else if (r.id === 'laundry') { c.fillStyle = '#5b6f8a'; rr(c, -30, -84, 60, 84, 4); c.fill(); c.fillStyle = '#d7e0ea'; c.font = '900 9px Nunito'; c.textAlign = 'center'; c.fillText('LOADING', 0, -66); c.fillText('BAY', 0, -55); c.fillStyle = '#2b3442'; c.fillRect(-24, -46, 48, 46); }
  else if (r.id === 'bus') { c.fillStyle = '#1f2a36'; rr(c, -16, -78, 32, 46, 4); c.fill(); c.fillStyle = ready ? '#5ee07a' : '#9be7ff'; c.fillRect(-11, -72, 22, 14); c.fillStyle = '#3a4656'; c.fillRect(-4, -32, 8, 32); c.fillStyle = '#d7e0ea'; c.font = '900 8px Nunito'; c.textAlign = 'center'; c.fillText('TRANSPORT', 0, -84); }
  c.font = '900 10px Nunito'; c.textAlign = 'center'; c.fillStyle = ready ? '#5ee07a' : 'rgba(215,224,234,.7)';
  c.fillText((ready ? '✔ ' : '🔒 ') + ROUTE_NAMES[r.id].toUpperCase(), 0, r.id === 'drain' ? -16 : -96);
  c.restore();
}

// ───────── conversations ─────────
let talkBusy = false, talkId = null;
function openTalk(id) {
  if (mode !== 'play') return;
  if (S.guards.some((g) => g.state === 'chase')) { toast('No time to chat, you\'re being chased!', 'bad'); return; }
  talkId = id; mode = 'talk'; input.L = input.R = false;
  renderTalk(); show('talk');
  setTimeout(() => { const i = $('talkInput'); if (i && !isTouch) i.focus(); }, 50);
}
function closeTalk() { if (mode !== 'talk') return; hide('talk'); talkId = null; mode = 'play'; S.grace = Math.max(S.grace || 0, 0.8); }
function renderTalk() {
  const id = talkId, ch = CHARS[id], st = Story.npcState(id), r = Story.run;
  $('talkName').textContent = ch.name; $('talkRole').textContent = ch.role;
  $('talkSrc').textContent = AI.online ? `LIVE AI · ${AI.model}` : 'BUILT-IN (Claude offline)';
  $('talkSrc').className = 'talk-src ' + (AI.online ? 'on' : 'off');
  const bar = (v, lo, hi) => Math.round(((v - lo) / (hi - lo)) * 100);
  $('talkTrust').style.width = bar(st.trust, -5, 5) + '%'; $('talkTrustN').textContent = (st.trust > 0 ? '+' : '') + st.trust;
  $('talkSus').style.width = bar(st.suspicion, 0, 5) + '%'; $('talkSusN').textContent = st.suspicion;
  $('talkMem').innerHTML = st.memory.length ? '🧠 Remembers: ' + st.memory.slice(-3).map(esc).join(' · ') : '🧠 Has no memories of you yet.';
  $('talkLog').innerHTML = st.history.length ? st.history.map((m) => `<div class="msg ${m.role === 'user' ? 'me' : 'them'}">${m.role === 'user' ? '' : `<b>${esc(ch.name)}</b>`}${esc(m.content)}${m.fx ? `<em>${esc(m.fx)}</em>` : ''}</div>`).join('')
    : `<div class="msg sys">${esc(ch.name)} looks you over. Say anything: ask questions, bargain, bluff, make promises… they remember.</div>`;
  $('talkLog').scrollTop = 1e6;
  $('talkChips').innerHTML = CHIPS[id].map((t) => `<button>${esc(t)}</button>`).join('');
  $('talkChips').querySelectorAll('button').forEach((b) => (b.onclick = () => sendTalk(b.textContent)));
  $('talkWallet').textContent = `🚬 ${r.smokes} smokes`;
}
async function sendTalk(text) {
  text = String(text || '').trim().slice(0, 300);
  if (!text || talkBusy || !talkId) return;
  const id = talkId, st = Story.npcState(id), r = Story.run;
  talkBusy = true; $('talkInput').value = ''; $('talkSend').disabled = true;
  st.history.push({ role: 'user', content: text });
  renderTalk();
  $('talkLog').insertAdjacentHTML('beforeend', `<div class="msg them typing"><b>${esc(CHARS[id].name)}</b><span class="dots"><i></i><i></i><i></i></span></div>`); $('talkLog').scrollTop = 1e6;
  const done = Object.keys(r.done).filter((k) => k.startsWith(id + ':')).map((k) => k.split(':')[1]);
  const state = { trust: st.trust, suspicion: st.suspicion, memory: st.memory, items: r.items.map((k) => ITEM_NAMES[k] || k), done, smokes: r.smokes, level: S.i + 1, profile: S.plan ? S.plan.player_profile : 'The New Arrival', promised: !!r.promises[id], betrayed: st.betrayed };
  const history = st.history.slice(0, -1).slice(-12).map((m) => ({ role: m.role, content: m.content }));
  const res = await AI.talk(id, history, text, state);
  talkBusy = false; $('talkSend').disabled = false;
  if (talkId !== id) { applyTalk(id, res.data, text); return; }   // closed meanwhile: still apply, nothing lost
  const fx = applyTalk(id, res.data, text);
  st.history[st.history.length] = { role: 'assistant', content: res.data.reply, fx: fx.join(' · ') };
  st.history = st.history.slice(-16);
  saveProg();
  if (talkId === id) { renderTalk(); Audio.talk && Audio.talk(); if (!isTouch) $('talkInput').focus(); }
  if (fx.closeAfter) setTimeout(() => { if (talkId === id) closeTalk(); fx.closeAfter(); }, 1400);
}
// The engine's referee: the AI suggested an action; apply it only if the rules allow it.
function applyTalk(id, d, text) {
  const st = Story.npcState(id), r = Story.run, fx = [];
  const tele = prog.tele; tele.talks[d.intent] = (tele.talks[d.intent] || 0) + 1;
  const t0 = st.trust;
  st.trust = Math.max(-5, Math.min(5, st.trust + d.trust_delta));
  st.suspicion = Math.max(0, Math.min(5, st.suspicion + d.suspicion_delta));
  if (st.trust !== t0) fx.push(`Trust ${st.trust > t0 ? '+' : ''}${st.trust - t0}`);
  if (d.suspicion_delta > 0) fx.push(`Suspicion +${d.suspicion_delta}`);
  if (d.remember) { st.memory.push(d.remember); st.memory = st.memory.slice(-8); }
  if (d.intent === 'bribe' && r.smokes > 0 && d.trust_delta > 0 && id !== 'dale') { r.smokes--; fx.push('-1 smokes'); }
  if (r.promises[id] && (d.intent === 'betray' || d.intent === 'threaten')) { st.betrayed = true; fx.push('💔 They feel betrayed'); }
  const doneKey = (a) => `${id}:${a}`, did = (a) => r.done[doneKey(a)], mark = (a) => (r.done[doneKey(a)] = S.i + 1);
  const T = st.trust, blocked = (why) => fx.push(`⛔ Engine blocked "${d.action}" (${why})`);
  const a = d.action;
  switch (a) {
    case 'accept_promise':
      if (d.player_promised || d.intent === 'promise') { r.promises[id] = true; mark(a); fx.push('🤝 Promise recorded'); toast('🤝 You promised to take Rick with you. He\'ll remember.', 'key'); }
      break;
    case 'share_drain_route':
      if (did(a)) break;
      if (T >= 2 || r.promises.rick) { r.clues.push('drain'); mark(a); fx.push('🗺️ Clue: storm drain'); toast('🗺️ CLUE: an old storm drain in the final wing. Needs a wrench.', 'key'); } else blocked('trust too low');
      break;
    case 'give_wrench':
      if (did(a)) break;
      if (T >= 3 || (r.promises.rick && T >= 2)) { r.items.push('wrench'); mark(a); fx.push('🔧 Got a wrench'); toast('🔧 Rick gave you his wrench!', 'key'); Audio.key(); } else blocked('trust too low');
      break;
    case 'accept_bribe': {
      const bluff = d.intent === 'bluff';
      if (did(a) === S.i + 1) { blocked('already done this level'); break; }
      if (!bluff && r.smokes < 1) { blocked('no smokes'); break; }
      if (bluff && st.suspicion > 2) { blocked('too suspicious'); break; }
      if (!bluff) { r.smokes--; fx.push('-1 smokes'); }
      mark(a); tele.deceptions++; unlockAch('deceiver');
      fx.push('🫡 Guards called to a meeting (20s)');
      fx.closeAfter = () => Story.sendGuardsAway(20, '🫡 Officer Dale called every guard to a "meeting". You have 20 seconds!');
      break;
    }
    case 'give_transport_code':
      if (did(a)) break;
      if (T >= 4) { r.clues.push('transport_code'); mark(a); fx.push('🔢 Transport code 7139'); toast('🔢 Officer Dale gave you the TRANSPORT BUS code (7139). Final wing, top floor.', 'key'); } else blocked('needs trust 4');
      break;
    case 'reveal_helper':
      if (did(a)) break;
      if (T >= 4) { r.clues.push('helper'); mark(a); fx.push('🕵️ Secret: Dale is the inside helper'); toast('🕵️ SECRET: Officer Dale has been secretly helping prisoners.', 'key'); } else blocked('needs trust 4');
      break;
    case 'report_player':
      if (st.suspicion >= 4) { r.flags.reported = (r.flags.reported || 0) + 1; mark(a); fx.push('🚨 Reported you'); fx.closeAfter = () => { S.alarm = 7; Audio.alarm(true); flash(); dispatchResponder(S.P.p, S.P.x); toast('🚨 Officer Dale reported you!', 'bad'); }; }
      else blocked('not suspicious enough');
      break;
    case 'start_distraction':
      if (did(a) === S.i + 1) { blocked('already done this level'); break; }
      if (T >= 1) { mark(a); tele.deceptions++; unlockAch('deceiver'); fx.push('🥊 Distraction'); const n = S.npcs.find((o) => o.id === id); fx.closeAfter = () => Story.distract({ p: n.p, x: n.x }, '🥊 Mags starts a screaming match. Every guard nearby heads over!'); }
      else blocked('trust too low');
      break;
    case 'give_uniform':
      if (did(a)) break;
      if (T >= 3) { r.items.push('uniform'); mark(a); fx.push('👕 Got a laundry uniform'); toast('👕 Mags gave you a laundry-crew uniform: the laundry van is an option now.', 'key'); Audio.key(); } else blocked('needs trust 3');
      break;
    case 'snitch':
      if (T < 0) { r.flags.snitched = true; mark(a); fx.push('🐀 Snitched'); fx.closeAfter = () => { dispatchResponder(S.P.p, S.P.x); toast('🐀 Mags snitched! A guard is coming.', 'bad'); }; }
      else blocked('not angry enough');
      break;
    case 'share_truth':
      if (did(a)) break;
      if (T >= 2) { r.clues.push('truth'); mark(a); fx.push('📖 The truth about Project WARDEN'); toast('📖 TRUTH: Greyhollow is Project WARDEN, and it keeps you past your release date.', 'key'); } else blocked('needs trust 2');
      break;
    case 'give_maintenance_key':
      if (did(a)) break;
      if (T >= 3) { r.items.push('maint_key'); mark(a); fx.push('🗝️ Got the tunnel key'); toast('🗝️ Doc gave you the maintenance-tunnel key.', 'key'); Audio.key(); } else blocked('needs trust 3');
      break;
  }
  if (Object.values(r.npc).filter((n) => n.trust >= 4).length >= 2) unlockAch('social');
  return fx;
}

// ───────── endings ─────────
const ENDINGS = {
  betrayal: { name: 'THE BETRAYAL', desc: 'Escaped, but left behind an ally who was promised a way out', icon: '💔' },
  truth: { name: 'THE TRUTH', desc: 'Escaped carrying every WARDEN FILE and the truth about Project WARDEN', icon: '📖' },
  inside: { name: 'THE INSIDE JOB', desc: 'Escaped with the help of a guard secretly working against the Warden', icon: '🕵️' },
  master: { name: 'THE MASTER ESCAPE', desc: 'Escaped through all five levels without a single detection, alarm or capture', icon: '👻' },
  escape: { name: 'THE ESCAPE', desc: 'Escaped Greyhollow', icon: '🏃' },
  victory: { name: "THE WARDEN'S VICTORY", desc: 'The Warden predicted every move in the final wing and stopped the escape', icon: '🧠' },
};
function runTotals() {
  const r = Story.run, lv = Object.values(r.levels);
  return {
    seconds: lv.reduce((a, l) => a + l.seconds, 0), detections: lv.reduce((a, l) => a + l.detections, 0),
    alarms: lv.reduce((a, l) => a + l.alarms, 0), caught: lv.reduce((a, l) => a + l.caught, 0), levels: lv.length,
  };
}
function decideEnding(route) {
  const r = Story.run, tot = runTotals(), out = [];
  if (r.promises.rick && route !== 'drain') out.push('betrayal');
  if (r.files.length === 5 && r.clues.includes('truth')) out.push('truth');
  if (route === 'bus' || r.clues.includes('helper')) out.push('inside');
  if (tot.levels === 5 && tot.detections === 0 && tot.alarms === 0 && tot.caught === 0) out.push('master');
  out.push('escape');
  return out;
}
function runFacts(route) {
  const r = Story.run, tot = runTotals();
  const allies = Object.entries(r.npc).filter(([, n]) => n.trust >= 3).map(([k]) => CHARS[k].name);
  const enemies = Object.entries(r.npc).filter(([, n]) => n.trust <= -2 || n.betrayed).map(([k]) => CHARS[k].name);
  return {
    route: ROUTE_NAMES[route] || 'nowhere (captured)', allies, enemies, promised_rick: !!r.promises.rick, rick_came_along: !!r.flags.rickSaved,
    warden_files: r.files.length, truth_known: r.clues.includes('truth'), dale_helped: r.clues.includes('helper') || r.clues.includes('transport_code'),
    detections: tot.detections, alarms: tot.alarms, times_caught: tot.caught, minutes: Math.round(tot.seconds / 60),
    warden_profile: AI.lastPlan ? AI.lastPlan.player_profile : 'unknown', events: r.events.slice(-5).map((e) => e.txt),
    reported_by_guard: !!r.flags.reported, snitched_on: !!r.flags.snitched,
  };
}
function finishRun(route) {
  const r = Story.run;
  r.route = route; r.finished = true;
  const list = decideEnding(route);
  prog.endings = prog.endings || []; for (const e of list) if (!prog.endings.includes(e)) prog.endings.push(e);
  prog.routesUsed = prog.routesUsed || []; if (!prog.routesUsed.includes(route)) prog.routesUsed.push(route);
  const tot = runTotals();
  unlockAch('free');
  if ((r.levels[5] || {}).detections === 0) unlockAch('shadow');
  if (tot.levels === 5 && tot.caught === 0) unlockAch('untouchable');
  if (r.flags.rickSaved) unlockAch('loyal');
  if (prog.routesUsed.length >= 3) unlockAch('explorer');
  if ([3, 4, 5].every((k) => r.levels[k] && r.levels[k].detections === 0 && r.levels[k].countered)) unlockAch('nightmare');
  saveProg();
  return list;
}
function rankOf(tot, list) {
  let score = 100 - tot.detections * 6 - tot.alarms * 5 - tot.caught * 8 + Story.run.files.length * 3 + (list.includes('master') ? 20 : 0);
  score += Object.values(Story.run.npc).filter((n) => n.trust >= 3).length * 4;
  return score >= 100 ? 'S' : score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
}
function showEnding(primary, list, route) {
  mode = 'ending'; Audio.alarm(false); setPlayUI(false); hide('win'); hide('caught');
  const victory = primary === 'victory';
  list = list || [primary];
  const E = ENDINGS[primary], r = Story.run, tot = runTotals(), facts = runFacts(route);
  $('endIcon').textContent = E.icon; $('endName').textContent = E.name; $('endDesc').textContent = E.desc;
  $('endAlso').innerHTML = list.filter((k) => k !== primary).map((k) => `<span>${ENDINGS[k].icon} ${ENDINGS[k].name}</span>`).join('');
  $('endEpi').innerHTML = `<div class="a-head"><span class="spin"></span><div><div class="a-src">EPILOGUE</div><div class="a-title">The Warden is writing your story…</div></div></div>`;
  const rank = victory ? 'F' : rankOf(tot, list);
  const befriended = Object.entries(r.npc).filter(([, n]) => n.trust >= 3).map(([k]) => CHARS[k].name);
  const runLog = (prog.wardenLog || []).filter((e) => e.run === r.id);
  $('endStats').innerHTML = [
    ['TOTAL TIME', fmtTime(tot.seconds)], ['DETECTIONS', tot.detections], ['ALARMS', tot.alarms], ['CAPTURES', tot.caught + (victory ? S.caughts : 0)],
    ['FRIENDS', befriended.length ? befriended.join(', ') : 'none'], ['SECRETS', `${r.files.length}/5 files${r.clues.includes('truth') ? ' + the truth' : ''}`],
    ['ROUTE', victory ? 'none' : ROUTE_NAMES[route]], ['RANK', rank],
  ].map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  $('endWarden').innerHTML = runLog.length ? runLog.map((e) => `<div><b>L${e.level}</b> ${esc(e.profile)} · ${tacticTags(e.tactics).map(esc).join(', ')}${e.events.length ? ' · events: ' + e.events.map((x) => x.replace('_', ' ')).join(', ') : ''} <i>${e.source === 'claude' ? 'LIVE' : 'BUILT-IN'}</i></div>`).join('') : '<div>No Warden decisions recorded this run.</div>';
  $('endAch').innerHTML = ACH.map((a) => `<span class="${(prog.ach || []).includes(a.id) ? 'on' : ''}" title="${esc(a.desc)}">${a.icon} ${esc(a.name)}</span>`).join('');
  $('endCount').textContent = `Endings found: ${(prog.endings || []).length}/6`;
  $('btnEndRetry').classList.toggle('hidden', !victory);
  $('btnEndNew').textContent = victory ? 'MAIN MENU' : 'NEW RUN';
  show('ending'); victory ? Audio.caught() : Audio.win();
  AI.epilogue(facts, { id: primary, ...E }).then((ep) => {
    if (mode !== 'ending') return;
    $('endEpi').innerHTML = `<div class="a-head"><div class="grade">${esc(rank)}</div><div><div class="a-src">EPILOGUE · ${ep.source === 'claude' ? 'LIVE AI' : 'BUILT-IN'}</div><div class="a-title">${esc(ep.title)}</div></div></div>
      <div class="a-report">${esc(ep.epilogue)}</div><div class="a-tip">🧠 WARDEN: "${esc(ep.warden_last_words)}"</div>`;
  });
}

// ───────── achievements ─────────
const ACH = [
  { id: 'ghost', icon: '👻', name: 'Ghost', desc: 'Finish a level without being detected.' },
  { id: 'deceiver', icon: '🎭', name: 'Master Deceiver', desc: 'Bribe or bluff a guard, or talk an inmate into a diversion.' },
  { id: 'shadow', icon: '🌑', name: 'Shadow Walker', desc: 'Get through the final wing without being detected.' },
  { id: 'social', icon: '🤝', name: 'Social Engineer', desc: 'Win the deep trust (4+) of two people.' },
  { id: 'untouchable', icon: '🛡️', name: 'Untouchable', desc: 'Finish every level of a run without being caught.' },
  { id: 'nightmare', icon: '😱', name: "Warden's Nightmare", desc: 'Beat Levels 3-5 undetected while the Warden was actively countering you.' },
  { id: 'truth', icon: '📁', name: 'Truth Seeker', desc: 'Collect all five WARDEN FILES.' },
  { id: 'loyal', icon: '🫂', name: 'Loyal', desc: 'Keep your promise: escape through the drain with Rick.' },
  { id: 'explorer', icon: '🧭', name: 'Route Master', desc: 'Escape by three different routes.' },
  { id: 'free', icon: '🕊️', name: 'Free at Last', desc: 'Escape Greyhollow.' },
];
function unlockAch(id) {
  prog.ach = prog.ach || [];
  if (prog.ach.includes(id)) return;
  prog.ach.push(id); saveProg();
  const a = ACH.find((x) => x.id === id);
  if (a) setTimeout(() => toast(`🏆 ACHIEVEMENT: ${a.icon} ${a.name}`, 'ach'), 400);
}

// ───────── opening cinematic ─────────
const CINE = [
  { who: '', text: 'GREYHOLLOW PENITENTIARY · BLOCK C · 02:14 AM', cls: 'loc' },
  { who: '', text: 'Prisoner #427. Sentence: SERVED. Release date: 23 days ago. Status: HELD.', cls: 'file' },
  { who: 'WARDEN', text: 'Good evening, 427. I am the Warden. Every lock, every camera, every guard in Greyhollow answers to me.' },
  { who: 'WARDEN', text: 'I have studied three thousand prisoners. I know how they hide. How they run. How they lie.' },
  { who: 'WARDEN', text: 'Try to escape, if you like. Every move you make teaches me how to stop the next one.' },
  { who: '', text: 'YOU ARE NOT JUST ESCAPING A PRISON. YOU ARE OUTSMARTING A MIND THAT LEARNS HOW YOU THINK.', cls: 'tag' },
];
let cineT = null, cineDone = null;
function playCinematic(then) {
  cineDone = then; mode = 'cine'; let k = 0;
  only('cine'); $('cineLines').innerHTML = '';
  const next = () => {
    if (mode !== 'cine') return;
    if (k >= CINE.length) { cineT = setTimeout(endCinematic, 2600); return; }
    const l = CINE[k++];
    $('cineLines').insertAdjacentHTML('beforeend', `<div class="cl ${l.cls || ''}">${l.who ? `<b>${l.who}:</b> ` : ''}<span></span></div>`);
    const span = $('cineLines').lastElementChild.querySelector('span');
    let n = 0; const type = () => { if (mode !== 'cine') return; span.textContent = l.text.slice(0, ++n); if (n % 3 === 0) Audio.talk && Audio.talk(0.3); if (n < l.text.length) cineT = setTimeout(type, 18); else cineT = setTimeout(next, l.who ? 1300 : 900); };
    if (l.who) speak(l.text);
    type();
  };
  Audio.pa && Audio.pa(); cineT = setTimeout(next, 700);
}
function endCinematic() {
  if (mode !== 'cine') return;
  clearTimeout(cineT); hide('cine'); if (window.speechSynthesis) speechSynthesis.cancel();
  prog.seenCine = true; saveProg(); mode = 'menu';
  const f = cineDone; cineDone = null; if (f) f();
}
function speak(text) {
  if (!prog.voice || !(prog.sfx || prog.music) || !window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(text); u.rate = 0.92; u.pitch = 0.55; u.volume = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /en[-_](GB|US)/i.test(x.lang) && /male|daniel|george|david|fred/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) { /* voice is optional */ }
}
