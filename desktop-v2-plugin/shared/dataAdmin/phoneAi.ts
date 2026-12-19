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

export interface BookItem {
  title: { zh: string; en: string };
  content: { zh: string; en: string; imageLink?: string };
}

interface BookChapter {
  title?: { zh?: string; en?: string };
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content?: BookItem[];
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

/** 与历史 appendBookItems 相同：新结构追加进最后一个 chapter，旧数组文件直接追加。 */
export function appendBookItems(jsonText: string, newItems: BookItem[], bookTitle: string): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    /* 空文件或坏文件：按新结构重建 */
  }
  if (Array.isArray(parsed)) {
    return JSON.stringify([...(parsed as BookItem[]), ...newItems], null, 2);
  }
  const book = (parsed && typeof parsed === 'object' ? parsed : {}) as Partial<BookContent>;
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

/** 兼容顶层数组与 { chapters[].content[] } 两种课程 JSON 结构。 */
function extractItems(parsed: unknown): ItemRecord[] {
  const valid = (entry: unknown): entry is ItemRecord => !!entry && typeof entry === 'object';
  if (Array.isArray(parsed)) return parsed.filter(valid);
  const chapters = asRecord(parsed).chapters;
  if (!Array.isArray(chapters)) return [];
  return chapters.flatMap((chapter) => {
    const content = asRecord(chapter).content;
    return Array.isArray(content) ? content.filter(valid) : [];
  });
}

function itemImageLink(item: ItemRecord): string {
  return asString(asRecord(item.content).imageLink ?? item.imageLink);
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
  extractItems(parsed).forEach((item) => {
    itemImageLink(item)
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
  return extractItems(parsed)
    .map((item) => `### ${itemImageLink(item)}\n${asString(asRecord(item.content).zh ?? item.zh)}`)
    .filter((block) => block !== '### \n')
    .join('\n\n');
}

/** 把用户改过的文字写回 content.json 的 content.zh，其余字段保持不变。 */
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
  const items = extractItems(parsed);
  let updated = 0;
  items.forEach((item) => {
    const link = itemImageLink(item);
    if (!blocks.has(link)) return;
    asRecord(item.content).zh = blocks.get(link) ?? '';
    updated += 1;
  });
  const known = new Set(items.map(itemImageLink));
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
