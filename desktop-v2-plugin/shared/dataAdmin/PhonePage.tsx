import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { PluginLocale } from '../pluginI18n';
import type { ContentApi } from '../pluginTypes';
import type { AdminPageProps, PhoneFileEntry } from './adminTypes';
import { adminCall, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import {
  AI_AUTO_TRANSLATE_KEY,
  AI_MODEL_KEY,
  AI_TEMPLATE_KEY,
  AI_URL_KEY,
  DEFAULT_OLLAMA_URL,
  appendBookItems,
  appendTemplateItems,
  applyEditableText,
  applyTemplateText,
  applyExternalText,
  chapterImageLink,
  clearEditableText,
  collectDoneImages,
  fetchInstalledModels,
  fetchTemplateText,
  fetchTemplates,
  fetchVisionModels,
  fetchVisionOptions,
  imageBase64,
  matchesTemplateImage,
  pullVisionModel,
  readSetting,
  renderEditableText,
  templateLayout,
  transcribeImage,
  translateBookEnglish,
  translateToEnglish,
  writeSetting,
  type OcrItem,
  type TemplateOption,
  type VisionModel,
  type VisionOption,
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

/* ────────────────── 手动攫取图：擦除文字/背景 → 置中 → 纯色背景 → JPG ────────────────── */

interface ImageExtractTarget {
  name: string;
  src: string;
  imageLink: string;
}

interface Point {
  x: number;
  y: number;
}

const MAX_EDIT_SIDE = 1600;
const ALPHA_THRESHOLD = 12;

/** 依擦除后剩下的不透明像素取包围盒，等比缩到画布 90% 并置中，再叠纯色背景。 */
function compositeCentered(mask: HTMLCanvasElement, background: string): string {
  const { width, height } = mask;
  const context = mask.getContext('2d');
  if (!context || !width || !height) return '';
  const pixels = context.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= ALPHA_THRESHOLD) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  if (maxX < minX || maxY < minY) return out.toDataURL('image/jpeg', 0.9);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const scale = Math.min((width * 0.9) / cropW, (height * 0.9) / cropH);
  const drawW = cropW * scale;
  const drawH = cropH * scale;
  ctx.drawImage(mask, minX, minY, cropW, cropH, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
  return out.toDataURL('image/jpeg', 0.9);
}

function ImageExtractModal({
  dataApi,
  t,
  target,
  onClose,
  onSaved,
}: {
  dataApi: AdminPageProps['dataApi'];
  t: AdminPageProps['t'];
  target: ImageExtractTarget;
  onClose: () => void;
  onSaved: (file: string, dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef<Point | null>(null);
  const [result, setResult] = useState('');
  const [background, setBackground] = useState('#ffffff');
  const [brush, setBrush] = useState(28);
  const [mode, setMode] = useState<'brush' | 'rect'>('brush');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedFile, setSavedFile] = useState('');
  const [showLarge, setShowLarge] = useState(false);

  /** 原图先缩到 1600px 内再编辑，避免大图每次笔刷都扫描上千万像素。 */
  const paintSource = useCallback((color: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, MAX_EDIT_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      setResult(compositeCentered(canvas, color));
    };
    image.onerror = () => setError(t('dataAdmin.phone.imageLoadFailed', '图片读取失败'));
    image.src = target.src;
  }, [target.src, t]);

  useEffect(() => { paintSource('#ffffff'); }, [paintSource]);

  const render = (color: string) => {
    if (canvasRef.current) setResult(compositeCentered(canvasRef.current, color));
  };

  const pointOf = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  const erase = (from: Point, to: Point, rectangular: boolean) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    if (rectangular) {
      ctx.fillRect(
        Math.min(from.x, to.x),
        Math.min(from.y, to.y),
        Math.abs(to.x - from.x),
        Math.abs(to.y - from.y),
      );
    } else {
      ctx.lineWidth = brush * 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.restore();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointOf(event);
    drawing.current = point;
    if (mode === 'brush') erase(point, point, false);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || mode !== 'brush') return;
    const point = pointOf(event);
    erase(drawing.current, point, false);
    drawing.current = point;
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const start = drawing.current;
    const end = pointOf(event);
    drawing.current = null;
    if (mode === 'rect') erase(start, end, true);
    render(background);
  };

  const save = async () => {
    if (!target.imageLink || !result || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await adminCall<unknown>(dataApi, 'phone', 'saveImage', {
        file: target.imageLink,
        dataUrl: result,
      });
      const file = pickText(response, 'file') || `tmp/${target.imageLink}`;
      setSavedFile(file);
      onSaved(file, result);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.imageSaveFailed', '保存图片失败')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`${t('dataAdmin.phone.imageExtract', '攫取图')} · ${target.name}`} onClose={onClose} width={1180}>
      <div style={toolbarStyle}>
        <Select
          value={mode}
          options={[
            { value: 'brush', label: t('dataAdmin.phone.imageBrush', '擦除画笔') },
            { value: 'rect', label: t('dataAdmin.phone.imageRect', '框选擦除') },
          ]}
          onChange={(value) => setMode(value === 'rect' ? 'rect' : 'brush')}
          style={{ width: 140 }}
        />
        <span style={mutedStyle}>{t('dataAdmin.phone.imageBrushSize', '笔刷')}</span>
        <input type="range" min={6} max={120} value={brush} onChange={(event) => setBrush(Number(event.target.value))} />
        <span style={mutedStyle}>{brush}</span>
        <span style={mutedStyle}>{t('dataAdmin.phone.imageBackground', '背景色')}</span>
        <input type="color" value={background} onChange={(event) => { setBackground(event.target.value); render(event.target.value); }} />
        <StyledButton onClick={() => paintSource(background)}>{t('dataAdmin.phone.imageReset', '还原')}</StyledButton>
        <StyledButton variant="primary" onClick={() => void save()} disabled={busy || !result || !target.imageLink}>
          {t('dataAdmin.phone.imageSave', '满意，保存 JPG')}
        </StyledButton>
      </div>
      <div style={{ ...mutedStyle, marginBottom: 6 }}>
        {t('dataAdmin.phone.imageHint', '左图用画笔或框选擦掉文字和背景，右边即时显示置中、换好背景的成品；满意再保存。')}
      </div>
      {!target.imageLink && <div style={{ color: '#c0392b', marginBottom: 6 }}>{t('dataAdmin.phone.imageNeedOcr', '请先执行 AI 文字擷取，让这张图对应一个章节。')}</div>}
      {error && <div style={{ color: '#c0392b', marginBottom: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { drawing.current = null; }}
            style={{ maxWidth: '100%', maxHeight: '64vh', cursor: 'crosshair', touchAction: 'none', border: '1px solid #ddd', borderRadius: 6 }}
          />
        </div>
        <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
          {result
            ? <img src={result} alt={t('dataAdmin.phone.imageResult', '勾完的图')} style={{ maxWidth: '100%', maxHeight: '64vh', objectFit: 'contain', border: '1px solid #ddd', borderRadius: 6 }} />
            : <span style={mutedStyle}>{t('dataAdmin.phone.imageResult', '勾完的图')}</span>}
          <div style={{ ...toolbarStyle, justifyContent: 'center', marginTop: 6 }}>
            <StyledButton disabled={!result} onClick={() => setShowLarge(true)}>{t('dataAdmin.phone.imageZoom', '放大成品')}</StyledButton>
          </div>
          <div style={mutedStyle}>{savedFile || `openEDU/tmp/${target.imageLink || '?.jpg'}`}</div>
        </div>
      </div>
      {showLarge && result && (
        <div
          onClick={() => setShowLarge(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, cursor: 'zoom-out' }}
        >
          <img src={result} alt={t('dataAdmin.phone.imageResult', '勾完的图')} style={{ maxWidth: '96vw', maxHeight: '94vh', objectFit: 'contain' }} />
        </div>
      )}
    </Modal>
  );
}

export function PhonePage({
  dataApi,
  t,
  modelsUrl = null,
  locale = 'zh-CN',
  contentApi = null,
}: AdminPageProps & {
  modelsUrl?: string | null;
  locale?: PluginLocale;
  contentApi?: ContentApi | null;
}) {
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
  const [extractTarget, setExtractTarget] = useState<ImageExtractTarget | null>(null);
  const [extractPreview, setExtractPreview] = useState<{ file: string; src: string } | null>(null);
  const [visionOptions, setVisionOptions] = useState<VisionOption[]>([]);
  const [pulling, setPulling] = useState('');
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [templatePath, setTemplatePath] = useState(() => readSetting(AI_TEMPLATE_KEY, ''));
  const [templateRaw, setTemplateRaw] = useState('');
  const [templateError, setTemplateError] = useState('');
  const [autoTranslate, setAutoTranslate] = useState(
    () => readSetting(AI_AUTO_TRANSLATE_KEY, '') === '1',
  );
  const resultTouched = useRef(false);
  const aiAbortRef = useRef<AbortController | null>(null);
  const pullAbortRef = useRef<AbortController | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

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

  /** 模板清单来自 JsonTemplate/templates.json；浏览器无法列举 CDN 目录。 */
  useEffect(() => {
    if (!contentApi) return;
    let active = true;
    void (async () => {
      try {
        const list = await fetchTemplates(contentApi.assetUrl('JsonTemplate', 'templates.json'));
        if (!active) return;
        setTemplates(list);
        setTemplateError(
          list.length ? '' : tRef.current('dataAdmin.phone.templateEmpty', '模板清单里没有 .json 模板'),
        );
      } catch {
        if (active) setTemplateError(tRef.current('dataAdmin.phone.templateFailed', '模板清单读取失败'));
      }
    })();
    return () => { active = false; };
  }, [contentApi]);

  /** 选中具体 .json 模板后再读取它的内容，作为生成 JSON 的骨架。 */
  useEffect(() => {
    if (!contentApi || !templatePath) {
      setTemplateRaw('');
      return;
    }
    let active = true;
    setTemplateRaw('');
    void (async () => {
      try {
        const text = await fetchTemplateText(contentApi.assetUrl('JsonTemplate', templatePath));
        if (!active) return;
        setTemplateRaw(text);
        setTemplateError('');
      } catch {
        if (active) setTemplateError(tRef.current('dataAdmin.phone.templateFailed', '模板内容读取失败'));
      }
    })();
    return () => { active = false; };
  }, [contentApi, templatePath]);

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

  const loadAiModels = useCallback(async (options: VisionOption[] = visionOptions) => {
    try {
      const [list, installed] = await Promise.all([
        fetchVisionModels(aiUrl),
        fetchInstalledModels(aiUrl),
      ]);
      // 清单里标注可看图的模型即使没宣告 vision capability 也要能选。
      const allowed = new Set(options.map((item) => item.tag));
      const extra = installed
        .filter((name) => allowed.has(name) && !list.some((item) => item.name === name))
        .map((name) => ({ name, size: 0 }));
      const merged = [...list, ...extra];
      setAiModels(merged);
      setAiModel((previous) =>
        merged.some((item) => item.name === previous) ? previous : merged[0]?.name ?? '',
      );
      setStatus(`${t('dataAdmin.phone.aiModelsLoaded')}: ${merged.length}`);
    } catch (reason) {
      setAiModels([]);
      setError(`${t('dataAdmin.phone.aiModelsFailed')}: ${errorMessage(reason)}`);
    }
  }, [aiUrl, t, visionOptions]);

  const startPull = async () => {
    const tag = aiModel;
    if (!tag || pulling || aiModels.some((item) => item.name === tag)) return;
    const controller = new AbortController();
    pullAbortRef.current = controller;
    setPulling(tag);
    setError('');
    try {
      await pullVisionModel(aiUrl, tag, (progress) => {
        const percent = progress.total && typeof progress.completed === 'number'
          ? ` ${Math.round((progress.completed / progress.total) * 100)}%`
          : '';
        setStatus(`${t('dataAdmin.phone.modelPulling')}: ${tag}${progress.status ? ` · ${progress.status}` : ''}${percent}`);
      }, controller.signal);
      await loadAiModels();
      setAiModel(tag);
      setStatus(`${t('dataAdmin.phone.modelPulled')}: ${tag}`);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(`${t('dataAdmin.phone.modelPullFailed')}: ${errorMessage(reason)}`);
      }
    } finally {
      pullAbortRef.current = null;
      setPulling('');
    }
  };

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    void (async () => {
      const options = await fetchVisionOptions(modelsUrl, locale);
      setVisionOptions(options);
      await loadAiModels(options);
    })();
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

  const installedNames = useMemo(() => new Set(aiModels.map((item) => item.name)), [aiModels]);
  const selectedInstalled = installedNames.has(aiModel);
  const selectedOption = useMemo(() => visionOptions.find((item) => item.tag === aiModel), [visionOptions, aiModel]);
  const templateInfo = useMemo(() => templateLayout(templateRaw), [templateRaw]);
  const modelChoices = useMemo(() => [
    ...aiModels.map((item) => ({ value: item.name, label: `${t('dataAdmin.phone.modelInstalled')} · ${item.name}` })),
    ...visionOptions
      .filter((item) => !installedNames.has(item.tag))
      .map((item) => ({
        value: item.tag,
        label: `${t('dataAdmin.phone.modelAvailable')} · ${item.tag}${item.size ? ` (${item.size})` : ''}${item.label ? ` — ${item.label}` : ''}`,
      })),
  ], [aiModels, visionOptions, installedNames, t]);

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

  /** 用同一个本机 Ollama 模型把已攫取的中文补成英文；可单独执行或攫取后自动执行。 */
  const runTranslation = async (sourceJson?: string) => {
    if (aiRunning) return;
    if (!aiModel || !installedNames.has(aiModel)) {
      setError(t('dataAdmin.phone.modelNotInstalled'));
      return;
    }
    const outputFile = commitResultName();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiRunning(true);
    setError('');
    setLogText('');
    setStatus(t('dataAdmin.phone.translateBusy'));
    try {
      let json = sourceJson;
      if (json === undefined) {
        try {
          const result = await adminCall<unknown>(dataApi, 'phone', 'readJson', { file: outputFile });
          json = pickText(result, 'json', 'content', 'text');
        } catch {
          json = '';
        }
      }
      const result = await translateBookEnglish(
        json,
        (chinese, signal) => translateToEnglish(aiUrl, aiModel, chinese, signal),
        controller.signal,
        (done, total) => setProgress({ done, total }),
      );
      await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json: result.json });
      setContentJson(result.json);
      setEditableText(renderEditableText(result.json));
      setSavedFile(`tmp/${outputFile}`);
      setLogText(result.failed.join('\n'));
      setStatus(
        `${t('dataAdmin.phone.translateDone')}: ${result.translated}` +
          ` · ${t('dataAdmin.phone.translateSkipped')}: ${result.skipped}` +
          (result.failed.length ? ` · ${t('dataAdmin.phone.aiFailed')}: ${result.failed.length}` : '') +
          (controller.signal.aborted ? ` · ${t('dataAdmin.phone.aiStopped')}` : ''),
      );
      if (result.failed.length) setError(t('dataAdmin.phone.translateFailed'));
    } catch (reason) {
      setError(`${t('dataAdmin.phone.translateFailed')}: ${errorMessage(reason)}`);
    } finally {
      aiAbortRef.current = null;
      setAiRunning(false);
    }
  };

  /** 大模型批量文字攫取：原图逐张识别，结果即时写进 openEDU/tmp 的 JSON，中断后可续跑。 */
  const runAiOcr = async () => {
    if (aiRunning || busy) return;
    if (!aiModel || !installedNames.has(aiModel)) {
      setError(t('dataAdmin.phone.modelNotInstalled'));
      return;
    }
    if (templatePath && !templateRaw) {
      setError(t('dataAdmin.phone.templateNotReady', '模板内容还没载入，请稍候或重新选一次模板'));
      return;
    }
    const targets = selectedFiles.filter((file) => IMAGE_RE.test(file.name));
    if (targets.length === 0) {
      setError(t('dataAdmin.phone.noImageSelected') ?? t('dataAdmin.phone.empty'));
      return;
    }

    const outputFile = commitResultName();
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
      // 模板模式：图片档名必须对得上模板 chapters[].image，否则不识别也不写盘。
      if (templatePath && !matchesTemplateImage(templateRaw, file.name)) {
        failed += 1;
        log.push(`${file.name}: ${t('dataAdmin.phone.templateImageMismatch')}`);
        setProgress({ done: index + 1, total: pending.length });
        continue;
      }
      setStatus(`${t('dataAdmin.phone.aiBusy')}: ${index + 1}/${pending.length} · ${file.name}`);
      try {
        const raw = await adminCall<unknown>(dataApi, 'phone', 'readImage', { file: file.file });
        const encoded = imageBase64(dataUrlFrom(raw));
        if (!encoded) throw new Error('ollama.badImage');
        const result = await transcribeImage(aiUrl, aiModel, encoded, controller.signal);
        const items: OcrItem[] = [{ filename: file.name, content: result.text }];
        json = templatePath
          ? appendTemplateItems(json, templateRaw, items)
          : appendBookItems(json, items);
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
    if (autoTranslate) await runTranslation(json);
  };

  const stopAiOcr = () => {
    aiAbortRef.current?.abort();
    setStatus(t('dataAdmin.phone.aiStopped'));
  };

  /** 把用户在右栏改过的文字写回 JSON，再存到 openEDU/tmp。
   *  右栏是权威内容：被删掉或清空的区块也一并从结果里清掉，避免保存后旧文字又回来。 */
  const saveJson = async () => {
    setBusy(true);
    setError('');
    try {
      if (templatePath && !templateRaw) {
        setError(t('dataAdmin.phone.templateNotReady', '模板内容还没载入，请稍候或重新选一次模板'));
        return;
      }
      const filenames = sortedFiles.filter((file) => IMAGE_RE.test(file.name)).map((file) => file.name);
      const applied = templatePath
        ? applyTemplateText(contentJson, templateRaw, editableText, filenames, true)
        : { ...applyEditableText(contentJson, editableText, true), added: 0 };
      const outputFile = commitResultName();
      const result = await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json: applied.json });
      setContentJson(applied.json);
      // 用真正落盘的 JSON 重绘右栏，用户看到的就是文件里的内容。
      setEditableText(renderEditableText(applied.json));
      const file = pickText(result, 'file', 'path') || `tmp/${outputFile}`;
      setSavedFile(file);
      setStatus(
        `${t('dataAdmin.phone.jsonSaved', '已保存')}: ${file}` +
          ` · ${t('dataAdmin.phone.aiUpdated')}: ${applied.updated}` +
          (applied.unmatched.length ? ` · ${t('dataAdmin.phone.aiUnmatched')}: ${applied.unmatched.join(', ')}` : ''),
      );
    } catch (reason) {
      setError(`${t('dataAdmin.phone.saveFail', 'Save failed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 清空文字要真的落盘：立刻把结果 JSON 里所有攫取文字清空并写到 openEDU/tmp。 */
  const clearText = async () => {
    if (busy || aiRunning) return;
    setBusy(true);
    setError('');
    try {
      if (templatePath && !templateRaw) {
        setError(t('dataAdmin.phone.templateNotReady', '模板内容还没载入，请稍候或重新选一次模板'));
        return;
      }
      const filenames = sortedFiles.filter((file) => IMAGE_RE.test(file.name)).map((file) => file.name);
      const json = clearEditableText(contentJson, templatePath ? templateRaw : null, filenames);
      const outputFile = commitResultName();
      const result = await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json });
      const file = pickText(result, 'file', 'path') || `tmp/${outputFile}`;
      setContentJson(json);
      setEditableText('');
      setSavedFile(file);
      setLogText('');
      setStatus(`${t('dataAdmin.phone.aiClearDone', '已清空文字')}: ${file}`);
    } catch (reason) {
      setError(`${t('dataAdmin.phone.saveFail', 'Save failed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 右栏贴的是外部（元宝等）识别结果时，以它为准建成/更新章节 JSON。 */
  const applyExternal = async () => {
    if (busy || aiRunning) return;
    setBusy(true);
    setError('');
    try {
      const outputFile = commitResultName();
      const result = await adminCall<unknown>(dataApi, 'phone', 'readJson', { file: outputFile });
      const json = pickText(result, 'json', 'content', 'text');
      const filenames = sortedFiles.filter((file) => IMAGE_RE.test(file.name)).map((file) => file.name);
      if (templatePath && !templateRaw) {
        setError(t('dataAdmin.phone.templateNotReady', '模板内容还没载入，请稍候或重新选一次模板'));
        return;
      }
      const applied = templatePath
        ? applyTemplateText(json, templateRaw, editableText, filenames)
        : { ...applyExternalText(json, editableText, filenames), unmatched: [] as string[] };
      if (!applied.updated && !applied.added) {
        setError(t('dataAdmin.phone.externalEmpty', '没有可解析的文字区块；请用 ### 图片名 分块，或只选一张图贴纯文字。'));
        return;
      }
      const saved = await adminCall<unknown>(dataApi, 'phone', 'saveJson', { file: outputFile, json: applied.json });
      setContentJson(applied.json);
      setEditableText(renderEditableText(applied.json));
      setSavedFile(pickText(saved, 'file', 'path') || `tmp/${outputFile}`);
      const unmatched = applied.unmatched;
      setStatus(
        `${t('dataAdmin.phone.externalDone', '已写入章节')}: ${t('dataAdmin.phone.aiUpdated')} ${applied.updated}` +
          ` · ${t('dataAdmin.phone.externalAdded', '新增章节')} ${applied.added}` +
          (unmatched.length ? ` · ${t('dataAdmin.phone.aiUnmatched')}: ${unmatched.join(', ')}` : ''),
      );
    } catch (reason) {
      setError(`${t('dataAdmin.phone.externalFailed', '写入失败')}: ${errorMessage(reason)}`);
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

  /** 选一张图进入手动攫取图，成品档名取该图在 JSON 里对应章节的 imageLink。 */
  const openImageExtract = async () => {
    const file = selectedFiles[0];
    if (!file || !IMAGE_RE.test(file.name) || busy || aiRunning) return;
    setError('');
    try {
      const [raw, jsonResult] = await Promise.all([
        adminCall<unknown>(dataApi, 'phone', 'readImage', { file: file.file }),
        adminCall<unknown>(dataApi, 'phone', 'readJson', { file: targetFile }),
      ]);
      const src = dataUrlFrom(raw);
      if (!src) throw new Error('emptyImage');
      const json = pickText(jsonResult, 'json', 'content', 'text');
      setContentJson(json);
      setExtractTarget({ name: file.name, src, imageLink: chapterImageLink(json, file.name) });
    } catch (reason) {
      setError(`${t('dataAdmin.phone.imageLoadFailed', '图片读取失败')}: ${errorMessage(reason)}`);
    }
  };

  const onImageSaved = (file: string, dataUrl: string) => {
    setExtractPreview({ file, src: dataUrl });
    setStatus(`${t('dataAdmin.phone.imageSaved', '已保存图片')}: ${file}`);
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
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
            {/* 工具列增多时可在此区滚动，下面的图片清单始终保留可见高度 */}
            <div style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', paddingRight: 2 }}>
            <div style={toolbarStyle}>
              <input style={{ ...inputStyle, flex: 1 }} placeholder={t('dataAdmin.phone.saveDir', 'Directory')} value={dirInput} onChange={(event) => setDirInput(event.target.value)} />
              <StyledButton onClick={() => void applySaveDir()} disabled={busy || aiRunning}>{t('dataAdmin.phone.setSaveDir')}</StyledButton>
              <StyledButton onClick={() => void loadDirFn(dirInput)}>{t('dataAdmin.phone.refresh', '刷新')}</StyledButton>
              <StyledButton onClick={reloadThumbs} disabled={aiRunning}>{t('dataAdmin.phone.reloadThumbs', '重抓预览')}</StyledButton>
            </div>
            <div style={toolbarStyle}>
              <span style={mutedStyle}>{t('dataAdmin.phone.aiModel')}</span>
              <Select value={aiModel} options={modelChoices} onChange={setAiModel} style={{ width: 420 }} />
              <StyledButton onClick={() => void loadAiModels()} disabled={aiRunning || Boolean(pulling)}>{t('dataAdmin.phone.aiRefreshModels')}</StyledButton>
              {aiModel && !selectedInstalled && (
                <StyledButton onClick={() => void startPull()} disabled={aiRunning || Boolean(pulling)}>{t('dataAdmin.phone.modelPull')}</StyledButton>
              )}
              {pulling && <StyledButton onClick={() => pullAbortRef.current?.abort()}>{t('dataAdmin.phone.modelPullStop')}</StyledButton>}
              <StyledButton variant="primary" onClick={() => void runAiOcr()} disabled={busy || aiRunning || Boolean(pulling) || !aiModel || !selectedInstalled || selectedKeys.length === 0}>{t('dataAdmin.phone.aiExtract')}</StyledButton>
              {aiRunning && <StyledButton onClick={stopAiOcr}>{t('dataAdmin.phone.aiStop')}</StyledButton>}
            </div>
            <div style={toolbarStyle}>
              <span style={mutedStyle}>{t('dataAdmin.phone.template', 'JSON 模板')}</span>
              <Select
                value={templatePath}
                options={[
                  { value: '', label: t('dataAdmin.phone.templateNone', '不使用模板（原课程格式）') },
                  ...templates.map((item) => ({ value: item.path, label: item.label })),
                ]}
                onChange={(value) => {
                  setTemplatePath(value);
                  writeSetting(AI_TEMPLATE_KEY, value);
                  setTemplateError('');
                }}
                style={{ width: 420 }}
              />
              {templatePath && (
                <span style={mutedStyle}>
                  {templateRaw
                    ? templateInfo.blueprint
                      ? t('dataAdmin.phone.templateBlueprintHint', '按 sections 细目模板逐图复制；文字首行当 title，其余写 content，中文写 zh 与 zh-TW，英文写 en')
                      : t('dataAdmin.phone.templateHint', '按模板条目格式生成；中文写 zh 与 zh-TW，英文写 en')
                    : t('dataAdmin.phone.templateNotReady', '模板内容还没载入，请稍候或重新选一次模板')}
                </span>
              )}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  disabled={aiRunning}
                  onChange={(event) => {
                    setAutoTranslate(event.target.checked);
                    writeSetting(AI_AUTO_TRANSLATE_KEY, event.target.checked ? '1' : '');
                  }}
                />
                {t('dataAdmin.phone.autoTranslate', '攫取后自动產生英文翻譯')}
              </label>
            </div>
            {templateError && <div style={{ ...mutedStyle, color: '#c0392b' }}>{templateError}</div>}
            {selectedOption && (
              <div style={mutedStyle}>
                {selectedOption.label}{selectedOption.size ? ` · ${selectedOption.size}` : ''}{selectedOption.ram ? ` · ${t('dataAdmin.phone.modelRam')} ${selectedOption.ram}` : ''}{selectedOption.ocr ? ` · ${t('dataAdmin.phone.modelOcr')}` : ''}{selectedOption.hint ? ` — ${selectedOption.hint}` : ''}
              </div>
            )}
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
            <div style={toolbarStyle}>
              <StyledButton onClick={() => void openImageExtract()} disabled={busy || aiRunning || selectedFiles.length !== 1}>
                {t('dataAdmin.phone.imageExtract', '攫取图')}
              </StyledButton>
              <span style={mutedStyle}>{t('dataAdmin.phone.imageToolbarHint', '选一张图 → 擦掉文字与背景 → 纯色背景置中 → 满意保存 JPG')}</span>
            </div>
            <div style={mutedStyle}>{t('dataAdmin.phone.aiNote')}</div>
            {!aiModels.length && <div style={mutedStyle}>{t('dataAdmin.phone.aiNoModel')}</div>}
            {progress.total > 0 && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.phone.aiBusy')} />}
            </div>
            <div style={{ flex: 1, minHeight: 220, display: 'flex', flexDirection: 'column' }}>
              <DataTable columns={fileColumns} rows={sortedFiles} rowKey={(file) => file.file} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.phone.emptyDir', 'No files')} />
            </div>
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
              <StyledButton onClick={() => void applyExternal()} disabled={busy || aiRunning}>{t('dataAdmin.phone.externalApply', '用元宝文字生成 JSON')}</StyledButton>
              <StyledButton onClick={() => void runTranslation()} disabled={busy || aiRunning}>{t('dataAdmin.phone.translate', '產生英文翻譯')}</StyledButton>
              <StyledButton onClick={() => void loadResult()} disabled={aiRunning}>{t('dataAdmin.phone.aiReload')}</StyledButton>
              <StyledButton onClick={() => void clearText()} disabled={busy || aiRunning}>{t('dataAdmin.phone.aiClear')}</StyledButton>
              <StyledButton onClick={() => setZoomOpen(true)}>{t('dataAdmin.phone.zoomEdit', '放大编辑')}</StyledButton>
            </div>
            <div style={mutedStyle}>{t('dataAdmin.phone.externalHint', '把元宝识别的文字按 ### 图片名（或 ### 1、### 2）贴在上面，点「用元宝文字生成 JSON」；中文进 zh、英文进 en，新章节自动编号 1.jpg…')}</div>
            <div style={mutedStyle}>{savedFile || ''}</div>
            {extractPreview && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <img src={extractPreview.src} alt={extractPreview.file} style={{ width: 120, height: 120, objectFit: 'contain', border: '1px solid #ddd', borderRadius: 6, cursor: 'pointer' }} onClick={() => setZoomImage({ name: extractPreview.file, src: extractPreview.src })} />
                <span style={mutedStyle}>{t('dataAdmin.phone.imageResult', '勾完的图')} · {extractPreview.file}</span>
              </div>
            )}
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
      {extractTarget && (
        <ImageExtractModal
          dataApi={dataApi}
          t={t}
          target={extractTarget}
          onClose={() => setExtractTarget(null)}
          onSaved={onImageSaved}
        />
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
