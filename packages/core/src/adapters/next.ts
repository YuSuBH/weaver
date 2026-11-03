import * as path from 'node:path';
import type { Adapter, FsView, Route } from '../adapter.js';
import { hasDependency, listFilesRecursive, makeRoute } from './utils.js';

function normalizePosix(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function stripSrc(relPath: string): string {
  return relPath.startsWith('src/') ? relPath.slice(4) : relPath;
}

export const nextAdapter: Adapter = {
  id: 'next',

  detect(fs: FsView): boolean {
    return hasDependency(fs, 'next');
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    const rel = stripSrc(normalizePosix(filePath));

    // Middleware (at root or inside src/)
    if (rel === 'middleware.ts' || rel === 'middleware.js') {
      return { category: 'Middleware', reachedByFramework: true };
    }

    // Pages router: pages/**
    if (rel.startsWith('pages/')) {
      const rest = rel.slice(6);
      if (rest.startsWith('api/')) {
        return { category: 'API route', reachedByFramework: true };
      }
      return { category: 'Page', reachedByFramework: true };
    }

    // App router: app/**
    if (rel.startsWith('app/')) {
      const base = path.posix.basename(rel).replace(/\.[^.]+$/, '');
      switch (base) {
        case 'page':
        case 'default':
          return { category: 'Page', reachedByFramework: true };
        case 'layout':
        case 'template':
          return { category: 'Layout', reachedByFramework: true };
        case 'route':
          return { category: 'API route', reachedByFramework: true };
        case 'loading':
          return { category: 'Loading', reachedByFramework: true };
        case 'error':
          return { category: 'Error', reachedByFramework: true };
        case 'not-found':
          return { category: 'Not Found', reachedByFramework: true };
      }
    }

    return null;
  },

  entryPoints(fs: FsView): string[] {
    const entries: string[] = [];
    const candidateDirs = ['pages', 'src/pages', 'app', 'src/app'];

    for (const dir of candidateDirs) {
      if (fs.exists(dir)) {
        const files = listFilesRecursive(fs, dir);
        for (const file of files) {
          const classification = this.classify(file);
          if (classification?.reachedByFramework) {
            entries.push(file);
          }
        }
      }
    }

    for (const mw of ['middleware.ts', 'middleware.js', 'src/middleware.ts', 'src/middleware.js']) {
      if (fs.exists(mw)) {
        entries.push(mw);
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
          let sub = rel.slice(6).replace(/\.[^.]+$/, '');
          const baseName = path.posix.basename(sub);
          if (baseName.startsWith('_')) continue; // skip _app, _document, _error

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

    const candidateAppDirs = ['app', 'src/app'];
    for (const dir of candidateAppDirs) {
      if (fs.exists(dir)) {
        const files = listFilesRecursive(fs, dir);
        for (const file of files) {
          const rel = stripSrc(normalizePosix(file));
          if (!rel.startsWith('app/')) continue;
          const baseName = path.posix.basename(rel).replace(/\.[^.]+$/, '');
          if (baseName !== 'page' && baseName !== 'route') continue;

          const dirPart = path.posix.dirname(rel.slice(4)); // relative inside app/
          const segments = dirPart === '.' ? [] : dirPart.split('/');
          // Filter out route groups (e.g. `(marketing)`)
          const cleanSegments = segments.filter((s) => !/^\(.*\)$/.test(s));
          const routePath = cleanSegments.length === 0 ? '/' : '/' + cleanSegments.join('/');

          if (!seen.has(routePath)) {
            seen.add(routePath);
            routeList.push(makeRoute(routePath, file));
          }
        }
      }
    }

    return routeList.sort((a, b) => a.path.localeCompare(b.path));
  },
};

