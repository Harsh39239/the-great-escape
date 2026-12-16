// Simple accounts for The Great Escape.
// Stored on the game server in data/users.json (git-ignored):
//  - passwords are hashed with scrypt + a random salt (never stored in plain text)
//  - sessions are random tokens sent as an HttpOnly cookie, valid for 30 days
//  - each account keeps its own game save, so progress follows you to any browser
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const FILE = path.join(DATA_DIR, "users.json");
const SESSION_DAYS = 30;
const COOKIE = "ge_session";

let db = null;
async function load() {
  if (db) return db;
  try { db = JSON.parse(await readFile(FILE, "utf8")); } catch { db = {}; }
  db.users ||= {}; db.sessions ||= {};
  return db;
}
let saving = Promise.resolve();
function persist() {
  // write to a temp file then rename, one write at a time, so a crash never leaves a half-written file
  saving = saving.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = FILE + ".tmp";
    await writeFile(tmp, JSON.stringify(db));
    await rename(tmp, FILE);
  }).catch((e) => console.error("[auth] save failed:", e.message));
  return saving;
}

const hashPw = (pw, salt) => new Promise((res, rej) => scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));
const key = (name) => name.toLowerCase();

// tiny brute-force guard: 10 failed logins per IP per 10 minutes
const fails = new Map();
function limited(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.at > 10 * 60_000) return false;
  return f.n >= 10;
}
function failed(ip) { const f = fails.get(ip); if (!f || Date.now() - f.at > 10 * 60_000) fails.set(ip, { n: 1, at: Date.now() }); else f.n++; }

function cookieOf(req) {
  const m = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}
function setCookie(token, maxAgeSec) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
async function newSession(name) {
  const token = randomBytes(32).toString("hex");
  db.sessions[token] = { user: key(name), exp: Date.now() + SESSION_DAYS * 864e5 };
  // drop expired sessions
  for (const [t, s] of Object.entries(db.sessions)) if (s.exp < Date.now()) delete db.sessions[t];
  await persist();
  return token;
}
export async function currentUser(req) {
  await load();
  const t = cookieOf(req), s = t && db.sessions[t];
  if (!s || s.exp < Date.now()) return null;
  return db.users[s.user] || null;
}

const bad = (message, status = 400) => ({ status, json: { error: { message } } });

// Returns { status, json, headers? } or null when the path isn't an auth route.
export async function handleAuth(req, url, readBody) {
  if (!url.pathname.startsWith("/api/auth/") && url.pathname !== "/api/progress") return null;
  await load();
  const ip = req.socket.remoteAddress || "?";

  if (url.pathname === "/api/auth/me" && req.method === "GET") {
    const u = await currentUser(req);
    return { status: 200, json: { user: u ? u.name : null } };
  }
  if (url.pathname === "/api/auth/logout" && req.method === "POST") {
    const t = cookieOf(req); if (t && db.sessions[t]) { delete db.sessions[t]; await persist(); }
    return { status: 200, json: { ok: true }, headers: { "Set-Cookie": setCookie("", 0) } };
  }
  if ((url.pathname === "/api/auth/register" || url.pathname === "/api/auth/login") && req.method === "POST") {
    if (limited(ip)) return bad("Too many attempts. Wait a few minutes.", 429);
    let body; try { body = await readBody(req); } catch { return bad("Invalid request"); }
    const name = String(body.username || "").trim(), pw = String(body.password || "");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return bad("Username: 3-20 letters, numbers or _");
    if (pw.length < 6 || pw.length > 100) return bad("Password: at least 6 characters");
    if (url.pathname === "/api/auth/register") {
      if (db.users[key(name)]) return bad("That username is taken");
      const salt = randomBytes(16).toString("hex");
      db.users[key(name)] = { name, salt, hash: (await hashPw(pw, salt)).toString("hex"), created: Date.now(), progress: body.progress && typeof body.progress === "object" ? body.progress : null };
    } else {
      const u = db.users[key(name)];
      const ok = u && timingSafeEqual(await hashPw(pw, u.salt), Buffer.from(u.hash, "hex"));
      if (!ok) { failed(ip); return bad("Wrong username or password", 401); }
    }
    const token = await newSession(name);
    const u = db.users[key(name)];
    return { status: 200, json: { user: u.name, progress: u.progress || null }, headers: { "Set-Cookie": setCookie(token, SESSION_DAYS * 86400) } };
  }
  if (url.pathname === "/api/progress") {
    const u = await currentUser(req);
    if (!u) return bad("Not signed in", 401);
    if (req.method === "GET") return { status: 200, json: { progress: u.progress || null } };
    if (req.method === "PUT") {
      let body; try { body = await readBody(req); } catch { return bad("Invalid request"); }
      if (!body.progress || typeof body.progress !== "object" || JSON.stringify(body.progress).length > 150_000) return bad("Invalid save");
      u.progress = body.progress; u.savedAt = Date.now(); await persist();
      return { status: 200, json: { ok: true } };
    }
  }
  return bad("Not found", 404);
}
