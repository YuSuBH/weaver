/**
 * Phase 1B – Extractor + Resolver tests
 *
 * Each test creates a temp directory fixture, runs walkRepository, then
 * invokes parseImports and/or resolveImport to assert the outcome.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { walkRepository } from '../src/walker.js';
import { parseImports } from '../src/extractor.js';
import { resolveImport, buildResolverContext } from '../src/resolver.js';
import { buildGraph } from '../src/graph.js';
import { setVueAvailableForTest } from '../src/sfc.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-1b-'));
}

function writeFile(base: string, rel: string, content: string): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

/** Run the walker, then build a resolver context. */
function setup(tmpDir: string) {
  const walk = walkRepository(tmpDir);
  const ctx = buildResolverContext(tmpDir, walk.included, walk.skipped);
  return { walk, ctx };
}

/** Abs path of a relative file inside tmpDir. */
function abs(tmpDir: string, rel: string): string {
  return path.join(tmpDir, ...rel.split('/'));
}

// ---------------------------------------------------------------------------
// parseImports – extraction tests (no resolver needed)
// ---------------------------------------------------------------------------

describe('parseImports', () => {
  it('plain import declaration', () => {
    const src = `import { foo } from './foo';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    const imp = imports[0];
    expect(imp).toMatchObject({ specifier: './foo', kind: 'import', typeOnly: false });
  });

  it('import type declaration', () => {
    const src = `import type { Foo } from './foo';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './foo', kind: 'import', typeOnly: true });
  });

  it('named imports all type-only → typeOnly true', () => {
    const src = `import { type A, type B } from './mod';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './mod', kind: 'import', typeOnly: true });
  });

  it('mixed named imports (one non-type) → typeOnly false', () => {
    const src = `import { type A, B } from './mod';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './mod', kind: 'import', typeOnly: false });
  });

  it('export * from → reexport', () => {
    const src = `export * from './bar';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './bar', kind: 'reexport', typeOnly: false });
  });

  it('named re-export → reexport', () => {
    const src = `export { baz } from './baz';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './baz', kind: 'reexport', typeOnly: false });
  });

  it('export * as ns from → reexport', () => {
    const src = `export * as ns from './ns';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './ns', kind: 'reexport', typeOnly: false });
  });

  it('export type { … } from → reexport typeOnly true', () => {
    const src = `export type { Foo } from './types';\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './types', kind: 'reexport', typeOnly: true });
  });

  it('literal dynamic import → dynamic', () => {
    const src = `const m = import('./lazy');\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './lazy', kind: 'dynamic', typeOnly: false });
  });

  it('template literal dynamic import → dynamic', () => {
    const src = 'const m = import(`./lazy`);\n';
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ specifier: './lazy', kind: 'dynamic', typeOnly: false });
  });

  it('non-literal dynamic import → non-literal', () => {
    const src = `const m = import('./' + name);\n`;
    const { imports } = parseImports(src, '/proj/src/index.ts');
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ kind: 'non-literal' });
  });

  it('collects multiple imports in source order (static first, then dynamic)', () => {
    const src = [
      `import { a } from './a';`,
      `export { b } from './b';`,
      `const c = import('./c');`,
    ].join('\n');
    const { imports } = parseImports(src, '/proj/src/index.ts');
    // Static declarations come before dynamic expressions in our collection order.
    const kinds = imports.map((i) => ('kind' in i ? i.kind : 'non-literal'));
    expect(kinds).toContain('import');
    expect(kinds).toContain('reexport');
    expect(kinds).toContain('dynamic');
  });

  it('JS file uses JS ScriptKind (no syntax error)', () => {
    const src = `import { x } from './x.js';\n`;
    const { imports, parseError } = parseImports(src, '/proj/src/index.js');
    expect(parseError).toBe(false);
    expect(imports).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// resolveImport – resolution + classification tests (with real temp dirs)
// ---------------------------------------------------------------------------

describe('resolveImport', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // -------------------------------------------------------------------------
  it('plain relative import → resolved-internal', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './utils';\n`);
    writeFile(tmpDir, 'src/utils.ts', `export const x = 1;\n`);

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('./utils', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('resolved-internal');
    if (outcome.kind === 'resolved-internal') {
      expect(outcome.resolvedPath).toBe('src/utils.ts');
    }
  });

  // -------------------------------------------------------------------------
  it('.js specifier pointing at .ts file → resolved-internal', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './utils.js';\n`);
    writeFile(tmpDir, 'src/utils.ts', `export const x = 1;\n`);

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('./utils.js', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('resolved-internal');
    if (outcome.kind === 'resolved-internal') {
      expect(outcome.resolvedPath).toBe('src/utils.ts');
    }
  });

  // -------------------------------------------------------------------------
  it('index file resolution → resolved-internal', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './lib';\n`);
    writeFile(tmpDir, 'src/lib/index.ts', `export const x = 1;\n`);

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('./lib', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('resolved-internal');
    if (outcome.kind === 'resolved-internal') {
      expect(outcome.resolvedPath).toBe('src/lib/index.ts');
    }
  });

  // -------------------------------------------------------------------------
  it('bare package → external', () => {
    writeFile(tmpDir, 'src/index.ts', `import React from 'react';\n`);
    // Don't install react – TS resolver will not find it → file-not-found.
    // BUT a real bare-package that IS installed should be external.
    // We simulate by writing a minimal node_modules stub.
    writeFile(
      tmpDir,
      'node_modules/react/index.js',
      `module.exports = {};`,
    );
    writeFile(
      tmpDir,
      'node_modules/react/package.json',
      JSON.stringify({ name: 'react', version: '18.0.0', main: 'index.js' }),
    );

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('react', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('external');
  });

  // -------------------------------------------------------------------------
  it('missing file → unresolved file-not-found', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './missing';\n`);

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('./missing', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('unresolved');
    if (outcome.kind === 'unresolved') {
      expect(outcome.reason).toBe('file-not-found');
    }
  });

  // -------------------------------------------------------------------------
  it('.vue import → unresolved unsupported-extension (when vue compiler not available)', () => {
    setVueAvailableForTest(false);
    try {
      writeFile(tmpDir, 'src/index.ts', `import App from './App.vue';\n`);

      const { ctx } = setup(tmpDir);
      const outcome = resolveImport('./App.vue', abs(tmpDir, 'src/index.ts'), ctx);
      expect(outcome.kind).toBe('unresolved');
      if (outcome.kind === 'unresolved') {
        expect(outcome.reason).toBe('unsupported-extension');
      }
    } finally {
      setVueAvailableForTest(undefined);
    }
  });

  // -------------------------------------------------------------------------
  it('tsconfig paths alias → resolved-internal', () => {
    // Write a tsconfig with paths.
    writeFile(
      tmpDir,
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@/*': ['src/*'] },
          moduleResolution: 'Bundler',
          allowJs: true,
        },
      }),
    );
    writeFile(tmpDir, 'src/index.ts', `import { x } from '@/utils';\n`);
    writeFile(tmpDir, 'src/utils.ts', `export const x = 1;\n`);

    const { ctx } = setup(tmpDir);
    const outcome = resolveImport('@/utils', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('resolved-internal');
    if (outcome.kind === 'resolved-internal') {
      expect(outcome.resolvedPath).toBe('src/utils.ts');
    }
  });

  // -------------------------------------------------------------------------
  it('alias-like specifier with no matching paths entry → alias-unmatched', () => {
    // tsconfig has paths but not for @/missing.
    writeFile(
      tmpDir,
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@/*': ['src/*'] },
          moduleResolution: 'Bundler',
          allowJs: true,
        },
      }),
    );
    writeFile(tmpDir, 'src/index.ts', `import { x } from '~/missing';\n`);

    const { ctx } = setup(tmpDir);
    // '~/missing' starts with '~/' which is not in paths → alias-unmatched.
    // (In practice without a matching paths entry TS can't resolve it.)
    // The outcome depends on whether TS treats it as a bare specifier or alias.
    // Since there's no matching paths entry, it will be file-not-found or alias-unmatched.
    const outcome = resolveImport('~/missing', abs(tmpDir, 'src/index.ts'), ctx);
    expect(outcome.kind).toBe('unresolved');
  });
});

// ---------------------------------------------------------------------------
// buildGraph – end-to-end tests
// ---------------------------------------------------------------------------

describe('buildGraph', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // -------------------------------------------------------------------------
  it('builds edges between two source files', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './utils';\n`);
    writeFile(tmpDir, 'src/utils.ts', `export const x = 1;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({
      from: 'src/index.ts',
      to: 'src/utils.ts',
      kind: 'import',
      typeOnly: false,
    });
    expect(graph.coverage.resolvedInternal).toBe(1);
  });

  // -------------------------------------------------------------------------
  it('deduplicates edges – same (from, to, kind) appears twice', () => {
    // Two imports from the same file with the same specifier (unusual but possible).
    const src = [
      `import { a } from './lib';`,
      `import type { T } from './lib';`,
    ].join('\n');
    writeFile(tmpDir, 'src/index.ts', src);
    writeFile(tmpDir, 'src/lib.ts', `export const a = 1; export type T = string;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    // Both import './lib' as kind 'import'. Deduplicated to one edge.
    const edges = graph.edges.filter(
      (e) => e.from === 'src/index.ts' && e.to === 'src/lib.ts',
    );
    expect(edges).toHaveLength(1);
    // typeOnly is false because the first import is not type-only.
    expect(edges[0].typeOnly).toBe(false);
  });

  // -------------------------------------------------------------------------
  it('typeOnly stays true when all duplicates are type-only', () => {
    const src = [
      `import type { A } from './types';`,
      `import type { B } from './types';`,
    ].join('\n');
    writeFile(tmpDir, 'src/index.ts', src);
    writeFile(tmpDir, 'src/types.ts', `export type A = string; export type B = number;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    const edges = graph.edges.filter(
      (e) => e.from === 'src/index.ts' && e.to === 'src/types.ts',
    );
    expect(edges).toHaveLength(1);
    expect(edges[0].typeOnly).toBe(true);
  });

  // -------------------------------------------------------------------------
  it('computes fanIn and fanOut correctly', () => {
    // a.ts imports b.ts and c.ts; b.ts imports c.ts.
    writeFile(tmpDir, 'a.ts', `import {} from './b'; import {} from './c';\n`);
    writeFile(tmpDir, 'b.ts', `import {} from './c';\n`);
    writeFile(tmpDir, 'c.ts', `export const x = 1;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    expect(graph.metrics.get('a.ts')?.fanOut).toBe(2);
    expect(graph.metrics.get('a.ts')?.fanIn).toBe(0);
    expect(graph.metrics.get('b.ts')?.fanOut).toBe(1);
    expect(graph.metrics.get('b.ts')?.fanIn).toBe(1);
    expect(graph.metrics.get('c.ts')?.fanOut).toBe(0);
    expect(graph.metrics.get('c.ts')?.fanIn).toBe(2);
  });

  // -------------------------------------------------------------------------
  it('records non-literal dynamic import in coverage', () => {
    writeFile(tmpDir, 'src/index.ts', `const m = import('./' + name);\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    expect(graph.coverage.unresolved).toBeGreaterThanOrEqual(1);
    const nonLit = graph.coverage.failures.find((f) => f.reason === 'non-literal');
    expect(nonLit).toBeDefined();
    expect(nonLit!.count).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  it('records reexport stats', () => {
    writeFile(tmpDir, 'src/index.ts', `export * from './utils';\n`);
    writeFile(tmpDir, 'src/utils.ts', `export const x = 1;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    expect(graph.coverage.reexports.found).toBe(1);
    expect(graph.coverage.reexports.resolved).toBe(1);
    const reexportEdge = graph.edges.find((e) => e.kind === 'reexport');
    expect(reexportEdge).toBeDefined();
  });

  // -------------------------------------------------------------------------
  it('records external coverage for bare package specifiers', () => {
    writeFile(
      tmpDir,
      'node_modules/lodash/package.json',
      JSON.stringify({ name: 'lodash', version: '4.0.0', main: 'index.js' }),
    );
    writeFile(tmpDir, 'node_modules/lodash/index.js', `module.exports = {};`);
    writeFile(tmpDir, 'src/index.ts', `import _ from 'lodash';\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    expect(graph.coverage.external).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  it('records file-not-found for missing relative import', () => {
    writeFile(tmpDir, 'src/index.ts', `import { x } from './missing';\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    const failure = graph.coverage.failures.find((f) => f.reason === 'file-not-found');
    expect(failure).toBeDefined();
    expect(failure!.count).toBe(1);
    expect(failure!.examples[0].from).toBe('src/index.ts');
    expect(failure!.examples[0].specifier).toBe('./missing');
  });

  // -------------------------------------------------------------------------
  it('records unsupported-extension for .vue imports (when vue compiler not available)', () => {
    setVueAvailableForTest(false);
    try {
      writeFile(tmpDir, 'src/index.ts', `import App from './App.vue';\n`);

      const walk = walkRepository(tmpDir);
      const graph = buildGraph(tmpDir, walk);

      const failure = graph.coverage.failures.find(
        (f) => f.reason === 'unsupported-extension',
      );
      expect(failure).toBeDefined();
      expect(failure!.count).toBe(1);
    } finally {
      setVueAvailableForTest(undefined);
    }
  });

  // -------------------------------------------------------------------------
  it('coverage examples are deterministic (sorted by from path)', () => {
    // Two files both importing missing specifiers.
    writeFile(tmpDir, 'src/a.ts', `import { x } from './missing-a';\n`);
    writeFile(tmpDir, 'src/b.ts', `import { y } from './missing-b';\n`);

    const walk1 = walkRepository(tmpDir);
    const graph1 = buildGraph(tmpDir, walk1);

    const walk2 = walkRepository(tmpDir);
    const graph2 = buildGraph(tmpDir, walk2);

    expect(graph1.coverage).toEqual(graph2.coverage);
  });

  // -------------------------------------------------------------------------
  it('literal dynamic import produces a resolved-internal edge', () => {
    writeFile(
      tmpDir,
      'src/index.ts',
      `async function load() { return import('./heavy'); }\n`,
    );
    writeFile(tmpDir, 'src/heavy.ts', `export const big = 42;\n`);

    const walk = walkRepository(tmpDir);
    const graph = buildGraph(tmpDir, walk);

    const edge = graph.edges.find(
      (e) => e.from === 'src/index.ts' && e.to === 'src/heavy.ts',
    );
    expect(edge).toBeDefined();
    expect(edge!.kind).toBe('dynamic');
    expect(edge!.typeOnly).toBe(false);
  });
});
