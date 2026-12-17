// 学习成果页：移植自 desktop/src/pages/dashboard/learningresults/index.tsx。
// 进度改由平台 progress-core 按登录用户从本机档案读取，不经过 worker。

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ContentApi, ProgressApi, ProgressMap } from '../../../shared/pluginTypes';
import { speakOnce } from '../../../shared/english/speech';
import type { Translate } from './i18n';

export interface LearningResultsPageProps {
  progressApi: ProgressApi;
  contentApi: ContentApi;
  t: Translate;
}

interface LearnedWord {
  key: string;
  en: string;
  zh?: string;
  chapter: string;
  group: string;
  course: string;
}

const UNKNOWN_CHAPTER = '__unknown__';
const UNGROUPED = '__ungrouped__';
const DEFAULT_COURSE = 'EnglishWord';

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const base: React.CSSProperties = {
    padding: '5px 12px',
    borderRadius: 999,
    border: '1px solid #d0d0d0',
    background: '#fff',
    color: '#555',
    fontSize: 13,
    cursor: 'pointer',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      style={
        active
          ? { ...base, background: '#ff4d4f', borderColor: '#ff4d4f', color: '#fff' }
          : base
      }
    >
      {children}
    </button>
  );
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function toWords(map: ProgressMap): LearnedWord[] {
  const result: LearnedWord[] = [];
  Object.entries(map).forEach(([key, entry]) => {
    if (entry.status !== 'mastered') return;
    const [group = '', fromKey = ''] = key.split('|');
    const en = entry.en || fromKey;
    if (!en) return;
    result.push({
      key,
      en,
      ...(entry.zh ? { zh: entry.zh } : {}),
      chapter: entry.chapter || '',
      group,
      course: entry.course || DEFAULT_COURSE,
    });
  });
  return result;
}

export function LearningResultsPage({ progressApi, contentApi, t }: LearningResultsPageProps) {
  const [words, setWords] = useState<LearnedWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<string | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [shortsGroups, setShortsGroups] = useState<Record<string, string>>({});
  const lookupDone = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void progressApi
      .readProgress()
      .then((map) => {
        if (cancelled) return;
        setWords(toWords(map));
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [progressApi]);

  // 旧存档可能没有中文释义；内容源可用时反查一次，离线时静默跳过。
  useEffect(() => {
    if (loading || lookupDone.current) return;
    lookupDone.current = true;
    let cancelled = false;

    if (words.some((word) => !word.zh)) {
      void (async () => {
        try {
          const index = (await fetchJson(contentApi.assetUrl('EnglishWord', 'data.json'))) as {
            chapters?: { contentLink?: string }[];
          };
          const zhByEn = new Map<string, string>();
          await Promise.all(
            (index?.chapters ?? []).map(async (chapter) => {
              if (!chapter.contentLink) return;
              try {
                const items = (await fetchJson(
                  contentApi.chapterUrl('EnglishWord', chapter.contentLink),
                )) as { name?: string; en?: string }[];
                (Array.isArray(items) ? items : []).forEach((item) => {
                  if (item?.en && item?.name) zhByEn.set(item.en, item.name);
                });
              } catch {
                /* 单个章节读取失败不影响其余章节 */
              }
            }),
          );
          if (!cancelled && zhByEn.size > 0) {
            setWords((previous) =>
              previous.map((word) =>
                word.zh ? word : { ...word, zh: zhByEn.get(word.en) ?? '' },
              ),
            );
          }
        } catch {
          /* 内容源不可用：仍展示已存档的释义 */
        }
      })();
    }

    void (async () => {
      try {
        const data = (await fetchJson(contentApi.assetUrl('EnglishShorts', 'data.json'))) as {
          groups?: { id?: string; name?: string }[];
        };
        const names: Record<string, string> = {};
        (Array.isArray(data?.groups) ? data.groups : []).forEach((group) => {
          if (group?.id && group?.name) names[group.id] = group.name;
        });
        if (!cancelled) setShortsGroups(names);
      } catch {
        /* 分组名不可用：退回 group id */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [contentApi, loading, words]);

  const allCourses = useMemo(() => {
    const set = new Set<string>();
    words.forEach((word) => set.add(word.course || DEFAULT_COURSE));
    return Array.from(set);
  }, [words]);

  const courseFilteredWords = useMemo(
    () => (selectedCourse ? words.filter((w) => (w.course || DEFAULT_COURSE) === selectedCourse) : words),
    [selectedCourse, words],
  );

  const allChapters = useMemo(() => {
    const set = new Set<string>();
    courseFilteredWords.forEach((word) => set.add(word.chapter || UNKNOWN_CHAPTER));
    return Array.from(set);
  }, [courseFilteredWords]);

  const chapterCounts = useMemo(() => {
    const counts = new Map<string, number>();
    courseFilteredWords.forEach((word) => {
      const chapter = word.chapter || UNKNOWN_CHAPTER;
      counts.set(chapter, (counts.get(chapter) || 0) + 1);
    });
    return counts;
  }, [courseFilteredWords]);

  useEffect(() => {
    setSelectedChapter(null);
    setSelectedGroup(null);
  }, [selectedCourse]);

  const chapterFilteredWords = useMemo(
    () =>
      selectedChapter
        ? courseFilteredWords.filter((w) => (w.chapter || UNKNOWN_CHAPTER) === selectedChapter)
        : courseFilteredWords,
    [courseFilteredWords, selectedChapter],
  );

  const allGroups = useMemo(() => {
    const set = new Set<string>();
    chapterFilteredWords.forEach((word) => set.add(word.group || UNGROUPED));
    return Array.from(set);
  }, [chapterFilteredWords]);

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    chapterFilteredWords.forEach((word) => {
      const group = word.group || UNGROUPED;
      counts.set(group, (counts.get(group) || 0) + 1);
    });
    return counts;
  }, [chapterFilteredWords]);

  const filteredWords = useMemo(
    () =>
      selectedGroup
        ? chapterFilteredWords.filter((w) => (w.group || UNGROUPED) === selectedGroup)
        : chapterFilteredWords,
    [chapterFilteredWords, selectedGroup],
  );

  const courseLabel = useCallback(
    (course: string) => {
      if (course === 'EnglishWord') return t('learningresults.courseEnglishWord');
      if (course === 'BasicEnglish300') return t('learningresults.courseBasicEnglish300');
      if (course === 'EnglishShorts') return t('learningresults.courseEnglishShorts');
      return course;
    },
    [t],
  );

  const chapterLabel = useCallback(
    (chapter: string) =>
      chapter === UNKNOWN_CHAPTER ? t('learningresults.unsyncedChapter') : chapter,
    [t],
  );

  const groupLabel = useCallback(
    (group: string) => {
      if (group === UNGROUPED) return t('learningresults.ungrouped');
      return shortsGroups[group] || group;
    },
    [shortsGroups, t],
  );

  const handleCardClick = useCallback((word: LearnedWord) => {
    const query = word.en.trim();
    if (!query) return;
    window.open(
      `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`,
      '_blank',
      'noopener,noreferrer',
    );
    speakOnce(query, 'en-US');
  }, []);

  const groupedWords = useMemo(() => {
    const map = new Map<string, LearnedWord[]>();
    filteredWords.forEach((word) => {
      const label =
        [word.chapter ? chapterLabel(word.chapter) : '', word.group ? groupLabel(word.group) : '']
          .filter(Boolean)
          .join(' · ') || t('learningresults.ungrouped');
      const list = map.get(label);
      if (list) list.push(word);
      else map.set(label, [word]);
    });
    return [...map.entries()];
  }, [chapterLabel, filteredWords, groupLabel, t]);

  const renderGrid = (list: LearnedWord[]) => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
        gap: 10,
      }}
    >
      {list.map((word) => {
        const context = [
          word.chapter ? chapterLabel(word.chapter) : '',
          word.group ? groupLabel(word.group) : '',
        ]
          .filter(Boolean)
          .join(' · ');
        const isSentence = (word.course || DEFAULT_COURSE) !== 'EnglishWord';
        return (
          <div
            key={word.key}
            onClick={() => handleCardClick(word)}
            title={t('learningresults.cardClickHint')}
            style={{
              border: '1px solid #e8e8e8',
              borderRadius: 8,
              padding: '10px 8px',
              textAlign: 'center',
              background: '#fafafa',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                fontSize: isSentence ? 14 : 16,
                fontWeight: 600,
                color: '#333',
                lineHeight: 1.3,
              }}
            >
              {word.en}
            </div>
            {word.zh ? <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{word.zh}</div> : null}
            {context ? <div style={{ fontSize: 10, color: '#bbb', marginTop: 2 }}>{context}</div> : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '8px 0 32px' }}>
      <div style={{ textAlign: 'center', marginBottom: 24 }}>
        <h2 style={{ marginBottom: 4, color: '#333' }}>{t('learningresults.title')}</h2>
        <p style={{ color: '#888', fontSize: 14, margin: 0 }}>{t('learningresults.description')}</p>
      </div>

      {loadFailed && (
        <div
          style={{
            marginBottom: 16,
            padding: '8px 12px',
            border: '1px solid #ffe58f',
            background: '#fffbe6',
            color: '#8c6d1f',
            fontSize: 13,
            borderRadius: 6,
          }}
        >
          {t('learningresults.loadFailed')}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#999' }}>
          {t('learningresults.loading')}
        </div>
      ) : words.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 48, color: '#999' }}>
          {t('learningresults.empty')}
        </div>
      ) : (
        <>
          <div style={{ marginBottom: 16, color: '#555', fontSize: 15 }}>
            {t('learningresults.masteredLabel')}
            <strong style={{ color: '#ff4d4f', fontSize: 20, margin: '0 4px' }}>
              {words.length}
            </strong>
          </div>

          {allCourses.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <FilterChip active={selectedCourse === null} onClick={() => setSelectedCourse(null)}>
                {t('learningresults.filterAll')} <span style={{ opacity: 0.7 }}>({words.length})</span>
              </FilterChip>
              {allCourses.map((course) => (
                <FilterChip
                  key={course}
                  active={selectedCourse === course}
                  onClick={() => setSelectedCourse((prev) => (prev === course ? null : course))}
                >
                  {courseLabel(course)}{' '}
                  <span style={{ opacity: 0.7 }}>
                    ({words.filter((w) => (w.course || DEFAULT_COURSE) === course).length})
                  </span>
                </FilterChip>
              ))}
            </div>
          )}

          {!(allChapters.length === 1 && allChapters[0] === UNKNOWN_CHAPTER) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <FilterChip active={selectedChapter === null} onClick={() => setSelectedChapter(null)}>
                {t('learningresults.filterAll')}{' '}
                <span style={{ opacity: 0.7 }}>({courseFilteredWords.length})</span>
              </FilterChip>
              {allChapters.map((chapter) => (
                <FilterChip
                  key={chapter}
                  active={selectedChapter === chapter}
                  onClick={() => setSelectedChapter((prev) => (prev === chapter ? null : chapter))}
                >
                  {chapterLabel(chapter)}{' '}
                  <span style={{ opacity: 0.7 }}>({chapterCounts.get(chapter) || 0})</span>
                </FilterChip>
              ))}
            </div>
          )}

          {allGroups.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
              <FilterChip active={selectedGroup === null} onClick={() => setSelectedGroup(null)}>
                {t('learningresults.filterAll')}{' '}
                <span style={{ opacity: 0.7 }}>({chapterFilteredWords.length})</span>
              </FilterChip>
              {allGroups.map((group) => (
                <FilterChip
                  key={group}
                  active={selectedGroup === group}
                  onClick={() => setSelectedGroup((prev) => (prev === group ? null : group))}
                >
                  {groupLabel(group)} <span style={{ opacity: 0.7 }}>({groupCounts.get(group) || 0})</span>
                </FilterChip>
              ))}
            </div>
          )}

          {filteredWords.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 40, color: '#999' }}>
              {t('learningresults.noMatch')}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {groupedWords.map(([label, list]) => (
                <div key={label}>
                  <div style={{ fontSize: 14, fontWeight: 500, color: '#555', marginBottom: 8 }}>
                    {label} <span style={{ opacity: 0.6 }}>({list.length})</span>
                  </div>
                  {renderGrid(list)}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
