import { describe, expect, it } from 'vitest';
import { useGraphStore } from '../src/store';
import type { AnalysisResult } from '@depgraph/core';

const result: AnalysisResult = {
  schemaVersion: 1,
  root: '/test',
  framework: 'none',
  files: [
    { id: 'a', path: 'src/a.ts', folder: 'src', category: null, lines: 1, hash: 'a', fanIn: 0, fanOut: 0, reachedByFramework: false },
    { id: 'b', path: 'src/b.ts', folder: 'src', category: null, lines: 1, hash: 'b', fanIn: 0, fanOut: 0, reachedByFramework: false },
  ],
  edges: [],
  coverage: { resolvedInternal: 0, external: 0, excluded: 0, unresolved: 0, reexports: { found: 0, resolved: 0 }, failures: [] },
  stats: { found: 2, parsed: 2, skipped: 0 },
  skipped: [],
};

describe('detail pane store state', () => {
  it('keeps the active tab when selection changes', () => {
    const store = useGraphStore.getState();
    store.setResult(result);
    store.setActiveTab('explanation');
    store.selectFile('a');
    store.selectFile('b');
    expect(useGraphStore.getState().activeTab).toBe('explanation');
  });
});
