// 由 desktop/src/pages/HanziWriting/index.tsx 迁移；UI 改为插件内联样式，逻辑保持一致。

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { PluginLocale } from '../../../shared/pluginTypes';
import CopyBookDialog from './components/CopyBookDialog';
import PracticeArea from './components/PracticeArea';
import {
  CATEGORIES,
  charOf,
  GRID_SIZE,
  SPEED_DEFAULT,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  strokesOf,
  wordOf,
} from './constants';
import './copybook.css';
import { AVAILABLE_GRADES, GRADE_CHARS } from './data/characters.generated';
import type { Translate } from './i18n';
import { speakOnce } from './speech';
import type { CharCategory, HanziChar, PracticeMode, ScriptMode } from './types';

type GradeFilter = string;
type CatFilter = CharCategory | 'all';

const ALL_CHARS: HanziChar[] = AVAILABLE_GRADES.flatMap((g) => GRADE_CHARS[g] ?? []);

interface HanziWritingProps {
  t: Translate;
  locale: PluginLocale;
}

export function HanziWriting({ t, locale: _locale }: HanziWritingProps) {
  const [panelOpen, setPanelOpen] = useState(true);

  const [script, setScript] = useState<ScriptMode>('simplified');
  const [grade, setGrade] = useState<string>(String(AVAILABLE_GRADES[0] ?? 1));
  const [cat, setCat] = useState<CatFilter>('all');
  const [mode, setMode] = useState<PracticeMode>('stroke');
  const [index, setIndex] = useState(0);
  const [resetKey, setResetKey] = useState(0);

  const [speed, setSpeed] = useState(SPEED_DEFAULT);
  const [appliedSpeed, setAppliedSpeed] = useState(SPEED_DEFAULT);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copyBookOpen, setCopyBookOpen] = useState(false);

  const list = useMemo(() => {
    const byGrade = grade === 'all' ? ALL_CHARS : (GRADE_CHARS[Number(grade)] ?? []);
    if (cat === 'all') return byGrade;
    return byGrade.filter((item) => item.cats.includes(cat));
  }, [grade, cat]);

  const safeIndex = list.length ? Math.min(index, list.length - 1) : 0;
  const entry = list[safeIndex] ?? null;

  const selectedEntries = useMemo(
    () => ALL_CHARS.filter((e) => selected.has(e.char)),
    [selected],
  );
  const toggleSelect = (char: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(char)) next.delete(char);
      else next.add(char);
      return next;
    });
  const selectAllInList = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of list) next.add(e.char);
      return next;
    });
  const clearSelected = () => setSelected(new Set());

  const bumpReset = () => setResetKey((k) => k + 1);
  const pickChar = (i: number) => setIndex(Math.max(0, Math.min(i, list.length - 1)));

  const changeGrade = (g: GradeFilter) => {
    setGrade(g);
    setIndex(0);
  };
  const changeCat = (c: CatFilter) => {
    setCat(c);
    setIndex(0);
  };
  const applySpeed = () => setAppliedSpeed(speed);

  return (
    <div
      style={{
        padding: 24,
        maxWidth: 1120,
        margin: '0 auto',
        minHeight: '100%',
        background: '#fff',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          marginBottom: 12,
          padding: '8px 12px',
          background: 'rgba(0,0,0,0.03)',
          borderRadius: 8,
        }}
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <span style={{ fontWeight: 600 }}>{t('hanziwriting.filters')}</span>
        <Secondary>
          {panelOpen ? t('hanziwriting.panel.collapse') : t('hanziwriting.panel.expand')}
        </Secondary>
      </div>

      {panelOpen && (
        <>
          <FilterRow label={t('hanziwriting.script')}>
            <ChoiceGroup
              value={script}
              onChange={(v) => setScript(v)}
              options={[
                { label: t('hanziwriting.scriptSimplified'), value: 'simplified' },
                { label: t('hanziwriting.scriptTraditional'), value: 'traditional' },
              ]}
            />
          </FilterRow>

          <FilterRow label={t('hanziwriting.grade')}>
            <ChoiceGroup
              value={grade}
              onChange={changeGrade}
              options={[
                { label: t('hanziwriting.allGrades'), value: 'all' },
                ...AVAILABLE_GRADES.map((g) => ({
                  label: t(`hanziwriting.grade${g}`),
                  value: String(g),
                })),
              ]}
            />
          </FilterRow>

          <FilterRow label={t('hanziwriting.category')}>
            <div style={{ paddingRight: 8, paddingBottom: 4 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <PlainButton small round active={cat === 'all'} onClick={() => changeCat('all')}>
                  {t('hanziwriting.allCategories')}
                </PlainButton>
                {CATEGORIES.map((c) => (
                  <PlainButton
                    key={c.id}
                    small
                    round
                    active={cat === c.id}
                    onClick={() => changeCat(c.id)}
                  >
                    {c.icon} {t(`hanziwriting.cat.${c.id}`)}
                  </PlainButton>
                ))}
              </div>
            </div>
          </FilterRow>

          <div
            style={{
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <Secondary>
              {t('hanziwriting.charCount')} <b>{list.length}</b>
              {cat !== 'all' ? ` · ${t(`hanziwriting.cat.${cat}`)}` : ''}
            </Secondary>
            <div style={{ width: 1, height: 16, background: '#e0e0e0' }} />
            <Secondary>
              📄 {t('hanziwriting.copyBook.selected')} <b>{selected.size}</b>
            </Secondary>
            <PlainButton small onClick={selectAllInList} disabled={list.length === 0}>
              {t('hanziwriting.copyBook.selectAllInView')}
            </PlainButton>
            <PlainButton small onClick={clearSelected} disabled={selected.size === 0}>
              {t('hanziwriting.copyBook.clearAll')}
            </PlainButton>
            <div style={{ flex: 1 }} />
            <PlainButton
              primary
              small
              onClick={() => setCopyBookOpen(true)}
              disabled={selected.size === 0}
            >
              📄 {t('hanziwriting.copyBook.generate')}
            </PlainButton>
          </div>
        </>
      )}

      {!entry ? (
        <div style={{ padding: 60, textAlign: 'center' }}>
          <Secondary>{t('hanziwriting.noChar')}</Secondary>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ width: GRID_SIZE + 8, flex: '0 0 auto' }}>
            <ChoiceGroup
              value={mode}
              onChange={(v) => setMode(v)}
              options={[
                { label: t('hanziwriting.modeStroke'), value: 'stroke' },
                { label: t('hanziwriting.modeTrace'), value: 'trace' },
                { label: t('hanziwriting.modeWrite'), value: 'write' },
              ]}
              style={{ marginBottom: 12 }}
            />

            {mode === 'stroke' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <Secondary>
                  <span style={{ whiteSpace: 'nowrap' }}>{t('hanziwriting.speed')}</span>
                </Secondary>
                <input
                  type="range"
                  min={SPEED_MIN}
                  max={SPEED_MAX}
                  step={SPEED_STEP}
                  value={speed}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                  onPointerUp={applySpeed}
                  onKeyUp={applySpeed}
                  style={{ flex: 1 }}
                />
                <Secondary>{speed.toFixed(1)}x</Secondary>
              </div>
            )}

            <div key={`${script}-${entry.char}-${mode}-${resetKey}`}>
              <PracticeArea
                entry={entry}
                script={script}
                mode={mode}
                speed={appliedSpeed}
                resetKey={resetKey}
                onReset={bumpReset}
                t={t}
              />
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 16,
                gap: 8,
              }}
            >
              <PlainButton onClick={() => pickChar(safeIndex - 1)} disabled={safeIndex === 0}>
                ← {t('hanziwriting.prev')}
              </PlainButton>
              <Secondary>
                {safeIndex + 1} / {list.length}
              </Secondary>
              <PlainButton
                onClick={() => pickChar(safeIndex + 1)}
                disabled={safeIndex >= list.length - 1}
              >
                {t('hanziwriting.next')} →
              </PlainButton>
            </div>
          </div>

          <div style={{ flex: '1 1 380px', minWidth: 300 }}>
            <div
              style={{
                display: 'flex',
                gap: 18,
                flexWrap: 'wrap',
                alignItems: 'flex-end',
                marginBottom: 14,
              }}
            >
              <Info label={t('hanziwriting.pinyin')} value={entry.pinyin} />
              <Info label={t('hanziwriting.exampleWord')} value={wordOf(entry, script)} />
              <Info label={t('hanziwriting.strokeCount')} value={String(strokesOf(entry, script))} />
              <Info label={t('hanziwriting.meaning')} value={entry.en} />
              <PlainButton onClick={() => speakOnce(wordOf(entry, script), 'zh-CN')}>
                🔊 {t('hanziwriting.readAloud')}
              </PlainButton>
            </div>

            <div
              className="custom-scroll"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))',
                gap: 6,
                maxHeight: 420,
                overflowY: 'scroll',
                overflowX: 'hidden',
                padding: 4,
              }}
            >
              {list.map((item, i) => {
                const isSel = selected.has(item.char);
                return (
                  <div key={item.char} style={{ position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => pickChar(i)}
                      style={{
                        width: '100%',
                        border: i === safeIndex ? '2px solid #2f54eb' : '1px solid #e8e8e8',
                        background: i === safeIndex ? '#f0f5ff' : isSel ? '#fff7e6' : '#fff',
                        borderRadius: 8,
                        padding: '6px 0 4px',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 22, lineHeight: 1.2 }}>{charOf(item, script)}</div>
                      <div style={{ fontSize: 10, color: '#999' }}>{item.pinyin}</div>
                    </button>
                    <div
                      role="checkbox"
                      aria-checked={isSel}
                      title={t('hanziwriting.copyBook.selectHint')}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleSelect(item.char);
                      }}
                      style={{
                        position: 'absolute',
                        top: 2,
                        right: 2,
                        width: 14,
                        height: 14,
                        background: isSel ? '#2f54eb' : '#fff',
                        border: '1px solid ' + (isSel ? '#2f54eb' : '#ccc'),
                        borderRadius: 3,
                        color: '#fff',
                        fontSize: 10,
                        lineHeight: '12px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      {isSel ? '✓' : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {copyBookOpen && (
        <CopyBookDialog
          entries={selectedEntries}
          script={script}
          onClose={() => setCopyBookOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}

function Secondary({ children }: { children: ReactNode }) {
  return <span style={{ color: '#888', fontSize: 13 }}>{children}</span>;
}

function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <Secondary>
        <span style={{ marginTop: 4, whiteSpace: 'nowrap', minWidth: 34, display: 'inline-block' }}>
          {label}
        </span>
      </Secondary>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}

function ChoiceGroup<T extends string>({
  value,
  onChange,
  options,
  style,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { label: string; value: T }[];
  style?: CSSProperties;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', ...style }}>
      {options.map((option) => (
        <PlainButton
          key={option.value}
          small
          round
          active={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </PlainButton>
      ))}
    </div>
  );
}

function PlainButton({
  children,
  onClick,
  primary = false,
  small = false,
  round = false,
  active = false,
  disabled = false,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  small?: boolean;
  round?: boolean;
  active?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  const style: CSSProperties = {
    padding: small ? '4px 10px' : '7px 15px',
    borderRadius: round ? 99 : 6,
    border: `1px solid ${primary || active ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : active ? '#e6f4ff' : '#fff',
    color: primary ? '#fff' : active ? '#1677ff' : '#333',
    fontSize: small ? 12 : 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    whiteSpace: 'nowrap',
  };
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick} style={style}>
      {children}
    </button>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: '#999' }}>{label}</div>
      <div style={{ fontSize: 20, lineHeight: 1.2 }}>{value}</div>
    </div>
  );
}
