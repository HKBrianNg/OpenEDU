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

function withBust(url: string): string {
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
  };
}

export async function loadRoot(
  contentApi: ContentApi,
  signal?: AbortSignal,
  bust = false,
): Promise<BookRoot | null> {
  const listUrl = contentApi.assetUrl('Books', BOOK_LIST);
  const list = await fetchDict(bust ? withBust(listUrl) : listUrl, signal);
  const books = list && Array.isArray(list.books) ? (list.books as unknown[]) : [];
  const entry = books
    .map(asDict)
    .find((book) => text(book.name) === BOOK_NAME || text(book.en) === BOOK_NAME_EN);
  const link = entry ? safeSection(text(entry.contentLink)) : '';
  if (!link) return null;

  const rootUrl = contentApi.assetUrl('Books', `${DATA_DIR}/${link}`);
  const root = await fetchDict(bust ? withBust(rootUrl) : rootUrl, signal);
  if (!root) return null;
  return { title: localText(root.title), nodes: childArray(root).map((row) => toNode(row, 1)) };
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
  const dict = await fetchDict(bust ? withBust(url) : url, signal);
  if (dict) {
    page.title = localText(dict.title);
    page.nodes = childArray(dict).map((row) => toNode(row, node.depth + 1));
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
