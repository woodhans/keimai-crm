/**
 * CH-29 我的（个人信息）页：展示当前账号信息，支持修改密码与改绑手机号。
 * 改绑只验证新手机号验证码（不验证旧手机号）；开发模式下验证码由接口回传 devCode 辅助联调。
 */

import { useEffect, useState, type ReactElement } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Modal,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE, ROLE_DATA_SCOPE } from '@keimai/shared';
import {
  bindMyPhone,
  changeMyPassword,
  getMyProfile,
  sendPhoneCode,
  type Profile,
} from '../../api/me';

const { Paragraph, Text } = Typography;

const ROLE_LABEL: Record<string, string> = {
  ADMIN: '超级管理员',
  SUPERVISOR: '业务主管',
  SALES: '业务员',
};

function maskPhone(phone: string): string {
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export function MePage(): ReactElement {
  const queryClient = useQueryClient();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [passwordForm] = Form.useForm();
  const [phoneForm] = Form.useForm();

  const profileQuery = useQuery({ queryKey: ['me'], queryFn: getMyProfile });
  const profile: Profile | undefined = profileQuery.data;

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const reload = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['me'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const openPassword = (): void => {
    passwordForm.resetFields();
    setPasswordOpen(true);
  };

  const submitPassword = async (): Promise<void> => {
    const values = (await passwordForm.validateFields()) as Record<string, string>;
    try {
      await changeMyPassword({
        oldPassword: String(values['oldPassword']),
        newPassword: String(values['newPassword']),
        confirmPassword: String(values['confirmPassword']),
      });
      void message.success('密码已修改');
      setPasswordOpen(false);
      passwordForm.resetFields();
    } catch (error) {
      void message.error(error instanceof Error ? error.message : '修改失败');
    }
  };

  const openPhone = (): void => {
    phoneForm.resetFields();
    setDevCode(null);
    setCountdown(0);
    setPhoneOpen(true);
  };

  const fetchCode = async (): Promise<void> => {
    let phone: string;
    try {
      const values = (await phoneForm.validateFields(['phone'])) as Record<string, string>;
      phone = String(values['phone']);
    } catch {
      return;
    }
    try {
      const result = await sendPhoneCode(phone);
      void message.success('验证码已发送');
      setCountdown(result.expiresIn > 0 ? Math.min(result.expiresIn, 60) : 60);
      setDevCode(result.devCode ?? null);
    } catch (error) {
      void message.error(error instanceof Error ? error.message : '发送失败');
    }
  };

  const submitPhone = async (): Promise<void> => {
    const values = (await phoneForm.validateFields()) as Record<string, string>;
    try {
      await bindMyPhone({
        phone: String(values['phone']),
        code: String(values['code']),
      });
      void message.success('手机号已更新');
      setPhoneOpen(false);
      setDevCode(null);
      phoneForm.resetFields();
      reload();
    } catch (error) {
      void message.error(error instanceof Error ? error.message : '改绑失败');
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="middle">
      <Card
        title="个人信息"
        extra={
          <Space>
            <Button onClick={openPassword}>修改密码</Button>
            <Button type="primary" onClick={openPhone}>
              修改手机号
            </Button>
          </Space>
        }
      >
        {profileQuery.isLoading && <Text type="secondary">加载中…</Text>}
        {profileQuery.isError && <Alert type="error" showIcon message="个人信息加载失败，请刷新重试" />}
        {profile !== undefined && (
          <Descriptions column={2} bordered size="middle">
            <Descriptions.Item label="姓名">{profile.name}</Descriptions.Item>
            <Descriptions.Item label="账号">{profile.account}</Descriptions.Item>
            <Descriptions.Item label="角色">
              <Tag color={profile.role === ROLE.ADMIN ? 'red' : profile.role === ROLE.SUPERVISOR ? 'blue' : 'green'}>
                {ROLE_LABEL[profile.role] ?? profile.role}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="手机号">
              {profile.phone !== null ? maskPhone(profile.phone) : <Text type="secondary">未绑定</Text>}
            </Descriptions.Item>
            <Descriptions.Item label="数据范围">{ROLE_DATA_SCOPE[profile.role]}</Descriptions.Item>
            <Descriptions.Item label="状态">
              {profile.status === 1 ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>}
            </Descriptions.Item>
            <Descriptions.Item label="所属主管">{profile.supervisorName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {profile.createdAt
                ? new Date(profile.createdAt).toLocaleString('zh-CN', { hour12: false })
                : '—'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Card>

      <Modal
        title="修改密码"
        open={passwordOpen}
        onOk={() => void submitPassword()}
        onCancel={() => setPasswordOpen(false)}
        okText="确定"
        cancelText="取消"
        destroyOnClose
      >
        <Paragraph type="secondary">请输入当前密码，再两次输入一致的新密码。</Paragraph>
        <Form form={passwordForm} layout="vertical" preserve={false}>
          <Form.Item
            name="oldPassword"
            label="旧密码"
            rules={[{ required: true, message: '请输入旧密码' }]}
          >
            <Input.Password autoComplete="current-password" placeholder="请输入当前密码" />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '新密码至少 6 位' },
            ]}
          >
            <Input.Password autoComplete="new-password" placeholder="至少 6 位" />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label="确认新密码"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: '请再输入一次新密码' },
              ({ getFieldValue }) => ({
                validator: async (_rule: unknown, value: string): Promise<void> => {
                  if (value !== getFieldValue('newPassword')) {
                    throw new Error('两次输入的新密码不一致');
                  }
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" placeholder="请再次输入新密码" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="修改手机号"
        open={phoneOpen}
        onOk={() => void submitPhone()}
        onCancel={() => setPhoneOpen(false)}
        okText="确定"
        cancelText="取消"
        destroyOnClose
      >
        <Paragraph type="secondary">输入新手机号并获取验证码，验证通过后即完成改绑。</Paragraph>
        {devCode !== null && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`开发模式验证码：${devCode}`}
            description="未配置阿里云短信参数，验证码未真实下发，请直接使用此处验证码。"
          />
        )}
        <Form form={phoneForm} layout="vertical" preserve={false}>
          <Form.Item
            name="phone"
            label="新手机号"
            rules={[
              { required: true, message: '请输入手机号' },
              { pattern: /^1[3-9]\d{9}$/, message: '请输入正确的 11 位手机号' },
            ]}
          >
            <Input maxLength={11} placeholder="请输入新手机号" />
          </Form.Item>
          <Form.Item
            name="code"
            label="验证码"
            rules={[
              { required: true, message: '请输入验证码' },
              { pattern: /^\d{6}$/, message: '验证码为 6 位数字' },
            ]}
          >
            <Input maxLength={6} placeholder="6 位验证码" />
          </Form.Item>
          <Button onClick={() => void fetchCode()} disabled={countdown > 0} loading={false}>
            {countdown > 0 ? `${countdown} 秒后重发` : '获取验证码'}
          </Button>
        </Form>
      </Modal>
    </Space>
  );
}
