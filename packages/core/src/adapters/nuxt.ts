import * as path from 'node:path';
import type { Adapter, FsView, Route } from '../adapter.js';
import { hasDependency, listFilesRecursive, makeRoute } from './utils.js';

function normalizePosix(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function stripSrc(relPath: string): string {
  return relPath.startsWith('src/') ? relPath.slice(4) : relPath;
}

export const nuxtAdapter: Adapter = {
  id: 'nuxt',

  detect(fs: FsView): boolean {
    return hasDependency(fs, 'nuxt') || fs.exists('nuxt.config.ts') || fs.exists('nuxt.config.js');
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    const rel = stripSrc(normalizePosix(filePath));

    if (rel.startsWith('pages/')) {
      return { category: 'Page', reachedByFramework: true };
    }

    if (rel.startsWith('layouts/')) {
      return { category: 'Layout', reachedByFramework: true };
    }

    if (rel.startsWith('middleware/')) {
      return { category: 'Middleware', reachedByFramework: true };
    }

    if (rel.startsWith('plugins/')) {
      return { category: 'Plugin', reachedByFramework: true };
    }

    if (rel.startsWith('server/api/')) {
      return { category: 'API route', reachedByFramework: true };
    }

    if (rel === 'app.vue') {
      return { category: 'Component', reachedByFramework: true };
    }

    if (rel === 'error.vue') {
      return { category: 'Error', reachedByFramework: true };
    }

    return null;
  },

  entryPoints(fs: FsView): string[] {
    const entries: string[] = [];
    const candidateDirs = [
      'pages', 'src/pages',
      'layouts', 'src/layouts',
      'middleware', 'src/middleware',
      'plugins', 'src/plugins',
      'server/api', 'src/server/api',
    ];

    for (const dir of candidateDirs) {
      if (fs.exists(dir)) {
        const files = listFilesRecursive(fs, dir);
        for (const file of files) {
          entries.push(file);
        }
      }
    }

    for (const rootFile of ['app.vue', 'src/app.vue', 'error.vue', 'src/error.vue', 'nuxt.config.ts', 'nuxt.config.js']) {
      if (fs.exists(rootFile)) {
        entries.push(rootFile);
      }
    }

    return entries.sort((a, b) => a.localeCompare(b));
  },

  routes(fs: FsView): Route[] {
    const routeList: Route[] = [];
    const seen = new Set<string>();

    const candidatePagesDirs = ['pages', 'src/pages'];
    for (const dir of candidatePagesDirs) {
      if (fs.exists(dir)) {
        const files = listFilesRecursive(fs, dir);
        for (const file of files) {
          const rel = stripSrc(normalizePosix(file));
          if (!rel.startsWith('pages/')) continue;
          const sub = rel.slice(6).replace(/\.[^.]+$/, '');
          let routePath: string;
          if (sub === 'index') {
            routePath = '/';
          } else if (sub.endsWith('/index')) {
            routePath = '/' + sub.slice(0, -6);
          } else {
            routePath = '/' + sub;
          }

          if (!seen.has(routePath)) {
            seen.add(routePath);
            routeList.push(makeRoute(routePath, file));
          }
        }
      }
    }

    const candidateApiDirs = ['server/api', 'src/server/api'];
    for (const dir of candidateApiDirs) {
      if (fs.exists(dir)) {
        const files = listFilesRecursive(fs, dir);
        for (const file of files) {
          const rel = stripSrc(normalizePosix(file));
          if (!rel.startsWith('server/api/')) continue;
          const sub = rel.slice(11).replace(/\.[^.]+$/, '');
          const routePath = '/api/' + (sub === 'index' ? '' : sub);
          const cleanRoute = routePath.replace(/\/+$/, '') || '/api';

          if (!seen.has(cleanRoute)) {
            seen.add(cleanRoute);
            routeList.push(makeRoute(cleanRoute, file));
          }
        }
      }
    }

    return routeList.sort((a, b) => a.path.localeCompare(b.path));
  },
};

