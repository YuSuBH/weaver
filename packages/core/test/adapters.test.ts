import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { analyze } from '../src/analyze.js';
import { repoSummary } from '../src/selectors.js';
import { computeInsights } from '../src/graph-math.js';
import { parseImports } from '../src/extractor.js';
import { walkRepository } from '../src/walker.js';
import { buildGraph } from '../src/graph.js';
import { resolveImport, buildResolverContext } from '../src/resolver.js';
import { noneAdapter, detectAdapter, type FsView } from '../src/adapter.js';
import {
  nextAdapter,
  angularAdapter,
  nuxtAdapter,
  reactAdapter,
  nestAdapter,
  BUILTIN_ADAPTERS,
} from '../src/adapters/index.js';
import { setVueAvailableForTest, setSvelteAvailableForTest } from '../src/sfc.js';

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(base: string, rel: string, content: string): void {
  const absPath = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

describe('Phase 9A: Adapters & Require & SFC', () => {
  // =========================================================================
  // 1. CommonJS require() support
  // =========================================================================
  describe('CommonJS require() support', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = makeTmpDir('depgraph-require-');
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('creates an edge with kind "require" for literal require()', () => {
      writeFile(tmpDir, 'src/main.js', `const other = require('./other');\n`);
      writeFile(tmpDir, 'src/other.js', `module.exports = { value: 42 };\n`);

      const result = analyze(tmpDir);
      expect(result.schemaVersion).toBe(2);

      const requireEdge = result.edges.find((e) => e.kind === 'require');
      expect(requireEdge).toBeDefined();
      expect(requireEdge!.from).toBe('file:src/main.js');
      expect(requireEdge!.to).toBe('file:src/other.js');
      expect(requireEdge!.typeOnly).toBe(false);
    });

    it('records non-literal require() in coverage as "non-literal"', () => {
      writeFile(tmpDir, 'src/main.js', `const mod = require(getModuleName());\n`);

      const result = analyze(tmpDir);
      expect(result.coverage.unresolved).toBeGreaterThan(0);

      const nonLit = result.coverage.failures.find((f) => f.reason === 'non-literal');
      expect(nonLit).toBeDefined();
      expect(nonLit!.count).toBe(1);
      expect(nonLit!.examples[0].from).toBe('src/main.js');
    });

    it('supports TypeScript import x = require("...") syntax', () => {
      writeFile(tmpDir, 'src/main.ts', `import other = require('./other');\n`);
      writeFile(tmpDir, 'src/other.ts', `export const val = 1;\n`);

      const result = analyze(tmpDir);
      const reqEdge = result.edges.find((e) => e.kind === 'require');
      expect(reqEdge).toBeDefined();
      expect(reqEdge!.to).toBe('file:src/other.ts');
    });
  });

  // =========================================================================
  // 2. Single-file components (.vue and .svelte)
  // =========================================================================
  describe('Single-file components (.vue and .svelte)', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = makeTmpDir('depgraph-sfc-');
      setVueAvailableForTest(undefined);
      setSvelteAvailableForTest(undefined);
    });

    afterEach(() => {
      setVueAvailableForTest(undefined);
      setSvelteAvailableForTest(undefined);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('extracts imports from .vue component script blocks using @vue/compiler-sfc', () => {
      writeFile(
        tmpDir,
        'src/App.vue',
        `<template><div>{{ msg }}</div></template>
<script>
import { helper } from './helper.js';
export default { data() { return { msg: helper() }; } };
</script>
<script setup>
import { setupHelper } from './setup-helper.js';
</script>`,
      );
      writeFile(tmpDir, 'src/helper.ts', `export function helper() { return 'hi'; }\n`);
      writeFile(tmpDir, 'src/setup-helper.ts', `export function setupHelper() { return 'bye'; }\n`);

      const result = analyze(tmpDir);
      const appNode = result.files.find((f) => f.path === 'src/App.vue');
      expect(appNode).toBeDefined();

      const helperEdge = result.edges.find((e) => e.from === 'file:src/App.vue' && e.to === 'file:src/helper.ts');
      expect(helperEdge).toBeDefined();

      const setupHelperEdge = result.edges.find((e) => e.from === 'file:src/App.vue' && e.to === 'file:src/setup-helper.ts');
      expect(setupHelperEdge).toBeDefined();
    });

    it('extracts imports from .svelte component script blocks using svelte/compiler', () => {
      writeFile(
        tmpDir,
        'src/Component.svelte',
        `<script context="module">
import { moduleHelper } from './module-helper.js';
</script>
<script>
import { instanceHelper } from './instance-helper.js';
</script>
<div>Hello</div>`,
      );
      writeFile(tmpDir, 'src/module-helper.ts', `export const moduleHelper = 1;\n`);
      writeFile(tmpDir, 'src/instance-helper.ts', `export const instanceHelper = 2;\n`);

      const result = analyze(tmpDir);
      const compNode = result.files.find((f) => f.path === 'src/Component.svelte');
      expect(compNode).toBeDefined();

      const modEdge = result.edges.find((e) => e.from === 'file:src/Component.svelte' && e.to === 'file:src/module-helper.ts');
      expect(modEdge).toBeDefined();

      const instEdge = result.edges.find((e) => e.from === 'file:src/Component.svelte' && e.to === 'file:src/instance-helper.ts');
      expect(instEdge).toBeDefined();
    });

    it('resolves imports referencing .vue files when Vue compiler is available', () => {
      writeFile(tmpDir, 'src/main.ts', `import App from './App.vue';\nApp();\n`);
      writeFile(tmpDir, 'src/App.vue', `<template><div>App</div></template><script>export default {};</script>`);

      const result = analyze(tmpDir);
      expect(result.coverage.unresolved).toBe(0);
      const edge = result.edges.find((e) => e.from === 'file:src/main.ts' && e.to === 'file:src/App.vue');
      expect(edge).toBeDefined();
    });

    it('reports .vue and .svelte as "unsupported-extension" when optional dependency is not available', () => {
      setVueAvailableForTest(false);
      setSvelteAvailableForTest(false);

      writeFile(tmpDir, 'src/main.ts', `import App from './App.vue';\nimport SvelteComp from './Comp.svelte';\n`);
      writeFile(tmpDir, 'src/App.vue', `<template><div>App</div></template>`);
      writeFile(tmpDir, 'src/Comp.svelte', `<div>Comp</div>`);

      const result = analyze(tmpDir);
      // Walker should not include .vue and .svelte as nodes when compiler is not available
      expect(result.files.find((f) => f.path === 'src/App.vue')).toBeUndefined();
      expect(result.files.find((f) => f.path === 'src/Comp.svelte')).toBeUndefined();

      // Coverage should report unsupported-extension failures
      const unsupp = result.coverage.failures.find((f) => f.reason === 'unsupported-extension');
      expect(unsupp).toBeDefined();
      expect(unsupp!.count).toBe(2);
    });
  });

  // =========================================================================
  // 3 & 6. Adapters: Detection, Classification, Routes, and Unimported Insights
  // =========================================================================
  describe('Adapters', () => {
    // --- Next.js adapter ---
    describe('next adapter', () => {
      const projectDir = path.join(FIXTURES_DIR, 'next-project');

      it('detects Next.js project via package.json', () => {
        const result = analyze(projectDir);
        expect(result.framework).toBe('next');
      });

      it('classifies Next.js pages, layouts, api routes, and middleware with reachedByFramework true', () => {
        const result = analyze(projectDir);

        const pageNode = result.files.find((f) => f.path === 'pages/index.tsx');
        expect(pageNode?.category).toBe('Page');
        expect(pageNode?.reachedByFramework).toBe(true);

        const aboutNode = result.files.find((f) => f.path === 'pages/about.tsx');
        expect(aboutNode?.category).toBe('Page');
        expect(aboutNode?.reachedByFramework).toBe(true);

        const apiNode = result.files.find((f) => f.path === 'pages/api/hello.ts');
        expect(apiNode?.category).toBe('API route');
        expect(apiNode?.reachedByFramework).toBe(true);

        const layoutNode = result.files.find((f) => f.path === 'app/layout.tsx');
        expect(layoutNode?.category).toBe('Layout');
        expect(layoutNode?.reachedByFramework).toBe(true);

        const dashPage = result.files.find((f) => f.path === 'app/dashboard/page.tsx');
        expect(dashPage?.category).toBe('Page');
        expect(dashPage?.reachedByFramework).toBe(true);

        const dashLoading = result.files.find((f) => f.path === 'app/dashboard/loading.tsx');
        expect(dashLoading?.category).toBe('Loading');
        expect(dashLoading?.reachedByFramework).toBe(true);

        const middleware = result.files.find((f) => f.path === 'middleware.ts');
        expect(middleware?.category).toBe('Middleware');
        expect(middleware?.reachedByFramework).toBe(true);
      });

      it('lists routes and repoSummary counts them', () => {
        const result = analyze(projectDir);
        expect(result.routes).toBeDefined();
        const routePaths = result.routes!.map((r) => r.path);
        expect(routePaths).toContain('/');
        expect(routePaths).toContain('/about');
        expect(routePaths).toContain('/api/hello');
        expect(routePaths).toContain('/dashboard');

        const summary = repoSummary(result);
        expect(summary.routeCount).toBe(result.routes!.length);
        expect(summary.routeCount).toBeGreaterThanOrEqual(4);
      });

      it('excludes reachedByFramework files from unimported insights, but includes unimported helper', () => {
        const result = analyze(projectDir);
        const insights = computeInsights(result);
        const unimported = insights.find((i) => i.kind === 'unimported');

        expect(unimported).toBeDefined();
        // Plain unused helper MUST be in unimported list
        expect(unimported!.fileIds).toContain('file:src/utils/unused-helper.ts');

        // Pages and routes with reachedByFramework true MUST NOT be in unimported list
        expect(unimported!.fileIds).not.toContain('file:pages/about.tsx');
        expect(unimported!.fileIds).not.toContain('file:pages/index.tsx');
        expect(unimported!.fileIds).not.toContain('file:app/dashboard/page.tsx');
      });
    });

    // --- Angular adapter ---
    describe('angular adapter', () => {
      const projectDir = path.join(FIXTURES_DIR, 'angular-project');

      it('detects Angular project via @angular/core in package.json', () => {
        const result = analyze(projectDir);
        expect(result.framework).toBe('angular');
      });

      it('classifies Angular components, modules, services, directives, pipes, guards, and entries', () => {
        const result = analyze(projectDir);

        const comp = result.files.find((f) => f.path === 'src/app/app.component.ts');
        expect(comp?.category).toBe('Component');

        const mod = result.files.find((f) => f.path === 'src/app/app.module.ts');
        expect(mod?.category).toBe('Module');

        const srv = result.files.find((f) => f.path === 'src/app/user.service.ts');
        expect(srv?.category).toBe('Service');

        const dir = result.files.find((f) => f.path === 'src/app/highlight.directive.ts');
        expect(dir?.category).toBe('Directive');

        const pipe = result.files.find((f) => f.path === 'src/app/truncate.pipe.ts');
        expect(pipe?.category).toBe('Pipe');

        const guard = result.files.find((f) => f.path === 'src/app/auth.guard.ts');
        expect(guard?.category).toBe('Guard');

        const main = result.files.find((f) => f.path === 'src/main.ts');
        expect(main?.category).toBe('Entry');
        expect(main?.reachedByFramework).toBe(true);

        const routesFile = result.files.find((f) => f.path === 'src/app/app.routes.ts');
        expect(routesFile?.category).toBe('Route');
        expect(routesFile?.reachedByFramework).toBe(true);
      });

      it('treats templateUrl and styleUrls as non-edges', () => {
        const result = analyze(projectDir);
        const compEdges = result.edges.filter((e) => e.from === 'file:src/app/app.component.ts');
        // No edges pointing to html or css
        expect(compEdges.some((e) => e.to.endsWith('.html'))).toBe(false);
        expect(compEdges.some((e) => e.to.endsWith('.css'))).toBe(false);
      });

      it('lists routes from app.routes.ts and repoSummary counts them', () => {
        const result = analyze(projectDir);
        expect(result.routes).toBeDefined();
        const routePaths = result.routes!.map((r) => r.path);
        expect(routePaths).toContain('/home');
        expect(routePaths).toContain('/about');

        const summary = repoSummary(result);
        expect(summary.routeCount).toBe(result.routes!.length);
      });

      it('excludes reachedByFramework entries from unimported insights, but includes unused helper', () => {
        const result = analyze(projectDir);
        const insights = computeInsights(result);
        const unimported = insights.find((i) => i.kind === 'unimported');

        expect(unimported).toBeDefined();
        expect(unimported!.fileIds).toContain('file:src/app/unused-helper.ts');
        expect(unimported!.fileIds).not.toContain('file:src/main.ts');
        expect(unimported!.fileIds).not.toContain('file:src/app/app.routes.ts');
      });
    });

    // --- Nuxt adapter ---
    describe('nuxt adapter', () => {
      const projectDir = path.join(FIXTURES_DIR, 'nuxt-project');

      it('detects Nuxt project via nuxt in package.json', () => {
        const result = analyze(projectDir);
        expect(result.framework).toBe('nuxt');
      });

      it('classifies Nuxt pages/, layouts/, middleware/, plugins/, server/api/ as reachedByFramework true', () => {
        const result = analyze(projectDir);

        const page = result.files.find((f) => f.path === 'pages/index.vue');
        expect(page?.category).toBe('Page');
        expect(page?.reachedByFramework).toBe(true);

        const layout = result.files.find((f) => f.path === 'layouts/default.vue');
        expect(layout?.category).toBe('Layout');
        expect(layout?.reachedByFramework).toBe(true);

        const mw = result.files.find((f) => f.path === 'middleware/auth.ts');
        expect(mw?.category).toBe('Middleware');
        expect(mw?.reachedByFramework).toBe(true);

        const plugin = result.files.find((f) => f.path === 'plugins/analytics.ts');
        expect(plugin?.category).toBe('Plugin');
        expect(plugin?.reachedByFramework).toBe(true);

        const api = result.files.find((f) => f.path === 'server/api/users.ts');
        expect(api?.category).toBe('API route');
        expect(api?.reachedByFramework).toBe(true);
      });

      it('lists Nuxt routes and repoSummary counts them', () => {
        const result = analyze(projectDir);
        expect(result.routes).toBeDefined();
        const routePaths = result.routes!.map((r) => r.path);
        expect(routePaths).toContain('/');
        expect(routePaths).toContain('/about');
        expect(routePaths).toContain('/api/users');

        const summary = repoSummary(result);
        expect(summary.routeCount).toBe(result.routes!.length);
      });

      it('excludes reachedByFramework files from unimported insights, but includes unused helper', () => {
        const result = analyze(projectDir);
        const insights = computeInsights(result);
        const unimported = insights.find((i) => i.kind === 'unimported');

        expect(unimported).toBeDefined();
        expect(unimported!.fileIds).toContain('file:utils/unused-helper.ts');
        expect(unimported!.fileIds).not.toContain('file:pages/about.vue');
        expect(unimported!.fileIds).not.toContain('file:pages/index.vue');
        expect(unimported!.fileIds).not.toContain('file:server/api/users.ts');
      });
    });

    // --- React adapter ---
    describe('react adapter', () => {
      const projectDir = path.join(FIXTURES_DIR, 'react-project');

      it('detects React project via react in package.json', () => {
        const result = analyze(projectDir);
        expect(result.framework).toBe('react');
      });

      it('classifies React entries, components, hooks, and utils', () => {
        const result = analyze(projectDir);

        const main = result.files.find((f) => f.path === 'src/main.tsx');
        expect(main?.category).toBe('Entry');
        expect(main?.reachedByFramework).toBe(true);

        const app = result.files.find((f) => f.path === 'src/App.tsx');
        expect(app?.category).toBe('Component');

        const btn = result.files.find((f) => f.path === 'src/components/Button.tsx');
        expect(btn?.category).toBe('Component');

        const hook = result.files.find((f) => f.path === 'src/hooks/useAuth.ts');
        expect(hook?.category).toBe('Hook');

        const util = result.files.find((f) => f.path === 'src/utils/format.ts');
        expect(util?.category).toBe('Utility');
      });

      it('extracts entry point from index.html script src', () => {
        const result = analyze(projectDir);
        const mainNode = result.files.find((f) => f.path === 'src/main.tsx');
        expect(mainNode?.reachedByFramework).toBe(true);
      });

      it('excludes reachedByFramework entries from unimported insights, but includes unused helper', () => {
        const result = analyze(projectDir);
        const insights = computeInsights(result);
        const unimported = insights.find((i) => i.kind === 'unimported');

        expect(unimported).toBeDefined();
        expect(unimported!.fileIds).toContain('file:src/utils/unused-helper.ts');
        expect(unimported!.fileIds).not.toContain('file:src/main.tsx');
      });
    });

    // --- Nest adapter ---
    describe('nest adapter', () => {
      const projectDir = path.join(FIXTURES_DIR, 'nest-project');

      it('detects Nest project via @nestjs/core in package.json', () => {
        const result = analyze(projectDir);
        expect(result.framework).toBe('nest');
      });

      it('classifies Nest main.ts, *.module.ts, *.controller.ts, and *.service.ts', () => {
        const result = analyze(projectDir);

        const main = result.files.find((f) => f.path === 'src/main.ts');
        expect(main?.category).toBe('Entry');
        expect(main?.reachedByFramework).toBe(true);

        const ctrl = result.files.find((f) => f.path === 'src/users.controller.ts');
        expect(ctrl?.category).toBe('Controller');
        expect(ctrl?.reachedByFramework).toBe(true);

        const mod = result.files.find((f) => f.path === 'src/app.module.ts');
        expect(mod?.category).toBe('Module');

        const srv = result.files.find((f) => f.path === 'src/users.service.ts');
        expect(srv?.category).toBe('Service');
      });

      it('lists routes from controllers and repoSummary counts them', () => {
        const result = analyze(projectDir);
        expect(result.routes).toBeDefined();
        const routePaths = result.routes!.map((r) => r.path);
        expect(routePaths).toContain('/users/profile');

        const summary = repoSummary(result);
        expect(summary.routeCount).toBe(result.routes!.length);
      });

      it('excludes reachedByFramework files from unimported insights, but includes unused helper', () => {
        const result = analyze(projectDir);
        const insights = computeInsights(result);
        const unimported = insights.find((i) => i.kind === 'unimported');

        expect(unimported).toBeDefined();
        expect(unimported!.fileIds).toContain('file:src/unused-helper.ts');
        expect(unimported!.fileIds).not.toContain('file:src/main.ts');
        expect(unimported!.fileIds).not.toContain('file:src/users.controller.ts');
      });
    });
  });

  // =========================================================================
  // 4. Adapter Selection & Framework check isolation
  // =========================================================================
  describe('Adapter Selection & Framework check isolation', () => {
    it('chooses the first adapter whose detect() is true', () => {
      const fsView: FsView = {
        exists: () => false,
        readText: (rel) => {
          if (rel === 'package.json') {
            return JSON.stringify({ dependencies: { next: '14.0.0', react: '18.0.0' } });
          }
          return undefined;
        },
        list: () => [],
      };
      // Next is prioritized over generic React
      const adapter = detectAdapter(fsView, BUILTIN_ADAPTERS);
      expect(adapter.id).toBe('next');
    });

    it('falls back to noneAdapter when no framework is detected', () => {
      const fsView: FsView = {
        exists: () => false,
        readText: () => undefined,
        list: () => [],
      };
      const adapter = detectAdapter(fsView, BUILTIN_ADAPTERS);
      expect(adapter.id).toBe('none');
    });

    it('framework checks exist ONLY inside packages/core/src/adapters', () => {
      const coreSrcDir = path.resolve(__dirname, '../src');
      const files = fs.readdirSync(coreSrcDir, { withFileTypes: true });

      const checkedFiles: string[] = [];
      const violations: Array<{ file: string; line: number; text: string }> = [];

      // Framework check terms / package names that must NOT appear outside adapters/
      const forbiddenPatterns = [
        /@angular\/core/,
        /@nestjs\/core/,
        /['"]next['"]/,
        /['"]nuxt['"]/,
        /['"]react['"]/,
        /['"]react-dom['"]/,
        /['"]@angular\//,
        /['"]@nestjs\//,
      ];

      for (const entry of files) {
        if (entry.isFile() && entry.name.endsWith('.ts')) {
          checkedFiles.push(entry.name);
          const fullPath = path.join(coreSrcDir, entry.name);
          const content = fs.readFileSync(fullPath, 'utf8');
          const lines = content.split('\n');

          lines.forEach((lineText, idx) => {
            for (const pattern of forbiddenPatterns) {
              if (pattern.test(lineText)) {
                violations.push({
                  file: entry.name,
                  line: idx + 1,
                  text: lineText.trim(),
                });
              }
            }
          });
        }
      }

      expect(checkedFiles.length).toBeGreaterThan(5);
      expect(violations).toEqual([]);
    });
  });
});
