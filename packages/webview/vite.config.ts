import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@depgraph/core': path.resolve(__dirname, '../core/src/browser.ts'),
    },
  },
  server: {
    port: 5173,
    open: true,
  },
});
