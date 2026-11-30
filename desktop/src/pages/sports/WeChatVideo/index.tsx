// desktop/src/pages/sports/WeChatVideo/index.tsx
//
// 体育 → 体育短片 (WeChat)：
//   微信视频号不允许站内 iframe 内嵌，卡片点击后调用系统浏览器/微信打开原视频。

import { useEffect, useState } from 'react';
import { Alert, Empty, Spin, Typography } from 'antd';
import { useLocale } from '../../../store/LocaleContext';
import { getCourseBaseUrl } from '../../../utils/coursePath';
import { safeJsonFetch } from '../../../utils/safeFetch';
import { SportCard } from '../SportVideo/components/SportCard';
import type { SportCategoryData } from '../SportVideo/types';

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
  const [data, setData] = useState<SportCategoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const url = `${getCourseBaseUrl('SportsVideo')}/WeChat/WeChat.json`;
    safeJsonFetch<SportCategoryData>(url)
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const title = locale.startsWith('zh')
    ? data?.title || t('sports.menu.wechat.title')
    : data?.titleEn || t('sports.menu.wechat.title');
  const desc = locale.startsWith('zh') ? data?.description : data?.descriptionEn;

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 12, color: '#999' }}>{t('sportsVideo.loading')}</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        <Alert type="error" title={`${t('sportsVideo.error')}${error}`} />
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: '20px 24px' }}>
      <Title level={2} style={{ marginBottom: 4 }}>{title}</Title>
      {desc && <Paragraph style={{ color: '#666' }}>{desc}</Paragraph>}
      <Alert
        type="info"
        showIcon
        message={t('sportsVideo.wechatTip')}
        style={{ marginBottom: 16 }}
      />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: 16,
        }}
      >
        {(data?.items || []).map((item) => (
          <SportCard
            key={item.id}
            item={item}
            external
            onClick={() => void openExternalUrl(item.url)}
          />
        ))}
      </div>
      {!data?.items?.length && <Empty description={t('sportsVideo.cannotEmbed')} />}
    </div>
  );
}

WeChatSportsVideo.displayName = 'WeChatSportsVideo';
