// desktop/src/pages/books/KindergartenBooks/index.tsx
//
// 书籍 → 幼稚园图书：
//   Books/data.json → books[]（书名 + contentLink）
//   点书 → Books/content/<contentLink>.json → { chapters: [{ content: [...] }] }

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Button, Card, Empty, Image, Spin, Typography } from 'antd';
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
  getCourseContentUrl,
  getCourseDataUrl,
} from '../../../utils/coursePath';
import { safeJsonFetch } from '../../../utils/safeFetch';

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

/** 可点击朗读的文字块；speechSupported=false 时退化成普通文字 */
function SpeakText({
  text,
  lang,
  speaking,
  onToggle,
  style,
}: {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  onToggle: () => void;
  style?: CSSProperties;
}) {
  const { t } = useLocale();
  const shared = {
    role: 'button',
    tabIndex: 0,
    onClick: speechSupported ? onToggle : undefined,
    onKeyDown: speechSupported
      ? (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }
      : undefined,
    title: speechSupported
      ? speaking
        ? t('books.kindergarten.reading')
        : t('books.kindergarten.tapToRead')
      : undefined,
  };
  const block: ReactNode = <>{text}</>;
  if (!speechSupported) return <div lang={lang} style={style}>{block}</div>;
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

export function KindergartenBooks() {
  const { t } = useLocale();
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookInfo | null>(null);
  const [content, setContent] = useState<BookContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  /** 正在朗读的 key（章节下标-条目下标-语言），再点一次停 */
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);

  const stopSpeech = useCallback(() => {
    speechRef.current?.cancel();
    speechRef.current = null;
    stopAllSpeech();
    setSpeakingKey(null);
  }, []);

  const toggleSpeech = useCallback(
    (key: string, text: string, lang: SpeechLang) => {
      if (!speechSupported || !text.trim()) return;
      if (speakingKey === key) {
        stopSpeech();
        return;
      }
      speechRef.current = speak({
        text,
        lang,
        onEnd: () => {
          speechRef.current = null;
          setSpeakingKey((prev) => (prev === key ? null : prev));
        },
      });
      setSpeakingKey(key);
    },
    [speakingKey, stopSpeech],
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

  useEffect(() => () => stopAllSpeech(), []);

  /** 点书：按 contentLink 拉取该书内容 */
  const openBook = useCallback(async (book: BookInfo) => {
    stopSpeech();
    setSelected(book);
    setContent(null);
    setContentError(null);
    setContentLoading(true);
    try {
      const data = await safeJsonFetch<BookContent>(
        withCacheBust(getCourseContentUrl(COURSE_ID, String(book.contentLink))),
      );
      setContent(data);
    } catch (e) {
      setContentError(e instanceof Error ? e.message : String(e));
    } finally {
      setContentLoading(false);
    }
  }, [stopSpeech]);

  const back = useCallback(() => {
    stopSpeech();
    setSelected(null);
    setContent(null);
    setContentError(null);
  }, [stopSpeech]);

  /** 图片来自手机传输保存目录：data 根/tmp/<contentLink 主名>/<imageLink> */
  const bookImageUrl = (link: string): string | undefined => {
    const stem = String(selected?.contentLink || '').replace(/\.json$/i, '');
    if (!stem || !link) return undefined;
    const dataRoot = getCourseBaseUrl(COURSE_ID).replace(/\/Books\/?$/, '');
    return `${dataRoot}/tmp/${encodeURIComponent(stem)}/${encodeURIComponent(link)}`;
  };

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
          <Button
            size="small"
            loading={contentLoading}
            onClick={() => void openBook(selected)}
            title={t('books.kindergarten.refresh')}
          >
            🔄 {t('books.kindergarten.refresh')}
          </Button>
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

        {content && (
          <>
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              {/* 左：书名 + 目录，点一下朗读 */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <SpeakText
                  text={content.title || selected.name || ''}
                  lang="zh-CN"
                  speaking={speakingKey === 'book-title'}
                  onToggle={() =>
                    toggleSpeech('book-title', content.title || selected.name || '', 'zh-CN')
                  }
                  style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.4 }}
                />
                {content.titleEn && (
                  <SpeakText
                    text={content.titleEn}
                    lang="en-US"
                    speaking={speakingKey === 'book-title-en'}
                    onToggle={() => toggleSpeech('book-title-en', content.titleEn || '', 'en-US')}
                    style={{ fontSize: 14, fontStyle: 'italic', color: '#888' }}
                  />
                )}
                {content.description && (
                  <SpeakText
                    text={displayText(content.description)}
                    lang="zh-CN"
                    speaking={speakingKey === 'book-desc'}
                    onToggle={() =>
                      toggleSpeech('book-desc', displayText(content.description), 'zh-CN')
                    }
                    style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                  />
                )}
                {content.descriptionEn && (
                  <SpeakText
                    text={displayText(content.descriptionEn)}
                    lang="en-US"
                    speaking={speakingKey === 'book-desc-en'}
                    onToggle={() =>
                      toggleSpeech('book-desc-en', displayText(content.descriptionEn), 'en-US')
                    }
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
            {content.chapters?.map((chapter, ci) => (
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
                      text={chapter.title?.zh || chapter.title?.en || `Chapter ${ci + 1}`}
                      lang="zh-CN"
                      speaking={speakingKey === `${ci}-chapter-title`}
                      onToggle={() =>
                        toggleSpeech(
                          `${ci}-chapter-title`,
                          chapter.title?.zh || chapter.title?.en || '',
                          'zh-CN',
                        )
                      }
                      style={{ fontSize: 18, fontWeight: 700, color: '#222' }}
                    />
                    {chapter.title?.zh && chapter.title?.en && (
                      <SpeakText
                        text={chapter.title.en}
                        lang="en-US"
                        speaking={speakingKey === `${ci}-chapter-title-en`}
                        onToggle={() =>
                          toggleSpeech(`${ci}-chapter-title-en`, chapter.title?.en || '', 'en-US')
                        }
                        style={{ fontSize: 12, color: '#999' }}
                      />
                    )}
                    {chapter.description && (
                      <SpeakText
                        text={displayText(chapter.description)}
                        lang="zh-CN"
                        speaking={speakingKey === `${ci}-chapter-desc`}
                        onToggle={() =>
                          toggleSpeech(`${ci}-chapter-desc`, displayText(chapter.description), 'zh-CN')
                        }
                        style={{ fontSize: 14, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                      />
                    )}
                    {chapter.descriptionEn && (
                      <SpeakText
                        text={displayText(chapter.descriptionEn)}
                        lang="en-US"
                        speaking={speakingKey === `${ci}-chapter-desc-en`}
                        onToggle={() =>
                          toggleSpeech(
                            `${ci}-chapter-desc-en`,
                            displayText(chapter.descriptionEn),
                            'en-US',
                          )
                        }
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
                          text={item.title?.zh || item.title?.en || '—'}
                          lang="zh-CN"
                          speaking={speakingKey === titleKey}
                          onToggle={() =>
                            toggleSpeech(
                              titleKey,
                              item.title?.zh || item.title?.en || '',
                              'zh-CN',
                            )
                          }
                          style={{ fontSize: 15, fontWeight: 600, color: '#222' }}
                        />
                        {item.title?.zh && item.title?.en && (
                          <SpeakText
                            text={item.title.en}
                            lang="en-US"
                            speaking={speakingKey === `${titleKey}-en`}
                            onToggle={() =>
                              toggleSpeech(`${titleKey}-en`, item.title?.en || '', 'en-US')
                            }
                            style={{ fontSize: 12, color: '#999' }}
                          />
                        )}
                        {zh && (
                          <SpeakText
                            text={zh}
                            lang="zh-CN"
                            speaking={speakingKey === zhKey}
                            onToggle={() => toggleSpeech(zhKey, zh, 'zh-CN')}
                            style={{ fontSize: 15, lineHeight: 1.7, color: '#333', ...multilineStyle }}
                          />
                        )}
                        {en && (
                          <SpeakText
                            text={en}
                            lang="en-US"
                            speaking={speakingKey === enKey}
                            onToggle={() => toggleSpeech(enKey, en, 'en-US')}
                            style={{ fontSize: 14, lineHeight: 1.7, color: '#666', ...multilineStyle }}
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
            ))}
          </>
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
