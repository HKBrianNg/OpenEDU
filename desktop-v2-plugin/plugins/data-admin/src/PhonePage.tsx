import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AdminPageProps, LibraryChapter, PhoneFileEntry, PhoneState, RelayInfo } from './adminTypes';
import { adminCall, asArray, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import { StyledButton } from './ui';
import { DataTable, Modal, PageFrame, ProgressLine, Select, SelectAllButton, Tabs, inputStyle, mutedStyle, textareaStyle, toolbarStyle } from './uiAdmin';

const OCR_LANGS = [
  { value: 'chi_tra+eng', label: '繁体中文 + English' },
  { value: 'chi_sim+eng', label: '简体中文 + English' },
  { value: 'eng', label: 'English' },
];

function normalizeFile(value: unknown): PhoneFileEntry {
  const row = asRecord(value);
  return {
    file: asString(row.rel ?? row.file ?? row.path ?? row.name),
    name: asString(row.name ?? row.fileName),
    size: Number(row.size ?? 0),
    mtime: Number(row.mtime ?? row.mtimeMs ?? 0),
  };
}

function formatSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function dataUrlFrom(value: unknown): string {
  if (typeof value === 'string') return value;
  const row = asRecord(value);
  const nested = asRecord(row.data);
  return pickText(value, 'dataUrl', 'dataURL', 'url') || pickText(nested, 'dataUrl', 'dataURL', 'url');
}

export function PhonePage({ dataApi, t }: AdminPageProps) {
  const [tab, setTab] = useState<'connect' | 'files'>('connect');
  const [phoneState, setPhoneState] = useState<PhoneState | null>(null);
  const [relay, setRelay] = useState<RelayInfo | null>(null);
  const [selectedIp, setSelectedIp] = useState('');
  const [dirPath, setDirPath] = useState('');
  const [dirInput, setDirInput] = useState('');
  const [files, setFiles] = useState<PhoneFileEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbRequested = useRef<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [ocrLang, setOcrLang] = useState(OCR_LANGS[0].value);
  const [ocrText, setOcrText] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [chapters, setChapters] = useState<LibraryChapter[]>([]);
  const [currentBook, setCurrentBook] = useState('');
  const [contentJson, setContentJson] = useState('');
  const [dataJson, setDataJson] = useState('');
  const [jsonKind, setJsonKind] = useState<'content' | 'data'>('content');
  const [savedFile, setSavedFile] = useState('');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const loadState = useCallback(async () => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'state');
      const row = asRecord(result);
      const state: PhoneState = { ...row };
      setPhoneState(state);
      const dir = asString(state.dir ?? state.saveDir);
      if (dir) {
        setDirPath(dir);
        setDirInput(dir);
        await loadDirFn(dir);
      }
    } catch (reason) {
      setError(`${t('dataAdmin.phone.loadFailed', '状态读取失败')}: ${errorMessage(reason)}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataApi, t]);

  const loadRelay = useCallback(async () => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'relayInfo');
      const row = asRecord(result);
      const info: RelayInfo = {
        url: asString(row.url),
        port: Number(row.port ?? 0),
        ip: asString(row.ip),
        ips: asArray(row.ips).map((item) => asString(item)),
        valid: row.valid === true || row.enabled === true || row.connected === true,
      };
      setRelay(info);
      setSelectedIp((previous) => (info.ips.includes(previous) ? previous : info.ip));
      const detail = asString(row.message);
      setStatus(`${t('dataAdmin.phone.camera.urlLabel', 'Relay')}: ${info.url || '—'}${detail ? ` · ${detail}` : ''}`);
    } catch (reason) {
      setRelay(null);
      setError(`${t('dataAdmin.phone.camera.disconnected', 'Relay unavailable')}: ${errorMessage(reason)}`);
    }
  }, [dataApi, t]);

  const loadDirFn = useCallback(async (dir?: string) => {
    setError('');
    try {
      // 后端 listDir 只接受保存目录内的相对路径；状态接口返回的是绝对路径。
      const rel = dir && !/^[A-Za-z]:[\\/]/.test(dir) && !dir.startsWith('/') ? dir : '';
      const result = await adminCall<unknown>(dataApi, 'phone', 'listDir', rel ? { rel } : undefined);
      const row = asRecord(result);
      const list = pickRows<unknown>(result, 'entries', 'files', 'items').map(normalizeFile);
      setDirPath(asString(row.dir ?? rel ?? asRecord(row.data).dir));
      setFiles(list);
      setStatus(`${t('dataAdmin.phone.saveDir', 'Directory')}: ${asString(row.dir ?? rel ?? 'saveDir')} · ${list.length}`);
    } catch (reason) {
      setFiles([]);
      setError(`${t('dataAdmin.phone.loadFailed', 'Failed to load')}: ${errorMessage(reason)}`);
    }
  }, [dataApi, t]);

  const loadLibrary = useCallback(async () => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'checkLibrary');
      const books = pickRows<unknown>(result, 'chapters', 'books', 'items').map((item) => {
        const book = asRecord(item);
        return { name: asString(book.name), en: asString(book.en), contentLink: asString(book.contentLink) };
      }).filter((book) => Boolean(book.contentLink));
      setChapters(books);
      if (books.length > 0) setCurrentBook((previous) => previous || books[0].contentLink);
      const dataResult = await adminCall<unknown>(dataApi, 'phone', 'readBookFile', { kind: 'data', file: 'data' });
      setDataJson(pickText(dataResult, 'json', 'content', 'text'));
      setStatus(`${t('dataAdmin.phone.pickBook', 'Course library')}: ${books.length}`);
    } catch (reason) {
      setChapters([]);
      setError(`${t('dataAdmin.phone.noLibrary', 'Course library unavailable')}: ${errorMessage(reason)}`);
    }
  }, [dataApi, t]);

  useEffect(() => {
    void loadState();
    void loadRelay();
    void loadLibrary();
    void adminCall(dataApi, 'phone', 'attach').catch(() => undefined);
    return () => {
      void adminCall(dataApi, 'phone', 'detach').catch(() => undefined);
    };
  }, [dataApi, loadState, loadRelay, loadLibrary]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const file of files) {
        if (!/\.(png|jpe?g|webp|bmp)$/i.test(file.name) || thumbRequested.current.has(file.file)) continue;
        thumbRequested.current.add(file.file);
        try {
          const raw = await adminCall<unknown>(dataApi, 'phone', 'getThumb', { file: file.file });
          if (alive) setThumbs((previous) => ({ ...previous, [file.file]: dataUrlFrom(raw) }));
        } catch {
          if (alive) setThumbs((previous) => ({ ...previous, [file.file]: '' }));
        }
      }
    })();
    return () => { alive = false; };
  }, [files, dataApi]);

  const selectedFiles = useMemo(() => files.filter((file) => selectedKeys.includes(file.file)), [files, selectedKeys]);

  const readContent = async (link: string) => {
    setCurrentBook(link);
    setJsonKind('content');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'readBookFile', { kind: 'content', link });
      setContentJson(pickText(result, 'json', 'content', 'text'));
      setStatus(`${t('dataAdmin.phone.tabContent', 'content.json')}: ${link}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.loadOverwrite', 'Read failed')}: ${errorMessage(reason)}`);
    }
  };

  const doOcr = async () => {
    const targets = selectedFiles.filter((file) => /\.(png|jpe?g|webp|bmp)$/i.test(file.name));
    if (targets.length === 0) {
      setError(t('dataAdmin.phone.noImageSelected') ?? t('dataAdmin.phone.empty'));
      return;
    }
    setBusy(true);
    setError('');
    setProgress({ done: 0, total: targets.length });
    const chunks: string[] = [];
    let failed = 0;
    for (let index = 0; index < targets.length; index += 1) {
      const file = targets[index];
      try {
        const result = await adminCall<unknown>(dataApi, 'phone', 'ocr', { file: file.file, lang: ocrLang });
        const text = pickText(result, 'text', 'content');
        if (!text) failed += 1;
        chunks.push(`${file.name}\n${text || t('dataAdmin.phone.camera.ocrEmpty')}`.trim());
      } catch (reason) {
        failed += 1;
        chunks.push(`${file.name}\n${errorMessage(reason)}`.trim());
      }
      setProgress({ done: index + 1, total: targets.length });
    }
    setOcrText(chunks.join('\n\n'));
    setStatus(`${t('dataAdmin.phone.extractDone', 'OCR')}: ${targets.length - failed}/${targets.length}`);
    if (failed > 0) setError(t('dataAdmin.phone.ocrSomeFailed'));
    setBusy(false);
  };

  const saveJson = async () => {
    setBusy(true);
    setError('');
    try {
      const result = jsonKind === 'data'
        ? await adminCall<unknown>(dataApi, 'phone', 'writeBookFile', { kind: 'data', file: 'data', json: dataJson })
        : currentBook
          ? await adminCall<unknown>(dataApi, 'phone', 'writeBookFile', { kind: 'content', link: currentBook, json: contentJson })
          : await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: `${dirPath.split(/[\\/]/).pop() || 'ocr'}.json`, json: contentJson });
      const file = pickText(result, 'file', 'path');
      setSavedFile(file);
      setStatus(`${t('dataAdmin.phone.jsonSaved', 'Saved')}: ${file}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.saveFail', 'Save failed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const openPath = async (path: string) => {
    if (!path) return;
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'showFile', { path, file: path });
      const detail = pickText(result, 'message');
      setStatus(`${pickText(result, 'path', 'file') || path}${detail ? ` · ${detail}` : ''} · ${t('dataAdmin.phone.openDevOnly')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.openFolder', 'Open failed')}: ${errorMessage(reason)}`);
    }
  };

  const relayUrl = relay && relay.valid
    ? relay.url || (selectedIp && relay.port ? `https://${selectedIp}:${relay.port}/` : '')
    : '';
  const editorText = jsonKind === 'data' ? dataJson : contentJson;
  const setEditorText = (value: string) => {
    if (jsonKind === 'data') setDataJson(value);
    else setContentJson(value);
  };

  const fileColumns: Array<{ key: string; title: string; width?: number; render: (file: PhoneFileEntry) => ReactNode }> = [
    {
      key: 'thumb',
      title: t('dataAdmin.phone.preview', '预览'),
      width: 56,
      render: (file) => thumbs[file.file]
        ? <img src={thumbs[file.file]} alt={file.name} style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 4 }} />
        : <span style={mutedStyle}>📄</span>,
    },
    { key: 'name', title: t('dataAdmin.phone.colName', '名称'), render: (file) => file.name },
    { key: 'size', title: t('dataAdmin.phone.colSize', '大小'), width: 80, render: (file) => formatSize(file.size) },
    { key: 'at', title: t('dataAdmin.phone.colTime', '时间'), width: 140, render: (file) => file.mtime ? new Date(file.mtime).toLocaleString() : '—' },
  ];

  return (
    <PageFrame status={status} error={error}>
      <Tabs
        tabs={[{ value: 'connect', label: `🔗 ${t('dataAdmin.phone.camera.tabConnect', '连接')}` }, { value: 'files', label: `📁 ${t('dataAdmin.phone.tabFiles', '档案传输')}` }]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'connect' ? (
        <div style={{ overflow: 'auto', paddingRight: 4 }}>
          <h3 style={{ fontSize: 15, margin: '8px 0' }}>{t('dataAdmin.phone.camera.title', '手机文件传输')}</h3>
          <p style={mutedStyle}>{t('dataAdmin.phone.dirHint', '手机连接后，文件会保存到后端显示的目录。')}</p>
          <p style={mutedStyle}>{t('dataAdmin.phone.relayDevNote')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '6px 10px', fontSize: 13 }}>
            <span style={mutedStyle}>{t('dataAdmin.phone.camera.urlLabel', '网址')}</span>
            <span style={{ wordBreak: 'break-all' }}>{relayUrl || '—'}</span>
            <span style={mutedStyle}>{t('dataAdmin.phone.saveDir', '保存目录')}</span>
            <span style={{ wordBreak: 'break-all' }}>{asString(phoneState?.dir ?? phoneState?.saveDir) || '—'}</span>
            <span style={mutedStyle}>{t('dataAdmin.phone.camera.connected', '状态')}</span>
            <span>{relay?.valid ? t('dataAdmin.phone.camera.connected') : t('dataAdmin.phone.camera.disconnected')}</span>
          </div>
          <div style={{ ...toolbarStyle, marginTop: 12 }}>
            <span style={mutedStyle}>{t('dataAdmin.phone.camera.chooseIp', 'IP')}</span>
            <Select
              value={selectedIp}
              options={(relay?.ips ?? []).map((ip) => ({ value: ip, label: ip }))}
              onChange={setSelectedIp}
              style={{ width: 200 }}
            />
            <StyledButton onClick={() => void loadRelay()}>{t('dataAdmin.phone.camera.recheck', '重新检查')}</StyledButton>
          </div>
          {relayUrl && <pre style={{ ...textareaStyle, marginTop: 12 }}>{relayUrl}</pre>}
          {!relay && <div style={{ color: '#ff7875', fontSize: 12, marginTop: 12 }}>{t('dataAdmin.phone.camera.noLan', t('dataAdmin.phone.camera.disconnected'))}: {error}</div>}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 12, flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={toolbarStyle}>
              <input style={{ ...inputStyle, flex: 1 }} placeholder={t('dataAdmin.phone.saveDir', 'Directory')} value={dirInput} onChange={(event) => setDirInput(event.target.value)} />
              <StyledButton onClick={() => void loadDirFn(dirInput)}>{t('dataAdmin.phone.refresh', '刷新')}</StyledButton>
              <StyledButton onClick={() => void openPath(dirPath)}>{t('dataAdmin.phone.openFolder', '打开目录')}</StyledButton>
            </div>
            <div style={toolbarStyle}>
              <SelectAllButton label={t('dataAdmin.phone.extract', 'OCR')} checked={selectedKeys.length === files.length && files.length > 0} onChange={(checked) => setSelectedKeys(checked ? files.map((file) => file.file) : [])} />
              <Select value={ocrLang} options={OCR_LANGS} onChange={setOcrLang} style={{ width: 160 }} />
              <StyledButton variant="primary" onClick={() => void doOcr()} disabled={busy || selectedKeys.length === 0}>{t('dataAdmin.phone.extract', 'OCR')}</StyledButton>
            </div>
            <div style={mutedStyle}>{t('dataAdmin.phone.ocrNote')}</div>
            {progress.total > 0 && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.phone.extractBusy', 'OCR')} />}
            <DataTable columns={fileColumns} rows={files} rowKey={(file) => file.file} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.phone.emptyDir', 'No files')} />
          </div>
          <div style={{ width: 420, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
            <div style={toolbarStyle}>
              <Select
                value={jsonKind === 'data' ? '' : currentBook}
                options={[{ value: '', label: t('dataAdmin.phone.pickBook', 'New book') }, ...chapters.map((chapter) => ({ value: chapter.contentLink ?? '', label: chapter.name || chapter.contentLink || '' }))]}
                onChange={(value) => void readContent(value)}
                style={{ width: 200 }}
              />
              <Select value={jsonKind} options={[{ value: 'content', label: t('dataAdmin.phone.tabContent', 'content.json') }, { value: 'data', label: t('dataAdmin.phone.tabData', 'data.json') }]} onChange={(value) => setJsonKind(value as 'content' | 'data')} style={{ width: 120 }} />
              <StyledButton onClick={() => setZoomOpen(true)}>{t('dataAdmin.phone.zoomEdit', '放大编辑')}</StyledButton>
            </div>
            <textarea style={{ ...textareaStyle, flex: 1, minHeight: 180, resize: 'none' }} value={editorText} onChange={(event) => setEditorText(event.target.value)} />
            <div style={toolbarStyle}>
              <StyledButton variant="primary" onClick={() => void saveJson()} disabled={busy}>{t('dataAdmin.phone.saveJson', '保存 JSON')}</StyledButton>
              <span style={mutedStyle}>{savedFile || ''}</span>
            </div>
            <div style={toolbarStyle}>
              <StyledButton onClick={() => void loadLibrary()}>{t('dataAdmin.phone.refresh', '刷新课程库')}</StyledButton>
              <StyledButton onClick={() => setOcrText('')}>{t('dataAdmin.phone.camera.ocrClearSel', '清空 OCR')}</StyledButton>
            </div>
            {ocrText && <textarea readOnly style={{ ...textareaStyle, height: 100 }} value={ocrText} />}
          </div>
        </div>
      )}
      {zoomOpen && (
        <Modal title={t('dataAdmin.phone.zoomEdit', '放大编辑')} onClose={() => setZoomOpen(false)} width={960}>
          <textarea style={{ ...textareaStyle, width: '100%', minHeight: 480 }} value={editorText} onChange={(event) => setEditorText(event.target.value)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <StyledButton onClick={() => setZoomOpen(false)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void saveJson()} disabled={busy}>{t('dataAdmin.phone.saveJson', '保存 JSON')}</StyledButton>
          </div>
        </Modal>
      )}
    </PageFrame>
  );
}
