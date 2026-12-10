import { ipcMain, app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
const SAFE_FILE_ID = /^[A-Za-z0-9._-]+$/;
let activeSession = null;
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
function registerUserProfileIpc() {
  ipcMain.handle("profile:login", async (_event, payload) => loginWithProfile(payload));
  ipcMain.handle(
    "profile:restore-session",
    async (_event, payload) => restoreProfileSession(payload)
  );
  ipcMain.handle("profile:logout", async () => logoutProfile());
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
