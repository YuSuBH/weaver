import * as path from 'node:path';
import type { Adapter, FsView, Route } from '../adapter.js';
import { hasDependency, listFilesRecursive, makeRoute } from './utils.js';

export const angularAdapter: Adapter = {
  id: 'angular',

  detect(fs: FsView): boolean {
    return hasDependency(fs, '@angular/core') || fs.exists('angular.json');
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    const base = path.posix.basename(filePath);

    if (base === 'main.ts' || base === 'main.js') {
      return { category: 'Entry', reachedByFramework: true };
    }

    if (base === 'app.routes.ts' || base === 'app.routes.js' || base.endsWith('.routes.ts') || base.endsWith('.routes.js')) {
      return { category: 'Route', reachedByFramework: true };
    }

    if (base.endsWith('.component.ts') || base.endsWith('.component.js')) {
      return { category: 'Component', reachedByFramework: false };
    }

    if (base.endsWith('.module.ts') || base.endsWith('.module.js')) {
      return { category: 'Module', reachedByFramework: false };
    }

    if (base.endsWith('.service.ts') || base.endsWith('.service.js')) {
      return { category: 'Service', reachedByFramework: false };
    }

    if (base.endsWith('.directive.ts') || base.endsWith('.directive.js')) {
      return { category: 'Directive', reachedByFramework: false };
    }

    if (base.endsWith('.pipe.ts') || base.endsWith('.pipe.js')) {
      return { category: 'Pipe', reachedByFramework: false };
    }

    if (base.endsWith('.guard.ts') || base.endsWith('.guard.js')) {
      return { category: 'Guard', reachedByFramework: false };
    }

    return null;
  },

  entryPoints(fs: FsView): string[] {
    const entries: string[] = [];
    const candidates = [
      'main.ts',
      'src/main.ts',
      'app.routes.ts',
      'src/app/app.routes.ts',
    ];

    for (const c of candidates) {
      if (fs.exists(c)) {
        entries.push(c);
      }
    }

    if (fs.exists('src')) {
      const files = listFilesRecursive(fs, 'src');
      for (const f of files) {
        const base = path.posix.basename(f);
        if ((base === 'main.ts' || base.endsWith('.routes.ts')) && !entries.includes(f)) {
          entries.push(f);
        }
      }
    }

    return entries.sort((a, b) => a.localeCompare(b));
  },

  routes(fs: FsView): Route[] {
    const routeList: Route[] = [];
    const seen = new Set<string>();

    const routeFileCandidates = [
      'app.routes.ts',
      'src/app/app.routes.ts',
      'src/app.routes.ts',
    ];

    if (fs.exists('src')) {
      const files = listFilesRecursive(fs, 'src');
      for (const f of files) {
        if (f.endsWith('.routes.ts') && !routeFileCandidates.includes(f)) {
          routeFileCandidates.push(f);
        }
      }
    }

    for (const routeFile of routeFileCandidates) {
      const content = fs.readText(routeFile);
      if (!content) continue;

      const pathRegex = /path:\s*['"]([^'"]*)['"]/g;
      let match: RegExpExecArray | null;
      while ((match = pathRegex.exec(content)) !== null) {
        const raw = match[1];
        const routePath = raw === '' ? '/' : (raw.startsWith('/') ? raw : '/' + raw);
        if (!seen.has(routePath)) {
          seen.add(routePath);
          routeList.push(makeRoute(routePath, routeFile));
        }
      }
    }

    return routeList.sort((a, b) => a.path.localeCompare(b.path));
  },
};

