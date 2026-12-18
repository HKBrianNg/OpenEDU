// 英文复习：单字/短句两个 tab，各自从已学条目抽 10 题，中文提示填英文，一次填完统一提交批改。
// 进度由平台 progress-core 按登录用户从本机档案读取；旧存档缺中文时用内容源反查一次。

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { localizeGroup } from '../../english-vocabulary/src/groupNames';
import { localizeChinese } from '../../english-vocabulary/src/traditional';
import type { ContentApi, PluginLocale, ProgressApi, ProgressMap } from '../../../shared/pluginTypes';
import type { Translate } from './i18n';

export interface EnglishReviewPageProps {
  progressApi: ProgressApi;
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

interface LearnedWord {
  key: string;
  en: string;
  zh: string;
  group: string;
  chapter: string;
  course: string;
}

const COURSES = {
  words: 'EnglishWord',
  shorts: 'EnglishShorts',
} as const;

type ReviewTab = keyof typeof COURSES;
const TABS: ReviewTab[] = ['words', 'shorts'];

// EnglishWord 章节 JSON 平铺在课程根目录，EnglishShorts 分组 JSON 在 content/ 下。
const LOOKUP: Record<ReviewTab, { course: string; subDir: string }> = {
  words: { course: COURSES.words, subDir: '' },
  shorts: { course: COURSES.shorts, subDir: 'content/' },
};

const PER_ROUND = 10;

const chipBase: CSSProperties = {
  padding: '6px 14px',
  borderRadius: 999,
  border: '1px solid #e0e0e0',
  background: '#fff',
  color: '#555',
  fontSize: 13,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const buttonBase: CSSProperties = {
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #d9d9d9',
  background: '#fff',
  color: '#333',
  fontSize: 13,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const primaryButton: CSSProperties = {
  ...buttonBase,
  background: '#ff4d4f',
  border: '1px solid #ff4d4f',
  color: '#fff',
};

/** 只收单字与英文短句两个课程的已学条目，不碰基础英文300句。 */
function toWords(map: ProgressMap): LearnedWord[] {
  const result: LearnedWord[] = [];
  const allowed = new Set<string>(Object.values(COURSES));
  Object.entries(map).forEach(([key, entry]) => {
    const course = entry.course || COURSES.words;
    if (entry.status !== 'mastered' || !allowed.has(course)) return;
    const [group = '', fromKey = ''] = key.split('|');
    const en = entry.en || fromKey;
    if (!en) return;
    result.push({
      key,
      en,
      zh: entry.zh || '',
      group: group === '__ungrouped__' ? '' : group,
      chapter: entry.chapter || '',
      course,
    });
  });
  return result;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function shuffle<T>(items: T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function pickQuestions(pool: LearnedWord[], previousKeys: string[]): LearnedWord[] {
  if (pool.length <= PER_ROUND) return shuffle(pool);
  const previous = new Set(previousKeys);
  let picked = shuffle(pool).slice(0, PER_ROUND);
  // 词量够多时尽量不重复上一组，最多重试几次后就接受随机结果。
  for (let i = 0; i < 5 && picked.every((word) => previous.has(word.key)); i += 1) {
    picked = shuffle(pool).slice(0, PER_ROUND);
  }
  return picked;
}

function normalizeAnswer(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function EnglishReviewPage({ progressApi, contentApi, t, locale }: EnglishReviewPageProps) {
  const [tab, setTab] = useState<ReviewTab>('words');
  // 每个 tab 各自记住勾选的分类；空数组代表「全部分类」。
  const [selectedGroups, setSelectedGroups] = useState<Record<ReviewTab, string[]>>({
    words: [],
    shorts: [],
  });
  const [shortsGroupNames, setShortsGroupNames] = useState<Record<string, { name: string; en: string }>>({});
  const [words, setWords] = useState<LearnedWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [lookupDone, setLookupDone] = useState(false);
  const [questions, setQuestions] = useState<LearnedWord[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [graded, setGraded] = useState<Record<string, boolean> | null>(null);
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(1);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const lookupStarted = useRef(false);
  const needsLookup = useRef<Partial<Record<ReviewTab, boolean>>>({});

  useEffect(() => {
    let cancelled = false;
    void progressApi
      .readProgress()
      .then((map) => {
        if (cancelled) return;
        const list = toWords(map);
        TABS.forEach((key) => {
          needsLookup.current[key] = list.some(
            (word) => word.course === COURSES[key] && !word.zh,
          );
        });
        setWords(list);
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

  // 旧存档可能只有 <group>|<en> 没有中文；按各自课程的内容目录反查一次，离线时静默跳过。
  useEffect(() => {
    if (loading || lookupStarted.current) return;
    lookupStarted.current = true;
    setLookupDone(true);
    const pending = TABS.filter((key) => needsLookup.current[key]);
    if (!pending.length) return;
    let cancelled = false;
    void (async () => {
      const zhByCourse = new Map<string, Map<string, string>>();
      await Promise.all(
        pending.map(async (key) => {
          const { course, subDir } = LOOKUP[key];
          try {
            const index = (await fetchJson(contentApi.assetUrl(course, 'data.json'))) as {
              chapters?: { contentLink?: string }[];
            };
            const zhByEn = new Map<string, string>();
            await Promise.all(
              (index?.chapters ?? []).map(async (chapter) => {
                if (!chapter.contentLink) return;
                try {
                  const items = (await fetchJson(
                    contentApi.assetUrl(course, `${subDir}${chapter.contentLink}`),
                  )) as { name?: string; en?: string }[];
                  (Array.isArray(items) ? items : []).forEach((item) => {
                    if (item?.en && item?.name) zhByEn.set(item.en, item.name);
                  });
                } catch {
                  /* 单个章节读取失败不影响其余章节 */
                }
              }),
            );
            zhByCourse.set(course, zhByEn);
          } catch {
            /* 内容源不可用：只复习已有中文释义的条目 */
          }
        }),
      );
      if (!cancelled && zhByCourse.size > 0) {
        setWords((previous) =>
          previous.map((word) =>
            word.zh ? word : { ...word, zh: zhByCourse.get(word.course)?.get(word.en) ?? '' },
          ),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // 只在进度读取完成后启动一次，不随 words 变化重启，否则反查会被 cleanup 取消。
  }, [contentApi, loading]);

  // 短句进度里的 group 是 contentLink 的词干（如 manners），从课程目录取中文/英文分组名。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const index = (await fetchJson(contentApi.assetUrl(COURSES.shorts, 'data.json'))) as {
          chapters?: { name?: string; en?: string; contentLink?: string }[];
        };
        const names: Record<string, { name: string; en: string }> = {};
        (index?.chapters ?? []).forEach((chapter) => {
          const link = (chapter.contentLink ?? '').replace(/^content\//i, '');
          const stem = link.replace(/\.json$/i, '');
          if (stem) names[stem] = { name: chapter.name || stem, en: chapter.en || stem };
        });
        if (!cancelled) setShortsGroupNames(names);
      } catch {
        /* 目录不可用：分类退回 group id */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contentApi]);

  const counts = useMemo(() => {
    const result: Record<ReviewTab, number> = { words: 0, shorts: 0 };
    words.forEach((word) => {
      if (!word.zh) return;
      const key = TABS.find((item) => COURSES[item] === word.course);
      if (key) result[key] += 1;
    });
    return result;
  }, [words]);

  const categoryLabel = (group: string, key: ReviewTab): string => {
    if (!group) return '';
    if (key === 'words') return localizeGroup(group, locale);
    const names = shortsGroupNames[group];
    if (!names) return group;
    return locale === 'en' ? names.en : localizeChinese(names.name, locale);
  };

  // 中文提示是出题前提；分类清单与出题池都只从有中文的已学条目里生成。
  const tabWords = useMemo(
    () => words.filter((word) => word.course === COURSES[tab] && word.zh),
    [words, tab],
  );

  const categories = useMemo(() => {
    const countsByGroup = new Map<string, number>();
    tabWords.forEach((word) => {
      const group = word.group || '';
      countsByGroup.set(group, (countsByGroup.get(group) ?? 0) + 1);
    });
    return Array.from(countsByGroup, ([group, count]) => ({
      group,
      count,
      label: group ? categoryLabel(group, tab) : t('review.ungrouped'),
    })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [tabWords, tab, locale, shortsGroupNames, t]);

  const selected = selectedGroups[tab];
  const pool = useMemo(
    () => (selected.length ? tabWords.filter((word) => selected.includes(word.group || '')) : tabWords),
    [tabWords, selected],
  );

  useEffect(() => {
    if (loading || !lookupDone || questions.length || !pool.length) return;
    setQuestions(pickQuestions(pool, []));
  }, [loading, lookupDone, questions.length, pool]);

  const resetRound = () => {
    setQuestions([]);
    setAnswers({});
    setGraded(null);
    setScore(0);
    setRound(1);
  };

  const switchTab = (next: ReviewTab) => {
    if (next === tab) return;
    setTab(next);
    resetRound();
  };

  const toggleGroup = (group: string) => {
    setSelectedGroups((previous) => {
      const current = previous[tab];
      return {
        ...previous,
        [tab]: current.includes(group)
          ? current.filter((item) => item !== group)
          : [...current, group],
      };
    });
    resetRound();
  };

  const clearGroups = () => {
    setSelectedGroups((previous) => ({ ...previous, [tab]: [] }));
    resetRound();
  };

  const startNewRound = useCallback(() => {
    const picked = pickQuestions(pool, questions.map((word) => word.key));
    setQuestions(picked);
    setAnswers({});
    setGraded(null);
    setScore(0);
    setRound((value) => value + 1);
  }, [pool, questions]);

  useEffect(() => {
    if (questions.length && !graded) inputRefs.current[0]?.focus();
  }, [questions, graded]);

  const handleSubmit = () => {
    if (graded || !questions.length) return;
    const result: Record<string, boolean> = {};
    let correct = 0;
    questions.forEach((word) => {
      const ok = normalizeAnswer(answers[word.key] ?? '') === normalizeAnswer(word.en);
      result[word.key] = ok;
      if (ok) correct += 1;
    });
    setGraded(result);
    setScore(correct);
  };

  if (loadFailed) {
    return <div style={{ color: '#cf1322', fontSize: 14 }}>{t('review.loadFailed')}</div>;
  }
  if (loading) {
    return <div style={{ color: '#888', fontSize: 14 }}>{t('review.loading')}</div>;
  }

  const percent = questions.length ? Math.round((score / questions.length) * 100) : 0;
  const placeholder = t(tab === 'words' ? 'review.input.words' : 'review.input.shorts');

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => switchTab(key)}
            style={
              tab === key
                ? { ...chipBase, background: '#ff4d4f', border: '1px solid #ff4d4f', color: '#fff' }
                : chipBase
            }
          >
            {t(`review.tab.${key}`)} ({counts[key]})
          </button>
        ))}
      </div>

      {categories.length ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <span style={{ fontSize: 13, color: '#666' }}>{t('review.categoryLabel')}</span>
          <button
            type="button"
            onClick={clearGroups}
            style={
              !selected.length
                ? { ...chipBase, background: '#ff4d4f', border: '1px solid #ff4d4f', color: '#fff' }
                : chipBase
            }
          >
            {t('review.allCategories')} ({counts[tab]})
          </button>
          {categories.map((category) => (
            <button
              key={category.group}
              type="button"
              onClick={() => toggleGroup(category.group)}
              style={
                selected.includes(category.group)
                  ? { ...chipBase, background: '#ff4d4f', border: '1px solid #ff4d4f', color: '#fff' }
                  : chipBase
              }
            >
              {category.label} ({category.count})
            </button>
          ))}
        </div>
      ) : null}

      {!pool.length ? (
        <div>
          <div style={{ fontSize: 15, marginBottom: 6 }}>
            {selected.length
              ? t(tab === 'words' ? 'review.noMatch.words' : 'review.noMatch.shorts')
              : t(tab === 'words' ? 'review.empty.words' : 'review.empty.shorts')}
          </div>
          <div style={{ color: '#999', fontSize: 13, marginBottom: selected.length ? 10 : 0 }}>
            {selected.length
              ? ''
              : t(tab === 'words' ? 'review.emptyHint.words' : 'review.emptyHint.shorts')}
          </div>
          {selected.length ? (
            <button type="button" onClick={clearGroups} style={buttonBase}>
              {t('review.clearFilter')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 5,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 14px',
              background: '#fff',
              border: '1px solid #eee',
              borderRadius: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
              marginBottom: 10,
            }}
          >
            <span style={{ fontSize: 13, color: '#666' }}>
              {t(tab === 'words' ? 'review.count.words' : 'review.count.shorts')} {pool.length} ·{' '}
              {t('review.round')} {round} · {questions.length} {t('review.questionCount')}
            </span>
            {graded ? (
              <>
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: percent === 100 ? '#389e0d' : '#ff4d4f',
                  }}
                >
                  {t('review.score')} {score} / {questions.length} ({percent}%)
                </span>
                <span style={{ fontSize: 12, color: '#999' }}>
                  {percent === 100 ? t('review.allCorrect') : t('review.resultHint')}
                </span>
                <button
                  type="button"
                  onClick={startNewRound}
                  style={{ ...primaryButton, marginLeft: 'auto' }}
                >
                  {t('review.nextRound')}
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={startNewRound} style={buttonBase}>
                  {t('review.newRound')}
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!questions.length}
                  style={{ ...primaryButton, marginLeft: 'auto' }}
                >
                  {t('review.submit')}
                </button>
              </>
            )}
          </div>

          <div style={{ color: '#999', fontSize: 12, marginBottom: 14 }}>{t('review.hint')}</div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
              gap: 10,
            }}
          >
            {questions.map((word, index) => {
              const correct = graded ? graded[word.key] : undefined;
              const wrong = correct === false;
              const value = answers[word.key] ?? '';
              return (
                <div
                  key={word.key}
                  style={{
                    padding: '12px 14px',
                    background: wrong ? '#fff1f0' : correct ? '#f6ffed' : '#fff',
                    border: wrong
                      ? '2px solid #ff4d4f'
                      : correct
                        ? '1px solid #b7eb8f'
                        : '1px solid #eee',
                    borderRadius: 10,
                    boxShadow: wrong
                      ? '0 0 0 3px rgba(255,77,79,0.12)'
                      : '0 1px 3px rgba(0,0,0,0.05)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 22,
                        height: 22,
                        borderRadius: 999,
                        background: '#f7f8fa',
                        color: '#888',
                        fontSize: 12,
                        flexShrink: 0,
                      }}
                    >
                      {index + 1}
                    </span>
                    <span style={{ fontSize: 18, fontWeight: 600, color: '#222' }}>{word.zh}</span>
                    {word.group ? (
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 11,
                          color: '#aaa',
                          background: '#f7f8fa',
                          borderRadius: 4,
                          padding: '1px 6px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {categoryLabel(word.group, tab)}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      value={value}
                      disabled={!!graded}
                      placeholder={placeholder}
                      onChange={(event) =>
                        setAnswers((previous) => ({
                          ...previous,
                          [word.key]: event.target.value,
                        }))
                      }
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        const next = inputRefs.current[index + 1];
                        if (next) next.focus();
                        else handleSubmit();
                      }}
                      style={{
                        ...buttonBase,
                        flex: '1 1 160px',
                        minWidth: 0,
                        outline: 'none',
                        cursor: graded ? 'default' : 'text',
                        border: `1px solid ${wrong ? '#ff4d4f' : correct ? '#52c41a' : '#d9d9d9'}`,
                        color: wrong ? '#cf1322' : '#333',
                      }}
                    />
                    {wrong ? (
                      <span style={{ fontSize: 13, color: '#cf1322', whiteSpace: 'nowrap' }}>
                        {t('review.wrong')} · {t('review.answerLabel')}：
                        <strong style={{ color: '#389e0d', fontSize: 15 }}>{word.en}</strong>
                      </span>
                    ) : correct ? (
                      <span style={{ fontSize: 13, color: '#389e0d', whiteSpace: 'nowrap' }}>
                        ✓ {t('review.correct')}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
