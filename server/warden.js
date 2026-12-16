// THE GREAT ESCAPE - "The Warden": the AI director.
// Claude reads how the prisoner has been playing and (1) sets guard tactics for the next level
// that counter those habits, (2) writes the guards' radio chatter, and (3) grades each escape.
// All numbers it returns are clamped by the server and again by the game, so levels stay beatable.

export const HIDE_KINDS = ["none", "locker", "crate", "plant", "shadow", "barrel"];
export const PROFILES = ["The New Arrival", "The Silent Strategist", "The Speed Demon", "The Shadow Walker", "The Master Deceiver", "The Reckless Prisoner"];
export const EVENTS = ["none", "shift_change", "camera_malfunction", "inmate_fight", "lockdown_drill", "informant_tip", "surprise_inspection", "inmate_alliance", "suspicious_guard", "secret_opportunity", "prisoner_betrayal"];
export const ADAPTATIONS = ["none", "inspect_lockers", "inspect_crates", "inspect_plants", "inspect_shadows", "inspect_barrels", "add_lookbacks", "retime_patrols", "widen_flashlights", "tighten_cameras", "stand_down"];
export const SECURITY = ["none", "faster_response", "erratic_cameras", "sharper_night_shift"];

const lines = (n, desc) => ({ type: "array", description: `${n} short lines (max 60 characters each): ${desc}`, items: { type: "string" } });

export const planSchema = {
  type: "object",
  additionalProperties: false,
  required: ["player_profile", "nickname", "warden_briefing", "reasoning", "habits", "counter_tips", "tactics", "events", "radio"],
  properties: {
    player_profile: { type: "string", enum: PROFILES, description: "The archetype that best fits the telemetry. 'The New Arrival' only when there is no data." },
    nickname: { type: "string", description: "A personal 2-4 word nickname the Warden uses for this prisoner, e.g. 'The Locker Lurker'." },
    habits: {
      type: "array", description: "1-4 habits you detected in the telemetry and how you respond. Only habits the data supports.",
      items: {
        type: "object", additionalProperties: false, required: ["habit", "response", "why"],
        properties: {
          habit: { type: "string", description: "Observable habit, max 70 characters, e.g. 'Hides in lockers 9 times out of 12'." },
          response: { type: "string", description: "Your countermeasure, max 80 characters, matching the tactics you set." },
          why: { type: "string", description: "Short observable justification, max 90 characters (no private reasoning)." },
        },
      },
    },
    counter_tips: { type: "array", description: "1-3 short hints (max 80 characters) on how the prisoner could outsmart your current strategy. You are arrogant enough to share them.", items: { type: "string" } },
    events: { type: "array", description: "0-2 prison events to stage this level, chosen to fit the player's habits and progress. 'none' for no event.", items: { type: "string", enum: EVENTS } },
    warden_briefing: { type: "string", description: "One or two sentences (max 170 characters) the Warden says over the PA at the start of the level, calling out the prisoner's habits." },
    reasoning: { type: "string", description: "One sentence (max 160 characters) explaining, out of character, which habit you are countering and how." },
    tactics: {
      type: "object",
      additionalProperties: false,
      required: ["guard_speed", "vision", "reaction", "camera_speed", "inspect_hide_kind", "lookback", "patrol_shift", "unpredictable", "extra_security"],
      properties: {
        guard_speed: { type: "number", description: "Guard walking-speed multiplier, 0.9 to 1.3." },
        vision: { type: "number", description: "Flashlight range multiplier, 0.95 to 1.08." },
        reaction: { type: "number", description: "How fast guards notice the prisoner, 0.85 to 1.35." },
        camera_speed: { type: "number", description: "Camera sweep-speed multiplier, 0.9 to 1.35." },
        inspect_hide_kind: { type: "string", enum: HIDE_KINDS, description: "Hiding-spot type guards will sometimes search as they pass. Pick the one the prisoner overuses, or 'none'." },
        lookback: { type: "boolean", description: "Whether guards glance back over their shoulder mid-patrol (counters prisoners who follow right behind guards)." },
        patrol_shift: { type: "string", enum: ["none", "extend", "reverse"], description: "Change patrol routes: 'extend' lengthens routes a little, 'reverse' makes guards start the other way (counters memorised routes)." },
        unpredictable: { type: "boolean", description: "Guards pause for irregular lengths of time (counters players who time patrols)." },
        extra_security: { type: "string", enum: SECURITY, description: "One extra security measure: faster camera response teams, erratic camera sweeps, or a sharper night shift." },
      },
    },
    radio: {
      type: "object",
      additionalProperties: false,
      required: ["suspicious", "chase", "lost", "alarm", "idle", "inspect"],
      properties: {
        suspicious: lines(3, "a guard thinks they saw something"),
        chase: lines(3, "a guard has spotted the prisoner and is running after them"),
        lost: lines(3, "a guard lost track of the prisoner and gives up"),
        alarm: lines(2, "a camera set off the alarm"),
        idle: lines(3, "bored guard small talk on patrol, ideally hinting the Warden knows the prisoner's habits"),
        inspect: lines(2, "a guard checks a hiding spot because the Warden ordered it"),
      },
    },
  },
};

export const adaptSchema = {
  type: "object",
  additionalProperties: false,
  required: ["adaptation", "radio", "observation"],
  properties: {
    adaptation: { type: "string", enum: ADAPTATIONS, description: "One live tactical adjustment, chosen ONLY from the options the engine says are allowed right now." },
    radio: { type: "string", description: "What the Warden says over the radio (max 110 characters), smug, addressing 427." },
    observation: { type: "string", description: "The observed pattern you are reacting to, max 90 characters." },
  },
};
export function buildAdaptPrompt(p) {
  return `Mid-level tactical review, level ${p.level}/5. You only know what your guards and cameras actually observed (imperfect information).
Observed this level: ${JSON.stringify(p.observed)}
Current tactics: ${JSON.stringify(p.tactics)}
Allowed adjustments right now (pick one, or "none" if nothing is justified): ${JSON.stringify(p.options)}
If the prisoner stopped doing something you were countering, "stand_down" relaxes that counter. Stay fair.`;
}
export function sanitizeAdapt(d, options) {
  const ok = Array.isArray(options) ? options : [];
  return { adaptation: ADAPTATIONS.includes(d?.adaptation) && (d.adaptation === "none" || ok.includes(d.adaptation)) ? d.adaptation : "none", radio: str(d?.radio, 130), observation: str(d?.observation, 110) };
}

export const epilogueSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "epilogue", "warden_last_words"],
  properties: {
    title: { type: "string", description: "A 2-6 word title for this ending." },
    epilogue: { type: "string", description: "A personalised epilogue, 3-5 sentences (max 650 characters), narrating what happened to #427 and the people they met, strictly based on the facts given." },
    warden_last_words: { type: "string", description: "One line (max 140 characters) from the Warden reacting to how the run ended." },
  },
};

export function buildEpiloguePrompt(f) {
  return `The run is over. The game engine determined the ending (you must not change it): ${f.ending_name}: ${f.ending_desc}.
Facts of the run: ${JSON.stringify(f.facts)}
Write the epilogue. Mention the escape route, at least one person the prisoner dealt with (and how), and the detection record. Do not invent outcomes that contradict the facts.`;
}

export function sanitizeEpilogue(d) {
  return { title: str(d?.title, 60), epilogue: str(d?.epilogue, 760), warden_last_words: str(d?.warden_last_words, 170) };
}

export const debriefSchema = {
  type: "object",
  additionalProperties: false,
  required: ["grade", "title", "report", "tip"],
  properties: {
    grade: { type: "string", enum: ["S", "A", "B", "C", "D"], description: "S = flawless ghost run, D = sloppy." },
    title: { type: "string", description: "A 2-5 word title for this escape, e.g. 'Shadow of Block C'." },
    report: { type: "string", description: "Two or three sentences (max 260 characters) in the Warden's voice reacting to the stats: grudging respect or mockery." },
    tip: { type: "string", description: "One practical stealth tip (max 120 characters) based on the stats, said out of character." },
  },
};

const WARDEN_SYSTEM = `You are THE WARDEN, the AI director of "The Great Escape", a cartoon stealth game where prisoner #427 sneaks out of a prison past guards with flashlights and security cameras.
You receive telemetry about how the player actually plays. Use it to adapt the next level: counter the player's habits so the game stays challenging and fresh, but stay fair.
Tone: theatrical, smug, slightly comic prison warden. Family friendly, no profanity, no real people.
Write every line yourself to fit the specific telemetry. Keep radio lines under 60 characters.`;

export function buildPlanPrompt(p) {
  return `Plan the guards for the next level.

LEVEL: ${p.levelNumber}/5 "${p.levelName}". ${p.levelSub}
Guards in level: ${p.guardCount}. Cameras: ${p.cameraCount}. Hiding spots available: ${JSON.stringify(p.hideKinds)}.

PLAYER TELEMETRY (whole session so far):
${JSON.stringify(p.telemetry, null, 1)}

"memory" is what you remember from earlier attempts and runs (routes used, where they failed, what worked): reference it in the briefing when relevant, e.g. "Welcome back, 427. I remember your little laundry-van escape. We have made arrangements."
How to read it: "profile_hints" are pre-computed signals; "close_calls" = times a guard got suspicious but they got away; "talks" counts what they tried in conversations; "best_streak" = levels in a row without being seen; "hides" counts which hiding spots they use; "caught" says what catches them; "idle_ratio" near 1 means very patient, near 0 means always moving; "follows_guards" counts how often they walked right behind a guard; "levels" lists past results.
Rules: if there is no data yet, introduce yourself to the new prisoner and use mild tactics. Pick inspect_hide_kind only from the available hiding spots. Later levels may be tougher, but never set every multiplier to its maximum at once.
If the player is struggling (many catches, low stars), go easier and pick helpful events (informant_tip, shift_change). If they are dominating, escalate within the limits. Do not stage lockdown_drill or surprise_inspection on level 1 or 2.
Every habit you list must be backed by the telemetry numbers, and each response must match a tactic you actually set.
The briefing must address the prisoner directly ("Prisoner 427, ...") and mention a specific habit when there is one.`;
}

export function buildDebriefPrompt(r) {
  return `The prisoner just escaped from level ${r.levelNumber}/5 "${r.levelName}".
Run stats: ${JSON.stringify(r.stats)}
Your tactics this level were: ${JSON.stringify(r.tactics || {})}
Grade the escape and write your report.`;
}

export { WARDEN_SYSTEM };

const num = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v, n) => String(v ?? "").slice(0, n);
const arr = (v, n) => (Array.isArray(v) ? v.map((s) => str(s, 90)).filter(Boolean).slice(0, n) : []);

export function sanitizePlan(d, hideKinds) {
  const t = d?.tactics || {};
  const kind = HIDE_KINDS.includes(t.inspect_hide_kind) && (t.inspect_hide_kind === "none" || hideKinds.includes(t.inspect_hide_kind)) ? t.inspect_hide_kind : "none";
  const r = d?.radio || {};
  const habits = Array.isArray(d?.habits) ? d.habits.slice(0, 4).map((h) => ({ habit: str(h?.habit, 90), response: str(h?.response, 100), why: str(h?.why, 110) })).filter((h) => h.habit) : [];
  return {
    player_profile: PROFILES.includes(d?.player_profile) ? d.player_profile : "The New Arrival",
    nickname: str(d?.nickname, 40),
    habits,
    counter_tips: arr(d?.counter_tips, 3),
    events: Array.isArray(d?.events) ? [...new Set(d.events.filter((e) => EVENTS.includes(e) && e !== "none"))].slice(0, 2) : [],
    warden_briefing: str(d?.warden_briefing, 220),
    reasoning: str(d?.reasoning, 200),
    tactics: {
      guard_speed: num(t.guard_speed, 0.9, 1.3, 1),
      vision: num(t.vision, 0.95, 1.08, 1),
      reaction: num(t.reaction, 0.85, 1.35, 1),
      camera_speed: num(t.camera_speed, 0.9, 1.35, 1),
      inspect_hide_kind: kind,
      lookback: !!t.lookback,
      patrol_shift: ["none", "extend", "reverse"].includes(t.patrol_shift) ? t.patrol_shift : "none",
      unpredictable: !!t.unpredictable,
      extra_security: SECURITY.includes(t.extra_security) ? t.extra_security : "none",
    },
    radio: {
      suspicious: arr(r.suspicious, 4), chase: arr(r.chase, 4), lost: arr(r.lost, 4),
      alarm: arr(r.alarm, 3), idle: arr(r.idle, 4), inspect: arr(r.inspect, 3),
    },
  };
}

export function sanitizeDebrief(d) {
  return {
    grade: ["S", "A", "B", "C", "D"].includes(d?.grade) ? d.grade : "C",
    title: str(d?.title, 50), report: str(d?.report, 320), tip: str(d?.tip, 160),
  };
}
