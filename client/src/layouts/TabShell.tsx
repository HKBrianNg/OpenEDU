// client/src/layouts/TabShell.tsx
//
// 全局 Tab 壳，对齐 desktop：
// - 当前是功能页 → 显示 Tabs，切走保留挂载
// - 当前是导航页 → 裸渲染页面，Tabs 隐藏但保持挂载（功能页状态不丢）
// - 关闭 Tab → 卸载组件

import { useEffect, useRef } from 'react';
import { Tabs } from 'antd';
import { useLocale } from '../store/LocaleContext';
import { tabMeta, useTabs } from '../store/TabContext';
import { resolveRouteElement } from '../router/routeRegistry';

export function TabShell() {
  const { t } = useLocale();
  const { tabs, activeRoute, openTab, closeTab } = useTabs();

  // 停在导航页时，Tabs 记住最后一次打开的功能页
  const lastTabRef = useRef<string>('/');
  const activeIsTab = tabs.includes(activeRoute);
  useEffect(() => {
    if (activeIsTab) lastTabRef.current = activeRoute;
  }, [activeIsTab, activeRoute]);

  const items = tabs.map((route) => {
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
        <div style={{ height: '100%', overflowY: 'auto', paddingRight: 4 }}>
          {resolveRouteElement(route)}
        </div>
      ),
    };
  });

  const fallbackActiveKey = tabs.includes(lastTabRef.current) ? lastTabRef.current : undefined;

  return (
    <div style={{ height: '100%' }}>
      <style>{`
        .web-tab-shell { height: 100%; display: flex; flex-direction: column; }
        .web-tab-shell .ant-tabs-nav { margin-bottom: 8px; flex: 0 0 auto; }
        .web-tab-shell .ant-tabs-content-holder { overflow: hidden; }
        .web-tab-shell .ant-tabs-content,
        .web-tab-shell .ant-tabs-tabpane { height: 100%; }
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
        <div style={{ height: '100%', overflowY: 'auto' }}>
          {resolveRouteElement(activeRoute)}
        </div>
      )}
    </div>
  );
}
