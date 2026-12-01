// client/src/i18n/modules/menu.ts
//
// desktop 风格的菜单文案 key：
//   card.<module>                       顶栏短标签
//   home.card.<module>.title/.desc     首页卡片
//   <module>.menu.<feature>.title/.desc 分类页卡片 / Tab 标题
//
// 文案直接复用现有模块字典，避免同一句话维护两份。

import { zh as commonZh, en as commonEn } from './common';
import { zh as gamesZh, en as gamesEn } from './games';
import { zh as booksZh, en as booksEn } from './books';
import { zh as musicZh, en as musicEn } from './music';
import { zh as mycalendarZh, en as mycalendarEn } from './mycalendar';
import { zh as resultsZh, en as resultsEn } from './learningresults';

type Dict = Record<string, string>;
const asDict = (value: object): Dict => value as Dict;

type HomeDesc = Record<string, string>;

function buildMenu(
  common: Dict,
  games: Dict,
  books: Dict,
  music: Dict,
  calendar: Dict,
  results: Dict,
  homeDesc: HomeDesc,
) {
  const pick = (dict: Dict, key: string): string => dict[key] || key;

  return {
    // 顶栏短标签
    'card.home': pick(common, 'nav.home'),
    'card.dashboard': pick(common, 'nav.dashboard'),
    'card.sports': pick(common, 'nav.sports'),
    'card.chinese': pick(common, 'nav.chinese'),
    'card.english': pick(common, 'nav.english'),
    'card.science': pick(common, 'nav.science'),
    'card.music': pick(common, 'nav.music'),
    'card.games': pick(common, 'nav.games'),
    'card.books': pick(common, 'nav.books'),

    // 首页卡片
    'home.card.home.title': pick(common, 'nav.home'),
    'home.card.home.desc': homeDesc.home,
    'home.card.dashboard.title': pick(common, 'nav.dashboard'),
    'home.card.dashboard.desc': homeDesc.dashboard,
    'home.card.sports.title': pick(common, 'nav.sports'),
    'home.card.sports.desc': pick(common, 'home.sportsDesc'),
    'home.card.chinese.title': pick(common, 'nav.chinese'),
    'home.card.chinese.desc': pick(common, 'home.chineseDesc'),
    'home.card.english.title': pick(common, 'nav.english'),
    'home.card.english.desc': pick(common, 'home.englishDesc'),
    'home.card.science.title': pick(common, 'nav.science'),
    'home.card.science.desc': pick(common, 'home.scienceDesc'),
    'home.card.music.title': pick(common, 'nav.music'),
    'home.card.music.desc': pick(common, 'home.musicDesc'),
    'home.card.games.title': pick(common, 'nav.games'),
    'home.card.games.desc': pick(common, 'home.gamesDesc'),
    'home.card.books.title': pick(common, 'nav.books'),
    'home.card.books.desc': pick(common, 'home.booksDesc'),

    // dashboard
    'dashboard.menu.learningResults.title': pick(results, 'learningresults.title'),
    'dashboard.menu.learningResults.desc': pick(results, 'learningresults.description'),
    'dashboard.menu.myCalendar.title': pick(calendar, 'mycalendar.title'),
    'dashboard.menu.myCalendar.desc': pick(calendar, 'mycalendar.description'),

    // sports
    'sports.menu.video.title': pick(books, 'sportsVideo.title'),
    'sports.menu.video.desc': pick(books, 'sportsVideo.description'),
    'sports.menu.wechat.title': pick(books, 'sportsVideo.wechatTitle'),
    'sports.menu.wechat.desc': pick(books, 'sportsVideo.wechatDescription'),

    // chinese
    'chinese.menu.writing.title': pick(books, 'hanziwriting.title'),
    'chinese.menu.writing.desc': pick(books, 'hanziwriting.description'),

    // english
    'english.menu.wordbank.title': pick(books, 'englishword.title'),
    'english.menu.wordbank.desc': pick(books, 'englishword.description'),
    'english.menu.300.title': pick(books, 'basicEnglish300.title'),
    'english.menu.300.desc': pick(books, 'basicEnglish300.description'),
    'english.menu.video.title': pick(books, 'englishVideo.title'),
    'english.menu.video.desc': pick(books, 'englishVideo.description'),
    'english.menu.short.title': pick(books, 'englishShorts.title'),
    'english.menu.short.desc': pick(books, 'englishShorts.description'),

    // science
    'science.menu.knowledge.title': pick(books, 'knowledgebase.title'),
    'science.menu.knowledge.desc': pick(books, 'knowledgebase.description'),
    'science.menu.encyclopedia.title': pick(books, 'juniorEncyclopedia.title'),
    'science.menu.encyclopedia.desc': pick(books, 'juniorEncyclopedia.description'),

    // music
    'music.menu.cnNursery.title': pick(music, 'music.chineseNursery.title'),
    'music.menu.cnNursery.desc': pick(music, 'music.chineseNursery.description'),
    'music.menu.cnPop.title': pick(music, 'music.chinesePop.title'),
    'music.menu.cnPop.desc': pick(music, 'music.chinesePop.description'),
    'music.menu.enNursery.title': pick(music, 'music.englishNursery.title'),
    'music.menu.enNursery.desc': pick(music, 'music.englishNursery.description'),
    'music.menu.enPop.title': pick(music, 'music.englishPop.title'),
    'music.menu.enPop.desc': pick(music, 'music.englishPop.description'),

    // games
    'games.menu.checkers.title': pick(games, 'checker.title'),
    'games.menu.checkers.desc': pick(games, 'checker.description'),
    'games.menu.doushouqi.title': pick(games, 'jungle.title'),
    'games.menu.doushouqi.desc': pick(games, 'jungle.description'),
    'games.menu.tictactoe.title': pick(games, 'tictactoe.title'),
    'games.menu.tictactoe.desc': pick(games, 'tictactoe.description'),
    'games.menu.mahjong.title': pick(games, 'tilematching.title'),
    'games.menu.mahjong.desc': pick(games, 'tilematching.description'),
    'games.menu.xiangqi.title': pick(games, 'xiangqi.title'),
    'games.menu.xiangqi.desc': pick(games, 'xiangqi.description'),

    // books —— 只有幼稚园图书，没有体育短片
    'books.menu.kindergarten.title': pick(books, 'books.menu.kindergarten.title'),
    'books.menu.kindergarten.desc': pick(books, 'books.menu.kindergarten.desc'),
  };
}

export const zh = buildMenu(
  asDict(commonZh),
  asDict(gamesZh),
  asDict(booksZh),
  asDict(musicZh),
  asDict(mycalendarZh),
  asDict(resultsZh),
  {
    home: '所有学习入口',
    dashboard: '我的学习成果与日程表',
  },
);

export const en = buildMenu(
  asDict(commonEn),
  asDict(gamesEn),
  asDict(booksEn),
  asDict(musicEn),
  asDict(mycalendarEn),
  asDict(resultsEn),
  {
    home: 'All learning entries',
    dashboard: 'My learning results and schedule',
  },
);
