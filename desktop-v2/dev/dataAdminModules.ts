// Dev-only Node 实现：/data-admin/module 的数据管理命名空间分派。
// 仅在 Vite dev server 中使用；不引入新依赖，不向插件暴露 node/electron API。

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import os from 'node:os';
import type { AdminDataNamespace } from '../../desktop-v2-plugin/shared/pluginTypes';
import { getGequhaiDetail, searchGequhai } from '../electron/gequhai';

export interface ModuleRequestContext {
  contentRoot: string;
  desktopRoot: string;
  safeResolve: (rel: string) => string | null;
  decodeText: (buf: Buffer) => string;
  encodeRel: (rel: string) => string;
  fetchWithTimeout: (url: string, init: RequestInit, timeoutMs: number) => Promise<Response>;
}

type Params = Record<string, unknown>;
type Dict = Record<string, unknown>;

const MAX_TEXT = 512 * 1024;
const MAX_UPLOAD = 40 * 1024 * 1024;
const MAX_IMAGE = 10 * 1024 * 1024;
const HTTP_TIMEOUT = 15000;
const TTS_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const TTS_RATE = '-8%';
const ALLOWED_PROJECTS = ['EnglishShorts', 'BasicEnglish300', 'KnowledgeBase', 'EnglishWord', 'Books'];
const BOOKS_PREFIX = 'Books/';

export const MODULE_NAMESPACES: readonly AdminDataNamespace[] = [
  'songs',
  'videos',
  'images',
  'voice',
  'phone',
  'imageedit',
  'onedrive',
];

export function isAdminDataNamespace(value: unknown): value is AdminDataNamespace {
  return typeof value === 'string' && MODULE_NAMESPACES.includes(value as AdminDataNamespace);
}

export async function handleModuleRequest(
  namespace: AdminDataNamespace,
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  switch (namespace) {
    case 'songs':
      return handleSongs(action, params, ctx);
    case 'videos':
      return handleVideos(action, params, ctx);
    case 'images':
      return handleImages(action, params, ctx);
    case 'voice':
      return handleVoice(action, params, ctx);
    case 'phone':
      return handlePhone(action, params, ctx);
    case 'imageedit':
      return handleImageEdit(action, params, ctx);
    case 'onedrive':
      return handleOneDrive(action, params, ctx);
    default:
      throw new Error('unknownNamespace');
  }
}

/* ────────────────────────── 通用工具 ────────────────────────── */

function pick(params: Params, keys: string[]): unknown {
  for (const key of keys) {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function str(params: Params, keys: string[], fallback = ''): string {
  const value = pick(params, keys);
  return value === undefined ? fallback : String(value);
}

function num(params: Params, keys: string[], fallback = 0): number {
  const value = pick(params, keys);
  const parsed = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(params: Params, keys: string[], fallback = false): boolean {
  const value = pick(params, keys);
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1';
}

function obj(value: unknown): Dict {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function parseJsonMaybe(value: unknown, label: string): Dict {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Dict;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Dict;
    } catch {
      throw new Error(`invalid${label}`);
    }
  }
  throw new Error(`invalid${label}`);
}

function unsupported(action: string): never {
  throw new Error(`unsupportedAction: ${action}`);
}

/** 相对路径 → 指定根内的绝对路径，拒绝越界与空字节。 */
function inside(root: string, rel: string): string {
  const base = resolve(root);
  const cleaned = String(rel || '').replace(/\\/g, '/');
  if (cleaned.includes('\0')) throw new Error('invalidPath');
  const target = resolve(base, cleaned.replace(/^\/+/, ''));
  const check = relative(base, target);
  if (check.startsWith('..') || isAbsolute(check)) throw new Error('invalidPath');
  return target;
}

function relOf(root: string, file: string): string {
  return relative(resolve(root), resolve(file)).split(/[\\/]/).join('/');
}

function safeName(input: unknown, fallback: string): string {
  const raw = String(input ?? '').split(/[\\/]/).pop() ?? '';
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned.slice(0, 180) || fallback;
}

function slugify(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch (err) {
    if (fallback !== undefined) return fallback;
    throw err instanceof Error ? err : new Error('invalidJson');
  }
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function readTextCapped(file: string, ctx: ModuleRequestContext): {
  text: string;
  size: number;
  truncated: boolean;
} {
  const stat = statSync(file);
  if (!stat.isFile()) throw new Error('notAFile');
  const len = Math.min(stat.size, MAX_TEXT);
  const buf = Buffer.alloc(len);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, len, 0);
  } finally {
    closeSync(fd);
  }
  return { text: ctx.decodeText(buf), size: stat.size, truncated: stat.size > MAX_TEXT };
}

interface DecodedDataUrl {
  buffer: Buffer;
  mime: string;
}

function decodeDataUrl(value: unknown, maxBytes: number): DecodedDataUrl {
  const source = typeof value === 'string' ? value : '';
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(source);
  if (!match) throw new Error('invalidDataUrl');
  const mime = match[1] || 'application/octet-stream';
  const buffer = match[2]
    ? Buffer.from(match[3], 'base64')
    : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  if (buffer.length === 0) throw new Error('emptyFile');
  if (buffer.length > maxBytes) throw new Error('fileTooLarge');
  return { buffer, mime };
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

function dataUrlOfFile(file: string, maxBytes: number): string {
  const stat = statSync(file);
  if (!stat.isFile()) throw new Error('notAFile');
  if (stat.size > maxBytes) throw new Error('fileTooLarge');
  const buffer = readFileSync(file);
  const mime = MIME_BY_EXT[extname(file).toLowerCase()] || 'application/octet-stream';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

function allowedUrl(raw: string, hosts: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalidUrl');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('invalidUrl');
  if (!hosts.includes(url.hostname.toLowerCase())) throw new Error('invalidUrl');
  return url;
}

async function fetchJson<T>(
  url: string,
  hosts: readonly string[],
  ctx: ModuleRequestContext,
  init?: RequestInit,
  timeoutMs = HTTP_TIMEOUT,
): Promise<T> {
  allowedUrl(url, hosts);
  const response = await ctx.fetchWithTimeout(url, init ?? {}, timeoutMs);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

function missingHint(binary: string): string {
  if (binary === 'yt-dlp') return '未找到 yt-dlp，请先安装：pip install yt-dlp';
  if (binary === 'tesseract') return '未找到 tesseract，请安装 Tesseract-OCR 或设置 TESSERACT_PATH';
  return `未找到 ${binary}`;
}

function runCommand(
  binary: string,
  args: string[],
  timeoutMs: number,
  label = binary,
): Promise<CommandResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const child = spawn(binary, args, { windowsHide: true, env });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      rejectPromise(new Error(`${label} 超时（${Math.round(timeoutMs / 1000)} 秒）`));
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
    });
    child.on('error', (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const code = (err as NodeJS.ErrnoException).code ?? '';
      rejectPromise(new Error(code === 'ENOENT' ? missingHint(label) : err.message));
    });
    child.on('close', (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}

/* ────────────────────────── songs ────────────────────────── */

interface SongCourse {
  lang: 'zh' | 'en';
  dir: string;
  dataFile: string;
}

function songCourse(params: Params, ctx: ModuleRequestContext): SongCourse {
  const raw = str(params, ['lang', 'courseId', 'course'], 'zh');
  const lang: 'zh' | 'en' = raw === 'en' || /english/i.test(raw) ? 'en' : 'zh';
  const dir = ctx.safeResolve(lang === 'zh' ? 'ChineseSongs' : 'EnglishSongs');
  if (!dir) throw new Error('invalidPath');
  return { lang, dir, dataFile: join(dir, 'data.json') };
}

function songCategories(data: Dict): Dict[] {
  return arr(data.categories).filter((item) => !!item && typeof item === 'object') as Dict[];
}

function songFind(data: Dict, key: string): { category: Dict; index: number; item: Dict } | null {
  const name = String(key || '').trim();
  for (const category of songCategories(data)) {
    const items = arr(category.items);
    for (let i = 0; i < items.length; i += 1) {
      const item = obj(items[i]);
      const candidate = [item.name, item.en, item.english, item.artist]
        .map((value) => String(value ?? ''))
        .join(' ');
      if (
        String(item.name ?? '') === name ||
        String(item.en ?? '') === name ||
        candidate.includes(name)
      ) {
        return { category, index: i, item };
      }
    }
  }
  return null;
}

function songRelPath(course: SongCourse, rel: unknown): string | null {
  const value = String(rel ?? '');
  return value ? relOf(course.dir, inside(course.dir, value)) : null;
}

/** 在线导入的音频直链只接受酷我 CDN，避免把任意 URL 当成本地下载源 */
function audioDownloadUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalidAudioUrl');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('invalidAudioUrl');
  const host = url.hostname.toLowerCase();
  const privateHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (privateHost || !(host === 'kuwo.cn' || host.endsWith('.kuwo.cn'))) {
    throw new Error('invalidAudioUrl');
  }
  return url.toString();
}

function sniffAudioExt(buf: Buffer): string | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return '.mp3';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return '.mp3';
  if (buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43) return '.flac';
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return '.m4a';
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return '.ogg';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return '.wav';
  return null;
}

async function handleSongs(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  const course = songCourse(params, ctx);
  switch (action) {
    case 'load':
      return readJson<Dict>(course.dataFile, { rows: [], orphans: [], categories: [] });

    case 'save': {
      const data = parseJsonMaybe(pick(params, ['data', 'json']), 'Data');
      writeJson(course.dataFile, data);
      return data;
    }

    case 'readLyric':
    case 'saveLyric': {
      const raw = str(params, ['file', 'lyricPath', 'path']);
      if (!raw.toLowerCase().endsWith('.lrc')) throw new Error('invalidLyricPath');
      const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '');
      const rel = clean.startsWith('lyric/') ? clean.slice('lyric/'.length) : clean;
      const file = inside(join(course.dir, 'lyric'), rel);
      if (action === 'readLyric') {
        const result = readTextCapped(file, ctx);
        return { ...result, content: result.text };
      }
      const text = str(params, ['text', 'content']);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(text, 'utf8'));
      return { file: `lyric/${rel}`, size: Buffer.byteLength(text, 'utf8') };
    }

    case 'search': {
      const query = str(params, ['query', 'keyword', 'q']).trim();
      if (!query) return [];
      const source = str(params, ['source'], 'gequhai');
      if (source === 'lrclib') {
        const url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(query)}`;
        const tracks = await fetchJson<Dict[]>(url, ['lrclib.net'], ctx);
        return tracks.map((track) => ({
          id: String(track.id ?? ''),
          name: String(track.trackName ?? ''),
          title: String(track.trackName ?? ''),
          artist: String(track.artistName ?? ''),
          duration: Number(track.duration ?? 0),
          syncedLyrics: track.syncedLyrics ?? null,
        }));
      }
      if (source !== 'gequhai') throw new Error('invalidSource');
      return searchGequhai(query);
    }

    case 'detail': {
      const id = str(params, ['id', 'songId']).trim();
      if (!id) throw new Error('idRequired');
      const source = str(params, ['source'], 'gequhai');
      if (source === 'lrclib') {
        const url = `https://lrclib.net/api/get/${encodeURIComponent(id)}`;
        const track = await fetchJson<Dict>(url, ['lrclib.net'], ctx);
        return {
          id: String(track.id ?? id),
          name: String(track.trackName ?? ''),
          title: String(track.trackName ?? ''),
          artist: String(track.artistName ?? ''),
          lyrics: String(track.syncedLyrics ?? track.plainLyrics ?? ''),
          duration: Number(track.duration ?? 0),
          audioUrl: '',
          lyricsSource: 'lrclib',
        };
      }
      if (source !== 'gequhai') throw new Error('invalidSource');
      return getGequhaiDetail(id);
    }

    case 'import': {
      const item = obj(pick(params, ['item', 'song']));
      const name = str(item, ['name', 'title']);
      if (!name) throw new Error('nameRequired');
      const artist = str(item, ['artist']);
      const category = str(item, ['category'], '未分類');
      const data = readJson<Dict>(course.dataFile, { categories: [] });
      const categories = songCategories(data);
      if (
        categories.some((cat) =>
          arr(cat.items).some(
            (entry) =>
              String(obj(entry).name ?? '') === name && String(obj(entry).artist ?? '') === artist,
          ),
        )
      ) {
        return { item, audioName: '', lyricName: '', duplicate: true };
      }
      let audioName = '';
      let lyricName = '';
      const audioInput = obj(params.audio);
      const remoteAudio = typeof params.audioUrl === 'string' ? params.audioUrl.trim() : '';
      if (audioInput.dataUrl !== undefined) {
        const decoded = decodeDataUrl(audioInput.dataUrl, MAX_UPLOAD);
        audioName = safeName(audioInput.name, `${slugify(name) || 'song'}.mp3`);
        const file = inside(course.dir, `audio/${audioName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, decoded.buffer);
      } else if (remoteAudio) {
        // 在线预览拿到的酷我 CDN 直链：主进程下载后落盘，data.json 才有真实音频文件。
        // 带 gequhai 的 Referer/Origin 会被 CDN 403，裸请求即可。
        const response = await ctx.fetchWithTimeout(
          audioDownloadUrl(remoteAudio),
          { headers: { 'User-Agent': 'Mozilla/5.0' } },
          HTTP_TIMEOUT,
        );
        if (!response.ok) throw new Error(`audioDownloadFailed ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length || buffer.length > MAX_UPLOAD) throw new Error('audioTooLarge');
        const stem = safeName(name, 'song');
        const ext = sniffAudioExt(buffer) || '.mp3';
        audioName = `${stem}${ext}`;
        if (existsSync(inside(course.dir, `audio/${audioName}`))) {
          audioName = `${stem}-${safeName(str(item, ['id']), 'copy')}${ext}`;
        }
        const file = inside(course.dir, `audio/${audioName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, buffer);
      }
      const lyricInput = obj(params.lyric);
      if (lyricInput.dataUrl !== undefined) {
        const decoded = decodeDataUrl(lyricInput.dataUrl, MAX_TEXT);
        lyricName = safeName(lyricInput.name, `${slugify(name) || 'song'}.lrc`);
        if (!lyricName.toLowerCase().endsWith('.lrc')) lyricName = `${lyricName}.lrc`;
        const file = inside(course.dir, `lyric/${lyricName}`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, decoded.buffer);
      }
      let categoryEntry = categories.find(
        (cat) => String(cat.name ?? cat.en ?? '') === category,
      );
      if (!categoryEntry) {
        categoryEntry = { name: category, items: [] };
        data.categories = [...categories, categoryEntry];
      }
      categoryEntry.items = [
        ...arr(categoryEntry.items),
        {
          name,
          en: str(item, ['english', 'en']),
          artist,
          audio: audioName ? `/audio/${audioName}` : '',
          lyric: lyricName ? `/lyric/${lyricName}` : '',
        },
      ];
      writeJson(course.dataFile, data);
      return { item, audioName, lyricName };
    }

    case 'remove': {
      const key = str(params, ['id', 'name', 'songId']);
      const data = readJson<Dict>(course.dataFile, { categories: [] });
      const found = songFind(data, key);
      if (!found) throw new Error(`未找到歌曲：${key}`);
      for (const rel of [found.item.audio, found.item.lyric]) {
        const insideRel = songRelPath(course, rel);
        if (insideRel) {
          try {
            rmSync(inside(course.dir, insideRel), { force: true });
          } catch {
            /* 文件不存在时忽略 */
          }
        }
      }
      found.category.items = arr(found.category.items).filter(
        (_entry, index) => index !== found.index,
      );
      writeJson(course.dataFile, data);
      return { removed: found.item };
    }

    case 'update': {
      const key = str(params, ['id', 'name', 'songId']);
      const data = readJson<Dict>(course.dataFile, { categories: [] });
      const found = songFind(data, key);
      if (!found) throw new Error(`未找到歌曲：${key}`);
      const updates = obj(pick(params, ['data', 'updates', 'item']));
      for (const field of ['name', 'artist', 'en', 'english', 'audio', 'lyric']) {
        if (updates[field] !== undefined) {
          found.item[field === 'english' ? 'en' : field] = updates[field];
        }
      }
      const newCategory = str(updates, ['category']);
      if (newCategory && newCategory !== String(found.category.name ?? '')) {
        found.category.items = arr(found.category.items).filter(
          (_entry, index) => index !== found.index,
        );
        let target = songCategories(data).find(
          (cat) => String(cat.name ?? '') === newCategory,
        );
        if (!target) {
          target = { name: newCategory, items: [] };
          data.categories = [...songCategories(data), target];
        }
        target.items = [...arr(target.items), found.item];
      }
      writeJson(course.dataFile, data);
      return { item: found.item };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── videos ────────────────────────── */

interface VideoLocation {
  root: string;
  dataFile: string;
}

function videoLocation(ctx: ModuleRequestContext): VideoLocation {
  const root = ctx.safeResolve('EnglishVideo');
  if (!root) throw new Error('invalidPath');
  return { root, dataFile: join(root, 'data.json') };
}

function gradeNameOf(params: Params): string {
  const grade = str(params, ['grade', 'contentLink', 'link'])
    .replace(/\.json$/i, '')
    .replace(/[\\/]/g, '');
  if (!grade || !/^[\w\u4e00-\u9fa5.-]+$/.test(grade)) throw new Error('invalidGrade');
  return grade;
}

function gradeFileOf(location: VideoLocation, grade: string): string {
  return inside(location.root, `${grade}/${grade}.json`);
}

function toClock(hms: string): string {
  const match = /(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?/.exec(String(hms || ''));
  if (!match) return '00:00';
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]) + hours * 60;
  return `${String(minutes).padStart(2, '0')}:${match[3]}`;
}

function parseVtt(text: string): Dict[] {
  const raw = String(text ?? '').split(/\r?\n/);
  const cues: { start: string; text: string }[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const match = /(\d{1,2}:\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2})\s*-->\s*(\S+)/.exec(
      raw[i] ?? '',
    );
    if (!match) continue;
    const lines: string[] = [];
    let j = i + 1;
    while (j < raw.length && (raw[j] ?? '').trim() !== '') {
      lines.push(raw[j] ?? '');
      j += 1;
    }
    i = j;
    const line = lines
      .join(' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (line) cues.push({ start: match[1], text: line });
  }
  const deduped: { start: string; text: string }[] = [];
  cues.forEach((cue) => {
    const prev = deduped[deduped.length - 1];
    if (prev && (prev.text === cue.text || prev.text.endsWith(cue.text))) return;
    deduped.push(cue);
  });
  return deduped.map((cue, index) => ({
    index: index + 1,
    start: toClock(cue.start),
    en: cue.text,
    zh: '',
  }));
}

function suggestTranscriptName(titleEn: unknown, id: unknown): string {
  const words = String(titleEn ?? '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return `Item${String(id ?? 0)}.json`;
  return `${words.map((word) => word[0]?.toUpperCase() + word.slice(1)).join('')}.json`;
}

async function fetchTranscriptForItem(
  location: VideoLocation,
  grade: string,
  item: Dict,
): Promise<Dict> {
  const url = String(item.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('视频没有合法 URL');
  const tmp = join(os.tmpdir(), `openedu-yt-${Date.now()}-${randomUUID().slice(0, 8)}`);
  mkdirSync(tmp, { recursive: true });
  try {
    const base = `${grade}-${String(item.id ?? 0)}`;
    const result = await runCommand(
      'yt-dlp',
      [
        '--skip-download',
        '--write-auto-subs',
        '--write-subs',
        '--sub-langs',
        'en.*',
        '--sub-format',
        'vtt',
        '--js-runtimes',
        'node',
        '--remote-components',
        'ejs:github',
        '-o',
        join(tmp, `${base}.%(ext)s`),
        url,
      ],
      180000,
    );
    if (result.code !== 0) {
      const message = `${result.stdout}${result.stderr}`;
      if (/challenge solving failed|JS runtime/i.test(message)) {
        throw new Error('YouTube 需要 JS 挑战求解，本机取不到 solver；可尝试更新 yt-dlp');
      }
      throw new Error(`yt-dlp 抓字幕失败：${message.slice(-300)}`);
    }
    const vtt = readdirSync(tmp).find((file) => file.startsWith(base) && file.endsWith('.vtt'));
    if (!vtt) throw new Error('这个视频没有可用的英文字幕');
    const lines = parseVtt(readFileSync(join(tmp, vtt), 'utf8'));
    if (lines.length === 0) throw new Error('字幕内容是空的');
    const fileName = safeName(
      String(item.transcriptFile ?? '').trim()
        ? basename(String(item.transcriptFile))
        : suggestTranscriptName(item.englishName ?? item.titleEn, item.id),
      suggestTranscriptName(item.englishName ?? item.titleEn, item.id),
    );
    const file = inside(location.root, `${grade}/transcripts/${fileName}`);
    writeJson(file, { lines });
    const gradeFile = gradeFileOf(location, grade);
    const gradeData = readJson<Dict>(gradeFile, { items: [] });
    const items = arr(gradeData.items);
    const target = items.find((entry) => Number(obj(entry).id) === Number(item.id));
    if (target) obj(target).transcriptFile = `transcripts/${fileName}`;
    gradeData.items = items;
    writeJson(gradeFile, gradeData);
    return { ok: true, file: `transcripts/${fileName}`, lines: lines.length, id: item.id };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function handleVideos(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  const location = videoLocation(ctx);
  switch (action) {
    case 'load': {
      const data = readJson<Dict>(location.dataFile, { chapters: [] });
      const grades: Dict = {};
      const rows: Dict[] = [];
      const problems: string[] = [];
      for (const chapter of arr(data.chapters)) {
        const chapterData = obj(chapter);
        const link = String(chapterData.contentLink ?? '');
        const grade = link.replace(/\.json$/i, '');
        if (!grade) continue;
        let items: unknown[] = [];
        try {
          const gradeData = readJson<Dict>(gradeFileOf(location, grade), { items: [] });
          items = arr(gradeData.items);
          grades[grade] = gradeData;
        } catch (err) {
          problems.push(`${chapterData.name ?? grade}：${(err as Error).message}`);
          continue;
        }
        items.forEach((entry) => {
          const item = obj(entry);
          rows.push({
            key: `${grade}#${String(item.id ?? 0)}`,
            grade,
            gradeName: chapterData.name ?? grade,
            id: item.id ?? 0,
            series: item.series ?? '',
            episode: item.episode ?? '',
            titleEn: item.englishName ?? '',
            titleZh: item.chineseName ?? '',
            url: item.url ?? '',
            transcriptFile: item.transcriptFile ?? '',
          });
        });
      }
      return { data, grades, rows, problems };
    }

    case 'save': {
      const grade = gradeNameOf(params);
      const data = parseJsonMaybe(pick(params, ['data', 'json']), 'Data');
      writeJson(gradeFileOf(location, grade), data);
      return { grade, items: arr(data.items).length };
    }

    case 'remove': {
      const grade = gradeNameOf(params);
      const id = num(params, ['id'], 0);
      const file = gradeFileOf(location, grade);
      const data = readJson<Dict>(file, { items: [] });
      const items = arr(data.items);
      const target = items.find((entry) => Number(obj(entry).id) === id);
      if (!target) throw new Error(`未找到视频：#${id}`);
      const transcript = String(obj(target).transcriptFile ?? '');
      if (transcript) {
        try {
          rmSync(inside(location.root, `${grade}/${transcript}`), { force: true });
        } catch {
          /* 忽略 */
        }
      }
      data.items = items.filter((entry) => Number(obj(entry).id) !== id);
      writeJson(file, data);
      return { grade, id, removed: target };
    }

    case 'update': {
      const grade = gradeNameOf(params);
      const id = num(params, ['id'], 0);
      const file = gradeFileOf(location, grade);
      const data = readJson<Dict>(file, { items: [] });
      const items = arr(data.items);
      const target = items.find((entry) => Number(obj(entry).id) === id);
      if (!target) throw new Error(`未找到视频：#${id}`);
      const updates = obj(pick(params, ['data', 'item', 'updates']));
      const mapping: Array<[string, string]> = [
        ['series', 'series'],
        ['episode', 'episode'],
        ['titleEn', 'englishName'],
        ['titleZh', 'chineseName'],
        ['duration', 'durationPerEpisode'],
        ['url', 'url'],
      ];
      const targetObj = obj(target);
      mapping.forEach(([from, to]) => {
        if (updates[from] !== undefined) targetObj[to] = updates[from];
      });
      if (updates.contentLink !== undefined) targetObj.contentLink = updates.contentLink;
      data.items = items;
      writeJson(file, data);
      return { grade, id, item: target };
    }

    case 'search': {
      const query = str(params, ['query', 'keyword', 'q']).trim();
      if (!query) return [];
      const limit = Math.min(Math.max(num(params, ['limit'], 12), 1), 30);
      const result = await runCommand(
        'yt-dlp',
        ['--flat-playlist', '--no-warnings', '--dump-json', `ytsearch${limit}:${query}`],
        90000,
      );
      if (result.code !== 0) {
        const message = `${result.stdout}${result.stderr}`;
        throw new Error(
          /Too Many Requests|429/i.test(message)
            ? 'YouTube 限流，请稍后再试'
            : `yt-dlp 搜索失败：${message.slice(-300)}`,
        );
      }
      const rows: Dict[] = [];
      const seen = new Set<string>();
      for (const line of result.stdout.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let parsed: Dict;
        try {
          parsed = JSON.parse(line) as Dict;
        } catch {
          continue;
        }
        const id = String(parsed.id ?? '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push({
          videoId: id,
          id,
          title: String(parsed.title ?? '(无标题)'),
          channel: String(parsed.channel ?? parsed.uploader ?? ''),
          duration: String(parsed.duration_string ?? parsed.duration ?? ''),
          url: `https://www.youtube.com/watch?v=${id}`,
        });
      }
      return rows;
    }

    case 'import': {
      const grade = gradeNameOf(params);
      const url = str(params, ['url']).trim();
      if (!/^https?:\/\//i.test(url)) throw new Error('视频 URL 不合法');
      const file = gradeFileOf(location, grade);
      const data = readJson<Dict>(file, { items: [] });
      const items = arr(data.items);
      if (items.some((entry) => String(obj(entry).url ?? '') === url)) {
        throw new Error('这条视频已经在目录里了');
      }
      const nextId =
        items.reduce<number>(
          (max, entry) => Math.max(max, Number(obj(entry).id) || 0),
          0,
        ) + 1;
      const item: Dict = {
        id: nextId,
        series: str(params, ['series', 'title']),
        episode: str(params, ['episode']),
        englishName: str(params, ['titleEn', 'title']),
        chineseName: str(params, ['titleZh', 'title', 'chineseName']),
        durationPerEpisode: str(params, ['duration']),
        contentLink: str(params, ['contentLink'], `${grade}.json`),
        url,
      };
      const probe = await runCommand('yt-dlp', ['--version'], 15000);
      if (probe.code !== 0) throw new Error('yt-dlp 不可用，请先安装：pip install yt-dlp');
      items.push(item);
      data.items = items;
      writeJson(file, data);
      const download = await runCommand(
        'yt-dlp',
        [
          '--no-playlist',
          '-f',
          'best[height<=720]/best',
          '-o',
          inside(location.root, `${grade}/%(id)s.%(ext)s`),
          url,
        ],
        300000,
      );
      if (download.code !== 0) {
        throw new Error(`yt-dlp 下载失败：${`${download.stdout}${download.stderr}`.slice(-300)}`);
      }
      let transcript: Dict | null = null;
      if (bool(params, ['withTranscript', 'fetchSubs', 'fetchTranscript'])) {
        try {
          transcript = await fetchTranscriptForItem(location, grade, item);
        } catch (err) {
          transcript = { ok: false, error: (err as Error).message };
        }
      }
      return { grade, id: nextId, item, downloaded: true, transcript };
    }

    case 'fetchTranscript': {
      const grade = gradeNameOf(params);
      const id = num(params, ['id'], 0);
      const data = readJson<Dict>(gradeFileOf(location, grade), { items: [] });
      const item = arr(data.items).find((entry) => Number(obj(entry).id) === id);
      if (!item) throw new Error(`未找到视频：#${id}`);
      return fetchTranscriptForItem(location, grade, obj(item));
    }

    case 'fetchTranscriptsBatch': {
      const grade = gradeNameOf(params);
      const ids = arr(pick(params, ['ids', 'items']))
        .map((value) =>
          typeof value === 'object' && value !== null
            ? num(obj(value), ['id'], 0)
            : Number(value),
        )
        .filter((value) => Number.isFinite(value) && value > 0);
      if (ids.length === 0) throw new Error('没有勾选任何视频');
      const data = readJson<Dict>(gradeFileOf(location, grade), { items: [] });
      const results = [] as Dict[];
      for (const id of ids) {
        const item = arr(data.items).find((entry) => Number(obj(entry).id) === id);
        if (!item) {
          results.push({ grade, id, ok: false, error: `未找到视频：#${id}` });
          continue;
        }
        try {
          const result = await fetchTranscriptForItem(location, grade, obj(item));
          results.push({ grade, id, ok: true, file: result.file, lines: result.lines });
        } catch (err) {
          results.push({ grade, id, ok: false, error: (err as Error).message });
        }
      }
      return { results, ok: results.every((result) => result.ok === true) };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── images ────────────────────────── */

interface ImageLocation {
  root: string;
  dataFile: string;
}

function imageLocation(ctx: ModuleRequestContext): ImageLocation {
  const root = ctx.safeResolve('EnglishWord');
  if (!root) throw new Error('invalidPath');
  return { root, dataFile: join(root, 'data.json') };
}

function imageSlug(word: unknown): string {
  return String(word ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function imageFileOf(item: Dict): string {
  const url = String(item.url ?? '').trim();
  return url ? url.replace(/^\/+/, '') : `${imageSlug(item.en ?? item.name)}.jpg`;
}

interface WordLocation {
  file: string;
  link: string;
}

function wordFileOf(location: ImageLocation, params: Params): WordLocation {
  const raw = str(params, ['grade', 'contentLink', 'link', 'file']);
  if (!raw) throw new Error('invalidGrade');
  const link = raw.endsWith('.json') ? raw : `${raw}.json`;
  if (!/^[\w\u4e00-\u9fa5.-]+$/.test(link.replace(/\.json$/i, ''))) {
    throw new Error('invalidGrade');
  }
  return { file: inside(location.root, link), link };
}

interface WordHit {
  location: WordLocation;
  items: unknown[];
  index: number;
  item: Dict;
}

function findWord(location: ImageLocation, params: Params): WordHit {
  const wordLocation = wordFileOf(location, params);
  const items = readJson<unknown[]>(wordLocation.file, []);
  if (!Array.isArray(items)) throw new Error('wordFileNotArray');
  const word = str(params, ['word', 'en', 'name']).trim();
  const explicitIndex = pick(params, ['index']);
  const index =
    explicitIndex !== undefined && Number.isFinite(Number(explicitIndex))
      ? Number(explicitIndex)
      : word
        ? items.findIndex((entry) => {
            const item = obj(entry);
            return (
              String(item.en ?? '') === word ||
              String(item.name ?? '') === word ||
              String(item.word ?? '') === word
            );
          })
        : -1;
  if (!(index >= 0 && index < items.length)) throw new Error('wordNotFound');
  return { location: wordLocation, items, index, item: obj(items[index]) };
}

async function handleImages(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  const location = imageLocation(ctx);
  switch (action) {
    case 'load': {
      const data = readJson<Dict>(location.dataFile, { chapters: [] });
      const grades: Dict = {};
      const rows: Dict[] = [];
      const problems: string[] = [];
      for (const chapter of arr(data.chapters)) {
        const chapterData = obj(chapter);
        const link = String(chapterData.contentLink ?? '');
        if (!link) continue;
        let items: unknown[];
        try {
          items = readJson<unknown[]>(inside(location.root, link), []);
        } catch (err) {
          problems.push(`${chapterData.name ?? link}：${(err as Error).message}`);
          continue;
        }
        if (!Array.isArray(items)) {
          problems.push(`${link} 不是数组`);
          continue;
        }
        grades[link] = items;
        items.forEach((entry, index) => {
          const item = obj(entry);
          const file = imageFileOf(item);
          const original = inside(location.root, `content/${file}`);
          const thumb = inside(location.root, `content/thumb/${file}`);
          const bytesOf = (target: string): number => {
            try {
              return statSync(target).isFile() ? statSync(target).size : 0;
            } catch {
              return 0;
            }
          };
          const imageBytes = bytesOf(original);
          const thumbBytes = bytesOf(thumb);
          rows.push({
            key: `${link}#${index}`,
            contentLink: link,
            chapter: chapterData.name ?? link.replace(/\.json$/i, ''),
            index,
            name: item.name ?? '',
            en: item.en ?? '',
            file,
            hasImage: imageBytes > 0,
            imageBytes,
            hasThumb: thumbBytes > 0,
            thumbBytes,
          });
        });
      }
      const counts = {
        total: rows.length,
        withImage: rows.filter((row) => row.hasImage).length,
        withThumb: rows.filter((row) => row.hasThumb).length,
        missingThumb: rows.filter((row) => row.hasImage && !row.hasThumb).length,
      };
      return { data, grades, rows, problems, counts };
    }

    case 'import': {
      const hit = findWord(location, params);
      const imageInput = obj(pick(params, ['image', 'file']));
      const dataUrl = pick(params, ['dataUrl']) ?? imageInput.dataUrl;
      const decoded = decodeDataUrl(dataUrl, MAX_UPLOAD);
      const fallback = `${imageSlug(hit.item.en ?? hit.item.name) || 'image'}.jpg`;
      const fileName = safeName(
        pick(params, ['fileName']) ?? imageInput.name ?? hit.item.url ?? fallback,
        fallback,
      );
      const target = inside(location.root, `content/${fileName}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      hit.item.url = fileName;
      hit.items[hit.index] = hit.item;
      writeJson(hit.location.file, hit.items);
      return { file: fileName, bytes: decoded.buffer.length, item: hit.item };
    }

    case 'saveThumb': {
      const hit = findWord(location, params);
      const thumbInput = obj(pick(params, ['thumb', 'image']));
      const dataUrl =
        pick(params, ['dataUrl', 'thumbDataUrl']) ?? thumbInput.dataUrl ?? params.thumbDataUrl;
      const decoded = decodeDataUrl(dataUrl, MAX_UPLOAD);
      const base = safeName(
        pick(params, ['file']) ?? hit.item.url ?? `${imageSlug(hit.item.en ?? hit.item.name)}.webp`,
        'thumb.webp',
      ).replace(/\.[^.]+$/, '');
      const fileName = `${base}.webp`;
      const target = inside(location.root, `content/thumb/${fileName}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      return { file: `thumb/${fileName}`, bytes: decoded.buffer.length };
    }

    case 'read': {
      const file = str(params, ['file', 'rel']);
      if (!file) throw new Error('fileRequired');
      return dataUrlOfFile(inside(location.root, `content/${file}`), MAX_IMAGE);
    }

    case 'delete': {
      const requests = arr(pick(params, ['items']));
      const targets = requests.length
        ? requests.map((entry) => obj(entry))
        : [obj(params)];
      const results: Dict[] = [];
      for (const target of targets) {
        try {
          const hit = findWord(location, target);
          const file = imageFileOf(hit.item);
          hit.items.splice(hit.index, 1);
          writeJson(hit.location.file, hit.items);
          const removed: string[] = [];
          for (const rel of [file, `thumb/${file}`]) {
            try {
              rmSync(inside(location.root, `content/${rel}`), { force: true });
              removed.push(rel);
            } catch {
              /* 忽略 */
            }
          }
          results.push({ ok: true, file, removed, name: hit.item.name ?? '' });
        } catch (err) {
          results.push({ ok: false, error: (err as Error).message });
        }
      }
      return { results, ok: results.every((result) => result.ok === true) };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── voice ────────────────────────── */

interface VoiceJob {
  cancelled: boolean;
}

const voiceJobs = new Map<string, VoiceJob>();

interface EdgeTtsInstance {
  setMetadata(voice: string, format: string): Promise<void>;
  toStream(text: string, options?: { rate?: string }): { audioStream: AsyncIterable<Buffer> };
  close(): void;
}

interface EdgeTtsModule {
  MsEdgeTTS: new (options?: { enableLogger?: boolean }) => EdgeTtsInstance;
}

interface OpenCcModule {
  Converter(options: { from: string; to: string }): (text: string) => string;
}

function loadVoiceDeps(ctx: ModuleRequestContext, needOpenCc: boolean): {
  tts: EdgeTtsModule;
  opencc: OpenCcModule | null;
} {
  let nativeRequire: NodeRequire;
  try {
    nativeRequire = createRequire(join(ctx.desktopRoot, 'package.json'));
  } catch {
    throw new Error('无法定位 desktop 依赖目录，语音生成不可用');
  }
  let tts: EdgeTtsModule;
  try {
    tts = nativeRequire('msedge-tts') as EdgeTtsModule;
  } catch {
    throw new Error('未找到 msedge-tts（需要 desktop/node_modules/msedge-tts），语音生成不可用');
  }
  let opencc: OpenCcModule | null = null;
  if (needOpenCc) {
    try {
      opencc = nativeRequire('opencc-js') as OpenCcModule;
    } catch {
      throw new Error('未找到 opencc-js（需要 desktop/node_modules/opencc-js），粤语生成不可用');
    }
  }
  return { tts, opencc };
}

interface BookContentLocation {
  file: string;
  dir: string;
}

function findBookContent(booksRoot: string, link: string): BookContentLocation {
  const contentRoot = join(booksRoot, 'content');
  const target = basename(String(link || '')).replace(/\.json$/i, '').toLowerCase();
  const fallback = join(contentRoot, `${basename(String(link || '')).replace(/\.json$/i, '')}.json`);
  const walk = (dir: string): string | null => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (
        entry.isFile() &&
        basename(entry.name).replace(/\.json$/i, '').toLowerCase() === target
      ) {
        return join(dir, entry.name);
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const hit = walk(join(dir, entry.name));
      if (hit) return hit;
    }
    return null;
  };
  const file = walk(contentRoot) || fallback;
  return { file, dir: dirname(file) };
}

function voiceIsBooksProject(project: string): boolean {
  return project === 'Books' || project.startsWith(BOOKS_PREFIX);
}

function voiceProjectDir(project: string, ctx: ModuleRequestContext): string {
  if (!ALLOWED_PROJECTS.includes(project) && !project.startsWith(BOOKS_PREFIX)) {
    throw new Error('invalidProject');
  }
  if (project.startsWith(BOOKS_PREFIX)) {
    const link = project.slice(BOOKS_PREFIX.length);
    if (!/^[^/\\]+\.json$/i.test(link)) throw new Error('invalidProject');
  }
  const folder = voiceIsBooksProject(project) ? 'Books' : project;
  const dir = ctx.safeResolve(folder);
  if (!dir) throw new Error('invalidPath');
  return dir;
}

function voiceAudioRoot(project: string, projectDir: string): { root: string; flat: boolean } {
  if (project === 'EnglishWord') return { root: join(projectDir, '.audio'), flat: false };
  if (voiceIsBooksProject(project)) {
    const link = project.startsWith(BOOKS_PREFIX)
      ? project.slice(BOOKS_PREFIX.length)
      : '';
    const location = link
      ? findBookContent(projectDir, link)
      : { file: '', dir: projectDir };
    return { root: join(location.dir, 'audio'), flat: true };
  }
  return { root: join(projectDir, 'audio'), flat: false };
}

function voiceMetaFile(audioRoot: string, stem: string, flat: boolean): string {
  return flat
    ? join(audioRoot, `${stem}.audio.json`)
    : join(audioRoot, stem, `${stem}.audio.json`);
}

function voiceFileReady(file: string): boolean {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/** 真实存在的非空 mp3 文件名；深层条目的状态必须按文件判断，不能依赖旧 audio.json 的 index 行序。 */
function voiceAudioFiles(root: string, stem: string, flat: boolean): string[] {
  const dir = flat ? root : join(root, stem);
  try {
    return readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.mp3') && voiceFileReady(join(dir, name)))
      .sort();
  } catch {
    return [];
  }
}

/** 深层条目按 mp3 文件名记录元数据，避免与旧 entries[index] 行序冲突。 */
function voiceSetMeta(meta: Dict, deep: boolean, index: number, key: string, fileName: string, value: Dict): void {
  if (deep) {
    const slugs = obj(meta.slugs);
    slugs[fileName] = value;
    meta.slugs = slugs;
    return;
  }
  const entries = obj(meta.entries);
  const byIndex = obj(entries[String(index)]);
  byIndex[key] = value;
  entries[String(index)] = byIndex;
  meta.entries = entries;
}

function voiceContentFile(project: string, projectDir: string, link: string): string {
  if (voiceIsBooksProject(project)) return findBookContent(projectDir, link).file;
  const candidates = [join(projectDir, 'content', link), join(projectDir, link)];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('contentNotFound');
  return found;
}

/** Books 新结构：chapters/sections/items 的 section 指向同目录 .json，逐层读出供语音管理列条目。 */
function voiceBookSections(contentFile: string): Array<{ path: string; chapter: string; content: unknown }> {
  const dir = dirname(contentFile);
  const seen = new Set<string>();
  const result: Array<{ path: string; chapter: string; content: unknown }> = [];
  const visit = (link: string, depth: number, chapter: string, root: boolean) => {
    if (depth > 4 || result.length >= 200) return;
    const name = link.trim();
    // 只允许同目录的 .json；空档（0 字节）与坏档跳过，不阻塞整个项目。
    if (!name || name !== basename(name) || !/\.json$/i.test(name) || seen.has(name.toLowerCase())) return;
    const file = join(dir, name);
    if (!existsSync(file)) return;
    seen.add(name.toLowerCase());
    const content = readJson<unknown>(file, null);
    if (content === null || content === undefined) return;
    if (!root) result.push({ path: name, chapter, content });
    const page = obj(content);
    for (const key of ['chapters', 'sections', 'items']) {
      for (const value of arr(page[key])) {
        const row = obj(value);
        const child = String(pick(row, ['section']) ?? '');
        const titleZh = String(pick(obj(row.title), ['zh']) ?? pick(row, ['name']) ?? '');
        // 逐层累加标题，让章节筛选能见到「第一章 / 你的外表」这一中间层。
        const nextChapter = titleZh ? (chapter ? `${chapter} / ${titleZh}` : titleZh) : chapter;
        if (child) visit(child, depth + 1, nextChapter, false);
      }
    }
  };
  visit(basename(contentFile), 0, '', true);
  return result;
}

function voiceStemOf(params: Params, project: string, projectDir: string): { stem: string; link: string } {
  const raw = str(params, ['chapter', 'contentLink', 'link']);
  const data = readJson<Dict>(join(projectDir, 'data.json'), {});
  const chapters = arr(pick(data, ['chapters', 'books'])).map(obj);
  // Books/<contentLink> 是「一本书 = 一个项目」：项目名本身就是 contentLink。
  // 章节筛选由前端本地完成，不能把章节名当 contentLink，也不能回退到 data.json 的第一本书。
  const isBook = project.startsWith(BOOKS_PREFIX);
  let link = isBook ? project.slice(BOOKS_PREFIX.length) : raw;
  if (!link && chapters.length > 0) {
    link = String(chapters[0].contentLink ?? '');
  }
  if (!isBook && raw && !raw.endsWith('.json')) {
    const matched = chapters.find((chapter) =>
      [chapter.name, chapter.en, chapter.contentLink]
        .map((value) => String(value ?? ''))
        .includes(raw),
    );
    if (matched) link = String(matched.contentLink ?? raw);
  }
  if (!link) throw new Error('chapterRequired');
  if (project.startsWith(BOOKS_PREFIX) && !link.endsWith('.json')) link = `${link}.json`;
  return { stem: basename(link).replace(/\.json$/i, ''), link };
}

function defaultVoice(lang: string): string {
  if (lang === 'en') return 'en-US-JennyNeural';
  if (lang === 'yue') return 'zh-HK-HiuMaanNeural';
  return 'zh-CN-XiaoxiaoNeural';
}

/** Edge TTS 偶尔会在 turn.end 之前关掉 WebSocket；这类断流可以换新连接重试。 */
function isTransientTtsError(err: unknown): boolean {
  const message = String((err as Error)?.message ?? '');
  return /Stream closed before the synthesis completed|Edge TTS WebSocket error|Unexpected server response: (?:429|5\d{2})|synthesis timed out|connection timed out|closed before initialization|ECONNRESET|ECONNABORTED|ETIMEDOUT|socket hang up/i.test(message);
}

const PREVIEW_MAX_ATTEMPTS = 3;
/** 批量生成同样会碰到 503 / 断流；逐条换新连接重试，失败也不阻断后面的条目。 */
const GENERATE_MAX_ATTEMPTS = 3;
/** 连续开太多 WebSocket 容易被 503 限流，逐条之间留一点间隔。 */
const GENERATE_GAP_MS = 200;
/** mp3 文件名上限：超长 slug 会在 Windows 上写档失败，直接给出明确错误。 */
const MAX_VOICE_SLUG = 160;

async function handleVoice(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  switch (action) {
    case 'projects': {
      const projects: Dict[] = [];
      for (const name of ALLOWED_PROJECTS) {
        const dir = ctx.safeResolve(name);
        if (!dir || !existsSync(join(dir, 'data.json'))) continue;
        if (name !== 'Books') {
          projects.push({ name, label: name });
          continue;
        }
        const data = readJson<Dict>(join(dir, 'data.json'), {});
        for (const entry of arr(pick(data, ['books', 'chapters'])).map(obj)) {
          const link = String(entry.contentLink ?? '');
          if (!link) continue;
          projects.push({
            name: `${BOOKS_PREFIX}${link}`,
            label: `${entry.name ?? basename(link, extname(link))}${entry.en ? ` / ${String(entry.en)}` : ''}`,
          });
        }
      }
      return projects;
    }

    case 'voices': {
      const lang = str(params, ['lang'], 'zh');
      if (lang === 'en') {
        return ['en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-GuyNeural'];
      }
      if (lang === 'yue') {
        return ['zh-HK-HiuMaanNeural', 'zh-HK-HiuGaaiNeural', 'zh-HK-WanLungNeural'];
      }
      return ['zh-CN-XiaoxiaoNeural', 'zh-CN-YunyangNeural', 'zh-CN-XiaoyiNeural'];
    }

    case 'preview': {
      const lang = str(params, ['lang'], 'zh');
      if (!['zh', 'en', 'yue'].includes(lang)) throw new Error('invalidLang');
      const text = str(params, ['text']).trim();
      if (!text) throw new Error('emptyText');
      const voice = str(params, ['voice'], defaultVoice(lang));
      const { tts, opencc } = loadVoiceDeps(ctx, lang === 'yue');
      // 粤语音色按香港繁体词典读音，先简转繁再送 TTS（与批量生成一致）。
      const spoken = lang === 'yue' && opencc ? opencc.Converter({ from: 'cn', to: 'hk' })(text) : text;
      let lastError: unknown;
      for (let attempt = 1; attempt <= PREVIEW_MAX_ATTEMPTS; attempt += 1) {
        const engine: EdgeTtsInstance = new tts.MsEdgeTTS({ enableLogger: false });
        try {
          await engine.setMetadata(voice, TTS_FORMAT);
          const { audioStream } = engine.toStream(spoken, { rate: TTS_RATE });
          const chunks: Buffer[] = [];
          for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
          const buffer = Buffer.concat(chunks);
          if (buffer.length === 0) throw new Error('tts 返回空音频');
          return { audio: buffer.toString('base64'), format: 'audio/mpeg', bytes: buffer.length, attempts: attempt };
        } catch (err) {
          lastError = err;
          if (!isTransientTtsError(err) || attempt === PREVIEW_MAX_ATTEMPTS) throw err;
        } finally {
          engine.close();
        }
      }
      throw lastError;
    }

    case 'load': {
      const project = str(params, ['project']);
      const projectDir = voiceProjectDir(project, ctx);
      const { stem, link } = voiceStemOf(params, project, projectDir);
      const { root, flat } = voiceAudioRoot(project, projectDir);
      const contentFile = voiceContentFile(project, projectDir, link);
      const metaFile = voiceMetaFile(root, stem, flat);
      const data = readJson<Dict>(join(projectDir, 'data.json'), {});
      return {
        data,
        content: readJson<unknown>(contentFile, []),
        audio: readJson<Dict>(metaFile, {}),
        audioFiles: voiceAudioFiles(root, stem, flat),
        chapters: arr(data.chapters),
        stem,
        chapter: link,
        audioFile: relOf(ctx.contentRoot, metaFile),
        sections: voiceIsBooksProject(project) ? voiceBookSections(contentFile) : [],
      };
    }

    case 'generate': {
      const project = str(params, ['project']);
      const projectDir = voiceProjectDir(project, ctx);
      const entries = arr(pick(params, ['entries', 'tasks']));
      if (entries.length === 0) throw new Error('noEntries');
      const lang = str(params, ['lang'], 'zh');
      if (!['zh', 'en', 'yue'].includes(lang)) throw new Error('invalidLang');
      const voice = str(params, ['voice'], defaultVoice(lang));
      const force = bool(params, ['force']);
      const { root, flat } = voiceAudioRoot(project, projectDir);
      const { stem } = voiceStemOf(params, project, projectDir);
      const { tts, opencc } = loadVoiceDeps(ctx, lang === 'yue');
      const jobId = `voice-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const job: VoiceJob = { cancelled: false };
      voiceJobs.set(jobId, job);
      const metaFile = voiceMetaFile(root, stem, flat);
      const meta = readJson<Dict>(metaFile, { chapter: stem, entries: {} });
      meta.entries = obj(meta.entries);
      let generated = 0;
      let skipped = 0;
      const failures: string[] = [];
      try {
        for (const entry of entries) {
          if (job.cancelled) break;
          const item = obj(entry);
          const source =
            lang === 'en'
              ? pick(item, ['en', 'text', 'zh']) ?? ''
              : pick(item, ['zh', 'text', 'en']) ?? '';
          let text = String(source).trim();
          if (!text) {
            skipped += 1;
            continue;
          }
          if (lang === 'yue' && opencc) {
            text = opencc.Converter({ from: 'cn', to: 'hk' })(text);
          }
          const index = num(item, ['index'], 0);
          const slug =
            str(item, ['slug']) ||
            slugify(lang === 'en' ? text : pick(item, ['en'])) ||
            slugify(text) ||
            `${stem}_${String(index + 1).padStart(3, '0')}`;
          const part = str(item, ['part'], 'title') === 'content' ? 'content' : 'title';
          const partSuffix = part === 'content' ? '_content' : '';
          // 表格里正文条目的 slug 已经带 _content；只有没带时才补，避免重复后缀。
          const finalSlug = slug.endsWith(partSuffix) ? slug : `${slug}${partSuffix}`;
          if (finalSlug.length > MAX_VOICE_SLUG) throw new Error('slugTooLong');
          const fileName = `${finalSlug}_${lang}.mp3`;
          const target = flat ? join(root, fileName) : join(root, stem, fileName);
          const key = `${lang}${partSuffix}_normal`;
          const deep = bool(item, ['deep']);
          if (!force && voiceFileReady(target)) {
            skipped += 1;
            continue;
          }
          // 每次尝试都新建连接；503 / turn.end 缺失等瞬时错误退避后重试。
          let buffer: Buffer | null = null;
          let lastError: unknown;
          for (let attempt = 1; attempt <= GENERATE_MAX_ATTEMPTS; attempt += 1) {
            const engine: EdgeTtsInstance = new tts.MsEdgeTTS({ enableLogger: false });
            try {
              await engine.setMetadata(voice, TTS_FORMAT);
              const { audioStream } = engine.toStream(text, { rate: TTS_RATE });
              const chunks: Buffer[] = [];
              for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
              const data = Buffer.concat(chunks);
              if (data.length === 0) throw new Error('tts 返回空音频');
              buffer = data;
              break;
            } catch (err) {
              lastError = err;
              if (!isTransientTtsError(err) || attempt === GENERATE_MAX_ATTEMPTS) break;
              await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
            } finally {
              engine.close();
            }
          }
          if (buffer !== null) {
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, buffer);
            voiceSetMeta(meta, deep, index, key, fileName, {
              ok: true,
              voice,
              rate: TTS_RATE,
              generated_at: new Date().toISOString(),
            });
            generated += 1;
          } else {
            const message = String((lastError as Error)?.message ?? lastError ?? 'unknown');
            voiceSetMeta(meta, deep, index, key, fileName, { ok: false, error: message.slice(0, 200) });
            failures.push(`${fileName}: ${message.slice(0, 120)}`);
          }
          // 逐条落盘元数据：即使后面某条失败或用户中断，已完成条目的状态也不丢。
          writeJson(metaFile, meta);
          if (!job.cancelled) await new Promise((resolve) => setTimeout(resolve, GENERATE_GAP_MS));
        }
        writeJson(metaFile, meta);
        return { jobId, generated, skipped, cancelled: job.cancelled, total: entries.length, failed: failures.length, failures };
      } finally {
        voiceJobs.delete(jobId);
      }
    }

    case 'cancel': {
      const jobId = str(params, ['jobId']);
      if (jobId) {
        const job = voiceJobs.get(jobId);
        if (!job) return { jobId, found: false, cancelled: false };
        job.cancelled = true;
        return { jobId, found: true, cancelled: true };
      }
      let count = 0;
      voiceJobs.forEach((job) => {
        job.cancelled = true;
        count += 1;
      });
      return { jobId: '', found: count > 0, cancelled: count };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── phone ────────────────────────── */

function userDataDir(): string {
  const override = String(process.env.OPENEDU_USER_DATA ?? '').trim();
  if (override) return resolve(override);
  if (process.platform === 'win32') {
    return resolve(process.env.APPDATA || join(os.homedir(), 'AppData', 'Roaming'), 'openedu');
  }
  return resolve(process.env.XDG_CONFIG_HOME || join(os.homedir(), '.config'), 'openedu');
}

function phoneSaveDir(ctx: ModuleRequestContext): string {
  try {
    const configured = readFileSync(join(userDataDir(), 'phone-save-dir.txt'), 'utf8').trim();
    if (configured && existsSync(configured) && statSync(configured).isDirectory()) {
      return resolve(configured);
    }
  } catch {
    /* 未配置 */
  }
  const fallback = inside(ctx.contentRoot, 'tmp');
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

function phoneResolve(ctx: ModuleRequestContext, file: string): string {
  const saveDir = phoneSaveDir(ctx);
  const raw = String(file || '').trim();
  if (raw === 'data' || raw === 'data.json' || raw === 'books/data.json') {
    return inside(ctx.contentRoot, 'Books/data.json');
  }
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.startsWith('books/content/')) {
    const link = normalized.slice('books/content/'.length);
    if (!/^[\w\u4e00-\u9fa5.-]+\.json$/.test(link)) throw new Error('invalidPath');
    const booksRoot = inside(ctx.contentRoot, 'Books');
    return findBookContent(booksRoot, link).file;
  }
  return inside(saveDir, normalized);
}

/** 攫取结果固定存到内容仓库 openEDU/tmp，不受图片来源目录影响。 */
function phoneTmpFile(params: Params): string {
  const file = str(params, ['file', 'rel']);
  const fileName = safeName(file || 'ocr.json', 'ocr.json');
  if (!/\.json$/i.test(fileName)) throw new Error('invalidFileName');
  return fileName;
}

/** 攫取出的乾净配图只允许 1.jpg、2.jpg… 这类序号档名，写进同一个 openEDU/tmp。 */
function phoneImageFile(params: Params): string {
  const fileName = safeName(str(params, ['file', 'name', 'rel']), '');
  if (!/^\d+\.jpe?g$/i.test(fileName)) throw new Error('invalidFileName');
  return fileName.replace(/\.jpeg$/i, '.jpg');
}

/** 图片改名后同步结果 JSON 里的 filename / imageLink，否则续跑会把新图当成未处理。 */
function replaceImageLinks(node: unknown, from: string, to: string): boolean {
  if (Array.isArray(node)) {
    return node.reduce<boolean>((changed, item) => replaceImageLinks(item, from, to) || changed, false);
  }
  if (!node || typeof node !== 'object') return false;
  const row = node as Record<string, unknown>;
  let changed = false;
  for (const [key, value] of Object.entries(row)) {
    if ((key === 'filename' || key === 'imageLink') && typeof value === 'string') {
      const parts = value.split(',').map((name) => name.trim());
      const next = parts.map((name) => (name === from ? to : name));
      if (next.some((name, index) => name !== parts[index])) {
        row[key] = next.join(', ');
        changed = true;
      }
    } else {
      changed = replaceImageLinks(value, from, to) || changed;
    }
  }
  return changed;
}

/** 课程库 content 文件：UI 传的 contentLink 通常是纯文件名，需补上 books/content/ 前缀。 */
function phoneBookFile(ctx: ModuleRequestContext, params: Params): string {
  const link = str(params, ['file', 'rel', 'link']);
  if (params.kind === 'content' && !/[/\\]/.test(link) && /^[\w\u4e00-\u9fa5.-]+\.json$/i.test(link)) {
    return phoneResolve(ctx, `books/content/${link}`);
  }
  return phoneResolve(ctx, link);
}

async function handlePhone(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): Promise<unknown> {
  switch (action) {
    case 'state':
      return { saveDir: phoneSaveDir(ctx) };

    case 'listDir': {
      const saveDir = phoneSaveDir(ctx);
      const rel = str(params, ['rel', 'dir']);
      const target = rel ? inside(saveDir, rel) : saveDir;
      const entries = readdirSync(target, { withFileTypes: true }).map((entry) => {
        const full = join(target, entry.name);
        let size = 0;
        let mtime = 0;
        try {
          const stat = statSync(full);
          size = stat.size;
          mtime = stat.mtimeMs;
        } catch {
          /* 忽略 */
        }
        return {
          name: entry.name,
          rel: relOf(saveDir, full),
          isDir: entry.isDirectory(),
          size,
          mtime,
        };
      });
      entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || b.mtime - a.mtime);
      return { dir: relOf(saveDir, target) || '.', entries, files: entries.filter((item) => !item.isDir) };
    }

    case 'setSaveDir': {
      const raw = str(params, ['dir', 'path', 'saveDir']);
      if (!raw || !isAbsolute(raw)) throw new Error('invalidDir');
      const target = resolve(raw);
      if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error('dirMissing');
      accessSync(target, constants.W_OK);
      const config = join(userDataDir(), 'phone-save-dir.txt');
      mkdirSync(dirname(config), { recursive: true });
      writeFileSync(config, target, 'utf8');
      return { saveDir: target, dir: target };
    }

    case 'readImage': {
      const file = phoneResolve(ctx, str(params, ['file', 'rel']));
      return { dataUrl: dataUrlOfFile(file, MAX_IMAGE) };
    }

    case 'renameFile': {
      // 只改保存目录里的文件，不走 phoneResolve 的 Books/data.json 特例。
      const file = inside(phoneSaveDir(ctx), str(params, ['file', 'rel']));
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error('fileMissing');
      const oldName = basename(file);
      const cleaned = safeName(str(params, ['name', 'newName']), '');
      if (!cleaned) throw new Error('invalidFileName');
      const nextName = /\.[a-z0-9]+$/i.test(cleaned) ? cleaned : `${cleaned}${extname(file)}`;
      const target = inside(dirname(file), nextName);
      if (resolve(file) === resolve(target)) {
        return { file: relOf(phoneSaveDir(ctx), file), name: nextName, jsonUpdated: false };
      }
      if (existsSync(target)) throw new Error('fileExists');
      // 先验证结果档名，避免图片改完才因档名不合法报错。
      const jsonFile = phoneTmpFile({ file: str(params, ['jsonFile', 'resultFile']) });
      const jsonPath = inside(inside(ctx.contentRoot, 'tmp'), jsonFile);
      renameSync(file, target);

      // 同一批结果 JSON 里的 imageLink 一起改名，续跑才不会重复识别。
      let jsonUpdated = false;
      if (existsSync(jsonPath)) {
        try {
          const parsed: unknown = JSON.parse(readFileSync(jsonPath, 'utf8'));
          if (replaceImageLinks(parsed, oldName, nextName)) {
            writeFileSync(jsonPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
            jsonUpdated = true;
          }
        } catch {
          /* 结果文件不可读时不影响改名本身 */
        }
      }
      return { file: relOf(phoneSaveDir(ctx), target), name: nextName, jsonUpdated };
    }

    case 'deleteFile': {
      // 同样只允许删除保存目录内的文件。
      const file = inside(phoneSaveDir(ctx), str(params, ['file', 'rel']));
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error('fileMissing');
      const name = basename(file);
      rmSync(file);
      return { file: relOf(phoneSaveDir(ctx), file), name, deleted: true };
    }

    case 'readBookFile': {
      const file = phoneBookFile(ctx, params);
      const result = readTextCapped(file, ctx);
      return { ...result, json: result.text };
    }

    case 'writeBookFile': {
      const file = phoneBookFile(ctx, params);
      const text = String(pick(params, ['text', 'data', 'json']) ?? '');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text, 'utf8');
      return { file: relOf(ctx.contentRoot, file), size: Buffer.byteLength(text, 'utf8') };
    }

    case 'checkLibrary': {
      const booksRoot = inside(ctx.contentRoot, 'Books');
      const dataFile = join(booksRoot, 'data.json');
      const data = readJson<Dict>(dataFile, {});
      const rawList = arr(pick(data, ['books', 'chapters'])).map(obj);
      const chapters = rawList
        .filter((entry) => !!entry.contentLink)
        .map((entry) => ({
          name: entry.name ?? '',
          en: entry.en ?? '',
          icon: entry.icon ?? '',
          contentLink: String(entry.contentLink),
        }));
      return {
        ok: existsSync(booksRoot),
        root: booksRoot,
        dir: join(booksRoot, 'content'),
        chapters,
      };
    }

    case 'saveJson': {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, 'tmp'), fileName);
      mkdirSync(dirname(target), { recursive: true });
      const raw = pick(params, ['data', 'json', 'text']);
      const text =
        typeof raw === 'string'
          ? raw
          : `${JSON.stringify(raw ?? {}, null, 2)}\n`;
      writeFileSync(target, text, 'utf8');
      return { file: `tmp/${fileName}`, dir: inside(ctx.contentRoot, 'tmp'), size: Buffer.byteLength(text, 'utf8') };
    }

    case 'readJson': {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, 'tmp'), fileName);
      if (!existsSync(target)) return { json: '', file: `tmp/${fileName}` };
      const result = readTextCapped(target, ctx);
      return { ...result, json: result.text, file: `tmp/${fileName}` };
    }

    case 'deleteJson': {
      const fileName = phoneTmpFile(params);
      const target = inside(inside(ctx.contentRoot, 'tmp'), fileName);
      rmSync(target, { force: true });
      return { file: `tmp/${fileName}`, deleted: true };
    }

    case 'saveImage': {
      // 手动攫取图的成品：浏览器 canvas 输出 JPEG dataUrl，这里只解码落盘，不做图像处理。
      const fileName = phoneImageFile(params);
      const target = inside(inside(ctx.contentRoot, 'tmp'), fileName);
      const decoded = decodeDataUrl(pick(params, ['dataUrl', 'data', 'image']), MAX_IMAGE);
      if (decoded.mime !== 'image/jpeg' || decoded.buffer[0] !== 0xff || decoded.buffer[1] !== 0xd8) {
        throw new Error('invalidImage');
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.buffer);
      return { file: `tmp/${fileName}`, name: fileName, size: decoded.buffer.length };
    }

    case 'getThumb': {
      const file = phoneResolve(ctx, str(params, ['file', 'rel']));
      return dataUrlOfFile(file, MAX_IMAGE);
    }

    case 'translate': {
      const text = str(params, ['text']);
      if (!text.trim()) return { text: '' };
      const target = str(params, ['target', 'tl'], 'en') || 'en';
      const url =
        'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto' +
        `&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const payload = await fetchJson<unknown>(url, ['translate.googleapis.com'], ctx, {}, 8000);
      const outer = Array.isArray(payload) ? payload : [];
      const segments = Array.isArray(outer[0]) ? (outer[0] as unknown[]) : [];
      const translated = segments
        .map((segment) =>
          Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : '',
        )
        .join('');
      return { text: translated };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── imageedit（AI 修图） ────────────────────────── */

const IMAGE_EDIT_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/** 来源与输出都固定在内容仓库的 openEDU/tmp，避免插件写到别的目录。 */
function imageEditTmp(ctx: ModuleRequestContext): string {
  return inside(ctx.contentRoot, 'tmp');
}

function imageEditFile(params: Params): string {
  const raw = str(params, ['file', 'name', 'rel']);
  if (/[\\/\0]/.test(raw)) throw new Error('invalidFileName');
  const name = safeName(raw, '');
  const ext = extname(name).toLowerCase();
  if (!name || !IMAGE_EDIT_EXTS.has(ext) || name.startsWith('..')) throw new Error('invalidFileName');
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) throw new Error('invalidFileName');
  return ext === '.jpeg' ? `${name.slice(0, -5)}.jpg` : name;
}

function imageEditMagic(buffer: Buffer, ext: string): boolean {
  if (ext === '.jpg') return buffer[0] === 0xff && buffer[1] === 0xd8;
  if (ext === '.png') return buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (ext === '.webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function handleImageEdit(
  action: string,
  params: Params,
  ctx: ModuleRequestContext,
): unknown {
  const tmp = imageEditTmp(ctx);
  switch (action) {
    case 'state': {
      return { dir: 'tmp', root: tmp, exists: existsSync(tmp) };
    }

    case 'list': {
      if (!existsSync(tmp)) return { dir: 'tmp', files: [] };
      const files = readdirSync(tmp, { withFileTypes: true })
        .filter((entry) => entry.isFile() && IMAGE_EDIT_EXTS.has(extname(entry.name).toLowerCase()))
        .map((entry) => {
          const full = join(tmp, entry.name);
          let size = 0;
          let mtime = 0;
          try {
            const stat = statSync(full);
            size = stat.size;
            mtime = stat.mtimeMs;
          } catch {
            /* 忽略 */
          }
          return { name: entry.name, file: entry.name, size, mtime };
        });
      files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      return { dir: 'tmp', root: tmp, files };
    }

    case 'readImage': {
      const file = inside(tmp, imageEditFile(params));
      return { dataUrl: dataUrlOfFile(file, MAX_IMAGE) };
    }

    case 'saveImage': {
      // 成品来自浏览器 canvas；这里只做档名与图片头校验后落盘，不做图像处理。
      const name = imageEditFile(params);
      const decoded = decodeDataUrl(pick(params, ['dataUrl', 'data', 'image']), MAX_IMAGE);
      const ext = extname(name).toLowerCase();
      const expected = MIME_BY_EXT[ext];
      if (decoded.mime !== expected || !imageEditMagic(decoded.buffer, ext)) throw new Error('invalidImage');
      mkdirSync(tmp, { recursive: true });
      let target = inside(tmp, name);
      const overwrite = bool(params, ['overwrite'], false);
      if (existsSync(target) && !overwrite) {
        const stem = name.slice(0, -ext.length);
        let suffix = 1;
        while (suffix < 100 && existsSync(inside(tmp, `${stem}_${suffix}${ext}`))) suffix += 1;
        if (suffix >= 100) throw new Error('fileExists');
        target = inside(tmp, `${stem}_${suffix}${ext}`);
      }
      writeFileSync(target, decoded.buffer);
      const actual = basename(target);
      return { file: `tmp/${actual}`, name: actual, size: decoded.buffer.length };
    }

    default:
      return unsupported(action);
  }
}

/* ────────────────────────── onedrive ────────────────────────── */

let oneDriveRootOverride = '';

function oneDriveRoot(): string {
  if (oneDriveRootOverride) return resolve(oneDriveRootOverride);
  const configured = String(process.env.ONEDRIVE_ROOT ?? '').trim();
  const home = os.homedir();
  if (!configured) return join(home, 'OneDrive');
  const expanded = configured
    .replace(/%USERPROFILE%/gi, home)
    .replace(/\$HOME/gi, home)
    .replace(/^~(?=$|[\\/])/, home);
  return resolve(expanded);
}

function oneDriveResolve(rel: string): string {
  return inside(oneDriveRoot(), String(rel ?? ''));
}

const ONE_DRIVE_IMAGE_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.avif',
]);

async function handleOneDrive(
  action: string,
  params: Params,
  _ctx: ModuleRequestContext,
): Promise<unknown> {
  switch (action) {
    case 'status': {
      const root = oneDriveRoot();
      return { root, exists: existsSync(root) };
    }

    case 'list': {
      const target = oneDriveResolve(str(params, ['rel', 'relPath', 'path']));
      const root = oneDriveRoot();
      if (!existsSync(target)) throw new Error('NOT_FOUND');
      if (!statSync(target).isDirectory()) throw new Error('NOT_DIRECTORY');
      const entries = readdirSync(target, { withFileTypes: true })
        .filter((entry) => !entry.isSymbolicLink())
        .map((entry) => {
          const full = join(target, entry.name);
          const isDirectory = entry.isDirectory();
          let size = 0;
          let mtime = 0;
          try {
            const stat = statSync(full);
            size = stat.size;
            mtime = stat.mtimeMs;
          } catch {
            /* 忽略 */
          }
          return {
            name: entry.name,
            relPath: relOf(root, full),
            isDirectory,
            size,
            mtime,
          };
        })
        .sort((a, b) =>
          a.isDirectory === b.isDirectory
            ? a.name.localeCompare(b.name, 'zh-Hans-CN')
            : Number(b.isDirectory) - Number(a.isDirectory),
        );
      return { root, entries };
    }

    case 'readImage': {
      const file = oneDriveResolve(str(params, ['rel', 'relPath', 'path']));
      if (!ONE_DRIVE_IMAGE_EXT.has(extname(file).toLowerCase())) throw new Error('NOT_IMAGE');
      if (!existsSync(file) || !statSync(file).isFile()) throw new Error('NOT_FILE');
      return dataUrlOfFile(file, MAX_IMAGE);
    }

    case 'open': {
      const file = oneDriveResolve(str(params, ['rel', 'relPath', 'path']));
      if (!existsSync(file)) throw new Error('NOT_FOUND');
      return {
        path: file,
        nativeAvailable: false,
        message: 'dev 下不调用系统程序，仅返回绝对路径',
      };
    }

    case 'setRoot': {
      const root = str(params, ['root', 'path']).trim();
      if (!root) throw new Error('invalidRoot');
      oneDriveRootOverride = resolve(root.replace(/^~(?=$|[\\/])/, os.homedir()));
      return { root: oneDriveRoot(), devOnly: true };
    }

    default:
      return unsupported(action);
  }
}
