// 单文件 HTML 导出：图片和 mp3 通过 fetch 转 data URL 内嵌，下载后可离线阅读。

export type AudioSet = { zh?: string; en?: string; yue?: string };
export type ReadText = { zh: string; en: string; audio: AudioSet };
export type ExportItem = {
  title: ReadText;
  content: ReadText & { images: string[] };
};
export type ExportChapter = {
  title: ReadText;
  description: ReadText;
  images: string[];
  items: ExportItem[];
};

export function mimeFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0].toLowerCase();
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.m4a')) return 'audio/mp4';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

export function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = await response.arrayBuffer();
  const headerMime = response.headers.get('content-type');
  const mime = headerMime && !headerMime.includes('octet-stream') ? headerMime : mimeFromUrl(url);
  return readBlobAsDataUrl(new Blob([buffer], { type: mime }));
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildKindergartenBookHtml(payload: {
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
