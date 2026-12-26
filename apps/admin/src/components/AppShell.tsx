/** 后台外壳：保留 M1 的 Antd5 绿色顶栏视觉，承载受保护路由的 Outlet。 */

import type { ReactElement } from 'react';
import { Dropdown, Layout, Menu, Space, Tag, Typography, type MenuProps } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { APP_CONTRACT, ROLE_DATA_SCOPE, roleAllows } from '@keimai/shared';
import { useAuthStore } from '../stores/auth';
import { useCallDialingRedirect } from '../hooks/useCallDialingRedirect';
import { ROUTE_META } from '../router/meta';

const { Header, Content } = Layout;
const { Title, Text } = Typography;

export function AppShell(): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const role = useAuthStore((state) => state.role);
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  // CH-53：监听同账号 APP 拨号事件并自动打开客户详情（零新增 socket）。
  useCallDialingRedirect();

  /** 菜单只展示当前角色超集允许的页面；与 AuthGuard 同口径。 */
  const menuItems: MenuProps['items'] = ROUTE_META.filter(
    (item) =>
      item.requiredRole === undefined || (role !== null && roleAllows(role, item.requiredRole)),
  ).map((item) => ({ key: item.path, label: item.title }));

  /** CH-29：右上角用户名下拉，取代原「登出」按钮。 */
  const userMenuItems: MenuProps['items'] = [
    { key: 'profile', label: '个人信息' },
    { type: 'divider' },
    { key: 'logout', label: '退出登录', danger: true },
  ];
  const onUserMenuClick: MenuProps['onClick'] = ({ key }): void => {
    if (key === 'profile') {
      navigate('/me');
      return;
    }
    if (key === 'logout') {
      logout();
      navigate('/login', { replace: true });
    }
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ background: '#1E3D2B', display: 'flex', alignItems: 'center', gap: 16 }}>
        <Title level={4} style={{ color: '#FFFFFF', margin: 0 }}>
          KeiMai CRM
        </Title>
        <Text style={{ color: '#E7EDE2' }}>V{APP_CONTRACT.VERSION}</Text>
        <div style={{ flex: 1 }} />
        <Space>
          {role !== null && <Tag color="blue">{role}</Tag>}
          {role !== null && <Tag color="gold">{ROLE_DATA_SCOPE[role]}</Tag>}
          {user !== null && (
            <Dropdown menu={{ items: userMenuItems, onClick: onUserMenuClick }} trigger={['click']}>
              <Text
                style={{ color: '#FFFFFF', cursor: 'pointer', userSelect: 'none' }}
                title="点击展开菜单"
              >
                {user.account} ▾
              </Text>
            </Dropdown>
          )}
        </Space>
      </Header>
      <Menu
        mode="horizontal"
        theme="dark"
        items={menuItems}
        selectedKeys={[location.pathname]}
        onClick={({ key }): void => navigate(key)}
        style={{ background: '#27583F', borderBottom: 'none' }}
      />
      <Content style={{ padding: 24 }}>
        <Outlet />
      </Content>
    </Layout>
  );
}
