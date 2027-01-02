// 单个 section 的自包含 HTML 导出：图片与 mp3 内嵌为 data URL，下载后可离线阅读与朗读。
import { displayText, type LocalText, type TopicNode } from './data';

export type AudioLang = 'zh' | 'yue' | 'en';

export interface AudioClip {
  /** 内嵌 mp3 的 data URL；缺失时留空，由浏览器 TTS 读 text */
  src?: string;
  text: string;
  lang: string;
}

export interface AudioSet {
  zh: AudioClip[];
  yue: AudioClip[];
  en: AudioClip[];
}

export interface SectionHtmlInput {
  /** section 自身标题（来自上一层卡片标题，如「你的外表」） */
  title: LocalText;
  /** section 自身简介（来自上一层卡片正文） */
  intro: LocalText;
  /** section 文件里的条目 */
  items: TopicNode[];
  /** 条目图片名 → dataUrl */
  images: Record<string, string>;
  /** section 自身与每个条目的三语朗读片段，与 items 一一对应 */
  sectionAudio: AudioSet;
  itemAudio: AudioSet[];
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function mimeFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0].toLowerCase();
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.m4a')) return 'audio/mp4';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.bmp')) return 'image/bmp';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

export async function fetchAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = await response.arrayBuffer();
  const headerMime = response.headers.get('content-type');
  const mime = headerMime && !headerMime.includes('octet-stream') ? headerMime : mimeFromUrl(url);
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(new Blob([buffer], { type: mime }));
  });
}

/** 依音频语种选择对应文字：粤语用繁体，普通话用简体，英文取 en。 */
export function audioLangText(value: LocalText, lang: AudioLang): string {
  if (lang === 'en') return displayText(value.en ?? '').trim();
  if (lang === 'yue') return displayText(value['zh-TW'] || value.zh || '').trim();
  return displayText(value.zh || value['zh-TW'] || '').trim();
}

export const AUDIO_SPEECH_LANG: Record<AudioLang, string> = {
  zh: 'zh-CN',
  yue: 'zh-HK',
  en: 'en-US',
};

const READ_BUTTONS = [
  { lang: 'zh', label: '🔊 普通话' },
  { lang: 'yue', label: '🔊 粵語' },
  { lang: 'en', label: '🔊 English' },
];

function reads(scope: string): string {
  return `<div class="reads">${READ_BUTTONS.map(
    (button) =>
      `<button type="button" class="speak" data-scope="${escapeHtml(scope)}" data-lang="${button.lang}">${button.label}</button>`,
  ).join('')}</div>`;
}

/** 生成单个 section 的独立 HTML 页面，中/繁/英三语正文、内嵌图片与三语朗读一并写入。 */
export function buildSectionHtml(input: SectionHtmlInput): string {
  const { title, intro, items, images, sectionAudio, itemAudio } = input;
  const zh = (value: LocalText, key: keyof LocalText) => displayText(value[key] ?? '').trim();
  const titleZh = zh(title, 'zh') || zh(title, 'zh-TW') || zh(title, 'en');
  const titleEn = zh(title, 'en');
  const introZh = zh(intro, 'zh') || zh(intro, 'zh-TW');
  const introTw = zh(intro, 'zh-TW');
  const introEn = zh(intro, 'en');

  const textBlock = (label: string, text: string, lang: string) =>
    text
      ? `<div class="text" data-lang="${lang}"><span class="tag">${escapeHtml(label)}</span><p>${escapeHtml(text).replace(/\n/g, '<br />')}</p></div>`
      : '';

  const audioMap: Record<string, AudioSet> = { section: sectionAudio };
  const body = items
    .map((item, index) => {
      const scope = String(index);
      audioMap[scope] = itemAudio[index] ?? { zh: [], yue: [], en: [] };
      const itemZh = zh(item.title, 'zh') || zh(item.title, 'zh-TW') || zh(item.title, 'en');
      const itemTw = zh(item.title, 'zh-TW');
      const itemEn = zh(item.title, 'en');
      const contentZh = zh(item.text, 'zh') || zh(item.text, 'zh-TW');
      const contentTw = zh(item.text, 'zh-TW');
      const contentEn = zh(item.text, 'en');
      const image = item.image ? images[item.image] : '';
      const heading = [itemZh, itemEn].filter(Boolean).map(escapeHtml).join(' · ') || String(index + 1);
      const subtitle =
        itemTw && itemTw !== itemZh ? `<p class="tw-title">${escapeHtml(itemTw)}</p>` : '';
      const paragraphs = [
        textBlock('简体', contentZh, 'zh'),
        textBlock('繁體', contentTw !== contentZh ? contentTw : '', 'tw'),
        textBlock('English', contentEn, 'en'),
      ].join('');
      return `<article class="card" data-scope="${scope}">
        <div class="body">
          <h2>${heading}</h2>${subtitle}
          ${reads(scope)}
          ${paragraphs || '<p class="empty">（无正文）</p>'}
        </div>
        ${image ? `<img class="img" src="${image}" alt="" />` : ''}
      </article>`;
    })
    .join('\n');

  const introHtml = [
    textBlock('简体', introZh, 'zh'),
    textBlock('繁體', introTw !== introZh ? introTw : '', 'tw'),
    textBlock('English', introEn, 'en'),
  ].join('');

  const serialized = JSON.stringify(audioMap).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(titleZh)}</title>
<style>
  :root { color-scheme: light; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f6f8fb; color: #1f2937; }
  .page { max-width: 980px; margin: 0 auto; padding: 18px 16px 48px; }
  header { padding: 24px 26px; border-radius: 16px; background: linear-gradient(120deg, #0f766e 0%, #0ea5e9 60%, #6366f1 100%); color: #fff; box-shadow: 0 10px 26px rgba(14, 165, 233, 0.18); }
  header h1 { margin: 0; font-size: 30px; }
  header .en { margin: 6px 0 0; font-size: 18px; opacity: 0.9; }
  .intro { margin: 18px 0 6px; padding: 16px 20px; border-radius: 14px; background: #fff; border: 1px solid #e2e8f0; }
  .count { margin: 16px 0 12px; color: #64748b; font-size: 14px; }
  .grid { display: grid; gap: 18px; }
  .card { display: flex; gap: 20px; align-items: flex-start; padding: 22px; border-radius: 18px; background: #fff; border: 1px solid #e2e8f0; box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06); }
  .body { flex: 1 1 auto; min-width: 0; }
  h2 { margin: 0; font-size: 24px; color: #0f172a; }
  .tw-title { margin: 4px 0 0; font-size: 19px; color: #475569; }
  .reads { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 4px; }
  header .reads { margin-bottom: 0; }
  .speak { border: 1px solid #99f6e4; background: #f0fdfa; color: #0f766e; border-radius: 99px; padding: 6px 14px; font: inherit; font-size: 14px; cursor: pointer; }
  header .speak { border-color: rgba(255, 255, 255, 0.5); background: rgba(255, 255, 255, 0.18); color: #fff; }
  .speak:hover { filter: brightness(0.96); }
  .speak.active { background: #fde68a; border-color: #f59e0b; color: #1f2937; }
  .text { margin-top: 12px; padding: 4px 8px; border-radius: 8px; }
  .text.speaking { background: #fef3c7; }
  .text .tag { display: inline-block; margin-bottom: 4px; padding: 1px 8px; border-radius: 99px; background: #f0fdfa; color: #0f766e; font-size: 12px; }
  .text p { margin: 0; font-size: 18px; line-height: 1.85; white-space: pre-line; }
  .text[data-lang="en"] p { font-size: 16px; color: #334155; }
  .img { flex: 0 0 320px; width: 320px; height: auto; border-radius: 12px; background: #f8fafc; }
  .empty { color: #94a3b8; }
  @media (max-width: 640px) { .card { flex-direction: column; } .img { flex-basis: auto; width: 100%; } header h1 { font-size: 24px; } }
</style>
</head>
<body>
<div class="page">
  <header><h1>${escapeHtml(titleZh)}</h1>${titleEn ? `<p class="en">${escapeHtml(titleEn)}</p>` : ''}${reads('section')}</header>
  ${introHtml ? `<section class="intro">${introHtml}</section>` : ''}
  <div class="count">${items.length} topics</div>
  <div class="grid">${body}</div>
</div>
<script>
(function () {
  var AUDIO = ${serialized};
  var LANG_CLASS = { zh: 'zh', yue: 'tw', en: 'en' };
  var audio = null;
  var activeBtn = null;
  var activeScope = null;
  var timer = null;

  function clearHighlight() {
    var blocks = activeScope ? document.querySelectorAll('[data-scope="' + activeScope + '"] .text.speaking, header .text.speaking') : [];
    for (var i = 0; i < blocks.length; i++) blocks[i].classList.remove('speaking');
    if (activeBtn) activeBtn.classList.remove('active');
    activeBtn = null;
    activeScope = null;
  }

  function stop() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (audio) {
      audio.onended = null; audio.onerror = null;
      try { audio.pause(); audio.currentTime = 0; } catch (e) {}
      audio = null;
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    clearHighlight();
  }

  function highlight(scope, lang) {
    var root = scope === 'section' ? null : document.querySelector('[data-scope="' + scope + '"]');
    var cls = LANG_CLASS[lang] || 'zh';
    var blocks = root ? root.querySelectorAll('.text[data-lang="' + cls + '"]') : document.querySelectorAll('.intro .text[data-lang="' + cls + '"]');
    for (var i = 0; i < blocks.length; i++) blocks[i].classList.add('speaking');
  }

  function play(scope, lang, btn) {
    if (activeBtn === btn) { stop(); return; }
    stop();
    var clips = (AUDIO[scope] && AUDIO[scope][lang]) || [];
    if (!clips.length) return;
    activeBtn = btn;
    activeScope = scope;
    btn.classList.add('active');
    highlight(scope, lang);
    var index = 0;
    function next() {
      if (activeBtn !== btn) return;
      if (index >= clips.length) { stop(); return; }
      var clip = clips[index++];
      function speakFallback() {
        if (activeBtn !== btn || !clip.text || !window.speechSynthesis) { next(); return; }
        timer = setTimeout(function () {
          if (activeBtn !== btn) return;
          var u = new SpeechSynthesisUtterance(clip.text);
          u.lang = clip.lang || 'zh-CN';
          u.rate = 0.95;
          u.onend = next; u.onerror = next;
          window.speechSynthesis.speak(u);
        }, 50);
      }
      if (clip.src) {
        var a = new Audio(clip.src);
        audio = a;
        a.onended = function () { if (audio === a) audio = null; next(); };
        a.onerror = function () { if (audio === a) audio = null; speakFallback(); };
        var p = a.play();
        if (p && typeof p.catch === 'function') p.catch(function () { if (audio === a) audio = null; speakFallback(); });
      } else {
        speakFallback();
      }
    }
    next();
  }

  document.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('.speak') : null;
    if (btn) play(btn.getAttribute('data-scope'), btn.getAttribute('data-lang'), btn);
  });
})();
</script>
</body>
</html>`;
}
