import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AdminPageProps, GradeOption, VideoRow, VideoSearchItem, VideoTranscriptResult } from './adminTypes';
import { adminCall, asNumber, asRecord, asString, errorMessage, pickRows } from './adminApi';
import { StyledButton, StatusTag } from './ui';
import { DataTable, Field, Modal, PageFrame, ProgressLine, Select, SelectAllButton, inputStyle, mutedStyle, toolbarStyle } from './uiAdmin';

const HOT_SERIES = [
  'Peppa Pig', 'Bluey', 'Cocomelon', 'Paw Patrol', 'Peppa Pig Chinese', 'Maisy Mouse',
  'Sesame Street', 'Super Simple Songs', 'Little Baby Bum', 'Bing Bunny', 'Hey Duggee',
  'Numberblocks', 'Alphablocks', 'Mickey Mouse Clubhouse', 'Thomas the Tank Engine',
  'Tayo the Little Bus', 'WordWorld',
];

function normalizeVideo(value: unknown): VideoRow {
  const row = asRecord(value);
  const grade = asString(row.grade ?? row.gradeName);
  const id = asNumber(row.id ?? row.episode, 0);
  const transcriptFile = asString(row.transcriptFile ?? row.transcript);
  return {
    key: asString(row.key) || `${grade}#${id}`,
    grade,
    gradeName: asString(row.gradeName ?? row.gradeLabel ?? grade),
    id,
    series: asString(row.series),
    episode: asString(row.episode),
    titleEn: asString(row.titleEn ?? row.title ?? row.en),
    titleZh: asString(row.titleZh ?? row.titleCn ?? row.zh),
    duration: asString(row.duration),
    channel: asString(row.channel),
    url: asString(row.url ?? row.link),
    transcriptFile,
    hasTranscript: Boolean(transcriptFile) || row.hasTranscript === true,
    lineCount: asNumber(row.lineCount ?? row.lines),
  };
}

function normalizeSearchItem(value: unknown): VideoSearchItem {
  const row = asRecord(value);
  return {
    videoId: asString(row.videoId ?? row.id),
    title: asString(row.title ?? row.titleEn),
    channel: asString(row.channel),
    duration: asString(row.duration),
    url: asString(row.url ?? row.link),
  };
}

function normalizeTranscript(value: unknown): VideoTranscriptResult {
  const row = asRecord(value);
  const data = asRecord(row.data);
  return {
    ok: row.ok === true || data.ok === true || typeof row.lines === 'number',
    file: asString(row.file ?? data.file),
    lines: asNumber(row.lines ?? data.lines),
    error: asString(row.error ?? data.error),
  };
}

export function VideosPage({ dataApi, t }: AdminPageProps) {
  const [rows, setRows] = useState<VideoRow[]>([]);
  const [grades, setGrades] = useState<GradeOption[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [filterGrade, setFilterGrade] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [fetchingKey, setFetchingKey] = useState('');
  const [batchResults, setBatchResults] = useState<VideoTranscriptResult[]>([]);

  const [editing, setEditing] = useState<VideoRow | null>(null);
  const [editForm, setEditForm] = useState({ series: '', episode: '', titleEn: '', titleZh: '' });

  const [importOpen, setImportOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [searchResults, setSearchResults] = useState<VideoSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [target, setTarget] = useState<VideoSearchItem | null>(null);
  const [importForm, setImportForm] = useState({ grade: '', titleEn: '', titleZh: '', series: '', contentLink: '', withTranscript: true });
  const [importResult, setImportResult] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'videos', 'load');
      const payload = asRecord(result);
      const loadedRows = pickRows<unknown>(result, 'rows', 'videos', 'items').map(normalizeVideo);
      const gradeMap = asRecord(payload.grades);
      const chapters = pickRows<unknown>(asRecord(payload.data).chapters, 'chapters').map(asRecord);
      const loadedGrades: GradeOption[] = Object.keys(gradeMap).map((value) => {
        const chapter = chapters.find((item) => asString(item.contentLink).replace(/\.json$/i, '') === value);
        const fallbackName = asRecord(gradeMap[value]).name;
        return { value, label: asString(chapter?.name ?? fallbackName) || value };
      });
      setRows(loadedRows);
      setGrades(loadedGrades);
      setProblems(pickRows<unknown>(payload.problems, 'problems').map((item) => asString(item)));
      setStatus(`${t('dataAdmin.videos.current')}: EnglishVideo · ${loadedRows.length} ${t('dataAdmin.videos.videosUnit')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.videos.loadFailed')}: ${errorMessage(reason)}`);
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, [dataApi, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => (filterGrade ? rows.filter((row) => row.grade === filterGrade) : rows), [rows, filterGrade]);
  const selectedRows = useMemo(() => visibleRows.filter((row) => selectedKeys.includes(row.key)), [visibleRows, selectedKeys]);

  const fetchTranscript = async (row: VideoRow) => {
    setFetchingKey(row.key);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'videos', 'fetchTranscript', {
        grade: row.grade,
        id: row.id,
        titleEn: row.titleEn,
        url: row.url,
        transcriptFile: row.transcriptFile,
      });
      const transcript = normalizeTranscript(result);
      setStatus(`${t('dataAdmin.videos.gotLines')} ${transcript.lines} → ${transcript.file}`);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.videos.subsFailed')}: ${errorMessage(reason)}`);
    } finally {
      setFetchingKey('');
    }
  };

  const batchFetch = async () => {
    if (selectedRows.length === 0) return;
    setBusy(true);
    setError('');
    setBatchResults([]);
    try {
      // 后端批量接口一次只处理一个年级；按年级分组串行请求。
      const groups = new Map<string, VideoRow[]>();
      selectedRows.forEach((row) => {
        const list = groups.get(row.grade) ?? [];
        list.push(row);
        groups.set(row.grade, list);
      });
      const all: VideoTranscriptResult[] = [];
      const failures: string[] = [];
      for (const [grade, group] of groups) {
        const result = await adminCall<unknown>(dataApi, 'videos', 'fetchTranscriptsBatch', {
          grade,
          ids: group.map((row) => row.id),
          items: group.map((row) => ({
            grade,
            id: row.id,
            titleEn: row.titleEn,
            url: row.url,
            transcriptFile: row.transcriptFile,
          })),
        });
        const list = pickRows<unknown>(result, 'results').map(normalizeTranscript);
        all.push(...list);
        list.filter((item) => !item.ok).forEach((item) => failures.push(item.error || `${grade} #${item.file || '?'}`));
      }
      setBatchResults(all);
      const okCount = all.filter((item) => item.ok).length;
      setStatus(`${t('dataAdmin.videos.batchDone')} ${okCount}/${all.length}`);
      if (failures.length > 0) setError(`${t('dataAdmin.videos.subsFailed')}: ${failures.slice(0, 3).join('；')}`);
      setSelectedKeys([]);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.videos.subsFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (row: VideoRow) => {
    setEditing(row);
    setEditForm({ series: row.series, episode: row.episode, titleEn: row.titleEn, titleZh: row.titleZh });
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (!editForm.titleEn.trim()) {
      setError(t('dataAdmin.videos.fillTitleEn'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await adminCall(dataApi, 'videos', 'update', {
        grade: editing.grade,
        id: editing.id,
        ...editForm,
        title: editForm.titleEn,
        data: editForm,
      });
      setStatus(t('dataAdmin.videos.updated'));
      setEditing(null);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.videos.editFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const removeVideo = async (row: VideoRow) => {
    setBusy(true);
    setError('');
    try {
      await adminCall(dataApi, 'videos', 'remove', { grade: row.grade, id: row.id });
      setStatus(t('dataAdmin.videos.deleted'));
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.videos.deleteFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const doSearch = async (query: string) => {
    setKeyword(query);
    setTarget(null);
    setImportResult('');
    if (!query.trim()) return;
    setSearching(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'videos', 'search', { query, keyword: query, limit: 12 });
      setSearchResults(pickRows<unknown>(result, 'results', 'items', 'videos').map(normalizeSearchItem));
      setStatus(`${t('dataAdmin.videos.import.search')}: ${query}`);
    } catch (reason) {
      setError(errorMessage(reason));
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const pickTarget = (item: VideoSearchItem) => {
    setTarget(item);
    setImportResult('');
    setImportForm({
      grade: grades[0]?.value ?? '',
      titleEn: item.title,
      titleZh: '',
      series: keyword.trim(),
      contentLink: '',
      withTranscript: true,
    });
  };

  const saveImport = async () => {
    if (!target) return;
    if (!importForm.grade) {
      setImportResult(t('dataAdmin.videos.import.needGrade'));
      return;
    }
    if (!importForm.titleEn.trim()) {
      setImportResult(t('dataAdmin.videos.import.needTitleEn'));
      return;
    }
    setBusy(true);
    setError('');
    setImportResult('');
    try {
      const result = await adminCall<unknown>(dataApi, 'videos', 'import', {
        grade: importForm.grade,
        url: target.url,
        title: importForm.titleEn,
        titleEn: importForm.titleEn,
        titleZh: importForm.titleZh,
        contentLink: importForm.contentLink,
        series: importForm.series,
        duration: target.duration,
        channel: target.channel,
        platform: 'YouTube',
        withTranscript: importForm.withTranscript,
        fetchSubs: importForm.withTranscript,
      });
      const payload = asRecord(result);
      const transcript = payload.transcript ? normalizeTranscript(payload.transcript) : null;
      setImportResult(transcript && !transcript.ok
        ? `${t('dataAdmin.videos.import.saved')} #${asString(payload.id)} — ${t('dataAdmin.videos.subsFailed')}: ${transcript.error}`
        : `${t('dataAdmin.videos.import.saved')} #${asString(payload.id)}${transcript ? `, ${t('dataAdmin.videos.gotLines')} ${transcript.lines}` : ` (${t('dataAdmin.videos.import.noSubsHint')})`}`);
      await load();
    } catch (reason) {
      setImportResult(`${t('dataAdmin.videos.import.importFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const columns: Array<{ key: string; title: string; width?: number; render: (row: VideoRow) => ReactNode }> = [
    { key: 'grade', title: t('dataAdmin.videos.colGrade'), width: 80, render: (row) => <StatusTag color="#1677ff">{row.gradeName || row.grade}</StatusTag> },
    { key: 'series', title: t('dataAdmin.videos.colSeries'), width: 140, render: (row) => `${row.series || '-'}${row.episode ? ` · ${row.episode}` : ''}` },
    { key: 'titleEn', title: t('dataAdmin.videos.colTitleEn'), width: 200, render: (row) => row.titleEn },
    { key: 'titleZh', title: t('dataAdmin.videos.colTitleZh'), width: 140, render: (row) => row.titleZh || '-' },
    { key: 'duration', title: t('dataAdmin.videos.colDuration'), width: 70, render: (row) => row.duration || '-' },
    { key: 'channel', title: t('dataAdmin.videos.colChannel'), width: 120, render: (row) => row.channel || '-' },
    { key: 'transcript', title: t('dataAdmin.videos.colTranscript'), width: 100, render: (row) => <StatusTag color={row.hasTranscript ? '#52c41a' : '#999'}>{row.hasTranscript ? `${t('dataAdmin.videos.hasSubs')} · ${row.lineCount}` : t('dataAdmin.videos.noSubs')}</StatusTag> },
    {
      key: 'actions',
      title: t('dataAdmin.videos.colActions'),
      width: 190,
      render: (row) => (
        <span style={{ display: 'inline-flex', gap: 4 }}>
          <StyledButton onClick={() => void fetchTranscript(row)} disabled={fetchingKey === row.key}>{t('dataAdmin.videos.fetchSubs')}</StyledButton>
          <StyledButton onClick={() => openEdit(row)}>{t('dataAdmin.videos.edit')}</StyledButton>
          <StyledButton onClick={() => void removeVideo(row)} disabled={busy}>{t('dataAdmin.videos.delete')}</StyledButton>
        </span>
      ),
    },
  ];

  return (
    <PageFrame status={status} error={error}>
      <div style={toolbarStyle}>
        <Select value={filterGrade} ariaLabel={t('dataAdmin.videos.filterGrade')} options={[{ value: '', label: t('dataAdmin.videos.filterGrade') }, ...grades]} onChange={setFilterGrade} style={{ width: 160 }} />
        <StyledButton onClick={() => void load()} disabled={busy}>🔄 {t('dataAdmin.videos.reload')}</StyledButton>
        <StyledButton variant="primary" onClick={() => setImportOpen(true)}>🌐 {t('dataAdmin.videos.importOnline')}</StyledButton>
        <SelectAllButton label={t('dataAdmin.videos.batchFetchSubs')} checked={selectedKeys.length === visibleRows.length && visibleRows.length > 0} onChange={(checked) => setSelectedKeys(checked ? visibleRows.map((row) => row.key) : [])} />
        <StyledButton onClick={() => void batchFetch()} disabled={busy || selectedKeys.length === 0}>{t('dataAdmin.videos.batchFetchSubs')} ({selectedKeys.length})</StyledButton>
      </div>
      <div style={mutedStyle}>{t('dataAdmin.videos.capabilityNote')}</div>
      {problems.length > 0 && <div style={{ fontSize: 12, padding: 8, borderRadius: 6, background: 'rgba(250,140,22,.12)' }}>{t('dataAdmin.videos.problems')}: {problems.join('；')}</div>}
      {fetchingKey ? <ProgressLine done={0} total={1} text={t('dataAdmin.videos.batchFetching')} /> : null}
      {batchResults.length > 0 && (
        <div style={{ fontSize: 12, flexShrink: 0 }}>
          {batchResults.map((result, index) => (
            <div key={index} style={{ color: result.ok ? '#52c41a' : '#ff7875' }}>
              {result.ok ? `${t('dataAdmin.videos.gotLines')} ${result.lines}` : `${t('dataAdmin.videos.subsFailed')}: ${result.error}`} {result.file}
            </div>
          ))}
        </div>
      )}
      <DataTable columns={columns} rows={visibleRows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectionChange={setSelectedKeys} empty={t('dataAdmin.videos.import.empty')} />

      {editing && (
        <Modal title={t('dataAdmin.videos.editTitle')} onClose={() => setEditing(null)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label={t('dataAdmin.videos.seriesLabel')}><input style={inputStyle} value={editForm.series} onChange={(event) => setEditForm({ ...editForm, series: event.target.value })} /></Field>
            <Field label={t('dataAdmin.videos.episodeLabel')}><input style={inputStyle} value={editForm.episode} onChange={(event) => setEditForm({ ...editForm, episode: event.target.value })} /></Field>
            <Field label={t('dataAdmin.videos.colTitleEn')}><input style={inputStyle} value={editForm.titleEn} onChange={(event) => setEditForm({ ...editForm, titleEn: event.target.value })} /></Field>
            <Field label={t('dataAdmin.videos.colTitleZh')}><input style={inputStyle} value={editForm.titleZh} onChange={(event) => setEditForm({ ...editForm, titleZh: event.target.value })} /></Field>
          </div>
          <p style={mutedStyle}>{editing.grade} #{editing.id} · {editing.url}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <StyledButton onClick={() => setEditing(null)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void saveEdit()} disabled={busy}>{t('dataAdmin.videos.editOk')}</StyledButton>
          </div>
        </Modal>
      )}

      {importOpen && (
        <Modal title={t('dataAdmin.videos.import.title')} onClose={() => setImportOpen(false)} width={900}>
          <div style={toolbarStyle}>
            <input style={{ ...inputStyle, flex: 1 }} placeholder={t('dataAdmin.videos.import.searchPlaceholder')} value={keyword} onChange={(event) => setKeyword(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void doSearch(keyword); }} />
            <StyledButton variant="primary" onClick={() => void doSearch(keyword)} disabled={searching}>{t('dataAdmin.videos.import.search')}</StyledButton>
          </div>
          <div style={toolbarStyle}>
            <span style={mutedStyle}>{t('dataAdmin.videos.import.hotSeries')}</span>
            {HOT_SERIES.map((name) => <StyledButton key={name} onClick={() => void doSearch(name)}>{name}</StyledButton>)}
          </div>
          {searching ? <ProgressLine done={0} total={1} text={t('dataAdmin.videos.import.searching')} /> : null}
          <div style={{ maxHeight: 240, overflow: 'auto', marginTop: 8 }}>
            {searchResults.length === 0 ? <div style={{ ...mutedStyle, textAlign: 'center', padding: 16 }}>{t('dataAdmin.videos.import.noResult')}</div> : searchResults.map((item) => (
              <div key={item.videoId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 4px', borderBottom: '1px solid rgba(128,128,128,.15)', fontSize: 12 }}>
                <span>{item.title} <span style={mutedStyle}>— {item.channel} · {item.duration}</span></span>
                <span style={{ display: 'inline-flex', gap: 4 }}>
                  <a href={item.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{t('dataAdmin.videos.import.open')}</a>
                  <StyledButton onClick={() => pickTarget(item)}>{t('dataAdmin.videos.import.import')}</StyledButton>
                </span>
              </div>
            ))}
          </div>
          {target && (
            <div style={{ marginTop: 12, borderTop: '1px solid rgba(128,128,128,.2)', paddingTop: 10 }}>
              <strong style={{ fontSize: 13 }}>{t('dataAdmin.videos.import.import')}「{target.title}」</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 8 }}>
                <Field label={t('dataAdmin.videos.import.gradeLabel')}>
                  <Select value={importForm.grade} options={[{ value: '', label: t('dataAdmin.videos.import.gradePlaceholder') }, ...grades]} onChange={(value) => setImportForm({ ...importForm, grade: value })} />
                </Field>
                <Field label={t('dataAdmin.videos.import.titleEnLabel')}><input style={inputStyle} value={importForm.titleEn} onChange={(event) => setImportForm({ ...importForm, titleEn: event.target.value })} /></Field>
                <Field label={t('dataAdmin.videos.import.titleZhLabel')}><input style={inputStyle} value={importForm.titleZh} onChange={(event) => setImportForm({ ...importForm, titleZh: event.target.value })} /></Field>
                <Field label={t('dataAdmin.videos.import.seriesLabel')}><input style={inputStyle} value={importForm.series} onChange={(event) => setImportForm({ ...importForm, series: event.target.value })} /></Field>
                <Field label="contentLink"><input style={inputStyle} value={importForm.contentLink} onChange={(event) => setImportForm({ ...importForm, contentLink: event.target.value })} /></Field>
              </div>
              <SelectAllButton label={t('dataAdmin.videos.import.fetchSubs')} checked={importForm.withTranscript} onChange={(value) => setImportForm({ ...importForm, withTranscript: value })} />
              <p style={mutedStyle}>{target.duration ? `${t('dataAdmin.videos.import.durationPrefix')} ${target.duration} · ` : ''}{target.url}</p>
              {importResult ? <div style={{ fontSize: 12, color: importResult.includes(t('dataAdmin.videos.subsFailed')) ? '#ff7875' : '#52c41a', marginBottom: 8 }}>{importResult}</div> : null}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <StyledButton variant="primary" onClick={() => void saveImport()} disabled={busy}>{t('dataAdmin.videos.import.save')}</StyledButton>
              </div>
            </div>
          )}
        </Modal>
      )}
    </PageFrame>
  );
}
