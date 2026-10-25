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
      schemaVersion: 1,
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
        {
          id: 'node-3',
          path: 'package.json',
          folder: '.',
          category: null,
          lines: 30,
          hash: 'hash-abc-3',
          fanIn: 0,
          fanOut: 0,
          reachedByFramework: false,
        },
      ],
      edges: [
        {
          from: 'node-1',
          to: 'node-2',
          kind: 'import',
          typeOnly: false,
        },
      ],
      coverage: {
        resolvedInternal: 1,
        external: 2,
        excluded: 0,
        unresolved: 1,
        reexports: {
          found: 0,
          resolved: 0,
        },
        failures: [
          {
            reason: 'alias-unmatched',
            count: 1,
            examples: [
              {
                from: 'src/index.ts',
                specifier: '@/components/Missing',
              },
            ],
          },
        ],
      },
      stats: {
        found: 4,
        parsed: 3,
        skipped: 1,
      },
      skipped: [
        {
          path: 'src/image.png',
          reason: 'unsupported file extension',
        },
      ],
    };

    const jsonString = JSON.stringify(validResult);
    const parsedFromObj = parseAnalysisResult(JSON.parse(jsonString));
    expect(parsedFromObj).toEqual(validResult);

    const parsedFromString = parseAnalysisResult(jsonString);
    expect(parsedFromString).toEqual(validResult);
  });

  it('rejects an object with a missing "folder" field', () => {
    const invalidData = {
      schemaVersion: 1,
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

  it('validates the fixtures/tiny.json fixture with 6 files', () => {
    // Look up fixtures/tiny.json from repository root
    const fixtureUrl = new URL('../../../fixtures/tiny.json', import.meta.url);
    const content = fs.readFileSync(fixtureUrl, 'utf8');
    const parsed = parseAnalysisResult(content);

    expect(parsed.schemaVersion).toBe(1);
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
      schemaVersion: 2,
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
      schemaVersion: 1,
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
