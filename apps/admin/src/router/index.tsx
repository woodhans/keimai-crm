/** B6 路由表：/login 公开，其余全部受 AuthGuard + meta.requiredRole 保护。 */

import type { ReactElement } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { AuthGuard } from './AuthGuard';
import { ROUTE_META } from './meta';
import { LoginPage } from '../pages/login';
import { DashboardPage } from '../pages/dashboard';
import { CustomersPage } from '../pages/customers';
import { PoolPage } from '../pages/pool';
import { TasksPage } from '../pages/tasks';
import { TagsPage } from '../pages/tags';
import { CommunicationsPage } from '../pages/communications';
import { PerformanceRulesPage } from '../pages/performance/rules';
import { PerformanceResultsPage } from '../pages/performance/results';
import { TemplatesPage } from '../pages/templates';
import { TemplatesMyPage } from '../pages/templates-my';
import { TemplatesCustodyPage } from '../pages/templates-custody';
import { LogsPage } from '../pages/logs';
import { UsersPage } from '../pages/users';
import { MePage } from '../pages/me';
import { GuidePage } from '../pages/guide';

/** 页面级门槛统一由 meta 给出，避免路由表再维护一份角色口径。 */
function guarded(path: string, node: ReactElement): ReactElement {
  const requiredRole = ROUTE_META.find((item) => item.path === path)?.requiredRole;
  return <AuthGuard requiredRole={requiredRole}>{node}</AuthGuard>;
}

export const router: ReturnType<typeof createBrowserRouter> = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: (
      <AuthGuard>
        <AppShell />
      </AuthGuard>
    ),
    children: [
      { index: true, element: guarded('/', <DashboardPage />) },
      { path: 'customers', element: guarded('/customers', <CustomersPage />) },
      { path: 'pool', element: guarded('/pool', <PoolPage />) },
      { path: 'tasks', element: guarded('/tasks', <TasksPage />) },
      { path: 'tags', element: guarded('/tags', <TagsPage />) },
      { path: 'communications', element: guarded('/communications', <CommunicationsPage />) },
      {
        path: 'performance/rules',
        element: guarded('/performance/rules', <PerformanceRulesPage />),
      },
      {
        path: 'performance/results',
        element: guarded('/performance/results', <PerformanceResultsPage />),
      },
      { path: 'templates', element: guarded('/templates', <TemplatesPage />) },
      { path: 'templates/my', element: guarded('/templates/my', <TemplatesMyPage />) },
      {
        path: 'templates/custody',
        element: guarded('/templates/custody', <TemplatesCustodyPage />),
      },
      { path: 'logs', element: guarded('/logs', <LogsPage />) },
      { path: 'users', element: guarded('/users', <UsersPage />) },
      { path: 'me', element: guarded('/me', <MePage />) },
      { path: 'guide', element: guarded('/guide', <GuidePage />) },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
