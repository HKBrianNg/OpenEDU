import { useCallback, useState } from 'react';
import type { DbTestResult, WebAdminPageProps } from './types';
import { asRecord, asString, errorMessage, pickMessage } from './types';
import { ActionButton, Badge, EmptyHint, InfoRows, JsonBlock, Panel, StatusBar } from './ui';

const PRIMARY_FIELDS = ['ok', 'status', 'message', 'latency'];

export function DBtestPage({ webApi, t }: WebAdminPageProps) {
  const [data, setData] = useState<DbTestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runTest = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await webApi.request<unknown>('/api/db-test', { method: 'GET' });
      if (!res.ok) {
        setError(pickMessage(res.data) || t('webAdmin.dbTest.fetchFailed'));
        setData(null);
        return;
      }
      const row = asRecord(res.data);
      const latency = Number(row.latency);
      const message = asString(row.message);
      setData({
        ...row,
        ok: typeof row.ok === 'boolean' ? row.ok : res.ok,
        status: asString(row.status),
        message: message === '数据库连接成功' ? t('webAdmin.dbTest.msgSuccess') : message || undefined,
        latency: row.latency === undefined || row.latency === null || !Number.isFinite(latency) ? undefined : latency,
      });
    } catch (reason) {
      setError(errorMessage(reason, t('webAdmin.dbTest.networkError')));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [webApi, t]);

  const extras = data
    ? Object.fromEntries(Object.entries(data).filter(([key]) => !PRIMARY_FIELDS.includes(key)))
    : {};
  const status = data?.status ?? '';

  return (
    <Panel
      title={t('webAdmin.dbTest.title')}
      extra={
        <ActionButton variant="primary" disabled={loading} onClick={() => void runTest()}>
          {loading ? '…' : t('webAdmin.dbTest.test')}
        </ActionButton>
      }
    >
      <StatusBar text={error} kind="error" />
      {!data && !error && <EmptyHint text={t('webAdmin.dbTest.empty')} />}
      {data && (
        <>
          <InfoRows
            rows={[
              [t('webAdmin.dbTest.ok'), String(data.ok ?? false)],
              [
                t('webAdmin.dbTest.status'),
                <Badge tone={status && status !== 'error' ? 'green' : 'red'}>{status || '-'}</Badge>,
              ],
              [t('webAdmin.dbTest.latency'), data.latency === undefined ? '-' : `${data.latency} ms`],
              [t('webAdmin.dbTest.message'), data.message || '-'],
            ]}
          />
          {Object.keys(extras).length > 0 && (
            <JsonBlock label={t('webAdmin.dbTest.otherFields')} value={extras} />
          )}
        </>
      )}
    </Panel>
  );
}
