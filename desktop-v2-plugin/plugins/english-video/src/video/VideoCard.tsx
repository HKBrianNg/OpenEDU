import type { CSSProperties } from 'react';
import type { PluginLocale } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import type { VideoItem } from '../types';

interface VideoCardProps {
  item: VideoItem;
  hasTranscript: boolean;
  t: Translate;
  locale: PluginLocale;
  onWatch: (item: VideoItem) => void;
  onLearn: (item: VideoItem) => void;
  onQuiz: (item: VideoItem) => void;
  onVocab: (item: VideoItem) => void;
}

function actionButton(primary = false): CSSProperties {
  return {
    padding: '7px 14px',
    borderRadius: 99,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : '#333',
    fontSize: 13,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
}

function MetaChip({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '2px 9px',
        borderRadius: 99,
        background: '#f4f6f8',
        color: '#666',
        fontSize: 12,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ opacity: 0.65 }}>{label}</span>
      {value}
    </span>
  );
}

export function VideoCard({
  item,
  hasTranscript,
  t,
  locale,
  onWatch,
  onLearn,
  onQuiz,
  onVocab,
}: VideoCardProps) {
  const isZh = locale === 'zh-CN';
  const name = isZh && item.chineseName ? item.chineseName : item.englishName || '';
  const sub = isZh ? item.englishName : item.chineseName;
  const description = isZh ? item.description : item.descriptionEn || item.description;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        boxSizing: 'border-box',
        border: '1px solid #eee',
        borderRadius: 12,
        background: '#fff',
        padding: 16,
        transition: 'box-shadow 0.2s',
      }}
    >
      <div style={{ fontSize: 16, fontWeight: 600, color: '#222', marginBottom: 2 }}>{name}</div>
      {sub && <div style={{ fontSize: 12, color: '#999' }}>{sub}</div>}
      {item.episode && <div style={{ fontSize: 12, color: '#999', marginTop: 2 }}>{item.episode}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
        <MetaChip label={t('englishVideo.episodeDuration')} value={item.durationPerEpisode} />
        <MetaChip label={t('englishVideo.ageRange')} value={item.ageRange} />
        <MetaChip label={t('englishVideo.producer')} value={item.producer} />
        <MetaChip label={t('englishVideo.platform')} value={item.platform} />
      </div>

      <p
        style={{
          flex: 1,
          margin: '0 0 14px',
          color: '#555',
          fontSize: 13,
          lineHeight: 1.6,
          display: '-webkit-box',
          WebkitLineClamp: 4,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
        title={description}
      >
        {description}
      </p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => onWatch(item)}
          style={actionButton(true)}
        >
          {t('englishVideo.watch')}
        </button>
        {hasTranscript ? (
          <>
            <button type="button" onClick={() => onLearn(item)} style={actionButton()}>
              {t('englishVideo.learn')}
            </button>
            <button type="button" onClick={() => onQuiz(item)} style={actionButton()}>
              {t('englishVideo.quiz')}
            </button>
            <button type="button" onClick={() => onVocab(item)} style={actionButton()}>
              {t('englishVideo.vocab')}
            </button>
          </>
        ) : (
          <span style={{ fontSize: 12, color: '#999' }}>{t('englishVideo.noLines')}</span>
        )}
      </div>
    </div>
  );
}
