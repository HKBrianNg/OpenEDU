import { useEffect, useState } from 'react';
import { App, Modal, Select, Switch, Tabs } from 'antd';
import { useAuth, useLocale, useTheme } from '../store/appContext';
import type { Locale } from '../i18n';

const PREF_KEY_PREFIX = 'openedu-v2-preferences';

interface Preferences {
  emailNotify: boolean;
  pushNotify: boolean;
  profilePublic: boolean;
  showEmail: boolean;
}

const DEFAULT_PREFS: Preferences = {
  emailNotify: true,
  pushNotify: true,
  profilePublic: false,
  showEmail: false,
};

function loadPreferences(key: string | null): Preferences {
  if (!key) return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Preferences>) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

interface PreferencesModalProps {
  open: boolean;
  onClose: () => void;
}

export function PreferencesModal({ open, onClose }: PreferencesModalProps) {
  const { t, locale, setLocale } = useLocale();
  const { isDark, setTheme } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const { message } = App.useApp();
  const prefKey = isAuthenticated && user ? `${PREF_KEY_PREFIX}:${user.email}` : null;
  const [prefs, setPrefs] = useState<Preferences>(() => loadPreferences(prefKey));

  useEffect(() => {
    if (open && prefKey) setPrefs(loadPreferences(prefKey));
  }, [open, prefKey]);

  useEffect(() => {
    if (!prefKey) onClose();
  }, [prefKey, onClose]);

  const patch = (next: Partial<Preferences>) => setPrefs((prev) => ({ ...prev, ...next }));

  const handleSave = () => {
    if (!prefKey) return;
    try {
      localStorage.setItem(prefKey, JSON.stringify(prefs));
      message.success(t('prefs.saved'));
      onClose();
    } catch {
      message.error(t('prefs.saved'));
    }
  };

  const items = [
    {
      key: 'appearance',
      label: t('prefs.appearance'),
      children: (
        <div style={{ display: 'grid', gap: 16, maxWidth: 320 }}>
          <div>
            <div style={{ marginBottom: 6 }}>{t('prefs.language')}</div>
            <Select<Locale>
              value={locale}
              onChange={setLocale}
              style={{ width: '100%' }}
              options={[
                { value: 'zh-CN', label: '简体中文' },
                { value: 'zh-TW', label: '繁體中文' },
                { value: 'en', label: 'English' },
              ]}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>{t('prefs.darkMode')}</span>
            <Switch checked={isDark} onChange={(checked) => setTheme(checked ? 'dark' : 'light')} />
          </div>
        </div>
      ),
    },
    {
      key: 'notifications',
      label: t('prefs.notifications'),
      children: (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('prefs.emailNotify')}</span>
            <Switch checked={prefs.emailNotify} onChange={(v) => patch({ emailNotify: v })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('prefs.pushNotify')}</span>
            <Switch checked={prefs.pushNotify} onChange={(v) => patch({ pushNotify: v })} />
          </div>
        </div>
      ),
    },
    {
      key: 'privacy',
      label: t('prefs.privacy'),
      children: (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('prefs.profilePublic')}</span>
            <Switch checked={prefs.profilePublic} onChange={(v) => patch({ profilePublic: v })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('prefs.showEmail')}</span>
            <Switch checked={prefs.showEmail} onChange={(v) => patch({ showEmail: v })} />
          </div>
        </div>
      ),
    },
  ];

  return (
    <Modal open={open && Boolean(prefKey)} onCancel={onClose} onOk={handleSave} okText={t('prefs.save')} cancelText={t('prefs.close')} width={560} destroyOnHidden>
      <Tabs items={items} />
    </Modal>
  );
}
