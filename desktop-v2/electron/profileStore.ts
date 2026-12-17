import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface NotificationPreference {
  email: boolean;
  push: boolean;
  sms: boolean;
}

export interface PrivacyPreference {
  profile_public: boolean;
  show_email: boolean;
}

export interface UserPreference {
  language: string;
  theme: string;
  notifications: NotificationPreference;
  privacy: PrivacyPreference;
}

export interface PublicUser {
  id: string;
  name: string;
  nickname: string;
  email: string;
  role: string;
}

export interface LoginResult {
  ok: boolean;
  code?: string;
  token?: string;
  user?: PublicUser;
  preference?: UserPreference;
}

export interface RestoreSessionResult {
  ok: boolean;
  code?: string;
  role?: string;
  user?: PublicUser;
}

interface UserProfile {
  name: string;
  email: string;
  role: string;
  password: string;
  preference?: unknown;
}

interface SessionRecord {
  token: string;
  userId: string;
  role: string;
}

const SAFE_FILE_ID = /^[A-Za-z0-9._-]+$/;

let activeSession: SessionRecord | null = null;

const ROOT_ID = 'root';
const ROOT_EMAIL = 'root@openedu.local';
const ROOT_DEFAULT_PASSWORD = '12345678';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(password, salt, 32).toString('hex');
  return `scrypt$${salt}$${digest}`;
}

/** 保证全新安装也能登入：首次启动写入内置管理员账号，已有档案则不覆盖。 */
export function ensureBuiltInRoot(): void {
  const dir = profileDirectory();
  const file = path.join(dir, `${ROOT_ID}.json`);
  if (fs.existsSync(file)) return;
  const profile = {
    name: ROOT_ID,
    email: ROOT_EMAIL,
    role: 'admin',
    password: hashPassword(ROOT_DEFAULT_PASSWORD),
    preference: normalizePreference(undefined),
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch {
    /* profile directory unavailable; existing profiles stay usable */
  }
}

function configuredProfileDir(): string | null {
  const raw = process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION;
  if (!raw || !raw.trim()) return null;
  const value = raw.trim();
  const expanded = value.startsWith('~')
    ? path.join(os.homedir(), value.slice(1).replace(/^[\\/]/, ''))
    : value;
  return path.isAbsolute(expanded) ? expanded : path.resolve(expanded);
}

/** 与旧版 desktop 共用同一默认用户档案目录。 */
export function profileDirectory(): string {
  return configuredProfileDir() ?? path.join(os.homedir(), 'OpenEDUProfiles');
}

function sessionFile(): string {
  return path.join(profileDirectory(), '.session.json');
}

function writeSession(session: SessionRecord): void {
  fs.mkdirSync(profileDirectory(), { recursive: true });
  fs.writeFileSync(sessionFile(), `${JSON.stringify(session, null, 2)}\n`, 'utf8');
  activeSession = session;
}

function clearSession(): void {
  activeSession = null;
  try {
    fs.unlinkSync(sessionFile());
  } catch {
    // 会话文件不存在时无需处理。
  }
}

function loadSession(): SessionRecord | null {
  if (activeSession) return activeSession;
  try {
    const raw = JSON.parse(fs.readFileSync(sessionFile(), 'utf8')) as Partial<SessionRecord>;
    if (
      typeof raw.token !== 'string' ||
      typeof raw.userId !== 'string' ||
      typeof raw.role !== 'string'
    ) {
      return null;
    }
    activeSession = { token: raw.token, userId: raw.userId, role: raw.role };
    return activeSession;
  } catch {
    return null;
  }
}

function listProfileFiles(): string[] {
  const dir = profileDirectory();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.'))
    .map((entry) => path.join(dir, entry.name));
}

function boolValue(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizePreference(value: unknown): UserPreference {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const notifications =
    raw.notifications && typeof raw.notifications === 'object'
      ? (raw.notifications as Record<string, unknown>)
      : {};
  const privacy =
    raw.privacy && typeof raw.privacy === 'object'
      ? (raw.privacy as Record<string, unknown>)
      : {};
  const language = typeof raw.language === 'string' && raw.language ? raw.language : 'zh-CN';
  const theme = raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : 'light';
  return {
    language,
    theme,
    notifications: {
      email: boolValue(notifications.email),
      push: boolValue(notifications.push),
      sms: boolValue(notifications.sms),
    },
    privacy: {
      profile_public: boolValue(privacy.profile_public),
      show_email: boolValue(privacy.show_email),
    },
  };
}

function readProfile(file: string): UserProfile | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<UserProfile>;
    if (
      !raw ||
      typeof raw.name !== 'string' ||
      typeof raw.email !== 'string' ||
      typeof raw.password !== 'string'
    ) {
      return null;
    }
    return {
      name: raw.name,
      email: raw.email,
      role: typeof raw.role === 'string' && raw.role ? raw.role : 'user',
      password: raw.password,
      preference: raw.preference,
    };
  } catch {
    return null;
  }
}

function publicUser(file: string, profile: UserProfile): PublicUser {
  return {
    id: path.basename(file, '.json'),
    name: profile.name,
    nickname: profile.name,
    email: profile.email,
    role: profile.role,
  };
}

function verifyPassword(password: string, stored: string): boolean {
  try {
    if (!stored.startsWith('scrypt$')) return password === stored;
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const salt = parts[1];
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function findByIdentifier(identifier: string): { file: string; profile: UserProfile } | null {
  const key = identifier.trim().toLowerCase();
  if (!key) return null;
  for (const file of listProfileFiles()) {
    const profile = readProfile(file);
    if (!profile) continue;
    const id = path.basename(file, '.json').toLowerCase();
    if (
      profile.email.toLowerCase() === key ||
      profile.name.toLowerCase() === key ||
      id === key
    ) {
      return { file, profile };
    }
  }
  return null;
}

/** 真实登录：读取本地 UserProfile JSON，用 scrypt 校验密码并写入会话。 */
export function loginWithProfile(payload: {
  identifier?: string;
  email?: string;
  password?: string;
}): LoginResult {
  const identifier = payload?.identifier || payload?.email || '';
  const found = findByIdentifier(identifier);
  if (!found) return { ok: false, code: 'USER_NOT_FOUND' };
  if (!verifyPassword(payload?.password || '', found.profile.password)) {
    return { ok: false, code: 'INVALID_PASSWORD' };
  }
  const user = publicUser(found.file, found.profile);
  const token = `local-${crypto.randomUUID()}`;
  writeSession({ token, userId: user.id, role: user.role });
  return {
    ok: true,
    token,
    user,
    preference: normalizePreference(found.profile.preference),
  };
}

/** 刷新后重新从档案读取角色，不信任渲染层保存的 role。 */
export function restoreProfileSession(payload: {
  token?: string;
  id?: string;
}): RestoreSessionResult {
  const token = payload?.token || '';
  const id = payload?.id || '';
  if (!token || !SAFE_FILE_ID.test(id)) return { ok: false, code: 'INVALID_SESSION' };
  const session = loadSession();
  if (!session || session.token !== token || session.userId !== id) {
    clearSession();
    return { ok: false, code: 'INVALID_SESSION' };
  }
  const file = path.join(profileDirectory(), `${id}.json`);
  const profile = readProfile(file);
  if (!profile) {
    clearSession();
    return { ok: false, code: 'USER_NOT_FOUND' };
  }
  const user = publicUser(file, profile);
  session.role = user.role;
  writeSession(session);
  return { ok: true, role: user.role, user };
}

export function logoutProfile(): { ok: true } {
  clearSession();
  return { ok: true };
}

export interface ProfileSummary {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface ListProfilesResult {
  ok: boolean;
  code?: string;
  users?: ProfileSummary[];
}

export interface CreateProfileResult {
  ok: boolean;
  code?: string;
  user?: ProfileSummary;
}

/** 以主进程的会话与档案角色为准，不信任渲染层传入的 role。 */
function requireAdmin(payload: Record<string, unknown>): string | null {
  const token = typeof payload.token === 'string' ? payload.token : '';
  const id = typeof payload.id === 'string' && SAFE_FILE_ID.test(payload.id) ? payload.id : '';
  const session = loadSession();
  if (!token || !id || !session || session.token !== token || session.userId !== id) {
    return 'INVALID_SESSION';
  }
  const profile = readProfile(path.join(profileDirectory(), `${id}.json`));
  if (!profile) return 'INVALID_SESSION';
  if (profile.role !== 'admin') return 'FORBIDDEN';
  return null;
}

export function listProfiles(payload: Record<string, unknown>): ListProfilesResult {
  const denied = requireAdmin(payload);
  if (denied) return { ok: false, code: denied };

  const users: ProfileSummary[] = [];
  for (const file of listProfileFiles()) {
    const profile = readProfile(file);
    if (!profile) continue;
    users.push({
      id: path.basename(file, '.json'),
      name: profile.name,
      email: profile.email,
      role: profile.role,
    });
  }
  return { ok: true, users };
}

export function createProfile(payload: Record<string, unknown>): CreateProfileResult {
  const denied = requireAdmin(payload);
  if (denied) return { ok: false, code: denied };

  const id = typeof payload.userId === 'string' ? payload.userId.trim() : '';
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const password = typeof payload.password === 'string' ? payload.password : '';
  const role = payload.role === 'admin' ? 'admin' : 'user';

  if (!id || !name || !email || !password) return { ok: false, code: 'INVALID_INPUT' };
  if (!SAFE_FILE_ID.test(id) || id.startsWith('.')) return { ok: false, code: 'ID_INVALID' };
  if (password.length < 8) return { ok: false, code: 'WEAK_PASSWORD' };

  for (const existing of listProfileFiles()) {
    const profile = readProfile(existing);
    if (!profile) continue;
    if (
      path.basename(existing, '.json').toLowerCase() === id.toLowerCase() ||
      profile.name.toLowerCase() === name.toLowerCase() ||
      profile.email.toLowerCase() === email.toLowerCase()
    ) {
      return { ok: false, code: 'DUPLICATE' };
    }
  }

  const dir = profileDirectory();
  const file = path.join(dir, `${id}.json`);
  const next = {
    name,
    email,
    role,
    password: hashPassword(password),
    preference: normalizePreference(undefined),
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch {
    return { ok: false, code: 'WRITE_FAILED' };
  }
  return { ok: true, user: { id, name, email, role } };
}

// ── 学习进度（离线模式：按用户存 <id>.progress.json，不经 worker） ──────────

export type StoredProgressStatus = 'pending' | 'learning' | 'mastered';

export interface StoredProgressEntry {
  status: StoredProgressStatus;
  chapter: string;
  zh: string;
  course: string;
  en?: string;
}

export type StoredProgressMap = Record<string, StoredProgressEntry>;

export interface LoadProgressResult {
  ok: boolean;
  code?: string;
  data?: StoredProgressMap;
}

export interface SaveProgressResult {
  ok: boolean;
  code?: string;
}

/** 附属数据只允许当前会话用户读写，渲染层不能改别人的 JSON。 */
function ownScopedFile(id: string, suffix: string): string | null {
  if (!SAFE_FILE_ID.test(id)) return null;
  const session = loadSession();
  if (!session || session.userId !== id) return null;
  return path.join(profileDirectory(), `${id}.${suffix}.json`);
}

function normalizeStoredProgress(value: unknown): StoredProgressMap {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const result: StoredProgressMap = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    if (
      entry.status !== 'pending' &&
      entry.status !== 'learning' &&
      entry.status !== 'mastered'
    ) {
      continue;
    }
    result[key] = {
      status: entry.status,
      chapter: typeof entry.chapter === 'string' ? entry.chapter : '',
      zh: typeof entry.zh === 'string' ? entry.zh : '',
      course: typeof entry.course === 'string' && entry.course ? entry.course : 'EnglishWord',
      ...(typeof entry.en === 'string' ? { en: entry.en } : {}),
    };
  }
  return result;
}

export function loadProfileProgress(payload: { id?: string }): LoadProgressResult {
  const file = ownScopedFile(payload?.id || '', 'progress');
  if (!file) return { ok: false, code: 'FORBIDDEN' };
  if (!fs.existsSync(file)) return { ok: true, data: {} };
  try {
    return {
      ok: true,
      data: normalizeStoredProgress(JSON.parse(fs.readFileSync(file, 'utf8'))),
    };
  } catch {
    return { ok: false, code: 'READ_FAILED' };
  }
}

export function saveProfileProgress(payload: {
  id?: string;
  progress?: unknown;
}): SaveProgressResult {
  const file = ownScopedFile(payload?.id || '', 'progress');
  if (!file) return { ok: false, code: 'FORBIDDEN' };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `${JSON.stringify(normalizeStoredProgress(payload?.progress), null, 2)}\n`,
      'utf8',
    );
    return { ok: true };
  } catch {
    return { ok: false, code: 'WRITE_FAILED' };
  }
}
