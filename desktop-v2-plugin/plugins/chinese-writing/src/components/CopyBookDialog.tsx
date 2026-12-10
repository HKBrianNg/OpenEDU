// 由 desktop/src/pages/HanziWriting/components/CopyBookDialog.tsx 迁移；antd 改为内联样式与本地提示。

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import '../copybook.css';
import type { Translate } from '../i18n';
import type { HanziChar, ScriptMode } from '../types';
import { downloadCopyBookPdf } from '../utils/copybookPdf';
import { loadCopyBookItems, paginate } from '../utils/copybook';
import type { CopyBookItem, CopyBookLayout } from '../utils/copybook';
import CopyBookPage from './CopyBookPage';

interface CopyBookDialogProps {
  entries: HanziChar[];
  script: ScriptMode;
  onClose: () => void;
  t: Translate;
}

export default function CopyBookDialog({ entries, script, onClose, t }: CopyBookDialogProps) {
  const [layout, setLayout] = useState<CopyBookLayout>('row');
  const [items, setItems] = useState<CopyBookItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    loadCopyBookItems(entries, script)
      .then((got) => {
        if (alive) setItems(got);
      })
      .catch((e: unknown) => {
        if (alive) setLoadError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [entries, script]);

  const pages = useMemo(() => (items ? paginate(items, layout) : []), [items, layout]);

  const onDownload = async () => {
    if (!items) return;
    setDownloading(true);
    setNotice('');
    try {
      await downloadCopyBookPdf(pages, layout, filename(script));
      setNotice(t('hanziwriting.copyBook.downloaded'));
    } catch (e) {
      setNotice(t('hanziwriting.copyBook.downloadFailed'));
      console.error(e);
    } finally {
      setDownloading(false);
    }
  };

  const onPrint = () => window.print();

  return createPortal(
    <div className="copybook-root" role="dialog" aria-label="copy book">
      <div className="copybook-backdrop" onClick={onClose} />
      <div className="copybook-panel">
        <div className="copybook-toolbar">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <ActionButton
              small
              active={layout === 'row'}
              onClick={() => setLayout('row')}
            >
              {t('hanziwriting.copyBook.layoutRow')}
            </ActionButton>
            <ActionButton
              small
              active={layout === 'grid'}
              onClick={() => setLayout('grid')}
            >
              {t('hanziwriting.copyBook.layoutGrid')}
            </ActionButton>
          </div>
          <span className="copybook-stat">
            {items ? `${items.length} ${t('hanziwriting.copyBook.chars')}` : '…'} ·{' '}
            {pages.length} {t('hanziwriting.copyBook.pages')}
          </span>
          {notice && (
            <span className="copybook-stat" style={{ color: '#1677ff' }}>
              {notice}
            </span>
          )}
          <div style={{ flex: 1 }} />
          <ActionButton onClick={onPrint} disabled={!items}>
            🖨 {t('hanziwriting.copyBook.print')}
          </ActionButton>
          <ActionButton primary onClick={onDownload} disabled={!items || downloading}>
            ⬇ {downloading ? '…' : ''} {t('hanziwriting.copyBook.download')}
          </ActionButton>
          <ActionButton onClick={onClose}>✕</ActionButton>
        </div>

        {loadError ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#c00' }}>{loadError}</div>
        ) : !items ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>
            {t('hanziwriting.loadingStrokes')}
          </div>
        ) : (
          <div className="copybook-scroll">
            {pages.map((page, i) => (
              <div key={i} className="copybook-page-wrap">
                <CopyBookPage
                  items={page}
                  layout={layout}
                  pageIndex={i}
                  pageCount={pages.length}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function filename(script: ScriptMode): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate(),
  ).padStart(2, '0')}`;
  return script === 'traditional' ? `hanzi-copybook-traditional-${ymd}` : `hanzi-copybook-${ymd}`;
}

function ActionButton({
  children,
  onClick,
  disabled = false,
  primary = false,
  active = false,
  small = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  active?: boolean;
  small?: boolean;
}) {
  const style: CSSProperties = {
    padding: small ? '4px 10px' : '6px 14px',
    borderRadius: 6,
    border: `1px solid ${primary || active ? '#1677ff' : '#d9d9d9'}`,
    background: primary ? '#1677ff' : active ? '#e6f4ff' : '#fff',
    color: primary ? '#fff' : active ? '#1677ff' : '#333',
    fontSize: small ? 12 : 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    whiteSpace: 'nowrap',
  };
  return (
    <button type="button" disabled={disabled} onClick={onClick} style={style}>
      {children}
    </button>
  );
}
