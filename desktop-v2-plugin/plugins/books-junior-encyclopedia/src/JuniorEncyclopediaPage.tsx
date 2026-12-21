import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentApi, PluginLocale, PluginTranslate } from '../../../shared/pluginTypes';
import {
  displayText,
  imageCandidates,
  loadChildren,
  loadRoot,
  pickBilingual,
  pickLocalized,
  type BookRoot,
  type LocalText,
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
  tRef.current = t;

  const speechSupported =
    typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined';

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
      window.speechSynthesis?.cancel();
    };
  }, [load]);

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

  const toggleSpeak = useCallback(
    (id: string, content: string, lang: string) => {
      if (!speechSupported) return;
      const synth = window.speechSynthesis;
      if (speaking === id) {
        synth.cancel();
        setSpeaking('');
        return;
      }
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(content);
      utterance.lang = lang;
      utterance.rate = 0.95;
      const clear = () => setSpeaking((current) => (current === id ? '' : current));
      utterance.onend = clear;
      utterance.onerror = clear;
      synth.speak(utterance);
      setSpeaking(id);
    },
    [speaking, speechSupported],
  );

  if (status === 'loading') {
    return <div className="je"><div className="je-state">{t('je.loading')}</div></div>;
  }
  if (status === 'failed') {
    return (
      <div className="je">
        <div className="je-state je-state--error">
          <span>{error}</span>
          <button type="button" className="je-btn" onClick={() => void load(true)}>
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
                  window.speechSynthesis?.cancel();
                  setSpeaking('');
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
          <button type="button" className="je-btn" onClick={() => void load(true)}>
            {t('je.refresh')}
          </button>
        </div>
      </div>

      {levels.length > 1 && (
        <button
          type="button"
          className="je-back"
          onClick={() => {
            window.speechSynthesis?.cancel();
            setSpeaking('');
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
            const zhId = `${id}-zh`;
            const enId = `${id}-en`;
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
                    {speechSupported && body && (
                      <button
                        type="button"
                        className="je-btn je-btn--speak"
                        onClick={() => toggleSpeak(zhId, body, texts.chinese.lang)}
                        title={speaking === zhId ? t('je.reading') : t('je.readZh')}
                      >
                        {speaking === zhId ? '⏹' : '🔊'} {speaking === zhId ? t('je.reading') : t('je.readZh')}
                      </button>
                    )}
                    {speechSupported && bodyEn && (
                      <button
                        type="button"
                        className="je-btn je-btn--speak"
                        onClick={() => toggleSpeak(enId, bodyEn, texts.english.lang)}
                        title={speaking === enId ? t('je.reading') : t('je.readEn')}
                      >
                        {speaking === enId ? '⏹' : '🔊'} {speaking === enId ? t('je.reading') : t('je.readEn')}
                      </button>
                    )}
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
