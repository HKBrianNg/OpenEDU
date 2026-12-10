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
