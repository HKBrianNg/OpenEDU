import { useEffect, useMemo, useState } from 'react';
import type { ContentApi, PluginLocale } from '../pluginTypes';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { SongPlayerModal } from './SongPlayerModal';
import type { SongCategory, SongItem, SongsData } from './types';

interface Props {
  contentApi: ContentApi;
  courseId: string;
  category?: string;
  titleKey?: string;
  subtitleKey?: string;
  t: Translate;
  locale: PluginLocale;
}

interface LoadError {
  kind: 'http' | 'empty';
  detail?: string;
}

function toggleKey(source: Set<number>, key: number): Set<number> {
  const next = new Set(source);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function SongsPage({ contentApi, courseId, category, t, locale }: Props) {
  const [data, setData] = useState<SongsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<number>>(new Set());
  const [modalOpen, setModalOpen] = useState(false);
  const [currentSong, setCurrentSong] = useState<SongItem | null>(null);

  const resolveUrl = (relativePath: string): string => {
    if (!relativePath) return '';
    if (/^https?:\/\//i.test(relativePath)) return relativePath;
    return contentApi.assetUrl(courseId, relativePath);
  };

  const hasAudio = (item: SongItem): boolean => !!item.audio && item.audio !== '/audio/';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOpenGroups(new Set());

    safeJsonFetch<SongsData>(contentApi.assetUrl(courseId, 'data.json'))
      .then((json) => {
        if (cancelled) return;
        const picked = (json.categories ?? []).filter(
          (entry: SongCategory) => !category || entry.name === category,
        );
        if (picked.flatMap((entry: SongCategory) => entry.items ?? []).length === 0) {
          setError({ kind: 'empty' });
          return;
        }
        setData(json);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError({ kind: 'http', detail: reason instanceof Error ? reason.message : String(reason) });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [contentApi, courseId, category]);

  const groups = useMemo(() => {
    const map = new Map<string, SongItem[]>();
    (data?.categories ?? [])
      .filter((entry: SongCategory) => !category || entry.name === category)
      .forEach((entry: SongCategory) => {
        (entry.items ?? []).forEach((item) => {
          const key = String(item.artist ?? '').trim() || t('music.unknownArtist');
          const list = map.get(key) ?? [];
          list.push(item);
          map.set(key, list);
        });
      });
    return [...map.entries()].map(([artist, list]) => ({ artist, list }));
  }, [data, category, t]);

  if (loading) {
    return <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>{t('music.loading')}</div>;
  }
  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <h3 style={{ color: '#ff7875' }}>{t('music.loadFailed')}</h3>
        <p style={{ color: '#888', fontSize: 13 }}>
          {error.kind === 'empty' ? t('music.dataEmpty') : error.detail}
        </p>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div style={{ height: '100%', padding: 20, maxWidth: 960, margin: '0 auto', overflowY: 'auto', boxSizing: 'border-box' }}>
      {groups.map((group, groupIndex) => {
        const open = openGroups.has(groupIndex);
        return (
          <div
            key={`${group.artist}-${groupIndex}`}
            style={{ marginBottom: 12, border: '1px solid #f0f0f0', borderRadius: 10, overflow: 'hidden' }}
          >
            <button
              type="button"
              onClick={() => setOpenGroups((prev) => toggleKey(prev, groupIndex))}
              style={{
                width: '100%',
                padding: '12px 16px',
                border: 'none',
                background: open ? '#f7f9ff' : '#fff',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <strong style={{ fontSize: 16 }}>{group.artist}</strong>
              <span style={{ marginLeft: 8, color: '#888', fontSize: 13 }}>
                {group.list.length} {t('music.songsUnit')}
              </span>
            </button>

            {open && (
              <div style={{ background: '#fff' }}>
                {group.list.map((item, itemIndex) => {
                  const itemSubText =
                    locale === 'zh-TW'
                      ? item.zhTW ?? item.zh ?? item.en
                      : locale === 'en'
                        ? item.en
                        : item.zh ?? item.en;
                  return (
                    <div
                      key={`${groupIndex}-${itemIndex}-${item.name}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 12px',
                        borderTop: itemIndex > 0 ? '1px solid #f0f0f0' : 'none',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14 }}>{item.name || t('music.emptyName')}</div>
                        {itemSubText && <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{itemSubText}</div>}
                      </div>
                      {hasAudio(item) ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentSong(item);
                            setModalOpen(true);
                          }}
                          style={{
                            flexShrink: 0,
                            marginLeft: 12,
                            border: 'none',
                            background: 'transparent',
                            color: '#4096ff',
                            fontSize: 14,
                            cursor: 'pointer',
                          }}
                        >
                          {t('music.play')}
                        </button>
                      ) : (
                        <span style={{ flexShrink: 0, marginLeft: 12, color: '#ccc', fontSize: 13 }}>
                          {t('music.noAudio')}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <SongPlayerModal
        open={modalOpen}
        song={currentSong}
        audioUrl={currentSong && hasAudio(currentSong) ? resolveUrl(currentSong.audio) : ''}
        lyricUrl={currentSong?.lyric ? resolveUrl(currentSong.lyric) : ''}
        onClose={() => {
          setModalOpen(false);
          setCurrentSong(null);
        }}
        t={t}
      />
    </div>
  );
}
