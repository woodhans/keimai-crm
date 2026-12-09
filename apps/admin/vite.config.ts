import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * Vite 配置。shared 以源码别名引入，保证枚举 / DTO / 错误码编译期单一来源。
 * 客户端不做任何周期拉取；刷新由 WS 事件与用户主动手势触发。
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@keimai/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.browser.ts', import.meta.url),
      ),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // 默认连本地后端；VITE_API_PROXY_TARGET 可指向远端（如生产）做端到端验证。
        target: process.env['VITE_API_PROXY_TARGET'] ?? 'http://127.0.0.1:3000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'ES2022',
  },
});
