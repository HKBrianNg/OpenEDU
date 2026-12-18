// 导出单文件 HTML：词表数据内联，样式与交互内联，音图走绝对 CDN 地址。
// 下载后不依赖 OpenEDU 平台，浏览器直接打开即可使用（离线时音图不可用，文字与流程正常）。

import type { PluginLocale } from '../../../shared/pluginTypes';
import type { VocabularyWord } from './data';
import type { Translate } from './i18n';

const CDN_ROOT = 'https://cdn.jsdelivr.net/gh/HKBrianNg/img-library@main/openEDU';

/** dev 的 http://localhost/data/... 与相对地址在导出页里都不可用，统一换成 CDN 绝对地址。 */
function absoluteUrl(url: string | undefined): string {
  if (!url) return '';
  const devMatch = url.match(/^https?:\/\/[^/]+\/data\/(.+)$/i);
  if (devMatch) return `${CDN_ROOT}/${devMatch[1]}`;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return `${CDN_ROOT}/${url.replace(/^\/+/, '').replace(/^data\//, '')}`;
}

export interface ExportLabels {
  [key: string]: string;
}

// 导出页不依赖平台 t()，所有界面文字在生成时按当前语言写进 payload。
const EXPORT_LABEL_KEYS: Record<string, string> = {
  zhVoiceLabel: 'vocab.zhVoiceLabel',
  zhVoiceMandarin: 'vocab.zhVoiceMandarin',
  zhVoiceCantonese: 'vocab.zhVoiceCantonese',
  zhVoiceMute: 'vocab.zhVoiceMute',
  statusLabel: 'vocab.statusLabel',
  statusAll: 'vocab.statusAll',
  learned: 'vocab.learned',
  unlearned: 'vocab.unlearned',
  showChinese: 'vocab.showChinese',
  blurChinese: 'vocab.blurChinese',
  learnStart: 'vocab.learnStart',
  learnHint: 'vocab.learnHint',
  learnInput: 'vocab.learnInput',
  learnCheck: 'vocab.learnCheck',
  learnReplay: 'vocab.learnReplay',
  learnPause: 'vocab.learnPause',
  learnResume: 'vocab.learnResume',
  learnEnd: 'vocab.learnEnd',
  learnCard: 'vocab.learnCard',
  learnPaused: 'vocab.learnPaused',
  learnCorrect: 'vocab.learnCorrect',
  learnWrong: 'vocab.learnWrong',
  learnDone: 'vocab.learnDone',
  learnReading: 'vocab.learnReading',
  wordCount: 'vocab.wordCount',
  imageSearchHint: 'vocab.imageSearchHint',
  hint: 'vocab.hint',
  markLearned: 'vocab.markLearned',
  markUnlearned: 'vocab.markUnlearned',
};

export function collectExportLabels(t: Translate): ExportLabels {
  const labels: ExportLabels = {};
  Object.keys(EXPORT_LABEL_KEYS).forEach((key) => {
    labels[key] = t(EXPORT_LABEL_KEYS[key]);
  });
  return labels;
}

export interface VocabularyExportPayload {
  title: string;
  scope: string;
  locale: PluginLocale;
  words: VocabularyWord[];
  labels: ExportLabels;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildVocabularyHtml(payload: VocabularyExportPayload): string {
  const words = payload.words.map((word) => ({
    key: word.key,
    en: word.en,
    zh: word.zh,
    group: word.group,
    audioUrlEn: absoluteUrl(word.audioUrlEn),
    audioUrlZh: absoluteUrl(word.audioUrlZh),
    audioUrlYue: absoluteUrl(word.audioUrlYue),
    thumb: absoluteUrl(word.thumb),
    image: absoluteUrl(word.image),
  }));
  const serialized = JSON.stringify({ ...payload, words }).replace(/</g, '\\u003c');

  // 内嵌脚本一律用字符串拼接，不写模板字面量，避免与外层模板字符串冲突。
  return `<!doctype html>
<html lang="${escapeHtml(payload.locale)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(payload.title)}</title>
<style>
  :root { color-scheme: light; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f7f8fa; color: #222; }
  .page { max-width: 1080px; margin: 0 auto; padding: 20px 18px 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .sub { color: #888; font-size: 13px; margin-bottom: 14px; }
  .bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 14px; background: #fff; border: 1px solid #eee; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,.04); margin-bottom: 12px; }
  .bar label { font-size: 13px; color: #666; }
  button, select, input { font-family: inherit; font-size: 13px; padding: 6px 12px; border: 1px solid #d9d9d9; border-radius: 8px; background: #fff; color: #333; cursor: pointer; }
  button:disabled, select:disabled, input:disabled { opacity: .55; cursor: default; }
  .primary { background: #ff4d4f; border: 1px solid #ff4d4f; color: #fff; }
  .on { background: #ff4d4f; border: 1px solid #ff4d4f; color: #fff; }
  .hint { color: #999; font-size: 12px; }
  .msg { font-size: 13px; }
  .ok { color: #389e0d; }
  .bad { color: #cf1322; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
  .card { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; background: #fff; border: 1px solid #eee; border-radius: 10px; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
  .card.hi { border: 2px solid #ff4d4f; background: #fff7f6; box-shadow: 0 0 0 3px rgba(255,77,79,.15); }
  .card.done { opacity: .55; }
  .card img { width: 100%; height: 108px; object-fit: cover; border-radius: 8px; background: #f7f8fa; cursor: pointer; }
  .en { border: 0; background: transparent; padding: 0; font-family: inherit; text-align: left; font-size: 18px; font-weight: 600; color: #222; cursor: pointer; }
  .zh { border: 0; background: transparent; padding: 0; font-family: inherit; text-align: left; font-size: 14px; color: #666; cursor: pointer; user-select: none; transition: filter .18s ease; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 2px; }
  .tag { font-size: 11px; color: #aaa; background: #f7f8fa; border-radius: 4px; padding: 1px 6px; }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid #e0e0e0; background: #f7f8fa; color: #aaa; cursor: pointer; flex-shrink: 0; }
  .badge.learned { border: 1px solid #b7eb8f; background: #f6ffed; color: #389e0d; }
  .count { margin-left: auto; color: #888; font-size: 13px; }
</style>
</head>
<body>
<div class="page">
  <h1 id="title"></h1>
  <div class="sub" id="sub"></div>
  <div class="bar" id="bar"></div>
  <div class="cards" id="cards"></div>
</div>
<script id="payload" type="application/json">${serialized}</script>
<script>
(function () {
  var D = JSON.parse(document.getElementById('payload').textContent);
  var L = D.labels;
  var WORDS = D.words;
  var KEY = 'openedu-vocabulary-standalone-progress.v1';
  var GAP = 160;
  var stored = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { stored = {}; }

  var state = { zhMode: 'zh', status: 'all', blurred: false, learning: false, paused: false, seqLocked: false, index: 0, words: [], answer: '', feedback: null, seq: 0, handle: null, gap: null, watchdog: null };
  var bar = document.getElementById('bar');
  var cardsEl = document.getElementById('cards');
  document.getElementById('title').textContent = D.title;
  document.getElementById('sub').textContent = D.scope;

  function isLearned(w) { return stored[w.key] === 'mastered'; }
  function setLearned(w, on) { stored[w.key] = on ? 'mastered' : 'pending'; try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch (e) {} }
  function visible() {
    return WORDS.filter(function (w) {
      if (state.status === 'learned' && !isLearned(w)) return false;
      if (state.status === 'unlearned' && isLearned(w)) return false;
      return true;
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function cancelPlay() {
    state.seq += 1;
    if (state.handle) { state.handle.cancel(); state.handle = null; }
    if (state.gap) { clearTimeout(state.gap); state.gap = null; }
    if (state.watchdog) { clearTimeout(state.watchdog); state.watchdog = null; }
  }
  function playPart(w, lang, after) {
    var seq = state.seq;
    var url = lang === 'en' ? w.audioUrlEn : lang === 'yue' ? w.audioUrlYue : w.audioUrlZh;
    var text = lang === 'en' ? w.en : w.zh;
    var voice = lang === 'en' ? 'en-US' : lang === 'yue' ? 'zh-HK' : 'zh-CN';
    if (!text) { after(); return; }
    var finish = function () { if (seq === state.seq) after(); };
    if (!url) { tts(text, voice, finish); return; }
    var audio = new Audio(url);
    audio.onerror = function () { tts(text, voice, finish); };
    audio.onended = finish;
    state.handle = { cancel: function () { audio.pause(); audio.removeAttribute('src'); audio.load(); } };
    var p = audio.play();
    if (p && p.catch) p.catch(function () { tts(text, voice, finish); });
  }
  function tts(text, lang, done) {
    if (!('speechSynthesis' in window) || !window.SpeechSynthesisUtterance) { done(); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
      state.handle = { cancel: function () { window.speechSynthesis.cancel(); } };
    } catch (e) { done(); }
  }
  function speakWord(w, done) {
    cancelPlay();
    var seq = state.seq;
    var finished = false;
    var finish = function () {
      if (finished) return;
      finished = true;
      if (state.watchdog) { clearTimeout(state.watchdog); state.watchdog = null; }
      if (seq === state.seq && done) done();
    };
    // 音档或语音引擎都没有回呼时兜底解锁输入，避免学习流程卡住。
    state.watchdog = setTimeout(finish, 6000);
    playPart(w, 'en', function () {
      if (state.zhMode === 'mute') { finish(); return; }
      state.gap = setTimeout(function () { playPart(w, state.zhMode, finish); }, GAP);
    });
  }

  function openBing(w) {
    var q = (w.zh || w.en || '').trim();
    if (!q) return;
    window.open('https://www.bing.com/images/search?q=' + encodeURIComponent(q) + '&form=HDRSC2&first=1', '_blank', 'noopener,noreferrer');
  }
  function imageError(el, fallback) {
    if (fallback && !el.dataset.fellBack) { el.dataset.fellBack = '1'; el.src = fallback; return; }
    el.style.display = 'none';
  }

  function renderBar() {
    var learned = visible().filter(isLearned).length;
    bar.innerHTML = '';
    function add(tag, attrs, text) {
      var el = document.createElement(tag);
      Object.keys(attrs || {}).forEach(function (k) { if (k === 'style') el.style.cssText = attrs[k]; else el[k] = attrs[k]; });
      if (text != null) el.textContent = text;
      bar.appendChild(el);
      return el;
    }
    add('label', {}, L.zhVoiceLabel);
    var voice = add('select', { id: 'voice' });
    [['zh', L.zhVoiceMandarin], ['yue', L.zhVoiceCantonese], ['mute', L.zhVoiceMute]].forEach(function (o) {
      var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; voice.appendChild(op);
    });
    voice.value = state.zhMode;
    voice.disabled = state.learning;
    voice.onchange = function () { state.zhMode = voice.value; };
    add('label', {}, L.statusLabel);
    var status = add('select', { id: 'status' });
    [['all', L.statusAll], ['learned', L.learned], ['unlearned', L.unlearned]].forEach(function (o) {
      var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; status.appendChild(op);
    });
    status.value = state.status;
    status.disabled = state.learning;
    status.onchange = function () {
      state.status = status.value; state.learning = false; state.paused = false; state.seqLocked = false;
      state.words = []; state.index = 0; state.answer = ''; state.feedback = null;
      cancelPlay(); render();
    };
    var blur = add('button', { type: 'button', className: state.blurred ? 'on' : '' }, state.blurred ? L.showChinese : L.blurChinese);
    blur.onclick = function () { state.blurred = !state.blurred; render(); focusInput(); };
    if (!state.learning) {
      var start = add('button', { type: 'button', className: 'primary' }, L.learnStart);
      start.disabled = visible().length === 0;
      start.onclick = startLearning;
      add('span', { className: 'hint' }, L.learnHint);
    } else {
      var input = add('input', { id: 'answer', type: 'text', placeholder: L.learnInput });
      input.value = state.answer;
      input.disabled = state.paused || state.seqLocked;
      input.oninput = function () { state.answer = input.value; if (state.feedback === 'wrong') state.feedback = null; };
      input.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); checkAnswer(); } };
      var check = add('button', { type: 'button', className: 'primary' }, L.learnCheck);
      check.disabled = state.paused || state.seqLocked;
      check.onclick = checkAnswer;
      var replay = add('button', { type: 'button' }, L.learnReplay);
      replay.disabled = state.paused || state.seqLocked;
      replay.onclick = function () { var w = state.words[state.index]; if (w) speakWord(w, release); };
      var pause = add('button', { type: 'button' }, state.paused ? L.learnResume : L.learnPause);
      pause.onclick = function () {
        if (state.paused) { state.paused = false; renderBar(); readCurrent(); }
        else { cancelPlay(); state.paused = true; renderBar(); }
      };
      var end = add('button', { type: 'button' }, L.learnEnd);
      end.onclick = endLearning;
      add('span', { className: 'count' }, L.learnCard + ' ' + (state.index + 1) + ' / ' + state.words.length);
      if (state.paused) add('span', { className: 'msg' }, L.learnPaused);
      if (state.seqLocked && !state.paused) add('span', { className: 'msg' }, L.learnReading);
      if (state.feedback) add('span', { className: 'msg ' + (state.feedback === 'correct' ? 'ok' : 'bad') }, state.feedback === 'correct' ? L.learnCorrect : L.learnWrong);
    }
    add('span', { className: 'count' }, L.wordCount + ' ' + visible().length + ' · ' + L.learned + ' ' + learned + ' · ' + L.unlearned + ' ' + (visible().length - learned));
  }

  function render() {
    renderBar();
    var list = visible();
    cardsEl.innerHTML = '';
    var current = state.learning ? state.words[state.index] : null;
    var hi = current ? list.findIndex(function (w) { return w.key === current.key; }) : -1;
    list.forEach(function (w, i) {
      var card = document.createElement('div');
      card.className = 'card' + (i === hi ? ' hi' : '') + (state.learning && hi >= 0 && i < hi ? ' done' : '');
      if (w.thumb) {
        var img = document.createElement('img');
        img.src = w.thumb; img.alt = w.en || w.zh; img.loading = 'lazy';
        img.title = L.imageSearchHint;
        img.onclick = function () { openBing(w); focusInput(); };
        img.onerror = function () { imageError(img, w.image); };
        card.appendChild(img);
      }
      var en = document.createElement('button');
      en.type = 'button'; en.className = 'en'; en.textContent = w.en || w.zh; en.title = L.hint;
      en.onclick = function () { speakWord(w, null); focusInput(); };
      card.appendChild(en);
      var zh = document.createElement('button');
      zh.type = 'button'; zh.className = 'zh'; zh.textContent = w.zh || '—'; zh.title = L.hint;
      if (state.blurred) zh.style.filter = 'blur(5px)';
      zh.onclick = function () { if (state.zhMode !== 'mute') speakWord({ en: '', zh: w.zh, audioUrlEn: '', audioUrlZh: w.audioUrlZh, audioUrlYue: w.audioUrlYue }, null); focusInput(); };
      card.appendChild(zh);
      var row = document.createElement('div'); row.className = 'row';
      var tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = w.group || '';
      row.appendChild(tag);
      var learned = isLearned(w);
      var badge = document.createElement('button');
      badge.type = 'button'; badge.className = 'badge' + (learned ? ' learned' : '');
      badge.textContent = learned ? '✓ ' + L.learned : '○ ' + L.unlearned;
      badge.title = learned ? L.markUnlearned : L.markLearned;
      badge.onclick = function () { setLearned(w, !isLearned(w)); render(); focusInput(); };
      row.appendChild(badge);
      card.appendChild(row);
      cardsEl.appendChild(card);
    });
    if (current) {
      var el = cardsEl.children[hi];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    focusInput();
  }

  function focusInput() {
    var el = document.getElementById('answer');
    if (el && !el.disabled && document.activeElement !== el) el.focus({ preventScroll: true });
  }
  function lock(on) { state.seqLocked = on; renderBar(); focusInput(); }
  function release() { if (state.learning && !state.paused) lock(false); }
  function readCurrent() {
    var w = state.words[state.index];
    if (!w) { endLearning(); return; }
    lock(true);
    speakWord(w, release);
  }
  function startLearning() {
    cancelPlay();
    state.words = visible().slice();
    state.index = 0;
    state.learning = true;
    state.paused = false;
    state.answer = '';
    state.feedback = null;
    state.seqLocked = false;
    render();
    readCurrent();
  }
  function endLearning() {
    cancelPlay();
    state.learning = false;
    state.paused = false;
    state.seqLocked = false;
    state.words = [];
    state.index = 0;
    state.answer = '';
    state.feedback = null;
    render();
  }
  function checkAnswer() {
    if (!state.learning || state.paused || state.seqLocked) return;
    var el = document.getElementById('answer');
    var w = state.words[state.index];
    if (!w || !el) return;
    var value = el.value;
    var norm = function (s) { return s.trim().toLowerCase().replace(/\\s+/g, ' '); };
    if (!norm(value)) return;
    if (norm(value) === norm(w.en)) {
      state.answer = '';
      state.feedback = 'correct';
      state.index += 1;
      if (state.index >= state.words.length) { state.feedback = null; endLearning(); document.getElementById('sub').textContent = D.scope + ' · ' + L.learnDone; return; }
      render();
      readCurrent();
    } else {
      state.feedback = 'wrong';
      renderBar();
      focusInput();
    }
  }
  render();
})();
</script>
</body>
</html>`;
}

export function downloadVocabularyHtml(html: string, fileName: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
