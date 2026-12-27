import type { ComponentType, ReactNode } from 'react';
import type { PluginLocale, PluginTranslate } from './pluginI18n';

export type { PluginLocale, PluginTranslate } from './pluginI18n';

export interface PluginRouteProps {
  ctx: PluginContext;
  navigate: (path: string) => void;
}

export interface PluginRoute {
  path: string;
  title: string;
  component: ComponentType<PluginRouteProps>;
}

export interface PluginMenuEntry {
  id: string;
  label: string;
  route: string;
  icon?: ReactNode;
  parentId?: string;
}

export interface PluginContext {
  locale: PluginLocale;
  t: PluginTranslate;
  registerRoute: (route: PluginRoute) => void;
  registerMenu: (entry: PluginMenuEntry) => void;
  expose: <T>(key: string, api: T) => void;
  getApi: <T>(key: string) => T | undefined;
}

export interface PluginModule {
  id: string;
  version: string;
  activate: (ctx: PluginContext) => void;
  deactivate?: () => void;
}

export interface DashboardEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface DashboardApi {
  registerDashboard: (entry: DashboardEntry) => void;
  unregisterDashboard: (id: string) => void;
  getDashboard: () => DashboardEntry[];
}

export interface GameEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface GamesApi {
  registerGame: (game: GameEntry) => void;
  unregisterGame: (id: string) => void;
  getGames: () => GameEntry[];
}

export interface SportEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface SportsApi {
  registerSport: (sport: SportEntry) => void;
  unregisterSport: (id: string) => void;
  getSports: () => SportEntry[];
}

export interface ScienceEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface ScienceApi {
  registerScience: (entry: ScienceEntry) => void;
  unregisterScience: (id: string) => void;
  getScience: () => ScienceEntry[];
}

export interface MusicEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface MusicApi {
  registerMusic: (entry: MusicEntry) => void;
  unregisterMusic: (id: string) => void;
  getMusic: () => MusicEntry[];
}

export interface BooksEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface BooksApi {
  registerBook: (entry: BooksEntry) => void;
  unregisterBook: (id: string) => void;
  getBooks: () => BooksEntry[];
}

export interface EnglishEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface EnglishApi {
  registerEnglish: (entry: EnglishEntry) => void;
  unregisterEnglish: (id: string) => void;
  getEnglish: () => EnglishEntry[];
}

export interface ChineseEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface ChineseApi {
  registerChinese: (entry: ChineseEntry) => void;
  unregisterChinese: (id: string) => void;
  getChinese: () => ChineseEntry[];
}

export interface DataAdminEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface DataEntry {
  key: string;
  title: string;
  isDir: boolean;
  size: number;
  mtime: number;
  ext: string;
}

export interface TextResult {
  text: string;
  size: number;
  truncated: boolean;
}

export interface ProbeResult {
  ok: boolean;
  status: number;
  size: number;
  bytes: number;
  ms: number;
  message: string;
}

export type AdminDataNamespace =
  | 'songs'
  | 'videos'
  | 'images'
  | 'voice'
  | 'phone'
  | 'imageedit'
  | 'onedrive';

export interface DataAdminApi {
  registerDataEntry: (entry: DataAdminEntry) => void;
  unregisterDataEntry: (id: string) => void;
  getDataEntries: () => DataAdminEntry[];
  listDir: (rel: string) => Promise<DataEntry[]>;
  readText: (rel: string) => Promise<TextResult>;
  probeCdn: (url: string) => Promise<ProbeResult>;
  fetchCdnText: (url: string) => Promise<TextResult>;
  purgeCdn: (rel: string, cdnBase: string) => Promise<{ status: number; url: string }>;
  openExternal: (url: string) => Promise<void>;
  adminRequest: <T = unknown>(
    namespace: AdminDataNamespace,
    action: string,
    params?: Record<string, unknown>,
  ) => Promise<T>;
}

export interface WebAdminEntry {
  id: string;
  title: string;
  route: string;
  icon?: ReactNode;
  description?: string;
}

export interface WebAdminApi {
  registerWebEntry: (entry: WebAdminEntry) => void;
  unregisterWebEntry: (id: string) => void;
  getWebEntries: () => WebAdminEntry[];
  request<T = unknown>(
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      token?: string | null;
      timeout?: number;
    },
  ): Promise<{ ok: boolean; status: number; data: T }>;
}

export interface ContentApi {
  assetUrl: (module: string, file: string) => string;
  chapterUrl: (module: string, contentLink: string) => string;
}

export type WordStatus = 'pending' | 'learning' | 'mastered';

export interface ProgressEntry {
  status: WordStatus;
  course: string;
  chapter?: string;
  zh?: string;
  en?: string;
}

export type ProgressMap = Record<string, ProgressEntry>;

/** 学习进度由平台按登录用户存到本机档案，插件不直接接触 IPC。 */
export interface ProgressApi {
  readProgress: () => Promise<ProgressMap>;
  writeProgress: (map: ProgressMap) => Promise<void>;
}
