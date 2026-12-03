// client/src/layouts/TabShell.tsx
//
// 全局 Tab 壳，对齐 desktop：
// - 当前是功能页 → 显示 Tabs，切走保留挂载
// - 当前是导航页 → 裸渲染页面，Tabs 隐藏但保持挂载（功能页状态不丢）
// - 关闭 Tab → 卸载组件

import { useEffect, useRef } from 'react';
import { Tabs } from 'antd';
import { useLocale } from '../store/LocaleContext';
import { useAuth } from '../store/AuthContext';
import { tabMeta, useTabs } from '../store/TabContext';
import { canAccessRoute } from '../layouts/primaryMenu';
import { resolveRouteElement } from '../router/routeRegistry';

export function TabShell() {
  const { t } = useLocale();
  const { user, isAuthenticated } = useAuth();
  const { tabs, activeRoute, openTab, closeTab } = useTabs();

  // 角色变化后旧 Tab 不能继续留在界面上（如管理员登出后切回普通用户）
  const visibleTabs = tabs.filter((route) => canAccessRoute(route, user, isAuthenticated));

  // 停在导航页时，Tabs 记住最后一次打开的功能页
  const lastTabRef = useRef<string>('/');
  const activeIsTab = visibleTabs.includes(activeRoute);
  useEffect(() => {
    if (activeIsTab) lastTabRef.current = activeRoute;
  }, [activeIsTab, activeRoute]);

  const items = visibleTabs.map((route) => {
    const meta = tabMeta(route, t);
    return {
      key: route,
      label: (
        <span>
          <span style={{ marginRight: 6 }}>{meta.icon}</span>
          {meta.title}
        </span>
      ),
      children: (
        <div className="web-scroll-area" style={{ height: '100%', overflowY: 'auto', paddingRight: 4 }}>
          {resolveRouteElement(route, user, isAuthenticated)}
        </div>
      ),
    };
  });

  const fallbackActiveKey = visibleTabs.includes(lastTabRef.current) ? lastTabRef.current : undefined;

  return (
    <div style={{ height: '100%' }}>
      <style>{`
        .web-tab-shell { height: 100%; display: flex; flex-direction: column; }
        .web-tab-shell .ant-tabs-nav { margin: 0 0 8px 0; flex: 0 0 auto; }
        /* antd v6: body-holder > body > content(pane) */
        .web-tab-shell .ant-tabs-body-holder {
          flex: 1;
          min-height: 0;
          position: relative;
          overflow: hidden;
        }
        .web-tab-shell .ant-tabs-body,
        .web-tab-shell .ant-tabs-content { height: 100%; }
        /* v5 兼容保留 */
        .web-tab-shell .ant-tabs-content-holder { flex: 1; min-height: 0; overflow: hidden; }
        .web-tab-shell .ant-tabs-tabpane { height: 100%; }
        .web-scroll-area { scrollbar-gutter: stable; }
      `}</style>

      {/* 导航页时隐藏但保持挂载，功能页状态不会被清掉 */}
      <div
        style={{
          display: activeIsTab ? 'block' : 'none',
          height: '100%',
          paddingTop: 6,
          boxSizing: 'border-box',
        }}
      >
        <Tabs
          type="editable-card"
          hideAdd
          size="small"
          className="web-tab-shell"
          activeKey={activeIsTab ? activeRoute : fallbackActiveKey}
          items={items}
          onChange={openTab}
          onEdit={(targetKey, action) => {
            if (action === 'remove' && typeof targetKey === 'string') closeTab(targetKey);
          }}
        />
      </div>

      {!activeIsTab && (
        <div className="web-scroll-area" style={{ height: '100%', overflowY: 'auto' }}>
          {resolveRouteElement(activeRoute, user, isAuthenticated)}
        </div>
      )}
    </div>
  );
}
