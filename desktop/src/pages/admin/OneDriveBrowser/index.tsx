// desktop/src/pages/admin/OneDriveBrowser/index.tsx
// Desktop 后台 OneDrive 本地同步目录浏览器（只读）。
// 只通过 IPC 访问 ONEDRIVE_ROOT 内的文件，不直连云端，也不写文件。

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { Alert, Button, Empty, Image, Input, Modal, Spin, Typography, message } from 'antd';
import { useLocale } from '../../../store/LocaleContext';

const { Title, Paragraph } = Typography;

interface DriveEntry {
  name: string;
  relPath: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

interface DriveStatus {
  ok?: boolean;
  root?: string;
  exists?: boolean;
  code?: string;
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'];

function isImageName(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXT.includes(ext);
}

function iconFor(entry: DriveEntry): string {
  if (entry.isDirectory) return '📁';
  if (isImageName(entry.name)) return '🖼️';
  if (/\.(mp3|wav|m4a|flac|ogg)$/i.test(entry.name)) return '🎵';
  if (/\.(mp4|mov|avi|mkv|webm)$/i.test(entry.name)) return '🎬';
  if (/\.(txt|md|docx?|pdf|xlsx?|pptx?)$/i.test(entry.name)) return '📄';
  return '📎';
}

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatTime(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return '—';
  }
}

export function OneDriveBrowser() {
  const { t } = useLocale();
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [relPath, setRelPath] = useState('');
  const [entries, setEntries] = useState<DriveEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<{ entry: DriveEntry; dataUrl: string } | null>(null);

  const loadDir = useCallback(async (target = relPath) => {
    setLoading(true);
    setError(null);
    try {
      const res = (await window.ipcRenderer.invoke('onedrive:list', {
        relPath: target,
      })) as { ok?: boolean; code?: string; error?: string; entries?: DriveEntry[] };
      if (!res?.ok) {
        setEntries([]);
        setError(res?.error || res?.code || 'UNKNOWN');
        return;
      }
      setEntries(res.entries || []);
    } catch (e) {
      setEntries([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [relPath]);

  const loadStatus = useCallback(async () => {
    try {
      const res = (await window.ipcRenderer.invoke('onedrive:status')) as DriveStatus;
      setStatus(res);
    } catch (e) {
      setStatus({ ok: false, code: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    void loadDir();
  }, [loadDir]);

  const parts = useMemo(() => relPath.split('/').filter(Boolean), [relPath]);
  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => entry.name.toLowerCase().includes(q));
  }, [entries, query]);

  const goUp = () => {
    setPreview(null);
    setRelPath(parts.slice(0, -1).join('/'));
  };

  const openEntry = useCallback(
    async (entry: DriveEntry, reveal = false) => {
      const res = (await window.ipcRenderer.invoke('onedrive:open', {
        relPath: entry.relPath,
        reveal,
      })) as { ok?: boolean; code?: string; error?: string };
      if (!res?.ok) {
        message.error(`${t('admin.oneDrive.openFailed')}: ${res?.error || res?.code || 'UNKNOWN'}`);
      }
    },
    [t],
  );

  const previewImage = useCallback(
    async (entry: DriveEntry) => {
      const res = (await window.ipcRenderer.invoke('onedrive:read-image', {
        relPath: entry.relPath,
      })) as { ok?: boolean; dataUrl?: string; code?: string; error?: string };
      if (!res?.ok || !res.dataUrl) {
        message.error(`${t('admin.oneDrive.readFailed')}: ${res?.error || res?.code || 'UNKNOWN'}`);
        return;
      }
      setPreview({ entry, dataUrl: res.dataUrl });
    },
    [t],
  );

  const activate = useCallback(
    (entry: DriveEntry) => {
      if (entry.isDirectory) {
        setRelPath(entry.relPath);
      } else if (isImageName(entry.name)) {
        void previewImage(entry);
      } else {
        void openEntry(entry);
      }
    },
    [openEntry, previewImage],
  );

  const pickRoot = async () => {
    const res = (await window.ipcRenderer.invoke('onedrive:pick-root')) as {
      ok?: boolean;
      code?: string;
    };
    if (!res?.ok) return;
    message.success(t('admin.oneDrive.rootChanged'));
    await loadStatus();
    setRelPath('');
    await loadDir('');
  };

  const stop = (e: MouseEvent<HTMLElement>) => e.stopPropagation();

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '8px 16px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title level={3} style={{ margin: 0 }}>
          {t('admin.oneDrive.title')}
        </Title>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button size="small" onClick={() => void pickRoot()}>
            📁 {t('admin.oneDrive.chooseRoot')}
          </Button>
          <Button size="small" loading={loading} onClick={() => void loadDir()}>
            🔄 {t('admin.oneDrive.refresh')}
          </Button>
        </div>
      </div>

      <Paragraph type="secondary" style={{ margin: '8px 0 4px', wordBreak: 'break-all' }}>
        {t('admin.oneDrive.root')}: {status?.root || '—'}
      </Paragraph>

      {status?.ok && !status.exists && (
        <Alert type="warning" showIcon message={t('admin.oneDrive.rootInvalid')} />
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          margin: '12px 0',
        }}
      >
        <Button type="link" size="small" onClick={() => setRelPath('')} style={{ padding: 0 }}>
          OneDrive
        </Button>
        {parts.map((part, i) => (
          <span key={`${part}-${i}`}>
            <span style={{ color: '#bbb' }}> / </span>
            <Button
              type="link"
              size="small"
              onClick={() => setRelPath(parts.slice(0, i + 1).join('/'))}
              style={{ padding: 0 }}
            >
              {part}
            </Button>
          </span>
        ))}
        {relPath && (
          <Button type="link" size="small" onClick={goUp} style={{ marginLeft: 8 }}>
            ← {t('admin.oneDrive.back')}
          </Button>
        )}
      </div>

      <Input.Search
        allowClear
        placeholder={t('admin.oneDrive.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ maxWidth: 420, marginBottom: 16 }}
      />

      {loading && (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin size="large" />
        </div>
      )}

      {!loading && error && (
        <Alert type="error" showIcon message={t('admin.oneDrive.loadFailed')} description={error} />
      )}

      {!loading && !error && filteredEntries.length === 0 && (
        <Empty description={t('admin.oneDrive.empty')} />
      )}

      {!loading && !error && filteredEntries.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          {filteredEntries.map((entry) => (
            <div
              key={entry.relPath}
              role="button"
              tabIndex={0}
              onClick={() => activate(entry)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  activate(entry);
                }
              }}
              style={{
                border: '1px solid #f0f0f0',
                borderRadius: 12,
                background: '#fff',
                padding: 14,
                cursor: 'pointer',
                transition: 'box-shadow 0.18s ease, transform 0.18s ease',
              }}
            >
              <div style={{ fontSize: 34, marginBottom: 8 }}>{iconFor(entry)}</div>
              <div style={{ fontWeight: 600, wordBreak: 'break-all', lineHeight: 1.4 }}>
                {entry.name}
              </div>
              <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>
                {entry.isDirectory
                  ? t('admin.oneDrive.folder')
                  : `${t('admin.oneDrive.file')} · ${formatSize(entry.size)}`}
                {' · '}
                {formatTime(entry.mtime)}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <Button
                  size="small"
                  onClick={(e) => {
                    stop(e);
                    activate(entry);
                  }}
                >
                  {entry.isDirectory
                    ? t('admin.oneDrive.openExternal')
                    : isImageName(entry.name)
                      ? t('admin.oneDrive.preview')
                      : t('admin.oneDrive.openExternal')}
                </Button>
                <Button
                  size="small"
                  onClick={(e) => {
                    stop(e);
                    void openEntry(entry, true);
                  }}
                >
                  {t('admin.oneDrive.reveal')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={preview !== null}
        onCancel={() => setPreview(null)}
        footer={null}
        width="min(900px, 94vw)"
        centered
        destroyOnHidden
        title={preview?.entry.name}
      >
        {preview && (
          <>
            <div style={{ textAlign: 'center', background: '#fafafa', borderRadius: 12, padding: 12 }}>
              <Image
                src={preview.dataUrl}
                alt={preview.entry.name}
                style={{ maxHeight: '68vh', objectFit: 'contain' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <Button onClick={() => void openEntry(preview.entry)}>
                {t('admin.oneDrive.openExternal')}
              </Button>
              <Button onClick={() => void openEntry(preview.entry, true)}>
                {t('admin.oneDrive.reveal')}
              </Button>
              <Button type="primary" onClick={() => setPreview(null)}>
                {t('admin.oneDrive.close')}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

OneDriveBrowser.displayName = 'OneDriveBrowser';
