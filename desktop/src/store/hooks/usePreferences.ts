import { useCallback, useEffect, useState } from 'react';
import { storage, STORAGE_KEYS } from '../../utils/storage';
import { useAuth } from '../AuthContext';
import type { UserPreference } from './useAuth';

export interface Preferences {
  theme: string;
  language: string;
  notifications: { email: boolean; push: boolean; sms: boolean };
  privacy: { profile_public: boolean; show_email: boolean };
}

export interface UsePreferencesOptions {
  autoLoad?: boolean;
}

export interface RefreshResult {
  ok: boolean;
  data?: Preferences;
  message?: string;
}

const DEFAULT_PREFERENCES: Preferences = {
  theme: 'light',
  language: 'zh-CN',
  notifications: { email: false, push: false, sms: false },
  privacy: { profile_public: false, show_email: false },
};

// ─── localStorage 缓存：登录时写入，之后优先走缓存 ───

function readCache(): Preferences | null {
  return storage.get<Preferences>(STORAGE_KEYS.preferences);
}

function writeCache(value: Preferences | null) {
  if (value == null) {
    storage.remove(STORAGE_KEYS.preferences);
  } else {
    storage.set(STORAGE_KEYS.preferences, value);
  }
}

function withDefaults(value?: Partial<UserPreference> | null): Preferences {
  const theme = value?.theme === 'dark' || value?.theme === 'light' ? value.theme : 'light';
  const language = value?.language || 'zh-CN';
  return {
    theme,
    language,
    notifications: {
      ...DEFAULT_PREFERENCES.notifications,
      ...(value?.notifications || {}),
    },
    privacy: {
      ...DEFAULT_PREFERENCES.privacy,
      ...(value?.privacy || {}),
    },
  };
}

// 模块级并发去重：StrictMode 下两个组件同时 refresh 只读一次 JSON。
let inflightFetch: Promise<RefreshResult> | null = null;
let inflightUserId: string | null = null;

async function fetchOnce(id: string): Promise<RefreshResult> {
  try {
    const res = (await window.ipcRenderer.invoke('profile:load-preference', { id })) as {
      ok?: boolean;
      code?: string;
      data?: UserPreference;
    };
    if (res?.ok && res.data) {
      const next = withDefaults(res.data);
      writeCache(next);
      return { ok: true, data: next };
    }
    return { ok: false, message: res?.code || 'fetchFailed' };
  } catch (e) {
    return { ok: false, message: (e as Error)?.message || 'localProfileError' };
  } finally {
    inflightFetch = null;
    inflightUserId = null;
  }
}

export function usePreferences(options: UsePreferencesOptions = {}) {
  const { autoLoad = true } = options;
  const { user, isAuthenticated } = useAuth();
  const [data, setData] = useState<Preferences | null>(() => readCache());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async (force = false): Promise<RefreshResult> => {
      if (!force) {
        const cached = readCache();
        if (cached) {
          setData(cached);
          return { ok: true, data: cached };
        }
      }
      if (!user?.id) {
        return { ok: false, message: 'noUser' };
      }

      setLoading(true);
      setError(null);
      if (!inflightFetch || inflightUserId !== user.id) {
        inflightUserId = user.id;
        inflightFetch = fetchOnce(user.id);
      }
      try {
        const result = await inflightFetch;
        if (result.ok && result.data) {
          setData(result.data);
        } else if (!result.ok) {
          setError(result.message || 'fetchFailed');
        }
        return result;
      } finally {
        setLoading(false);
      }
    },
    [user?.id],
  );

  const save = useCallback(
    async (values: Preferences): Promise<{ ok: boolean; message?: string }> => {
      if (!user?.id) {
        return { ok: false, message: 'noUser' };
      }
      setSaving(true);
      setError(null);
      try {
        const res = (await window.ipcRenderer.invoke('profile:save-preference', {
          id: user.id,
          preference: {
            language: values.language,
            theme: values.theme,
            notifications: values.notifications,
            privacy: values.privacy,
          },
        })) as { ok?: boolean; code?: string; message?: string };
        if (res?.ok) {
          setData(values);
          writeCache(values);
          return { ok: true, message: res.message };
        }
        const msg = res?.code || 'updateFailed';
        setError(msg);
        return { ok: false, message: msg };
      } catch (e) {
        const msg = (e as Error)?.message || 'localProfileError';
        setError(msg);
        return { ok: false, message: msg };
      } finally {
        setSaving(false);
      }
    },
    [user?.id],
  );

  useEffect(() => {
    // 登录后从当前用户 JSON 读取；缓存存在时 refresh 直接复用。
    if (autoLoad && isAuthenticated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      refresh();
    }
  }, [refresh, autoLoad, isAuthenticated]);

  return { data, loading, saving, error, refresh, save };
}
