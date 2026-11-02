import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { AnalysisWorkerClient } from '../src/worker-host';
import { CacheManager } from '../src/cache';
import type { AnalysisResult } from '@depgraph/core';

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-ext-test-'));
}

function writeFile(base: string, rel: string, content: string): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

describe('CacheManager', () => {
  let tmpStorage: string;
  let mockContext: vscode.ExtensionContext;
  let cache: CacheManager;

  beforeEach(() => {
    tmpStorage = makeTmpDir();
    mockContext = {
      globalStorageUri: { fsPath: tmpStorage } as vscode.Uri,
    } as unknown as vscode.ExtensionContext;
    cache = new CacheManager(mockContext);
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('stores and retrieves AnalysisResult by root path', () => {
    const mockResult: AnalysisResult = {
      schemaVersion: 1,
      root: '/workspace/app',
      framework: 'none',
      files: [
        {
          id: 'file:src/index.ts',
          path: 'src/index.ts',
          folder: 'src',
          category: 'entry',
          lines: 10,
          hash: 'abc1234',
          fanIn: 0,
          fanOut: 0,
          reachedByFramework: false,
        },
      ],
      edges: [],
      coverage: {
        resolvedInternal: 0,
        external: 0,
        excluded: 0,
        unresolved: 0,
        reexports: { found: 0, resolved: 0 },
        failures: [],
      },
      stats: { found: 1, parsed: 1, skipped: 0 },
      skipped: [],
    };

    expect(cache.get('/workspace/app')).toBeUndefined();
    cache.set('/workspace/app', mockResult);

    const retrieved = cache.get('/workspace/app');
    expect(retrieved).toEqual(mockResult);
  });

  it('ignores cache if schemaVersion differs', () => {
    // Write invalid schemaVersion directly
    const key = (cache as unknown as { key: (p: string) => string }).key('/workspace/app');
    const filePath = path.join(tmpStorage, `${key}.json`);
    fs.writeFileSync(
      filePath,
      JSON.stringify({ schemaVersion: 999, root: '/workspace/app' }),
      'utf8',
    );

    expect(cache.get('/workspace/app')).toBeUndefined();
  });

  it('clears all cached results', () => {
    const mockResult: AnalysisResult = {
      schemaVersion: 1,
      root: '/workspace/app',
      framework: 'none',
      files: [],
      edges: [],
      coverage: {
        resolvedInternal: 0,
        external: 0,
        excluded: 0,
        unresolved: 0,
        reexports: { found: 0, resolved: 0 },
        failures: [],
      },
      stats: { found: 0, parsed: 0, skipped: 0 },
      skipped: [],
    };

    cache.set('/workspace/app1', mockResult);
    cache.set('/workspace/app2', mockResult);

    expect(cache.get('/workspace/app1')).toBeDefined();
    expect(cache.get('/workspace/app2')).toBeDefined();

    cache.clear();

    expect(cache.get('/workspace/app1')).toBeUndefined();
    expect(cache.get('/workspace/app2')).toBeUndefined();
  });
});

describe('AnalysisWorkerClient', () => {
  let tmpDir: string;
  let client: AnalysisWorkerClient;

  beforeEach(() => {
    tmpDir = makeTmpDir();
    const extensionPath = path.resolve(__dirname, '..');
    client = new AnalysisWorkerClient(extensionPath);
  });

  afterEach(() => {
    client.dispose();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('runs analyze in worker thread and streams progress', async () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'worker-test' }));
    writeFile(tmpDir, 'src/index.ts', "import { foo } from './foo';\nconsole.log(foo);");
    writeFile(tmpDir, 'src/foo.ts', "export const foo = 'hello';");

    const progressPhases: string[] = [];

    const result = await client.runAnalyze(tmpDir, {
      onProgress: (p) => {
        progressPhases.push(p.phase);
      },
    });

    expect(result.files.length).toBe(2);
    expect(result.edges.length).toBe(1);
    expect(progressPhases.length).toBeGreaterThan(0);
  });

  it('runs analyzeIncremental in worker thread', async () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'worker-test' }));
    writeFile(tmpDir, 'src/index.ts', "import { foo } from './foo';\nconsole.log(foo);");
    writeFile(tmpDir, 'src/foo.ts', "export const foo = 'hello';");

    const initial = await client.runAnalyze(tmpDir);

    // Edit foo.ts
    writeFile(tmpDir, 'src/foo.ts', "export const foo = 'world';");

    const incremental = await client.runAnalyzeIncremental(tmpDir, initial, ['src/foo.ts']);
    expect(incremental.files.length).toBe(2);
    const fooNode = incremental.files.find((f) => f.path === 'src/foo.ts');
    expect(fooNode?.hash).not.toBe(initial.files.find((f) => f.path === 'src/foo.ts')?.hash);
  });

  it('supports cancellation and terminates worker safely', async () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'worker-test' }));
    writeFile(tmpDir, 'src/index.ts', "export const x = 1;");

    let cancelCallback: (() => void) | undefined;
    const mockToken = {
      isCancellationRequested: false,
      onCancellationRequested: (cb: () => void) => {
        cancelCallback = cb;
        return { dispose: () => {} };
      },
    } as unknown as vscode.CancellationToken;

    const promise = client.runAnalyze(tmpDir, {
      cancellationToken: mockToken,
    });

    // Trigger cancellation immediately
    cancelCallback?.();

    await expect(promise).rejects.toThrow();

    // Verify next run still works (fresh worker is created)
    const nextResult = await client.runAnalyze(tmpDir);
    expect(nextResult.files.length).toBe(1);
  });
});
