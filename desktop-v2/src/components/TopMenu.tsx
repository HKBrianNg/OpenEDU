import { useState } from 'react';
import { App, Button, Dropdown, Layout, Menu, Space } from 'antd';
import type { MenuProps } from 'antd';
import {
  GlobalOutlined,
  LoginOutlined,
  LogoutOutlined,
  MoonOutlined,
  SettingOutlined,
  SunOutlined,
  ToolOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import type { PluginMenuEntry } from '../../../desktop-v2-plugin/shared/pluginTypes';
import { isAdminRoute, isAdminSession } from '../adminAccess';
import { useAuth, useLocale, useTheme } from '../store/appContext';
import { LoginModal } from './LoginModal';
import { PreferencesModal } from './PreferencesModal';
import { SystemConfigModal } from './SystemConfigModal';
import { UserAdminModal } from './UserAdminModal';
import packageJson from '../../package.json';

type AntdMenuItem = NonNullable<MenuProps['items']>[number];

interface TopMenuProps {
  currentRoute: string;
  pluginMenus: PluginMenuEntry[];
  onHome: () => void;
  onNavigate: (route: string) => void;
  onPluginUpdate: (ids: string[]) => Promise<void>;
}

const { Header } = Layout;
const APP_VERSION = packageJson.version;

function buildPluginMenuItems(menus: PluginMenuEntry[]): MenuProps['items'] {
  const roots: AntdMenuItem[] = [];
  const byId = new Map<string, AntdMenuItem>();
  const children: Array<{ parentId: string; item: AntdMenuItem }> = [];

  menus.forEach((menu) => {
    const item: AntdMenuItem = {
      key: menu.route,
      label: menu.label,
      icon: menu.icon,
    };
    byId.set(menu.id, item);
    if (menu.parentId) children.push({ parentId: menu.parentId, item });
    else roots.push(item);
  });

  children.forEach(({ parentId, item }) => {
    const parent = byId.get(parentId);
    if (parent && 'children' in parent && Array.isArray(parent.children)) {
      parent.children.push(item);
    } else {
      roots.push(item);
    }
  });

  return roots;
}

export function TopMenu({
  currentRoute,
  pluginMenus,
  onHome,
  onNavigate,
  onPluginUpdate,
}: TopMenuProps) {
  const { t, setLocale } = useLocale();
  const { isDark, toggleTheme } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();
  const { message } = App.useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const [prefOpen, setPrefOpen] = useState(false);
  const [userAdminOpen, setUserAdminOpen] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const isAdmin = isAdminSession(user, isAuthenticated);
  const visiblePluginMenus = pluginMenus.filter(
    (menu) => isAdmin || !isAdminRoute(menu.route),
  );

  const navItems: MenuProps['items'] = [
    { key: '/', label: t('shell.home') },
    ...(buildPluginMenuItems(visiblePluginMenus) ?? []),
  ];

  const settingItems: MenuProps['items'] = [
    {
      key: 'system',
      icon: <ToolOutlined />,
      label: t('systemConfig.title'),
      onClick: () => setSystemOpen(true),
    },
    {
      key: 'language',
      icon: <GlobalOutlined />,
      label: t('shell.language'),
      children: [
        { key: 'lang-zh-CN', label: '简体中文', onClick: () => setLocale('zh-CN') },
        { key: 'lang-zh-TW', label: '繁體中文', onClick: () => setLocale('zh-TW') },
        { key: 'lang-en', label: 'English', onClick: () => setLocale('en') },
      ],
    },
    {
      key: 'theme',
      icon: isDark ? <SunOutlined /> : <MoonOutlined />,
      label: isDark ? t('shell.light') : t('shell.dark'),
      onClick: toggleTheme,
    },
  ];

  const userItems: MenuProps['items'] = [
    {
      key: 'account',
      icon: <UserOutlined />,
      label: user ? user.nickname || user.email : t('shell.account'),
      disabled: true,
    },
    { type: 'divider' },
    {
      key: 'preferences',
      icon: <SettingOutlined />,
      label: t('shell.preferences'),
      onClick: () => setPrefOpen(true),
    },
    ...(isAdmin
      ? [
          {
            key: 'users',
            icon: <TeamOutlined />,
            label: t('userAdmin.title'),
            onClick: () => setUserAdminOpen(true),
          },
        ]
      : []),
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: t('shell.logout'),
      onClick: () => {
        logout();
        setPrefOpen(false);
        setUserAdminOpen(false);
        message.success(t('shell.logout'));
        onHome();
      },
    },
  ];

  return (
    <Header
      style={{
        height: 64,
        padding: '0 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        background: isDark ? '#1c2026' : '#e6f7ff',
        boxShadow: isDark ? '0 1px 4px #0006' : '0 1px 4px #0066cc1f',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', whiteSpace: 'nowrap' }}>
        <span style={{ fontSize: 22, fontWeight: 700, color: isDark ? '#4096ff' : '#0066cc' }}>
          OpenEDU
        </span>
        <span
          style={{
            marginLeft: 4,
            fontSize: 10,
            color: isDark ? '#82a9d8' : '#5088c2',
          }}
        >
          v{APP_VERSION}
        </span>
      </div>

      <Menu
        className="core-menu"
        mode="horizontal"
        theme={isDark ? 'dark' : 'light'}
        selectedKeys={[currentRoute]}
        items={navItems}
        onClick={({ key }) => (key === '/' ? onHome() : onNavigate(key))}
        style={{ flex: 1, minWidth: 0, background: 'transparent', borderBottom: 'none', fontSize: 13 }}
      />

      <Space size={10}>
        {isAuthenticated && user ? (
          <Dropdown menu={{ items: userItems }} trigger={['click']}>
            <Button
              type="text"
              icon={<UserOutlined />}
              title={user.nickname || user.email}
              style={{ color: isDark ? '#e5e7eb' : '#1f2937' }}
            />
          </Dropdown>
        ) : (
          <Button type="text" icon={<LoginOutlined />} onClick={() => setLoginOpen(true)}>
            {t('shell.login')}
          </Button>
        )}

        <Dropdown menu={{ items: settingItems }} trigger={['click']}>
          <SettingOutlined
            style={{ fontSize: 18, cursor: 'pointer', color: isDark ? '#e5e7eb' : '#374151' }}
          />
        </Dropdown>
      </Space>

      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
      <PreferencesModal open={prefOpen} onClose={() => setPrefOpen(false)} />
      <UserAdminModal open={userAdminOpen} onClose={() => setUserAdminOpen(false)} />
      <SystemConfigModal
        open={systemOpen}
        onClose={() => setSystemOpen(false)}
        onPluginUpdate={onPluginUpdate}
      />
    </Header>
  );
}
