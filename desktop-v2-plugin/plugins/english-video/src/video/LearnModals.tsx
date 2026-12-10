import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { PluginLocale } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import { Modal } from '../Modal';
import { speakOnce } from '../speech';
import type { TranscriptLine, VideoItem, VocabularyWord } from '../types';
import { buildCloze, isAnswerCorrect, resolveBlank, usableLines } from './utils';
import { VocabularyList } from './VocabularyList';

interface ModalBaseProps {
  item: VideoItem | null;
  lines: TranscriptLine[];
  t: Translate;
  open: boolean;
  onClose: () => void;
}

function pillButton(primary = false, disabled = false): CSSProperties {
  return {
    padding: '7px 15px',
    borderRadius: 99,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : disabled ? '#aaa' : '#333',
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
  };
}

function speakButton(): CSSProperties {
  return {
    flexShrink: 0,
    border: '1px solid #d9d9d9',
    borderRadius: 99,
    background: '#fff',
    cursor: 'pointer',
    fontSize: 12,
    padding: '2px 8px',
  };
}

function LearnBody({ lines, t }: { lines: TranscriptLine[]; t: Translate }) {
  const [showEn, setShowEn] = useState(true);

  if (lines.length === 0) {
    return <div style={{ padding: '20px 0', color: '#888' }}>{t('englishVideo.transcriptEmpty')}</div>;
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <button type="button" onClick={() => setShowEn((value) => !value)} style={pillButton()}>
          {showEn ? t('englishVideo.hideEn') : t('englishVideo.showEn')}
        </button>
      </div>
      <div style={{ maxHeight: 460, overflowY: 'auto', paddingRight: 4 }}>
        {lines.map((line, index) => (
          <div
            key={line.index ?? index}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              marginBottom: 8,
              background: '#fafbfc',
              border: '1px solid #f0f0f0',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {line.zh && (
                <div style={{ fontSize: 13, color: '#888', marginBottom: 4 }}>{line.zh}</div>
              )}
              <div
                style={{
                  fontSize: 15,
                  color: showEn ? '#222' : '#ccc',
                  lineHeight: 1.5,
                  fontWeight: 500,
                  userSelect: showEn ? 'auto' : 'none',
                }}
              >
                {showEn ? line.en : '••••••'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => speakOnce(line.en, 'en-US')}
              title={t('englishVideo.speak')}
              style={speakButton()}
            >
              🔊
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LearningModal({ item, lines, t, open, onClose }: ModalBaseProps) {
  return (
    <Modal
      open={open}
      title={item ? `${item.englishName || ''} · ${t('englishVideo.learnTitle')}` : ''}
      onClose={onClose}
      width={600}
    >
      {item && <LearnBody key={`${item.id}-${String(open)}`} lines={usableLines(lines)} t={t} />}
    </Modal>
  );
}

function QuizBody({
  lines,
  t,
  onClose,
}: {
  lines: TranscriptLine[];
  t: Translate;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState('');
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [correctSet, setCorrectSet] = useState<Set<number>>(new Set());

  const current = lines[index];
  if (!current) {
    return <div style={{ padding: '20px 0', color: '#888' }}>{t('englishVideo.transcriptEmpty')}</div>;
  }

  const manualBlank = (current as TranscriptLine & { blank?: string }).blank;
  const answer = resolveBlank(current.en, manualBlank);
  const cloze = buildCloze(current.en, answer);
  const total = lines.length;
  const correctCount = correctSet.size;

  const check = () => {
    const typed = value.trim();
    if (!typed) return;
    if (isAnswerCorrect(typed, answer)) {
      setResult('correct');
      setCorrectSet((prev) => new Set(prev).add(index));
    } else {
      setResult('wrong');
    }
  };

  const go = (delta: number) => {
    const next = index + delta;
    if (next < 0 || next >= total) return;
    setIndex(next);
    setValue('');
    setResult(null);
    setRevealed(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') check();
  };

  const progress = t('englishVideo.practiceProgress')
    .replace('{current}', String(index + 1))
    .replace('{total}', String(total));

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 13, color: '#999' }}>{progress}</span>
        <span style={{ fontSize: 13, color: '#999' }}>
          {t('englishVideo.practiceCorrectCount')} {correctCount}/{total}
        </span>
      </div>
      <div
        style={{
          height: 6,
          borderRadius: 99,
          background: '#f0f0f0',
          marginBottom: 18,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${total ? Math.round((correctCount / total) * 100) : 0}%`,
            height: '100%',
            background: '#1677ff',
          }}
        />
      </div>

      {current.zh && (
        <p style={{ color: '#666', fontSize: 14, margin: '0 0 6px' }}>{current.zh}</p>
      )}
      <div style={{ fontSize: 20, lineHeight: 1.6, color: '#222', marginBottom: 4 }}>{cloze}</div>
      <div style={{ fontSize: 12, color: '#999' }}>{t('englishVideo.practiceTip')}</div>

      <input
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setResult(null);
        }}
        onKeyDown={onKeyDown}
        disabled={result === 'correct'}
        placeholder={t('englishVideo.practicePlaceholder')}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          marginTop: 14,
          padding: '9px 12px',
          borderRadius: 8,
          border: '1px solid #d9d9d9',
          fontSize: 14,
        }}
      />

      {result === 'correct' && (
        <div style={{ marginTop: 10, color: '#52c41a', fontSize: 14 }}>
          ✓ {t('englishVideo.practiceCorrect')}
        </div>
      )}
      {result === 'wrong' && (
        <div style={{ marginTop: 10, color: '#ff4d4f', fontSize: 14 }}>
          ✗ {t('englishVideo.practiceWrong')}
        </div>
      )}
      {revealed && (
        <div style={{ marginTop: 10, color: '#1976d2', fontSize: 14 }}>
          {t('englishVideo.practiceAnswer')}
          {answer}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          style={pillButton(false, index === 0)}
        >
          {t('englishVideo.practicePrev')}
        </button>
        {index === total - 1 ? (
          <button type="button" onClick={onClose} style={pillButton(true)}>
            {t('englishVideo.practiceFinish')}
          </button>
        ) : (
          <button type="button" onClick={() => go(1)} style={pillButton(true)}>
            {t('englishVideo.practiceNext')}
          </button>
        )}
        <button
          type="button"
          onClick={check}
          disabled={!value.trim() || result === 'correct'}
          style={pillButton(false, !value.trim() || result === 'correct')}
        >
          {t('englishVideo.practiceHint')}
        </button>
        {result !== 'correct' && (
          <button type="button" onClick={() => setRevealed(true)} style={pillButton()}>
            {t('englishVideo.practiceReveal')}
          </button>
        )}
      </div>
    </div>
  );
}

export function QuizModal({ item, lines, t, open, onClose }: ModalBaseProps) {
  return (
    <Modal
      open={open}
      title={item ? `${item.englishName || ''} · ${t('englishVideo.practiceTitle')}` : ''}
      onClose={onClose}
      width={560}
    >
      {item && (
        <QuizBody
          key={`${item.id}-${String(open)}`}
          lines={usableLines(lines)}
          t={t}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

interface EpisodeVocabularyModalProps extends ModalBaseProps {
  words: VocabularyWord[];
  locale: PluginLocale;
}

/** Per-episode vocabulary, filtered from the grade-wide word list. */
export function EpisodeVocabularyModal({
  item,
  lines,
  words,
  t,
  locale,
  open,
  onClose,
}: EpisodeVocabularyModalProps) {
  const episodeWords = (() => {
    if (!item || lines.length === 0) return [];
    const frequencies = new Map<string, number>();
    for (const line of lines) {
      const tokens = (line.en.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*/g) || []).map((word) =>
        word.toLowerCase(),
      );
      for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1);
    }
    return words
      .filter((word) => frequencies.has(word.w))
      .map((word) => ({ ...word, freq: frequencies.get(word.w) as number }))
      .sort((a, b) => (b.freq ?? 0) - (a.freq ?? 0));
  })();

  return (
    <Modal
      open={open}
      title={item ? `${item.englishName || ''} · ${t('englishVideo.vocabTitle')}` : ''}
      onClose={onClose}
      width={720}
    >
      <VocabularyList
        words={episodeWords}
        t={t}
        locale={locale}
        emptyText={t('englishVideo.vocabEmpty')}
      />
    </Modal>
  );
}
