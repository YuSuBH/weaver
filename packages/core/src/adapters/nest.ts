import * as path from 'node:path';
import type { Adapter, FsView, Route } from '../adapter.js';
import { hasDependency, listFilesRecursive, makeRoute } from './utils.js';

export const nestAdapter: Adapter = {
  id: 'nest',

  detect(fs: FsView): boolean {
    return hasDependency(fs, '@nestjs/core') || fs.exists('nest-cli.json');
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    const base = path.posix.basename(filePath);

    if (base === 'main.ts' || base === 'main.js') {
      return { category: 'Entry', reachedByFramework: true };
    }

    if (base.endsWith('.controller.ts') || base.endsWith('.controller.js')) {
      return { category: 'Controller', reachedByFramework: true };
    }

    if (base.endsWith('.module.ts') || base.endsWith('.module.js')) {
      return { category: 'Module', reachedByFramework: false };
    }

    if (base.endsWith('.service.ts') || base.endsWith('.service.js')) {
      return { category: 'Service', reachedByFramework: false };
    }

    return null;
  },

  entryPoints(fs: FsView): string[] {
    const entries: string[] = [];
    const candidates = ['main.ts', 'src/main.ts'];

    for (const c of candidates) {
      if (fs.exists(c)) {
        entries.push(c);
      }
    }

    if (fs.exists('src')) {
      const files = listFilesRecursive(fs, 'src');
      for (const f of files) {
        const base = path.posix.basename(f);
        if (base === 'main.ts' && !entries.includes(f)) {
          entries.push(f);
        }
      }
    }

    return entries.sort((a, b) => a.localeCompare(b));
  },

  routes(fs: FsView): Route[] {
    const routeList: Route[] = [];
    const seen = new Set<string>();

    const dirsToCheck = ['src', '.'];
    const controllerFiles: string[] = [];

    for (const dir of dirsToCheck) {
      if (fs.exists(dir)) {
        const files = dir === '.' ? fs.list('.').filter((f) => f.endsWith('.controller.ts')) : listFilesRecursive(fs, dir);
        for (const f of files) {
          if (f.endsWith('.controller.ts') && !controllerFiles.includes(f)) {
            controllerFiles.push(f);
          }
        }
      }
    }

    for (const file of controllerFiles) {
      const content = fs.readText(file);
      if (!content) continue;

      const controllerMatch = /@Controller\(\s*(?:['"]([^'"]*)['"])?\s*\)/.exec(content);
      if (!controllerMatch) continue;

      const rawPrefix = controllerMatch[1] ?? '';
      const prefix = rawPrefix ? (rawPrefix.startsWith('/') ? rawPrefix : '/' + rawPrefix) : '';

      const methodRegex = /@(Get|Post|Put|Delete|Patch|Options|Head)\(\s*(?:['"]([^'"]*)['"])?\s*\)/g;
      let methodMatch: RegExpExecArray | null;
      let foundMethods = false;

      while ((methodMatch = methodRegex.exec(content)) !== null) {
        foundMethods = true;
        const rawSub = methodMatch[2] ?? '';
        const sub = rawSub ? (rawSub.startsWith('/') ? rawSub : '/' + rawSub) : '';
        const full = (prefix + sub).replace(/\/+/g, '/') || '/';

        if (!seen.has(full)) {
          seen.add(full);
          routeList.push(makeRoute(full, file));
        }
      }

      if (!foundMethods) {
        const full = prefix || '/';
        if (!seen.has(full)) {
          seen.add(full);
          routeList.push(makeRoute(full, file));
        }
      }
    }

    return routeList.sort((a, b) => a.path.localeCompare(b.path));
  },
};

