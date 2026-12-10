import { useState } from 'react';
import type { ContentApi, PluginLocale } from '../pluginTypes';
import { DATA_YOUTUBE } from './constants';
import { ChapterTabs, Notice, SportCard, openExternalUrl } from './components';
import { extractYoutubeId, useSportVideo } from './hooks';
import type { Translate } from './i18n';
import type { SportItem } from './types';

interface Props {
  contentApi: ContentApi;
  locale: PluginLocale;
  t: Translate;
  dataFile?: string;
}

function actionButton(disabled: boolean, primary = false) {
  return {
    padding: '7px 16px',
    borderRadius: 8,
    border: `1px solid ${primary ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : '#fff',
    color: primary ? '#fff' : disabled ? '#aaa' : '#333',
    cursor: disabled ? ('not-allowed' as const) : ('pointer' as const),
    opacity: disabled ? 0.5 : 1,
  };
}

export function SportVideoPage({ contentApi, locale, t, dataFile = DATA_YOUTUBE }: Props) {
  const {
    indexData,
    category,
    currentChapter,
    setCurrentChapter,
    loading,
    error,
  } = useSportVideo(contentApi, dataFile);
  const [watchItem, setWatchItem] = useState<SportItem | null>(null);
  const isZh = locale.startsWith('zh');

  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <Notice tone="error">{`${t('sportsVideo.error')}${error}`}</Notice>
      </div>
    );
  }

  const list = category?.items ?? [];
  const watchIndex = watchItem ? list.findIndex((item) => item.id === watchItem.id) : -1;

  if (watchItem) {
    const videoId = extractYoutubeId(watchItem.url);
    const title = isZh ? watchItem.chineseName : watchItem.englishName;
    const description = isZh ? watchItem.description : watchItem.descriptionEn;

    return (
      <div style={{ padding: 20, maxWidth: 1000, margin: '0 auto' }}>
        <button
          type="button"
          onClick={() => setWatchItem(null)}
          style={actionButton(false)}
        >
          ← {t('sportsVideo.back')}
        </button>
        {videoId ? (
          <div style={{ position: 'relative', aspectRatio: '16 / 9', marginBottom: 8 }}>
            <iframe
              title={title}
              width="100%"
              height="100%"
              style={{ border: 0 }}
              src={`https://www.youtube.com/embed/${videoId}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        ) : (
          <Notice tone="warning">{t('sportsVideo.cannotEmbed')}</Notice>
        )}
        <h2 style={{ margin: '8px 0' }}>{title}</h2>
        {description && <p style={{ color: '#444', lineHeight: 1.7 }}>{description}</p>}
        {watchIndex >= 0 && (
          <div style={{ marginBottom: 12, color: '#888', fontSize: 13 }}>
            {watchIndex + 1} / {list.length}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={watchIndex <= 0}
            onClick={() => setWatchItem(list[watchIndex - 1])}
            style={actionButton(watchIndex <= 0)}
          >
            ← {t('sportsVideo.prev')}
          </button>
          <button
            type="button"
            disabled={watchIndex < 0 || watchIndex >= list.length - 1}
            onClick={() => setWatchItem(list[watchIndex + 1])}
            style={actionButton(watchIndex < 0 || watchIndex >= list.length - 1)}
          >
            {t('sportsVideo.next')} →
          </button>
          <button
            type="button"
            onClick={() => openExternalUrl(watchItem.url)}
            style={actionButton(false, true)}
          >
            {t('sportsVideo.openOriginal')} ↗
          </button>
        </div>
      </div>
    );
  }

  const categoryTitle = isZh ? category?.title : category?.titleEn;
  const categoryDescription = isZh ? category?.description : category?.descriptionEn;

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1000, margin: '0 auto' }}>
      {indexData && (
        <ChapterTabs
          chapters={indexData.chapters}
          value={currentChapter}
          locale={locale}
          onChange={(link) => {
            setWatchItem(null);
            setCurrentChapter(link);
          }}
        />
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 32, color: '#999' }}>
          {t('sportsVideo.loading')}
        </div>
      ) : (
        <>
          {categoryTitle && (
            <div style={{ marginBottom: 18 }}>
              <h2 style={{ marginBottom: 4 }}>{categoryTitle}</h2>
              {categoryDescription && (
                <p style={{ color: '#666', margin: 0, fontSize: 14 }}>{categoryDescription}</p>
              )}
            </div>
          )}
          {list.length === 0 ? (
            <Notice tone="info">{t('sportsVideo.empty')}</Notice>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: 16,
                paddingBottom: 40,
              }}
            >
              {list.map((item) => (
                <SportCard
                  key={item.id}
                  item={item}
                  locale={locale}
                  t={t}
                  onClick={() => setWatchItem(item)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
