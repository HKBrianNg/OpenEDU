// desktop-v2/src/pages/HomeInfoPage.tsx
//
// 首页卡：介绍 OpenEDU / 修改历史 / 插件商店 三个 Tab。
// 插件商店直接复用 MarketplacePage，详情页停留在卡片内（不改全局 route）。

import { useEffect, useState } from 'react';
import { Alert, Button, Card, Collapse, Space, Spin, Tabs, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { MarketplacePage } from './MarketplacePage';
import type { Locale } from '../i18n';
import type { LoadedPlugins } from '../pluginLoader';
import { contentApi } from '../platformApis';
import { useLocale } from '../store/appContext';

const { Paragraph, Text } = Typography;
const APP_VERSION = '0.1.0';

export type PluginAction = 'install' | 'uninstall' | 'enable' | 'disable';

type LocalizedText = { zh?: string; zhTW?: string; en?: string };

type ReleaseEntry = {
  version?: string;
  date?: string;
  title?: LocalizedText;
  description?: LocalizedText;
};

type ReleaseFile = {
  version?: string;
  releases?: ReleaseEntry[];
};

interface HomeInfoPageProps {
  plugins: LoadedPlugins | null;
  connecting: boolean;
  onConnect: () => void;
  onPluginAction: (id: string, action: PluginAction) => void;
}

function pickText(value: LocalizedText | undefined, locale: Locale): string {
  if (!value) return '';
  if (locale === 'en') return value.en || value.zh || '';
  if (locale === 'zh-TW') return value.zhTW || value.zh || value.en || '';
  return value.zh || value.zhTW || value.en || '';
}

function IntroTab() {
  const { t } = useLocale();
  return (
    <div style={{ maxWidth: 760 }}>
      <Space style={{ marginBottom: 12 }}>
        <Text strong style={{ fontSize: 15 }}>
          {t('homeCard.introTitle')}
        </Text>
        <Tag color="blue">v{APP_VERSION}</Tag>
      </Space>
      <Paragraph style={{ marginBottom: 0 }}>{t('homeCard.introText')}</Paragraph>
    </div>
  );
}

/** 修改历史：与网页版共用 img-library/openEDU/Release/release.json。 */
function HistoryTab() {
  const { locale, t } = useLocale();
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(contentApi.assetUrl('Release', 'release.json'), {
      headers: { Accept: 'application/json' },
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<ReleaseFile>;
      })
      .then((data) => {
        if (cancelled) return;
        setReleases(Array.isArray(data?.releases) ? data.releases : []);
        setError(false);
      })
      .catch(() => {
        if (!cancelled) {
          setReleases([]);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const items = releases.map((release, index) => ({
    key: `${release.version || 'release'}-${index}`,
    label: (
      <Space wrap>
        {release.version && <Tag color="blue">v{release.version}</Tag>}
        <Text strong>{pickText(release.title, locale) || release.version}</Text>
        {release.date && <Text type="secondary">{release.date}</Text>}
      </Space>
    ),
    children: <Text>{pickText(release.description, locale)}</Text>,
  }));

  return (
    <div style={{ maxWidth: 900 }}>
      <Paragraph type="secondary">{t('homeCard.historyHint')}</Paragraph>
      {loading ? (
        <Spin size="small" />
      ) : error ? (
        <Text type="secondary">{t('homeCard.historyFailed')}</Text>
      ) : items.length > 0 ? (
        <Collapse size="small" items={items} />
      ) : (
        <Text type="secondary">{t('homeCard.historyEmpty')}</Text>
      )}
    </div>
  );
}

function StoreTab({ plugins, connecting, onConnect, onPluginAction }: HomeInfoPageProps) {
  const { t } = useLocale();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pluginStates = plugins?.pluginStates ?? [];

  const handleNavigate = (route: string) => {
    const match = route.match(/^\/marketplace\/([^/]+)$/);
    setSelectedId(match?.[1] ?? null);
  };

  return (
    <div>
      {pluginStates.length === 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title={t('marketplace.notConnected')}
          action={
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={connecting}
              onClick={onConnect}
            >
              {t('marketplace.connect')}
            </Button>
          }
        />
      )}
      <MarketplacePage
        pluginStates={pluginStates}
        selectedId={selectedId}
        onNavigate={handleNavigate}
        onInstall={(id) => onPluginAction(id, 'install')}
        onUninstall={(id) => onPluginAction(id, 'uninstall')}
        onEnable={(id) => onPluginAction(id, 'enable')}
        onDisable={(id) => onPluginAction(id, 'disable')}
      />
    </div>
  );
}

export function HomeInfoPage(props: HomeInfoPageProps) {
  const { t } = useLocale();
  return (
    <Card style={{ maxWidth: 1080, margin: '0 auto' }}>
      <Tabs
        items={[
          { key: 'intro', label: t('homeCard.tabIntro'), children: <IntroTab /> },
          { key: 'history', label: t('homeCard.tabHistory'), children: <HistoryTab /> },
          {
            key: 'store',
            label: t('shell.marketplace'),
            children: <StoreTab {...props} />,
          },
        ]}
      />
    </Card>
  );
}
