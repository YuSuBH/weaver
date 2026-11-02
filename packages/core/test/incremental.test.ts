import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { analyze } from '../src/analyze.js';
import { analyzeIncremental, clearFileCache } from '../src/incremental.js';

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-inc-'));
}

function writeFile(base: string, rel: string, content: string): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function removeFile(base: string, rel: string): void {
  const abs = path.join(base, ...rel.split('/'));
  if (fs.existsSync(abs)) {
    fs.unlinkSync(abs);
  }
}

describe('analyzeIncremental', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
    clearFileCache();
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('produces deep-equal result after adding a file', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "import { helper } from './helper';\nconsole.log(helper);");
    writeFile(tmpDir, 'src/helper.ts', "export const helper = 'hi';");

    const initial = analyze(tmpDir);

    // Add a new file and import it
    writeFile(tmpDir, 'src/utils.ts', "export const util = 42;");
    writeFile(tmpDir, 'src/index.ts', "import { helper } from './helper';\nimport { util } from './utils';\nconsole.log(helper, util);");

    const incremental = analyzeIncremental(tmpDir, initial, ['src/utils.ts', 'src/index.ts']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('produces deep-equal result after deleting a file', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "import { a } from './a';\nimport { b } from './b';\nconsole.log(a, b);");
    writeFile(tmpDir, 'src/a.ts', "export const a = 1;");
    writeFile(tmpDir, 'src/b.ts', "export const b = 2;");

    const initial = analyze(tmpDir);

    // Delete b.ts and remove import from index.ts
    removeFile(tmpDir, 'src/b.ts');
    writeFile(tmpDir, 'src/index.ts', "import { a } from './a';\nconsole.log(a);");

    const incremental = analyzeIncremental(tmpDir, initial, ['src/b.ts', 'src/index.ts']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('produces deep-equal result after editing an import', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "import { x } from './foo';\nconsole.log(x);");
    writeFile(tmpDir, 'src/foo.ts', "export const x = 10;");
    writeFile(tmpDir, 'src/bar.ts', "export const x = 20;");

    const initial = analyze(tmpDir);

    // Edit index.ts to import from bar instead of foo
    writeFile(tmpDir, 'src/index.ts', "import { x } from './bar';\nconsole.log(x);");

    const incremental = analyzeIncremental(tmpDir, initial, ['src/index.ts']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('produces deep-equal result after renaming a file', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "import { service } from './old-service';\nconsole.log(service);");
    writeFile(tmpDir, 'src/old-service.ts', "export const service = 'active';");

    const initial = analyze(tmpDir);

    // Rename old-service.ts to new-service.ts without updating index.ts yet
    removeFile(tmpDir, 'src/old-service.ts');
    writeFile(tmpDir, 'src/new-service.ts', "export const service = 'active';");

    const incremental = analyzeIncremental(tmpDir, initial, ['src/old-service.ts', 'src/new-service.ts']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
    // index.ts should now have unresolved import
    expect(incremental.coverage.unresolved).toBe(1);
    expect(incremental.coverage.failures[0].reason).toBe('file-not-found');
  });

  it('falls back to full analyze when tsconfig.json changes', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'tsconfig.json', JSON.stringify({ compilerOptions: {} }));
    writeFile(tmpDir, 'src/index.ts', "export const ready = true;");

    const initial = analyze(tmpDir);

    // Modify tsconfig.json
    writeFile(tmpDir, 'tsconfig.json', JSON.stringify({ compilerOptions: { strict: true } }));

    const incremental = analyzeIncremental(tmpDir, initial, ['tsconfig.json']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('falls back to full analyze when package.json changes', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "export const ready = true;");

    const initial = analyze(tmpDir);

    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app-v2' }));

    const incremental = analyzeIncremental(tmpDir, initial, ['package.json']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('falls back to full analyze when .gitignore changes', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, '.gitignore', "dist\n");
    writeFile(tmpDir, 'src/index.ts', "export const ready = true;");

    const initial = analyze(tmpDir);

    writeFile(tmpDir, '.gitignore', "dist\ncoverage\n");

    const incremental = analyzeIncremental(tmpDir, initial, ['.gitignore']);
    const freshFull = analyze(tmpDir);

    expect(incremental).toEqual(freshFull);
  });

  it('returns previous result unchanged when content hash has not changed', () => {
    writeFile(tmpDir, 'package.json', JSON.stringify({ name: 'fixture-app' }));
    writeFile(tmpDir, 'src/index.ts', "export const same = true;");

    const initial = analyze(tmpDir);

    // "Touch" index.ts with the exact same content
    writeFile(tmpDir, 'src/index.ts', "export const same = true;");

    const incremental = analyzeIncremental(tmpDir, initial, ['src/index.ts']);

    // Should return the exact previous object reference
    expect(incremental).toBe(initial);
  });
});

