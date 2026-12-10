import type { ContentApi } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import type { WordStatus } from '../progress';
import type { SpeechLang } from '../speech';
import type { WordItem } from '../types';
import { wordAudioUrl } from './audio';
import { getWordImageSources, handleWordImageError } from './image';

const STATUS_STYLE: Record<WordStatus, { key: string; bg: string; border: string; color: string }> = {
  pending: {
    key: 'englishword.statusPending',
    bg: '#fff',
    border: '#d0d0d0',
    color: '#333',
  },
  learning: {
    key: 'englishword.statusLearning',
    bg: '#e6f4ff',
    border: '#91caff',
    color: '#0958d9',
  },
  mastered: {
    key: 'englishword.statusMastered',
    bg: '#f6ffed',
    border: '#b7eb8f',
    color: '#389e0d',
  },
};

export interface WordCardProps {
  item: WordItem;
  cardId: string;
  stem: string;
  contentApi: ContentApi;
  t: Translate;
  speakingId: string | null;
  onSpeak: (text: string, lang: SpeechLang, id: string, audioUrl?: string) => void;
  status: WordStatus;
  onToggleStatus: () => void;
  zhReadMode: 'zh' | 'yue';
}

export function WordCard({
  item,
  cardId,
  stem,
  contentApi,
  t,
  speakingId,
  onSpeak,
  status,
  onToggleStatus,
  zhReadMode,
}: WordCardProps) {
  const { thumb, full } = getWordImageSources(contentApi, item);
  const zhId = `${cardId}-zh`;
  const enId = `${cardId}-en`;
  const sentenceEnId = `${cardId}-sen-en`;
  const sentenceZhId = `${cardId}-sen-zh`;

  const audioUrl = (part: 'title' | 'content', lang: 'zh' | 'en' | 'yue') =>
    wordAudioUrl(contentApi, stem, item.audioSlug, part, lang);

  const searchQuery = (item.name || item.en || '').trim();
  const openImageSearch = () => {
    if (!searchQuery) return;
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(searchQuery)}&form=HDRSC2&first=1`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const speakZh = (text: string, id: string, part: 'title' | 'content') => {
    if (zhReadMode === 'yue') {
      onSpeak(text, 'zh-HK', id, audioUrl(part, 'yue'));
    } else {
      onSpeak(text, 'zh-CN', id, audioUrl(part, 'zh'));
    }
  };

  const statusStyle = STATUS_STYLE[status];

  return (
    <li
      style={{
        border: '1px solid #e0e0e0',
        borderRadius: 10,
        padding: 14,
        backgroundColor: '#fafafa',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {thumb && (
        <img
          src={thumb}
          alt={item.name || item.en || ''}
          onClick={openImageSearch}
          loading="lazy"
          decoding="async"
          style={{
            width: '100%',
            height: 148,
            objectFit: 'cover',
            borderRadius: 8,
            marginBottom: 11,
            cursor: searchQuery ? 'pointer' : 'default',
          }}
          title={t('englishword.searchImage')}
          onError={(event) => handleWordImageError(event, full)}
        />
      )}

      {(item.en || item.name) && (
        <div style={{ fontSize: 18, fontWeight: 660, marginBottom: 6 }}>
          {item.name && (
            <span
              onClick={() => speakZh(item.name || '', zhId, 'title')}
              style={{
                cursor: 'pointer',
                color: speakingId === zhId ? '#d46b08' : '#333',
              }}
              title={t('englishword.clickToReadZh')}
            >
              {item.name}
              {speakingId === zhId && (
                <span style={{ fontSize: 13, marginLeft: 6 }}>🔊</span>
              )}
            </span>
          )}
          {item.name && item.en && <span style={{ color: '#999' }}> / </span>}
          {item.en && (
            <span
              onClick={() => onSpeak(item.en || '', 'en-US', enId, audioUrl('title', 'en'))}
              style={{
                cursor: 'pointer',
                color: speakingId === enId ? '#1976d2' : '#333',
              }}
              title={t('englishword.clickToReadEn')}
            >
              {item.en}
              {speakingId === enId && (
                <span style={{ fontSize: 13, marginLeft: 6 }}>🔊</span>
              )}
            </span>
          )}
        </div>
      )}

      {item.en_sentense && (
        <div
          onClick={() =>
            onSpeak(
              item.en_sentense || '',
              'en-US',
              sentenceEnId,
              audioUrl('content', 'en'),
            )
          }
          style={{
            fontSize: 14,
            color: speakingId === sentenceEnId ? '#1976d2' : '#444',
            marginTop: 8,
            lineHeight: 1.55,
            cursor: 'pointer',
          }}
          title={t('englishword.clickToReadEn')}
        >
          {item.en_sentense}
          {speakingId === sentenceEnId && (
            <span style={{ fontSize: 13, marginLeft: 8 }}>🔊</span>
          )}
        </div>
      )}

      {item.zh_sentense && (
        <div
          onClick={() => speakZh(item.zh_sentense || '', sentenceZhId, 'content')}
          style={{
            fontSize: 14,
            color: speakingId === sentenceZhId ? '#d46b08' : '#666',
            marginTop: 6,
            lineHeight: 1.5,
            cursor: 'pointer',
          }}
          title={t('englishword.clickToReadZh')}
        >
          {item.zh_sentense}
          {speakingId === sentenceZhId && (
            <span style={{ fontSize: 13, marginLeft: 8 }}>🔊</span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onToggleStatus}
        disabled={status === 'mastered'}
        style={{
          padding: '4px 14px',
          fontSize: 13,
          borderRadius: 99,
          border: `1px solid ${statusStyle.border}`,
          background: statusStyle.bg,
          color: statusStyle.color,
          cursor: status === 'mastered' ? 'not-allowed' : 'pointer',
          fontWeight: 500,
          marginTop: 10,
          width: '100%',
        }}
      >
        {t(statusStyle.key)}
      </button>
    </li>
  );
}
