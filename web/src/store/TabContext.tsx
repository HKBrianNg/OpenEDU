// client/src/store/TabContext.tsx
//
// 与 desktop 相同的 Tab 状态：
//   primaryMenu 顶层 route = 导航页（首页/分类卡片墙），不产生 Tab
//   子功能 route = Tab，开功能即开 Tab，关 Tab 即卸载组件
//   activeRoute 与 URL 同步，直达/F5 自动恢复对应 Tab

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isNavRoute, primaryMenu, subTitleKey, SYSTEM_FEATURES_ROUTE, SYSTEM_INFO_ROUTE } from '../layouts/primaryMenu';

export interface TabMeta {
  route: string;
  icon: string;
  title: string;
}

const STORAGE_KEY = 'openedu.tabs';

export function isTabRoute(route: string): boolean {
  return !isNavRoute(route);
}

/** route → 标题/图标；顶层取 card.*，子项取 xxx.menu.yyy.title */
export function tabMeta(route: string, t: (key: string) => string): TabMeta {
  if (route === SYSTEM_INFO_ROUTE) {
    return { route, icon: 'ℹ️', title: t('home.card.home.title') };
  }
  if (route === SYSTEM_FEATURES_ROUTE) {
    return { route, icon: '📋', title: t('about.features.title') };
  }
  for (const item of primaryMenu) {
    if (item.route === route) {
      return { route, icon: item.icon, title: t(item.i18nPrefix) };
    }
    const hit = item.children.find(
      (child) => child.route === route || child.aliases?.includes(route),
    );
    if (hit) {
      return { route, icon: hit.icon, title: t(subTitleKey(hit.i18nPrefix)) };
    }
  }
  return { route, icon: '📄', title: route.replace(/^\//, '') || 'Home' };
}

interface TabContextType {
  tabs: string[];
  activeRoute: string;
  openTab: (route: string) => void;
  closeTab: (route: string) => void;
}

const TabContext = createContext<TabContextType>({
  tabs: [],
  activeRoute: '/',
  openTab: () => {},
  closeTab: () => {},
});

// eslint-disable-next-line react-refresh/only-export-components
export const useTabs = () => useContext(TabContext);

function loadStoredTabs(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.filter((route: unknown): route is string =>
      typeof route === 'string' && isTabRoute(route),
    );
  } catch {
    return [];
  }
}

export function TabProvider({ children }: { children: ReactNode }) {
  const [tabs, setTabs] = useState<string[]>(loadStoredTabs);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
  }, [tabs]);

  // 直达链接 / F5 刷新：当前路由是功能页时自动开 Tab
  useEffect(() => {
    if (!isTabRoute(location.pathname)) return;
    setTabs((prev) =>
      prev.includes(location.pathname) ? prev : [...prev, location.pathname],
    );
  }, [location.pathname]);

  const openTab = useCallback(
    (route: string) => {
      if (isTabRoute(route)) {
        setTabs((prev) => (prev.includes(route) ? prev : [...prev, route]));
      }
      // 导航页只切 URL，不产生 Tab
      navigate(route);
    },
    [navigate],
  );

  const closeTab = useCallback(
    (route: string) => {
      const index = tabs.indexOf(route);
      if (index < 0) return;
      const next = tabs.filter((item) => item !== route);
      setTabs(next);
      // 关的是当前 Tab：优先回到左边相邻的，没有就回首页
      if (route === location.pathname) {
        navigate(next[Math.max(0, index - 1)] ?? '/');
      }
    },
    [tabs, location.pathname, navigate],
  );

  return (
    <TabContext.Provider value={{ tabs, activeRoute: location.pathname, openTab, closeTab }}>
      {children}
    </TabContext.Provider>
  );
}
