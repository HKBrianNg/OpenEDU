// 由 desktop/src/pages/HanziWriting/components/WriteStage.tsx 迁移；antd 改为内联样式。

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { charOf, COLORS } from '../constants';
import { useHanziWriter } from '../hooks/useHanziWriter';
import type { Translate } from '../i18n';
import type { HanziChar, ScriptMode } from '../types';
import PracticeGrid from './PracticeGrid';

interface WriteStageProps {
  entry: HanziChar;
  script: ScriptMode;
  size: number;
  resetKey: number;
  onReset: () => void;
  t: Translate;
}

export default function WriteStage({
  entry,
  script,
  size,
  resetKey,
  onReset,
  t,
}: WriteStageProps) {
  const char = charOf(entry, script);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);

  const { containerRef } = useHanziWriter({
    char,
    grade: entry.grade,
    script,
    size,
    showOutline: false,
    showCharacter: true,
    strokeAnimationSpeed: 1,
    resetKey,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.pen;
    ctx.fillStyle = COLORS.pen;
  }, [char, size, resetKey]);

  const ctxOf = () => canvasRef.current?.getContext('2d') ?? null;

  const pointOf = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const handleDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const ctx = ctxOf();
    if (!ctx) return;
    drawingRef.current = true;
    const point = pointOf(event);
    lastPointRef.current = point;
    ctx.beginPath();
    ctx.arc(point.x, point.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = ctxOf();
    const last = lastPointRef.current;
    if (!ctx || !last) return;
    const point = pointOf(event);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPointRef.current = point;
  };

  const handleUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const clear = () => ctxOf()?.clearRect(0, 0, size, size);

  return (
    <div>
      <PracticeGrid size={size}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: showAnswer ? 0.35 : 0,
            transition: 'opacity 200ms',
            pointerEvents: 'none',
          }}
        >
          <div ref={containerRef} style={{ width: size, height: size }} />
        </div>
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: size,
            height: size,
            touchAction: 'none',
            cursor: 'crosshair',
          }}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
        />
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
          <ActionButton onClick={clear}>{t('hanziwriting.clear')}</ActionButton>
          <ActionButton primary onClick={() => setShowAnswer((v) => !v)}>
            {showAnswer ? t('hanziwriting.hideAnswer') : t('hanziwriting.showAnswer')}
          </ActionButton>
          <ActionButton onClick={onReset}>{t('hanziwriting.reset')}</ActionButton>
        </div>
        <span style={{ color: '#888', fontSize: 13 }}>{t('hanziwriting.writeHint')}</span>
      </div>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  primary = false,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
}) {
  const style: CSSProperties = {
    padding: '6px 14px',
    borderRadius: 6,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : '#333',
    fontSize: 13,
    cursor: 'pointer',
  };
  return (
    <button type="button" onClick={onClick} style={style}>
      {children}
    </button>
  );
}
