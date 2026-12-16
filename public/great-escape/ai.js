'use strict';
// The AI Warden (client side): talks to Claude through the game server (/api/warden),
// and falls back to a built-in rule-based warden when Claude isn't reachable.
const AI = {
  online: null,          // true = Claude reachable, false = built-in warden, null = unknown yet
  model: '',
  plans: {},             // level index -> plan (or a pending promise)
  lastPlan: null,

  async checkStatus() {
    try {
      const r = await fetch('/api/status');
      const j = await r.json();
      this.online = !!j.ai; this.model = j.model || '';
    } catch (e) { this.online = false; }
    return this.online;
  },

  async call(kind, payload, timeoutMs) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch('/api/warden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, payload }), signal: ctl.signal });
      const j = await r.json();
      if (!r.ok || !j.data) throw new Error(j.error ? j.error.message : 'no data');
      return j.data;
    } finally { clearTimeout(tm); }
  },

  // Ask for the plan for level i. Returns a promise that always resolves (falls back locally).
  requestPlan(i, tele) {
    if (this.plans[i] && !this.plans[i].stale) return this.plans[i].promise;
    const L = LEVELS[i];
    const hideKinds = [...new Set(L.hides.map((h) => h.k))];
    const payload = {
      levelNumber: i + 1, levelName: L.name, levelSub: L.sub,
      guardCount: L.guards.filter((g) => !g.sleep).length, cameraCount: L.cameras.length, hideKinds,
      telemetry: summarizeTelemetry(tele),
    };
    const entry = { stale: false };
    entry.promise = (async () => {
      if (this.online === false) return localPlan(i, tele, hideKinds);
      try {
        const d = await this.call('plan', payload, 45000);
        return { ...clampPlan(d, hideKinds), source: 'claude' };
      } catch (e) {
        console.warn('Warden plan fell back to built-in:', e.message);
        return localPlan(i, tele, hideKinds);
      }
    })();
    this.plans[i] = entry;
    return entry.promise;
  },
  invalidate() { for (const k in this.plans) this.plans[k].stale = true; },

  async debrief(i, stats, tactics) {
    const payload = { levelNumber: i + 1, levelName: LEVELS[i].name, stats, tactics };
    if (this.online === false) return localDebrief(stats);
    try { return { ...(await this.call('debrief', payload, 40000)), source: 'claude' }; }
    catch (e) { console.warn('Warden debrief fell back to built-in:', e.message); return localDebrief(stats); }
  },
};

const NEUTRAL_TACTICS = { guard_speed: 1, vision: 1, reaction: 1, camera_speed: 1, inspect_hide_kind: 'none', lookback: false };
const DEFAULT_RADIO = {
  suspicious: ['Huh? Who goes there?', 'Did that shadow just move?', 'I heard something…'],
  chase: ['STOP RIGHT THERE!', 'Prisoner loose! Get him!', 'You\'re not getting away!'],
  lost: ['Must have been a rat.', 'Lost him… the Warden won\'t like this.', 'Nothing here. Back to patrol.'],
  alarm: ['Camera alert! All units!', 'ALARM! Lock it down!'],
  idle: ['Another night shift…', 'Who ate my donut?', 'Quiet tonight. Too quiet.'],
  inspect: ['Warden says check these. Ugh.', 'Anyone in here? Come out!'],
};
const r2 = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
function clampPlan(d, hideKinds) {
  const t = d.tactics || {};
  const radio = {};
  for (const k in DEFAULT_RADIO) radio[k] = (d.radio && Array.isArray(d.radio[k]) && d.radio[k].length) ? d.radio[k].map((s) => String(s).slice(0, 64)) : DEFAULT_RADIO[k];
  return {
    player_profile: String(d.player_profile || 'Unknown Prisoner').slice(0, 40),
    warden_briefing: String(d.warden_briefing || '').slice(0, 220),
    reasoning: String(d.reasoning || '').slice(0, 200),
    tactics: {
      guard_speed: r2(t.guard_speed, 0.9, 1.3, 1), vision: r2(t.vision, 0.95, 1.08, 1), reaction: r2(t.reaction, 0.85, 1.35, 1),
      camera_speed: r2(t.camera_speed, 0.9, 1.35, 1),
      inspect_hide_kind: hideKinds.includes(t.inspect_hide_kind) ? t.inspect_hide_kind : 'none', lookback: !!t.lookback,
    },
    radio,
  };
}

// ── telemetry ──
function newTelemetry() { return { hides: {}, caught: { guard: 0, camera: 0, inspected: 0 }, alarms: 0, idle: 0, moving: 0, follows: 0, levels: [] }; }
function summarizeTelemetry(t) {
  if (!t) return {};
  const total = t.idle + t.moving;
  return {
    hides: t.hides, caught: t.caught, alarms_triggered: t.alarms,
    idle_ratio: total > 5 ? +(t.idle / total).toFixed(2) : null,
    follows_guards: t.follows,
    levels: t.levels.slice(-6),
  };
}

// ── built-in warden (rules) ──
function favouriteHide(t, hideKinds) {
  let best = 'none', n = 1;
  for (const k of hideKinds) if ((t.hides[k] || 0) > n) { best = k; n = t.hides[k]; }
  return best;
}
const PROFILES = {
  locker: 'The Locker Lurker', crate: 'The Box Ninja', plant: 'The Potted Spy', shadow: 'The Shadow', barrel: 'The Barrel Rider',
};
function localPlan(i, t, hideKinds) {
  t = t || newTelemetry();
  const fav = favouriteHide(t, hideKinds);
  const total = t.idle + t.moving, idle = total > 5 ? t.idle / total : 0.5;
  const rusher = idle < 0.25, patient = idle > 0.55;
  const tactics = { ...NEUTRAL_TACTICS };
  let profile = 'New Arrival', brief = 'Welcome, prisoner 427. My guards are watching. Behave.', why = 'No data yet, so guards use standard tactics.';
  if (fav !== 'none') {
    tactics.inspect_hide_kind = fav; profile = PROFILES[fav];
    brief = `You love hiding in ${fav === 'shadow' ? 'the shadows' : fav + 's'}, 427. My guards will be checking every one.`;
    why = `Player hides in ${fav}s most, so guards now search them.`;
  }
  if (rusher) { tactics.reaction = 1.2; profile = fav === 'none' ? 'The Sprinter' : profile; why += ' Player rushes, so guards react faster.'; }
  if (patient) { tactics.guard_speed = 1.15; why += ' Player waits a lot, so guards patrol faster.'; }
  if (t.follows >= 3) { tactics.lookback = true; why += ' Player tails guards, so they glance back.'; }
  if (t.caught.camera > t.caught.guard) tactics.camera_speed = 1.15;
  return { player_profile: profile, warden_briefing: brief, reasoning: why.trim(), tactics, radio: DEFAULT_RADIO, source: 'local' };
}
function localDebrief(s) {
  const grade = s.detections === 0 && s.caught === 0 ? (s.seconds < 120 ? 'S' : 'A') : s.detections <= 2 ? 'B' : s.caught <= 2 ? 'C' : 'D';
  const report = {
    S: 'Not a single guard saw you. I am… impressed. Disturbingly impressed.',
    A: 'Clean work, 427. Slow, but clean. My guards are being retrained as we speak.',
    B: 'You were spotted, and still you slipped away. Lucky. Luck runs out.',
    C: 'My guards had you more than once. Next time they will not let go.',
    D: 'You stumbled out like a marching band. Shameful. And yet… out.',
  }[grade];
  const tip = s.detections > 0 ? 'Wait for a guard to walk past your hiding spot before you move.' : 'Try a faster route next time: speed counts too.';
  return { grade, title: grade === 'S' ? 'Ghost of the Cell Block' : 'Another Escape', report, tip, source: 'local' };
}
