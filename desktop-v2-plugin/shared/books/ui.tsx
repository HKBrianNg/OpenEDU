import { useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { Translate } from './i18n';
import { speechSupported, type SpeechLang } from './speech';

export const multilineStyle: CSSProperties = { whiteSpace: 'pre-line' };

export function StyledButton({
  onClick,
  children,
  title,
  disabled,
  variant = 'default',
}: {
  onClick?: () => void;
  children: ReactNode;
  title?: string;
  disabled?: boolean;
  variant?: 'default' | 'link' | 'primary';
}) {
  const base: CSSProperties = {
    border: '1px solid #d9d9d9',
    background: '#fff',
    color: '#333',
    borderRadius: 6,
    padding: '5px 12px',
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    whiteSpace: 'nowrap',
  };
  if (variant === 'link') {
    base.border = 'none';
    base.background = 'transparent';
    base.color = '#1677ff';
    base.padding = '4px 0';
  }
  if (variant === 'primary') {
    base.border = '1px solid #1677ff';
    base.background = '#1677ff';
    base.color = '#fff';
  }
  return (
    <button type="button" onClick={onClick} title={title} disabled={disabled} style={base}>
      {children}
    </button>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div style={{ textAlign: 'center', padding: 80, color: '#999' }}>
      <div style={{ fontSize: 28, marginBottom: 12 }}>📚</div>
      {label}
    </div>
  );
}

export function EmptyHint({ text }: { text: string }) {
  return <div style={{ textAlign: 'center', padding: 40, color: '#9ca3af' }}>{text}</div>;
}

export function SheetModal({
  open,
  onClose,
  children,
  width = 'min(880px, 94vw)',
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={{
          width,
          maxHeight: '86vh',
          overflow: 'hidden',
          background: '#fff',
          borderRadius: 20,
          boxShadow: '0 18px 48px rgba(0,0,0,0.24)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

function FallbackImage({
  urls,
  alt,
  width,
}: {
  urls: string[];
  alt: string;
  width: number;
}) {
  const [index, setIndex] = useState(0);
  if (index >= urls.length) return null;
  return (
    <img
      src={urls[index]}
      alt={alt}
      onError={() => setIndex((i) => i + 1)}
      style={{
        width,
        maxWidth: '100%',
        height: 'auto',
        objectFit: 'contain',
        borderRadius: 8,
        border: '1px solid #eee',
        background: '#fafafa',
      }}
    />
  );
}

/** imageLink 是逗号分隔裸文件名；逐个候选 URL 回退，全失败则隐藏 */
export function ImageRow({
  links,
  width = 160,
  urlsFor,
}: {
  links: string[];
  width?: number;
  urlsFor: (link: string) => string[];
}) {
  const images = links
    .map((link) => ({ link, urls: urlsFor(link) }))
    .filter((x) => x.urls.length > 0);
  if (!images.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
      {images.map(({ link, urls }, i) => (
        <FallbackImage key={`${link}-${i}-${urls.join('|')}`} urls={urls} alt={link} width={width} />
      ))}
    </div>
  );
}

/** 可点击朗读的文字块；有 mp3 或浏览器 TTS 时才可点 */
export function SpeakText({
  text,
  lang,
  speaking,
  onToggle,
  style,
  canSpeak,
  t,
}: {
  text: string;
  lang: SpeechLang;
  speaking: boolean;
  onToggle: () => void;
  style?: CSSProperties;
  canSpeak?: boolean;
  t: Translate;
}) {
  const interactive = (canSpeak ?? speechSupported) && String(text || '').trim().length > 0;
  const shared = {
    role: 'button' as const,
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
    title: interactive ? (speaking ? t('books.kindergarten.reading') : t('books.kindergarten.tapToRead')) : undefined,
  };
  if (!interactive) return <div lang={lang} style={style}>{text}</div>;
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
      {text}
    </div>
  );
}
