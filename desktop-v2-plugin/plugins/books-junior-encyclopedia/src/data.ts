// 少年百科全书专用数据读取：书单在 Books/data.json，内容全在 Books/content/JuniorEncyclopedia。
// 该目录是三级 section 链（书 → chapterN.json → <名称>.json），字段为 image / section /
// title.{zh,zh-TW,en} / title.content.{zh,zh-TW,en}，与旧书结构无关，故自带解析器。
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';

const DATA_DIR = 'content/JuniorEncyclopedia';
const BOOK_LIST = 'data.json';
const BOOK_NAME = '少年百科全书';
const BOOK_NAME_EN = 'Junior Encyclopedia';
const MAX_DEPTH = 4;
const CHILD_KEYS = ['chapters', 'sections', 'items'];

/** 简体 zh 是现有数据的简体中文，zh-TW 为繁体中文，键名与项目其它数据的 i18n 对象一致。 */
export interface LocalText {
  zh: string;
  'zh-TW': string;
  en: string;
}

export interface SectionPage {
  /** section 文件自身的标题，例如 chapter1.json 的「第一章 - 我們的身體」 */
  title: LocalText;
  nodes: TopicNode[];
}

export interface TopicNode {
  title: LocalText;
  text: LocalText;
  image: string;
  section: string;
  depth: number;
  /** null 表示尚未加载 section 文件 */
  children: SectionPage | null;
  /** section 文件是否真有下一层内容；false 时是内容末层，不显示「进入」 */
  hasChildren: boolean;
}

export interface BookRoot {
  title: LocalText;
  nodes: TopicNode[];
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function localText(value: unknown): LocalText {
  const dict = asDict(value);
  return { zh: text(dict.zh), 'zh-TW': text(dict['zh-TW']), en: text(dict.en) };
}

export interface PickedText {
  text: string;
  /** 与实际选中的文本匹配，供浏览器朗读使用 */
  lang: string;
}

const PICK_ORDER: Record<PluginLocale, Array<keyof LocalText>> = {
  'zh-CN': ['zh', 'zh-TW', 'en'],
  'zh-TW': ['zh-TW', 'zh', 'en'],
  en: ['en', 'zh', 'zh-TW'],
};

const SPEECH_LANG: Record<keyof LocalText, string> = {
  zh: 'zh-CN',
  'zh-TW': 'zh-TW',
  en: 'en-US',
};

/** 按界面语言选文本；繁体缺失时回退简体，都缺失才回退英文。不做简繁自动转换。 */
export function pickLocalized(value: LocalText, locale: PluginLocale): PickedText {
  for (const key of PICK_ORDER[locale]) {
    const chosen = value[key].trim();
    if (chosen) return { text: chosen, lang: SPEECH_LANG[key] };
  }
  return { text: '', lang: 'zh-CN' };
}

export interface BilingualText {
  /** 中文（按界面语言选繁/简，缺失时互相回退） */
  chinese: PickedText;
  /** 英文，与界面语言无关，始终独立提供 */
  english: PickedText;
}

const ZH_ORDER: Record<PluginLocale, Array<keyof LocalText>> = {
  'zh-CN': ['zh', 'zh-TW'],
  'zh-TW': ['zh-TW', 'zh'],
  en: ['zh', 'zh-TW'],
};

/** 中英同时显示：中文选简/繁，英文单独返回，各自带正确的朗读语种。 */
export function pickBilingual(value: LocalText, locale: PluginLocale): BilingualText {
  let chinese: PickedText = { text: '', lang: 'zh-CN' };
  for (const key of ZH_ORDER[locale]) {
    const chosen = value[key].trim();
    if (chosen) {
      chinese = { text: chosen, lang: SPEECH_LANG[key] };
      break;
    }
  }
  return {
    chinese,
    english: { text: value.en.trim(), lang: 'en-US' },
  };
}

/** 与旧书一致的换行约定：写错的 /n 与字面 \n 都按换行显示。 */
export function displayText(value: string): string {
  return value.replace(/\/n/g, '\n').replace(/\\n/g, '\n');
}

function safeFileName(value: string): string {
  const name = value.trim();
  if (!name || name.includes('..') || !/^[^/\\]+$/.test(name)) return '';
  return name;
}

function safeSection(value: string): string {
  const name = safeFileName(value);
  return name && /\.json$/i.test(name) ? name : '';
}

export function cacheBust(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
}

/** 空文件（初步数据里大量存在）与坏 JSON 都按「无内容」处理，不让整页报错。 */
async function fetchDict(url: string, signal?: AbortSignal): Promise<Dict | null> {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  if (!response.ok) return null;
  const raw = (await response.text()).trim();
  if (!raw) return null;
  try {
    return asDict(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function childArray(dict: Dict): unknown[] {
  for (const key of CHILD_KEYS) {
    if (Array.isArray(dict[key])) return dict[key] as unknown[];
  }
  return [];
}

function toNode(value: unknown, depth: number): TopicNode {
  const row = asDict(value);
  const title = asDict(row.title);
  return {
    title: { zh: text(title.zh), 'zh-TW': text(title['zh-TW']), en: text(title.en) },
    text: localText(title.content),
    image: text(row.image) || text(row.imageLink),
    section: safeSection(text(row.section)),
    depth,
    children: null,
    hasChildren: false,
  };
}

/** 探测每个节点的 section 文件是否真有子条目；避免空/缺失文件仍显示「进入」。 */
async function probeChildren(
  nodes: TopicNode[],
  contentApi: ContentApi,
  signal?: AbortSignal,
  bust = false,
): Promise<void> {
  await Promise.all(
    nodes.map(async (node) => {
      if (!node.section || node.depth >= MAX_DEPTH) return;
      const url = contentApi.assetUrl('Books', `${DATA_DIR}/${node.section}`);
      const dict = await fetchDict(bust ? cacheBust(url) : url, signal);
      node.hasChildren = Boolean(dict && childArray(dict).length > 0);
    }),
  );
}

export async function loadRoot(
  contentApi: ContentApi,
  signal?: AbortSignal,
  bust = false,
): Promise<BookRoot | null> {
  const listUrl = contentApi.assetUrl('Books', BOOK_LIST);
  const list = await fetchDict(bust ? cacheBust(listUrl) : listUrl, signal);
  const books = list && Array.isArray(list.books) ? (list.books as unknown[]) : [];
  const entry = books
    .map(asDict)
    .find((book) => text(book.name) === BOOK_NAME || text(book.en) === BOOK_NAME_EN);
  const link = entry ? safeSection(text(entry.contentLink)) : '';
  if (!link) return null;

  const rootUrl = contentApi.assetUrl('Books', `${DATA_DIR}/${link}`);
  const root = await fetchDict(bust ? cacheBust(rootUrl) : rootUrl, signal);
  if (!root) return null;
  const nodes = childArray(root).map((row) => toNode(row, 1));
  await probeChildren(nodes, contentApi, signal, bust);
  return { title: localText(root.title), nodes };
}

export async function loadChildren(
  contentApi: ContentApi,
  node: TopicNode,
  seen: Set<string>,
  signal?: AbortSignal,
  bust = false,
): Promise<SectionPage> {
  if (node.children) return node.children;
  const page: SectionPage = { title: { zh: '', 'zh-TW': '', en: '' }, nodes: [] };
  if (!node.section || node.depth >= MAX_DEPTH || seen.has(node.section)) return page;
  const url = contentApi.assetUrl('Books', `${DATA_DIR}/${node.section}`);
  const dict = await fetchDict(bust ? cacheBust(url) : url, signal);
  if (dict) {
    page.title = localText(dict.title);
    page.nodes = childArray(dict).map((row) => toNode(row, node.depth + 1));
    await probeChildren(page.nodes, contentApi, signal, bust);
  }
  node.children = page;
  return page;
}

/** 图片优先取目录内 images/，缺失时回退目录根；由页面 onError 逐个尝试。 */
export function imageCandidates(contentApi: ContentApi, image: string): string[] {
  const name = safeFileName(image);
  if (!name) return [];
  return [
    contentApi.assetUrl('Books', `${DATA_DIR}/images/${name}`),
    contentApi.assetUrl('Books', `${DATA_DIR}/${name}`),
  ];
}

/** 本地 mp3 的三种读音，与语音管理生成的 _zh / _yue / _en 文件名一致。 */
export type ReadLang = 'zh' | 'yue' | 'en';

/** 卡片上可见的文字区块，供朗读高亮定位 */
export type ReadField = 'title' | 'content' | 'titleEn' | 'contentEn';

export interface ReadStep {
  /** 有值时先播本地 mp3；加载或播放失败才回退浏览器朗读 */
  url?: string;
  text: string;
  lang: string;
  field: ReadField;
}

const AUDIO_DIR = `${DATA_DIR}/audio`;

/** 与语音管理生成 mp3 时的 slug 规则一致：只保留小写英数、空白与连字符。 */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 卡片的 mp3 名前缀来自英文标题；没有英文标题就没有对应的本地音频。 */
export function audioSlug(node: TopicNode): string {
  return slugify(node.title.en);
}

/** 标题为 <slug>_<lang>.mp3，正文为 <slug>_content_<lang>.mp3。 */
export function audioUrl(
  contentApi: ContentApi,
  slug: string,
  part: 'title' | 'content',
  lang: ReadLang,
): string {
  const suffix = part === 'content' ? '_content' : '';
  return contentApi.assetUrl('Books', `${AUDIO_DIR}/${slug}${suffix}_${lang}.mp3`);
}

/** 一张卡片先读标题再读正文；粤语用繁体文本回退，英文单独取英文字段。 */
export function readSteps(
  contentApi: ContentApi,
  node: TopicNode,
  slug: string,
  lang: ReadLang,
  locale: PluginLocale,
): ReadStep[] {
  const english = lang === 'en';
  const cantonese = lang === 'yue';
  const chineseKey = cantonese || locale === 'zh-TW' ? 'zh-TW' : 'zh';
  const speechLang = english ? 'en-US' : cantonese ? 'zh-HK' : locale === 'zh-TW' ? 'zh-TW' : 'zh-CN';
  const title = (english ? node.title.en : node.title[chineseKey] || node.title.zh).trim();
  const body = displayText(english ? node.text.en : node.text[chineseKey] || node.text.zh).trim();
  const steps: ReadStep[] = [];
  if (title) {
    steps.push({ url: slug ? audioUrl(contentApi, slug, 'title', lang) : undefined, text: title, lang: speechLang, field: english ? 'titleEn' : 'title' });
  }
  if (body) {
    steps.push({ url: slug ? audioUrl(contentApi, slug, 'content', lang) : undefined, text: body, lang: speechLang, field: english ? 'contentEn' : 'content' });
  }
  return steps;
}
