import { useState } from 'react';
import { App, Button, Form, Input, Modal, Typography } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useAuth, useLocale } from '../store/appContext';

const { Title } = Typography;

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

interface LoginForm {
  email: string;
  password: string;
}

export function LoginModal({ open, onClose }: LoginModalProps) {
  const { t } = useLocale();
  const { login } = useAuth();
  const { message } = App.useApp();
  const [form] = Form.useForm<LoginForm>();
  const [loading, setLoading] = useState(false);

  const handleFinish = async (values: LoginForm) => {
    setLoading(true);
    try {
      const result = await login(values.email, values.password);
      if (result.ok) {
        message.success(t('auth.success'));
        form.resetFields();
        onClose();
        return;
      }
      message.error(t(result.code ? 'auth.loginFailed' : 'auth.networkError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={420} destroyOnHidden>
      <Title level={3} style={{ textAlign: 'center' }}>
        {t('auth.title')}
      </Title>
      <Form form={form} layout="vertical" onFinish={handleFinish} autoComplete="off">
        <Form.Item
          name="email"
          label={t('auth.email')}
          rules={[
            { required: true, message: t('auth.emailRequired') },
            {
              pattern: /^(?:[^\s@]+@[^\s@]+\.[^\s@]+|[A-Za-z0-9._-]+)$/,
              message: t('auth.emailInvalid'),
            },
          ]}
        >
          <Input size="large" prefix={<UserOutlined />} />
        </Form.Item>
        <Form.Item
          name="password"
          label={t('auth.password')}
          rules={[{ required: true, message: t('auth.passwordRequired') }]}
        >
          <Input.Password size="large" prefix={<LockOutlined />} />
        </Form.Item>
        <Button type="primary" htmlType="submit" size="large" block loading={loading}>
          {t('auth.loginButton')}
        </Button>
      </Form>
    </Modal>
  );
}
