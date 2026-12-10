import type { DataEntry, TextResult } from '../../../shared/pluginTypes';
import type { CompareState, DataTreeNode } from './types';

export const CDN_OPTIONS: { label: string; value: string }[] = [
  { label: 'gcore.jsdelivr.net', value: 'https://gcore.jsdelivr.net/gh/HKBrianNg/img-library@main' },
  { label: 'fastly.jsdelivr.net', value: 'https://fastly.jsdelivr.net/gh/HKBrianNg/img-library@main' },
  { label: 'cdn.jsdelivr.net', value: 'https://cdn.jsdelivr.net/gh/HKBrianNg/img-library@main' },
];

export const TEXT_EXTS = new Set(['lrc', 'txt', 'json', 'md', 'csv', 'xml', 'html', 'htm', 'log', 'js', 'css']);
export const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico']);
export const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac']);
export const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogv', 'mov']);

export function encodeRel(rel: string): string {
  return rel.split('/').map(encodeURIComponent).join('/');
}

export function formatBytes(n: number): string {
  if (!n || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function iconFor(ext: string, isDir: boolean): string {
  if (isDir) return '📁';
  if (IMAGE_EXTS.has(ext)) return '🖼️';
  if (AUDIO_EXTS.has(ext)) return '🎵';
  if (VIDEO_EXTS.has(ext)) return '🎬';
  if (TEXT_EXTS.has(ext)) return '📋';
  return '📄';
}

export function makeRoot(): DataTreeNode {
  return { key: '.', title: 'openEDU', isLeaf: false };
}

/** 目录在前、文件在后；同组内按标题排序 */
export function sortEntries(entries: DataEntry[]): DataEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

export function entryToNode(entry: DataEntry): DataTreeNode {
  return {
    key: entry.key,
    title: entry.title,
    isLeaf: !entry.isDir,
    icon: iconFor(entry.ext, entry.isDir),
    entry,
  };
}

export function updateTreeData(
  nodes: DataTreeNode[],
  key: string,
  children: DataTreeNode[],
): DataTreeNode[] {
  return nodes.map((node) => {
    if (node.key === key) return { ...node, children, isLeaf: children.length === 0 };
    if (node.children) {
      return { ...node, children: updateTreeData(node.children, key, children) };
    }
    return node;
  });
}

/** 换行符归一化后再比对，避免本地 CRLF 与 CDN LF 造成误报 */
export function compareText(local: TextResult | null, cdn: TextResult | null): CompareState | null {
  if (!local || !cdn) return null;
  if (local.truncated || cdn.truncated) return 'truncated';
  const normalize = (value: string) => value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return normalize(local.text) === normalize(cdn.text) ? 'same' : 'diff';
}
