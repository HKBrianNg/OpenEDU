import { App, Alert, Button, Form, Input, Modal, Typography } from 'antd';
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

  const handleFinish = (values: LoginForm) => {
    login(values.email, values.password);
    message.success(t('auth.success'));
    form.resetFields();
    onClose();
  };

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={420} destroyOnHidden>
      <Title level={3} style={{ textAlign: 'center' }}>
        {t('auth.title')}
      </Title>
      <Alert type="info" showIcon title={t('auth.demoNote')} style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical" onFinish={handleFinish} autoComplete="off">
        <Form.Item
          name="email"
          label={t('auth.email')}
          rules={[
            { required: true, message: t('auth.emailRequired') },
            { type: 'email', message: t('auth.emailRequired') },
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
        <Button type="primary" htmlType="submit" size="large" block>
          {t('auth.loginButton')}
        </Button>
      </Form>
    </Modal>
  );
}
