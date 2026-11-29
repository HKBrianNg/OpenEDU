// desktop/src/i18n/index.ts
import type { Messages } from './types';

import { zh as gamesZh, zhTW as gamesZhTW, en as gamesEn } from './modules/games';
import { zh as englishZh, zhTW as englishZhTW, en as englishEn } from './modules/english';
import { zh as chineseZh, zhTW as chineseZhTW, en as chineseEn } from './modules/chinese';
import { zh as sportsZh, zhTW as sportsZhTW, en as sportsEn } from './modules/sports';
import { zh as scienceZh, zhTW as scienceZhTW, en as scienceEn } from './modules/science';
import { zh as musicZh, zhTW as musicZhTW, en as musicEn } from './modules/music';
import { zh as homeZh, zhTW as homeZhTW, en as homeEn } from './modules/home';
import { zh as dashboardZh, zhTW as dashboardZhTW, en as dashboardEn } from './modules/dashboard';
import { zh as booksZh, zhTW as booksZhTW, en as booksEn } from './modules/books';
import { zh as adminZh, zhTW as adminZhTW, en as adminEn } from './modules/admin';

export type { Locale } from './types';

export const messages: Messages = {
  'zh-CN': {
    ...gamesZh,
    ...englishZh,
    ...chineseZh,
    ...sportsZh,
    ...scienceZh,
    ...musicZh,
    ...homeZh,
    ...dashboardZh,
    ...booksZh,
    ...adminZh,
  },
  'zh-TW': {
    ...gamesZhTW,
    ...englishZhTW,
    ...chineseZhTW,
    ...sportsZhTW,
    ...scienceZhTW,
    ...musicZhTW,
    ...homeZhTW,
    ...dashboardZhTW,
    ...booksZhTW,
    ...adminZhTW,
  },
  en: {
    ...gamesEn,
    ...englishEn,
    ...chineseEn,
    ...sportsEn,
    ...scienceEn,
    ...musicEn,
    ...homeEn,
    ...dashboardEn,
    ...booksEn,
    ...adminEn,
  },
};