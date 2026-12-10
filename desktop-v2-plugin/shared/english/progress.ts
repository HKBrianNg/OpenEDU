import { useCallback, useState } from 'react';

export type WordStatus = 'pending' | 'learning' | 'mastered';

export interface ProgressEntry {
  status: WordStatus;
  course: string;
  chapter?: string;
  zh?: string;
  en?: string;
}

export type ProgressMap = Record<string, ProgressEntry>;

const STORAGE_KEY = 'openedu-v2-english-progress.v1';

function isStatus(value: unknown): value is WordStatus {
  return value === 'pending' || value === 'learning' || value === 'mastered';
}

export function readProgress(): ProgressMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<ProgressEntry>>;
    const result: ProgressMap = {};
    Object.entries(parsed).forEach(([key, value]) => {
      if (!value || !isStatus(value.status) || typeof value.course !== 'string') return;
      result[key] = {
        status: value.status,
        course: value.course,
        ...(typeof value.chapter === 'string' ? { chapter: value.chapter } : {}),
        ...(typeof value.zh === 'string' ? { zh: value.zh } : {}),
        ...(typeof value.en === 'string' ? { en: value.en } : {}),
      };
    });
    return result;
  } catch {
    return {};
  }
}

export function writeProgress(map: ProgressMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable: progress remains in memory for this session */
  }
}

export function useCourseProgress(course: string) {
  const [map, setMap] = useState<ProgressMap>(() => readProgress());

  const setStatus = useCallback(
    (key: string, status: WordStatus, meta: Omit<ProgressEntry, 'status' | 'course'> = {}) => {
      setMap((previous) => {
        const next: ProgressMap = {
          ...previous,
          [key]: { ...meta, status, course },
        };
        writeProgress(next);
        return next;
      });
    },
    [course],
  );

  const toggleStatus = useCallback(
    (
      key: string,
      meta: Omit<ProgressEntry, 'status' | 'course'> = {},
      current?: WordStatus,
    ) => {
      const from = current ?? map[key]?.status ?? 'pending';
      if (from === 'mastered') return;
      setStatus(key, from === 'pending' ? 'learning' : 'pending', meta);
    },
    [map, setStatus],
  );

  const getEntry = useCallback(
    (key: string): ProgressEntry | undefined => {
      const entry = map[key];
      return entry && entry.course === course ? entry : undefined;
    },
    [map, course],
  );

  const getStatus = useCallback(
    (key: string): WordStatus => getEntry(key)?.status ?? 'pending',
    [getEntry],
  );

  return { map, getEntry, getStatus, setStatus, toggleStatus };
}
