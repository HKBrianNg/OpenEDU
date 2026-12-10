// 英文字库（旧 desktop /english/englishword）的 React-only 插件实现。
// 数据、图片、音频、进度全部走插件公共 API；不依赖 antd / Electron / desktop 路径。

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { COURSES, dataUrl, wordChapterUrl } from './paths';
import { useCourseProgress, type WordStatus } from './progress';
import type { ChapterInfo, CourseIndex, WordItem } from './types';
import { buildEnglishWordSlugs } from './wordbank/audio';
import { GroupSection } from './wordbank/GroupSection';
import { getGradeLabel } from './wordbank/labels';
import { QuizModal } from './wordbank/QuizModal';
import { StatusFilter, type StatusFilterValue } from './wordbank/StatusFilter';
import { useWordSpeech } from './wordbank/useWordSpeech';

export interface WordBankPageProps {
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

const UNGROUPED = '__ungrouped__';

function wordKey(item: WordItem): string {
  return `${item.group ?? UNGROUPED}|${item.en ?? item.name ?? ''}`;
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function WordBankPage({ contentApi, t, locale }: WordBankPageProps) {
  const [indexData, setIndexData] = useState<CourseIndex | null>(null);
  const [currentChapter, setCurrentChapter] = useState<string | null>(null);
  const [words, setWords] = useState<WordItem[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [loadingWords, setLoadingWords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizNotice, setQuizNotice] = useState(false);

  const { getStatus, setStatus, toggleStatus } = useCourseProgress(COURSES.word);
  const { speakingId, speak, stop: stopSpeaking } = useWordSpeech();

  useEffect(() => {
    let active = true;
    setLoadingIndex(true);
    safeJsonFetch<CourseIndex>(dataUrl(contentApi, COURSES.word))
      .then((json) => {
        if (!active) return;
        setIndexData(json);
        const chapters: ChapterInfo[] = json.chapters ?? json.groups ?? [];
        if (chapters.length > 0) setCurrentChapter(chapters[0].contentLink);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason));
      })
      .finally(() => {
        if (active) setLoadingIndex(false);
      });
    return () => {
      active = false;
    };
  }, [contentApi]);

  useEffect(() => {
    if (!currentChapter) {
      setWords([]);
      return;
    }
    let active = true;
    setLoadingWords(true);
    setError(null);
    setCollapsedGroups(new Set());
    setStatusFilter('all');
    stopSpeaking();

    safeJsonFetch<WordItem[]>(wordChapterUrl(contentApi, currentChapter))
      .then((json) => {
        if (!active) return;
        const list = Array.isArray(json) ? json : [];
        const stem = currentChapter.replace(/\.json$/i, '');
        const slugs = buildEnglishWordSlugs(list, stem);
        setWords(list.map((item, index) => ({ ...item, audioSlug: slugs[index] })));
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason));
      })
      .finally(() => {
        if (active) setLoadingWords(false);
      });

    return () => {
      active = false;
    };
  }, [contentApi, currentChapter, stopSpeaking]);

  const chapters = indexData?.chapters ?? indexData?.groups ?? [];
  const currentChapterName = chapters.find(
    (chapter) => chapter.contentLink === currentChapter,
  )?.name;
  const stem = (currentChapter ?? '').replace(/\.json$/i, '');

  const statusOf = useCallback(
    (item: WordItem): WordStatus => getStatus(wordKey(item)),
    [getStatus],
  );
  const toggleWordStatus = useCallback(
    (item: WordItem) => {
      toggleStatus(
        wordKey(item),
        { chapter: currentChapterName, zh: item.name, en: item.en },
        statusOf(item),
      );
    },
    [toggleStatus, currentChapterName, statusOf],
  );
  const setWordStatus = useCallback(
    (item: WordItem, status: WordStatus) => {
      setStatus(wordKey(item), status, {
        chapter: currentChapterName,
        zh: item.name,
        en: item.en,
      });
    },
    [setStatus, currentChapterName],
  );

  const statusCounts: Record<StatusFilterValue, number> = useMemo(() => {
    const counts: Record<StatusFilterValue, number> = {
      all: words.length,
      pending: 0,
      learning: 0,
      mastered: 0,
    };
    words.forEach((item) => {
      counts[statusOf(item)] += 1;
    });
    return counts;
  }, [words, statusOf]);

  const visibleWords = useMemo(
    () =>
      statusFilter === 'all'
        ? words
        : words.filter((item) => statusOf(item) === statusFilter),
    [words, statusFilter, statusOf],
  );

  const groups = useMemo(() => {
    const map = new Map<string, WordItem[]>();
    visibleWords.forEach((item) => {
      const group = item.group?.trim() ? item.group : UNGROUPED;
      const list = map.get(group) ?? [];
      list.push(item);
      map.set(group, list);
    });
    return [...map.entries()];
  }, [visibleWords]);

  const learningWords = useMemo(
    () => words.filter((item) => statusOf(item) === 'learning'),
    [words, statusOf],
  );

  const toggleGroup = (name: string) => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const actionButtonStyle = {
    padding: '6px 14px',
    fontSize: 13,
    borderRadius: 99,
    border: '1px solid #d0d0d0',
    background: '#fff',
    color: '#333',
    cursor: 'pointer',
  } as const;

  if (loadingIndex) {
    return <div style={{ padding: 24 }}>{t('englishword.loading')}</div>;
  }
  if (error) {
    return (
      <div style={{ padding: 24, color: '#c62828' }}>
        {t('englishword.error')}: {error}
      </div>
    );
  }
  if (!indexData) {
    return <div style={{ padding: 24 }}>{t('englishword.noData')}</div>;
  }

  const chapterTitle = chapters.find((chapter) => chapter.contentLink === currentChapter);

  return (
    <div style={{ paddingBottom: 40 }}>
      <div
        style={{
          margin: '16px 18px 22px',
          background: '#fafbfc',
          border: '1px solid #eaeaea',
          borderRadius: 14,
          padding: '12px 14px',
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        {chapters.map((chapter) => {
          const active = chapter.contentLink === currentChapter;
          return (
            <button
              type="button"
              key={chapter.contentLink}
              onClick={() => setCurrentChapter(chapter.contentLink)}
              style={{
                padding: '9px 20px',
                fontSize: 15,
                fontWeight: active ? 720 : 480,
                borderRadius: 99,
                border: `1px solid ${active ? '#1976d2' : '#cfcfcf'}`,
                background: active ? '#1976d2' : '#f4f6f8',
                color: active ? '#fff' : '#333',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {getGradeLabel(t, chapter.name)}
            </button>
          );
        })}
      </div>

      {chapterTitle && (
        <h2 style={{ margin: '0 22px 26px', fontSize: 21, fontWeight: 605 }}>
          {locale === 'zh-CN' ? chapterTitle.name : chapterTitle.en || chapterTitle.name}
        </h2>
      )}

      {loadingWords && <div style={{ padding: '16px 24px' }}>{t('englishword.loadingWords')}</div>}
      {!loadingWords && words.length === 0 && (
        <div style={{ padding: '16px 24px' }}>{t('englishword.noWords')}</div>
      )}

      {!loadingWords && words.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 8, margin: '8px 0 12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setCollapsedGroups(new Set())}
              style={actionButtonStyle}
            >
              {t('englishword.expandAll')}
            </button>
            <button
              type="button"
              onClick={() => setCollapsedGroups(new Set(groups.map(([name]) => name)))}
              style={actionButtonStyle}
            >
              {t('englishword.collapseAll')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (learningWords.length >= 10) {
                  setQuizNotice(false);
                  setQuizOpen(true);
                } else {
                  setQuizNotice(true);
                }
              }}
              style={actionButtonStyle}
            >
              {t('englishword.quizButton')}
            </button>
            <button
              type="button"
              onClick={() => setZhReadMode((mode) => (mode === 'zh' ? 'yue' : 'zh'))}
              style={{
                ...actionButtonStyle,
                ...(zhReadMode === 'yue'
                  ? { background: '#f9f0ff', borderColor: '#d3adf9', color: '#722ed1' }
                  : {}),
              }}
              title={t('englishword.zhReadTip')}
            >
              🎙{' '}
              {zhReadMode === 'yue'
                ? t('englishword.zhReadYue')
                : t('englishword.zhReadNormal')}
            </button>
          </div>
          {quizNotice && (
            <div style={{ margin: '0 0 12px', color: '#c62828', fontSize: 13 }}>
              {t('englishword.quizNotEnough')}
            </div>
          )}
          <div style={{ margin: '0 22px 18px' }}>
            <StatusFilter value={statusFilter} counts={statusCounts} t={t} onChange={setStatusFilter} />
          </div>
        </>
      )}

      {!loadingWords && visibleWords.length === 0 && words.length > 0 && (
        <div style={{ padding: '16px 24px', color: '#888' }}>{t('englishword.filterNoMatch')}</div>
      )}

      {groups.map(([groupName, items]) => (
        <GroupSection
          key={groupName}
          groupName={groupName}
          items={items}
          wordKey={wordKey}
          stem={stem}
          contentApi={contentApi}
          t={t}
          collapsed={collapsedGroups.has(groupName)}
          onToggle={toggleGroup}
          speakingId={speakingId}
          onSpeak={speak}
          getStatus={statusOf}
          onToggleStatus={toggleWordStatus}
          zhReadMode={zhReadMode}
        />
      ))}

      <QuizModal
        open={quizOpen}
        onClose={() => setQuizOpen(false)}
        words={words}
        stem={stem}
        contentApi={contentApi}
        t={t}
        getStatus={statusOf}
        setStatus={setWordStatus}
      />
    </div>
  );
}

WordBankPage.displayName = 'WordBankPage';
