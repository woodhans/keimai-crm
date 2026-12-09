import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Anchor Vitest to this package directory. Without a local config, Vitest walks
 * up the directory tree and can load an unrelated parent vite.config.* file.
 */
const packageRoot: string = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: packageRoot,
  test: {
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
  },
});
