import { describe, expect, it } from 'vitest';
import { fileDetail, folderDetail, repoSummary } from '../src/selectors.js';
import { foldDirectories } from '../src/fold.js';
import type { AnalysisResult } from '../src/contract.js';

const result: AnalysisResult = {
  schemaVersion: 1,
  root: '/workspace/demo',
  framework: 'none',
  files: [
    { id: 'a', path: 'src/index.ts', folder: 'src', category: 'entry', lines: 4, hash: 'a', fanIn: 0, fanOut: 2, reachedByFramework: false },
    { id: 'b', path: 'src/lib.ts', folder: 'src', category: null, lines: 8, hash: 'b', fanIn: 1, fanOut: 1, reachedByFramework: false },
    { id: 'c', path: 'src/main.ts', folder: 'src', category: 'entry', lines: 3, hash: 'c', fanIn: 0, fanOut: 1, reachedByFramework: false },
    { id: 'd', path: 'src/unused.ts', folder: 'src', category: null, lines: 2, hash: 'd', fanIn: 0, fanOut: 0, reachedByFramework: false },
    { id: 'e', path: 'test/fixture.ts', folder: 'test', category: 'test', lines: 2, hash: 'e', fanIn: 0, fanOut: 0, reachedByFramework: false },
  ],
  edges: [
    { from: 'a', to: 'b', kind: 'import', typeOnly: false },
    { from: 'a', to: 'c', kind: 'reexport', typeOnly: false },
    { from: 'c', to: 'b', kind: 'dynamic', typeOnly: false },
  ],
  coverage: { resolvedInternal: 3, external: 0, excluded: 0, unresolved: 0, reexports: { found: 1, resolved: 1 }, failures: [] },
  stats: { found: 5, parsed: 5, skipped: 0 },
  skipped: [],
};

describe('detail selectors', () => {
  it('builds a deterministic repository summary and excludes non-actionable roots', () => {
    const summary = repoSummary(result);
    expect(summary).toMatchObject({
      name: 'demo',
      framework: 'none',
      fileCount: 5,
      importCount: 3,
      routeCount: 0,
      unidentifiedCount: 2,
    });
    expect(summary.mostDependedOn.map((file) => file.path)).toEqual([
      'src/lib.ts', 'src/index.ts', 'src/main.ts', 'src/unused.ts', 'test/fixture.ts',
    ]);
    expect(summary.unimported.map((file) => file.path)).toEqual(['src/unused.ts']);
    expect(summary.skippedCount).toBe(0);
    expect(summary.unresolvedCount).toBe(0);
    expect(summary.totalDependedOnCount).toBe(1);
    expect(summary.dependedOn.map((file) => file.path)).toEqual(['src/lib.ts']);
    expect(summary.dependedOn[0].fanIn).toBe(1);
    expect(summary.totalImportedByNothingCount).toBe(4);
    expect(summary.importedByNothing.map((file) => file.path)).toEqual([
      'src/index.ts', 'src/main.ts', 'src/unused.ts', 'test/fixture.ts',
    ]);
    expect(summary.importedByNothing[0].fanOut).toBe(2);
  });

  it('returns complete file relations with headings matching list lengths', () => {
    const detail = fileDetail(result, 'b');
    expect(detail?.dependencies).toHaveLength(0);
    expect(detail?.dependents).toHaveLength(2);
    expect(detail?.dependents.map((item) => item.kind)).toEqual(['import', 'dynamic']);
    expect(detail?.dependents.length).toBe(2);
  });

  it('derives folder category counts and graph metrics', () => {
    const node = foldDirectories(result).nodes.find((candidate) => candidate.folder === 'src');
    expect(node).toBeDefined();
    expect(folderDetail(node!)).toMatchObject({
      fileCount: 4,
      fanIn: 0,
      fanOut: 0,
      categories: [
        { category: 'entry', count: 2 },
        { category: 'Unclassified', count: 2 },
      ],
    });
    expect(folderDetail(node!, result)).toMatchObject({
      fileCount: 4,
      fanIn: 0,
      fanOut: 0,
      fileTypes: [{ category: '.ts', count: 4 }],
    });
  });
});
