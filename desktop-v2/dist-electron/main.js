import { ipcMain, dialog, app, BrowserWindow, shell } from "electron";
import path, { resolve, extname, join, basename, dirname, isAbsolute, relative } from "node:path";
import { fileURLToPath } from "node:url";
import crypto, { randomUUID } from "node:crypto";
import fs, { existsSync, statSync, readdirSync, mkdirSync, writeFileSync, rmSync, renameSync, readFileSync, accessSync, constants, openSync, readSync, closeSync } from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
function configDir() {
  var _a;
  const configured = (_a = process.env.OPENEDU_SYSTEM_CONFIG_DIR) == null ? void 0 : _a.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), ".openedu-v2");
}
function configFile() {
  return path.join(configDir(), "system-config.json");
}
function readConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    return {
      contentRoot: typeof raw.contentRoot === "string" ? raw.contentRoot : "",
      profileLocation: typeof raw.profileLocation === "string" ? raw.profileLocation : ""
    };
  } catch {
    return {};
  }
}
function normalizeLocation(value) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const expanded = trimmed.startsWith("~") ? path.join(os.homedir(), trimmed.slice(1).replace(/^[\\/]/, "")) : trimmed;
  return path.resolve(expanded);
}
function setSystemConfig(patch) {
  const current = readConfig();
  const next = {
    contentRoot: normalizeLocation(patch.contentRoot ?? current.contentRoot ?? ""),
    profileLocation: normalizeLocation(patch.profileLocation ?? current.profileLocation ?? "")
  };
  for (const [key, value] of Object.entries(next)) {
    if (!value) continue;
    try {
      fs.mkdirSync(value, { recursive: true });
    } catch {
      throw new Error(`Cannot access ${key}: ${value}`);
    }
  }
  fs.mkdirSync(configDir(), { recursive: true });
  fs.writeFileSync(configFile(), `${JSON.stringify(next, null, 2)}
`, "utf8");
  return next;
}
function getSystemConfigView(defaultContentRoot2) {
  var _a, _b;
  const config = readConfig();
  const envContent = (_a = process.env.OPENEDU_CONTENT_ROOT) == null ? void 0 : _a.trim();
  const envProfile = (_b = process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION) == null ? void 0 : _b.trim();
  const defaultProfile = path.join(os.homedir(), "OpenEDUProfiles");
  return {
    contentRoot: config.contentRoot || (envContent ? path.resolve(envContent) : defaultContentRoot2),
    profileLocation: config.profileLocation || (envProfile ? normalizeLocation(envProfile) : defaultProfile),
    contentRootSource: config.contentRoot ? "config" : envContent ? "env" : "default",
    profileLocationSource: config.profileLocation ? "config" : envProfile ? "env" : "default"
  };
}
function resolveContentRoot(defaultContentRoot2) {
  return getSystemConfigView(defaultContentRoot2).contentRoot;
}
function resolveProfileLocation() {
  return getSystemConfigView("").profileLocation;
}
const SAFE_FILE_ID = /^[A-Za-z0-9._-]+$/;
let activeSession = null;
const ROOT_ID = "root";
const ROOT_EMAIL = "root@openedu.local";
const ROOT_DEFAULT_PASSWORD = "12345678";
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${digest}`;
}
function ensureBuiltInRoot() {
  const dir = profileDirectory();
  const file = path.join(dir, `${ROOT_ID}.json`);
  if (fs.existsSync(file)) return;
  const profile = {
    name: ROOT_ID,
    email: ROOT_EMAIL,
    role: "admin",
    password: hashPassword(ROOT_DEFAULT_PASSWORD),
    preference: normalizePreference(void 0)
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(profile, null, 2)}
`, { encoding: "utf8", flag: "wx" });
  } catch {
  }
}
function profileDirectory() {
  return resolveProfileLocation();
}
function sessionFile() {
  return path.join(profileDirectory(), ".session.json");
}
function writeSession(session) {
  fs.mkdirSync(profileDirectory(), { recursive: true });
  fs.writeFileSync(sessionFile(), `${JSON.stringify(session, null, 2)}
`, "utf8");
  activeSession = session;
}
function clearSession() {
  activeSession = null;
  try {
    fs.unlinkSync(sessionFile());
  } catch {
  }
}
function loadSession() {
  if (activeSession) return activeSession;
  try {
    const raw = JSON.parse(fs.readFileSync(sessionFile(), "utf8"));
    if (typeof raw.token !== "string" || typeof raw.userId !== "string" || typeof raw.role !== "string") {
      return null;
    }
    activeSession = { token: raw.token, userId: raw.userId, role: raw.role };
    return activeSession;
  } catch {
    return null;
  }
}
function listProfileFiles() {
  const dir = profileDirectory();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.startsWith(".")).map((entry) => path.join(dir, entry.name));
}
function boolValue(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}
function normalizePreference(value) {
  const raw = value && typeof value === "object" ? value : {};
  const notifications = raw.notifications && typeof raw.notifications === "object" ? raw.notifications : {};
  const privacy = raw.privacy && typeof raw.privacy === "object" ? raw.privacy : {};
  const language = typeof raw.language === "string" && raw.language ? raw.language : "zh-CN";
  const theme = raw.theme === "dark" || raw.theme === "light" ? raw.theme : "light";
  return {
    language,
    theme,
    notifications: {
      email: boolValue(notifications.email),
      push: boolValue(notifications.push),
      sms: boolValue(notifications.sms)
    },
    privacy: {
      profile_public: boolValue(privacy.profile_public),
      show_email: boolValue(privacy.show_email)
    }
  };
}
function readProfile(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || typeof raw.name !== "string" || typeof raw.email !== "string" || typeof raw.password !== "string") {
      return null;
    }
    return {
      name: raw.name,
      email: raw.email,
      role: typeof raw.role === "string" && raw.role ? raw.role : "user",
      password: raw.password,
      preference: raw.preference
    };
  } catch {
    return null;
  }
}
function publicUser(file, profile) {
  return {
    id: path.basename(file, ".json"),
    name: profile.name,
    nickname: profile.name,
    email: profile.email,
    role: profile.role
  };
}
function verifyPassword(password, stored) {
  try {
    if (!stored.startsWith("scrypt$")) return password === stored;
    const parts = stored.split("$");
    if (parts.length !== 3) return false;
    const salt = parts[1];
    const expected = Buffer.from(parts[2], "hex");
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function findByIdentifier(identifier) {
  const key = identifier.trim().toLowerCase();
  if (!key) return null;
  for (const file of listProfileFiles()) {
    const profile = readProfile(file);
    if (!profile) continue;
    const id = path.basename(file, ".json").toLowerCase();
    if (profile.email.toLowerCase() === key || profile.name.toLowerCase() === key || id === key) {
      return { file, profile };
    }
  }
  return null;
}
function loginWithProfile(payload) {
  const identifier = (payload == null ? void 0 : payload.identifier) || (payload == null ? void 0 : payload.email) || "";
  const found = findByIdentifier(identifier);
  if (!found) return { ok: false, code: "USER_NOT_FOUND" };
  if (!verifyPassword((payload == null ? void 0 : payload.password) || "", found.profile.password)) {
    return { ok: false, code: "INVALID_PASSWORD" };
  }
  const user = publicUser(found.file, found.profile);
  const token = `local-${crypto.randomUUID()}`;
  writeSession({ token, userId: user.id, role: user.role });
  return {
    ok: true,
    token,
    user,
    preference: normalizePreference(found.profile.preference)
  };
}
function restoreProfileSession(payload) {
  const token = (payload == null ? void 0 : payload.token) || "";
  const id = (payload == null ? void 0 : payload.id) || "";
  if (!token || !SAFE_FILE_ID.test(id)) return { ok: false, code: "INVALID_SESSION" };
  const session = loadSession();
  if (!session || session.token !== token || session.userId !== id) {
    clearSession();
    return { ok: false, code: "INVALID_SESSION" };
  }
  const file = path.join(profileDirectory(), `${id}.json`);
  const profile = readProfile(file);
  if (!profile) {
    clearSession();
    return { ok: false, code: "USER_NOT_FOUND" };
  }
  const user = publicUser(file, profile);
  session.role = user.role;
  writeSession(session);
  return { ok: true, role: user.role, user };
}
function logoutProfile() {
  clearSession();
  return { ok: true };
}
function requireAdmin(payload) {
  const token = typeof payload.token === "string" ? payload.token : "";
  const id = typeof payload.id === "string" && SAFE_FILE_ID.test(payload.id) ? payload.id : "";
  const session = loadSession();
  if (!token || !id || !session || session.token !== token || session.userId !== id) {
    return "INVALID_SESSION";
  }
  const profile = readProfile(path.join(profileDirectory(), `${id}.json`));
  if (!profile) return "INVALID_SESSION";
  if (profile.role !== "admin") return "FORBIDDEN";
  return null;
}
function listProfiles(payload) {
  const denied = requireAdmin(payload);
  if (denied) return { ok: false, code: denied };
  const users = [];
  for (const file of listProfileFiles()) {
    const profile = readProfile(file);
    if (!profile) continue;
    users.push({
      id: path.basename(file, ".json"),
      name: profile.name,
      email: profile.email,
      role: profile.role
    });
  }
  return { ok: true, users };
}
function createProfile(payload) {
  const denied = requireAdmin(payload);
  if (denied) return { ok: false, code: denied };
  const id = typeof payload.userId === "string" ? payload.userId.trim() : "";
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const role = payload.role === "admin" ? "admin" : "user";
  if (!id || !name || !email || !password) return { ok: false, code: "INVALID_INPUT" };
  if (!SAFE_FILE_ID.test(id) || id.startsWith(".")) return { ok: false, code: "ID_INVALID" };
  if (password.length < 8) return { ok: false, code: "WEAK_PASSWORD" };
  for (const existing of listProfileFiles()) {
    const profile = readProfile(existing);
    if (!profile) continue;
    if (path.basename(existing, ".json").toLowerCase() === id.toLowerCase() || profile.name.toLowerCase() === name.toLowerCase() || profile.email.toLowerCase() === email.toLowerCase()) {
      return { ok: false, code: "DUPLICATE" };
    }
  }
  const dir = profileDirectory();
  const file = path.join(dir, `${id}.json`);
  const next = {
    name,
    email,
    role,
    password: hashPassword(password),
    preference: normalizePreference(void 0)
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}
`, { encoding: "utf8", flag: "wx" });
  } catch {
    return { ok: false, code: "WRITE_FAILED" };
  }
  return { ok: true, user: { id, name, email, role } };
}
function ownScopedFile(id, suffix) {
  if (!SAFE_FILE_ID.test(id)) return null;
  const session = loadSession();
  if (!session || session.userId !== id) return null;
  return path.join(profileDirectory(), `${id}.${suffix}.json`);
}
function normalizeStoredProgress(value) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const result = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item;
    if (entry.status !== "pending" && entry.status !== "learning" && entry.status !== "mastered") {
      continue;
    }
    result[key] = {
      status: entry.status,
      chapter: typeof entry.chapter === "string" ? entry.chapter : "",
      zh: typeof entry.zh === "string" ? entry.zh : "",
      course: typeof entry.course === "string" && entry.course ? entry.course : "EnglishWord",
      ...typeof entry.en === "string" ? { en: entry.en } : {}
    };
  }
  return result;
}
function loadProfileProgress(payload) {
  const file = ownScopedFile((payload == null ? void 0 : payload.id) || "", "progress");
  if (!file) return { ok: false, code: "FORBIDDEN" };
  if (!fs.existsSync(file)) return { ok: true, data: {} };
  try {
    return {
      ok: true,
      data: normalizeStoredProgress(JSON.parse(fs.readFileSync(file, "utf8")))
    };
  } catch {
    return { ok: false, code: "READ_FAILED" };
  }
}
function saveProfileProgress(payload) {
  const file = ownScopedFile((payload == null ? void 0 : payload.id) || "", "progress");
  if (!file) return { ok: false, code: "FORBIDDEN" };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `${JSON.stringify(normalizeStoredProgress(payload == null ? void 0 : payload.progress), null, 2)}
`,
      "utf8"
    );
    return { ok: true };
  } catch {
    return { ok: false, code: "WRITE_FAILED" };
  }
}
function registerUserProfileIpc() {
  ensureBuiltInRoot();
  ipcMain.handle("profile:login", async (_event, payload) => loginWithProfile(payload));
  ipcMain.handle(
    "profile:restore-session",
    async (_event, payload) => restoreProfileSession(payload)
  );
  ipcMain.handle("profile:logout", async () => logoutProfile());
  ipcMain.handle(
    "profile:list",
    async (_event, payload) => listProfiles(payload)
  );
  ipcMain.handle(
    "profile:create",
    async (_event, payload) => createProfile(payload)
  );
  ipcMain.handle(
    "profile:load-progress",
    async (_event, payload) => loadProfileProgress(payload ?? {})
  );
  ipcMain.handle(
    "profile:save-progress",
    async (_event, payload) => saveProfileProgress(payload ?? {})
  );
}
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const BASE = "https://www.gequhai.com";
const TIMEOUT_MS = 15e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchWithTimeout(url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
function cookiePairs(response) {
  const items = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : String(response.headers.get("set-cookie") || "").split(/,\s*(?=[A-Za-z0-9_-]+=)/);
  const pairs = /* @__PURE__ */ new Map();
  for (const item of items) {
    const [name, ...value] = String(item).split(";")[0].split("=");
    const key = (name || "").trim();
    if (!/^[A-Za-z0-9_-]+$/.test(key)) continue;
    pairs.set(key, value.join("=").trim());
  }
  return pairs;
}
function cookieHeader(...jars) {
  const merged = /* @__PURE__ */ new Map();
  for (const jar of jars) {
    for (const [name, value] of jar) merged.set(name, value);
  }
  return [...merged].map(([name, value]) => `${name}=${value}`).join("; ");
}
async function fetchPage(url) {
  const headers = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"
  };
  const first = await fetchWithTimeout(url, { headers });
  const firstJar = cookiePairs(first);
  const cookie = cookieHeader(firstJar);
  await first.text().catch(() => "");
  const second = await fetchWithTimeout(url, {
    headers: {
      ...headers,
      ...cookie ? { Cookie: cookie } : {},
      Referer: BASE + "/"
    }
  });
  if (!second.ok) throw new Error(`gequhai HTTP ${second.status}`);
  return { html: await second.text(), cookie: cookieHeader(firstJar, cookiePairs(second)) };
}
function decodeEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}
const stripTags = (s) => decodeEntities(s.replace(/<[^>]+>/g, "")).trim();
function pickVar(html, name) {
  const m = html.match(new RegExp(`window\\.${name}\\s*=\\s*(?:'([^']*)'|"([^"]*)"|(\\d+))`));
  return m ? m[1] ?? m[2] ?? m[3] ?? "" : "";
}
function extractLrc(html) {
  const m = html.match(/<div[^>]*id="content-lrc2"[^>]*>([\s\S]*?)<\/div>/i);
  if (!m) return "";
  return decodeEntities(m[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).split("\n").map((line) => line.replace(/\s+$/, "")).filter(Boolean).join("\n");
}
function parseSearchTable(html) {
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  for (const block of html.split(/<tr[^>]*>/i)) {
    const link = block.match(/<a\s+href="\/play\/(\d+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const id = link[1];
    if (seen.has(id)) continue;
    const title = stripTags(link[2]);
    if (!title) continue;
    const after = block.slice(block.indexOf(link[0]) + link[0].length);
    const td = after.match(/<td[^>]*>([\s\S]*?)<\/td>/i);
    seen.add(id);
    results.push({ id, name: title, title, artist: td ? stripTags(td[1]) : "" });
  }
  return results;
}
async function fetchAudioUrl(playId, type, cookie, referer) {
  if (!playId) return { url: "", code: null, msg: "no play_id" };
  const res = await fetchWithTimeout(`${BASE}/api/music`, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "Http",
      "X-Custom-Header": "Key",
      Referer: referer,
      ...cookie ? { Cookie: cookie } : {}
    },
    body: new URLSearchParams({ id: playId, type: type || "0" }).toString()
  });
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    return { url: "", code: res.status, msg: "bad json" };
  }
  const data = payload.data ?? {};
  const url = String(data.url ?? payload.url ?? data.src ?? payload.src ?? "");
  const code = typeof payload.code === "number" ? payload.code : res.status;
  if (url && payload.code === 200) return { url, code: 200, msg: "" };
  return {
    url: "",
    code,
    msg: String(payload.msg ?? payload.message ?? "no url")
  };
}
async function searchGequhai(query) {
  const q = String(query ?? "").trim();
  if (!q) return [];
  const { html } = await fetchPage(`${BASE}/search?s=${encodeURIComponent(q)}`);
  return parseSearchTable(html);
}
async function getGequhaiDetail(id) {
  const safeId = String(id ?? "").trim();
  if (!/^\d+$/.test(safeId)) throw new Error("invalidSongId");
  const url = `${BASE}/play/${safeId}`;
  const page = await fetchPage(url);
  const lrc = extractLrc(page.html);
  let audio = await fetchAudioUrl(
    pickVar(page.html, "play_id"),
    pickVar(page.html, "mp3_type"),
    page.cookie,
    url
  );
  for (let attempt = 1; attempt < 3 && audio.code !== 200; attempt++) {
    await sleep(1500);
    try {
      const again = await fetchPage(url);
      audio = await fetchAudioUrl(
        pickVar(again.html, "play_id"),
        pickVar(again.html, "mp3_type"),
        again.cookie,
        url
      );
    } catch {
    }
  }
  return {
    id: safeId,
    name: pickVar(page.html, "mp3_title"),
    title: pickVar(page.html, "mp3_title"),
    artist: pickVar(page.html, "mp3_author"),
    cover: pickVar(page.html, "mp3_cover"),
    audioUrl: audio.url,
    lyrics: lrc,
    lrc,
    plainLyrics: lrc.split("\n").map((line) => line.replace(/^\[\d{2}:\d{2}(?:\.\d{1,3})?\]\s*/, "")).filter(Boolean).join("\n"),
    lyricsSource: lrc ? "gequhai" : "",
    duration: Number(pickVar(page.html, "mp3_duration") || 0) || 0,
    audioMsg: audio.url ? "" : audio.msg || `音频直链获取失败 (code=${audio.code})`
  };
}
const MAX_TEXT = 512 * 1024;
const MAX_UPLOAD = 40 * 1024 * 1024;
const MAX_IMAGE = 10 * 1024 * 1024;
const HTTP_TIMEOUT = 15e3;
const TTS_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const TTS_RATE = "-8%";
const ALLOWED_PROJECTS = ["EnglishShorts", "BasicEnglish300", "KnowledgeBase", "EnglishWord", "Books"];
const BOOKS_PREFIX = "Books/";
const MODULE_NAMESPACES = [
  "songs",
  "videos",
  "images",
  "voice",
  "phone",
  "imageedit",
  "onedrive"
];
function isAdminDataNamespace(value) {
  return typeof value === "string" && MODULE_NAMESPACES.includes(value);
}
async function handleModuleRequest(namespace, action, params, ctx) {
  switch (namespace) {
    case "songs":
      return handleSongs(action, params, ctx);
    case "videos":
      return handleVideos(action, params, ctx);
    case "images":
      return handleImages(action, params, ctx);
    case "voice":
      return handleVoice(action, params, ctx);
    case "phone":
      return handlePhone(action, params, ctx);
    case "imageedit":
      return handleImageEdit(action, params, ctx);
    case "onedrive":
      return handleOneDrive(action, params);
    default:
      throw new Error("unknownNamespace");
  }
}
function pick(params, keys) {
  for (const key of keys) {
    const value = params[key];
    if (value !== void 0 && value !== null && value !== "") return value;
  }
  return void 0;
}
function str(params, keys, fallback = "") {
  const value = pick(params, keys);
  return value === void 0 ? fallback : String(value);
}
function num(params, keys, fallback = 0) {
  const value = pick(params, keys);
  const parsed = value === void 0 ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function bool(params, keys, fallback = false) {
  const value = pick(params, keys);
  if (value === void 0) return fallback;
  if (typeof value === "boolean") return value;
  return value === "true" || value === "1";
}
function obj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function arr(value) {
  return Array.isArray(value) ? value : [];
}
function parseJsonMaybe(value, label) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      throw new Error(`invalid${label}`);
    }
  }
  throw new Error(`invalid${label}`);
}
function unsupported(action) {
  throw new Error(`unsupportedAction: ${action}`);
}
function inside(root, rel) {
  const base = resolve(root);
  const cleaned = String(rel || "").replace(/\\/g, "/");
  if (cleaned.includes("\0")) throw new Error("invalidPath");
  const target = resolve(base, cleaned.replace(/^\/+/, ""));
  const check = relative(base, target);
  if (check.startsWith("..") || isAbsolute(check)) throw new Error("invalidPath");
  return target;
}
function relOf(root, file) {
  return relative(resolve(root), resolve(file)).split(/[\\/]/).join("/");
}
function safeName(input, fallback) {
  const raw = String(input ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return cleaned.slice(0, 180) || fallback;
}
function slugify(value) {
  return String(value ?? "").toLowerCase().trim().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
}
function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    if (fallback !== void 0) return fallback;
    throw err instanceof Error ? err : new Error("invalidJson");
  }
}
function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}
`, "utf8");
}
function readTextCapped(file, ctx) {
  const stat = statSync(file);
  if (!stat.isFile()) throw new Error("notAFile");
  const len = Math.min(stat.size, MAX_TEXT);
  const buf = Buffer.alloc(len);
  const fd = openSync(file, "r");
  try {
    readSync(fd, buf, 0, len, 0);
  } finally {
    closeSync(fd);
  }
  return { text: ctx.decodeText(buf), size: stat.size, truncated: stat.size > MAX_TEXT };
}
function decodeDataUrl(value, maxBytes) {
  const source = typeof value === "string" ? value : "";
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(source);
  if (!match) throw new Error("invalidDataUrl");
  const mime = match[1] || "application/octet-stream";
  const buffer = match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]), "utf8");
  if (buffer.length === 0) throw new Error("emptyFile");
  if (buffer.length > maxBytes) throw new Error("fileTooLarge");
  return { buffer, mime };
}
const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif"
};
function dataUrlOfFile(file, maxBytes) {
  const stat = statSync(file);
  if (!stat.isFile()) throw new Error("notAFile");
  if (stat.size > maxBytes) throw new Error("fileTooLarge");
  const buffer = readFileSync(file);
  const mime = MIME_BY_EXT[extname(file).toLowerCase()] || "application/octet-stream";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}
function allowedUrl(raw, hosts) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("invalidUrl");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalidUrl");
  if (!hosts.includes(url.hostname.toLowerCase())) throw new Error("invalidUrl");
  return url;
}
async function fetchJson(url, hosts, ctx, init, timeoutMs = HTTP_TIMEOUT) {
  allowedUrl(url, hosts);
  const response = await ctx.fetchWithTimeout(url, init ?? {}, timeoutMs);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}
function missingHint(binary) {
  if (binary === "yt-dlp") return "未找到 yt-dlp，请先安装：pip install yt-dlp";
  if (binary === "tesseract") return "未找到 tesseract，请安装 Tesseract-OCR 或设置 TESSERACT_PATH";
  return `未找到 ${binary}`;
}
function runCommand(binary, args, timeoutMs, label = binary) {
  return new Promise((resolvePromise, rejectPromise) => {
    var _a, _b;
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const child = spawn(binary, args, { windowsHide: true, env });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      rejectPromise(new Error(`${label} 超时（${Math.round(timeoutMs / 1e3)} 秒）`));
    }, timeoutMs);
    (_a = child.stdout) == null ? void 0 : _a.on("data", (chunk) => {
      stdout += String(chunk);
    });
    (_b = child.stderr) == null ? void 0 : _b.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const code = err.code ?? "";
      rejectPromise(new Error(code === "ENOENT" ? missingHint(label) : err.message));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}
function songCourse(params, ctx) {
  const raw = str(params, ["lang", "courseId", "course"], "zh");
  const lang = raw === "en" || /english/i.test(raw) ? "en" : "zh";
  const dir = ctx.safeResolve(lang === "zh" ? "ChineseSongs" : "EnglishSongs");
  if (!dir) throw new Error("invalidPath");
  return { lang, dir, dataFile: join(dir, "data.json") };
}
function songCategories(data) {
  return arr(data.categories).filter((item) => !!item && typeof item === "object");
}
function songFind(data, key) {
  const name = String(key || "").trim();
  for (const category of songCategories(data)) {
    const items = arr(category.items);
    for (let i = 0; i < items.length; i += 1) {
      const item = obj(items[i]);
      const candidate = [item.name, item.en, item.english, item.artist].map((value) => String(value ?? "")).join(" ");
      if (String(item.name ?? "") === name || String(item.en ?? "") === name || candidate.includes(name)) {
        return { category, index: i, item };
      }
    }
  }
  return null;
}
function songRelPath(course, rel) {
  const value = String(rel ?? "");
  return value ? relOf(course.dir, inside(course.dir, value)) : null;
}
function audioDownloadUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("invalidAudioUrl");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalidAudioUrl");
  const host = url.hostname.toLowerCase();
  const privateHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (privateHost || !(host === "kuwo.cn" || host.endsWith(".kuwo.cn"))) {
    throw new Error("invalidAudioUrl");
  }
  return url.toString();
}
function sniffAudioExt(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 73 && buf[1] === 68 && buf[2] === 51) return ".mp3";
  if (buf[0] === 255 && (buf[1] & 224) === 224) return ".mp3";
  if (buf[0] === 102 && buf[1] === 76 && buf[2] === 97 && buf[3] === 67) return ".flac";
  if (buf[4] === 102 && buf[5] === 116 && buf[6] === 121 && buf[7] === 112) return ".m4a";
  if (buf[0] === 79 && buf[1] === 103 && buf[2] === 103 && buf[3] === 83) return ".ogg";
  if (buf[0] === 82 && buf[1] === 73 && buf[2] === 70 && buf[3] === 70) return ".wav";
  return null;
}
async function handleSongs(action, params, ctx) {
  const course = songCourse(params, ctx);
  switch (action) {
    case "load":
      return readJson(course.dataFile, { rows: [], orphans: [], categories: [] });
    case "save": {
      const data = parseJsonMaybe(pick(params, ["data", "json"]), "Data");
      writeJson(course.dataFile, data);
      return data;
    }
    case "readLyric":
    case "saveLyric": {
      const raw = str(params, ["file", "lyricPath", "path"]);
      if (!raw.toLowerCase().endsWith(".lrc")) throw new Error("invalidLyricPath");
      const clean = raw.replace(/\\/g, "/").replace(/^\/+/, "");
      const rel = clean.startsWith("lyric/") ? clean.slice("lyric/".length) : clean;
      const file = inside(join(course.dir, "lyric"), rel);
      if (action === "readLyric") {
        const result = readTextCapped(file, ctx);
        return { ...result, content: result.text };
      }
      const text = str(params, ["text", "content"]);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(text, "utf8"));
      return { file: `lyric/${rel}`, size: Buffer.byteLength(text, "utf8") };
    }
    case "search": {
      const query = str(params, ["query", "keyword", "q"]).trim();
      if (!query) return [];
      const source = str(params, ["source"], "gequhai");
      if (source === "lrclib") {
        const url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(query)}`;
        const tracks = await fetchJson(url, ["lrclib.net"], ctx);
        return tracks.map((track) => ({
          id: String(track.id ?? ""),
          name: String(track.trackName ?? ""),
          title: String(track.trackName ?? ""),
          artist: String(track.artistName ?? ""),
          duration: Number(track.duration ?? 0),
          syncedLyrics: track.syncedLyrics ?? null
        }));
      }
      if (source !== "gequhai") throw new Error("invalidSource");
      return searchGequhai(query);
    }
    case "detail": {
      const id = str(params, ["id", "songId"]).trim();
      if (!id) throw new Error("idRequired");
      const source = str(params, ["source"], "gequhai");
      if (source === "lrclib") {
        const url = `https://lrclib.net/api/get/${encodeURIComponent(id)}`;
        const track = await fetchJson(url, ["lrclib.net"], ctx);
        return {
          id: String(track.id ?? id),
          name: String(track.trackName ?? ""),
          title: String(track.trackName ?? ""),
          artist: String(track.artistName ?? ""),
          lyrics: String(track.syncedLyrics ?? track.plainLyrics ?? ""),
          duration: Number(track.duration ?? 0),
          audioUrl: "",
          lyricsSource: "lrclib"
        };
      }
      if (source !== "gequhai") throw new Error("invalidSource");
      return getGequhaiDetail(id);
    }
    case "import": {
      const item = obj(pick(params, ["item", "song"]));
      const name = str(item, ["name", "title"]);
      if (!name) throw new Error("nameRequired");
      const artist = str(item, ["artist"]);
      const category = str(item, ["category"], "未分類");
      const data = readJson(course.dataFile, { categories: [] });
      const categories = songCategories(data);
      if (categories.some(
        (cat) => arr(cat.items).some(
          (entry) => String(obj(entry).name ?? "") === name && String(obj(entry).artist ?? "") === artist
        )
      )) {
        return { item, audioName: "", lyricName: "", duplicate: true };
      }
      let audioName = "";
      let lyricName = "";
      const audioInput = obj(params.audio);
      const remoteAudio = typeof params.audioUrl === "string" ? params.audioUrl.trim() : "";
      if (audioInput.dataUrl !== void 0) {
        const decoded = decodeDataUrl(audioInput.dataUrl, MAX_UPLOAD);
        audioName = safeName(audioInput.name, `${slugify(name) || "song"}.mp3`);
        const file = inside(course.dir, `audio/${audioName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, decoded.buffer);
      } else if (remoteAudio) {
        const response = await ctx.fetchWithTimeout(
          audioDownloadUrl(remoteAudio),
          { headers: { "User-Agent": "Mozilla/5.0" } },
          HTTP_TIMEOUT
        );
        if (!response.ok) throw new Error(`audioDownloadFailed ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length || buffer.length > MAX_UPLOAD) throw new Error("audioTooLarge");
        const stem = safeName(name, "song");
        const ext = sniffAudioExt(buffer) || ".mp3";
        audioName = `${stem}${ext}`;
        if (existsSync(inside(course.dir, `audio/${audioName}`))) {
          audioName = `${stem}-${safeName(str(item, ["id"]), "copy")}${ext}`;
        }
        const file = inside(course.dir, `audio/${audioName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, buffer);
      }
      const lyricInput = obj(params.lyric);
      if (lyricInput.dataUrl !== void 0) {
        const decoded = decodeDataUrl(lyricInput.dataUrl, MAX_TEXT);
        lyricName = safeName(lyricInput.name, `${slugify(name) || "song"}.lrc`);
        if (!lyricName.toLowerCase().endsWith(".lrc")) lyricName = `${lyricName}.lrc`;
        const file = inside(course.dir, `lyric/${lyricName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, decoded.buffer);
      }
      let categoryEntry = categories.find(
        (cat) => String(cat.name ?? cat.en ?? "") === category
      );
      if (!categoryEntry) {
        categoryEntry = { name: category, items: [] };
        data.categories = [...categories, categoryEntry];
      }
      categoryEntry.items = [
        ...arr(categoryEntry.items),
        {
          name,
          en: str(item, ["english", "en"]),
          artist,
          audio: audioName ? `/audio/${audioName}` : "",
          lyric: lyricName ? `/lyric/${lyricName}` : ""
        }
      ];
      writeJson(course.dataFile, data);
      return { item, audioName, lyricName };
    }
    case "remove": {
      const key = str(params, ["id", "name", "songId"]);
      const data = readJson(course.dataFile, { categories: [] });
      const found = songFind(data, key);
      if (!found) throw new Error(`未找到歌曲：${key}`);
      for (const rel of [found.item.audio, found.item.lyric]) {
        const insideRel = songRelPath(course, rel);
        if (insideRel) {
          try {
            rmSync(inside(course.dir, insideRel), { force: true });
          } catch {
          }
        }
      }
      found.category.items = arr(found.category.items).filter(
        (_entry, index) => index !== found.index
      );
      writeJson(course.dataFile, data);
      return { removed: found.item };
    }
    case "update": {
      const key = str(params, ["id", "name", "songId"]);
      const data = readJson(course.dataFile, { categories: [] });
      const found = songFind(data, key);
      if (!found) throw new Error(`未找到歌曲：${key}`);
      const updates = obj(pick(params, ["data", "updates", "item"]));
      for (const field of ["name", "artist", "en", "english", "audio", "lyric"]) {
        if (updates[field] !== void 0) {
          found.item[field === "english" ? "en" : field] = updates[field];
        }
      }
      const newCategory = str(updates, ["category"]);
      if (newCategory && newCategory !== String(found.category.name ?? "")) {
        found.category.items = arr(found.category.items).filter(
          (_entry, index) => index !== found.index
        );
        let target = songCategories(data).find(
          (cat) => String(cat.name ?? "") === newCategory
        );
        if (!target) {
          target = { name: newCategory, items: [] };
          data.categories = [...songCategories(data), target];
        }
        target.items = [...arr(target.items), found.item];
      }
      writeJson(course.dataFile, data);
      return { item: found.item };
    }
    default:
      return unsupported(action);
  }
}
function videoLocation(ctx) {
  const root = ctx.safeResolve("EnglishVideo");
  if (!root) throw new Error("invalidPath");
  return { root, dataFile: join(root, "data.json") };
}
function gradeNameOf(params) {
  const grade = str(params, ["grade", "contentLink", "link"]).replace(/\.json$/i, "").replace(/[\\/]/g, "");
  if (!grade || !/^[\w\u4e00-\u9fa5.-]+$/.test(grade)) throw new Error("invalidGrade");
  return grade;
}
function gradeFileOf(location, grade) {
  return inside(location.root, `${grade}/${grade}.json`);
}
function toClock(hms) {
  const match = /(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?/.exec(String(hms || ""));
  if (!match) return "00:00";
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]) + hours * 60;
  return `${String(minutes).padStart(2, "0")}:${match[3]}`;
}
function parseVtt(text) {
  const raw = String(text ?? "").split(/\r?\n/);
  const cues = [];
  for (let i = 0; i < raw.length; i += 1) {
    const match = /(\d{1,2}:\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2})\s*-->\s*(\S+)/.exec(
      raw[i] ?? ""
    );
    if (!match) continue;
    const lines = [];
    let j = i + 1;
    while (j < raw.length && (raw[j] ?? "").trim() !== "") {
      lines.push(raw[j] ?? "");
      j += 1;
    }
    i = j;
    const line = lines.join(" ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (line) cues.push({ start: match[1], text: line });
  }
  const deduped = [];
  cues.forEach((cue) => {
    const prev = deduped[deduped.length - 1];
    if (prev && (prev.text === cue.text || prev.text.endsWith(cue.text))) return;
    deduped.push(cue);
  });
  return deduped.map((cue, index) => ({
    index: index + 1,
    start: toClock(cue.start),
    en: cue.text,
    zh: ""
  }));
}
function suggestTranscriptName(titleEn, id) {
  const words = String(titleEn ?? "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) return `Item${String(id ?? 0)}.json`;
  return `${words.map((word) => {
    var _a;
    return ((_a = word[0]) == null ? void 0 : _a.toUpperCase()) + word.slice(1);
  }).join("")}.json`;
}
async function fetchTranscriptForItem(location, grade, item) {
  const url = String(item.url ?? "").trim();
  if (!/^https?:\/\//i.test(url)) throw new Error("视频没有合法 URL");
  const tmp = join(os.tmpdir(), `openedu-yt-${Date.now()}-${randomUUID().slice(0, 8)}`);
  mkdirSync(tmp, { recursive: true });
  try {
    const base = `${grade}-${String(item.id ?? 0)}`;
    const result = await runCommand(
      "yt-dlp",
      [
        "--skip-download",
        "--write-auto-subs",
        "--write-subs",
        "--sub-langs",
        "en.*",
        "--sub-format",
        "vtt",
        "--js-runtimes",
        "node",
        "--remote-components",
        "ejs:github",
        "-o",
        join(tmp, `${base}.%(ext)s`),
        url
      ],
      18e4
    );
    if (result.code !== 0) {
      const message = `${result.stdout}${result.stderr}`;
      if (/challenge solving failed|JS runtime/i.test(message)) {
        throw new Error("YouTube 需要 JS 挑战求解，本机取不到 solver；可尝试更新 yt-dlp");
      }
      throw new Error(`yt-dlp 抓字幕失败：${message.slice(-300)}`);
    }
    const vtt = readdirSync(tmp).find((file2) => file2.startsWith(base) && file2.endsWith(".vtt"));
    if (!vtt) throw new Error("这个视频没有可用的英文字幕");
    const lines = parseVtt(readFileSync(join(tmp, vtt), "utf8"));
    if (lines.length === 0) throw new Error("字幕内容是空的");
    const fileName = safeName(
      String(item.transcriptFile ?? "").trim() ? basename(String(item.transcriptFile)) : suggestTranscriptName(item.englishName ?? item.titleEn, item.id),
      suggestTranscriptName(item.englishName ?? item.titleEn, item.id)
    );
    const file = inside(location.root, `${grade}/transcripts/${fileName}`);
    writeJson(file, { lines });
    const gradeFile = gradeFileOf(location, grade);
    const gradeData = readJson(gradeFile, { items: [] });
    const items = arr(gradeData.items);
    const target = items.find((entry) => Number(obj(entry).id) === Number(item.id));
    if (target) obj(target).transcriptFile = `transcripts/${fileName}`;
    gradeData.items = items;
    writeJson(gradeFile, gradeData);
    return { ok: true, file: `transcripts/${fileName}`, lines: lines.length, id: item.id };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
async function handleVideos(action, params, ctx) {
  const location = videoLocation(ctx);
  switch (action) {
    case "load": {
      const data = readJson(location.dataFile, { chapters: [] });
      const grades = {};
      const rows = [];
      const problems = [];
      for (const chapter of arr(data.chapters)) {
        const chapterData = obj(chapter);
        const link = String(chapterData.contentLink ?? "");
        const grade = link.replace(/\.json$/i, "");
        if (!grade) continue;
        let items = [];
        try {
          const gradeData = readJson(gradeFileOf(location, grade), { items: [] });
          items = arr(gradeData.items);
          grades[grade] = gradeData;
        } catch (err) {
          problems.push(`${chapterData.name ?? grade}：${err.message}`);
          continue;
        }
        items.forEach((entry) => {
          const item = obj(entry);
          rows.push({
            key: `${grade}#${String(item.id ?? 0)}`,
            grade,
            gradeName: chapterData.name ?? grade,
            id: item.id ?? 0,
            series: item.series ?? "",
            episode: item.episode ?? "",
            titleEn: item.englishName ?? "",
            titleZh: item.chineseName ?? "",
            url: item.url ?? "",
            transcriptFile: item.transcriptFile ?? ""
          });
        });
      }
      return { data, grades, rows, problems };
    }
    case "save": {
      const grade = gradeNameOf(params);
      const data = parseJsonMaybe(pick(params, ["data", "json"]), "Data");
      writeJson(gradeFileOf(location, grade), data);
      return { grade, items: arr(data.items).length };
    }
    case "remove": {
      const grade = gradeNameOf(params);
      const id = num(params, ["id"], 0);
      const file = gradeFileOf(location, grade);
      const data = readJson(file, { items: [] });
      const items = arr(data.items);
      const target = items.find((entry) => Number(obj(entry).id) === id);
      if (!target) throw new Error(`未找到视频：#${id}`);
      const transcript = String(obj(target).transcriptFile ?? "");
      if (transcript) {
        try {
          rmSync(inside(location.root, `${grade}/${transcript}`), { force: true });
        } catch {
        }
      }
      data.items = items.filter((entry) => Number(obj(entry).id) !== id);
      writeJson(file, data);
      return { grade, id, removed: target };
    }
    case "update": {
      const grade = gradeNameOf(params);
      const id = num(params, ["id"], 0);
      const file = gradeFileOf(location, grade);
      const data = readJson(file, { items: [] });
      const items = arr(data.items);
      const target = items.find((entry) => Number(obj(entry).id) === id);
      if (!target) throw new Error(`未找到视频：#${id}`);
      const updates = obj(pick(params, ["data", "item", "updates"]));
      const mapping = [
        ["series", "series"],
        ["episode", "episode"],
        ["titleEn", "englishName"],
        ["titleZh", "chineseName"],
        ["duration", "durationPerEpisode"],
        ["url", "url"]
      ];
      const targetObj = obj(target);
      mapping.forEach(([from, to]) => {
        if (updates[from] !== void 0) targetObj[to] = updates[from];
      });
      if (updates.contentLink !== void 0) targetObj.contentLink = updates.contentLink;
      data.items = items;
      writeJson(file, data);
      return { grade, id, item: target };
    }
    case "search": {
      const query = str(params, ["query", "keyword", "q"]).trim();
      if (!query) return [];
      const limit = Math.min(Math.max(num(params, ["limit"], 12), 1), 30);
      const result = await runCommand(
        "yt-dlp",
        ["--flat-playlist", "--no-warnings", "--dump-json", `ytsearch${limit}:${query}`],
        9e4
      );
      if (result.code !== 0) {
        const message = `${result.stdout}${result.stderr}`;
        throw new Error(
          /Too Many Requests|429/i.test(message) ? "YouTube 限流，请稍后再试" : `yt-dlp 搜索失败：${message.slice(-300)}`
        );
      }
      const rows = [];
      const seen = /* @__PURE__ */ new Set();
      for (const line of result.stdout.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let parsed;
        try {
          parsed = JSON.parse(line);
        } catch {
          continue;
        }
        const id = String(parsed.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push({
          videoId: id,
          id,
          title: String(parsed.title ?? "(无标题)"),
          channel: String(parsed.channel ?? parsed.uploader ?? ""),
          duration: String(parsed.duration_string ?? parsed.duration ?? ""),
          url: `https://www.youtube.com/watch?v=${id}`
        });
      }
      return rows;
    }
    case "import": {
      const grade = gradeNameOf(params);
      const url = str(params, ["url"]).trim();
      if (!/^https?:\/\//i.test(url)) throw new Error("视频 URL 不合法");
      const file = gradeFileOf(location, grade);
      const data = readJson(file, { items: [] });
      const items = arr(data.items);
      if (items.some((entry) => String(obj(entry).url ?? "") === url)) {
        throw new Error("这条视频已经在目录里了");
      }
      const nextId = items.reduce(
        (max, entry) => Math.max(max, Number(obj(entry).id) || 0),
        0
      ) + 1;
      const item = {
        id: nextId,
        series: str(params, ["series", "title"]),
        episode: str(params, ["episode"]),
        englishName: str(params, ["titleEn", "title"]),
        chineseName: str(params, ["titleZh", "title", "chineseName"]),
        durationPerEpisode: str(params, ["duration"]),
        contentLink: str(params, ["contentLink"], `${grade}.json`),
        url
      };
      const probe = await runCommand("yt-dlp", ["--version"], 15e3);
      if (probe.code !== 0) throw new Error("yt-dlp 不可用，请先安装：pip install yt-dlp");
      items.push(item);
      data.items = items;
      writeJson(file, data);
      const download = await runCommand(
        "yt-dlp",
        [
          "--no-playlist",
          "-f",
          "best[height<=720]/best",
          "-o",
          inside(location.root, `${grade}/%(id)s.%(ext)s`),
          url
        ],
        3e5
      );
      if (download.code !== 0) {
        throw new Error(`yt-dlp 下载失败：${`${download.stdout}${download.stderr}`.slice(-300)}`);
      }
      let transcript = null;
      if (bool(params, ["withTranscript", "fetchSubs", "fetchTranscript"])) {
        try {
          transcript = await fetchTranscriptForItem(location, grade, item);
        } catch (err) {
          transcript = { ok: false, error: err.message };
        }
      }
      return { grade, id: nextId, item, downloaded: true, transcript };
    }
    case "fetchTranscript": {
      const grade = gradeNameOf(params);
      const id = num(params, ["id"], 0);
      const data = readJson(gradeFileOf(location, grade), { items: [] });
      const item = arr(data.items).find((entry) => Number(obj(entry).id) === id);
      if (!item) throw new Error(`未找到视频：#${id}`);
      return fetchTranscriptForItem(location, grade, obj(item));
    }
    case "fetchTranscriptsBatch": {
      const grade = gradeNameOf(params);
      const ids = arr(pick(params, ["ids", "items"])).map(
        (value) => typeof value === "object" && value !== null ? num(obj(value), ["id"], 0) : Number(value)
      ).filter((value) => Number.isFinite(value) && value > 0);
      if (ids.length === 0) throw new Error("没有勾选任何视频");
      const data = readJson(gradeFileOf(location, grade), { items: [] });
      const results = [];
      for (const id of ids) {
        const item = arr(data.items).find((entry) => Number(obj(entry).id) === id);
        if (!item) {
          results.push({ grade, id, ok: false, error: `未找到视频：#${id}` });
          continue;
        }
        try {
          const result = await fetchTranscriptForItem(location, grade, obj(item));
          results.push({ grade, id, ok: true, file: result.file, lines: result.lines });
        } catch (err) {
          results.push({ grade, id, ok: false, error: err.message });
        }
      }
      return { results, ok: results.every((result) => result.ok === true) };
    }
    default:
      return unsupported(action);
  }
}
function imageLocation(ctx) {
  const root = ctx.safeResolve("EnglishWord");
  if (!root) throw new Error("invalidPath");
  return { root, dataFile: join(root, "data.json") };
}
function imageSlug(word) {
  return String(word ?? "").trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
}
function imageFileOf(item) {
  const url = String(item.url ?? "").trim();
  return url ? url.replace(/^\/+/, "") : `${imageSlug(item.en ?? item.name)}.jpg`;
}
function wordFileOf(location, params) {
  const raw = str(params, ["grade", "contentLink", "link", "file"]);
  if (!raw) throw new Error("invalidGrade");
  const link = raw.endsWith(".json") ? raw : `${raw}.json`;
  if (!/^[\w\u4e00-\u9fa5.-]+$/.test(link.replace(/\.json$/i, ""))) {
    throw new Error("invalidGrade");
  }
  return { file: inside(location.root, link), link };
}
function findWord(location, params) {
  const wordLocation = wordFileOf(location, params);
  const items = readJson(wordLocation.file, []);
  if (!Array.isArray(items)) throw new Error("wordFileNotArray");
  const word = str(params, ["word", "en", "name"]).trim();
  const explicitIndex = pick(params, ["index"]);
  const index = explicitIndex !== void 0 && Number.isFinite(Number(explicitIndex)) ? Number(explicitIndex) : word ? items.findIndex((entry) => {
    const item = obj(entry);
    return String(item.en ?? "") === word || String(item.name ?? "") === word || String(item.word ?? "") === word;
  }) : -1;
  if (!(index >= 0 && index < items.length)) throw new Error("wordNotFound");
  return { location: wordLocation, items, index, item: obj(items[index]) };
}
async function handleImages(action, params, ctx) {
  const location = imageLocation(ctx);
  switch (action) {
    case "load": {
      const data = readJson(location.dataFile, { chapters: [] });
      const grades = {};
      const rows = [];
      const problems = [];
      for (const chapter of arr(data.chapters)) {
        const chapterData = obj(chapter);
        const link = String(chapterData.contentLink ?? "");
        if (!link) continue;
        let items;
        try {
          items = readJson(inside(location.root, link), []);
        } catch (err) {
          problems.push(`${chapterData.name ?? link}：${err.message}`);
          continue;
        }
        if (!Array.isArray(items)) {
          problems.push(`${link} 不是数组`);
          continue;
        }
        grades[link] = items;
        items.forEach((entry, index) => {
          const item = obj(entry);
          const file = imageFileOf(item);
          const original = inside(location.root, `content/${file}`);
          const thumb = inside(location.root, `content/thumb/${file}`);
          const bytesOf = (target) => {
            try {
              return statSync(target).isFile() ? statSync(target).size : 0;
            } catch {
              return 0;
            }
          };
          const imageBytes = bytesOf(original);
          const thumbBytes = bytesOf(thumb);
          rows.push({
            key: `${link}#${index}`,
            contentLink: link,
            chapter: chapterData.name ?? link.replace(/\.json$/i, ""),
            index,
            name: item.name ?? "",
            en: item.en ?? "",
            file,
            hasImage: imageBytes > 0,
            imageBytes,
            hasThumb: thumbBytes > 0,
            thumbBytes
          });
        });
      }
      const counts = {
        total: rows.length,
        withImage: rows.filter((row) => row.hasImage).length,
        withThumb: rows.filter((row) => row.hasThumb).length,
        missingThumb: rows.filter((row) => row.hasImage && !row.hasThumb).length
      };
      return { data, grades, rows, problems, counts };
    }
    case "import": {
      const hit = findWord(location, params);
      const imageInput = obj(pick(params, ["image", "file"]));
      const dataUrl = pick(params, ["dataUrl"]) ?? imageInput.dataUrl;
      const decoded = decodeDataUrl(dataUrl, MAX_UPLOAD);
      const fallback = `${imageSlug(hit.item.en ?? hit.item.name) || "image"}.jpg`;
      const fileName = safeName(
        pick(params, ["fileName"]) ?? imageInput.name ?? hit.item.url ?? fallback,
        fallback
      );
      const target = inside(location.root, `content/${fileName}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      hit.item.url = fileName;
      hit.items[hit.index] = hit.item;
      writeJson(hit.location.file, hit.items);
      return { file: fileName, bytes: decoded.buffer.length, item: hit.item };
    }
    case "saveThumb": {
      const hit = findWord(location, params);
      const thumbInput = obj(pick(params, ["thumb", "image"]));
      const dataUrl = pick(params, ["dataUrl", "thumbDataUrl"]) ?? thumbInput.dataUrl ?? params.thumbDataUrl;
      const decoded = decodeDataUrl(dataUrl, MAX_UPLOAD);
      const base = safeName(
        pick(params, ["file"]) ?? hit.item.url ?? `${imageSlug(hit.item.en ?? hit.item.name)}.webp`,
        "thumb.webp"
      ).replace(/\.[^.]+$/, "");
      const fileName = `${base}.webp`;
      const target = inside(location.root, `content/thumb/${fileName}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      return { file: `thumb/${fileName}`, bytes: decoded.buffer.length };
    }
    case "read": {
      const file = str(params, ["file", "rel"]);
      if (!file) throw new Error("fileRequired");
      return dataUrlOfFile(inside(location.root, `content/${file}`), MAX_IMAGE);
    }
    case "delete": {
      const requests = arr(pick(params, ["items"]));
      const targets = requests.length ? requests.map((entry) => obj(entry)) : [obj(params)];
      const results = [];
      for (const target of targets) {
        try {
          const hit = findWord(location, target);
          const file = imageFileOf(hit.item);
          hit.items.splice(hit.index, 1);
          writeJson(hit.location.file, hit.items);
          const removed = [];
          for (const rel of [file, `thumb/${file}`]) {
            try {
              rmSync(inside(location.root, `content/${rel}`), { force: true });
              removed.push(rel);
            } catch {
            }
          }
          results.push({ ok: true, file, removed, name: hit.item.name ?? "" });
        } catch (err) {
          results.push({ ok: false, error: err.message });
        }
      }
      return { results, ok: results.every((result) => result.ok === true) };
    }
    default:
      return unsupported(action);
  }
}
const voiceJobs = /* @__PURE__ */ new Map();
function loadVoiceDeps(ctx, needOpenCc) {
  let nativeRequire;
  try {
    nativeRequire = createRequire(join(ctx.desktopRoot, "package.json"));
  } catch {
    throw new Error("无法定位 desktop 依赖目录，语音生成不可用");
  }
  let tts;
  try {
    tts = nativeRequire("msedge-tts");
  } catch {
    throw new Error("未找到 msedge-tts（需要 desktop/node_modules/msedge-tts），语音生成不可用");
  }
  let opencc = null;
  if (needOpenCc) {
    try {
      opencc = nativeRequire("opencc-js");
    } catch {
      throw new Error("未找到 opencc-js（需要 desktop/node_modules/opencc-js），粤语生成不可用");
    }
  }
  return { tts, opencc };
}
function findBookContent(booksRoot, link) {
  const contentRoot = join(booksRoot, "content");
  const target = basename(String(link || "")).replace(/\.json$/i, "").toLowerCase();
  const fallback = join(contentRoot, `${basename(String(link || "")).replace(/\.json$/i, "")}.json`);
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (entry.isFile() && basename(entry.name).replace(/\.json$/i, "").toLowerCase() === target) {
        return join(dir, entry.name);
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const hit = walk(join(dir, entry.name));
      if (hit) return hit;
    }
    return null;
  };
  const file = walk(contentRoot) || fallback;
  return { file, dir: dirname(file) };
}
function voiceIsBooksProject(project) {
  return project === "Books" || project.startsWith(BOOKS_PREFIX);
}
function voiceProjectDir(project, ctx) {
  if (!ALLOWED_PROJECTS.includes(project) && !project.startsWith(BOOKS_PREFIX)) {
    throw new Error("invalidProject");
  }
  if (project.startsWith(BOOKS_PREFIX)) {
    const link = project.slice(BOOKS_PREFIX.length);
    if (!/^[^/\\]+\.json$/i.test(link)) throw new Error("invalidProject");
  }
  const folder = voiceIsBooksProject(project) ? "Books" : project;
  const dir = ctx.safeResolve(folder);
  if (!dir) throw new Error("invalidPath");
  return dir;
}
function voiceAudioRoot(project, projectDir) {
  if (project === "EnglishWord") return { root: join(projectDir, ".audio"), flat: false };
  if (voiceIsBooksProject(project)) {
    const link = project.startsWith(BOOKS_PREFIX) ? project.slice(BOOKS_PREFIX.length) : "";
    const location = link ? findBookContent(projectDir, link) : { dir: projectDir };
    return { root: join(location.dir, "audio"), flat: true };
  }
  return { root: join(projectDir, "audio"), flat: false };
}
function voiceMetaFile(audioRoot, stem, flat) {
  return flat ? join(audioRoot, `${stem}.audio.json`) : join(audioRoot, stem, `${stem}.audio.json`);
}
function voiceFileReady(file) {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}
function voiceAudioFiles(root, stem, flat) {
  const dir = flat ? root : join(root, stem);
  try {
    return readdirSync(dir).filter((name) => name.toLowerCase().endsWith(".mp3") && voiceFileReady(join(dir, name))).sort();
  } catch {
    return [];
  }
}
function voiceSetMeta(meta, deep, index, key, fileName, value) {
  if (deep) {
    const slugs = obj(meta.slugs);
    slugs[fileName] = value;
    meta.slugs = slugs;
    return;
  }
  const entries = obj(meta.entries);
  const byIndex = obj(entries[String(index)]);
  byIndex[key] = value;
  entries[String(index)] = byIndex;
  meta.entries = entries;
}
function voiceContentFile(project, projectDir, link) {
  if (voiceIsBooksProject(project)) return findBookContent(projectDir, link).file;
  const candidates = [join(projectDir, "content", link), join(projectDir, link)];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error("contentNotFound");
  return found;
}
function voiceBookSections(contentFile) {
  const dir = dirname(contentFile);
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  const visit = (link, depth, chapter, root) => {
    if (depth > 4 || result.length >= 200) return;
    const name = link.trim();
    if (!name || name !== basename(name) || !/\.json$/i.test(name) || seen.has(name.toLowerCase())) return;
    const file = join(dir, name);
    if (!existsSync(file)) return;
    seen.add(name.toLowerCase());
    const content = readJson(file, null);
    if (content === null || content === void 0) return;
    if (!root) result.push({ path: name, chapter, content });
    const page = obj(content);
    for (const key of ["chapters", "sections", "items"]) {
      for (const value of arr(page[key])) {
        const row = obj(value);
        const child = String(pick(row, ["section"]) ?? "");
        const titleZh = String(pick(obj(row.title), ["zh"]) ?? pick(row, ["name"]) ?? "");
        const nextChapter = titleZh ? chapter ? `${chapter} / ${titleZh}` : titleZh : chapter;
        if (child) visit(child, depth + 1, nextChapter, false);
      }
    }
  };
  visit(basename(contentFile), 0, "", true);
  return result;
}
function voiceStemOf(params, project, projectDir) {
  const raw = str(params, ["chapter", "contentLink", "link"]);
  const data = readJson(join(projectDir, "data.json"), {});
  const chapters = arr(pick(data, ["chapters", "books"])).map(obj);
  const isBook = project.startsWith(BOOKS_PREFIX);
  let link = isBook ? project.slice(BOOKS_PREFIX.length) : raw;
  if (!link && chapters.length > 0) {
    link = String(chapters[0].contentLink ?? "");
  }
  if (!isBook && raw && !raw.endsWith(".json")) {
    const matched = chapters.find(
      (chapter) => [chapter.name, chapter.en, chapter.contentLink].map((value) => String(value ?? "")).includes(raw)
    );
    if (matched) link = String(matched.contentLink ?? raw);
  }
  if (!link) throw new Error("chapterRequired");
  if (project.startsWith(BOOKS_PREFIX) && !link.endsWith(".json")) link = `${link}.json`;
  return { stem: basename(link).replace(/\.json$/i, ""), link };
}
function defaultVoice(lang) {
  if (lang === "en") return "en-US-JennyNeural";
  if (lang === "yue") return "zh-HK-HiuMaanNeural";
  return "zh-CN-XiaoxiaoNeural";
}
function isTransientTtsError(err) {
  const message = String((err == null ? void 0 : err.message) ?? "");
  return /Stream closed before the synthesis completed|Edge TTS WebSocket error|Unexpected server response: (?:429|5\d{2})|synthesis timed out|connection timed out|closed before initialization|ECONNRESET|ECONNABORTED|ETIMEDOUT|socket hang up/i.test(message);
}
const PREVIEW_MAX_ATTEMPTS = 3;
const GENERATE_MAX_ATTEMPTS = 3;
const GENERATE_GAP_MS = 200;
const MAX_VOICE_SLUG = 160;
async function handleVoice(action, params, ctx) {
  switch (action) {
    case "projects": {
      const projects = [];
      for (const name of ALLOWED_PROJECTS) {
        const dir = ctx.safeResolve(name);
        if (!dir || !existsSync(join(dir, "data.json"))) continue;
        if (name !== "Books") {
          projects.push({ name, label: name });
          continue;
        }
        const data = readJson(join(dir, "data.json"), {});
        for (const entry of arr(pick(data, ["books", "chapters"])).map(obj)) {
          const link = String(entry.contentLink ?? "");
          if (!link) continue;
          projects.push({
            name: `${BOOKS_PREFIX}${link}`,
            label: `${entry.name ?? basename(link, extname(link))}${entry.en ? ` / ${String(entry.en)}` : ""}`
          });
        }
      }
      return projects;
    }
    case "voices": {
      const lang = str(params, ["lang"], "zh");
      if (lang === "en") {
        return ["en-US-JennyNeural", "en-US-AriaNeural", "en-US-GuyNeural"];
      }
      if (lang === "yue") {
        return ["zh-HK-HiuMaanNeural", "zh-HK-HiuGaaiNeural", "zh-HK-WanLungNeural"];
      }
      return ["zh-CN-XiaoxiaoNeural", "zh-CN-YunyangNeural", "zh-CN-XiaoyiNeural"];
    }
    case "preview": {
      const lang = str(params, ["lang"], "zh");
      if (!["zh", "en", "yue"].includes(lang)) throw new Error("invalidLang");
      const text = str(params, ["text"]).trim();
      if (!text) throw new Error("emptyText");
      const voice = str(params, ["voice"], defaultVoice(lang));
      const { tts, opencc } = loadVoiceDeps(ctx, lang === "yue");
      const spoken = lang === "yue" && opencc ? opencc.Converter({ from: "cn", to: "hk" })(text) : text;
      let lastError;
      for (let attempt = 1; attempt <= PREVIEW_MAX_ATTEMPTS; attempt += 1) {
        const engine = new tts.MsEdgeTTS({ enableLogger: false });
        try {
          await engine.setMetadata(voice, TTS_FORMAT);
          const { audioStream } = engine.toStream(spoken, { rate: TTS_RATE });
          const chunks = [];
          for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
          const buffer = Buffer.concat(chunks);
          if (buffer.length === 0) throw new Error("tts 返回空音频");
          return { audio: buffer.toString("base64"), format: "audio/mpeg", bytes: buffer.length, attempts: attempt };
        } catch (err) {
          lastError = err;
          if (!isTransientTtsError(err) || attempt === PREVIEW_MAX_ATTEMPTS) throw err;
        } finally {
          engine.close();
        }
      }
      throw lastError;
    }
    case "load": {
      const project = str(params, ["project"]);
      const projectDir = voiceProjectDir(project, ctx);
      const { stem, link } = voiceStemOf(params, project, projectDir);
      const { root, flat } = voiceAudioRoot(project, projectDir);
      const contentFile = voiceContentFile(project, projectDir, link);
      const metaFile = voiceMetaFile(root, stem, flat);
      const data = readJson(join(projectDir, "data.json"), {});
      return {
        data,
        content: readJson(contentFile, []),
        audio: readJson(metaFile, {}),
        audioFiles: voiceAudioFiles(root, stem, flat),
        chapters: arr(data.chapters),
        stem,
        chapter: link,
        audioFile: relOf(ctx.contentRoot, metaFile),
        sections: voiceIsBooksProject(project) ? voiceBookSections(contentFile) : []
      };
    }
    case "generate": {
      const project = str(params, ["project"]);
      const projectDir = voiceProjectDir(project, ctx);
      const entries = arr(pick(params, ["entries", "tasks"]));
      if (entries.length === 0) throw new Error("noEntries");
      const lang = str(params, ["lang"], "zh");
      if (!["zh", "en", "yue"].includes(lang)) throw new Error("invalidLang");
      const voice = str(params, ["voice"], defaultVoice(lang));
      const force = bool(params, ["force"]);
      const { root, flat } = voiceAudioRoot(project, projectDir);
      const { stem } = voiceStemOf(params, project, projectDir);
      const { tts, opencc } = loadVoiceDeps(ctx, lang === "yue");
      const jobId = `voice-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const job = { cancelled: false };
      voiceJobs.set(jobId, job);
      const metaFile = voiceMetaFile(root, stem, flat);
      const meta = readJson(metaFile, { chapter: stem, entries: {} });
      meta.entries = obj(meta.entries);
      let generated = 0;
      let skipped = 0;
      const failures = [];
      try {
        for (const entry of entries) {
          if (job.cancelled) break;
          const item = obj(entry);
          const source = lang === "en" ? pick(item, ["en", "text", "zh"]) ?? "" : pick(item, ["zh", "text", "en"]) ?? "";
          let text = String(source).trim();
          if (!text) {
            skipped += 1;
            continue;
          }
          if (lang === "yue" && opencc) {
            text = opencc.Converter({ from: "cn", to: "hk" })(text);
          }
          const index = num(item, ["index"], 0);
          const slug = str(item, ["slug"]) || slugify(lang === "en" ? text : pick(item, ["en"])) || slugify(text) || `${stem}_${String(index + 1).padStart(3, "0")}`;
          const part = str(item, ["part"], "title") === "content" ? "content" : "title";
          const partSuffix = part === "content" ? "_content" : "";
          const finalSlug = slug.endsWith(partSuffix) ? slug : `${slug}${partSuffix}`;
          if (finalSlug.length > MAX_VOICE_SLUG) throw new Error("slugTooLong");
          const fileName = `${finalSlug}_${lang}.mp3`;
          const target = flat ? join(root, fileName) : join(root, stem, fileName);
          const key = `${lang}${partSuffix}_normal`;
          const deep = bool(item, ["deep"]);
          if (!force && voiceFileReady(target)) {
            skipped += 1;
            continue;
          }
          let buffer = null;
          let lastError;
          for (let attempt = 1; attempt <= GENERATE_MAX_ATTEMPTS; attempt += 1) {
            const engine = new tts.MsEdgeTTS({ enableLogger: false });
            try {
              await engine.setMetadata(voice, TTS_FORMAT);
              const { audioStream } = engine.toStream(text, { rate: TTS_RATE });
              const chunks = [];
              for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
              const data = Buffer.concat(chunks);
              if (data.length === 0) throw new Error("tts 返回空音频");
              buffer = data;
              break;
            } catch (err) {
              lastError = err;
              if (!isTransientTtsError(err) || attempt === GENERATE_MAX_ATTEMPTS) break;
              await new Promise((resolve2) => setTimeout(resolve2, 500 * attempt));
            } finally {
              engine.close();
            }
          }
          if (buffer !== null) {
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, buffer);
            voiceSetMeta(meta, deep, index, key, fileName, {
              ok: true,
              voice,
              rate: TTS_RATE,
              generated_at: (/* @__PURE__ */ new Date()).toISOString()
            });
            generated += 1;
          } else {
            const message = String((lastError == null ? void 0 : lastError.message) ?? lastError ?? "unknown");
            voiceSetMeta(meta, deep, index, key, fileName, { ok: false, error: message.slice(0, 200) });
            failures.push(`${fileName}: ${message.slice(0, 120)}`);
          }
          writeJson(metaFile, meta);
          if (!job.cancelled) await new Promise((resolve2) => setTimeout(resolve2, GENERATE_GAP_MS));
        }
        writeJson(metaFile, meta);
        return { jobId, generated, skipped, cancelled: job.cancelled, total: entries.length, failed: failures.length, failures };
      } finally {
        voiceJobs.delete(jobId);
      }
    }
    case "cancel": {
      const jobId = str(params, ["jobId"]);
      if (jobId) {
        const job = voiceJobs.get(jobId);
        if (!job) return { jobId, found: false, cancelled: false };
        job.cancelled = true;
        return { jobId, found: true, cancelled: true };
      }
      let count = 0;
      voiceJobs.forEach((job) => {
        job.cancelled = true;
        count += 1;
      });
      return { jobId: "", found: count > 0, cancelled: count };
    }
    default:
      return unsupported(action);
  }
}
function userDataDir() {
  const override = String(process.env.OPENEDU_USER_DATA ?? "").trim();
  if (override) return resolve(override);
  if (process.platform === "win32") {
    return resolve(process.env.APPDATA || join(os.homedir(), "AppData", "Roaming"), "openedu");
  }
  return resolve(process.env.XDG_CONFIG_HOME || join(os.homedir(), ".config"), "openedu");
}
function phoneSaveDir(ctx) {
  try {
    const configured = readFileSync(join(userDataDir(), "phone-save-dir.txt"), "utf8").trim();
    if (configured && existsSync(configured) && statSync(configured).isDirectory()) {
      return resolve(configured);
    }
  } catch {
  }
  const fallback = inside(ctx.contentRoot, "tmp");
  mkdirSync(fallback, { recursive: true });
  return fallback;
}
function phoneResolve(ctx, file) {
  const saveDir = phoneSaveDir(ctx);
  const raw = String(file || "").trim();
  if (raw === "data" || raw === "data.json" || raw === "books/data.json") {
    return inside(ctx.contentRoot, "Books/data.json");
  }
  const normalized = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.startsWith("books/content/")) {
    const link = normalized.slice("books/content/".length);
    if (!/^[\w\u4e00-\u9fa5.-]+\.json$/.test(link)) throw new Error("invalidPath");
    const booksRoot = inside(ctx.contentRoot, "Books");
    return findBookContent(booksRoot, link).file;
  }
  return inside(saveDir, normalized);
}
function phoneTmpFile(params) {
  const file = str(params, ["file", "rel"]);
  const fileName = safeName(file || "ocr.json", "ocr.json");
  if (!/\.json$/i.test(fileName)) throw new Error("invalidFileName");
  return fileName;
}
function phoneImageFile(params) {
  const fileName = safeName(str(params, ["file", "name", "rel"]), "");
  if (!/^\d+\.jpe?g$/i.test(fileName)) throw new Error("invalidFileName");
  return fileName.replace(/\.jpeg$/i, ".jpg");
}
function replaceImageLinks(node, from, to) {
  if (Array.isArray(node)) {
    return node.reduce((changed2, item) => replaceImageLinks(item, from, to) || changed2, false);
  }
  if (!node || typeof node !== "object") return false;
  const row = node;
  let changed = false;
  for (const [key, value] of Object.entries(row)) {
    if ((key === "filename" || key === "imageLink") && typeof value === "string") {
      const parts = value.split(",").map((name) => name.trim());
      const next = parts.map((name) => name === from ? to : name);
      if (next.some((name, index) => name !== parts[index])) {
        row[key] = next.join(", ");
        changed = true;
      }
    } else {
      changed = replaceImageLinks(value, from, to) || changed;
    }
  }
  return changed;
}
function phoneBookFile(ctx, params) {
  const link = str(params, ["file", "rel", "link"]);
  if (params.kind === "content" && !/[/\\]/.test(link) && /^[\w\u4e00-\u9fa5.-]+\.json$/i.test(link)) {
    return phoneResolve(ctx, `books/content/${link}`);
  }
  return phoneResolve(ctx, link);
}
async function handlePhone(action, params, ctx) {
  switch (action) {
    case "state":
      return { saveDir: phoneSaveDir(ctx) };
    case "listDir": {
      const saveDir = phoneSaveDir(ctx);
      const rel = str(params, ["rel", "dir"]);
      const target = rel ? inside(saveDir, rel) : saveDir;
      const entries = readdirSync(target, { withFileTypes: true }).map((entry) => {
        const full = join(target, entry.name);
        let size = 0;
        let mtime = 0;
        try {
          const stat = statSync(full);
          size = stat.size;
          mtime = stat.mtimeMs;
        } catch {
        }
        return {
          name: entry.name,
          rel: relOf(saveDir, full),
          isDir: entry.isDirectory(),
          size,
          mtime
        };
      });
      entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || b.mtime - a.mtime);
      return { dir: relOf(saveDir, target) || ".", entries, files: entries.filter((item) => !item.isDir) };
    }
    case "setSaveDir": {
      const raw = str(params, ["dir", "path", "saveDir"]);
      if (!raw || !isAbsolute(raw)) throw new Error("invalidDir");
      const target = resolve(raw);
      if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error("dirMissing");
      accessSync(target, constants.W_OK);
      const config = join(userDataDir(), "phone-save-dir.txt");
      mkdirSync(dirname(config), { recursive: true });
      writeFileSync(config, target, "utf8");
      return { saveDir: target, dir: target };
    }
    case "readImage": {
      const file = phoneResolve(ctx, str(params, ["file", "rel"]));
      return { dataUrl: dataUrlOfFile(file, MAX_IMAGE) };
    }
    case "renameFile": {
      const file = inside(phoneSaveDir(ctx), str(params, ["file", "rel"]));
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error("fileMissing");
      const oldName = basename(file);
      const cleaned = safeName(str(params, ["name", "newName"]), "");
      if (!cleaned) throw new Error("invalidFileName");
      const nextName = /\.[a-z0-9]+$/i.test(cleaned) ? cleaned : `${cleaned}${extname(file)}`;
      const target = inside(dirname(file), nextName);
      if (resolve(file) === resolve(target)) {
        return { file: relOf(phoneSaveDir(ctx), file), name: nextName, jsonUpdated: false };
      }
      if (existsSync(target)) throw new Error("fileExists");
      const jsonFile = phoneTmpFile({ file: str(params, ["jsonFile", "resultFile"]) });
      const jsonPath = inside(inside(ctx.contentRoot, "tmp"), jsonFile);
      renameSync(file, target);
      let jsonUpdated = false;
      if (existsSync(jsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(jsonPath, "utf8"));
          if (replaceImageLinks(parsed, oldName, nextName)) {
            writeFileSync(jsonPath, `${JSON.stringify(parsed, null, 2)}
`, "utf8");
            jsonUpdated = true;
          }
        } catch {
        }
      }
      return { file: relOf(phoneSaveDir(ctx), target), name: nextName, jsonUpdated };
    }
    case "deleteFile": {
      const file = inside(phoneSaveDir(ctx), str(params, ["file", "rel"]));
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error("fileMissing");
      const name = basename(file);
      rmSync(file);
      return { file: relOf(phoneSaveDir(ctx), file), name, deleted: true };
    }
    case "readBookFile": {
      const file = phoneBookFile(ctx, params);
      const result = readTextCapped(file, ctx);
      return { ...result, json: result.text };
    }
    case "writeBookFile": {
      const file = phoneBookFile(ctx, params);
      const text = String(pick(params, ["text", "data", "json"]) ?? "");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text, "utf8");
      return { file: relOf(ctx.contentRoot, file), size: Buffer.byteLength(text, "utf8") };
    }
    case "checkLibrary": {
      const booksRoot = inside(ctx.contentRoot, "Books");
      const dataFile = join(booksRoot, "data.json");
      const data = readJson(dataFile, {});
      const rawList = arr(pick(data, ["books", "chapters"])).map(obj);
      const chapters = rawList.filter((entry) => !!entry.contentLink).map((entry) => ({
        name: entry.name ?? "",
        en: entry.en ?? "",
        icon: entry.icon ?? "",
        contentLink: String(entry.contentLink)
      }));
      return {
        ok: existsSync(booksRoot),
        root: booksRoot,
        dir: join(booksRoot, "content"),
        chapters
      };
    }
    case "saveJson": {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, "tmp"), fileName);
      mkdirSync(dirname(target), { recursive: true });
      const raw = pick(params, ["data", "json", "text"]);
      const text = typeof raw === "string" ? raw : `${JSON.stringify(raw ?? {}, null, 2)}
`;
      writeFileSync(target, text, "utf8");
      return { file: `tmp/${fileName}`, dir: inside(ctx.contentRoot, "tmp"), size: Buffer.byteLength(text, "utf8") };
    }
    case "readJson": {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, "tmp"), fileName);
      if (!existsSync(target)) return { json: "", file: `tmp/${fileName}` };
      const result = readTextCapped(target, ctx);
      return { ...result, json: result.text, file: `tmp/${fileName}` };
    }
    case "deleteJson": {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, "tmp"), fileName);
      rmSync(target, { force: true });
      return { file: `tmp/${fileName}`, deleted: true };
    }
    case "saveImage": {
      const fileName = phoneImageFile(params);
      const target = inside(inside(ctx.contentRoot, "tmp"), fileName);
      const decoded = decodeDataUrl(pick(params, ["dataUrl", "data", "image"]), MAX_IMAGE);
      if (decoded.mime !== "image/jpeg" || decoded.buffer[0] !== 255 || decoded.buffer[1] !== 216) {
        throw new Error("invalidImage");
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      return { file: `tmp/${fileName}`, name: fileName, size: decoded.buffer.length };
    }
    case "getThumb": {
      const file = phoneResolve(ctx, str(params, ["file", "rel"]));
      return dataUrlOfFile(file, MAX_IMAGE);
    }
    case "translate": {
      const text = str(params, ["text"]);
      if (!text.trim()) return { text: "" };
      const target = str(params, ["target", "tl"], "en") || "en";
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const payload = await fetchJson(url, ["translate.googleapis.com"], ctx, {}, 8e3);
      const outer = Array.isArray(payload) ? payload : [];
      const segments = Array.isArray(outer[0]) ? outer[0] : [];
      const translated = segments.map(
        (segment) => Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : ""
      ).join("");
      return { text: translated };
    }
    default:
      return unsupported(action);
  }
}
const IMAGE_EDIT_EXTS = /* @__PURE__ */ new Set([".jpg", ".jpeg", ".png", ".webp"]);
function imageEditTmp(ctx) {
  return inside(ctx.contentRoot, "tmp");
}
function imageEditFile(params) {
  const raw = str(params, ["file", "name", "rel"]);
  if (/[\\/\0]/.test(raw)) throw new Error("invalidFileName");
  const name = safeName(raw, "");
  const ext = extname(name).toLowerCase();
  if (!name || !IMAGE_EDIT_EXTS.has(ext) || name.startsWith("..")) throw new Error("invalidFileName");
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) throw new Error("invalidFileName");
  return ext === ".jpeg" ? `${name.slice(0, -5)}.jpg` : name;
}
function imageEditMagic(buffer, ext) {
  if (ext === ".jpg") return buffer[0] === 255 && buffer[1] === 216;
  if (ext === ".png") return buffer.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]));
  if (ext === ".webp") {
    return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return false;
}
function handleImageEdit(action, params, ctx) {
  const tmp = imageEditTmp(ctx);
  switch (action) {
    case "state": {
      return { dir: "tmp", root: tmp, exists: existsSync(tmp) };
    }
    case "list": {
      if (!existsSync(tmp)) return { dir: "tmp", files: [] };
      const files = readdirSync(tmp, { withFileTypes: true }).filter((entry) => entry.isFile() && IMAGE_EDIT_EXTS.has(extname(entry.name).toLowerCase())).map((entry) => {
        const full = join(tmp, entry.name);
        let size = 0;
        let mtime = 0;
        try {
          const stat = statSync(full);
          size = stat.size;
          mtime = stat.mtimeMs;
        } catch {
        }
        return { name: entry.name, file: entry.name, size, mtime };
      });
      files.sort((a, b) => a.name.localeCompare(b.name, void 0, { numeric: true }));
      return { dir: "tmp", root: tmp, files };
    }
    case "readImage": {
      const file = inside(tmp, imageEditFile(params));
      return { dataUrl: dataUrlOfFile(file, MAX_IMAGE) };
    }
    case "saveImage": {
      const name = imageEditFile(params);
      const decoded = decodeDataUrl(pick(params, ["dataUrl", "data", "image"]), MAX_IMAGE);
      const ext = extname(name).toLowerCase();
      const expected = MIME_BY_EXT[ext];
      if (decoded.mime !== expected || !imageEditMagic(decoded.buffer, ext)) throw new Error("invalidImage");
      mkdirSync(tmp, { recursive: true });
      let target = inside(tmp, name);
      const overwrite = bool(params, ["overwrite"], false);
      if (existsSync(target) && !overwrite) {
        const stem = name.slice(0, -ext.length);
        let suffix = 1;
        while (suffix < 100 && existsSync(inside(tmp, `${stem}_${suffix}${ext}`))) suffix += 1;
        if (suffix >= 100) throw new Error("fileExists");
        target = inside(tmp, `${stem}_${suffix}${ext}`);
      }
      writeFileSync(target, decoded.buffer);
      const actual = basename(target);
      return { file: `tmp/${actual}`, name: actual, size: decoded.buffer.length };
    }
    default:
      return unsupported(action);
  }
}
let oneDriveRootOverride = "";
function oneDriveRoot() {
  if (oneDriveRootOverride) return resolve(oneDriveRootOverride);
  const configured = String(process.env.ONEDRIVE_ROOT ?? "").trim();
  const home = os.homedir();
  if (!configured) return join(home, "OneDrive");
  const expanded = configured.replace(/%USERPROFILE%/gi, home).replace(/\$HOME/gi, home).replace(/^~(?=$|[\\/])/, home);
  return resolve(expanded);
}
function oneDriveResolve(rel) {
  return inside(oneDriveRoot(), String(rel ?? ""));
}
const ONE_DRIVE_IMAGE_EXT = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".svg",
  ".avif"
]);
async function handleOneDrive(action, params, _ctx) {
  switch (action) {
    case "status": {
      const root = oneDriveRoot();
      return { root, exists: existsSync(root) };
    }
    case "list": {
      const target = oneDriveResolve(str(params, ["rel", "relPath", "path"]));
      const root = oneDriveRoot();
      if (!existsSync(target)) throw new Error("NOT_FOUND");
      if (!statSync(target).isDirectory()) throw new Error("NOT_DIRECTORY");
      const entries = readdirSync(target, { withFileTypes: true }).filter((entry) => !entry.isSymbolicLink()).map((entry) => {
        const full = join(target, entry.name);
        const isDirectory = entry.isDirectory();
        let size = 0;
        let mtime = 0;
        try {
          const stat = statSync(full);
          size = stat.size;
          mtime = stat.mtimeMs;
        } catch {
        }
        return {
          name: entry.name,
          relPath: relOf(root, full),
          isDirectory,
          size,
          mtime
        };
      }).sort(
        (a, b) => a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name, "zh-Hans-CN") : Number(b.isDirectory) - Number(a.isDirectory)
      );
      return { root, entries };
    }
    case "readImage": {
      const file = oneDriveResolve(str(params, ["rel", "relPath", "path"]));
      if (!ONE_DRIVE_IMAGE_EXT.has(extname(file).toLowerCase())) throw new Error("NOT_IMAGE");
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error("NOT_FILE");
      return dataUrlOfFile(file, MAX_IMAGE);
    }
    case "open": {
      const file = oneDriveResolve(str(params, ["rel", "relPath", "path"]));
      if (!existsSync(file)) throw new Error("NOT_FOUND");
      return {
        path: file,
        nativeAvailable: false,
        message: "dev 下不调用系统程序，仅返回绝对路径"
      };
    }
    case "setRoot": {
      const root = str(params, ["root", "path"]).trim();
      if (!root) throw new Error("invalidRoot");
      oneDriveRootOverride = resolve(root.replace(/^~(?=$|[\\/])/, os.homedir()));
      return { root: oneDriveRoot(), devOnly: true };
    }
    default:
      return unsupported(action);
  }
}
const mainDir$2 = path.dirname(fileURLToPath(import.meta.url));
const defaultContentRoot$1 = path.resolve(mainDir$2, "../../../img-library/openEDU");
function buildContext() {
  const root = resolveContentRoot(defaultContentRoot$1);
  return {
    contentRoot: root,
    desktopRoot: path.resolve(mainDir$2, "../../desktop"),
    safeResolve: (rel) => {
      const full = path.resolve(root, rel || ".");
      const check = path.relative(root, full);
      return check.startsWith("..") || path.isAbsolute(check) ? null : full;
    },
    decodeText: (buf) => {
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(buf);
      } catch {
        try {
          return new TextDecoder("gbk").decode(buf);
        } catch {
          return buf.toString("utf8");
        }
      }
    },
    encodeRel: (rel) => rel.split("/").map(encodeURIComponent).join("/"),
    fetchWithTimeout: (url, init, timeoutMs) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
    }
  };
}
function registerDataAdminIpc() {
  ipcMain.handle("data-admin:module", async (_event, payload) => {
    const body = payload && typeof payload === "object" ? payload : {};
    const namespace = body.namespace;
    const action = typeof body.action === "string" ? body.action : "";
    const rawParams = body.params;
    const params = rawParams && typeof rawParams === "object" && !Array.isArray(rawParams) ? rawParams : {};
    if (!isAdminDataNamespace(namespace) || !action) throw new Error("invalidRequest");
    return handleModuleRequest(namespace, action, params, buildContext());
  });
}
const mainDir$1 = path.dirname(fileURLToPath(import.meta.url));
const defaultContentRoot = path.resolve(mainDir$1, "../../../img-library/openEDU");
function asPatch(payload) {
  const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const patch = {};
  for (const key of ["contentRoot", "profileLocation"]) {
    if (body[key] === void 0) continue;
    if (typeof body[key] !== "string") throw new Error(`invalid ${key}`);
    patch[key] = body[key];
  }
  return patch;
}
function registerSystemConfigIpc() {
  ipcMain.handle("system-config:get", async () => getSystemConfigView(defaultContentRoot));
  ipcMain.handle("system-config:set", async (_event, payload) => {
    setSystemConfig(asPatch(payload));
    return getSystemConfigView(defaultContentRoot);
  });
  ipcMain.handle("system-config:pick-directory", async () => {
    const result = await dialog.showOpenDialog({
      title: "OpenEDU",
      properties: ["openDirectory", "createDirectory"]
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
}
const mainDir = path.dirname(fileURLToPath(import.meta.url));
function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    title: "OpenEDU V2",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(mainDir, "preload.mjs")
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(mainDir, "../dist/index.html"));
  }
}
void app.whenReady().then(() => {
  registerSystemConfigIpc();
  registerUserProfileIpc();
  registerDataAdminIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
