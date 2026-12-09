/**
 * B1 后台入口：把 M1 占位页替换为路由。
 * Antd5 ConfigProvider/Tailwind（preflight:false）由 main.tsx + index.css 保留；
 * 原绿色顶栏视觉迁移到 components/AppShell.tsx，由受保护路由承载。
 */

import type { ReactElement } from 'react';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';

export function App(): ReactElement {
  return <RouterProvider router={router} />;
}

export default App;
