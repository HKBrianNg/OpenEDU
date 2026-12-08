// client/src/pages/books/KindergartenBooks/KindergartenBooks.tsx
//
// Web 版「书籍 → 幼稚园图书」，对齐桌面 KindergartenBooks：
//   Books/data.json → books[]（书名 + contentLink）
//   点书 → Books/content/<课程目录>/<contentLink>.json → chapters[].content[]
//   中文/英文文字块可点读，优先播 VoiceAdmin 生成的 mp3，失败回退浏览器 TTS。
//
// 桌面用 IPC 扫描文件系统定位课程目录；Web 只能按候选静态路径逐个尝试，
// 因此这里内置了当前书单的目录映射，并保留按英文名 / 文件名推导的兜底。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Button, Card, Empty, Image, message, Modal, Spin, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useLocale } from '../../../store/LocaleContext';
import { getCourseAssetUrl, getCourseDataUrl } from '../../../utils/coursePath';
import { safeJsonFetch } from '../../../utils/safeFetch';
import { playMp3OrSpeak } from '../../../utils/audioPlayback';
import {
  speechSupported,
  stopAllSpeech,
  type SpeakHandle,
  type SpeechLang,
} from '../../../utils/speech';
import { slugify } from '../../../utils/voiceAssets';
import { chapterTheme, type ChapterTheme } from '../../science/KnowledgeBase/constants';

interface KindergartenBooksProps {
  /** 静态路由包装层传入：返回分类页 */
  onExit?: () => void;
}

type BookInfo = { name?: string; en?: string; icon?: string; contentLink?: string };
type BookIndex = { books?: BookInfo[] };
type LocText = { zh?: string; en?: string };
type ContentItem = {
  title?: LocText;
  content?: { zh?: string; en?: string; imageLink?: string };
};
type ContentChapter = {
  title?: LocText;
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content?: ContentItem[];
};
type BookContent = {
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  imageLink?: string;
  chapters?: ContentChapter[];
};

type GenLang = 'zh' | 'en' | 'yue';

interface BookVoiceEntry {
  index: number;
  part: 'title' | 'content';
  slug: string;
  zhOk: boolean;
  enOk: boolean;
  yueOk: boolean;
}

interface BookPaths {
  /** 相对 Books 课程根目录，例如 content/KindergartenChineseLesson1 */
  courseDir: string;
  imagesDir: string;
  audioDir: string;
}

interface AudioMeta {
  entries?: Record<string, Record<string, { ok?: boolean }>>;
}

const { Title, Paragraph } = Typography;
const COURSE_ID = 'Books';

/**
 * 当前书单里 contentLink → 课程目录的真实映射。
 * 第二本目录名是 Kindergarteh…（r/h 手写颠倒），不能按文件名推目录。
 */
const COURSE_DIRS: Record<string, string> = {
  幼稚园中文课程1: 'KindergartenChineseLesson1',
  幼稚园中文课程2: 'KindergartehChineseLesson2',
  幼稚园歌曲: 'KindergartehSongs',
};

const langToGen: Record<SpeechLang, GenLang> = {
  'zh-CN': 'zh',
  'en-US': 'en',
  'zh-HK': 'yue',
};

/** 多层相对路径逐段编码；课程目录/文件名里有中文和空格 */
function encodeRel(rel: string): string {
  return rel
    .split(/[\\/]/)
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function assetUrl(rel: string): string {
  return getCourseAssetUrl(COURSE_ID, encodeRel(rel));
}

/** 更新时绕开浏览器/CDN 缓存，确保拿到磁盘上最新的 JSON */
function withCacheBust(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}t=${Date.now()}`;
}

/** JSON 拉取；HTML 兜底页直接当失败，避免把 <!doctype> 当内容解析 */
async function fetchJson<T>(rel: string): Promise<T> {
  const url = withCacheBust(assetUrl(rel));
  const res = await fetch(url, { cache: 'no-store' });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('json')) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `HTTP ${res.status} ${contentType || 'unknown type'}${text ? ` ${text.slice(0, 100)}` : ''}`,
    );
  }
  return (await res.json()) as T;
}

async function urlExists(rel: string): Promise<boolean> {
  try {
    const res = await fetch(assetUrl(rel), { method: 'HEAD', cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

/** JSON 里写错的 /n（正斜杠）和字面 \n 都按换行显示；真正的 \n 原样保留 */
function displayText(text?: string): string {
  if (!text) return '';
  return text.replace(/\/n/g, '\n').replace(/\\n/g, '\n');
}

const multilineStyle = { whiteSpace: 'pre-line' as const };

/** chapter.imageLink / content.imageLink 可能是逗号分隔的多张图 */
function imageUrls(link?: string): string[] {
  if (!link) return [];
  return link
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

type AudioSet = { zh?: string; en?: string; yue?: string };
type ReadText = { zh: string; en: string; audio: AudioSet };
type ExportItem = {
  title: ReadText;
  content: ReadText & { images: string[] };
};
type ExportChapter = {
  title: ReadText;
  description: ReadText;
  images: string[];
  items: ExportItem[];
};

function mimeFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0].toLowerCase();
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.m4a')) return 'audio/mp4';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function fetchAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = await response.arrayBuffer();
  const headerMime = response.headers.get('content-type');
  const mime =
    headerMime && !headerMime.includes('octet-stream') ? headerMime : mimeFromUrl(url);
  return readBlobAsDataUrl(new Blob([buffer], { type: mime }));
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildKindergartenBookHtml(payload: {
  title: string;
  subtitle: string;
  chapters: ExportChapter[];
  labels: Record<string, string>;
}): string {
  const serialized = JSON.stringify(payload).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(payload.title || 'Songs')}</title>
<style>
  :root { color-scheme: light; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f6f8fb; color: #1f2937; }
  .page { max-width: 1040px; margin: 0 auto; padding: 24px 18px 48px; }
  .header { text-align: center; margin-bottom: 24px; }
  .header h1 { margin: 0 0 6px; font-size: 28px; }
  .header p { margin: 0; color: #6b7280; font-size: 15px; }
  .count { color: #9ca3af; font-size: 13px; margin-top: 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 16px; }
  .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; overflow: hidden; cursor: pointer; transition: transform 0.18s ease, box-shadow 0.18s ease; }
  .card:hover { transform: translateY(-3px); box-shadow: 0 10px 24px rgba(15, 23, 42, 0.1); }
  .card img { width: 100%; height: 130px; object-fit: cover; display: block; background: #eef2f7; }
  .card .placeholder { height: 130px; display: flex; align-items: center; justify-content: center; font-size: 40px; background: linear-gradient(140deg, #e0f2fe, #fff); }
  .card-body { padding: 12px 14px 14px; }
  .card-no { color: #1677ff; font-size: 12px; font-weight: 600; }
  .card-title { font-size: 16px; font-weight: 600; margin-top: 4px; }
  .card-en { color: #9ca3af; font-size: 12px; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .overlay { display: none; position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); z-index: 10; padding: 24px; }
  .overlay.open { display: flex; align-items: center; justify-content: center; }
  .sheet { width: min(880px, 100%); max-height: 90vh; background: #fff; border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; }
  .sheet-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 20px; border-bottom: 1px solid #f3f4f6; }
  .sheet-title { font-size: 18px; font-weight: 700; }
  .sheet-sub { color: #9ca3af; font-size: 12px; margin-top: 4px; }
  .head-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .lang-btn, .close-btn { border: 1px solid #d1d5db; background: #fff; color: #374151; border-radius: 99px; padding: 5px 12px; font-size: 12px; cursor: pointer; white-space: nowrap; }
  .close-btn { border-radius: 6px; font-size: 18px; line-height: 1; padding: 4px 9px; }
  .sheet-body { padding: 16px 20px 24px; overflow: auto; }
  .readable { padding: 8px 10px; border-radius: 8px; cursor: pointer; line-height: 1.75; white-space: pre-line; transition: background 0.2s ease; }
  .readable:hover { background: #f3f8ff; }
  .readable.speaking { background: #fff7e6; }
  .readable.zh { font-size: 16px; color: #222; }
  .readable.en { font-size: 14px; color: #666; }
  .img-row { display: flex; flex-wrap: wrap; gap: 10px; margin: 10px 0; }
  .lesson-img { max-width: 100%; height: auto; border-radius: 10px; border: 1px solid #eee; }
  .item { border-top: 1px solid #f3f4f6; margin-top: 12px; padding-top: 8px; }
  .empty { text-align: center; padding: 40px 0; color: #9ca3af; }
  @media (max-width: 600px) { .page { padding: 18px 12px 36px; } .overlay { padding: 10px; } .sheet-head { padding: 12px 14px; } .sheet-body { padding: 12px 14px 18px; } .head-actions { flex-direction: column; align-items: flex-end; } }
</style>
</head>
<body>
<div class="page">
  <div class="header"><h1>${escapeHtml(payload.title || '')}</h1><p>${escapeHtml(payload.subtitle || '')}</p><div class="count">${payload.chapters.length} ${escapeHtml(payload.labels.chapterUnit || '')}</div></div>
  <div class="cards" id="cards"></div>
</div>
<div class="overlay" id="overlay">
  <div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-head">
      <div><div class="sheet-title" id="sheet-title"></div><div class="sheet-sub" id="sheet-sub"></div></div>
      <div class="head-actions">
        <button class="lang-btn" id="lang"></button>
        <button class="close-btn" id="close" aria-label="${escapeHtml(payload.labels.close || 'Close')}">×</button>
      </div>
    </div>
    <div class="sheet-body" id="sheet-body"></div>
  </div>
</div>
<script>
(function () {
  var DATA = ${serialized};
  var cardsRoot = document.getElementById('cards');
  var overlay = document.getElementById('overlay');
  var sheetTitle = document.getElementById('sheet-title');
  var sheetSub = document.getElementById('sheet-sub');
  var body = document.getElementById('sheet-body');
  var langBtn = document.getElementById('lang');
  var zhMode = 'zh';
  var currentAudio = null;
  var speakingEl = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function stopAudio() {
    if (currentAudio) {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      try { currentAudio.pause(); currentAudio.currentTime = 0; } catch (e) {}
      currentAudio = null;
    }
    if (speakingEl) speakingEl.className = speakingEl.className.replace(' speaking', '');
    speakingEl = null;
  }

  function audioFor(chIdx, part, itemIdx) {
    var ch = DATA.chapters[chIdx];
    if (!ch) return {};
    if (part === 'title') return ch.title.audio || {};
    if (part === 'description') return ch.description.audio || {};
    var item = ch.items[itemIdx];
    if (!item) return {};
    return (part === 'item-title' ? item.title.audio : item.content.audio) || {};
  }

  function textNode(chIdx, part, itemIdx, text, lang) {
    if (!text) return '';
    return '<div class="readable ' + lang + '" data-ch="' + chIdx + '" data-part="' + part +
      '" data-item="' + (itemIdx == null ? '' : itemIdx) + '" data-lang="' + lang + '">' + esc(text) + '</div>';
  }

  function imageNode(src) {
    return src ? '<img class="lesson-img" src="' + src + '" alt="">' : '';
  }

  function renderCards() {
    cardsRoot.innerHTML = DATA.chapters.map(function (ch, i) {
      var cover = ch.images && ch.images[0]
        ? '<img src="' + ch.images[0] + '" alt="">'
        : '<div class="placeholder">📖</div>';
      return '<div class="card" data-i="' + i + '">' + cover +
        '<div class="card-body"><div class="card-no">' + (i + 1) + '</div>' +
        '<div class="card-title">' + esc(ch.title.zh || ch.title.en) + '</div>' +
        '<div class="card-en">' + esc(ch.title.en) + '</div></div></div>';
    }).join('');
    var cards = cardsRoot.querySelectorAll('.card');
    for (var i = 0; i < cards.length; i++) {
      cards[i].addEventListener('click', function () { openChapter(Number(this.getAttribute('data-i'))); });
    }
  }

  function renderDetail(index) {
    var ch = DATA.chapters[index];
    var html = '';
    html += textNode(index, 'title', null, ch.title.zh, 'zh');
    html += textNode(index, 'title', null, ch.title.en, 'en');
    html += '<div class="img-row">' + (ch.images || []).map(imageNode).join('') + '</div>';
    html += textNode(index, 'description', null, ch.description.zh, 'zh');
    html += textNode(index, 'description', null, ch.description.en, 'en');
    (ch.items || []).forEach(function (item, ii) {
      html += '<div class="item">' +
        textNode(index, 'item-title', ii, item.title.zh, 'zh') +
        textNode(index, 'item-title', ii, item.title.en, 'en') +
        textNode(index, 'item-content', ii, item.content.zh, 'zh') +
        textNode(index, 'item-content', ii, item.content.en, 'en') +
        '<div class="img-row">' + (item.content.images || []).map(imageNode).join('') + '</div>' +
        '</div>';
    });
    body.innerHTML = html.trim() ? html : '<div class="empty">' + esc(DATA.labels.noContent || '') + '</div>';
  }

  function openChapter(index) {
    var ch = DATA.chapters[index];
    if (!ch) return;
    stopAudio();
    sheetTitle.textContent = ch.title.zh || ch.title.en;
    sheetSub.textContent = ch.title.en;
    renderDetail(index);
    overlay.classList.add('open');
  }

  function closeChapter() {
    stopAudio();
    overlay.classList.remove('open');
  }

  function playFrom(el) {
    var audio = audioFor(Number(el.getAttribute('data-ch')), el.getAttribute('data-part'), el.getAttribute('data-item'));
    var lang = el.getAttribute('data-lang');
    var src = lang === 'en' ? audio.en : (zhMode === 'yue' ? audio.yue : audio.zh);
    if (!src) return;
    stopAudio();
    var a = new Audio(src);
    currentAudio = a;
    speakingEl = el;
    el.className += ' speaking';
    var clear = function () {
      if (currentAudio === a) currentAudio = null;
      if (speakingEl === el) { el.className = el.className.replace(' speaking', ''); speakingEl = null; }
    };
    a.onended = clear;
    a.onerror = clear;
    var p = a.play();
    if (p && typeof p.catch === 'function') p.catch(clear);
  }

  langBtn.textContent = zhMode === 'yue' ? DATA.labels.zhYue : DATA.labels.zhNormal;
  langBtn.addEventListener('click', function () {
    stopAudio();
    zhMode = zhMode === 'zh' ? 'yue' : 'zh';
    langBtn.textContent = zhMode === 'yue' ? DATA.labels.zhYue : DATA.labels.zhNormal;
  });
  document.getElementById('close').addEventListener('click', closeChapter);
  overlay.addEventListener('click', function (event) { if (event.target === overlay) closeChapter(); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeChapter(); });
  body.addEventListener('click', function (event) {
    var el = event.target.closest ? event.target.closest('.readable') : null;
    if (el) playFrom(el);
  });

  renderCards();
})();
</script>
</body>
</html>`;
}

function firstImageLink(content: BookContent): string | undefined {
  const all = [
    content.imageLink,
    ...(content.chapters || []).flatMap((chapter) => [
      chapter.imageLink,
      ...(chapter.content || []).map((item) => item.content?.imageLink),
    ]),
  ];
  return all.find(Boolean);
}

function contentCandidates(book: BookInfo): { rel: string; courseDir: string }[] {
  const stem = String(book.contentLink || '')
    .trim()
    .replace(/^.*[\\/]/, '')
    .replace(/\.json$/i, '');
  const dirs: string[] = [];
  const pushDir = (dir?: string) => {
    const value = String(dir || '').trim();
    if (value && !dirs.includes(value)) dirs.push(value);
  };

  pushDir(COURSE_DIRS[stem]);
  // 英文书名去掉空格即真实目录名：Kindergarten Chinese Lesson 1 → KindergartenChineseLesson1
  pushDir(String(book.en || '').replace(/[^A-Za-z0-9]/g, ''));
  pushDir(stem);
  // 旧结构 content/<link>.json
  dirs.push('');

  return dirs.map((dir) =>
    dir
      ? { rel: `content/${dir}/${stem}.json`, courseDir: `content/${dir}` }
      : { rel: `content/${stem}.json`, courseDir: 'content' },
  );
}

async function resolveContent(
  book: BookInfo,
): Promise<{ data: BookContent; courseDir: string }> {
  let lastError = '';
  for (const candidate of contentCandidates(book)) {
    try {
      const data = await fetchJson<BookContent>(candidate.rel);
      return { data, courseDir: candidate.courseDir };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(
    `找不到 ${book.contentLink || '内容文件'}${lastError ? `：${lastError}` : ''}`,
  );
}

/** 新结构图片在 <课程目录>/images；旧结构在课程目录本身或 tmp/<stem> */
async function detectImagesDir(
  courseDir: string,
  stem: string,
  content: BookContent,
): Promise<string> {
  const first = firstImageLink(content);
  if (!first) return `${courseDir}/images`;
  for (const dir of [`${courseDir}/images`, courseDir, `tmp/${stem}`]) {
    if (await urlExists(`${dir}/${first}`)) return dir;
  }
  return `${courseDir}/images`;
}

/** 新结构音频在 <课程目录>/audio；旧结构在 audio/<stem> */
async function detectAudioDir(courseDir: string, stem: string): Promise<string> {
  const inCourse = `${courseDir}/audio`;
  if (
    (await urlExists(`${inCourse}/${stem}.audio.json`)) ||
    (await urlExists(`${inCourse}/${stem}_zh.mp3`))
  ) {
    return inCourse;
  }
  const legacy = `audio/${stem}`;
  if (await urlExists(`${legacy}/${stem}.audio.json`)) return legacy;
  return courseDir === 'content' ? legacy : inCourse;
}

async function fetchAudioMeta(audioDir: string, stem: string): Promise<AudioMeta | null> {
  try {
    return await fetchJson<AudioMeta>(`${audioDir}/${stem}.audio.json`);
  } catch {
    return null;
  }
}

function metaOk(
  meta: AudioMeta | null,
  index: number,
  part: 'title' | 'content',
  lang: GenLang,
): boolean {
  const key = part === 'content' ? `${lang}_content_normal` : `${lang}_normal`;
  const ok = meta?.entries?.[String(index)]?.[key]?.ok;
  // 没有 meta 时也允许尝试 mp3；文件不存在会由播放器回退 TTS。
  return ok === undefined ? true : Boolean(ok);
}

/**
 * 用与 VoiceAdmin voiceIpc 完全一致的顺序重建 index/slug：
 * 顶层 0 → 每章标题 → 每章条目；英文 slug 优先，重复加 -2/-3。
 */
function buildVoiceEntries(
  stem: string,
  content: BookContent,
  meta: AudioMeta | null,
): BookVoiceEntry[] {
  const entries: BookVoiceEntry[] = [];
  const usedSlugs = new Set<string>();
  const uniqueSlug = (base: string): string => {
    if (!usedSlugs.has(base)) {
      usedSlugs.add(base);
      return base;
    }
    for (let n = 2; ; n += 1) {
      const candidate = `${base}-${n}`;
      if (!usedSlugs.has(candidate)) {
        usedSlugs.add(candidate);
        return candidate;
      }
    }
  };

  const status = (index: number, part: 'title' | 'content') => ({
    zhOk: metaOk(meta, index, part, 'zh'),
    enOk: metaOk(meta, index, part, 'en'),
    yueOk: metaOk(meta, index, part, 'yue'),
  });

  const pushEntry = (
    index: number,
    item: { title?: LocText; content?: { zh?: string; en?: string } },
    slugOverride?: string,
  ) => {
    const titleZh = String(item.title?.zh ?? '').trim();
    const titleEn = String(item.title?.en ?? '').trim();
    const contentZh = String(item.content?.zh ?? '').trim();
    const contentEn = String(item.content?.en ?? '').trim();
    if (!titleZh && !titleEn && !contentZh && !contentEn) return;

    let base = (slugOverride || '').trim() || slugify(titleEn) || slugify(titleZh);
    if (!base) base = `${stem}_${String(index + 1).padStart(3, '0')}`;
    const slug = uniqueSlug(base);

    if (titleZh || titleEn) {
      entries.push({ index, part: 'title', slug, ...status(index, 'title') });
    }
    if (contentZh || contentEn) {
      entries.push({
        index,
        part: 'content',
        slug: `${slug}_content`,
        ...status(index, 'content'),
      });
    }
  };

  let cursor = 0;
  const pushDocEntry = (titleZh: string, titleEn: string, descZh: string, descEn: string) => {
    const index = cursor++;
    pushEntry(
      index,
      { title: { zh: titleZh, en: titleEn }, content: { zh: descZh, en: descEn } },
      slugify(titleEn) || slugify(titleZh) || undefined,
    );
  };

  pushDocEntry(
    String(content.title || ''),
    String(content.titleEn || ''),
    String(content.description || ''),
    String(content.descriptionEn || ''),
  );
  for (const chapter of content.chapters || []) {
    const chapterZh = String(chapter.title?.zh || '');
    const chapterEn = String(chapter.title?.en || '');
    pushDocEntry(
      chapterZh,
      chapterEn,
      String(chapter.description || ''),
      String(chapter.descriptionEn || ''),
    );
    for (const item of chapter.content || []) {
      const index = cursor++;
      pushEntry(index, item);
    }
  }
  return entries;
}

function entryReady(entry: BookVoiceEntry | undefined, lang: GenLang): boolean {
  if (!entry) return false;
  if (lang === 'zh') return entry.zhOk;
  if (lang === 'en') return entry.enOk;
  return entry.yueOk;
}

function ImageRow({
  links,
  width = 160,
  urlFor,
}: {
  links: string[];
  width?: number;
  urlFor: (link: string) => string | undefined;
}) {
  const images = links
    .map((link) => ({ link, url: urlFor(link) }))
    .filter((x): x is { link: string; url: string } => Boolean(x.url));
  if (!images.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
      {images.map(({ link, url }, i) => (
        <Image
          key={`${link}-${i}`}
          src={url}
          alt={link}
          width={width}
          style={{
            height: 'auto',
            objectFit: 'contain',
            borderRadius: 8,
            border: '1px solid #eee',
            background: '#fafafa',
          }}
        />
      ))}
    </div>
  );
}

/** 可点击朗读的文字块；有 mp3 或浏览器 TTS 时才可点 */
function SpeakText({
  text,
  lang,
  speaking,
  onToggle,
  style,
  canSpeak,
}: {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  onToggle: () => void;
  style?: CSSProperties;
  canSpeak?: boolean;
}) {
  const { t } = useLocale();
  const interactive = (canSpeak ?? speechSupported) && String(text || '').trim().length > 0;
  const shared = {
    role: 'button',
    tabIndex: 0,
    onClick: interactive ? onToggle : undefined,
    onKeyDown: interactive
      ? (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }
      : undefined,
    title: interactive
      ? speaking
        ? t('books.kindergarten.reading')
        : t('books.kindergarten.tapToRead')
      : undefined,
  };
  const block: ReactNode = <>{text}</>;
  if (!interactive) return <div lang={lang} style={style}>{block}</div>;
  return (
    <div
      {...shared}
      lang={lang}
      style={{
        ...style,
        cursor: 'pointer',
        borderRadius: 6,
        padding: '2px 4px',
        margin: '-2px -4px',
        background: speaking ? '#fffbe6' : undefined,
        transition: 'background-color 0.2s ease',
      }}
    >
      <span aria-hidden style={{ marginRight: 4, opacity: speaking ? 1 : 0.55 }}>
        {speaking ? '🔊' : '🔈'}
      </span>
      {block}
    </div>
  );
}

/** 课程1与歌曲都走章节卡片 + Modal；其它书保持原来的整本阅读 */
function usesChapterPicker(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园中文课程1.json' ||
    link === '幼稚园中文课程1' ||
    book.name === '幼稚园中文课程1' ||
    link === '幼稚园歌曲.json' ||
    link === '幼稚园歌曲' ||
    book.name === '幼稚园歌曲'
  );
}

/** 幼稚园歌曲：直接用 audio/ 目录里用户提供的 mp3，不看 .audio.json 的生成标记 */
function usesProvidedAudio(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园歌曲.json' ||
    link === '幼稚园歌曲' ||
    book.name === '幼稚园歌曲'
  );
}

/** 幼稚园中文课程1：支持下载课程单文件 HTML */
function usesChineseLesson1(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园中文课程1.json' ||
    link === '幼稚园中文课程1' ||
    book.name === '幼稚园中文课程1'
  );
}

type SpeakReadProps = {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  canSpeak: boolean;
  onToggle: () => void;
};

type ChapterRowIndexes = {
  top: number;
  chapters: { top: number; items: number[] }[];
};

/** 类似科学知识库的章节卡片首页：只展示目录 */
function ChapterPicker({
  content,
  onSelect,
  imageUrl,
}: {
  content: BookContent;
  onSelect: (index: number) => void;
  imageUrl: (link: string) => string | undefined;
}) {
  const { t } = useLocale();
  const [hovered, setHovered] = useState<number | null>(null);
  const chapters = content.chapters || [];

  return (
    <div style={{ padding: '8px 0 24px' }}>
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <Title level={2} style={{ marginBottom: 4 }}>
          {content.title || t('books.menu.kindergarten.title')}
        </Title>
        {content.titleEn && (
          <Paragraph italic style={{ color: '#888', fontSize: 16, margin: 0 }}>
            {content.titleEn}
          </Paragraph>
        )}
        <Paragraph style={{ color: '#aaa', fontSize: 13, marginTop: 8, marginBottom: 0 }}>
          {chapters.length} {t('books.kindergarten.chapterUnit') || 'lessons'}
        </Paragraph>
      </div>

      {chapters.length === 0 && <Empty description={t('books.kindergarten.noContent')} />}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))',
          gap: 18,
        }}
      >
        {chapters.map((chapter, i) => {
          const theme = chapterTheme(chapter.title?.zh || `chapter-${i}`, i);
          const cover = imageUrls(chapter.imageLink)[0];
          const url = cover ? imageUrl(cover) : undefined;
          const isHover = hovered === i;
          return (
            <div
              role="button"
              tabIndex={0}
              key={i}
              onClick={() => onSelect(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(i);
                }
              }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              style={{
                borderRadius: 20,
                padding: '18px 16px',
                cursor: 'pointer',
                background: `linear-gradient(160deg, ${theme.soft} 0%, #ffffff 72%)`,
                boxShadow: isHover
                  ? `0 12px 26px ${theme.color}33`
                  : '0 4px 14px rgba(0, 0, 0, 0.06)',
                transform: isHover ? 'translateY(-4px)' : 'none',
                transition: 'transform 0.18s ease, box-shadow 0.18s ease',
                outline: 'none',
              }}
            >
              <div
                style={{
                  height: 140,
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: theme.soft,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 12,
                }}
              >
                {url ? (
                  <Image
                    src={url}
                    alt={chapter.title?.zh || ''}
                    width="100%"
                    height={140}
                    preview={false}
                    style={{ objectFit: 'cover' }}
                  />
                ) : (
                  <span style={{ fontSize: 48, lineHeight: 1 }}>{theme.icon}</span>
                )}
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: theme.color, marginBottom: 2 }}>
                {chapter.title?.zh || chapter.title?.en || `Chapter ${i + 1}`}
              </div>
              <div style={{ fontSize: 12, color: '#9aa0a6' }}>{chapter.title?.en || ''}</div>
              <div style={{ marginTop: 10, fontSize: 12, color: '#888' }}>
                📖 {(chapter.content || []).length}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 知识库式详情弹窗：只展示当前章节内容，关闭后回到章节卡片 */
function ChapterContentModal({
  open,
  chapter,
  chapterIndex,
  theme,
  imageUrl,
  readProps,
  voiceEntryAt,
  rowIndexes,
  zhReadMode,
  onToggleZhReadMode,
  onClose,
}: {
  open: boolean;
  chapter?: ContentChapter;
  chapterIndex: number;
  theme: ChapterTheme;
  imageUrl: (link: string) => string | undefined;
  readProps: (
    key: string,
    text: string,
    lang: SpeechLang,
    entry?: BookVoiceEntry,
  ) => SpeakReadProps;
  voiceEntryAt: (
    index: number | undefined,
    part: 'title' | 'content',
  ) => BookVoiceEntry | undefined;
  rowIndexes: ChapterRowIndexes | null;
  zhReadMode: 'zh' | 'yue';
  onToggleZhReadMode: () => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  if (!chapter) return null;

  const chapterRow = rowIndexes?.chapters[chapterIndex];
  const chapterTitleEntry = voiceEntryAt(chapterRow?.top, 'title');
  const chapterContentEntry = voiceEntryAt(chapterRow?.top, 'content');
  const chapterTitleZh = chapter.title?.zh || chapter.title?.en || `Chapter ${chapterIndex + 1}`;
  const prefix = `modal-${chapterIndex}`;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(880px, 94vw)"
      centered
      destroyOnHidden
      styles={{ body: { padding: 0, borderRadius: 20, overflow: 'hidden' } }}
    >
      <div style={{ maxHeight: '78vh', overflowY: 'auto' }}>
        <div
          style={{
            background: theme.soft,
            padding: '14px 24px 12px',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: theme.color, fontWeight: 600, marginBottom: 4 }}>
              {chapterIndex + 1}
            </div>
            <SpeakText
              {...readProps(
                `${prefix}-chapter-title`,
                chapterTitleZh,
                'zh-CN',
                chapterTitleEntry,
              )}
              style={{ fontSize: 20, fontWeight: 700, color: '#222' }}
            />
            {chapter.title?.zh && chapter.title?.en && (
              <SpeakText
                {...readProps(
                  `${prefix}-chapter-title-en`,
                  chapter.title.en,
                  'en-US',
                  chapterTitleEntry,
                )}
                style={{ fontSize: 12, color: '#888' }}
              />
            )}
          </div>
          <button
            type="button"
            onClick={onToggleZhReadMode}
            style={{
              padding: '6px 16px',
              fontSize: 13,
              borderRadius: 99,
              border: zhReadMode === 'yue' ? '1px solid #d3adf9' : '1px solid #e0e0e0',
              background: zhReadMode === 'yue' ? '#f9f0ff' : '#fff',
              color: zhReadMode === 'yue' ? '#722ed1' : theme.color,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
            title={t('books.kindergarten.zhReadTip')}
          >
            🎙{' '}
            {zhReadMode === 'yue'
              ? t('books.kindergarten.zhReadYue')
              : t('books.kindergarten.zhReadNormal')}
          </button>
        </div>

        <div style={{ padding: '14px 24px 20px' }}>
          {chapter.description && (
            <SpeakText
              {...readProps(
                `${prefix}-chapter-desc`,
                displayText(chapter.description),
                'zh-CN',
                chapterContentEntry,
              )}
              style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
            />
          )}
          {chapter.descriptionEn && (
            <SpeakText
              {...readProps(
                `${prefix}-chapter-desc-en`,
                displayText(chapter.descriptionEn),
                'en-US',
                chapterContentEntry,
              )}
              style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
            />
          )}
          <ImageRow links={imageUrls(chapter.imageLink)} width={240} urlFor={imageUrl} />

          {(chapter.content || []).map((item, ii) => {
            const zh = displayText(item.content?.zh);
            const en = displayText(item.content?.en);
            const itemRow = rowIndexes?.chapters[chapterIndex]?.items[ii];
            const itemTitleEntry = voiceEntryAt(itemRow, 'title');
            const itemContentEntry = voiceEntryAt(itemRow, 'content');
            const itemTitleZh = item.title?.zh || item.title?.en || '—';
            return (
              <div
                key={ii}
                style={{
                  padding: '14px 0',
                  borderTop: ii === 0 ? '1px solid #f0f0f0' : undefined,
                }}
              >
                <SpeakText
                  {...readProps(`${prefix}-${ii}-title`, itemTitleZh, 'zh-CN', itemTitleEntry)}
                  style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                />
                {item.title?.zh && item.title?.en && (
                  <SpeakText
                    {...readProps(
                      `${prefix}-${ii}-title-en`,
                      item.title.en,
                      'en-US',
                      itemTitleEntry,
                    )}
                    style={{ fontSize: 12, color: '#999' }}
                  />
                )}
                {zh && (
                  <SpeakText
                    {...readProps(`${prefix}-${ii}-zh`, zh, 'zh-CN', itemContentEntry)}
                    style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                  />
                )}
                {en && (
                  <SpeakText
                    {...readProps(`${prefix}-${ii}-en`, en, 'en-US', itemContentEntry)}
                    style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                  />
                )}
                <ImageRow
                  links={imageUrls(item.content?.imageLink)}
                  width={220}
                  urlFor={imageUrl}
                />
              </div>
            );
          })}

          {!chapter.description && (chapter.content || []).length === 0 && (
            <Empty description={t('books.kindergarten.noContent')} />
          )}
        </div>
      </div>
    </Modal>
  );
}

export function KindergartenBooks({ onExit }: KindergartenBooksProps) {
  const { t } = useLocale();
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookInfo | null>(null);
  /** 章节选择模式下当前打开的章节下标；null = 先看章节卡片 */
  const [activeChapter, setActiveChapter] = useState<number | null>(null);
  const [content, setContent] = useState<BookContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [bookPaths, setBookPaths] = useState<BookPaths | null>(null);
  const [voiceEntries, setVoiceEntries] = useState<BookVoiceEntry[]>([]);
  /** 中文读音：普通话（_zh.mp3）/ 粤语（_yue.mp3），影响所有中文文字块 */
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const activeRef = useRef<SpeakHandle | null>(null);

  const stopCurrent = useCallback(() => {
    const handle = activeRef.current;
    activeRef.current = null;
    handle?.cancel();
    stopAllSpeech();
    setSpeakingKey(null);
  }, []);

  useEffect(
    () => () => {
      activeRef.current?.cancel();
      activeRef.current = null;
      stopAllSpeech();
    },
    [],
  );

  const toggleRead = useCallback(
    (key: string, text: string, lang: SpeechLang, audioUrl?: string) => {
      if (!text.trim()) return;
      if (speakingKey === key) {
        stopCurrent();
        return;
      }
      stopCurrent();
      let handle: SpeakHandle | null = null;
      handle = playMp3OrSpeak({
        url: audioUrl,
        text,
        lang,
        onEnd: () => {
          if (activeRef.current === handle) {
            activeRef.current = null;
            setSpeakingKey((prev) => (prev === key ? null : prev));
          }
        },
      });
      activeRef.current = handle;
      setSpeakingKey(key);
    },
    [speakingKey, stopCurrent],
  );

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await safeJsonFetch<BookIndex>(
        withCacheBust(getCourseDataUrl(COURSE_ID)),
      );
      setBooks(Array.isArray(data?.books) ? data.books.filter((b) => b?.contentLink) : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  const openBook = useCallback(
    async (book: BookInfo) => {
      stopCurrent();
      const stem = String(book.contentLink || '')
        .trim()
        .replace(/^.*[\\/]/, '')
        .replace(/\.json$/i, '');
      setSelected(book);
      setActiveChapter(null);
      setContent(null);
      setContentError(null);
      setBookPaths(null);
      setVoiceEntries([]);
      setContentLoading(true);
      try {
        const { data, courseDir } = await resolveContent(book);
        const [imagesDir, audioDir] = await Promise.all([
          detectImagesDir(courseDir, stem, data),
          detectAudioDir(courseDir, stem),
        ]);
        const meta = await fetchAudioMeta(audioDir, stem);
        setBookPaths({ courseDir, imagesDir, audioDir });
        setVoiceEntries(buildVoiceEntries(stem, data, meta));
        setContent(data);
      } catch (e) {
        setContentError(e instanceof Error ? e.message : String(e));
      } finally {
        setContentLoading(false);
      }
    },
    [stopCurrent],
  );

  const back = useCallback(() => {
    stopCurrent();
    setSelected(null);
    setActiveChapter(null);
    setContent(null);
    setContentError(null);
    onExit?.();
  }, [onExit, stopCurrent]);

  const bookImageUrl = (link: string): string | undefined => {
    if (!link || !bookPaths) return undefined;
    return assetUrl(`${bookPaths.imagesDir}/${link}`);
  };

  /** 与 VoiceAdmin 相同的行号：顶层 0 → 每章标题 → 每章条目 */
  const rowIndexes = useMemo(() => {
    if (!content) return null;
    let next = 0;
    const top = next++;
    const chapters = (content.chapters || []).map((chapter) => ({
      top: next++,
      items: (chapter.content || []).map(() => next++),
    }));
    return { top, chapters };
  }, [content]);

  const voiceEntryAt = (index: number | undefined, part: 'title' | 'content') =>
    index === undefined
      ? undefined
      : voiceEntries.find((entry) => entry.index === index && entry.part === part);

  const audioUrlFor = (entry: BookVoiceEntry | undefined, lang: SpeechLang): string | undefined => {
    if (!entry || !bookPaths) return undefined;
    const gen = langToGen[lang];
    if (!usesProvidedAudio(selected) && !entryReady(entry, gen)) return undefined;
    return withCacheBust(assetUrl(`${bookPaths.audioDir}/${entry.slug}_${gen}.mp3`));
  };

  const readProps = (key: string, text: string, lang: SpeechLang, entry?: BookVoiceEntry) => {
    // 中文块跟随页面读音设置：普通话读 _zh.mp3，粤语读 _yue.mp3；英文不变。
    const effectiveLang: SpeechLang =
      lang === 'zh-CN' && zhReadMode === 'yue' ? 'zh-HK' : lang;
    const audioUrl = audioUrlFor(entry, effectiveLang);
    return {
      text,
      lang: effectiveLang,
      speaking: speakingKey === key,
      canSpeak: Boolean(audioUrl) || speechSupported,
      onToggle: () => toggleRead(key, text, effectiveLang, audioUrl),
    };
  };

  const toggleZhReadMode = () => {
    stopCurrent();
    setZhReadMode((mode) => (mode === 'zh' ? 'yue' : 'zh'));
  };

  /** 把当前书导出成单文件 HTML（图片、课文、mp3 全部内嵌） */
  const handleDownloadHtml = async (fileName: string) => {
    if (!content || !selected || exporting) return;
    setExporting(true);
    try {
      const dataUrlCache = new Map<string, Promise<string>>();
      const toDataUrl = (url?: string): Promise<string> => {
        if (!url) return Promise.resolve('');
        const cached = dataUrlCache.get(url);
        if (cached) return cached;
        const task = fetchAsDataUrl(url).catch(() => '');
        dataUrlCache.set(url, task);
        return task;
      };

      const audioSetFor = async (entry?: BookVoiceEntry): Promise<AudioSet> => {
        const [zh, en, yue] = await Promise.all([
          toDataUrl(audioUrlFor(entry, 'zh-CN')),
          toDataUrl(audioUrlFor(entry, 'en-US')),
          toDataUrl(audioUrlFor(entry, 'zh-HK')),
        ]);
        return { zh, en, yue };
      };

      const readText = async (
        zh: string,
        en: string,
        entry?: BookVoiceEntry,
      ): Promise<ReadText> => ({
        zh: displayText(zh),
        en: displayText(en),
        audio: await audioSetFor(entry),
      });

      const sourceChapters = content.chapters ?? [];
      const chapters: ExportChapter[] = [];
      for (let chapterIndex = 0; chapterIndex < sourceChapters.length; chapterIndex++) {
        const chapter = sourceChapters[chapterIndex];
        const chapterRow = rowIndexes?.chapters[chapterIndex];
        const titleEntry = voiceEntryAt(chapterRow?.top, 'title');
        const contentEntry = voiceEntryAt(chapterRow?.top, 'content');
        const chapterImages = await Promise.all(
          imageUrls(chapter.imageLink).map((link) => {
            const url = bookImageUrl(link);
            return url ? toDataUrl(url) : Promise.resolve('');
          }),
        );

        const items: ExportItem[] = [];
        const chapterItems = chapter.content ?? [];
        for (let itemIndex = 0; itemIndex < chapterItems.length; itemIndex++) {
          const item = chapterItems[itemIndex];
          const itemRow = chapterRow?.items[itemIndex];
          const itemImages = await Promise.all(
            imageUrls(item.content?.imageLink).map((link) => {
              const url = bookImageUrl(link);
              return url ? toDataUrl(url) : Promise.resolve('');
            }),
          );
          const itemTitle = await readText(
            item.title?.zh || '',
            item.title?.en || '',
            voiceEntryAt(itemRow, 'title'),
          );
          const itemContent = await readText(
            item.content?.zh || '',
            item.content?.en || '',
            voiceEntryAt(itemRow, 'content'),
          );
          items.push({
            title: itemTitle,
            content: { ...itemContent, images: itemImages.filter(Boolean) },
          });
        }

        chapters.push({
          title: await readText(chapter.title?.zh || '', chapter.title?.en || '', titleEntry),
          description: await readText(
            chapter.description || '',
            chapter.descriptionEn || '',
            contentEntry,
          ),
          images: chapterImages.filter(Boolean),
          items,
        });
      }

      const html = buildKindergartenBookHtml({
        title: content.title || selected.name || '幼稚园图书',
        subtitle: content.titleEn || selected.en || '',
        chapters,
        labels: {
          chapterUnit: t('books.kindergarten.chapterUnit'),
          zhNormal: t('books.kindergarten.zhReadNormal'),
          zhYue: t('books.kindergarten.zhReadYue'),
          noContent: t('books.kindergarten.noContent'),
          close: t('books.kindergarten.close'),
        },
      });

      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('export kindergarten book html failed', e);
      message.error(
        `${t('books.kindergarten.downloadFailed')}: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setExporting(false);
    }
  };

  const chapterPicker = usesChapterPicker(selected);
  // 课程1只保留章节卡片首页；章节内容走 Modal，不再切内页
  const visibleChapters = chapterPicker
    ? []
    : (content?.chapters || []).map((chapter, index) => ({ chapter, index }));
  const modalChapter =
    chapterPicker && activeChapter !== null ? content?.chapters?.[activeChapter] : undefined;
  const modalTheme = chapterTheme(
    modalChapter?.title?.zh || `chapter-${activeChapter ?? 0}`,
    activeChapter ?? 0,
  );

  if (selected) {
    const isSongBook = usesProvidedAudio(selected);
    const isCourse1 = usesChineseLesson1(selected);
    return (
      <div style={{ maxWidth: 920, margin: '0 auto', padding: '8px 16px 32px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
          }}
        >
          <Button type="link" onClick={back} style={{ paddingLeft: 0 }}>
            {t('books.kindergarten.back')}
          </Button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {(isSongBook || isCourse1) && (
              <Button
                size="small"
                icon={<DownloadOutlined />}
                loading={exporting}
                disabled={!content}
                onClick={() =>
                  void handleDownloadHtml(`${selected.name || (isSongBook ? '幼稚园歌曲' : '课程')}.html`)
                }
                title={
                  isSongBook
                    ? t('books.kindergarten.downloadSongs')
                    : t('books.kindergarten.downloadCourse')
                }
              >
                {isSongBook
                  ? t('books.kindergarten.downloadSongs')
                  : t('books.kindergarten.downloadCourse')}
              </Button>
            )}
            {/* 课程1的读音切换放在章节 Modal 内；其它书仍在页面头部 */}
            {!chapterPicker && (
              <button
                type="button"
                onClick={toggleZhReadMode}
                style={{
                  padding: '6px 16px',
                  fontSize: 13,
                  borderRadius: 99,
                  border: zhReadMode === 'yue' ? '1px solid #91caff' : '1px solid #d9d9d9',
                  background: zhReadMode === 'yue' ? '#e6f4ff' : '#fff',
                  color: zhReadMode === 'yue' ? '#0958d9' : '#333',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
                title={t('books.kindergarten.zhReadTip')}
              >
                🎙{' '}
                {zhReadMode === 'yue'
                  ? t('books.kindergarten.zhReadYue')
                  : t('books.kindergarten.zhReadNormal')}
              </button>
            )}
            <Button
              size="small"
              loading={contentLoading}
              onClick={() => void openBook(selected)}
              title={t('books.kindergarten.refresh')}
            >
              🔄 {t('books.kindergarten.refresh')}
            </Button>
          </div>
        </div>

        {contentLoading && (
          <div style={{ textAlign: 'center', padding: 80 }}>
            <Spin size="large" />
            <Paragraph style={{ marginTop: 16, color: '#999' }}>
              {t('books.kindergarten.contentLoading')}
            </Paragraph>
          </div>
        )}
        {contentError && (
          <div style={{ padding: 32, color: '#d93025' }}>
            {t('books.kindergarten.contentFailed')}: {contentError}
          </div>
        )}

        {content && chapterPicker && (
          <ChapterPicker
            content={content}
            onSelect={(index) => {
              stopCurrent();
              setActiveChapter(index);
            }}
            imageUrl={bookImageUrl}
          />
        )}

        {content && !chapterPicker && (
          <>
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <SpeakText
                  {...readProps(
                    'book-title',
                    content.title || selected.name || '',
                    'zh-CN',
                    voiceEntryAt(rowIndexes?.top, 'title'),
                  )}
                  style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.4 }}
                />
                {content.titleEn && (
                  <SpeakText
                    {...readProps(
                      'book-title-en',
                      content.titleEn,
                      'en-US',
                      voiceEntryAt(rowIndexes?.top, 'title'),
                    )}
                    style={{ fontSize: 14, fontStyle: 'italic', color: '#888' }}
                  />
                )}
                {content.description && (
                  <SpeakText
                    {...readProps(
                      'book-desc',
                      displayText(content.description),
                      'zh-CN',
                      voiceEntryAt(rowIndexes?.top, 'content'),
                    )}
                    style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                  />
                )}
                {content.descriptionEn && (
                  <SpeakText
                    {...readProps(
                      'book-desc-en',
                      displayText(content.descriptionEn),
                      'en-US',
                      voiceEntryAt(rowIndexes?.top, 'content'),
                    )}
                    style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                  />
                )}
              </div>
              <div style={{ flex: '0 0 280px', width: 280 }}>
                <ImageRow links={imageUrls(content.imageLink)} width={280} urlFor={bookImageUrl} />
              </div>
            </div>

            {(content.chapters?.length ?? 0) === 0 && (
              <Empty description={t('books.kindergarten.noContent')} />
            )}
            {visibleChapters.map(({ chapter, index: ci }) => {
              const chapterRow = rowIndexes?.chapters[ci];
              const chapterTitleEntry = voiceEntryAt(chapterRow?.top, 'title');
              const chapterContentEntry = voiceEntryAt(chapterRow?.top, 'content');
              const chapterTitleZh = chapter.title?.zh || chapter.title?.en || `Chapter ${ci + 1}`;
              return (
                <div
                  key={ci}
                  style={{
                    marginBottom: 16,
                    borderRadius: 12,
                    border: '1px solid #f0f0f0',
                    background: '#fff',
                    padding: '16px 0',
                  }}
                >
                  <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <SpeakText
                        {...readProps(
                          `${ci}-chapter-title`,
                          chapterTitleZh,
                          'zh-CN',
                          chapterTitleEntry,
                        )}
                        style={{ fontSize: 18, fontWeight: 700, color: '#222' }}
                      />
                      {chapter.title?.zh && chapter.title?.en && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-title-en`,
                            chapter.title.en,
                            'en-US',
                            chapterTitleEntry,
                          )}
                          style={{ fontSize: 12, color: '#999' }}
                        />
                      )}
                      {chapter.description && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-desc`,
                            displayText(chapter.description),
                            'zh-CN',
                            chapterContentEntry,
                          )}
                          style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                        />
                      )}
                      {chapter.descriptionEn && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-desc-en`,
                            displayText(chapter.descriptionEn),
                            'en-US',
                            chapterContentEntry,
                          )}
                          style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                        />
                      )}
                    </div>
                    <div style={{ flex: '0 0 280px', width: 280 }}>
                      <ImageRow
                        links={imageUrls(chapter.imageLink)}
                        width={280}
                        urlFor={bookImageUrl}
                      />
                    </div>
                  </div>
                  {chapter.content?.map((item, ii) => {
                    const zh = displayText(item.content?.zh);
                    const en = displayText(item.content?.en);
                    const titleKey = `${ci}-${ii}-title`;
                    const zhKey = `${ci}-${ii}-zh`;
                    const enKey = `${ci}-${ii}-en`;
                    const itemRow = rowIndexes?.chapters[ci]?.items[ii];
                    const itemTitleEntry = voiceEntryAt(itemRow, 'title');
                    const itemContentEntry = voiceEntryAt(itemRow, 'content');
                    const itemTitleZh = item.title?.zh || item.title?.en || '—';
                    return (
                      <div
                        key={ii}
                        style={{
                          display: 'flex',
                          gap: 16,
                          alignItems: 'flex-start',
                          padding: '14px 0',
                          borderTop: ii === 0 ? '1px solid #f0f0f0' : undefined,
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <SpeakText
                            {...readProps(titleKey, itemTitleZh, 'zh-CN', itemTitleEntry)}
                            style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                          />
                          {item.title?.zh && item.title?.en && (
                            <SpeakText
                              {...readProps(
                                `${titleKey}-en`,
                                item.title.en,
                                'en-US',
                                itemTitleEntry,
                              )}
                              style={{ fontSize: 12, color: '#999' }}
                            />
                          )}
                          {zh && (
                            <SpeakText
                              {...readProps(zhKey, zh, 'zh-CN', itemContentEntry)}
                              style={{
                                fontSize: 15,
                                lineHeight: 1.7,
                                color: '#333',
                                ...multilineStyle,
                              }}
                            />
                          )}
                          {en && (
                            <SpeakText
                              {...readProps(enKey, en, 'en-US', itemContentEntry)}
                              style={{
                                fontSize: 14,
                                lineHeight: 1.7,
                                color: '#666',
                                ...multilineStyle,
                              }}
                            />
                          )}
                        </div>
                        <div style={{ flex: '0 0 280px', width: 280 }}>
                          <ImageRow
                            links={imageUrls(item.content?.imageLink)}
                            width={280}
                            urlFor={bookImageUrl}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </>
        )}

        {chapterPicker && (
          <ChapterContentModal
            open={activeChapter !== null}
            chapter={modalChapter}
            chapterIndex={activeChapter ?? 0}
            theme={modalTheme}
            imageUrl={bookImageUrl}
            readProps={readProps}
            voiceEntryAt={voiceEntryAt}
            rowIndexes={rowIndexes}
            zhReadMode={zhReadMode}
            onToggleZhReadMode={toggleZhReadMode}
            onClose={() => {
              stopCurrent();
              setActiveChapter(null);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title level={3} style={{ marginBottom: 0 }}>
          {t('books.menu.kindergarten.title')}
        </Title>
        <Button
          size="small"
          loading={loading}
          onClick={() => void loadBooks()}
          title={t('books.kindergarten.refresh')}
        >
          🔄 {t('books.kindergarten.refresh')}
        </Button>
      </div>
      {loading && (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
          <Paragraph style={{ marginTop: 16, color: '#999' }}>
            {t('books.kindergarten.loading')}
          </Paragraph>
        </div>
      )}
      {error && (
        <div style={{ color: '#d93025', padding: 16 }}>
          {t('books.kindergarten.loadFailed')}: {error}
        </div>
      )}
      {!loading && !error && books.length === 0 && (
        <Empty description={t('books.kindergarten.empty')} />
      )}
      {!loading && !error && books.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 16,
            marginTop: 16,
          }}
        >
          {books.map((book, i) => (
            <Card
              key={book.contentLink || i}
              hoverable
              onClick={() => void openBook(book)}
              style={{ borderRadius: 12 }}
            >
              <div style={{ fontSize: 36, marginBottom: 8 }}>{book.icon || '📖'}</div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{book.name || book.contentLink}</div>
              <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{book.en || ''}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

KindergartenBooks.displayName = 'KindergartenBooks';

export default KindergartenBooks;
