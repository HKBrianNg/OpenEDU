import { ipcMain as a, app as h, BrowserWindow as N } from "electron";
import i from "node:path";
import { fileURLToPath as W } from "node:url";
import d from "node:crypto";
import s from "node:fs";
import j from "node:os";
const I = /^[A-Za-z0-9._-]+$/;
let u = null;
const D = "root", $ = "root@openedu.local", b = "12345678";
function v(e) {
  const n = d.randomBytes(16).toString("hex"), t = d.scryptSync(e, n, 32).toString("hex");
  return `scrypt$${n}$${t}`;
}
function C() {
  const e = f(), n = i.join(e, `${D}.json`);
  if (s.existsSync(n)) return;
  const t = {
    name: D,
    email: $,
    role: "admin",
    password: v(b),
    preference: _(void 0)
  };
  try {
    s.mkdirSync(e, { recursive: !0 }), s.writeFileSync(n, `${JSON.stringify(t, null, 2)}
`, { encoding: "utf8", flag: "wx" });
  } catch {
  }
}
function x() {
  const e = process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION;
  if (!e || !e.trim()) return null;
  const n = e.trim(), t = n.startsWith("~") ? i.join(j.homedir(), n.slice(1).replace(/^[\\/]/, "")) : n;
  return i.isAbsolute(t) ? t : i.resolve(t);
}
function f() {
  return x() ?? i.join(j.homedir(), "OpenEDUProfiles");
}
function w() {
  return i.join(f(), ".session.json");
}
function A(e) {
  s.mkdirSync(f(), { recursive: !0 }), s.writeFileSync(w(), `${JSON.stringify(e, null, 2)}
`, "utf8"), u = e;
}
function S() {
  u = null;
  try {
    s.unlinkSync(w());
  } catch {
  }
}
function P() {
  if (u) return u;
  try {
    const e = JSON.parse(s.readFileSync(w(), "utf8"));
    return typeof e.token != "string" || typeof e.userId != "string" || typeof e.role != "string" ? null : (u = { token: e.token, userId: e.userId, role: e.role }, u);
  } catch {
    return null;
  }
}
function k() {
  const e = f();
  return s.existsSync(e) ? s.readdirSync(e, { withFileTypes: !0 }).filter((n) => n.isFile() && n.name.endsWith(".json") && !n.name.startsWith(".")).map((n) => i.join(e, n.name)) : [];
}
function m(e, n = !1) {
  return typeof e == "boolean" ? e : n;
}
function _(e) {
  const n = e && typeof e == "object" ? e : {}, t = n.notifications && typeof n.notifications == "object" ? n.notifications : {}, r = n.privacy && typeof n.privacy == "object" ? n.privacy : {}, o = typeof n.language == "string" && n.language ? n.language : "zh-CN", c = n.theme === "dark" || n.theme === "light" ? n.theme : "light";
  return {
    language: o,
    theme: c,
    notifications: {
      email: m(t.email),
      push: m(t.push),
      sms: m(t.sms)
    },
    privacy: {
      profile_public: m(r.profile_public),
      show_email: m(r.show_email)
    }
  };
}
function p(e) {
  try {
    const n = JSON.parse(s.readFileSync(e, "utf8"));
    return !n || typeof n.name != "string" || typeof n.email != "string" || typeof n.password != "string" ? null : {
      name: n.name,
      email: n.email,
      role: typeof n.role == "string" && n.role ? n.role : "user",
      password: n.password,
      preference: n.preference
    };
  } catch {
    return null;
  }
}
function F(e, n) {
  return {
    id: i.basename(e, ".json"),
    name: n.name,
    nickname: n.name,
    email: n.email,
    role: n.role
  };
}
function V(e, n) {
  try {
    if (!n.startsWith("scrypt$")) return e === n;
    const t = n.split("$");
    if (t.length !== 3) return !1;
    const r = t[1], o = Buffer.from(t[2], "hex"), c = d.scryptSync(e, r, o.length);
    return c.length === o.length && d.timingSafeEqual(c, o);
  } catch {
    return !1;
  }
}
function B(e) {
  const n = e.trim().toLowerCase();
  if (!n) return null;
  for (const t of k()) {
    const r = p(t);
    if (!r) continue;
    const o = i.basename(t, ".json").toLowerCase();
    if (r.email.toLowerCase() === n || r.name.toLowerCase() === n || o === n)
      return { file: t, profile: r };
  }
  return null;
}
function J(e) {
  const n = (e == null ? void 0 : e.identifier) || (e == null ? void 0 : e.email) || "", t = B(n);
  if (!t) return { ok: !1, code: "USER_NOT_FOUND" };
  if (!V((e == null ? void 0 : e.password) || "", t.profile.password))
    return { ok: !1, code: "INVALID_PASSWORD" };
  const r = F(t.file, t.profile), o = `local-${d.randomUUID()}`;
  return A({ token: o, userId: r.id, role: r.role }), {
    ok: !0,
    token: o,
    user: r,
    preference: _(t.profile.preference)
  };
}
function q(e) {
  const n = (e == null ? void 0 : e.token) || "", t = (e == null ? void 0 : e.id) || "";
  if (!n || !I.test(t)) return { ok: !1, code: "INVALID_SESSION" };
  const r = P();
  if (!r || r.token !== n || r.userId !== t)
    return S(), { ok: !1, code: "INVALID_SESSION" };
  const o = i.join(f(), `${t}.json`), c = p(o);
  if (!c)
    return S(), { ok: !1, code: "USER_NOT_FOUND" };
  const l = F(o, c);
  return r.role = l.role, A(r), { ok: !0, role: l.role, user: l };
}
function z() {
  return S(), { ok: !0 };
}
function R(e) {
  const n = typeof e.token == "string" ? e.token : "", t = typeof e.id == "string" && I.test(e.id) ? e.id : "", r = P();
  if (!n || !t || !r || r.token !== n || r.userId !== t)
    return "INVALID_SESSION";
  const o = p(i.join(f(), `${t}.json`));
  return o ? o.role !== "admin" ? "FORBIDDEN" : null : "INVALID_SESSION";
}
function M(e) {
  const n = R(e);
  if (n) return { ok: !1, code: n };
  const t = [];
  for (const r of k()) {
    const o = p(r);
    o && t.push({
      id: i.basename(r, ".json"),
      name: o.name,
      email: o.email,
      role: o.role
    });
  }
  return { ok: !0, users: t };
}
function H(e) {
  const n = R(e);
  if (n) return { ok: !1, code: n };
  const t = typeof e.userId == "string" ? e.userId.trim() : "", r = typeof e.name == "string" ? e.name.trim() : "", o = typeof e.email == "string" ? e.email.trim() : "", c = typeof e.password == "string" ? e.password : "", l = e.role === "admin" ? "admin" : "user";
  if (!t || !r || !o || !c) return { ok: !1, code: "INVALID_INPUT" };
  if (!I.test(t) || t.startsWith(".")) return { ok: !1, code: "ID_INVALID" };
  if (c.length < 8) return { ok: !1, code: "WEAK_PASSWORD" };
  for (const L of k()) {
    const g = p(L);
    if (g && (i.basename(L, ".json").toLowerCase() === t.toLowerCase() || g.name.toLowerCase() === r.toLowerCase() || g.email.toLowerCase() === o.toLowerCase()))
      return { ok: !1, code: "DUPLICATE" };
  }
  const O = f(), U = i.join(O, `${t}.json`), T = {
    name: r,
    email: o,
    role: l,
    password: v(c),
    preference: _(void 0)
  };
  try {
    s.mkdirSync(O, { recursive: !0 }), s.writeFileSync(U, `${JSON.stringify(T, null, 2)}
`, { encoding: "utf8", flag: "wx" });
  } catch {
    return { ok: !1, code: "WRITE_FAILED" };
  }
  return { ok: !0, user: { id: t, name: r, email: o, role: l } };
}
function K() {
  C(), a.handle("profile:login", async (e, n) => J(n)), a.handle(
    "profile:restore-session",
    async (e, n) => q(n)
  ), a.handle("profile:logout", async () => z()), a.handle(
    "profile:list",
    async (e, n) => M(n)
  ), a.handle(
    "profile:create",
    async (e, n) => H(n)
  );
}
const y = i.dirname(W(import.meta.url));
function E() {
  const e = new N({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    title: "OpenEDU V2",
    webPreferences: {
      nodeIntegration: !1,
      contextIsolation: !0,
      preload: i.join(y, "preload.mjs")
    }
  }), n = process.env.VITE_DEV_SERVER_URL;
  n ? e.loadURL(n) : e.loadFile(i.join(y, "../dist/index.html"));
}
h.whenReady().then(() => {
  K(), E(), h.on("activate", () => {
    N.getAllWindows().length === 0 && E();
  });
});
h.on("window-all-closed", () => {
  process.platform !== "darwin" && h.quit();
});
