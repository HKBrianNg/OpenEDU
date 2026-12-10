import type { Translate } from '../i18n';
import type { WordStatus } from '../progress';

export type StatusFilterValue = 'all' | WordStatus;

interface FilterOption {
  key: StatusFilterValue;
  labelKey: string;
  bg: string;
  border: string;
  color: string;
}

const OPTIONS: FilterOption[] = [
  { key: 'all', labelKey: 'englishword.filterAll', bg: '#f0f0f0', border: '#bfbfbf', color: '#333' },
  {
    key: 'pending',
    labelKey: 'englishword.statusPending',
    bg: '#fff',
    border: '#d0d0d0',
    color: '#333',
  },
  {
    key: 'learning',
    labelKey: 'englishword.statusLearning',
    bg: '#e6f4ff',
    border: '#91caff',
    color: '#0958d9',
  },
  {
    key: 'mastered',
    labelKey: 'englishword.statusMastered',
    bg: '#f6ffed',
    border: '#b7eb8f',
    color: '#389e0d',
  },
];

export interface StatusFilterProps {
  value: StatusFilterValue;
  counts: Record<StatusFilterValue, number>;
  t: Translate;
  onChange: (value: StatusFilterValue) => void;
}

export function StatusFilter({ value, counts, t, onChange }: StatusFilterProps) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {OPTIONS.map((option) => {
        const active = value === option.key;
        return (
          <button
            type="button"
            key={option.key}
            onClick={() => onChange(option.key)}
            style={{
              padding: '6px 14px',
              fontSize: 13,
              borderRadius: 99,
              border: `1px solid ${active ? option.border : '#e0e0e0'}`,
              background: active ? option.bg : '#fff',
              color: active ? option.color : '#888',
              cursor: 'pointer',
              fontWeight: active ? 600 : 400,
            }}
          >
            {t(option.labelKey)} ({counts[option.key] ?? 0})
          </button>
        );
      })}
    </div>
  );
}
