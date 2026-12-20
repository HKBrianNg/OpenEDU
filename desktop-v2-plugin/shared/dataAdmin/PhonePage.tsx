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
  type OcrItem,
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

/** 结果档名只允许单档名，并固定带 .json；与后端 phoneTmpFile 的清洗规则一致。 */
function normalizeJsonName(value: string): string {
  const raw = value.split(/[\\/]/).pop() ?? '';
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180) || 'ocr';
  return /\.json$/i.test(cleaned) ? cleaned : `${cleaned}.json`;
}

/** getThumb 回传的是原图；先在 canvas 缩小再存状态，避免几十张大图同时解码导致部分预览空白。 */
function shrinkThumb(dataUrl: string, size = 168): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return resolve(dataUrl);
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve('');
    image.src = dataUrl;
  });
}

export function PhonePage({ dataApi, t }: AdminPageProps) {
  const [dirPath, setDirPath] = useState('');
  const [dirInput, setDirInput] = useState('');
  const [files, setFiles] = useState<PhoneFileEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbRequested = useRef<Set<string>>(new Set());
  const [thumbRetry, setThumbRetry] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [contentJson, setContentJson] = useState('');
  const [editableText, setEditableText] = useState('');
  const [logText, setLogText] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [savedFile, setSavedFile] = useState('');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomImage, setZoomImage] = useState<{ name: string; src: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [aiModels, setAiModels] = useState<VisionModel[]>([]);
  const [aiModel, setAiModel] = useState(() => readSetting(AI_MODEL_KEY, ''));
  const [aiUrl, setAiUrl] = useState(() => readSetting(AI_URL_KEY, DEFAULT_OLLAMA_URL));
  const [aiRunning, setAiRunning] = useState(false);
  const [resultFile, setResultFile] = useState('ocr.json');
  const [resultDraft, setResultDraft] = useState('ocr.json');
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const [nameSort, setNameSort] = useState<'none' | 'asc' | 'desc'>('none');
  const resultTouched = useRef(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  /** 默认按图片目录取名，固定落在 openEDU/tmp；用户可自行改档名。 */
  const defaultFile = useMemo(() => {
    const rawBase = dirPath.split(/[\\/]/).filter(Boolean).pop() || 'ocr';
    const base = rawBase === '.' || !/^[\w\u4e00-\u9fa5.-]+$/.test(rawBase) ? 'ocr' : rawBase;
    return normalizeJsonName(base);
  }, [dirPath]);
  const targetFile = resultFile;

  useEffect(() => {
    if (resultTouched.current) return;
    setResultDraft(defaultFile);
    setResultFile(defaultFile);
  }, [defaultFile]);

  useEffect(() => setRenameDrafts({}), [files]);

  /** 输入档名要按下套用/Enter/离开输入框才生效，避免每敲一个字就重读结果。 */
  const commitResultName = useCallback(() => {
    const next = normalizeJsonName(resultDraft);
    setResultDraft(next);
    setResultFile((previous) => (previous === next ? previous : next));
    return next;
  }, [resultDraft]);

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
      const text = renderEditableText(json);
      const count = text.split(/^### /m).length - 1;
      const file = pickText(result, 'file') || `tmp/${targetFile}`;
      setContentJson(json);
      setEditableText(text);
      setSavedFile(file);
      setStatus(`${t('dataAdmin.phone.resultLoaded', '已载入')}: ${file} · ${count}`);
      if (json.trim() && count === 0) {
        setError(`${file}: ${t('dataAdmin.phone.resultNoItems', '档里没有可编辑的条目，或 JSON 无法解析')}`);
      }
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
    // 小并发而非逐张串行；失败或中断都把 key 放回可重试状态，不会卡成永久空白。
    const queue = files.filter((file) => IMAGE_RE.test(file.name) && !thumbRequested.current.has(file.file));
    let cursor = 0;
    const worker = async () => {
      while (alive && cursor < queue.length) {
        const file = queue[cursor++];
        thumbRequested.current.add(file.file);
        try {
          const raw = await adminCall<unknown>(dataApi, 'phone', 'getThumb', { file: file.file });
          const original = dataUrlFrom(raw);
          const url = original ? await shrinkThumb(original) : '';
          if (!alive) {
            thumbRequested.current.delete(file.file);
            return;
          }
          if (!url) thumbRequested.current.delete(file.file);
          setThumbs((previous) => ({ ...previous, [file.file]: url }));
        } catch {
          thumbRequested.current.delete(file.file);
          if (!alive) return;
          setThumbs((previous) => ({ ...previous, [file.file]: '' }));
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(3, queue.length) }, () => worker()));
    return () => { alive = false; };
  }, [files, dataApi, thumbRetry]);

  const reloadThumbs = () => {
    thumbRequested.current = new Set();
    setThumbs({});
    setThumbRetry((value) => value + 1);
  };

  /** 名称排序同时决定表格顺序与 AI 逐张识别顺序。 */
  const sortedFiles = useMemo(() => {
    if (nameSort === 'none') return files;
    const sorted = [...files].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
    return nameSort === 'desc' ? sorted.reverse() : sorted;
  }, [files, nameSort]);
  const selectedFiles = useMemo(() => sortedFiles.filter((file) => selectedKeys.includes(file.file)), [sortedFiles, selectedKeys]);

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

    const outputFile = commitResultName();
    const bookTitle = outputFile.replace(/\.json$/i, '');
    const readTarget = () => adminCall<unknown>(dataApi, 'phone', 'readJson', { file: outputFile });
    const writeTarget = (json: string) =>
      adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json });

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
        const items: OcrItem[] = [{ filename: file.name, content: result.text }];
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
    setSavedFile(`tmp/${outputFile}`);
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
      const outputFile = commitResultName();
      const result = await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json: applied.json });
      setContentJson(applied.json);
      const file = pickText(result, 'file', 'path') || `tmp/${outputFile}`;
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

  /** 改图片档名时一并更新结果 JSON 的 imageLink，避免续跑重复识别。 */
  const renameImage = async (file: PhoneFileEntry) => {
    if (aiRunning || busy) return;
    const name = (renameDrafts[file.file] ?? file.name).trim();
    if (!name || name === file.name) return;
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'phone', 'renameFile', {
        file: file.file,
        name,
        jsonFile: targetFile,
      });
      const nextName = pickText(result, 'name') || name;
      const nextFile = pickText(result, 'file') || file.file;
      thumbRequested.current.delete(file.file);
      setThumbs((previous) => {
        const next = { ...previous };
        delete next[file.file];
        return next;
      });
      setSelectedKeys((previous) => previous.map((key) => (key === file.file ? nextFile : key)));
      setRenameDrafts((previous) => {
        const next = { ...previous };
        delete next[file.file];
        return next;
      });
      if (asRecord(result).jsonUpdated === true) await loadResult();
      await loadDirFn(dirInput);
      setStatus(`${t('dataAdmin.phone.renameDone', 'Renamed')}: ${file.name} → ${nextName}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.renameFailed', 'Rename failed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 删除保存目录里的档案，并清掉对应的缩图、勾选与改名草稿。 */
  const deleteFile = async (file: PhoneFileEntry) => {
    if (aiRunning || busy) return;
    setBusy(true);
    setError('');
    try {
      await adminCall<unknown>(dataApi, 'phone', 'deleteFile', { file: file.file });
      thumbRequested.current.delete(file.file);
      setThumbs((previous) => {
        const next = { ...previous };
        delete next[file.file];
        return next;
      });
      setSelectedKeys((previous) => previous.filter((key) => key !== file.file));
      setRenameDrafts((previous) => {
        const next = { ...previous };
        delete next[file.file];
        return next;
      });
      if (zoomImage?.name === file.name) setZoomImage(null);
      await loadDirFn(dirInput);
      setStatus(`${t('dataAdmin.phone.deleteDone', 'Deleted')}: ${file.name}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.deleteFailed', 'Delete failed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 点缩图时重新取原图，避免为了大图在状态里常驻几十张高分辨率图片。 */
  const openImage = async (file: PhoneFileEntry) => {
    setError('');
    try {
      const raw = await adminCall<unknown>(dataApi, 'phone', 'getThumb', { file: file.file });
      const src = dataUrlFrom(raw);
      if (!src) throw new Error('emptyThumb');
      setZoomImage({ name: file.name, src });
    } catch (reason) {
      setError(`${t('dataAdmin.phone.previewFail')}: ${errorMessage(reason)}`);
    }
  };

  const fileColumns: Array<{ key: string; title: string; width?: number; render: (file: PhoneFileEntry) => ReactNode }> = [
    {
      key: 'thumb',
      title: t('dataAdmin.phone.preview', '预览'),
      width: 100,
      render: (file) => thumbs[file.file]
        ? <img
            src={thumbs[file.file]}
            alt={file.name}
            title={t('dataAdmin.phone.zoomImage', '放大预览')}
            style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 6, cursor: 'pointer' }}
            onClick={() => void openImage(file)}
            onError={() => {
              thumbRequested.current.delete(file.file);
              setThumbs((previous) => ({ ...previous, [file.file]: '' }));
            }}
          />
        : <span style={mutedStyle}>📄</span>,
    },
    {
      key: 'name',
      title: t('dataAdmin.phone.colName', '名称'),
      render: (file) => {
        const draft = renameDrafts[file.file] ?? file.name;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              aria-label={`${t('dataAdmin.phone.rename', 'Rename')} ${file.name}`}
              style={{ ...inputStyle, flex: 1, minWidth: 100 }}
              value={draft}
              disabled={aiRunning}
              onChange={(event) => setRenameDrafts((previous) => ({ ...previous, [file.file]: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void renameImage(file);
                if (event.key === 'Escape') setRenameDrafts((previous) => {
                  const next = { ...previous };
                  delete next[file.file];
                  return next;
                });
              }}
            />
            <StyledButton disabled={busy || aiRunning} onClick={() => void deleteFile(file)}>
              {t('dataAdmin.phone.delete', '删除')}
            </StyledButton>
          </div>
        );
      },
    },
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
              <StyledButton onClick={reloadThumbs} disabled={aiRunning}>{t('dataAdmin.phone.reloadThumbs', '重抓预览')}</StyledButton>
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
              <SelectAllButton label={t('dataAdmin.phone.aiSelectAll')} checked={selectedKeys.length === files.length && files.length > 0} onChange={(checked) => setSelectedKeys(checked ? sortedFiles.map((file) => file.file) : [])} />
              <StyledButton onClick={() => setNameSort((previous) => (previous === 'none' ? 'asc' : previous === 'asc' ? 'desc' : 'none'))}>
                {nameSort === 'asc'
                  ? t('dataAdmin.phone.sortNameAsc', '名称 ↑')
                  : nameSort === 'desc'
                    ? t('dataAdmin.phone.sortNameDesc', '名称 ↓')
                    : t('dataAdmin.phone.sortName', '按名称排序')}
              </StyledButton>
            </div>
            <div style={mutedStyle}>{t('dataAdmin.phone.aiNote')}</div>
            {!aiModels.length && <div style={mutedStyle}>{t('dataAdmin.phone.aiNoModel')}</div>}
            {progress.total > 0 && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.phone.aiBusy')} />}
            <DataTable columns={fileColumns} rows={sortedFiles} rowKey={(file) => file.file} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.phone.emptyDir', 'No files')} />
          </div>
          <div style={{ width: 420, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
            <div style={toolbarStyle}>
              <span style={mutedStyle}>openEDU/tmp/</span>
              <input
                aria-label={t('dataAdmin.phone.resultFile', 'Result file')}
                style={{ ...inputStyle, flex: 1 }}
                value={resultDraft}
                disabled={aiRunning}
                onChange={(event) => {
                  resultTouched.current = true;
                  setResultDraft(event.target.value);
                }}
                onBlur={() => { commitResultName(); }}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              />
              <StyledButton
                disabled={aiRunning || normalizeJsonName(resultDraft) === targetFile}
                onClick={() => { commitResultName(); }}
              >
                {t('dataAdmin.phone.resultFileApply', 'Apply name')}
              </StyledButton>
            </div>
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
      {zoomImage && (
        <Modal title={zoomImage.name} onClose={() => setZoomImage(null)} width={1100}>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 200 }}>
            <img
              src={zoomImage.src}
              alt={zoomImage.name}
              style={{ maxWidth: '100%', maxHeight: '76vh', objectFit: 'contain', borderRadius: 6 }}
            />
          </div>
        </Modal>
      )}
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
