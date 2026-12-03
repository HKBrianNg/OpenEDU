// desktop/electron/userProfiles.ts
//
// 本地用户档案：每个用户一个 JSON 文件。
// 目录优先取 .env 的 PROFILE_LOCATION；未设置时放在 <dataRoot>/UserProfile。
// 登录、注册、偏好读写都走这里，不再依赖 worker 的 auth/preferences 接口。
//
// JSON 形状：
// {
//   "name": "admin",
//   "email": "admin@example.com",
//   "role": "admin",
//   "password": "scrypt$<salt>$<hash>",
//   "preference": { "language": "zh-CN", "theme": "light" }
// }

import { ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveDataRoot } from './dataRoot'

export interface NotificationPreference {
  email: boolean
  push: boolean
  sms: boolean
}

export interface PrivacyPreference {
  profile_public: boolean
  show_email: boolean
}

export interface UserPreference {
  language: string
  theme: string
  notifications: NotificationPreference
  privacy: PrivacyPreference
}

type UserPreferencePatch = Partial<Omit<UserPreference, 'notifications' | 'privacy'>> & {
  notifications?: Partial<NotificationPreference>
  privacy?: Partial<PrivacyPreference>
}

export interface UserProfile {
  name: string
  email: string
  role: string
  password: string
  preference: UserPreference
}

export interface PublicUser {
  id: string
  name: string
  nickname: string
  email: string
  role: string
}

interface LoginPayload {
  identifier?: string
  email?: string
  password: string
}

interface RegisterPayload {
  email: string
  nickname: string
  password: string
}

interface PreferencePayload {
  id: string
  preference: UserPreferencePatch
}

interface SessionRecord {
  token: string
  userId: string
  role: string
}

interface StoredProgressEntry {
  status: 'pending' | 'learning' | 'mastered'
  chapter: string
  zh: string
  course: string
}

type StoredProgressMap = Record<string, StoredProgressEntry>

interface StoredCalendarEvent {
  id: string
  date: string
  title: string
  time?: string
  note?: string
}

const SAFE_FILE_ID = /^[A-Za-z0-9._-]+$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// 主进程侧登录会话：渲染层隐藏菜单只是 UI，管理 IPC 必须在这里独立校验。
// session 文件随本地档案一起落盘，渲染层刷新后可用已保存的 token 恢复。
let activeSession: SessionRecord | null = null

/** Desktop 离线模式的用户档案目录：可用 .env 的 PROFILE_LOCATION 独立指定。 */
function configuredProfileDir(): string | null {
  const raw = process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION
  if (!raw || !raw.trim()) return null
  const value = raw.trim()
  const expanded = value.startsWith('~')
    ? path.join(os.homedir(), value.slice(1).replace(/^[\\/]/, ''))
    : value
  return path.isAbsolute(expanded) ? expanded : path.resolve(expanded)
}

function profileDir(): string {
  return configuredProfileDir() ?? path.join(resolveDataRoot(), 'UserProfile')
}

function sessionFile(): string {
  return path.join(profileDir(), '.session.json')
}

function writeSession(session: SessionRecord): void {
  fs.mkdirSync(profileDir(), { recursive: true })
  fs.writeFileSync(sessionFile(), `${JSON.stringify(session, null, 2)}\n`, 'utf8')
  activeSession = session
}

function clearSession(): void {
  activeSession = null
  try {
    fs.unlinkSync(sessionFile())
  } catch {
    // 文件本来就不存在时无需处理
  }
}

function loadSession(): SessionRecord | null {
  if (activeSession) return activeSession
  try {
    const raw = JSON.parse(fs.readFileSync(sessionFile(), 'utf8')) as Partial<SessionRecord>
    if (
      typeof raw.token !== 'string' ||
      typeof raw.userId !== 'string' ||
      typeof raw.role !== 'string'
    ) {
      return null
    }
    activeSession = { token: raw.token, userId: raw.userId, role: raw.role }
    return activeSession
  } catch {
    return null
  }
}

/** 写个人档案时必须限定为当前登录用户，渲染层不能改别人的 JSON。 */
function ownProfileFile(id: string): string | null {
  if (!SAFE_FILE_ID.test(id)) return null
  if (!activeSession || activeSession.userId !== id) return null
  const file = path.join(profileDir(), `${id}.json`)
  return fs.existsSync(file) ? file : null
}

/** 读写用户附属数据（progress/calendar）：同样限定为当前登录用户。 */
function ownScopedFile(id: string, suffix: string): string | null {
  if (!SAFE_FILE_ID.test(id)) return null
  if (!activeSession || activeSession.userId !== id) return null
  return path.join(profileDir(), `${id}.${suffix}.json`)
}

function normalizeStoredProgress(value: unknown): StoredProgressMap {
  const raw = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
  const result: StoredProgressMap = {}
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (
      entry.status !== 'pending' &&
      entry.status !== 'learning' &&
      entry.status !== 'mastered'
    ) {
      continue
    }
    result[key] = {
      status: entry.status,
      chapter: typeof entry.chapter === 'string' ? entry.chapter : '',
      zh: typeof entry.zh === 'string' ? entry.zh : '',
      course: typeof entry.course === 'string' && entry.course ? entry.course : 'EnglishWord',
    }
  }
  return result
}

function normalizeStoredEvents(value: unknown): StoredCalendarEvent[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : crypto.randomUUID(),
      date: typeof item.date === 'string' ? item.date : '',
      title: typeof item.title === 'string' ? item.title : '',
      time: typeof item.time === 'string' ? item.time : undefined,
      note: typeof item.note === 'string' ? item.note : undefined,
    }))
    .filter((event) => event.date && event.title)
}

/** 管理后台 IPC 的统一权限入口：只认渲染层已经恢复过的会话。 */
export function isAdminSession(): boolean {
  return activeSession?.role === 'admin'
}

/** 包装管理后台 IPC：非 admin 会话一律返回统一 FORBIDDEN，不执行真实逻辑。 */
export function registerAdminHandler(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAdminSession()) {
      return { ok: false, code: 'FORBIDDEN', error: 'FORBIDDEN' }
    }
    return listener(event, ...args)
  })
}

function listProfileFiles(): string[] {
  const dir = profileDir()
  fs.mkdirSync(dir, { recursive: true })
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => path.join(dir, entry.name))
}

function boolValue(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function normalizePreference(value: unknown): UserPreference {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const notifications =
    raw.notifications && typeof raw.notifications === 'object'
      ? (raw.notifications as Record<string, unknown>)
      : {}
  const privacy =
    raw.privacy && typeof raw.privacy === 'object'
      ? (raw.privacy as Record<string, unknown>)
      : {}
  const language = typeof raw.language === 'string' && raw.language ? raw.language : 'zh-CN'
  const theme = raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : 'light'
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
  }
}

function readProfile(file: string): UserProfile | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<UserProfile>
    if (
      !raw ||
      typeof raw.name !== 'string' ||
      typeof raw.email !== 'string' ||
      typeof raw.password !== 'string'
    ) {
      return null
    }
    return {
      name: raw.name,
      email: raw.email,
      role: typeof raw.role === 'string' && raw.role ? raw.role : 'user',
      password: raw.password,
      preference: normalizePreference(raw.preference),
    }
  } catch {
    return null
  }
}

function publicUser(file: string, profile: UserProfile): PublicUser {
  return {
    id: path.basename(file, '.json'),
    name: profile.name,
    nickname: profile.name,
    email: profile.email,
    role: profile.role,
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

function verifyPassword(password: string, stored: string): boolean {
  try {
    // 手工维护的 JSON 若暂时写了明文，也允许登录；注册一律写入加盐哈希。
    if (!stored.startsWith('scrypt$')) return password === stored
    const parts = stored.split('$')
    if (parts.length !== 3) return false
    const salt = parts[1]
    const expected = Buffer.from(parts[2], 'hex')
    const actual = crypto.scryptSync(password, salt, expected.length)
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function findByIdentifier(identifier: string): { file: string; profile: UserProfile } | null {
  const key = identifier.trim().toLowerCase()
  if (!key) return null
  for (const file of listProfileFiles()) {
    const profile = readProfile(file)
    if (!profile) continue
    const id = path.basename(file, '.json').toLowerCase()
    if (
      profile.email.toLowerCase() === key ||
      profile.name.toLowerCase() === key ||
      id === key
    ) {
      return { file, profile }
    }
  }
  return null
}

function emailExists(email: string): boolean {
  const key = email.trim().toLowerCase()
  return listProfileFiles().some((file) => readProfile(file)?.email.toLowerCase() === key)
}

function nameExists(name: string): boolean {
  const key = name.trim().toLowerCase()
  return listProfileFiles().some((file) => {
    const profile = readProfile(file)
    return (
      profile?.name.toLowerCase() === key ||
      path.basename(file, '.json').toLowerCase() === key
    )
  })
}

function makeFileName(name: string): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'user'
  let candidate = base
  let n = 2
  while (fs.existsSync(path.join(profileDir(), `${candidate}.json`))) {
    candidate = `${base}-${n++}`
  }
  return candidate
}

export function registerUserProfileIpc(): void {
  ipcMain.handle(
    'profile:login',
    async (_event: unknown, payload: LoginPayload) => {
      const identifier = payload?.identifier || payload?.email || ''
      const found = findByIdentifier(identifier)
      if (!found) return { ok: false, code: 'USER_NOT_FOUND' }
      if (!verifyPassword(payload?.password || '', found.profile.password)) {
        return { ok: false, code: 'INVALID_PASSWORD' }
      }
      const user = publicUser(found.file, found.profile)
      const token = `local-${crypto.randomUUID()}`
      writeSession({ token, userId: user.id, role: user.role })
      return {
        ok: true,
        token,
        user,
        preference: found.profile.preference,
      }
    },
  )

  // 渲染层刷新后用已保存的 token 恢复主进程会话；角色始终从本地档案重读，
  // 不信任渲染层传来的 role。
  ipcMain.handle(
    'profile:restore-session',
    async (_event: unknown, payload: { token?: string; id?: string }) => {
      const token = payload?.token || ''
      const id = payload?.id || ''
      if (!token || !SAFE_FILE_ID.test(id)) return { ok: false, code: 'INVALID_SESSION' }
      const session = loadSession()
      if (!session || session.token !== token || session.userId !== id) {
        clearSession()
        return { ok: false, code: 'INVALID_SESSION' }
      }
      const profile = readProfile(path.join(profileDir(), `${id}.json`))
      if (!profile) {
        clearSession()
        return { ok: false, code: 'USER_NOT_FOUND' }
      }
      session.role = profile.role
      writeSession(session)
      return { ok: true, role: session.role }
    },
  )

  ipcMain.handle('profile:logout', async () => {
    clearSession()
    return { ok: true }
  })

  ipcMain.handle(
    'profile:check-email',
    async (_event: unknown, payload: { email?: string }) => {
      const email = payload?.email || ''
      return { available: Boolean(email) && !emailExists(email) }
    },
  )

  ipcMain.handle(
    'profile:check-nickname',
    async (_event: unknown, payload: { nickname?: string }) => {
      const nickname = payload?.nickname || ''
      return { available: Boolean(nickname) && !nameExists(nickname) }
    },
  )

  ipcMain.handle(
    'profile:register',
    async (_event: unknown, payload: RegisterPayload) => {
      const email = (payload?.email || '').trim().toLowerCase()
      const nickname = (payload?.nickname || '').trim()
      const password = payload?.password || ''

      if (!EMAIL_RE.test(email)) return { ok: false, code: 'INVALID_EMAIL' }
      if (nickname.length < 2) return { ok: false, code: 'INVALID_NICKNAME' }
      if (password.length < 8) return { ok: false, code: 'INVALID_PASSWORD' }
      if (emailExists(email)) return { ok: false, code: 'EMAIL_EXISTS' }
      if (nameExists(nickname)) return { ok: false, code: 'NICKNAME_EXISTS' }

      const profile: UserProfile = {
        name: nickname,
        email,
        role: 'user',
        password: hashPassword(password),
        preference: normalizePreference({ language: 'zh-CN', theme: 'light' }),
      }
      const file = path.join(profileDir(), `${makeFileName(nickname)}.json`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')

      return { ok: true, user: publicUser(file, profile), preference: profile.preference }
    },
  )

  ipcMain.handle(
    'profile:load-preference',
    async (_event: unknown, payload: { id?: string }) => {
      const id = payload?.id || ''
      if (!SAFE_FILE_ID.test(id)) return { ok: false, code: 'INVALID_ID' }
      const file = path.join(profileDir(), `${id}.json`)
      if (!fs.existsSync(file)) return { ok: false, code: 'USER_NOT_FOUND' }
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
        return { ok: true, data: normalizePreference(raw.preference) }
      } catch {
        return { ok: false, code: 'PROFILE_READ_FAILED' }
      }
    },
  )

  ipcMain.handle(
    'profile:save-preference',
    async (_event: unknown, payload: PreferencePayload) => {
      const file = ownProfileFile(payload?.id || '')
      if (!file) return { ok: false, code: 'FORBIDDEN' }

      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
        raw.preference = normalizePreference({
          ...(raw.preference as Record<string, unknown> | undefined),
          ...(payload?.preference || {}),
        })
        fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
        return { ok: true, data: raw.preference }
      } catch {
        return { ok: false, code: 'PROFILE_READ_FAILED' }
      }
    },
  )

  // 修改昵称：只改 JSON 里的 name，文件名（用户 id）保持不变
  ipcMain.handle(
    'profile:update-nickname',
    async (_event: unknown, payload: { id?: string; nickname?: string }) => {
      const file = ownProfileFile(payload?.id || '')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      const nickname = (payload?.nickname || '').trim()
      if (nickname.length < 2) return { ok: false, code: 'INVALID_NICKNAME' }

      const key = nickname.toLowerCase()
      const conflict = listProfileFiles().some((other) => {
        if (other === file) return false
        const profile = readProfile(other)
        return (
          profile?.name.toLowerCase() === key ||
          path.basename(other, '.json').toLowerCase() === key
        )
      })
      if (conflict) return { ok: false, code: 'NICKNAME_EXISTS' }

      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
        raw.name = nickname
        fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
        const profile = readProfile(file)
        if (!profile) return { ok: false, code: 'PROFILE_READ_FAILED' }
        return { ok: true, user: publicUser(file, profile) }
      } catch {
        return { ok: false, code: 'PROFILE_READ_FAILED' }
      }
    },
  )

  // 修改密码：旧密码必须匹配，新密码写回加盐哈希
  ipcMain.handle(
    'profile:change-password',
    async (
      _event: unknown,
      payload: { id?: string; oldPassword?: string; newPassword?: string },
    ) => {
      const file = ownProfileFile(payload?.id || '')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      const profile = readProfile(file)
      if (!profile) return { ok: false, code: 'USER_NOT_FOUND' }
      if (!verifyPassword(payload?.oldPassword || '', profile.password)) {
        return { ok: false, code: 'INVALID_PASSWORD' }
      }
      const newPassword = payload?.newPassword || ''
      if (newPassword.length < 6) return { ok: false, code: 'INVALID_PASSWORD' }

      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
        raw.password = hashPassword(newPassword)
        fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
        return { ok: true }
      } catch {
        return { ok: false, code: 'PROFILE_READ_FAILED' }
      }
    },
  )

  // 学习进度：按用户存成 <id>.progress.json，完全本地，不经 worker
  ipcMain.handle(
    'profile:load-progress',
    async (_event: unknown, payload: { id?: string }) => {
      const file = ownScopedFile(payload?.id || '', 'progress')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      if (!fs.existsSync(file)) return { ok: true, data: {} as StoredProgressMap }
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
        return { ok: true, data: normalizeStoredProgress(raw) }
      } catch {
        return { ok: false, code: 'PROGRESS_READ_FAILED' }
      }
    },
  )

  ipcMain.handle(
    'profile:save-progress',
    async (_event: unknown, payload: { id?: string; progress?: unknown }) => {
      const file = ownScopedFile(payload?.id || '', 'progress')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(
          file,
          `${JSON.stringify(normalizeStoredProgress(payload?.progress), null, 2)}\n`,
          'utf8',
        )
        return { ok: true }
      } catch {
        return { ok: false, code: 'PROGRESS_WRITE_FAILED' }
      }
    },
  )

  // 个人时间表：按用户存成 <id>.calendar.json
  ipcMain.handle(
    'profile:load-calendar',
    async (_event: unknown, payload: { id?: string }) => {
      const file = ownScopedFile(payload?.id || '', 'calendar')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      if (!fs.existsSync(file)) return { ok: true, data: [] as StoredCalendarEvent[] }
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
        return { ok: true, data: normalizeStoredEvents(raw) }
      } catch {
        return { ok: false, code: 'CALENDAR_READ_FAILED' }
      }
    },
  )

  ipcMain.handle(
    'profile:save-calendar',
    async (_event: unknown, payload: { id?: string; events?: unknown }) => {
      const file = ownScopedFile(payload?.id || '', 'calendar')
      if (!file) return { ok: false, code: 'FORBIDDEN' }
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(
          file,
          `${JSON.stringify(normalizeStoredEvents(payload?.events), null, 2)}\n`,
          'utf8',
        )
        return { ok: true }
      } catch {
        return { ok: false, code: 'CALENDAR_WRITE_FAILED' }
      }
    },
  )
}
