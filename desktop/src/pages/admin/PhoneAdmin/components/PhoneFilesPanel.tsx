// desktop/src/pages/admin/PhoneAdmin/components/PhoneFilesPanel.tsx
//
// 档案传输面板（PhoneAdmin「📁 档案传输」Tab）：
//   左侧 —— 保存目录里的文件列表（手机发来的文件也在这里），勾选若干图片做文字攫取
//   右侧 —— 课程库编辑器：
//     📚 书下拉框 —— 显示 img-library/openEDU/Books/data.json 里定义的书（chapters）
//     Tab「content JSON」 —— 所选书 contentLink 对应的 JSON（可编辑）
//     Tab「data.json」 —— 直接编辑书目录并保存
//     Tab「文字攫取」 —— OCR 原文（纯文本，保留英文/数字/换行，不写 JSON）
// OCR 走主进程（camera:ocr-win，Tesseract 优先、Windows OCR 备用），翻译走免费在线端点（phone:translate）。

import { useEffect, useRef, useState } from 'react';
import { App, Button, InputNumber, Modal, Select, Space, Table, Tabs, Typography } from 'antd';
import { useLocale } from '../../../../store/LocaleContext';

const { Text } = Typography;

interface PhoneFileEntry {
  file: string;
  name: string;
  size: number;
  at: number;
}

interface PhoneState {
  saveDir: string;
  url: string;
  connected: boolean;
  recent: PhoneFileEntry[];
}

type PreviewResult = {
  ok?: boolean;
  kind?: 'image' | 'text' | 'other';
  dataUrl?: string;
  text?: string;
  error?: string;
};

type OcrResult = { ok: boolean; text?: string; error?: string; ms?: number };

/** Books data.json 的书条目（IPC 返回字段沿用 chapters，文件里实际是 books） */
type LibraryChapter = { name?: string; en?: string; icon?: string; contentLink?: string };

const IMAGE_RE = /\.(png|jpe?g|webp|bmp)$/i;

/** OCR 前预处理：只做升采样，不改动颜色/亮度/方向，避免图像处理引入乱字 */
function enhanceForOcr(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const nw = img.naturalWidth || 1;
        const nh = img.naturalHeight || 1;
        let scale = Math.min(2.5, Math.max(1, 2500 / nw));
        const pixelScale = Math.sqrt(9_000_000 / Math.max(1, nw * nh));
        if (pixelScale < scale) scale = pixelScale;
        const w = Math.max(1, Math.round(nw * scale));
        const h = Math.max(1, Math.round(nh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

interface OcrRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 按归一化框选裁图，再交给 OCR 预处理；rect 用 0~1 相对坐标 */
function cropDataUrl(dataUrl: string, rect: OcrRect): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const x = Math.max(0, Math.min(img.naturalWidth - 1, Math.round(rect.x * img.naturalWidth)));
        const y = Math.max(0, Math.min(img.naturalHeight - 1, Math.round(rect.y * img.naturalHeight)));
        const w = Math.max(1, Math.min(img.naturalWidth - x, Math.round(rect.w * img.naturalWidth)));
        const h = Math.max(1, Math.min(img.naturalHeight - y, Math.round(rect.h * img.naturalHeight)));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export default function PhoneFilesPanel() {
  const { t } = useLocale();
  const { modal } = App.useApp();

  const [dirPath, setDirPath] = useState('');
  const [dirFiles, setDirFiles] = useState<PhoneFileEntry[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  /** OCR 语言档位（与相机面板一致） */
  const [ocrLang, setOcrLang] = useState('chi_tra+eng');
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  /** 右侧编辑缓冲：content JSON / data.json / 文字攫取结果（纯文本） */
  const [contentJson, setContentJson] = useState('');
  const [dataJson, setDataJson] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [contentDirty, setContentDirty] = useState(false);
  const [dataDirty, setDataDirty] = useState(false);
  const [jsonFile, setJsonFile] = useState('');
  /** 右侧当前视图：content JSON / data.json / 识别文字 */
  const [copyTab, setCopyTab] = useState<'content' | 'data' | 'text'>('content');
  /** 放大编辑（全屏大框） */
  const [zoomOpen, setZoomOpen] = useState(false);
  /** 框选识别区域：只作用于设置框选时勾选的那张图，0~1 相对坐标 */
  const [crop, setCrop] = useState<{ file: string; rect: OcrRect } | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropTarget, setCropTarget] = useState('');
  const [cropImage, setCropImage] = useState('');
  const [cropDraft, setCropDraft] = useState<OcrRect | null>(null);
  const cropWrapRef = useRef<HTMLDivElement>(null);
  const cropAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const cropDraggingRef = useRef(false);

  /** 课程库（img-library/openEDU/Books） */
  const [libraryDir, setLibraryDir] = useState('');
  const [chapters, setChapters] = useState<LibraryChapter[]>([]);
  /** 当前选中的书（contentLink，即 content JSON 的读写目标） */
  const [currentBook, setCurrentBook] = useState('');

  /** 缩略图缓存：file → dataUrl（'' 表示非图片，占位图标） */
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbRequested = useRef<Set<string>>(new Set());

  /** 目录名做书名 / 导出文件名（如 D:\photos\Lesson-2 → Lesson-2） */
  const dirBase = (dirPath.split(/[\\/]/).filter(Boolean).pop() || 'ocr').replace(/[\\/:*?"<>|]/g, '');
  const selectedImageCount = dirFiles.filter(
    (f) => selectedKeys.includes(f.file) && IMAGE_RE.test(f.name),
  ).length;

  const loadDir = async (dir?: string) => {
    const r = (await window.ipcRenderer.invoke('phone:list-dir', dir)) as
      | { ok: boolean; dir?: string; files?: PhoneFileEntry[]; error?: string }
      | null;
    if (r?.ok && r.dir) {
      setDirPath(r.dir);
      setDirFiles(r.files || []);
    }
  };

  /** 初始：读保存目录 + 检查课程库 + 读 data.json */
  useEffect(() => {
    (async () => {
      const s = (await window.ipcRenderer.invoke('phone:get-state')) as PhoneState | null;
      if (s?.saveDir) await loadDir(s.saveDir);
      const lib = (await window.ipcRenderer.invoke('phone:check-library')) as
        | { ok: boolean; dir?: string; chapters?: LibraryChapter[] }
        | null;
      if (lib?.ok && lib.dir) {
        setLibraryDir(lib.dir);
        setChapters((lib.chapters || []).filter((c) => c.contentLink));
        const d = (await window.ipcRenderer.invoke('phone:read-book-file', 'data')) as
          | { ok: boolean; json?: string }
          | null;
        if (d?.ok) setDataJson(d.json || '');
      }
    })();
  }, []);

  /** 手机新发来的文件实时插进列表顶部（同一个目录） */
  useEffect(() => {
    const ipc = window.ipcRenderer;
    const onFile = (_e: unknown, entry: PhoneFileEntry) => {
      setDirFiles((list) => {
        if (list.some((f) => f.file === entry.file)) return list;
        return [entry, ...list];
      });
    };
    ipc.on('camera:phone-file', onFile);
    return () => {
      ipc.off('camera:phone-file', onFile);
    };
  }, []);

  /** 对列表里的图片文件批量取缩略图（每个只请求一次） */
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const r of dirFiles) {
        if (!IMAGE_RE.test(r.name) || thumbRequested.current.has(r.file)) continue;
        thumbRequested.current.add(r.file);
        const d = (await window.ipcRenderer.invoke('phone:get-thumb', r.file)) as string | null;
        if (!alive) return;
        setThumbs((m) => ({ ...m, [r.file]: d || '' }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [dirFiles]);

  const pickDir = async () => {
    const r = (await window.ipcRenderer.invoke('phone:pick-dir')) as {
      ok: boolean;
      dir?: string;
      error?: string;
      canceled?: boolean;
    } | null;
    if (r?.ok && r.dir) {
      await loadDir(r.dir);
    }
  };

  const openPath = async (p?: string) => {
    await window.ipcRenderer.invoke('phone:open-dir', p);
  };

  /** 从课程库加载所选书的 content JSON 进编辑框（contentLink 即 Books/content/ 下的文件名） */
  const loadBookContent = async (link: string) => {
    const r = (await window.ipcRenderer.invoke('phone:read-book-file', 'content', link)) as
      | { ok: boolean; json?: string; error?: string }
      | null;
    if (r?.ok) {
      setContentJson(r.json || '');
      setContentDirty(false);
    } else if (r?.error && r.error !== 'not found') {
      setContentJson('');
      setContentDirty(false);
    } else {
      // 新书还没有 content 文件：编辑框清空，等 OCR 结果追加或手写
      setContentJson('');
      setContentDirty(false);
    }
  };

  /** 选书：有未保存的修改时先确认，避免 OCR 草稿被覆盖 */
  const setBook = (link: string) => {
    const doLoad = () => {
      setCurrentBook(link);
      setJsonFile('');
      void loadBookContent(link);
    };
    if (contentDirty && contentJson.trim()) {
      modal.confirm({
        title: t('Phone.loadOverwrite'),
        content: t('Phone.loadOverwriteHint'),
        okText: t('Phone.continueLoad'),
        cancelText: t('Phone.cancel'),
        onOk: doLoad,
      });
    } else {
      doLoad();
    }
  };

  /** 打开框选：取第一张勾选图片的完整预览，拖动选择正文区域 */
  const openCrop = async () => {
    const target = dirFiles.find((f) => selectedKeys.includes(f.file) && IMAGE_RE.test(f.name));
    if (!target) return;
    const preview = (await window.ipcRenderer.invoke('phone:preview', target.file)) as PreviewResult | null;
    if (!preview?.dataUrl) return;
    setCrop(null);
    setCropTarget(target.file);
    setCropImage(preview.dataUrl);
    setCropDraft(null);
    setExtractedText('');
    setCropOpen(true);
  };

  const cropPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = cropWrapRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
    };
  };
  const onCropDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const p = cropPoint(e);
    if (!p) return;
    e.preventDefault();
    cropDraggingRef.current = true;
    cropAnchorRef.current = p;
    setCropDraft({ x: p.x, y: p.y, w: 0, h: 0 });
  };
  const onCropMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = cropAnchorRef.current;
    if (!cropDraggingRef.current || !a) return;
    const p = cropPoint(e);
    if (!p) return;
    setCropDraft({
      x: Math.min(a.x, p.x),
      y: Math.min(a.y, p.y),
      w: Math.abs(p.x - a.x),
      h: Math.abs(p.y - a.y),
    });
  };
  const onCropUp = () => {
    cropDraggingRef.current = false;
    cropAnchorRef.current = null;
  };
  /** 用百分比精确微调框选位置/大小 */
  const setCropNumber = (key: keyof OcrRect, percent: number) => {
    setCropDraft((d) => {
      if (!d) return d;
      const v = Math.max(0, Math.min(100, percent)) / 100;
      const next = { ...d };
      if (key === 'x') next.x = Math.min(v, 1 - d.w);
      if (key === 'y') next.y = Math.min(v, 1 - d.h);
      if (key === 'w') next.w = Math.max(0.02, Math.min(v, 1 - d.x));
      if (key === 'h') next.h = Math.max(0.02, Math.min(v, 1 - d.y));
      return next;
    });
  };

  /** 批量文字攫取：逐张图片 OCR → 纯文字结果（不写 JSON） */
  const extractText = async () => {
    if (extracting) return;
    const picked = dirFiles.filter((f) => selectedKeys.includes(f.file) && IMAGE_RE.test(f.name));
    if (!picked.length) return;
    setExtracting(true);
    setExtractedText('');
    setProgress({ done: 0, total: picked.length });
    const items: { file: string; name: string; text: string }[] = [];
    try {
      for (let i = 0; i < picked.length; i++) {
        const f = picked[i];
        setProgress({ done: i, total: picked.length });
        const preview = (await window.ipcRenderer.invoke('phone:preview', f.file)) as PreviewResult | null;
        if (!preview?.dataUrl) {
          items.push({ file: f.file, name: f.name, text: '' });
          continue;
        }
        const rect = crop && crop.file === f.file ? crop.rect : null;
        const source = rect ? await cropDataUrl(preview.dataUrl, rect) : preview.dataUrl;
        const enhanced = await enhanceForOcr(source);
        const ocr = (await window.ipcRenderer.invoke('camera:ocr-win', enhanced, ocrLang)) as
          | OcrResult
          | null;
        items.push({ file: f.file, name: f.name, text: ocr?.ok ? ocr.text || '' : '' });
        setProgress({ done: i + 1, total: picked.length });
      }

      // 直接输出 OCR 原文，保留英文/数字/换行，不再清洗、不写 JSON
      const text = items
        .map((it) => `${it.name}\n${it.text || ''}`.trim())
        .filter(Boolean)
        .join('\n\n');
      setExtractedText(text);
      setCopyTab('text');
    } finally {
      setExtracting(false);
      setCrop(null);
    }
  };

  /** 保存当前 Tab：
   *  content JSON —— 有课程库且已选书 → 写 <dataRoot>/Books/content/<contentLink>.json；
   *                  否则回退写当前目录（<目录名>.json）
   *  data.json    —— 必须有课程库，写回 <dataRoot>/Books/data.json */
  const saveCurrentTab = async () => {
    if (copyTab === 'data') {
      if (!libraryDir) return;
      const r = (await window.ipcRenderer.invoke('phone:write-book-file', 'data', '', dataJson)) as
        | { ok: boolean; file?: string; error?: string }
        | null;
      if (r?.ok && r.file) {
        setDataDirty(false);
        setJsonFile(r.file);
        await window.ipcRenderer.invoke('phone:show-file', r.file);
      }
      return;
    }
    if (!contentJson) return;
    if (libraryDir && currentBook) {
      const r = (await window.ipcRenderer.invoke('phone:write-book-file', 'content', currentBook, contentJson)) as
        | { ok: boolean; file?: string; error?: string }
        | null;
      if (r?.ok && r.file) {
        setContentDirty(false);
        setJsonFile(r.file);
        await window.ipcRenderer.invoke('phone:show-file', r.file);
      }
      return;
    }
    // 无课程库 / 未选书：导出到当前目录
    const r = (await window.ipcRenderer.invoke('phone:save-json', {
      dir: dirPath,
      json: contentJson,
      filename: `${dirBase || 'ocr'}.json`,
    })) as { ok: boolean; file?: string; error?: string } | null;
    if (r?.ok && r.file) {
      setJsonFile(r.file);
      await window.ipcRenderer.invoke('phone:show-file', r.file);
    }
  };

  const imageCount = dirFiles.filter((f) => IMAGE_RE.test(f.name)).length;

  /** 书下拉框 options：data.json 里的书 + 当前目录名不在库里时的「新书」选项 */
  const bookOptions = [
    ...chapters.map((c) => ({
      value: String(c.contentLink),
      label: String(c.name || c.contentLink),
    })),
    ...(dirBase !== 'ocr' && !chapters.some((c) => c.contentLink === `${dirBase}.json`)
      ? [{ value: `${dirBase}.json`, label: `➕ ${t('Phone.newBook')} (${dirBase})` }]
      : []),
  ];

  /** 保存按钮可用性：文字结果不需要保存 JSON；content/data tab 维持原规则 */
  const saveDisabled =
    copyTab === 'text' || (copyTab === 'data' ? !dataJson || !libraryDir : !contentJson);

  const editBoxStyle: React.CSSProperties = {
    margin: 0,
    width: '100%',
    height: 'calc(100% - 30px)',
    padding: 12,
    overflow: 'auto',
    fontSize: 12,
    lineHeight: 1.55,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    background: '#fafafa',
    border: 'none',
    outline: 'none',
    resize: 'none',
    boxSizing: 'border-box',
    fontFamily: 'Consolas, Menlo, monospace',
  };

  return (
    <div
      style={{
        display: 'flex',
        gap: 14,
        padding: '8px 2px',
        alignItems: 'stretch',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {/* 左侧：目录 + 文件列表（本栏自己滚动，不影响右侧 JSON 编辑区） */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          overflow: 'hidden',
        }}
      >
        {/* 保存目录 + 操作 */}
        <Space wrap size="small" style={{ flexShrink: 0 }}>
          <Text strong>{t('Phone.saveDir')}:</Text>
          <Text code style={{ fontSize: 12 }}>{dirPath || '…'}</Text>
          <Button size="small" onClick={() => void pickDir()}>
            {t('Phone.pickDir')}
          </Button>
          <Button size="small" onClick={() => void loadDir(dirPath)}>
            {t('Phone.refresh')}
          </Button>
          <Button size="small" onClick={() => void openPath()}>
            {t('Phone.openDir')}
          </Button>
        </Space>

        {/* 文字攫取工具条 */}
        <Space wrap size="small" style={{ flexShrink: 0 }}>
          <Text strong>{t('Phone.extractTitle')}:</Text>
          <Select
            size="small"
            value={ocrLang}
            onChange={setOcrLang}
            style={{ minWidth: 150 }}
            disabled={extracting}
            options={[
              { value: 'chi_sim+eng', label: t('Phone.ocrLangSc') },
              { value: 'chi_tra+eng', label: t('Phone.ocrLangTc') },
              { value: 'eng', label: t('Phone.ocrLangEn') },
            ]}
          />
          <Button
            size="small"
            disabled={extracting || selectedImageCount !== 1}
            onClick={() => void openCrop()}
          >
            {t('Phone.cropRegion')}
            {crop && <span style={{ color: '#389e0d', marginLeft: 4 }}>●</span>}
          </Button>
          <Button
            size="small"
            type="primary"
            loading={extracting}
            disabled={extracting || !imageCount}
            onClick={() => void extractText()}
          >
            {extracting
              ? `${t('Phone.extractBusy')} (${progress.done}/${progress.total})`
              : t('Phone.extract')}
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('Phone.dirHint')}
          </Text>
        </Space>

        {/* 目录文件列表（勾选做攫取）：列表独立滚动 */}
        <Table<PhoneFileEntry>
          className="custom-scroll"
          style={{ flex: 1, minHeight: 0, overflow: 'auto' }}
          size="small"
          rowKey="file"
          dataSource={dirFiles}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{ emptyText: t('Phone.emptyDir') }}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            onChange: (keys) => setSelectedKeys(keys),
            getCheckboxProps: (r) => ({ disabled: !IMAGE_RE.test(r.name) }),
          }}
          columns={[
            {
              title: t('Phone.colName'),
              dataIndex: 'name',
              ellipsis: true,
              render: (v: string, r) => {
                const thumb = thumbs[r.file];
                return (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        style={{
                          width: 220,
                          height: 294,
                          objectFit: 'contain',
                          background: '#fafafa',
                          borderRadius: 6,
                          border: '1px solid #eee',
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 220,
                          height: 294,
                          background: '#f5f5f5',
                          borderRadius: 6,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 60,
                          flexShrink: 0,
                        }}
                      >
                        📄
                      </span>
                    )}
                    <span
                      style={{
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        cursor: 'pointer',
                        fontSize: 16,
                        fontWeight: 500,
                        lineHeight: 1.4,
                      }}
                      onClick={() => void openPath(r.file)}
                      title={t('Phone.openWithSystem')}
                    >
                      {v}
                    </span>
                  </span>
                );
              },
            },
            {
              title: t('Phone.colSize'),
              dataIndex: 'size',
              width: 100,
              render: (v: number) => fmtSize(v),
            },
            {
              title: t('Phone.colTime'),
              dataIndex: 'at',
              width: 160,
              render: (v: number) => new Date(v).toLocaleString(),
            },
          ]}
        />
      </div>

      {/* 右侧：课程库编辑器（编辑区在面板内独立滚动） */}
      <div
        style={{
          flex: '0 0 560px',
          height: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid #e3e9f2',
          borderRadius: 10,
          background: '#fff',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid #f0f0f0',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          {/* 书下拉框：显示 data.json 里定义的书；选书后 content JSON 显示/保存该书文件 */}
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            style={{ flex: 1, minWidth: 180 }}
            placeholder={t('Phone.pickBook')}
            value={currentBook || undefined}
            onChange={(v) => setBook(String(v))}
            options={bookOptions}
          />
          <Button size="small" onClick={() => setZoomOpen(true)} title={t('Phone.zoomEdit')}>
            ⛶
          </Button>
          <Button size="small" type="primary" disabled={saveDisabled} onClick={() => void saveCurrentTab()}>
            {t('Phone.saveJson')}
          </Button>
        </div>
        {jsonFile && (
          <div style={{ padding: '6px 12px', fontSize: 12, color: '#389e0d', background: '#f6ffed' }}>
            ✅ {t('Phone.jsonSaved')}: {jsonFile}
          </div>
        )}
        {/* 三个视图：content JSON / data.json / 文字攫取结果（纯文本） */}
        <Tabs
          size="small"
          className="files-fill-tabs"
          activeKey={copyTab}
          onChange={(k) => setCopyTab(k === 'text' ? 'text' : k === 'data' ? 'data' : 'content')}
          items={[
            {
              key: 'content',
              label: (
                <span>
                  {t('Phone.tabContent')}
                  {currentBook && (
                    <span style={{ color: '#999', fontSize: 11, marginLeft: 6 }}>{currentBook}</span>
                  )}
                  {contentDirty && <span style={{ color: '#fa8c16' }}> ●</span>}
                </span>
              ),
              children: (
                <textarea
                  value={contentJson}
                  onChange={(e) => {
                    setContentJson(e.target.value);
                    setContentDirty(true);
                  }}
                  placeholder={t('Phone.jsonEmpty')}
                  spellCheck={false}
                  style={{ ...editBoxStyle, color: contentJson ? '#333' : '#999' }}
                />
              ),
            },
            {
              key: 'data',
              label: (
                <span>
                  {t('Phone.tabData')}
                  {dataDirty && <span style={{ color: '#fa8c16' }}> ●</span>}
                </span>
              ),
              children: (
                <textarea
                  value={dataJson}
                  onChange={(e) => {
                    setDataJson(e.target.value);
                    setDataDirty(true);
                  }}
                  placeholder={
                    libraryDir ? t('Phone.dataEmpty') : t('Phone.noLibrary')
                  }
                  spellCheck={false}
                  style={{ ...editBoxStyle, color: dataJson ? '#333' : '#999' }}
                />
              ),
            },
            {
              key: 'text',
              label: <span>{t('Phone.extractTitle')}</span>,
              children: (
                <textarea
                  value={extractedText}
                  readOnly
                  placeholder={t('Phone.extractTitle')}
                  style={{ ...editBoxStyle, color: extractedText ? '#333' : '#999' }}
                />
              ),
            },
          ]}
        />
      </div>

      {/* 框选识别区域：拖动选正文，OCR 只处理框内内容 */}
      <Modal
        open={cropOpen}
        onCancel={() => setCropOpen(false)}
        title={t('Phone.cropTitle')}
        width="min(1000px, 94vw)"
        footer={[
          <Button
            key="clear"
            onClick={() => {
              setCrop(null);
              setCropDraft(null);
              setCropOpen(false);
            }}
          >
            {t('Phone.cropClear')}
          </Button>,
          <Button key="cancel" onClick={() => setCropOpen(false)}>
            {t('Phone.cancel')}
          </Button>,
          <Button
            key="use"
            type="primary"
            disabled={!cropDraft || cropDraft.w < 0.02 || cropDraft.h < 0.02}
            onClick={() => {
              if (cropDraft) setCrop({ file: cropTarget, rect: cropDraft });
              setCropOpen(false);
            }}
          >
            {t('Phone.cropUse')}
          </Button>,
        ]}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('Phone.cropHint')}
        </Text>
        <Space wrap size="small" style={{ marginTop: 8 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>X%</Text>
          <InputNumber
            size="small"
            min={0}
            max={100}
            step={1}
            disabled={!cropDraft}
            value={cropDraft ? Math.round(cropDraft.x * 100) : 0}
            onChange={(v) => setCropNumber('x', Number(v ?? 0))}
            style={{ width: 80 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>Y%</Text>
          <InputNumber
            size="small"
            min={0}
            max={100}
            step={1}
            disabled={!cropDraft}
            value={cropDraft ? Math.round(cropDraft.y * 100) : 0}
            onChange={(v) => setCropNumber('y', Number(v ?? 0))}
            style={{ width: 80 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>W%</Text>
          <InputNumber
            size="small"
            min={2}
            max={100}
            step={1}
            disabled={!cropDraft}
            value={cropDraft ? Math.round(cropDraft.w * 100) : 0}
            onChange={(v) => setCropNumber('w', Number(v ?? 0))}
            style={{ width: 80 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>H%</Text>
          <InputNumber
            size="small"
            min={2}
            max={100}
            step={1}
            disabled={!cropDraft}
            value={cropDraft ? Math.round(cropDraft.h * 100) : 0}
            onChange={(v) => setCropNumber('h', Number(v ?? 0))}
            style={{ width: 80 }}
          />
        </Space>
        <div
          ref={cropWrapRef}
          onMouseDown={onCropDown}
          onMouseMove={onCropMove}
          onMouseUp={onCropUp}
          onMouseLeave={onCropUp}
          style={{
            position: 'relative',
            display: 'inline-block',
            marginTop: 10,
            lineHeight: 0,
            cursor: 'crosshair',
            userSelect: 'none',
            maxWidth: '100%',
          }}
        >
          <img
            src={cropImage}
            alt=""
            draggable={false}
            style={{ display: 'block', maxWidth: '100%', maxHeight: '60vh' }}
          />
          {cropDraft && cropDraft.w > 0 && cropDraft.h > 0 && (
            <div
              style={{
                position: 'absolute',
                left: `${cropDraft.x * 100}%`,
                top: `${cropDraft.y * 100}%`,
                width: `${cropDraft.w * 100}%`,
                height: `${cropDraft.h * 100}%`,
                border: '2px solid #1677ff',
                background: 'rgba(22,119,255,0.18)',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </Modal>

      {/* 放大编辑：全屏大框，改的内容与小编辑框实时同步 */}
      <Modal
        open={zoomOpen}
        onCancel={() => setZoomOpen(false)}
        footer={null}
        width="min(1100px, 92vw)"
        title={`${t('Phone.zoomEdit')} — ${
          copyTab === 'content'
            ? t('Phone.tabContent')
            : copyTab === 'data'
            ? t('Phone.tabData')
            : t('Phone.extractTitle')
        }`}
      >
        <textarea
          value={copyTab === 'content' ? contentJson : copyTab === 'data' ? dataJson : extractedText}
          readOnly={copyTab === 'text'}
          onChange={(e) => {
            if (copyTab === 'content') {
              setContentJson(e.target.value);
              setContentDirty(true);
            } else if (copyTab === 'data') {
              setDataJson(e.target.value);
              setDataDirty(true);
            }
          }}
          spellCheck={copyTab !== 'text'}
          style={{
            width: '100%',
            height: '70vh',
            padding: 14,
            fontSize: 13,
            lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            background: '#fafafa',
            border: '1px solid #e3e9f2',
            borderRadius: 8,
            outline: 'none',
            resize: 'none',
            boxSizing: 'border-box',
            fontFamily: 'Consolas, Menlo, monospace',
          }}
        />
      </Modal>
    </div>
  );
}

PhoneFilesPanel.displayName = 'PhoneFilesPanel';
