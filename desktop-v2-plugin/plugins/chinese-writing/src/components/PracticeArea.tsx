// 由 desktop/src/pages/HanziWriting/components/PracticeArea.tsx 迁移；antd 占位改为内联样式。

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { GRID_SIZE } from '../constants';
import { loadGrade } from '../hooks/useStrokeData';
import type { Translate } from '../i18n';
import type { HanziChar, PracticeMode, ScriptMode } from '../types';
import StrokeStage from './StrokeStage';
import TraceStage from './TraceStage';
import WriteStage from './WriteStage';

interface PracticeAreaProps {
  entry: HanziChar;
  script: ScriptMode;
  mode: PracticeMode;
  speed: number;
  resetKey: number;
  onReset: () => void;
  t: Translate;
}

export default function PracticeArea({
  entry,
  script,
  mode,
  speed,
  resetKey,
  onReset,
  t,
}: PracticeAreaProps) {
  const [status, setStatus] = useState<Record<string, 'ok' | 'fail'>>({});

  useEffect(() => {
    let alive = true;
    const key = `${script}-${entry.grade}`;
    loadGrade(entry.grade, script).then(
      () => {
        if (alive) setStatus((s) => ({ ...s, [key]: 'ok' }));
      },
      () => {
        if (alive) setStatus((s) => ({ ...s, [key]: 'fail' }));
      },
    );
    return () => {
      alive = false;
    };
  }, [entry.grade, script]);

  const state = status[`${script}-${entry.grade}`];

  if (state !== 'ok') {
    return (
      <PracticeGridStub size={GRID_SIZE}>
        {state === 'fail' ? (
          <div style={{ margin: 12, fontSize: 13, color: '#c00', textAlign: 'center' }}>
            ⚠️ {t('hanziwriting.loadFailed')}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: '#888', textAlign: 'center' }}>
            {t('hanziwriting.loadingStrokes')}
          </div>
        )}
      </PracticeGridStub>
    );
  }

  if (mode === 'stroke') {
    return (
      <StrokeStage
        entry={entry}
        script={script}
        size={GRID_SIZE}
        speed={speed}
        resetKey={resetKey}
        onReset={onReset}
        t={t}
      />
    );
  }
  if (mode === 'trace') {
    return <TraceStage entry={entry} script={script} size={GRID_SIZE} t={t} />;
  }
  return (
    <WriteStage
      entry={entry}
      script={script}
      size={GRID_SIZE}
      resetKey={resetKey}
      onReset={onReset}
      t={t}
    />
  );
}

function PracticeGridStub({
  size,
  children,
}: {
  size: number;
  children: ReactNode;
}) {
  const style: CSSProperties = {
    position: 'relative',
    width: size,
    height: size,
    background: '#fff',
    borderRadius: 8,
    border: '1px solid #f0f0f0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  };
  return <div style={style}>{children}</div>;
}
