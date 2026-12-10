// BasicEnglish300 插件页面：React-only 版本（无 Electron / antd 依赖）。
// 数据：data.json（CourseIndex）+ content/chapter-N.json（BasicSentence[]）
// 音频：content/audio/chapter-N/<slug>_<zh|en|yue>.mp3，失败时回退浏览器 TTS。

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';
import { playMp3OrSpeak } from './audioPlayback';
import { toHkText } from './cantoneseText';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { Modal } from './Modal';
import { assetUrl, basicChapterUrl, COURSES, dataUrl } from './paths';
import { useCourseProgress } from './progress';
import type { SpeakHandle, SpeechLang } from './speech';
import type { BasicSentence, CourseIndex } from './types';

export interface Basic300PageProps {
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

interface Chapter {
  num: number;
  name: string;
  en: string;
  contentLink: string;
  inline: BasicSentence[];
}

interface Sentence {
  key: string;
  chapterNum: number;
  slug: string;
  zh: string;
  en: string;
  image?: string;
}

const CHAPTER_CACHE_PREFIX = 'openedu-basic300-chapter.v1.';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 与旧版 enToImageName / enToAudioName 保持一致。 */
function slugOf(en: string): string {
  return en
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function normalizeSentence(
  raw: BasicSentence,
  chapterNum: number,
  index: number,
): Sentence {
  const titleZh = asText(raw.title?.zh);
  const titleEn = asText(raw.title?.en);
  const zh = titleZh || asText(raw.name);
  const en = titleEn || asText(raw.en);
  const rawImage =
    asText(raw.lessonImage) ||
    asText(raw.image) ||
    asText(raw.img) ||
    asText(raw.picture) ||
    asText(raw.thumbnail);
  const slug = slugOf(en);
  return {
    key: `${chapterNum}:${slug || index}`,
    chapterNum,
    slug,
    zh,
    en,
    image: rawImage || (slug ? `${slug}.jpg` : undefined),
  };
}

function extractChapters(index: CourseIndex): Chapter[] {
  const source = index.chapters?.length ? index.chapters : index.groups ?? [];
  return source.map((chapter, position) => {
    const inlineValue = (chapter as unknown as { items?: unknown }).items;
    const inline: BasicSentence[] = Array.isArray(inlineValue)
      ? (inlineValue as BasicSentence[])
      : [];
    return {
      num: position + 1,
      name: asText(chapter.name) || `Chapter ${position + 1}`,
      en: asText(chapter.en),
      contentLink: asText(chapter.contentLink),
      inline,
    };
  });
}

function readChapterCache(num: number): Sentence[] | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(`${CHAPTER_CACHE_PREFIX}${num}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
    return parsed
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, i) => ({
        key: asText(item.key) || `${num}:${i}`,
        chapterNum: num,
        slug: asText(item.slug),
        zh: asText(item.zh),
        en: asText(item.en),
        ...(asText(item.image) ? { image: asText(item.image) } : {}),
      }));
  } catch {
    return undefined;
  }
}

function writeChapterCache(num: number, sentences: Sentence[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${CHAPTER_CACHE_PREFIX}${num}`, JSON.stringify(sentences));
  } catch {
    /* storage unavailable: chapter stays in memory for this session */
  }
}

function imageCandidates(contentApi: ContentApi, image?: string): string[] {
  if (!image) return [];
  if (/^(https?:|data:|blob:)/i.test(image)) return [image];

  const clean = image.replace(/^\/+/, '');
  const fileName = clean
    .replace(/^content\/images\//i, '')
    .replace(/^images\//i, '')
    .replace(/^content\//i, '');
  if (!fileName) return [];

  const urls: string[] = [];
  const push = (path: string) => {
    const url = assetUrl(contentApi, COURSES.basic, path);
    if (url && !urls.includes(url)) urls.push(url);
  };

  if (/^content\//i.test(clean)) push(clean);
  else {
    push(`content/images/${fileName}`);
    push(`content/${fileName}`);
  }
  if (/^content\/images\//i.test(clean)) push(`content/${fileName}`);
  return urls;
}

function SentenceImage({ urls, alt }: { urls: string[]; alt: string }) {
  const [index, setIndex] = useState(0);
  const signature = urls.join('|');

  useEffect(() => {
    setIndex(0);
  }, [signature]);

  const source = urls[index];
  if (!source) {
    return <div style={{ width: 84, height: 84, flexShrink: 0, borderRadius: 8, background: '#f5f5f5' }} />;
  }
  return (
    <img
      key={source}
      src={source}
      alt={alt}
      onError={() => setIndex((value) => value + 1)}
      style={{
        width: 84,
        height: 84,
        objectFit: 'cover',
        borderRadius: 8,
        flexShrink: 0,
        background: '#f5f5f5',
      }}
    />
  );
}

export function Basic300Page({ contentApi, t, locale }: Basic300PageProps) {
  // 少数状态文案在 i18n.ts 中没有对应词条，仍走同一套 t(key, fallback) 机制。
  const text = useCallback(
    (key: string, zh: string, zhTW: string, en: string) =>
      t(key, locale === 'en' ? en : locale === 'zh-TW' ? zhTW : zh),
    [t, locale],
  );

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingChapter, setLoadingChapter] = useState<number | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [sentencesByChapter, setSentencesByChapter] = useState<Record<number, Sentence[]>>({});
  const [expanded, setExpanded] = useState<number | null>(null);
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');
  const [playingKey, setPlayingKey] = useState('');
  const [practice, setPractice] = useState<{ chapter: Chapter; sentences: Sentence[] } | null>(null);
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [hideEnglish, setHideEnglish] = useState(false);

  const inFlightRef = useRef<Map<number, Promise<Sentence[]>>>(new Map());
  const playbackRef = useRef<SpeakHandle | null>(null);
  const activePlayKeyRef = useRef('');

  const { getStatus, setStatus } = useCourseProgress(COURSES.basic);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    safeJsonFetch<CourseIndex>(dataUrl(contentApi, COURSES.basic))
      .then((index) => {
        if (cancelled) return;
        const list = extractChapters(index);
        if (!list.length) {
          setLoadError(text('basicenglish300.emptyData', '数据为空或格式不匹配', '資料為空或格式不符', 'No chapters found'));
        } else {
          setChapters(list);
        }
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const detail = error instanceof Error ? error.message : String(error);
        setLoadError(`${text('basicenglish300.loadError', '数据加载失败', '資料載入失敗', 'Failed to load data')}: ${detail}`);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [contentApi, text]);

  useEffect(
    () => () => {
      playbackRef.current?.cancel();
    },
    [],
  );

  const loadChapter = useCallback(
    (chapter: Chapter): Promise<Sentence[]> => {
      const ready = sentencesByChapter[chapter.num];
      if (ready) return Promise.resolve(ready);

      const pending = inFlightRef.current.get(chapter.num);
      if (pending) return pending;

      const task = (async () => {
        setChapterError(null);
        const cached = readChapterCache(chapter.num);
        if (cached?.length) {
          setSentencesByChapter((prev) => ({ ...prev, [chapter.num]: cached }));
          return cached;
        }

        let raw: BasicSentence[] = chapter.inline;
        if (!raw.length && chapter.contentLink) {
          setLoadingChapter(chapter.num);
          try {
            const json = await safeJsonFetch<unknown>(
              basicChapterUrl(contentApi, chapter.contentLink),
            );
            const items = Array.isArray(json)
              ? json
              : json && typeof json === 'object' && Array.isArray((json as { items?: unknown }).items)
                ? ((json as { items: unknown[] }).items)
                : [];
            raw = items.map((item) => (item ?? {}) as BasicSentence);
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            setChapterError(`${text('basicenglish300.loadError', '章节加载失败', '章節載入失敗', 'Failed to load chapter')}: ${detail}`);
            raw = [];
          } finally {
            setLoadingChapter(null);
          }
        }

        const sentences = raw.map((item, i) => normalizeSentence(item, chapter.num, i));
        if (sentences.length) writeChapterCache(chapter.num, sentences);
        setSentencesByChapter((prev) => ({ ...prev, [chapter.num]: sentences }));
        return sentences;
      })();

      inFlightRef.current.set(chapter.num, task);
      const clear = () => inFlightRef.current.delete(chapter.num);
      task.then(clear, clear);
      return task;
    },
    [contentApi, sentencesByChapter, text],
  );

  const playSentence = useCallback(
    (chapter: Chapter, sentence: Sentence, lang: 'zh' | 'en') => {
      const yue = lang === 'zh' && zhReadMode === 'yue';
      const spoken = lang === 'en' ? sentence.en : toHkText(sentence.zh);
      if (!spoken) return;

      playbackRef.current?.cancel();
      const key = `${chapter.num}:${sentence.slug}:${yue ? 'yue' : lang}`;
      activePlayKeyRef.current = key;
      setPlayingKey(key);

      const speechLang: SpeechLang = lang === 'en' ? 'en-US' : yue ? 'zh-HK' : 'zh-CN';
      const url = sentence.slug
        ? assetUrl(
            contentApi,
            COURSES.basic,
            `content/audio/chapter-${chapter.num}/${sentence.slug}_${yue ? 'yue' : lang}.mp3`,
          )
        : undefined;
      const finish = () => {
        if (activePlayKeyRef.current !== key) return;
        activePlayKeyRef.current = '';
        setPlayingKey('');
      };
      playbackRef.current = playMp3OrSpeak({
        url,
        text: spoken,
        lang: speechLang,
        onEnd: finish,
        onError: finish,
      });
    },
    [contentApi, zhReadMode],
  );

  const toggleChapter = useCallback(
    async (chapter: Chapter) => {
      if (expanded === chapter.num) {
        setExpanded(null);
        return;
      }
      if (!sentencesByChapter[chapter.num]) await loadChapter(chapter);
      setExpanded(chapter.num);
    },
    [expanded, sentencesByChapter, loadChapter],
  );

  const openPractice = useCallback(
    async (chapter: Chapter) => {
      const sentences = await loadChapter(chapter);
      if (!sentences.length) return;
      setPractice({ chapter, sentences });
      setPracticeIndex(0);
      setHideEnglish(false);
    },
    [loadChapter],
  );

  const advanceStatus = useCallback(
    (sentence: Sentence) => {
      const current = getStatus(sentence.key);
      const next = current === 'pending' ? 'learning' : current === 'learning' ? 'mastered' : 'pending';
      setStatus(sentence.key, next, {
        chapter: `chapter-${sentence.chapterNum}`,
        zh: sentence.zh,
        en: sentence.en,
      });
    },
    [getStatus, setStatus],
  );

  // 短片式练习：切换卡片时自动朗读英文。
  useEffect(() => {
    if (!practice) return;
    const current = practice.sentences[practiceIndex];
    if (current) playSentence(practice.chapter, current, 'en');
    // 只在打开弹窗或切卡时自动播放，不因读音设置变化重播。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice, practiceIndex]);

  useEffect(() => {
    if (!practice) return;
    const total = practice.sentences.length;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setPracticeIndex((index) => (index + 1) % total);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setPracticeIndex((index) => (index - 1 + total) % total);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [practice]);

  if (loading) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: '#888' }}>
        {text('basicenglish300.loading', '加载中…', '載入中…', 'Loading…')}
      </div>
    );
  }

  if (loadError) {
    return (
      <div style={{ padding: 24, maxWidth: 900, margin: '0 auto', color: '#c62828' }}>
        <h3>{text('basicenglish300.loadError', '数据加载失败', '資料載入失敗', 'Failed to load data')}</h3>
        <p style={{ fontSize: 13 }}>{loadError}</p>
      </div>
    );
  }

  const practiceSentence = practice?.sentences[practiceIndex];
  const statusMark = (key: string) => {
    const status = getStatus(key);
    return status === 'mastered' ? '●' : status === 'learning' ? '◐' : '○';
  };

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto' }}>
      <Modal
        open={loadingChapter !== null}
        title={text('basicenglish300.chapterLoading', '加载章节…', '載入章節…', 'Loading chapter…')}
        onClose={() => undefined}
        width={360}
      >
        <div style={{ padding: '24px 16px', textAlign: 'center', color: '#666', fontSize: 14 }}>
          {text('basicenglish300.loading', '加载中…', '載入中…', 'Loading…')}
        </div>
      </Modal>

      <div style={{ textAlign: 'center', marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => setZhReadMode((mode) => (mode === 'zh' ? 'yue' : 'zh'))}
          title={t('basicenglish300.zhReadTip')}
          style={{
            marginTop: 10,
            padding: '6px 16px',
            fontSize: 13,
            borderRadius: 99,
            border: zhReadMode === 'yue' ? '1px solid #91caff' : '1px solid #d9d9d9',
            background: zhReadMode === 'yue' ? '#e6f4ff' : '#fff',
            color: zhReadMode === 'yue' ? '#0958d9' : '#333',
            cursor: 'pointer',
          }}
        >
          🎙 {zhReadMode === 'yue' ? t('basicenglish300.zhReadYue') : t('basicenglish300.zhReadNormal')}
        </button>
      </div>

      {chapterError && (
        <div
          style={{
            marginBottom: 12,
            padding: '10px 14px',
            borderRadius: 10,
            background: '#fff3f3',
            color: '#c62828',
            fontSize: 13,
          }}
        >
          {chapterError}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {chapters.map((chapter) => {
          const sentences = sentencesByChapter[chapter.num] ?? [];
          const isExpanded = expanded === chapter.num;
          const mastered = sentences.filter((item) => getStatus(item.key) === 'mastered').length;
          return (
            <div
              key={chapter.num}
              style={{
                border: '1px solid #ececec',
                borderRadius: 12,
                overflow: 'hidden',
                background: '#fff',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px' }}>
                <button
                  type="button"
                  onClick={() => void toggleChapter(chapter)}
                  aria-expanded={isExpanded}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    textAlign: 'left',
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#222' }}>
                    {isExpanded ? '▾ ' : '▸ '}
                    {chapter.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#999', marginTop: 2 }}>
                    {chapter.en || `Chapter ${chapter.num}`}
                    {sentences.length ? ` · ${mastered}/${sentences.length}` : ''}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void openPractice(chapter)}
                  style={{
                    flexShrink: 0,
                    padding: '6px 14px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: '1px solid #d0d0d0',
                    background: '#fff',
                    color: '#333',
                    cursor: 'pointer',
                  }}
                >
                  ▶ {t('basicenglish300.learnButton')}
                </button>
              </div>

              {isExpanded && (
                <div style={{ borderTop: '1px solid #f2f2f2', padding: '2px 14px 12px' }}>
                  {sentences.length === 0 ? (
                    <div style={{ padding: 16, color: '#999', fontSize: 13 }}>
                      {text('basicenglish300.expandHint', '点击「学习」加载句子…', '點擊「學習」載入句子…', 'Tap Learn to load sentences…')}
                    </div>
                  ) : (
                    sentences.map((sentence, index) => {
                      const zhPlaying = playingKey.startsWith(`${chapter.num}:${sentence.slug}:`) &&
                        !playingKey.endsWith(':en');
                      const enPlaying = playingKey === `${chapter.num}:${sentence.slug}:en`;
                      return (
                        <div
                          key={sentence.key}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '10px 0',
                            borderBottom:
                              index < sentences.length - 1 ? '1px solid #f4f4f4' : 'none',
                          }}
                        >
                          <SentenceImage urls={imageCandidates(contentApi, sentence.image)} alt={sentence.en} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              onClick={() => playSentence(chapter, sentence, 'zh')}
                              title={t('basicenglish300.zhReadTip')}
                              style={{
                                fontSize: 15,
                                color: '#222',
                                fontWeight: 500,
                                cursor: sentence.zh ? 'pointer' : 'default',
                                userSelect: 'none',
                              }}
                            >
                              {zhPlaying ? '🔊 ' : ''}
                              {sentence.zh}
                            </div>
                            <div
                              onClick={() => playSentence(chapter, sentence, 'en')}
                              title={t('basicenglish300.readEnglish')}
                              style={{
                                fontSize: 13,
                                color: '#666',
                                marginTop: 4,
                                cursor: sentence.en ? 'pointer' : 'default',
                                userSelect: 'none',
                              }}
                            >
                              {enPlaying ? '🔊 ' : ''}
                              {sentence.en}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => advanceStatus(sentence)}
                            title={text('basicenglish300.progressTip', '点击切换学习状态', '點擊切換學習狀態', 'Tap to change learning status')}
                            style={{
                              flexShrink: 0,
                              width: 30,
                              height: 30,
                              borderRadius: '50%',
                              border: '1px solid #e0e0e0',
                              background: getStatus(sentence.key) === 'mastered' ? '#e8f5e9' : '#fff',
                              color: getStatus(sentence.key) === 'mastered' ? '#2e7d32' : '#888',
                              cursor: 'pointer',
                              fontSize: 14,
                            }}
                          >
                            {statusMark(sentence.key)}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Modal
        open={practice !== null}
        title={`${t('basicenglish300.learnTitle')} · ${practice?.chapter.name ?? ''}`}
        onClose={() => setPractice(null)}
        width={560}
      >
        <div style={{ padding: '18px 20px 22px', textAlign: 'center' }}>
          {practiceSentence && practice ? (
            <>
              <div style={{ fontSize: 12, color: '#999', marginBottom: 10 }}>
                {practiceIndex + 1} / {practice.sentences.length}
              </div>
              <div
                style={{
                  width: '100%',
                  height: 220,
                  borderRadius: 12,
                  background: '#f6f6f6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <SentenceImage
                  urls={imageCandidates(contentApi, practiceSentence.image)}
                  alt={practiceSentence.en}
                />
              </div>
              <div
                onClick={() => playSentence(practice.chapter, practiceSentence, 'zh')}
                title={t('basicenglish300.zhReadTip')}
                style={{ marginTop: 14, fontSize: 18, color: '#222', cursor: 'pointer' }}
              >
                {practiceSentence.zh}
              </div>
              <div style={{ minHeight: 56, marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {hideEnglish ? (
                  <button
                    type="button"
                    onClick={() => setHideEnglish(false)}
                    style={{
                      padding: '10px 24px',
                      borderRadius: 99,
                      border: '1px dashed #bbb',
                      background: '#fff',
                      color: '#666',
                      cursor: 'pointer',
                    }}
                  >
                    {t('basicenglish300.learnClickToFlip')}
                  </button>
                ) : (
                  <div
                    onClick={() => playSentence(practice.chapter, practiceSentence, 'en')}
                    style={{ fontSize: 20, color: '#1976d2', cursor: 'pointer', lineHeight: 1.5 }}
                    title={t('basicenglish300.readEnglish')}
                  >
                    {practiceSentence.en}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => setPracticeIndex((index) => (index - 1 + practice.sentences.length) % practice.sentences.length)}
                  style={{
                    padding: '7px 16px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: '1px solid #d7d7d7',
                    background: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  ← {t('basicenglish300.prev')}
                </button>
                <button
                  type="button"
                  onClick={() => playSentence(practice.chapter, practiceSentence, 'en')}
                  style={{
                    padding: '7px 16px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: '1px solid #1976d2',
                    background: '#fff',
                    color: '#1976d2',
                    cursor: 'pointer',
                  }}
                >
                  🔊 {t('basicenglish300.readEnglish')}
                </button>
                <button
                  type="button"
                  onClick={() => setHideEnglish((value) => !value)}
                  style={{
                    padding: '7px 16px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: '1px solid #d7d7d7',
                    background: hideEnglish ? '#e6f4ff' : '#fff',
                    color: hideEnglish ? '#0958d9' : '#333',
                    cursor: 'pointer',
                  }}
                >
                  {hideEnglish ? t('basicenglish300.learnClickToFlip') : t('basicenglish300.learnClickToBack')}
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeIndex((index) => (index + 1) % practice.sentences.length)}
                  style={{
                    padding: '7px 16px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: '1px solid #d7d7d7',
                    background: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  {t('basicenglish300.next')} →
                </button>
                <button
                  type="button"
                  onClick={() => setPractice(null)}
                  style={{
                    padding: '7px 16px',
                    fontSize: 13,
                    borderRadius: 99,
                    border: 'none',
                    background: 'transparent',
                    color: '#888',
                    cursor: 'pointer',
                  }}
                >
                  {t('basicenglish300.close')}
                </button>
              </div>
            </>
          ) : (
            <div style={{ padding: 24, color: '#999' }}>{t('basicenglish300.learnEmpty')}</div>
          )}
        </div>
      </Modal>
    </div>
  );
}

export default Basic300Page;
