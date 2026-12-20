// 书籍内容的浏览器侧解析：不依赖桌面 IPC 与 Node 文件系统。
// data.json 给出 contentLink（纯文件名），内容文件散落在固定的几个候选目录下，
// 浏览器无目录列举能力，只能逐个尝试 assetUrl('Books', relativePath)。

import type { ContentApi } from '../pluginTypes';
import { safeJsonFetch } from './fetchJson';
import type { SpeechLang } from './speech';
import type {
  AudioMeta,
  AudioPartMeta,
  BookContent,
  BookInfo,
  ChapterRowIndexes,
  GenLang,
  VoiceEntry,
} from './types';

export const COURSE_ID = 'Books';

/** 真实数据目录固定为这几个；拼写错误的 KindergartehSongs 必须保留。 */
const CONTENT_DIRS = [
  'content/KindergartenChineseLesson1',
  'content/KindergartehSongs',
  'content/KindergartenEnglishSongs',
  'content',
];

/** 英文歌曲目录里档名可能不同，逐个尝试，避免只能读固定档名。 */
const ENGLISH_SONGS_FILES = ['幼稚园英文歌曲.json', 'data.json', 'EnglishSongs.json', 'songs.json'];

export interface ResolvedBook {
  data: BookContent;
  /** 命中的相对目录，例如 content/KindergartehSongs，供图片/音频使用 */
  dir: string;
}

/** JSON 里写错的 /n（正斜杠）和字面 \n 都按换行显示；真正的 \n 原样保留 */
export function displayText(text?: string): string {
  if (!text) return '';
  return text.replace(/\/n/g, '\n').replace(/\\n/g, '\n');
}

/** 加时间戳绕开缓存，确保「更新」拿到的是磁盘上最新的 JSON / 音频 */
export function withCacheBust(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}t=${Date.now()}`;
}

/** chapter.imageLink 可能是逗号分隔的多张图 */
export function imageUrls(link?: string): string[] {
  if (!link) return [];
  return link
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 图片候选：命中目录的 images/、命中目录根、旧结构 tmp/<stem>/ */
export function imageCandidates(dir: string, stem: string, file: string): string[] {
  const clean = String(file || '').trim();
  if (!clean) return [];
  const out: string[] = [];
  if (dir) {
    out.push(`${dir}/images/${clean}`);
    out.push(`${dir}/${clean}`);
  }
  if (stem) out.push(`tmp/${stem}/${clean}`);
  return out;
}

export async function resolveBookContent(
  contentApi: ContentApi,
  contentLink: string,
  bust = false,
): Promise<ResolvedBook | null> {
  const link = String(contentLink || '').trim();
  if (!link) return null;
  const stem = link.replace(/\.json$/i, '');
  // 每本书的内容文件只在自己的目录；先命中它，避免其它目录的 404 噪声。
  const isEnglishSongs = link.includes('幼稚园英文歌曲') || link.includes('EnglishSongs');
  const preferredDir = isEnglishSongs
    ? 'content/KindergartenEnglishSongs'
    : link.includes('幼稚园歌曲')
      ? 'content/KindergartehSongs'
      : CONTENT_DIRS[0];
  const orderedDirs = [preferredDir, ...CONTENT_DIRS.filter((dir) => dir !== preferredDir)];
  const candidates = [
    ...orderedDirs.map((dir) => `${dir}/${link}`),
    ...(isEnglishSongs ? ENGLISH_SONGS_FILES.map((file) => `content/KindergartenEnglishSongs/${file}`) : []),
    `${stem}/${stem}.json`,
  ];

  for (const rel of candidates) {
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    let url = contentApi.assetUrl(COURSE_ID, rel);
    if (bust) url = withCacheBust(url);
    try {
      const data = await safeJsonFetch<BookContent>(url);
      if (!data || typeof data !== 'object') continue;
      return { data, dir };
    } catch {
      // 下一个候选目录
    }
  }
  return null;
}

export async function loadAudioMeta(
  contentApi: ContentApi,
  dir: string,
  stem: string,
  bust = false,
): Promise<AudioMeta | null> {
  if (!dir || !stem) return null;
  let url = contentApi.assetUrl(COURSE_ID, `${dir}/audio/${stem}.audio.json`);
  if (bust) url = withCacheBust(url);
  try {
    return await safeJsonFetch<AudioMeta>(url);
  } catch {
    return null;
  }
}

function metaEntry(meta: AudioMeta | null, index: number): AudioPartMeta | undefined {
  if (!meta?.entries) return undefined;
  const entries = meta.entries;
  if (Array.isArray(entries)) return entries[index];
  return entries[String(index)] ?? entries[index];
}

/** 兼容真实文件 entries[index][zh_normal|zh_content_normal] 以及 legacy 的 zh/en/yue 字段 */
export function audioOk(
  meta: AudioMeta | null,
  index: number,
  part: 'title' | 'content',
  lang: GenLang,
): boolean {
  const entry = metaEntry(meta, index);
  if (!entry || typeof entry !== 'object') return false;

  const keys =
    part === 'content'
      ? [`${lang}_content_normal`, `${lang}_content`, `content_${lang}_normal`, `content_${lang}`]
      : [`${lang}_normal`, `${lang}`, `title_${lang}_normal`, `title_${lang}`];

  for (const key of keys) {
    const value: unknown = entry[key];
    if (typeof value === 'boolean') return value;
    if (value && typeof value === 'object' && typeof (value as { ok?: unknown }).ok === 'boolean') {
      return Boolean((value as { ok?: boolean }).ok);
    }
  }

  // 兼容 entries[index].normal[lang] / entries[index].content[lang]
  const groupKey = part === 'content' ? 'content' : 'normal';
  const group: unknown = entry[groupKey];
  if (group && typeof group === 'object') {
    const record = group as Record<string, unknown>;
    const nested: unknown = record[lang] ?? record[`${lang}_normal`];
    if (typeof nested === 'boolean') return nested;
    if (nested && typeof nested === 'object' && typeof (nested as { ok?: unknown }).ok === 'boolean') {
      return Boolean((nested as { ok?: boolean }).ok);
    }
  }
  return false;
}

/** 与 legacy voiceAssets.slugify 完全一致 */
export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * 复刻 voiceIpc.ts 的 Books 分支：行号 top=0，之后每章「章标题行 + 每个 content 条目行」递增。
 * 行号错位会把 mp3 配错文字。
 */
export function buildRowIndexes(content: BookContent | null): ChapterRowIndexes | null {
  if (!content) return null;
  let next = 0;
  const top = next++;
  const chapters = (content.chapters || []).map((ch) => ({
    top: next++,
    items: (ch.content || []).map(() => next++),
  }));
  return { top, chapters };
}

/** 复刻 VoiceAdmin 的 slug 唯一化：重复标题追加 -2 / -3 */
function slugBuilder(stem: string) {
  const used = new Set<string>();
  return (base: string): string => {
    const candidate = base || `${stem}_001`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    for (let n = 2; ; n += 1) {
      const next = `${candidate}-${n}`;
      if (!used.has(next)) {
        used.add(next);
        return next;
      }
    }
  };
}

/** 与 legacy voiceIpc.ts:359-419 的行序/slug 规则一致，但 ok 标记来自 audio.json */
export function buildVoiceEntries(
  content: BookContent,
  stem: string,
  meta: AudioMeta | null,
): VoiceEntry[] {
  const entries: VoiceEntry[] = [];
  const uniqueSlug = slugBuilder(stem);

  const pushEntry = (
    index: number,
    chapter: string,
    item: { title?: { zh?: string; en?: string }; content?: { zh?: string; en?: string } },
    slugOverride?: string,
  ) => {
    const titleZh = String(item.title?.zh ?? '').trim();
    const titleEn = String(item.title?.en ?? '').trim();
    const contentZh = String(item.content?.zh ?? '').trim();
    const contentEn = String(item.content?.en ?? '').trim();
    if (!titleZh && !titleEn && !contentZh && !contentEn) return;

    const base =
      slugOverride?.trim() || slugify(titleEn) || slugify(titleZh) || `${stem}_${String(index + 1).padStart(3, '0')}`;
    const slug = uniqueSlug(base);

    if (titleZh || titleEn) {
      entries.push({
        id: `${stem}_${index}`,
        stem,
        index,
        chapter,
        part: 'title',
        slug,
        zh: titleZh,
        en: titleEn,
        zhOk: audioOk(meta, index, 'title', 'zh'),
        enOk: audioOk(meta, index, 'title', 'en'),
        yueOk: audioOk(meta, index, 'title', 'yue'),
      });
    }
    if (contentZh || contentEn) {
      entries.push({
        id: `${stem}_${index}_content`,
        stem,
        index,
        chapter,
        part: 'content',
        slug: `${slug}_content`,
        zh: contentZh,
        en: contentEn,
        zhOk: audioOk(meta, index, 'content', 'zh'),
        enOk: audioOk(meta, index, 'content', 'en'),
        yueOk: audioOk(meta, index, 'content', 'yue'),
      });
    }
  };

  let idx = 0;
  const pushDocEntry = (chapter: string, titleZh: string, titleEn: string, descZh: string, descEn: string) => {
    pushEntry(
      idx++,
      chapter,
      { title: { zh: titleZh, en: titleEn }, content: { zh: descZh, en: descEn } },
      slugify(titleEn) || slugify(titleZh) || undefined,
    );
  };

  const bookName = String(content.title || stem);
  pushDocEntry(
    bookName,
    String(content.title || ''),
    String(content.titleEn || ''),
    String(content.description || ''),
    String(content.descriptionEn || ''),
  );

  (content.chapters || []).forEach((chapter, ci) => {
    const chZh = String(chapter.title?.zh || '');
    const chEn = String(chapter.title?.en || '');
    const chName = chZh || chEn || `Chapter ${ci + 1}`;
    pushDocEntry(chName, chZh, chEn, String(chapter.description || ''), String(chapter.descriptionEn || ''));
    (chapter.content || []).forEach((item) => pushEntry(idx++, chName, item));
  });

  return entries;
}

export function entryAt(
  entries: VoiceEntry[],
  index: number | undefined,
  part: 'title' | 'content',
): VoiceEntry | undefined {
  if (index === undefined) return undefined;
  return entries.find((e) => e.index === index && e.part === part);
}

export function langToGen(lang: SpeechLang): GenLang {
  return lang === 'zh-CN' ? 'zh' : lang === 'en-US' ? 'en' : 'yue';
}

/** 生成 mp3 URL；歌曲书 usesProvidedAudio 时绕过 ok 标记直接播放用户提供的音频 */
export function audioUrlFor(
  contentApi: ContentApi,
  dir: string,
  entry: VoiceEntry | undefined,
  lang: SpeechLang,
  provided = false,
): string | undefined {
  if (!entry || !dir) return undefined;
  const gen = langToGen(lang);
  const ok = gen === 'zh' ? entry.zhOk : gen === 'en' ? entry.enOk : entry.yueOk;
  if (!provided && !ok) return undefined;
  return contentApi.assetUrl(COURSE_ID, `${dir}/audio/${entry.slug}_${gen}.mp3`);
}

/** 课程1与歌曲都走章节卡片 + Modal；其它书保持原来的整本阅读 */
export function usesChapterPicker(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园中文课程1.json' ||
    link === '幼稚园中文课程1' ||
    book.name === '幼稚园中文课程1' ||
    link === '幼稚园歌曲.json' ||
    link === '幼稚园歌曲' ||
    book.name === '幼稚园歌曲' ||
    link === '幼稚园英文歌曲.json' ||
    link === '幼稚园英文歌曲' ||
    book.name === '幼稚园英文歌曲'
  );
}

/** 幼稚园歌曲：直接用 audio/ 目录里用户提供的 mp3，不看 .audio.json 的生成标记 */
export function usesProvidedAudio(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园歌曲.json' || link === '幼稚园歌曲' || book.name === '幼稚园歌曲'
  );
}

/** 幼稚园中文课程1：支持下载课程单文件 HTML */
export function usesChineseLesson1(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园中文课程1.json' ||
    link === '幼稚园中文课程1' ||
    book.name === '幼稚园中文课程1'
  );
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 找出 [{ filename, content }] 结构：顶层数组，或包在任意键下的数组。 */
function flatSongItems(raw: unknown): Array<{ filename: string; content: string }> {
  const pick = (values: unknown[]): Array<{ filename: string; content: string }> =>
    values
      .map(asDict)
      .filter((row) => typeof row.filename === 'string' && typeof row.content === 'string')
      .map((row) => ({ filename: row.filename as string, content: row.content as string }));
  if (Array.isArray(raw)) return pick(raw);
  for (const value of Object.values(asDict(raw))) {
    if (!Array.isArray(value)) continue;
    const found = pick(value);
    if (found.length) return found;
  }
  return [];
}

/**
 * 英文歌曲目录的数据格式与其它书不完全一样，这里统一转成 BooksPage 使用的
 * { chapters: [{ title, imageLink, description, descriptionEn, content }] }。
 * 兼容：title 为 {zh,en} 对象、imageLink 放在 title 里、歌词在 content[].content.en/zh，
 * 以及 [{filename,content}] 扁平结构（可包在任意键下）。
 * content[] 必须逐条保留，页面才会给每首歌各自的朗读按钮，而不是整章一次读完。
 */
export function normalizeEnglishSongsContent(raw: unknown): BookContent {
  const flat = flatSongItems(raw);
  if (flat.length) {
    return {
      title: '目錄',
      titleEn: 'Songs',
      chapters: flat.map((item, index) => ({
        title: { zh: '', en: item.filename.replace(/\.[^.]+$/, '') || `Song ${index + 1}` },
        imageLink: item.filename,
        descriptionEn: item.content,
        content: [],
      })),
    };
  }
  const book = asDict(raw);
  const chapters = Array.isArray(book.chapters) ? book.chapters.map(asDict) : [];
  if (!chapters.length) return book as unknown as BookContent;
  const normalized = chapters.map((chapter) => {
    const title = asDict(chapter.title);
    return {
      ...chapter,
      title: { zh: textOf(title.zh), en: textOf(title.en) },
      imageLink: textOf(chapter.imageLink) || textOf(title.imageLink),
    };
  });
  const bookTitle = asDict(book.title);
  return {
    ...book,
    title: textOf(book.title) || textOf(bookTitle.zh) || textOf(bookTitle.en) || '目錄',
    titleEn: textOf(book.titleEn) || textOf(bookTitle.en),
    chapters: normalized,
  } as unknown as BookContent;
}
