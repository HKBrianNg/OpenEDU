import type { ReactNode } from 'react';
import type { PluginLocale } from '../pluginTypes';
import type { Translate } from './i18n';
import type { SportChapter, SportItem } from './types';

const noticeColors = {
  error: { background: '#fff2f0', border: '#ffccc7', text: '#a8071a' },
  warning: { background: '#fffbe6', border: '#ffe58f', text: '#ad6800' },
  info: { background: '#e6f4ff', border: '#91caff', text: '#0958d9' },
};

export function Notice({
  tone,
  children,
}: {
  tone: keyof typeof noticeColors;
  children: ReactNode;
}) {
  const color = noticeColors[tone];
  return (
    <div
      style={{
        padding: '10px 14px',
        borderRadius: 8,
        border: `1px solid ${color.border}`,
        background: color.background,
        color: color.text,
        lineHeight: 1.6,
        marginBottom: 12,
      }}
    >
      {children}
    </div>
  );
}

export function ChapterTabs({
  chapters,
  value,
  locale,
  onChange,
}: {
  chapters: SportChapter[];
  value: string | null;
  locale: PluginLocale;
  onChange: (contentLink: string) => void;
}) {
  const isZh = locale.startsWith('zh');
  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        overflowX: 'auto',
        padding: 4,
        marginBottom: 18,
        background: '#f5f5f5',
        borderRadius: 10,
      }}
    >
      {chapters.map((chapter) => {
        const active = chapter.contentLink === value;
        return (
          <button
            key={chapter.contentLink}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(chapter.contentLink)}
            style={{
              flex: '0 0 auto',
              padding: '7px 16px',
              borderRadius: 8,
              border: active ? '1px solid #1677ff' : '1px solid transparent',
              background: active ? '#fff' : 'transparent',
              color: active ? '#1677ff' : '#555',
              fontWeight: active ? 600 : 400,
              cursor: 'pointer',
            }}
          >
            {isZh ? chapter.name : chapter.en}
          </button>
        );
      })}
    </div>
  );
}

export function SportCard({
  item,
  locale,
  t,
  external,
  onClick,
}: {
  item: SportItem;
  locale: PluginLocale;
  t: Translate;
  external?: boolean;
  onClick: () => void;
}) {
  const isZh = locale.startsWith('zh');
  const title = isZh ? item.chineseName : item.englishName;
  const description = isZh ? item.description : item.descriptionEn;
  const alternateName = isZh ? item.englishName : item.chineseName;
  const tags = [
    item.durationPerEpisode ? `${t('sportsVideo.duration')} ${item.durationPerEpisode}` : '',
    item.channel ? `${t('sportsVideo.channel')} ${item.channel}` : '',
    item.platform ? `${t('sportsVideo.platform')} ${item.platform}` : '',
  ].filter(Boolean);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        padding: 16,
        border: '1px solid #e8e8e8',
        borderRadius: 12,
        background: '#fff',
        boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
      }}
    >
      <div style={{ flex: 1 }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 600 }}>{title}</h3>
        {alternateName && <div style={{ color: '#666', fontSize: 14, marginBottom: 12 }}>{alternateName}</div>}
        {tags.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {tags.map((tag) => (
              <span
                key={tag}
                style={{
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: '#f5f5f5',
                  color: '#666',
                  fontSize: 12,
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        <p style={{ color: '#444', margin: '0 0 16px', minHeight: 44 }}>{description}</p>
      </div>
      <button
        type="button"
        onClick={onClick}
        style={{
          width: '100%',
          padding: '8px 16px',
          borderRadius: 999,
          border: '1px solid #ff4444',
          background: '#ff4444',
          color: '#fff',
          cursor: 'pointer',
          fontSize: 14,
        }}
      >
        {external ? `${t('sportsVideo.openExternal')} ↗` : t('sportsVideo.watch')}
      </button>
    </div>
  );
}

export function openExternalUrl(url: string): void {
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}
