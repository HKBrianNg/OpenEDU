import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Translate } from './i18n';

type Player = 'A' | 'B';
type Mode = 'ai' | 'local';
type Feedback = 'correct' | 'wrong' | null;

interface CardPair {
  id: string;
  char: string;
  traditional: string;
  pinyin: string;
  emoji: string;
  color: string;
}

interface Round {
  images: CardPair[];
  chars: CardPair[];
  correctId: string;
}

const GAME_SECONDS = 180;
const RESOLVE_DELAY = 700;
const AI_DELAY = 850;
const AI_CORRECT_CHANCE = 0.35;

const PAIRS: CardPair[] = [
  { id: 'sun', char: '日', traditional: '日', pinyin: 'rì', emoji: '☀️', color: '#fff4d6' },
  { id: 'moon', char: '月', traditional: '月', pinyin: 'yuè', emoji: '🌙', color: '#eef2ff' },
  { id: 'mountain', char: '山', traditional: '山', pinyin: 'shān', emoji: '⛰️', color: '#e8f5e9' },
  { id: 'water', char: '水', traditional: '水', pinyin: 'shuǐ', emoji: '💧', color: '#e3f2fd' },
  { id: 'fire', char: '火', traditional: '火', pinyin: 'huǒ', emoji: '🔥', color: '#fff1e6' },
  { id: 'tree', char: '木', traditional: '木', pinyin: 'mù', emoji: '🌳', color: '#e8f5e9' },
  { id: 'person', char: '人', traditional: '人', pinyin: 'rén', emoji: '🧒', color: '#f3e5f5' },
  { id: 'mouth', char: '口', traditional: '口', pinyin: 'kǒu', emoji: '👄', color: '#fce4ec' },
  { id: 'hand', char: '手', traditional: '手', pinyin: 'shǒu', emoji: '✋', color: '#fff8e1' },
  { id: 'heart', char: '心', traditional: '心', pinyin: 'xīn', emoji: '❤️', color: '#ffebee' },
];

function shuffle<T>(items: readonly T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function createRound(): Round {
  const pool = shuffle(PAIRS);
  const correct = pool[0];
  const imageDecoys = pool.slice(1, 5);
  const charDecoys = pool.slice(5, 9);

  return {
    images: shuffle([correct, ...imageDecoys]),
    chars: shuffle([correct, ...charDecoys]),
    correctId: correct.id,
  };
}

function pictureSrc(pair: CardPair): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">' +
    `<rect width="200" height="200" rx="36" fill="${pair.color}"/>` +
    '<text x="100" y="128" font-size="104" text-anchor="middle" ' +
    'font-family="Segoe UI Emoji,Apple Color Emoji,Noto Color Emoji,sans-serif">' +
    `${pair.emoji}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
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
  background: 'rgba(255,255,255,.88)',
  borderRadius: 24,
  padding: 24,
  boxShadow: '0 12px 32px rgba(37,99,235,.12)',
};

const actionButtonStyle = (primary: boolean): CSSProperties => ({
  padding: '12px 22px',
  borderRadius: 999,
  border: primary ? 'none' : '2px solid #bfdbfe',
  background: primary ? '#2563eb' : '#fff',
  color: primary ? '#fff' : '#1d4ed8',
  fontSize: 16,
  fontWeight: 700,
  cursor: 'pointer',
});

const cardBaseStyle: CSSProperties = {
  width: '100%',
  aspectRatio: '1 / 1',
  borderRadius: 20,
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
  const [mode, setMode] = useState<Mode>('ai');
  const [started, setStarted] = useState(false);
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState(GAME_SECONDS);
  const [round, setRound] = useState<Round>(() => createRound());
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [turn, setTurn] = useState<Player>('A');
  const [scores, setScores] = useState<Record<Player, number>>({ A: 0, B: 0 });
  const [feedback, setFeedback] = useState<Feedback>(null);

  const resolvingRef = useRef(false);
  const resolveTimerRef = useRef<number | null>(null);
  const runningRef = useRef(running);

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  const clearResolveTimer = useCallback(() => {
    if (resolveTimerRef.current !== null) {
      window.clearTimeout(resolveTimerRef.current);
      resolveTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearResolveTimer(), [clearResolveTimer]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setRemaining((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (started && remaining === 0) setRunning(false);
  }, [remaining, started]);

  const finished = started && remaining === 0;

  const resolve = useCallback(
    (charId: string, imageId: string) => {
      if (resolvingRef.current || !runningRef.current) return;
      resolvingRef.current = true;

      const correct = charId === imageId;
      if (correct) {
        setScores((previous) => ({ ...previous, [turn]: previous[turn] + 2 }));
      } else {
        setTurn((previous) => (previous === 'A' ? 'B' : 'A'));
      }
      setFeedback(correct ? 'correct' : 'wrong');

      clearResolveTimer();
      resolveTimerRef.current = window.setTimeout(() => {
        resolveTimerRef.current = null;
        resolvingRef.current = false;
        if (!runningRef.current) return;
        setRound(createRound());
        setSelectedChar(null);
        setSelectedImage(null);
        setFeedback(null);
      }, RESOLVE_DELAY);
    },
    [clearResolveTimer, turn],
  );

  const selectChar = useCallback(
    (id: string) => {
      if (!runningRef.current || resolvingRef.current) return;
      if (selectedChar === id) {
        setSelectedChar(null);
        return;
      }
      setSelectedChar(id);
      if (selectedImage) resolve(id, selectedImage);
    },
    [resolve, selectedChar, selectedImage],
  );

  const selectImage = useCallback(
    (id: string) => {
      if (!runningRef.current || resolvingRef.current) return;
      if (selectedImage === id) {
        setSelectedImage(null);
        return;
      }
      setSelectedImage(id);
      if (selectedChar) resolve(selectedChar, id);
    },
    [resolve, selectedChar, selectedImage],
  );

  const startGame = useCallback(
    (nextMode: Mode) => {
      clearResolveTimer();
      resolvingRef.current = false;
      setMode(nextMode);
      setStarted(true);
      setRunning(true);
      setRemaining(GAME_SECONDS);
      setScores({ A: 0, B: 0 });
      setTurn('A');
      setRound(createRound());
      setSelectedChar(null);
      setSelectedImage(null);
      setFeedback(null);
    },
    [clearResolveTimer],
  );

  useEffect(() => {
    if (!started || !running || mode !== 'ai' || turn !== 'B' || resolvingRef.current) return;

    const timer = window.setTimeout(() => {
      const correctId = round.correctId;
      const chooseCorrect = Math.random() < AI_CORRECT_CHANCE;
      let charId: string;
      let imageId: string;

      if (chooseCorrect) {
        charId = correctId;
        imageId = correctId;
      } else {
        const wrongChars = round.chars.filter((card) => card.id !== correctId);
        const wrongImages = round.images.filter((card) => card.id !== correctId);
        charId = wrongChars[Math.floor(Math.random() * wrongChars.length)].id;
        imageId = wrongImages[Math.floor(Math.random() * wrongImages.length)].id;
      }

      setSelectedChar(charId);
      setSelectedImage(imageId);
      resolve(charId, imageId);
    }, AI_DELAY);

    return () => window.clearTimeout(timer);
  }, [mode, resolve, round, running, started, turn]);

  const playerBLabel = mode === 'ai' ? t('chinese.cards.ai', 'AI') : t('chinese.cards.playerB', '玩家 B');
  const turnLabel =
    turn === 'A'
      ? t('chinese.cards.turnA', '玩家 A 的回合')
      : mode === 'ai'
        ? t('chinese.cards.aiTurn', 'AI 的回合')
        : t('chinese.cards.turnB', '玩家 B 的回合');

  const cardStyle = (id: string, isImage: boolean): CSSProperties => {
    const selected = selectedChar === id || selectedImage === id;
    const correct = feedback === 'correct' && selected;
    const wrong = feedback === 'wrong' && selected;
    const borderColor = correct ? '#52c41a' : wrong ? '#ff4d4f' : '#1677ff';
    return {
      ...cardBaseStyle,
      padding: isImage ? 0 : 12,
      border: selected ? `4px solid ${borderColor}` : '3px solid #fff',
      transform: selected ? 'scale(1.05)' : undefined,
      boxShadow: selected ? '0 10px 24px rgba(37,99,235,.25)' : cardBaseStyle.boxShadow,
    };
  };

  const resultText = (() => {
    if (scores.A === scores.B) return t('chinese.cards.tie', '平局！');
    if (scores.A > scores.B) {
      return mode === 'ai'
        ? t('chinese.cards.youWin', '你赢了！')
        : `A ${t('chinese.cards.wins', '获胜！')}`;
    }
    return mode === 'ai'
      ? t('chinese.cards.aiWin', 'AI 赢了！')
      : `B ${t('chinese.cards.wins', '获胜！')}`;
  })();

  if (!started) {
    return (
      <div style={screenStyle}>
        <div style={panelStyle}>
          <div style={{ textAlign: 'center', fontSize: 22, fontWeight: 700, color: '#1f2937' }}>
            {t('chinese.cards.instruction', '点一个中文字，再点对应的图片')}
          </div>
          <div style={{ textAlign: 'center', marginTop: 12, color: '#6b7280', fontSize: 14 }}>
            {t(
              'chinese.cards.ruleHint',
              '每轮 5 张图片和 5 个中文字，只有 1 对正确；答对拿走 2 张卡并继续，答错换对手。',
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 28 }}>
            <button type="button" style={actionButtonStyle(true)} onClick={() => startGame('ai')}>
              {t('chinese.cards.vsAI', '对战 AI')}
            </button>
            <button type="button" style={actionButtonStyle(false)} onClick={() => startGame('local')}>
              {t('chinese.cards.local', '双人对战')}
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
          <div style={{ textAlign: 'center', fontSize: 20, color: '#6b7280' }}>
            {t('chinese.cards.timeUp', '时间到')}
          </div>
          <div style={{ textAlign: 'center', fontSize: 34, fontWeight: 800, color: '#2563eb', marginTop: 8 }}>
            {t('chinese.cards.winner', '赢家')}：{resultText}
          </div>
          <div style={{ textAlign: 'center', marginTop: 12, fontSize: 18 }}>
            {t('chinese.cards.playerA', '玩家 A')} {scores.A} {t('chinese.cards.cards', '张卡')} ·{' '}
            {playerBLabel} {scores.B} {t('chinese.cards.cards', '张卡')}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 28 }}>
            <button type="button" style={actionButtonStyle(true)} onClick={() => startGame(mode)}>
              {t('chinese.cards.playAgain', '再来一局')}
            </button>
            <button type="button" style={actionButtonStyle(false)} onClick={() => setStarted(false)}>
              {t('chinese.cards.changeMode', '更换模式')}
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
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#1d4ed8' }}>
            ⏱ {t('chinese.cards.timeLeft', '剩余时间')} {formatTime(remaining)}
          </div>
          <div style={{ fontSize: 16 }}>
            {t('chinese.cards.playerA', '玩家 A')} {scores.A} · {playerBLabel} {scores.B}{' '}
            {t('chinese.cards.cards', '张卡')}
          </div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{turnLabel}</div>
        </div>

        <div
          style={{
            minHeight: 28,
            textAlign: 'center',
            marginBottom: 14,
            fontSize: 17,
            fontWeight: 700,
            color: feedback === 'correct' ? '#389e0d' : feedback === 'wrong' ? '#cf1322' : '#8c8c8c',
          }}
        >
          {feedback === 'correct'
            ? t('chinese.cards.correct', '对了！拿走 2 张卡')
            : feedback === 'wrong'
              ? t('chinese.cards.wrong', '不对，换对手')
              : t('chinese.cards.instruction', '点一个中文字，再点对应的图片')}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          <div>
            <div style={{ textAlign: 'center', fontWeight: 700, color: '#374151', marginBottom: 10 }}>
              {t('chinese.cards.images', '图片')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              {round.images.map((pair) => (
                <button
                  key={pair.id}
                  data-pair-id={pair.id}
                  type="button"
                  onClick={() => selectImage(pair.id)}
                  style={cardStyle(pair.id, true)}
                >
                  <img
                    src={pictureSrc(pair)}
                    alt={t('chinese.cards.pictureAlt', '图片')}
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 18 }}
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ textAlign: 'center', fontWeight: 700, color: '#374151', marginBottom: 10 }}>
              {t('chinese.cards.words', '中文字')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              {round.chars.map((pair) => (
                <button
                  key={pair.id}
                  data-pair-id={pair.id}
                  type="button"
                  onClick={() => selectChar(pair.id)}
                  style={cardStyle(pair.id, false)}
                >
                  <div style={{ fontSize: 42, fontWeight: 800, color: '#111827', lineHeight: 1.1 }}>
                    {locale === 'zh-TW' ? pair.traditional : pair.char}
                  </div>
                  <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>{pair.pinyin}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
