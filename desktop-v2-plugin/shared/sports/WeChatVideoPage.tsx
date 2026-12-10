import type { ContentApi, PluginLocale } from '../pluginTypes';
import { DATA_WECHAT } from './constants';
import { ChapterTabs, Notice, SportCard, openExternalUrl } from './components';
import { useSportVideo } from './hooks';
import type { Translate } from './i18n';

interface Props {
  contentApi: ContentApi;
  locale: PluginLocale;
  t: Translate;
  dataFile?: string;
}

export function WeChatVideoPage({ contentApi, locale, t, dataFile = DATA_WECHAT }: Props) {
  const {
    indexData,
    category,
    currentChapter,
    setCurrentChapter,
    loading,
    error,
  } = useSportVideo(contentApi, dataFile);
  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <Notice tone="error">{`${t('sportsVideo.error')}${error}`}</Notice>
      </div>
    );
  }

  const list = category?.items ?? [];

  return (
    <div style={{ padding: 20, maxWidth: 1000, margin: '0 auto' }}>
      <Notice tone="info">{t('sportsVideo.wechatTip')}</Notice>

      {indexData && (
        <ChapterTabs
          chapters={indexData.chapters}
          value={currentChapter}
          locale={locale}
          onChange={setCurrentChapter}
        />
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48, color: '#999' }}>
          {t('sportsVideo.loading')}
        </div>
      ) : list.length === 0 ? (
        <Notice tone="info">{t('sportsVideo.empty')}</Notice>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: 16,
          }}
        >
          {list.map((item) => (
            <SportCard
              key={item.id}
              item={item}
              locale={locale}
              t={t}
              external
              onClick={() => openExternalUrl(item.url)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
