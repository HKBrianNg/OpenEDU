import { useMemo, useState } from 'react';
import { Alert, Button, Input, Select, Space, Tabs, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, SearchOutlined, StarFilled } from '@ant-design/icons';
import type { PluginDescriptor } from '../pluginLoader';
import type { PluginSlot } from '../pluginSlots';
import { PLUGIN_SLOTS } from '../pluginSlots';
import { useLocale, useSubscriptions, useTheme } from '../store/appContext';

const { Paragraph, Text, Title } = Typography;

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
  const { hasEntitlement, subscribe } = useSubscriptions();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const surface = isDark ? '#1e2229' : '#ffffff';
  const headerBg = isDark ? '#181c22' : '#f3f7fb';
  const border = isDark ? '#303640' : '#e5e7eb';
  const text = isDark ? '#e5e7eb' : '#1f2937';
  const muted = isDark ? '#8b949e' : '#6b7280';
  const hover = isDark ? '#252b33' : '#f6f8fa';

  const selected = selectedId
    ? pluginStates.find((plugin) => plugin.id === selectedId) ?? null
    : null;

  const visiblePlugins = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const selectedSlot = PLUGIN_SLOTS.find((slot) => slot.entitlement === category);
    return pluginStates.filter((plugin) => {
      const matchesKeyword =
        !keyword ||
        [plugin.name, plugin.id, plugin.publisher, plugin.description, ...plugin.categories]
          .join(' ')
          .toLowerCase()
          .includes(keyword);
      return matchesKeyword && (!selectedSlot || pluginMatchesSlot(plugin, selectedSlot));
    });
  }, [category, pluginStates, query]);

  const actionButtons = (plugin: PluginDescriptor, compact = false) => {
    const requiresSubscription = Boolean(plugin.entitlement);
    const subscribed = !requiresSubscription || hasEntitlement(plugin.entitlement);
    const size = compact ? 'small' : 'middle';

    if (!subscribed) {
      return (
        <Button
          size={size}
          onClick={(event) => {
            event.stopPropagation();
            if (plugin.entitlement) subscribe(plugin.entitlement);
          }}
        >
          {t('marketplace.subscribe')}
        </Button>
      );
    }

    if (!plugin.installed) {
      return (
        <Button
          size={size}
          type="primary"
          onClick={(event) => {
            event.stopPropagation();
            onInstall(plugin.id);
          }}
        >
          {t('marketplace.install')}
        </Button>
      );
    }

    return (
      <Space size={4} wrap>
        <Button
          size={size}
          onClick={(event) => {
            event.stopPropagation();
            if (plugin.enabled) onDisable(plugin.id);
            else onEnable(plugin.id);
          }}
        >
          {plugin.enabled ? t('marketplace.disable') : t('marketplace.enable')}
        </Button>
        <Button
          size={size}
          danger
          onClick={(event) => {
            event.stopPropagation();
            onUninstall(plugin.id);
          }}
        >
          {t('marketplace.uninstall')}
        </Button>
      </Space>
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
          {plugin.installed && <Tag color="success">{t('marketplace.installed')}</Tag>}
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

      <div onClick={(event) => event.stopPropagation()}>{actionButtons(plugin, true)}</div>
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
    const requiresSubscription = Boolean(selected.entitlement);
    const subscribed = !requiresSubscription || hasEntitlement(selected.entitlement);

    const metaRow = (label: string, value: string) => (
      <div style={{ marginBottom: 14 }}>
        <div style={{ color: muted, fontSize: 12, marginBottom: 4 }}>{label}</div>
        <div style={{ color: text, fontSize: 13, wordBreak: 'break-all' }}>{value}</div>
      </div>
    );

    return (
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: '8px 0 32px' }}>
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          style={{ marginBottom: 12, color: muted }}
          onClick={() => onNavigate('/marketplace')}
        >
          {t('marketplace.back')}
        </Button>

        <div
          style={{
            display: 'flex',
            gap: 20,
            padding: 20,
            background: headerBg,
            border: `1px solid ${border}`,
            borderRadius: 12,
          }}
        >
          <div
            style={{
              width: 88,
              height: 88,
              flexShrink: 0,
              borderRadius: 10,
              background: 'linear-gradient(135deg,#91caff,#b7eb8f)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 48,
            }}
          >
            {selected.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Title level={3} style={{ color: text, marginBottom: 6 }}>
              {selected.name}
            </Title>
            <div style={{ color: muted, fontSize: 13, marginBottom: 10 }}>
              {selected.publisher} · <DownloadOutlined /> {formatCount(selected.downloads)} ·{' '}
              <StarFilled style={{ color: '#faad14' }} /> {selected.rating.toFixed(1)} (
              {selected.ratingCount})
            </div>
            <Paragraph style={{ color: text, marginBottom: 12 }}>{selected.description}</Paragraph>
            <Space wrap>{actionButtons(selected)}</Space>
            {!subscribed && (
              <Alert
                type="info"
                showIcon
                style={{ marginTop: 12 }}
                title={t('marketplace.subscribeRequired')}
                description={t('marketplace.lockedHint')}
              />
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 24, marginTop: 18, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 540px', minWidth: 0 }}>
            <Tabs
              items={[
                {
                  key: 'details',
                  label: t('marketplace.details'),
                  children: (
                    <div>
                      <div
                        style={{
                          height: 260,
                          borderRadius: 10,
                          border: `1px solid ${border}`,
                          background: isDark
                            ? 'linear-gradient(135deg,#242c36,#182331)'
                            : 'linear-gradient(135deg,#e6f4ff,#f6ffed)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 12,
                        }}
                      >
                        <div style={{ fontSize: 72 }}>{selected.icon}</div>
                        <div style={{ color: text, fontSize: 22, fontWeight: 600 }}>
                          {selected.name}
                        </div>
                      </div>
                      <Paragraph style={{ color: text, marginTop: 16 }}>
                        {selected.description}
                      </Paragraph>
                    </div>
                  ),
                },
                {
                  key: 'features',
                  label: t('marketplace.features'),
                  children: (
                    <div>
                      <Text strong style={{ color: text }}>
                        {t('marketplace.featuresIntro')}
                      </Text>
                      <ul style={{ color: text, lineHeight: 1.9, marginTop: 10 }}>
                        {selected.categories.map((category) => (
                          <li key={category}>{category}</li>
                        ))}
                      </ul>
                    </div>
                  ),
                },
              ]}
            />
          </div>

          <div
            style={{
              width: 280,
              flexShrink: 0,
              background: surface,
              border: `1px solid ${border}`,
              borderRadius: 10,
              padding: 16,
              alignSelf: 'flex-start',
            }}
          >
            {metaRow(t('marketplace.marketplace'), 'OpenEDU')}
            {metaRow(t('marketplace.identifier'), selected.id)}
            {metaRow(t('marketplace.version'), selected.version)}
            {metaRow(t('marketplace.released'), selected.publishedAt)}
            {metaRow(t('marketplace.lastUpdated'), selected.lastUpdated)}
            {metaRow(
              t('marketplace.categories'),
              selected.categories.join(', ') || '-',
            )}
            <div style={{ borderTop: `1px solid ${border}`, paddingTop: 12 }}>
              <div style={{ color: muted, fontSize: 12, marginBottom: 8 }}>
                {t('marketplace.resources')}
              </div>
              <Button block size="small">
                {t('marketplace.marketplace')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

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
        <Select
          value={category}
          onChange={setCategory}
          style={{ width: 180 }}
          options={[
            { label: t('marketplace.allModules'), value: 'all' },
            ...PLUGIN_SLOTS.map((slot) => ({
              label: t(slot.titleKey),
              value: slot.entitlement,
            })),
          ]}
        />
      </div>

      {visiblePlugins.length === 0 ? (
        <Alert type="info" showIcon title={t('marketplace.noResults')} />
      ) : (
        PLUGIN_SLOTS.filter((slot) => category === 'all' || slot.entitlement === category).map(
          (slot) => {
            const plugins = visiblePlugins.filter((plugin) => pluginMatchesSlot(plugin, slot));
            return plugins.length > 0 ? renderGroup(t(slot.titleKey), plugins) : null;
          },
        )
      )}
    </div>
  );
}
