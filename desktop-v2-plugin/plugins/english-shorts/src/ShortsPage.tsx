import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';
import { playMp3OrSpeak } from './audioPlayback';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { Modal } from './Modal';
import { COURSES, dataUrl, shortsChapterUrl } from './paths';
import { useCourseProgress, type WordStatus } from './progress';
import type { CourseIndex, ShortPhrase } from './types';
import { slugify } from './voiceAssets';

export interface ShortsPageProps {
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

type StatusFilterValue = 'all' | WordStatus;
type ZhReadMode = 'zh' | 'yue';

interface ShortItem extends ShortPhrase {
  en: string;
  name: string;
  audioSlug?: string;
  audioUrlEn?: string;
  audioUrlZh?: string;
  audioUrlYue?: string;
}

interface ShortGroup {
  id: string;
  name: string;
  en: string;
  icon: string;
  items: ShortItem[];
}

interface ShortsData {
  title: string;
  description: string;
  groups: ShortGroup[];
}

interface GroupSource {
  name?: string;
  en?: string;
  icon?: string;
  contentLink?: string;
  items?: unknown;
}

interface QuizItem {
  key: string;
  group: string;
  en: string;
  name: string;
  audioUrlEn?: string;
  audioUrlZh?: string;
  audioUrlYue?: string;
}

interface QuizQuestion {
  item: QuizItem;
  options: string[];
}

interface AnswerRecord {
  item: QuizItem;
  correct: boolean;
  selected: string;
}

const SLOW_RATE = 0.62;
const GAP_MS = 650;
const QUIZ_SIZE = 10;

const STATUS_ORDER: StatusFilterValue[] = ['all', 'pending', 'learning', 'mastered'];

const STATUS_LABELS: Record<PluginLocale, Record<StatusFilterValue, string>> = {
  'zh-CN': { all: '全部', pending: '待学习', learning: '学习中', mastered: '已学会' },
  'zh-TW': { all: '全部', pending: '待學習', learning: '學習中', mastered: '已學會' },
  en: { all: 'All', pending: 'Not learned', learning: 'Learning', mastered: 'Mastered' },
};

const STATUS_STYLES: Record<WordStatus, { bg: string; border: string; color: string }> = {
  pending: { bg: '#fff', border: '#d0d0d0', color: '#333' },
  learning: { bg: '#e6f4ff', border: '#91caff', color: '#0958d9' },
  mastered: { bg: '#f6ffed', border: '#b7eb8f', color: '#389e0d' },
};

function asText(value: unknown): string {
  if (value == null) return '';
  return (typeof value === 'string' ? value : String(value)).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toShortItem(raw: unknown): ShortItem | null {
  if (!isRecord(raw)) return null;
  const en = asText(raw.en) || asText(raw.en_sentense);
  const name = asText(raw.name) || asText(raw.zh) || asText(raw.zh_sentense);
  if (!en && !name) return null;
  return { ...(raw as ShortPhrase), en, name };
}

function toShortItems(value: unknown): ShortItem[] {
  const convert = (list: unknown[]): ShortItem[] =>
    list.map(toShortItem).filter((item): item is ShortItem => item !== null);
  if (Array.isArray(value)) return convert(value);
  if (isRecord(value)) {
    for (const key of ['items', 'phrases', 'shorts', 'sentences']) {
      const candidate = value[key];
      if (Array.isArray(candidate)) return convert(candidate);
    }
  }
  return [];
}

/** 与 VoiceAdmin pushEntry 一致：英文 slug 优先，同组重复依次加 -2、-3，中文无字母时回退 stem_序号。 */
function buildShortSlugs(items: ShortItem[], stem: string): string[] {
  const used = new Set<string>();
  return items.map((item, index) => {
    const en = asText(item.en) || asText(item.en_sentense);
    const zh = asText(item.name) || asText(item.zh) || asText(item.zh_sentense);
    if (!en && !zh) return '';
    let slug = slugify(en) || slugify(zh);
    if (!slug) slug = `${stem}_${String(index + 1).padStart(3, '0')}`;
    if (!used.has(slug)) {
      used.add(slug);
      return slug;
    }
    for (let n = 2; ; n += 1) {
      const candidate = `${slug}-${n}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  });
}

function decorateGroup(group: ShortGroup, contentApi: ContentApi): ShortGroup {
  const slugs = buildShortSlugs(group.items, group.id);
  return {
    ...group,
    items: group.items.map((item, index) => {
      const slug = slugs[index] ?? '';
      const audioPath = (lang: 'en' | 'zh' | 'yue') =>
        slug ? contentApi.assetUrl(COURSES.shorts, `audio/${group.id}/${slug}_${lang}.mp3`) : '';
      return {
        ...item,
        audioSlug: slug,
        audioUrlEn: audioPath('en'),
        audioUrlZh: audioPath('zh'),
        audioUrlYue: audioPath('yue'),
      };
    }),
  };
}

function pickCopy(index: CourseIndex, locale: PluginLocale): { title: string; description: string } {
  if (locale === 'en') {
    return {
      title: asText(index.titleEn) || asText(index.title),
      description: asText(index.descriptionEn) || asText(index.description),
    };
  }
  if (locale === 'zh-TW') {
    return {
      title: asText(index.titleZhTW) || asText(index.title),
      description: asText(index.description) || asText(index.descriptionEn),
    };
  }
  return {
    title: asText(index.title),
    description: asText(index.description) || asText(index.descriptionEn),
  };
}

function shuffle<T>(list: T[]): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function buildOptions(item: QuizItem, pool: QuizItem[]): string[] {
  const options = [item.en];
  for (const candidate of shuffle(pool)) {
    if (options.length >= 4) break;
    if (candidate.key === item.key) continue;
    if (options.includes(candidate.en)) continue;
    options.push(candidate.en);
  }
  return shuffle(options);
}

function makeFormatter(t: Translate) {
  return (key: string, vars: Record<string, string | number> = {}): string =>
    t(key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ''));
}

function StatusFilter({
  value,
  counts,
  labels,
  onChange,
}: {
  value: StatusFilterValue;
  counts: Record<StatusFilterValue, number>;
  labels: Record<StatusFilterValue, string>;
  onChange: (value: StatusFilterValue) => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {STATUS_ORDER.map((key) => {
        const active = value === key;
        const style = key === 'all' ? { bg: '#f0f0f0', border: '#bfbfbf', color: '#333' } : STATUS_STYLES[key];
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            style={{
              padding: '6px 14px',
              fontSize: 13,
              borderRadius: 99,
              border: `1px solid ${active ? style.border : '#e0e0e0'}`,
              background: active ? style.bg : '#fff',
              color: active ? style.color : '#888',
              cursor: 'pointer',
              fontWeight: active ? 600 : 400,
            }}
          >
            {labels[key]} ({counts[key] ?? 0})
          </button>
        );
      })}
    </div>
  );
}

function StatusButton({
  status,
  label,
  onClick,
}: {
  status: WordStatus;
  label: string;
  onClick: () => void;
}) {
  const style = STATUS_STYLES[status];
  return (
    <button
      type="button"
      disabled={status === 'mastered'}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      style={{
        padding: '3px 12px',
        fontSize: 12,
        borderRadius: 99,
        border: `1px solid ${style.border}`,
        background: style.bg,
        color: style.color,
        cursor: status === 'mastered' ? 'not-allowed' : 'pointer',
        fontWeight: 500,
      }}
    >
      {label}
    </button>
  );
}

function ShortQuizModal({
  items,
  getStatus,
  setStatus,
  scopeName,
  open,
  t,
  zhReadMode,
  onClose,
  onFinish,
}: {
  items: QuizItem[];
  getStatus: (item: QuizItem) => WordStatus;
  setStatus: (item: QuizItem, status: WordStatus) => void;
  scopeName: string;
  open: boolean;
  t: Translate;
  zhReadMode: ZhReadMode;
  onClose: () => void;
  onFinish?: (correctCount: number) => void;
}) {
  const [phase, setPhase] = useState<'intro' | 'quiz' | 'result'>('intro');
  const [pool, setPool] = useState<QuizQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [results, setResults] = useState<AnswerRecord[]>([]);
  const [marked, setMarked] = useState(0);
  const [sourceItems, setSourceItems] = useState<QuizItem[]>([]);
  const voiceRef = useRef<ReturnType<typeof playMp3OrSpeak> | null>(null);
  const resultsRef = useRef<AnswerRecord[]>([]);
  const fmt = useMemo(() => makeFormatter(t), [t]);

  const unlearned = useMemo(() => items.filter((item) => getStatus(item) !== 'mastered'), [items, getStatus]);
  const current = pool[idx];
  const correctCount = results.filter((record) => record.correct).length;
  const wrongRecords = results.filter((record) => !record.correct);

  useEffect(() => {
    if (!open) return;
    voiceRef.current?.cancel();
    voiceRef.current = null;
    setPhase('intro');
    setPool([]);
    setIdx(0);
    setSelected(null);
    setResults([]);
    setMarked(0);
    resultsRef.current = [];
  }, [open]);

  useEffect(() => {
    if (!open || phase !== 'quiz' || !current) return;
    voiceRef.current?.cancel();
    const yue = zhReadMode === 'yue';
    voiceRef.current = playMp3OrSpeak({
      url: yue ? current.item.audioUrlYue : current.item.audioUrlZh,
      text: current.item.name,
      lang: yue ? 'zh-HK' : 'zh-CN',
    });
    return () => {
      voiceRef.current?.cancel();
      voiceRef.current = null;
    };
  }, [open, phase, idx, current, zhReadMode]);

  const replay = useCallback(() => {
    if (!current) return;
    voiceRef.current?.cancel();
    const yue = zhReadMode === 'yue';
    voiceRef.current = playMp3OrSpeak({
      url: yue ? current.item.audioUrlYue : current.item.audioUrlZh,
      text: current.item.name,
      lang: yue ? 'zh-HK' : 'zh-CN',
    });
  }, [current, zhReadMode]);

  const begin = useCallback(
    (source: QuizItem[]) => {
      if (source.length === 0) return;
      voiceRef.current?.cancel();
      setSourceItems(source);
      setPool(
        shuffle(source)
          .slice(0, Math.min(QUIZ_SIZE, source.length))
          .map((item) => ({ item, options: buildOptions(item, source) })),
      );
      setIdx(0);
      setSelected(null);
      setResults([]);
      setMarked(0);
      resultsRef.current = [];
      setPhase('quiz');
    },
    [],
  );

  const finish = useCallback(() => {
    voiceRef.current?.cancel();
    const records = resultsRef.current;
    const right = records.filter((record) => record.correct);
    right.forEach((record) => setStatus(record.item, 'mastered'));
    setMarked(right.length);
    setResults(records);
    setPhase('result');
    onFinish?.(right.length);
  }, [onFinish, setStatus]);

  const goNext = useCallback(() => {
    if (idx + 1 >= pool.length) {
      finish();
      return;
    }
    setSelected(null);
    setIdx((value) => value + 1);
  }, [finish, idx, pool.length]);

  const choose = useCallback(
    (option: string) => {
      if (!current || selected !== null) return;
      const correct = option === current.item.en;
      const record: AnswerRecord = { item: current.item, correct, selected: option };
      resultsRef.current = [...resultsRef.current, record];
      setResults(resultsRef.current);
      setSelected(option);
      playMp3OrSpeak({
        url: current.item.audioUrlEn,
        text: current.item.en,
        lang: 'en-US',
      });
    },
    [current, selected],
  );

  const buttonStyle: CSSProperties = {
    border: '1px solid #d9d9d9',
    background: '#fff',
    borderRadius: 8,
    padding: '8px 16px',
    fontSize: 14,
    cursor: 'pointer',
  };
  const primaryStyle: CSSProperties = {
    ...buttonStyle,
    background: '#1677ff',
    borderColor: '#1677ff',
    color: '#fff',
    fontWeight: 500,
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      title={<span style={{ fontSize: 16, fontWeight: 600 }}>{scopeName}</span>}
      width={560}
      onClose={onClose}
    >
      <div style={{ padding: '18px 20px 22px', fontFamily: 'inherit' }}>
        {phase === 'intro' && (
          <>
            <div style={{ color: '#888', fontSize: 13, marginBottom: 18 }}>
              {fmt('englishShorts.quizIntro', { scope: scopeName, n: items.length, m: unlearned.length })}
            </div>
            {items.length === 0 ? (
              <div style={{ color: '#999', marginBottom: 18 }}>{t('englishShorts.quizEmpty')}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
                <button type="button" onClick={() => begin(items)} style={primaryStyle}>
                  {fmt('englishShorts.quizStartAll', { n: items.length })}
                </button>
                <button
                  type="button"
                  onClick={() => begin(unlearned)}
                  disabled={unlearned.length === 0}
                  style={buttonStyle}
                >
                  {fmt('englishShorts.quizStartUnlearned', { m: unlearned.length })}
                </button>
              </div>
            )}
            <div style={{ textAlign: 'right' }}>
              <button type="button" onClick={onClose} style={buttonStyle}>
                {t('englishShorts.quizClose')}
              </button>
            </div>
          </>
        )}

        {phase === 'quiz' && current && (
          <>
            <div style={{ color: '#999', fontSize: 13, marginBottom: 8 }}>
              {fmt('englishShorts.quizProgress', { i: idx + 1, n: pool.length })}
            </div>
            <div style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.4, marginBottom: 10 }}>
              {current.item.name}
            </div>
            <button
              type="button"
              onClick={replay}
              style={{ ...buttonStyle, padding: '5px 12px', fontSize: 13, marginBottom: 16 }}
            >
              🔊 {t('englishShorts.quizReplay')}
            </button>
            <div style={{ display: 'grid', gap: 10 }}>
              {current.options.map((option, optionIndex) => {
                const isAnswer = option === current.item.en;
                const isWrongPick = selected === option && !isAnswer;
                const border = selected === null ? '#d9d9d9' : isAnswer ? '#52c41a' : isWrongPick ? '#ff4d4f' : '#e8e8e8';
                const background =
                  selected === null ? '#fff' : isAnswer ? '#f6ffed' : isWrongPick ? '#fff2f0' : '#fff';
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={selected !== null}
                    onClick={() => choose(option)}
                    style={{
                      ...buttonStyle,
                      textAlign: 'left',
                      border: `1px solid ${border}`,
                      background,
                      cursor: selected === null ? 'pointer' : 'default',
                      opacity: selected !== null && !isAnswer && !isWrongPick ? 0.65 : 1,
                    }}
                  >
                    {String.fromCharCode(65 + optionIndex)}. {option}
                  </button>
                );
              })}
            </div>
            {selected !== null && (
              <div
                style={{
                  marginTop: 14,
                  fontSize: 15,
                  color: selected === current.item.en ? '#389e0d' : '#cf1322',
                  fontWeight: 600,
                }}
              >
                {selected === current.item.en
                  ? `✅ ${t('englishShorts.quizCorrect')}`
                  : `❌ ${t('englishShorts.quizWrong')} ${current.item.en}`}
              </div>
            )}
            <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" onClick={onClose} style={buttonStyle}>
                {t('englishShorts.quizClose')}
              </button>
              <button type="button" onClick={goNext} disabled={selected === null} style={primaryStyle}>
                {idx + 1 >= pool.length ? t('englishShorts.quizFinish') : t('englishShorts.quizNext')}
              </button>
            </div>
          </>
        )}

        {phase === 'result' && (
          <>
            <h2 style={{ margin: '0 0 10px', fontSize: 19 }}>
              {fmt('englishShorts.quizScore', { n: correctCount, total: results.length })}
            </h2>
            {marked > 0 && (
              <div
                style={{
                  padding: '8px 12px',
                  marginBottom: 12,
                  background: '#f6ffed',
                  border: '1px solid #b7eb8f',
                  borderRadius: 8,
                  color: '#389e0d',
                  fontSize: 14,
                }}
              >
                {fmt('englishShorts.quizMarked', { n: marked })}
              </div>
            )}
            {wrongRecords.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                  {t('englishShorts.quizReviewWrong')}
                </div>
                {wrongRecords.map((record, index) => (
                  <div
                    key={`${record.item.key}-${index}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '6px 0',
                      borderBottom: '1px solid #f0f0f0',
                      fontSize: 14,
                    }}
                  >
                    <span>{record.item.name}</span>
                    <span style={{ fontWeight: 600 }}>{record.item.en}</span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => begin(sourceItems.length > 0 ? sourceItems : items)}
                style={buttonStyle}
                disabled={items.length === 0}
              >
                {t('englishShorts.quizAgain')}
              </button>
              <button type="button" onClick={onClose} style={primaryStyle}>
                {t('englishShorts.quizClose')}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function ShortsPage({ contentApi, t, locale }: ShortsPageProps) {
  const { getStatus, setStatus, toggleStatus } = useCourseProgress('EnglishShorts');
  const [data, setData] = useState<ShortsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showChinese, setShowChinese] = useState(true);
  const [slow, setSlow] = useState(false);
  const [zhReadMode, setZhReadMode] = useState<ZhReadMode>('zh');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [quizScope, setQuizScope] = useState('all');
  const [quizOpen, setQuizOpen] = useState(false);
  const [synced, setSynced] = useState<number | null>(null);

  const handleRef = useRef<ReturnType<typeof playMp3OrSpeak> | null>(null);
  const queueRef = useRef<Array<{ item: QuizItem; key: string }> | null>(null);
  const gapTimerRef = useRef<number | null>(null);
  const slowRef = useRef(slow);
  const sessionRef = useRef(0);
  const fmt = useMemo(() => makeFormatter(t), [t]);
  const labels = STATUS_LABELS[locale];

  useEffect(() => {
    slowRef.current = slow;
  }, [slow]);

  const clearGapTimer = useCallback(() => {
    if (gapTimerRef.current !== null) {
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      sessionRef.current += 1;
      handleRef.current?.cancel();
      handleRef.current = null;
      if (gapTimerRef.current !== null) window.clearTimeout(gapTimerRef.current);
    },
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const index = await safeJsonFetch<CourseIndex>(dataUrl(contentApi, COURSES.shorts));
      const inline = Array.isArray(index.groups) ? (index.groups as GroupSource[]) : [];
      const chapters = Array.isArray(index.chapters) ? (index.chapters as GroupSource[]) : [];
      const sources = inline.some((group) => Array.isArray(group.items))
        ? inline
        : chapters.length > 0
          ? chapters
          : inline;
      const groups = await Promise.all(
        sources.map(async (source, indexInSources) => {
          const link = asText(source.contentLink).replace(/^content\//i, '');
          const stem = link.replace(/\.json$/i, '') || `group-${indexInSources + 1}`;
          let rawItems: unknown;
          if (Array.isArray(source.items)) {
            rawItems = source.items;
          } else {
            try {
              rawItems = await safeJsonFetch<unknown>(
                shortsChapterUrl(contentApi, link || `${stem}.json`),
              );
            } catch (loadError) {
              console.warn(`Failed to load EnglishShorts group "${stem}":`, loadError);
              rawItems = [];
            }
          }
          return decorateGroup(
            {
              id: stem,
              name: asText(source.name) || stem,
              en: asText(source.en),
              icon: asText(source.icon) || '🙇',
              items: toShortItems(rawItems),
            },
            contentApi,
          );
        }),
      );
      const copy = pickCopy(index, locale);
      setData({
        title: copy.title || t('englishShorts.title'),
        description: copy.description || t('englishShorts.description'),
        groups,
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [contentApi, locale, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const itemKey = useCallback((group: string, en: string) => `${group}|${en}`, []);
  const getQuizStatus = useCallback(
    (item: QuizItem) => getStatus(item.key),
    [getStatus],
  );
  const setQuizStatus = useCallback(
    (item: QuizItem, status: WordStatus) =>
      setStatus(item.key, status, { chapter: item.group, zh: item.name, en: item.en }),
    [setStatus],
  );

  const allItems: QuizItem[] = useMemo(
    () =>
      data
        ? data.groups.flatMap((group) =>
            group.items.map((item) => ({
              ...item,
              group: group.id,
              key: itemKey(group.id, item.en),
            })),
          )
        : [],
    [data, itemKey],
  );

  const itemsByGroup = useMemo(() => {
    const map: Record<string, QuizItem[]> = {};
    allItems.forEach((item) => {
      (map[item.group] ??= []).push(item);
    });
    return map;
  }, [allItems]);

  const visibleIn = useCallback(
    (groupId: string): QuizItem[] => {
      const list = itemsByGroup[groupId] ?? [];
      if (statusFilter === 'all') return list;
      return list.filter((item) => getQuizStatus(item) === statusFilter);
    },
    [getQuizStatus, itemsByGroup, statusFilter],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilterValue, number> = { all: allItems.length, pending: 0, learning: 0, mastered: 0 };
    allItems.forEach((item) => {
      counts[getQuizStatus(item)] += 1;
    });
    return counts;
  }, [allItems, getQuizStatus]);

  const learnedIn = useCallback(
    (groupId: string) => (itemsByGroup[groupId] ?? []).filter((item) => getQuizStatus(item) === 'mastered').length,
    [getQuizStatus, itemsByGroup],
  );

  const stop = useCallback(() => {
    sessionRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    clearGapTimer();
    queueRef.current = null;
    setActiveKey(null);
    setProgress(null);
  }, [clearGapTimer]);

  const speakOne = useCallback(
    (item: QuizItem, key: string, session: number, position: number, total: number) => {
      handleRef.current = playMp3OrSpeak({
        url: item.audioUrlEn,
        text: item.en,
        lang: 'en-US',
        rate: slowRef.current ? SLOW_RATE : 1,
        onStart: () => {
          if (sessionRef.current !== session) return;
          setActiveKey(key);
          setProgress(total > 1 ? { i: position + 1, n: total } : null);
        },
        onEnd: () => {
          if (sessionRef.current !== session) return;
          const queue = queueRef.current;
          const nextPosition = position + 1;
          if (!queue || nextPosition >= queue.length) {
            queueRef.current = null;
            handleRef.current = null;
            setActiveKey(null);
            setProgress(null);
            return;
          }
          gapTimerRef.current = window.setTimeout(() => {
            if (sessionRef.current !== session) return;
            const next = queue[nextPosition];
            speakOne(next.item, next.key, session, nextPosition, queue.length);
          }, GAP_MS);
        },
      });
    },
    [],
  );

  const playItem = useCallback(
    (item: QuizItem, key: string, lang: 'en' | 'zh' = 'en') => {
      stop();
      const session = sessionRef.current;
      const yue = lang === 'zh' && zhReadMode === 'yue';
      const url = lang === 'zh' ? (yue ? item.audioUrlYue : item.audioUrlZh) : item.audioUrlEn;
      handleRef.current = playMp3OrSpeak({
        url,
        text: lang === 'zh' ? item.name : item.en,
        lang: yue ? 'zh-HK' : lang === 'zh' ? 'zh-CN' : 'en-US',
        rate: slowRef.current ? SLOW_RATE : 1,
        onStart: () => {
          if (sessionRef.current !== session) return;
          setActiveKey(key);
        },
        onEnd: () => {
          if (sessionRef.current !== session) return;
          handleRef.current = null;
          setActiveKey(null);
        },
      });
    },
    [stop, zhReadMode],
  );

  const playQueue = useCallback(
    (queue: Array<{ item: QuizItem; key: string }>) => {
      stop();
      if (queue.length === 0) return;
      const session = sessionRef.current;
      queueRef.current = queue;
      setExpandedIds((previous) => {
        const next = new Set(previous);
        queue.forEach(({ key }) => {
          const group = key.split('|')[0];
          next.add(group);
        });
        return next;
      });
      speakOne(queue[0].item, queue[0].key, session, 0, queue.length);
    },
    [speakOne, stop],
  );

  const playGroup = useCallback(
    (group: ShortGroup) =>
      playQueue(
        visibleIn(group.id).map((item) => ({ item, key: item.key })),
      ),
    [playQueue, visibleIn],
  );

  const playAll = useCallback(() => {
    playQueue(allItems.map((item) => ({ item, key: item.key })));
  }, [allItems, playQueue]);

  const toggleGroup = useCallback((id: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const setAllExpanded = useCallback(
    (expand: boolean) => {
      if (!data) return;
      setExpandedIds(expand ? new Set(data.groups.map((group) => group.id)) : new Set());
    },
    [data],
  );

  const openQuiz = useCallback(
    (scope: string) => {
      stop();
      setSynced(null);
      setQuizScope(scope);
      setQuizOpen(true);
    },
    [stop],
  );

  const quizItems = quizScope === 'all' ? allItems : itemsByGroup[quizScope] ?? [];
  const quizName = useMemo(() => {
    if (quizScope === 'all') return t('englishShorts.title');
    const group = data?.groups.find((candidate) => candidate.id === quizScope);
    return group ? `${group.icon} ${group.name}` : '';
  }, [data, quizScope, t]);

  const buttonBase: CSSProperties = {
    border: '1px solid #d9d9d9',
    background: '#fff',
    borderRadius: 8,
    padding: '6px 14px',
    fontSize: 14,
    cursor: 'pointer',
    lineHeight: 1.4,
  };
  const toggleOn: CSSProperties = {
    ...buttonBase,
    background: '#e6f4ff',
    borderColor: '#91caff',
    color: '#0958d9',
    fontWeight: 500,
  };
  const totalCount = data?.groups.reduce((sum, group) => sum + group.items.length, 0) ?? 0;

  return (
    <div
      style={{
        minHeight: '100vh',
        padding: '20px 16px 48px',
        background: 'linear-gradient(180deg,#f7fbff 0%,#fdf7f0 100%)',
        fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      }}
    >
      <div style={{ maxWidth: 1080, margin: '0 auto' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setAllExpanded(true)} style={buttonBase} disabled={!data}>
              {t('englishShorts.expandAll')}
            </button>
            <button type="button" onClick={() => setAllExpanded(false)} style={buttonBase} disabled={!data}>
              {t('englishShorts.collapseAll')}
            </button>
            <button
              type="button"
              onClick={() => setShowChinese((value) => !value)}
              style={showChinese ? toggleOn : buttonBase}
            >
              {t('englishShorts.showChinese')}
            </button>
            <button
              type="button"
              onClick={() => setZhReadMode((mode) => (mode === 'zh' ? 'yue' : 'zh'))}
              style={zhReadMode === 'yue' ? toggleOn : buttonBase}
              title={t('englishShorts.zhReadTip')}
            >
              🎙 {zhReadMode === 'yue' ? t('englishShorts.zhReadYue') : t('englishShorts.zhReadNormal')}
            </button>
            <button type="button" onClick={() => setSlow((value) => !value)} style={slow ? toggleOn : buttonBase}>
              🐢 {t('englishShorts.slow')}
            </button>
            <button type="button" onClick={playAll} style={toggleOn} disabled={!data || totalCount === 0}>
              ▶ {t('englishShorts.playAll')}
            </button>
            <button type="button" onClick={stop} style={buttonBase}>
              ■ {t('englishShorts.stop')}
            </button>
            <button type="button" onClick={() => openQuiz('all')} style={buttonBase} disabled={!data || totalCount === 0}>
              ✏️ {t('englishShorts.quizAll')}
            </button>
          </div>
        </div>

        {!loading && !error && data && (
          <div style={{ marginBottom: 14 }}>
            <StatusFilter value={statusFilter} counts={statusCounts} labels={labels} onChange={setStatusFilter} />
          </div>
        )}

        {progress && (
          <div
            style={{
              marginBottom: 12,
              padding: '8px 14px',
              background: '#fff7e6',
              border: '1px solid #ffd591',
              borderRadius: 8,
              fontSize: 14,
              color: '#ad6800',
            }}
          >
            🔊 {fmt('englishShorts.playing', { i: progress.i, n: progress.n })}
          </div>
        )}

        {synced !== null && (
          <div
            style={{
              marginBottom: 12,
              padding: '8px 14px',
              background: '#f6ffed',
              border: '1px solid #b7eb8f',
              borderRadius: 8,
              fontSize: 14,
              color: '#389e0d',
            }}
          >
            ✅ {fmt('englishShorts.quizMarked', { n: synced })}
          </div>
        )}

        {loading && (
          <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>{t('englishShorts.loading')}</div>
        )}

        {error && (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <div style={{ color: '#cf1322', marginBottom: 12 }}>
              {t('englishShorts.loadFailed')}：{error}
            </div>
            <button type="button" onClick={() => void load()} style={buttonBase}>
              {t('englishShorts.retry')}
            </button>
          </div>
        )}

        {!loading && !error && data && (
          <>
            <div style={{ color: '#aaa', fontSize: 13, marginBottom: 14 }}>{t('englishShorts.clickToPlay')}</div>
            {data.groups.map((group) => {
              const open = expandedIds.has(group.id);
              const groupItems = visibleIn(group.id);
              if (groupItems.length === 0) return null;
              const learned = learnedIn(group.id);
              return (
                <section
                  key={group.id}
                  style={{
                    marginBottom: 12,
                    border: '1px solid #e8e8e8',
                    borderRadius: 12,
                    background: '#fff',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px' }}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={open}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                        flex: 1,
                        minWidth: 0,
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ color: '#999', fontSize: 14, width: 12 }}>{open ? '▾' : '▸'}</span>
                      <span style={{ fontSize: 17, fontWeight: 600, color: '#1f1f1f' }}>
                        {group.icon} {group.name}
                      </span>
                      <span style={{ color: '#aaa', fontSize: 13 }}>{group.en}</span>
                      <span style={{ color: '#bbb', fontSize: 12 }}>
                        {fmt('englishShorts.groupCount', { n: groupItems.length })}
                      </span>
                      <span style={{ fontSize: 12, color: learned > 0 ? '#389e0d' : '#ccc' }}>
                        ✓ {fmt('englishShorts.learnedCount', { n: learned, total: group.items.length })}
                      </span>
                    </button>
                    <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => playGroup(group)}
                        style={{ ...buttonBase, padding: '4px 12px', fontSize: 13 }}
                      >
                        ▶ {t('englishShorts.playGroup')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openQuiz(group.id)}
                        style={{ ...buttonBase, padding: '4px 12px', fontSize: 13 }}
                      >
                        ✏️ {t('englishShorts.quizGroup')}
                      </button>
                    </div>
                  </div>

                  {open && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill,minmax(184px,1fr))',
                        gap: 12,
                        padding: '0 16px 16px',
                      }}
                    >
                      {groupItems.map((item) => {
                        const active = activeKey === item.key;
                        const status = getQuizStatus(item);
                        return (
                          <div
                            key={item.key}
                            onClick={() => playItem(item, item.key)}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter' && event.key !== ' ') return;
                              event.preventDefault();
                              playItem(item, item.key);
                            }}
                            role="button"
                            tabIndex={0}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              textAlign: 'left',
                              padding: '14px 16px',
                              borderRadius: 12,
                              border: active ? '2px solid #1677ff' : '1px solid #e8e8e8',
                              background: active ? '#f0f7ff' : '#fff',
                              boxShadow: active
                                ? '0 6px 18px rgba(22,119,255,.18)'
                                : '0 1px 3px rgba(0,0,0,.05)',
                              cursor: 'pointer',
                              transition: 'transform .12s, box-shadow .12s, border-color .12s',
                              transform: active ? 'translateY(-2px)' : 'none',
                            }}
                          >
                            <div
                              onClick={(event) => {
                                event.stopPropagation();
                                playItem(item, item.key, 'en');
                              }}
                              title={t('englishShorts.clickToPlay')}
                              style={{
                                fontSize: 16,
                                fontWeight: 600,
                                color: active ? '#0958d9' : '#1f1f1f',
                                lineHeight: 1.4,
                                cursor: 'pointer',
                              }}
                            >
                              {item.en}
                            </div>
                            {showChinese && (
                              <div
                                onClick={(event) => {
                                  event.stopPropagation();
                                  playItem(item, item.key, 'zh');
                                }}
                                title={t('englishShorts.clickToPlay')}
                                style={{
                                  fontSize: 13,
                                  color: '#888',
                                  marginTop: 6,
                                  lineHeight: 1.4,
                                  cursor: 'pointer',
                                }}
                              >
                                {item.name}
                              </div>
                            )}
                            <span
                              onClick={(event) => event.stopPropagation()}
                              style={{ marginTop: 'auto', paddingTop: 10, display: 'block' }}
                            >
                              <StatusButton
                                status={status}
                                label={labels[status]}
                                onClick={() =>
                                  toggleStatus(item.key, { chapter: group.id, zh: item.name, en: item.en }, status)
                                }
                              />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}
      </div>

      <ShortQuizModal
        items={quizItems}
        getStatus={getQuizStatus}
        setStatus={setQuizStatus}
        scopeName={quizName}
        open={quizOpen}
        t={t}
        zhReadMode={zhReadMode}
        onClose={() => setQuizOpen(false)}
        onFinish={setSynced}
      />
    </div>
  );
}

ShortsPage.displayName = 'ShortsPage';
