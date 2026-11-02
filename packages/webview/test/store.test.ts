import { describe, expect, it } from 'vitest';
import { useGraphStore } from '../src/state/store';
import type { AnalysisResult } from '@depgraph/core';

const result: AnalysisResult = {
  schemaVersion: 1,
  root: '/test',
  framework: 'none',
  files: [
    { id: 'file:src/a.ts', path: 'src/a.ts', folder: 'src', category: null, lines: 1, hash: 'a', fanIn: 0, fanOut: 0, reachedByFramework: false },
    { id: 'file:src/b.ts', path: 'src/b.ts', folder: 'src', category: null, lines: 1, hash: 'b', fanIn: 0, fanOut: 0, reachedByFramework: false },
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
    store.selectFile('file:src/a.ts');
    store.selectFile('file:src/b.ts');
    expect(useGraphStore.getState().activeTab).toBe('explanation');
  });

  it('classifies categories by file type', () => {
    const store = useGraphStore.getState();
    store.setResult({
      ...result,
      files: [
        { id: 'file:src/a.ts', path: 'src/a.ts', folder: 'src', category: null, lines: 1, hash: 'a', fanIn: 0, fanOut: 0, reachedByFramework: false },
        { id: 'file:src/b.ts', path: 'src/b.ts', folder: 'src', category: null, lines: 1, hash: 'b', fanIn: 0, fanOut: 0, reachedByFramework: false },
        { id: 'file:src/c.tsx', path: 'src/c.tsx', folder: 'src', category: null, lines: 1, hash: 'c', fanIn: 0, fanOut: 0, reachedByFramework: false },
        { id: 'file:src/d.js', path: 'src/d.js', folder: 'src', category: null, lines: 1, hash: 'd', fanIn: 0, fanOut: 0, reachedByFramework: false },
      ],
    });
    expect(useGraphStore.getState().categories).toEqual([
      { category: '.ts', count: 2 },
      { category: '.js', count: 1 },
      { category: '.tsx', count: 1 },
    ]);
  });

  it('preserves expanded, selection, hover, activeTab, activeCategory on updateResult', () => {
    const store = useGraphStore.getState();
    store.setResult(result);
    store.expandNode('src');
    store.setSelection('file:src/a.ts');
    store.setHover('file:src/b.ts');
    store.setActiveTab('explanation');
    store.setActiveCategory('.ts');

    // Update with file a still existing, file b removed, file c added
    const updated: AnalysisResult = {
      ...result,
      files: [
        { id: 'file:src/a.ts', path: 'src/a.ts', folder: 'src', category: null, lines: 1, hash: 'a', fanIn: 0, fanOut: 0, reachedByFramework: false },
        { id: 'file:src/c.ts', path: 'src/c.ts', folder: 'src', category: null, lines: 1, hash: 'c', fanIn: 0, fanOut: 0, reachedByFramework: false },
      ],
      stats: { found: 2, parsed: 2, skipped: 0 },
    };

    store.updateResult(updated);

    const state = useGraphStore.getState();
    expect(state.expanded.has('src')).toBe(true);
    expect(state.selection).toBe('file:src/a.ts');
    // hover was b.ts which vanished, so hover drops to null
    expect(state.hover).toBe(null);
    expect(state.activeTab).toBe('explanation');
    expect(state.activeCategory).toBe('.ts');
  });

  it('drops selection when selected file vanishes on update', () => {
    const store = useGraphStore.getState();
    store.setResult(result);
    store.setSelection('file:src/b.ts');

    const updated: AnalysisResult = {
      ...result,
      files: [
        { id: 'file:src/a.ts', path: 'src/a.ts', folder: 'src', category: null, lines: 1, hash: 'a', fanIn: 0, fanOut: 0, reachedByFramework: false },
      ],
      stats: { found: 1, parsed: 1, skipped: 0 },
    };

    store.updateResult(updated);
    expect(useGraphStore.getState().selection).toBe(null);
  });

  it('restores state from initFromPersistedState', () => {
    const store = useGraphStore.getState();
    store.initFromPersistedState({
      expanded: ['src/components', 'src/utils'],
      selection: 'file:src/index.ts',
      activeTab: 'explanation',
      activeCategory: '.tsx',
      foldTarget: 32,
    });

    const state = useGraphStore.getState();
    expect([...state.expanded].sort()).toEqual(['src/components', 'src/utils']);
    expect(state.selection).toBe('file:src/index.ts');
    expect(state.activeTab).toBe('explanation');
    expect(state.activeCategory).toBe('.tsx');
    expect(state.foldTarget).toBe(32);
  });

  it('re-folds when setFoldTarget is called', () => {
    const store = useGraphStore.getState();
    store.setResult(result);
    store.setFoldTarget(12);
    expect(useGraphStore.getState().foldTarget).toBe(12);
    expect(useGraphStore.getState().foldedGraph).not.toBeNull();
  });
});
