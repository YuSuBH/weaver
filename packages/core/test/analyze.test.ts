/**
 * Phase 1C – analyze() + adapter tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { analyze } from '../src/analyze.js';
import { noneAdapter } from '../src/adapter.js';
import { parseAnalysisResult } from '../src/contract.js';
import type { Adapter, FsView } from '../src/adapter.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-1c-'));
}

function writeFile(base: string, rel: string, content: string): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

// ---------------------------------------------------------------------------
// noneAdapter – unit tests
// ---------------------------------------------------------------------------

describe('noneAdapter', () => {
  it('id is "none"', () => {
    expect(noneAdapter.id).toBe('none');
  });

  it('detect() always returns false', () => {
    const fsView: FsView = {
      exists: () => true,
      readText: () => undefined,
      list: () => [],
    };
    expect(noneAdapter.detect(fsView)).toBe(false);
  });

  it('classify – .d.ts → types', () => {
    expect(noneAdapter.classify('src/types.d.ts')).toEqual({
      category: 'types',
      reachedByFramework: false,
    });
  });

  it('classify – .test.ts → test', () => {
    expect(noneAdapter.classify('src/utils.test.ts')).toEqual({
      category: 'test',
      reachedByFramework: false,
    });
  });

  it('classify – .spec.tsx → test', () => {
    expect(noneAdapter.classify('src/Button.spec.tsx')).toEqual({
      category: 'test',
      reachedByFramework: false,
    });
  });

  it('classify – __tests__/ directory → test', () => {
    expect(noneAdapter.classify('src/__tests__/foo.ts')).toEqual({
      category: 'test',
      reachedByFramework: false,
    });
  });

  it('classify – *.config.ts → config', () => {
    expect(noneAdapter.classify('vite.config.ts')).toEqual({
      category: 'config',
      reachedByFramework: false,
    });
  });

  it('classify – *.config.js → config', () => {
    expect(noneAdapter.classify('jest.config.js')).toEqual({
      category: 'config',
      reachedByFramework: false,
    });
  });

  it('classify – index.ts → entry', () => {
    expect(noneAdapter.classify('src/index.ts')).toEqual({
      category: 'entry',
      reachedByFramework: false,
    });
  });

  it('classify – main.ts → entry', () => {
    expect(noneAdapter.classify('src/main.ts')).toEqual({
      category: 'entry',
      reachedByFramework: false,
    });
  });

  it('classify – unknown file → null', () => {
    expect(noneAdapter.classify('src/components/Button.tsx')).toBeNull();
  });

  it('classify – no framework-specific paths (pages/, app/)', () => {
    // These must return null from the 'none' adapter.
    expect(noneAdapter.classify('pages/index.tsx')).not.toMatchObject({ category: 'page' });
    expect(noneAdapter.classify('app/layout.tsx')).not.toMatchObject({ category: 'layout' });
  });

  it('entryPoints() returns empty array', () => {
    const fsView: FsView = {
      exists: () => false,
      readText: () => undefined,
      list: () => [],
    };
    expect(noneAdapter.entryPoints(fsView)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// analyze() – integration tests
// ---------------------------------------------------------------------------

describe('analyze()', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Basic fixture ──────────────────────────────────────────────────────────
  function buildBasicFixture(dir: string): void {
    // src/index.ts imports utils and styles (css will be skipped by walker)
    writeFile(dir, 'src/index.ts', [
      `import { add } from './utils.js';`,
      `import type { Config } from './types.js';`,
      ``,
    ].join('\n'));
    writeFile(dir, 'src/utils.ts', `export function add(a: number, b: number) { return a + b; }\n`);
    writeFile(dir, 'src/types.d.ts', `export type Config = { debug: boolean };\n`);
    writeFile(dir, 'src/style.css', `.foo { color: red; }`);          // skipped
    writeFile(dir, 'README.md', '# readme');                          // skipped
    writeFile(dir, 'vite.config.ts', `export default {};\n`);         // source, included
  }

  it('stats invariant: found = parsed + skipped', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    expect(result.stats.found).toBe(result.stats.parsed + result.stats.skipped);
  });

  it('stats.parsed equals files.length', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    expect(result.stats.parsed).toBe(result.files.length);
  });

  it('every edge endpoint exists in files', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const fileIds = new Set(result.files.map((f) => f.id));
    for (const edge of result.edges) {
      expect(fileIds.has(edge.from), `edge.from "${edge.from}" not in files`).toBe(true);
      expect(fileIds.has(edge.to), `edge.to "${edge.to}" not in files`).toBe(true);
    }
  });

  it('every file has a non-empty folder field', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    for (const file of result.files) {
      expect(file.folder.length, `folder is empty for ${file.path}`).toBeGreaterThan(0);
    }
  });

  it('running analyze() twice gives byte-identical JSON', () => {
    buildBasicFixture(tmpDir);
    const r1 = JSON.stringify(analyze(tmpDir));
    const r2 = JSON.stringify(analyze(tmpDir));
    expect(r1).toBe(r2);
  });

  it('result passes parseAnalysisResult validation', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    // Should not throw.
    expect(() => parseAnalysisResult(result)).not.toThrow();
  });

  it('schemaVersion is 1', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    expect(result.schemaVersion).toBe(1);
  });

  it('framework is "none" by default', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    expect(result.framework).toBe('none');
  });

  it('files are sorted by path', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const paths = result.files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort());
  });

  it('edges are sorted by (from, to, kind)', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const sorted = [...result.edges].sort((a, b) => {
      return a.from.localeCompare(b.from) ||
        a.to.localeCompare(b.to) ||
        a.kind.localeCompare(b.kind);
    });
    // Compare by id tuples
    expect(result.edges.map((e) => `${e.from}/${e.to}/${e.kind}`)).toEqual(
      sorted.map((e) => `${e.from}/${e.to}/${e.kind}`),
    );
  });

  it('skipped list contains the css and md files', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const skippedPaths = result.skipped.map((s) => s.path);
    expect(skippedPaths).toContain('src/style.css');
    expect(skippedPaths).toContain('README.md');
  });

  it('vite.config.ts classified as config category', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const configFile = result.files.find((f) => f.path === 'vite.config.ts');
    expect(configFile).toBeDefined();
    expect(configFile!.category).toBe('config');
  });

  it('src/index.ts classified as entry category', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const indexFile = result.files.find((f) => f.path === 'src/index.ts');
    expect(indexFile).toBeDefined();
    expect(indexFile!.category).toBe('entry');
  });

  it('src/types.d.ts classified as types category', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    const typesFile = result.files.find((f) => f.path === 'src/types.d.ts');
    expect(typesFile).toBeDefined();
    expect(typesFile!.category).toBe('types');
  });

  it('fanIn and fanOut are consistent with edges', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);

    // Build expected fan metrics from the edge list.
    const expectedFanOut = new Map<string, number>();
    const expectedFanIn = new Map<string, number>();
    for (const f of result.files) {
      expectedFanOut.set(f.id, 0);
      expectedFanIn.set(f.id, 0);
    }
    for (const e of result.edges) {
      expectedFanOut.set(e.from, (expectedFanOut.get(e.from) ?? 0) + 1);
      expectedFanIn.set(e.to, (expectedFanIn.get(e.to) ?? 0) + 1);
    }

    for (const file of result.files) {
      expect(file.fanOut, `fanOut for ${file.path}`).toBe(expectedFanOut.get(file.id) ?? 0);
      expect(file.fanIn, `fanIn for ${file.path}`).toBe(expectedFanIn.get(file.id) ?? 0);
    }
  });

  it('root is stored in the result', () => {
    buildBasicFixture(tmpDir);
    const result = analyze(tmpDir);
    expect(result.root).toBeTruthy();
  });

  // ── Custom adapter ─────────────────────────────────────────────────────────
  it('respects a custom adapter id', () => {
    writeFile(tmpDir, 'src/index.ts', 'export const x = 1;\n');

    const stubAdapter: Adapter = {
      id: 'stub-framework',
      detect: () => true,
      entryPoints: () => ['src/index.ts'],
      classify: (p) => p.endsWith('index.ts')
        ? { category: 'entry', reachedByFramework: true }
        : null,
    };

    const result = analyze(tmpDir, { adapter: stubAdapter });
    expect(result.framework).toBe('stub-framework');

    const indexFile = result.files.find((f) => f.path === 'src/index.ts');
    expect(indexFile?.reachedByFramework).toBe(true);
    expect(indexFile?.category).toBe('entry');
  });

  it('empty directory produces empty files/edges with correct stats', () => {
    // tmpDir is empty
    const result = analyze(tmpDir);
    expect(result.files).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
    expect(result.stats.parsed).toBe(0);
    expect(result.stats.found).toBe(result.stats.parsed + result.stats.skipped);
  });
});
