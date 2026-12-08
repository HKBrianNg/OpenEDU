import type { ComponentType, ReactNode } from 'react';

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
  t: (key: string, fallback?: string) => string;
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
