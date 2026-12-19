import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AdminPageProps, PhoneFileEntry } from './adminTypes';
import { adminCall, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import {
  AI_MODEL_KEY,
  AI_URL_KEY,
  DEFAULT_OLLAMA_URL,
  appendBookItems,
  applyEditableText,
  collectDoneImages,
  fetchVisionModels,
  imageBase64,
  readSetting,
  renderEditableText,
  transcribeImage,
  writeSetting,
  type BookItem,
  type VisionModel,
} from './phoneAi';
import { StyledButton } from './ui';
import { DataTable, Modal, PageFrame, ProgressLine, Select, SelectAllButton, inputStyle, mutedStyle, textareaStyle, toolbarStyle } from './uiAdmin';

const IMAGE_RE = /\.(png|jpe?g|webp|bmp)$/i;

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
  const [dirPath, setDirPath] = useState('');
  const [dirInput, setDirInput] = useState('');
  const [files, setFiles] = useState<PhoneFileEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbRequested = useRef<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [contentJson, setContentJson] = useState('');
  const [editableText, setEditableText] = useState('');
  const [logText, setLogText] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [savedFile, setSavedFile] = useState('');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [aiModels, setAiModels] = useState<VisionModel[]>([]);
  const [aiModel, setAiModel] = useState(() => readSetting(AI_MODEL_KEY, ''));
  const [aiUrl, setAiUrl] = useState(() => readSetting(AI_URL_KEY, DEFAULT_OLLAMA_URL));
  const [aiRunning, setAiRunning] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  /** 结果文件按图片目录取名，固定落在 openEDU/tmp。 */
  const targetFile = useMemo(() => {
    const rawBase = dirPath.split(/[\\/]/).filter(Boolean).pop() || 'ocr';
    const base = rawBase === '.' || !/^[\w\u4e00-\u9fa5.-]+$/.test(rawBase) ? 'ocr' : rawBase;
    return `${base}.json`;
  }, [dirPath]);

  const loadState = useCallback(async () => {
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'state');
      const row = asRecord(result);
      const dir = asString(row.dir ?? row.saveDir);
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

  const loadResult = useCallback(async () => {
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'readJson', { file: targetFile });
      const json = pickText(result, 'json', 'content', 'text');
      setContentJson(json);
      setEditableText(renderEditableText(json));
      setSavedFile(pickText(result, 'file') || `tmp/${targetFile}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.aiLoadFailed')}: ${errorMessage(reason)}`);
    }
  }, [dataApi, t, targetFile]);

  const loadAiModels = useCallback(async () => {
    try {
      const list = await fetchVisionModels(aiUrl);
      setAiModels(list);
      setAiModel((previous) =>
        list.some((item) => item.name === previous) ? previous : list[0]?.name ?? '',
      );
      setStatus(`${t('dataAdmin.phone.aiModelsLoaded')}: ${list.length}`);
    } catch (reason) {
      setAiModels([]);
      setError(`${t('dataAdmin.phone.aiModelsFailed')}: ${errorMessage(reason)}`);
    }
  }, [aiUrl, t]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    void loadAiModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => writeSetting(AI_MODEL_KEY, aiModel), [aiModel]);
  useEffect(() => writeSetting(AI_URL_KEY, aiUrl), [aiUrl]);
  useEffect(() => {
    void loadResult();
  }, [loadResult]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const file of files) {
        if (!IMAGE_RE.test(file.name) || thumbRequested.current.has(file.file)) continue;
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

  const applySaveDir = async () => {
    const dir = dirInput.trim();
    if (!dir) return;
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'setSaveDir', { dir });
      setStatus(`${t('dataAdmin.phone.saveDirSet')}: ${pickText(result, 'saveDir', 'dir') || dir}`);
      await loadState();
    } catch (reason) {
      setError(`${t('dataAdmin.phone.saveDirFail')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 大模型批量文字攫取：原图逐张识别，结果即时写进 openEDU/tmp 的 JSON，中断后可续跑。 */
  const runAiOcr = async () => {
    if (aiRunning || busy) return;
    if (!aiModel) {
      setError(t('dataAdmin.phone.aiNoModel'));
      return;
    }
    const targets = selectedFiles.filter((file) => IMAGE_RE.test(file.name));
    if (targets.length === 0) {
      setError(t('dataAdmin.phone.noImageSelected') ?? t('dataAdmin.phone.empty'));
      return;
    }

    const bookTitle = targetFile.replace(/\.json$/i, '');
    const readTarget = () => adminCall<unknown>(dataApi, 'phone', 'readJson', { file: targetFile });
    const writeTarget = (json: string) =>
      adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: targetFile, json });

    setAiRunning(true);
    setError('');
    setLogText('');
    let json = contentJson;
    try {
      const result = await readTarget();
      json = pickText(result, 'json', 'content', 'text');
    } catch {
      json = '';
    }
    setContentJson(json);
    setEditableText(renderEditableText(json));
    const done = collectDoneImages(json);
    const pending = targets.filter((file) => !done.has(file.name));
    const skipped = targets.length - pending.length;

    const controller = new AbortController();
    aiAbortRef.current = controller;
    setProgress({ done: 0, total: pending.length });
    const log: string[] = [];
    let succeeded = 0;
    let failed = 0;
    let emptyCount = 0;
    let stopped = false;

    for (let index = 0; index < pending.length; index += 1) {
      if (controller.signal.aborted) {
        stopped = true;
        break;
      }
      const file = pending[index];
      setStatus(`${t('dataAdmin.phone.aiBusy')}: ${index + 1}/${pending.length} · ${file.name}`);
      try {
        const raw = await adminCall<unknown>(dataApi, 'phone', 'readImage', { file: file.file });
        const encoded = imageBase64(dataUrlFrom(raw));
        if (!encoded) throw new Error('ollama.badImage');
        const result = await transcribeImage(aiUrl, aiModel, encoded, controller.signal);
        const items: BookItem[] = [
          { title: { zh: '', en: '' }, content: { zh: result.text, en: '', imageLink: file.name } },
        ];
        json = appendBookItems(json, items, bookTitle);
        await writeTarget(json);
        setContentJson(json);
        setEditableText(renderEditableText(json));
        if (result.empty) {
          emptyCount += 1;
          log.push(`${file.name}: ${t('dataAdmin.phone.aiNoText')}`);
        } else {
          succeeded += 1;
        }
      } catch (reason) {
        if (controller.signal.aborted) {
          stopped = true;
          break;
        }
        failed += 1;
        log.push(`${file.name}: ${errorMessage(reason)}`);
      }
      setProgress({ done: index + 1, total: pending.length });
    }

    aiAbortRef.current = null;
    setAiRunning(false);
    setLogText(log.join('\n'));
    setSavedFile(`tmp/${targetFile}`);
    setStatus(
      `${t('dataAdmin.phone.aiDone')}: ${succeeded}/${pending.length}` +
        ` · ${t('dataAdmin.phone.aiSkipped')}: ${skipped}` +
        (failed ? ` · ${t('dataAdmin.phone.aiFailed')}: ${failed}` : '') +
        (emptyCount ? ` · ${t('dataAdmin.phone.aiNoText')}: ${emptyCount}` : '') +
        (stopped ? ` · ${t('dataAdmin.phone.aiStopped')}` : ''),
    );
    if (failed) setError(t('dataAdmin.phone.aiSomeFailed'));
  };

  const stopAiOcr = () => {
    aiAbortRef.current?.abort();
    setStatus(t('dataAdmin.phone.aiStopped'));
  };

  /** 把用户在右栏改过的文字写回 JSON，再存到 openEDU/tmp。 */
  const saveJson = async () => {
    setBusy(true);
    setError('');
    try {
      const applied = applyEditableText(contentJson, editableText);
      const result = await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: targetFile, json: applied.json });
      setContentJson(applied.json);
      const file = pickText(result, 'file', 'path') || `tmp/${targetFile}`;
      setSavedFile(file);
      setStatus(
        `${t('dataAdmin.phone.jsonSaved', 'Saved')}: ${file}` +
          ` · ${t('dataAdmin.phone.aiUpdated')}: ${applied.updated}` +
          (applied.unmatched.length ? ` · ${t('dataAdmin.phone.aiUnmatched')}: ${applied.unmatched.join(', ')}` : ''),
      );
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
      <div style={{ display: 'flex', gap: 12, flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={toolbarStyle}>
              <input style={{ ...inputStyle, flex: 1 }} placeholder={t('dataAdmin.phone.saveDir', 'Directory')} value={dirInput} onChange={(event) => setDirInput(event.target.value)} />
              <StyledButton onClick={() => void applySaveDir()} disabled={busy || aiRunning}>{t('dataAdmin.phone.setSaveDir')}</StyledButton>
              <StyledButton onClick={() => void loadDirFn(dirInput)}>{t('dataAdmin.phone.refresh', '刷新')}</StyledButton>
              <StyledButton onClick={() => void openPath(dirPath)}>{t('dataAdmin.phone.openFolder', '打开目录')}</StyledButton>
            </div>
            <div style={toolbarStyle}>
              <span style={mutedStyle}>{t('dataAdmin.phone.aiModel')}</span>
              <Select
                value={aiModel}
                options={aiModels.map((item) => ({ value: item.name, label: item.name }))}
                onChange={setAiModel}
                style={{ width: 180 }}
              />
              <StyledButton onClick={() => void loadAiModels()} disabled={aiRunning}>{t('dataAdmin.phone.aiRefreshModels')}</StyledButton>
              <StyledButton variant="primary" onClick={() => void runAiOcr()} disabled={busy || aiRunning || !aiModel || selectedKeys.length === 0}>{t('dataAdmin.phone.aiExtract')}</StyledButton>
              {aiRunning && <StyledButton onClick={stopAiOcr}>{t('dataAdmin.phone.aiStop')}</StyledButton>}
            </div>
            <div style={toolbarStyle}>
              <span style={mutedStyle}>{t('dataAdmin.phone.aiUrl')}</span>
              <input style={{ ...inputStyle, flex: 1 }} value={aiUrl} onChange={(event) => setAiUrl(event.target.value)} />
            </div>
            <div style={toolbarStyle}>
              <SelectAllButton label={t('dataAdmin.phone.aiSelectAll')} checked={selectedKeys.length === files.length && files.length > 0} onChange={(checked) => setSelectedKeys(checked ? files.map((file) => file.file) : [])} />
            </div>
            <div style={mutedStyle}>{t('dataAdmin.phone.aiNote')}</div>
            {!aiModels.length && <div style={mutedStyle}>{t('dataAdmin.phone.aiNoModel')}</div>}
            {progress.total > 0 && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.phone.aiBusy')} />}
            <DataTable columns={fileColumns} rows={files} rowKey={(file) => file.file} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.phone.emptyDir', 'No files')} />
          </div>
          <div style={{ width: 420, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
            <div style={mutedStyle}>{t('dataAdmin.phone.aiResultTitle')} · openEDU/tmp/{targetFile}</div>
            <textarea style={{ ...textareaStyle, flex: 1, minHeight: 180, resize: 'none' }} value={editableText} onChange={(event) => setEditableText(event.target.value)} />
            <div style={toolbarStyle}>
              <StyledButton variant="primary" onClick={() => void saveJson()} disabled={busy || aiRunning}>{t('dataAdmin.phone.saveJson', '保存 JSON')}</StyledButton>
              <StyledButton onClick={() => void loadResult()} disabled={aiRunning}>{t('dataAdmin.phone.aiReload')}</StyledButton>
              <StyledButton onClick={() => setEditableText('')}>{t('dataAdmin.phone.aiClear')}</StyledButton>
              <StyledButton onClick={() => setZoomOpen(true)}>{t('dataAdmin.phone.zoomEdit', '放大编辑')}</StyledButton>
            </div>
            <div style={mutedStyle}>{savedFile || ''}</div>
            {logText && <textarea readOnly style={{ ...textareaStyle, height: 100 }} value={logText} />}
          </div>
        </div>
      {zoomOpen && (
        <Modal title={t('dataAdmin.phone.zoomEdit', '放大编辑')} onClose={() => setZoomOpen(false)} width={960}>
          <textarea style={{ ...textareaStyle, width: '100%', minHeight: 480 }} value={editableText} onChange={(event) => setEditableText(event.target.value)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <StyledButton onClick={() => setZoomOpen(false)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void saveJson()} disabled={busy || aiRunning}>{t('dataAdmin.phone.saveJson', '保存 JSON')}</StyledButton>
          </div>
        </Modal>
      )}
    </PageFrame>
  );
}
