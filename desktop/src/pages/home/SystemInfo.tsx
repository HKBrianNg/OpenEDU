// desktop/src/pages/home/SystemInfo.tsx
//
// 首页卡片「首页」打开的系统介绍页，用 3 个 Tab 避免整页滚动：
//   - 系统介绍
//   - 功能列表（按模块 + 书籍子层折叠，Web / Desktop ✅/❌）
//   - 软件更新历史

import { useEffect, useMemo, useState, type Key } from 'react';
import { Button, Card, Collapse, Space, Spin, Table, Tabs, Tag, Typography, type TableProps } from 'antd';
import { SYSTEM_INFO_ROUTE } from '../../layouts/primaryMenu';
import { getCourseAssetUrl } from '../../utils/coursePath';
import { safeJsonFetch } from '../../utils/safeFetch';
import { useLocale } from '../../store/LocaleContext';
import { useTabs } from '../../store/TabContext';

const { Title, Paragraph, Text } = Typography;

type TabKey = 'intro' | 'features' | 'history';

type FeatureRow = {
  key: string;
  moduleKey: string;
  /** 可选的第二层分组：例如「幼稚园图书」下面再列每本书。 */
  groupKey?: string;
  nameKey: string;
  web: boolean;
  desktop: boolean;
};

type FeatureRecord = {
  key: string;
  groupKey?: string;
  name: string;
  web: boolean;
  desktop: boolean;
};

/** 与 primaryMenu 的子卡片一一对应：每个 children[] 都列一行。 */
const FEATURES: FeatureRow[] = [
  // 仪表板
  { key: 'dashboard-learningResults', moduleKey: 'home.card.dashboard.title', nameKey: 'dashboard.menu.learningResults.title', web: true, desktop: true },
  { key: 'dashboard-myCalendar', moduleKey: 'home.card.dashboard.title', nameKey: 'dashboard.menu.myCalendar.title', web: true, desktop: true },

  // 体育：YouTube 版与 WeChat 版分别列出
  { key: 'sports-video', moduleKey: 'home.card.sports.title', nameKey: 'sports.menu.video.title', web: true, desktop: true },
  { key: 'sports-wechat', moduleKey: 'home.card.sports.title', nameKey: 'sports.menu.wechat.title', web: true, desktop: true },

  // 中文
  { key: 'chinese-writing', moduleKey: 'home.card.chinese.title', nameKey: 'chinese.menu.writing.title', web: true, desktop: true },

  // 英文
  { key: 'english-wordbank', moduleKey: 'home.card.english.title', nameKey: 'english.menu.wordbank.title', web: true, desktop: true },
  { key: 'english-300', moduleKey: 'home.card.english.title', nameKey: 'english.menu.300.title', web: true, desktop: true },
  { key: 'english-video', moduleKey: 'home.card.english.title', nameKey: 'english.menu.video.title', web: true, desktop: true },
  { key: 'english-short', moduleKey: 'home.card.english.title', nameKey: 'english.menu.short.title', web: true, desktop: true },

  // 科学
  { key: 'science-knowledge', moduleKey: 'home.card.science.title', nameKey: 'science.menu.knowledge.title', web: true, desktop: true },
  { key: 'science-encyclopedia', moduleKey: 'home.card.science.title', nameKey: 'science.menu.encyclopedia.title', web: true, desktop: true },

  // 音乐
  { key: 'music-cnNursery', moduleKey: 'home.card.music.title', nameKey: 'music.menu.cnNursery.title', web: true, desktop: true },
  { key: 'music-cnPop', moduleKey: 'home.card.music.title', nameKey: 'music.menu.cnPop.title', web: true, desktop: true },
  { key: 'music-enNursery', moduleKey: 'home.card.music.title', nameKey: 'music.menu.enNursery.title', web: true, desktop: true },
  { key: 'music-enPop', moduleKey: 'home.card.music.title', nameKey: 'music.menu.enPop.title', web: true, desktop: true },

  // 游戏
  { key: 'games-checkers', moduleKey: 'home.card.games.title', nameKey: 'games.menu.checkers.title', web: true, desktop: true },
  { key: 'games-doushouqi', moduleKey: 'home.card.games.title', nameKey: 'games.menu.doushouqi.title', web: true, desktop: true },
  { key: 'games-tictactoe', moduleKey: 'home.card.games.title', nameKey: 'games.menu.tictactoe.title', web: true, desktop: true },
  { key: 'games-mahjong', moduleKey: 'home.card.games.title', nameKey: 'games.menu.mahjong.title', web: true, desktop: true },
  { key: 'games-xiangqi', moduleKey: 'home.card.games.title', nameKey: 'games.menu.xiangqi.title', web: true, desktop: true },

  // 书籍：在「幼稚园图书」下再列每一本书
  { key: 'books-lesson1', moduleKey: 'home.card.books.title', groupKey: 'books.menu.kindergarten.title', nameKey: 'about.feature.books.lesson1', web: true, desktop: true },
  { key: 'books-songs', moduleKey: 'home.card.books.title', groupKey: 'books.menu.kindergarten.title', nameKey: 'about.feature.books.songs', web: true, desktop: true },

  // 数据管理（仅 Desktop）
  { key: 'admin-songs', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.songs.title', web: false, desktop: true },
  { key: 'admin-videos', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.videos.title', web: false, desktop: true },
  { key: 'admin-images', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.images.title', web: false, desktop: true },
  { key: 'admin-data', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.data.title', web: false, desktop: true },
  { key: 'admin-voice', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.voice.title', web: false, desktop: true },
  { key: 'admin-phone', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.phone.title', web: false, desktop: true },
  { key: 'admin-oneDrive', moduleKey: 'home.card.admin.title', nameKey: 'admin.menu.oneDrive.title', web: false, desktop: true },

  // 网页管理（仅 Desktop）
  { key: 'webAdmin-dbTest', moduleKey: 'home.card.webAdmin.title', nameKey: 'admin.menu.dbTest.title', web: false, desktop: true },
  { key: 'webAdmin-logs', moduleKey: 'home.card.webAdmin.title', nameKey: 'admin.menu.logs.title', web: false, desktop: true },
  { key: 'webAdmin-users', moduleKey: 'home.card.webAdmin.title', nameKey: 'admin.menu.users.title', web: false, desktop: true },
];

const MODULE_KEYS = Array.from(new Set(FEATURES.map((row) => row.moduleKey)));
const GROUP_KEYS = Array.from(
  new Set(FEATURES.map((row) => row.groupKey).filter((key): key is string => Boolean(key))),
);

type LocalizedText = { zh?: string; zhTW?: string; en?: string };

type ReleaseEntry = {
  version?: string;
  date?: string;
  title?: LocalizedText;
  description?: LocalizedText;
};

type DownloadEntry = {
  platform?: string;
  label?: LocalizedText;
  url?: string;
};

type ReleaseFile = {
  version?: string;
  downloads?: DownloadEntry[];
  releases?: ReleaseEntry[];
};

/** 桌面端用主进程安全通道打开系统浏览器，避免 target="_blank" 被拦截。 */
async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (window.ipcRenderer) {
    await window.ipcRenderer.invoke('app:open-external', url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

interface SystemInfoProps {
  /** Web 的 FeaturePage 包装层传入；桌面端自己处理 Tab。 */
  onExit?: () => void;
  /** /about/features 直达时直接打开功能列表 Tab。 */
  initialTab?: TabKey;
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

function HistoryPanel() {
  const { locale, t } = useLocale();
  const dataVersion = import.meta.env.VITE_DATA_VERSION || '1';
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    safeJsonFetch<ReleaseFile>(getCourseAssetUrl('Release', 'release.json'))
      .then((data) => {
        if (cancelled) return;
        setReleases(Array.isArray(data?.releases) ? data.releases : []);
        setDownloads(Array.isArray(data?.downloads) ? data.downloads : []);
        setError(false);
      })
      .catch(() => {
        if (!cancelled) {
          setReleases([]);
          setDownloads([]);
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

  const pickText = (value?: LocalizedText) => {
    if (!value) return '';
    if (locale === 'en') return value.en || value.zh || '';
    if (locale === 'zh-TW') return value.zhTW || value.zh || '';
    return value.zh || value.zhTW || value.en || '';
  };

  const downloadButtons = downloads.filter(
    (download): download is DownloadEntry & { url: string } =>
      (!download.platform || download.platform === 'windows') && Boolean(download.url?.trim()),
  );

  const items = releases.map((release, index) => ({
    key: `${release.version || 'release'}-${index}`,
    label: (
      <Space wrap>
        {release.version && <Tag color="blue">v{release.version}</Tag>}
        <Text strong>{pickText(release.title) || t('about.history.title')}</Text>
        {release.date && <Text type="secondary">{release.date}</Text>}
      </Space>
    ),
    children: <Text>{pickText(release.description)}</Text>,
  }));

  return (
    <div>
      <Title level={3} style={{ marginTop: 0 }}>
        {t('about.history.title')}
      </Title>
      <Space style={{ marginBottom: 12 }}>
        <Text type="secondary">{t('about.history.currentVersion')}</Text>
        <Tag color="blue">v{dataVersion}</Tag>
      </Space>
      {downloadButtons.length > 0 && (
        <Space wrap style={{ marginBottom: 12 }}>
          {downloadButtons.map((download, index) => (
            <Button
              key={`${download.platform || 'windows'}-${index}`}
              type="primary"
              onClick={() => void openExternalUrl(download.url)}
            >
              {pickText(download.label) || t('about.history.download')}
            </Button>
          ))}
        </Space>
      )}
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

function FeatureList() {
  const { t } = useLocale();
  // 默认全部收起：配合上层 3 个 Tab，避免一进来就要长距离滚动。
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<string[]>([]);

  const columns: TableProps<FeatureRecord>['columns'] = [
    { title: t('about.table.feature'), dataIndex: 'name', key: 'name' },
    {
      title: t('about.table.web'),
      dataIndex: 'web',
      key: 'web',
      align: 'center' as const,
      width: 120,
      render: (value: boolean) => (value ? '✅' : '❌'),
    },
    {
      title: t('about.table.desktop'),
      dataIndex: 'desktop',
      key: 'desktop',
      align: 'center' as const,
      width: 120,
      render: (value: boolean) => (value ? '✅' : '❌'),
    },
  ];

  const renderTable = (items: FeatureRecord[]) => (
    <Table<FeatureRecord>
      columns={columns}
      dataSource={items}
      pagination={false}
      size="small"
      bordered
    />
  );

  const modules = useMemo(() => {
    const map = new Map<string, FeatureRecord[]>();
    FEATURES.forEach((row) => {
      const list = map.get(row.moduleKey) ?? [];
      list.push({
        key: row.key,
        groupKey: row.groupKey,
        name: t(row.nameKey),
        web: row.web,
        desktop: row.desktop,
      });
      map.set(row.moduleKey, list);
    });
    return MODULE_KEYS.map((key) => {
      const items = map.get(key) ?? [];
      const groupKeys = Array.from(
        new Set(items.map((item) => item.groupKey).filter((g): g is string => Boolean(g))),
      );
      return {
        key,
        title: t(key),
        items,
        groups: groupKeys.map((groupKey) => ({
          key: groupKey,
          title: t(groupKey),
          items: items.filter((item) => item.groupKey === groupKey),
        })),
      };
    });
  }, [t]);

  const toKeys = (keys: Key | Key[]) => (Array.isArray(keys) ? keys : [keys]).map(String);

  const collapseItems = modules.map((module) => ({
    key: module.key,
    label: (
      <Space>
        <Text strong>{module.title}</Text>
        <Text type="secondary">{module.items.length}</Text>
      </Space>
    ),
    children: (
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        {module.items.some((item) => !item.groupKey) &&
          renderTable(module.items.filter((item) => !item.groupKey))}
        {module.groups.map((group) => (
          <Collapse
            key={group.key}
            size="small"
            items={[
              {
                key: group.key,
                label: <Text strong>{group.title}</Text>,
                children: renderTable(group.items),
              },
            ]}
            activeKey={expandedGroupKeys.includes(group.key) ? [group.key] : []}
            onChange={(keys) => setExpandedGroupKeys(toKeys(keys))}
          />
        ))}
      </Space>
    ),
  }));

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <div>
        <Text type="secondary">{t('about.features.hint')}</Text>
      </div>
      <Space>
        <Button
          onClick={() => {
            setExpandedKeys(MODULE_KEYS);
            setExpandedGroupKeys(GROUP_KEYS);
          }}
        >
          {t('about.features.expandAll')}
        </Button>
        <Button
          onClick={() => {
            setExpandedKeys([]);
            setExpandedGroupKeys([]);
          }}
        >
          {t('about.features.collapseAll')}
        </Button>
      </Space>
      <Collapse
        items={collapseItems}
        activeKey={expandedKeys}
        onChange={(keys) => setExpandedKeys(toKeys(keys))}
      />
    </Space>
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
            { key: 'features', label: t('about.features.title'), children: <FeatureList /> },
            { key: 'history', label: t('about.history.title'), children: <HistoryPanel /> },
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

/** 兼容原有 /about/features 直达：同一个页面直接打开功能列表 Tab。 */
export function SystemFeatures(props: SystemInfoProps) {
  return <SystemInfo {...props} initialTab="features" />;
}

export default SystemInfo;
