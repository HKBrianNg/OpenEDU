import { createElement } from 'react';
import type {
  PluginContext,
  PluginLocale,
  PluginMenuEntry,
  PluginModule,
  PluginRoute,
  PluginRouteProps,
} from '../../desktop-v2-plugin/shared/pluginTypes';
import {
  localizeManifestText,
  type LocalizedText,
} from '../../desktop-v2-plugin/shared/pluginI18n';
import { BooksHome } from './pages/BooksHome';
import { ChineseHome } from './pages/ChineseHome';
import { DataAdminHome } from './pages/DataAdminHome';
import { EnglishHome } from './pages/EnglishHome';
import { GamesHome } from './pages/GamesHome';
import { ModuleHome } from './pages/ModuleHome';
import { DashboardHome } from './pages/DashboardHome';
import { MusicHome } from './pages/MusicHome';
import { ScienceHome } from './pages/ScienceHome';
import { SportsHome } from './pages/SportsHome';
import { WebAdminHome } from './pages/WebAdminHome';
import {
  booksApi,
  chineseApi,
  contentApi,
  dashboardApi,
  dataAdminApi,
  englishApi,
  gamesApi,
  musicApi,
  progressApi,
  scienceApi,
  sportsApi,
  webAdminApi,
} from './platformApis';
import type { StoredPluginBundle } from './pluginDownloadStore';
import {
  deletePluginBundle,
  getPluginBundle,
  listPluginBundleIds,
  savePluginBundle,
} from './pluginDownloadStore';
import { PLUGIN_SLOTS } from './pluginSlots';

interface PluginManifest {
  id: string;
  name: string;
  nameI18n?: LocalizedText;
  version: string;
  minAppVersion?: string;
  entitlement?: string;
  publisher?: string;
  description?: string;
  descriptionI18n?: LocalizedText;
  icon?: string;
  downloads?: number;
  rating?: number;
  ratingCount?: number;
  publishedAt?: string;
  lastUpdated?: string;
  dataUrl?: string;
  dataBrowserUrl?: string;
  categories?: string[];
  enabled?: boolean;
  hidden?: boolean;
  entry?: string;
}

interface PluginState {
  installed: boolean;
  enabled: boolean;
  installToken?: string;
}

export interface PluginDescriptor extends PluginState {
  id: string;
  name: string;
  version: string;
  entitlement?: string;
  publisher: string;
  description: string;
  icon: string;
  downloads: number;
  rating: number;
  ratingCount: number;
  publishedAt: string;
  lastUpdated: string;
  dataUrl?: string;
  dataBrowserUrl?: string;
  categories: string[];
  loaded: boolean;
  downloaded: boolean;
}

export interface PluginDownloadProgress {
  loaded: number;
  total?: number;
  percent?: number;
}

export type PluginDownloadProgressCallback = (progress: PluginDownloadProgress) => void;

export interface LoadedPlugins {
  routes: PluginRoute[];
  routesByPlugin: Record<string, string[]>;
  menus: PluginMenuEntry[];
  ctx: PluginContext;
  loadedIds: string[];
  pluginStates: PluginDescriptor[];
  installPlugin: (
    id: string,
    onProgress?: PluginDownloadProgressCallback,
  ) => Promise<LoadedPlugins>;
  updatePlugin: (
    id: string,
    onProgress?: PluginDownloadProgressCallback,
  ) => Promise<LoadedPlugins>;
  uninstallPlugin: (id: string) => Promise<LoadedPlugins>;
  enablePlugin: (id: string) => Promise<LoadedPlugins>;
  disablePlugin: (id: string) => Promise<LoadedPlugins>;
}

interface RemotePluginEntry extends PluginManifest {
  bundle: string;
  integrity?: string;
}

interface RemoteRegistry {
  version?: number;
  plugins: RemotePluginEntry[];
}

interface ManifestEntry {
  id: string;
  bundle: string;
  manifest: PluginManifest;
}

export interface PluginUpdateInfo {
  id: string;
  name: string;
  installedVersion: string;
  latestVersion: string;
  bundle: string;
}

/** 最近一次「检查更新」拉到的线上清单，确认下载时用它取新版 bundle URL。 */
let latestRegistry: RemoteRegistry | null = null;

interface PluginContribution {
  routes: string[];
  menus: string[];
  apis: string[];
}

interface LoadedPluginInstance {
  id: string;
  module: PluginModule;
  contribution: PluginContribution;
}

const REGISTRY_BASE = (import.meta.env.VITE_PLUGIN_REGISTRY_URL ?? '/plugins').replace(/\/$/, '');
/** 生产发布清单走 GitHub raw：jsDelivr 对 @main 分支缓存 12 小时，新增插件要能即时出现。 */
const PROD_CATALOG_URL =
  'https://raw.githubusercontent.com/HKBrianNg/img-library/main/openEDU/plugins/catalog.json';
const STORAGE_KEY = 'openedu-v2-plugin-states.v1';
const REGISTRY_CACHE_KEY = 'openedu-v2-plugin-registry.v1';

const moduleCache = new Map<string, { default: PluginModule }>();
const bundleObjectUrls = new Map<string, string>();

function registryUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${REGISTRY_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

/** 插件清单文件：开发用本地 manifest，生产固定读 img-library 的 plugins/catalog.json。 */
function registryDocumentUrl(): string {
  const override = import.meta.env.VITE_PLUGIN_REGISTRY_URL?.trim();
  if (override) {
    return /\.json(?:[?#]|$)/i.test(override) ? override : registryUrl('/manifest.json');
  }
  return import.meta.env.DEV ? '/plugins/manifest.json' : PROD_CATALOG_URL;
}

function moduleCacheKey(id: string, token?: string, hash?: string): string {
  return `${id}|${token ?? ''}|${hash ?? ''}`;
}

function bundleUrl(entry: ManifestEntry, token?: string): string {
  const base = registryUrl(entry.bundle);
  if (!token) return base;
  return `${base}${base.includes('?') ? '&' : '?'}install=${encodeURIComponent(token)}`;
}

function absolutizeBundleImports(text: string, baseUrl: string): string {
  const absolute = (quote: string, specifier: string): string =>
    `${quote}${new URL(specifier, baseUrl).href}${quote}`;

  const localSpecifier = "(['\"])((?:\\/|\\.\\.?\\/)[^'\"]+)\\1";

  return text
    .replace(new RegExp(`\\bfrom\\s*${localSpecifier}`, 'g'), (_match, quote: string, specifier: string) =>
      `from ${absolute(quote, specifier)}`,
    )
    .replace(new RegExp(`\\bimport\\s*${localSpecifier}`, 'g'), (_match, quote: string, specifier: string) =>
      `import ${absolute(quote, specifier)}`,
    )
    .replace(
      new RegExp(`\\bimport\\s*\\(\\s*${localSpecifier}\\s*\\)`, 'g'),
      (_match, quote: string, specifier: string) => `import(${absolute(quote, specifier)})`,
    );
}

async function purgeCachedBundle(entry: ManifestEntry, ...extraUrls: (string | undefined)[]): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const urls = [registryUrl(entry.bundle), ...extraUrls].filter(
      (url): url is string => Boolean(url),
    );
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames.map(async (name) => {
        const cache = await caches.open(name);
        await Promise.all(urls.map((url) => cache.delete(url)));
      }),
    );
  } catch {
    /* cache storage unavailable */
  }
}

function readCachedRegistry(): RemoteRegistry | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(REGISTRY_CACHE_KEY);
    if (!raw) return null;
    const registry = JSON.parse(raw) as RemoteRegistry;
    return Array.isArray(registry.plugins) ? registry : null;
  } catch {
    return null;
  }
}

function writeCachedRegistry(registry: RemoteRegistry): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REGISTRY_CACHE_KEY, JSON.stringify(registry));
  } catch {
    /* storage unavailable */
  }
}

/** Startup uses the cached manifest only; this is the sole network call to the store. */
async function fetchRegistry(): Promise<RemoteRegistry> {
  const response = await fetch(registryDocumentUrl(), {
    headers: { Accept: 'application/json' },
    // raw.githubusercontent.com 有短时 HTTP 缓存；刷新商店必须拿到最新清单，
    // 否则刚 push 的新插件在缓存期内仍然看不到。
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Plugin registry failed: ${response.status}`);

  const registry = (await response.json()) as RemoteRegistry;
  if (!Array.isArray(registry.plugins)) throw new Error('Invalid plugin registry');
  writeCachedRegistry(registry);
  return registry;
}

/** 检查已安装插件的版本差异；只拉清单，不下载任何 bundle。 */
export async function checkPluginUpdates(
  locale: PluginLocale = 'zh-CN',
): Promise<PluginUpdateInfo[]> {
  const registry = await fetchRegistry();
  latestRegistry = registry;
  const states = readStoredStates();
  const updates: PluginUpdateInfo[] = [];

  for (const plugin of registry.plugins) {
    if (
      !plugin ||
      plugin.hidden ||
      !states[plugin.id]?.installed ||
      typeof plugin.id !== 'string' ||
      typeof plugin.version !== 'string' ||
      typeof plugin.bundle !== 'string'
    ) {
      continue;
    }
    const stored = await getPluginBundle(plugin.id).catch(() => undefined);
    if (stored && stored.version === plugin.version) continue;
    updates.push({
      id: plugin.id,
      name: localizeManifestText(locale, plugin.nameI18n as LocalizedText | undefined, plugin.name),
      installedVersion: stored?.version ?? '-',
      latestVersion: plugin.version,
      bundle: plugin.bundle,
    });
  }
  return updates;
}

function revokeBundleUrl(id: string): void {
  const url = bundleObjectUrls.get(id);
  if (!url) return;
  URL.revokeObjectURL(url);
  bundleObjectUrls.delete(id);
}

async function loadStoredModule(
  entry: ManifestEntry,
  stored: StoredPluginBundle,
  installToken?: string,
): Promise<{ default: PluginModule }> {
  const key = moduleCacheKey(entry.id, installToken, stored.hash);
  const cached = moduleCache.get(key);
  if (cached) return cached;

  revokeBundleUrl(entry.id);
  const executableText = absolutizeBundleImports(stored.text, stored.url);
  const objectUrl = URL.createObjectURL(new Blob([executableText], { type: 'text/javascript' }));
  bundleObjectUrls.set(entry.id, objectUrl);

  try {
    const loaded = (await import(/* @vite-ignore */ objectUrl)) as {
      default?: PluginModule;
    };
    const module = loaded.default;
    if (!module) throw new Error(`Plugin bundle has no default export: ${entry.id}`);

    const result = { default: module };
    moduleCache.set(key, result);
    return result;
  } catch (error) {
    revokeBundleUrl(entry.id);
    throw error;
  }
}

const downloadedIds = new Set<string>();

async function hashText(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return `plain-${text.length}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function readBundleText(
  response: Response,
  onProgress?: PluginDownloadProgressCallback,
): Promise<string> {
  const totalHeader = response.headers.get('content-length');
  const parsedTotal = totalHeader ? Number(totalHeader) : undefined;
  const total = parsedTotal && Number.isFinite(parsedTotal) ? parsedTotal : undefined;
  const report = (loaded: number): void => {
    try {
      onProgress?.({
        loaded,
        ...(total !== undefined ? { total } : {}),
        ...(total ? { percent: Math.min(100, Math.round((loaded / total) * 100)) } : {}),
      });
    } catch {
      /* progress UI failures must not fail the download */
    }
  };

  report(0);
  if (!response.body) {
    const text = await response.text();
    report(new TextEncoder().encode(text).length);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let loaded = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      loaded += value.byteLength;
      report(loaded);
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  report(loaded);
  return text;
}

async function downloadPluginBundle(
  entry: ManifestEntry,
  token?: string,
  onProgress?: PluginDownloadProgressCallback,
): Promise<StoredPluginBundle> {
  const url = bundleUrl(entry, token);
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Plugin bundle download failed: ${response.status}`);

  const text = absolutizeBundleImports(await readBundleText(response, onProgress), url);
  const stored: StoredPluginBundle = {
    id: entry.id,
    version: entry.manifest.version,
    url,
    text,
    hash: await hashText(text),
    downloadedAt: Date.now(),
  };
  await savePluginBundle(stored);
  downloadedIds.add(entry.id);
  return stored;
}

async function ensurePluginBundle(
  entry: ManifestEntry,
  token?: string,
  onProgress?: PluginDownloadProgressCallback,
): Promise<StoredPluginBundle> {
  const stored = await getPluginBundle(entry.id).catch(() => undefined);
  if (stored && stored.version === entry.manifest.version) {
    downloadedIds.add(entry.id);
    return stored;
  }
  return downloadPluginBundle(entry, token, onProgress);
}

/** Startup activation: use the persisted bundle only, never touch the network. */
async function ensureLocalPluginBundle(entry: ManifestEntry): Promise<StoredPluginBundle> {
  const stored = await getPluginBundle(entry.id).catch(() => undefined);
  if (stored && stored.version === entry.manifest.version) {
    downloadedIds.add(entry.id);
    return stored;
  }
  throw new Error(`Plugin bundle not available offline: ${entry.id}`);
}

function readStoredStates(): Record<string, PluginState> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PluginState>;
    const result: Record<string, PluginState> = {};
    Object.entries(parsed).forEach(([id, state]) => {
      if (state && typeof state.installed === 'boolean' && typeof state.enabled === 'boolean') {
        result[id] = {
          installed: state.installed,
          enabled: state.enabled,
          ...(typeof state.installToken === 'string' ? { installToken: state.installToken } : {}),
        };
      }
    });
    return result;
  } catch {
    return {};
  }
}

function writeStoredStates(states: Record<string, PluginState>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(states));
  } catch {
    /* storage unavailable */
  }
}

export async function loadPlugins(
  platformT: (key: string) => string,
  locale: PluginLocale = 'zh-CN',
  mode: 'local' | 'remote' = 'local',
): Promise<LoadedPlugins> {
  const offline = mode !== 'remote';
  const registry: RemoteRegistry = offline
    ? (readCachedRegistry() ?? { plugins: [] })
    : await fetchRegistry();
  const entries: ManifestEntry[] = registry.plugins
    .filter(
      (plugin) =>
        plugin &&
        !plugin.hidden &&
        typeof plugin.id === 'string' &&
        typeof plugin.name === 'string' &&
        typeof plugin.version === 'string' &&
        typeof plugin.bundle === 'string',
    )
    .map((plugin) => ({
      id: plugin.id,
      bundle: plugin.bundle,
      manifest: plugin,
    }));

  const entryById = new Map(entries.map((entry) => [entry.id, entry]));

  downloadedIds.clear();
  const storedBundleIds = await listPluginBundleIds().catch(() => []);
  storedBundleIds.forEach((id) => downloadedIds.add(id));

  const storedStates = readStoredStates();
  const states: Record<string, PluginState> = {};
  entries.forEach((entry) => {
    const stored = storedStates[entry.id];
    const installed = stored ? Boolean(stored.installed) : false;
    states[entry.id] = {
      installed,
      enabled: installed && (stored ? Boolean(stored.enabled) : entry.manifest.enabled !== false),
      ...(stored?.installToken ? { installToken: stored.installToken } : {}),
    };
  });
  // 没有清单时不要清空本机安装状态（首次启动、尚未连线的离线情境）。
  if (entries.length > 0) writeStoredStates(states);

  const routeMap = new Map<string, PluginRoute>();
  const menuMap = new Map<string, PluginMenuEntry>();
  const apiMap = new Map<string, unknown>();
  const platformApiMap = new Map<string, unknown>([
    ['dashboard-core', dashboardApi],
    ['books-core', booksApi],
    ['games-core', gamesApi],
    ['sports-core', sportsApi],
    ['science-core', scienceApi],
    ['music-core', musicApi],
    ['english-core', englishApi],
    ['chinese-core', chineseApi],
    ['content-core', contentApi],
    ['progress-core', progressApi],
    ['data-admin-core', dataAdminApi],
    ['web-admin-core', webAdminApi],
  ]);
  const instances = new Map<string, LoadedPluginInstance>();
  let currentPluginId: string | null = null;

  PLUGIN_SLOTS.forEach((slot) => {
    const title = platformT(slot.titleKey);
    routeMap.set(slot.route, {
      path: slot.route,
      title,
      component:
        slot.id === 'dashboard'
          ? DashboardHome
          : slot.id === 'games'
            ? GamesHome
            : slot.id === 'sports'
              ? SportsHome
              : slot.id === 'science'
                ? ScienceHome
                : slot.id === 'music'
                  ? MusicHome
                  : slot.id === 'english'
                    ? EnglishHome
                    : slot.id === 'chinese'
                      ? ChineseHome
                      : slot.id === 'books'
                        ? BooksHome
                        : slot.id === 'data-admin'
                          ? DataAdminHome
                          : slot.id === 'web-admin'
                            ? WebAdminHome
                            : (props: PluginRouteProps) =>
                                createElement(ModuleHome, { slot, ...props }),
    });
    menuMap.set(`core-${slot.id}`, {
      id: `core-${slot.id}`,
      label: title,
      route: slot.route,
    });
  });

  const track = (kind: keyof PluginContribution, key: string) => {
    if (!currentPluginId) return;
    const instance = instances.get(currentPluginId);
    if (!instance) return;
    if (!instance.contribution[kind].includes(key)) {
      instance.contribution[kind].push(key);
    }
  };

  const ctx: PluginContext = {
    locale,
    t: (key, fallback) => {
      const value = platformT(key);
      return value === key ? fallback ?? key : value;
    },
    registerRoute: (route) => {
      routeMap.set(route.path, route);
      track('routes', route.path);
    },
    registerMenu: (entry) => {
      menuMap.set(entry.id, entry);
      track('menus', entry.id);
    },
    expose: (key, api) => {
      apiMap.set(key, api);
      track('apis', key);
    },
    getApi: <T,>(key: string) => {
      const api = platformApiMap.has(key) ? platformApiMap.get(key) : apiMap.get(key);
      return api as T | undefined;
    },
  };

  function deactivatePlugin(id: string): void {
    revokeBundleUrl(id);
    const instance = instances.get(id);
    if (!instance) return;
    instance.module.deactivate?.();
    instance.contribution.routes.forEach((route) => routeMap.delete(route));
    instance.contribution.menus.forEach((menu) => menuMap.delete(menu));
    instance.contribution.apis.forEach((key) => apiMap.delete(key));
    instances.delete(id);
  }

  async function activatePlugin(
    id: string,
    forceDownload = false,
    onProgress?: PluginDownloadProgressCallback,
    allowDownload = true,
    overrideEntry?: ManifestEntry,
  ): Promise<void> {
    if (instances.has(id)) return;
    const entry = overrideEntry ?? entryById.get(id);
    if (!entry) throw new Error(`Unknown plugin: ${id}`);
    if (overrideEntry) {
      entryById.set(id, entry);
      const index = entries.findIndex((item) => item.id === id);
      if (index >= 0) entries[index] = entry;
      else entries.push(entry);
    }

    const state = states[id];
    if (!state || !state.installed || !state.enabled) return;

    try {
      let stored = forceDownload
        ? await downloadPluginBundle(entry, state.installToken, onProgress)
        : allowDownload
          ? await ensurePluginBundle(entry, state.installToken, onProgress)
          : await ensureLocalPluginBundle(entry);
      let module: { default: PluginModule };
      try {
        module = await loadStoredModule(entry, stored, state.installToken);
      } catch (loadError) {
        if (forceDownload || !allowDownload) throw loadError;
        stored = await downloadPluginBundle(entry, state.installToken, onProgress);
        module = await loadStoredModule(entry, stored, state.installToken);
      }
      if (module.default.id !== id) {
        throw new Error(`Plugin id mismatch: ${entry.id} / ${module.default.id}`);
      }

      instances.set(id, {
        id,
        module: module.default,
        contribution: { routes: [], menus: [], apis: [] },
      });
      currentPluginId = id;
      module.default.activate(ctx);
    } catch (error) {
      deactivatePlugin(id);
      if (forceDownload) {
        try {
          await deletePluginBundle(id);
          downloadedIds.delete(id);
        } catch {
          /* keep the original storage error as the activation failure */
        }
      }
      throw error;
    } finally {
      currentPluginId = null;
    }
  }

  function makeSnapshot(): LoadedPlugins {
    const routesByPlugin: Record<string, string[]> = {};
    instances.forEach((instance, id) => {
      routesByPlugin[id] = [...instance.contribution.routes];
    });
    return {
      routes: [...routeMap.values()],
      routesByPlugin,
      menus: [...menuMap.values()],
      ctx,
      loadedIds: [...instances.keys()],
      pluginStates: entries.map((entry) => {
        const state = states[entry.id] ?? { installed: false, enabled: false };
        return {
          id: entry.id,
          name: localizeManifestText(locale, entry.manifest.nameI18n, entry.manifest.name),
          version: entry.manifest.version,
          entitlement: entry.manifest.entitlement,
          publisher: entry.manifest.publisher ?? 'OpenEDU',
          description: localizeManifestText(
            locale,
            entry.manifest.descriptionI18n,
            entry.manifest.description ?? '',
          ),
          icon: entry.manifest.icon ?? '🧩',
          downloads: entry.manifest.downloads ?? 0,
          rating: entry.manifest.rating ?? 0,
          ratingCount: entry.manifest.ratingCount ?? 0,
          publishedAt: entry.manifest.publishedAt ?? '-',
          lastUpdated: entry.manifest.lastUpdated ?? '-',
          dataUrl: entry.manifest.dataUrl,
          dataBrowserUrl: entry.manifest.dataBrowserUrl,
          categories: entry.manifest.categories ??
            (entry.manifest.entitlement ? [entry.manifest.entitlement] : []),
          installed: state.installed,
          enabled: state.enabled,
          downloaded: downloadedIds.has(entry.id),
          loaded: instances.has(entry.id),
        };
      }),
      installPlugin: (id, onProgress) =>
        updateState(
          id,
          {
            installed: true,
            enabled: true,
            installToken: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          },
          onProgress,
        ),
      updatePlugin: (id, onProgress) => updatePlugin(id, onProgress),
      uninstallPlugin: (id) => uninstallPlugin(id),
      enablePlugin: (id) => updateState(id, { enabled: true }),
      disablePlugin: (id) => updateState(id, { enabled: false }),
    };
  }

  async function updateState(
    id: string,
    patch: Partial<PluginState>,
    onProgress?: PluginDownloadProgressCallback,
  ): Promise<LoadedPlugins> {
    if (!entryById.has(id)) throw new Error(`Unknown plugin: ${id}`);
    const state = states[id] ?? { installed: false, enabled: false };
    states[id] = state;

    const previous = { ...state };
    Object.assign(state, patch);
    writeStoredStates(states);

    try {
      if (state.installed && state.enabled) {
        await activatePlugin(id, Boolean(patch.installToken), onProgress);
      } else {
        deactivatePlugin(id);
      }
    } catch (error) {
      Object.assign(state, previous);
      writeStoredStates(states);
      deactivatePlugin(id);
      throw error;
    }

    return makeSnapshot();
  }

  /** 用户确认后才执行：用最新清单的 bundle 强制下载并重新激活。 */
  async function updatePlugin(
    id: string,
    onProgress?: PluginDownloadProgressCallback,
  ): Promise<LoadedPlugins> {
    const latest = latestRegistry?.plugins.find((plugin) => plugin?.id === id);
    if (!latest || typeof latest.version !== 'string' || typeof latest.bundle !== 'string') {
      throw new Error('Please check for updates first');
    }
    const state = states[id];
    if (!state?.installed) throw new Error(`Plugin not installed: ${id}`);

    const entry: ManifestEntry = { id, bundle: latest.bundle, manifest: latest };
    const previousToken = state.installToken;
    deactivatePlugin(id);
    state.installToken = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    writeStoredStates(states);

    try {
      await activatePlugin(id, true, onProgress, true, entry);
    } catch (error) {
      if (previousToken) state.installToken = previousToken;
      else delete state.installToken;
      writeStoredStates(states);
      deactivatePlugin(id);
      throw error;
    }
    return makeSnapshot();
  }

  async function uninstallPlugin(id: string): Promise<LoadedPlugins> {
    const entry = entryById.get(id);
    if (!entry) throw new Error(`Unknown plugin: ${id}`);

    const stored = await getPluginBundle(id).catch(() => undefined);
    const installToken = states[id]?.installToken;
    await deletePluginBundle(id);

    deactivatePlugin(id);
    const prefix = `${id}|`;
    Array.from(moduleCache.keys()).forEach((key) => {
      if (key.startsWith(prefix)) moduleCache.delete(key);
    });
    delete states[id];
    downloadedIds.delete(id);
    writeStoredStates(states);
    await purgeCachedBundle(
      entry,
      stored?.url,
      installToken ? bundleUrl(entry, installToken) : undefined,
    );

    return makeSnapshot();
  }

  for (const entry of entries) {
    try {
      await activatePlugin(entry.id, false, undefined, !offline);
    } catch {
      /* Keep the platform shell available even if one stored plugin cannot load. */
    }
  }

  return makeSnapshot();
}
