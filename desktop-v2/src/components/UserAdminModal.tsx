import { useCallback, useEffect, useState } from 'react';
import { App, Button, Form, Input, Modal, Select, Table, Typography } from 'antd';
import {
  useAuth,
  useLocale,
  type CreateUserInput,
  type UserProfileSummary,
} from '../store/appContext';

const { Title } = Typography;

interface UserAdminModalProps {
  open: boolean;
  onClose: () => void;
}

type CreateForm = CreateUserInput;

export function UserAdminModal({ open, onClose }: UserAdminModalProps) {
  const { t } = useLocale();
  const { listUsers, createUser } = useAuth();
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateForm>();
  const [users, setUsers] = useState<UserProfileSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const result = await listUsers();
    if (result.ok) setUsers(result.users ?? []);
    else message.error(t('userAdmin.loadFailed'));
    setLoading(false);
  }, [listUsers, message, t]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  const handleFinish = async (values: CreateForm) => {
    setBusy(true);
    const result = await createUser({
      ...values,
      id: values.id.trim(),
      name: values.name.trim(),
      email: values.email.trim(),
    });
    setBusy(false);

    if (!result.ok) {
      const code = result.code;
      const text =
        code === 'FORBIDDEN'
          ? t('userAdmin.forbidden')
          : code === 'INVALID_SESSION'
            ? t('userAdmin.invalidSession')
            : code === 'DUPLICATE'
              ? t('userAdmin.duplicate')
              : code === 'ID_INVALID' || code === 'WEAK_PASSWORD' || code === 'INVALID_INPUT'
                ? t('userAdmin.invalidInput')
                : t('userAdmin.failed');
      message.error(text);
      return;
    }

    message.success(t('userAdmin.created'));
    form.resetFields();
    void refresh();
  };

  const columns = [
    { title: t('userAdmin.id'), dataIndex: 'id', key: 'id', width: 110 },
    { title: t('userAdmin.name'), dataIndex: 'name', key: 'name' },
    { title: t('userAdmin.email'), dataIndex: 'email', key: 'email' },
    {
      title: t('userAdmin.role'),
      dataIndex: 'role',
      key: 'role',
      width: 100,
      render: (role: string) =>
        role === 'admin' ? t('userAdmin.roleAdmin') : t('userAdmin.roleUser'),
    },
  ];

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={640} destroyOnHidden>
      <Title level={4}>{t('userAdmin.title')}</Title>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ role: 'user' }}
        onFinish={(values) => void handleFinish(values)}
        autoComplete="off"
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item
            name="id"
            label={t('userAdmin.id')}
            rules={[{ required: true, message: t('userAdmin.invalidInput') }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="name"
            label={t('userAdmin.name')}
            rules={[{ required: true, message: t('userAdmin.invalidInput') }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="email"
            label={t('userAdmin.email')}
            rules={[{ required: true, type: 'email', message: t('userAdmin.invalidInput') }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="password"
            label={t('auth.password')}
            rules={[{ required: true, min: 8, message: t('userAdmin.invalidInput') }]}
          >
            <Input.Password />
          </Form.Item>
        </div>
        <Form.Item name="role" label={t('userAdmin.role')}>
          <Select
            options={[
              { label: t('userAdmin.roleUser'), value: 'user' },
              { label: t('userAdmin.roleAdmin'), value: 'admin' },
            ]}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={busy}>
          {t('userAdmin.create')}
        </Button>
      </Form>

      <Title level={5} style={{ marginTop: 20 }}>
        {t('userAdmin.existing')}
      </Title>
      <Table<UserProfileSummary>
        rowKey="id"
        size="small"
        pagination={false}
        loading={loading}
        dataSource={users}
        columns={columns}
        scroll={{ y: 220 }}
      />
      <Button style={{ marginTop: 12 }} onClick={onClose}>
        {t('prefs.close')}
      </Button>
    </Modal>
  );
}
