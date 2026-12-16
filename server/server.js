// THE ESCAPE - game server.
// Serves the static game from /public and proxies character conversations to the Claude API.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { CHARACTERS, responseSchema, buildSystemPrompt, buildEpiloguePrompt } from "./characters.js";
import { WARDEN_SYSTEM, planSchema, debriefSchema, buildPlanPrompt, buildDebriefPrompt, sanitizePlan, sanitizeDebrief } from "./warden.js";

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

async function createMessage(params) {
  const c = getClient();
  try {
    // Server-side fallback keeps the conversation going if a request is declined.
    return await c.beta.messages.create({
      ...params,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (err) {
    if (err instanceof Anthropic.BadRequestError) {
      // Retry once without the fallback beta in case this account/platform doesn't support it.
      return await c.beta.messages.create(params);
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

// The Great Escape's AI Warden: adapts guard tactics to the player and grades escapes.
async function handleWarden(body) {
  const kind = body.kind === "debrief" ? "debrief" : "plan";
  const p = body.payload || {};
  const hideKinds = Array.isArray(p.hideKinds) ? p.hideKinds.map(String).slice(0, 6) : [];
  const prompt = kind === "plan"
    ? buildPlanPrompt({ ...p, hideKinds, telemetry: p.telemetry || {} })
    : buildDebriefPrompt(p);
  const response = await createMessage({
    model: MODEL,
    max_tokens: 6000,
    system: WARDEN_SYSTEM,
    messages: [{ role: "user", content: prompt.slice(0, 8000) }],
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: kind === "plan" ? planSchema : debriefSchema } },
  });
  if (response.stop_reason === "refusal") return { status: 200, json: { refusal: true } };
  let data;
  try { data = JSON.parse(textOf(response)); } catch {
    return { status: 502, json: { error: { kind: "garbled", message: "The Warden's orders came back garbled." } } };
  }
  return { status: 200, json: { data: kind === "plan" ? sanitizePlan(data, hideKinds) : sanitizeDebrief(data), model: MODEL } };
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

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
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
    if (req.method === "GET" && url.pathname === "/api/status") {
      return sendJson(res, 200, await handleStatus());
    }
    if (req.method === "POST" && (url.pathname === "/api/chat" || url.pathname === "/api/epilogue" || url.pathname === "/api/warden")) {
      let body;
      try { body = await readBody(req); } catch { return sendJson(res, 400, { error: { kind: "bad_request", message: "Invalid JSON" } }); }
      try {
        const out = url.pathname === "/api/chat" ? await handleChat(body) : url.pathname === "/api/warden" ? await handleWarden(body) : await handleEpilogue(body);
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
