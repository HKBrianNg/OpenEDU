import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentApi } from '../../../shared/pluginTypes';
import {
  audioUrlFor,
  buildRowIndexes,
  buildVoiceEntries,
  COURSE_ID,
  displayText,
  entryAt,
  imageCandidates,
  imageUrls,
  loadAudioMeta,
  normalizeEnglishSongsContent,
  resolveBookContent,
  usesChapterPicker,
  usesChineseLesson1,
  usesProvidedAudio,
  withCacheBust,
} from './bookContent';
import {
  buildKindergartenBookHtml,
  fetchAsDataUrl,
  type AudioSet,
  type ExportChapter,
  type ExportItem,
  type ReadText,
} from './bookHtml';
import { chapterTheme, type ChapterTheme } from './chapterTheme';
import { safeJsonFetch } from './fetchJson';
import type { Translate } from './i18n';
import { speak, speechSupported, stopAllSpeech, type SpeakHandle, type SpeechLang } from './speech';
import type { BookContent, BookIndex, BookInfo, ChapterRowIndexes, VoiceEntry } from './types';
import { EmptyHint, ImageRow, Loading, SheetModal, SpeakText, StyledButton, multilineStyle } from './ui';

type SpeakReadProps = {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  canSpeak: boolean;
  onToggle: () => void;
};

/** 标题本身为空时只显示占位文字（Chapter N / —），不显示朗读图标 */
function hasTitleText(title?: { zh?: string; en?: string }): boolean {
  return Boolean(String(title?.zh ?? '').trim() || String(title?.en ?? '').trim());
}

function ChapterPicker({
  content,
  onSelect,
  imageUrl,
  t,
}: {
  content: BookContent;
  onSelect: (index: number) => void;
  imageUrl: (link: string) => string[];
  t: Translate;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const chapters = content.chapters || [];

  return (
    <div style={{ padding: '8px 0 24px' }}>
      {chapters.length === 0 && <EmptyHint text={t('books.kindergarten.noContent')} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: 18 }}>
        {chapters.map((chapter, i) => {
          const theme = chapterTheme(chapter.title?.zh || `chapter-${i}`, i);
          const cover = imageUrls(chapter.imageLink)[0];
          const urls = cover ? imageUrl(cover) : [];
          const isHover = hovered === i;
          return (
            <div
              role="button"
              tabIndex={0}
              key={i}
              onClick={() => onSelect(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(i);
                }
              }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              style={{
                borderRadius: 20,
                padding: '18px 16px',
                cursor: 'pointer',
                background: `linear-gradient(160deg, ${theme.soft} 0%, #ffffff 72%)`,
                boxShadow: isHover ? `0 12px 26px ${theme.color}33` : '0 4px 14px rgba(0, 0, 0, 0.06)',
                transform: isHover ? 'translateY(-4px)' : 'none',
                transition: 'transform 0.18s ease, box-shadow 0.18s ease',
                outline: 'none',
              }}
            >
              <div
                style={{
                  height: 140,
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: theme.soft,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 12,
                }}
              >
                {urls.length ? (
                  <ImageRow links={[cover!]} width={220} urlsFor={() => urls} />
                ) : (
                  <span style={{ fontSize: 48, lineHeight: 1 }}>{theme.icon}</span>
                )}
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: theme.color, marginBottom: 2 }}>
                {chapter.title?.en || chapter.title?.zh || `Chapter ${i + 1}`}
              </div>
              <div style={{ fontSize: 12, color: '#9aa0a6' }}>{chapter.title?.zh || ''}</div>
              <div style={{ marginTop: 10, fontSize: 12, color: '#888' }}>
                📖 {(chapter.content || []).length}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChapterContentModal({
  open,
  chapter,
  chapterIndex,
  theme,
  imageUrl,
  readProps,
  voiceEntryAt,
  rowIndexes,
  zhReadMode,
  onToggleZhReadMode,
  onClose,
  t,
}: {
  open: boolean;
  chapter?: import('./types').ContentChapter;
  chapterIndex: number;
  theme: ChapterTheme;
  imageUrl: (link: string) => string[];
  readProps: (key: string, text: string, lang: SpeechLang, entry?: VoiceEntry, allowSpeak?: boolean) => SpeakReadProps;
  voiceEntryAt: (index: number | undefined, part: 'title' | 'content') => VoiceEntry | undefined;
  rowIndexes: ChapterRowIndexes | null;
  zhReadMode: 'zh' | 'yue';
  onToggleZhReadMode: () => void;
  onClose: () => void;
  t: Translate;
}) {
  if (!chapter) return null;

  const chapterRow = rowIndexes?.chapters[chapterIndex];
  const chapterTitleEntry = voiceEntryAt(chapterRow?.top, 'title');
  const chapterContentEntry = voiceEntryAt(chapterRow?.top, 'content');
  const chapterTitleEn = chapter.title?.en || chapter.title?.zh || `Chapter ${chapterIndex + 1}`;
  const prefix = `modal-${chapterIndex}`;

  return (
    <SheetModal open={open} onClose={onClose}>
      <div style={{ maxHeight: '78vh', overflowY: 'auto' }}>
        <div
          style={{
            background: theme.soft,
            padding: '14px 24px 12px',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: theme.color, fontWeight: 600, marginBottom: 4 }}>
              {chapterIndex + 1}
            </div>
            <SpeakText
              {...readProps(`${prefix}-chapter-title`, chapterTitleEn, 'en-US', chapterTitleEntry, hasTitleText(chapter.title))}
              t={t}
              style={{ fontSize: 20, fontWeight: 700, color: '#222' }}
            />
            {chapter.title?.zh && chapter.title?.en && (
              <SpeakText
                {...readProps(`${prefix}-chapter-title-zh`, chapter.title.zh, 'zh-CN', chapterTitleEntry)}
                t={t}
                style={{ fontSize: 12, color: '#888' }}
              />
            )}
          </div>
          <button
            type="button"
            onClick={onToggleZhReadMode}
            style={{
              padding: '6px 16px',
              fontSize: 13,
              borderRadius: 99,
              border: zhReadMode === 'yue' ? '1px solid #d3adf9' : '1px solid #e0e0e0',
              background: zhReadMode === 'yue' ? '#f9f0ff' : '#fff',
              color: zhReadMode === 'yue' ? '#722ed1' : theme.color,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
            title={t('books.kindergarten.zhReadTip')}
          >
            🎙 {zhReadMode === 'yue' ? t('books.kindergarten.zhReadYue') : t('books.kindergarten.zhReadNormal')}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0, padding: '14px 24px 20px' }}>
            {chapter.descriptionEn && (
              <SpeakText
                {...readProps(`${prefix}-chapter-desc-en`, displayText(chapter.descriptionEn), 'en-US', chapterContentEntry)}
                t={t}
                style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
              />
            )}
            {chapter.description && (
              <SpeakText
                {...readProps(`${prefix}-chapter-desc`, displayText(chapter.description), 'zh-CN', chapterContentEntry)}
                t={t}
                style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
              />
            )}
            {(chapter.content || []).map((item, ii) => {
              const zh = displayText(item.content?.zh);
              const en = displayText(item.content?.en);
              const itemRow = rowIndexes?.chapters[chapterIndex]?.items[ii];
              const itemTitleEntry = voiceEntryAt(itemRow, 'title');
              const itemContentEntry = voiceEntryAt(itemRow, 'content');
              const itemTitleEn = item.title?.en || item.title?.zh || '—';
              return (
                <div
                  key={ii}
                  style={{ padding: '14px 0', borderTop: ii === 0 ? '1px solid #f0f0f0' : undefined }}
                >
                  <SpeakText
                    {...readProps(`${prefix}-${ii}-title`, itemTitleEn, 'en-US', itemTitleEntry, hasTitleText(item.title))}
                    t={t}
                    style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                  />
                  {item.title?.zh && item.title?.en && (
                    <SpeakText
                      {...readProps(`${prefix}-${ii}-title-zh`, item.title.zh, 'zh-CN', itemTitleEntry)}
                      t={t}
                      style={{ fontSize: 12, color: '#999' }}
                    />
                  )}
                  {en && (
                    <SpeakText
                      {...readProps(`${prefix}-${ii}-en`, en, 'en-US', itemContentEntry)}
                      t={t}
                      style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                    />
                  )}
                  {zh && (
                    <SpeakText
                      {...readProps(`${prefix}-${ii}-zh`, zh, 'zh-CN', itemContentEntry)}
                      t={t}
                      style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                    />
                  )}
                  <ImageRow
                    links={imageUrls(item.content?.imageLink)}
                    width={220}
                    urlsFor={imageUrl}
                  />
                </div>
              );
            })}

            {!chapter.description && (chapter.content || []).length === 0 && (
              <EmptyHint text={t('books.kindergarten.noContent')} />
            )}
          </div>
          <div style={{ flex: '0 0 280px', width: 280, padding: '14px 24px 20px 0' }}>
            <ImageRow links={imageUrls(chapter.imageLink)} width={280} urlsFor={imageUrl} />
          </div>
        </div>
      </div>
    </SheetModal>
  );
}

export function BooksPage({
  contentApi,
  t,
  bookName,
}: {
  contentApi: ContentApi;
  t: Translate;
  bookName?: string;
}) {
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookInfo | null>(null);
  const [activeChapter, setActiveChapter] = useState<number | null>(null);
  const [content, setContent] = useState<BookContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [resolvedDir, setResolvedDir] = useState('');
  const [voiceEntries, setVoiceEntries] = useState<VoiceEntry[]>([]);
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((prev) => (prev === message ? null : prev)), 4000);
  }, []);

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    audioRef.current = null;
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // 音频还没加载完也能安全 pause
    }
  }, []);

  const stopCurrent = useCallback(() => {
    stopAudio();
    speechRef.current?.cancel();
    speechRef.current = null;
    stopAllSpeech();
    setSpeakingKey(null);
  }, [stopAudio]);

  /** 没有预生成 mp3（或 mp3 播放失败）时的浏览器 TTS 兜底 */
  const startTts = useCallback((key: string, text: string, lang: SpeechLang) => {
    if (!speechSupported || !text.trim()) return;
    let handle: SpeakHandle | null = null;
    handle = speak({
      text,
      lang,
      onEnd: () => {
        if (speechRef.current === handle) {
          speechRef.current = null;
          setSpeakingKey((prev) => (prev === key ? null : prev));
        }
      },
    });
    speechRef.current = handle;
    setSpeakingKey(key);
  }, []);

  const playAudio = useCallback(
    (key: string, url: string, onFail: () => void) => {
      const audio = new Audio(withCacheBust(url));
      audioRef.current = audio;
      const fail = () => {
        if (audioRef.current !== audio) return;
        audioRef.current = null;
        setSpeakingKey((prev) => (prev === key ? null : prev));
        onFail();
      };
      audio.onended = () => {
        if (audioRef.current !== audio) return;
        audioRef.current = null;
        setSpeakingKey((prev) => (prev === key ? null : prev));
      };
      audio.onerror = fail;
      setSpeakingKey(key);
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(fail);
    },
    [],
  );

  const toggleRead = useCallback(
    (key: string, text: string, lang: SpeechLang, audioUrl?: string) => {
      if (!text.trim()) return;
      if (speakingKey === key) {
        stopCurrent();
        return;
      }
      stopCurrent();
      if (audioUrl) {
        playAudio(key, audioUrl, () => startTts(key, text, lang));
        return;
      }
      startTts(key, text, lang);
    },
    [speakingKey, startTts, stopCurrent, playAudio],
  );

  const loadBooks = useCallback(
    async (bust = false) => {
      setLoading(true);
      setError(null);
      try {
        let url = contentApi.assetUrl(COURSE_ID, 'data.json');
        if (bust) url = withCacheBust(url);
        const data = await safeJsonFetch<BookIndex>(url);
        const allBooks = Array.isArray(data?.books) ? data.books.filter((b) => b?.contentLink) : [];
        const matching = bookName
          ? allBooks.filter((book) => {
              const link = String(book.contentLink || '').replace(/\.json$/i, '');
              return book.name === bookName || link === bookName;
            })
          : allBooks;
        setBooks(matching);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [bookName, contentApi],
  );

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  useEffect(
    () => () => {
      stopAudio();
      speechRef.current?.cancel();
      speechRef.current = null;
      stopAllSpeech();
    },
    [stopAudio],
  );

  const openBook = useCallback(
    async (book: BookInfo, bust = false) => {
      stopCurrent();
      const link = String(book.contentLink || '');
      setSelected(book);
      setActiveChapter(null);
      setContent(null);
      setContentError(null);
      setResolvedDir('');
      setVoiceEntries([]);
      setContentLoading(true);
      try {
        const resolved = await resolveBookContent(contentApi, link, bust);
        if (!resolved) throw new Error(t('books.kindergarten.contentFailed'));
        // 英文歌曲目录的格式与其它书略有不同，先正规化再交给页面渲染。
        const data = normalizeEnglishSongsContent(resolved.data);
        const stem = link.replace(/\.json$/i, '');
        const meta = await loadAudioMeta(contentApi, resolved.dir, stem, bust);
        setResolvedDir(resolved.dir);
        setVoiceEntries(buildVoiceEntries(data, stem, meta));
        setContent(data);
      } catch (e) {
        setContentError(e instanceof Error ? e.message : String(e));
      } finally {
        setContentLoading(false);
      }
    },
    [contentApi, stopCurrent, t],
  );

  useEffect(() => {
    if (!bookName || loading || selected || books.length === 0) return;
    void openBook(books[0]);
  }, [bookName, books, loading, openBook, selected]);

  const back = useCallback(() => {
    stopCurrent();
    setSelected(null);
    setActiveChapter(null);
    setContent(null);
    setContentError(null);
  }, [stopCurrent]);

  const bookStem = String(selected?.contentLink || '').replace(/\.json$/i, '');
  const imageUrl = useCallback(
    (link: string): string[] =>
      imageCandidates(resolvedDir, bookStem, link).map((rel) => contentApi.assetUrl(COURSE_ID, rel)),
    [contentApi, resolvedDir, bookStem],
  );

  const rowIndexes = useMemo(() => buildRowIndexes(content), [content]);

  const voiceEntryAt = useCallback(
    (index: number | undefined, part: 'title' | 'content') => entryAt(voiceEntries, index, part),
    [voiceEntries],
  );

  const audioUrlForEntry = useCallback(
    (entry: VoiceEntry | undefined, lang: SpeechLang): string | undefined =>
      audioUrlFor(contentApi, resolvedDir, entry, lang, usesProvidedAudio(selected)),
    [contentApi, resolvedDir, selected],
  );

  const readProps = useCallback(
    (key: string, text: string, lang: SpeechLang, entry?: VoiceEntry, allowSpeak = true): SpeakReadProps => {
      // 中文块跟随页面读音设置：普通话读 _zh.mp3，粤语读 _yue.mp3；英文不变。
      const effectiveLang: SpeechLang = lang === 'zh-CN' && zhReadMode === 'yue' ? 'zh-HK' : lang;
      const audioUrl = audioUrlForEntry(entry, effectiveLang);
      return {
        text,
        lang: effectiveLang,
        speaking: speakingKey === key,
        canSpeak: allowSpeak && (Boolean(audioUrl) || speechSupported),
        onToggle: () => toggleRead(key, text, effectiveLang, audioUrl),
      };
    },
    [zhReadMode, audioUrlForEntry, speakingKey, toggleRead],
  );

  const toggleZhReadMode = useCallback(() => {
    stopCurrent();
    setZhReadMode((m) => (m === 'zh' ? 'yue' : 'zh'));
  }, [stopCurrent]);

  /** 把当前书导出成单文件 HTML（图片、课文、mp3 全部内嵌） */
  const handleDownloadHtml = async (fileName: string) => {
    if (!content || !selected || exporting) return;
    setExporting(true);
    try {
      const dataUrlCache = new Map<string, Promise<string>>();
      const toDataUrl = (url?: string): Promise<string> => {
        if (!url) return Promise.resolve('');
        const cached = dataUrlCache.get(url);
        if (cached) return cached;
        const task = fetchAsDataUrl(url).catch(() => '');
        dataUrlCache.set(url, task);
        return task;
      };
      const toFirstDataUrl = async (urls: string[]): Promise<string> => {
        for (const url of urls) {
          const data = await toDataUrl(url);
          if (data) return data;
        }
        return '';
      };

      const audioSetFor = async (entry?: VoiceEntry): Promise<AudioSet> => {
        const [zh, en, yue] = await Promise.all([
          toDataUrl(audioUrlForEntry(entry, 'zh-CN')),
          toDataUrl(audioUrlForEntry(entry, 'en-US')),
          toDataUrl(audioUrlForEntry(entry, 'zh-HK')),
        ]);
        return { zh, en, yue };
      };

      const readText = async (zh: string, en: string, entry?: VoiceEntry): Promise<ReadText> => ({
        zh: displayText(zh),
        en: displayText(en),
        audio: await audioSetFor(entry),
      });

      const sourceChapters = content.chapters ?? [];
      const chapters: ExportChapter[] = [];
      for (let chapterIndex = 0; chapterIndex < sourceChapters.length; chapterIndex++) {
        const chapter = sourceChapters[chapterIndex];
        const chapterRow = rowIndexes?.chapters[chapterIndex];
        const titleEntry = voiceEntryAt(chapterRow?.top, 'title');
        const contentEntry = voiceEntryAt(chapterRow?.top, 'content');
        const chapterImages = await Promise.all(
          imageUrls(chapter.imageLink).map((link) => toFirstDataUrl(imageUrl(link))),
        );

        const items: ExportItem[] = [];
        const chapterItems = chapter.content ?? [];
        for (let itemIndex = 0; itemIndex < chapterItems.length; itemIndex++) {
          const item = chapterItems[itemIndex];
          const itemRow = chapterRow?.items[itemIndex];
          const itemImages = await Promise.all(
            imageUrls(item.content?.imageLink).map((link) => toFirstDataUrl(imageUrl(link))),
          );
          const itemTitle = await readText(
            item.title?.zh || '',
            item.title?.en || '',
            voiceEntryAt(itemRow, 'title'),
          );
          const itemContent = await readText(
            item.content?.zh || '',
            item.content?.en || '',
            voiceEntryAt(itemRow, 'content'),
          );
          items.push({
            title: itemTitle,
            content: { ...itemContent, images: itemImages.filter(Boolean) },
          });
        }

        chapters.push({
          title: await readText(chapter.title?.zh || '', chapter.title?.en || '', titleEntry),
          description: await readText(
            chapter.description || '',
            chapter.descriptionEn || '',
            contentEntry,
          ),
          images: chapterImages.filter(Boolean),
          items,
        });
      }

      const html = buildKindergartenBookHtml({
        title: content.title || selected.name || '幼稚园歌曲',
        subtitle: content.titleEn || selected.en || '',
        chapters,
        labels: {
          chapterUnit: t('books.kindergarten.chapterUnit'),
          zhNormal: t('books.kindergarten.zhReadNormal'),
          zhYue: t('books.kindergarten.zhReadYue'),
          noContent: t('books.kindergarten.noContent'),
          close: t('books.kindergarten.close'),
        },
      });

      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('export kindergarten book html failed', e);
      showToast(`${t('books.kindergarten.downloadFailed')}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  };

  const chapterPicker = usesChapterPicker(selected);
  const modalChapter = chapterPicker && activeChapter !== null ? content?.chapters?.[activeChapter] : undefined;
  const modalTheme = chapterTheme(
    modalChapter?.title?.zh || `chapter-${activeChapter ?? 0}`,
    activeChapter ?? 0,
  );

  if (selected) {
    const isSongBook = usesProvidedAudio(selected);
    const isCourse1 = usesChineseLesson1(selected);
    const isEnglishSongs = selected.name === '幼稚园英文歌曲';
    return (
      <div style={{ maxWidth: 920, margin: '0 auto', padding: '8px 16px 32px' }}>
        {toast && (
          <div
            style={{
              position: 'fixed',
              top: 16,
              right: 16,
              zIndex: 2000,
              background: '#fff2f0',
              color: '#cf1322',
              border: '1px solid #ffccc7',
              borderRadius: 8,
              padding: '10px 16px',
              maxWidth: 420,
            }}
          >
            {toast}
          </div>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          {!bookName && (
            <StyledButton variant="link" onClick={back}>
              {t('books.kindergarten.back')}
            </StyledButton>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(isSongBook || isCourse1 || isEnglishSongs) && (
              <StyledButton
                disabled={!content || exporting}
                onClick={() =>
                  void handleDownloadHtml(`${selected.name || (isSongBook ? '幼稚园歌曲' : '课程')}.html`)
                }
                title={isSongBook || isEnglishSongs ? t('books.kindergarten.downloadSongs') : t('books.kindergarten.downloadCourse')}
              >
                ⬇ {isSongBook || isEnglishSongs ? t('books.kindergarten.downloadSongs') : t('books.kindergarten.downloadCourse')}
              </StyledButton>
            )}
            {/* 课程1的读音切换放在章节 Modal 内；其它书仍在页面头部 */}
            {!chapterPicker && (
              <button
                type="button"
                onClick={toggleZhReadMode}
                style={{
                  padding: '6px 16px',
                  fontSize: 13,
                  borderRadius: 99,
                  border: zhReadMode === 'yue' ? '1px solid #91caff' : '1px solid #d9d9d9',
                  background: zhReadMode === 'yue' ? '#e6f4ff' : '#fff',
                  color: zhReadMode === 'yue' ? '#0958d9' : '#333',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
                title={t('books.kindergarten.zhReadTip')}
              >
                🎙 {zhReadMode === 'yue' ? t('books.kindergarten.zhReadYue') : t('books.kindergarten.zhReadNormal')}
              </button>
            )}
            <StyledButton onClick={() => void openBook(selected, true)} title={t('books.kindergarten.refresh')}>
              🔄 {t('books.kindergarten.refresh')}
            </StyledButton>
          </div>
        </div>

        {contentLoading && <Loading label={t('books.kindergarten.contentLoading')} />}
        {contentError && (
          <div style={{ padding: 32, color: '#d93025' }}>
            {t('books.kindergarten.contentFailed')}: {contentError}
          </div>
        )}

        {content && chapterPicker && (
          <ChapterPicker
            content={content}
            onSelect={(index) => {
              stopCurrent();
              setActiveChapter(index);
            }}
            imageUrl={imageUrl}
            t={t}
          />
        )}

        {content && !chapterPicker && (
          <>
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <SpeakText
                  {...readProps(
                    'book-title',
                    content.title || selected.name || '',
                    'zh-CN',
                    voiceEntryAt(rowIndexes?.top, 'title'),
                  )}
                  t={t}
                  style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.4 }}
                />
                {content.titleEn && (
                  <SpeakText
                    {...readProps('book-title-en', content.titleEn, 'en-US', voiceEntryAt(rowIndexes?.top, 'title'))}
                    t={t}
                    style={{ fontSize: 14, fontStyle: 'italic', color: '#888' }}
                  />
                )}
                {content.description && (
                  <SpeakText
                    {...readProps(
                      'book-desc',
                      displayText(content.description),
                      'zh-CN',
                      voiceEntryAt(rowIndexes?.top, 'content'),
                    )}
                    t={t}
                    style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                  />
                )}
                {content.descriptionEn && (
                  <SpeakText
                    {...readProps(
                      'book-desc-en',
                      displayText(content.descriptionEn),
                      'en-US',
                      voiceEntryAt(rowIndexes?.top, 'content'),
                    )}
                    t={t}
                    style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                  />
                )}
              </div>
              <div style={{ flex: '0 0 280px', width: 280 }}>
                <ImageRow links={imageUrls(content.imageLink)} width={280} urlsFor={imageUrl} />
              </div>
            </div>

            {(content.chapters || []).length === 0 && <EmptyHint text={t('books.kindergarten.noContent')} />}

            {(content.chapters || []).map((chapter, ci) => (
              <div
                key={ci}
                style={{
                  borderRadius: 12,
                  border: '1px solid #f0f0f0',
                  marginTop: 16,
                  padding: '14px 16px',
                  background: '#fff',
                }}
              >
                <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <SpeakText
                      {...readProps(
                        `${ci}-chapter-title`,
                        chapter.title?.en || chapter.title?.zh || `Chapter ${ci + 1}`,
                        'en-US',
                        voiceEntryAt(rowIndexes?.chapters[ci]?.top, 'title'),
                        hasTitleText(chapter.title),
                      )}
                      t={t}
                      style={{ fontSize: 18, fontWeight: 700, color: '#222' }}
                    />
                    {chapter.title?.zh && chapter.title?.en && (
                      <SpeakText
                        {...readProps(
                          `${ci}-chapter-title-zh`,
                          chapter.title.zh,
                          'zh-CN',
                          voiceEntryAt(rowIndexes?.chapters[ci]?.top, 'title'),
                        )}
                        t={t}
                        style={{ fontSize: 12, color: '#999' }}
                      />
                    )}
                    {chapter.descriptionEn && (
                      <SpeakText
                        {...readProps(
                          `${ci}-chapter-desc-en`,
                          displayText(chapter.descriptionEn),
                          'en-US',
                          voiceEntryAt(rowIndexes?.chapters[ci]?.top, 'content'),
                        )}
                        t={t}
                        style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                      />
                    )}
                    {chapter.description && (
                      <SpeakText
                        {...readProps(
                          `${ci}-chapter-desc`,
                          displayText(chapter.description),
                          'zh-CN',
                          voiceEntryAt(rowIndexes?.chapters[ci]?.top, 'content'),
                        )}
                        t={t}
                        style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                      />
                    )}
                  </div>
                  <div style={{ flex: '0 0 280px', width: 280 }}>
                    <ImageRow links={imageUrls(chapter.imageLink)} width={280} urlsFor={imageUrl} />
                  </div>
                </div>
                {(chapter.content || []).map((item, ii) => {
                  const zh = displayText(item.content?.zh);
                  const en = displayText(item.content?.en);
                  const itemRow = rowIndexes?.chapters[ci]?.items[ii];
                  return (
                    <div
                      key={ii}
                      style={{
                        display: 'flex',
                        gap: 16,
                        alignItems: 'flex-start',
                        padding: '14px 0',
                        borderTop: ii === 0 ? '1px solid #f0f0f0' : undefined,
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <SpeakText
                          {...readProps(
                            `${ci}-${ii}-title`,
                            item.title?.en || item.title?.zh || '—',
                            'en-US',
                            voiceEntryAt(itemRow, 'title'),
                            hasTitleText(item.title),
                          )}
                          t={t}
                          style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                        />
                        {item.title?.zh && item.title?.en && (
                          <SpeakText
                            {...readProps(
                              `${ci}-${ii}-title-zh`,
                              item.title.zh,
                              'zh-CN',
                              voiceEntryAt(itemRow, 'title'),
                            )}
                            t={t}
                            style={{ fontSize: 12, color: '#999' }}
                          />
                        )}
                        {en && (
                          <SpeakText
                            {...readProps(`${ci}-${ii}-en`, en, 'en-US', voiceEntryAt(itemRow, 'content'))}
                            t={t}
                            style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                          />
                        )}
                        {zh && (
                          <SpeakText
                            {...readProps(`${ci}-${ii}-zh`, zh, 'zh-CN', voiceEntryAt(itemRow, 'content'))}
                            t={t}
                            style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                          />
                        )}
                      </div>
                      <div style={{ flex: '0 0 280px', width: 280 }}>
                        <ImageRow
                          links={imageUrls(item.content?.imageLink)}
                          width={280}
                          urlsFor={imageUrl}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}

        {chapterPicker && (
          <ChapterContentModal
            open={activeChapter !== null}
            chapter={modalChapter}
            chapterIndex={activeChapter ?? 0}
            theme={modalTheme}
            imageUrl={imageUrl}
            readProps={readProps}
            voiceEntryAt={voiceEntryAt}
            rowIndexes={rowIndexes}
            zhReadMode={zhReadMode}
            onToggleZhReadMode={toggleZhReadMode}
            onClose={() => {
              stopCurrent();
              setActiveChapter(null);
            }}
            t={t}
          />
        )}
      </div>
    );
  }

  if (bookName && !selected) {
    return (
      <div style={{ maxWidth: 960, margin: '0 auto', padding: 16 }}>
        {loading && <Loading label={t('books.kindergarten.loading')} />}
        {error && (
          <div style={{ color: '#d93025', padding: 16 }}>
            {t('books.kindergarten.loadFailed')}: {error}
          </div>
        )}
        {!loading && !error && <EmptyHint text={t('books.kindergarten.empty')} />}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: 16 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 16,
            right: 16,
            zIndex: 2000,
            background: '#fff2f0',
            color: '#cf1322',
            border: '1px solid #ffccc7',
            borderRadius: 8,
            padding: '10px 16px',
            maxWidth: 420,
          }}
        >
          {toast}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <StyledButton onClick={() => void loadBooks(true)} title={t('books.kindergarten.refresh')}>
          🔄 {t('books.kindergarten.refresh')}
        </StyledButton>
      </div>
      {loading && <Loading label={t('books.kindergarten.loading')} />}
      {error && <div style={{ color: '#d93025', padding: 16 }}>{t('books.kindergarten.loadFailed')}: {error}</div>}
      {!loading && !error && books.length === 0 && <EmptyHint text={t('books.kindergarten.empty')} />}
      {!loading && !error && books.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 16,
            marginTop: 16,
          }}
        >
          {books.map((book) => (
            <div
              key={book.contentLink}
              role="button"
              tabIndex={0}
              onClick={() => void openBook(book)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void openBook(book);
                }
              }}
              style={{
                border: '1px solid #f0f0f0',
                borderRadius: 12,
                padding: 16,
                cursor: 'pointer',
                background: '#fff',
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
              }}
            >
              <div style={{ fontSize: 36, marginBottom: 8 }}>{book.icon || '📖'}</div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{book.name || book.contentLink}</div>
              <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{book.en || ''}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

BooksPage.displayName = 'BooksPage';
