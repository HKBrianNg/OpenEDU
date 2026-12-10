import type { CSSProperties, ReactNode } from 'react';

type ButtonVariant = 'default' | 'primary' | 'danger';
type BadgeTone = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'default';

const panelStyle: CSSProperties = {
  border: '1px solid rgba(128,128,128,.22)',
  borderRadius: 8,
  padding: 16,
  background: 'rgba(127,127,127,.05)',
  marginBottom: 16,
};

const mutedStyle: CSSProperties = { opacity: 0.7 };

export function Panel({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section style={panelStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function ActionButton({
  onClick,
  children,
  variant = 'default',
  disabled = false,
  title,
}: {
  onClick?: () => void;
  children: ReactNode;
  variant?: ButtonVariant;
  disabled?: boolean;
  title?: string;
}) {
  const accent = variant === 'primary' ? '#1677ff' : variant === 'danger' ? '#ff4d4f' : '#d9d9d9';
  const style: CSSProperties = {
    border: `1px solid ${accent}`,
    background: variant === 'default' ? 'transparent' : accent,
    color: variant === 'default' ? 'inherit' : '#fff',
    borderRadius: 6,
    padding: '4px 10px',
    fontSize: 12,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    whiteSpace: 'nowrap',
  };
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} style={style}>
      {children}
    </button>
  );
}

const badgeColors: Record<BadgeTone, string> = {
  green: '#2e7d32',
  blue: '#1565c0',
  orange: '#ef6c00',
  red: '#c62828',
  purple: '#6a1b9a',
  default: '#6b7280',
};

export function Badge({ tone = 'default', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '2px 8px',
        borderRadius: 4,
        background: badgeColors[tone],
        color: '#fff',
        fontSize: 11,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

export function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export function JsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <details style={{ marginTop: 8, border: '1px solid rgba(128,128,128,.22)', borderRadius: 6, padding: '6px 8px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 12 }}>{label}</summary>
      <pre
        style={{
          margin: '8px 0 0',
          maxHeight: 260,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          fontFamily: 'Consolas, monospace',
          fontSize: 12,
          color: 'inherit',
        }}
      >
        {formatJson(value)}
      </pre>
    </details>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 720,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(0,0,0,.45)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: width,
          maxHeight: '86vh',
          overflow: 'auto',
          borderRadius: 8,
          background: 'Canvas',
          color: 'CanvasText',
          boxShadow: '0 12px 32px rgba(0,0,0,.25)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderBottom: '1px solid rgba(128,128,128,.22)' }}>
          <strong style={{ fontSize: 14 }}>{title}</strong>
          <button
            type="button"
            aria-label="close"
            onClick={onClose}
            style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 16 }}
          >
            ✕
          </button>
        </div>
        <div style={{ padding: 16 }}>{children}</div>
        {footer && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 16px', borderTop: '1px solid rgba(128,128,128,.22)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusBar({ text, kind = 'info' }: { text: string; kind?: 'error' | 'success' | 'info' }) {
  if (!text) return null;
  const color = kind === 'error' ? '#c62828' : kind === 'success' ? '#2e7d32' : '#1565c0';
  return (
    <div
      role="status"
      style={{
        border: `1px solid ${color}`,
        borderRadius: 6,
        padding: '8px 10px',
        marginBottom: 12,
        color,
        fontSize: 12,
        wordBreak: 'break-word',
      }}
    >
      {text}
    </div>
  );
}

export function EmptyHint({ text }: { text: string }) {
  return <div style={{ padding: 24, textAlign: 'center', fontSize: 12, ...mutedStyle }}>{text}</div>;
}

export function InfoRows({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '116px 1fr', gap: '6px 10px', fontSize: 12 }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: 'contents' }}>
          <span style={mutedStyle}>{label}</span>
          <span style={{ wordBreak: 'break-all' }}>{value}</span>
        </div>
      ))}
    </div>
  );
}

export interface Column<T> {
  key: string;
  title: string;
  width?: number;
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  emptyText,
}: {
  rows: T[];
  columns: Array<Column<T>>;
  rowKey: (row: T, index: number) => string;
  emptyText: string;
}) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                style={{
                  width: column.width,
                  textAlign: 'left',
                  padding: '6px 8px',
                  borderBottom: '1px solid rgba(128,128,128,.28)',
                  whiteSpace: 'nowrap',
                }}
              >
                {column.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} style={{ padding: 16, textAlign: 'center', ...mutedStyle }}>
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={rowKey(row, index)}>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    style={{ padding: '6px 8px', borderBottom: '1px solid rgba(128,128,128,.14)', verticalAlign: 'middle' }}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({
  page,
  pageCount,
  label,
  prevLabel,
  nextLabel,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  label: string;
  prevLabel: string;
  nextLabel: string;
  onPageChange: (page: number) => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 10, fontSize: 12 }}>
      <ActionButton onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
        {prevLabel}
      </ActionButton>
      <span>{label.replace('{n}', String(page)).replace('{total}', String(pageCount))}</span>
      <ActionButton onClick={() => onPageChange(page + 1)} disabled={page >= pageCount}>
        {nextLabel}
      </ActionButton>
    </div>
  );
}
