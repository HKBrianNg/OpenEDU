// 本机 Ollama vision 模型的批量图片文字攫取：只做数据逻辑，UI 状态留在 PhonePage。
// 每张图完成后立即按课程内容 JSON 结构写盘，因此中断后可直接跳过已完成图片续跑。

import { asRecord, asString } from './adminApi';

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
export const AI_MODEL_KEY = 'openedu-phone-ai.model.v1';
export const AI_URL_KEY = 'openedu-phone-ai.url.v1';
export const AI_TEMPLATE_KEY = 'openedu-phone-ai.template.v1';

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

/** 模板条目容器：书本目录用 chapters，章内细目（chapterDetail.json）用 sections。 */
type TemplateKey = 'chapters' | 'sections';

interface TemplateRows {
  key: TemplateKey;
  rows: Dict[];
}

/** 返回的是原数组引用，因此往 rows 里 push 就等于写回 JSON 对象。 */
function templateRows(book: Dict): TemplateRows {
  for (const key of ['chapters', 'sections'] as const) {
    if (Array.isArray(book[key])) return { key, rows: book[key] as Dict[] };
  }
  return { key: 'chapters', rows: [] };
}

/** 模板结构的特徵：正文放在 title.content 对象，旧课程格式则是 content 数组。 */
function isTemplateRows(rows: Dict[]): boolean {
  const content = dict(dict(rows[0]).title).content;
  return rows.length > 0 && Boolean(content) && typeof content === 'object' && !Array.isArray(content);
}

/** 所有条目都没写 image 时，第一条就是蓝本：每张来源图复制一份再填文字。 */
function templateBlueprint(rows: Dict[]): Dict | null {
  if (!isTemplateRows(rows) || rows.some((row) => asString(row.image).trim())) return null;
  return rows[0];
}

function cloneDict(value: Dict): Dict {
  return JSON.parse(JSON.stringify(value)) as Dict;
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

/** 中翻英：只输出译文，保留段落顺序，不加注释、标题或 Markdown。 */
export const TRANSLATE_PROMPT = [
  'Translate the Chinese text into natural, accurate English.',
  'Preserve paragraph breaks and reading order. Do not summarize, omit, add commentary, headings, quotes or Markdown.',
  'Keep [?] as [?] for unclear characters.',
  'Reply with the English translation only.',
].join(' ');

export const AI_AUTO_TRANSLATE_KEY = 'openedu-phone-ai.autoTranslate.v1';

/** 同一个本机 Ollama 服务，不带图片，用 system 提示做纯文字翻译。 */
export async function translateToEnglish(
  url: string,
  model: string,
  chinese: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(`${baseUrl(url)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: TRANSLATE_PROMPT },
        { role: 'user', content: chinese },
      ],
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
  if (!text) throw new Error('ollama.emptyResult');
  return text;
}

export interface TranslateResult {
  json: string;
  translated: number;
  skipped: number;
  failed: string[];
}

/** 逐条为「已攫取、中文非空、英文为空」的标题与正文补英文；不覆盖已有英文，不做简繁转换。 */
export async function translateBookEnglish(
  jsonText: string,
  translate: (chinese: string, signal?: AbortSignal) => Promise<string>,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<TranslateResult> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { json: jsonText, translated: 0, skipped: 0, failed: [] };
  }
  const book = dict(parsed);
  const chapters = templateRows(book).rows;
  const targets: Array<{
    key: string;
    zh: string;
    set: (english: string) => void;
    hasEn: () => boolean;
  }> = [];
  chapters.forEach((chapter, ci) => {
    const title = dict(chapter.title);
    const templateContent = title.content;
    if (templateContent && typeof templateContent === 'object' && !Array.isArray(templateContent)) {
      const content = dict(templateContent);
      const key = asString(chapter.filename) || asString(chapter.image) || `chapter-${ci + 1}`;
      // 模板细目的标题（攫取文字首行）与正文各自单独补英文，不覆盖已有英文。
      const titleZh = asString(title.zh) || asString(title['zh-TW']);
      if (titleZh && 'en' in title) {
        targets.push({
          key: `${key} (title)`,
          zh: titleZh,
          set: (english) => { title.en = english; },
          hasEn: () => Boolean(asString(title.en)),
        });
      }
      targets.push({
        key,
        zh: asString(content.zh) || asString(content['zh-TW']),
        set: (english) => { content.en = english; },
        hasEn: () => Boolean(asString(content.en)),
      });
      return;
    }
    const items = Array.isArray(chapter.content) ? (chapter.content as Dict[]) : [];
    items.forEach((item, ii) => {
      if (!asString(item.filename) || typeof item.content !== 'object' || item.content === null) return;
      const fields = dict(item.content);
      targets.push({
        key: asString(item.filename) || `item-${ci + 1}-${ii + 1}`,
        zh: asString(fields.zh),
        set: (english) => { fields.en = english; },
        hasEn: () => Boolean(asString(fields.en)),
      });
    });
  });

  const pending = targets.filter((target) => target.zh.trim() && !target.hasEn());
  const skipped = targets.length - pending.length;
  let translated = 0;
  const failed: string[] = [];
  onProgress?.(0, pending.length);
  for (let index = 0; index < pending.length; index += 1) {
    if (signal?.aborted) break;
    const target = pending[index];
    try {
      const english = await translate(target.zh, signal);
      if (!english) throw new Error('ollama.emptyResult');
      target.set(english);
      translated += 1;
    } catch (reason) {
      failed.push(`${target.key}: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
    onProgress?.(index + 1, pending.length);
  }
  return { json: JSON.stringify(book, null, 2), translated, skipped, failed };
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

export interface TemplateOption {
  /** 相对 JsonTemplate 目录的 .json 档名 */
  path: string;
  label: string;
}

/** 模板清单由内容仓库 JsonTemplate/templates.json 提供，浏览器无法列举 CDN 目录。 */
export async function fetchTemplates(url: string): Promise<TemplateOption[]> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows = dict(await response.json()).templates;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => (typeof row === 'string' ? row : asString(dict(row).path ?? dict(row).file)).trim())
    .filter((path) =>
      /\.json$/i.test(path) &&
      !path.startsWith('/') &&
      !path.includes('..') &&
      /^[\w\u4e00-\u9fa5./-]+$/.test(path),
    )
    .map((path) => ({ path, label: path }));
}

export async function fetchTemplateText(url: string): Promise<string> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export interface TemplateLayout {
  /** 模板条目容器键 */
  key: TemplateKey;
  /** 模板声明的 image 档名；蓝本模板为空 */
  images: string[];
  /** 所有条目都没写 image，第一条当蓝本逐图复制 */
  blueprint: boolean;
}

/** 模板形态：固定 chapters、固定 sections，或 chapterDetail.json 这类可复制的细目蓝本。 */
export function templateLayout(templateText: string): TemplateLayout {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(templateText);
  } catch {
    return { key: 'chapters', images: [], blueprint: false };
  }
  const { key, rows } = templateRows(dict(parsed));
  const images = rows.map((row) => asString(row.image).trim()).filter(Boolean);
  return { key, images, blueprint: Boolean(templateBlueprint(rows)) };
}

interface TemplateBook {
  book: Dict;
  key: TemplateKey;
  blueprint: Dict | null;
}

/** 现有结果已是同形态模板就续用，否则（空文件、旧课程格式、换了模板）从模板骨架重建。 */
function templateBook(jsonText: string, templateText: string): TemplateBook | null {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    /* 空文件或坏文件 */
  }
  let template: unknown = null;
  try {
    template = JSON.parse(templateText);
  } catch {
    return null;
  }
  const skeleton = dict(template);
  const { key, rows } = templateRows(skeleton);
  const blueprint = templateBlueprint(rows);
  const current = dict(parsed);
  const currentRows = templateRows(current);
  if (currentRows.key === key && isTemplateRows(currentRows.rows)) {
    return { book: current, key, blueprint };
  }
  const book = { ...skeleton };
  // 蓝本只作复制样板，不能把空白条目留在结果里。
  if (blueprint) book[key] = [];
  return { book, key, blueprint };
}

function fileStem(name: string): string {
  return name.trim().replace(/\.[^./\\]+$/, '').toLowerCase();
}

/** 图片名去扩展名后拼成 section 档名，保留原大小写（内容仓库用中文档名）。 */
function sectionFileName(filename: string): string {
  const stem = filename.trim().replace(/\.[^./\\]+$/, '');
  return stem ? `${stem}.json` : '';
}

/** 蓝本细目：攫取文字第一行是标题，其余才是正文。 */
function splitTitleText(text: string): { title: string; body: string } {
  const value = text.replace(/\r\n?/g, '\n').replace(/^\s*\n+/, '').trim();
  const index = value.indexOf('\n');
  return index < 0
    ? { title: value, body: '' }
    : { title: value.slice(0, index).trim(), body: value.slice(index + 1).replace(/^\n+/, '').trim() };
}

/** 模板落位只认条目 image：全档名或去扩展名主干相同、忽略大小写。 */
function sameTemplateImage(image: string, filename: string): boolean {
  const name = filename.trim().toLowerCase();
  const target = image.trim().toLowerCase();
  if (!name || !target) return false;
  const stem = fileStem(name);
  return target === name || (Boolean(stem) && fileStem(target) === stem);
}

/** 模板里所有条目的 image 档名，供 UI 在识别前检查图片是否对应得上。 */
export function templateImages(templateText: string): string[] {
  return templateLayout(templateText).images;
}

export function matchesTemplateImage(templateText: string, filename: string): boolean {
  const layout = templateLayout(templateText);
  // 蓝本模板没有预设 image，任何来源图都可复制出一条细目。
  if (!layout.images.length) return layout.blueprint;
  return layout.images.some((image) => sameTemplateImage(image, filename));
}

/** 把一张图的文字填进 image 对应的模板条目；中文写 zh 与 zh-TW，英文写 en，其余字段原样保留。 */
function fillTemplateEntry(spec: TemplateBook, item: OcrItem): boolean {
  const rows = templateRows(spec.book).rows;
  let hit = rows.find((row) => sameTemplateImage(asString(row.image), item.filename));
  let text = item.content;
  if (!hit) {
    if (!spec.blueprint || !item.filename.trim()) return false;
    // chapterDetail.json 只有一条空白细目：按图片档名复制并带入 image / section。
    hit = cloneDict(spec.blueprint);
    hit.image = item.filename;
    if ('section' in hit) hit.section = sectionFileName(item.filename) || asString(hit.section);
    const { title: firstLine, body } = splitTitleText(item.content);
    const blueprintTitle = dict(hit.title);
    if (firstLine) {
      if (detectTextLanguage(firstLine) === 'zh') {
        if ('zh' in blueprintTitle) blueprintTitle.zh = firstLine;
        if ('zh-TW' in blueprintTitle) blueprintTitle['zh-TW'] = firstLine;
      } else if ('en' in blueprintTitle) {
        blueprintTitle.en = firstLine;
      }
    }
    hit.title = { ...blueprintTitle, content: dict(blueprintTitle.content) };
    text = body;
    rows.push(hit);
  }
  const title = dict(hit.title);
  const content = dict(title.content);
  if (detectTextLanguage(text) === 'zh') {
    content.zh = text;
    if ('zh-TW' in content) content['zh-TW'] = text;
  } else {
    content.en = text;
  }
  hit.title = { ...title, content };
  // chapters 模板沿用 filename 记来源图；sections 细目的 image 本身就是来源图名，不多加字段。
  if (spec.key === 'chapters') hit.filename = asString(hit.filename) || item.filename;
  return true;
}

/** AI 逐图攫取：按图片档名对应模板条目，条目上记 filename 供续跑与右栏编辑。 */
export function appendTemplateItems(jsonText: string, templateText: string, newItems: OcrItem[]): string {
  const spec = templateBook(jsonText, templateText);
  if (!spec) return jsonText;
  newItems.forEach((item) => fillTemplateEntry(spec, item));
  return JSON.stringify(spec.book, null, 2);
}

export interface TemplateApplyResult {
  json: string;
  updated: number;
  added: number;
  unmatched: string[];
}

/** 右栏「### 图片名」分块文字按模板条目落位，供保存 JSON 与贴外部文字共用。 */
export function applyTemplateText(
  jsonText: string,
  templateText: string,
  edited: string,
  filenames: string[],
  clearMissing = false,
): TemplateApplyResult {
  const spec = templateBook(jsonText, templateText);
  if (!spec) return { json: jsonText, updated: 0, added: 0, unmatched: [] };
  const known = new Set(
    templateRows(spec.book).rows
      .map((row) => asString(row.filename) || asString(row.image))
      .filter(Boolean),
  );
  let updated = 0;
  let added = 0;
  const unmatched: string[] = [];
  const blocks = parseTextBlocks(edited, filenames);
  blocks.forEach(({ key, text }) => {
    const filename = resolveFilename(key, filenames);
    // 蓝本模板只接受真实来源图片名，避免 ### 打错字就凭空生出一条细目。
    if (spec.blueprint && !filenames.includes(filename)) {
      unmatched.push(key);
      return;
    }
    if (!fillTemplateEntry(spec, { filename, content: text })) {
      unmatched.push(key);
      return;
    }
    if (known.has(filename)) updated += 1;
    else added += 1;
  });
  // 右栏删掉的分块要真的从结果里清掉，否则保存会把旧文字原样写回。
  if (clearMissing) {
    const covered = new Set(blocks.map(({ key }) => resolveFilename(key, filenames)));
    templateRows(spec.book).rows.forEach((row) => {
      const name = asString(row.filename) || asString(row.image);
      if (!name || covered.has(name)) return;
      const title = dict(row.title);
      for (const field of ['zh', 'zh-TW', 'en']) {
        if (field in title) title[field] = '';
      }
      const content = dict(title.content);
      for (const field of ['zh', 'zh-TW', 'en']) {
        if (field in content) content[field] = '';
      }
      title.content = content;
      row.title = title;
    });
  }
  return { json: JSON.stringify(spec.book, null, 2), updated, added, unmatched };
}

/** 依来源图片名找到对应条目的成品档名，供手动攫取图保存时使用。 */
export function chapterImageLink(jsonText: string, filename: string): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return '';
  }
  const { key, rows } = templateRows(dict(parsed));
  if (isTemplateRows(rows)) {
    const hit = rows.find((row) =>
      asString(row.filename) === filename ||
      asString(row.image) === filename ||
      sameTemplateImage(asString(row.image), filename),
    );
    if (!hit) return '';
    // 书本目录模板沿用序号档名；章内细目（sections）直接用来源图片名。
    return key === 'sections'
      ? asString(hit.image) || asString(hit.filename) || filename
      : `${rows.indexOf(hit) + 1}.jpg`;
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

/** 兼容 [{filename,content}] 新结构、顶层数组、{ chapters[].content[] } 旧课程结构与模板结构。 */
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
    const chapters = templateRows(dict(parsed)).rows;
    if (chapters.length) {
      chapters.forEach((chapter) => {
        const row = asRecord(chapter);
        const title = asRecord(row.title);
        // 旧课程内容 JSON 把图片名放在章节 title.imageLink，条目本身没有档名。
        const fallback = asString(title.imageLink ?? row.imageLink);
        if (Array.isArray(row.content)) {
          row.content.forEach((value) => add(value, fallback));
          return;
        }
        // 模板结构：正文在 chapters[]/sections[].title.content.{zh,zh-TW,en}。
        // 来源图名优先取 filename（chapters 模板），sections 细目则直接用 image。
        // 只把已攫取过的条目放进编辑区，未使用的模板条目不产生空的 ### 区块。
        const text = dict(title.content);
        const filename = asString(row.filename) || asString(row.image);
        if (filename && Object.keys(text).length) {
          add({ content: text, filename }, filename);
        }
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
    const content = asRecord(item.content);
    content[field] = text;
    // 模板的中文攫取文字同时写 zh 与 zh-TW，右栏编辑时也保持两份一致。
    if (field === 'zh' && 'zh-TW' in content && detectTextLanguage(text) === 'zh') {
      content['zh-TW'] = text;
    }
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
  extractEntries(parsed).forEach(({ filename, item }) => {
    // 文字被清空的条目不再算「已完成」，让清空后可以重新识别。
    if (!itemText(item).trim()) return;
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
    .map(({ item, key }) => ({ key, text: itemText(item) }))
    .filter(({ text }) => text.trim() !== '')
    .map(({ key, text }) => `### ${key}\n${text}`)
    .join('\n\n');
}

/** 清空文字用：把结果 JSON 里所有已攫取文字清空，保留结构与图片对应关系。 */
export function clearEditableText(
  jsonText: string,
  templateText: string | null,
  filenames: string[],
): string {
  if (templateText) return applyTemplateText(jsonText, templateText, '', filenames, true).json;
  return applyEditableText(jsonText, '', true).json;
}

/** 把用户改过的文字写回新结构的 content 或旧结构的 content.zh，其余字段保持不变。 */
export function applyEditableText(
  jsonText: string,
  edited: string,
  clearMissing = false,
): { json: string; updated: number; cleared: number; unmatched: string[] } {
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
  let cleared = 0;
  entries.forEach(({ item, key }) => {
    if (blocks.has(key)) {
      setItemText(item, blocks.get(key) ?? '');
      updated += 1;
    } else if (clearMissing) {
      // 右栏删掉的区块＝用户要清掉的旧文字，不能保留在结果里。
      setItemText(item, '');
      cleared += 1;
    }
  });
  const known = new Set(entries.map(({ key }) => key));
  return {
    json: JSON.stringify(parsed, null, 2),
    updated,
    cleared,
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
