// desktop/src/store/hooks/useAuth.ts
import { useCallback, useRef, useState } from 'react';
import { useAuth } from '../AuthContext';

export interface AuthUser {
  id: string;
  name?: string;
  email: string;
  nickname: string;
  role: 'user' | 'admin' | string;
  status?: 'active' | 'pending' | 'disabled' | string;
  [k: string]: unknown;
}

export interface UserPreference {
  language: string;
  theme: string;
  notifications?: { email?: boolean; push?: boolean; sms?: boolean };
  privacy?: { profile_public?: boolean; show_email?: boolean };
}

// 登录（本地 UserProfile JSON，不经过 worker）
export function useLogin() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const login = useCallback(
    async (values: { email: string; password: string }): Promise<{
      ok: boolean;
      code?: string;
      message?: string;
      token?: string;
      user?: AuthUser;
      preference?: UserPreference;
    }> => {
      setLoading(true);
      setError(null);
      try {
        const res = (await window.ipcRenderer.invoke('profile:login', {
          identifier: values.email,
          password: values.password,
        })) as {
          ok: boolean;
          code?: string;
          message?: string;
          token?: string;
          user?: AuthUser;
          preference?: UserPreference;
        };
        if (res?.ok) {
          return {
            ok: true,
            token: res.token,
            user: res.user,
            preference: res.preference,
          };
        }
        setError(res?.code || 'loginFailed');
        return { ok: false, code: res?.code, message: res?.message };
      } catch (e) {
        const msg = (e as Error)?.message || 'localProfileError';
        setError(msg);
        return { ok: false, message: msg };
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { login, loading, error };
}

// 邮箱预检：查本地 UserProfile JSON
export function useEmailCheck() {
  const [checking, setChecking] = useState(false);
  const cacheRef = useRef(new Map<string, boolean>());

  const check = useCallback(async (email: string): Promise<boolean> => {
    if (cacheRef.current.has(email)) {
      return cacheRef.current.get(email)!;
    }
    setChecking(true);
    try {
      const res = (await window.ipcRenderer.invoke('profile:check-email', { email })) as {
        available?: boolean;
      };
      const available = res?.available !== false;
      cacheRef.current.set(email, available);
      return available;
    } catch {
      return true;
    } finally {
      setChecking(false);
    }
  }, []);

  return { check, checking };
}

// 昵称预检：查本地 UserProfile JSON
export function useNicknameCheck() {
  const [checking, setChecking] = useState(false);
  const cacheRef = useRef(new Map<string, boolean>());

  const check = useCallback(async (nickname: string): Promise<boolean> => {
    if (cacheRef.current.has(nickname)) {
      return cacheRef.current.get(nickname)!;
    }
    setChecking(true);
    try {
      const res = (await window.ipcRenderer.invoke('profile:check-nickname', { nickname })) as {
        available?: boolean;
      };
      const available = res?.available !== false;
      cacheRef.current.set(nickname, available);
      return available;
    } catch {
      return true;
    } finally {
      setChecking(false);
    }
  }, []);

  return { check, checking };
}

// 注册（本地创建 UserProfile JSON，不经过 worker）
export function useRegister() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const register = useCallback(
    async (values: { email: string; password: string; nickname: string }): Promise<{
      ok: boolean;
      message?: string;
      code?: string;
      user?: AuthUser;
      preference?: UserPreference;
    }> => {
      setLoading(true);
      setError(null);
      try {
        const res = (await window.ipcRenderer.invoke('profile:register', values)) as {
          ok: boolean;
          message?: string;
          code?: string;
          user?: AuthUser;
          preference?: UserPreference;
        };
        if (res?.ok) {
          return { ok: true, message: res.message, user: res.user, preference: res.preference };
        }
        setError(res?.code || 'registerFailed');
        return { ok: false, code: res?.code, message: res?.message };
      } catch (e) {
        const msg = (e as Error)?.message || 'localProfileError';
        setError(msg);
        return { ok: false, message: msg };
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { register, loading, error };
}

// 修改昵称
export function useUpdateNickname() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  const updateNickname = useCallback(
    async (nickname: string): Promise<{ ok: boolean; message?: string }> => {
      setLoading(true);
      setError(null);
      if (!user?.id) {
        setError('noUser');
        setLoading(false);
        return { ok: false, message: 'noUser' };
      }
      try {
        const res = (await window.ipcRenderer.invoke('profile:update-nickname', {
          id: user.id,
          nickname,
        })) as { ok?: boolean; code?: string; message?: string };
        if (res?.ok) {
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
        setLoading(false);
      }
    },
    [user?.id],
  );

  return { updateNickname, loading, error };
}

// 修改密码
export function useChangePassword() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  const changePassword = useCallback(
    async (values: { oldPassword: string; newPassword: string }): Promise<{
      ok: boolean;
      code?: string;
      message?: string;
    }> => {
      setLoading(true);
      setError(null);
      if (!user?.id) {
        setError('noUser');
        setLoading(false);
        return { ok: false, message: 'noUser' };
      }
      try {
        const res = (await window.ipcRenderer.invoke('profile:change-password', {
          id: user.id,
          oldPassword: values.oldPassword,
          newPassword: values.newPassword,
        })) as { ok?: boolean; code?: string; message?: string };
        if (res?.ok) {
          return { ok: true, message: res.message };
        }
        const msg = res?.code || 'updateFailed';
        setError(msg);
        return { ok: false, code: res?.code, message: msg };
      } catch (e) {
        const msg = (e as Error)?.message || 'localProfileError';
        setError(msg);
        return { ok: false, message: msg };
      } finally {
        setLoading(false);
      }
    },
    [user?.id],
  );

  return { changePassword, loading, error };
}
