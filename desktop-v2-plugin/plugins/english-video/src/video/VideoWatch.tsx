import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PluginLocale } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import { speak, speakOnce, type SpeakHandle } from '../speech';
import type { TranscriptLine, VideoItem } from '../types';
import { formatTime, parseStart, toEmbedUrl, usableLines, withStart } from './utils';
import { useYouTubePlayer } from './useYouTubePlayer';

interface VideoWatchProps {
  item: VideoItem;
  lines: TranscriptLine[];
  t: Translate;
  locale: PluginLocale;
  onBack: () => void;
  onLearn: (item: VideoItem) => void;
  onQuiz: (item: VideoItem) => void;
}

function pillButton(primary = false): CSSProperties {
  return {
    padding: '7px 15px',
    borderRadius: 99,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : '#333',
    fontSize: 13,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
}

function withPlayerParams(embed: string): string {
  try {
    const url = new URL(embed);
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', window.location.origin);
    return url.toString();
  } catch {
    const separator = embed.includes('?') ? '&' : '?';
    return `${embed}${separator}enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
  }
}

export function VideoWatch({ item, lines, t, locale, onBack, onLearn, onQuiz }: VideoWatchProps) {
  const embed = toEmbedUrl(item.url || '');
  const transcript = usableLines(lines);
  const [start, setStart] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [iframeEl, setIframeEl] = useState<HTMLIFrameElement | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);

  const embedSrc = embed ? withPlayerParams(embed) : '';
  const isYouTubeEmbed = Boolean(embedSrc && /youtube(?:-nocookie)?\.com\/embed/.test(embedSrc));
  const iframeSrc = embedSrc ? (start === null ? embedSrc : withStart(embedSrc, start)) : '';
  const { ready, failed, time, seekTo } = useYouTubePlayer(iframeEl, isYouTubeEmbed);

  const hasTranscript = transcript.length > 0;
  const name = locale === 'zh-CN' && item.chineseName ? item.chineseName : item.englishName || '';

  const playbackIndex = useMemo(() => {
    if (!ready) return -1;
    for (let i = transcript.length - 1; i >= 0; i -= 1) {
      if (time >= parseStart(transcript[i].start)) return i;
    }
    return -1;
  }, [ready, time, transcript]);
  const active = playbackIndex >= 0 ? playbackIndex : activeIndex;

  useEffect(() => () => speechRef.current?.cancel(), []);

  const jumpTo = (line: TranscriptLine, index: number) => {
    if (!line.start) return;
    const seconds = parseStart(line.start);
    setActiveIndex(index);
    if (ready) seekTo(seconds);
    else setStart(seconds);
  };

  const readAllTranscript = () => {
    if (!hasTranscript) return;
    speechRef.current?.cancel();
    speechRef.current = speak({
      text: transcript.map((line) => line.en).join(' '),
      lang: 'en-US',
    });
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          marginBottom: 16,
          flexWrap: 'wrap',
        }}
      >
        <button type="button" onClick={onBack} style={pillButton()}>
          ← {t('englishVideo.backToList')}
        </button>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 600, color: '#222' }}>{name}</div>
          {item.episode && <div style={{ fontSize: 12, color: '#999' }}>{item.episode}</div>}
        </div>
        {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ ...pillButton(), textDecoration: 'none', lineHeight: '30px' }}
          >
            {t('englishVideo.openInBrowser')} ↗
          </a>
        )}
        {hasTranscript && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => onLearn(item)} style={pillButton()}>
              {t('englishVideo.learn')}
            </button>
            <button type="button" onClick={() => onQuiz(item)} style={pillButton()}>
              {t('englishVideo.quiz')}
            </button>
          </div>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          gap: 16,
          alignItems: 'stretch',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: '2 1 480px', minWidth: 0 }}>
          {iframeSrc ? (
            <div style={{ position: 'relative', width: '100%' }}>
              <iframe
                key={iframeSrc}
                ref={setIframeEl}
                src={iframeSrc}
                title={item.englishName || name}
                referrerPolicy="strict-origin-when-cross-origin"
                style={{
                  width: '100%',
                  aspectRatio: '16 / 9',
                  border: 0,
                  borderRadius: 12,
                  background: '#000',
                  display: 'block',
                }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
              {failed && item.url && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: 12,
                    background: 'rgba(18, 18, 22, 0.92)',
                    color: '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 12,
                    textAlign: 'center',
                    padding: 20,
                  }}
                >
                  <div style={{ fontSize: 17, fontWeight: 600 }}>
                    {t('englishVideo.embedFailed')}
                  </div>
                  <div style={{ fontSize: 13, color: '#bbb', maxWidth: 420 }}>
                    {t('englishVideo.embedFailedTip')}
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ ...pillButton(true), textDecoration: 'none', lineHeight: '30px' }}
                    >
                      {t('englishVideo.openInBrowser')} ↗
                    </a>
                    {hasTranscript && (
                      <button type="button" onClick={readAllTranscript} style={pillButton()}>
                        {t('englishVideo.readTranscript')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              style={{
                width: '100%',
                aspectRatio: '16 / 9',
                boxSizing: 'border-box',
                borderRadius: 12,
                border: '1px dashed #d0d0d0',
                background: '#fafbfc',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                textAlign: 'center',
                padding: 20,
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 600, color: '#333' }}>
                {t('englishVideo.cannotEmbed')}
              </div>
              <div style={{ fontSize: 13, color: '#999' }}>
                {t('englishVideo.cannotEmbedTip')}
              </div>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    ...pillButton(true),
                    display: 'inline-block',
                    textDecoration: 'none',
                    lineHeight: '30px',
                  }}
                >
                  {t('englishVideo.openOriginal')} ↗
                </a>
              )}
            </div>
          )}
        </div>

        <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              marginBottom: 8,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 600, color: '#222' }}>
              {t('englishVideo.transcript')}
            </span>
            {hasTranscript && <span style={{ fontSize: 12, color: '#999' }}>{transcript.length}</span>}
            {ready && (
              <span style={{ fontSize: 12, color: '#389e0d' }}>
                {t('englishVideo.followPlayback')}
              </span>
            )}
          </div>

          {hasTranscript ? (
            <div
              style={{
                height: 'calc(min(100vw * 0.56, 640px))',
                minHeight: 300,
                maxHeight: 'calc(100vh - 220px)',
                overflowY: 'auto',
                paddingRight: 4,
              }}
            >
              {transcript.map((line, index) => {
                const jumpable = Boolean(line.start) && Boolean(embed);
                const isActive = index === active;
                return (
                  <div
                    key={line.index ?? index}
                    onClick={jumpable ? () => jumpTo(line, index) : undefined}
                    title={jumpable ? t('englishVideo.jumpHere') : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      marginBottom: 8,
                      cursor: jumpable ? 'pointer' : 'default',
                      background: isActive ? '#fffbe6' : '#fafbfc',
                      border: `1px solid ${isActive ? '#ffe58f' : '#f0f0f0'}`,
                      borderLeft: isActive ? '3px solid #faad14' : '3px solid transparent',
                    }}
                  >
                    <span
                      style={{
                        flexShrink: 0,
                        minWidth: 42,
                        padding: '2px 6px',
                        borderRadius: 6,
                        background: '#eef2f7',
                        color: '#667',
                        fontSize: 12,
                        fontVariantNumeric: 'tabular-nums',
                        textAlign: 'center',
                      }}
                    >
                      {formatTime(parseStart(line.start))}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {line.zh && (
                        <div style={{ fontSize: 13, color: '#888', marginBottom: 4 }}>{line.zh}</div>
                      )}
                      <div style={{ fontSize: 15, color: '#222', fontWeight: 500, lineHeight: 1.5 }}>
                        {line.en}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        speakOnce(line.en, 'en-US');
                      }}
                      title={t('englishVideo.speak')}
                      style={{
                        flexShrink: 0,
                        border: '1px solid #d9d9d9',
                        borderRadius: 99,
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: 12,
                        padding: '2px 8px',
                      }}
                    >
                      🔊
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              style={{
                padding: '28px 16px',
                borderRadius: 12,
                border: '1px dashed #d0d0d0',
                background: '#fafbfc',
                textAlign: 'center',
                color: '#999',
                fontSize: 13,
              }}
            >
              {t('englishVideo.noTranscript')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
