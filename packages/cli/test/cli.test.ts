import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  stableStringify,
  formatHumanReport,
  analyzeCommand,
  verifyCommand,
  runCli,
} from '../src/index.js';
import type { AnalysisResult } from '@depgraph/core';

describe('CLI & Acceptance Suite', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-cli-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
    vi.restoreAllMocks();
  });

  describe('stableStringify', () => {
    it('produces 2-space indented JSON with sorted keys recursively', () => {
      const obj1 = { z: 1, a: 2, m: { y: 10, b: 20 } };
      const obj2 = { a: 2, m: { b: 20, y: 10 }, z: 1 };

      const json1 = stableStringify(obj1, 2);
      const json2 = stableStringify(obj2, 2);

      expect(json1).toBe(json2);
      expect(json1).toBe(
        '{\n  "a": 2,\n  "m": {\n    "b": 20,\n    "y": 10\n  },\n  "z": 1\n}',
      );
    });

    it('handles arrays, primitives and null correctly', () => {
      const data = {
        list: [{ b: 1, a: 2 }],
        nil: null,
        str: 'hello',
        num: 42,
        flag: true,
      };

      const json = stableStringify(data);
      expect(JSON.parse(json)).toEqual(data);
      // Keys in root should be sorted
      expect(Object.keys(JSON.parse(json))).toEqual(['flag', 'list', 'nil', 'num', 'str']);
    });
  });

  describe('formatHumanReport', () => {
    const mockResult: AnalysisResult = {
      schemaVersion: 2,
      root: 'my-project',
      framework: 'react',
      stats: {
        found: 10,
        parsed: 8,
        skipped: 2,
      },
      files: [
        {
          id: 'file:src/index.ts',
          path: 'src/index.ts',
          folder: 'src',
          category: 'entry',
          lines: 20,
          hash: 'abc',
          fanIn: 0,
          fanOut: 1,
          reachedByFramework: true,
        },
        {
          id: 'file:src/components/Button.tsx',
          path: 'src/components/Button.tsx',
          folder: 'src/components',
          category: null,
          lines: 30,
          hash: 'def',
          fanIn: 1,
          fanOut: 0,
          reachedByFramework: false,
        },
      ],
      edges: [
        {
          from: 'file:src/index.ts',
          to: 'file:src/components/Button.tsx',
          kind: 'import',
          typeOnly: false,
        },
      ],
      skipped: [
        { path: 'logo.png', reason: 'not-source-extension' },
        { path: 'data.bin', reason: 'not-source-extension' },
      ],
      coverage: {
        resolvedInternal: 1,
        external: 2,
        excluded: 0,
        unresolved: 1,
        reexports: {
          found: 2,
          resolved: 1,
        },
        failures: [
          {
            reason: 'file-not-found',
            count: 1,
            examples: [{ from: 'src/index.ts', specifier: './missing' }],
          },
        ],
      },
    };

    it('formats all required sections and tables', () => {
      const report = formatHumanReport(mockResult);

      expect(report).toContain('Root:        my-project');
      expect(report).toContain('Framework:   react');
      expect(report).toContain('Files:');
      expect(report).toContain('Found:     10');
      expect(report).toContain('Parsed:    8');
      expect(report).toContain('Skipped:   2');
      expect(report).toContain('Skip Reasons:');
      expect(report).toContain('not-source-extension');
      expect(report).toContain('Total Skipped');
      expect(report).toContain('Distinct Folders: 2');
      expect(report).toContain('Edges by Kind:');
      expect(report).toContain('import:    1');
      expect(report).toContain('Total:     1');
      expect(report).toContain('Coverage:');
      expect(report).toContain('Resolved internal:  1');
      expect(report).toContain('External:           2');
      expect(report).toContain('Excluded:           0');
      expect(report).toContain('Unresolved:         1');
      expect(report).toContain('Re-exports:');
      expect(report).toContain('Found:     2');
      expect(report).toContain('Resolved:  1');
      expect(report).toContain('Failures:');
      expect(report).toContain('file-not-found (count: 1):');
      expect(report).toContain('- from "src/index.ts" -> "./missing"');
    });

    it('formats (none) when skipped and failures are empty', () => {
      const emptyResult: AnalysisResult = {
        ...mockResult,
        skipped: [],
        coverage: {
          ...mockResult.coverage,
          failures: [],
        },
      };

      const report = formatHumanReport(emptyResult);
      expect(report).toContain('Skip Reasons:\n  (none)');
      expect(report).toContain('Failures:\n  (none)');
    });
  });

  describe('analyze command', () => {
    it('returns 1 on non-existent directory', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = analyzeCommand(path.join(tempDir, 'does-not-exist'));
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Directory not found'),
      );
    });

    it('returns 1 on missing directory argument', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = analyzeCommand('');
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Missing required argument <dir>'),
      );
    });

    it('analyzes directory and prints human report by default', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = analyzeCommand('packages/core');
      expect(code).toBe(0);
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Root:        packages/core'),
      );
    });

    it('writes JSON to --out with stable key order and prints human report', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const outFile = path.join(tempDir, 'result.json');

      const code = analyzeCommand('packages/core', { out: outFile });
      expect(code).toBe(0);
      expect(fs.existsSync(outFile)).toBe(true);

      const fileContent = fs.readFileSync(outFile, 'utf8');
      const parsed = JSON.parse(fileContent);
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.stats.found).toBeGreaterThan(0);
      // Keys are ordered
      const keys = Object.keys(parsed);
      expect(keys).toEqual([...keys].sort());

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Root:        packages/core'),
      );
    });

    it('--json outputs JSON to stdout instead of report', () => {
      let stdoutData = '';
      const stdoutSpy = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: unknown) => {
          stdoutData += String(chunk);
          return true;
        });
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const code = analyzeCommand('packages/core', { json: true });
      expect(code).toBe(0);
      expect(consoleLogSpy).not.toHaveBeenCalled();

      const parsed = JSON.parse(stdoutData);
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.root).toBe('packages/core');
      stdoutSpy.mockRestore();
    });
  });

  describe('verify command', () => {
    it('validates a valid AnalysisResult file (tiny.json) and prints OK + counts', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = verifyCommand('fixtures/tiny.json');
      expect(code).toBe(0);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('OK: fixtures/tiny.json is valid AnalysisResult'),
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Files:'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Distinct folders:'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Edges:'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Coverage:'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Re-exports:'));
    });

    it('returns 1 for missing file argument', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = verifyCommand('');
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Missing required argument <result.json>'),
      );
    });

    it('returns 1 for non-existent file', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = verifyCommand(path.join(tempDir, 'missing.json'));
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Cannot read file'),
      );
    });

    it('returns 1 for invalid schema content', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const invalidPath = path.join(tempDir, 'invalid.json');
      fs.writeFileSync(invalidPath, JSON.stringify({ schemaVersion: 999, foo: 'bar' }), 'utf8');

      const code = verifyCommand(invalidPath);
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('AnalysisResult validation failed'),
      );
    });
  });

  describe('runCli argument dispatcher', () => {
    it('shows help with --help and returns 0', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = runCli(['--help']);
      expect(code).toBe(0);
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Usage:'));
    });

    it('shows help with -h and returns 0', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = runCli(['-h']);
      expect(code).toBe(0);
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Usage:'));
    });

    it('returns 1 when no arguments provided', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = runCli([]);
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('No command specified'),
      );
    });

    it('returns 1 on unknown command', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = runCli(['invalid-cmd']);
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Unknown command "invalid-cmd"'),
      );
    });

    it('dispatches analyze with --out and --json', () => {
      let stdoutData = '';
      const stdoutSpy = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: unknown) => {
          stdoutData += String(chunk);
          return true;
        });
      const outFile = path.join(tempDir, 'cli_out.json');

      const code = runCli(['analyze', 'packages/core', `--out=${outFile}`, '--json']);
      expect(code).toBe(0);
      expect(fs.existsSync(outFile)).toBe(true);

      const parsed = JSON.parse(stdoutData);
      expect(parsed.schemaVersion).toBe(2);
      stdoutSpy.mockRestore();
    });

    it('dispatches verify command', () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = runCli(['verify', 'fixtures/tiny.json']);
      expect(code).toBe(0);
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('fixtures/tiny.json is valid AnalysisResult'),
      );
    });
  });
});
