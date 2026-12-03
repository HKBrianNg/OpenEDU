import React, { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { storage, STORAGE_KEYS } from '../utils/storage';
import { useTheme } from './ThemeContext';
import { useLocale } from './LocaleContext';
import type { Preferences } from './hooks/usePreferences';
import type { UserPreference } from './hooks/useAuth';
import { migrateGuestEvents } from '../pages/dashboard/mycalendar/api';

interface User {
  id: string;
  name?: string;
  email: string;
  nickname: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (token: string, user: User, preference?: UserPreference) => Promise<void>;
  logout: () => void;
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  isAuthenticated: false,
  login: async () => {},
  logout: () => {},
  updateUser: () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const parsed = storage.get<User>(STORAGE_KEYS.user);
    if (parsed && typeof parsed === 'object' && 'id' in parsed && 'email' in parsed) {
      return parsed;
    }
    storage.remove(STORAGE_KEYS.user);
    return null;
  });

  const [token, setToken] = useState<string | null>(() => {
    return storage.getRaw(STORAGE_KEYS.token);
  });

  const { theme, setTheme } = useTheme();
  const { locale, setLocale } = useLocale();

  // 清理用户级缓存
  const clearUserScopedCache = () => {
    storage.remove(STORAGE_KEYS.englishwordProgress);
    // 偏好缓存随用户走：登出清掉，下个 login 重新从 API 拿一次
    storage.remove(STORAGE_KEYS.preferences);
  };

  // 监听 token 过期事件（request.ts 401 触发）
  useEffect(() => {
    const onAuthExpired = () => {
      setToken(null);
      setUser(null);
      clearUserScopedCache();
      // 主进程的 admin IPC 会话同步失效
      void window.ipcRenderer.invoke('profile:logout');
    };
    window.addEventListener('auth:expired', onAuthExpired);
    return () => window.removeEventListener('auth:expired', onAuthExpired);
  }, []);

  // 刷新/重启后用本地 token + user id 恢复主进程会话；
  // 主进程会重新读档案确认 role，渲染层无法伪造 admin。
  useEffect(() => {
    const savedToken = storage.getRaw(STORAGE_KEYS.token);
    const savedUser = storage.get<User>(STORAGE_KEYS.user);
    if (savedToken && savedUser?.id) {
      void window.ipcRenderer.invoke('profile:restore-session', {
        token: savedToken,
        id: savedUser.id,
      });
    }
  }, []);

  const login = async (
    newToken: string,
    newUser: User,
    preference?: UserPreference,
  ) => {
    setToken(newToken);
    setUser(newUser);
    storage.setRaw(STORAGE_KEYS.token, newToken);
    storage.set(STORAGE_KEYS.user, newUser);

    // 本地用户档案里的 preference 是唯一来源；登录后同步主题/语言并写缓存。
    const language = preference?.language || locale;
    const themeValue: 'dark' | 'light' =
      preference?.theme === 'dark' || preference?.theme === 'light'
        ? preference.theme
        : theme === 'dark'
          ? 'dark'
          : 'light';
    setTheme(themeValue);
    if (language === 'en' || language === 'en-US') {
      setLocale('en');
    } else if (language === 'zh-TW') {
      setLocale('zh-TW');
    } else {
      setLocale('zh-CN');
    }

    const cached: Preferences = {
      theme: themeValue,
      language,
      notifications: {
        email: preference?.notifications?.email ?? false,
        push: preference?.notifications?.push ?? false,
        sms: preference?.notifications?.sms ?? false,
      },
      privacy: {
        profile_public: preference?.privacy?.profile_public ?? false,
        show_email: preference?.privacy?.show_email ?? false,
      },
    };
    storage.set(STORAGE_KEYS.preferences, cached);

    // 游客日程迁移到当前用户的本地日历 JSON（离线模式，不走 worker）
    await migrateGuestEvents();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    storage.remove(STORAGE_KEYS.token);
    storage.remove(STORAGE_KEYS.user);
    clearUserScopedCache();
    void window.ipcRenderer.invoke('profile:logout');
  };

  const updateUser = (patch: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      storage.set(STORAGE_KEYS.user, next);
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{ user, token, isAuthenticated: !!token, login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};