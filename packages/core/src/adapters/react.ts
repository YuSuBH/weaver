import * as path from 'node:path';
import type { Adapter, FsView, Route } from '../adapter.js';
import { hasDependency } from './utils.js';

function normalizePosix(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export const reactAdapter: Adapter = {
  id: 'react',

  detect(fs: FsView): boolean {
    if (hasDependency(fs, 'next')) return false;
    return hasDependency(fs, 'react') || hasDependency(fs, 'react-dom');
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    const rel = normalizePosix(filePath);
    const base = path.posix.basename(rel);

    // Entries: src/main.*, src/index.*, index.html
    if (
      rel === 'index.html' ||
      rel === 'src/main.tsx' ||
      rel === 'src/main.ts' ||
      rel === 'src/main.jsx' ||
      rel === 'src/main.js' ||
      rel === 'src/index.tsx' ||
      rel === 'src/index.ts' ||
      rel === 'main.tsx' ||
      rel === 'main.ts'
    ) {
      return { category: 'Entry', reachedByFramework: true };
    }

    // Hooks: use*.ts, use*.tsx (e.g. useAuth.ts)
    if (/^use[A-Z].*\.[jt]sx?$/.test(base) || rel.includes('/hooks/use')) {
      return { category: 'Hook', reachedByFramework: false };
    }

    // Utils: utils/**, *.util.ts, *.utils.ts, format.ts, etc.
    if (
      rel.includes('/utils/') ||
      rel.startsWith('utils/') ||
      rel.includes('/util/') ||
      rel.startsWith('util/') ||
      /\.(utils?|helper)\.[jt]sx?$/.test(base) ||
      base === 'utils.ts' ||
      base === 'util.ts' ||
      base === 'format.ts'
    ) {
      return { category: 'Utility', reachedByFramework: false };
    }

    // Components: .tsx files (e.g. with a default export component or in components/)
    if (base.endsWith('.tsx') || base.endsWith('.jsx')) {
      return { category: 'Component', reachedByFramework: false };
    }

    return null;
  },

  entryPoints(fs: FsView): string[] {
    const entries: string[] = [];

    // From index.html script src
    const indexHtml = fs.readText('index.html');
    if (indexHtml) {
      const scriptSrcRegex = /<script[^>]*src=["']([^"']+)["']/g;
      let match: RegExpExecArray | null;
      while ((match = scriptSrcRegex.exec(indexHtml)) !== null) {
        const srcPath = normalizePosix(match[1]);
        if (fs.exists(srcPath) && !entries.includes(srcPath)) {
          entries.push(srcPath);
        }
      }
    }

    // Conventional entry files
    const candidates = [
      'src/main.tsx',
      'src/main.ts',
      'src/main.jsx',
      'src/main.js',
      'src/index.tsx',
      'src/index.ts',
      'index.html',
    ];

    for (const c of candidates) {
      if (fs.exists(c) && !entries.includes(c)) {
        entries.push(c);
      }
    }

    return entries.sort((a, b) => a.localeCompare(b));
  },

  routes(_fs: FsView): Route[] {
    return [];
  },
};
