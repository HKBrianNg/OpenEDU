// 三卷拼写测验：听音选词 → 认词选义 → 拼写填空。
// 全部使用插件公共 Modal / 语音层，不依赖 antd 或 desktop 主进程。

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ContentApi } from '../../../../shared/pluginTypes';
import { Modal } from '../Modal';
import type { Translate } from '../i18n';
import type { WordStatus } from '../progress';
import type { SpeechLang } from '../speech';
import type { WordItem } from '../types';
import { wordAudioUrl } from './audio';
import { getWordImageSources, handleWordImageError } from './image';
import { useWordSpeech } from './useWordSpeech';

type QuizPhase = 'intro' | 'listening' | 'recognition' | 'writing' | 'result';

interface AnswerRecord {
  word: WordItem;
  correct: boolean;
  userAnswer: string;
}

export interface QuizModalProps {
  open: boolean;
  onClose: () => void;
  words: WordItem[];
  stem: string;
  contentApi: ContentApi;
  t: Translate;
  getStatus: (item: WordItem) => WordStatus;
  setStatus: (item: WordItem, status: WordStatus) => void;
}

function generateOptions(correct: WordItem, all: WordItem[], count = 4): WordItem[] {
  const others = all.filter((word) => word.en !== correct.en && word.name !== correct.name);
  const shuffled = [...others].sort(() => Math.random() - 0.5);
  const options = shuffled.slice(0, count - 1);
  options.push(correct);
  return options.sort(() => Math.random() - 0.5);
}

export function QuizModal({
  open,
  onClose,
  words,
  stem,
  contentApi,
  t,
  getStatus,
  setStatus,
}: QuizModalProps) {
  const { speakingId, speak, stop: stopSpeaking } = useWordSpeech();

  const [phase, setPhase] = useState<QuizPhase>('intro');
  const [quizWords, setQuizWords] = useState<WordItem[]>([]);
  const [listeningAnswers, setListeningAnswers] = useState<AnswerRecord[]>([]);
  const [recognitionAnswers, setRecognitionAnswers] = useState<AnswerRecord[]>([]);
  const [writingAnswers, setWritingAnswers] = useState<AnswerRecord[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const writingInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);

  const learningWords = useMemo(
    () => words.filter((word) => getStatus(word) === 'learning'),
    [words, getStatus],
  );
  const currentWord = quizWords[currentIndex];

  const audioUrl = (item: WordItem, part: 'title' | 'content', lang: 'zh' | 'en') =>
    wordAudioUrl(contentApi, stem, item.audioSlug, part, lang);

  // 只在「从未打开 → 打开」时重置状态，学习进度更新不会打断正在进行的测验。
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const count = Math.min(10, learningWords.length);
      const selected = [...learningWords].sort(() => Math.random() - 0.5).slice(0, count);
      setQuizWords(selected);
      setPhase('intro');
      setListeningAnswers([]);
      setRecognitionAnswers([]);
      setWritingAnswers([]);
      setCurrentIndex(0);
      setSubmitted(false);
      stopSpeaking();
    }
    wasOpenRef.current = open;
  }, [open, learningWords, stopSpeaking]);

  // 自动发音：听卷读英文，认卷读中文，拼写卷读整句。
  useEffect(() => {
    if (!currentWord) return;
    if (phase === 'listening') {
      const text = currentWord.en || '';
      if (text) {
        speak(text, 'en-US', `quiz-listening-${currentWord.en}`, audioUrl(currentWord, 'title', 'en'));
      }
    } else if (phase === 'recognition') {
      const text = currentWord.name || '';
      if (text) {
        speak(text, 'zh-CN', `quiz-recognition-${currentWord.en}`, audioUrl(currentWord, 'title', 'zh'));
      }
    } else if (phase === 'writing') {
      const text = currentWord.en_sentense || '';
      if (text) {
        speak(text, 'en-US', `quiz-writing-${currentWord.en}`, audioUrl(currentWord, 'content', 'en'));
      }
    }
    // audioUrl 只依赖 contentApi / stem，在本组件生命周期内保持不变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentIndex, currentWord, speak]);

  useEffect(() => {
    if (phase === 'writing' && writingInputRef.current) writingInputRef.current.focus();
  }, [phase, currentIndex]);

  const score = useMemo(() => {
    if (!submitted) return 0;
    return (
      listeningAnswers.filter((answer) => answer.correct).length * 2 +
      recognitionAnswers.filter((answer) => answer.correct).length * 4 +
      writingAnswers.filter((answer) => answer.correct).length * 4
    );
  }, [submitted, listeningAnswers, recognitionAnswers, writingAnswers]);

  const fullyCorrectWords = useMemo(() => {
    if (!submitted) return [];
    const listenOk = new Set(listeningAnswers.filter((a) => a.correct).map((a) => a.word.en));
    const recognizeOk = new Set(recognitionAnswers.filter((a) => a.correct).map((a) => a.word.en));
    const writeOk = new Set(writingAnswers.filter((a) => a.correct).map((a) => a.word.en));
    return quizWords.filter(
      (word) => listenOk.has(word.en) && recognizeOk.has(word.en) && writeOk.has(word.en),
    );
  }, [submitted, listeningAnswers, recognitionAnswers, writingAnswers, quizWords]);

  const isPassed = score >= 90;

  const handleUpload = () => {
    fullyCorrectWords.forEach((word) => setStatus(word, 'mastered'));
    onClose();
  };

  const handleChoice = (phaseType: 'listening' | 'recognition', selected: WordItem) => {
    if (submitted || !currentWord) return;
    const record: AnswerRecord = {
      word: currentWord,
      correct: selected.en === currentWord.en,
      userAnswer: selected.en || '',
    };
    const setAnswers = phaseType === 'listening' ? setListeningAnswers : setRecognitionAnswers;
    setAnswers((previous) => {
      const next = [...previous];
      next[currentIndex] = record;
      return next;
    });

    if (currentIndex < quizWords.length - 1) {
      setCurrentIndex((index) => index + 1);
    } else if (phaseType === 'listening') {
      setPhase('recognition');
      setCurrentIndex(0);
    } else {
      setPhase('writing');
      setCurrentIndex(0);
    }
  };

  const handleWriting = (answer: string) => {
    if (submitted || !currentWord) return;
    const trimmed = answer.trim();
    if (!trimmed) return;
    setWritingAnswers((previous) => {
      const next = [...previous];
      next[currentIndex] = {
        word: currentWord,
        correct: trimmed.toLowerCase() === (currentWord.en || '').trim().toLowerCase(),
        userAnswer: trimmed,
      };
      return next;
    });

    if (currentIndex < quizWords.length - 1) {
      setCurrentIndex((index) => index + 1);
    } else {
      setSubmitted(true);
      setPhase('result');
    }
  };

  const listeningOptions = useMemo(
    () => (phase === 'listening' && currentWord ? generateOptions(currentWord, words) : []),
    [phase, currentWord, words],
  );
  const recognitionOptions = useMemo(
    () => (phase === 'recognition' && currentWord ? generateOptions(currentWord, words) : []),
    [phase, currentWord, words],
  );

  const renderImage = (item: WordItem) => {
    const { thumb, full } = getWordImageSources(contentApi, item);
    if (!thumb) return null;
    return (
      <img
        src={thumb}
        alt={item.name || item.en || ''}
        style={{ maxWidth: 160, maxHeight: 120, objectFit: 'contain' }}
        onError={(event) => handleWordImageError(event, full)}
      />
    );
  };

  const renderIntro = () => (
    <div style={{ textAlign: 'center' }}>
      <h3 style={{ margin: '0 0 16px', fontSize: 20 }}>{t('englishword.quizTitle')}</h3>
      <p style={{ fontSize: 15, color: '#555', marginBottom: 8 }}>{t('englishword.quizIntro')}</p>
      <p style={{ fontSize: 14, color: '#777', marginBottom: 20 }}>
        {t('englishword.quizIntroDetail')}
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
        <button
          type="button"
          onClick={() => {
            setPhase('listening');
            setCurrentIndex(0);
          }}
          style={{
            padding: '12px 38px',
            fontSize: 15,
            borderRadius: 99,
            border: 'none',
            background: '#1976d2',
            color: '#fff',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          {t('englishword.quizStart')}
        </button>
        <button
          type="button"
          onClick={onClose}
          style={{
            padding: '12px 28px',
            fontSize: 14,
            borderRadius: 99,
            border: '1px solid #d0d0d0',
            background: '#fff',
            color: '#333',
            cursor: 'pointer',
          }}
        >
          {t('englishword.quizExit')}
        </button>
      </div>
    </div>
  );

  const renderOptions = (
    options: WordItem[],
    onPick: (item: WordItem) => void,
  ) => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      {options.map((option, index) => (
        <button
          type="button"
          key={`${option.en ?? option.name ?? 'option'}-${index}`}
          onClick={() => onPick(option)}
          style={{
            padding: '12px 16px',
            fontSize: 16,
            borderRadius: 12,
            border: '1px solid #d0d0d0',
            background: '#fff',
            cursor: 'pointer',
            textAlign: 'center',
          }}
        >
          {option.en}
        </button>
      ))}
    </div>
  );

  const renderListening = () => {
    if (!currentWord) return null;
    const id = `quiz-listening-${currentWord.en}`;
    return (
      <div>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <p style={{ fontSize: 14, color: '#666', marginBottom: 8 }}>
            {t('englishword.quizListening')} ({currentIndex + 1}/{quizWords.length})
          </p>
          <button
            type="button"
            onClick={() => {
              if (currentWord.en) {
                speak(
                  currentWord.en,
                  'en-US',
                  id,
                  audioUrl(currentWord, 'title', 'en'),
                );
              }
            }}
            style={{
              padding: '10px 24px',
              fontSize: 15,
              borderRadius: 99,
              border: '1px solid #d0d0d0',
              background: speakingId === id ? '#e3f2fd' : '#fff',
              color: '#1976d2',
              cursor: 'pointer',
            }}
          >
            🔊 {t('englishword.clickToReadEn')}
          </button>
          <div style={{ marginTop: 12 }}>{renderImage(currentWord)}</div>
        </div>
        {renderOptions(listeningOptions, (item) => handleChoice('listening', item))}
      </div>
    );
  };

  const renderRecognition = () => {
    if (!currentWord) return null;
    const id = `quiz-recognition-${currentWord.en}`;
    return (
      <div>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <p style={{ fontSize: 14, color: '#666', marginBottom: 8 }}>
            {t('englishword.quizRecognition')} ({currentIndex + 1}/{quizWords.length})
          </p>
          <div style={{ fontSize: 28, fontWeight: 600, marginBottom: 12 }}>
            {currentWord.name}
          </div>
          <button
            type="button"
            onClick={() => {
              if (currentWord.name) {
                speak(
                  currentWord.name,
                  'zh-CN',
                  id,
                  audioUrl(currentWord, 'title', 'zh'),
                );
              }
            }}
            style={{
              padding: '10px 24px',
              fontSize: 15,
              borderRadius: 99,
              border: '1px solid #d0d0d0',
              background: speakingId === id ? '#e3f2fd' : '#fff',
              color: '#1976d2',
              cursor: 'pointer',
              marginBottom: 12,
            }}
          >
            🔊 {t('englishword.clickToReadZh')}
          </button>
          <div>{renderImage(currentWord)}</div>
        </div>
        {renderOptions(recognitionOptions, (item) => handleChoice('recognition', item))}
      </div>
    );
  };

  const renderWriting = () => {
    if (!currentWord) return null;
    const word = currentWord.en || '';
    const sentence = currentWord.en_sentense || '';
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const masked = sentence ? sentence.replace(new RegExp(escaped, 'i'), '_'.repeat(word.length)) : '';
    const id = `quiz-writing-${currentWord.en}`;
    return (
      <div>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <p style={{ fontSize: 14, color: '#666', marginBottom: 8 }}>
            {t('englishword.quizWriting')} ({currentIndex + 1}/{quizWords.length})
          </p>
          <div style={{ fontSize: 20, fontStyle: 'italic', marginBottom: 12 }}>
            {masked || '—'}
          </div>
          {sentence && (
            <button
              type="button"
              onClick={() => speak(sentence, 'en-US', id, audioUrl(currentWord, 'content', 'en'))}
              style={{
                padding: '10px 24px',
                fontSize: 15,
                borderRadius: 99,
                border: '1px solid #d0d0d0',
                background: speakingId === id ? '#e3f2fd' : '#fff',
                color: '#1976d2',
                cursor: 'pointer',
                marginBottom: 12,
              }}
            >
              🔊 {t('englishword.clickToReadEn')}
            </button>
          )}
          <div>{renderImage(currentWord)}</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <input
            ref={writingInputRef}
            type="text"
            key={word}
            placeholder={t('englishword.quizWriting')}
            autoFocus
            style={{
              padding: '10px 16px',
              fontSize: 16,
              borderRadius: 12,
              border: '2px solid #1976d2',
              width: '80%',
              textAlign: 'center',
              outline: 'none',
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                handleWriting(event.currentTarget.value);
              }
            }}
          />
          <div style={{ marginTop: 8, fontSize: 12, color: '#999' }}>
            {t('englishword.quizWritingHint')}
          </div>
        </div>
      </div>
    );
  };

  const renderAnswerDots = (answers: AnswerRecord[]) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {answers.map((answer, index) => (
        <span
          key={index}
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13,
            fontWeight: 600,
            background: answer.correct ? '#e8f5e9' : '#fce4ec',
            color: answer.correct ? '#2e7d32' : '#c62828',
            border: `1px solid ${answer.correct ? '#a5d6a7' : '#f5c6cb'}`,
          }}
        >
          {answer.correct ? '✓' : '✗'}
        </span>
      ))}
    </div>
  );

  const renderResult = () => {
    const totalQuestions = quizWords.length * 3;
    const correctCount =
      listeningAnswers.filter((a) => a.correct).length +
      recognitionAnswers.filter((a) => a.correct).length +
      writingAnswers.filter((a) => a.correct).length;

    return (
      <div>
        <h3 style={{ margin: '0 0 16px', fontSize: 20, textAlign: 'center' }}>
          {t('englishword.quizResult')}
        </h3>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 42, fontWeight: 700, color: isPassed ? '#2e7d32' : '#c62828' }}>
            {score} / 100
          </div>
          <div style={{ fontSize: 14, color: '#666', marginTop: 4 }}>
            {t('englishword.quizCorrectCount')} {correctCount} / {totalQuestions}{' '}
            {t('englishword.quizQuestions')}
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
            {t('englishword.quizListening')}
          </div>
          {renderAnswerDots(listeningAnswers)}
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
            {t('englishword.quizRecognition')}
          </div>
          {renderAnswerDots(recognitionAnswers)}
        </div>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
            {t('englishword.quizWriting')}
          </div>
          {renderAnswerDots(writingAnswers)}
        </div>

        {isPassed && (
          <div style={{ textAlign: 'center', marginBottom: 16 }}>
            <button
              type="button"
              onClick={handleUpload}
              style={{
                padding: '12px 38px',
                fontSize: 15,
                borderRadius: 99,
                border: 'none',
                background: '#2e7d32',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {t('englishword.quizUpload')} ({fullyCorrectWords.length} {t('englishword.quizWords')})
            </button>
          </div>
        )}
        <div style={{ textAlign: 'center' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '10px 28px',
              fontSize: 14,
              borderRadius: 99,
              border: '1px solid #d0d0d0',
              background: '#fff',
              color: '#333',
              cursor: 'pointer',
            }}
          >
            {t('englishword.quizClose')}
          </button>
        </div>
      </div>
    );
  };

  const phaseContent: Record<QuizPhase, () => JSX.Element | null> = {
    intro: renderIntro,
    listening: renderListening,
    recognition: renderRecognition,
    writing: renderWriting,
    result: renderResult,
  };

  return (
    <Modal open={open} title={t('englishword.quizTitle')} onClose={onClose} width={620}>
      <div style={{ padding: '20px 22px' }}>{phaseContent[phase]()}</div>
    </Modal>
  );
}
