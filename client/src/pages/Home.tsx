// client/src/pages/Home.tsx
//
// desktop home：首页卡片直接遍历 primaryMenu，不再依赖注册中心。

import React from 'react';
import { MenuCardGrid, type MenuCardItem } from '../components/Category';
import { primaryMenu } from '../layouts/primaryMenu';
import { useLocale } from '../store/LocaleContext';

const Home: React.FC = () => {
  const { t } = useLocale();

  const items: MenuCardItem[] = primaryMenu.map((item) => {
    const keyPrefix = item.i18nPrefix.replace(/^card\./, 'home.card.');
    return {
      route: item.route,
      icon: item.icon,
      gradient: item.cardGradient,
      title: t(`${keyPrefix}.title`),
      description: t(`${keyPrefix}.desc`),
    };
  });

  return <MenuCardGrid items={items} emptyText={t('home.empty')} />;
};

export default Home;
