import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import type { Translate } from './i18n';
import { Modal } from './Modal';
import type { SongItem } from './types';
import { useAudioPlayer } from './useAudioPlayer';
import { useLyrics } from './useLyrics';

interface Props {
  open: boolean;
  song: SongItem | null;
  audioUrl: string;
  lyricUrl: string;
  onClose: () => void;
  t: Translate;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const min = Math.floor(seconds / 60);
  const sec = Math.floor(seconds % 60);
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function SongPlayerModal({ open, song, audioUrl, lyricUrl, onClose, t }: Props) {
  const player = useAudioPlayer();
  const { lines: lyrics, loading: lyricsLoading } = useLyrics(
    open && song ? lyricUrl || undefined : undefined,
  );

  const songKey = song?.name ?? '';
  useEffect(() => {
    player.stop();
  }, [songKey, open, player.stop]);

  const activeIndex = useMemo(() => {
    if (!player.isPlaying && player.currentTime === 0) return -1;
    for (let i = lyrics.length - 1; i >= 0; i -= 1) {
      if (player.currentTime >= lyrics[i].time) return i;
    }
    return -1;
  }, [player.currentTime, player.isPlaying, lyrics]);

  const lyricContainerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeIndex < 0) return;
    lyricContainerRef.current
      ?.querySelector('.lyric-active')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIndex]);

  const togglePlay = () => {
    if (player.isPlaying) player.pause();
    else if (player.hasAudio && player.currentTime > 0) player.resume();
    else player.play(audioUrl);
  };

  const toggleLabel = player.isPlaying
    ? t('music.pauseBtn')
    : player.hasAudio && player.currentTime > 0
      ? t('music.resumeBtn')
      : t('music.playBtn');

  const handleProgressClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!player.duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min((event.clientX - rect.left) / rect.width, 1));
    player.seek(ratio * player.duration);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={700}
      title={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>{song?.name || t('music.player')}</span>
          {song && audioUrl && (
            <span style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={togglePlay}
                style={{
                  padding: '4px 14px',
                  borderRadius: 8,
                  border: '1px solid #1677ff',
                  background: player.isPlaying ? '#fff' : '#1677ff',
                  color: player.isPlaying ? '#1677ff' : '#fff',
                  cursor: 'pointer',
                }}
              >
                {toggleLabel}
              </button>
              {player.hasAudio && (
                <button
                  type="button"
                  onClick={player.stop}
                  style={{ padding: '4px 14px', borderRadius: 8, border: '1px solid #d9d9d9', background: '#fff', cursor: 'pointer' }}
                >
                  {t('music.stopBtn')}
                </button>
              )}
            </span>
          )}
        </div>
      }
    >
      {song ? (
        <div style={{ padding: '0 20px 20px' }}>
          {audioUrl && (
            <div style={{ marginBottom: 12, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 12, color: '#888', minWidth: 35 }}>{formatTime(player.currentTime)}</span>
                <div
                  onClick={handleProgressClick}
                  style={{
                    flex: 1,
                    height: 6,
                    background: '#e8e8e8',
                    borderRadius: 3,
                    position: 'relative',
                    cursor: player.duration > 0 ? 'pointer' : 'default',
                  }}
                >
                  <div
                    style={{
                      width: `${player.duration > 0 ? (player.currentTime / player.duration) * 100 : 0}%`,
                      height: '100%',
                      background: '#1677ff',
                      borderRadius: 3,
                    }}
                  />
                </div>
                <span style={{ fontSize: 12, color: '#888', minWidth: 35 }}>{formatTime(player.duration)}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <span style={{ fontSize: 12, color: '#888' }}>🔊</span>
                <input
                  type="range"
                  aria-label="volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={player.volume}
                  onChange={(event) => player.setVolume(Number(event.target.value))}
                  style={{ width: 90 }}
                />
              </div>
            </div>
          )}

          {lyrics.length > 0 ? (
            <div
              ref={lyricContainerRef}
              style={{ padding: '8px 0', maxHeight: '55vh', overflowY: 'auto' }}
            >
              {lyrics.map((line, index) => {
                const active = index === activeIndex;
                return (
                  <div
                    key={index}
                    className={active ? 'lyric-active' : ''}
                    onClick={() => player.seek(line.time)}
                    style={{
                      padding: '8px 12px',
                      background: active ? '#e6f4ff' : 'transparent',
                      borderRadius: 4,
                      textAlign: 'center',
                      cursor: player.hasAudio ? 'pointer' : 'default',
                    }}
                  >
                    <div
                      style={{
                        fontSize: active ? 22 : 14,
                        fontWeight: active ? 700 : 400,
                        color: active ? '#1677ff' : '#333',
                        lineHeight: 1.8,
                      }}
                    >
                      {line.text || line.textZh}
                      {line.text && line.textZh && (
                        <span style={{ color: active ? '#4096ff' : '#999', marginLeft: 8 }}>/ {line.textZh}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: 40, color: '#999' }}>
              {lyricsLoading ? t('music.lyricLoading') : t('music.noLyric')}
            </div>
          )}

          <div style={{ marginTop: 12, padding: '12px 0', borderTop: '1px solid #f0f0f0' }}>
            <div style={{ fontSize: 16, fontWeight: 500 }}>{song.name}</div>
            {song.en && <div style={{ fontSize: 14, color: '#555', marginTop: 2 }}>{song.en}</div>}
          </div>
        </div>
      ) : (
        <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>{t('music.noContent')}</div>
      )}
    </Modal>
  );
}
