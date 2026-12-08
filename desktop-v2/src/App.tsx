import { useEffect, useRef, useState } from 'react';
import { Alert, App as AntdApp, ConfigProvider, Layout, Spin, theme } from 'antd';
import { TopMenu } from './components/TopMenu';
import { HomePage } from './pages/HomePage';
import { MarketplacePage } from './pages/MarketplacePage';
import { loadPlugins, type LoadedPlugins } from './pluginLoader';
import { AppProviders, useLocale, useTheme } from './store/appContext';
import './styles.css';

const { Content } = Layout;

type PluginAction = 'install' | 'uninstall' | 'enable' | 'disable';

function Shell() {
  const { isDark } = useTheme();
  const { t } = useLocale();
  const { message } = AntdApp.useApp();
  const tRef = useRef(t);
  const [currentRoute, setCurrentRoute] = useState('/');
  const [plugins, setPlugins] = useState<LoadedPlugins | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    loadPlugins((key) => tRef.current(key))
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
  }, []);

  const activeRoute = plugins?.routes.find((route) => route.path === currentRoute);
  const RouteComponent = activeRoute?.component;
  const marketplaceMatch = currentRoute.match(/^\/marketplace(?:\/([^/]+))?$/);

  const handlePluginAction = async (id: string, action: PluginAction) => {
    if (!plugins) return;

    const actions = {
      install: plugins.installPlugin,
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

    try {
      const next = await actions[action](id);
      setPlugins(next);
      if (
        currentRoute !== '/' &&
        !currentRoute.startsWith('/marketplace') &&
        !next.routes.some((route) => route.path === currentRoute)
      ) {
        setCurrentRoute('/');
      }
      message.success(`${t(successKey)}: ${id}`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Layout style={{ height: '100vh', background: isDark ? '#121417' : '#f7f8fa' }}>
      <TopMenu
        currentRoute={currentRoute}
        pluginMenus={plugins?.menus ?? []}
        onHome={() => setCurrentRoute('/')}
        onNavigate={setCurrentRoute}
      />
      <Content
        style={{
          padding: '16px 24px',
          overflowY: 'auto',
          color: isDark ? '#e5e7eb' : '#1f2937',
        }}
      >
        {loadError && (
          <Alert
            type="error"
            showIcon
            title={t('shell.pluginLoadFailed')}
            description={loadError}
            style={{ marginBottom: 16 }}
          />
        )}
        {!plugins && !loadError ? (
          <div style={{ textAlign: 'center', padding: 64 }}>
            <Spin />
          </div>
        ) : marketplaceMatch ? (
          <MarketplacePage
            pluginStates={plugins?.pluginStates ?? []}
            selectedId={marketplaceMatch[1] ?? null}
            onNavigate={setCurrentRoute}
            onInstall={(id) => void handlePluginAction(id, 'install')}
            onUninstall={(id) => void handlePluginAction(id, 'uninstall')}
            onEnable={(id) => void handlePluginAction(id, 'enable')}
            onDisable={(id) => void handlePluginAction(id, 'disable')}
          />
        ) : RouteComponent && plugins ? (
          <RouteComponent ctx={plugins.ctx} navigate={setCurrentRoute} />
        ) : (
          <HomePage onNavigate={setCurrentRoute} />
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
        <Shell />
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
