// 由 desktop/src/pages/HanziWriting/components/TraceStage.tsx 迁移；antd 改为内联样式。

import { useState, type CSSProperties, type ReactNode } from 'react';
import { charOf, strokesOf } from '../constants';
import { useHanziWriter } from '../hooks/useHanziWriter';
import type { Translate } from '../i18n';
import type { HanziChar, ScriptMode } from '../types';
import PracticeGrid from './PracticeGrid';

interface TraceStageProps {
  entry: HanziChar;
  script: ScriptMode;
  size: number;
  t: Translate;
}

export default function TraceStage({ entry, script, size, t }: TraceStageProps) {
  const char = charOf(entry, script);
  const total = strokesOf(entry, script);

  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [drawn, setDrawn] = useState(0);
  const [mistakes, setMistakes] = useState(0);

  const { containerRef, writerRef } = useHanziWriter({
    char,
    grade: entry.grade,
    script,
    size,
    showOutline: true,
    showCharacter: false,
    strokeAnimationSpeed: 1,
  });

  const startQuiz = () => {
    const writer = writerRef.current;
    if (!writer) return;
    setDone(false);
    setMistakes(0);
    setDrawn(0);
    setRunning(true);
    void writer.quiz({
      leniency: 1.4,
      showHintAfterMisses: 2,
      acceptBackwardsStrokes: true,
      onCorrectStroke: (stroke) => setDrawn(stroke.strokeNum + 1),
      onMistake: (stroke) => setMistakes(stroke.totalMistakes),
      onComplete: () => {
        setRunning(false);
        setDone(true);
        setDrawn(total);
      },
    });
  };

  return (
    <div>
      <PracticeGrid size={size}>
        <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      </PracticeGrid>

      <div
        style={{
          marginTop: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ActionButton primary onClick={startQuiz} disabled={running}>
            {t('hanziwriting.startTrace')}
          </ActionButton>
          <ActionButton
            onClick={() => writerRef.current?.skipQuizStroke()}
            disabled={!running}
          >
            {t('hanziwriting.skipStroke')}
          </ActionButton>
          <ActionButton onClick={startQuiz}>{t('hanziwriting.restart')}</ActionButton>
        </div>

        <span style={{ color: '#888', fontSize: 13 }}>
          {t('hanziwriting.drawn')} <b>{drawn} / {total}</b>
        </span>
        {mistakes > 0 && <Tag color="orange">{t('hanziwriting.mistakes')} {mistakes}</Tag>}
        {done && <Tag color="green">{t('hanziwriting.finished')}</Tag>}
      </div>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled = false,
  primary = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  const style: CSSProperties = {
    padding: '6px 14px',
    borderRadius: 6,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : '#333',
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
  };
  return (
    <button type="button" disabled={disabled} onClick={onClick} style={style}>
      {children}
    </button>
  );
}

function Tag({ children, color }: { children: ReactNode; color: 'orange' | 'green' }) {
  const palette =
    color === 'green'
      ? { background: '#f6ffed', border: '#b7eb8f', text: '#389e0d' }
      : { background: '#fff7e6', border: '#ffd591', text: '#d46b08' };
  const style: CSSProperties = {
    padding: '2px 8px',
    borderRadius: 4,
    border: `1px solid ${palette.border}`,
    background: palette.background,
    color: palette.text,
    fontSize: 12,
  };
  return <span style={style}>{children}</span>;
}
