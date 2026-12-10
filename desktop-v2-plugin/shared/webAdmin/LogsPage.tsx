import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiLog, WebAdminPageProps } from './types';
import { asNumber, asRecord, asString, errorMessage, formatTime, pickMessage, pickRows } from './types';
import type { Column } from './ui';
import { ActionButton, Badge, DataTable, InfoRows, JsonBlock, Modal, Pager, Panel, StatusBar } from './ui';

type Tone = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'default';

const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] as const;
const STATUS_GROUPS = ['2xx', '3xx', '4xx', '5xx'] as const;
const PAGE_SIZE = 20;

function normalizeLog(value: unknown): ApiLog {
  const row = asRecord(value);
  return {
    id: asString(row.id ?? row._id),
    time: asString(row.time ?? row.createdAt ?? row.timestamp),
    method: asString(row.method).toUpperCase(),
    url: asString(row.url ?? row.path),
    status: asNumber(row.status),
    durationMs: asNumber(row.durationMs ?? row.duration ?? row.latency),
    ip: row.ip === undefined ? undefined : asString(row.ip),
    requestHeaders: row.requestHeaders,
    requestBody: row.requestBody,
    responseBody: row.responseBody,
  };
}

function methodTone(method: string): Tone {
  switch (method) {
    case 'GET': return 'blue';
    case 'POST': return 'green';
    case 'PUT': return 'orange';
    case 'DELETE': return 'red';
    case 'PATCH': return 'purple';
    default: return 'default';
  }
}

function statusTone(status: number): Tone {
  if (status < 300) return 'green';
  if (status < 400) return 'orange';
  return 'red';
}

export function LogsPage({ webApi, t }: WebAdminPageProps) {
  const [logs, setLogs] = useState<ApiLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [logLimit, setLogLimit] = useState(50);
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<ApiLog | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('limit', String(logLimit));
      if (methodFilter) params.set('method', methodFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await webApi.request<unknown>(`/api/admin/logs?${params.toString()}`, { method: 'GET' });
      if (!res.ok) {
        setError(pickMessage(res.data) || t('webAdmin.logViewer.fetchFailed'));
        setLogs([]);
        return;
      }
      setLogs(pickRows<unknown>(res.data, 'logs').map(normalizeLog));
      setPage(1);
    } catch (reason) {
      setError(errorMessage(reason, t('webAdmin.logViewer.networkError')));
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [webApi, t, methodFilter, statusFilter, logLimit]);

  useEffect(() => {
    setPage(1);
  }, [methodFilter, statusFilter, logLimit]);

  const pageCount = Math.max(1, Math.ceil(logs.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleLogs = useMemo(
    () => logs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [logs, currentPage],
  );

  const columns = useMemo<Array<Column<ApiLog>>>(() => [
    {
      key: 'time',
      title: t('webAdmin.logViewer.colTime'),
      width: 180,
      render: (log) => formatTime(log.time),
    },
    {
      key: 'method',
      title: t('webAdmin.logViewer.colMethod'),
      width: 80,
      render: (log) => <Badge tone={methodTone(log.method)}>{log.method || '-'}</Badge>,
    },
    {
      key: 'url',
      title: t('webAdmin.logViewer.colUrl'),
      render: (log) => <span style={{ wordBreak: 'break-all' }}>{log.url || '-'}</span>,
    },
    {
      key: 'status',
      title: t('webAdmin.logViewer.colStatus'),
      width: 80,
      render: (log) => <Badge tone={statusTone(log.status)}>{log.status || '-'}</Badge>,
    },
    {
      key: 'durationMs',
      title: t('webAdmin.logViewer.colDuration'),
      width: 100,
      render: (log) => `${log.durationMs} ms`,
    },
    {
      key: 'actions',
      title: t('webAdmin.logViewer.colActions'),
      width: 80,
      render: (log) => (
        <ActionButton onClick={() => setSelectedLog(log)}>{t('webAdmin.logViewer.view')}</ActionButton>
      ),
    },
  ], [t]);

  const toolbar = (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <select
        aria-label={t('webAdmin.logViewer.filterMethod')}
        value={methodFilter}
        onChange={(event) => setMethodFilter(event.target.value)}
        style={{ padding: '4px 6px', fontSize: 12, minWidth: 110 }}
      >
        <option value="">{t('webAdmin.logViewer.allMethods')}</option>
        {METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
      </select>
      <select
        aria-label={t('webAdmin.logViewer.filterStatus')}
        value={statusFilter}
        onChange={(event) => setStatusFilter(event.target.value)}
        style={{ padding: '4px 6px', fontSize: 12, minWidth: 110 }}
      >
        <option value="">{t('webAdmin.logViewer.allStatuses')}</option>
        {STATUS_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}
      </select>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
        {t('webAdmin.logViewer.limit')}
        <input
          type="number"
          min={10}
          max={1000}
          value={logLimit}
          onChange={(event) => {
            const value = Number(event.target.value);
            setLogLimit(Number.isFinite(value) ? Math.min(1000, Math.max(10, value)) : 50);
          }}
          style={{ width: 72, padding: '4px 6px', fontSize: 12 }}
        />
      </label>
      <ActionButton variant="primary" disabled={loading} onClick={() => void refresh()}>
        {loading ? '…' : t('webAdmin.logViewer.refresh')}
      </ActionButton>
    </div>
  );

  return (
    <>
      <Panel title={t('webAdmin.logViewer.title')} extra={toolbar}>
        <StatusBar text={error} kind="error" />
        <DataTable
          rows={visibleLogs}
          columns={columns}
          rowKey={(log, index) => log.id || `${index}-${log.time}-${log.url}`}
          emptyText={t('webAdmin.logViewer.empty')}
        />
        <Pager
          page={currentPage}
          pageCount={pageCount}
          label={t('webAdmin.logViewer.page')}
          prevLabel={t('webAdmin.logViewer.prev')}
          nextLabel={t('webAdmin.logViewer.next')}
          onPageChange={setPage}
        />
      </Panel>
      {selectedLog && (
        <Modal
          title={t('webAdmin.logViewer.detailTitle')}
          onClose={() => setSelectedLog(null)}
          footer={
            <ActionButton onClick={() => setSelectedLog(null)}>{t('webAdmin.userAdmin.close')}</ActionButton>
          }
        >
          <InfoRows
            rows={[
              [t('webAdmin.logViewer.colTime'), formatTime(selectedLog.time)],
              [t('webAdmin.logViewer.colMethod'), <Badge tone={methodTone(selectedLog.method)}>{selectedLog.method || '-'}</Badge>],
              [t('webAdmin.logViewer.colUrl'), selectedLog.url || '-'],
              [t('webAdmin.logViewer.colStatus'), <Badge tone={statusTone(selectedLog.status)}>{selectedLog.status || '-'}</Badge>],
              [t('webAdmin.logViewer.colDuration'), `${selectedLog.durationMs} ms`],
              [t('webAdmin.logViewer.field.ip'), selectedLog.ip || '-'],
            ]}
          />
          <JsonBlock label={t('webAdmin.logViewer.field.requestHeaders')} value={selectedLog.requestHeaders ?? null} />
          <JsonBlock label={t('webAdmin.logViewer.field.requestBody')} value={selectedLog.requestBody ?? null} />
          <JsonBlock label={t('webAdmin.logViewer.field.responseBody')} value={selectedLog.responseBody ?? null} />
        </Modal>
      )}
    </>
  );
}
