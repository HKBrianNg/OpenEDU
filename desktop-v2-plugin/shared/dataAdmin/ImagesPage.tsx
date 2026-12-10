import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AdminPageProps, WordImageCounts, WordImageRow } from './adminTypes';
import { adminCall, asNumber, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import { StyledButton, StatusTag } from './ui';
import { DataTable, Field, FilePicker, Modal, PageFrame, ProgressLine, Select, SelectAllButton, inputStyle, mutedStyle, toolbarStyle } from './uiAdmin';

const THUMB_SIZE = 400;

function normalizeRow(value: unknown): WordImageRow {
  const row = asRecord(value);
  const contentLink = asString(row.contentLink ?? row.chapterKey ?? row.grade);
  const index = asNumber(row.index, 0);
  let key = asString(row.key);
  if (!key) key = `${contentLink}#${index}`;
  const file = asString(row.file ?? row.imageFile);
  return {
    key,
    contentLink,
    chapter: asString(row.chapter ?? row.chapterName ?? contentLink),
    chapterEn: asString(row.chapterEn),
    index,
    name: asString(row.name ?? row.zh),
    en: asString(row.en ?? row.english),
    file,
    hasImage: Boolean(file) || row.hasImage === true,
    imageBytes: asNumber(row.imageBytes),
    hasThumb: Boolean(row.thumb ?? row.hasThumb) || row.hasThumb === true,
    thumbBytes: asNumber(row.thumbBytes),
  };
}

function normalizeCounts(value: unknown): WordImageCounts | null {
  if (!value) return null;
  const row = asRecord(value);
  return {
    total: asNumber(row.total),
    withImage: asNumber(row.withImage),
    withThumb: asNumber(row.withThumb),
    missingThumb: asNumber(row.missingThumb),
    uniqueImages: asNumber(row.uniqueImages),
    uniqueThumbs: asNumber(row.uniqueThumbs),
  };
}

/** 400px WebP thumbnail generated entirely in the browser. */
function makeThumb(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const ratio = Math.min(1, THUMB_SIZE / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((image.naturalWidth || THUMB_SIZE) * ratio));
        canvas.height = Math.max(1, Math.round((image.naturalHeight || THUMB_SIZE) * ratio));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D context unavailable');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.82));
      } catch (reason) {
        reject(reason);
      }
    };
    image.onerror = () => reject(new Error('Image decode failed'));
    image.src = dataUrl;
  });
}

function dataUrlFrom(value: unknown): string {
  if (typeof value === 'string') return value;
  const row = asRecord(value);
  const nested = asRecord(row.data);
  return pickText(value, 'dataUrl', 'dataURL', 'url') || pickText(nested, 'dataUrl', 'dataURL', 'url');
}

export function ImagesPage({ dataApi, t }: AdminPageProps) {
  const [rows, setRows] = useState<WordImageRow[]>([]);
  const [counts, setCounts] = useState<WordImageCounts | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [chapter, setChapter] = useState('');
  const [statusFilter, setStatusFilter] = useState('no-thumb');
  const [keyword, setKeyword] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [importTarget, setImportTarget] = useState<WordImageRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'images', 'load');
      const payload = asRecord(result);
      const loadedRows = pickRows<unknown>(result, 'rows', 'words', 'items').map(normalizeRow);
      const loadedCounts = normalizeCounts(payload.counts ?? asRecord(payload.data).counts);
      setRows(loadedRows);
      setCounts(loadedCounts ? {
        ...loadedCounts,
        uniqueImages: loadedCounts.uniqueImages || new Set(loadedRows.map((row) => row.file).filter(Boolean)).size,
        uniqueThumbs: loadedCounts.uniqueThumbs || new Set(loadedRows.filter((row) => row.hasThumb).map((row) => row.file).filter(Boolean)).size,
      } : null);
      setProblems(pickRows<unknown>(payload.problems, 'problems').map((item) => asString(item)));
      setStatus(`${t('dataAdmin.images.total')} ${loadedRows.length} ${t('dataAdmin.images.items')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.images.loadFailed')}: ${errorMessage(reason)}`);
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, [dataApi, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const chapters = useMemo(() => [...new Set(rows.map((row) => row.contentLink).filter(Boolean))], [rows]);
  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (chapter && row.contentLink !== chapter) return false;
      if (statusFilter === 'no-image' && row.hasImage) return false;
      if (statusFilter === 'no-thumb' && !(row.hasImage && !row.hasThumb)) return false;
      if (statusFilter === 'ok' && !(row.hasImage && row.hasThumb)) return false;
      if (!q) return true;
      return row.name.toLowerCase().includes(q) || row.en.toLowerCase().includes(q);
    });
  }, [rows, chapter, keyword, statusFilter]);
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys]);

  const importImage = async (row: WordImageRow, dataUrl: string, fileName: string) => {
    if (!dataUrl) {
      setError(`${t('dataAdmin.images.importFailed')}: FileReader failed`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'images', 'import', {
        contentLink: row.contentLink,
        index: row.index,
        file: row.file,
        grade: row.contentLink,
        word: row.name || row.en,
        dataUrl,
        fileName,
        image: { name: fileName, dataUrl },
      });
      const file = pickText(result, 'file') || row.file;
      setStatus(`${t('dataAdmin.images.imported')} ${row.name || row.en} → ${file}`);
      try {
        const thumb = await makeThumb(dataUrl);
        await adminCall(dataApi, 'images', 'saveThumb', {
          contentLink: row.contentLink,
          index: row.index,
          file,
          grade: row.contentLink,
          word: row.name || row.en,
          thumbDataUrl: thumb,
          dataUrl: thumb,
        });
        setStatus(`${status} · ${t('dataAdmin.images.generated')} ${t('dataAdmin.images.colThumb')}`);
      } catch (reason) {
        setError(`${t('dataAdmin.images.generateFailed')}: ${errorMessage(reason)}`);
      }
      setImportTarget(null);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.images.importFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const generateThumbs = async (targets: WordImageRow[]) => {
    if (targets.length === 0) return;
    setBusy(true);
    setError('');
    setProgress({ done: 0, total: targets.length });
    let generated = 0;
    for (let index = 0; index < targets.length; index += 1) {
      const row = targets[index];
      setProgress({ done: index, total: targets.length });
      try {
        const raw = await adminCall<unknown>(dataApi, 'images', 'read', {
          file: row.file,
          contentLink: row.contentLink,
          index: row.index,
          grade: row.contentLink,
          word: row.name || row.en,
        });
        const dataUrl = dataUrlFrom(raw);
        if (!dataUrl) throw new Error(t('dataAdmin.images.missing'));
        const thumb = await makeThumb(dataUrl);
        await adminCall(dataApi, 'images', 'saveThumb', {
          contentLink: row.contentLink,
          index: row.index,
          file: row.file,
          grade: row.contentLink,
          word: row.name || row.en,
          thumbDataUrl: thumb,
          dataUrl: thumb,
        });
        generated += 1;
      } catch (reason) {
        setError(`${row.file}: ${errorMessage(reason)}`);
      }
      setProgress({ done: index + 1, total: targets.length });
    }
    setStatus(`${t('dataAdmin.images.generated')} ${generated}/${targets.length} ${t('dataAdmin.images.imagesUnit')}`);
    setBusy(false);
    setSelectedKeys([]);
    await load();
  };

  const deleteRows = async () => {
    const targets = confirmDelete ? selectedRows.filter((row) => row.hasImage || row.hasThumb) : [];
    if (targets.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'images', 'delete', {
        items: targets.map((row) => ({ contentLink: row.contentLink, index: row.index, file: row.file })),
        grade: targets[0]?.chapter,
        word: targets[0]?.name,
      });
      const payload = asRecord(result);
      const failures = pickRows<unknown>(result, 'results').filter((item) => asRecord(item).ok !== true);
      setStatus(`${t('dataAdmin.images.deleted')} ${targets.length - failures.length}`);
      if (payload.ok === false || failures.length > 0) setError(`${t('dataAdmin.images.deleteFailed')}: ${asString(payload.error, `${failures.length} ${t('dataAdmin.images.failed')}`)}`);
      setSelectedKeys([]);
      setConfirmDelete(false);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.images.deleteFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const columns: Array<{ key: string; title: string; width?: number; render: (row: WordImageRow) => ReactNode }> = [
    { key: 'chapter', title: t('dataAdmin.images.colChapter'), width: 90, render: (row) => row.chapter || '-' },
    { key: 'name', title: t('dataAdmin.images.colName'), width: 100, render: (row) => row.name || '-' },
    { key: 'en', title: 'English', width: 120, render: (row) => row.en || '-' },
    { key: 'file', title: t('dataAdmin.images.colFile'), width: 140, render: (row) => <span style={mutedStyle}>{row.file || '-'}</span> },
    { key: 'original', title: t('dataAdmin.images.colOriginal'), width: 90, render: (row) => <StatusTag color={row.hasImage ? '#52c41a' : '#fa8c16'}>{row.hasImage ? `${row.imageBytes} B` : t('dataAdmin.images.missing')}</StatusTag> },
    { key: 'thumb', title: t('dataAdmin.images.colThumb'), width: 90, render: (row) => <StatusTag color={row.hasThumb ? '#52c41a' : row.hasImage ? '#ff4d4f' : '#999'}>{row.hasThumb ? `${row.thumbBytes} B` : t('dataAdmin.images.missing')}</StatusTag> },
    {
      key: 'actions',
      title: t('dataAdmin.images.colActions'),
      width: 200,
      render: (row) => (
        <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
          <StyledButton onClick={() => setImportTarget(row)} disabled={busy}>{row.hasImage ? t('dataAdmin.images.replace') : t('dataAdmin.images.import')}</StyledButton>
          {row.hasImage && !row.hasThumb ? <StyledButton onClick={() => void generateThumbs([row])} disabled={busy}>{t('dataAdmin.images.genThumb')}</StyledButton> : null}
          {row.hasImage || row.hasThumb ? <StyledButton onClick={() => { setSelectedKeys([row.key]); setConfirmDelete(true); }} disabled={busy}>{t('dataAdmin.images.delete')}</StyledButton> : null}
        </span>
      ),
    },
  ];

  return (
    <PageFrame status={status} error={error}>
      <div style={toolbarStyle}>
        <Select value={chapter} ariaLabel={t('dataAdmin.images.allChapters')} options={[{ value: '', label: t('dataAdmin.images.allChapters') }, ...chapters.map((value) => ({ value, label: value }))]} onChange={setChapter} style={{ width: 150 }} />
        <Select
          value={statusFilter}
          ariaLabel={t('dataAdmin.images.filterNoThumb')}
          options={[
            { value: 'no-thumb', label: t('dataAdmin.images.filterNoThumb') },
            { value: 'no-image', label: t('dataAdmin.images.filterNoImage') },
            { value: 'ok', label: t('dataAdmin.images.filterOk') },
            { value: 'all', label: t('dataAdmin.images.filterAll') },
          ]}
          onChange={setStatusFilter}
          style={{ width: 180 }}
        />
        <input style={{ ...inputStyle, width: 180 }} placeholder={t('dataAdmin.images.searchPlaceholder')} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
        <StyledButton onClick={() => void load()} disabled={busy}>🔄 {t('dataAdmin.images.reload')}</StyledButton>
        <StyledButton variant="primary" onClick={() => void generateThumbs(rows.filter((row) => row.hasImage && !row.hasThumb))} disabled={busy || counts?.missingThumb === 0}>{t('dataAdmin.images.genAllMissing')} ({counts?.missingThumb ?? 0})</StyledButton>
        <StyledButton onClick={() => void generateThumbs(selectedRows.filter((row) => row.hasImage))} disabled={busy || selectedRows.length === 0}>{t('dataAdmin.images.genThumbs')} ({selectedRows.length})</StyledButton>
        <StyledButton onClick={() => setConfirmDelete(true)} disabled={busy || selectedRows.length === 0}>{t('dataAdmin.images.deleteImage')}</StyledButton>
        <SelectAllButton label={t('dataAdmin.images.selected')} checked={selectedKeys.length === filtered.length && filtered.length > 0} onChange={(checked) => setSelectedKeys(checked ? filtered.map((row) => row.key) : [])} />
      </div>
      {problems.length > 0 && <div style={{ fontSize: 12, padding: 8, borderRadius: 6, background: 'rgba(250,140,22,.12)' }}>{problems.length} {t('dataAdmin.images.problemsSuffix')}: {problems.join('；')}</div>}
      {counts && counts.uniqueImages > 0 && <div style={{ fontSize: 12, flexShrink: 0 }}>{t('dataAdmin.images.hasThumbs')}: {counts.uniqueThumbs} / {counts.uniqueImages}</div>}
      {progress.total > 0 && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.images.generating')} />}
      <DataTable columns={columns} rows={filtered} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.images.missing')} />

      {importTarget && (
        <Modal title={`${t('dataAdmin.images.import')} ${importTarget.name || importTarget.en}`} onClose={() => setImportTarget(null)} width={520}>
          <Field label={t('dataAdmin.images.colFile')}><span style={mutedStyle}>{importTarget.contentLink} #{importTarget.index} · {importTarget.name || importTarget.en}</span></Field>
          <div style={{ ...toolbarStyle, marginTop: 12 }}>
            <FilePicker accept="image/*" label={t('dataAdmin.images.import')} disabled={busy} onPick={(file, dataUrl) => void importImage(importTarget, dataUrl, file.name)} />
            <span style={mutedStyle}>{t('dataAdmin.images.thumbNote')}</span>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title={t('dataAdmin.images.deleteImage')} onClose={() => setConfirmDelete(false)} width={480}>
          <p style={{ fontSize: 13 }}>{t('dataAdmin.images.deleteAskPrefix')} {selectedRows.length} {t('dataAdmin.images.imagesUnit')} {t('dataAdmin.images.deleteAskDesc')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <StyledButton onClick={() => setConfirmDelete(false)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void deleteRows()} disabled={busy}>{t('dataAdmin.images.delete')}</StyledButton>
          </div>
        </Modal>
      )}
    </PageFrame>
  );
}
