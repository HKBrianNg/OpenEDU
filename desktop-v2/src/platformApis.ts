import type {
  AdminDataNamespace,
  BooksApi,
  BooksEntry,
  ChineseApi,
  ChineseEntry,
  ContentApi,
  DashboardApi,
  DashboardEntry,
  DataAdminApi,
  DataAdminEntry,
  DataEntry,
  EnglishApi,
  EnglishEntry,
  GameEntry,
  GamesApi,
  MusicApi,
  MusicEntry,
  ProbeResult,
  ProgressApi,
  ProgressEntry,
  ProgressMap,
  ScienceApi,
  ScienceEntry,
  SportEntry,
  SportsApi,
  TextResult,
  WebAdminApi,
  WebAdminEntry,
  WordStatus,
} from '../../desktop-v2-plugin/shared/pluginTypes';

const dashboard: DashboardEntry[] = [];
const games: GameEntry[] = [];
const sports: SportEntry[] = [];
const science: ScienceEntry[] = [];
const music: MusicEntry[] = [];
const english: EnglishEntry[] = [];
const chinese: ChineseEntry[] = [];
const books: BooksEntry[] = [];
const dataAdminEntries: DataAdminEntry[] = [];
const webAdminEntries: WebAdminEntry[] = [];

function registerDashboard(entry: DashboardEntry): void {
  const index = dashboard.findIndex((item) => item.id === entry.id);
  if (index >= 0) dashboard[index] = entry;
  else dashboard.push(entry);
}

function unregisterDashboard(id: string): void {
  const index = dashboard.findIndex((item) => item.id === id);
  if (index >= 0) dashboard.splice(index, 1);
}

function getDashboard(): DashboardEntry[] {
  return [...dashboard];
}

function registerGame(game: GameEntry): void {
  const index = games.findIndex((item) => item.id === game.id);
  if (index >= 0) games[index] = game;
  else games.push(game);
}

function unregisterGame(id: string): void {
  const index = games.findIndex((item) => item.id === id);
  if (index >= 0) games.splice(index, 1);
}

function getGames(): GameEntry[] {
  return [...games];
}

function registerSport(sport: SportEntry): void {
  const index = sports.findIndex((item) => item.id === sport.id);
  if (index >= 0) sports[index] = sport;
  else sports.push(sport);
}

function unregisterSport(id: string): void {
  const index = sports.findIndex((item) => item.id === id);
  if (index >= 0) sports.splice(index, 1);
}

function getSports(): SportEntry[] {
  return [...sports];
}

function registerScience(entry: ScienceEntry): void {
  const index = science.findIndex((item) => item.id === entry.id);
  if (index >= 0) science[index] = entry;
  else science.push(entry);
}

function unregisterScience(id: string): void {
  const index = science.findIndex((item) => item.id === id);
  if (index >= 0) science.splice(index, 1);
}

function getScience(): ScienceEntry[] {
  return [...science];
}

function registerMusic(entry: MusicEntry): void {
  const index = music.findIndex((item) => item.id === entry.id);
  if (index >= 0) music[index] = entry;
  else music.push(entry);
}

function unregisterMusic(id: string): void {
  const index = music.findIndex((item) => item.id === id);
  if (index >= 0) music.splice(index, 1);
}

function getMusic(): MusicEntry[] {
  return [...music];
}

function registerEnglish(entry: EnglishEntry): void {
  const index = english.findIndex((item) => item.id === entry.id);
  if (index >= 0) english[index] = entry;
  else english.push(entry);
}

function unregisterEnglish(id: string): void {
  const index = english.findIndex((item) => item.id === id);
  if (index >= 0) english.splice(index, 1);
}

function getEnglish(): EnglishEntry[] {
  return [...english];
}

function registerChinese(entry: ChineseEntry): void {
  const index = chinese.findIndex((item) => item.id === entry.id);
  if (index >= 0) chinese[index] = entry;
  else chinese.push(entry);
}

function unregisterChinese(id: string): void {
  const index = chinese.findIndex((item) => item.id === id);
  if (index >= 0) chinese.splice(index, 1);
}

function getChinese(): ChineseEntry[] {
  return [...chinese];
}

function registerBook(entry: BooksEntry): void {
  const index = books.findIndex((item) => item.id === entry.id);
  if (index >= 0) books[index] = entry;
  else books.push(entry);
}

function unregisterBook(id: string): void {
  const index = books.findIndex((item) => item.id === id);
  if (index >= 0) books.splice(index, 1);
}

function getBooks(): BooksEntry[] {
  return [...books];
}

function registerWebEntry(entry: WebAdminEntry): void {
  const index = webAdminEntries.findIndex((item) => item.id === entry.id);
  if (index >= 0) webAdminEntries[index] = entry;
  else webAdminEntries.push(entry);
}

function unregisterWebEntry(id: string): void {
  const index = webAdminEntries.findIndex((item) => item.id === id);
  if (index >= 0) webAdminEntries.splice(index, 1);
}

function getWebEntries(): WebAdminEntry[] {
  return [...webAdminEntries];
}

function registerDataEntry(entry: DataAdminEntry): void {
  const index = dataAdminEntries.findIndex((item) => item.id === entry.id);
  if (index >= 0) dataAdminEntries[index] = entry;
  else dataAdminEntries.push(entry);
}

function unregisterDataEntry(id: string): void {
  const index = dataAdminEntries.findIndex((item) => item.id === id);
  if (index >= 0) dataAdminEntries.splice(index, 1);
}

function getDataEntries(): DataAdminEntry[] {
  return [...dataAdminEntries];
}

export const dashboardApi: DashboardApi = {
  registerDashboard,
  unregisterDashboard,
  getDashboard,
};
export const gamesApi: GamesApi = { registerGame, unregisterGame, getGames };
export const sportsApi: SportsApi = { registerSport, unregisterSport, getSports };
export const scienceApi: ScienceApi = { registerScience, unregisterScience, getScience };
export const musicApi: MusicApi = { registerMusic, unregisterMusic, getMusic };
export const englishApi: EnglishApi = { registerEnglish, unregisterEnglish, getEnglish };
export const chineseApi: ChineseApi = { registerChinese, unregisterChinese, getChinese };
export const booksApi: BooksApi = { registerBook, unregisterBook, getBooks };

interface DataAdminResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
}

async function requestDataAdmin<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: 'application/json' } });
  let payload: DataAdminResponse<T> | null;
  try {
    payload = (await response.json()) as DataAdminResponse<T> | null;
  } catch {
    throw new Error('data-admin request failed');
  }
  if (!payload || !payload.ok) {
    throw new Error(payload?.error || 'data-admin request failed');
  }
  if (payload.data === undefined) {
    throw new Error('data-admin request failed');
  }
  return payload.data;
}

/** 桌面端把 /data-admin/module 交给主进程本地处理；纯浏览器 dev 才回落到 HTTP */
function adminModuleViaIpc(
  namespace: AdminDataNamespace,
  action: string,
  params: Record<string, unknown>,
): Promise<unknown> | null {
  const ipc = (
    window as unknown as {
      ipcRenderer?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
    }
  ).ipcRenderer;
  if (!ipc?.invoke) return null;
  return ipc.invoke('data-admin:module', { namespace, action, params });
}

async function requestDataAdminModule<T>(
  namespace: AdminDataNamespace,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const local = adminModuleViaIpc(namespace, action, params);
  if (local) return local as Promise<T>;

  let response: Response;
  try {
    response = await fetch('/data-admin/module', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ namespace, action, params }),
    });
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : 'data-admin request failed');
  }
  let payload: DataAdminResponse<T> | null;
  try {
    payload = (await response.json()) as DataAdminResponse<T> | null;
  } catch {
    throw new Error('data-admin request failed');
  }
  if (!payload || !payload.ok) {
    throw new Error(payload?.error || `data-admin request failed (HTTP ${response.status})`);
  }
  return payload.data as T;
}

function isJsDelivrUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname === 'jsdelivr.net' || hostname.endsWith('.jsdelivr.net');
  } catch {
    return false;
  }
}

export const dataAdminApi: DataAdminApi = {
  registerDataEntry,
  unregisterDataEntry,
  getDataEntries,
  listDir: (rel) =>
    requestDataAdmin<DataEntry[]>(`/data-admin/list?rel=${encodeURIComponent(rel)}`),
  readText: (rel) =>
    requestDataAdmin<TextResult>(`/data-admin/text?rel=${encodeURIComponent(rel)}`),
  probeCdn: (url) =>
    requestDataAdmin<ProbeResult>(`/data-admin/probe?url=${encodeURIComponent(url)}`),
  fetchCdnText: (url) =>
    requestDataAdmin<TextResult>(`/data-admin/cdn-text?url=${encodeURIComponent(url)}`),
  purgeCdn: (rel, cdnBase) =>
    requestDataAdmin<{ status: number; url: string }>(
      `/data-admin/purge?rel=${encodeURIComponent(rel)}&cdnBase=${encodeURIComponent(cdnBase)}`,
    ),
  async openExternal(url) {
    if (!isJsDelivrUrl(url)) throw new Error('invalidUrl');
    window.open(url, '_blank', 'noopener,noreferrer');
  },
  adminRequest: requestDataAdminModule,
};

const WEB_ADMIN_TOKEN_KEY = 'openedu:token';
const WEB_ADMIN_TIMEOUT_MS = 15_000;

function normalizeWebApiPath(path: string): string {
  const trimmed = path.trim();
  const withoutLeadingSlashes = trimmed.replace(/^\/+/, '');
  if (trimmed === '/api' || trimmed.startsWith('/api/') || trimmed.startsWith('/api?')) {
    return trimmed;
  }
  if (
    withoutLeadingSlashes === 'api' ||
    withoutLeadingSlashes.startsWith('api/') ||
    withoutLeadingSlashes.startsWith('api?')
  ) {
    return `/${withoutLeadingSlashes}`;
  }
  return `/api/${withoutLeadingSlashes}`;
}

function readStoredWebToken(): string | null {
  try {
    return localStorage.getItem(WEB_ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

async function webAdminRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    token?: string | null;
    timeout?: number;
  } = {},
): Promise<{ ok: boolean; status: number; data: T }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout ?? WEB_ADMIN_TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const token = options.token !== undefined ? options.token : readStoredWebToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(normalizeWebApiPath(path), {
      method: options.method ?? 'GET',
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new Error('Request timed out');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const webAdminApi: WebAdminApi = {
  registerWebEntry,
  unregisterWebEntry,
  getWebEntries,
  request: webAdminRequest,
};

const CDN_BASE =
  import.meta.env.VITE_CDN_BASE || 'https://cdn.jsdelivr.net/gh/HKBrianNg/img-library@main';
const ROOT_SUB_DIR = 'openEDU';
const DATA_VERSION = import.meta.env.VITE_DATA_VERSION || '1';

function encodePath(value: string): string {
  return value
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function withVersion(url: string): string {
  if (import.meta.env.DEV || url.includes('?')) return url;
  return `${url}?v=${encodeURIComponent(DATA_VERSION)}`;
}

function contentBaseUrl(module: string): string {
  const subDir = module ? `/${encodeURIComponent(module)}` : '';
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return `${window.location.origin}/data${subDir}`;
  }
  return `${CDN_BASE}/${ROOT_SUB_DIR}${subDir}`;
}

export const contentApi: ContentApi = {
  assetUrl(module, file) {
    return withVersion(`${contentBaseUrl(module)}/${encodePath(file)}`);
  },
  chapterUrl(module, contentLink) {
    const parts = contentLink.replace(/^\/+/, '').replace(/\.json$/i, '').split('/').filter(Boolean);
    const relPath =
      parts.length > 1
        ? parts.map(encodeURIComponent).join('/')
        : `${encodeURIComponent(parts[0] || '')}/${encodeURIComponent(parts[0] || '')}`;
    return withVersion(`${contentBaseUrl(module)}/${relPath}.json`);
  },
};

// ── 学习进度：桌面端按登录用户写本机档案，纯浏览器 dev 回落 localStorage ────

const PROGRESS_USER_KEY = 'openedu-v2-user';
const PROGRESS_STORAGE_KEY = 'openedu-v2-english-progress.v1';

function currentUserId(): string | null {
  try {
    const raw = localStorage.getItem(PROGRESS_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: unknown };
    return typeof parsed.id === 'string' && parsed.id ? parsed.id : null;
  } catch {
    return null;
  }
}

function progressViaIpc(
  channel: 'profile:load-progress' | 'profile:save-progress',
  payload: Record<string, unknown>,
): Promise<unknown> | null {
  const ipc = (
    window as unknown as {
      ipcRenderer?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
    }
  ).ipcRenderer;
  if (!ipc?.invoke) return null;
  return ipc.invoke(channel, payload);
}

function isWordStatus(value: unknown): value is WordStatus {
  return value === 'pending' || value === 'learning' || value === 'mastered';
}

function normalizeProgressMap(value: unknown): ProgressMap {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const result: ProgressMap = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    if (!isWordStatus(entry.status) || typeof entry.course !== 'string') continue;
    const normalized: ProgressEntry = { status: entry.status, course: entry.course };
    if (typeof entry.chapter === 'string') normalized.chapter = entry.chapter;
    if (typeof entry.zh === 'string') normalized.zh = entry.zh;
    if (typeof entry.en === 'string') normalized.en = entry.en;
    result[key] = normalized;
  }
  return result;
}

function readLocalProgress(): ProgressMap {
  try {
    return normalizeProgressMap(JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

function writeLocalProgress(map: ProgressMap): void {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable: progress remains in memory for this session */
  }
}

// ── 系统配置：两个本机路径与目录选择都交给主进程 ──────────────────────────

export type SystemConfigSource = 'config' | 'env' | 'default';

export interface SystemConfigView {
  contentRoot: string;
  profileLocation: string;
  contentRootSource: SystemConfigSource;
  profileLocationSource: SystemConfigSource;
}

function systemConfigIpc(channel: string, payload?: unknown): Promise<unknown> | null {
  const ipc = (
    window as unknown as {
      ipcRenderer?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
    }
  ).ipcRenderer;
  if (!ipc?.invoke) return null;
  return payload === undefined ? ipc.invoke(channel) : ipc.invoke(channel, payload);
}

export const systemConfigApi = {
  async get(): Promise<SystemConfigView | null> {
    const local = systemConfigIpc('system-config:get');
    if (!local) return null;
    return (await local) as SystemConfigView;
  },
  async set(patch: {
    contentRoot?: string;
    profileLocation?: string;
  }): Promise<SystemConfigView> {
    const local = systemConfigIpc('system-config:set', patch);
    if (!local) throw new Error('system config requires the desktop app');
    return (await local) as SystemConfigView;
  },
  async pickDirectory(): Promise<string | null> {
    const local = systemConfigIpc('system-config:pick-directory');
    if (!local) return null;
    const value = await local;
    return typeof value === 'string' ? value : null;
  },
};

export const progressApi: ProgressApi = {
  async readProgress() {
    const id = currentUserId();
    const local = id ? progressViaIpc('profile:load-progress', { id }) : null;
    if (local) {
      const result = (await local) as { ok?: boolean; data?: unknown };
      if (!result?.ok) throw new Error('progress load failed');
      return normalizeProgressMap(result.data);
    }
    return readLocalProgress();
  },
  async writeProgress(map) {
    const id = currentUserId();
    const local = id ? progressViaIpc('profile:save-progress', { id, progress: map }) : null;
    if (local) {
      const result = (await local) as { ok?: boolean };
      if (!result?.ok) throw new Error('progress save failed');
      return;
    }
    writeLocalProgress(map);
  },
};
