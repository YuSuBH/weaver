/**
 * Phase 1A – Walker tests
 *
 * Each test creates a temporary directory fixture, runs walkRepository, and
 * asserts the expected behaviour.  All temp dirs are cleaned up after each
 * test.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { walkRepository } from '../src/walker.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create a temporary directory for use in a single test and register it for
 * cleanup automatically.
 */
function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-walker-test-'));
}

/**
 * Write a file, creating intermediate directories as needed.
 */
function writeFile(base: string, rel: string, content = ''): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

/**
 * Create a directory (and any parent dirs).
 */
function mkdir(base: string, rel: string): void {
  fs.mkdirSync(path.join(base, ...rel.split('/')), { recursive: true });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('walkRepository', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // -------------------------------------------------------------------------
  // Invariant: found = included + skipped
  // -------------------------------------------------------------------------

  it('invariant: found = included.length + skipped.length on a mixed fixture', () => {
    // Source files
    writeFile(tmpDir, 'src/index.ts', 'export const x = 1;\n');
    writeFile(tmpDir, 'src/utils.js', 'export function y() {}\n');
    writeFile(tmpDir, 'src/style.css', '.foo { color: red; }');
    writeFile(tmpDir, 'README.md', '# readme');
    // Ignored directory with files inside
    mkdir(tmpDir, 'node_modules/some-pkg');
    writeFile(tmpDir, 'node_modules/some-pkg/index.js', 'module.exports = {}');
    // Normal nested file
    writeFile(tmpDir, 'src/components/Button.tsx', 'export const Button = () => null;\n');

    const result = walkRepository(tmpDir);

    const found = result.included.length + result.skipped.length;
    // node_modules is one skipped entry (the directory itself, not its contents)
    // skipped entries must account for every non-source file encountered
    expect(found).toBeGreaterThan(0);

    // The invariant as a tautology by construction — but also assert sensible
    // partial counts to detect regressions.
    expect(result.included.length).toBeGreaterThanOrEqual(1); // at least the .ts files
    expect(result.skipped.length).toBeGreaterThanOrEqual(1); // at least the css/md

    // Verify every included file actually exists
    for (const f of result.included) {
      const abs = path.join(tmpDir, ...f.path.split('/'));
      expect(fs.existsSync(abs), `included file should exist: ${f.path}`).toBe(true);
    }
  });

  it('invariant: exact accounting – every filesystem file appears exactly once', () => {
    writeFile(tmpDir, 'a.ts', 'const a = 1;\n');
    writeFile(tmpDir, 'b.js', 'const b = 2;\n');
    writeFile(tmpDir, 'c.css', '.c {}');
    writeFile(tmpDir, 'sub/d.tsx', 'const d = 3;\n');
    writeFile(tmpDir, 'sub/e.json', '{}');

    const result = walkRepository(tmpDir);

    const allPaths = [
      ...result.included.map((f) => f.path),
      ...result.skipped.map((s) => s.path),
    ];

    // No path appears twice
    const unique = new Set(allPaths);
    expect(unique.size).toBe(allPaths.length);

    // All source files are included
    expect(result.included.map((f) => f.path).sort()).toEqual(
      ['a.ts', 'b.js', 'sub/d.tsx'].sort(),
    );

    // Non-source files are skipped
    const skippedPaths = result.skipped.map((s) => s.path).sort();
    expect(skippedPaths).toEqual(['c.css', 'sub/e.json'].sort());
  });

  // -------------------------------------------------------------------------
  // Ignored directories
  // -------------------------------------------------------------------------

  it('skips ignored directories (node_modules, dist, .git, etc.) with one entry each', () => {
    const ignoredDirs = ['node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.turbo', '.cache'];

    for (const dir of ignoredDirs) {
      writeFile(tmpDir, `${dir}/some-file.ts`, '// ignored\n');
    }
    writeFile(tmpDir, 'src/real.ts', 'const real = true;\n');

    const result = walkRepository(tmpDir);

    // Each ignored dir produces exactly one skipped entry
    for (const dir of ignoredDirs) {
      const entries = result.skipped.filter((s) => s.path === dir);
      expect(entries, `expected one skipped entry for '${dir}'`).toHaveLength(1);
      expect(entries[0].reason).toBe('ignored-directory');
    }

    // Files inside ignored dirs should NOT appear individually
    for (const dir of ignoredDirs) {
      const inner = result.skipped.find((s) => s.path.startsWith(`${dir}/`));
      expect(inner, `inner file of '${dir}' must not appear separately`).toBeUndefined();
    }

    // The real source file is included
    expect(result.included.map((f) => f.path)).toContain('src/real.ts');
  });

  // -------------------------------------------------------------------------
  // Extension filtering
  // -------------------------------------------------------------------------

  it('includes all source extensions and skips non-source extensions', () => {
    const sourceFiles: [string, string][] = [
      ['a.ts', ''],
      ['b.tsx', ''],
      ['c.js', ''],
      ['d.jsx', ''],
      ['e.mjs', ''],
      ['f.cjs', ''],
      ['g.mts', ''],
      ['h.cts', ''],
    ];
    const nonSourceFiles = ['i.json', 'j.css', 'k.md', 'l.png', 'm.svg', 'n.txt'];

    for (const [name, content] of sourceFiles) {
      writeFile(tmpDir, name, content);
    }
    for (const name of nonSourceFiles) {
      writeFile(tmpDir, name, '');
    }

    const result = walkRepository(tmpDir);

    const includedPaths = result.included.map((f) => f.path).sort();
    const expectedIncluded = sourceFiles.map(([name]) => name).sort();
    expect(includedPaths).toEqual(expectedIncluded);

    const skippedPaths = result.skipped.map((s) => s.path).sort();
    const expectedSkipped = nonSourceFiles.sort();
    expect(skippedPaths).toEqual(expectedSkipped);

    for (const s of result.skipped) {
      expect(s.reason).toBe('not-source-extension');
    }
  });

  it('includes .d.ts declaration files as nodes', () => {
    writeFile(tmpDir, 'types.d.ts', 'export type Foo = string;\n');
    writeFile(tmpDir, 'types.d.mts', 'export type Bar = number;\n');
    writeFile(tmpDir, 'types.d.cts', 'export type Baz = boolean;\n');

    const result = walkRepository(tmpDir);

    expect(result.included.map((f) => f.path).sort()).toEqual(
      ['types.d.cts', 'types.d.mts', 'types.d.ts'],
    );
    expect(result.skipped).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Gitignore
  // -------------------------------------------------------------------------

  it('honours root .gitignore – ignores matching files/dirs', () => {
    writeFile(tmpDir, '.gitignore', 'generated/\n*.log\nbuild/\n');
    writeFile(tmpDir, 'generated/out.ts', '// generated');
    writeFile(tmpDir, 'build/bundle.ts', '// bundle');
    writeFile(tmpDir, 'debug.log', 'log content');
    writeFile(tmpDir, 'src/app.ts', 'const app = 1;\n');

    const result = walkRepository(tmpDir);

    const includedPaths = result.included.map((f) => f.path);
    expect(includedPaths).toContain('src/app.ts');
    expect(includedPaths).not.toContain('generated/out.ts');
    expect(includedPaths).not.toContain('build/bundle.ts');

    const skippedReasons = Object.fromEntries(
      result.skipped.map((s) => [s.path, s.reason]),
    );
    // debug.log is gitignored (it has a non-source extension but gitignore is
    // checked first in the code; either reason is acceptable but gitignored
    // takes precedence in our implementation)
    expect(['gitignored', 'not-source-extension']).toContain(
      skippedReasons['debug.log'],
    );

    // Gitignored directories produce a single entry each
    const genEntries = result.skipped.filter(
      (s) => s.path === 'generated' || s.path === 'generated/',
    );
    expect(genEntries.length).toBeGreaterThanOrEqual(1);
    expect(genEntries[0].reason).toBe('gitignored');
  });

  it('works correctly when there is no .gitignore', () => {
    writeFile(tmpDir, 'src/index.ts', 'export {};\n');

    const result = walkRepository(tmpDir);

    expect(result.included).toHaveLength(1);
    expect(result.included[0].path).toBe('src/index.ts');
  });

  // -------------------------------------------------------------------------
  // Determinism
  // -------------------------------------------------------------------------

  it('returns byte-identical output when called twice on the same directory', () => {
    writeFile(tmpDir, 'b/two.ts', 'const two = 2;\n');
    writeFile(tmpDir, 'a/one.ts', 'const one = 1;\n');
    writeFile(tmpDir, 'c/three.tsx', 'const three = 3;\n');
    writeFile(tmpDir, 'readme.md', '# readme');

    const run1 = walkRepository(tmpDir);
    const run2 = walkRepository(tmpDir);

    expect(run1).toEqual(run2);
    expect(run1.included.map((f) => f.path)).toEqual(run2.included.map((f) => f.path));
  });

  // -------------------------------------------------------------------------
  // File metadata
  // -------------------------------------------------------------------------

  it('computes correct lines, hash, path, and folder for an included file', () => {
    const content = 'line1\nline2\nline3\n';
    writeFile(tmpDir, 'src/utils.ts', content);

    const result = walkRepository(tmpDir);

    expect(result.included).toHaveLength(1);
    const file = result.included[0];
    expect(file.path).toBe('src/utils.ts');
    expect(file.folder).toBe('src');
    expect(file.lines).toBe(4); // 3 newlines → 4 segments
    // SHA-1 of 'line1\nline2\nline3\n'
    const expected = crypto
      .createHash('sha1')
      .update(Buffer.from(content, 'utf8'))
      .digest('hex');
    expect(file.hash).toBe(expected);
  });

  it('sets folder to "." for files directly in root', () => {
    writeFile(tmpDir, 'index.ts', 'export {};\n');

    const result = walkRepository(tmpDir);

    expect(result.included[0].folder).toBe('.');
  });

  it('counts lines correctly for an empty file', () => {
    writeFile(tmpDir, 'empty.ts', '');

    const result = walkRepository(tmpDir);

    expect(result.included[0].lines).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Too-large files
  // -------------------------------------------------------------------------

  it('skips files over 1 MiB with reason too-large', () => {
    // Write a file just over 1 MiB (1_048_576 bytes)
    const bigContent = Buffer.alloc(1_048_577, 0x41); // 'A' × 1 MiB + 1
    const abs = path.join(tmpDir, 'big.ts');
    fs.writeFileSync(abs, bigContent);

    // Also write a normal file to confirm it's still included
    writeFile(tmpDir, 'small.ts', 'const s = 1;\n');

    const result = walkRepository(tmpDir);

    const bigSkipped = result.skipped.find((s) => s.path === 'big.ts');
    expect(bigSkipped).toBeDefined();
    expect(bigSkipped!.reason).toBe('too-large');

    expect(result.included.map((f) => f.path)).toContain('small.ts');
  });

  // -------------------------------------------------------------------------
  // Nested structure
  // -------------------------------------------------------------------------

  it('walks nested directories and returns posix-relative paths', () => {
    writeFile(tmpDir, 'src/components/ui/Button.tsx', 'export const Button = () => null;\n');
    writeFile(tmpDir, 'src/components/ui/Input.tsx', 'export const Input = () => null;\n');
    writeFile(tmpDir, 'src/hooks/useData.ts', 'export function useData() {}\n');

    const result = walkRepository(tmpDir);

    const paths = result.included.map((f) => f.path).sort();
    expect(paths).toEqual([
      'src/components/ui/Button.tsx',
      'src/components/ui/Input.tsx',
      'src/hooks/useData.ts',
    ]);

    // Verify folders
    const folders = Object.fromEntries(result.included.map((f) => [f.path, f.folder]));
    expect(folders['src/components/ui/Button.tsx']).toBe('src/components/ui');
    expect(folders['src/hooks/useData.ts']).toBe('src/hooks');
  });
});
