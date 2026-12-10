import { useEffect, useState } from 'react';
import type { ContentApi } from '../../../shared/pluginTypes';
import { KNOWLEDGE_COURSE_ID } from './constants';
import { safeJsonFetch } from './fetchJson';
import type { KnowledgeChapter, KnowledgeIndex, KnowledgeItem } from './types';

export function useKnowledgeIndex(contentApi: ContentApi) {
  const [data, setData] = useState<KnowledgeIndex | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    safeJsonFetch<KnowledgeIndex>(contentApi.assetUrl(KNOWLEDGE_COURSE_ID, 'data.json'))
      .then((json) => {
        if (cancelled) return;
        if (!json?.chapters?.length) {
          setError('知识库索引为空或格式不匹配');
          return;
        }
        setData(json);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi]);

  return { data, loading, error };
}

const cache = new Map<string, KnowledgeItem[]>();

export function getCachedCount(contentLink: string): number | null {
  return cache.get(contentLink)?.length ?? null;
}

export function useChapterItems(contentApi: ContentApi, chapter: KnowledgeChapter | null) {
  const [items, setItems] = useState<KnowledgeItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapter) {
      setItems(null);
      return;
    }

    const cached = cache.get(chapter.contentLink);
    if (cached) {
      setItems(cached);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setItems(null);

    safeJsonFetch<KnowledgeItem[]>(
      contentApi.assetUrl(KNOWLEDGE_COURSE_ID, `content/${chapter.contentLink}`),
    )
      .then((json) => {
        if (cancelled) return;
        const list = Array.isArray(json) ? json : [];
        cache.set(chapter.contentLink, list);
        setItems(list);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi, chapter]);

  return { items, loading, error };
}
