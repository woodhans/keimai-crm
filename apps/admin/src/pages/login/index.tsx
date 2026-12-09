/** B1 登录页：账号口令登录，成功后写入 zustand 会话并跳转。 */

import { useState, type ReactElement } from 'react';
import { Button, Card, Form, Input, Typography, message } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { login } from '../../api/auth';
import { BizError } from '../../api/client';
import { useAuthStore } from '../../stores/auth';

const { Title, Paragraph, Text } = Typography;

interface LoginValues {
  account: string;
  password: string;
}

export function LoginPage(): ReactElement {
  const [loading, setLoading] = useState<boolean>(false);
  const [form] = Form.useForm<LoginValues>();
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((state) => state.setSession);

  async function handleFinish(values: LoginValues): Promise<void> {
    setLoading(true);
    try {
      const result = await login(values.account, values.password);
      setSession({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
      });
      const state = location.state as { from?: string } | null;
      const from: string = state?.from ?? '';
      navigate(from.length > 0 && from !== '/login' ? from : '/customers', { replace: true });
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#F5F7F5' }}
    >
      <Card style={{ width: 380 }}>
        <Title level={3} style={{ marginBottom: 4 }}>
          KeiMai CRM
        </Title>
        <Paragraph type="secondary">后台管理 · 请先登录</Paragraph>
        <Form form={form} layout="vertical" onFinish={handleFinish} requiredMark={false}>
          <Form.Item
            label="账号"
            name="account"
            rules={[{ required: true, message: '请输入账号' }]}
          >
            <Input autoComplete="username" placeholder="请输入账号" />
          </Form.Item>
          <Form.Item
            label="口令"
            name="password"
            rules={[{ required: true, message: '请输入口令' }]}
          >
            <Input.Password autoComplete="current-password" placeholder="请输入口令" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={loading}>
            登录
          </Button>
        </Form>
        <Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
          <Text type="secondary">三级角色：ADMIN / SUPERVISOR / SALES</Text>
        </Paragraph>
      </Card>
    </div>
  );
}
