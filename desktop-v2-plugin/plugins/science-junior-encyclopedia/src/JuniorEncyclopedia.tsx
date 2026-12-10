import { useEffect, useRef, useState } from 'react';
import type { ContentApi } from '../../../shared/pluginTypes';
import { JUNIOR_COURSE_ID } from './constants';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { Modal } from './Modal';
import { speak, splitSentences, speechSupported, type SpeakHandle } from './speech';
import type {
  JuniorChapter,
  JuniorEncyclopediaData,
  JuniorItem,
  JuniorItemContent,
} from './types';

interface Props {
  contentApi: ContentApi;
  t: Translate;
}

function actionButton(primary = false, disabled = false) {
  return {
    padding: '5px 12px',
    borderRadius: 8,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : disabled ? '#aaa' : '#333',
    cursor: disabled ? ('not-allowed' as const) : ('pointer' as const),
    fontSize: 13,
    opacity: disabled ? 0.55 : 1,
  };
}

function toggleKey(source: Set<string>, key: string): Set<string> {
  const next = new Set(source);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function JuniorEncyclopedia({ contentApi, t }: Props) {
  const [data, setData] = useState<JuniorEncyclopediaData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [contentLoading, setContentLoading] = useState(false);
  const [currentItem, setCurrentItem] = useState<JuniorItem | null>(null);
  const [currentContent, setCurrentContent] = useState<JuniorItemContent | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);
  const [openChapters, setOpenChapters] = useState<Set<string>>(new Set());
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());

  const [highlightedSentenceIndex, setHighlightedSentenceIndex] = useState(-1);
  const [sentences, setSentences] = useState<string[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingLang, setSpeakingLang] = useState<'cn' | 'en' | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const speechHandleRef = useRef<SpeakHandle | null>(null);

  const stopSpeech = () => {
    speechHandleRef.current?.cancel();
    speechHandleRef.current = null;
    if (speechSupported) window.speechSynthesis.cancel();
    setHighlightedSentenceIndex(-1);
    setIsSpeaking(false);
    setSpeakingLang(null);
    setIsPaused(false);
  };

  const togglePauseResume = () => {
    if (!speechSupported || isPaused === false && !isSpeaking) return;
    if (isPaused) {
      speechHandleRef.current?.resume();
      setIsPaused(false);
    } else {
      speechHandleRef.current?.pause();
      setIsPaused(true);
    }
  };

  const speakText = (text?: string, lang?: 'zh-CN' | 'en-US') => {
    if (!text || !speechSupported) return;
    stopSpeech();

    const parts = splitSentences(text);
    const starts: number[] = [];
    let acc = 0;
    for (const part of parts) {
      starts.push(acc);
      acc += part.length;
    }

    setSentences(parts);
    setHighlightedSentenceIndex(-1);
    setIsSpeaking(true);
    setSpeakingLang(lang === 'zh-CN' ? 'cn' : 'en');

    const resetState = () => {
      setHighlightedSentenceIndex(-1);
      setIsSpeaking(false);
      setSpeakingLang(null);
      setIsPaused(false);
    };

    speechHandleRef.current = speak({
      text,
      lang: lang ?? 'en-US',
      onBoundary: (absIndex) => {
        let idx = starts.length - 1;
        for (let i = 0; i < starts.length; i += 1) {
          if (absIndex >= starts[i]) idx = i;
          else break;
        }
        setHighlightedSentenceIndex(idx);
      },
      onEnd: resetState,
    });
  };

  useEffect(() => {
    return () => {
      speechHandleRef.current?.cancel();
      if (speechSupported) window.speechSynthesis.cancel();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    safeJsonFetch<JuniorEncyclopediaData>(contentApi.assetUrl(JUNIOR_COURSE_ID, 'data.json'))
      .then((json) => {
        if (cancelled) return;
        if (!json?.chapters?.length) {
          setLoadError(t('juniorEncyclopedia.emptyData'));
          return;
        }
        setData(json);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setLoadError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi, t]);

  const viewContent = async (item: JuniorItem) => {
    stopSpeech();
    setModalVisible(true);
    setContentLoading(true);
    setContentError(null);
    setCurrentContent(null);
    setCurrentItem(item);

    try {
      const url = contentApi.assetUrl(JUNIOR_COURSE_ID, `content/${item.contentLink}.json`);
      setCurrentContent(await safeJsonFetch<JuniorItemContent>(url));
    } catch (reason: unknown) {
      setContentError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setContentLoading(false);
    }
  };

  const closeModal = () => {
    stopSpeech();
    setModalVisible(false);
    setCurrentContent(null);
    setContentError(null);
  };

  const imageUrl = (link?: string): string | undefined => {
    if (!link) return undefined;
    if (/^https?:\/\//i.test(link)) return link;
    return contentApi.assetUrl(JUNIOR_COURSE_ID, `content/${link.replace(/^\/+/, '')}`);
  };

  const renderHighlighted = (text: string, lang: 'cn' | 'en', fontSize: number, color: string) => {
    if (isSpeaking && speakingLang === lang && sentences.length > 0) {
      return (
        <div style={{ fontSize, lineHeight: 1.8, color }}>
          {sentences.map((sentence, index) => (
            <span
              key={index}
              style={{
                background: index === highlightedSentenceIndex ? '#fff3b0' : 'transparent',
                borderRadius: 2,
                padding: '0 2px',
              }}
            >
              {sentence}
            </span>
          ))}
        </div>
      );
    }
    return <div style={{ fontSize, lineHeight: 1.8, color }}>{text}</div>;
  };

  if (loading) {
    return <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>{t('juniorEncyclopedia.loading')}</div>;
  }
  if (loadError) {
    return (
      <div style={{ padding: 32, color: '#d93025', textAlign: 'center' }}>
        <h3>{t('juniorEncyclopedia.loadFailed')}</h3>
        <p style={{ fontSize: 13 }}>{loadError}</p>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto' }}>
      {data.chapters.map((chapter: JuniorChapter, chapterIndex: number) => {
        const chapterKey = `chapter-${chapterIndex}`;
        const chapterOpen = openChapters.has(chapterKey);
        return (
          <div
            key={chapterKey}
            style={{ marginBottom: 12, border: '1px solid #eee', borderRadius: 12, overflow: 'hidden' }}
          >
            <button
              type="button"
              onClick={() => setOpenChapters((prev) => toggleKey(prev, chapterKey))}
              style={{
                width: '100%',
                padding: '14px 16px',
                border: 'none',
                background: chapterOpen ? '#f5f8ff' : '#fff',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 17, fontWeight: 600 }}>{chapter.name}</div>
              <div style={{ fontSize: 13, color: '#888', marginTop: 2 }}>{chapter.en}</div>
            </button>

            {chapterOpen && (
              <div style={{ padding: '0 16px 16px', background: '#fff' }}>
                {chapter.descriptionCn && <p style={{ color: '#444', marginBottom: 4 }}>{chapter.descriptionCn}</p>}
                {chapter.descriptionEn && <p style={{ color: '#999', fontSize: 13, marginTop: 0 }}>{chapter.descriptionEn}</p>}

                {chapter.sections.map((section, sectionIndex) => {
                  const sectionKey = `${chapterKey}-section-${sectionIndex}`;
                  const sectionOpen = openSections.has(sectionKey);
                  return (
                    <div key={sectionKey} style={{ borderTop: '1px solid #f0f0f0' }}>
                      <button
                        type="button"
                        onClick={() => setOpenSections((prev) => toggleKey(prev, sectionKey))}
                        style={{
                          width: '100%',
                          padding: '12px 4px',
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <strong style={{ fontSize: 15 }}>{section.name}</strong>
                        <span style={{ marginLeft: 8, color: '#888', fontSize: 13 }}>{section.en}</span>
                      </button>

                      {sectionOpen && (
                        <div style={{ background: '#fafafa', borderRadius: 8, overflow: 'hidden', marginBottom: 10 }}>
                          {section.descriptionCn && (
                            <p style={{ fontSize: 14, color: '#555', margin: '8px 12px 2px' }}>{section.descriptionCn}</p>
                          )}
                          {section.descriptionEn && (
                            <p style={{ fontSize: 13, color: '#999', margin: '0 12px 8px' }}>{section.descriptionEn}</p>
                          )}
                          {section.items.map((item, itemIndex) => (
                            <div
                              key={`${item.contentLink}-${itemIndex}`}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 12,
                                padding: '8px 12px',
                                borderTop: '1px solid #f0f0f0',
                              }}
                            >
                              <div>
                                <div style={{ fontSize: 14 }}>{item.name}</div>
                                <div style={{ fontSize: 11, color: '#aaa' }}>{item.en}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void viewContent(item)}
                                style={actionButton(true)}
                              >
                                {t('juniorEncyclopedia.viewDetail')}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <Modal
        open={modalVisible}
        onClose={closeModal}
        width={680}
        title={
          <div>
            <div style={{ fontWeight: 600 }}>{t('juniorEncyclopedia.detail')}</div>
            {currentItem && <div style={{ color: '#888', fontSize: 12 }}>{currentItem.name} · {currentItem.en}</div>}
          </div>
        }
      >
        {contentLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>{t('juniorEncyclopedia.contentLoading')}</div>
        ) : contentError ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#d93025' }}>
            <p>{t('juniorEncyclopedia.contentFailed')}</p>
            <p style={{ fontSize: 12 }}>{contentError}</p>
          </div>
        ) : currentContent ? (
          <div>
            <div style={{ padding: '12px 20px 0', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={!currentContent.contentEn}
                onClick={() => speakText(currentContent.contentEn, 'en-US')}
                style={actionButton(true, !currentContent.contentEn)}
              >
                {t('juniorEncyclopedia.english')}
              </button>
              <button
                type="button"
                disabled={!currentContent.contentCn}
                onClick={() => speakText(currentContent.contentCn, 'zh-CN')}
                style={actionButton(true, !currentContent.contentCn)}
              >
                {t('juniorEncyclopedia.chinese')}
              </button>
              <button type="button" onClick={stopSpeech} style={actionButton(false)}>
                {t('juniorEncyclopedia.stop')}
              </button>
              {isPaused && <span style={{ color: '#1677ff', fontSize: 13 }}>⏸ {t('juniorEncyclopedia.paused')}</span>}
            </div>

            <div
              style={{ padding: 20, maxHeight: '60vh', overflowY: 'auto' }}
              onClick={togglePauseResume}
            >
              {currentContent.imageLink && (
                <div style={{ textAlign: 'center', marginBottom: 16 }} onClick={(event) => event.stopPropagation()}>
                  <img
                    src={imageUrl(currentContent.imageLink)}
                    alt={t('juniorEncyclopedia.illustration')}
                    style={{ maxWidth: '100%', borderRadius: 8 }}
                    onError={(event) => {
                      (event.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              )}
              <div style={{ marginBottom: 14 }}>
                {renderHighlighted(currentContent.contentCn ?? '', 'cn', 15, '#222')}
              </div>
              <div>{renderHighlighted(currentContent.contentEn ?? '', 'en', 14, '#555')}</div>
            </div>
          </div>
        ) : (
          <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>{t('juniorEncyclopedia.noContent')}</div>
        )}
      </Modal>
    </div>
  );
}
