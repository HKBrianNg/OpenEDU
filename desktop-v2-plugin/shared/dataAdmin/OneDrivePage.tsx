import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AdminPageProps, DriveEntry, DriveStatus } from './adminTypes';
import { adminCall, asBool, asNumber, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import { StyledButton } from './ui';
import { PageFrame, inputStyle, mutedStyle, toolbarStyle } from './uiAdmin';

function normalizeEntry(value: unknown): DriveEntry {
  const row = asRecord(value);
  return {
    name: asString(row.name),
    relPath: asString(row.relPath ?? row.path ?? row.name),
    isDirectory: asBool(row.isDirectory ?? row.isDir),
    size: asNumber(row.size),
    mtime: asNumber(row.mtime),
  };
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

function iconFor(entry: DriveEntry): string {
  if (entry.isDirectory) return '📁';
  if (/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(entry.name)) return '🖼️';
  if (/\.(mp3|wav|m4a|flac|ogg)$/i.test(entry.name)) return '🎵';
  if (/\.(mp4|mov|avi|mkv|webm)$/i.test(entry.name)) return '🎬';
  return '📄';
}

function pathFrom(value: unknown): string {
  if (typeof value === 'string') return value;
  const row = asRecord(value);
  const data = asRecord(row.data);
  return pickText(value, 'path', 'file', 'fullPath') || pickText(data, 'path', 'file', 'fullPath');
}

export function OneDrivePage({ dataApi, t }: AdminPageProps) {
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [relPath, setRelPath] = useState('');
  const [entries, setEntries] = useState<DriveEntry[]>([]);
  const [query, setQuery] = useState('');
  const [rootInput, setRootInput] = useState('');
  const [preview, setPreview] = useState<{ entry: DriveEntry; dataUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'onedrive', 'status');
      const row = asRecord(result);
      const loaded: DriveStatus = {
        ok: row.ok === true,
        root: asString(row.root ?? asRecord(row.data).root),
        exists: row.exists === true,
        code: asString(row.code),
        error: asString(row.error),
      };
      setStatus(loaded);
      setRootInput(loaded.root ?? '');
      setMessage(`${t('dataAdmin.oneDrive.root')}: ${loaded.root || '—'}`);
    } catch (reason) {
      setError(`${t('dataAdmin.oneDrive.loadFailed')}: ${errorMessage(reason)}`);
    }
  }, [dataApi, t]);

  const loadDir = useCallback(async (target: string) => {
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'onedrive', 'list', { relPath: target, rel: target });
      setEntries(pickRows<unknown>(result, 'entries', 'items').map(normalizeEntry));
      setMessage(`${t('dataAdmin.oneDrive.root')}: ${target || '/'}`);
    } catch (reason) {
      setEntries([]);
      setError(`${t('dataAdmin.oneDrive.loadFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  }, [dataApi, t]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    void loadDir(relPath);
  }, [relPath, loadDir]);

  const parts = useMemo(() => relPath.split('/').filter(Boolean), [relPath]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter((entry) => entry.name.toLowerCase().includes(q)) : entries;
  }, [entries, query]);

  const openEntry = async (entry: DriveEntry, reveal = false) => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'onedrive', 'open', { relPath: entry.relPath, rel: entry.relPath, reveal });
      const path = pathFrom(result);
      const detail = pickText(result, 'message');
      setMessage(`${reveal ? t('dataAdmin.oneDrive.reveal') : t('dataAdmin.oneDrive.openExternal')}: ${path || entry.relPath}${detail ? ` · ${detail}` : ''} · ${t('dataAdmin.oneDrive.openDevOnly')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.oneDrive.openFailed')}: ${errorMessage(reason)}`);
    }
  };

  const previewImage = async (entry: DriveEntry) => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'onedrive', 'readImage', { relPath: entry.relPath, rel: entry.relPath });
      const dataUrl = pathFrom(result);
      if (!dataUrl.startsWith('data:')) throw new Error(t('dataAdmin.oneDrive.readFailed', 'Image data missing'));
      setPreview({ entry, dataUrl });
    } catch (reason) {
      setError(`${t('dataAdmin.oneDrive.readFailed')}: ${errorMessage(reason)}`);
    }
  };

  const activate = (entry: DriveEntry) => {
    if (entry.isDirectory) {
      setPreview(null);
      setRelPath(entry.relPath);
    } else if (/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(entry.name)) {
      void previewImage(entry);
    } else {
      void openEntry(entry);
    }
  };

  const setRoot = async () => {
    if (!rootInput.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'onedrive', 'setRoot', { root: rootInput.trim() });
      const row = asRecord(result);
      setStatus({ ...(status ?? {}), ok: true, root: asString(row.root ?? asRecord(row.data).root ?? rootInput) });
      setMessage(t('dataAdmin.oneDrive.rootChanged'));
      setRelPath('');
      await loadStatus();
      await loadDir('');
    } catch (reason) {
      setError(`${t('dataAdmin.oneDrive.rootChangeFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const cells: ReactNode = filtered.map((entry) => (
    <div
      key={entry.relPath}
      role="button"
      tabIndex={0}
      onClick={() => activate(entry)}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(entry); } }}
      style={{ border: '1px solid rgba(128,128,128,.22)', borderRadius: 8, padding: 12, cursor: 'pointer', background: 'rgba(127,127,127,.05)' }}
    >
      <div style={{ fontSize: 28, marginBottom: 6 }}>{iconFor(entry)}</div>
      <div style={{ fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>{entry.name}</div>
      <div style={mutedStyle}>
        {entry.isDirectory ? t('dataAdmin.oneDrive.folder') : `${t('dataAdmin.oneDrive.file')} · ${formatSize(entry.size)}`}
        {' · '}{entry.mtime ? new Date(entry.mtime).toLocaleString() : '—'}
      </div>
      <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
        <StyledButton onClick={() => activate(entry)}>{entry.isDirectory ? t('dataAdmin.oneDrive.openExternal') : /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(entry.name) ? t('dataAdmin.oneDrive.preview') : t('dataAdmin.oneDrive.openExternal')}</StyledButton>
        <StyledButton onClick={() => void openEntry(entry, true)}>{t('dataAdmin.oneDrive.reveal')}</StyledButton>
      </div>
    </div>
  ));

  return (
    <PageFrame status={message} error={error}>
      <div style={toolbarStyle}>
        <strong style={{ fontSize: 14 }}>{t('dataAdmin.oneDrive.title')}</strong>
        <StyledButton onClick={() => void loadDir(relPath)} disabled={busy}>🔄 {t('dataAdmin.oneDrive.refresh')}</StyledButton>
        <input style={{ ...inputStyle, flex: 1, minWidth: 200 }} aria-label={t('dataAdmin.oneDrive.chooseRoot')} value={rootInput} onChange={(event) => setRootInput(event.target.value)} />
        <StyledButton onClick={() => void setRoot()} disabled={busy}>{t('dataAdmin.oneDrive.chooseRoot')}</StyledButton>
      </div>
      <div style={mutedStyle}>{t('dataAdmin.oneDrive.root')}: {status?.root || '—'}{status?.exists === false ? ` · ${t('dataAdmin.oneDrive.rootInvalid')}` : ''}</div>
      <div style={toolbarStyle}>
        <StyledButton onClick={() => setRelPath('')}>OneDrive</StyledButton>
        {parts.map((part, index) => (
          <span key={`${part}-${index}`} style={{ fontSize: 13 }}>
            / <StyledButton onClick={() => setRelPath(parts.slice(0, index + 1).join('/'))}>{part}</StyledButton>
          </span>
        ))}
        {relPath ? <StyledButton onClick={() => setRelPath(parts.slice(0, -1).join('/'))}>← {t('dataAdmin.oneDrive.back')}</StyledButton> : null}
      </div>
      <input style={{ ...inputStyle, maxWidth: 420 }} placeholder={t('dataAdmin.oneDrive.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
      {busy ? <div style={mutedStyle}>…</div> : null}
      {!busy && filtered.length === 0 ? <div style={{ ...mutedStyle, padding: 24, textAlign: 'center' }}>{t('dataAdmin.oneDrive.empty')}</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12, overflow: 'auto' }}>
        {cells}
      </div>
      {preview && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }} onClick={() => setPreview(null)}>
          <div role="dialog" aria-label={preview.entry.name} onClick={(event) => event.stopPropagation()} style={{ background: 'rgba(30,30,30,.96)', borderRadius: 10, padding: 14, maxWidth: '94vw', maxHeight: '92vh', overflow: 'auto' }}>
            <div style={{ fontSize: 14, marginBottom: 8 }}>{preview.entry.name}</div>
            <img src={preview.dataUrl} alt={preview.entry.name} style={{ maxHeight: '68vh', maxWidth: '88vw', objectFit: 'contain' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
              <StyledButton onClick={() => void openEntry(preview.entry)}>{t('dataAdmin.oneDrive.openExternal')}</StyledButton>
              <StyledButton onClick={() => void openEntry(preview.entry, true)}>{t('dataAdmin.oneDrive.reveal')}</StyledButton>
              <StyledButton variant="primary" onClick={() => setPreview(null)}>{t('dataAdmin.oneDrive.close')}</StyledButton>
            </div>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
