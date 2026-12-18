import { useEffect, useState } from 'react';
import { App, Button, Checkbox, Input, Modal, Space, Tabs, Tag, Typography } from 'antd';
import { FolderOpenOutlined, ReloadOutlined } from '@ant-design/icons';
import { systemConfigApi, type SystemConfigSource, type SystemConfigView } from '../platformApis';
import { checkPluginUpdates, type PluginUpdateInfo } from '../pluginLoader';
import { useLocale } from '../store/appContext';

const { Text, Paragraph } = Typography;

interface SystemConfigModalProps {
  open: boolean;
  onClose: () => void;
  onPluginUpdate: (ids: string[]) => Promise<void>;
}

function sourceLabel(source: SystemConfigSource, t: (key: string) => string): string {
  if (source === 'config') return t('systemConfig.sourceConfig');
  if (source === 'env') return t('systemConfig.sourceEnv');
  return t('systemConfig.sourceDefault');
}

export function SystemConfigModal({ open, onClose, onPluginUpdate }: SystemConfigModalProps) {
  const { t, locale } = useLocale();
  const { message, notification } = App.useApp();

  const [view, setView] = useState<SystemConfigView | null>(null);
  const [desktopOnly, setDesktopOnly] = useState(false);
  const [contentRoot, setContentRoot] = useState('');
  const [profileLocation, setProfileLocation] = useState('');
  const [saving, setSaving] = useState(false);

  const [updates, setUpdates] = useState<PluginUpdateInfo[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [updating, setUpdating] = useState(false);

  const loadConfig = async () => {
    const next = await systemConfigApi.get();
    if (!next) {
      setDesktopOnly(true);
      return;
    }
    setDesktopOnly(false);
    setView(next);
    setContentRoot(next.contentRoot);
    setProfileLocation(next.profileLocation);
  };

  useEffect(() => {
    if (!open) return;
    void loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = async (field: 'contentRoot' | 'profileLocation') => {
    const dir = await systemConfigApi.pickDirectory();
    if (!dir) return;
    if (field === 'contentRoot') setContentRoot(dir);
    else setProfileLocation(dir);
  };

  const save = async (reset = false) => {
    setSaving(true);
    try {
      const next = await systemConfigApi.set({
        contentRoot: reset ? '' : contentRoot.trim(),
        profileLocation: reset ? '' : profileLocation.trim(),
      });
      setView(next);
      setContentRoot(next.contentRoot);
      setProfileLocation(next.profileLocation);
      message.success(t('systemConfig.saved'));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('systemConfig.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const check = async () => {
    setChecking(true);
    try {
      const found = await checkPluginUpdates(locale);
      setUpdates(found);
      setSelected(found.map((item) => item.id));
      setChecked(true);
      if (found.length > 0) {
        notification.info({
          key: 'openedu-plugin-updates',
          title: t('systemConfig.updatesFound'),
          description: `${found.length} · ${t('systemConfig.updatesHint')}`,
          duration: 4.5,
        });
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('systemConfig.checkFailed'));
    } finally {
      setChecking(false);
    }
  };

  const confirmDownload = async () => {
    if (selected.length === 0 || updating) return;
    setUpdating(true);
    try {
      await onPluginUpdate(selected);
      message.success(t('systemConfig.updateDone'));
      const found = await checkPluginUpdates(locale);
      setUpdates(found);
      setSelected(found.map((item) => item.id));
    } finally {
      setUpdating(false);
    }
  };

  const pathsTab = (
    <div style={{ display: 'grid', gap: 18, maxWidth: 680 }}>
      {desktopOnly ? (
        <Paragraph type="secondary">{t('systemConfig.desktopOnly')}</Paragraph>
      ) : (
        <>
          {(
            [
              {
                field: 'contentRoot' as const,
                label: t('systemConfig.contentRoot'),
                value: contentRoot,
                set: setContentRoot,
                source: view?.contentRootSource ?? 'default',
              },
              {
                field: 'profileLocation' as const,
                label: t('systemConfig.profileLocation'),
                value: profileLocation,
                set: setProfileLocation,
                source: view?.profileLocationSource ?? 'default',
              },
            ]
          ).map((item) => (
            <div key={item.field}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Text strong>{item.label}</Text>
                <Tag>{sourceLabel(item.source, t)}</Tag>
              </div>
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  value={item.value}
                  onChange={(event) => item.set(event.target.value)}
                  placeholder={item.label}
                />
                <Button icon={<FolderOpenOutlined />} onClick={() => void pick(item.field)}>
                  {t('systemConfig.browse')}
                </Button>
              </Space.Compact>
            </div>
          ))}
          <Paragraph type="secondary" style={{ fontSize: 12, margin: 0 }}>
            {t('systemConfig.pathHint')}
          </Paragraph>
          <Space>
            <Button type="primary" loading={saving} onClick={() => void save()}>
              {t('systemConfig.save')}
            </Button>
            <Button loading={saving} onClick={() => void save(true)}>
              {t('systemConfig.reset')}
            </Button>
          </Space>
        </>
      )}
    </div>
  );

  const updatesTab = (
    <div style={{ display: 'grid', gap: 14 }}>
      <Space wrap>
        <Button icon={<ReloadOutlined />} loading={checking} onClick={() => void check()}>
          {t('systemConfig.checkUpdates')}
        </Button>
        <Button
          type="primary"
          loading={updating}
          disabled={selected.length === 0}
          onClick={() => void confirmDownload()}
        >
          {t('systemConfig.confirmDownload')}
          {selected.length > 0 ? ` (${selected.length})` : ''}
        </Button>
      </Space>

      {updates.length > 0 ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {updates.map((item) => (
            <label
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 10px',
                border: '1px solid #e5e7eb',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              <Checkbox
                checked={selected.includes(item.id)}
                disabled={updating}
                onChange={(event) =>
                  setSelected((current) =>
                    event.target.checked
                      ? [...current, item.id]
                      : current.filter((id) => id !== item.id),
                  )
                }
              />
              <span style={{ flex: 1, minWidth: 0 }}>
                <Text strong>{item.name}</Text>
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                  {item.id}
                </Text>
              </span>
              <Tag color="blue">
                v{item.installedVersion} → v{item.latestVersion}
              </Tag>
            </label>
          ))}
          <Paragraph type="secondary" style={{ fontSize: 12, margin: 0 }}>
            {t('systemConfig.updatesHint')}
          </Paragraph>
        </div>
      ) : (
        <Paragraph type="secondary" style={{ margin: 0 }}>
          {checked ? t('systemConfig.noUpdates') : t('systemConfig.updatesHint')}
        </Paragraph>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      title={t('systemConfig.title')}
      destroyOnHidden
    >
      <Tabs
        items={[
          { key: 'paths', label: t('systemConfig.paths'), children: pathsTab },
          { key: 'updates', label: t('systemConfig.updates'), children: updatesTab },
        ]}
      />
    </Modal>
  );
}
