import { useEffect, useState } from 'react';
import type { ContentApi } from '../pluginTypes';
import { COURSE_ID, DATA_YOUTUBE } from './constants';
import type { SportCategoryData, SportIndexData } from './types';

export function extractYoutubeId(url: string): string | null {
  const match = url.match(/(?:v=|\/)([0-9A-Za-z_-]{11})/);
  return match ? match[1] : null;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  const text = await response.text();
  if (text.trim().startsWith('<!doctype') || text.trim().startsWith('<html')) {
    throw new Error('Received HTML instead of JSON');
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return JSON.parse(text) as unknown;
}

export function useSportVideo(contentApi: ContentApi, dataFile = DATA_YOUTUBE) {
  const [indexData, setIndexData] = useState<SportIndexData | null>(null);
  const [category, setCategory] = useState<SportCategoryData | null>(null);
  const [currentChapter, setCurrentChapter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setIndexData(null);
    setCurrentChapter(null);

    fetchJson(contentApi.assetUrl(COURSE_ID, dataFile))
      .then((payload) => {
        if (cancelled) return;
        const data = payload as SportIndexData;
        setIndexData(data);
        setCurrentChapter(data.chapters?.[0]?.contentLink ?? null);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi, dataFile]);

  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const url = contentApi.chapterUrl(COURSE_ID, currentChapter);
    fetchJson(url)
      .then((payload) => {
        if (cancelled) return;
        setCategory(payload as SportCategoryData);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(`${url} | ${String(reason)}`);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi, currentChapter]);

  return {
    indexData,
    category,
    currentChapter,
    setCurrentChapter,
    loading,
    error,
  };
}
