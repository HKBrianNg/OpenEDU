// web/src/pages/home/SystemInfo.tsx
//
// 首页卡片「首页」打开的系统介绍页，用 3 个 Tab 避免整页滚动：
//   - 系统介绍
//   - 功能列表（= 外挂商店目录，读取 CDN 的 plugins/catalog.json）
//   - 软件更新（= 下载软件，读取 CDN 的 Release/release.json）

import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Collapse, Input, Pagination, Select, Space, Spin, Tabs, Tag, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined, StarFilled } from '@ant-design/icons';
import { SYSTEM_INFO_ROUTE } from '../../layouts/primaryMenu';
import { getCourseAssetUrl, getReleaseUrl } from '../../utils/coursePath';
import { safeJsonFetch } from '../../utils/safeFetch';
import { useLocale } from '../../store/LocaleContext';
import { useTabs } from '../../store/TabContext';

const { Title, Paragraph, Text, Link } = Typography;

type TabKey = 'intro' | 'features' | 'history';

/** release.json 用的多语文案。 */
type LocalizedText = { zh?: string; zhTW?: string; en?: string };
/** 插件 manifest 用的多语文案。 */
type PluginText = { 'zh-CN'?: string; 'zh-TW'?: string; en?: string };

/** 每个 release 都自带安装包，不存在顶层共用 downloads。 */
type SetupEntry = {
  platform?: string;
  label?: LocalizedText;
  url?: string;
  size?: number;
};

type ReleaseEntry = {
  version?: string;
  date?: string;
  title?: LocalizedText;
  description?: LocalizedText;
  setup?: SetupEntry;
};

type ReleaseFile = {
  releases?: ReleaseEntry[];
};

type PluginEntry = {
  id: string;
  name: string;
  nameI18n?: PluginText;
  version?: string;
  entitlement?: string;
  publisher?: string;
  description?: string;
  descriptionI18n?: PluginText;
  icon?: string;
  downloads?: number;
  rating?: number;
  lastUpdated?: string;
  dataUrl?: string;
  dataBrowserUrl?: string;
  categories?: string[];
};

type PluginCatalog = {
  version?: number;
  plugins?: PluginEntry[];
};

interface SystemInfoProps {
  /** Web 的 FeaturePage 包装层传入；这里保留兜底以便直达链接也能返回。 */
  onExit?: () => void;
  /** /about/features 直达时直接打开外挂商店 Tab。 */
  initialTab?: TabKey;
}

function pickText(value?: LocalizedText, locale = 'zh'): string {
  if (!value) return '';
  if (locale === 'en') return value.en || value.zh || '';
  return value.zh || value.zhTW || value.en || '';
}

function pickPluginText(value: PluginText | undefined, fallback: string | undefined, locale: string): string {
  if (locale === 'en') return value?.en || value?.['zh-CN'] || fallback || '';
  return value?.['zh-CN'] || value?.['zh-TW'] || value?.en || fallback || '';
}

function formatCount(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(value);
}

/** setup.size 是 byte 为单位的 number；安装包尚未产出时可不填。 */
function formatSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function IntroPanel() {
  const { t } = useLocale();
  return (
    <div>
      <Title level={3} style={{ marginTop: 0 }}>
        {t('about.title')}
      </Title>
      <Text type="secondary">{t('about.subtitle')}</Text>
      <Paragraph style={{ marginTop: 12, marginBottom: 0 }}>{t('about.intro')}</Paragraph>
    </div>
  );
}

/** 功能列表 = 外挂商店：与桌面版商店同一份插件目录，网页端只展示、不安装。 */
function PluginStorePanel() {
  const { locale, t } = useLocale();
  const [plugins, setPlugins] = useState<PluginEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    safeJsonFetch<PluginCatalog>(getCourseAssetUrl('plugins', 'catalog.json'))
      .then((data) => {
        if (cancelled) return;
        setPlugins(Array.isArray(data?.plugins) ? data.plugins : []);
        setError(false);
      })
      .catch(() => {
        if (!cancelled) {
          setPlugins([]);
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

  const modules = useMemo(
    () =>
      Array.from(
        new Set(
          plugins
            .map((plugin) => plugin.entitlement)
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort(),
    [plugins],
  );

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return plugins.filter((plugin) => {
      const text = [
        pickPluginText(plugin.nameI18n, plugin.name, locale),
        plugin.id,
        plugin.publisher,
        pickPluginText(plugin.descriptionI18n, plugin.description, locale),
        ...(plugin.categories ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return (
        (!keyword || text.includes(keyword)) &&
        (moduleFilter === 'all' || plugin.entitlement === moduleFilter)
      );
    });
  }, [plugins, query, moduleFilter, locale]);

  const pageSize = 10;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize)));
  const paged = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Text type="secondary">{t('about.features.hint')}</Text>
      <Space wrap>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={t('about.store.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ width: 240 }}
        />
        <Select
          value={moduleFilter}
          onChange={setModuleFilter}
          style={{ width: 170 }}
          options={[
            { value: 'all', label: t('about.store.allModules') },
            ...modules.map((value) => ({ value, label: value })),
          ]}
        />
        <Text type="secondary">
          {visible.length} / {plugins.length}
        </Text>
      </Space>
      {loading ? (
        <Spin size="small" />
      ) : error ? (
        <Text type="secondary">{t('about.store.loadFailed')}</Text>
      ) : visible.length === 0 ? (
        <Text type="secondary">{t('about.store.empty')}</Text>
      ) : (
        <>
          <Space orientation="vertical" size="small" style={{ width: '100%' }}>
            {paged.map((plugin) => (
              <Card key={plugin.id} size="small" style={{ width: '100%' }}>
                <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                  <Space wrap size={4}>
                    <span style={{ fontSize: 24 }}>{plugin.icon || '🧩'}</span>
                    <Text strong>{pickPluginText(plugin.nameI18n, plugin.name, locale)}</Text>
                    {plugin.version && <Tag color="blue">v{plugin.version}</Tag>}
                    {(plugin.categories ?? []).map((category) => (
                      <Tag key={category}>{category}</Tag>
                    ))}
                  </Space>
                  <Text>{pickPluginText(plugin.descriptionI18n, plugin.description, locale)}</Text>
                  <Space wrap size={12}>
                    {plugin.publisher && <Text type="secondary">{plugin.publisher}</Text>}
                    <Text type="secondary">
                      <DownloadOutlined /> {formatCount(plugin.downloads ?? 0)}
                    </Text>
                    {plugin.rating ? (
                      <Text type="secondary">
                        <StarFilled style={{ color: '#faad14' }} /> {plugin.rating}
                      </Text>
                    ) : null}
                    {plugin.dataUrl && (
                      <Link href={plugin.dataUrl} target="_blank" rel="noopener noreferrer">
                        {t('about.store.data')}
                      </Link>
                    )}
                    {plugin.dataBrowserUrl && (
                      <Link href={plugin.dataBrowserUrl} target="_blank" rel="noopener noreferrer">
                        {t('about.store.files')}
                      </Link>
                    )}
                  </Space>
                </Space>
              </Card>
            ))}
          </Space>
          <Pagination
            current={currentPage}
            pageSize={pageSize}
            total={visible.length}
            onChange={setPage}
            showSizeChanger={false}
          />
        </>
      )}
      <Text type="secondary">{t('about.store.desktopOnly')}</Text>
    </Space>
  );
}

/** 软件更新 = 下载软件：先给安装包按钮，再列更新历史。 */
function DownloadPanel() {
  const { locale, t } = useLocale();
  const dataVersion = import.meta.env.VITE_DATA_VERSION || '1';
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // GitHub raw 返回 text/plain，safeJsonFetch 的 content-type 检查不适用。
    fetch(getReleaseUrl(), { headers: { Accept: 'application/json' } })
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

  const setupButton = (setup: SetupEntry | undefined, primary: boolean, key: string) => {
    if (!setup?.url?.trim() || (setup.platform && setup.platform !== 'windows')) return null;
    return (
      <Button
        key={key}
        type={primary ? 'primary' : 'default'}
        icon={<DownloadOutlined />}
        href={setup.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {pickText(setup.label, locale) || t('about.history.download')}
        {formatSize(setup.size) && ` (${formatSize(setup.size)})`}
      </Button>
    );
  };

  const latestButton = setupButton(releases[0]?.setup, true, 'latest');

  const items = releases.map((release, index) => ({
    key: `${release.version || 'release'}-${index}`,
    label: (
      <Space wrap>
        {release.version && <Tag color="blue">v{release.version}</Tag>}
        <Text strong>{pickText(release.title, locale) || t('about.history.title')}</Text>
        {release.date && <Text type="secondary">{release.date}</Text>}
      </Space>
    ),
    children: (
      <Space orientation="vertical" size={8}>
        <Text>{pickText(release.description, locale)}</Text>
        {setupButton(release.setup, false, `setup-${index}`)}
      </Space>
    ),
  }));

  return (
    <div>
      <Title level={3} style={{ marginTop: 0 }}>
        {t('about.download.title')}
      </Title>
      <Paragraph type="secondary">{t('about.download.hint')}</Paragraph>
      {latestButton && <Space wrap style={{ marginBottom: 16 }}>{latestButton}</Space>}
      <div style={{ marginBottom: 12 }}>
        <Space>
          <Text type="secondary">{t('about.history.currentVersion')}</Text>
          <Tag color="blue">v{dataVersion}</Tag>
        </Space>
      </div>
      <Title level={4}>{t('about.history.title')}</Title>
      {loading ? (
        <Spin size="small" />
      ) : error ? (
        <Text type="secondary">{t('about.history.loadFailed')}</Text>
      ) : items.length > 0 ? (
        <Collapse size="small" items={items} />
      ) : (
        <Text type="secondary">{t('about.history.empty')}</Text>
      )}
    </div>
  );
}

export function SystemInfo({ onExit, initialTab = 'intro' }: SystemInfoProps) {
  const { t } = useLocale();
  const { tabs, closeTab, openTab } = useTabs();
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);

  const goBack = () => {
    if (onExit) {
      onExit();
      return;
    }
    if (tabs.includes(SYSTEM_INFO_ROUTE)) closeTab(SYSTEM_INFO_ROUTE);
    else openTab('/');
  };

  const backLabelKey = initialTab === 'features' ? 'about.features.back' : 'about.back';

  return (
    <div style={{ padding: 24, maxWidth: 1080, margin: '0 auto' }}>
      <Card>
        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as TabKey)}
          items={[
            { key: 'intro', label: t('about.title'), children: <IntroPanel /> },
            { key: 'features', label: t('about.features.title'), children: <PluginStorePanel /> },
            { key: 'history', label: t('about.download.title'), children: <DownloadPanel /> },
          ]}
        />
        <div style={{ marginTop: 16 }}>
          <Button type="primary" onClick={goBack}>
            {t(backLabelKey)}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** 兼容原有 /about/features 直达：同一个页面直接打开外挂商店 Tab。 */
export function SystemFeatures(props: SystemInfoProps) {
  return <SystemInfo {...props} initialTab="features" />;
}

export default SystemInfo;
