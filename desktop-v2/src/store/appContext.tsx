import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { translate, type Locale } from '../i18n';

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function removeStored(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

// ── Locale ──────────────────────────────────────────────────────────────────

const LOCALE_KEY = 'openedu-v2-locale';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh-CN',
  setLocale: () => {},
  t: (key) => translate('zh-CN', key),
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = readStored(LOCALE_KEY);
    return saved === 'zh-TW' || saved === 'en' ? saved : 'zh-CN';
  });

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    writeStored(LOCALE_KEY, next);
  };

  const t = useCallback((key: string) => translate(locale, key), [locale]);

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

// ── Theme ───────────────────────────────────────────────────────────────────

export type ThemeMode = 'light' | 'dark';
const THEME_KEY = 'openedu-v2-theme';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  isDark: false,
  setTheme: () => {},
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    readStored(THEME_KEY) === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    writeStored(THEME_KEY, theme);
  }, [theme]);

  const setTheme = (next: ThemeMode) => setThemeState(next);
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider
      value={{ theme, isDark: theme === 'dark', setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

// ── Auth (local UserProfile JSON via IPC / dev API) ─────────────────────────

const USER_KEY = 'openedu-v2-user';
const TOKEN_KEY = 'openedu-v2-token';

export interface AuthUser {
  id: string;
  email: string;
  nickname: string;
  role: string;
}

interface LoginResult {
  ok: boolean;
  code?: string;
  message?: string;
  token?: string;
  user?: AuthUser;
}

interface RestoreSessionResult {
  ok: boolean;
  code?: string;
  role?: string;
  user?: AuthUser;
}

type IpcBridge = {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
};

async function invokeProfile<T>(channel: string, payload: Record<string, unknown>): Promise<T> {
  const bridge = (window as Window & { ipcRenderer?: IpcBridge }).ipcRenderer;
  if (bridge) return (await bridge.invoke(channel, payload)) as T;

  const route = `/api/profile/${channel.replace('profile:', '')}`;
  const response = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  isAuthenticated: false,
  login: async () => ({ ok: false }),
  logout: async () => {},
});

function loadUser(): AuthUser | null {
  const raw = readStored(USER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AuthUser;
    return parsed && typeof parsed.email === 'string' ? parsed : null;
  } catch {
    removeStored(USER_KEY);
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => loadUser());
  const [token, setToken] = useState<string | null>(() => readStored(TOKEN_KEY));

  const applySession = useCallback((nextToken: string, nextUser: AuthUser) => {
    setUser(nextUser);
    setToken(nextToken);
    writeStored(USER_KEY, JSON.stringify(nextUser));
    writeStored(TOKEN_KEY, nextToken);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setToken(null);
    removeStored(USER_KEY);
    removeStored(TOKEN_KEY);
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      try {
        const result = await invokeProfile<LoginResult>('profile:login', {
          identifier: email,
          password,
        });
        if (result.ok && result.token && result.user) {
          applySession(result.token, result.user);
          return { ok: true, token: result.token, user: result.user };
        }
        return { ok: false, code: result.code, message: result.message };
      } catch (error) {
        return { ok: false, message: (error as Error)?.message || 'unavailable' };
      }
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await invokeProfile<{ ok: boolean }>('profile:logout', {});
    } finally {
      clearSession();
    }
  }, [clearSession]);

  useEffect(() => {
    const savedToken = token;
    const savedUser = user;
    if (!savedToken || !savedUser) return;
    let cancelled = false;
    void invokeProfile<RestoreSessionResult>('profile:restore-session', {
      token: savedToken,
      id: savedUser.id,
    })
      .then((result) => {
        if (cancelled) return;
        if (result.ok && result.user) applySession(savedToken, result.user);
        else if (!result.ok) clearSession();
      })
      .catch(() => {
        // 离线时保留缓存会话，避免本地档案暂时不可用时把用户踢出。
      });
    return () => {
      cancelled = true;
    };
    // 只在首次挂载时恢复会话。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, token, isAuthenticated: Boolean(token && user), login, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

// ── Subscription (platform demo) ────────────────────────────────────────────

const SUBSCRIPTIONS_KEY = 'openedu-v2-subscriptions';

/** 每个插件独立订阅；卸载插件时会撤销这个 key。 */
export function pluginSubscriptionKey(pluginId: string): string {
  return `plugin:${pluginId}`;
}

interface SubscriptionContextValue {
  entitlements: string[];
  hasEntitlement: (key?: string) => boolean;
  subscribe: (key: string) => void;
  unsubscribe: (key: string) => void;
}

const SubscriptionContext = createContext<SubscriptionContextValue>({
  entitlements: [],
  hasEntitlement: () => false,
  subscribe: () => {},
  unsubscribe: () => {},
});

function readSubscriptions(): string[] {
  const raw = readStored(SUBSCRIPTIONS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    removeStored(SUBSCRIPTIONS_KEY);
    return [];
  }
}

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const [entitlements, setEntitlements] = useState<string[]>(() => readSubscriptions());

  const updateEntitlements = (updater: (current: string[]) => string[]) => {
    setEntitlements((current) => {
      const next = updater(current);
      writeStored(SUBSCRIPTIONS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const subscribe = (key: string) => {
    if (!key) return;
    updateEntitlements((current) => (current.includes(key) ? current : [...current, key]));
  };

  const unsubscribe = (key: string) => {
    updateEntitlements((current) => current.filter((item) => item !== key));
  };

  const hasEntitlement = (key?: string) => Boolean(key && entitlements.includes(key));

  return (
    <SubscriptionContext.Provider
      value={{ entitlements, hasEntitlement, subscribe, unsubscribe }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscriptions(): SubscriptionContextValue {
  return useContext(SubscriptionContext);
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <ThemeProvider>
        <AuthProvider>
          <SubscriptionProvider>{children}</SubscriptionProvider>
        </AuthProvider>
      </ThemeProvider>
    </LocaleProvider>
  );
}
