import {
  createPluginTranslator,
  type PluginMessages,
  type PluginTranslate,
} from '../../../shared/pluginI18n';
import type { PluginContext } from '../../../shared/pluginTypes';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': {
    'learningresults.title': '学习成果',
    'learningresults.description': '查看已掌握的词句与各模块的学习进度',
    'learningresults.loading': '正在读取学习进度…',
    'learningresults.empty': '还没有已掌握的词句',
    'learningresults.noMatch': '没有符合条件的词句',
    'learningresults.masteredLabel': '已掌握',
    'learningresults.filterAll': '全部',
    'learningresults.ungrouped': '未分组',
    'learningresults.unsyncedChapter': '未同步章节',
    'learningresults.loadFailed': '部分进度读取失败，仅显示本机已缓存的内容',
    'learningresults.cardClickHint': '点击朗读并查看图片',
    'learningresults.loginRequired': '登录后查看个人学习成果',
    'learningresults.courseEnglishWord': '英文单词',
    'learningresults.courseBasicEnglish300': '基础300句',
    'learningresults.courseEnglishShorts': '英文短句',
    'dashboard.menu.results.title': '学习成果',
    'dashboard.menu.results.desc': '查看已掌握的词句与学习进度',
  },
  'zh-TW': {
    'learningresults.title': '學習成果',
    'learningresults.description': '查看已掌握的詞句與各模組的學習進度',
    'learningresults.loading': '正在讀取學習進度…',
    'learningresults.empty': '還沒有已掌握的詞句',
    'learningresults.noMatch': '沒有符合條件的詞句',
    'learningresults.masteredLabel': '已掌握',
    'learningresults.filterAll': '全部',
    'learningresults.ungrouped': '未分組',
    'learningresults.unsyncedChapter': '未同步章節',
    'learningresults.loadFailed': '部分進度讀取失敗，僅顯示本機已快取的內容',
    'learningresults.cardClickHint': '點擊朗讀並查看圖片',
    'learningresults.loginRequired': '登入後查看個人學習成果',
    'learningresults.courseEnglishWord': '英文單字',
    'learningresults.courseBasicEnglish300': '基礎300句',
    'learningresults.courseEnglishShorts': '英文短句',
    'dashboard.menu.results.title': '學習成果',
    'dashboard.menu.results.desc': '查看已掌握的詞句與學習進度',
  },
  en: {
    'learningresults.title': 'Learning Results',
    'learningresults.description': 'Review mastered words and your learning progress',
    'learningresults.loading': 'Loading learning progress…',
    'learningresults.empty': 'No mastered words or phrases yet',
    'learningresults.noMatch': 'No matching words or phrases',
    'learningresults.masteredLabel': 'Mastered',
    'learningresults.filterAll': 'All',
    'learningresults.ungrouped': 'Ungrouped',
    'learningresults.unsyncedChapter': 'Unsynced chapter',
    'learningresults.loadFailed': 'Some progress could not be loaded; showing locally cached items only',
    'learningresults.cardClickHint': 'Click to pronounce and view images',
    'learningresults.loginRequired': 'Sign in to see your learning results',
    'learningresults.courseEnglishWord': 'Word Bank',
    'learningresults.courseBasicEnglish300': '300 Basic Sentences',
    'learningresults.courseEnglishShorts': 'Short Phrases',
    'dashboard.menu.results.title': 'Learning Results',
    'dashboard.menu.results.desc': 'Review mastered words and learning progress',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
