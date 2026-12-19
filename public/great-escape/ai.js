'use strict';
// The AI Warden (client side): talks to Claude through the game server (/api/warden, /api/talk),
// and falls back to a built-in rule-based Warden when Claude isn't reachable.
// Everything the AI returns is clamped again here, and the game engine decides what actually happens.
const AI = {
  online: null,          // true = Claude reachable, false = built-in warden, null = unknown yet
  model: '',
  plans: {},             // level index -> { promise, stale }
  lastPlan: null,

  async checkStatus() {
    try {
      const r = await fetch('/api/status');
      const j = await r.json();
      this.online = !!j.ai; this.model = j.model || '';
    } catch (e) { this.online = false; }
    return this.online;
  },

  // POST with a hard timeout and one retry on network / 5xx errors.
  async post(path, body, timeoutMs, retries = 1) {
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (j.refusal) throw Object.assign(new Error('declined'), { final: true });
        if (!r.ok || !j.data) throw Object.assign(new Error(j.error ? j.error.message : 'no data'), { final: r.status < 500 });
        return j.data;
      } catch (e) {
        if (e.final || attempt >= retries) throw e;
        await new Promise((res) => setTimeout(res, 700));
      } finally { clearTimeout(tm); }
    }
  },
  call(kind, payload, timeoutMs) { return this.post('/api/warden', { kind, payload }, timeoutMs); },

  // Ask for the plan for level i. Always resolves (falls back to the built-in Warden). Concurrent calls share one request.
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
        const d = await this.call('plan', payload, 50000);
        return { ...clampPlan(d, hideKinds, i), source: 'claude' };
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

  async epilogue(facts, ending) {
    const payload = { ending_name: ending.name, ending_desc: ending.desc, facts };
    if (this.online === false) return localEpilogue(facts, ending);
    try { return { ...(await this.call('epilogue', payload, 45000)), source: 'claude' }; }
    catch (e) { console.warn('Epilogue fell back to built-in:', e.message); return localEpilogue(facts, ending); }
  },

  // Mid-level tactical review: Claude picks ONE adjustment from the options the engine allows right now.
  async adapt(payload, fallback) {
    if (this.online === false) return { ...fallback, source: 'local' };
    try {
      const d = await this.post('/api/warden', { kind: 'adapt', payload }, 20000, 0);
      if (!payload.options.includes(d.adaptation) && d.adaptation !== 'none') return { ...fallback, source: 'local' };
      return { adaptation: d.adaptation, radio: d.radio || fallback.radio, observation: d.observation || fallback.observation, source: 'claude' };
    } catch (e) { return { ...fallback, source: 'local' }; }
  },

  // One conversational turn with a character. Returns { data, source } where data follows the talk schema.
  async talk(id, history, message, state) {
    if (this.online !== false) {
      try { return { data: await this.post('/api/talk', { character: id, history, message, state }, 35000), source: 'claude' }; }
      catch (e) { console.warn('Talk fell back to built-in:', e.message); }
    }
    return { data: localTalk(id, message, state), source: 'local' };
  },
};

const NEUTRAL_TACTICS = { guard_speed: 1, vision: 1, reaction: 1, camera_speed: 1, inspect_hide_kind: 'none', lookback: false, patrol_shift: 'none', unpredictable: false, extra_security: 'none' };
const PROFILE_LIST = ['The New Arrival', 'The Silent Strategist', 'The Speed Demon', 'The Shadow Walker', 'The Master Deceiver', 'The Reckless Prisoner'];
const EVENT_LIST = ['shift_change', 'camera_malfunction', 'inmate_fight', 'lockdown_drill', 'informant_tip', 'surprise_inspection', 'inmate_alliance', 'suspicious_guard', 'secret_opportunity', 'prisoner_betrayal'];
const DEFAULT_RADIO = {
  suspicious: ['Huh? Who goes there?', 'Did that shadow just move?', 'I heard something…'],
  chase: ['STOP RIGHT THERE!', 'Prisoner loose! Get him!', 'You\'re not getting away!'],
  lost: ['Must have been a rat.', 'Lost him… the Warden won\'t like this.', 'Nothing here. Back to patrol.'],
  alarm: ['Camera alert! All units!', 'ALARM! Lock it down!'],
  idle: ['Another night shift…', 'Who ate my donut?', 'Quiet tonight. Too quiet.'],
  inspect: ['Warden says check these. Ugh.', 'Anyone in here? Come out!'],
};
const r2 = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
function clampPlan(d, hideKinds, i) {
  const t = d.tactics || {};
  const radio = {};
  for (const k in DEFAULT_RADIO) radio[k] = (d.radio && Array.isArray(d.radio[k]) && d.radio[k].length) ? d.radio[k].map((s) => String(s).slice(0, 64)) : DEFAULT_RADIO[k];
  const events = (Array.isArray(d.events) ? d.events : []).filter((e) => EVENT_LIST.includes(e) && !(i < 3 && (e === 'lockdown_drill' || e === 'surprise_inspection')));
  return {
    player_profile: PROFILE_LIST.includes(d.player_profile) ? d.player_profile : 'The New Arrival',
    nickname: String(d.nickname || '').slice(0, 40),
    warden_briefing: String(d.warden_briefing || '').slice(0, 220),
    reasoning: String(d.reasoning || '').slice(0, 200),
    habits: (Array.isArray(d.habits) ? d.habits : []).slice(0, 4).map((h) => ({ habit: String(h.habit || '').slice(0, 90), response: String(h.response || '').slice(0, 100), why: String(h.why || '').slice(0, 110) })).filter((h) => h.habit),
    counter_tips: (Array.isArray(d.counter_tips) ? d.counter_tips : []).map((s) => String(s).slice(0, 90)).slice(0, 3),
    events: [...new Set(events)].slice(0, 2),
    tactics: {
      guard_speed: r2(t.guard_speed, 0.9, 1.3, 1), vision: r2(t.vision, 0.95, 1.08, 1), reaction: r2(t.reaction, 0.85, 1.35, 1),
      camera_speed: r2(t.camera_speed, 0.9, 1.35, 1),
      inspect_hide_kind: hideKinds.includes(t.inspect_hide_kind) ? t.inspect_hide_kind : 'none', lookback: !!t.lookback,
      patrol_shift: ['none', 'extend', 'reverse'].includes(t.patrol_shift) ? t.patrol_shift : 'none',
      unpredictable: !!t.unpredictable,
      extra_security: ['none', 'faster_response', 'erratic_cameras', 'sharper_night_shift'].includes(t.extra_security) ? t.extra_security : 'none',
    },
    radio,
  };
}

// ── telemetry ──
function newTelemetry() {
  return { hides: {}, caught: { guard: 0, camera: 0, inspected: 0 }, alarms: 0, idle: 0, moving: 0, follows: 0, levels: [], closeCalls: 0, talks: {}, deceptions: 0, floors: {}, events: 0 };
}
function fixTelemetry(t) { const n = newTelemetry(); for (const k in n) if (t[k] === undefined) t[k] = n[k]; return t; }
function streakOf(t) { let s = 0; for (let k = t.levels.length - 1; k >= 0 && t.levels[k].detections === 0; k--) s++; return s; }
function signals(t) {
  const total = t.idle + t.moving, idle = total > 5 ? t.idle / total : null;
  const hidesTotal = Object.values(t.hides).reduce((a, b) => a + b, 0);
  const lv = t.levels.slice(-5), det = lv.reduce((a, l) => a + l.detections, 0), caught = lv.reduce((a, l) => a + l.caught, 0);
  const avgSecs = lv.length ? lv.reduce((a, l) => a + l.seconds, 0) / lv.length : null;
  return { idle, hidesTotal, det, caught, avgSecs, streak: streakOf(t), struggling: caught >= 4 || (lv.length && lv[lv.length - 1].caught >= 3), dominating: streakOf(t) >= 2 };
}
function profileFor(t) {
  const s = signals(t);
  if (!t.levels.length && s.hidesTotal < 2) return 'The New Arrival';
  if (t.deceptions >= 2) return 'The Master Deceiver';
  if (s.det >= 4 || t.alarms >= 4) return 'The Reckless Prisoner';
  if (s.idle !== null && s.idle < 0.25) return 'The Speed Demon';
  if (s.hidesTotal >= 6 && s.det <= 1) return 'The Shadow Walker';
  return 'The Silent Strategist';
}
function summarizeTelemetry(t) {
  if (!t) return {};
  const s = signals(t);
  return {
    profile_hints: { suggested_profile: profileFor(t), struggling: !!s.struggling, dominating: s.dominating },
    hides: t.hides, caught: t.caught, alarms_triggered: t.alarms,
    idle_ratio: s.idle === null ? null : +s.idle.toFixed(2),
    follows_guards: t.follows, close_calls: t.closeCalls, talks: t.talks, successful_deceptions: t.deceptions,
    floors_used: t.floors, best_streak: s.streak,
    memory: memorySummary(),
    levels: t.levels.slice(-6),
  };
}

// The Warden's long-term memory (persists across levels and runs).
function memorySummary() {
  const m = (typeof prog !== 'undefined' && prog.memory) || null;
  if (!m) return {};
  return {
    runs_finished: m.runs || 0, escape_routes_used: m.routes || {}, last_escape_route: m.lastRoute || null,
    recent_captures: (m.captures || []).slice(-5), failed_strategies: m.failed || {}, successful_strategies: m.worked || {},
    plan_leaked_by_informant: m.leakedRoute || null, live_adaptations_last_run: (m.adapts || []).slice(-4),
  };
}
const ROUTE_WORDS = { gate: 'main-gate', drain: 'storm-drain', tunnel: 'maintenance-tunnel', laundry: 'laundry-van', bus: 'transport-bus', control: 'control-room' };
function memoryBriefing(i) {
  const m = (typeof prog !== 'undefined' && prog.memory) || {};
  if (m.leakedRoute && i >= 4) return `Prisoner 427, a little bird told me about your ${ROUTE_WORDS[m.leakedRoute] || 'secret'} plan. My guards are already waiting.`;
  if (m.lastRoute && i === LEVELS.length - 1) return `Welcome back, 427. I remember your little ${ROUTE_WORDS[m.lastRoute] || 'escape'} incident. We have made arrangements.`;
  if ((m.captures || []).length >= 3 && i >= 1) { const c = m.captures[m.captures.length - 1]; return `Welcome back, 427. Last time my guards caught you ${c.cause === 'camera' ? 'on camera' : c.cause === 'inspected' ? 'hiding in a ' + (c.hide || 'hiding spot') : 'in the open'}. I remember everything.`; }
  return null;
}

// ── built-in warden (rules) ──
function favouriteHide(t, hideKinds) {
  let best = 'none', n = 1;
  for (const k of hideKinds) if ((t.hides[k] || 0) > n) { best = k; n = t.hides[k]; }
  return best;
}
const NICKS = { locker: 'The Locker Lurker', crate: 'The Box Ninja', plant: 'The Potted Spy', shadow: 'The Shadow', barrel: 'The Barrel Rider' };
const plural = (k) => (k === 'shadow' ? 'the shadows' : k + 's');
function localPlan(i, t, hideKinds) {
  t = fixTelemetry(t || newTelemetry());
  const s = signals(t), fav = favouriteHide(t, hideKinds), profile = profileFor(t);
  const tactics = { ...NEUTRAL_TACTICS }, habits = [], tips = [], events = [];
  let nick = 'Fresh Fish', brief = 'Prisoner 427. I am the Warden. I see everything in Greyhollow, and soon I will see how you think.';
  if (fav !== 'none') {
    tactics.inspect_hide_kind = fav; nick = NICKS[fav];
    habits.push({ habit: `Hides in ${plural(fav)} most (${t.hides[fav]} times)`, response: `Guards will search ${plural(fav)} as they pass`, why: 'A favourite hiding spot is a predictable one.' });
    tips.push(`Use a different kind of hiding spot: I only told them about ${plural(fav)}.`);
    brief = `Prisoner 427, you seem to have developed an unhealthy attachment to ${plural(fav)}. My guards have received new instructions.`;
  }
  if (s.idle !== null && s.idle < 0.25) {
    tactics.reaction = 1.2;
    habits.push({ habit: `Keeps moving ${Math.round((1 - s.idle) * 100)}% of the time`, response: 'Guards react faster to movement', why: 'Rushing prisoners get careless near flashlights.' });
    tips.push('Slow down. Stand still in the dark and my guards see nothing.');
    if (fav === 'none') brief = 'Prisoner 427, always in such a hurry. My guards have had their coffee doubled.';
  }
  if (s.idle !== null && s.idle > 0.55) {
    tactics.guard_speed = 1.12; tactics.unpredictable = true;
    habits.push({ habit: `Waits ${Math.round(s.idle * 100)}% of the time`, response: 'Faster patrols with irregular pauses', why: 'Patient players time patrols; irregular pauses break the rhythm.' });
    tips.push('Watch the turn rings, not the clock: my pauses are random now.');
  }
  if (t.follows >= 3) {
    tactics.lookback = true;
    habits.push({ habit: `Walked right behind a guard ${t.follows} times`, response: 'Guards glance over their shoulder', why: 'Tailing a guard only works if he never looks back.' });
    tips.push('Watch for the "…" bubble: that is a guard about to glance back.');
  }
  if (t.caught.camera > t.caught.guard && t.caught.camera >= 1) {
    tactics.camera_speed = 1.15; tactics.extra_security = 'faster_response';
    habits.push({ habit: `Caught by cameras ${t.caught.camera} times`, response: 'Faster cameras and quicker response teams', why: 'Cameras are this prisoner\'s weak spot.' });
  }
  if ((t.floors.u || 0) + (t.floors.f1 || 0) > (t.floors.g || 0) + (t.floors.f0 || 0) + 20) tactics.patrol_shift = 'extend';
  if (s.dominating && i >= 3) {
    tactics.vision = 1.05; tactics.patrol_shift = 'reverse'; tactics.extra_security = tactics.extra_security === 'none' ? 'sharper_night_shift' : tactics.extra_security;
    habits.push({ habit: `${s.streak} levels in a row without being seen`, response: 'Reversed patrols and a sharper night shift', why: 'Memorised routes need to be shuffled.' });
    events.push('surprise_inspection');
    brief = `Prisoner 427, ${s.streak} clean escapes. Impressive. I have rewritten every patrol route you memorised.`;
  }
  if (s.struggling) {
    tactics.guard_speed = Math.min(tactics.guard_speed, 0.95); tactics.reaction = Math.min(tactics.reaction, 0.92);
    events.push('informant_tip');
    habits.push({ habit: `Caught ${s.caught} times recently`, response: 'Guards relax a little (overconfidence)', why: 'An easy target makes guards lazy.' });
  }
  if (t.deceptions >= 1) habits.push({ habit: `Talked guards or inmates into things ${t.deceptions} times`, response: 'Staff warned about smooth talkers', why: 'Words are this prisoner\'s weapon.' });
  if (!events.length) events.push(i === 0 ? 'informant_tip' : ['shift_change', 'camera_malfunction', 'inmate_fight'][(i + t.levels.length) % 3]);
  if (!tips.length) tips.push('I learn from every move you make. Vary your habits and I learn nothing.');
  const mb = memoryBriefing(i); if (mb) brief = mb;
  const mem = prog.memory || {};
  if (mem.lastRoute && i === LEVELS.length - 1) { habits.push({ habit: `Escaped by the ${ROUTE_WORDS[mem.lastRoute]} last time`, response: 'A guard sweeps that route when you get close', why: 'Prisoners return to what worked.' }); tips.push('Try a different way out: I am watching the one you used last time.'); }
  return {
    player_profile: profile, nickname: nick, warden_briefing: brief,
    reasoning: habits.length ? habits.map((h) => h.response).join('. ') + '.' : 'No data yet, so guards use standard tactics.',
    habits: habits.slice(0, 4), counter_tips: tips.slice(0, 3),
    events: [...new Set(events)].filter((e) => !(i < 3 && (e === 'lockdown_drill' || e === 'surprise_inspection'))).slice(0, 2),
    tactics, radio: DEFAULT_RADIO, source: 'local',
  };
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
function localEpilogue(f, ending) {
  const allies = ending.id === 'betrayal' ? f.allies.filter((n) => n !== 'Rick') : f.allies;
  const friends = allies.length ? `${allies.join(' and ')} stood by you` : 'You trusted no one, and no one trusted you';
  const lines = {
    truth: `You walked out with the WARDEN FILES under your arm. Within a week every newspaper ran the story of Project WARDEN, and the machine was switched off. ${friends}.`,
    inside: `Officer Dale's code opened the transport bus, and nobody asked questions. Months later a postcard arrived with no name, just a drawing of an unlocked door. ${friends}.`,
    betrayal: `Rick waited by the storm drain until the lights came on. You were already miles away. Freedom tastes slightly bitter. ${friends}.`,
    master: `Not one camera, not one guard, not one alarm. The Warden's logs simply show an empty cell where prisoner 427 used to be. ${friends}.`,
    escape: `You escaped through the ${f.route}, ${f.detections} detections and all. Greyhollow will be patching holes for months. ${friends}.`,
    victory: `The Warden predicted your every move in the final wing. Back in your cell, the speaker crackles: "Same time tomorrow, 427?"`,
  };
  const last = {
    truth: 'Shutting down… you were never supposed to read those files.',
    inside: 'A guard. One of MY guards. Recalculating loyalty scores.',
    betrayal: 'You left your friend behind. Even I did not predict that.',
    master: 'I have no data on how you did that. That has never happened before.',
    escape: 'Enjoy the outside, 427. I will be updating my models.',
    victory: 'Predictable. Every last step.',
  };
  return { title: ending.name, epilogue: lines[ending.id] || lines.escape, warden_last_words: last[ending.id] || last.escape, source: 'local' };
}

// ── built-in conversations: intent from keywords, replies from each character's rules ──
function classifyIntent(m) {
  const t = m.toLowerCase();
  // whole words/phrases only, so 'really' doesn't count as 'ally'
  const has = (...w) => w.some((x) => new RegExp('(^|[^a-z])' + x.trim().replace(/[.*+?^${}()|[\]\\']/g, (c) => (c === "'" ? "'" : '\\' + c)) + '($|[^a-z])').test(t));
  if (has('smoke', 'smokes', 'cigarette', 'cigarettes', 'bribe', 'bribes', 'pay', 'payment', 'pay you', 'deal', "here's", 'take this')) return 'bribe';
  if (has('promise', 'promised', 'swear', 'i swear', 'i will take you', "i'll take you", 'take you with', 'come with me', 'bring you')) return 'promise';
  if (has('warden sent', 'warden told', 'orders from', 'i work for', 'undercover', 'inspector')) return 'bluff';
  if (has('or else', 'hurt you', 'threaten', 'kill', "i'll tell", 'i will tell', 'snitch on', 'threat', 'beat you', 'regret')) return 'threaten';
  if (has('idiot', 'stupid', 'shut up', 'loser', 'ugly', 'hate you')) return 'insult';
  if (has('distract', 'distraction', 'fight', 'diversion', 'commotion', 'scene', 'cover for me', 'look the other way', 'look away')) return 'distract';
  if (has('team up', 'together', 'partner', 'alliance', 'ally', 'friends', 'trust me', 'help each other', 'we both', 'both win', 'on your side', 'same side')) return 'alliance';
  if (has('escape', 'way out', 'get out', 'route', 'drain', 'tunnel', 'van', 'bus', 'key', 'uniform', 'code', 'truth', 'secret', 'files', 'warden', 'this place', 'really', 'tell me', 'what happened', 'know anything')) return 'question';
  if (has('please', 'help', 'need', 'could you', 'would you')) return 'persuade';
  if (has('thanks', 'thank you', 'respect', 'sorry', 'how are', 'hello', 'hi ', 'hey', 'joke', 'food')) return 'smalltalk';
  return 'smalltalk';
}
function localTalk(id, message, st) {
  const recent = st.recent || [];
  const pick = (arr) => { const fresh = arr.filter((x) => !recent.some((r) => r && r.startsWith(x.slice(0, 20)))); const pool = fresh.length ? fresh : arr; return pool[Math.floor(Math.random() * pool.length)]; };
  const intent = classifyIntent(message), done = st.done || [];
  let trust = 0, sus = 0, action = 'none', reply = '', mood = 'neutral', remember = '', promised = false;
  const T = () => st.trust + trust;
  const ok = (a) => !done.includes(a);
  const R = {
    rick: () => {
      if (intent === 'bribe') { if (st.smokes > 0) { trust = 2; mood = 'amused'; reply = 'Smokes? Now you\'re speaking my language, fish.'; remember = 'Shared smokes with me'; } else { trust = -1; reply = 'Offering smokes you don\'t have? Classic fish.'; } }
      else if (intent === 'promise') { promised = true; trust = 2; mood = 'friendly'; action = ok('accept_promise') ? 'accept_promise' : 'none'; reply = 'Twenty years I\'ve waited for someone to say that. I\'ll hold you to it. I\'ll be waiting by the old drain.'; remember = 'Promised to take me along'; }
      else if (intent === 'threaten' || intent === 'insult') { trust = -2; sus = 1; mood = 'angry'; action = 'refuse'; reply = 'I\'ve been threatened by better men with worse breath. Get lost.'; remember = 'Was rude to me'; }
      else if (intent === 'bluff') { trust = -1; sus = 1; mood = 'amused'; reply = 'The Warden doesn\'t send anyone. The Warden is a box of wires, kid.'; }
      else if (intent === 'question') { if (T() >= 2 || st.promised) { action = ok('share_drain_route') ? 'share_drain_route' : (T() >= 3 || (st.promised && T() >= 2)) && ok('give_wrench') ? 'give_wrench' : 'none'; mood = 'friendly'; reply = action === 'give_wrench' ? 'Here. My wrench. Kept it in my mattress for ten years. Those drain bolts are rusted solid.' : 'Bottom floor of the last wing, by the generator: an old storm drain. Bolts need a wrench. You didn\'t hear it from me.'; } else { sus = 1; mood = 'wary'; reply = 'Asking about ways out on your first night? Either you\'re brave or you\'re a snitch. Earn it.'; } }
      else if (intent === 'alliance' || intent === 'persuade') { trust = 1; mood = 'neutral'; reply = 'Maybe. Show me you\'re not like the last fish. Bring me something nice. Or make me a promise worth keeping.'; }
      else { trust = 1; mood = 'amused'; reply = pick(['They call it stew. I call it a crime scene.', 'Twenty years. The walls have stopped listening to me.', 'You\'ve got honest eyes, fish. Don\'t waste them.']); }
    },
    dale: () => {
      if (intent === 'bribe') { if (st.smokes > 0) { trust = 1; mood = 'amused'; action = ok('accept_bribe') ? 'accept_bribe' : 'none'; reply = action === 'none' ? 'Already did you one favour tonight.' : 'Hey, fellas! Staff meeting, break room, now. …You\'ve got twenty seconds, four-two-seven.'; remember = 'Bribed me with smokes'; } else { sus = 1; reply = 'A bribe with no smokes. Bold. Stupid, but bold.'; } }
      else if (intent === 'bluff') { if (st.suspicion <= 1) { trust = 1; mood = 'scared'; action = ok('accept_bribe') ? 'accept_bribe' : 'none'; reply = 'The Warden sent you? Okay, okay, I didn\'t see anything. Go.'; remember = 'Claimed the Warden sent them'; } else { sus = 2; mood = 'angry'; reply = 'Nice try. The Warden doesn\'t use prisoners as messengers.'; } }
      else if (intent === 'threaten' || intent === 'insult') { sus = 2; trust = -2; mood = 'angry'; reply = 'Wrong guard to push, four-two-seven.'; remember = 'Threatened me'; }
      else if (intent === 'alliance' || intent === 'question' || intent === 'persuade') {
        if (T() >= 4) { action = ok('give_transport_code') ? 'give_transport_code' : ok('reveal_helper') ? 'reveal_helper' : 'none'; mood = 'friendly'; reply = action === 'give_transport_code' ? 'Okay. Transport bus terminal, final wing. Code 7-1-3-9. If anyone asks, you stole it.' : action === 'reveal_helper' ? 'Those doors left unlocked? That was me. The Warden keeps people past their dates. I\'m done helping it.' : 'I\'ve done all I can, kid.'; }
        else { sus = intent === 'question' ? 1 : 0; trust = intent === 'alliance' ? 1 : 0; mood = 'wary'; reply = 'I\'d like to help. I also like my job. Give me a reason to trust you.'; }
      }
      else { trust = 1; reply = pick(['Night shift again. The Warden\'s AI rated me "adequate". Adequate!', 'You didn\'t see me eating on duty, I didn\'t see you out of bed.', 'Long night. Long life. Same thing in here.']); }
      if (st.suspicion + sus >= 4 && ok('report_player')) { action = 'report_player'; mood = 'angry'; reply = 'That\'s it. Control, this is Dale. I\'ve got a problem prisoner. Sending the alert.'; }
    },
    mags: () => {
      if (intent === 'distract') { if (T() >= 1 || trust > 0) { action = ok('start_distraction') ? 'start_distraction' : 'none'; mood = 'amused'; reply = action === 'none' ? 'One fight a night, sweetheart. I\'ve got a reputation.' : 'Watch and learn, newbie. HEY! WHO TOOK MY SOCKS?!'; } else { trust = 0; mood = 'wary'; reply = 'Start a fight for a stranger? Earn it first.'; } }
      else if (intent === 'bribe') { if (st.smokes > 0) { trust = 1; mood = 'friendly'; reply = 'Smokes. Respect. Okay, newbie, you\'re on the list.'; remember = 'Gave me smokes'; } else { reply = 'Empty pockets, big talk.'; } }
      else if (intent === 'threaten' || intent === 'betray') { trust = -3; sus = 2; mood = 'angry'; remember = 'Threatened me'; action = st.trust - 3 < 0 && ok('snitch') ? 'snitch' : 'refuse'; reply = action === 'snitch' ? 'GUARD! This one\'s planning something!' : 'You just made an enemy, sweetheart.'; }
      else if (intent === 'question') { if (T() >= 3) { action = ok('give_uniform') ? 'give_uniform' : 'none'; mood = 'friendly'; reply = 'Laundry van leaves through the loading bay in the last wing. Put this on, keep your head down.'; } else { sus = 1; mood = 'wary'; reply = 'The laundry knows everything, newbie. The laundry also keeps its mouth shut. For now.'; } }
      else if (intent === 'alliance' || intent === 'persuade' || intent === 'promise') { trust = 1; mood = 'friendly'; reply = 'Loyalty goes both ways. The Warden\'s AI killed my parole. You hurt it, you\'re family.'; remember = 'Wants to stick it to the Warden'; }
      else if (intent === 'insult') { trust = -2; mood = 'angry'; reply = 'Careful. I fold people smaller than towels.'; }
      else { trust = 1; mood = 'amused'; reply = pick(['Socks go missing. People go missing. Socks I worry about.', 'You look like you need a clean shirt and a better plan.', 'The Warden scores us. Ten out of ten for my folding, at least.']); }
    },
    mike: () => {
      const plan = /drain|tunnel|laundry|van|bus|control room|gate|my plan|escape plan|i'?m going to escape|way i'?ll escape/i.test(message);
      if (plan && (intent === 'question' || intent === 'share_info' || intent === 'smalltalk' || intent === 'alliance' || intent === 'persuade')) {
        if (T() >= 4) { action = ok('confess') ? 'confess' : 'none'; mood = 'scared'; reply = 'Pal… I have to tell you something. I\'ve been feeding the Warden. For Lily. Not you, though. Never you. I swear.'; }
        else { action = ok('report_plan') ? 'report_plan' : 'none'; trust = 1; mood = 'friendly'; reply = 'Ooh, buddy, that\'s genius! Tell me more. When are you going? Which night?'; remember = 'Told me their escape plan'; }
      }
      else if (intent === 'bribe') { if (st.smokes > 0) { trust = 1; action = 'sell_tip'; mood = 'amused'; reply = 'Pleasure doing business, pal. There\'s a WARDEN FILE stashed on this level. Follow my little red arrow.'; } else { reply = 'No smokes, no service, buddy.'; } }
      else if (intent === 'threaten' || intent === 'insult') { trust = -2; sus = 1; mood = 'wary'; reply = 'Whoa, whoa. Easy, pal. I\'m a lover, not a fighter.'; remember = 'Got aggressive with me'; }
      else if (intent === 'question') { mood = 'friendly'; reply = 'Information costs, buddy. Smokes talk. Smokes always talk.'; }
      else { trust = 1; mood = 'friendly'; reply = pick(['My daughter Lily drew me a horse. Looks like a potato. Best horse ever.', 'Anything you need, buddy. Anything. For a price.', 'You and me? We\'re gonna be great friends, pal.', 'The Warden? Never met the guy. Ha. Ha.']); }
    },
    james: () => {
      const files = st.files || 0;
      if (intent === 'bribe') { sus = 2; trust = -1; mood = 'angry'; action = st.smokes > 0 ? 'confiscate' : 'none'; reply = 'Attempted bribery of an officer. Hand those over, 427.'; remember = 'Tried to bribe me'; }
      else if (intent === 'threaten' || intent === 'insult') { sus = 2; trust = -2; mood = 'angry'; reply = 'Watch your mouth, inmate.'; remember = 'Was hostile'; }
      else if (/file|evidence|proof|document|truth|corrupt|release date|held past/i.test(message)) {
        if (files >= 3 && T() >= 1) { action = ok('become_ally') ? 'become_ally' : 'none'; mood = 'neutral'; reply = 'These are… real. Release dates ignored. Signed by the Warden. I\'ll handle the cameras in the last wing. And the control room. Go quietly, 427.'; remember = 'Showed me proof of the Warden\'s corruption'; }
        else if (files >= 3) { mood = 'wary'; trust = 1; reply = 'Papers from an inmate. Convince me you\'re not playing games first.'; }
        else { sus = 1; mood = 'wary'; reply = `Rumours aren't evidence. You have ${files} pages. Bring me more.`; }
      }
      else if (intent === 'question' || intent === 'distract') { sus = 1; mood = 'wary'; reply = 'That\'s not a question an inmate should be asking.'; }
      else if (intent === 'smalltalk' || intent === 'persuade' || intent === 'alliance') { trust = 1; sus = st.suspicion > 0 ? -1 : 0; mood = 'neutral'; reply = pick(['Keep your head down and we\'ll get along.', 'Twenty years of this job. You learn who\'s lying.', 'Polite. Noted, 427.', 'Something in this prison stinks, and it isn\'t the food.']); }
      else { reply = 'Move along, 427.'; }
      if (st.suspicion + sus >= 4 && ok('report_player')) { action = 'report_player'; mood = 'angry'; reply = 'That\'s enough. Control, Calloway here. Requesting backup on 427.'; }
    },
    doc: () => {
      if (intent === 'question' || intent === 'persuade') {
        if (T() >= 3 && ok('give_maintenance_key') && done.includes('share_truth')) { action = 'give_maintenance_key'; mood = 'friendly'; reply = 'Take this key. The old service tunnel in the last wing. I drew its plans, many years ago.'; }
        else if (T() >= 2 && ok('share_truth')) { action = 'share_truth'; mood = 'wary'; reply = 'This place is Project WARDEN. The machine predicts us, and it keeps the valuable ones, like you, past their release dates. The proof is in the WARDEN FILES.'; }
        else { trust = 1; mood = 'neutral'; reply = '"The truth will set you free." But first it will make you very uncomfortable. Come back when we know each other better.'; }
      }
      else if (intent === 'threaten' || intent === 'insult') { trust = -2; mood = 'scared'; action = 'refuse'; reply = 'Fear makes poor conversation. Good day.'; }
      else if (intent === 'bluff') { trust = -1; mood = 'amused'; reply = 'I built half the Warden\'s wiring. It does not send messengers.'; }
      else if (intent === 'bribe') { trust = st.smokes > 0 ? 1 : 0; reply = 'I quit smoking in 1989. But the thought is kind.'; }
      else { trust = 1; mood = 'friendly'; reply = pick(['Have you read Dumas? A count escaped a fortress with patience and a spoon.', 'Every system has a blind spot. Even the Warden.', 'Honesty is rare in here. I collect it, like books.']); remember = remember || 'Was polite to me'; }
    },
  };
  R[id]();
  if (intent === 'bribe' && st.smokes > 0 && id !== 'doc') remember = remember || 'Paid me in smokes';
  return { reply, mood, intent, trust_delta: Math.max(-2, Math.min(2, trust)), suspicion_delta: Math.max(-2, Math.min(2, sus)), action, remember, player_promised: promised };
}
