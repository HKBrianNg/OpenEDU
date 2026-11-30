// desktop/src/pages/sports/WeChatVideo/index.tsx
//
// 体育 → 体育短片 (WeChat)：
//   数据按运动项目分文件（Golf/GolfWeChat.json 等）。
//   微信视频号不允许站内 iframe 内嵌，卡片点击后调用系统浏览器/微信打开原视频。

import { Alert, Empty, Segmented, Spin, Typography } from 'antd';
import { useLocale } from '../../../store/LocaleContext';
import { useSportVideo } from '../SportVideo/hooks/useSportVideo';
import { SportCard } from '../SportVideo/components/SportCard';

const { Title, Paragraph } = Typography;

async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (window.ipcRenderer) {
    await window.ipcRenderer.invoke('app:open-external', url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function WeChatSportsVideo() {
  const { t, locale } = useLocale();
  const {
    indexData,
    category,
    currentChapter,
    setCurrentChapter,
    loading,
    error,
  } = useSportVideo('dataWeChat.json');

  const title = locale.startsWith('zh')
    ? indexData?.title || t('sports.menu.wechat.title')
    : indexData?.titleEn || t('sports.menu.wechat.title');
  const desc = locale.startsWith('zh') ? indexData?.description : indexData?.descriptionEn;
  const list = category?.items ?? [];

  if (error) {
    return (
      <div style={{ height: '100%', overflowY: 'auto', padding: 24 }}>
        <Alert type="error" title={`${t('sportsVideo.error')}${error}`} />
      </div>
    );
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, maxWidth: 1000, margin: '0 auto' }}>
      <Title level={2} style={{ marginBottom: 4 }}>{title}</Title>
      {desc && <Paragraph style={{ color: '#666' }}>{desc}</Paragraph>}
      <Alert
        type="info"
        showIcon
        message={t('sportsVideo.wechatTip')}
        style={{ marginBottom: 16 }}
      />

      {indexData && (
        <Segmented
          options={indexData.chapters.map((ch) => ({
            label: locale.startsWith('zh') ? ch.name : ch.en,
            value: ch.contentLink,
          }))}
          value={currentChapter ?? undefined}
          onChange={(value) => setCurrentChapter(String(value))}
          style={{ marginBottom: 20, width: '100%' }}
        />
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" />
          <div style={{ marginTop: 12, color: '#999' }}>{t('sportsVideo.loading')}</div>
        </div>
      ) : (
        <>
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
                external
                onClick={() => void openExternalUrl(item.url)}
              />
            ))}
          </div>
          {!list.length && <Empty />}
        </>
      )}
    </div>
  );
}

WeChatSportsVideo.displayName = 'WeChatSportsVideo';
