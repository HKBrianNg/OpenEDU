// desktop/src/pages/home/Category.tsx
import { Grid, Empty } from 'antd';
import * as Icons from '@ant-design/icons';
import type { FC } from 'react';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { useLocale } from '../../store/LocaleContext';
import { filterMenuByAccess, primaryMenu } from '../../layouts/primaryMenu';
import { useAuth } from '../../store/AuthContext';
import { ModuleCard } from './components/ModuleCard';

const { useBreakpoint } = Grid;
type AntIcon = FC<{ style?: React.CSSProperties }>;

// 路由路径 → 翻译命名空间映射
const moduleNsMap: Record<string, string> = {
  sports: 'sports',
  chinese: 'chinese',
  english: 'english',
  science: 'science',
  music: 'music',
  games: 'games',
  books: 'books',
  dashboard: 'dashboard',
};

// Tab 化后由 routeRegistry 直接传 routePath（router 里已无 :routePath 参数路由）
export function Category({ routePath }: { routePath: string }) {
  const screens = useBreakpoint();
  const { t } = useLocale();
  const { user, isAuthenticated } = useAuth();

  // antd 的 screens 是「≥断点即 true」（md=true 时 sm 也为 true），
  // 必须从大到小判断，否则宽屏恒命中 sm 分支、卡片被拉得过宽
  const cols = screens.xs ? 1 : screens.md ? 4 : screens.sm ? 2 : 1;

  const entry = filterMenuByAccess(primaryMenu, user, isAuthenticated)
    .find(item => item.route === `/${routePath}`);
  const subItems = entry?.children ?? [];

  const getIcon = (iconName: string): React.ReactNode => {
    if (iconName.length <= 4) {
      return <span style={{ fontSize: 40 }}>{iconName}</span>;
    }
    const candidate = (Icons as Record<string, unknown>)[iconName];
    if (typeof candidate === 'function') {
      const Comp = candidate as AntIcon;
      return <Comp style={{ fontSize: 40 }} />;
    }
    return <QuestionCircleOutlined style={{ fontSize: 40 }} />;
  };

  // 构建子项翻译 key 前缀
  // i18nPrefix 如 "sub.english.wordbank" → 去掉 "sub." 拼成 "english.menu.wordbank"
  const buildSubKey = (i18nPrefix: string) => {
    // i18nPrefix 格式: "sub.{module}.{feature}"
    // 目标 key 格式: "{module}.menu.{feature}"
    if (i18nPrefix.startsWith('sub.')) {
      const parts = i18nPrefix.split('.'); // ["sub", "english", "wordbank"]
      if (parts.length >= 3) {
        const mod = parts[1]; // "english"
        const feature = parts.slice(2).join('.'); // "wordbank"
        const ns = moduleNsMap[mod] ?? mod;
        return `${ns}.menu.${feature}`;
      }
    }
    // fallback: 直接拼
    return i18nPrefix;
  };

  return (
    <div style={{ padding: '16px' }}>
      {subItems.length === 0 ? (
        <Empty description={t('shell.empty.tip')} />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, minmax(180px, 1fr))`,
            gap: 16,
            // 与首页一致：一行 4 个 + 限宽居中，卡片不被大屏拉宽
            maxWidth: 960,
            margin: '0 auto',
          }}
        >
          {subItems.map((sub) => {
            const keyPrefix = buildSubKey(sub.i18nPrefix);
            return (
              <ModuleCard
                key={sub.route}
                title={t(`${keyPrefix}.title`)}
                description={t(`${keyPrefix}.desc`)}
                gradient={sub.cardGradient}
                icon={getIcon(sub.icon)}
                route={sub.route}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}