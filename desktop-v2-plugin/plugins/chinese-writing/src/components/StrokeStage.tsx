// 由 desktop/src/pages/HanziWriting/components/StrokeStage.tsx 迁移；antd 按钮改为内联样式。

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type HanziWriter from 'hanzi-writer';
import { charOf, strokesOf } from '../constants';
import { useHanziWriter } from '../hooks/useHanziWriter';
import type { Translate } from '../i18n';
import type { HanziChar, ScriptMode } from '../types';
import PracticeGrid from './PracticeGrid';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface StrokeStageProps {
  entry: HanziChar;
  script: ScriptMode;
  size: number;
  speed: number;
  resetKey: number;
  onReset: () => void;
  t: Translate;
}

export default function StrokeStage({
  entry,
  script,
  size,
  speed,
  resetKey,
  onReset,
  t,
}: StrokeStageProps) {
  const char = charOf(entry, script);
  const total = strokesOf(entry, script);

  const [drawn, setDrawn] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const stopRef = useRef(false);
  const pauseRef = useRef(false);

  const playFrom = async (writer: HanziWriter, from: number, count: number) => {
    if (!total) return;
    stopRef.current = false;
    pauseRef.current = false;
    setPaused(false);
    setPlaying(true);

    for (let i = from; i < Math.min(from + count, total); i += 1) {
      if (stopRef.current) break;
      await writer.animateStroke(i);
      if (stopRef.current) break;
      setDrawn(i + 1);
      while (pauseRef.current && !stopRef.current) await sleep(80);
      if (stopRef.current) break;
      await sleep(150);
    }

    setPlaying(false);
  };

  const { containerRef, writerRef } = useHanziWriter({
    char,
    grade: entry.grade,
    script,
    size,
    showOutline: true,
    showCharacter: false,
    strokeAnimationSpeed: speed,
    resetKey,
    onReady: (writer) => {
      void playFrom(writer, 0, total);
    },
  });

  useEffect(
    () => () => {
      stopRef.current = true;
    },
    [],
  );

  const playAll = () => {
    const writer = writerRef.current;
    if (writer) void playFrom(writer, 0, total);
  };
  const stepOne = () => {
    const writer = writerRef.current;
    if (writer) void playFrom(writer, drawn, 1);
  };
  const togglePause = () => {
    const next = !paused;
    pauseRef.current = next;
    setPaused(next);
    if (next) void writerRef.current?.pauseAnimation();
    else void writerRef.current?.resumeAnimation();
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
          <ActionButton primary onClick={playAll} disabled={playing || !total}>
            {t('hanziwriting.play')}
          </ActionButton>
          <ActionButton onClick={togglePause} disabled={!playing}>
            {paused ? t('hanziwriting.resume') : t('hanziwriting.pause')}
          </ActionButton>
          <ActionButton onClick={stepOne} disabled={playing || drawn >= total}>
            {t('hanziwriting.stepOne')}
          </ActionButton>
          <ActionButton onClick={onReset}>{t('hanziwriting.reset')}</ActionButton>
        </div>
        <span style={{ color: '#888', fontSize: 13 }}>
          {t('hanziwriting.drawn')} <b>{drawn} / {total}</b>
        </span>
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
  children: React.ReactNode;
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
