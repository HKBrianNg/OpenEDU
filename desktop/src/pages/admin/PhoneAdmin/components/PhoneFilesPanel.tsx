// desktop/src/pages/admin/PhoneAdmin/components/PhoneFilesPanel.tsx
//
// 档案传输面板（PhoneAdmin「📁 档案传输」Tab）：
//   左侧 —— 保存目录里的文件列表（手机发来的文件也在这里），勾选若干图片做文字攫取
//   右侧 —— 课程库编辑器：
//     📚 书下拉框 —— 显示 img-library/openEDU/Books/data.json 里定义的书（chapters）
//     Tab「content JSON」 —— 所选书 contentLink 对应的 JSON（可编辑），OCR 提取结果也先进这里
//     Tab「data.json」 —— 直接编辑书目录并保存
// OCR 走主进程 tesseract（camera:ocr-win），翻译走免费在线端点（phone:translate）。

import { useEffect, useRef, useState } from 'react';
import { App, Button, Modal, Select, Space, Table, Tabs, Typography } from 'antd';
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

/** 条目：title 留空，content.zh 放清洗后的中文，imageLink 记录来源图片 */
type BookItem = {
  title: { zh: string; en: string };
  content: { zh: string; en: string; imageLink?: string };
};

/** 新 content JSON：顶层对象 + chapters[].content[] */
type BookChapter = {
  title: { zh: string; en: string };
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content: BookItem[];
};
type BookContent = {
  title: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  imageLink?: string;
  chapters: BookChapter[];
};

/** OCR 结果追加到内容末尾：新结构进最后一个 chapter，旧数组文件仍直接追加 */
function appendBookItems(jsonText: string, newItems: BookItem[], bookTitle: string): string {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    // 空文件或坏文件：按新结构重建
  }
  // 兼容尚未迁移的旧文件（顶层就是数组）
  if (Array.isArray(parsed)) {
    return JSON.stringify([...(parsed as BookItem[]), ...newItems], null, 2);
  }
  const book = (parsed && typeof parsed === 'object' ? parsed : {}) as Partial<BookContent>;
  const chapters = Array.isArray(book.chapters) ? [...book.chapters] : [];
  if (chapters.length) {
    const last = chapters.length - 1;
    chapters[last] = {
      ...chapters[last],
      content: [...(Array.isArray(chapters[last].content) ? chapters[last].content : []), ...newItems],
    };
    return JSON.stringify({ ...book, chapters }, null, 2);
  }
  return JSON.stringify(
    {
      ...book,
      title: book.title || bookTitle,
      chapters: [{ title: { zh: bookTitle, en: book.titleEn || '' }, content: newItems }],
    },
    null,
    2,
  );
}

const IMAGE_RE = /\.(png|jpe?g|webp|bmp)$/i;

/** 清洗 OCR 中文：去换行（含字面 \n）、去英文数字和半角杂符号，拼成一整段 */
function cleanZh(s: string): string {
  return s
    .replace(/\\n|\\r|[\r\n]+/g, '')
    .replace(/[A-Za-z0-9]/g, '')
    .replace(/[&_|<>{}\[\]~`"'/\\,;:!?()]/g, '')
    .replace(/\s+/g, '')
    .replace(/。{2,}/g, '。')
    .replace(/，{2,}/g, '，')
    .trim();
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export default function PhoneFilesPanel() {
  const { t } = useLocale();
  const { message, modal } = App.useApp();

  const [dirPath, setDirPath] = useState('');
  const [dirFiles, setDirFiles] = useState<PhoneFileEntry[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  /** OCR 语言档位（与相机面板一致） */
  const [ocrLang, setOcrLang] = useState('chi_sim+eng');
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  /** 右侧编辑缓冲：content JSON（所选书的内容 / OCR 草稿）与 data.json（书目录） */
  const [contentJson, setContentJson] = useState('');
  const [dataJson, setDataJson] = useState('');
  const [contentDirty, setContentDirty] = useState(false);
  const [dataDirty, setDataDirty] = useState(false);
  const [jsonFile, setJsonFile] = useState('');
  /** 右侧当前视图：content JSON / data.json */
  const [copyTab, setCopyTab] = useState<'content' | 'data'>('content');
  /** 放大编辑（全屏大框） */
  const [zoomOpen, setZoomOpen] = useState(false);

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

  const loadDir = async (dir?: string) => {
    const r = (await window.ipcRenderer.invoke('phone:list-dir', dir)) as
      | { ok: boolean; dir?: string; files?: PhoneFileEntry[]; error?: string }
      | null;
    if (r?.ok && r.dir) {
      setDirPath(r.dir);
      setDirFiles(r.files || []);
    } else if (r?.error) {
      message.error(r.error);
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
      message.success(`${t('Phone.received')}: ${entry.name}`);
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
      message.success(`${t('Phone.saveDir')}: ${r.dir}`);
    } else if (r?.error) {
      message.error(r.error);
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
      message.success(`${t('Phone.bookLoaded')}: ${link}`);
    } else if (r?.error && r.error !== 'not found') {
      // 真错误（路径/权限等）要显示出来，便于定位
      message.error(r.error);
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

  /** 批量文字攫取：逐张图片 → 主进程 tesseract → 按 Books 课程结构生成（串行，避免占用过多内存） */
  const extractText = async () => {
    if (extracting) return;
    const picked = dirFiles.filter((f) => selectedKeys.includes(f.file) && IMAGE_RE.test(f.name));
    if (!picked.length) {
      message.warning(t('Phone.noImageSelected'));
      return;
    }
    setExtracting(true);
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
        const ocr = (await window.ipcRenderer.invoke('camera:ocr-win', preview.dataUrl, ocrLang)) as
          | OcrResult
          | null;
        items.push({ file: f.file, name: f.name, text: ocr?.ok ? ocr.text || '' : '' });
        setProgress({ done: i + 1, total: picked.length });
      }

      // 新条目：title 留空，content.zh 清洗后的中文，imageLink 记录来源图片（英文留空待翻译）
      const newItems: BookItem[] = items.map((it) => ({
        title: { zh: '', en: '' },
        content: { zh: cleanZh(it.text), en: '', imageLink: it.name },
      }));

      // 追加模式：新结构进最后一个 chapter 的 content，旧数组文件仍直接追加
      setContentJson(appendBookItems(contentJson, newItems, dirBase));
      setContentDirty(true);
      setJsonFile('');
      message.success(`${t('Phone.extractDone')} (${picked.length})`);
    } finally {
      setExtracting(false);
    }
  };

  /** 保存当前 Tab：
   *  content JSON —— 有课程库且已选书 → 写 <dataRoot>/Books/content/<contentLink>.json；
   *                  否则回退写当前目录（<目录名>.json）
   *  data.json    —— 必须有课程库，写回 <dataRoot>/Books/data.json */
  const saveCurrentTab = async () => {
    if (copyTab === 'data') {
      if (!libraryDir) {
        message.warning(t('Phone.noLibrary'));
        return;
      }
      const r = (await window.ipcRenderer.invoke('phone:write-book-file', 'data', '', dataJson)) as
        | { ok: boolean; file?: string; error?: string }
        | null;
      if (r?.ok && r.file) {
        setDataDirty(false);
        setJsonFile(r.file);
        message.success(`${t('Phone.jsonSaved')}: ${r.file}`);
        await window.ipcRenderer.invoke('phone:show-file', r.file);
      } else {
        message.error(r?.error || t('Phone.saveFail'));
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
        message.success(`${t('Phone.jsonSaved')}: ${r.file}`);
        await window.ipcRenderer.invoke('phone:show-file', r.file);
      } else {
        message.error(r?.error || t('Phone.saveFail'));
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
      message.success(`${t('Phone.jsonSaved')}: ${r.file}`);
      await window.ipcRenderer.invoke('phone:show-file', r.file);
    } else {
      message.error(r?.error || t('Phone.saveFail'));
    }
  };

  const imageCount = dirFiles.filter((f) => IMAGE_RE.test(f.name)).length;

  /** 书下拉框 options：data.json 里的书 + 当前目录名不在库里时的「新书」选项 */
  const bookOptions = [
    ...chapters.map((c) => ({
      value: String(c.contentLink),
      label: `${c.name || c.contentLink}${c.en ? ` / ${c.en}` : ''}`,
    })),
    ...(dirBase !== 'ocr' && !chapters.some((c) => c.contentLink === `${dirBase}.json`)
      ? [{ value: `${dirBase}.json`, label: `➕ ${t('Phone.newBook')} (${dirBase})` }]
      : []),
  ];

  /** 保存按钮可用性：content tab 要有内容；data tab 要有课程库和内容 */
  const saveDisabled =
    copyTab === 'data' ? !dataJson || !libraryDir : !contentJson;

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
                          width: 88,
                          height: 88,
                          objectFit: 'cover',
                          borderRadius: 6,
                          border: '1px solid #eee',
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 88,
                          height: 88,
                          background: '#f5f5f5',
                          borderRadius: 6,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 32,
                          flexShrink: 0,
                        }}
                      >
                        📄
                      </span>
                    )}
                    <span
                      style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer' }}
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
        {/* 两个视图：content JSON（所选书内容 / OCR 草稿） / data.json（书目录，直接编辑） */}
        <Tabs
          size="small"
          className="files-fill-tabs"
          activeKey={copyTab}
          onChange={(k) => setCopyTab(k === 'data' ? 'data' : 'content')}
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
          ]}
        />
      </div>

      {/* 放大编辑：全屏大框，改的内容与小编辑框实时同步 */}
      <Modal
        open={zoomOpen}
        onCancel={() => setZoomOpen(false)}
        footer={null}
        width="min(1100px, 92vw)"
        title={`${t('Phone.zoomEdit')} — ${copyTab === 'content' ? t('Phone.tabContent') : t('Phone.tabData')}`}
      >
        <textarea
          value={copyTab === 'content' ? contentJson : dataJson}
          onChange={(e) => {
            if (copyTab === 'content') {
              setContentJson(e.target.value);
              setContentDirty(true);
            } else {
              setDataJson(e.target.value);
              setDataDirty(true);
            }
          }}
          spellCheck={false}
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
