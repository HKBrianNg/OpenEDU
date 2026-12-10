import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import {
  COURSES,
  dataUrl,
  videoAssetUrl,
  videoChapterUrl,
  videoDir,
} from './paths';
import type {
  ChapterInfo,
  CourseIndex,
  TranscriptFile,
  TranscriptLine,
  VideoItem,
  VocabularyData,
  VocabularyWord,
} from './types';
import { EpisodeVocabularyModal, LearningModal, QuizModal } from './video/LearnModals';
import { VideoCard } from './video/VideoCard';
import { VideoWatch } from './video/VideoWatch';
import { VocabularyList } from './video/VocabularyList';

interface VideoPageProps {
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

type GradeData = {
  items?: VideoItem[];
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
};

function pillButton(active = false): CSSProperties {
  return {
    padding: '7px 15px',
    borderRadius: 99,
    border: `1px solid ${active ? '#1677ff' : '#d9d9d9'}`,
    background: active ? '#1677ff' : '#fff',
    color: active ? '#fff' : '#333',
    fontSize: 13,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
}

function GradeSelector({
  chapters,
  current,
  locale,
  onSelect,
}: {
  chapters: ChapterInfo[];
  current: string | null;
  locale: PluginLocale;
  onSelect: (contentLink: string) => void;
}) {
  if (chapters.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
      {chapters.map((chapter) => {
        const label = locale === 'zh-CN' ? chapter.name : chapter.en || chapter.name;
        const active = chapter.contentLink === current;
        return (
          <button
            type="button"
            key={chapter.contentLink}
            onClick={() => onSelect(chapter.contentLink)}
            style={{
              ...pillButton(active),
              padding: '8px 16px',
              fontSize: 14,
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function VideoPage({ contentApi, t, locale }: VideoPageProps) {
  const [indexData, setIndexData] = useState<CourseIndex | null>(null);
  const [grade, setGrade] = useState<GradeData | null>(null);
  const [currentChapter, setCurrentChapter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Transcript cache, keyed by "<grade dir>-<episode id>".
  const [transcripts, setTranscripts] = useState<Map<string, TranscriptLine[]>>(new Map());
  const [vocabWords, setVocabWords] = useState<VocabularyWord[]>([]);
  const [vocabLoading, setVocabLoading] = useState(false);

  const [watchItem, setWatchItem] = useState<VideoItem | null>(null);
  const [learnItem, setLearnItem] = useState<VideoItem | null>(null);
  const [quizItem, setQuizItem] = useState<VideoItem | null>(null);
  const [vocabItem, setVocabItem] = useState<VideoItem | null>(null);
  const [vocabAllOpen, setVocabAllOpen] = useState(false);

  const dir = currentChapter ? videoDir(currentChapter) : '';
  const isZh = locale.startsWith('zh');

  // Grade index.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    safeJsonFetch<CourseIndex>(dataUrl(contentApi, COURSES.video))
      .then((data) => {
        if (cancelled) return;
        setIndexData(data);
        const first = data.chapters?.[0]?.contentLink;
        if (first) setCurrentChapter(first);
        else setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [contentApi]);

  // Selected grade content.
  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;
    setLoading(true);
    setGrade(null);
    setWatchItem(null);
    setError(null);
    safeJsonFetch<GradeData>(videoChapterUrl(contentApi, currentChapter))
      .then((data) => {
        if (!cancelled) setGrade(data);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [contentApi, currentChapter]);

  // Preload every transcript of the current grade; a missing file is just an
  // empty transcript, not a page error.
  useEffect(() => {
    if (!grade || !dir || !currentChapter) return;
    let cancelled = false;
    const targets = (grade.items || []).filter((item) => item.transcriptFile);
    Promise.all(
      targets.map(async (item) => {
        const key = `${dir}-${item.id}`;
        try {
          const data = await safeJsonFetch<TranscriptFile>(
            videoAssetUrl(contentApi, currentChapter, item.transcriptFile as string),
          );
          return [key, (data.lines || []).filter((line) => line.en)] as const;
        } catch {
          return [key, [] as TranscriptLine[]] as const;
        }
      }),
    ).then((entries) => {
      if (!cancelled) setTranscripts(new Map(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [grade, dir, currentChapter, contentApi]);

  // Grade-wide vocabulary list; the file may not exist for every grade.
  useEffect(() => {
    if (!dir) return;
    let cancelled = false;
    setVocabLoading(true);
    safeJsonFetch<VocabularyData>(
      contentApi.assetUrl(COURSES.video, `${dir}/vocabulary.json`),
    )
      .then((data) => {
        if (!cancelled) setVocabWords(data.words || []);
      })
      .catch(() => {
        if (!cancelled) setVocabWords([]);
      })
      .finally(() => {
        if (!cancelled) setVocabLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [contentApi, dir]);

  const groups = useMemo(() => {
    const map = new Map<string, VideoItem[]>();
    for (const item of grade?.items || []) {
      const key = item.series || item.englishName || String(item.id);
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return [...map.entries()];
  }, [grade]);

  const linesOf = (item: VideoItem | null): TranscriptLine[] =>
    item ? transcripts.get(`${dir}-${item.id}`) || [] : [];

  const modals = (
    <>
      <LearningModal
        item={learnItem}
        lines={linesOf(learnItem)}
        t={t}
        open={Boolean(learnItem)}
        onClose={() => setLearnItem(null)}
      />
      <QuizModal
        item={quizItem}
        lines={linesOf(quizItem)}
        t={t}
        open={Boolean(quizItem)}
        onClose={() => setQuizItem(null)}
      />
      <EpisodeVocabularyModal
        item={vocabItem}
        lines={linesOf(vocabItem)}
        words={vocabWords}
        t={t}
        locale={locale}
        open={Boolean(vocabItem)}
        onClose={() => setVocabItem(null)}
      />
    </>
  );

  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <div
          style={{
            padding: 14,
            borderRadius: 10,
            border: '1px solid #ffccc7',
            background: '#fff2f0',
            color: '#a8071a',
            fontSize: 13,
          }}
        >
          {t('englishVideo.error')}
          {error}
        </div>
      </div>
    );
  }

  // Grade-wide vocabulary view.
  if (vocabAllOpen) {
    return (
      <div style={{ padding: 20, maxWidth: 860, margin: '0 auto' }}>
        <div style={{ marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => setVocabAllOpen(false)}
            style={{ ...pillButton(), marginBottom: 12 }}
          >
            ← {t('englishVideo.backToList')}
          </button>
          <h2 style={{ margin: '0 0 4px' }}>{t('englishVideo.vocabTitle')}</h2>
          <div style={{ color: '#999', fontSize: 13 }}>
            {t('englishVideo.vocabCount').replace('{n}', String(vocabWords.length))}
          </div>
        </div>
        <VocabularyList
          words={vocabWords}
          t={t}
          locale={locale}
          loading={vocabLoading}
        />
      </div>
    );
  }

  // In-app watch view: player + transcript on one screen.
  if (watchItem) {
    return (
      <div style={{ padding: 20, maxWidth: 1100, margin: '0 auto' }}>
        <VideoWatch
          item={watchItem}
          lines={linesOf(watchItem)}
          t={t}
          locale={locale}
          onBack={() => setWatchItem(null)}
          onLearn={setLearnItem}
          onQuiz={setQuizItem}
        />
        {modals}
      </div>
    );
  }

  const gradeTitle = isZh ? grade?.title : grade?.titleEn || grade?.title;
  const gradeDescription = isZh ? grade?.description : grade?.descriptionEn || grade?.description;

  return (
    <div style={{ padding: 20, maxWidth: 1000, margin: '0 auto' }}>
      {indexData && (
        <GradeSelector
          chapters={indexData.chapters || []}
          current={currentChapter}
          locale={locale}
          onSelect={(contentLink) => {
            setLoading(true);
            setError(null);
            setCurrentChapter(contentLink);
          }}
        />
      )}

      {loading && (
        <div style={{ textAlign: 'center', padding: 48, color: '#999', fontSize: 13 }}>
          {t('englishVideo.loading')}
        </div>
      )}

      {!loading && grade && (
        <>
          <div style={{ marginBottom: 18 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              {gradeTitle && <h2 style={{ margin: '0 0 4px' }}>{gradeTitle}</h2>}
              {vocabWords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVocabAllOpen(true)}
                  style={pillButton()}
                >
                  {t('englishVideo.vocabTitle')} · {vocabWords.length}
                </button>
              )}
            </div>
            {gradeDescription && (
              <p style={{ color: '#666', margin: 0, fontSize: 14 }}>{gradeDescription}</p>
            )}
          </div>

          {groups.length === 0 ? (
            <div
              style={{
                padding: 32,
                textAlign: 'center',
                color: '#999',
                background: '#fafbfc',
                borderRadius: 10,
                fontSize: 13,
              }}
            >
              {t('englishVideo.noData')}
            </div>
          ) : (
            groups.map(([series, items]) => (
              <div key={series} style={{ marginBottom: 28 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 18 }}>{series}</h3>
                  <span style={{ color: '#999', fontSize: 13 }}>{items.length}</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 14,
                  }}
                >
                  {items.map((item) => (
                    <VideoCard
                      key={item.id}
                      item={item}
                      hasTranscript={linesOf(item).length > 0}
                      t={t}
                      locale={locale}
                      onWatch={setWatchItem}
                      onLearn={setLearnItem}
                      onQuiz={setQuizItem}
                      onVocab={setVocabItem}
                    />
                  ))}
                </div>
              </div>
            ))
          )}
        </>
      )}

      {modals}
    </div>
  );
}

VideoPage.displayName = 'VideoPage';
