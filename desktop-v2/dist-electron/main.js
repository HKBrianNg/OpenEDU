import { ipcMain, app, BrowserWindow, shell } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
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
function configuredProfileDir() {
  const raw = process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION;
  if (!raw || !raw.trim()) return null;
  const value = raw.trim();
  const expanded = value.startsWith("~") ? path.join(os.homedir(), value.slice(1).replace(/^[\\/]/, "")) : value;
  return path.isAbsolute(expanded) ? expanded : path.resolve(expanded);
}
function profileDirectory() {
  return configuredProfileDir() ?? path.join(os.homedir(), "OpenEDUProfiles");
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
  registerUserProfileIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
