// desktop-v2/src/layouts/TabShell.tsx
//
// 功能页 Tab 壳：route 即 Tab key；重复打开复用同一 Tab；切走后 pane 保持挂载，
// 关闭 Tab 才卸载插件组件。导航页时由 App 把整个 TabShell 隐藏但保留挂载。

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Tabs } from 'antd';
import type { PluginMenuEntry } from '../../../desktop-v2-plugin/shared/pluginTypes';
import { gamesApi } from '../platformApis';
import type { LoadedPlugins } from '../pluginLoader';
import { PLUGIN_SLOTS } from '../pluginSlots';
import { useLocale } from '../store/appContext';
import { isTabRoute, normalizeRoute, useTabs } from '../store/tabContext';

interface TabShellProps {
  plugins: LoadedPlugins | null;
}

interface TabMeta {
  icon: ReactNode;
  title: string;
}

function tabMeta(
  route: string,
  plugins: LoadedPlugins | null,
  t: (key: string) => string,
): TabMeta {
  const normalized = normalizeRoute(route);
  const game = gamesApi.getGames().find((item) => normalizeRoute(item.route) === normalized);
  const menu: PluginMenuEntry | undefined = plugins?.menus.find(
    (item) => normalizeRoute(item.route) === normalized,
  );
  const pluginRoute = plugins?.routes.find((item) => normalizeRoute(item.path) === normalized);
  const slot = PLUGIN_SLOTS.find((item) => normalized.startsWith(`${item.route}/`));
  const fallbackTitle = normalized === '/' ? t('shell.home') : normalized.replace(/^\//, '');

  return {
    icon: game?.icon ?? menu?.icon ?? slot?.icon ?? '🧩',
    title: game?.title ?? menu?.label ?? pluginRoute?.title ?? fallbackTitle,
  };
}

function renderRoute(
  route: string,
  plugins: LoadedPlugins | null,
  navigate: (route: string) => void,
  t: (key: string) => string,
): ReactNode {
  const normalized = normalizeRoute(route);
  const routeEntry = plugins?.routes.find((item) => normalizeRoute(item.path) === normalized);
  if (!plugins || !routeEntry) {
    return (
      <div style={{ padding: 32, textAlign: 'center', opacity: 0.65 }}>
        {t('shell.routeUnavailable')}
      </div>
    );
  }
  const RouteComponent = routeEntry.component;
  return <RouteComponent ctx={plugins.ctx} navigate={navigate} />;
}

export function TabShell({ plugins }: TabShellProps) {
  const { t } = useLocale();
  const { tabs, activeRoute, navigate, openTab, closeTab, closeTabs } = useTabs();

  useEffect(() => {
    if (!plugins) return;
    const validRoutes = new Set(plugins.routes.map((route) => normalizeRoute(route.path)));
    const invalid = tabs.filter((route) => isTabRoute(route) && !validRoutes.has(route));
    if (invalid.length > 0) closeTabs(invalid);
  }, [closeTabs, plugins, tabs]);

  const visibleTabs = tabs.filter(isTabRoute);
  const currentRoute = normalizeRoute(activeRoute);
  const activeIsTab = visibleTabs.includes(currentRoute);

  const lastTabRef = useRef('/');
  useEffect(() => {
    if (activeIsTab) lastTabRef.current = currentRoute;
  }, [activeIsTab, currentRoute]);
  const hiddenActiveKey = visibleTabs.includes(lastTabRef.current)
    ? lastTabRef.current
    : visibleTabs[visibleTabs.length - 1] ?? '/';

  const items = visibleTabs.map((route) => {
    const meta = tabMeta(route, plugins, t);
    return {
      key: route,
      label: (
        <span>
          <span style={{ marginRight: 6 }}>{meta.icon}</span>
          {meta.title}
        </span>
      ),
      children: (
        <div className="custom-scroll" style={{ height: '100%', overflowY: 'auto' }}>
          {renderRoute(route, plugins, navigate, t)}
        </div>
      ),
    };
  });

  return (
    <div style={{ height: '100%' }}>
      <Tabs
        type="editable-card"
        hideAdd
        size="small"
        className="tab-shell"
        activeKey={activeIsTab ? currentRoute : hiddenActiveKey}
        items={items}
        onChange={openTab}
        onEdit={(targetKey, action) => {
          if (action === 'remove' && typeof targetKey === 'string') closeTab(targetKey);
        }}
      />
    </div>
  );
}
