import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ContentApi } from '../../../shared/pluginTypes';
import { chapterTheme, KNOWLEDGE_COURSE_ID, type ChapterTheme } from './constants';
import type { Translate } from './i18n';
import { itemIcon } from './itemIcons';
import { getCachedCount, useChapterItems, useKnowledgeIndex } from './knowledgeHooks';
import { Modal } from './Modal';
import type { KnowledgeChapter, KnowledgeIndex, KnowledgeItem } from './types';
import { useSentenceSpeech, type SpeechLang } from './useSentenceSpeech';
import { knowledgeAudioPath } from './voiceAssets';

interface Props {
  contentApi: ContentApi;
  t: Translate;
}

interface SpeechProps {
  role: 'button';
  tabIndex: 0;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  title: string;
}

export function KnowledgeBase({ contentApi, t }: Props) {
  const { data, loading, error } = useKnowledgeIndex(contentApi);
  const [open, setOpen] = useState<{ chapter: KnowledgeChapter; index: number } | null>(null);

  if (loading) {
    return <div style={{ padding: 80, textAlign: 'center', color: '#999' }}>{t('knowledgebase.loading')}</div>;
  }
  if (error) {
    return (
      <div style={{ padding: 40, color: '#d93025', textAlign: 'center' }}>
        <h3>{t('knowledgebase.loadFailed')}</h3>
        <p style={{ fontSize: 13 }}>{error}</p>
      </div>
    );
  }
  if (!data) return null;

  if (open) {
    return (
      <ItemGallery
        contentApi={contentApi}
        t={t}
        index={data}
        chapter={open.chapter}
        chapterIndex={open.index}
        onBack={() => setOpen(null)}
      />
    );
  }

  return <ChapterHome t={t} index={data} onSelect={(chapter, index) => setOpen({ chapter, index })} />;
}

function ChapterHome({
  index,
  t,
  onSelect,
}: {
  index: KnowledgeIndex;
  t: Translate;
  onSelect: (chapter: KnowledgeChapter, chapterIndex: number) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: 18 }}>
        {index.chapters.map((chapter, i) => {
          const theme = chapterTheme(chapter.contentLink, i);
          const count = getCachedCount(chapter.contentLink);
          const isHovered = hovered === chapter.contentLink;
          return (
            <div
              key={chapter.contentLink}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(chapter, i)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelect(chapter, i);
                }
              }}
              onMouseEnter={() => setHovered(chapter.contentLink)}
              onMouseLeave={() => setHovered(null)}
              style={{
                position: 'relative',
                borderRadius: 20,
                padding: '22px 18px 20px',
                cursor: 'pointer',
                background: `linear-gradient(160deg, ${theme.soft} 0%, #ffffff 72%)`,
                boxShadow: isHovered ? `0 12px 26px ${theme.color}33` : '0 4px 14px rgba(0,0,0,0.06)',
                transform: isHovered ? 'translateY(-4px)' : 'none',
                transition: 'transform 0.18s ease, box-shadow 0.18s ease',
              }}
            >
              <div style={{ fontSize: 40, lineHeight: 1, marginBottom: 12 }}>{theme.icon}</div>
              <div style={{ fontSize: 19, fontWeight: 700, color: theme.color, marginBottom: 2 }}>{chapter.name}</div>
              <div style={{ fontSize: 12, color: '#9aa0a6' }}>{chapter.en}</div>
              {count !== null && (
                <span
                  style={{
                    display: 'inline-block',
                    marginTop: 14,
                    padding: '2px 10px',
                    borderRadius: 99,
                    background: '#fff',
                    color: theme.color,
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {count}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ItemGallery({
  contentApi,
  t,
  index: _index,
  chapter,
  chapterIndex,
  onBack,
}: {
  contentApi: ContentApi;
  t: Translate;
  index: KnowledgeIndex;
  chapter: KnowledgeChapter;
  chapterIndex: number;
  onBack: () => void;
}) {
  const theme = chapterTheme(chapter.contentLink, chapterIndex);
  const { items, loading, error } = useChapterItems(contentApi, chapter);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh');

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ marginBottom: 20 }}>
        <button type="button" onClick={onBack} style={navButton(theme.color)}>
          ← {t('knowledgebase.backToChapters')}
        </button>
        <button
          type="button"
          onClick={() => setZhReadMode((mode) => (mode === 'zh' ? 'yue' : 'zh'))}
          title={t('knowledgebase.zhReadTip')}
          style={{
            ...navButton(zhReadMode === 'yue' ? '#722ed1' : theme.color),
            marginLeft: 10,
            background: zhReadMode === 'yue' ? '#f9f0ff' : '#fff',
            borderColor: zhReadMode === 'yue' ? '#d3adf9' : '#e0e0e0',
          }}
        >
          🎙 {zhReadMode === 'yue' ? t('knowledgebase.zhReadYue') : t('knowledgebase.zhReadNormal')}
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          marginBottom: 24,
          padding: '16px 20px',
          borderRadius: 18,
          background: `linear-gradient(120deg, ${theme.soft} 0%, #ffffff 80%)`,
        }}
      >
        <span style={{ fontSize: 38 }}>{theme.icon}</span>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, color: theme.color }}>{chapter.name}</h2>
          <div style={{ color: '#999', fontSize: 14, fontStyle: 'italic' }}>{chapter.en}</div>
        </div>
        {items && <span style={{ padding: '4px 14px', borderRadius: 99, background: '#fff', color: theme.color }}>{items.length}</span>}
      </div>

      {loading && <div style={{ padding: 60, textAlign: 'center', color: '#999' }}>{t('knowledgebase.loading')}</div>}
      {error && <div style={{ padding: 32, color: '#d93025', textAlign: 'center' }}>{t('knowledgebase.loadFailed')}: {error}</div>}
      {!loading && !error && items?.length === 0 && (
        <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>{t('knowledgebase.noContent')}</div>
      )}

      {!loading && !error && items && items.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 18 }}>
          {items.map((item, i) => (
            <ItemCard key={`${item.title.zh}-${i}`} item={item} theme={theme} onOpen={() => setOpenIndex(i)} />
          ))}
        </div>
      )}

      <ItemDetailModal
        contentApi={contentApi}
        t={t}
        open={openIndex !== null}
        items={items ?? []}
        index={openIndex ?? 0}
        theme={theme}
        chapterName={chapter.name}
        stem={chapter.contentLink.replace(/\.json$/i, '')}
        zhReadMode={zhReadMode}
        onIndexChange={setOpenIndex}
        onClose={() => setOpenIndex(null)}
      />
    </div>
  );
}

function navButton(color: string) {
  return {
    borderRadius: 99,
    border: '1px solid #e0e0e0',
    background: '#fff',
    color,
    cursor: 'pointer',
    padding: '6px 16px',
    fontSize: 14,
    fontWeight: 600,
  };
}

function ItemCard({
  item,
  theme,
  onOpen,
}: {
  item: KnowledgeItem;
  theme: ChapterTheme;
  onOpen: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        borderRadius: 18,
        overflow: 'hidden',
        background: '#fff',
        cursor: 'pointer',
        boxShadow: hovered ? `0 12px 26px ${theme.color}33` : '0 4px 14px rgba(0,0,0,0.07)',
        transform: hovered ? 'translateY(-4px)' : 'none',
        transition: 'transform 0.18s ease, box-shadow 0.18s ease',
      }}
    >
      <div style={{ height: 150, background: theme.soft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: 56 }}>{itemIcon(item.title.zh, theme.icon)}</span>
      </div>
      <div style={{ padding: '14px 16px 16px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.45 }}>{item.title.zh}</div>
        <div style={{ fontSize: 12, color: '#a0a0a0', lineHeight: 1.4 }}>{item.title.en}</div>
      </div>
    </div>
  );
}

function ItemDetailModal({
  contentApi,
  t,
  open,
  items,
  index,
  theme,
  chapterName,
  stem,
  zhReadMode,
  onIndexChange,
  onClose,
}: {
  contentApi: ContentApi;
  t: Translate;
  open: boolean;
  items: KnowledgeItem[];
  index: number;
  theme: ChapterTheme;
  chapterName: string;
  stem: string;
  zhReadMode: 'zh' | 'yue';
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const { supported, sentences, activeIndex, speakingLang, speakingText, toggle, stop } = useSentenceSpeech();
  const item = items[index];
  const readYue = zhReadMode === 'yue';
  const zhSpeechLang: SpeechLang = readYue ? 'zh-HK' : 'zh-CN';

  useEffect(() => {
    stop();
  }, [index, stop]);

  useEffect(() => {
    if (!open) stop();
  }, [open, stop]);

  if (!item) return null;

  const audioUrl = (part: 'title' | 'content', lang: 'zh' | 'en' | 'yue', text: string): string | undefined => {
    if (!text || !stem) return undefined;
    return contentApi.assetUrl(
      KNOWLEDGE_COURSE_ID,
      knowledgeAudioPath({
        stem,
        index,
        titleZh: item.title.zh,
        titleEn: item.title.en,
        part,
        lang,
      }),
    );
  };
  const zhAudioUrl = (part: 'title' | 'content', text: string) =>
    audioUrl(part, readYue ? 'yue' : 'zh', text);

  const renderBody = (text: string, lang: SpeechLang) => {
    if (speakingLang === lang && speakingText === text && sentences.length > 0) {
      return (
        <span>
          {sentences.map((sentence, i) => (
            <span
              key={i}
              style={{
                background: i === activeIndex ? '#ffe58f' : 'transparent',
                borderRadius: 4,
              }}
            >
              {sentence}
              {lang === 'en-US' && i < sentences.length - 1 ? ' ' : ''}
            </span>
          ))}
        </span>
      );
    }
    return <>{text}</>;
  };

  const speechProps = (text: string, lang: SpeechLang, audio?: string): SpeechProps => ({
    role: 'button',
    tabIndex: 0,
    onClick: () => toggle(text, lang, audio),
    onKeyDown: (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle(text, lang, audio);
      }
    },
    title: supported
      ? readYue && lang === 'zh-HK'
        ? t('knowledgebase.tapToReadYue')
        : t('knowledgebase.tapToRead')
      : t('knowledgebase.speechNotSupported'),
  });

  const isFirst = index <= 0;
  const isLast = index >= items.length - 1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="min(880px, 94vw)"
      title={
        <div style={{ fontSize: 12, color: theme.color, fontWeight: 600 }}>{chapterName}</div>
      }
    >
      <div style={{ background: theme.soft, padding: '14px 24px 12px' }}>
        <div
          style={{ fontSize: 20, fontWeight: 700, cursor: supported ? 'pointer' : 'default' }}
          {...speechProps(item.title.zh, zhSpeechLang, zhAudioUrl('title', item.title.zh))}
        >
          {item.title.zh}
        </div>
        <div
          style={{ color: '#888', fontSize: 13, fontStyle: 'italic', marginTop: 2, cursor: supported ? 'pointer' : 'default' }}
          {...speechProps(item.title.en, 'en-US', audioUrl('title', 'en', item.title.en))}
        >
          {item.title.en}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', padding: '14px 24px 16px' }}>
        <div
          style={{
            flex: '0 0 200px',
            width: 200,
            height: 200,
            borderRadius: 14,
            background: theme.soft,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 96,
          }}
        >
          {itemIcon(item.title.zh, theme.icon)}
        </div>
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <ContentBlock
            label={t('juniorEncyclopedia.chinese')}
            color="#333"
            fontSize={15}
            accent={theme.color}
            speaking={speakingLang === zhSpeechLang && speakingText === item.content.zh}
            hint={speakingLang === zhSpeechLang ? t('knowledgebase.reading') : t('knowledgebase.tapToRead')}
            speech={speechProps(item.content.zh, zhSpeechLang, zhAudioUrl('content', item.content.zh))}
          >
            {renderBody(item.content.zh, zhSpeechLang)}
          </ContentBlock>
          <ContentBlock
            label={t('juniorEncyclopedia.english')}
            color="#666"
            fontSize={14}
            accent={theme.color}
            speaking={speakingLang === 'en-US' && speakingText === item.content.en}
            hint={speakingLang === 'en-US' ? t('knowledgebase.reading') : t('knowledgebase.tapToRead')}
            speech={speechProps(item.content.en, 'en-US', audioUrl('content', 'en', item.content.en))}
          >
            {renderBody(item.content.en, 'en-US')}
          </ContentBlock>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 24px 14px',
          borderTop: '1px solid #f0f0f0',
        }}
      >
        <button
          type="button"
          disabled={isFirst}
          onClick={() => onIndexChange(index - 1)}
          style={{ ...navButton('#444'), opacity: isFirst ? 0.4 : 1, cursor: isFirst ? 'not-allowed' : 'pointer' }}
        >
          ← {t('knowledgebase.prev')}
        </button>
        <span style={{ fontSize: 13, color: '#999' }}>{index + 1} / {items.length}</span>
        <button
          type="button"
          disabled={isLast}
          onClick={() => onIndexChange(index + 1)}
          style={{ ...navButton('#444'), opacity: isLast ? 0.4 : 1, cursor: isLast ? 'not-allowed' : 'pointer' }}
        >
          {t('knowledgebase.next')} →
        </button>
      </div>
    </Modal>
  );
}

function ContentBlock({
  label,
  color,
  fontSize,
  accent,
  speaking,
  hint,
  speech,
  children,
}: {
  label: string;
  color: string;
  fontSize: number;
  accent: string;
  speaking: boolean;
  hint: string;
  speech: SpeechProps;
  children: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#aaa', letterSpacing: 1 }}>{label}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: speaking ? accent : '#ccc' }}>
          {speaking ? `🔊 ${hint}` : `🔈 ${hint}`}
        </span>
      </div>
      <div
        {...speech}
        style={{
          fontSize,
          lineHeight: 1.75,
          color,
          cursor: 'pointer',
          borderRadius: 8,
          padding: '6px 8px',
          background: speaking ? '#fffbe6' : 'transparent',
        }}
      >
        {children}
      </div>
    </div>
  );
}
