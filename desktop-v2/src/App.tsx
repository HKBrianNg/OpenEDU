import { useEffect, useState } from 'react';
import { Alert, App as AntdApp, ConfigProvider, Layout, Progress, Spin, theme } from 'antd';
import { isAdminRoute, isAdminSession } from './adminAccess';
import { TopMenu } from './components/TopMenu';
import { TabShell } from './layouts/TabShell';
import { HomePage } from './pages/HomePage';
import { MarketplacePage } from './pages/MarketplacePage';
import {
  loadPlugins,
  type LoadedPlugins,
  type PluginDownloadProgress,
} from './pluginLoader';
import {
  AppProviders,
  pluginSubscriptionKey,
  useAuth,
  useLocale,
  useSubscriptions,
  useTheme,
} from './store/appContext';
import { isTabRoute, normalizeRoute, TabProvider, useTabs } from './store/tabContext';
import './styles.css';

const { Content } = Layout;

type PluginAction = 'install' | 'uninstall' | 'enable' | 'disable';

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
  const { unsubscribe } = useSubscriptions();
  const [plugins, setPlugins] = useState<LoadedPlugins | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  const handlePluginAction = async (id: string, action: PluginAction) => {
    if (!plugins) return;

    const affectedRoutes =
      action === 'uninstall' || action === 'disable' ? pluginTabRoutes(id, plugins) : [];
    const otherActions = {
      uninstall: plugins.uninstallPlugin,
      enable: plugins.enablePlugin,
      disable: plugins.disablePlugin,
    };
    const successKey = {
      install: 'shell.installSuccess',
      uninstall: 'shell.uninstallSuccess',
      enable: 'shell.enableSuccess',
      disable: 'shell.disableSuccess',
    }[action];
    const progressKey = action === 'install' ? `plugin-install-${id}` : undefined;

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
          : await otherActions[action](id);
      setPlugins(next);
      if (action === 'uninstall') unsubscribe(pluginSubscriptionKey(id));
      if (affectedRoutes.length > 0) closeTabs(affectedRoutes);

      if (progressKey) {
        notification.success({
          key: progressKey,
          title: `${t(successKey)}: ${id}`,
          description: t('shell.downloadComplete'),
          duration: 2.5,
        });
      } else {
        message.success(`${t(successKey)}: ${id}`);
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

  const renderNavigationPage = () => {
    if (deniedAdminRoute) {
      return <HomePage onNavigate={navigate} />;
    }
    if (marketplaceMatch) {
      return (
        <MarketplacePage
          pluginStates={plugins?.pluginStates ?? []}
          selectedId={marketplaceMatch[1] ?? null}
          onNavigate={navigate}
          onInstall={(id) => void handlePluginAction(id, 'install')}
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
