// THE ESCAPE - game server.
// Serves the static game from /public and proxies character conversations to the Claude API.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { CHARACTERS, responseSchema, buildSystemPrompt, buildEpiloguePrompt } from "./characters.js";
import { WARDEN_SYSTEM, planSchema, debriefSchema, epilogueSchema, buildPlanPrompt, buildDebriefPrompt, buildEpiloguePrompt as buildWardenEpilogue, sanitizePlan, sanitizeDebrief, sanitizeEpilogue, adaptSchema, buildAdaptPrompt, sanitizeAdapt } from "./warden.js";
import { INMATES, talkSchema, buildTalkSystem, sanitizeTalk } from "./inmates.js";
import { createHash } from "node:crypto";
import { handleAuth } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.ESCAPE_MODEL || "claude-opus-5-5";
// Dialogue needs to feel snappy, so characters think briefly.
const EFFORT = process.env.ESCAPE_EFFORT || "low";

let client = null;
function getClient() {
  if (!client) client = new Anthropic({ maxRetries: 1, timeout: 60_000 });
  return client;
}

// ---- Claude calls -------------------------------------------------------

async function createMessage(params, opts) {
  const c = getClient();
  try {
    // Server-side fallback keeps the conversation going if a request is declined.
    return await c.beta.messages.create({
      ...params,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    }, opts);
  } catch (err) {
    if (err instanceof Anthropic.BadRequestError) {
      // Retry once without the fallback beta in case this account/platform doesn't support it.
      return await c.beta.messages.create(params, opts);
    }
    throw err;
  }
}

function textOf(msg) {
  return msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

function classifyError(err) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
    return { status: 401, kind: "auth", message: "The AI isn't connected: no valid Anthropic credentials. Set ANTHROPIC_API_KEY and restart the server." };
  if (err instanceof Anthropic.RateLimitError)
    return { status: 429, kind: "rate_limit", message: "Too many conversations at once. Wait a few seconds and try again." };
  if (err instanceof Anthropic.APIConnectionTimeoutError)
    return { status: 504, kind: "timeout", message: "The conversation timed out. Try again." };
  if (err instanceof Anthropic.APIConnectionError)
    return { status: 503, kind: "connection", message: "Can't reach the Claude API. Check your internet connection." };
  if (err instanceof Anthropic.InternalServerError)
    return { status: 503, kind: "overloaded", message: "The AI service is busy. Try again in a moment." };
  if (err instanceof Anthropic.BadRequestError)
    return { status: 400, kind: "bad_request", message: "The AI rejected the request: " + err.message };
  if (err instanceof Anthropic.APIError)
    return { status: 502, kind: "api", message: `AI error (${err.status ?? "?"}): ${err.message}` };
  // Missing credentials are raised by the SDK before any request is sent.
  if (/api.?key|auth/i.test(String(err?.message)))
    return { status: 401, kind: "auth", message: "The AI isn't connected: no Anthropic credentials found. Set ANTHROPIC_API_KEY and restart the server." };
  if (err?.kind === "garbled") return { status: 502, kind: "garbled", message: err.message };
  return { status: 500, kind: "unknown", message: "Unexpected server error: " + (err?.message || err) };
}

async function handleChat(body) {
  const { character, history = [], message, state = {} } = body;
  if (!CHARACTERS[character]) return { status: 400, json: { error: { kind: "bad_request", message: "Unknown character" } } };
  if (typeof message !== "string" || !message.trim()) return { status: 400, json: { error: { kind: "bad_request", message: "Empty message" } } };

  // Keep the last 20 turns, alternating user/assistant, starting with a user turn.
  const msgs = history
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  msgs.push({ role: "user", content: message.slice(0, 600) });

  const response = await createMessage({
    model: MODEL,
    max_tokens: 4000,
    system: buildSystemPrompt(character, state),
    messages: msgs,
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: responseSchema(character) } },
  });

  if (response.stop_reason === "refusal") {
    return { status: 200, json: { refusal: true } };
  }
  const raw = textOf(response);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 502, json: { error: { kind: "garbled", message: "The character's answer came back garbled. Try again." } } };
  }
  return { status: 200, json: { data } };
}

async function handleEpilogue(body) {
  const summary = String(body.summary || "").slice(0, 3000);
  const response = await createMessage({
    model: MODEL,
    max_tokens: 3000,
    messages: [{ role: "user", content: buildEpiloguePrompt(summary) }],
    output_config: { effort: EFFORT },
  });
  if (response.stop_reason === "refusal") return { status: 200, json: { text: null } };
  return { status: 200, json: { text: textOf(response) } };
}

// ---- The Great Escape: structured calls with caching, de-duplication and a hard timeout ----

const cache = new Map();       // key -> { at, value }
const inflight = new Map();    // key -> Promise (identical requests share one API call)
const CACHE_MS = 10 * 60_000;
const keyOf = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

// One structured-output call. The SDK retries once on overload/timeouts (maxRetries: 1).
async function structured({ system, messages, schema, maxTokens = 6000, timeoutMs = 45_000 }) {
  const response = await createMessage({
    model: MODEL, max_tokens: maxTokens, system, messages,
    output_config: { effort: EFFORT, format: { type: "json_schema", schema } },
  }, { timeout: timeoutMs });
  if (response.stop_reason === "refusal") return { refusal: true };
  if (response.stop_reason === "max_tokens") throw Object.assign(new Error("The AI answer was cut off."), { kind: "garbled" });
  try { return { data: JSON.parse(textOf(response)) }; } catch {
    throw Object.assign(new Error("The AI answer came back garbled."), { kind: "garbled" });
  }
}
async function cached(key, useCache, fn) {
  const hit = useCache && cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, cached: true };
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().then((v) => { if (useCache && v.data) { cache.set(key, { at: Date.now(), value: v }); if (cache.size > 200) cache.delete(cache.keys().next().value); } return v; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// The Great Escape's AI Warden: plans guard tactics + events, grades escapes, and narrates the ending.
async function handleWarden(body) {
  const kind = ["plan", "debrief", "epilogue", "adapt"].includes(body.kind) ? body.kind : "plan";
  const p = body.payload || {};
  const hideKinds = Array.isArray(p.hideKinds) ? p.hideKinds.map(String).slice(0, 6) : [];
  const prompt = kind === "plan" ? buildPlanPrompt({ ...p, hideKinds, telemetry: p.telemetry || {} })
    : kind === "debrief" ? buildDebriefPrompt(p) : kind === "adapt" ? buildAdaptPrompt(p) : buildWardenEpilogue(p);
  const schema = kind === "plan" ? planSchema : kind === "debrief" ? debriefSchema : kind === "adapt" ? adaptSchema : epilogueSchema;
  const out = await cached(keyOf({ kind, prompt }), true, () => structured({
    system: WARDEN_SYSTEM, messages: [{ role: "user", content: prompt.slice(0, 9000) }], schema, maxTokens: 8000,
  }));
  if (out.refusal) return { status: 200, json: { refusal: true } };
  const data = kind === "plan" ? sanitizePlan(out.data, hideKinds) : kind === "debrief" ? sanitizeDebrief(out.data) : kind === "adapt" ? sanitizeAdapt(out.data, p.options) : sanitizeEpilogue(out.data);
  return { status: 200, json: { data, model: MODEL, cached: !!out.cached } };
}

// Talk to a character. The client sends the conversation and the engine's view of the relationship;
// the server keeps the persona, validates the proposed action, and returns it for the engine to check again.
async function handleTalk(body) {
  const id = String(body.character || "");
  if (!INMATES[id]) return { status: 400, json: { error: { kind: "bad_request", message: "Unknown character" } } };
  const message = String(body.message || "").trim().slice(0, 400);
  if (!message) return { status: 400, json: { error: { kind: "bad_request", message: "Empty message" } } };
  const st = body.state || {};
  const state = {
    trust: Math.max(-5, Math.min(5, Number(st.trust) || 0)), suspicion: Math.max(0, Math.min(5, Number(st.suspicion) || 0)),
    memory: Array.isArray(st.memory) ? st.memory.map((m) => String(m).slice(0, 100)).slice(-8) : [],
    items: Array.isArray(st.items) ? st.items.map((m) => String(m).slice(0, 30)).slice(0, 8) : [],
    done: Array.isArray(st.done) ? st.done.map((m) => String(m).slice(0, 30)).slice(0, 8) : [],
    smokes: Math.max(0, Math.min(20, Number(st.smokes) || 0)), level: Number(st.level) || 1,
    profile: String(st.profile || "The New Arrival").slice(0, 40), promised: !!st.promised, betrayed: !!st.betrayed,
    files: Math.max(0, Math.min(5, Number(st.files) || 0)),
    events: Array.isArray(st.events) ? st.events.map((m) => String(m).slice(0, 80)).slice(-4) : [],
    recent: Array.isArray(st.recent) ? st.recent.map((m) => String(m).slice(0, 120)).slice(-4) : [],
  };
  const msgs = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 500) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  // merge consecutive same-role turns so the conversation always alternates
  const merged = [];
  for (const m of msgs) { const last = merged[merged.length - 1]; if (last && last.role === m.role) last.content += "\n" + m.content; else merged.push({ ...m }); }
  if (merged.length && merged[merged.length - 1].role === "user") merged.pop();
  merged.push({ role: "user", content: message });
  const out = await structured({ system: buildTalkSystem(id, state), messages: merged, schema: talkSchema(id), maxTokens: 3000, timeoutMs: 30_000 });
  if (out.refusal) return { status: 200, json: { refusal: true } };
  return { status: 200, json: { data: sanitizeTalk(id, out.data), model: MODEL } };
}

// Cheap credential check (the Models API costs nothing), cached for a minute.
let statusCache = { at: 0, value: null };
async function handleStatus() {
  if (statusCache.value && Date.now() - statusCache.at < 60_000) return statusCache.value;
  let value;
  try {
    await getClient().models.retrieve(MODEL);
    value = { ai: true, model: MODEL };
  } catch (err) {
    value = { ai: false, model: MODEL, ...classifyError(err) };
  }
  statusCache = { at: Date.now(), value };
  return value;
}

// ---- HTTP ---------------------------------------------------------------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

function sendJson(res, status, obj, headers) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...(headers || {}) });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 200_000) reject(new Error("Body too large"));
    });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    const auth = await handleAuth(req, url, readBody);
    if (auth) return sendJson(res, auth.status, auth.json, auth.headers);
    if (req.method === "GET" && url.pathname === "/api/status") {
      return sendJson(res, 200, await handleStatus());
    }
    if (req.method === "POST" && ["/api/chat", "/api/epilogue", "/api/warden", "/api/talk"].includes(url.pathname)) {
      let body;
      try { body = await readBody(req); } catch { return sendJson(res, 400, { error: { kind: "bad_request", message: "Invalid JSON" } }); }
      try {
        const out = url.pathname === "/api/chat" ? await handleChat(body) : url.pathname === "/api/warden" ? await handleWarden(body) : url.pathname === "/api/talk" ? await handleTalk(body) : await handleEpilogue(body);
        return sendJson(res, out.status, out.json);
      } catch (err) {
        const e = classifyError(err);
        console.error(`[${url.pathname}] ${e.kind}: ${err?.message || err}`);
        return sendJson(res, e.status, { error: { kind: e.kind, message: e.message } });
      }
    }
    if (req.method !== "GET") return sendJson(res, 405, { error: { message: "Method not allowed" } });

    // Static files
    let p = decodeURIComponent(url.pathname);
    if (p === "/great-escape") { res.writeHead(301, { Location: "/great-escape/" }); return res.end(); }
    if (p.endsWith("/")) p += "index.html";
    const file = path.normalize(path.join(PUBLIC_DIR, p));
    if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: { message: "Forbidden" } });
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  } catch (err) {
    if (err.code === "ENOENT") { res.writeHead(404); return res.end("Not found"); }
    console.error(err);
    res.writeHead(500);
    res.end("Server error");
  }
});

server.listen(PORT, () => {
  console.log(`\n  THE ESCAPE is running at http://localhost:${PORT}`);
  console.log(`  Characters are powered by ${MODEL} (effort: ${EFFORT}).`);
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.log("  Note: ANTHROPIC_API_KEY is not set - the SDK will try other saved credentials.\n");
  }
});
