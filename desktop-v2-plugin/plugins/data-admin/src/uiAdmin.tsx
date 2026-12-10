import { useRef, type CSSProperties, type ReactNode } from 'react';
import { fileToDataUrl } from './adminApi';
import { EmptyHint, StyledButton, boxStyle } from './ui';

export const inputStyle: CSSProperties = {
  border: '1px solid rgba(128,128,128,.35)',
  borderRadius: 6,
  padding: '5px 8px',
  fontSize: 13,
  background: 'rgba(127,127,127,.06)',
  color: 'inherit',
  minWidth: 0,
};

export const selectStyle: CSSProperties = { ...inputStyle, cursor: 'pointer' };
export const textareaStyle: CSSProperties = { ...inputStyle, fontFamily: 'Consolas, Menlo, monospace', lineHeight: 1.5 };
export const toolbarStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flexShrink: 0 };
export const mutedStyle: CSSProperties = { fontSize: 12, opacity: 0.7 };

export function PageFrame({
  children,
  status,
  error,
}: {
  children: ReactNode;
  status: string;
  error?: string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, padding: 12, gap: 10, boxSizing: 'border-box' }}>
      {error ? (
        <div style={{ padding: '8px 10px', borderRadius: 6, background: 'rgba(255,77,79,.14)', color: '#ff7875', fontSize: 12, flexShrink: 0, wordBreak: 'break-word' }}>
          {error}
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>{children}</div>
      <div style={{ flexShrink: 0, fontSize: 12, padding: '5px 10px', borderRadius: 4, background: 'rgba(22,119,255,.12)', whiteSpace: 'pre-wrap', maxHeight: 90, overflow: 'auto' }}>
        {status}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, minWidth: 0 }}>
      <span style={{ opacity: 0.75 }}>{label}</span>
      {children}
    </label>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function Select({
  value,
  options,
  onChange,
  style,
  ariaLabel,
}: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  style?: CSSProperties;
  ariaLabel?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      style={{ ...selectStyle, ...style }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}

export function Modal({
  title,
  onClose,
  children,
  width = 720,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}
    >
      <div
        role="dialog"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        style={{ width: '100%', maxWidth: width, maxHeight: '88vh', overflow: 'auto', borderRadius: 10, padding: 16, background: 'var(--panel-bg, #fff)', color: 'inherit', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
          <strong style={{ fontSize: 14 }}>{title}</strong>
          <StyledButton onClick={onClose}>✕</StyledButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface Column<T> {
  key: string;
  title: string;
  width?: number;
  render?: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  selectedKeys,
  onSelectionChange,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: string;
  selectedKeys?: string[];
  onSelectionChange?: (keys: string[]) => void;
}) {
  const cell: CSSProperties = { padding: '5px 7px', borderBottom: '1px solid rgba(128,128,128,.16)', fontSize: 12, verticalAlign: 'top' };
  const header: CSSProperties = { ...cell, position: 'sticky', top: 0, background: 'rgba(127,127,127,.12)', zIndex: 1, fontWeight: 600 };
  const toggle = onSelectionChange
    ? (key: string) => {
        const set = new Set(selectedKeys ?? []);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        onSelectionChange([...set]);
      }
    : undefined;
  return (
    <div style={{ ...boxStyle, flex: 1, minHeight: 0, overflow: 'auto', padding: 0 }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
        <thead>
          <tr>
            {toggle ? <th style={{ ...header, width: 30 }} /> : null}
            {columns.map((column) => (
              <th key={column.key} style={{ ...header, width: column.width }}>{column.title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            return (
              <tr key={key}>
                {toggle ? (
                  <td style={cell}>
                    <input
                      type="checkbox"
                      aria-label={`select ${key}`}
                      checked={(selectedKeys ?? []).includes(key)}
                      onChange={() => toggle(key)}
                    />
                  </td>
                ) : null}
                {columns.map((column) => (
                  <td key={column.key} style={cell}>{column.render ? column.render(row) : String((row as Record<string, unknown>)[column.key] ?? '')}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 ? <EmptyHint text={empty} /> : null}
    </div>
  );
}

export function SelectAllButton({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function ProgressLine({ done, total, text }: { done: number; total: number; text?: string }) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div style={{ fontSize: 12, flexShrink: 0 }}>
      <div style={{ marginBottom: 3 }}>{text || `${done} / ${total}`}</div>
      <div style={{ height: 6, borderRadius: 3, background: 'rgba(128,128,128,.2)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${percent}%`, background: '#1677ff' }} />
      </div>
    </div>
  );
}

export function FilePicker({
  accept,
  label,
  onPick,
  disabled,
}: {
  accept: string;
  label: string;
  onPick: (file: File, dataUrl: string) => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          void fileToDataUrl(file).then((dataUrl) => onPick(file, dataUrl)).catch(() => onPick(file, ''));
        }}
      />
      <StyledButton onClick={() => ref.current?.click()} disabled={disabled}>{label}</StyledButton>
    </>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { value: T; label: string }[];
  active: T;
  onChange: (value: T) => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid rgba(128,128,128,.22)', flexShrink: 0 }}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          onClick={() => onChange(tab.value)}
          style={{
            border: 'none',
            borderBottom: active === tab.value ? '2px solid #1677ff' : '2px solid transparent',
            background: 'transparent',
            color: 'inherit',
            padding: '6px 14px',
            cursor: 'pointer',
            fontSize: 13,
            fontWeight: active === tab.value ? 600 : 400,
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
