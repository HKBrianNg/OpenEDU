import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProgressApi, ProgressEntry, ProgressMap, WordStatus } from '../pluginTypes';

export type { ProgressEntry, ProgressMap, WordStatus } from '../pluginTypes';

const STORAGE_KEY = 'openedu-v2-english-progress.v1';

/** 平台在 main.tsx 挂上的进度 API；纯浏览器 dev 没有它，只走 localStorage。 */
function platformProgressApi(): ProgressApi | undefined {
  return (globalThis as typeof globalThis & { __OPENEDU_PROGRESS_API__?: ProgressApi })
    .__OPENEDU_PROGRESS_API__;
}

function isStatus(value: unknown): value is WordStatus {
  return value === 'pending' || value === 'learning' || value === 'mastered';
}

function normalize(value: unknown): ProgressMap {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const result: ProgressMap = {};
  Object.entries(raw).forEach(([key, item]) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const entry = item as Record<string, unknown>;
    if (!isStatus(entry.status) || typeof entry.course !== 'string') return;
    const normalized: ProgressEntry = { status: entry.status, course: entry.course };
    if (typeof entry.chapter === 'string') normalized.chapter = entry.chapter;
    if (typeof entry.zh === 'string') normalized.zh = entry.zh;
    if (typeof entry.en === 'string') normalized.en = entry.en;
    result[key] = normalized;
  });
  return result;
}

export function readProgress(): ProgressMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

/** 串行写入本机档案，避免连续点击时 IPC 到达顺序颠倒覆盖较新的进度。 */
let writeQueue: Promise<void> = Promise.resolve();

export function writeProgress(map: ProgressMap): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      /* storage unavailable: progress remains in memory for this session */
    }
  }
  const api = platformProgressApi();
  if (!api) return;
  writeQueue = writeQueue.then(() => api.writeProgress(map)).catch(() => {});
}

export function useCourseProgress(course: string) {
  const api = useMemo(() => platformProgressApi(), []);
  const [map, setMap] = useState<ProgressMap>(() => readProgress());
  const revision = useRef(0);

  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    const startedAt = revision.current;
    void api
      .readProgress()
      .then((stored) => {
        if (!cancelled && revision.current === startedAt) setMap(normalize(stored));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api]);

  const setStatus = useCallback(
    (key: string, status: WordStatus, meta: Omit<ProgressEntry, 'status' | 'course'> = {}) => {
      revision.current += 1;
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

  /** 一次写入多笔进度，避免逐笔 setStatus 产生连串 IPC 写档。 */
  const setStatuses = useCallback(
    (
      updates: Array<{
        key: string;
        status: WordStatus;
        meta?: Omit<ProgressEntry, 'status' | 'course'>;
      }>,
    ) => {
      if (!updates.length) return;
      revision.current += 1;
      setMap((previous) => {
        const next: ProgressMap = { ...previous };
        updates.forEach(({ key, status, meta }) => {
          next[key] = { ...(meta ?? {}), status, course };
        });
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

  return { map, getEntry, getStatus, setStatus, setStatuses, toggleStatus };
}
