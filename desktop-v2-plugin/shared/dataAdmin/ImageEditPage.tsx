import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AdminPageProps } from './adminTypes';
import { adminCall, asString, errorMessage, pickRows, pickText } from './adminApi';
import { StyledButton } from './ui';
import { Modal, PageFrame, ProgressLine, Select, inputStyle, type Option } from './uiAdmin';
import {
  DEFAULT_OPTIONS,
  RATIO_OPTIONS,
  canvasOf,
  hasMaskArea,
  imageToCanvas,
  loadImage,
  makeMask,
  maskForInpaint,
  processImage,
  type EditOptions,
  type Point,
  type Stroke,
} from './imageEditCanvas';
import {
  DEFAULT_INPAINT_URL,
  fetchCurrentModel,
  fetchInstalledModels,
  fetchModelOptions,
  inpaint,
  switchModel,
  type ModelInfo,
  type ModelOption,
} from './imageEditAi';

const URL_KEY = 'openedu-imageedit.inpaint.url.v1';
const PROMPT_KEY = 'openedu-imageedit.inpaint.prompt.v1';
const MAX_SOURCE_SIDE = 2400;
const MAX_EDIT_SIDE = 1100;

interface EditFile {
  name: string;
  size: number;
  mtime: number;
}

function normalizeFile(value: unknown): EditFile {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    name: asString(row.name ?? row.file ?? row.rel),
    size: Number(row.size ?? 0),
    mtime: Number(row.mtime ?? 0),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readSetting(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeSetting(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下不保存设定 */
  }
}

function formatSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function extOf(format: EditOptions['format']): string {
  return format === 'image/png' ? '.png' : format === 'image/webp' ? '.webp' : '.jpg';
}

function outputName(name: string, opts: EditOptions, prefix: string, overwrite: boolean): string {
  const stem = name.replace(/\.[^.]+$/, '');
  const ext = extOf(opts.format);
  const clean = prefix.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60);
  return overwrite ? `${stem}${ext}` : `${clean}${stem}${ext}`;
}

function RangeRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="ie2-row">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="ie2-value">{`${value}${unit}`}</span>
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="ie2-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function ImageEditPage({
  dataApi,
  t,
  modelsUrl,
  locale,
}: AdminPageProps & { modelsUrl: string | null; locale: string }) {
  const [files, setFiles] = useState<EditFile[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [active, setActive] = useState('');
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [mode, setMode] = useState<'brush' | 'rect'>('brush');
  const [brush, setBrush] = useState(36);
  const [opts, setOpts] = useState<EditOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [zoom, setZoom] = useState(false);

  const [repair, setRepair] = useState<'none' | 'local' | 'ai'>('ai');
  const [repairedImage, setRepairedImage] = useState<HTMLImageElement | null>(null);
  const [repairKey, setRepairKey] = useState('');

  const [aiUrl, setAiUrl] = useState(() => readSetting(URL_KEY, DEFAULT_INPAINT_URL));
  const [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
  const [installedModels, setInstalledModels] = useState<ModelInfo[]>([]);
  const [currentModel, setCurrentModel] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [prompt, setPrompt] = useState(() => readSetting(PROMPT_KEY, ''));

  const [prefix, setPrefix] = useState('edit_');
  const [overwrite, setOverwrite] = useState(false);
  const [batchRepair, setBatchRepair] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const drawingRef = useRef(false);
  const draftRef = useRef<Stroke | null>(null);

  const activeOption = useMemo(
    () => modelOptions.find((item) => item.tag === selectedModel) ?? null,
    [modelOptions, selectedModel],
  );
  const maskKey = useMemo(
    () => `${active}|${source?.width ?? 0}x${source?.height ?? 0}|${opts.grow}|${opts.feather}|${JSON.stringify(strokes)}`,
    [active, source, opts.grow, opts.feather, strokes],
  );
  const repairReady = repair === 'ai' && !!repairedImage && repairKey === maskKey;

  const setOption = useCallback(<K extends keyof EditOptions>(key: K, value: EditOptions[K]) => {
    setOpts((prev) => ({ ...prev, [key]: value }));
  }, []);

  const invalidateRepair = useCallback(() => {
    setRepairedImage(null);
    setRepairKey('');
  }, []);

  const updateDraft = useCallback((next: Stroke | null) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  /* ────────────────── 清单与缩图 ────────────────── */

  const loadThumbs = useCallback(async (list: EditFile[]) => {
    for (const file of list.slice(0, 80)) {
      try {
        const raw = await adminCall<unknown>(dataApi, 'imageedit', 'readImage', { file: file.name });
        const url = pickText(raw, 'dataUrl', 'dataURL', 'url');
        if (!url) continue;
        const image = await loadImage(url);
        const scale = Math.min(1, 120 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = canvasOf(image.naturalWidth * scale, image.naturalHeight * scale);
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        const thumb = canvas.toDataURL('image/jpeg', 0.8);
        setThumbs((prev) => ({ ...prev, [file.name]: thumb }));
      } catch {
        /* 单张读不到不影响其它缩图 */
      }
    }
  }, [dataApi]);

  const loadFiles = useCallback(async () => {
    try {
      const raw = await adminCall<unknown>(dataApi, 'imageedit', 'list');
      const list = pickRows<unknown>(raw, 'files', 'entries', 'rows').map(normalizeFile).filter((item) => item.name);
      setFiles(list);
      setSelected((prev) => prev.filter((name) => list.some((item) => item.name === name)));
      setStatus(`${t('dataAdmin.imageEdit.source')}: openEDU/tmp · ${list.length}`);
      setError('');
      void loadThumbs(list);
    } catch (err) {
      setError(`${t('dataAdmin.imageEdit.loadFailed')}: ${errorMessage(err)}`);
    }
  }, [dataApi, loadThumbs]);

  const readCanvas = useCallback(async (name: string): Promise<HTMLCanvasElement> => {
    const raw = await adminCall<unknown>(dataApi, 'imageedit', 'readImage', { file: name });
    const url = pickText(raw, 'dataUrl', 'dataURL', 'url');
    if (!url) throw new Error(t('dataAdmin.imageEdit.readFailed'));
    const image = await loadImage(url);
    const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    return imageToCanvas(image, image.naturalWidth * scale, image.naturalHeight * scale);
  }, [dataApi]);

  const activate = useCallback(async (name: string) => {
    setActive(name);
    setStrokes([]);
    updateDraft(null);
    invalidateRepair();
    setError('');
    try {
      setSource(await readCanvas(name));
    } catch (err) {
      setSource(null);
      setError(`${t('dataAdmin.imageEdit.readFailed')}: ${errorMessage(err)}`);
    }
  }, [readCanvas, updateDraft, invalidateRepair]);

  useEffect(() => {
    void loadFiles();
    setStatus(t('dataAdmin.imageEdit.statusReady'));
  }, [loadFiles]);

  useEffect(() => { writeSetting(URL_KEY, aiUrl); }, [aiUrl]);
  useEffect(() => { writeSetting(PROMPT_KEY, prompt); }, [prompt]);
  useEffect(() => {
    void fetchModelOptions(modelsUrl, locale).then((options) => {
      setModelOptions(options);
      setSelectedModel((prev) => (options.some((item) => item.tag === prev) ? prev : options[0]?.tag ?? ''));
    });
  }, [modelsUrl, locale]);
  useEffect(() => {
    void loadModelState(false);
  }, []);

  /* ────────────────── 画布绘制与结果预览 ────────────────── */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    const scale = Math.min(1, MAX_EDIT_SIDE / Math.max(source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(source, 0, 0, width, height);
    const all = draft ? [...strokes, draft] : strokes;
    if (!all.length) return;
    const mask = makeMask(width, height, all, opts.grow, opts.feather);
    const tint = canvasOf(width, height);
    const tctx = tint.getContext('2d');
    if (!tctx) return;
    tctx.fillStyle = '#ff4040';
    tctx.fillRect(0, 0, width, height);
    tctx.globalCompositeOperation = 'destination-in';
    tctx.drawImage(mask, 0, 0);
    ctx.globalAlpha = 0.48;
    ctx.drawImage(tint, 0, 0);
    ctx.globalAlpha = 1;
  }, [source, strokes, draft, opts.grow, opts.feather]);

  useEffect(() => {
    if (!source) {
      setResult('');
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      try {
        const out = processImage(source, opts, strokes, repair, repairReady ? repairedImage : null);
        if (!cancelled) setResult(out);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, opts, strokes, repair, repairReady, repairedImage]);

  /* ────────────────── 擦除笔画 ────────────────── */

  function pointOf(event: ReactPointerEvent<HTMLCanvasElement>): { point: Point; width: number } {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      point: {
        x: clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
        y: clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
      },
      width: Math.max(1, rect.width),
    };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!source || busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    const { point, width } = pointOf(event);
    updateDraft({
      mode,
      points: mode === 'brush' ? [point] : [point, point],
      size: brush / width,
    });
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const { point } = pointOf(event);
    const current = draftRef.current;
    if (!current) return;
    updateDraft(
      current.mode === 'brush'
        ? { ...current, points: [...current.points, point] }
        : { ...current, points: [current.points[0], point] },
    );
  }

  function onPointerUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const committed = draftRef.current;
    updateDraft(null);
    if (committed) {
      setStrokes((prev) => [...prev, committed]);
      invalidateRepair();
    }
  }

  function undo() {
    setStrokes((prev) => prev.slice(0, -1));
    invalidateRepair();
  }

  function clearMask() {
    setStrokes([]);
    updateDraft(null);
    invalidateRepair();
  }

  /* ────────────────── 本机模型与修补 ────────────────── */

  /** 读取服务当前模型与本机已装模型；silent=true 时不动状态列（用于开场自动载入）。 */
  async function loadModelState(silent = false): Promise<boolean> {
    try {
      const current = await fetchCurrentModel(aiUrl);
      setCurrentModel(current.name);
      if (!silent) setStatus(`${t('dataAdmin.imageEdit.aiOnline')} · ${current.name}`);
      let installed: ModelInfo[] = [];
      try {
        installed = await fetchInstalledModels(aiUrl);
      } catch {
        /* 服务版本较旧时仍可显示当前模型 */
      }
      setInstalledModels(installed);
      if (!silent) {
        setStatus(`${t('dataAdmin.imageEdit.aiOnline')} · ${current.name} · ${t('dataAdmin.imageEdit.aiInstalled').replace('{n}', String(installed.length))}`);
      }
      setError('');
      return true;
    } catch (err) {
      if (!silent) setError(`${t('dataAdmin.imageEdit.aiOffline')}: ${errorMessage(err)}`);
      return false;
    }
  }

  /** 选中清单里的模型后由本机服务下载权重，等同于安装。 */
  async function installModel() {
    if (!selectedModel) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError('');
    setStatus(t('dataAdmin.imageEdit.aiInstalling').replace('{name}', selectedModel));
    try {
      const info = await switchModel(aiUrl, selectedModel, controller.signal);
      setCurrentModel(info.name);
      setInstalledModels(await fetchInstalledModels(aiUrl));
      setStatus(t('dataAdmin.imageEdit.aiInstallDone').replace('{name}', info.name));
    } catch (err) {
      if (controller.signal.aborted) setStatus(t('dataAdmin.imageEdit.stopped'));
      else setError(`${t('dataAdmin.imageEdit.aiInstallFailed')}: ${errorMessage(err)}`);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  /** 当前所选模型需要提示词时才传，轻量擦除模型完全不用填东西。 */
  function promptForModel(): string {
    return activeOption?.prompt ? prompt : '';
  }

  async function repairImage(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<HTMLImageElement> {
    const mask = makeMask(canvas.width, canvas.height, strokes, opts.grow, opts.feather);
    const dataUrl = await inpaint(
      aiUrl,
      canvas.toDataURL('image/png'),
      maskForInpaint(mask),
      { prompt: promptForModel() },
      signal,
    );
    if (!dataUrl) throw new Error(t('dataAdmin.imageEdit.repairNoResult'));
    return loadImage(dataUrl);
  }

  async function runRepair() {
    if (!source) return;
    const mask = makeMask(source.width, source.height, strokes, opts.grow, opts.feather);
    if (!hasMaskArea(mask)) {
      setStatus(t('dataAdmin.imageEdit.repairNeedMask'));
      return;
    }
    if (repair !== 'ai') {
      setStatus(t('dataAdmin.imageEdit.repairHint'));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError('');
    setStatus(t('dataAdmin.imageEdit.repairBusy'));
    try {
      const image = await repairImage(source, controller.signal);
      setRepairedImage(image);
      setRepairKey(maskKey);
      setStatus(t('dataAdmin.imageEdit.repairDone'));
    } catch (err) {
      if (controller.signal.aborted) {
        setStatus(t('dataAdmin.imageEdit.stopped'));
      } else {
        // 本机服务未启动时仍能完成「擦掉文字并修补」的流程。
        setRepair('local');
        invalidateRepair();
        setStatus(t('dataAdmin.imageEdit.repairFallback').replace('{error}', errorMessage(err)));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  /* ────────────────── 保存与批量 ────────────────── */

  async function saveCurrent() {
    if (!active || !result) return;
    setBusy(true);
    try {
      const saved = await adminCall<{ name?: string }>(dataApi, 'imageedit', 'saveImage', {
        file: outputName(active, opts, prefix, overwrite),
        dataUrl: result,
        overwrite,
      });
      setStatus(`${t('dataAdmin.imageEdit.saveDone')}: ${asString(saved?.name)}`);
      setError('');
      void loadFiles();
    } catch (err) {
      setError(`${t('dataAdmin.imageEdit.saveFailed')}: ${errorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function saveBatch() {
    if (!selected.length) {
      setStatus(t('dataAdmin.imageEdit.batchEmpty'));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError('');
    setProgress({ done: 0, total: selected.length });
    let ok = 0;
    let failed = 0;
    const failures: string[] = [];
    const notes: string[] = [];
    for (const name of selected) {
      if (controller.signal.aborted) break;
      try {
        setStatus(`${t('dataAdmin.imageEdit.batchBusy')}: ${t('dataAdmin.imageEdit.processing').replace('{name}', name)}`);
        const canvas = name === active && source ? source : await readCanvas(name);
        let repaired: HTMLImageElement | null = null;
        let usedRepair = repair;
        if (repair === 'ai') {
          try {
            if (name === active && repairReady) {
              repaired = repairedImage;
            } else if (batchRepair && strokes.length) {
              repaired = await repairImage(canvas, controller.signal);
            }
          } catch (err) {
            if (controller.signal.aborted) throw err;
            // 单张 AI 修补失败不中断整批，退回本机修补。
            notes.push(`${name} → ${t('dataAdmin.imageEdit.repairLocal')}`);
            repaired = null;
          }
          if (!repaired) usedRepair = 'local';
        }
        const out = processImage(canvas, opts, strokes, usedRepair, repaired);
        await adminCall(dataApi, 'imageedit', 'saveImage', {
          file: outputName(name, opts, prefix, overwrite),
          dataUrl: out,
          overwrite,
        });
        ok += 1;
      } catch (err) {
        failed += 1;
        failures.push(`${name}: ${errorMessage(err)}`);
      }
      setProgress((prev) => ({ ...prev, done: prev.done + 1 }));
    }
    abortRef.current = null;
    setBusy(false);
    const summary = t('dataAdmin.imageEdit.batchDone').replace('{n}', String(ok)).replace('{m}', String(failed));
    const detail = notes.length ? `\n${notes.slice(0, 5).join('\n')}` : '';
    setStatus(`${controller.signal.aborted ? `${t('dataAdmin.imageEdit.stopped')} · ` : ''}${summary}${detail}`);
    if (failures.length) setError(`${t('dataAdmin.imageEdit.saveFailed')}:\n${failures.slice(0, 8).join('\n')}`);
    void loadFiles();
  }

  function downloadResult() {
    if (!result) return;
    const anchor = document.createElement('a');
    anchor.href = result;
    anchor.download = outputName(active || 'image.jpg', opts, prefix, overwrite);
    anchor.click();
  }

  const ratioOptions: Option[] = RATIO_OPTIONS.map((item) => ({
    value: item.value,
    label: item.value === 'original'
      ? t('dataAdmin.imageEdit.ratioOriginal')
      : item.value === 'custom' ? t('dataAdmin.imageEdit.ratioCustom') : item.label,
  }));
  const repairOptions: Option[] = [
    { value: 'ai', label: t('dataAdmin.imageEdit.repairAi') },
    { value: 'local', label: t('dataAdmin.imageEdit.repairLocal') },
    { value: 'none', label: t('dataAdmin.imageEdit.repairNone') },
  ];
  const modelSelectOptions: Option[] = modelOptions.length
    ? modelOptions.map((item) => ({ value: item.tag, label: item.label }))
    : [{ value: '', label: '—' }];

  return (
    <PageFrame status={status} error={error}>
      <div className="ie2-toolbar">
        <StyledButton onClick={() => void loadFiles()}>{t('dataAdmin.imageEdit.refresh')}</StyledButton>
        <span className="ie2-badge">openEDU/tmp · {files.length}</span>
        <span className="ie2-badge">{t('dataAdmin.imageEdit.selected').replace('{n}', String(selected.length))}</span>
        <StyledButton onClick={() => setSelected(files.map((item) => item.name))}>{t('dataAdmin.imageEdit.selectAll')}</StyledButton>
        <StyledButton onClick={() => setSelected([])}>{t('dataAdmin.imageEdit.clearSelection')}</StyledButton>
        <StyledButton onClick={() => setOpts(DEFAULT_OPTIONS)}>{t('dataAdmin.imageEdit.resetTransform')}</StyledButton>
        {busy ? (
          <StyledButton onClick={stop}>{t('dataAdmin.imageEdit.repairStop')}</StyledButton>
        ) : (
          <StyledButton variant="primary" onClick={() => void saveBatch()}>{t('dataAdmin.imageEdit.saveBatch')}</StyledButton>
        )}
      </div>

      <div className="ie2-body">
        <aside className="ie2-panel ie2-files">
          {files.length === 0 ? <div className="ie2-empty">{t('dataAdmin.imageEdit.empty')}</div> : null}
          {files.map((file) => (
            <div
              key={file.name}
              className={`ie2-file ${active === file.name ? 'is-active' : ''}`}
              onClick={() => void activate(file.name)}
            >
              <input
                type="checkbox"
                aria-label={`select ${file.name}`}
                checked={selected.includes(file.name)}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((prev) => (checked ? [...new Set([...prev, file.name])] : prev.filter((name) => name !== file.name)));
                }}
              />
              {thumbs[file.name] ? <img src={thumbs[file.name]} alt={file.name} /> : null}
              <span className="ie2-file__name" title={`${file.name} · ${formatSize(file.size)}`}>{file.name}</span>
            </div>
          ))}
        </aside>

        <main className="ie2-editor">
          <div className="ie2-editor-head">
            <strong>{active || t('dataAdmin.imageEdit.noActive')}</strong>
            <StyledButton onClick={() => setMode('brush')} variant={mode === 'brush' ? 'primary' : 'default'}>{t('dataAdmin.imageEdit.brush')}</StyledButton>
            <StyledButton onClick={() => setMode('rect')} variant={mode === 'rect' ? 'primary' : 'default'}>{t('dataAdmin.imageEdit.rect')}</StyledButton>
            <label className="ie2-check">
              {t('dataAdmin.imageEdit.brushSize')}
              <input
                type="range"
                aria-label={t('dataAdmin.imageEdit.brushSize')}
                min={4}
                max={140}
                value={brush}
                onChange={(event) => setBrush(Number(event.target.value))}
                style={{ width: 90 }}
              />
              <span className="ie2-value">{brush}</span>
            </label>
            <StyledButton onClick={undo} disabled={!strokes.length}>{t('dataAdmin.imageEdit.undo')}</StyledButton>
            <StyledButton onClick={clearMask} disabled={!strokes.length}>{t('dataAdmin.imageEdit.clearMask')}</StyledButton>
            <span className="ie2-badge">{t('dataAdmin.imageEdit.maskCount').replace('{n}', String(strokes.length))}</span>
          </div>

          <div className="ie2-stage">
            <section className="ie2-panel ie2-pane">
              <div className="ie2-pane__head"><span>{t('dataAdmin.imageEdit.editor')}</span></div>
              <div className="ie2-pane__view">
                {source ? (
                  <canvas
                    ref={canvasRef}
                    className="ie2-canvas"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  />
                ) : (
                  <div className="ie2-empty">{t('dataAdmin.imageEdit.noActive')}</div>
                )}
              </div>
            </section>
            <section className="ie2-panel ie2-pane">
              <div className="ie2-pane__head">
                <span>{t('dataAdmin.imageEdit.preview')}</span>
                <StyledButton onClick={() => setZoom(true)} disabled={!result}>{t('dataAdmin.imageEdit.zoom')}</StyledButton>
              </div>
              <div className="ie2-pane__view">
                {result ? <img src={result} alt={t('dataAdmin.imageEdit.preview')} /> : <div className="ie2-empty">{t('dataAdmin.imageEdit.noActive')}</div>}
              </div>
            </section>
          </div>
          <div className="ie2-hint">{t('dataAdmin.imageEdit.eraseHint')}</div>
          {busy && progress.total > 0 ? <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.imageEdit.batchBusy')} /> : null}
        </main>

        <aside className="ie2-panel ie2-settings">
          <div className="ie2-section">
            <div className="ie2-section__title">{t('dataAdmin.imageEdit.section.erase')}</div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.repairMode')}</span>
              <Select
                value={repair}
                options={repairOptions}
                onChange={(value) => { setRepair(value as 'none' | 'local' | 'ai'); invalidateRepair(); }}
                style={{ flex: 1 }}
              />
            </div>
            <RangeRow label={t('dataAdmin.imageEdit.grow')} value={opts.grow} min={0} max={10} step={0.5} unit="%" onChange={(value) => { setOption('grow', value); invalidateRepair(); }} />
            <RangeRow label={t('dataAdmin.imageEdit.feather')} value={opts.feather} min={0} max={10} step={0.5} unit="%" onChange={(value) => { setOption('feather', value); invalidateRepair(); }} />
            <div className="ie2-actions">
              <StyledButton variant="primary" onClick={() => void runRepair()} disabled={busy || !source || repair !== 'ai'}>
                {busy ? t('dataAdmin.imageEdit.repairBusy') : t('dataAdmin.imageEdit.repairRun')}
              </StyledButton>
            </div>
            {repair === 'ai' && strokes.length > 0 && !repairReady ? (
              <p className="ie2-hint">{t('dataAdmin.imageEdit.repairStale')}</p>
            ) : null}
            <p className="ie2-hint">{t('dataAdmin.imageEdit.repairHint')}</p>
          </div>

          <div className="ie2-section">
            <div className="ie2-section__title">{t('dataAdmin.imageEdit.section.ai')}</div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.aiUrl')}</span>
              <input type="text" value={aiUrl} style={inputStyle} onChange={(event) => setAiUrl(event.target.value)} />
            </div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.aiCurrentModel')}</span>
              <span className="ie2-badge">{currentModel || '—'}</span>
              <span style={{ fontSize: 11, opacity: 0.7 }}>
                {t('dataAdmin.imageEdit.aiInstalled').replace('{n}', String(installedModels.length))}
              </span>
            </div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.aiOptions')}</span>
              <Select value={selectedModel} options={modelSelectOptions} onChange={setSelectedModel} style={{ flex: 1 }} />
            </div>
            {activeOption?.hint ? <p className="ie2-hint">{activeOption.hint}</p> : null}
            {activeOption?.prompt ? (
              <div className="ie2-row">
                <span>{t('dataAdmin.imageEdit.aiPrompt')}</span>
                <input type="text" value={prompt} style={inputStyle} onChange={(event) => setPrompt(event.target.value)} />
              </div>
            ) : null}
            <div className="ie2-actions">
              <StyledButton variant="primary" onClick={() => void installModel()} disabled={busy || !selectedModel}>
                {t('dataAdmin.imageEdit.aiInstall')}
              </StyledButton>
              <StyledButton onClick={() => void loadModelState()}>{t('dataAdmin.imageEdit.aiCheck')}</StyledButton>
            </div>
            {modelOptions.length === 0 ? (
              <p className="ie2-hint">{t('dataAdmin.imageEdit.aiNoOptions')}</p>
            ) : (
              <p className="ie2-hint">{t('dataAdmin.imageEdit.aiOptionHint')}</p>
            )}
          </div>

          <div className="ie2-section">
            <div className="ie2-section__title">{t('dataAdmin.imageEdit.section.transform')}</div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.ratio')}</span>
              <Select value={opts.ratio} options={ratioOptions} onChange={(value) => setOption('ratio', value)} style={{ flex: 1 }} />
            </div>
            {opts.ratio === 'custom' ? (
              <div className="ie2-row">
                <span>{t('dataAdmin.imageEdit.customRatio')}</span>
                <input type="text" value={opts.customRatio} style={inputStyle} onChange={(event) => setOption('customRatio', event.target.value)} />
              </div>
            ) : null}
            {opts.ratio !== 'original' ? (
              <RangeRow label={t('dataAdmin.imageEdit.size')} value={opts.size} min={256} max={4096} step={64} unit="px" onChange={(value) => setOption('size', value)} />
            ) : null}
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.background')}</span>
              <input type="color" value={opts.background} aria-label={t('dataAdmin.imageEdit.background')} onChange={(event) => setOption('background', event.target.value)} />
              <input type="text" value={opts.background} style={inputStyle} onChange={(event) => setOption('background', event.target.value)} />
            </div>
            <div className="ie2-checks">
              <Check label={t('dataAdmin.imageEdit.transparent')} checked={opts.transparent} onChange={(value) => setOption('transparent', value)} />
              <Check label={t('dataAdmin.imageEdit.center')} checked={opts.center} onChange={(value) => setOption('center', value)} />
              <Check label={t('dataAdmin.imageEdit.trim')} checked={opts.trim} onChange={(value) => setOption('trim', value)} />
              <Check label={t('dataAdmin.imageEdit.flipH')} checked={opts.flipH} onChange={(value) => setOption('flipH', value)} />
              <Check label={t('dataAdmin.imageEdit.flipV')} checked={opts.flipV} onChange={(value) => setOption('flipV', value)} />
            </div>
            <RangeRow label={t('dataAdmin.imageEdit.rotation')} value={opts.rotation} min={-180} max={180} unit="°" onChange={(value) => setOption('rotation', value)} />
            <RangeRow label={t('dataAdmin.imageEdit.scale')} value={opts.scale} min={10} max={300} unit="%" onChange={(value) => setOption('scale', value)} />
            {!opts.center ? (
              <>
                <RangeRow label={t('dataAdmin.imageEdit.offsetX')} value={opts.offsetX} min={-50} max={50} unit="%" onChange={(value) => setOption('offsetX', value)} />
                <RangeRow label={t('dataAdmin.imageEdit.offsetY')} value={opts.offsetY} min={-50} max={50} unit="%" onChange={(value) => setOption('offsetY', value)} />
              </>
            ) : null}
            <RangeRow label={t('dataAdmin.imageEdit.padding')} value={opts.padding} min={0} max={40} unit="%" onChange={(value) => setOption('padding', value)} />
            <RangeRow label={t('dataAdmin.imageEdit.brightness')} value={opts.brightness} min={0} max={200} unit="%" onChange={(value) => setOption('brightness', value)} />
            <RangeRow label={t('dataAdmin.imageEdit.contrast')} value={opts.contrast} min={0} max={200} unit="%" onChange={(value) => setOption('contrast', value)} />
            <RangeRow label={t('dataAdmin.imageEdit.saturation')} value={opts.saturation} min={0} max={200} unit="%" onChange={(value) => setOption('saturation', value)} />
            <RangeRow label={t('dataAdmin.imageEdit.blur')} value={opts.blur} min={0} max={10} step={0.5} unit="px" onChange={(value) => setOption('blur', value)} />
          </div>

          <div className="ie2-section">
            <div className="ie2-section__title">{t('dataAdmin.imageEdit.section.output')}</div>
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.format')}</span>
              <Select
                value={opts.format}
                options={[
                  { value: 'image/jpeg', label: 'JPG' },
                  { value: 'image/png', label: 'PNG' },
                  { value: 'image/webp', label: 'WebP' },
                ]}
                onChange={(value) => setOption('format', value as EditOptions['format'])}
                style={{ flex: 1 }}
              />
            </div>
            <RangeRow label={t('dataAdmin.imageEdit.quality')} value={Math.round(opts.quality * 100)} min={30} max={100} unit="%" onChange={(value) => setOption('quality', value / 100)} />
            <div className="ie2-row">
              <span>{t('dataAdmin.imageEdit.prefix')}</span>
              <input type="text" value={prefix} style={inputStyle} onChange={(event) => setPrefix(event.target.value)} />
            </div>
            <div className="ie2-checks">
              <Check label={t('dataAdmin.imageEdit.overwrite')} checked={overwrite} onChange={setOverwrite} />
              <Check label={t('dataAdmin.imageEdit.batchRepair')} checked={batchRepair} onChange={setBatchRepair} />
            </div>
            <div className="ie2-actions">
              <StyledButton variant="primary" onClick={() => void saveCurrent()} disabled={!result || busy}>{t('dataAdmin.imageEdit.save')}</StyledButton>
              <StyledButton onClick={downloadResult} disabled={!result}>{t('dataAdmin.imageEdit.download')}</StyledButton>
            </div>
            <p className="ie2-hint">{t('dataAdmin.imageEdit.note')}</p>
          </div>
        </aside>
      </div>

      {zoom && result ? (
        <Modal title={t('dataAdmin.imageEdit.preview')} onClose={() => setZoom(false)} width={1000}>
          <img className="ie2-zoom" src={result} alt={t('dataAdmin.imageEdit.preview')} />
        </Modal>
      ) : null}
    </PageFrame>
  );
}
