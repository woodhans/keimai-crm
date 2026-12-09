/**
 * 路由守卫：未登录跳 /login；角色不足回首页。
 * 判定复用 shared 的 roleAllows（其底层即 ROLE_PERMISSION_SUPERSET），不做字符串序比较。
 */

import type { ReactElement, ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { roleAllows, type Role } from '@keimai/shared';
import { useAuthStore } from '../stores/auth';

export interface AuthGuardProps {
  readonly children: ReactNode;
  readonly requiredRole?: Role;
}

export function AuthGuard({ children, requiredRole }: AuthGuardProps): ReactElement {
  const accessToken = useAuthStore((state) => state.accessToken);
  const role = useAuthStore((state) => state.role);
  const location = useLocation();

  if (accessToken === null || accessToken.length === 0) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (requiredRole !== undefined && (role === null || !roleAllows(role, requiredRole))) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}
