import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { PICTURE_EMOJI } from './data/pictureEmoji';
import { CATEGORY_OPTIONS, GRADE_OPTIONS, WORD_PAIRS, type WordPair } from './data/words.generated';
import type { Translate } from './i18n';

type CardKind = 'image' | 'word';
type GradeFilter = 'all' | number;
type CategoryFilter = 'all' | string;
type Feedback = 'correct' | 'wrong' | null;
type Script = 'simplified' | 'traditional';
type Pronunciation = 'mandarin' | 'cantonese';

interface Card {
  key: string;
  pairId: string;
  kind: CardKind;
  pair: WordPair;
}

const PALETTE = ['#fff4d6', '#eef2ff', '#e8f5e9', '#e3f2fd', '#fff1e6', '#f3e5f5', '#fce4ec', '#fff8e1'];

function shuffle<T>(items: readonly T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function matchesFilter(pair: WordPair, grade: GradeFilter, category: CategoryFilter): boolean {
  const gradeOk = grade === 'all' || pair.grade === grade;
  const categoryOk = category === 'all' || pair.category === category;
  return gradeOk && categoryOk;
}

function pickWords(grade: GradeFilter, category: CategoryFilter): WordPair[] {
  return shuffle(WORD_PAIRS.filter((pair) => matchesFilter(pair, grade, category))).slice(0, 10);
}

function createDeck(pairs: WordPair[]): Card[] {
  const cards: Card[] = [];
  for (const pair of pairs) {
    cards.push({ key: `${pair.id}-image`, pairId: pair.id, kind: 'image', pair });
    cards.push({ key: `${pair.id}-word`, pairId: pair.id, kind: 'word', pair });
  }
  return shuffle(cards);
}

function colorFor(word: string): string {
  let hash = 0;
  for (const char of word) hash += char.charCodeAt(0);
  return PALETTE[hash % PALETTE.length];
}

function pictureSrc(pair: WordPair): string {
  const emoji = PICTURE_EMOJI[pair.word] ?? pair.emoji;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">' +
    `<rect width="200" height="200" rx="36" fill="${colorFor(pair.word)}"/>` +
    '<text x="100" y="128" font-size="104" text-anchor="middle" ' +
    'font-family="Segoe UI Emoji,Apple Color Emoji,Noto Color Emoji,sans-serif">' +
    `${emoji}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function defaultScript(locale: string): Script {
  return locale === 'zh-TW' ? 'traditional' : 'simplified';
}

function defaultPronunciation(locale: string): Pronunciation {
  return locale === 'zh-TW' ? 'cantonese' : 'mandarin';
}

function speakWord(word: string, pronunciation: Pronunciation): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const lang = pronunciation === 'cantonese' ? 'zh-HK' : 'zh-CN';
  const utterance = new SpeechSynthesisUtterance(word);
  utterance.lang = lang;
  utterance.rate = 0.9;

  const voices = window.speechSynthesis.getVoices();
  const voice =
    voices.find((item) => item.lang.replace('_', '-').toLowerCase() === lang.toLowerCase()) ??
    voices.find((item) => item.lang.toLowerCase() === 'zh-hant-hk') ??
    voices.find((item) => item.lang.toLowerCase().startsWith('zh'));
  if (voice) utterance.voice = voice;

  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

const screenStyle: CSSProperties = {
  minHeight: '100%',
  padding: '24px 16px 40px',
  background: 'linear-gradient(180deg, #fff8e1 0%, #f3f9ff 100%)',
  boxSizing: 'border-box',
};

const panelStyle: CSSProperties = {
  maxWidth: 900,
  margin: '0 auto',
  background: 'rgba(255,255,255,.9)',
  borderRadius: 24,
  padding: 24,
  boxShadow: '0 12px 32px rgba(37,99,235,.12)',
};

const primaryButtonStyle: CSSProperties = {
  padding: '12px 26px',
  borderRadius: 999,
  border: 'none',
  background: '#2563eb',
  color: '#fff',
  fontSize: 16,
  fontWeight: 700,
  cursor: 'pointer',
};

const secondaryButtonStyle: CSSProperties = {
  padding: '12px 26px',
  borderRadius: 999,
  border: '2px solid #bfdbfe',
  background: '#fff',
  color: '#1d4ed8',
  fontSize: 16,
  fontWeight: 700,
  cursor: 'pointer',
};

const chipStyle = (active: boolean): CSSProperties => ({
  padding: '6px 14px',
  borderRadius: 999,
  border: active ? '2px solid #2563eb' : '1px solid #d9d9d9',
  background: active ? '#e6f4ff' : '#fff',
  color: active ? '#1d4ed8' : '#555',
  fontSize: 13,
  cursor: 'pointer',
});

const cardStyle: CSSProperties = {
  width: '100%',
  aspectRatio: '1 / 1',
  borderRadius: 18,
  border: '3px solid #fff',
  background: '#fff',
  boxShadow: '0 6px 16px rgba(15,23,42,.10)',
  cursor: 'pointer',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'transform .12s ease, box-shadow .12s ease',
};

export function MatchingCardsGame({ t, locale }: { t: Translate; locale: string }) {
  const [grade, setGrade] = useState<GradeFilter>('all');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [script, setScript] = useState<Script>(() => defaultScript(locale));
  const [pronunciation, setPronunciation] = useState<Pronunciation>(() =>
    defaultPronunciation(locale),
  );
  const [cards, setCards] = useState<Card[]>(() => createDeck(pickWords('all', 'all')));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [matched, setMatched] = useState(0);
  const [totalPairs, setTotalPairs] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const startedAtRef = useRef(0);

  const availableCount = WORD_PAIRS.filter((pair) => matchesFilter(pair, grade, category)).length;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  const startGame = useCallback(() => {
    const pairs = pickWords(grade, category);
    if (pairs.length === 0) return;
    startedAtRef.current = Date.now();
    setTotalPairs(pairs.length);
    setCards(createDeck(pairs));
    setSelectedKey(null);
    setMatched(0);
    setElapsed(0);
    setFeedback(null);
    setFinished(false);
    setRunning(true);
  }, [category, grade]);

  const backToFilters = useCallback(() => {
    setRunning(false);
    setFinished(false);
  }, []);

  const selectCard = useCallback(
    (card: Card) => {
      if (!running) return;
      speakWord(
        script === 'traditional' ? card.pair.traditional : card.pair.word,
        pronunciation,
      );
      if (selectedKey === card.key) {
        setSelectedKey(null);
        return;
      }
      if (!selectedKey) {
        setSelectedKey(card.key);
        setFeedback(null);
        return;
      }

      const first = cards.find((item) => item.key === selectedKey);
      if (!first) {
        setSelectedKey(card.key);
        return;
      }
      if (first.kind === card.kind) {
        setSelectedKey(card.key);
        setFeedback(null);
        return;
      }

      if (first.pairId === card.pairId) {
        const remaining = cards.filter((item) => item.key !== first.key && item.key !== card.key);
        setCards(remaining);
        setMatched((previous) => previous + 1);
        setSelectedKey(null);
        setFeedback('correct');

        if (remaining.length === 0) {
          setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
          setRunning(false);
          setFinished(true);
        }
      } else {
        setSelectedKey(null);
        setFeedback('wrong');
      }
    },
    [cards, pronunciation, running, script, selectedKey],
  );

  const cardStyleFor = (card: Card): CSSProperties => {
    const selected = selectedKey === card.key;
    return {
      ...cardStyle,
      padding: card.kind === 'image' ? 0 : 8,
      border: selected ? '4px solid #1677ff' : '3px solid #fff',
      transform: selected ? 'scale(1.05)' : undefined,
      boxShadow: selected ? '0 10px 24px rgba(37,99,235,.25)' : cardStyle.boxShadow,
    };
  };

  const gradeLabel =
    grade === 'all'
      ? t('chinese.cards.allGrades', '全部年级')
      : t(`chinese.cards.grade${grade}`, `${grade}年级`);
  const categoryLabel =
    category === 'all'
      ? t('chinese.cards.allCategories', '全部')
      : t(`chinese.cards.cat.${category}`, category);

  if (!running && !finished) {
    return (
      <div style={screenStyle}>
        <div style={panelStyle}>
          <div style={{ textAlign: 'center', fontSize: 22, fontWeight: 700, color: '#1f2937' }}>
            {t('chinese.cards.instruction', '点一张图片和一个词语，把它们配成一对')}
          </div>
          <div style={{ textAlign: 'center', marginTop: 12, color: '#6b7280', fontSize: 14 }}>
            {t(
              'chinese.cards.ruleHint',
              '图片和词卡按当前筛选全部混在一起，每张图片卡都有对应图案与词语。点卡片会读出词语，全部配对完成就停止计时。',
            )}
          </div>

          <div style={{ marginTop: 24 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: '#374151', marginBottom: 8 }}>
              {t('chinese.cards.grade', '年级')}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={chipStyle(grade === 'all')}
                onClick={() => setGrade('all')}
              >
                {t('chinese.cards.allGrades', '全部年级')}
              </button>
              {GRADE_OPTIONS.map((value) => (
                <button
                  key={value}
                  type="button"
                  style={chipStyle(grade === value)}
                  onClick={() => setGrade(value)}
                >
                  {t(`chinese.cards.grade${value}`, `${value}年级`)}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: '#374151', marginBottom: 8 }}>
              {t('chinese.cards.category', '分类')}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={chipStyle(category === 'all')}
                onClick={() => setCategory('all')}
              >
                {t('chinese.cards.allCategories', '全部')}
              </button>
              {CATEGORY_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  style={chipStyle(category === option.id)}
                  onClick={() => setCategory(option.id)}
                >
                  {option.icon} {t(`chinese.cards.cat.${option.id}`, option.id)}
                </button>
              ))}
            </div>
          </div>

          <div style={{ textAlign: 'center', marginTop: 18, color: '#6b7280', fontSize: 13 }}>
            {t('chinese.cards.availableWords', '当前筛选')}：{gradeLabel} · {categoryLabel} ·{' '}
            {availableCount} {t('chinese.cards.wordsUnit', '词')}
          </div>
          {availableCount === 0 ? (
            <div style={{ textAlign: 'center', marginTop: 6, color: '#cf1322', fontSize: 12 }}>
              {t(
                'chinese.cards.noWordsHint',
                '这个筛选没有词，请换一个年级或分类。',
              )}
            </div>
          ) : availableCount < 10 ? (
            <div style={{ textAlign: 'center', marginTop: 6, color: '#d46b08', fontSize: 12 }}>
              {t(
                'chinese.cards.fewWordsHint',
                '不足 10 词也没关系，游戏会按实际词数进行。',
              )}
            </div>
          ) : null}

          <div style={{ textAlign: 'center', marginTop: 24 }}>
            <button
              type="button"
              style={availableCount === 0 ? { ...primaryButtonStyle, opacity: 0.5, cursor: 'not-allowed' } : primaryButtonStyle}
              disabled={availableCount === 0}
              onClick={startGame}
            >
              {t('chinese.cards.start', '开始游戏')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (finished) {
    return (
      <div style={screenStyle}>
        <div style={panelStyle}>
          <div style={{ textAlign: 'center', fontSize: 22, color: '#389e0d', fontWeight: 700 }}>
            {t('chinese.cards.done', '全部配对完成！')}
          </div>
          <div style={{ textAlign: 'center', fontSize: 42, fontWeight: 800, color: '#2563eb', marginTop: 8 }}>
            {formatTime(elapsed)}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 24 }}>
            <button type="button" style={primaryButtonStyle} onClick={startGame}>
              {t('chinese.cards.playAgain', '再玩一次')}
            </button>
            <button type="button" style={secondaryButtonStyle} onClick={backToFilters}>
              {t('chinese.cards.changeFilter', '更换筛选')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={screenStyle}>
      <div style={panelStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 8,
            fontSize: 17,
            fontWeight: 700,
            color: '#1d4ed8',
          }}
        >
          <span>
            {t('chinese.cards.matched', '已配对')} {matched}/{totalPairs}
          </span>
          <button
            type="button"
            style={chipStyle(true)}
            onClick={() =>
              setScript((current) =>
                current === 'simplified' ? 'traditional' : 'simplified',
              )
            }
          >
            🔤{' '}
            {script === 'simplified'
              ? t('chinese.cards.simplified', '简体')
              : t('chinese.cards.traditional', '繁體')}
          </button>
          <button
            type="button"
            style={chipStyle(true)}
            onClick={() =>
              setPronunciation((current) =>
                current === 'mandarin' ? 'cantonese' : 'mandarin',
              )
            }
          >
            🔊{' '}
            {pronunciation === 'mandarin'
              ? t('chinese.cards.mandarin', '普通话')
              : t('chinese.cards.cantonese', '粤语')}
          </button>
          <span>
            {t('chinese.cards.timeUsed', '用时')} {formatTime(elapsed)}
          </span>
        </div>
        <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 8 }}>
          {gradeLabel} · {categoryLabel}
        </div>

        <div
          style={{
            minHeight: 26,
            textAlign: 'center',
            marginBottom: 14,
            fontSize: 16,
            fontWeight: 700,
            color: feedback === 'correct' ? '#389e0d' : feedback === 'wrong' ? '#cf1322' : '#8c8c8c',
          }}
        >
          {feedback === 'correct'
            ? t('chinese.cards.correct', '对了！')
            : feedback === 'wrong'
              ? t('chinese.cards.wrong', '不对，再试试')
              : t('chinese.cards.instruction', '点一张图片和一个词语，把它们配成一对')}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))',
            gap: 12,
          }}
        >
          {cards.map((card) => (
            <button
              key={card.key}
              type="button"
              data-card-key={card.key}
              data-pair-id={card.pairId}
              data-kind={card.kind}
              onClick={() => selectCard(card)}
              style={cardStyleFor(card)}
            >
              {card.kind === 'image' ? (
                <img
                  src={pictureSrc(card.pair)}
                  alt={t('chinese.cards.pictureAlt', '图片')}
                  draggable={false}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 16 }}
                />
              ) : (
                <>
                  <div
                    style={{
                      fontSize: [...card.pair.word].length >= 3 ? 22 : [...card.pair.word].length === 2 ? 28 : 36,
                      fontWeight: 800,
                      color: '#111827',
                      lineHeight: 1.15,
                    }}
                  >
                    {script === 'traditional' ? card.pair.traditional : card.pair.word}
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>{card.pair.pinyin}</div>
                  <div
                    style={{
                      fontSize: 12,
                      color: '#2563eb',
                      marginTop: 4,
                      lineHeight: 1.2,
                      textAlign: 'center',
                      wordBreak: 'break-word',
                    }}
                  >
                    {card.pair.en}
                  </div>
                </>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
