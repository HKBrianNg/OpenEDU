// desktop-v2/src/store/tabContext.tsx
//
// v2 全局 Tab 状态：顶层导航页（首页、九个模块卡片墙、插件商店）不进 Tab；
// 具体功能页（插件注册的 route）开成可复用 Tab。route 即 Tab 身份，
// Tab 列表持久化在 sessionStorage，并用 hash 同步当前 route。

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PLUGIN_SLOTS } from '../pluginSlots';

const STORAGE_KEY = 'opedu.tabs';
const CORE_ROUTES = new Set(PLUGIN_SLOTS.map((slot) => slot.route));

export function normalizeRoute(route: string): string {
  const trimmed = route.trim().replace(/\/+$/, '');
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function isNavigationRoute(route: string): boolean {
  const normalized = normalizeRoute(route);
  return (
    normalized === '/' ||
    normalized === '/about' ||
    normalized === '/marketplace' ||
    /^\/marketplace\/[^/]+$/.test(normalized) ||
    CORE_ROUTES.has(normalized)
  );
}

export function isTabRoute(route: string): boolean {
  const normalized = normalizeRoute(route);
  return Boolean(normalized) && !isNavigationRoute(normalized);
}

function readRouteFromHash(): string {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return '/';
  try {
    return normalizeRoute(decodeURIComponent(raw));
  } catch {
    return normalizeRoute(raw);
  }
}

function writeRouteToHash(route: string): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizeRoute(route);
  const next = normalized === '/' ? '#/' : `#${normalized}`;
  if (window.location.hash !== next) window.location.hash = next;
}

function loadStoredTabs(): string[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const result = new Set<string>();
    parsed.forEach((item) => {
      if (typeof item === 'string' && isTabRoute(item)) result.add(normalizeRoute(item));
    });
    return [...result];
  } catch {
    return [];
  }
}

function fallbackAfterClosing(
  tabsBefore: string[],
  nextTabs: string[],
  closingRoute: string,
): string {
  const index = tabsBefore.indexOf(closingRoute);
  return nextTabs[Math.max(0, index - 1)] ?? '/';
}

interface TabContextType {
  tabs: string[];
  activeRoute: string;
  navigate: (route: string) => void;
  openTab: (route: string) => void;
  closeTab: (route: string) => void;
  closeTabs: (routes: string[]) => void;
}

const TabContext = createContext<TabContextType>({
  tabs: [],
  activeRoute: '/',
  navigate: () => {},
  openTab: () => {},
  closeTab: () => {},
  closeTabs: () => {},
});

// eslint-disable-next-line react-refresh/only-export-components
export function useTabs(): TabContextType {
  return useContext(TabContext);
}

export function TabProvider({ children }: { children: ReactNode }) {
  const [tabs, setTabs] = useState<string[]>(() => {
    const stored = loadStoredTabs();
    const initial = readRouteFromHash();
    return isTabRoute(initial) && !stored.includes(initial) ? [...stored, initial] : stored;
  });
  const [activeRoute, setActiveRoute] = useState<string>(readRouteFromHash);

  useEffect(() => {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      /* storage unavailable */
    }
  }, [tabs]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.location.hash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#/`,
      );
    }
    const handleHashChange = () => {
      const route = readRouteFromHash();
      setActiveRoute(route);
      if (isTabRoute(route)) {
        setTabs((prev) => (prev.includes(route) ? prev : [...prev, route]));
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = useCallback((route: string) => {
    const normalized = normalizeRoute(route);
    setActiveRoute(normalized);
    if (isTabRoute(normalized)) {
      setTabs((prev) => (prev.includes(normalized) ? prev : [...prev, normalized]));
    }
    writeRouteToHash(normalized);
  }, []);

  const closeTab = useCallback(
    (route: string) => {
      const normalized = normalizeRoute(route);
      const index = tabs.indexOf(normalized);
      if (index < 0) return;
      const next = tabs.filter((item) => item !== normalized);
      setTabs(next);
      if (activeRoute === normalized) {
        navigate(fallbackAfterClosing(tabs, next, normalized));
      }
    },
    [activeRoute, navigate, tabs],
  );

  const closeTabs = useCallback(
    (routes: string[]) => {
      const removing = new Set(routes.map(normalizeRoute).filter(isTabRoute));
      if (removing.size === 0) return;
      const closedActive = removing.has(activeRoute);
      const index = tabs.indexOf(activeRoute);
      const next = tabs.filter((item) => !removing.has(item));
      if (next.length === tabs.length) return;
      setTabs(next);
      if (closedActive) {
        const before = index >= 0 ? tabs : [activeRoute, ...tabs];
        navigate(fallbackAfterClosing(before, next, activeRoute));
      }
    },
    [activeRoute, navigate, tabs],
  );

  const value = useMemo<TabContextType>(
    () => ({ tabs, activeRoute, navigate, openTab: navigate, closeTab, closeTabs }),
    [activeRoute, closeTab, closeTabs, navigate, tabs],
  );

  return <TabContext.Provider value={value}>{children}</TabContext.Provider>;
}
