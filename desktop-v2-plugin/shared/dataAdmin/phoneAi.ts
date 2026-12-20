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

interface BookChapter {
  title?: { zh?: string; en?: string };
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content?: unknown[];
}

interface BookContent {
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  imageLink?: string;
  chapters?: BookChapter[];
}

function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_OLLAMA_URL;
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

/** 新结果输出为 [{ filename, content }]；旧课程结构仍可续写，不破坏既有结果文件。 */
export function appendBookItems(jsonText: string, newItems: OcrItem[], bookTitle: string): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    /* 空文件或坏文件：按新结构重建 */
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const existing = Array.isArray(parsed) ? parsed : [];
    return JSON.stringify([...existing, ...newItems], null, 2);
  }
  const book = parsed as Partial<BookContent>;
  const chapters = Array.isArray(book.chapters) ? [...book.chapters] : [];
  if (chapters.length) {
    const last = chapters.length - 1;
    chapters[last] = {
      ...chapters[last],
      content: [
        ...(Array.isArray(chapters[last].content) ? chapters[last].content : []),
        ...newItems,
      ],
    };
    return JSON.stringify({ ...book, chapters }, null, 2);
  }
  return JSON.stringify(
    {
      ...book,
      title: book.title || bookTitle,
      chapters: [{ title: { zh: bookTitle, en: book.titleEn || '' }, content: newItems }],
    },
    null,
    2,
  );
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
