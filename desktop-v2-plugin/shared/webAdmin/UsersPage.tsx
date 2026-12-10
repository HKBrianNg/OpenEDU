import { useCallback, useMemo, useState } from 'react';
import type { UserRole, UserRow, UserStatus, WebAdminPageProps } from './types';
import { asRecord, asString, errorMessage, formatTime, pickMessage, pickRows } from './types';
import type { Column } from './ui';
import { ActionButton, Badge, DataTable, InfoRows, Modal, Pager, Panel, StatusBar } from './ui';

type Tone = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'default';
type NoticeKind = 'success' | 'error' | 'info';
type Notice = { kind: NoticeKind; text: string };

const ROLES: UserRole[] = ['admin', 'user'];
const STATUSES: UserStatus[] = ['active', 'disabled', 'pending'];
const PAGE_SIZE = 20;

function normalizeUser(value: unknown): UserRow {
  const row = asRecord(value);
  return {
    id: asString(row.id ?? row._id ?? row.userId),
    email: asString(row.email),
    nickname: asString(row.nickname ?? row.name),
    role: asString(row.role, 'user'),
    status: asString(row.status, 'pending'),
    created_at: asString(row.created_at ?? row.createdAt),
  };
}

function roleTone(role: string): Tone {
  if (role === 'admin') return 'orange';
  if (role === 'user') return 'blue';
  return 'default';
}

function statusTone(status: string): Tone {
  if (status === 'active') return 'green';
  if (status === 'disabled') return 'red';
  if (status === 'pending') return 'orange';
  return 'default';
}

function toRole(value: string): UserRole {
  return value === 'admin' ? 'admin' : 'user';
}

function toStatus(value: string): UserStatus {
  return value === 'active' || value === 'disabled' || value === 'pending' ? value : 'pending';
}

export function UsersPage({ webApi, t }: WebAdminPageProps) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [page, setPage] = useState(1);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editStatusValue, setEditStatusValue] = useState<UserStatus>('pending');
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await webApi.request<unknown>('/api/users', { method: 'GET' });
      if (!res.ok) {
        setUsers([]);
        setNotice({ kind: 'error', text: pickMessage(res.data) || t('webAdmin.userAdmin.fetchFailed') });
        return;
      }
      setUsers(pickRows<unknown>(res.data, 'users').map(normalizeUser));
      setPage(1);
    } catch (reason) {
      setUsers([]);
      setNotice({ kind: 'error', text: errorMessage(reason, t('webAdmin.userAdmin.networkError')) });
    } finally {
      setLoading(false);
    }
  }, [webApi, t]);

  const toggleStatus = useCallback(async (user: UserRow) => {
    setBusy(true);
    setNotice(null);
    const nextStatus: UserStatus = user.status === 'active' ? 'disabled' : 'active';
    try {
      const res = await webApi.request<unknown>(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      if (res.ok) {
        setNotice({ kind: 'success', text: t('webAdmin.userAdmin.statusUpdateSuccess') });
        void refresh();
      } else {
        setNotice({ kind: 'error', text: pickMessage(res.data) || t('webAdmin.userAdmin.statusUpdateFailed') });
      }
    } catch (reason) {
      setNotice({ kind: 'error', text: errorMessage(reason, t('webAdmin.userAdmin.statusUpdateFailed')) });
    } finally {
      setBusy(false);
    }
  }, [webApi, t, refresh]);

  const saveEdit = useCallback(async () => {
    if (!editingUser) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await webApi.request<unknown>(`/api/users/${encodeURIComponent(editingUser.id)}`, {
        method: 'PUT',
        body: { role: editRole, status: editStatusValue },
      });
      if (res.ok) {
        setNotice({ kind: 'success', text: t('webAdmin.userAdmin.updateSuccess') });
        setEditingUser(null);
        void refresh();
      } else {
        setNotice({ kind: 'error', text: pickMessage(res.data) || t('webAdmin.userAdmin.updateFailed') });
      }
    } catch (reason) {
      setNotice({ kind: 'error', text: errorMessage(reason, t('webAdmin.userAdmin.updateFailed')) });
    } finally {
      setBusy(false);
    }
  }, [webApi, t, refresh, editingUser, editRole, editStatusValue]);

  const removeUser = useCallback(async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await webApi.request<unknown>(`/api/users/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setNotice({ kind: 'success', text: t('webAdmin.userAdmin.deleteSuccess') });
        setDeleteTarget(null);
        void refresh();
      } else {
        setNotice({ kind: 'error', text: pickMessage(res.data) || t('webAdmin.userAdmin.deleteFailed') });
      }
    } catch (reason) {
      setNotice({ kind: 'error', text: errorMessage(reason, t('webAdmin.userAdmin.deleteFailed')) });
    } finally {
      setBusy(false);
    }
  }, [webApi, t, refresh, deleteTarget]);

  const pageCount = Math.max(1, Math.ceil(users.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleUsers = useMemo(
    () => users.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [users, currentPage],
  );

  const columns = useMemo<Array<Column<UserRow>>>(() => [
    {
      key: 'email',
      title: t('webAdmin.userAdmin.colEmail'),
      width: 200,
      render: (user) => <span style={{ wordBreak: 'break-all' }}>{user.email || '-'}</span>,
    },
    { key: 'nickname', title: t('webAdmin.userAdmin.colNickname'), width: 120, render: (user) => user.nickname || '-' },
    {
      key: 'role',
      title: t('webAdmin.userAdmin.colRole'),
      width: 100,
      render: (user) => (
        <Badge tone={roleTone(user.role)}>{t(`webAdmin.userAdmin.role.${user.role}`)}</Badge>
      ),
    },
    {
      key: 'status',
      title: t('webAdmin.userAdmin.colStatus'),
      width: 100,
      render: (user) => (
        <Badge tone={statusTone(user.status)}>{t(`webAdmin.userAdmin.status.${user.status}`)}</Badge>
      ),
    },
    { key: 'created_at', title: t('webAdmin.userAdmin.colCreated'), width: 180, render: (user) => formatTime(user.created_at) },
    {
      key: 'actions',
      title: t('webAdmin.userAdmin.colActions'),
      width: 220,
      render: (user) => (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          <ActionButton
            onClick={() => {
              setEditingUser(user);
              setEditRole(toRole(user.role));
              setEditStatusValue(toStatus(user.status));
            }}
          >
            {t('webAdmin.userAdmin.edit')}
          </ActionButton>
          <ActionButton disabled={busy} onClick={() => void toggleStatus(user)}>
            {user.status === 'active' ? t('webAdmin.userAdmin.disable') : t('webAdmin.userAdmin.enable')}
          </ActionButton>
          <ActionButton variant="danger" disabled={busy} onClick={() => setDeleteTarget(user)}>
            {t('webAdmin.userAdmin.delete')}
          </ActionButton>
        </div>
      ),
    },
  ], [t, busy, toggleStatus]);

  return (
    <>
      <Panel
        title={t('webAdmin.userAdmin.title')}
        extra={
          <ActionButton variant="primary" disabled={loading} onClick={() => void refresh()}>
            {loading ? '…' : t('webAdmin.userAdmin.refresh')}
          </ActionButton>
        }
      >
        <StatusBar text={notice?.text ?? ''} kind={notice?.kind ?? 'info'} />
        <DataTable
          rows={visibleUsers}
          columns={columns}
          rowKey={(user, index) => user.id || `${index}-${user.email}`}
          emptyText={t('webAdmin.userAdmin.emptyText')}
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

      {editingUser && (
        <Modal
          title={t('webAdmin.userAdmin.editTitle')}
          onClose={() => setEditingUser(null)}
          footer={
            <>
              <ActionButton onClick={() => setEditingUser(null)}>{t('webAdmin.userAdmin.cancel')}</ActionButton>
              <ActionButton variant="primary" disabled={busy} onClick={() => void saveEdit()}>
                {t('webAdmin.userAdmin.save')}
              </ActionButton>
            </>
          }
        >
          <InfoRows
            rows={[
              [t('webAdmin.userAdmin.fieldEmail'), editingUser.email || '-'],
              [t('webAdmin.userAdmin.fieldNickname'), editingUser.nickname || '-'],
            ]}
          />
          <div style={{ display: 'grid', gap: 10, marginTop: 14, fontSize: 12 }}>
            <label style={{ display: 'grid', gap: 4 }}>
              {t('webAdmin.userAdmin.colRole')}
              <select
                value={editRole}
                onChange={(event) => setEditRole(toRole(event.target.value))}
                style={{ padding: '5px 7px', fontSize: 12 }}
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>{t(`webAdmin.userAdmin.role.${role}`)}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              {t('webAdmin.userAdmin.colStatus')}
              <select
                value={editStatusValue}
                onChange={(event) => setEditStatusValue(toStatus(event.target.value))}
                style={{ padding: '5px 7px', fontSize: 12 }}
              >
                {STATUSES.map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {t(`webAdmin.userAdmin.status.${statusOption}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title={t('webAdmin.userAdmin.deleteConfirm')}
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <ActionButton onClick={() => setDeleteTarget(null)}>{t('webAdmin.userAdmin.cancel')}</ActionButton>
              <ActionButton variant="danger" disabled={busy} onClick={() => void removeUser()}>
                {t('webAdmin.userAdmin.confirm')}
              </ActionButton>
            </>
          }
        >
          <div style={{ fontSize: 12 }}>
            <div>{t('webAdmin.userAdmin.deleteConfirmDesc')}</div>
            <div style={{ marginTop: 8, wordBreak: 'break-all' }}>
              {deleteTarget.email || deleteTarget.nickname || deleteTarget.id}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
