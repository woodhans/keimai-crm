import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * admin 包测试配置。
 * 锚定到本包目录，避免 Vitest 向上找到父级 vite.config.*。
 *
 * environment: 'node' —— 当前测试只覆盖纯函数（readSessionFromToken 等），
 * 不需要 jsdom；若将来要测组件再引入 @testing-library/react + jsdom。
 */
const packageRoot: string = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: packageRoot,
  test: {
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
  },
});
