// client/src/components/Category.tsx
//
// desktop 的 Category：顶层菜单对应的分类卡片墙。
// 卡片数据只来自 primaryMenu，不再从 Manager 注册中心读取。

import React from 'react';
import { Card, Empty } from 'antd';
import { useLocation } from 'react-router-dom';
import { buildSubKey, filterMenuByAccess, primaryMenu, type SubModule } from '../../layouts/primaryMenu';
import { useAuth } from '../../store/AuthContext';
import { useLocale } from '../../store/LocaleContext';
import { useTabs } from '../../store/TabContext';

export interface MenuCardItem {
  route: string;
  icon: string;
  gradient: string;
  title: string;
  description: string;
}

interface MenuCardGridProps {
  items: MenuCardItem[];
  emptyText?: string;
}

export const MenuCardGrid: React.FC<MenuCardGridProps> = ({ items, emptyText = '暂无内容' }) => {
  const { openTab } = useTabs();

  if (items.length === 0) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <Empty description={emptyText} />
      </div>
    );
  }

  return (
    <div style={{ padding: '16px 12px' }}>
      <style>{`
        .menu-card-grid {
          display: grid;
          gap: 10px;
          grid-template-columns: repeat(5, minmax(0, 1fr));
        }
        @media (max-width: 1400px) {
          .menu-card-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
        @media (max-width: 1100px) {
          .menu-card-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }
        @media (max-width: 767px) {
          .menu-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        }
        .menu-card-cover {
          height: 84px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 30px;
        }
        @media (max-width: 767px) {
          .menu-card-cover { height: 68px; font-size: 26px; }
        }
        .menu-card-grid .ant-card-meta-title {
          font-size: 14px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .menu-card-grid .ant-card-meta-description {
          font-size: 12px;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
      `}</style>
      <div className="menu-card-grid">
        {items.map((item) => (
          <Card
            key={item.route}
            hoverable
            size="small"
            styles={{ body: { padding: 10 } }}
            cover={
              <div className="menu-card-cover" style={{ background: item.gradient }}>
                {item.icon}
              </div>
            }
            onClick={() => openTab(item.route)}
          >
            <Card.Meta title={item.title} description={item.description} />
          </Card>
        ))}
      </div>
    </div>
  );
};

const Category: React.FC<{ routePath?: string }> = ({ routePath }) => {
  const location = useLocation();
  const { t } = useLocale();
  const { user, isAuthenticated } = useAuth();
  const path = routePath ?? location.pathname.replace(/^\//, '').replace(/\/+$/, '');
  const menuItem = filterMenuByAccess(primaryMenu, user, isAuthenticated)
    .find((item) => item.route === `/${path}`);

  const items: MenuCardItem[] = (menuItem?.children || []).map((child: SubModule) => {
    const keyPrefix = buildSubKey(child.i18nPrefix);
    return {
      route: child.route,
      icon: child.icon,
      gradient: child.cardGradient,
      title: t(`${keyPrefix}.title`),
      description: t(`${keyPrefix}.desc`),
    };
  });

  return <MenuCardGrid items={items} emptyText={t('home.empty')} />;
};

export default Category;
