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

// ── Auth (platform shell demo) ──────────────────────────────────────────────

const USER_KEY = 'openedu-v2-user';
const TOKEN_KEY = 'openedu-v2-token';

export interface AuthUser {
  id: string;
  email: string;
  nickname: string;
  role: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  isAuthenticated: false,
  login: () => {},
  logout: () => {},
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

  const login = (email: string, _password: string) => {
    const nickname = email.split('@')[0] || 'User';
    const nextUser: AuthUser = {
      id: `local-${Date.now()}`,
      email,
      nickname,
      role: 'user',
    };
    const nextToken = `demo-${Date.now()}`;
    setUser(nextUser);
    setToken(nextToken);
    writeStored(USER_KEY, JSON.stringify(nextUser));
    writeStored(TOKEN_KEY, nextToken);
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    removeStored(USER_KEY);
    removeStored(TOKEN_KEY);
  };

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
