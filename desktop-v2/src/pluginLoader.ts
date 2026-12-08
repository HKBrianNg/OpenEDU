import { createElement } from 'react';
import type {
  PluginContext,
  PluginMenuEntry,
  PluginModule,
  PluginRoute,
  PluginRouteProps,
} from '../../desktop-v2-plugin/shared/pluginTypes';
import { GamesHome } from './pages/GamesHome';
import { ModuleHome } from './pages/ModuleHome';
import { gamesApi } from './platformApis';
import { PLUGIN_SLOTS } from './pluginSlots';

interface PluginManifest {
  id: string;
  name: string;
  version: string;
  minAppVersion?: string;
  entitlement?: string;
  publisher?: string;
  description?: string;
  icon?: string;
  downloads?: number;
  rating?: number;
  ratingCount?: number;
  publishedAt?: string;
  lastUpdated?: string;
  categories?: string[];
  enabled?: boolean;
  entry?: string;
}

interface PluginState {
  installed: boolean;
  enabled: boolean;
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
  categories: string[];
  loaded: boolean;
}

export interface LoadedPlugins {
  routes: PluginRoute[];
  menus: PluginMenuEntry[];
  ctx: PluginContext;
  loadedIds: string[];
  pluginStates: PluginDescriptor[];
  installPlugin: (id: string) => Promise<LoadedPlugins>;
  uninstallPlugin: (id: string) => Promise<LoadedPlugins>;
  enablePlugin: (id: string) => Promise<LoadedPlugins>;
  disablePlugin: (id: string) => Promise<LoadedPlugins>;
}

interface ManifestEntry {
  id: string;
  path: string;
  manifest: PluginManifest;
}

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

const manifestModules = import.meta.glob('../../desktop-v2-plugin/plugins/*/manifest.json', {
  eager: true,
}) as Record<string, { default: PluginManifest }>;

const pluginModules = import.meta.glob('../../desktop-v2-plugin/plugins/*/src/index.tsx') as Record<
  string,
  () => Promise<{ default: PluginModule }>
>;

const STORAGE_KEY = 'openedu-v2-plugin-states.v1';

function idFromPath(path: string): string | null {
  const match = path.match(/\/plugins\/([^/]+)\//);
  return match?.[1] ?? null;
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
        result[id] = { installed: state.installed, enabled: state.enabled };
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
): Promise<LoadedPlugins> {
  const entries: ManifestEntry[] = Object.entries(manifestModules)
    .map(([path, module]) => {
      const id = idFromPath(path);
      return id ? { id, path, manifest: module.default } : null;
    })
    .filter((entry): entry is ManifestEntry => entry !== null);

  const entryById = new Map(entries.map((entry) => [entry.id, entry]));

  const loaders = new Map<string, () => Promise<{ default: PluginModule }>>();
  Object.entries(pluginModules).forEach(([path, loader]) => {
    const id = idFromPath(path);
    if (id) loaders.set(id, loader);
  });

  const storedStates = readStoredStates();
  const states: Record<string, PluginState> = {};
  entries.forEach((entry) => {
    const stored = storedStates[entry.id];
    states[entry.id] =
      stored && typeof stored.installed === 'boolean' && typeof stored.enabled === 'boolean'
        ? { installed: stored.installed, enabled: stored.enabled }
        : { installed: true, enabled: entry.manifest.enabled !== false };
  });
  writeStoredStates(states);

  const routeMap = new Map<string, PluginRoute>();
  const menuMap = new Map<string, PluginMenuEntry>();
  const apiMap = new Map<string, unknown>();
  const platformApiMap = new Map<string, unknown>([['games-core', gamesApi]]);
  const instances = new Map<string, LoadedPluginInstance>();
  let currentPluginId: string | null = null;

  PLUGIN_SLOTS.forEach((slot) => {
    const title = platformT(slot.titleKey);
    routeMap.set(slot.route, {
      path: slot.route,
      title,
      component:
        slot.id === 'games'
          ? GamesHome
          : (props: PluginRouteProps) => createElement(ModuleHome, { slot, ...props }),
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
    const instance = instances.get(id);
    if (!instance) return;
    instance.module.deactivate?.();
    instance.contribution.routes.forEach((route) => routeMap.delete(route));
    instance.contribution.menus.forEach((menu) => menuMap.delete(menu));
    instance.contribution.apis.forEach((key) => apiMap.delete(key));
    instances.delete(id);
  }

  async function activatePlugin(id: string): Promise<void> {
    if (instances.has(id)) return;
    const entry = entryById.get(id);
    if (!entry) throw new Error(`Unknown plugin: ${id}`);

    const state = states[id];
    if (!state.installed || !state.enabled) return;

    const loader = loaders.get(id);
    if (!loader) throw new Error(`Plugin entry missing: ${id}`);

    const module = await loader();
    if (module.default.id !== id) {
      throw new Error(`Plugin id mismatch: ${entry.id} / ${module.default.id}`);
    }

    instances.set(id, {
      id,
      module: module.default,
      contribution: { routes: [], menus: [], apis: [] },
    });
    currentPluginId = id;
    try {
      module.default.activate(ctx);
    } catch (error) {
      deactivatePlugin(id);
      throw error;
    } finally {
      currentPluginId = null;
    }
  }

  function makeSnapshot(): LoadedPlugins {
    return {
      routes: [...routeMap.values()],
      menus: [...menuMap.values()],
      ctx,
      loadedIds: [...instances.keys()],
      pluginStates: entries.map((entry) => ({
        id: entry.id,
        name: entry.manifest.name,
        version: entry.manifest.version,
        entitlement: entry.manifest.entitlement,
        publisher: entry.manifest.publisher ?? 'OpenEDU',
        description: entry.manifest.description ?? '',
        icon: entry.manifest.icon ?? '🧩',
        downloads: entry.manifest.downloads ?? 0,
        rating: entry.manifest.rating ?? 0,
        ratingCount: entry.manifest.ratingCount ?? 0,
        publishedAt: entry.manifest.publishedAt ?? '-',
        lastUpdated: entry.manifest.lastUpdated ?? '-',
        categories: entry.manifest.categories ??
          (entry.manifest.entitlement ? [entry.manifest.entitlement] : []),
        installed: states[entry.id].installed,
        enabled: states[entry.id].enabled,
        loaded: instances.has(entry.id),
      })),
      installPlugin: (id) => updateState(id, { installed: true, enabled: true }),
      uninstallPlugin: (id) => updateState(id, { installed: false, enabled: false }),
      enablePlugin: (id) => updateState(id, { enabled: true }),
      disablePlugin: (id) => updateState(id, { enabled: false }),
    };
  }

  async function updateState(id: string, patch: Partial<PluginState>): Promise<LoadedPlugins> {
    const state = states[id];
    if (!state || !entryById.has(id)) throw new Error(`Unknown plugin: ${id}`);

    const previous = { ...state };
    Object.assign(state, patch);
    writeStoredStates(states);

    try {
      if (state.installed && state.enabled) await activatePlugin(id);
      else deactivatePlugin(id);
    } catch (error) {
      Object.assign(state, previous);
      writeStoredStates(states);
      deactivatePlugin(id);
      throw error;
    }

    return makeSnapshot();
  }

  for (const entry of entries) {
    await activatePlugin(entry.id);
  }

  return makeSnapshot();
}
