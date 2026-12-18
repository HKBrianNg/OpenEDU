import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type SyntheticEvent,
} from 'react';
import { playMp3OrSpeak } from '../../../shared/english/audioPlayback';
import { useCourseProgress } from '../../../shared/english/progress';
import type { SpeakHandle } from '../../../shared/english/speech';
import type { ContentApi, PluginLocale } from '../../../shared/pluginTypes';
import {
  loadLevel,
  loadLevels,
  type LevelData,
  type VocabularyLevel,
  type VocabularyWord,
} from './data';
import { buildVocabularyHtml, collectExportLabels, downloadVocabularyHtml } from './exportHtml';
import { localizeGroup } from './groupNames';
import type { Translate } from './i18n';
import { localizeChinese } from './traditional';

export interface VocabularyPageProps {
  contentApi: ContentApi;
  t: Translate;
  locale: PluginLocale;
}

type AudioLang = 'en' | 'zh' | 'yue';
type ZhMode = 'zh' | 'yue' | 'mute';
type StatusFilter = 'all' | 'learned' | 'unlearned';
type LearnStatus = 'idle' | 'running' | 'paused' | 'done';
type Feedback = 'correct' | 'wrong' | null;

const COURSE = 'EnglishWord';
const UNGROUPED = '__ungrouped__';
const CHAIN_GAP_MS = 160;
// 没有 mp3 也没有语音引擎时兜底，避免输入被「朗读中」永久锁住。
const CHAIN_WATCHDOG_MS = 6000;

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

const cardWordButton: CSSProperties = {
  border: 0,
  background: 'transparent',
  padding: 0,
  fontFamily: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
};

function levelLabel(level: VocabularyLevel, locale: PluginLocale): string {
  if (locale === 'en') return level.en || level.name;
  return localizeChinese(level.name || level.en, locale);
}

function groupLabel(group: string, locale: PluginLocale, t: Translate): string {
  return localizeGroup(group || t('vocab.ungrouped'), locale);
}

/** 三种朗读音源：英文、普通话、粤语；粤语缺档时由 playMp3OrSpeak 走 zh-HK TTS。 */
function audioPart(word: VocabularyWord, lang: AudioLang) {
  return {
    text: lang === 'en' ? word.en : word.zh,
    url: lang === 'en' ? word.audioUrlEn : lang === 'yue' ? word.audioUrlYue : word.audioUrlZh,
    lang: lang === 'en' ? 'en-US' : lang === 'yue' ? 'zh-HK' : 'zh-CN',
  } as const;
}

function normalizeAnswer(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function safeFileName(text: string): string {
  return text.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

// 与 english-wordbank / learning-results 共用同一进度键：<group>|<en>。
/** 缩略图 404 时只回退一次原图，再失败就隐藏图片区域。 */
function handleThumbError(event: SyntheticEvent<HTMLImageElement>, fallback?: string): void {
  const element = event.currentTarget;
  if (fallback && !element.dataset.fellBack) {
    element.dataset.fellBack = '1';
    element.src = fallback;
    return;
  }
  element.style.display = 'none';
}

/** 与旧 EnglishWord 卡片一致：点图在新标签页搜索这个中文词的 Bing 图片。 */
function openBingImages(query: string): void {
  const text = query.trim();
  if (!text) return;
  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(text)}&form=HDRSC2&first=1`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function progressKey(word: VocabularyWord): string {
  return `${word.group || UNGROUPED}|${word.en}`;
}

export function VocabularyPage({ contentApi, t, locale }: VocabularyPageProps) {
  const [levels, setLevels] = useState<VocabularyLevel[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [levelData, setLevelData] = useState<LevelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [blurred, setBlurred] = useState(false);
  const [zhMode, setZhMode] = useState<ZhMode>('zh');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [playing, setPlaying] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [learnStatus, setLearnStatus] = useState<LearnStatus>('idle');
  const [learnIndex, setLearnIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [completedWords, setCompletedWords] = useState<VocabularyWord[]>([]);
  const [exportFailed, setExportFailed] = useState(false);
  // 开始学习时冻结卡组：期间标记进度/过滤变化不会影响正在进行的逐卡朗读。
  const [learnWords, setLearnWords] = useState<VocabularyWord[]>([]);
  const { getStatus, setStatus, setStatuses } = useCourseProgress(COURSE);
  const handleRef = useRef<SpeakHandle | null>(null);
  const gapRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);

  // 学习期间把光标放回输入框；focus 由 useLayoutEffect 在 DOM 解除 disabled 的
  // 同一帧同步执行，preventScroll 避免与卡片平滑滚动互相抢滚动位置。
  const focusInput = useCallback(() => {
    const el = inputRef.current;
    if (!el || el.disabled || document.activeElement === el) return;
    el.focus({ preventScroll: true });
  }, []);

  // 每次换朗读任务都换一个序号：speak() 的 cancel() 也会触发 onEnd，
  // 用序号把旧的 onEnd 挡掉，才不会在暂停/结束/换卡后又接着念下去。
  const cancelPlayback = useCallback(() => {
    seqRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    if (gapRef.current !== null) {
      window.clearTimeout(gapRef.current);
      gapRef.current = null;
    }
    if (watchdogRef.current !== null) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    setPlaying(null);
    setReading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadLevels(contentApi)
      .then((list) => {
        if (cancelled) return;
        setLevels(list);
        setActiveId(list[0]?.id ?? null);
        setLoadFailed(false);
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
  }, [contentApi]);

  useEffect(() => {
    if (!activeId) {
      setLevelData(null);
      return;
    }
    const level = levels.find((item) => item.id === activeId);
    if (!level) return;
    let cancelled = false;
    cancelPlayback();
    setLearnStatus('idle');
    setLearnIndex(0);
    setAnswer('');
    setFeedback(null);
    setCompletedWords([]);
    setLearnWords([]);
    setSelectedGroup('');
    setLoading(true);
    setLevelData(null);
    void loadLevel(contentApi, level)
      .then((data) => {
        if (cancelled) return;
        setLevelData(data);
        setLoadFailed(false);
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
  }, [activeId, contentApi, levels, cancelPlayback]);

  useEffect(
    () => () => {
      cancelPlayback();
    },
    [cancelPlayback],
  );

  const play = useCallback(
    (word: VocabularyWord, lang: AudioLang) => {
      const part = audioPart(word, lang);
      if (!part.text) return;
      cancelPlayback();
      const seq = seqRef.current;
      const done = () => {
        if (seq === seqRef.current) setPlaying(null);
      };
      setPlaying(`${word.key}:${lang}`);
      handleRef.current = playMp3OrSpeak({
        url: part.url,
        text: part.text,
        lang: part.lang,
        onEnd: done,
        onError: done,
      });
      focusInput();
    },
    [cancelPlayback, focusInput],
  );

  /** 先读英文、再按中文读音设置读中文（静音则跳过）；读完才开放输入，不自动换卡。 */
  const speakWord = useCallback(
    (word: VocabularyWord) => {
      cancelPlayback();
      const seq = seqRef.current;
      setReading(true);
      const finish = () => {
        if (seq !== seqRef.current) return;
        if (watchdogRef.current !== null) {
          window.clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        setReading(false);
      };
      watchdogRef.current = window.setTimeout(finish, CHAIN_WATCHDOG_MS);
      const playPart = (lang: AudioLang, after: () => void) => {
        if (seq !== seqRef.current) return;
        const part = audioPart(word, lang);
        if (!part.text) {
          after();
          return;
        }
        const done = () => {
          if (seq !== seqRef.current) return;
          setPlaying(null);
          after();
        };
        setPlaying(`${word.key}:${lang}`);
        handleRef.current = playMp3OrSpeak({
          url: part.url,
          text: part.text,
          lang: part.lang,
          onEnd: done,
          onError: done,
        });
      };
      playPart('en', () => {
        // 静音时不排中文音频、也不等间隔，英文一结束就能输入，学习节奏更快。
        if (zhMode === 'mute') {
          finish();
          return;
        }
        gapRef.current = window.setTimeout(() => playPart(zhMode, finish), CHAIN_GAP_MS);
      });
    },
    [cancelPlayback, zhMode],
  );

  const shown = useMemo(() => {
    let words = levelData?.words ?? [];
    if (selectedGroup) words = words.filter((word) => word.group === selectedGroup);
    if (statusFilter === 'learned') {
      words = words.filter((word) => getStatus(progressKey(word)) === 'mastered');
    } else if (statusFilter === 'unlearned') {
      words = words.filter((word) => getStatus(progressKey(word)) !== 'mastered');
    }
    return words;
  }, [levelData, selectedGroup, statusFilter, getStatus]);

  const learning = learnStatus === 'running' || learnStatus === 'paused';
  const currentWord = learning ? learnWords[learnIndex] : undefined;
  // 高亮用显示的 shown 下标，学习卡组冻结后仍能对上。
  const highlightIndex = currentWord
    ? shown.findIndex((word) => word.key === currentWord.key)
    : -1;

  // 换卡、继续学习时重新朗读当前卡（用冻结的 learnWords）；学完则收尾。
  useEffect(() => {
    if (learnStatus !== 'running') return;
    const word = learnWords[learnIndex];
    if (!word) {
      cancelPlayback();
      setCompletedWords(learnWords);
      setLearnStatus('done');
      return;
    }
    speakWord(word);
  }, [learnStatus, learnIndex, learnWords, speakWord, cancelPlayback]);

  // 朗读一结束就在同一帧把光标放回输入框，不再多等一帧 rAF。
  useLayoutEffect(() => {
    if (!learning) return;
    if (learnStatus === 'running' && !reading) focusInput();
  }, [learning, learnStatus, learnIndex, reading, focusInput]);

  // 只在换卡时滚动，避免朗读结束又启动一次平滑滚动拖慢输入。
  useEffect(() => {
    if (!learning) return;
    highlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [learning, learnIndex]);

  const learnedCount = useMemo(
    () => shown.filter((word) => getStatus(progressKey(word)) === 'mastered').length,
    [shown, getStatus],
  );
  const allMarked =
    completedWords.length > 0 &&
    completedWords.every((word) => getStatus(progressKey(word)) === 'mastered');

  const metaFor = (word: VocabularyWord) => ({
    chapter: levelData?.level.name,
    zh: word.zh,
    en: word.en,
  });

  const playChinese = (word: VocabularyWord) => {
    if (zhMode === 'mute') return;
    play(word, zhMode);
  };

  const toggleLearned = (word: VocabularyWord) => {
    const learned = getStatus(progressKey(word)) === 'mastered';
    setStatus(progressKey(word), learned ? 'pending' : 'mastered', metaFor(word));
    focusInput();
  };

  const markAllLearned = () => {
    setStatuses(
      completedWords.map((word) => ({
        key: progressKey(word),
        status: 'mastered' as const,
        meta: metaFor(word),
      })),
    );
  };

  const startLearning = () => {
    cancelPlayback();
    setAnswer('');
    setFeedback(null);
    setCompletedWords([]);
    setLearnWords(shown);
    setLearnIndex(0);
    setLearnStatus('running');
    focusInput();
  };

  const pauseLearning = () => {
    cancelPlayback();
    setLearnStatus('paused');
  };

  const resumeLearning = () => {
    cancelPlayback();
    setFeedback(null);
    setLearnStatus('running');
    focusInput();
  };

  const endLearning = () => {
    cancelPlayback();
    setLearnStatus('idle');
    setLearnIndex(0);
    setAnswer('');
    setFeedback(null);
    setCompletedWords([]);
    setLearnWords([]);
  };

  const checkAnswer = () => {
    if (learnStatus !== 'running' || reading) return;
    const word = learnWords[learnIndex];
    if (!word || !normalizeAnswer(answer)) return;
    if (normalizeAnswer(answer) === normalizeAnswer(word.en)) {
      setFeedback('correct');
      setAnswer('');
      setLearnIndex((index) => index + 1);
    } else {
      setFeedback('wrong');
    }
    focusInput();
  };

  /** 按当前级别/分类/状态筛选结果导出单文件 HTML，打开后不依赖平台。 */
  const downloadHtml = () => {
    const level = levelData?.level;
    const levelName = level ? levelLabel(level, locale) : t('vocab.menu.title');
    const groupName = selectedGroup ? groupLabel(selectedGroup, locale, t) : t('vocab.groupAll');
    const statusName =
      statusFilter === 'all'
        ? t('vocab.statusAll')
        : t(statusFilter === 'learned' ? 'vocab.learned' : 'vocab.unlearned');
    const scope = `${t('vocab.levelLabel')}${levelName} · ${t('vocab.groupLabel')}${groupName} · ${t('vocab.statusLabel')}${statusName}`;
    // 导出页没有平台的语言转换，中文与分类名在生成时就转成当前界面语言。
    const words: VocabularyWord[] = shown.map((word) => ({
      ...word,
      zh: localizeChinese(word.zh, locale),
      group: word.group ? groupLabel(word.group, locale, t) : '',
    }));
    try {
      const html = buildVocabularyHtml({
        title: t('vocab.menu.title'),
        scope,
        locale,
        words,
        labels: collectExportLabels(t),
      });
      const parts = ['OpenEDU', 'EnglishWord', level?.id || 'words'];
      if (selectedGroup) parts.push(safeFileName(groupName) || 'group');
      downloadVocabularyHtml(html, `${parts.join('-')}.html`);
      setExportFailed(false);
    } catch {
      setExportFailed(true);
    }
    focusInput();
  };

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '16px 20px 32px' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {levels.map((level) => {
          const active = level.id === activeId;
          return (
            <button
              key={level.id}
              type="button"
              onClick={() => setActiveId(level.id)}
              disabled={learning}
              style={
                active
                  ? { ...chipBase, background: '#ff4d4f', border: '1px solid #ff4d4f', color: '#fff' }
                  : chipBase
              }
            >
              {levelLabel(level, locale)}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          padding: '10px 14px',
          background: '#fff',
          border: '1px solid #eee',
          borderRadius: 10,
          marginBottom: 10,
        }}
      >
        <label style={{ fontSize: 13, color: '#666' }} htmlFor="vocab-group">
          {t('vocab.groupLabel')}
        </label>
        <select
          id="vocab-group"
          value={selectedGroup}
          onChange={(event) => {
            setSelectedGroup(event.target.value);
            setCompletedWords([]);
            setLearnStatus('idle');
          }}
          disabled={learning || !levelData?.groups.length}
          style={{ ...buttonBase, minWidth: 120 }}
        >
          <option value="">{t('vocab.groupAll')}</option>
          {(levelData?.groups ?? []).map((group) => (
            <option key={group} value={group}>
              {groupLabel(group, locale, t)}
            </option>
          ))}
        </select>
        <label style={{ fontSize: 13, color: '#666' }} htmlFor="vocab-status">
          {t('vocab.statusLabel')}
        </label>
        <select
          id="vocab-status"
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as StatusFilter);
            setCompletedWords([]);
            setLearnStatus('idle');
          }}
          disabled={learning}
          style={{ ...buttonBase, minWidth: 100 }}
        >
          <option value="all">{t('vocab.statusAll')}</option>
          <option value="learned">{t('vocab.learned')}</option>
          <option value="unlearned">{t('vocab.unlearned')}</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setBlurred((value) => !value);
            focusInput();
          }}
          style={blurred ? { ...buttonBase, background: '#ff4d4f', border: '1px solid #ff4d4f', color: '#fff' } : buttonBase}
        >
          {blurred ? t('vocab.showChinese') : t('vocab.blurChinese')}
        </button>
        <label style={{ fontSize: 13, color: '#666' }} htmlFor="vocab-zh-voice">
          {t('vocab.zhVoiceLabel')}
        </label>
        <select
          id="vocab-zh-voice"
          value={zhMode}
          onChange={(event) => setZhMode(event.target.value as ZhMode)}
          disabled={learning}
          style={{ ...buttonBase, minWidth: 100 }}
        >
          <option value="zh">{t('vocab.zhVoiceMandarin')}</option>
          <option value="yue">{t('vocab.zhVoiceCantonese')}</option>
          <option value="mute">{t('vocab.zhVoiceMute')}</option>
        </select>
        <button
          type="button"
          onClick={downloadHtml}
          disabled={loading || shown.length === 0}
          title={t('vocab.downloadHint')}
          style={buttonBase}
        >
          {t('vocab.downloadHtml')}
        </button>
        {exportFailed ? (
          <span style={{ color: '#cf1322', fontSize: 12 }}>{t('vocab.downloadFailed')}</span>
        ) : null}
        <span style={{ marginLeft: 'auto', color: '#888', fontSize: 13 }}>
          {t('vocab.wordCount')} {shown.length} · {t('vocab.learned')} {learnedCount} ·{' '}
          {t('vocab.unlearned')} {shown.length - learnedCount}
        </span>
      </div>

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
          marginBottom: 12,
        }}
      >
        <span style={{ fontSize: 13, color: '#666' }}>
          {t('vocab.learnScope')}
          {selectedGroup ? groupLabel(selectedGroup, locale, t) : t('vocab.groupAll')}
          {statusFilter !== 'all'
            ? ` · ${t('vocab.statusLabel')}${t(statusFilter === 'learned' ? 'vocab.learned' : 'vocab.unlearned')}`
            : ''}
        </span>
        {!learning ? (
          <>
            <button
              type="button"
              onClick={startLearning}
              disabled={loading || shown.length === 0}
              style={primaryButton}
            >
              {t('vocab.learnStart')}
            </button>
            {learnStatus === 'done' ? (
              <>
                <span style={{ color: '#389e0d', fontSize: 13 }}>{t('vocab.learnDone')}</span>
                {allMarked ? (
                  <span style={{ color: '#389e0d', fontSize: 13 }}>{t('vocab.markedDone')}</span>
                ) : (
                  <button type="button" onClick={markAllLearned} style={primaryButton}>
                    {t('vocab.markAllLearned')} ({completedWords.length})
                  </button>
                )}
              </>
            ) : (
              <span style={{ color: '#999', fontSize: 12 }}>{t('vocab.learnHint')}</span>
            )}
          </>
        ) : (
          <>
            <input
              ref={inputRef}
              value={answer}
              disabled={learnStatus !== 'running' || reading}
              onChange={(event) => {
                setAnswer(event.target.value);
                setFeedback(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  checkAnswer();
                }
              }}
              placeholder={t('vocab.learnInput')}
              style={{
                ...buttonBase,
                minWidth: 180,
                flex: '0 1 220px',
                outline: 'none',
                border: `1px solid ${feedback === 'wrong' ? '#cf1322' : '#d9d9d9'}`,
              }}
            />
            <button type="button" onClick={checkAnswer} disabled={learnStatus !== 'running' || reading} style={primaryButton}>
              {t('vocab.learnCheck')}
            </button>
            <button
              type="button"
              onClick={() => {
                const word = learnWords[learnIndex];
                if (word) speakWord(word);
              }}
              disabled={learnStatus !== 'running' || reading}
              style={buttonBase}
            >
              {t('vocab.learnReplay')}
            </button>
            <button
              type="button"
              onClick={learnStatus === 'running' ? pauseLearning : resumeLearning}
              style={buttonBase}
            >
              {learnStatus === 'running' ? t('vocab.learnPause') : t('vocab.learnResume')}
            </button>
            <button type="button" onClick={endLearning} style={buttonBase}>
              {t('vocab.learnEnd')}
            </button>
            <span style={{ fontSize: 13, color: '#888' }}>
              {t('vocab.learnCard')} {learnIndex + 1} / {learnWords.length}
            </span>
            {learnStatus === 'paused' ? (
              <span style={{ fontSize: 13, color: '#888' }}>{t('vocab.learnPaused')}</span>
            ) : null}
            {learnStatus === 'running' && reading ? (
              <span style={{ fontSize: 13, color: '#888' }}>{t('vocab.learnReading')}</span>
            ) : null}
            {feedback ? (
              <span style={{ fontSize: 13, color: feedback === 'correct' ? '#389e0d' : '#cf1322' }}>
                {t(feedback === 'correct' ? 'vocab.learnCorrect' : 'vocab.learnWrong')}
              </span>
            ) : null}
          </>
        )}
      </div>

      <div style={{ color: '#999', fontSize: 12, marginBottom: 14 }}>{t('vocab.hint')}</div>

      {loadFailed ? (
        <div style={{ color: '#cf1322', fontSize: 14 }}>{t('vocab.loadFailed')}</div>
      ) : loading ? (
        <div style={{ color: '#888', fontSize: 14 }}>{t('vocab.loading')}</div>
      ) : !levelData ? (
        <div style={{ color: '#888', fontSize: 14 }}>{t('vocab.empty')}</div>
      ) : shown.length === 0 ? (
        <div style={{ color: '#888', fontSize: 14 }}>{t('vocab.noMatch')}</div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: 10,
          }}
        >
          {shown.map((word, index) => {
            const enPlaying = playing === `${word.key}:en`;
            const zhPlaying = playing === `${word.key}:zh` || playing === `${word.key}:yue`;
            const zhText = localizeChinese(word.zh, locale);
            const highlighted = index === highlightIndex;
            const completed = learning && highlightIndex >= 0 && index < highlightIndex;
            const isLearned = getStatus(progressKey(word)) === 'mastered';
            return (
              <div
                key={word.key}
                ref={highlighted ? highlightRef : undefined}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '12px 14px',
                  background: highlighted ? '#fff7f6' : '#fff',
                  border: highlighted ? '2px solid #ff4d4f' : enPlaying || zhPlaying ? '1px solid #ff4d4f' : '1px solid #eee',
                  borderRadius: 10,
                  boxShadow: highlighted ? '0 0 0 3px rgba(255,77,79,0.15)' : '0 1px 3px rgba(0,0,0,0.05)',
                  ...(completed ? { opacity: 0.55 } : {}),
                }}
              >
                {word.thumb ? (
                  <img
                    src={word.thumb}
                    alt={word.en || word.zh}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => handleThumbError(event, word.image)}
                    onClick={() => {
                      openBingImages(word.zh || word.en);
                      focusInput();
                    }}
                    title={t('vocab.imageSearchHint')}
                    style={{
                      width: '100%',
                      height: 108,
                      objectFit: 'cover',
                      borderRadius: 8,
                      background: '#f7f8fa',
                      cursor: 'pointer',
                    }}
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => play(word, 'en')}
                  title={t('vocab.hint')}
                  style={{ ...cardWordButton, fontSize: 18, fontWeight: 600, color: enPlaying ? '#ff4d4f' : '#222' }}
                >
                  {word.en || zhText}
                </button>
                <button
                  type="button"
                  onClick={() => playChinese(word)}
                  title={t('vocab.hint')}
                  style={{
                    ...cardWordButton,
                    fontSize: 14,
                    color: zhPlaying ? '#ff4d4f' : '#666',
                    userSelect: 'none',
                    transition: 'filter 0.18s ease',
                    ...(blurred ? { filter: 'blur(5px)' } : {}),
                  }}
                >
                  {zhText || '—'}
                </button>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 2 }}>
                  {word.group ? (
                    <span style={{ fontSize: 11, color: '#aaa', background: '#f7f8fa', borderRadius: 4, padding: '1px 6px' }}>
                      {groupLabel(word.group, locale, t)}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => toggleLearned(word)}
                    title={isLearned ? t('vocab.markUnlearned') : t('vocab.markLearned')}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 999,
                      border: `1px solid ${isLearned ? '#b7eb8f' : '#e0e0e0'}`,
                      background: isLearned ? '#f6ffed' : '#f7f8fa',
                      color: isLearned ? '#389e0d' : '#aaa',
                      fontSize: 11,
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {isLearned ? `✓ ${t('vocab.learned')}` : `○ ${t('vocab.unlearned')}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
