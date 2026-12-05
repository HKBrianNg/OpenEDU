// client/src/pages/Home.tsx
//
// desktop home：首页卡片直接遍历 primaryMenu，不再依赖注册中心。

import React from 'react';
import { MenuCardGrid, type MenuCardItem } from './Category';
import { filterMenuByAccess, homeCardRoute, primaryMenu } from '../../layouts/primaryMenu';
import { useAuth } from '../../store/AuthContext';
import { useLocale } from '../../store/LocaleContext';

const Home: React.FC = () => {
  const { t } = useLocale();
  const { user, isAuthenticated } = useAuth();

  const items: MenuCardItem[] = filterMenuByAccess(primaryMenu, user, isAuthenticated).map((item) => {
    const keyPrefix = item.i18nPrefix.replace(/^card\./, 'home.card.');
    return {
      route: homeCardRoute(item),
      icon: item.icon,
      gradient: item.cardGradient,
      title: t(`${keyPrefix}.title`),
      description: t(`${keyPrefix}.desc`),
    };
  });

  return <MenuCardGrid items={items} emptyText={t('home.empty')} />;
};

export default Home;
