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

const systemInfoZh: Dict = {
  'about.title': '系统介绍',
  'about.subtitle': 'OpenEDU 学习成长平台',
  'about.intro': 'OpenEDU 面向儿童的学习平台，覆盖中文、英文、科学、音乐、体育、游戏与绘本阅读；Web 版侧重在线访问，桌面版提供本地离线数据与设备管理能力。',
  'about.features.title': '插件商店',
  'about.features.hint': '桌面版可安装的外挂清单，按下载量排列；可查看 CDN 数据与章节目录。',
  'about.features.back': '返回系统介绍',
  'about.store.search': '搜索外挂',
  'about.store.allModules': '全部模块',
  'about.store.loadFailed': '无法读取外挂商店目录',
  'about.store.empty': '没有符合条件的外挂',
  'about.store.data': '查看 CDN 数据',
  'about.store.files': '查看全部数据文件',
  'about.store.desktopOnly': '外挂需在桌面版的外挂商店中安装，网页版仅提供目录查询。',
  'about.download.title': '下载软件',
  'about.download.hint': '下载 OpenEDU Desktop V2 的 Windows 安装包，安装后可使用本地离线资料与外挂商店。',
  'about.history.title': '软件更新历史',
  'about.history.currentVersion': '当前数据版本',
  'about.history.loadFailed': '无法读取更新历史',
  'about.history.empty': '暂无更新历史',
  'about.history.download': '下载安装包',
  'about.back': '返回首页',
};

const systemInfoEn: Dict = {
  'about.title': 'System Introduction',
  'about.subtitle': 'OpenEDU Learning Platform',
  'about.intro': 'OpenEDU is a learning platform for children covering Chinese, English, science, music, sports, games and picture books. The web edition focuses on online access, while the desktop edition adds local offline data and device tools.',
  'about.features.title': 'Plugin Store',
  'about.features.hint': 'Plugins available for the desktop edition, ordered by downloads, with links to CDN data and content directories.',
  'about.features.back': 'Back to System Introduction',
  'about.store.search': 'Search plugins',
  'about.store.allModules': 'All modules',
  'about.store.loadFailed': 'Failed to load the plugin catalog',
  'about.store.empty': 'No matching plugins',
  'about.store.data': 'View CDN data',
  'about.store.files': 'View all data files',
  'about.store.desktopOnly': 'Plugins are installed from the desktop plugin store; this page is a catalog only.',
  'about.download.title': 'Download',
  'about.download.hint': 'Download the Windows installer for OpenEDU Desktop V2 to use local offline data and the plugin store.',
  'about.history.title': 'Update History',
  'about.history.currentVersion': 'Current data version',
  'about.history.loadFailed': 'Failed to load update history',
  'about.history.empty': 'No update history',
  'about.history.download': 'Download Installer',
  'about.back': 'Back to Home',
};

export const zh = {
  ...buildMenu(
    asDict(commonZh),
    asDict(gamesZh),
    asDict(booksZh),
    asDict(musicZh),
    asDict(mycalendarZh),
    asDict(resultsZh),
    {
      home: '系统介绍、插件商店与软件下载',
      dashboard: '我的学习成果与日程表',
    },
  ),
  ...systemInfoZh,
};

export const en = {
  ...buildMenu(
    asDict(commonEn),
    asDict(gamesEn),
    asDict(booksEn),
    asDict(musicEn),
    asDict(mycalendarEn),
    asDict(resultsEn),
    {
      home: 'System intro, plugin store and software download',
      dashboard: 'My learning results and schedule',
    },
  ),
  ...systemInfoEn,
};
