import type { DataEntry } from '../../../shared/pluginTypes';

/** 目录树节点；根节点 key 为 '.'，没有 entry */
export interface DataTreeNode {
  key: string;
  title: string;
  isLeaf: boolean;
  icon?: string;
  entry?: DataEntry;
  children?: DataTreeNode[];
}

export type CompareState = 'same' | 'diff' | 'truncated';
