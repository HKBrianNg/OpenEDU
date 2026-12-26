import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentApi, PluginLocale, PluginTranslate } from '../../../shared/pluginTypes';
import {
  audioSlug,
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
  type ReadLang,
  type ReadStep,
  type TopicNode,
} from './data';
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

const READ_LANGS: ReadLang[] = ['zh', 'yue', 'en'];

function Illustration({ contentApi, image, alt }: { contentApi: ContentApi; image: string; alt: string }) {
  const urls = useMemo(() => imageCandidates(contentApi, image), [contentApi, image]);
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [image]);
  if (index >= urls.length) return null;
  return (
    <img
      className="je-card__img"
      src={urls[index]}
      alt={alt}
      onError={() => setIndex((current) => current + 1)}
    />
  );
}

export function JuniorEncyclopediaPage({ contentApi, t, locale }: Props) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [error, setError] = useState('');
  const [levels, setLevels] = useState<Level[]>([]);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState('');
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
  }, [stopPlayback]);

  /** 本地 mp3 缺失或播放失败时的兜底，保证这一层仍能出声。 */
  const speakStep = useCallback(
    (step: ReadStep, done: () => void, isCurrent: () => boolean) => {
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
        synth.speak(utterance);
      }, 50);
    },
    [speechSupported],
  );

  /** 依次播放卡片标题与正文的本地 mp3；失败的那一段才改用浏览器朗读。 */
  const toggleRead = useCallback(
    (key: string, steps: ReadStep[]) => {
      if (steps.length === 0) return;
      if (speaking === key) {
        stopRead();
        return;
      }
      stopRead();
      const token = ++runRef.current;
      const isCurrent = () => token === runRef.current;
      setSpeaking(key);
      let index = 0;
      const advance = () => {
        if (token !== runRef.current) return;
        if (index >= steps.length) {
          setSpeaking((current) => (current === key ? '' : current));
          return;
        }
        const step = steps[index++];
        const done = () => advance();
        if (!step.url) {
          speakStep(step, done, isCurrent);
          return;
        }
        const audio = new Audio(cacheBust(step.url));
        audioRef.current = audio;
        let settled = false;
        const fallback = () => {
          if (settled || token !== runRef.current) return;
          settled = true;
          if (audioRef.current === audio) audioRef.current = null;
          speakStep(step, done, isCurrent);
        };
        audio.onended = () => {
          if (settled || token !== runRef.current) return;
          settled = true;
          if (audioRef.current === audio) audioRef.current = null;
          done();
        };
        audio.onerror = fallback;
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
      setLevels([]);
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
      if (!node.section || busy || seen.has(node.section)) return;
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
      {busy && <div className="je-state">{t('je.loading')}</div>}

      {current.nodes.length === 0 && !busy ? (
        <div className="je-state">{t('je.sectionEmpty')}</div>
      ) : (
        <div className="je-grid">
          {current.nodes.map((node, index) => {
            const titles = pickBilingual(node.title, locale);
            const texts = pickBilingual(node.text, locale);
            const title = titles.chinese.text;
            const titleEn = titles.english.text;
            const body = displayText(texts.chinese.text);
            const bodyEn = displayText(texts.english.text);
            const id = `${levels.length}-${index}-${node.section}`;
            const slug = audioSlug(node);
            return (
              <article className="je-card" key={id}>
                <div className="je-card__body">
                  {(title || titleEn) && (
                    <div className="je-card__heading">
                      {title && <h3 className="je-card__title">{title}</h3>}
                      {titleEn && <p className="je-card__title-en">{titleEn}</p>}
                    </div>
                  )}
                  {body && <p className="je-card__text">{body}</p>}
                  {bodyEn && <p className="je-card__text je-card__text--en">{bodyEn}</p>}
                  <div className="je-card__actions">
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
                          onClick={() => toggleRead(key, steps)}
                          title={speaking === key ? t('je.reading') : t(label)}
                        >
                          {speaking === key ? '⏹' : '🔊'} {speaking === key ? t('je.reading') : t(label)}
                        </button>
                      );
                    })}
                    {node.section && (
                      <button
                        type="button"
                        className="je-btn je-btn--enter"
                        disabled={busy || seen.has(node.section)}
                        onClick={() => void enter(node)}
                      >
                        {t('je.enter')} →
                      </button>
                    )}
                  </div>
                </div>
                <Illustration contentApi={contentApi} image={node.image} alt={title || titleEn || t('je.imageAlt')} />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
