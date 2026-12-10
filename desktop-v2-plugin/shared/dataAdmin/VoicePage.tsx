import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AdminPageProps, CloudVoice, VoiceChapter, VoiceEntry, VoiceLang, VoiceProject, VoiceTask } from './adminTypes';
import { adminCall, asArray, asBool, asNumber, asRecord, asString, errorMessage, pickRows, pickText } from './adminApi';
import { StyledButton, StatusTag } from './ui';
import { DataTable, Field, PageFrame, ProgressLine, Select, SelectAllButton, inputStyle, mutedStyle, toolbarStyle } from './uiAdmin';

const DEFAULT_VOICES: Record<VoiceLang, string> = {
  zh: 'zh-CN-XiaoxiaoNeural',
  en: 'en-US-JennyNeural',
  yue: 'zh-HK-HiuMaanNeural',
};
const LANGS: VoiceLang[] = ['zh', 'en', 'yue'];

function normalizeEntry(value: unknown): VoiceEntry {
  const row = asRecord(value);
  const part = asString(row.part) === 'content' ? 'content' : 'title';
  const index = asNumber(row.index);
  return {
    id: asString(row.id ?? `${asString(row.stem)}_${index}${part === 'content' ? '_content' : ''}`),
    stem: asString(row.stem),
    index,
    chapter: asString(row.chapter),
    part,
    slug: asString(row.slug ?? `${asString(row.stem)}_${index}`),
    zh: asString(row.zh ?? row.zhText),
    en: asString(row.en ?? row.enText),
    zhOk: asBool(row.zhOk),
    enOk: asBool(row.enOk),
    yueOk: asBool(row.yueOk),
  };
}

function normalizeVoice(value: unknown, locale = ''): CloudVoice {
  if (typeof value === 'string') {
    const shortName = value.trim();
    return {
      shortName,
      gender: '',
      locale: locale || inferVoiceLocale(shortName),
    };
  }
  const row = asRecord(value);
  const shortName = asString(row.shortName ?? row.name ?? row.voiceURI);
  return {
    shortName,
    gender: asString(row.gender),
    locale: asString(row.locale ?? row.lang) || locale || inferVoiceLocale(shortName),
  };
}

function inferVoiceLocale(shortName: string): string {
  if (shortName.startsWith('zh-HK')) return 'zh-HK';
  if (shortName.startsWith('zh-CN')) return 'zh-CN';
  if (shortName.startsWith('en')) return 'en-US';
  return '';
}

/** Mirrors the legacy desktop voice admin slug rules so audio file names stay compatible. */
function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/^-+|-+$/g, '');
}

function voiceState(audio: Record<string, unknown>, index: number, part: VoiceEntry['part']) {
  const entries = asRecord(audio.entries);
  const byIndex = asRecord(entries[String(index)]);
  const read = (lang: VoiceLang) => {
    const key = `${lang}${part === 'content' ? '_content' : ''}_normal`;
    return asRecord(byIndex[key]).ok === true;
  };
  return { zhOk: read('zh'), enOk: read('en'), yueOk: read('yue') };
}

function buildVoiceEntries(result: unknown, project: string, chapterName: string): VoiceEntry[] {
  const payload = asRecord(result);
  const stem = asString(payload.stem);
  const audio = asRecord(payload.audio);
  const content = payload.content;
  const entries: VoiceEntry[] = [];
  const usedSlugs = new Map<string, Set<string>>();
  const uniqueSlug = (base: string, key: string) => {
    let seen = usedSlugs.get(key);
    if (!seen) {
      seen = new Set<string>();
      usedSlugs.set(key, seen);
    }
    if (!seen.has(base)) {
      seen.add(base);
      return base;
    }
    for (let n = 2; ; n += 1) {
      const candidate = `${base}-${n}`;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        return candidate;
      }
    }
  };
  const push = (index: number, part: VoiceEntry['part'], zh: string, en: string, name = chapterName) => {
    const base = slugify(en || zh) || `${stem}_${String(index + 1).padStart(3, '0')}`;
    const slug = uniqueSlug(base, `${stem}|${name}`);
    const state = voiceState(audio, index, part);
    entries.push({
      id: `${stem}_${index}${part === 'content' ? '_content' : ''}`,
      stem,
      index,
      chapter: name,
      part,
      slug: part === 'content' ? `${slug}_content` : slug,
      zh,
      en,
      ...state,
    });
  };
  const pushItem = (item: unknown, index: number, name = chapterName) => {
    const row = asRecord(item);
    const title = asRecord(row.title);
    const body = asRecord(row.content);
    const titleZh = asString(title.zh ?? row.zh ?? row.name);
    const titleEn = asString(title.en ?? row.en);
    const bodyZh = asString(body.zh ?? row.zh_sentense ?? row.zhSentence);
    const bodyEn = asString(body.en ?? row.en_sentense ?? row.enSentence);
    if (titleZh || titleEn) push(index, 'title', titleZh, titleEn, name);
    if (bodyZh || bodyEn) push(index, 'content', bodyZh, bodyEn, name);
  };
  if (Array.isArray(content)) {
    content.forEach((item, index) => pushItem(item, index));
    return entries;
  }
  // Books/<link>.json documents are objects with title/description/chapters[].
  const doc = asRecord(content);
  let index = 0;
  push(index++, 'title', asString(doc.title), asString(doc.titleEn));
  push(index++, 'content', asString(doc.description), asString(doc.descriptionEn));
  asArray(doc.chapters).forEach((value) => {
    const chapter = asRecord(value);
    const title = asRecord(chapter.title);
    const name = asString(title.zh ?? chapter.name ?? chapter.title) || chapterName;
    push(index++, 'title', asString(title.zh ?? chapter.name ?? chapter.title), asString(title.en ?? chapter.en), name);
    push(index++, 'content', asString(chapter.description), asString(chapter.descriptionEn), name);
    asArray(chapter.content).forEach((item) => {
      pushItem(item, index, name);
      index += 1;
    });
  });
  return entries;
}

function browserVoice(lang: VoiceLang, preferred: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const wantedLang = lang === 'yue' ? 'zh-HK' : lang === 'zh' ? 'zh-CN' : 'en';
  return voices.find((voice) => voice.voiceURI === preferred)
    ?? voices.find((voice) => voice.name === preferred)
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(wantedLang.toLowerCase()))
    ?? null;
}

export function VoicePage({ dataApi, t }: AdminPageProps) {
  const [projects, setProjects] = useState<VoiceProject[]>([]);
  const [project, setProject] = useState('');
  const [chapters, setChapters] = useState<VoiceChapter[]>([]);
  const [entries, setEntries] = useState<VoiceEntry[]>([]);
  const [chapterFilter, setChapterFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [checks, setChecks] = useState<Record<string, Record<VoiceLang, boolean>>>({});
  const [cloudVoices, setCloudVoices] = useState<CloudVoice[]>([]);
  const [selectedVoices, setSelectedVoices] = useState<Record<VoiceLang, string>>(DEFAULT_VOICES);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [previewing, setPreviewing] = useState('');
  const speakingRef = useRef(false);

  const fetchCloudVoices = useCallback(async () => {
    const voiceLocales: Record<VoiceLang, string> = { zh: 'zh-CN', en: 'en-US', yue: 'zh-HK' };
    const results = await Promise.all(LANGS.map((lang) => adminCall<unknown>(dataApi, 'voice', 'voices', { lang })));
    return LANGS.flatMap((lang, index) =>
      pickRows<unknown>(results[index], 'voices', 'items').map((item) => normalizeVoice(item, voiceLocales[lang])),
    );
  }, [dataApi]);

  const loadProject = useCallback(async (name: string, chapter = '') => {
    if (!name) return;
    setBusy(true);
    setError('');
    try {
      const isBooks = name === 'Books' || name.startsWith('Books/');
      const result = await adminCall<unknown>(dataApi, 'voice', 'load', isBooks ? { project: name } : { project: name, chapter });
      const payload = asRecord(result);
      const rawEntries = pickRows<unknown>(result, 'entries', 'items');
      const chapterRows = pickRows<unknown>(payload.chapters, 'chapters').map(asRecord);
      const dataChapters = pickRows<unknown>(asRecord(payload.data).chapters, 'chapters').map(asRecord);
      const chapterOptions = (chapterRows.length ? chapterRows : dataChapters).map((row) => ({
        name: asString(row.name),
        en: asString(row.en),
      }));
      const selected = chapterOptions.find((row) => row.name === chapter || row.en === chapter);
      const chapterName = isBooks ? name : (selected?.name ?? chapterOptions[0]?.name ?? chapter);
      const loaded = rawEntries.length
        ? rawEntries.map(normalizeEntry)
        : buildVoiceEntries(result, name, chapterName);
      setEntries(loaded);
      setChapters(isBooks
        ? [...new Set(loaded.map((entry) => entry.chapter))].map((value) => ({ name: value, en: '' }))
        : chapterOptions);
      setStatus(`${name}: ${loaded.length} ${t('dataAdmin.voice.itemUnit')}`);
    } catch (reason) {
      setError(`${t('dataAdmin.voice.loadFailed')}: ${errorMessage(reason)}`);
      setEntries([]);
    } finally {
      setBusy(false);
    }
  }, [dataApi, t]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      setBusy(true);
      try {
        const [projectResult, voices] = await Promise.all([
          adminCall<unknown>(dataApi, 'voice', 'projects'),
          fetchCloudVoices(),
        ]);
        if (!alive) return;
        const list = pickRows<unknown>(projectResult, 'projects', 'items').map((item) => {
          const row = asRecord(item);
          return { name: asString(row.name ?? row.id), label: asString(row.label ?? row.name) };
        });
        setProjects(list);
        setCloudVoices(voices);
        if (list.length > 0) {
          setProject(list[0].name);
        } else {
          setStatus(t('dataAdmin.voice.noProjects'));
        }
      } catch (reason) {
        if (alive) setError(`${t('dataAdmin.voice.loadFailed')}: ${errorMessage(reason)}`);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => { alive = false; };
  }, [dataApi, fetchCloudVoices, t]);

  const isBooksProject = project === 'Books' || project.startsWith('Books/');
  useEffect(() => {
    if (!project) return;
    setChecks({});
    void loadProject(project, isBooksProject ? '' : chapterFilter);
  }, [project, chapterFilter, isBooksProject, loadProject]);

  useEffect(() => () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
  }, []);

  const filteredEntries = useMemo(() => {
    let list = entries;
    if (chapterFilter) list = list.filter((entry) => entry.chapter === chapterFilter);
    if (statusFilter !== 'all') {
      list = list.filter((entry) => {
        const done = entry.zhOk && entry.enOk;
        const none = !entry.zhOk && !entry.enOk;
        if (statusFilter === 'done') return done;
        if (statusFilter === 'pending') return none;
        return !done && !none;
      });
    }
    return list;
  }, [entries, chapterFilter, statusFilter]);

  const voiceOptions = useMemo(() => {
    const byLang: Record<VoiceLang, { value: string; label: string }[]> = { zh: [], en: [], yue: [] };
    for (const voice of cloudVoices) {
      const lang: VoiceLang | null = voice.locale.startsWith('zh-HK') ? 'yue' : voice.locale.startsWith('zh-CN') ? 'zh' : voice.locale.startsWith('en') ? 'en' : null;
      if (lang) byLang[lang].push({ value: voice.shortName, label: `${voice.shortName} ${voice.gender === 'Female' ? '♀' : '♂'}` });
    }
    return byLang;
  }, [cloudVoices]);

  const toggleCheck = (id: string, lang: VoiceLang) => {
    setChecks((prev) => {
      const current = prev[id] ?? { zh: false, en: false, yue: false };
      return { ...prev, [id]: { ...current, [lang]: !current[lang] } };
    });
  };

  const setAllChecks = (value: boolean) => {
    const next: Record<string, Record<VoiceLang, boolean>> = {};
    for (const entry of filteredEntries) {
      next[entry.id] = {
        zh: value && Boolean(entry.zh),
        en: value && Boolean(entry.en),
        yue: value && Boolean(entry.zh),
      };
    }
    setChecks(next);
  };

  const setAllForLang = (lang: VoiceLang) => {
    const eligible = filteredEntries.filter((entry) => (lang === 'en' ? Boolean(entry.en) : Boolean(entry.zh)));
    const checked = eligible.filter((entry) => checks[entry.id]?.[lang]).length;
    const value = checked * 2 <= eligible.length;
    setChecks((prev) => {
      const next = { ...prev };
      for (const entry of eligible) next[entry.id] = { ...(next[entry.id] ?? { zh: false, en: false, yue: false }), [lang]: value };
      return next;
    });
  };

  const preview = (entry: VoiceEntry, lang: VoiceLang) => {
    const text = lang === 'en' ? entry.en : entry.zh;
    if (!text) {
      setStatus(t('dataAdmin.voice.noText'));
      return;
    }
    if (!window.speechSynthesis) {
      setError(`${t('dataAdmin.voice.previewFailed')}: browser speechSynthesis unavailable`);
      return;
    }
    const voice = browserVoice(lang, selectedVoices[lang]);
    if (!voice) {
      setError(`${t('dataAdmin.voice.previewFailed')}: no ${lang} voice installed in this browser`);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang || (lang === 'yue' ? 'zh-HK' : lang === 'zh' ? 'zh-CN' : 'en-US');
    setPreviewing(`${entry.id}:${lang}`);
    speakingRef.current = true;
    utterance.onend = () => { speakingRef.current = false; setPreviewing(''); };
    utterance.onerror = () => { speakingRef.current = false; setPreviewing(''); setError(t('dataAdmin.voice.previewFailed')); };
    window.speechSynthesis.speak(utterance);
  };

  const refreshVoices = async () => {
    setStatus(t('dataAdmin.voice.refreshingVoices'));
    try {
      const voices = await fetchCloudVoices();
      setCloudVoices(voices);
      setStatus(`${t('dataAdmin.voice.voicesRefreshed')} (zh ${voices.filter((v) => v.locale.startsWith('zh-CN')).length} / yue ${voices.filter((v) => v.locale.startsWith('zh-HK')).length} / en ${voices.filter((v) => v.locale.startsWith('en')).length})`);
    } catch (reason) {
      setError(`${t('dataAdmin.voice.loadFailed')}: ${errorMessage(reason)}`);
    }
  };

  const cancelGeneration = async () => {
    try {
      await adminCall(dataApi, 'voice', 'cancel');
      setStatus(t('dataAdmin.voice.cancelling'));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const generate = async () => {
    const eligible = (entry: VoiceEntry, lang: VoiceLang) =>
      Boolean(checks[entry.id]?.[lang]) && Boolean(lang === 'en' ? entry.en : entry.zh);
    const groups = LANGS.map((lang) => ({
      lang,
      tasks: filteredEntries.filter((entry) => eligible(entry, lang)).map((entry): VoiceTask => ({
        stem: entry.stem,
        index: entry.index,
        part: entry.part,
        slug: entry.slug,
        zh: entry.zh,
        en: entry.en,
        genZh: lang === 'zh',
        genEn: lang === 'en',
        genYue: lang === 'yue',
      })),
    })).filter((group) => group.tasks.length > 0);
    const total = groups.reduce((sum, group) => sum + group.tasks.length, 0);
    if (total === 0) {
      setStatus(t('dataAdmin.voice.noTasks'));
      return;
    }
    setGenerating(true);
    setProgress({ done: 0, total });
    setError('');
    let completed = 0;
    let generated = 0;
    let skipped = 0;
    const failures: string[] = [];
    for (const group of groups) {
      try {
        const result = await adminCall<unknown>(dataApi, 'voice', 'generate', {
          project,
          chapter: isBooksProject ? '' : chapterFilter,
          lang: group.lang,
          voice: selectedVoices[group.lang],
          entries: group.tasks,
          tasks: group.tasks,
          force,
        });
        const payload = asRecord(result);
        generated += asNumber(payload.generated ?? asRecord(payload.data).generated);
        skipped += asNumber(payload.skipped ?? asRecord(payload.data).skipped);
      } catch (reason) {
        failures.push(`${group.lang}: ${errorMessage(reason)}`);
      }
      completed += group.tasks.length;
      setProgress({ done: completed, total });
    }
    if (failures.length > 0) {
      setError(`${t('dataAdmin.voice.generateFailed')}: ${failures.join('；')}`);
    } else {
      setStatus(`${t('dataAdmin.voice.generateDone')} (+${generated}, ${t('dataAdmin.voice.skipped')} ${skipped})`);
    }
    await loadProject(project, isBooksProject ? '' : chapterFilter);
    setGenerating(false);
  };

  const columns: Array<{ key: string; title: string; width?: number; render: (entry: VoiceEntry) => ReactNode }> = [
    { key: 'chapter', title: t('dataAdmin.voice.chapter'), width: 110, render: (entry) => entry.chapter },
    { key: 'part', title: t('dataAdmin.voice.type'), width: 60, render: (entry) => <StatusTag color={entry.part === 'content' ? '#722ed1' : '#999'}>{entry.part === 'content' ? t('dataAdmin.voice.partContent') : t('dataAdmin.voice.partTitle')}</StatusTag> },
    { key: 'slug', title: 'slug', width: 140, render: (entry) => <span title={entry.slug} style={mutedStyle}>{entry.slug}</span> },
    {
      key: 'zh',
      title: t('dataAdmin.voice.zh'),
      width: 260,
      render: (entry) => (
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', maxWidth: '100%' }}>
          <span title={entry.zh} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.zh || t('dataAdmin.voice.none')}</span>
          {entry.zh ? (
            <>
              <StyledButton title={t('dataAdmin.voice.previewZh')} onClick={() => preview(entry, 'zh')} disabled={previewing === `${entry.id}:zh`}>🔊</StyledButton>
              <StyledButton title={t('dataAdmin.voice.previewYue')} onClick={() => preview(entry, 'yue')} disabled={previewing === `${entry.id}:yue`}>🔊粤</StyledButton>
            </>
          ) : null}
        </span>
      ),
    },
    {
      key: 'en',
      title: t('dataAdmin.voice.en'),
      width: 240,
      render: (entry) => (
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', maxWidth: '100%' }}>
          <span title={entry.en} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.en || t('dataAdmin.voice.none')}</span>
          {entry.en ? <StyledButton title={t('dataAdmin.voice.previewEn')} onClick={() => preview(entry, 'en')} disabled={previewing === `${entry.id}:en`}>🔊</StyledButton> : null}
        </span>
      ),
    },
    ...LANGS.map((lang) => ({
      key: `check-${lang}`,
      title: t(`dataAdmin.voice.gen${lang === 'yue' ? 'Yue' : lang === 'zh' ? 'Zh' : 'En'}`),
      width: 60,
      render: (entry: VoiceEntry) => (
        <span style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
          <input type="checkbox" aria-label={`${t(`dataAdmin.voice.gen${lang === 'yue' ? 'Yue' : lang === 'zh' ? 'Zh' : 'En'}`)} ${entry.slug}`} checked={Boolean(checks[entry.id]?.[lang])} disabled={generating || (lang === 'en' ? !entry.en : !entry.zh)} onChange={() => toggleCheck(entry.id, lang)} />
          {lang === 'yue' && entry.yueOk ? <StatusTag color="#52c41a">✓</StatusTag> : null}
        </span>
      ),
    })),
    {
      key: 'state',
      title: t('dataAdmin.voice.status'),
      width: 80,
      render: (entry) => <StatusTag color={entry.zhOk && entry.enOk ? '#52c41a' : entry.zhOk || entry.enOk ? '#fa8c16' : '#999'}>{entry.zhOk && entry.enOk ? t('dataAdmin.voice.stDone') : entry.zhOk || entry.enOk ? t('dataAdmin.voice.stPartial') : t('dataAdmin.voice.stPending')}</StatusTag>,
    },
  ];

  return (
    <PageFrame status={status} error={error}>
      <div style={toolbarStyle}>
        <strong style={{ fontSize: 13 }}>{t('dataAdmin.voice.project')}:</strong>
        <Select value={project} options={[{ value: '', label: '—' }, ...projects.map((item) => ({ value: item.name, label: item.label || item.name }))]} onChange={(value) => { setProject(value); void loadProject(value); }} style={{ width: 180 }} />
        <Select value={chapterFilter} options={[{ value: '', label: t('dataAdmin.voice.allChapters') }, ...chapters.map((chapter) => ({ value: chapter.name, label: `${chapter.name} / ${chapter.en}` }))]} onChange={setChapterFilter} style={{ width: 220 }} />
        <Select value={statusFilter} options={[{ value: 'all', label: t('dataAdmin.voice.filterAll') }, { value: 'pending', label: t('dataAdmin.voice.filterPending') }, { value: 'partial', label: t('dataAdmin.voice.filterPartial') }, { value: 'done', label: t('dataAdmin.voice.filterDone') }]} onChange={setStatusFilter} style={{ width: 120 }} />
        <StyledButton onClick={() => void refreshVoices()} disabled={busy}>🎛 {t('dataAdmin.voice.refreshVoices')}</StyledButton>
      </div>
      <div style={toolbarStyle}>
        {(Object.keys(DEFAULT_VOICES) as VoiceLang[]).map((lang) => (
          <span key={lang} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={mutedStyle}>{t(`dataAdmin.voice.${lang}Voice`)}:</span>
            <Select
              value={selectedVoices[lang]}
              options={voiceOptions[lang].length ? voiceOptions[lang] : [{ value: DEFAULT_VOICES[lang], label: DEFAULT_VOICES[lang] }]}
              onChange={(value) => setSelectedVoices((prev) => ({ ...prev, [lang]: value }))}
              style={{ width: 180 }}
            />
          </span>
        ))}
      </div>
      <div style={toolbarStyle}>
        <StyledButton onClick={() => setAllChecks(true)} disabled={busy}>{t('dataAdmin.voice.selectAll')}</StyledButton>
        <StyledButton onClick={() => setAllChecks(false)} disabled={busy}>{t('dataAdmin.voice.deselectAll')}</StyledButton>
        {LANGS.map((lang) => <StyledButton key={lang} onClick={() => setAllForLang(lang)} disabled={busy}>{t(`dataAdmin.voice.checkAll${lang === 'yue' ? 'Yue' : lang === 'zh' ? 'Zh' : 'En'}`)}</StyledButton>)}
        <SelectAllButton label={t('dataAdmin.voice.force')} checked={force} onChange={setForce} />
        <StyledButton variant="primary" onClick={() => void generate()} disabled={busy || generating}>🎙 {t('dataAdmin.voice.generate')}</StyledButton>
        {generating ? <StyledButton onClick={() => void cancelGeneration()}>{t('dataAdmin.voice.cancel')}</StyledButton> : null}
      </div>
      {generating && <ProgressLine done={progress.done} total={progress.total} text={t('dataAdmin.voice.generating')} />}
      <div style={mutedStyle}>{t('dataAdmin.voice.noProgressNote')}</div>
      <div style={mutedStyle}>{t('dataAdmin.voice.capabilityNote')}</div>
      <DataTable columns={columns} rows={filteredEntries} rowKey={(entry) => entry.id} empty={t('dataAdmin.voice.noProjects')} />
      <div style={{ fontSize: 12, flexShrink: 0 }}>
        <Field label={t('dataAdmin.voice.status')}><input style={inputStyle} readOnly value={status || t('dataAdmin.voice.ready')} /></Field>
      </div>
    </PageFrame>
  );
}
