import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@depgraph/core': path.resolve(__dirname, 'packages/core/src'),
      vscode: path.resolve(__dirname, 'packages/extension/test/vscode-mock.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['packages/**/*.test.ts', 'packages/**/*.spec.ts', 'tests/**/*.test.ts'],
  },
});
