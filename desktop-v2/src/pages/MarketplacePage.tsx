import { useMemo, useState } from 'react';
import { Alert, Button, Input, Select, Space, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, SearchOutlined, StarFilled } from '@ant-design/icons';
import { isAdminEntitlement, isAdminSession } from '../adminAccess';
import type { PluginDescriptor } from '../pluginLoader';
import type { PluginSlot } from '../pluginSlots';
import { PLUGIN_SLOTS } from '../pluginSlots';
import {
  pluginSubscriptionKey,
  useAuth,
  useLocale,
  useSubscriptions,
  useTheme,
} from '../store/appContext';

const { Link, Paragraph, Text, Title } = Typography;

interface MarketplacePageProps {
  pluginStates: PluginDescriptor[];
  selectedId: string | null;
  onNavigate: (route: string) => void;
  onInstall: (id: string) => void;
  onUninstall: (id: string) => void;
  onEnable: (id: string) => void;
  onDisable: (id: string) => void;
}

function formatCount(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(value);
}

function pluginMatchesSlot(plugin: PluginDescriptor, slot: PluginSlot): boolean {
  return (
    plugin.entitlement === slot.entitlement ||
    plugin.categories.includes(slot.id) ||
    plugin.categories.includes(slot.entitlement)
  );
}

function pluginMatchesStatus(plugin: PluginDescriptor, status: string): boolean {
  if (status === 'installed') return plugin.installed;
  if (status === 'uninstalled') return !plugin.installed;
  if (status === 'enabled') return plugin.installed && plugin.enabled;
  if (status === 'disabled') return plugin.installed && !plugin.enabled;
  return true;
}

function pluginMatchesModule(plugin: PluginDescriptor, module: string): boolean {
  if (module === 'all') return true;
  const slot = PLUGIN_SLOTS.find((item) => item.entitlement === module);
  return slot ? pluginMatchesSlot(plugin, slot) : true;
}

function pluginIsAdminOnly(plugin: PluginDescriptor): boolean {
  return (
    isAdminEntitlement(plugin.entitlement) ||
    plugin.categories.some((category) => isAdminEntitlement(category))
  );
}

export function MarketplacePage({
  pluginStates,
  selectedId,
  onNavigate,
  onInstall,
  onUninstall,
  onEnable,
  onDisable,
}: MarketplacePageProps) {
  const { t } = useLocale();
  const { isDark } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const { hasEntitlement, subscribe } = useSubscriptions();
  const isAdmin = isAdminSession(user, isAuthenticated);
  const visibleSlots = PLUGIN_SLOTS.filter(
    (slot) => isAdmin || !isAdminEntitlement(slot.entitlement),
  );
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [moduleFilter, setModuleFilter] = useState('all');

  const headerBg = isDark ? '#181c22' : '#f3f7fb';
  const border = isDark ? '#303640' : '#e5e7eb';
  const text = isDark ? '#e5e7eb' : '#1f2937';
  const muted = isDark ? '#8b949e' : '#6b7280';
  const hover = isDark ? '#252b33' : '#f6f8fa';

  const accessiblePlugins = useMemo(
    () =>
      pluginStates.filter((plugin) => isAdmin || !pluginIsAdminOnly(plugin)),
    [isAdmin, pluginStates],
  );

  const selected = selectedId
    ? accessiblePlugins.find((plugin) => plugin.id === selectedId) ?? null
    : null;

  const visiblePlugins = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return accessiblePlugins.filter((plugin) => {
      const matchesKeyword =
        !keyword ||
        [plugin.name, plugin.id, plugin.publisher, plugin.description, ...plugin.categories]
          .join(' ')
          .toLowerCase()
          .includes(keyword);
      return (
        matchesKeyword &&
        pluginMatchesStatus(plugin, statusFilter) &&
        pluginMatchesModule(plugin, moduleFilter)
      );
    });
  }, [accessiblePlugins, moduleFilter, query, statusFilter]);

  const isSubscribed = (plugin: PluginDescriptor): boolean =>
    hasEntitlement(pluginSubscriptionKey(plugin.id));

  const subscriptionActions = (plugin: PluginDescriptor) => {
    if (plugin.installed) {
      return (
        <Space size={8} wrap>
          <Button onClick={() => (plugin.enabled ? onDisable(plugin.id) : onEnable(plugin.id))}>
            {plugin.enabled ? t('marketplace.disable') : t('marketplace.enable')}
          </Button>
          <Button danger onClick={() => onUninstall(plugin.id)}>
            {t('marketplace.uninstall')}
          </Button>
        </Space>
      );
    }

    if (!isSubscribed(plugin)) {
      return (
        <Button type="primary" onClick={() => subscribe(pluginSubscriptionKey(plugin.id))}>
          {t('marketplace.subscribe')}
        </Button>
      );
    }

    return (
      <Button type="primary" onClick={() => onInstall(plugin.id)}>
        {t('marketplace.install')}
      </Button>
    );
  };

  const renderRow = (plugin: PluginDescriptor) => (
    <div
      key={plugin.id}
      role="button"
      tabIndex={0}
      onClick={() => onNavigate(`/marketplace/${plugin.id}`)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onNavigate(`/marketplace/${plugin.id}`);
      }}
      style={{
        display: 'flex',
        gap: 14,
        alignItems: 'center',
        padding: '14px 16px',
        borderBottom: `1px solid ${border}`,
        cursor: 'pointer',
      }}
      onMouseEnter={(event) => {
        event.currentTarget.style.background = hover;
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.background = 'transparent';
      }}
    >
      <div
        style={{
          width: 52,
          height: 52,
          flexShrink: 0,
          borderRadius: 8,
          background: 'linear-gradient(135deg,#91caff,#b7eb8f)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 28,
        }}
      >
        {plugin.icon}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text strong style={{ color: text, fontSize: 15 }}>
            {plugin.name}
          </Text>
          {plugin.installed && <Tag color="success">{t('marketplace.filterInstalled')}</Tag>}
          {plugin.installed && (
            <Tag color={plugin.enabled ? 'blue' : 'warning'}>
              {plugin.enabled ? t('marketplace.filterEnabled') : t('marketplace.filterDisabled')}
            </Tag>
          )}
          {!plugin.installed && isSubscribed(plugin) && (
            <Tag color="blue">{t('marketplace.subscribed')}</Tag>
          )}
          {!plugin.installed && !isSubscribed(plugin) && (
            <Tag>{t('marketplace.filterUninstalled')}</Tag>
          )}
        </div>
        <div
          style={{
            color: muted,
            fontSize: 13,
            marginTop: 4,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {plugin.description}
        </div>
        <div style={{ color: muted, fontSize: 12, marginTop: 6 }}>
          {plugin.publisher} · <DownloadOutlined /> {formatCount(plugin.downloads)} ·{' '}
          <StarFilled style={{ color: '#faad14' }} /> {plugin.rating.toFixed(1)} (
          {plugin.ratingCount})
        </div>
      </div>
    </div>
  );

  const renderGroup = (title: string, plugins: PluginDescriptor[]) => {
    if (plugins.length === 0) return null;
    return (
      <section key={title} style={{ marginBottom: 18 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 16px',
            background: headerBg,
            border: `1px solid ${border}`,
            borderRadius: 8,
            color: text,
            fontWeight: 600,
          }}
        >
          {title}
          <Tag>{plugins.length}</Tag>
        </div>
        <div style={{ border: `1px solid ${border}`, borderTop: 'none', borderRadius: 8 }}>
          {plugins.map(renderRow)}
        </div>
      </section>
    );
  };

  if (selectedId && !selected) {
    return (
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px 0' }}>
        <Alert
          type="warning"
          showIcon
          title={t('marketplace.notFound')}
          action={
            <Button size="small" onClick={() => onNavigate('/marketplace')}>
              {t('marketplace.back')}
            </Button>
          }
        />
      </div>
    );
  }

  if (selected) {
    const subscribed = isSubscribed(selected);

    return (
      <div
        style={{
          maxWidth: 1080,
          height: '100%',
          minHeight: 0,
          margin: '0 auto',
          padding: '4px 0 8px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          style={{ marginBottom: 8, color: muted, alignSelf: 'flex-start' }}
          onClick={() => onNavigate('/marketplace')}
        >
          {t('marketplace.back')}
        </Button>

        <div
          style={{
            display: 'flex',
            gap: 14,
            padding: 12,
            background: headerBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              flexShrink: 0,
              borderRadius: 8,
              background: 'linear-gradient(135deg,#91caff,#b7eb8f)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 32,
            }}
          >
            {selected.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Title level={4} style={{ color: text, margin: 0 }}>
                {selected.name}
              </Title>
              {selected.installed && <Tag color="success">{t('marketplace.filterInstalled')}</Tag>}
            </div>
            <div style={{ color: muted, fontSize: 12, marginTop: 2 }}>
              {selected.publisher} · <DownloadOutlined /> {formatCount(selected.downloads)} ·{' '}
              <StarFilled style={{ color: '#faad14' }} /> {selected.rating.toFixed(1)} (
              {selected.ratingCount})
            </div>
            <Paragraph style={{ color: text, margin: '4px 0 0', fontSize: 13 }}>
              {selected.description}
            </Paragraph>
          </div>
        </div>

        <div
          style={{
            marginTop: 10,
            padding: 12,
            background: headerBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 420px', minWidth: 0 }}>
              <Space size={8} wrap>
                <Title level={5} style={{ color: text, margin: 0 }}>
                  {t('marketplace.subscriptionIntro')}
                </Title>
                <Tag color={subscribed ? 'blue' : 'default'}>
                  {subscribed ? t('marketplace.subscribed') : t('marketplace.notSubscribed')}
                </Tag>
                {selected.installed && (
                  <Tag color={selected.enabled ? 'blue' : 'warning'}>
                    {selected.enabled ? t('marketplace.filterEnabled') : t('marketplace.filterDisabled')}
                  </Tag>
                )}
              </Space>
              <Paragraph style={{ color: muted, margin: '6px 0 0', fontSize: 12 }}>
                {t('marketplace.subscriptionIntroText')}
              </Paragraph>
              <ul
                style={{
                  color: text,
                  fontSize: 12,
                  lineHeight: 1.5,
                  margin: '4px 0 0',
                  paddingLeft: 18,
                }}
              >
                <li>{t('marketplace.benefitInstall')}</li>
                <li>{t('marketplace.benefitToggle')}</li>
                <li>{t('marketplace.benefitReinstall')}</li>
              </ul>
              <div
                style={{
                  borderTop: `1px solid ${border}`,
                  marginTop: 8,
                  paddingTop: 8,
                }}
              >
                <Space size={6} wrap>
                  <Text strong style={{ color: text, fontSize: 12 }}>
                    {t('marketplace.featuresIntro')}
                  </Text>
                  {selected.categories.map((category) => (
                    <Tag key={category}>{category}</Tag>
                  ))}
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {t('marketplace.version')}: {selected.version} ·{' '}
                    {t('marketplace.lastUpdated')}: {selected.lastUpdated}
                  </Text>
                </Space>
                {(selected.dataUrl || selected.dataBrowserUrl) && (
                  <Space size={12} wrap style={{ marginTop: 8 }}>
                    {selected.dataUrl && (
                      <Link
                        href={selected.dataUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={selected.dataUrl}
                      >
                        {t('marketplace.viewCdnData')}
                      </Link>
                    )}
                    {selected.dataBrowserUrl && (
                      <Link
                        href={selected.dataBrowserUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={selected.dataBrowserUrl}
                      >
                        {t('marketplace.viewAllDataFiles')}
                      </Link>
                    )}
                  </Space>
                )}
              </div>
            </div>
            <div style={{ flexShrink: 0, minWidth: 220 }}>
              {subscriptionActions(selected)}
              {!subscribed && !selected.installed && (
                <div style={{ color: muted, fontSize: 12, marginTop: 8 }}>
                  {t('marketplace.lockedHint')}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    );
  }

  const statusTitles: Record<string, string> = {
    all: t('marketplace.allPlugins'),
    installed: t('marketplace.filterInstalled'),
    uninstalled: t('marketplace.filterUninstalled'),
    enabled: t('marketplace.filterEnabled'),
    disabled: t('marketplace.filterDisabled'),
  };
  const selectedSlot = visibleSlots.find((slot) => slot.entitlement === moduleFilter);
  const moduleTitle = selectedSlot ? t(selectedSlot.titleKey) : t('marketplace.allModules');
  const statusTitle = statusTitles[statusFilter] ?? t('marketplace.allPlugins');
  const groupTitle =
    statusFilter === 'all'
      ? moduleTitle
      : moduleFilter === 'all'
        ? statusTitle
        : `${statusTitle} · ${moduleTitle}`;

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', padding: '8px 0 32px' }}>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <Input
          prefix={<SearchOutlined />}
          placeholder={t('marketplace.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          allowClear
          style={{ flex: '1 1 320px' }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: muted, fontSize: 12, whiteSpace: 'nowrap' }}>
            {t('marketplace.filterStatus')}
          </span>
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 130 }}
            options={Object.entries(statusTitles).map(([value, label]) => ({ label, value }))}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: muted, fontSize: 12, whiteSpace: 'nowrap' }}>
            {t('marketplace.filterModule')}
          </span>
          <Select
            value={moduleFilter}
            onChange={setModuleFilter}
            style={{ width: 150 }}
            options={[
              { label: t('marketplace.allModules'), value: 'all' },
              ...visibleSlots.map((slot) => ({
                label: t(slot.titleKey),
                value: slot.entitlement,
              })),
            ]}
          />
        </div>
      </div>

      {visiblePlugins.length === 0 ? (
        <Alert type="info" showIcon title={t('marketplace.noResults')} />
      ) : statusFilter !== 'all' || moduleFilter !== 'all' ? (
        renderGroup(groupTitle, visiblePlugins)
      ) : (
        visibleSlots.map((slot) => {
          const plugins = visiblePlugins.filter((plugin) => pluginMatchesSlot(plugin, slot));
          return plugins.length > 0 ? renderGroup(t(slot.titleKey), plugins) : null;
        })
      )}
    </div>
  );
}
