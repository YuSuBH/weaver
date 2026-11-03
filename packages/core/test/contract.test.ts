import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import {
  parseAnalysisResult,
  AnalysisResult,
  FileNode,
  Edge,
  Coverage,
  AnalysisStats,
  SkippedFile,
} from '../src/contract.js';

describe('AnalysisResult data contract', () => {
  it('serialises a hand-written AnalysisResult to JSON, parses it back, and asserts deep equality', () => {
    const validResult: AnalysisResult = {
      schemaVersion: 2,
      root: '/project/sample',
      framework: 'nextjs',
      files: [
        {
          id: 'node-1',
          path: 'src/index.ts',
          folder: 'src',
          category: 'entry',
          lines: 20,
          hash: 'hash-abc-1',
          fanIn: 0,
          fanOut: 1,
          reachedByFramework: true,
        },
        {
          id: 'node-2',
          path: 'src/components/Header.tsx',
          folder: 'src/components',
          category: 'ui',
          lines: 45,
          hash: 'hash-abc-2',
          fanIn: 1,
          fanOut: 0,
          reachedByFramework: true,
        },
      ],
      edges: [
        {
          from: 'node-1',
          to: 'node-2',
          kind: 'import',
          typeOnly: false,
        },
        {
          from: 'node-1',
          to: 'node-2',
          kind: 'require',
          typeOnly: false,
        },
      ],
      coverage: {
        resolvedInternal: 2,
        external: 0,
        excluded: 0,
        unresolved: 0,
        reexports: {
          found: 0,
          resolved: 0,
        },
        failures: [],
      },
      stats: {
        found: 2,
        parsed: 2,
        skipped: 1,
      },
      skipped: [
        {
          path: 'src/image.png',
          reason: 'unsupported file extension',
        },
      ],
      routes: [
        {
          path: '/',
          file: 'src/index.ts',
        },
      ],
    };

    const jsonString = JSON.stringify(validResult);
    const parsedFromObj = parseAnalysisResult(JSON.parse(jsonString));
    expect(parsedFromObj).toEqual(validResult);

    const parsedFromString = parseAnalysisResult(jsonString);
    expect(parsedFromString).toEqual(validResult);
  });

  it('migrates a schemaVersion 1 object to schemaVersion 2', () => {
    const v1Data = {
      schemaVersion: 1,
      root: '/project/sample',
      framework: 'nextjs',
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
    const parsed = parseAnalysisResult(v1Data);
    expect(parsed.schemaVersion).toBe(2);
  });

  it('rejects an object with a missing "folder" field', () => {
    const invalidData = {
      schemaVersion: 2,
      root: '/project/sample',
      framework: 'vanilla',
      files: [
        {
          id: 'node-1',
          path: 'src/index.ts',
          // folder is intentionally omitted
          category: 'entry',
          lines: 20,
          hash: 'hash-1',
          fanIn: 0,
          fanOut: 0,
          reachedByFramework: true,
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

    expect(() => parseAnalysisResult(invalidData)).toThrowError(/files\.0\.folder/);
  });

  it('validates the fixtures/tiny.json fixture with 6 files (migrated to schemaVersion 2)', () => {
    // Look up fixtures/tiny.json from repository root
    const fixtureUrl = new URL('../../../fixtures/tiny.json', import.meta.url);
    const content = fs.readFileSync(fixtureUrl, 'utf8');
    const parsed = parseAnalysisResult(content);

    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.files.length).toBe(6);
    expect(parsed.files.map((f) => f.folder)).toEqual([
      'src',
      'src',
      'src/components',
      'src/components',
      'src/utils',
      '.',
    ]);
    expect(parsed.stats.parsed).toBe(6);
    expect(parsed.edges.length).toBe(5);
  });

  it('rejects an object with an invalid schemaVersion', () => {
    const invalidVersion = {
      schemaVersion: 999,
      root: '/project',
      framework: 'react',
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

    expect(() => parseAnalysisResult(invalidVersion)).toThrowError(/schemaVersion/);
  });

  it('rejects an invalid UnresolvedReason', () => {
    const invalidReason = {
      schemaVersion: 2,
      root: '/project',
      framework: 'react',
      files: [],
      edges: [],
      coverage: {
        resolvedInternal: 0,
        external: 0,
        excluded: 0,
        unresolved: 1,
        reexports: { found: 0, resolved: 0 },
        failures: [
          {
            reason: 'unknown-reason',
            count: 1,
            examples: [],
          },
        ],
      },
      stats: { found: 0, parsed: 0, skipped: 0 },
      skipped: [],
    };

    expect(() => parseAnalysisResult(invalidReason)).toThrowError(/coverage\.failures\.0\.reason/);
  });
});
