import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AdminPageProps, SongDetail, SongRow, SongSearchItem } from './adminTypes';
import { adminCall, asBool, asRecord, asString, courseLang, errorMessage, pickRows, pickText } from './adminApi';
import { normalizeLrcZhLines } from './songsLrc';
import { StyledButton, StatusTag } from './ui';
import { DataTable, Field, FilePicker, Modal, PageFrame, ProgressLine, Select, inputStyle, mutedStyle, selectStyle, textareaStyle, toolbarStyle } from './uiAdmin';

const CATEGORIES = ['儿歌', '流行歌曲'];
const HOT_SINGERS: Record<string, string[]> = {
  ChineseSongs: ['周杰伦', '林俊杰', '邓紫棋', '陈奕迅', '薛之谦', '李荣浩', '张惠妹', '周深', '王力宏'],
  EnglishSongs: ['Super Simple Songs', 'Cocomelon', 'Wee Sing', 'The Kiboomers', 'The Beatles', 'Adele', 'Carpenters'],
};
const SOURCES = [
  { value: 'gequhai', label: '歌曲海 (gequhai)' },
  { value: 'lrclib', label: 'LRCLIB' },
];

interface SongForm {
  category: string;
  name: string;
  english: string;
  artist: string;
}
const emptyForm: SongForm = { category: CATEGORIES[1], name: '', english: '', artist: '' };

function fileNameOf(value: unknown): string {
  const raw = asString(value).replace(/\\/g, '/').split('/').pop() ?? '';
  return raw && raw !== '.' ? raw : '';
}

function normalizeSong(value: unknown): SongRow {
  const row = asRecord(value);
  const audioName = fileNameOf(row.audioName ?? row.audioFile ?? (typeof row.audio === 'string' ? row.audio : ''));
  const lyricName = fileNameOf(row.lyricName ?? row.lyricsFile ?? row.lrcName ?? (typeof row.lyric === 'string' ? row.lyric : ''));
  return {
    name: asString(row.name ?? row.title),
    english: asString(row.english ?? row.en ?? row.englishName),
    artist: asString(row.artist ?? row.singer),
    category: asString(row.category),
    audio: asBool(row.audio) || Boolean(audioName),
    lyrics: asBool(row.lyrics) || asBool(row.lyric) || Boolean(lyricName),
    audioName,
    lyricName,
  };
}

function normalizeSearchItem(value: unknown): SongSearchItem {
  const row = asRecord(value);
  return {
    id: asString(row.id ?? row.songId ?? row.playId),
    name: asString(row.name ?? row.title ?? row.trackName),
    artist: asString(row.artist ?? row.singer ?? row.artistName),
  };
}

function normalizeDetail(value: unknown): SongDetail {
  const row = asRecord(value);
  return {
    name: asString(row.name ?? row.title),
    artist: asString(row.artist ?? row.singer),
    audioUrl: asString(row.audioUrl ?? row.url),
    lyrics: asString(row.lyrics ?? row.lrc ?? row.syncedLyrics ?? row.plainLyrics),
    lrc: asString(row.lrc),
    plainLyrics: asString(row.plainLyrics),
    lyricsSource: (['gequhai', 'lrclib'].includes(asString(row.lyricsSource))
      ? asString(row.lyricsSource)
      : '') as SongDetail['lyricsSource'],
    audioMsg: asString(row.audioMsg ?? row.audioMessage),
  };
}

export function SongsPage({ dataApi, t }: AdminPageProps) {
  const [courseId, setCourseId] = useState('ChineseSongs');
  const [rows, setRows] = useState<SongRow[]>([]);
  const [categories, setCategories] = useState<string[]>(CATEGORIES);
  const [orphans, setOrphans] = useState<string[]>([]);
  const [filterSinger, setFilterSinger] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SongRow | null>(null);
  const [form, setForm] = useState<SongForm>(emptyForm);
  const [audio, setAudio] = useState<{ name: string; dataUrl: string } | null>(null);
  const [lyric, setLyric] = useState<{ name: string; dataUrl: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<SongRow | null>(null);

  const [lyricEditor, setLyricEditor] = useState<{ path: string; text: string } | null>(null);
  const [lyricError, setLyricError] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [source, setSource] = useState('gequhai');
  const [searchResults, setSearchResults] = useState<SongSearchItem[]>([]);
  const [selectedSong, setSelectedSong] = useState<SongSearchItem | null>(null);
  const [detail, setDetail] = useState<SongDetail | null>(null);
  const [importCategory, setImportCategory] = useState(CATEGORIES[1]);
  const [searching, setSearching] = useState(false);

  const lang = courseLang(courseId);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'songs', 'load', { courseId, lang });
      const payload = asRecord(result);
      const flatRows = pickRows<unknown>(result, 'rows', 'songs', 'items');
      // data.json stores songs inside categories: [{name, items:[{name,en,artist,audio,lyric}]}]
      const categoryRows = pickRows<unknown>(payload.categories, 'categories').flatMap((category) => {
        const group = asRecord(category);
        return pickRows<unknown>(category, 'items', 'songs').map((song) => ({
          ...asRecord(song),
          category: asString(group.name ?? group.title),
        }));
      });
      const normalized = [...flatRows, ...categoryRows].map(normalizeSong);
      setRows(normalized);
      const cats = pickRows<unknown>(payload.categories, 'categories').map((item) => {
        const group = asRecord(item);
        return asString(group.name ?? group.title ?? item);
      });
      setCategories([...new Set([...CATEGORIES, ...cats])]);
      setOrphans(pickRows<unknown>(result, 'orphans').map((item) => asString(item)));
      setStatus(`${t('dataAdmin.songs.current')}: ${normalized.length} ${t('dataAdmin.songs.songsUnit')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.songs.loadFailed')}: ${errorMessage(reason)}`);
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, [dataApi, courseId, lang, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setFilterSinger('');
    setFilterCategory('');
  }, [courseId]);

  const singers = useMemo(
    () => [...new Set(rows.map((row) => row.artist).filter((name) => name && name !== '未知'))].sort(),
    [rows],
  );
  const visibleRows = useMemo(
    () => rows.filter((row) => (!filterCategory || row.category === filterCategory) && (!filterSinger || row.artist === filterSinger)),
    [rows, filterCategory, filterSinger],
  );

  const openForm = (row: SongRow | null) => {
    setEditing(row);
    setForm(row ? { category: row.category, name: row.name, english: row.english, artist: row.artist } : { ...emptyForm, category: filterCategory || CATEGORIES[1] });
    setAudio(null);
    setLyric(null);
    setFormOpen(true);
    setError('');
  };

  const submitForm = async () => {
    if (!form.name.trim()) {
      setError(t('dataAdmin.songs.fillName'));
      return;
    }
    if (!form.artist.trim()) {
      setError(t('dataAdmin.songs.fillArtist'));
      return;
    }
    if (!editing && !audio) {
      setError(t('dataAdmin.songs.audioRequired'));
      return;
    }
    if (editing && (audio || lyric)) {
      setError(t('dataAdmin.songs.editFileUnsupported'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editing) {
        await adminCall(dataApi, 'songs', 'update', {
          courseId,
          lang,
          id: editing.name,
          data: { ...form, name: form.name || editing.name },
          updates: { ...form, name: form.name || editing.name },
        });
        setStatus(t('dataAdmin.songs.updated'));
      } else {
        await adminCall(dataApi, 'songs', 'import', {
          courseId,
          lang,
          category: form.category,
          item: form,
          name: form.name,
          english: form.english,
          artist: form.artist,
          audio,
          lyric,
        });
        setStatus(`${t('dataAdmin.songs.added')}: ${form.name}`);
      }
      setFormOpen(false);
      await load();
    } catch (reason) {
      setError(`${editing ? t('dataAdmin.songs.editFailed') : t('dataAdmin.songs.addFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const removeSong = async () => {
    if (!confirmRemove) return;
    setBusy(true);
    setError('');
    try {
      await adminCall(dataApi, 'songs', 'remove', {
        courseId,
        lang,
        id: confirmRemove.name,
        name: confirmRemove.name,
        artist: confirmRemove.artist,
      });
      setStatus(t('dataAdmin.songs.deleted'));
      setConfirmRemove(null);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.songs.deleteFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const openLyricEditor = async (row: SongRow) => {
    if (!row.lyricName) {
      setError(t('dataAdmin.songs.lyricReadFailed'));
      return;
    }
    const lyricPath = `/lyric/${row.lyricName}`;
    setBusy(true);
    setLyricError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'songs', 'readLyric', {
        courseId,
        lang,
        lyricPath,
        file: row.lyricName,
        name: row.lyricName,
      });
      setLyricEditor({ path: lyricPath, text: pickText(result, 'content', 'text', 'lyric') });
    } catch (reason) {
      setLyricError(`${t('dataAdmin.songs.lyricReadFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const saveLyricText = async () => {
    if (!lyricEditor) return;
    const normalized = normalizeLrcZhLines(lyricEditor.text);
    setLyricEditor({ ...lyricEditor, text: normalized });
    setBusy(true);
    setLyricError('');
    try {
      await adminCall(dataApi, 'songs', 'saveLyric', {
        courseId,
        lang,
        lyricPath: lyricEditor.path,
        file: lyricEditor.path.split('/').pop(),
        content: normalized,
        text: normalized,
      });
      setLyricEditor(null);
      setStatus(t('dataAdmin.songs.lyricSave'));
      await load();
    } catch (reason) {
      setLyricError(`${t('dataAdmin.songs.lyricSaveFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const doSearch = async (query: string, selectedSource = source) => {
    const q = query.trim();
    setKeyword(q);
    setSelectedSong(null);
    setDetail(null);
    if (!q) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'songs', 'search', { query: q, keyword: q, source: selectedSource, lang });
      setSearchResults(pickRows<unknown>(result, 'songs', 'results', 'items').map(normalizeSearchItem));
      setStatus(`${t('dataAdmin.songs.import.search')}: ${q}`);
    } catch (reason) {
      setError(`${t('dataAdmin.songs.import.importFailed')}: ${errorMessage(reason)}`);
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const previewSong = async (item: SongSearchItem) => {
    setSelectedSong(item);
    setDetail(null);
    setError('');
    try {
      const result = await adminCall<unknown>(dataApi, 'songs', 'detail', {
        courseId,
        lang,
        id: item.id,
        songId: item.id,
        name: item.name,
        artist: item.artist,
        source,
      });
      setDetail(normalizeDetail(result));
    } catch (reason) {
      setError(`${t('dataAdmin.songs.import.preview')}: ${errorMessage(reason)}`);
    }
  };

  const importOnline = async () => {
    if (!selectedSong) return;
    setBusy(true);
    setError('');
    try {
      const lyrics = detail?.lyrics ?? '';
      const item = {
        ...selectedSong,
        name: selectedSong.name || detail?.name || '',
        english: lang === 'en' ? selectedSong.name : (detail?.name && detail.name !== selectedSong.name ? detail.name : ''),
        artist: selectedSong.artist || detail?.artist || '',
        category: importCategory,
      };
      const result = await adminCall<unknown>(dataApi, 'songs', 'import', {
        courseId,
        lang,
        category: importCategory,
        song: item,
        item,
        audioUrl: detail?.audioUrl ?? '',
        lyric: lyrics
          ? { name: `${item.name || 'song'}.lrc`, dataUrl: `data:text/plain,${encodeURIComponent(lyrics)}` }
          : undefined,
        source,
      });
      const payload = asRecord(result);
      setStatus(payload.duplicate === true
        ? t('dataAdmin.songs.import.alreadyExists')
        : asString(payload.audioName) || payload.duplicate === true
          ? t('dataAdmin.songs.import.importSuccess')
          : t('dataAdmin.songs.import.audioNotDownloaded'));
      setImportOpen(false);
      await load();
    } catch (reason) {
      setError(`${t('dataAdmin.songs.import.importFailed')}: ${errorMessage(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const columns: Array<{ key: string; title: string; width?: number; render: (row: SongRow) => ReactNode }> = [
    { key: 'category', title: t('dataAdmin.songs.colCategory'), width: 90, render: (row) => row.category || '-' },
    { key: 'name', title: t('dataAdmin.songs.colName'), width: 150, render: (row) => row.name },
    { key: 'english', title: 'English', render: (row) => row.english || '-' },
    { key: 'artist', title: t('dataAdmin.songs.colArtist'), width: 120, render: (row) => row.artist || t('dataAdmin.songs.noArtist') },
    { key: 'audio', title: t('dataAdmin.songs.colAudio'), width: 70, render: (row) => <StatusTag color={row.audio ? '#52c41a' : '#999'}>{row.audio ? t('dataAdmin.songs.has') : t('dataAdmin.songs.none')}</StatusTag> },
    { key: 'lyric', title: t('dataAdmin.songs.colLyric'), width: 70, render: (row) => <StatusTag color={row.lyrics ? '#52c41a' : '#999'}>{row.lyrics ? t('dataAdmin.songs.has') : t('dataAdmin.songs.none')}</StatusTag> },
    {
      key: 'actions',
      title: t('dataAdmin.songs.colActions'),
      width: 130,
      render: (row) => (
        <span style={{ display: 'inline-flex', gap: 4 }}>
          <StyledButton onClick={() => openForm(row)}>{t('dataAdmin.songs.edit')}</StyledButton>
          <StyledButton onClick={() => setConfirmRemove(row)}>{t('dataAdmin.songs.delete')}</StyledButton>
        </span>
      ),
    },
  ];

  return (
    <PageFrame status={status} error={error}>
      <div style={toolbarStyle}>
        <strong style={{ fontSize: 13 }}>{t('dataAdmin.songs.current')}:</strong>
        <Select
          value={courseId}
          ariaLabel={t('dataAdmin.songs.current')}
          options={[{ value: 'ChineseSongs', label: t('dataAdmin.songs.courseZh') }, { value: 'EnglishSongs', label: t('dataAdmin.songs.courseEn') }]}
          onChange={setCourseId}
          style={{ width: 130 }}
        />
        <Select value={filterCategory} ariaLabel={t('dataAdmin.songs.filterCategory')} options={[{ value: '', label: t('dataAdmin.songs.filterCategory') }, ...categories.map((value) => ({ value, label: value }))]} onChange={setFilterCategory} style={{ width: 140 }} />
        <Select value={filterSinger} ariaLabel={t('dataAdmin.songs.filterSinger')} options={[{ value: '', label: t('dataAdmin.songs.filterSingerPlaceholder') }, ...singers.map((value) => ({ value, label: value }))]} onChange={setFilterSinger} style={{ width: 160 }} />
        <StyledButton onClick={() => void load()} disabled={busy}>🔄 {t('dataAdmin.songs.reload')}</StyledButton>
        <StyledButton onClick={() => openForm(null)}>＋ {t('dataAdmin.songs.addLocal')}</StyledButton>
        <StyledButton variant="primary" onClick={() => setImportOpen(true)}>🌐 {t('dataAdmin.songs.importOnline')}</StyledButton>
        <span style={mutedStyle}>{visibleRows.length} / {rows.length} {t('dataAdmin.songs.songsUnit')}</span>
      </div>

      {orphans.length > 0 && (
        <div style={{ fontSize: 12, padding: 8, borderRadius: 6, background: 'rgba(250,140,22,.12)' }}>
          {orphans.length} {t('dataAdmin.songs.orphansSuffix')}: {orphans.slice(0, 8).join('、')}{orphans.length > 8 ? ' …' : ''}
        </div>
      )}
      <DataTable columns={columns} rows={visibleRows} rowKey={(row) => `${row.name}-${row.artist}`} empty={t('dataAdmin.noPreview')} />

      {formOpen && (
        <Modal title={editing ? t('dataAdmin.songs.editTitle') : t('dataAdmin.songs.addTitle')} onClose={() => setFormOpen(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label={t('dataAdmin.songs.categoryLabel')}>
              <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} style={selectStyle}>
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </Field>
            <Field label={t('dataAdmin.songs.artistLabel')}>
              <input style={inputStyle} value={form.artist} onChange={(event) => setForm({ ...form, artist: event.target.value })} />
            </Field>
            <Field label={t('dataAdmin.songs.nameLabel')}>
              <input style={inputStyle} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label={t('dataAdmin.songs.enLabel')}>
              <input style={inputStyle} value={form.english} onChange={(event) => setForm({ ...form, english: event.target.value })} />
            </Field>
          </div>
          <div style={{ ...toolbarStyle, marginTop: 12 }}>
            <FilePicker accept="audio/*" label={t('dataAdmin.songs.pickAudio')} onPick={(file, dataUrl) => setAudio({ name: file.name, dataUrl })} disabled={busy} />
            <span style={mutedStyle}>{audio?.name ?? (editing ? `${t('dataAdmin.songs.currentAudio')}: ${editing.audioName || t('dataAdmin.songs.none')}` : t('dataAdmin.songs.notSelectedRequired'))}</span>
          </div>
          <div style={{ ...toolbarStyle, marginTop: 8 }}>
            <FilePicker accept=".lrc,.txt,.json" label={t('dataAdmin.songs.pickLyric')} onPick={(file, dataUrl) => setLyric({ name: file.name, dataUrl })} disabled={busy} />
            {editing?.lyricName ? <StyledButton onClick={() => void openLyricEditor(editing)}>{t('dataAdmin.songs.editLyric')}</StyledButton> : null}
            <span style={mutedStyle}>{lyric?.name ?? (editing ? `${t('dataAdmin.songs.currentLyric')}: ${editing.lyricName || t('dataAdmin.songs.none')}` : t('dataAdmin.songs.notSelectedOptional'))}</span>
          </div>
          <p style={mutedStyle}>{t('dataAdmin.songs.copyNote')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <StyledButton onClick={() => setFormOpen(false)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void submitForm()} disabled={busy}>{editing ? t('dataAdmin.songs.editOk') : t('dataAdmin.songs.addOk')}</StyledButton>
          </div>
        </Modal>
      )}

      {confirmRemove && (
        <Modal title={t('dataAdmin.songs.delete')} onClose={() => setConfirmRemove(null)} width={460}>
          <p style={{ fontSize: 13 }}>{t('dataAdmin.songs.delete')}「{confirmRemove.name}」？{t('dataAdmin.songs.confirmContent')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <StyledButton onClick={() => setConfirmRemove(null)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void removeSong()} disabled={busy}>{t('dataAdmin.songs.deleteEntry')}</StyledButton>
          </div>
        </Modal>
      )}

      {lyricEditor && (
        <Modal title={t('dataAdmin.songs.lyricEditorTitle')} onClose={() => setLyricEditor(null)} width={820}>
          {lyricError ? <div style={{ color: '#ff7875', fontSize: 12, marginBottom: 8 }}>{lyricError}</div> : null}
          <div style={toolbarStyle}>
            <StyledButton onClick={() => setLyricEditor({ ...lyricEditor, text: normalizeLrcZhLines(lyricEditor.text) })}>{t('dataAdmin.songs.lyricFillZh')}</StyledButton>
            <span style={mutedStyle}>{t('dataAdmin.songs.lyricHint')}</span>
          </div>
          <textarea style={{ ...textareaStyle, width: '100%', minHeight: 340, marginTop: 8, whiteSpace: 'pre-wrap' }} value={lyricEditor.text} onChange={(event) => setLyricEditor({ ...lyricEditor, text: event.target.value })} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <StyledButton onClick={() => setLyricEditor(null)}>{t('dataAdmin.songs.cancel')}</StyledButton>
            <StyledButton variant="primary" onClick={() => void saveLyricText()} disabled={busy}>{t('dataAdmin.songs.lyricSave')}</StyledButton>
          </div>
        </Modal>
      )}

      {importOpen && (
        <Modal title={t('dataAdmin.songs.import.title')} onClose={() => setImportOpen(false)} width={880}>
          <div style={toolbarStyle}>
            <input style={{ ...inputStyle, flex: 1 }} placeholder={t('dataAdmin.songs.import.searchPlaceholder')} value={keyword} onChange={(event) => setKeyword(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void doSearch(keyword); }} />
            <Select value={source} options={SOURCES} onChange={(value) => { setSource(value); if (keyword.trim()) void doSearch(keyword, value); }} style={{ width: 160 }} />
            <StyledButton variant="primary" onClick={() => void doSearch(keyword)} disabled={searching}>{t('dataAdmin.songs.import.search')}</StyledButton>
          </div>
          <div style={toolbarStyle}>
            <span style={mutedStyle}>{t('dataAdmin.songs.import.popularSingers')}:</span>
            {(HOT_SINGERS[courseId] ?? []).map((name) => (
              <StyledButton key={name} onClick={() => void doSearch(name)}>{name}</StyledButton>
            ))}
          </div>
          {searching ? <ProgressLine done={0} total={1} text={t('dataAdmin.songs.import.searching')} /> : null}
          {selectedSong ? (
            <div style={{ marginTop: 10 }}>
              <div style={toolbarStyle}>
                <StyledButton onClick={() => { setSelectedSong(null); setDetail(null); }}>← {t('dataAdmin.songs.import.back')}</StyledButton>
                <strong style={{ fontSize: 13 }}>{selectedSong.name} — {selectedSong.artist}</strong>
              </div>
              <div style={{ marginTop: 8 }}>
                <span style={mutedStyle}>{t('dataAdmin.songs.import.audioPreview')}:</span>
                {detail?.audioUrl ? <audio controls src={detail.audioUrl} style={{ width: '100%' }} /> : <div style={{ color: '#fa8c16', fontSize: 12 }}>{detail?.audioMsg || t('dataAdmin.songs.import.audioMissing')}</div>}
              </div>
              <div style={{ marginTop: 8 }}>
                <span style={mutedStyle}>{t('dataAdmin.songs.import.lyricsPreview')} ({detail?.lyricsSource || t('dataAdmin.songs.import.sourceNone')}):</span>
                <pre style={{ ...textareaStyle, maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{detail?.lyrics || t('dataAdmin.songs.import.noLyrics')}</pre>
              </div>
              <div style={toolbarStyle}>
                <Select value={importCategory} options={categories.map((value) => ({ value, label: value }))} onChange={setImportCategory} style={{ width: 180 }} />
                <StyledButton variant="primary" onClick={() => void importOnline()} disabled={busy || !detail}>{t('dataAdmin.songs.import.import')}</StyledButton>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 10, maxHeight: 320, overflow: 'auto' }}>
              {searchResults.length === 0 ? <div style={{ ...mutedStyle, padding: 20, textAlign: 'center' }}>{t('dataAdmin.songs.import.noResult')}</div> : searchResults.map((item) => (
                <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 6px', borderBottom: '1px solid rgba(128,128,128,.15)' }}>
                  <span style={{ fontSize: 13 }}>{item.name} <span style={mutedStyle}>— {item.artist}</span></span>
                  <StyledButton onClick={() => void previewSong(item)}>{t('dataAdmin.songs.import.preview')}</StyledButton>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </PageFrame>
  );
}
