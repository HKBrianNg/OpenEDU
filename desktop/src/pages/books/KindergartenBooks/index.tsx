// desktop/src/pages/books/KindergartenBooks/index.tsx
//
// 书籍 → 幼稚园图书：
//   Books/data.json → books[]（书名 + contentLink）
//   点书 → Books/content/<课程目录>/<contentLink>.json → { chapters: [{ content: [...] }] }
//   课程目录名不固定（按文件名定位），通过 books:resolve-content 向主进程查询。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Button, Card, Empty, Image, Modal, Spin, Typography } from 'antd';
import { useLocale } from '../../../store/LocaleContext';
import {
  speak,
  speechSupported,
  stopAllSpeech,
  type SpeakHandle,
  type SpeechLang,
} from '../../../utils/speech';
import {
  getCourseBaseUrl,
  getCourseDataUrl,
} from '../../../utils/coursePath';
import { safeJsonFetch } from '../../../utils/safeFetch';
import { chapterTheme, type ChapterTheme } from '../../science/KnowledgeBase/constants';
import type { VoiceEntry } from '../../admin/VoiceAdmin/voiceTypes';

interface BookPaths {
  contentFile: string;
  imagesDir: string;
  /** 新结构：<课程目录>/audio，由 books:resolve-content 返回 */
  audioDir?: string;
}

async function resolveBookPaths(link: string): Promise<BookPaths | null> {
  if (!window.ipcRenderer) return null;
  const res = (await window.ipcRenderer.invoke('books:resolve-content', link)) as
    | { ok: boolean; contentFile?: string; imagesDir?: string; audioDir?: string }
    | null;
  return res?.ok && res.contentFile && res.imagesDir
    ? { contentFile: res.contentFile, imagesDir: res.imagesDir, audioDir: res.audioDir }
    : null;
}

/** 复用 VoiceAdmin 的解析结果：slug、唯一化后缀、mp3 生成状态都由它决定 */
async function resolveVoiceEntries(link: string): Promise<VoiceEntry[]> {
  if (!window.ipcRenderer || !link) return [];
  try {
    const res = (await window.ipcRenderer.invoke('voice:load', `Books/${link}`)) as
      | { ok: boolean; data?: { entries?: VoiceEntry[] } }
      | null;
    return res?.ok && Array.isArray(res.data?.entries) ? res.data.entries : [];
  } catch {
    return [];
  }
}

type GenLang = 'zh' | 'en' | 'yue';
const langToGen: Record<SpeechLang, GenLang> = {
  'zh-CN': 'zh',
  'en-US': 'en',
  'zh-HK': 'yue',
};

function entryReady(entry: VoiceEntry | undefined, lang: GenLang): boolean {
  if (!entry) return false;
  if (lang === 'zh') return entry.zhOk;
  if (lang === 'en') return entry.enOk;
  return entry.yueOk;
}

/** data 根下的路径 → URL（Books 前缀由 getCourseBaseUrl 提供，这里去掉） */
function dataRootUrl(rel: string): string {
  const dataRoot = getCourseBaseUrl('Books').replace(/\/Books\/?$/, '');
  return `${dataRoot}/${rel.split(/[\\/]/).map(encodeURIComponent).join('/')}`;
}

const { Title, Paragraph } = Typography;
const COURSE_ID = 'Books';

type BookInfo = { name?: string; en?: string; icon?: string; contentLink?: string };
type BookIndex = { books?: BookInfo[] };
type LocText = { zh?: string; en?: string };
type ContentItem = {
  title?: LocText;
  content?: { zh?: string; en?: string; imageLink?: string };
};
type ContentChapter = {
  title?: LocText;
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content?: ContentItem[];
};
type BookContent = {
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  imageLink?: string;
  chapters?: ContentChapter[];
};

/** JSON 里写错的 /n（正斜杠）和字面 \n 都按换行显示；真正的 \n 原样保留 */
function displayText(text?: string): string {
  if (!text) return '';
  return text.replace(/\/n/g, '\n').replace(/\\n/g, '\n');
}

/** 多行文本统一样式：保留换行，行首对齐 */
const multilineStyle = { whiteSpace: 'pre-line' as const };

/** 加时间戳绕开缓存，确保「更新」拿到的是磁盘上最新的 JSON */
function withCacheBust(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}t=${Date.now()}`;
}

/** chapter.imageLink 可能是逗号分隔的多张图 */
function imageUrls(link?: string): string[] {
  if (!link) return [];
  return link
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function ImageRow({
  links,
  width = 160,
  urlFor,
}: {
  links: string[];
  width?: number;
  urlFor: (link: string) => string | undefined;
}) {
  const images = links
    .map((link) => ({ link, url: urlFor(link) }))
    .filter((x): x is { link: string; url: string } => Boolean(x.url));
  if (!images.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
      {images.map(({ link, url }, i) => (
        <Image
          key={`${link}-${i}`}
          src={url}
          alt={link}
          width={width}
          style={{
            height: 'auto',
            objectFit: 'contain',
            borderRadius: 8,
            border: '1px solid #eee',
            background: '#fafafa',
          }}
        />
      ))}
    </div>
  );
}

/** 可点击朗读的文字块；有 mp3 或浏览器 TTS 时才可点 */
function SpeakText({
  text,
  lang,
  speaking,
  onToggle,
  style,
  canSpeak,
}: {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  onToggle: () => void;
  style?: CSSProperties;
  /** 有预生成 mp3 时即使浏览器不支持 TTS 也能点读 */
  canSpeak?: boolean;
}) {
  const { t } = useLocale();
  const interactive = (canSpeak ?? speechSupported) && String(text || '').trim().length > 0;
  const shared = {
    role: 'button',
    tabIndex: 0,
    onClick: interactive ? onToggle : undefined,
    onKeyDown: interactive
      ? (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }
      : undefined,
    title: interactive
      ? speaking
        ? t('books.kindergarten.reading')
        : t('books.kindergarten.tapToRead')
      : undefined,
  };
  const block: ReactNode = <>{text}</>;
  if (!interactive) return <div lang={lang} style={style}>{block}</div>;
  return (
    <div
      {...shared}
      lang={lang}
      style={{
        ...style,
        cursor: 'pointer',
        borderRadius: 6,
        padding: '2px 4px',
        margin: '-2px -4px',
        background: speaking ? '#fffbe6' : undefined,
        transition: 'background-color 0.2s ease',
      }}
    >
      <span aria-hidden style={{ marginRight: 4, opacity: speaking ? 1 : 0.55 }}>
        {speaking ? '🔊' : '🔈'}
      </span>
      {block}
    </div>
  );
}

/** 课程1与歌曲都走章节卡片 + Modal；其它书保持原来的整本阅读 */
function usesChapterPicker(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园中文课程1.json' ||
    link === '幼稚园中文课程1' ||
    book.name === '幼稚园中文课程1' ||
    link === '幼稚园歌曲.json' ||
    link === '幼稚园歌曲' ||
    book.name === '幼稚园歌曲'
  );
}

/** 幼稚园歌曲：直接用 audio/ 目录里用户提供的 mp3，不看 .audio.json 的生成标记 */
function usesProvidedAudio(book: BookInfo | null): boolean {
  if (!book) return false;
  const link = String(book.contentLink || '');
  return (
    link === '幼稚园歌曲.json' ||
    link === '幼稚园歌曲' ||
    book.name === '幼稚园歌曲'
  );
}

/** 类似科学知识库的章节卡片首页：只展示目录，不预加载章节正文（正文已随整本书加载） */
function ChapterPicker({
  content,
  onSelect,
  imageUrl,
}: {
  content: BookContent;
  onSelect: (index: number) => void;
  imageUrl: (link: string) => string | undefined;
}) {
  const { t } = useLocale();
  const [hovered, setHovered] = useState<number | null>(null);
  const chapters = content.chapters || [];

  return (
    <div style={{ padding: '8px 0 24px' }}>
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <Title level={2} style={{ marginBottom: 4 }}>
          {content.title || t('books.menu.kindergarten.title')}
        </Title>
        {content.titleEn && (
          <Paragraph italic style={{ color: '#888', fontSize: 16, margin: 0 }}>
            {content.titleEn}
          </Paragraph>
        )}
        <Paragraph style={{ color: '#aaa', fontSize: 13, marginTop: 8, marginBottom: 0 }}>
          {chapters.length} {t('books.kindergarten.chapterUnit') || '个课程'}
        </Paragraph>
      </div>

      {chapters.length === 0 && <Empty description={t('books.kindergarten.noContent')} />}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))',
          gap: 18,
        }}
      >
        {chapters.map((chapter, i) => {
          const theme = chapterTheme(chapter.title?.zh || `chapter-${i}`, i);
          const cover = imageUrls(chapter.imageLink)[0];
          const url = cover ? imageUrl(cover) : undefined;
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
                boxShadow: isHover
                  ? `0 12px 26px ${theme.color}33`
                  : '0 4px 14px rgba(0, 0, 0, 0.06)',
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
                {url ? (
                  <Image src={url} alt={chapter.title?.zh || ''} width="100%" height={140} preview={false} style={{ objectFit: 'cover' }} />
                ) : (
                  <span style={{ fontSize: 48, lineHeight: 1 }}>{theme.icon}</span>
                )}
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: theme.color, marginBottom: 2 }}>
                {chapter.title?.zh || chapter.title?.en || `Chapter ${i + 1}`}
              </div>
              <div style={{ fontSize: 12, color: '#9aa0a6' }}>{chapter.title?.en || ''}</div>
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

type SpeakReadProps = {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  canSpeak: boolean;
  onToggle: () => void;
};

type ChapterRowIndexes = {
  top: number;
  chapters: { top: number; items: number[] }[];
};

/** 知识库式详情弹窗：只展示当前章节内容，关闭后回到章节卡片 */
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
}: {
  open: boolean;
  chapter?: ContentChapter;
  chapterIndex: number;
  theme: ChapterTheme;
  imageUrl: (link: string) => string | undefined;
  readProps: (
    key: string,
    text: string,
    lang: SpeechLang,
    entry?: VoiceEntry,
  ) => SpeakReadProps;
  voiceEntryAt: (
    index: number | undefined,
    part: 'title' | 'content',
  ) => VoiceEntry | undefined;
  rowIndexes: ChapterRowIndexes | null;
  zhReadMode: 'zh' | 'yue';
  onToggleZhReadMode: () => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  if (!chapter) return null;

  const chapterRow = rowIndexes?.chapters[chapterIndex];
  const chapterTitleEntry = voiceEntryAt(chapterRow?.top, 'title');
  const chapterContentEntry = voiceEntryAt(chapterRow?.top, 'content');
  const chapterTitleZh = chapter.title?.zh || chapter.title?.en || `Chapter ${chapterIndex + 1}`;
  const prefix = `modal-${chapterIndex}`;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(880px, 94vw)"
      centered
      destroyOnHidden
      styles={{ body: { padding: 0, borderRadius: 20, overflow: 'hidden' } }}
    >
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
              {...readProps(
                `${prefix}-chapter-title`,
                chapterTitleZh,
                'zh-CN',
                chapterTitleEntry,
              )}
              style={{ fontSize: 20, fontWeight: 700, color: '#222' }}
            />
            {chapter.title?.zh && chapter.title?.en && (
              <SpeakText
                {...readProps(
                  `${prefix}-chapter-title-en`,
                  chapter.title.en,
                  'en-US',
                  chapterTitleEntry,
                )}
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
            🎙{' '}
            {zhReadMode === 'yue'
              ? t('books.kindergarten.zhReadYue')
              : t('books.kindergarten.zhReadNormal')}
          </button>
        </div>

        <div style={{ padding: '14px 24px 20px' }}>
          {chapter.description && (
            <SpeakText
              {...readProps(
                `${prefix}-chapter-desc`,
                displayText(chapter.description),
                'zh-CN',
                chapterContentEntry,
              )}
              style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
            />
          )}
          {chapter.descriptionEn && (
            <SpeakText
              {...readProps(
                `${prefix}-chapter-desc-en`,
                displayText(chapter.descriptionEn),
                'en-US',
                chapterContentEntry,
              )}
              style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
            />
          )}
          <ImageRow links={imageUrls(chapter.imageLink)} width={240} urlFor={imageUrl} />

          {(chapter.content || []).map((item, ii) => {
            const zh = displayText(item.content?.zh);
            const en = displayText(item.content?.en);
            const itemRow = rowIndexes?.chapters[chapterIndex]?.items[ii];
            const itemTitleEntry = voiceEntryAt(itemRow, 'title');
            const itemContentEntry = voiceEntryAt(itemRow, 'content');
            const itemTitleZh = item.title?.zh || item.title?.en || '—';
            return (
              <div
                key={ii}
                style={{
                  padding: '14px 0',
                  borderTop: ii === 0 ? '1px solid #f0f0f0' : undefined,
                }}
              >
                <SpeakText
                  {...readProps(
                    `${prefix}-${ii}-title`,
                    itemTitleZh,
                    'zh-CN',
                    itemTitleEntry,
                  )}
                  style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                />
                {item.title?.zh && item.title?.en && (
                  <SpeakText
                    {...readProps(
                      `${prefix}-${ii}-title-en`,
                      item.title.en,
                      'en-US',
                      itemTitleEntry,
                    )}
                    style={{ fontSize: 12, color: '#999' }}
                  />
                )}
                {zh && (
                  <SpeakText
                    {...readProps(`${prefix}-${ii}-zh`, zh, 'zh-CN', itemContentEntry)}
                    style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                  />
                )}
                {en && (
                  <SpeakText
                    {...readProps(`${prefix}-${ii}-en`, en, 'en-US', itemContentEntry)}
                    style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                  />
                )}
                <ImageRow
                  links={imageUrls(item.content?.imageLink)}
                  width={220}
                  urlFor={imageUrl}
                />
              </div>
            );
          })}

          {!chapter.description && (chapter.content || []).length === 0 && (
            <Empty description={t('books.kindergarten.noContent')} />
          )}
        </div>
      </div>
    </Modal>
  );
}

export function KindergartenBooks() {
  const { t } = useLocale();
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookInfo | null>(null);
  /** 章节选择模式下当前打开的章节下标；null = 先看章节目录 */
  const [activeChapter, setActiveChapter] = useState<number | null>(null);
  const [content, setContent] = useState<BookContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [bookPaths, setBookPaths] = useState<BookPaths | null>(null);
  /** VoiceAdmin voice:load 的结果：index/part/slug + mp3 生成状态 */
  const [voiceEntries, setVoiceEntries] = useState<VoiceEntry[]>([]);
  /** 中文读音：普通话（_zh.mp3）/ 粤语（_yue.mp3），影响所有中文文字块 */
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');
  /** 正在朗读的 key（章节下标-条目下标-语言），再点一次停 */
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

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
      /* 音频还没加载完也能安全 pause */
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

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await safeJsonFetch<BookIndex>(withCacheBust(getCourseDataUrl(COURSE_ID)));
      setBooks(Array.isArray(data?.books) ? data.books.filter((b) => b?.contentLink) : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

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

  /** 点书：按 contentLink 拉取该书内容 */
  const openBook = useCallback(
    async (book: BookInfo) => {
      stopCurrent();
      const link = String(book.contentLink || '');
      setSelected(book);
      setActiveChapter(null);
      setContent(null);
      setContentError(null);
      setBookPaths(null);
      setVoiceEntries([]);
      setContentLoading(true);
      try {
        // 新目录结构下 contentLink 只是文件名，实际路径要问主进程
        const [paths, entries] = await Promise.all([
          resolveBookPaths(link),
          resolveVoiceEntries(link),
        ]);
        setBookPaths(paths);
        setVoiceEntries(entries);
        const url = paths
          ? dataRootUrl(paths.contentFile)
          : `${getCourseBaseUrl(COURSE_ID)}/content/${encodeURIComponent(link.replace(/\.json$/i, ''))}.json`;
        const data = await safeJsonFetch<BookContent>(withCacheBust(url));
        setContent(data);
      } catch (e) {
        setContentError(e instanceof Error ? e.message : String(e));
      } finally {
        setContentLoading(false);
      }
    },
    [stopCurrent],
  );

  const back = useCallback(() => {
    stopCurrent();
    setSelected(null);
    setActiveChapter(null);
    setContent(null);
    setContentError(null);
  }, [stopCurrent]);

  /** 图片路径：新结构用课程目录/images，旧结构回退 tmp/<stem> */
  const bookImageUrl = (link: string): string | undefined => {
    if (!link) return undefined;
    if (bookPaths) return dataRootUrl(`${bookPaths.imagesDir}/${link}`);
    const stem = String(selected?.contentLink || '').replace(/\.json$/i, '');
    if (!stem) return undefined;
    const dataRoot = getCourseBaseUrl(COURSE_ID).replace(/\/Books\/?$/, '');
    return `${dataRoot}/tmp/${encodeURIComponent(stem)}/${encodeURIComponent(link)}`;
  };

  /**
   * VoiceAdmin 的 index 按「顶层 0 → 每章标题 → 每章条目」逐行递增，
   * 这里按同样顺序生成行号，才能把页面文字对到 audio/<slug>_<lang>.mp3。
   */
  const rowIndexes = useMemo(() => {
    if (!content) return null;
    let next = 0;
    const top = next++;
    const chapters = (content.chapters || []).map((ch) => ({
      top: next++,
      items: (ch.content || []).map(() => next++),
    }));
    return { top, chapters };
  }, [content]);

  const voiceEntryAt = (index: number | undefined, part: 'title' | 'content') =>
    index === undefined
      ? undefined
      : voiceEntries.find((e) => e.index === index && e.part === part);

  /** 有 mp3 且 VoiceAdmin 标记生成成功时，URL 指向新的课程 audio 目录 */
  const audioUrlFor = (entry: VoiceEntry | undefined, lang: SpeechLang): string | undefined => {
    if (!entry || !bookPaths?.audioDir) return undefined;
    const gen = langToGen[lang];
    if (!usesProvidedAudio(selected) && !entryReady(entry, gen)) return undefined;
    return dataRootUrl(`${bookPaths.audioDir}/${entry.slug}_${gen}.mp3`);
  };

  const readProps = (key: string, text: string, lang: SpeechLang, entry?: VoiceEntry) => {
    // 中文块跟随页面读音设置：普通话读 _zh.mp3，粤语读 _yue.mp3；英文不变。
    const effectiveLang: SpeechLang =
      lang === 'zh-CN' && zhReadMode === 'yue' ? 'zh-HK' : lang;
    const audioUrl = audioUrlFor(entry, effectiveLang);
    return {
      text,
      lang: effectiveLang,
      speaking: speakingKey === key,
      canSpeak: Boolean(audioUrl) || speechSupported,
      onToggle: () => toggleRead(key, text, effectiveLang, audioUrl),
    };
  };

  /** 切换读音时停掉正在播放的音频，避免继续听到上一种读音 */
  const toggleZhReadMode = () => {
    stopCurrent();
    setZhReadMode((m) => (m === 'zh' ? 'yue' : 'zh'));
  };

  const chapterPicker = usesChapterPicker(selected);
  // 课程1只保留章节卡片首页；章节内容走 Modal，不再切内页
  const visibleChapters = chapterPicker
    ? []
    : (content?.chapters || []).map((chapter, index) => ({ chapter, index }));
  const modalChapter =
    chapterPicker && activeChapter !== null ? content?.chapters?.[activeChapter] : undefined;
  const modalTheme = chapterTheme(
    modalChapter?.title?.zh || `chapter-${activeChapter ?? 0}`,
    activeChapter ?? 0,
  );

  if (selected) {
    return (
      <div style={{ maxWidth: 920, margin: '0 auto', padding: '8px 16px 32px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
          }}
        >
          <Button type="link" onClick={back} style={{ paddingLeft: 0 }}>
            {t('books.kindergarten.back')}
          </Button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
                🎙{' '}
                {zhReadMode === 'yue'
                  ? t('books.kindergarten.zhReadYue')
                  : t('books.kindergarten.zhReadNormal')}
              </button>
            )}
            <Button
              size="small"
              loading={contentLoading}
              onClick={() => void openBook(selected)}
              title={t('books.kindergarten.refresh')}
            >
              🔄 {t('books.kindergarten.refresh')}
            </Button>
          </div>
        </div>

        {contentLoading && (
          <div style={{ textAlign: 'center', padding: 80 }}>
            <Spin size="large" />
            <Paragraph style={{ marginTop: 16, color: '#999' }}>
              {t('books.kindergarten.contentLoading')}
            </Paragraph>
          </div>
        )}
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
            imageUrl={bookImageUrl}
          />
        )}

        {content && !chapterPicker && (
          <>
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              {/* 左：书名 + 目录，点一下朗读 */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <SpeakText
                  {...readProps(
                    'book-title',
                    content.title || selected.name || '',
                    'zh-CN',
                    voiceEntryAt(rowIndexes?.top, 'title'),
                  )}
                  style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.4 }}
                />
                {content.titleEn && (
                  <SpeakText
                    {...readProps(
                      'book-title-en',
                      content.titleEn,
                      'en-US',
                      voiceEntryAt(rowIndexes?.top, 'title'),
                    )}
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
                    style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                  />
                )}
              </div>
              {/* 右：目录图片，放大且不裁切 */}
              <div style={{ flex: '0 0 280px', width: 280 }}>
                <ImageRow links={imageUrls(content.imageLink)} width={280} urlFor={bookImageUrl} />
              </div>
            </div>

            {(content.chapters?.length ?? 0) === 0 && (
              <Empty description={t('books.kindergarten.noContent')} />
            )}
            {visibleChapters.map(({ chapter, index: ci }) => {
              const chapterRow = rowIndexes?.chapters[ci];
              const chapterTitleEntry = voiceEntryAt(chapterRow?.top, 'title');
              const chapterContentEntry = voiceEntryAt(chapterRow?.top, 'content');
              const chapterTitleZh = chapter.title?.zh || chapter.title?.en || `Chapter ${ci + 1}`;
              return (
                <div
                  key={ci}
                  style={{
                    marginBottom: 16,
                    borderRadius: 12,
                    border: '1px solid #f0f0f0',
                    background: '#fff',
                    padding: '16px 0',
                  }}
                >
                  {/* 章节头：左标题/说明（可点读），右章节图片 */}
                  <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <SpeakText
                        {...readProps(
                          `${ci}-chapter-title`,
                          chapterTitleZh,
                          'zh-CN',
                          chapterTitleEntry,
                        )}
                        style={{ fontSize: 18, fontWeight: 700, color: '#222' }}
                      />
                      {chapter.title?.zh && chapter.title?.en && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-title-en`,
                            chapter.title.en,
                            'en-US',
                            chapterTitleEntry,
                          )}
                          style={{ fontSize: 12, color: '#999' }}
                        />
                      )}
                      {chapter.description && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-desc`,
                            displayText(chapter.description),
                            'zh-CN',
                            chapterContentEntry,
                          )}
                          style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                        />
                      )}
                      {chapter.descriptionEn && (
                        <SpeakText
                          {...readProps(
                            `${ci}-chapter-desc-en`,
                            displayText(chapter.descriptionEn),
                            'en-US',
                            chapterContentEntry,
                          )}
                          style={{ fontSize: 13, lineHeight: 1.7, color: '#666', ...multilineStyle }}
                        />
                      )}
                    </div>
                    <div style={{ flex: '0 0 280px', width: 280 }}>
                      <ImageRow
                        links={imageUrls(chapter.imageLink)}
                        width={280}
                        urlFor={bookImageUrl}
                      />
                    </div>
                  </div>
                  {chapter.content?.map((item, ii) => {
                    const zh = displayText(item.content?.zh);
                    const en = displayText(item.content?.en);
                    const titleKey = `${ci}-${ii}-title`;
                    const zhKey = `${ci}-${ii}-zh`;
                    const enKey = `${ci}-${ii}-en`;
                    const itemRow = rowIndexes?.chapters[ci]?.items[ii];
                    const itemTitleEntry = voiceEntryAt(itemRow, 'title');
                    const itemContentEntry = voiceEntryAt(itemRow, 'content');
                    const itemTitleZh = item.title?.zh || item.title?.en || '—';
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
                        {/* 左：标题 + 中英正文，点一下朗读，再点停止 */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <SpeakText
                            {...readProps(titleKey, itemTitleZh, 'zh-CN', itemTitleEntry)}
                            style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                          />
                          {item.title?.zh && item.title?.en && (
                            <SpeakText
                              {...readProps(
                                `${titleKey}-en`,
                                item.title.en,
                                'en-US',
                                itemTitleEntry,
                              )}
                              style={{ fontSize: 12, color: '#999' }}
                            />
                          )}
                          {zh && (
                            <SpeakText
                              {...readProps(zhKey, zh, 'zh-CN', itemContentEntry)}
                              style={{
                                fontSize: 15,
                                lineHeight: 1.7,
                                color: '#333',
                                ...multilineStyle,
                              }}
                            />
                          )}
                          {en && (
                            <SpeakText
                              {...readProps(enKey, en, 'en-US', itemContentEntry)}
                              style={{
                                fontSize: 14,
                                lineHeight: 1.7,
                                color: '#666',
                                ...multilineStyle,
                              }}
                            />
                          )}
                        </div>
                        {/* 右：图片放大，完整显示不裁切 */}
                        <div style={{ flex: '0 0 280px', width: 280 }}>
                          <ImageRow
                            links={imageUrls(item.content?.imageLink)}
                            width={280}
                            urlFor={bookImageUrl}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </>
        )}

        {chapterPicker && (
          <ChapterContentModal
            open={activeChapter !== null}
            chapter={modalChapter}
            chapterIndex={activeChapter ?? 0}
            theme={modalTheme}
            imageUrl={bookImageUrl}
            readProps={readProps}
            voiceEntryAt={voiceEntryAt}
            rowIndexes={rowIndexes}
            zhReadMode={zhReadMode}
            onToggleZhReadMode={toggleZhReadMode}
            onClose={() => {
              stopCurrent();
              setActiveChapter(null);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title level={3} style={{ marginBottom: 0 }}>
          {t('books.menu.kindergarten.title')}
        </Title>
        <Button
          size="small"
          loading={loading}
          onClick={() => void loadBooks()}
          title={t('books.kindergarten.refresh')}
        >
          🔄 {t('books.kindergarten.refresh')}
        </Button>
      </div>
      {loading && (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      )}
      {error && (
        <div style={{ color: '#d93025', padding: 16 }}>
          {t('books.kindergarten.loadFailed')}: {error}
        </div>
      )}
      {!loading && !error && books.length === 0 && (
        <Empty description={t('books.kindergarten.empty')} />
      )}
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
            <Card
              key={book.contentLink}
              hoverable
              onClick={() => void openBook(book)}
              style={{ borderRadius: 12 }}
            >
              <div style={{ fontSize: 36, marginBottom: 8 }}>{book.icon || '📖'}</div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{book.name || book.contentLink}</div>
              <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{book.en || ''}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

KindergartenBooks.displayName = 'KindergartenBooks';
