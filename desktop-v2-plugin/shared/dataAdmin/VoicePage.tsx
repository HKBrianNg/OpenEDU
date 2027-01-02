import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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

/** slug 会被直接用作 mp3 文件名，必须限制长度，避免 Windows 路径过长导致生成失败。 */
const MAX_SLUG = 120;

/** 定宽列里的文本统一单行截断；完整内容由 title 提示。 */
const clippedStyle: CSSProperties = {
  display: 'block',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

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

/** 状态优先按音频目录里真实存在的 mp3 判断：旧 audio.json 的 index 行序与深层条目不对齐。 */
function voiceState(
  audioFiles: Set<string>,
  audio: Record<string, unknown>,
  index: number,
  part: VoiceEntry['part'],
  slug: string,
) {
  if (audioFiles.size > 0) {
    const fullSlug = part === 'content' ? `${slug}_content` : slug;
    return {
      zhOk: audioFiles.has(`${fullSlug}_zh.mp3`),
      enOk: audioFiles.has(`${fullSlug}_en.mp3`),
      yueOk: audioFiles.has(`${fullSlug}_yue.mp3`),
    };
  }
  const entries = asRecord(audio.entries);
  const byIndex = asRecord(entries[String(index)]);
  const read = (lang: VoiceLang) => {
    const key = `${lang}${part === 'content' ? '_content' : ''}_normal`;
    return asRecord(byIndex[key]).ok === true;
  };
  return { zhOk: read('zh'), enOk: read('en'), yueOk: read('yue') };
}

/** 文本字段可能是字符串（旧格式，中文）或 {zh, en} 对象（Books 新格式）。 */
function localized(value: unknown, lang: 'zh' | 'en'): string {
  if (typeof value === 'string') return lang === 'zh' ? value : '';
  const row = asRecord(value);
  return asString(row[lang] ?? (lang === 'zh' ? row.zhText : row.enText));
}

function buildVoiceEntries(result: unknown, project: string, chapterName: string): VoiceEntry[] {
  const payload = asRecord(result);
  const stem = asString(payload.stem);
  const audio = asRecord(payload.audio);
  const audioFiles = new Set(asArray(payload.audioFiles).map((value) => asString(value)).filter(Boolean));
  const content = payload.content;
  const entries: VoiceEntry[] = [];
  const usedSlugs = new Map<string, Set<string>>();
  /** slug 只能来自标题，且必须短到能当文件名；正文绝不能用整段文字去拼。 */
  const entrySlug = (zh: string, en: string, index: number, name: string) => {
    const base = slugify(en || zh) || `${stem}_${String(index + 1).padStart(3, '0')}`;
    const safe = base.slice(0, MAX_SLUG).replace(/-+$/g, '') || `${stem}_${String(index + 1).padStart(3, '0')}`;
    let seen = usedSlugs.get(name);
    if (!seen) {
      seen = new Set<string>();
      usedSlugs.set(name, seen);
    }
    if (!seen.has(safe)) {
      seen.add(safe);
      return safe;
    }
    for (let n = 2; ; n += 1) {
      const candidate = `${safe}-${n}`;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        return candidate;
      }
    }
  };
  /** 同一条目的标题与正文共用一个 slug，正文行只加 _content 后缀。 */
  const push = (index: number, part: VoiceEntry['part'], zh: string, en: string, name: string, slug: string, deep = false) => {
    const state = voiceState(audioFiles, audio, index, part, slug);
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
      ...(deep ? { deep: true } : {}),
    });
  };
  const pushItem = (item: unknown, index: number, name = chapterName) => {
    const row = asRecord(item);
    const titleZh = localized(row.title, 'zh') || asString(row.zh ?? row.name);
    const titleEn = localized(row.title, 'en') || asString(row.en);
    const bodyZh = localized(row.content, 'zh') || asString(row.zh_sentense ?? row.zhSentence);
    const bodyEn = localized(row.content, 'en') || asString(row.en_sentense ?? row.enSentence);
    if (!titleZh && !titleEn && !bodyZh && !bodyEn) return;
    const slug = entrySlug(titleZh, titleEn, index, `${stem}|${name}`);
    if (titleZh || titleEn) push(index, 'title', titleZh, titleEn, name, slug);
    if (bodyZh || bodyEn) push(index, 'content', bodyZh, bodyEn, name, slug);
  };
  if (Array.isArray(content)) {
    content.forEach((item, index) => pushItem(item, index));
    return entries;
  }
  // Books/<link>.json documents are objects with title/description/chapters[].
  const doc = asRecord(content);
  let index = 0;
  const docTitleZh = localized(doc.title, 'zh');
  const docTitleEn = localized(doc.title, 'en') || asString(doc.titleEn);
  const docSlug = entrySlug(docTitleZh, docTitleEn, index, `${stem}|${chapterName}`);
  push(index++, 'title', docTitleZh, docTitleEn, chapterName, docSlug);
  push(index++, 'content', localized(doc.description, 'zh'), localized(doc.description, 'en') || asString(doc.descriptionEn), chapterName, docSlug);
  asArray(doc.chapters).forEach((value) => {
    const chapter = asRecord(value);
    const chTitle = chapter.title;
    const chZh = localized(chTitle, 'zh') || asString(chapter.name);
    const chEn = localized(chTitle, 'en') || asString(chapter.en);
    const name = chZh || chEn || chapterName;
    // 章标题决定这一章说明与条目的音频名，例如 chapter-1---our-bodies_content_zh.mp3。
    const slug = entrySlug(chZh, chEn, index, `${stem}|${name}`);
    push(index++, 'title', chZh, chEn, name, slug);
    // 新结构把章节说明放在 title.content.{zh,en}，旧结构用 description / descriptionEn。
    const description = chapter.description ?? asRecord(chTitle).content;
    push(index++, 'content', localized(description, 'zh'), localized(description, 'en') || asString(chapter.descriptionEn), name, slug);
    asArray(chapter.content).forEach((item) => {
      pushItem(item, index, name);
      index += 1;
    });
  });
  // 新结构把章内细目拆到同目录的 <section>.json；后端 voice.load 用 sections 一并返回。
  // slug 由英文标题派生，与少年百科全书插件 audioSlug(node) 一致，生成后即可本地播放。
  asArray(payload.sections).forEach((sectionValue) => {
    const section = asRecord(sectionValue);
    const page = asRecord(section.content);
    const name = asString(section.chapter) || chapterName;
    const rows = [...asArray(page.chapters), ...asArray(page.sections), ...asArray(page.items)];
    rows.forEach((rowValue) => {
      const row = asRecord(rowValue);
      const title = asRecord(row.title);
      const titleZh = localized(title, 'zh');
      const titleEn = localized(title, 'en');
      const body = title.content ?? row.content;
      const bodyZh = localized(body, 'zh');
      const bodyEn = localized(body, 'en');
      // 没有英文标题就没有对应 mp3（插件 audioSlug 为空只走 TTS 兜底），不必列条目。
      if (!titleEn || (!titleZh && !bodyZh && !bodyEn)) return;
      const slug = entrySlug(titleZh, titleEn, index, `${stem}|${name}`);
      if (titleZh || titleEn) push(index, 'title', titleZh, titleEn, name, slug, true);
      if (bodyZh || bodyEn) push(index, 'content', bodyZh, bodyEn, name, slug, true);
      index += 1;
    });
  });
  return entries;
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadSeq = useRef(0);

  const fetchCloudVoices = useCallback(async () => {
    const voiceLocales: Record<VoiceLang, string> = { zh: 'zh-CN', en: 'en-US', yue: 'zh-HK' };
    const results = await Promise.all(LANGS.map((lang) => adminCall<unknown>(dataApi, 'voice', 'voices', { lang })));
    return LANGS.flatMap((lang, index) =>
      pickRows<unknown>(results[index], 'voices', 'items').map((item) => normalizeVoice(item, voiceLocales[lang])),
    );
  }, [dataApi]);

  const loadProject = useCallback(async (name: string, chapter = '') => {
    if (!name) return;
    const seq = ++loadSeq.current;
    setBusy(true);
    setError('');
    try {
      const isBooks = name === 'Books' || name.startsWith('Books/');
      const result = await adminCall<unknown>(dataApi, 'voice', 'load', isBooks ? { project: name } : { project: name, chapter });
      if (seq !== loadSeq.current) return;
      const payload = asRecord(result);
      const rawEntries = pickRows<unknown>(result, 'entries', 'items');
      const chapterRows = pickRows<unknown>(payload.chapters, 'chapters').map(asRecord);
      const dataChapters = pickRows<unknown>(asRecord(payload.data).chapters, 'chapters').map(asRecord);
      const chapterOptions = (chapterRows.length ? chapterRows : dataChapters).map((row) => ({
        name: asString(row.name),
        en: asString(row.en),
      }));
      const selected = chapterOptions.find((row) => row.name === chapter || row.en === chapter);
      // Books 项目的 data.json 里 books[] 记录书名，用它当目录页条目的章节名，而不是项目名。
      const bookLink = name.startsWith('Books/') ? name.slice('Books/'.length) : '';
      const bookRow = bookLink
        ? pickRows<unknown>(payload.data, 'books', 'chapters').map(asRecord).find((row) => asString(row.contentLink) === bookLink)
        : undefined;
      const bookName = asString(bookRow?.name) || (bookLink ? bookLink.replace(/\.json$/i, '') : name);
      const chapterName = isBooks ? bookName : (selected?.name ?? chapterOptions[0]?.name ?? chapter);
      const loaded = rawEntries.length
        ? rawEntries.map(normalizeEntry)
        : buildVoiceEntries(result, name, chapterName);
      setEntries(loaded);
      setChapters(isBooks
        ? [...new Set(loaded.map((entry) => entry.chapter))].map((value) => ({ name: value, en: '' }))
        : chapterOptions);
      setStatus(`${name}: ${loaded.length} ${t('dataAdmin.voice.itemUnit')}`);
    } catch (reason) {
      if (seq !== loadSeq.current) return;
      setError(`${t('dataAdmin.voice.loadFailed')}: ${errorMessage(reason)}`);
      setEntries([]);
      setChapters([]);
    } finally {
      if (seq === loadSeq.current) setBusy(false);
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
  // Books 章节筛选是前端本地过滤，不必重新加载后端内容。
  const loadChapter = isBooksProject ? '' : chapterFilter;
  useEffect(() => {
    setChecks({});
    if (!project) {
      setEntries([]);
      setChapters([]);
      return;
    }
    // 章节筛选只在切换项目时由 onChange 清空；这里统一发起唯一一次加载。
    void loadProject(project, loadChapter);
  }, [project, loadChapter, loadProject]);

  useEffect(() => () => {
    audioRef.current?.pause();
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

  /** 试听走后端 msedge-tts 即时合成，不依赖浏览器内置语音包。 */
  const preview = async (entry: VoiceEntry, lang: VoiceLang) => {
    const text = lang === 'en' ? entry.en : entry.zh;
    if (!text) {
      setStatus(t('dataAdmin.voice.noText'));
      return;
    }
    // 一次只合成一段：并行 Edge TTS 连接容易互相挤掉，导致 turn.end 前断流。
    if (previewing) return;
    const key = `${entry.id}:${lang}`;
    const clearKey = () => setPreviewing((current) => (current === key ? '' : current));
    setError('');
    setPreviewing(key);
    try {
      const result = await adminCall<unknown>(dataApi, 'voice', 'preview', {
        text,
        lang,
        voice: selectedVoices[lang],
      });
      const audio = asString(asRecord(result).audio);
      if (!audio) throw new Error('emptyAudio');
      const player = audioRef.current ?? new Audio();
      audioRef.current = player;
      player.pause();
      player.src = `data:audio/mpeg;base64,${audio}`;
      player.onended = () => undefined;
      player.onerror = () => { clearKey(); setError(t('dataAdmin.voice.previewFailed')); };
      await player.play();
      // play() 成功即代表开始播放，释放按钮；播放很长时不该一直锁住所有试听。
      clearKey();
    } catch (reason) {
      setPreviewing('');
      const detail = errorMessage(reason).replace(/^Error invoking remote method '[^']*':\s*/, '');
      setError(`${t('dataAdmin.voice.previewFailed')}: ${detail}`);
    }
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
        deep: entry.deep,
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
        const data = asRecord(payload.data);
        generated += asNumber(payload.generated ?? data.generated);
        skipped += asNumber(payload.skipped ?? data.skipped);
        for (const row of asArray(payload.failures ?? data.failures)) {
          failures.push(`${group.lang}: ${asString(row)}`);
        }
      } catch (reason) {
        failures.push(`${group.lang}: ${errorMessage(reason)}`);
      }
      completed += group.tasks.length;
      setProgress({ done: completed, total });
    }
    // loadProject 会清空 error/status，所以生成结果要等它刷新完再显示。
    await loadProject(project, isBooksProject ? '' : chapterFilter);
    setStatus(`${t('dataAdmin.voice.generateDone')} (+${generated}, ${t('dataAdmin.voice.skipped')} ${skipped})`);
    if (failures.length > 0) {
      setError(`${t('dataAdmin.voice.generateFailed')}: ${failures.join('；')}`);
    }
    setGenerating(false);
  };

  const columns: Array<{ key: string; title: string; width?: number; render: (entry: VoiceEntry) => ReactNode }> = [
    { key: 'chapter', title: t('dataAdmin.voice.chapter'), width: 120, render: (entry) => <span title={entry.chapter} style={clippedStyle}>{entry.chapter}</span> },
    { key: 'part', title: t('dataAdmin.voice.type'), width: 60, render: (entry) => <StatusTag color={entry.part === 'content' ? '#722ed1' : '#999'}>{entry.part === 'content' ? t('dataAdmin.voice.partContent') : t('dataAdmin.voice.partTitle')}</StatusTag> },
    { key: 'slug', title: 'slug', width: 150, render: (entry) => <span title={entry.slug} style={{ ...mutedStyle, ...clippedStyle }}>{entry.slug}</span> },
    {
      key: 'zh',
      title: t('dataAdmin.voice.zh'),
      width: 240,
      render: (entry) => (
        <span style={{ display: 'flex', gap: 4, alignItems: 'center', width: '100%', minWidth: 0 }}>
          <span title={entry.zh} style={{ ...clippedStyle, flex: '1 1 0' }}>{entry.zh || t('dataAdmin.voice.none')}</span>
          {entry.zh ? (
            <>
              <StyledButton title={t('dataAdmin.voice.previewZh')} onClick={() => void preview(entry, 'zh')} disabled={Boolean(previewing)}>🔊</StyledButton>
              <StyledButton title={t('dataAdmin.voice.previewYue')} onClick={() => void preview(entry, 'yue')} disabled={Boolean(previewing)}>🔊粤</StyledButton>
            </>
          ) : null}
        </span>
      ),
    },
    {
      key: 'en',
      title: t('dataAdmin.voice.en'),
      width: 210,
      render: (entry) => (
        <span style={{ display: 'flex', gap: 4, alignItems: 'center', width: '100%', minWidth: 0 }}>
          <span title={entry.en} style={{ ...clippedStyle, flex: '1 1 0' }}>{entry.en || t('dataAdmin.voice.none')}</span>
          {entry.en ? <StyledButton title={t('dataAdmin.voice.previewEn')} onClick={() => void preview(entry, 'en')} disabled={Boolean(previewing)}>🔊</StyledButton> : null}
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
        <Select value={project} options={[{ value: '', label: '—' }, ...projects.map((item) => ({ value: item.name, label: item.label || item.name }))]} onChange={(value) => { setProject(value); setChapterFilter(''); }} style={{ width: 180 }} />
        <Select value={chapterFilter} options={[{ value: '', label: t('dataAdmin.voice.allChapters') }, ...chapters.map((chapter) => ({ value: chapter.name, label: chapter.en ? `${chapter.name} / ${chapter.en}` : chapter.name }))]} onChange={setChapterFilter} style={{ width: 220 }} />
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
      <DataTable columns={columns} rows={filteredEntries} rowKey={(entry) => entry.id} empty={t('dataAdmin.voice.noProjects')} fixedLayout />
      <div style={{ fontSize: 12, flexShrink: 0 }}>
        <Field label={t('dataAdmin.voice.status')}><input style={inputStyle} readOnly value={status || t('dataAdmin.voice.ready')} /></Field>
      </div>
    </PageFrame>
  );
}
