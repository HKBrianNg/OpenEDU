import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  ConfigProvider,
  Dropdown,
  Input,
  Layout,
  Progress,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  theme,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  AppstoreOutlined,
  DownOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
} from '@ant-design/icons';
import { isAdminEntitlement, isAdminRoute, isAdminSession } from './adminAccess';
import { TopMenu } from './components/TopMenu';
import { TabShell } from './layouts/TabShell';
import { HomeInfoPage, type PluginAction } from './pages/HomeInfoPage';
import { HomePage } from './pages/HomePage';
import { MarketplacePage } from './pages/MarketplacePage';
import {
  loadPlugins,
  type LoadedPlugins,
  type PluginDescriptor,
  type PluginDownloadProgress,
} from './pluginLoader';
import { AppProviders, useAuth, useLocale, useTheme } from './store/appContext';
import { PLUGIN_SLOTS, type PluginSlot } from './pluginSlots';
import { isTabRoute, normalizeRoute, TabProvider, useTabs } from './store/tabContext';
import './styles.css';

const { Content, Sider } = Layout;

function formatCount(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(value);
}

function pluginIsAdminOnly(plugin: PluginDescriptor): boolean {
  return (
    isAdminEntitlement(plugin.entitlement) ||
    plugin.categories.some((category) => isAdminEntitlement(category))
  );
}

function pluginMatchesSlot(plugin: PluginDescriptor, slot: PluginSlot): boolean {
  return (
    plugin.entitlement === slot.entitlement ||
    plugin.categories.includes(slot.id) ||
    plugin.categories.includes(slot.entitlement)
  );
}

interface SidebarProps {
  plugins: LoadedPlugins | null;
  isDark: boolean;
  isAdmin: boolean;
  connecting: boolean;
  t: (key: string) => string;
  onNavigate: (route: string) => void;
  onPluginAction: (id: string, action: PluginAction) => void;
  onPluginActionMany: (
    ids: string[],
    onProgress: (done: number, total: number) => void,
  ) => Promise<void>;
  onConnect: () => void;
}

/** 平台全域外掛商店面板；模組與功能導覽由 TopMenu 負責，不在此重複。 */
function Sidebar({
  plugins,
  isDark,
  isAdmin,
  connecting,
  t,
  onNavigate,
  onPluginAction,
  onPluginActionMany,
  onConnect,
}: SidebarProps) {
  // 启动时外挂商店 leftbar 默认关闭，用户可用 Sider 自带的收起/展开按钮打开。
  const [collapsed, setCollapsed] = useState(true);
  const [query, setQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [selection, setSelection] = useState<string[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [siderWidth, setSiderWidth] = useState(280);
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const start = dragStart.current;
      if (!start) return;
      const maxWidth = Math.max(220, Math.min(480, window.innerWidth - 320));
      setSiderWidth(Math.min(maxWidth, Math.max(220, start.width + event.clientX - start.x)));
    };
    const onEnd = () => {
      dragStart.current = null;
      setResizing(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [resizing]);

  const border = isDark ? '#303640' : '#e5e7eb';
  const muted = isDark ? '#8b949e' : '#6b7280';
  const text = isDark ? '#e5e7eb' : '#1f2937';
  const hover = isDark ? '#252b33' : '#f0f6fc';

  const visibleSlots = useMemo(
    () => PLUGIN_SLOTS.filter((slot) => isAdmin || !isAdminEntitlement(slot.entitlement)),
    [isAdmin],
  );

  const visiblePlugins = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const slot = visibleSlots.find((item) => item.entitlement === moduleFilter);
    return (plugins?.pluginStates ?? [])
      .filter((plugin) => isAdmin || !pluginIsAdminOnly(plugin))
      .filter((plugin) => !slot || pluginMatchesSlot(plugin, slot))
      .filter(
        (plugin) =>
          !keyword ||
          [plugin.name, plugin.id, plugin.publisher, plugin.description, ...plugin.categories]
            .join(' ')
            .toLowerCase()
            .includes(keyword),
      )
      .sort((a, b) => b.downloads - a.downloads || a.name.localeCompare(b.name));
  }, [isAdmin, moduleFilter, plugins, query, visibleSlots]);

  const installing = batchProgress !== null;
  const installableIds = useMemo(
    () => visiblePlugins.filter((plugin) => !plugin.installed).map((plugin) => plugin.id),
    [visiblePlugins],
  );
  const installableIdSet = useMemo(() => new Set(installableIds), [installableIds]);
  const selectedIds = useMemo(
    () => selection.filter((id) => installableIdSet.has(id)),
    [installableIdSet, selection],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = installableIds.length > 0 && selectedIds.length === installableIds.length;

  const toggleSelected = (id: string) => {
    setSelection((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const installSelected = async () => {
    if (installing || selectedIds.length === 0) return;
    const ids = [...selectedIds];
    setBatchProgress({ done: 0, total: ids.length });
    try {
      await onPluginActionMany(ids, (done, total) => setBatchProgress({ done, total }));
    } finally {
      setBatchProgress(null);
    }
  };

  const runAction = (plugin: PluginDescriptor, action: PluginAction) => {
    onPluginAction(plugin.id, action);
  };

  const statusLabel = (plugin: PluginDescriptor) =>
    plugin.installed ? t('marketplace.installed') : t('marketplace.available');

  const actionItems = (plugin: PluginDescriptor): MenuProps['items'] => {
    const items: MenuProps['items'] = [
      {
        key: 'details',
        label: t('marketplace.details'),
        onClick: () => onNavigate(`/marketplace/${plugin.id}`),
      },
    ];
    if (plugin.installed) {
      items.push(
        {
          key: 'toggle',
          label: plugin.enabled ? t('marketplace.disable') : t('marketplace.enable'),
          onClick: () => runAction(plugin, plugin.enabled ? 'disable' : 'enable'),
        },
        {
          key: 'uninstall',
          label: t('marketplace.uninstall'),
          danger: true,
          onClick: () => runAction(plugin, 'uninstall'),
        },
      );
    } else {
      items.push({
        key: 'install',
        label: t('marketplace.install'),
        onClick: () => runAction(plugin, 'install'),
      });
    }
    return items;
  };

  return (
    <Sider
      collapsible
      collapsed={collapsed}
      onCollapse={(value) => setCollapsed(value)}
      width={siderWidth}
      collapsedWidth={64}
      theme={isDark ? 'dark' : 'light'}
      style={{ overflow: 'hidden', ...(resizing ? { transition: 'none' } : {}) }}
    >
      <div
        style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%' }}
      >
        {!collapsed && (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '12px 12px 8px',
                color: text,
              }}
            >
              <AppstoreOutlined />
              <span style={{ fontSize: 13, fontWeight: 700 }}>{t('shell.marketplace')}</span>
              <Tag style={{ marginInlineEnd: 0 }}>{visiblePlugins.length}</Tag>
              <Tooltip title={t('marketplace.refresh')}>
                <Button
                  type="text"
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={connecting}
                  onClick={onConnect}
                  aria-label={t('marketplace.refresh')}
                  style={{ marginInlineStart: 'auto' }}
                />
              </Tooltip>
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '0 12px 10px',
              }}
            >
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined />}
                placeholder={t('marketplace.search')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: muted, whiteSpace: 'nowrap' }}>
                  {t('marketplace.filterModule')}
                </span>
                <Select
                  size="small"
                  value={moduleFilter}
                  onChange={setModuleFilter}
                  style={{ flex: 1, minWidth: 0 }}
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
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 12px 10px',
                flexWrap: 'wrap',
              }}
            >
              <Checkbox
                checked={allSelected}
                indeterminate={selectedIds.length > 0 && !allSelected}
                disabled={installing || installableIds.length === 0}
                onChange={(event) => setSelection(event.target.checked ? installableIds : [])}
              >
                <span style={{ fontSize: 12 }}>{t('marketplace.selectAll')}</span>
              </Checkbox>
              <Button
                size="small"
                type="primary"
                icon={<DownloadOutlined />}
                loading={installing}
                disabled={selectedIds.length === 0}
                onClick={() => void installSelected()}
                style={{ marginLeft: 'auto', fontSize: 11, paddingInline: 8 }}
              >
                {installing && batchProgress
                  ? `${batchProgress.done}/${batchProgress.total}`
                  : `${t('marketplace.installSelected')} (${selectedIds.length})`}
              </Button>
            </div>
          </>
        )}
        {collapsed && (
          <Tooltip title={t('marketplace.refresh')} placement="right">
            <Button
              type="text"
              size="small"
              icon={<ReloadOutlined />}
              loading={connecting}
              onClick={onConnect}
              aria-label={t('marketplace.refresh')}
              style={{ width: '100%', height: 36 }}
            />
          </Tooltip>
        )}
        <div
          className="custom-scroll"
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}
        >
          {!collapsed && !plugins && (
            <div style={{ padding: 16, textAlign: 'center' }}>
              <Spin size="small" />
            </div>
          )}
          {!collapsed && plugins && visiblePlugins.length === 0 && (
            plugins.pluginStates.length === 0 ? (
              <div
                style={{
                  padding: 16,
                  display: 'grid',
                  gap: 10,
                  justifyItems: 'center',
                  color: muted,
                  fontSize: 12,
                  textAlign: 'center',
                }}
              >
                <span>{t('marketplace.notConnected')}</span>
                <Button
                  size="small"
                  type="primary"
                  icon={<ReloadOutlined />}
                  loading={connecting}
                  onClick={onConnect}
                >
                  {t('marketplace.connect')}
                </Button>
              </div>
            ) : (
              <div style={{ padding: 16, color: muted, fontSize: 12, textAlign: 'center' }}>
                {t('marketplace.noResults')}
              </div>
            )
          )}
          {visiblePlugins.map((plugin) => {
            const openDetails = () => onNavigate(`/marketplace/${plugin.id}`);
            if (collapsed) {
              return (
                <Tooltip key={plugin.id} title={`${plugin.name} v${plugin.version}`} placement="right">
                  <button
                    type="button"
                    onClick={openDetails}
                    style={{
                      width: '100%',
                      height: 44,
                      border: 'none',
                      background: 'transparent',
                      color: text,
                      fontSize: 20,
                      cursor: 'pointer',
                    }}
                  >
                    {plugin.icon}
                  </button>
                </Tooltip>
              );
            }
            return (
              <div
                key={plugin.id}
                role="button"
                tabIndex={0}
                onClick={openDetails}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') openDetails();
                }}
                style={{
                  display: 'flex',
                  gap: 8,
                  padding: '10px 12px',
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
                <span
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                  style={{ display: 'flex', flexShrink: 0, width: 16, alignItems: 'center' }}
                >
                  {!plugin.installed && (
                    <Checkbox
                      checked={selectedIdSet.has(plugin.id)}
                      disabled={installing}
                      onChange={() => toggleSelected(plugin.id)}
                      aria-label={`${t('marketplace.selectPlugin')}: ${plugin.name}`}
                    />
                  )}
                </span>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: 6,
                    background: 'linear-gradient(135deg,#91caff,#b7eb8f)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 20,
                  }}
                >
                  {plugin.icon}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      color: text,
                      fontSize: 12,
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {plugin.name}
                  </div>
                  <div
                    style={{
                      color: muted,
                      fontSize: 11,
                      marginTop: 2,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {plugin.description}
                  </div>
                  <div
                    style={{
                      color: muted,
                      fontSize: 11,
                      marginTop: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ color: text, fontWeight: 600, flexShrink: 0 }}>
                      v{plugin.version}
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {plugin.publisher}
                    </span>
                    <span>
                      <DownloadOutlined /> {formatCount(plugin.downloads)}
                    </span>
                    <span>
                      <StarFilled style={{ color: '#faad14' }} /> {plugin.rating.toFixed(1)}
                    </span>
                  </div>
                </div>
                <div
                  onClick={(event) => event.stopPropagation()}
                  style={{ flexShrink: 0, alignSelf: 'flex-start' }}
                >
                  <Space.Compact size="small">
                    <Button
                      size="small"
                      type={plugin.installed ? 'default' : 'primary'}
                      onClick={() =>
                        plugin.installed ? openDetails() : runAction(plugin, 'install')
                      }
                      style={{ fontSize: 11, paddingInline: 8 }}
                    >
                      {statusLabel(plugin)}
                    </Button>
                    <Dropdown menu={{ items: actionItems(plugin) }} trigger={['click']}>
                      <Button size="small" icon={<DownOutlined />} style={{ fontSize: 11 }} />
                    </Dropdown>
                  </Space.Compact>
                </div>
              </div>
            );
          })}
        </div>
        {!collapsed && (
          <div
            className="sider-resize-handle"
            data-dragging={resizing ? 'true' : 'false'}
            role="separator"
            aria-orientation="vertical"
            onPointerDown={(event) => {
              event.preventDefault();
              dragStart.current = { x: event.clientX, width: siderWidth };
              setResizing(true);
            }}
          />
        )}
      </div>
    </Sider>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function pluginTabRoutes(id: string, plugins: LoadedPlugins): string[] {
  const owned = (plugins.routesByPlugin[id] ?? [])
    .filter((route) => isTabRoute(route))
    .map((route) => normalizeRoute(route));
  if (owned.length > 0) return [...new Set(owned)];

  const parts = id.toLowerCase().split('-');
  const identifiers = Array.from(
    new Set(
      [id.toLowerCase(), parts[parts.length - 1], parts.slice(1).join('-')].filter(Boolean),
    ),
  );
  return plugins.routes
    .filter((route) => isTabRoute(route.path))
    .filter((route) => {
      const path = normalizeRoute(route.path).toLowerCase();
      return identifiers.some(
        (identifier) =>
          path === `/${identifier}` ||
          path.endsWith(`/${identifier}`) ||
          path.includes(`/${identifier}/`) ||
          path.includes(`/${id.toLowerCase()}`),
      );
    })
    .map((route) => normalizeRoute(route.path));
}

function Shell() {
  const { isDark } = useTheme();
  const { locale, t } = useLocale();
  const { message, notification } = AntdApp.useApp();
  const { activeRoute, navigate, closeTabs } = useTabs();
  const { user, isAuthenticated } = useAuth();
  const [plugins, setPlugins] = useState<LoadedPlugins | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  // 启动与切换语言都只读本机缓存，不对外挂商店发出任何请求。
  useEffect(() => {
    let cancelled = false;
    loadPlugins((key) => t(key), locale)
      .then((result) => {
        if (!cancelled) setPlugins(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [locale, t]);

  const connectMarketplace = useCallback(async () => {
    setConnecting(true);
    setLoadError(null);
    try {
      const result = await loadPlugins((key) => t(key), locale, 'remote');
      setPlugins(result);
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setConnecting(false);
    }
  }, [locale, t]);

  const isAdmin = isAdminSession(user, isAuthenticated);
  const deniedAdminRoute = !isAdmin && isAdminRoute(activeRoute);

  useEffect(() => {
    if (isAdmin || !plugins) return;
    const adminTabs = plugins.routes
      .map((route) => normalizeRoute(route.path))
      .filter((route) => isTabRoute(route) && isAdminRoute(route));
    if (adminTabs.length > 0) closeTabs(adminTabs);
  }, [closeTabs, isAdmin, plugins]);

  useEffect(() => {
    if (deniedAdminRoute) navigate('/');
  }, [deniedAdminRoute, navigate]);

  const marketplaceMatch = activeRoute.match(/^\/marketplace(?:\/([^/]+))?$/);
  const showTabs = Boolean(plugins) && isTabRoute(activeRoute) && !deniedAdminRoute;

  const handlePluginAction = async (id: string, action: PluginAction | 'update') => {
    if (!plugins) return;

    const affectedRoutes =
      action === 'uninstall' || action === 'disable' || action === 'update'
        ? pluginTabRoutes(id, plugins)
        : [];
    const otherActions: Record<
      Exclude<PluginAction, 'install'>,
      (id: string) => Promise<LoadedPlugins>
    > = {
      uninstall: plugins.uninstallPlugin,
      enable: plugins.enablePlugin,
      disable: plugins.disablePlugin,
    };
    const successKey: Record<PluginAction | 'update', string> = {
      install: 'shell.installSuccess',
      update: 'shell.updateSuccess',
      uninstall: 'shell.uninstallSuccess',
      enable: 'shell.enableSuccess',
      disable: 'shell.disableSuccess',
    };
    const progressKey =
      action === 'install' || action === 'update' ? `plugin-install-${id}` : undefined;

    const showProgress = (progress: PluginDownloadProgress): void => {
      if (!progressKey) return;
      const size = progress.total
        ? `${formatBytes(progress.loaded)} / ${formatBytes(progress.total)}`
        : formatBytes(progress.loaded);
      const detail =
        progress.percent === undefined
          ? `${t('shell.downloading')} · ${size}`
          : `${progress.percent}% · ${size}`;

      notification.open({
        key: progressKey,
        title: `${t('shell.installing')}: ${id}`,
        description: (
          <div style={{ display: 'grid', gap: 6 }}>
            <Progress
              percent={progress.percent ?? 0}
              status="active"
              size="small"
              showInfo={progress.percent !== undefined}
            />
            <span style={{ fontSize: 12, color: isDark ? '#b6bec9' : '#666' }}>{detail}</span>
          </div>
        ),
        duration: 0,
      });
    };

    if (progressKey) showProgress({ loaded: 0 });

    try {
      const next =
        action === 'install'
          ? await plugins.installPlugin(id, showProgress)
          : action === 'update'
            ? await plugins.updatePlugin(id, showProgress)
            : await otherActions[action](id);
      setPlugins(next);
      if (affectedRoutes.length > 0) closeTabs(affectedRoutes);

      if (progressKey) {
        notification.success({
          key: progressKey,
          title: `${t(successKey[action])}: ${id}`,
          description: t('shell.downloadComplete'),
          duration: 2.5,
        });
      } else {
        message.success(`${t(successKey[action])}: ${id}`);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (progressKey) {
        notification.error({
          key: progressKey,
          title: `${t('shell.installFailed')}: ${id}`,
          description: detail,
          duration: 3,
        });
      } else {
        message.error(detail);
      }
    }
  };

  const handlePluginActionMany = async (
    ids: string[],
    onProgress: (done: number, total: number) => void,
  ) => {
    for (let index = 0; index < ids.length; index += 1) {
      await handlePluginAction(ids[index], 'install');
      onProgress(index + 1, ids.length);
    }
  };

  /** 系统配置里用户确认下载后，按顺序更新勾选的插件。 */
  const handlePluginUpdates = async (ids: string[]) => {
    for (const id of ids) await handlePluginAction(id, 'update');
  };

  const renderNavigationPage = () => {
    if (deniedAdminRoute) {
      return <HomePage onNavigate={navigate} />;
    }
    if (normalizeRoute(activeRoute) === '/about') {
      return (
        <HomeInfoPage
          plugins={plugins}
          connecting={connecting}
          onConnect={() => void connectMarketplace()}
          onPluginAction={(id, action) => void handlePluginAction(id, action)}
          onPluginActionMany={handlePluginActionMany}
        />
      );
    }
    if (marketplaceMatch) {
      return (
        <MarketplacePage
          pluginStates={plugins?.pluginStates ?? []}
          selectedId={marketplaceMatch[1] ?? null}
          onNavigate={navigate}
          onInstall={(id) => void handlePluginAction(id, 'install')}
          onInstallMany={handlePluginActionMany}
          onUninstall={(id) => void handlePluginAction(id, 'uninstall')}
          onEnable={(id) => void handlePluginAction(id, 'enable')}
          onDisable={(id) => void handlePluginAction(id, 'disable')}
        />
      );
    }

    const current = normalizeRoute(activeRoute);
    const navRoute = plugins?.routes.find((route) => normalizeRoute(route.path) === current);
    if (plugins && navRoute) {
      const NavComponent = navRoute.component;
      return <NavComponent ctx={plugins.ctx} navigate={navigate} />;
    }
    return <HomePage onNavigate={navigate} />;
  };

  return (
    <Layout style={{ height: '100vh', background: isDark ? '#121417' : '#f7f8fa' }}>
      <TopMenu
        currentRoute={activeRoute}
        pluginMenus={plugins?.menus ?? []}
        onHome={() => navigate('/')}
        onNavigate={navigate}
        onPluginUpdate={handlePluginUpdates}
      />
      <Layout style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <Sidebar
          plugins={plugins}
          isDark={isDark}
          isAdmin={isAdmin}
          connecting={connecting}
          t={t}
          onNavigate={navigate}
          onPluginAction={(id, action) => void handlePluginAction(id, action)}
          onPluginActionMany={handlePluginActionMany}
          onConnect={() => void connectMarketplace()}
        />
        <Content
          style={{
            padding: '16px 24px',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            color: isDark ? '#e5e7eb' : '#1f2937',
          }}
        >
          {loadError && (
            <Alert
              type="error"
              showIcon
              title={t('shell.pluginLoadFailed')}
              description={loadError}
              style={{ marginBottom: 16, flexShrink: 0 }}
            />
          )}
          {!plugins && !loadError ? (
            <div style={{ textAlign: 'center', padding: 64 }}>
              <Spin />
            </div>
          ) : (
            <>
              <div style={{ display: showTabs ? 'block' : 'none', flex: 1, minHeight: 0 }}>
                <TabShell plugins={plugins} />
              </div>
              {!showTabs && (
                <div
                  className="custom-scroll"
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: marketplaceMatch?.[1] ? 'hidden' : 'auto',
                  }}
                >
                  {renderNavigationPage()}
                </div>
              )}
            </>
          )}
        </Content>
      </Layout>
    </Layout>
  );
}

function ThemedApp() {
  const { isDark } = useTheme();

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: isDark ? '#4096ff' : '#0066cc',
          borderRadius: 6,
        },
      }}
    >
      <AntdApp>
        <TabProvider>
          <Shell />
        </TabProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

export default function App() {
  return (
    <AppProviders>
      <ThemedApp />
    </AppProviders>
  );
}
