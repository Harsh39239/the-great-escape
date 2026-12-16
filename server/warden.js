// THE GREAT ESCAPE - "The Warden": the AI director.
// Claude reads how the prisoner has been playing and (1) sets guard tactics for the next level
// that counter those habits, (2) writes the guards' radio chatter, and (3) grades each escape.
// All numbers it returns are clamped by the server and again by the game, so levels stay beatable.

export const HIDE_KINDS = ["none", "locker", "crate", "plant", "shadow", "barrel"];

const lines = (n, desc) => ({ type: "array", description: `${n} short lines (max 60 characters each): ${desc}`, items: { type: "string" } });

export const planSchema = {
  type: "object",
  additionalProperties: false,
  required: ["player_profile", "warden_briefing", "reasoning", "tactics", "radio"],
  properties: {
    player_profile: { type: "string", description: "A 2-4 word nickname for the prisoner's play style, e.g. 'The Locker Lurker'." },
    warden_briefing: { type: "string", description: "One or two sentences (max 170 characters) the Warden says over the PA at the start of the level, calling out the prisoner's habits." },
    reasoning: { type: "string", description: "One sentence (max 160 characters) explaining, out of character, which habit you are countering and how." },
    tactics: {
      type: "object",
      additionalProperties: false,
      required: ["guard_speed", "vision", "reaction", "camera_speed", "inspect_hide_kind", "lookback"],
      properties: {
        guard_speed: { type: "number", description: "Guard walking-speed multiplier, 0.9 to 1.3." },
        vision: { type: "number", description: "Flashlight range multiplier, 0.95 to 1.08." },
        reaction: { type: "number", description: "How fast guards notice the prisoner, 0.85 to 1.35." },
        camera_speed: { type: "number", description: "Camera sweep-speed multiplier, 0.9 to 1.35." },
        inspect_hide_kind: { type: "string", enum: HIDE_KINDS, description: "Hiding-spot type guards will sometimes search as they pass. Pick the one the prisoner overuses, or 'none'." },
        lookback: { type: "boolean", description: "Whether guards glance back over their shoulder mid-patrol (counters prisoners who follow right behind guards)." },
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

How to read it: "hides" counts which hiding spots they use; "caught" says what catches them; "idle_ratio" near 1 means very patient, near 0 means always moving; "follows_guards" counts how often they walked right behind a guard; "levels" lists past results.
Rules: if there is no data yet, introduce yourself to the new prisoner and use mild tactics. Pick inspect_hide_kind only from the available hiding spots. Later levels may be tougher, but never set every multiplier to its maximum at once.`;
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
const arr = (v, n) => (Array.isArray(v) ? v.map((s) => str(s, 70)).filter(Boolean).slice(0, n) : []);

export function sanitizePlan(d, hideKinds) {
  const t = d?.tactics || {};
  const kind = HIDE_KINDS.includes(t.inspect_hide_kind) && (t.inspect_hide_kind === "none" || hideKinds.includes(t.inspect_hide_kind)) ? t.inspect_hide_kind : "none";
  const r = d?.radio || {};
  return {
    player_profile: str(d?.player_profile, 40),
    warden_briefing: str(d?.warden_briefing, 220),
    reasoning: str(d?.reasoning, 200),
    tactics: {
      guard_speed: num(t.guard_speed, 0.9, 1.3, 1),
      vision: num(t.vision, 0.95, 1.08, 1),
      reaction: num(t.reaction, 0.85, 1.35, 1),
      camera_speed: num(t.camera_speed, 0.9, 1.35, 1),
      inspect_hide_kind: kind,
      lookback: !!t.lookback,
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
