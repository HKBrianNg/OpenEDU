// 本机 Ollama vision 模型的批量图片文字攫取：只做数据逻辑，UI 状态留在 PhonePage。
// 每张图完成后立即按课程内容 JSON 结构写盘，因此中断后可直接跳过已完成图片续跑。

import { asRecord, asString } from './adminApi';

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
export const AI_MODEL_KEY = 'openedu-phone-ai.model.v1';
export const AI_URL_KEY = 'openedu-phone-ai.url.v1';

/** 逐字转写：禁止描述、翻译、改写、编造；看不清的字标 [?]，无文字回 NO TEXT。 */
export const TRANSCRIBE_PROMPT = [
  'Transcribe every character of text visible in this image, exactly as printed.',
  'Preserve the original language, script, punctuation, line breaks and reading order.',
  'Do not describe the image. Do not translate, correct, summarize, or add words, headings, bullet points or commentary.',
  'For a character you cannot read with confidence, write [?] instead of guessing.',
  'If the image contains no text at all, reply exactly: NO TEXT',
].join(' ');

export interface VisionModel {
  name: string;
  size: number;
}

/** 每张图一个条目：filename 是图片档名，content 是逐字转写出的文字。 */
export interface OcrItem {
  filename: string;
  content: string;
}

type Dict = Record<string, unknown>;

function dict(value: unknown): Dict {
  return asRecord(value) ?? {};
}

/** 依文字本身判断语言：汉字达到一定比例放 zh，其余放 en。不翻译、不调用云端服务。 */
export function detectTextLanguage(text: string): 'zh' | 'en' {
  const han = (text.match(/[\u3400-\u9fff]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return han > 0 && han * 4 >= latin ? 'zh' : 'en';
}

function chapterList(book: Dict): Dict[] {
  return Array.isArray(book.chapters) ? (book.chapters as Dict[]) : [];
}

/** 统一旧 [{filename,content}]、旧课程结构与新结构，保留原有其它字段。 */
function toBook(parsed: unknown): Dict {
  if (Array.isArray(parsed)) {
    const book: Dict = { title: { zh: '', en: '' }, chapters: [] };
    parsed.forEach((row) => appendItem(book, {
      filename: asString(dict(row).filename),
      content: asString(dict(row).content),
    }));
    return book;
  }
  const raw = dict(parsed);
  const title = dict(raw.title);
  const chapters = chapterList(raw).map((chapter, index) => {
    const chapterTitle = dict(chapter.title);
    const items = (Array.isArray(chapter.content) ? chapter.content : []).map((value) => {
      const item = dict(value);
      const content = dict(item.content);
      return {
        ...item,
        filename: asString(item.filename),
        title: { ...dict(item.title), zh: asString(dict(item.title).zh), en: asString(dict(item.title).en) },
        content: typeof item.content === 'string'
          ? { zh: asString(item.content), en: '' }
          : { ...content, zh: asString(content.zh), en: asString(content.en) },
      };
    });
    return {
      ...chapter,
      title: {
        ...chapterTitle,
        zh: asString(chapterTitle.zh),
        en: asString(chapterTitle.en),
        imageLink: asString(chapterTitle.imageLink ?? chapter.imageLink) || `${index + 1}.jpg`,
      },
      content: items,
    };
  });
  return {
    ...raw,
    title: {
      ...title,
      zh: typeof raw.title === 'string' ? asString(raw.title) : asString(title.zh),
      en: asString(title.en),
    },
    chapters,
  };
}

/** 一张来源图 = 一个章节；标题留空，imageLink 依序指向 1.jpg、2.jpg…。 */
function appendItem(book: Dict, item: OcrItem): void {
  const chapters = chapterList(book);
  const language = detectTextLanguage(item.content);
  chapters.push({
    title: { zh: '', en: '', imageLink: `${chapters.length + 1}.jpg` },
    content: [{
      filename: item.filename,
      title: { zh: '', en: '' },
      content: {
        zh: language === 'zh' ? item.content : '',
        en: language === 'en' ? item.content : '',
      },
    }],
  });
  book.chapters = chapters;
}

function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_OLLAMA_URL;
}

/** 所有已安装模型的档名；有些 OCR 专用 GGUF 不会宣告 vision capability。 */
export async function fetchInstalledModels(url: string): Promise<string[]> {
  const response = await fetch(`${baseUrl(url)}/api/tags`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = asRecord(await response.json());
  const models = Array.isArray(data.models) ? data.models : [];
  return models.flatMap((entry): string[] => {
    const name = asString(asRecord(entry).name);
    return name ? [name] : [];
  });
}

/** 只列出已安装且声明 vision 能力的模型，不内置任何机型建议。 */
export async function fetchVisionModels(url: string): Promise<VisionModel[]> {
  const response = await fetch(`${baseUrl(url)}/api/tags`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = asRecord(await response.json());
  const models = Array.isArray(data.models) ? data.models : [];
  return models.flatMap((entry): VisionModel[] => {
    const row = asRecord(entry);
    const capabilities = Array.isArray(row.capabilities) ? row.capabilities : [];
    const name = asString(row.name);
    if (!name || !capabilities.includes('vision')) return [];
    return [{ name, size: Number(row.size ?? 0) }];
  });
}

export interface VisionOption {
  tag: string;
  size: string;
  ram: string;
  label: string;
  hint: string;
  ocr: boolean;
}

/** 可选清单来自内容仓库 AI/models.json，插件不内置机型建议；只取可看图的条目。 */
export async function fetchVisionOptions(url: string | null, locale: string): Promise<VisionOption[]> {
  if (!url) return [];
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return [];
    const parsed = asRecord(await response.json());
    const rows = Array.isArray(parsed?.models) ? parsed.models : [];
    return rows.flatMap((value): VisionOption[] => {
      const row = asRecord(value);
      if (!row) return [];
      const caps = Array.isArray(row.caps) ? row.caps : [];
      if (!caps.includes('vision')) return [];
      const label = asRecord(row.label);
      const hint = asRecord(row.hint);
      const tag = asString(row.tag);
      if (!tag) return [];
      return [{
        tag,
        size: asString(row.size),
        ram: asString(row.ram),
        label: asString(label?.[locale] ?? label?.['zh-CN'] ?? label?.en),
        hint: asString(hint?.[locale] ?? hint?.['zh-CN'] ?? hint?.en),
        ocr: caps.includes('ocr'),
      }];
    });
  } catch {
    return [];
  }
}

export interface PullProgress {
  status?: string;
  total?: number;
  completed?: number;
  error?: string;
}

/** /api/pull 的 NDJSON 进度流，让用户从可选清单直接安装未拉取的模型。 */
export async function pullVisionModel(
  url: string,
  model: string,
  onProgress: (progress: PullProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(`${baseUrl(url)}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: true }),
    signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const consume = (line: string) => {
    const text = line.trim();
    if (!text) return;
    let chunk: PullProgress;
    try {
      chunk = JSON.parse(text) as PullProgress;
    } catch {
      return;
    }
    if (chunk.error) throw new Error(chunk.error);
    onProgress(chunk);
  };
  if (!response.body) {
    consume(await response.text());
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      consume(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
    }
  }
  consume(buffer);
}

interface ChatResponse {
  error?: string;
  message?: { content?: string };
}

/** 原图 base64 + temperature 0 + 严格转写提示；失败或 NO TEXT 由调用方处理，绝不伪造结果。 */
export async function transcribeImage(
  url: string,
  model: string,
  imageBase64Value: string,
  signal?: AbortSignal,
): Promise<{ text: string; empty: boolean }> {
  const response = await fetch(`${baseUrl(url)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: TRANSCRIBE_PROMPT, images: [imageBase64Value] }],
      stream: false,
      keep_alive: '5m',
      options: { temperature: 0 },
    }),
    signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as ChatResponse;
  if (data.error) throw new Error(data.error);
  const text = (data.message?.content ?? '').trim();
  if (text === 'NO TEXT') return { text: '', empty: true };
  if (!text) throw new Error('ollama.emptyResult');
  return { text, empty: false };
}

export function imageBase64(dataUrl: string): string {
  const match = /^data:[^;]+;base64,([\s\S]*)$/.exec(dataUrl.trim());
  return match ? match[1].replace(/\s/g, '') : '';
}

/** 输出课程内容 JSON：一图一章、标题留空、imageLink 指向序号 JPG、文字依语言落 zh/en。
 *  content 项保留 filename，让续跑、右栏编辑与图片改名同步继续可用。 */
export function appendBookItems(jsonText: string, newItems: OcrItem[]): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    /* 空文件或坏文件：按课程结构重建 */
  }
  const book = toBook(parsed);
  newItems.forEach((item) => appendItem(book, item));
  return JSON.stringify(book, null, 2);
}

/** 依来源图片名找到对应章节的 imageLink（1.jpg…），供手动攫取图保存时使用。 */
export function chapterImageLink(jsonText: string, filename: string): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return '';
  }
  const hit = chapterList(toBook(parsed)).find((chapter) =>
    (Array.isArray(chapter.content) ? chapter.content : []).some(
      (item) => asString(dict(item).filename) === filename,
    ),
  );
  return hit ? asString(dict(hit.title).imageLink) : '';
}

interface TextBlock {
  key: string;
  text: string;
}

/** 右栏编辑区格式：### 图片名（也接受 ### 1 或 ### 1.jpg 这类页序）后接该图文字。 */
function parseTextBlocks(edited: string, filenames: string[]): TextBlock[] {
  const parts = edited.split(/^###[ \t]+(.+?)[ \t]*$/m);
  const blocks: TextBlock[] = [];
  for (let index = 1; index < parts.length; index += 2) {
    const key = parts[index].trim();
    const text = (parts[index + 1] ?? '').replace(/^\r?\n/, '').replace(/\s+$/, '');
    if (key) blocks.push({ key, text });
  }
  if (blocks.length) return blocks;
  // 只贴一段纯文字时，必须能唯一对应到一张图，否则不猜测归属。
  const text = edited.replace(/\s+$/, '').trim();
  return text && filenames.length === 1 ? [{ key: filenames[0], text }] : [];
}

function resolveFilename(key: string, filenames: string[]): string {
  if (filenames.includes(key)) return key;
  const numeric = /^(\d+)(?:\.jpe?g)?$/i.exec(key);
  if (numeric) return filenames[Number(numeric[1]) - 1] ?? key;
  return key;
}

/** 把外部（元宝等）识别的文字贴进右栏后落成课程 JSON：
 *  已有同名章节就改文字、不丢其它章节；新图片按一图一章追加并编号 imageLink。 */
export function applyExternalText(
  jsonText: string,
  edited: string,
  filenames: string[],
): { json: string; updated: number; added: number } {
  const blocks = parseTextBlocks(edited, filenames);
  if (!blocks.length) return { json: jsonText, updated: 0, added: 0 };
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    /* 空文件或坏文件：按课程结构重建 */
  }
  const book = toBook(parsed);
  const chapters = chapterList(book);
  let updated = 0;
  let added = 0;
  blocks.forEach(({ key, text }) => {
    const filename = resolveFilename(key, filenames);
    const language = detectTextLanguage(text);
    const content = { zh: language === 'zh' ? text : '', en: language === 'en' ? text : '' };
    const hit = chapters.find((chapter) =>
      (Array.isArray(chapter.content) ? chapter.content : []).some(
        (item) => asString(dict(item).filename) === filename,
      ),
    );
    if (hit) {
      const items = Array.isArray(hit.content) ? hit.content : [];
      const first = dict(items[0]);
      const title = dict(first.title);
      hit.content = [{
        ...first,
        filename,
        title: { ...title, zh: asString(title.zh), en: asString(title.en) },
        content,
      }];
      updated += 1;
    } else {
      chapters.push({
        title: { zh: '', en: '', imageLink: `${chapters.length + 1}.jpg` },
        content: [{ filename, title: { zh: '', en: '' }, content }],
      });
      added += 1;
    }
  });
  book.chapters = chapters;
  return { json: JSON.stringify(book, null, 2), updated, added };
}

type ItemRecord = Record<string, unknown>;

interface ItemEntry {
  item: ItemRecord;
  /** 真实图片名，可用于续跑比对；可能是逗号分隔的多个名字。 */
  filename: string;
  /** 编辑区的 ### 标题，保证同章多条目也唯一。 */
  key: string;
}

/** 兼容 [{filename,content}] 新结构、顶层数组与 { chapters[].content[] } 旧课程结构。 */
function extractEntries(parsed: unknown): ItemEntry[] {
  const rows: Array<{ item: ItemRecord; filename: string }> = [];
  const add = (value: unknown, fallback: string) => {
    if (!value || typeof value !== 'object') return;
    const item = value as ItemRecord;
    const filename =
      asString(item.filename ?? asRecord(item.content).imageLink ?? item.imageLink) || fallback;
    rows.push({ item, filename });
  };
  if (Array.isArray(parsed)) {
    parsed.forEach((value) => add(value, ''));
  } else {
    const chapters = asRecord(parsed).chapters;
    if (Array.isArray(chapters)) {
      chapters.forEach((chapter) => {
        const row = asRecord(chapter);
        // 旧课程内容 JSON 把图片名放在章节 title.imageLink，条目本身没有档名。
        const fallback = asString(asRecord(row.title).imageLink ?? row.imageLink);
        if (Array.isArray(row.content)) row.content.forEach((value) => add(value, fallback));
      });
    }
  }
  const used = new Map<string, number>();
  return rows.map(({ item, filename }, index) => {
    const base = filename.split(',').map((name) => name.trim()).filter(Boolean)[0] || `item-${index + 1}`;
    const seen = (used.get(base) ?? 0) + 1;
    used.set(base, seen);
    return { item, filename, key: seen === 1 ? base : `${base}#${seen}` };
  });
}

/** 文字可能在新结构的 content 字符串，或旧结构的 content.zh / content.en。 */
function itemField(item: ItemRecord): 'content' | 'zh' | 'en' {
  if (typeof item.content === 'string') return 'content';
  const content = asRecord(item.content);
  if (asString(content.zh) || !asString(content.en)) return 'zh';
  return 'en';
}

function itemText(item: ItemRecord): string {
  const field = itemField(item);
  if (field === 'content') return asString(item.content);
  if (field === 'zh') return asString(asRecord(item.content).zh);
  if (field === 'en') return asString(asRecord(item.content).en);
  return asString(item.zh ?? item.en);
}

/** 写回原本读取的字段，避免把英文内容误写进 content.zh。 */
function setItemText(item: ItemRecord, text: string): void {
  const field = itemField(item);
  if (!item.content || typeof item.content !== 'object') {
    item.content = text;
  } else {
    asRecord(item.content)[field] = text;
  }
}

/** 从现有 content JSON 收集已写入的图片名，用于断点续跑时跳过。 */
export function collectDoneImages(jsonText: string): Set<string> {
  const done = new Set<string>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return done;
  }
  extractEntries(parsed).forEach(({ filename }) => {
    filename
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .forEach((name) => done.add(name));
  });
  return done;
}

/** 把识别结果按「### 图片名 + 文字」分块，供用户直接修改。 */
export function renderEditableText(jsonText: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return '';
  }
  return extractEntries(parsed)
    .map(({ item, key }) => `### ${key}\n${itemText(item)}`)
    .filter((block) => block !== '### \n')
    .join('\n\n');
}

/** 把用户改过的文字写回新结构的 content 或旧结构的 content.zh，其余字段保持不变。 */
export function applyEditableText(
  jsonText: string,
  edited: string,
): { json: string; updated: number; unmatched: string[] } {
  const blocks = new Map<string, string>();
  const parts = edited.split(/^###[ \t]+(.+?)[ \t]*$/m);
  for (let index = 1; index < parts.length; index += 2) {
    const name = parts[index].trim();
    if (name) blocks.set(name, (parts[index + 1] ?? '').replace(/^\r?\n/, '').replace(/\s+$/, ''));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    parsed = { chapters: [{ content: [] }] };
  }
  const entries = extractEntries(parsed);
  let updated = 0;
  entries.forEach(({ item, key }) => {
    if (!blocks.has(key)) return;
    setItemText(item, blocks.get(key) ?? '');
    updated += 1;
  });
  const known = new Set(entries.map(({ key }) => key));
  return {
    json: JSON.stringify(parsed, null, 2),
    updated,
    unmatched: [...blocks.keys()].filter((name) => !known.has(name)),
  };
}

export function readSetting(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

export function writeSetting(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 忽略隐私模式下的写入失败 */
  }
}
