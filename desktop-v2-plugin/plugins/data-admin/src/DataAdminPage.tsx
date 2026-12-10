import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type {
  ContentApi,
  DataAdminApi,
  DataEntry,
  ProbeResult,
  TextResult,
} from '../../../shared/pluginTypes';
import {
  CDN_OPTIONS,
  TEXT_EXTS,
  compareText,
  encodeRel,
  entryToNode,
  errorMessage,
  formatBytes,
  makeRoot,
  sortEntries,
  updateTreeData,
} from './dataHelpers';
import type { Translate } from './i18n';
import type { DataTreeNode } from './types';
import { DirectoryTree, EmptyHint, InfoRows, Preview, StatusTag, StyledButton, boxStyle } from './ui';

const colStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const selectStyle: CSSProperties = {
  border: '1px solid #d9d9d9',
  borderRadius: 6,
  padding: '5px 8px',
  fontSize: 13,
  background: 'transparent',
  color: 'inherit',
};

export interface DataAdminPageProps {
  dataApi: DataAdminApi;
  contentApi: ContentApi;
  t: Translate;
}

export function DataAdminPage({ dataApi, contentApi, t }: DataAdminPageProps) {
  const [cdnBase, setCdnBase] = useState(CDN_OPTIONS[0].value);
  const [treeData, setTreeData] = useState<DataTreeNode[]>([makeRoot()]);
  const [treeVersion, setTreeVersion] = useState(0);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [loadedKeys, setLoadedKeys] = useState<Set<string>>(() => new Set());
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<DataEntry | null>(null);

  const [localText, setLocalText] = useState<TextResult | null>(null);
  const [cdnText, setCdnText] = useState<TextResult | null>(null);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [purging, setPurging] = useState(false);
  const [status, setStatus] = useState(() => t('dataAdmin.waitFile'));

  const loadedRef = useRef<Set<string>>(new Set());
  const loadingRef = useRef<Set<string>>(new Set());
  const selectionRef = useRef<string | null>(null);

  const cdnUrl = useMemo(
    () => (selected && !selected.isDir ? `${cdnBase}/openEDU/${encodeRel(selected.key)}` : ''),
    [cdnBase, selected],
  );
  const localUrl = useMemo(
    () => (selected && !selected.isDir ? contentApi.assetUrl('', selected.key) : ''),
    [contentApi, selected],
  );

  // 目录树：展开时才扫描一层；隐藏项过滤由平台 API 负责
  const loadData = useCallback(
    async (node: DataTreeNode) => {
      if (loadedRef.current.has(node.key) || loadingRef.current.has(node.key)) return;
      loadingRef.current.add(node.key);
      setLoadingKeys(new Set(loadingRef.current));
      try {
        const entries = await dataApi.listDir(node.key);
        const children = sortEntries(entries).map(entryToNode);
        setTreeData((prev) => updateTreeData(prev, node.key, children));
        loadedRef.current.add(node.key);
        setLoadedKeys(new Set(loadedRef.current));
      } catch (error) {
        setStatus(`${t('dataAdmin.loadFailed')}: ${errorMessage(error)}`);
      } finally {
        loadingRef.current.delete(node.key);
        setLoadingKeys(new Set(loadingRef.current));
      }
    },
    [dataApi, t],
  );

  const handleToggle = useCallback(
    (node: DataTreeNode) => {
      const expanding = !expandedKeys.has(node.key);
      setExpandedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(node.key)) next.delete(node.key);
        else next.add(node.key);
        return next;
      });
      if (expanding) void loadData(node);
    },
    [expandedKeys, loadData],
  );

  // 选中节点：清掉上一次的探测结果，文本文件顺手读取本地内容
  const onSelectNode = useCallback(
    async (node: DataTreeNode) => {
      setProbe(null);
      setCdnText(null);
      setLocalText(null);
      const entry = node.entry;
      selectionRef.current = entry?.key ?? null;
      if (!entry) {
        setSelected(null);
        setStatus(t('dataAdmin.selectedFolder'));
        return;
      }
      setSelected(entry);
      if (entry.isDir) {
        setStatus(`${t('dataAdmin.selectedFolder')} (${entry.title})`);
        return;
      }
      setStatus(`${t('dataAdmin.selectedFile')} (${entry.title})`);
      if (TEXT_EXTS.has(entry.ext)) {
        try {
          const result = await dataApi.readText(entry.key);
          if (selectionRef.current === entry.key) setLocalText(result);
        } catch (error) {
          if (selectionRef.current === entry.key) {
            setStatus(`${t('dataAdmin.readFailed')}: ${errorMessage(error)}`);
          }
        }
      }
    },
    [dataApi, t],
  );

  const resetProbe = useCallback(() => {
    setProbe(null);
    setCdnText(null);
    setStatus(t('dataAdmin.waitProbe'));
  }, [t]);

  const handleCdnChange = useCallback(
    (value: string) => {
      setCdnBase(value);
      if (cdnUrl) resetProbe();
    },
    [cdnUrl, resetProbe],
  );

  const handleProbe = useCallback(async () => {
    if (!cdnUrl || !selected) return;
    const url = cdnUrl;
    const entry = selected;
    setProbing(true);
    setProbe(null);
    setCdnText(null);
    setStatus(t('dataAdmin.probing'));
    try {
      const result = await dataApi.probeCdn(url);
      setProbe(result);
      setStatus(
        result.ok
          ? `${t('dataAdmin.probeOk')} (HTTP ${result.status}, ${result.bytes ? formatBytes(result.bytes) : '?'}, ${result.ms}ms)`
          : `${t('dataAdmin.probeFail')} (${result.message})`,
      );
      // 文本文件：抓远端内容用于比对
      if (result.ok && TEXT_EXTS.has(entry.ext)) {
        try {
          setCdnText(await dataApi.fetchCdnText(url));
        } catch (error) {
          setStatus(`${t('dataAdmin.readFailed')}: ${errorMessage(error)}`);
        }
      }
    } catch (error) {
      setStatus(`${t('dataAdmin.probeFail')}: ${errorMessage(error)}`);
    } finally {
      setProbing(false);
    }
  }, [cdnUrl, selected, dataApi, t]);

  const handlePurge = useCallback(async () => {
    if (!selected || !cdnUrl) return;
    setPurging(true);
    try {
      const result = await dataApi.purgeCdn(selected.key, cdnBase);
      setStatus(`${t('dataAdmin.purgeOk')} (HTTP ${result.status})`);
    } catch (error) {
      setStatus(`${t('dataAdmin.purgeFail')}: ${errorMessage(error)}`);
    } finally {
      setPurging(false);
    }
  }, [selected, cdnUrl, cdnBase, dataApi, t]);

  const handleOpen = useCallback(async () => {
    if (!cdnUrl) return;
    try {
      await dataApi.openExternal(cdnUrl);
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }, [cdnUrl, dataApi]);

  const handleCopy = useCallback(async () => {
    if (!cdnUrl) return;
    try {
      await navigator.clipboard.writeText(cdnUrl);
      setStatus(t('dataAdmin.copied'));
    } catch {
      setStatus(cdnUrl);
    }
  }, [cdnUrl, t]);

  const refreshTree = useCallback(() => {
    setTreeData([makeRoot()]);
    setTreeVersion((version) => version + 1);
    setExpandedKeys(new Set());
    setLoadedKeys(new Set());
    setLoadingKeys(new Set());
    loadedRef.current.clear();
    loadingRef.current.clear();
    selectionRef.current = null;
    setSelected(null);
    setLocalText(null);
    setCdnText(null);
    setProbe(null);
    setProbing(false);
    setPurging(false);
    setStatus(t('dataAdmin.waitFile'));
  }, [t]);

  const compare = useMemo(() => compareText(localText, cdnText), [localText, cdnText]);

  const statusColor = probing
    ? '#1677ff'
    : probe?.ok
      ? '#52c41a'
      : probe
        ? '#ff4d4f'
        : 'rgba(128,128,128,.45)';
  const compareColor = compare === 'same' ? '#52c41a' : compare === 'diff' ? '#ff4d4f' : '#fa8c16';

  const localInfo: ReactNode =
    selected && !selected.isDir ? (
      <InfoRows
        rows={[
          [t('dataAdmin.name'), selected.title],
          [t('dataAdmin.type'), selected.ext || '—'],
          [t('dataAdmin.path'), selected.key],
          [t('dataAdmin.size'), formatBytes(selected.size)],
          [t('dataAdmin.modified'), new Date(selected.mtime).toLocaleString()],
        ]}
      />
    ) : (
      <EmptyHint text={selected?.isDir ? t('dataAdmin.folderHint') : t('dataAdmin.waitFile')} />
    );

  const cdnInfo: ReactNode =
    selected && !selected.isDir ? (
      <InfoRows
        rows={[
          [
            t('dataAdmin.url'),
            <span key="url" style={{ fontSize: 12, wordBreak: 'break-all' }}>
              {cdnUrl}
            </span>,
          ],
          [
            t('dataAdmin.status'),
            probe ? (
              <StatusTag key="probe" color={probe.ok ? '#52c41a' : '#ff4d4f'}>
                {probe.ok ? t('dataAdmin.probeOk') : t('dataAdmin.probeFail')}
              </StatusTag>
            ) : (
              <span key="status" style={{ opacity: 0.65 }}>
                {t('dataAdmin.waitProbe')}
              </span>
            ),
          ],
          [t('dataAdmin.http'), probe ? String(probe.status) : '—'],
          [t('dataAdmin.verifiedBytes'), probe?.ok ? formatBytes(probe.bytes) : '—'],
          [t('dataAdmin.elapsed'), probe ? `${probe.ms} ms` : '—'],
        ]}
      />
    ) : (
      <EmptyHint text={t('dataAdmin.waitFile')} />
    );

  let localPreview: ReactNode = <EmptyHint text={t('dataAdmin.waitFile')} />;
  if (selected?.isDir) {
    localPreview = <EmptyHint text={t('dataAdmin.folderHint')} />;
  } else if (selected && localUrl) {
    localPreview = (
      <Preview
        url={localUrl}
        ext={selected.ext}
        text={localText?.text}
        noPreview={t('dataAdmin.noPreview')}
      />
    );
  }

  let cdnPreview: ReactNode = <EmptyHint text={t('dataAdmin.waitFile')} />;
  if (selected?.isDir) {
    cdnPreview = <EmptyHint text={t('dataAdmin.folderHint')} />;
  } else if (selected && !probe) {
    cdnPreview = <EmptyHint text={t('dataAdmin.waitProbe')} />;
  } else if (selected && probe && !probe.ok) {
    cdnPreview = <EmptyHint text={`${t('dataAdmin.probeFail')}: ${probe.message}`} />;
  } else if (selected && probe?.ok) {
    cdnPreview = (
      <Preview url={cdnUrl} ext={selected.ext} text={cdnText?.text} noPreview={t('dataAdmin.noPreview')} />
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        padding: 12,
        gap: 10,
        boxSizing: 'border-box',
      }}
    >
      {/* 工具栏 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <strong style={{ fontSize: 13 }}>{t('dataAdmin.cdn')}:</strong>
        <select
          aria-label={t('dataAdmin.cdn')}
          value={cdnBase}
          onChange={(event) => handleCdnChange(event.target.value)}
          style={selectStyle}
        >
          {CDN_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <StyledButton onClick={() => void handleProbe()} disabled={!cdnUrl || probing} variant="primary">
          🔍 {t('dataAdmin.probe')}
        </StyledButton>
        <StyledButton onClick={() => void handlePurge()} disabled={!cdnUrl || !probe?.ok || purging}>
          🗑 {t('dataAdmin.purge')}
        </StyledButton>
        <StyledButton onClick={() => void handleOpen()} disabled={!cdnUrl}>
          🌐 {t('dataAdmin.openBrowser')}
        </StyledButton>
        <StyledButton onClick={() => void handleCopy()} disabled={!cdnUrl}>
          📋 {t('dataAdmin.copyUrl')}
        </StyledButton>
        <StyledButton onClick={refreshTree}>🔄 {t('dataAdmin.refresh')}</StyledButton>
        <StatusTag color={statusColor}>{status}</StatusTag>
      </div>

      {/* 三栏 */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: 12 }}>
        <div
          style={{
            width: 260,
            flexShrink: 0,
            overflow: 'auto',
            borderRight: '1px solid rgba(128,128,128,.22)',
            paddingRight: 8,
          }}
        >
          <strong style={{ fontSize: 13 }}>📁 {t('dataAdmin.localTree')}</strong>
          <DirectoryTree
            key={treeVersion}
            nodes={treeData}
            expandedKeys={expandedKeys}
            loadedKeys={loadedKeys}
            loadingKeys={loadingKeys}
            selectedKey={selected?.key ?? null}
            onToggle={handleToggle}
            onSelect={(node) => void onSelectNode(node)}
          />
        </div>

        <div style={colStyle}>
          <strong style={{ fontSize: 13 }}>📄 {t('dataAdmin.localInfo')}</strong>
          <div style={{ ...boxStyle, flexShrink: 0, maxHeight: 168, minHeight: 96, overflow: 'auto' }}>
            {localInfo}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            <strong style={{ fontSize: 13 }}>👁 {t('dataAdmin.localPreview')}</strong>
          </div>
          <div style={{ ...boxStyle, flex: 1, minHeight: 0, overflow: 'auto' }}>{localPreview}</div>
        </div>

        <div style={colStyle}>
          <strong style={{ fontSize: 13 }}>☁️ {t('dataAdmin.cdnInfo')}</strong>
          <div style={{ ...boxStyle, flexShrink: 0, maxHeight: 168, minHeight: 96, overflow: 'auto' }}>
            {cdnInfo}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            <strong style={{ fontSize: 13 }}>🌐 {t('dataAdmin.cdnPreview')}</strong>
            {compare && <StatusTag color={compareColor}>{t(`dataAdmin.${compare}`)}</StatusTag>}
          </div>
          <div style={{ ...boxStyle, flex: 1, minHeight: 0, overflow: 'auto' }}>{cdnPreview}</div>
        </div>
      </div>

      {/* 状态栏（对应 Python 版 QStatusBar） */}
      <div
        style={{
          flexShrink: 0,
          fontSize: 12,
          padding: '4px 10px',
          borderRadius: 4,
          background: 'rgba(22,119,255,.12)',
        }}
      >
        {t('dataAdmin.status')}: {status}
      </div>
    </div>
  );
}
