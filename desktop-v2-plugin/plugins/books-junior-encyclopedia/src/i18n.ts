// 本插件自带翻译表与转译器；不引用 shared/books 的翻译表，便于旧书日后独立淘汰。
import type { PluginContext, PluginLocale, PluginTranslate } from '../../../shared/pluginTypes';

type Messages = Record<PluginLocale, Record<string, string>>;

const messages: Messages = {
  'zh-CN': {
    'je.menu.title': '少年百科全书',
    'je.menu.desc': '按章、节、条目逐层阅读图文内容，用本地 mp3 朗读普通话、粤语与英文。',
    'je.loading': '正在加载图书内容…',
    'je.loadFailed': '图书内容加载失败',
    'je.notFound': '书单里找不到「少年百科全书」或其内容文件',
    'je.refresh': '更新',
    'je.root': '目录',
    'je.back': '← 返回上一层',
    'je.empty': '这一层暂无内容',
    'je.sectionEmpty': '这一节的内容还没准备好',
    'je.enter': '进入',
    'je.downloadHtml': '下载 HTML',
    'je.downloading': '正在生成 HTML…',
    'je.downloadDone': '已下载 HTML',
    'je.downloadFailed': 'HTML 生成失败',
    'je.expand': '展开正文',
    'je.collapse': '收起正文',
    'je.expandAll': '全部展开',
    'je.collapseAll': '全部收起',
    'je.unit': '个主题',
    'je.read': '点击朗读',
    'je.readZh': '普通话',
    'je.readYue': '粤语',
    'je.readEn': '英文',
    'je.reading': '朗读中（再点停止）',
    'je.imageAlt': '插图',
    'je.imageSearch': '点图片用 Bing 搜相关图片',
  },
  'zh-TW': {
    'je.menu.title': '少年百科全書',
    'je.menu.desc': '按章、節、條目逐層閱讀圖文內容，用本機 mp3 朗讀普通話、粵語與英文。',
    'je.loading': '正在載入圖書內容…',
    'je.loadFailed': '圖書內容載入失敗',
    'je.notFound': '書單裡找不到「少年百科全書」或其內容檔案',
    'je.refresh': '更新',
    'je.root': '目錄',
    'je.back': '← 返回上一層',
    'je.empty': '這一層暫無內容',
    'je.sectionEmpty': '這一節的內容還沒準備好',
    'je.enter': '進入',
    'je.downloadHtml': '下載 HTML',
    'je.downloading': '正在產生 HTML…',
    'je.downloadDone': '已下載 HTML',
    'je.downloadFailed': 'HTML 產生失敗',
    'je.expand': '展開正文',
    'je.collapse': '收起正文',
    'je.expandAll': '全部展開',
    'je.collapseAll': '全部收起',
    'je.unit': '個主題',
    'je.read': '點擊朗讀',
    'je.readZh': '普通話',
    'je.readYue': '粵語',
    'je.readEn': '英文',
    'je.reading': '朗讀中（再點停止）',
    'je.imageAlt': '插圖',
    'je.imageSearch': '點圖片用 Bing 搜相關圖片',
  },
  en: {
    'je.menu.title': 'Junior Encyclopedia',
    'je.menu.desc': 'Browse chapters, sections and topics with illustrations and local mp3 read-aloud.',
    'je.loading': 'Loading book content…',
    'je.loadFailed': 'Failed to load book content',
    'je.notFound': 'Junior Encyclopedia or its content file is missing from the book list',
    'je.refresh': 'Refresh',
    'je.root': 'Contents',
    'je.back': '← Back',
    'je.empty': 'Nothing here yet',
    'je.sectionEmpty': 'This section is not ready yet',
    'je.enter': 'Open',
    'je.downloadHtml': 'Download HTML',
    'je.downloading': 'Generating HTML…',
    'je.downloadDone': 'HTML downloaded',
    'je.downloadFailed': 'Failed to generate HTML',
    'je.expand': 'Expand text',
    'je.collapse': 'Collapse text',
    'je.expandAll': 'Expand all',
    'je.collapseAll': 'Collapse all',
    'je.unit': 'topics',
    'je.read': 'Tap to read aloud',
    'je.readZh': 'Mandarin',
    'je.readYue': 'Cantonese',
    'je.readEn': 'English',
    'je.reading': 'Reading (tap to stop)',
    'je.imageAlt': 'Illustration',
    'je.imageSearch': 'Click the image to search related pictures on Bing',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): PluginTranslate {
  return (key, fallback) => {
    const own = messages[ctx.locale]?.[key];
    if (own) return own;
    const platform = ctx.t(key);
    const zh = messages['zh-CN'][key];
    if (platform && platform !== key && platform !== zh) return platform;
    return zh ?? fallback ?? key;
  };
}
