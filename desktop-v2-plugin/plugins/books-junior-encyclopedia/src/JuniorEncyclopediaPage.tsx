import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ContentApi, PluginLocale, PluginTranslate } from '../../../shared/pluginTypes';
import {
  audioSlug,
  audioUrl,
  cacheBust,
  displayText,
  imageCandidates,
  loadChildren,
  loadRoot,
  pickBilingual,
  pickLocalized,
  readSteps,
  type BookRoot,
  type LocalText,
  type ReadField,
  type ReadLang,
  type ReadStep,
  type TopicNode,
} from './data';
import {
  AUDIO_SPEECH_LANG,
  audioLangText,
  buildSectionHtml,
  fetchAsDataUrl,
  type AudioClip,
  type AudioLang,
  type AudioSet,
} from './exportHtml';
import './JuniorEncyclopediaPage.css';

interface Props {
  contentApi: ContentApi;
  t: PluginTranslate;
  locale: PluginLocale;
}

interface Level {
  crumb: string;
  section: string;
  nodes: TopicNode[];
  /** 该层 section 文件自身的标题，用于面包屑显示正确语种的章名 */
  pageTitle: LocalText;
}

/** 依句末标点与换行切句，保留分隔符，拼回去与原文字完全一致。 */
function sentenceRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (/[。！？!?；;\n]/.test(text[index])) {
      ranges.push({ start, end: index + 1 });
      start = index + 1;
    }
  }
  if (start < text.length) ranges.push({ start, end: text.length });
  return ranges;
}

/** mp3 没有句级时间轴：按各句字数占全文比例，把播放进度映射到句子。 */
function sentenceAtTime(ranges: Array<{ start: number; end: number }>, fraction: number): number {
  const total = ranges.reduce((sum, range) => sum + Math.max(1, range.end - range.start), 0);
  let target = Math.max(0, Math.min(1, fraction)) * total;
  for (let index = 0; index < ranges.length; index += 1) {
    target -= Math.max(1, ranges[index].end - ranges[index].start);
    if (target < 0) return index;
  }
  return Math.max(0, ranges.length - 1);
}

/** 浏览器朗读的 onboundary 给的是字元位置。 */
function sentenceAtChar(ranges: Array<{ start: number; end: number }>, charIndex: number): number {
  const index = ranges.findIndex((range) => charIndex < range.end);
  return index < 0 ? Math.max(0, ranges.length - 1) : index;
}

interface ReadingMark {
  /** 卡片 id，避免不同卡片的高亮互相串台 */
  id: string;
  field: ReadField;
  index: number;
}

const READ_LANGS: ReadLang[] = ['zh', 'yue', 'en'];

/** 为导出 HTML 收集一个节点的普通话/粤语/英文 mp3（标题与正文），缺失时留空由浏览器朗读兜底。 */
async function collectAudioSet(contentApi: ContentApi, node: TopicNode): Promise<AudioSet> {
  const slug = audioSlug(node);
  const build = async (lang: AudioLang): Promise<AudioClip[]> => {
    const speechLang = AUDIO_SPEECH_LANG[lang];
    const parts: Array<{ part: 'title' | 'content'; text: string }> = [
      { part: 'title', text: audioLangText(node.title, lang) },
      { part: 'content', text: audioLangText(node.text, lang) },
    ];
    return Promise.all(
      parts
        .filter(({ text }) => text)
        .map(async ({ part, text }): Promise<AudioClip> => {
          let src = '';
          if (slug) {
            try {
              src = await fetchAsDataUrl(audioUrl(contentApi, slug, part, lang));
            } catch {
              // 音频缺失：导出页内用浏览器 TTS 朗读 text
            }
          }
          return { src, text, lang: speechLang };
        }),
    );
  };
  const [zh, yue, en] = await Promise.all([build('zh'), build('yue'), build('en')]);
  return { zh, yue, en };
}

/** 把文字切成句子 span，正在读的那一句加高亮；其它字段原样保留。 */
function renderSentences(text: string, id: string, field: ReadField, reading: ReadingMark | null): ReactNode[] {
  const active = reading?.id === id && reading.field === field ? reading.index : -1;
  return sentenceRanges(text).map((range, index) => (
    <span key={index} className={index === active ? 'je-sentence je-sentence--active' : 'je-sentence'}>
      {text.slice(range.start, range.end)}
    </span>
  ));
}

/** 去掉「第一章 - 」／「Chapter 1 - 」这类编号，只留真正要找图的主题词。 */
function searchTerm(value: string): string {
  return value
    .trim()
    .replace(/^第[一二三四五六七八九十百零〇\d]+[章节部篇卷]\s*[-—–:：、.·]?\s*/u, '')
    .replace(/^chapter\s+\d+\s*[-—–:：、.·]?\s*/iu, '')
    .trim();
}

/** 与项目其它插件一致的 Bing 图片搜索；百分号转义用小写，和 cn.bing.com 的链接格式相同。 */
function bingImageUrl(query: string): string {
  const q = encodeURIComponent(query).replace(/%[0-9A-F]{2}/g, (part) => part.toLowerCase());
  return `https://cn.bing.com/images/search?q=${q}&form=HDRSC2&first=1`;
}

function Illustration({
  contentApi,
  image,
  alt,
  query,
  hint,
}: {
  contentApi: ContentApi;
  image: string;
  alt: string;
  query: string;
  hint: string;
}) {
  const urls = useMemo(() => imageCandidates(contentApi, image), [contentApi, image]);
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [image]);
  if (index >= urls.length) return null;
  const picture = (
    <img
      className="je-card__img"
      src={urls[index]}
      alt={alt}
      onError={() => setIndex((current) => current + 1)}
    />
  );
  if (!query) return picture;
  return (
    <a
      className="je-card__media"
      href={bingImageUrl(query)}
      target="_blank"
      rel="noopener noreferrer"
      title={hint}
    >
      {picture}
    </a>
  );
}

export function JuniorEncyclopediaPage({ contentApi, t, locale }: Props) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [error, setError] = useState('');
  const [levels, setLevels] = useState<Level[]>([]);
  /** 已展开的卡片 id；各层默认全部收起，只显示标题、隐藏正文 */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState('');
  const [notice, setNotice] = useState('');
  const [speaking, setSpeaking] = useState('');
  const [reading, setReading] = useState<ReadingMark | null>(null);
  const rootRef = useRef<BookRoot | null>(null);
  const tRef = useRef(t);
  const loadCtrl = useRef<AbortController | null>(null);
  const enterCtrl = useRef<AbortController | null>(null);
  const bustRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** 每次播放递增，旧序列的回调据此失效，避免切卡片时两段音频叠在一起。 */
  const runRef = useRef(0);
  tRef.current = t;

  const speechSupported =
    typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined';

  /** 停掉本地 mp3 与浏览器朗读，并让所有在途回调失效（不改 React 状态，可用于卸载清理）。 */
  const stopPlayback = useCallback(() => {
    runRef.current += 1;
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // 音频还没加载完也能安全停止
      }
    }
    window.speechSynthesis?.cancel();
  }, []);

  const stopRead = useCallback(() => {
    stopPlayback();
    setSpeaking('');
    setReading(null);
  }, [stopPlayback]);

  /** 本地 mp3 缺失或播放失败时的兜底，保证这一层仍能出声。 */
  const speakStep = useCallback(
    (step: ReadStep, done: () => void, isCurrent: () => boolean, onBoundary?: (charIndex: number) => void) => {
      if (!speechSupported || !step.text) {
        done();
        return;
      }
      // cancel() 后同一任务里立刻 speak() 会被 Chromium 静默吞掉，隔开一个 tick。
      window.setTimeout(() => {
        if (!isCurrent()) return;
        const synth = window.speechSynthesis;
        if (synth.paused) synth.resume();
        const utterance = new SpeechSynthesisUtterance(step.text);
        utterance.lang = step.lang;
        utterance.rate = 0.95;
        utterance.onend = done;
        utterance.onerror = done;
        utterance.onboundary = (event) => {
          if (isCurrent()) onBoundary?.(Number(event.charIndex) || 0);
        };
        synth.speak(utterance);
      }, 50);
    },
    [speechSupported],
  );

  /** 依次播放卡片标题与正文的本地 mp3；失败的那一段才改用浏览器朗读。 */
  const toggleRead = useCallback(
    (key: string, steps: ReadStep[], id: string) => {
      if (steps.length === 0) return;
      if (speaking === key) {
        stopRead();
        return;
      }
      stopRead();
      const token = ++runRef.current;
      const isCurrent = () => token === runRef.current;
      setSpeaking(key);
      const mark = (field: ReadField, sentence: number) => {
        if (!isCurrent()) return;
        setReading((current) =>
          current && current.id === id && current.field === field && current.index === sentence
            ? current
            : { id, field, index: sentence },
        );
      };
      let index = 0;
      const advance = () => {
        if (token !== runRef.current) return;
        if (index >= steps.length) {
          setSpeaking((current) => (current === key ? '' : current));
          setReading((current) => (current?.id === id ? null : current));
          return;
        }
        const step = steps[index++];
        const ranges = sentenceRanges(step.text);
        mark(step.field, 0);
        const done = () => advance();
        const boundary = (charIndex: number) => mark(step.field, sentenceAtChar(ranges, charIndex));
        if (!step.url) {
          speakStep(step, done, isCurrent, boundary);
          return;
        }
        const audio = new Audio(cacheBust(step.url));
        audioRef.current = audio;
        let settled = false;
        const fallback = () => {
          if (settled || token !== runRef.current) return;
          settled = true;
          if (audioRef.current === audio) audioRef.current = null;
          speakStep(step, done, isCurrent, boundary);
        };
        audio.onended = () => {
          if (settled || token !== runRef.current) return;
          settled = true;
          if (audioRef.current === audio) audioRef.current = null;
          done();
        };
        audio.onerror = fallback;
        // 本地 mp3 没有句级时间轴，按字数比例把播放进度映射到句子。
        audio.ontimeupdate = () => {
          if (settled || token !== runRef.current) return;
          const duration = audio.duration;
          if (!Number.isFinite(duration) || duration <= 0) return;
          mark(step.field, sentenceAtTime(ranges, audio.currentTime / duration));
        };
        const playing = audio.play();
        if (playing && typeof playing.catch === 'function') void playing.catch(fallback);
      };
      advance();
    },
    [speaking, speakStep, stopRead],
  );

  const load = useCallback(
    async (bust: boolean) => {
      loadCtrl.current?.abort();
      enterCtrl.current?.abort();
      const controller = new AbortController();
      loadCtrl.current = controller;
      bustRef.current = bust;
      setStatus('loading');
      setError('');
      setNotice('');
      setLevels([]);
      setExpanded(new Set());
      setBusy(false);
      try {
        const data = await loadRoot(contentApi, controller.signal, bust);
        if (controller.signal.aborted) return;
        if (!data) {
          setError(tRef.current('je.notFound'));
          setStatus('failed');
          return;
        }
        rootRef.current = data;
        setLevels([{ crumb: '', section: '', nodes: data.nodes, pageTitle: data.title }]);
        setStatus('ready');
      } catch {
        if (controller.signal.aborted) return;
        setError(tRef.current('je.loadFailed'));
        setStatus('failed');
      }
    },
    [contentApi],
  );

  useEffect(() => {
    void load(false);
    return () => {
      loadCtrl.current?.abort();
      enterCtrl.current?.abort();
      stopPlayback();
    };
  }, [load, stopPlayback]);

  const seen = useMemo(
    () => new Set(levels.map((level) => level.section).filter(Boolean)),
    [levels],
  );

  const enter = useCallback(
    async (node: TopicNode) => {
      if (!node.hasChildren || !node.section || busy || seen.has(node.section)) return;
      const controller = new AbortController();
      enterCtrl.current = controller;
      setBusy(true);
      try {
        const page = await loadChildren(contentApi, node, seen, controller.signal, bustRef.current);
        if (controller.signal.aborted) return;
        setLevels((current) => [
          ...current,
          {
            crumb: pickLocalized(node.title, locale).text,
            section: node.section,
            nodes: page.nodes,
            pageTitle: page.title,
          },
        ]);
      } catch {
        if (!controller.signal.aborted) setError(tRef.current('je.loadFailed'));
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [busy, contentApi, locale, seen],
  );

  /** 导出第二层某个 section 的自包含 HTML（含该节所有条目的中繁英正文与内嵌图片）。 */
  const downloadSection = async (node: TopicNode) => {
    const key = node.section;
    if (!key || exporting || busy) return;
    setExporting(key);
    setError('');
    setNotice('');
    try {
      const page = await loadChildren(contentApi, node, seen, undefined, bustRef.current);
      const images: Record<string, string> = {};
      const names = [...new Set(page.nodes.map((item) => item.image).filter(Boolean))];
      await Promise.all(
        names.map(async (name) => {
          for (const url of imageCandidates(contentApi, name)) {
            try {
              images[name] = await fetchAsDataUrl(url);
              return;
            } catch {
              // 试下一个候选路径
            }
          }
        }),
      );
      const [sectionAudio, itemAudio] = await Promise.all([
        collectAudioSet(contentApi, node),
        Promise.all(page.nodes.map((item) => collectAudioSet(contentApi, item))),
      ]);
      const html = buildSectionHtml({
        title: node.title,
        intro: node.text,
        items: page.nodes,
        images,
        sectionAudio,
        itemAudio,
      });
      const base = (pickLocalized(node.title, locale).text || key.replace(/\.json$/i, ''))
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .trim() || 'section';
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${base}.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`${t('je.downloadDone')}: ${base}.html · ${page.nodes.length}`);
    } catch (reason) {
      setError(`${t('je.downloadFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setExporting('');
    }
  };

  const toggleFold = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  if (status === 'loading') {
    return <div className="je"><div className="je-state">{t('je.loading')}</div></div>;
  }
  if (status === 'failed') {
    return (
      <div className="je">
        <div className="je-state je-state--error">
          <span>{error}</span>
          <button type="button" className="je-btn" onClick={() => { stopRead(); void load(true); }}>
            {t('je.refresh')}
          </button>
        </div>
      </div>
    );
  }

  const current = levels[levels.length - 1];
  const cardIds = current.nodes.map((node, index) => `${levels.length}-${index}-${node.section}`);
  const allExpanded = cardIds.length > 0 && cardIds.every((key) => expanded.has(key));
  const toggleAll = () => setExpanded(allExpanded ? new Set() : new Set(cardIds));
  // 图片搜索的备援主题词：当前这一层的标题（卡片没标题时才用）。
  const currentTitle = pickLocalized(current.pageTitle, locale).text || current.crumb;
  return (
    <div className="je">
      <div className="je-bar">
        <nav className="je-crumbs">
          {levels.map((level, index) => (
            <span key={`${index}-${level.section}`} className="je-crumbs__item">
              {index > 0 && <span className="je-crumbs__sep">/</span>}
              <button
                type="button"
                className={index === levels.length - 1 ? 'je-crumb je-crumb--active' : 'je-crumb'}
                onClick={() => {
                  stopRead();
                  setLevels(levels.slice(0, index + 1));
                }}
              >
                {index === 0
                  ? t('je.root')
                  : pickLocalized(level.pageTitle, locale).text || level.crumb || t('je.root')}
              </button>
            </span>
          ))}
        </nav>
        <div className="je-bar__right">
          <span className="je-count">{current.nodes.length} {t('je.unit')}</span>
          {cardIds.length > 0 && (
            <button type="button" className="je-btn" onClick={toggleAll}>
              {allExpanded ? t('je.collapseAll') : t('je.expandAll')}
            </button>
          )}
          <button type="button" className="je-btn" onClick={() => { stopRead(); void load(true); }}>
            {t('je.refresh')}
          </button>
        </div>
      </div>

      {levels.length > 1 && (
        <button
          type="button"
          className="je-back"
          onClick={() => {
            stopRead();
            setLevels(levels.slice(0, -1));
          }}
        >
          {t('je.back')}
        </button>
      )}

      {error && <div className="je-state je-state--error">{error}</div>}
      {notice && <div className="je-state je-state--notice">{notice}</div>}
      {busy && <div className="je-state">{t('je.loading')}</div>}

      {current.nodes.length === 0 && !busy ? (
        <div className="je-state">{t('je.sectionEmpty')}</div>
      ) : (
        <div className="je-grid">
          {current.nodes.map((node, index) => {
            const titles = pickBilingual(node.title, locale);
            const texts = pickBilingual(node.text, locale);
            const title = titles.chinese.text.trim();
            const titleEn = titles.english.text.trim();
            const body = displayText(texts.chinese.text).trim();
            const bodyEn = displayText(texts.english.text).trim();
            const id = `${levels.length}-${index}-${node.section}`;
            const slug = audioSlug(node);
            const folded = !expanded.has(id);
            return (
              <article className={folded ? 'je-card je-card--folded' : 'je-card'} key={id}>
                <div className="je-card__body">
                  <div className="je-card__top">
                    <button
                      type="button"
                      className="je-card__toggle"
                      aria-expanded={!folded}
                      title={folded ? t('je.expand') : t('je.collapse')}
                      onClick={() => toggleFold(id)}
                    >
                      <span className="je-card__chevron" aria-hidden="true">{folded ? '▸' : '▾'}</span>
                      <span className="je-card__heading">
                        {title && <h3 className="je-card__title">{renderSentences(title, id, 'title', reading)}</h3>}
                        {titleEn && <p className="je-card__title-en">{renderSentences(titleEn, id, 'titleEn', reading)}</p>}
                        {!title && !titleEn && <h3 className="je-card__title">{node.section}</h3>}
                      </span>
                    </button>
                    <div className="je-card__reads">
                      {READ_LANGS.map((lang) => {
                        const key = `${id}-${lang}`;
                        const steps = readSteps(contentApi, node, slug, lang, locale);
                        const label = lang === 'zh' ? 'je.readZh' : lang === 'yue' ? 'je.readYue' : 'je.readEn';
                        return (
                          <button
                            key={lang}
                            type="button"
                            className="je-btn je-btn--speak"
                            disabled={steps.length === 0}
                            onClick={() => toggleRead(key, steps, id)}
                            title={speaking === key ? t('je.reading') : t(label)}
                          >
                            {speaking === key ? '⏹' : '🔊'} {speaking === key ? t('je.reading') : t(label)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {!folded && body && <p className="je-card__text">{renderSentences(body, id, 'content', reading)}</p>}
                  {!folded && bodyEn && <p className="je-card__text je-card__text--en">{renderSentences(bodyEn, id, 'contentEn', reading)}</p>}
                  {node.hasChildren && (
                    <div className="je-card__actions">
                      <button
                        type="button"
                        className="je-btn je-btn--enter"
                        disabled={busy || seen.has(node.section)}
                        onClick={() => void enter(node)}
                      >
                        {t('je.enter')} →
                      </button>
                      {levels.length === 2 && (
                        <button
                          type="button"
                          className="je-btn je-btn--download"
                          disabled={busy || exporting === node.section}
                          onClick={() => void downloadSection(node)}
                        >
                          {exporting === node.section ? t('je.downloading') : t('je.downloadHtml')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {!folded && (
                  <Illustration
                    contentApi={contentApi}
                    image={node.image}
                    alt={title || titleEn || t('je.imageAlt')}
                    query={searchTerm(title || titleEn || currentTitle)}
                    hint={t('je.imageSearch')}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
