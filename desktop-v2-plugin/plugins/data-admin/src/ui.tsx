import type { CSSProperties, ReactNode } from 'react';
import { AUDIO_EXTS, IMAGE_EXTS, TEXT_EXTS, VIDEO_EXTS } from './dataHelpers';
import type { DataTreeNode } from './types';

export const boxStyle: CSSProperties = {
  border: '1px solid rgba(128,128,128,.22)',
  borderRadius: 6,
  padding: 8,
  background: 'rgba(127,127,127,.05)',
};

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
  variant?: 'default' | 'primary';
}) {
  const style: CSSProperties = {
    border: variant === 'primary' ? '1px solid #1677ff' : '1px solid #d9d9d9',
    background: variant === 'primary' ? '#1677ff' : 'transparent',
    color: variant === 'primary' ? '#fff' : 'inherit',
    borderRadius: 6,
    padding: '5px 12px',
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    whiteSpace: 'nowrap',
  };
  return (
    <button type="button" onClick={onClick} title={title} disabled={disabled} style={style}>
      {children}
    </button>
  );
}

export function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: '4px 8px', fontSize: 12 }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: 'contents' }}>
          <span style={{ opacity: 0.65 }}>{label}</span>
          <span style={{ wordBreak: 'break-all' }}>{value}</span>
        </div>
      ))}
    </div>
  );
}

export function EmptyHint({ text }: { text: string }) {
  return <div style={{ textAlign: 'center', padding: 36, color: '#9ca3af', fontSize: 12 }}>{text}</div>;
}

export function StatusTag({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-block',
        borderRadius: 4,
        padding: '2px 8px',
        fontSize: 12,
        color: '#fff',
        background: color,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

/** 按扩展名选择预览方式：文本 / 图片 / 音频 / 视频 */
export function Preview({
  url,
  ext,
  text,
  noPreview,
}: {
  url: string;
  ext: string;
  text?: string;
  noPreview: string;
}) {
  if (TEXT_EXTS.has(ext)) {
    return (
      <pre
        style={{
          margin: 0,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          fontFamily: 'Consolas, monospace',
          fontSize: 12,
          color: 'inherit',
        }}
      >
        {text ?? ''}
      </pre>
    );
  }
  if (IMAGE_EXTS.has(ext)) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', height: '100%' }}>
        <img src={url} alt={url} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      </div>
    );
  }
  if (AUDIO_EXTS.has(ext)) {
    return <audio controls src={url} style={{ width: '100%' }} />;
  }
  if (VIDEO_EXTS.has(ext)) {
    return <video controls src={url} style={{ width: '100%', maxHeight: '100%' }} />;
  }
  return <EmptyHint text={noPreview} />;
}

export function DirectoryTree({
  nodes,
  expandedKeys,
  loadedKeys,
  loadingKeys,
  selectedKey,
  onToggle,
  onSelect,
}: {
  nodes: DataTreeNode[];
  expandedKeys: ReadonlySet<string>;
  loadedKeys: ReadonlySet<string>;
  loadingKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onToggle: (node: DataTreeNode) => void;
  onSelect: (node: DataTreeNode) => void;
}) {
  function renderNodes(items: DataTreeNode[], depth: number): ReactNode[] {
    return items.map((node) => {
      const expanded = expandedKeys.has(node.key);
      const selected = selectedKey === node.key;
      const row: ReactNode = (
        <div key={node.key} style={{ display: 'flex', alignItems: 'center' }}>
          {node.isLeaf ? (
            <span style={{ width: 18, flexShrink: 0 }} />
          ) : (
            <button
              type="button"
              aria-expanded={expanded}
              title={expanded ? 'collapse' : 'expand'}
              onClick={() => onToggle(node)}
              style={{
                width: 18,
                flexShrink: 0,
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 11,
                padding: 0,
              }}
            >
              {expanded ? '▾' : '▸'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelect(node)}
            style={{
              flex: 1,
              minWidth: 0,
              textAlign: 'left',
              border: 'none',
              background: selected ? 'rgba(22,119,255,.18)' : 'transparent',
              color: 'inherit',
              borderRadius: 4,
              cursor: 'pointer',
              fontSize: 12,
              padding: '3px 4px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden style={{ marginRight: 4 }}>
              {node.icon ?? (node.isLeaf ? '📄' : '📁')}
            </span>
            {node.title}
            {loadingKeys.has(node.key) ? ' …' : ''}
          </button>
        </div>
      );
      let children: ReactNode = null;
      if (!node.isLeaf && expanded) {
        children = node.children?.length ? (
          renderNodes(node.children, depth + 1)
        ) : loadedKeys.has(node.key) ? (
          <div key={`${node.key}-empty`} style={{ paddingLeft: (depth + 1) * 14 + 22, fontSize: 11, opacity: 0.6 }}>
            （空）
          </div>
        ) : null;
      }
      return [
        <div key={`${node.key}-row`} style={{ paddingLeft: depth * 14 }}>
          {row}
        </div>,
        children,
      ];
    });
  }

  return <div style={{ marginTop: 8, fontSize: 12 }}>{renderNodes(nodes, 0)}</div>;
}
