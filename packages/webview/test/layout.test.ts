import { describe, it, expect } from 'vitest';
import { foldDirectories } from '@depgraph/core';
import type { AnalysisResult, FoldedGraph } from '@depgraph/core';
import { ElkLayoutEngine } from '../src/layout/elk-layout';

// Minimal fixture for tests – small enough to reason about, large enough
// to produce edges.
const FIXTURE: AnalysisResult = {
  schemaVersion: 1,
  root: '/test',
  framework: 'none',
  files: [
    { id: 'f1', path: 'src/a.ts', folder: 'src', category: 'service', lines: 10, hash: 'h1', fanIn: 2, fanOut: 1, reachedByFramework: false },
    { id: 'f2', path: 'src/b.ts', folder: 'src', category: 'service', lines: 20, hash: 'h2', fanIn: 1, fanOut: 2, reachedByFramework: false },
    { id: 'f3', path: 'lib/c.ts', folder: 'lib', category: 'util', lines: 15, hash: 'h3', fanIn: 3, fanOut: 0, reachedByFramework: false },
    { id: 'f4', path: 'lib/d.ts', folder: 'lib', category: 'util', lines: 12, hash: 'h4', fanIn: 0, fanOut: 2, reachedByFramework: false },
    { id: 'f5', path: 'test/e.ts', folder: 'test', category: 'test', lines: 30, hash: 'h5', fanIn: 0, fanOut: 3, reachedByFramework: false },
    { id: 'f6', path: 'test/f.ts', folder: 'test', category: 'test', lines: 25, hash: 'h6', fanIn: 0, fanOut: 1, reachedByFramework: false },
  ],
  edges: [
    { from: 'f1', to: 'f3', kind: 'import', typeOnly: false },
    { from: 'f2', to: 'f3', kind: 'import', typeOnly: false },
    { from: 'f2', to: 'f4', kind: 'import', typeOnly: false },
    { from: 'f4', to: 'f3', kind: 'import', typeOnly: false },
    { from: 'f5', to: 'f1', kind: 'import', typeOnly: false },
    { from: 'f5', to: 'f2', kind: 'import', typeOnly: false },
    { from: 'f5', to: 'f3', kind: 'import', typeOnly: false },
    { from: 'f6', to: 'f1', kind: 'import', typeOnly: false },
  ],
  coverage: {
    resolvedInternal: 8,
    external: 0,
    excluded: 0,
    unresolved: 0,
    reexports: { found: 0, resolved: 0 },
    failures: [],
  },
  stats: { found: 6, parsed: 6, skipped: 0 },
  skipped: [],
};

function getFoldedGraph(): FoldedGraph {
  return foldDirectories(FIXTURE);
}

describe('ElkLayoutEngine', () => {
  describe('layout determinism', () => {
    it('produces identical coordinates for the same input across two runs', async () => {
      const engine = new ElkLayoutEngine();
      const graph = getFoldedGraph();
      const expanded = new Set<string>();

      const result1 = await engine.layout(graph, expanded);
      const result2 = await engine.layout(graph, expanded);

      // Same number of nodes.
      expect(result1.nodes.length).toBe(result2.nodes.length);
      expect(result1.nodes.length).toBeGreaterThan(0);

      // Identical coordinates for every node.
      for (let i = 0; i < result1.nodes.length; i++) {
        const n1 = result1.nodes[i]!;
        const n2 = result2.nodes[i]!;
        expect(n1.id).toBe(n2.id);
        expect(n1.x).toBe(n2.x);
        expect(n1.y).toBe(n2.y);
        expect(n1.width).toBe(n2.width);
        expect(n1.height).toBe(n2.height);
      }

      // Same number of edges.
      expect(result1.edges.length).toBe(result2.edges.length);

      for (let i = 0; i < result1.edges.length; i++) {
        const e1 = result1.edges[i]!;
        const e2 = result2.edges[i]!;
        expect(e1.id).toBe(e2.id);
        expect(e1.source).toBe(e2.source);
        expect(e1.target).toBe(e2.target);
      }
    });

    it('produces identical results with a fresh engine instance', async () => {
      const graph = getFoldedGraph();
      const expanded = new Set<string>();

      const engine1 = new ElkLayoutEngine();
      const result1 = await engine1.layout(graph, expanded);

      const engine2 = new ElkLayoutEngine();
      const result2 = await engine2.layout(graph, expanded);

      for (let i = 0; i < result1.nodes.length; i++) {
        const n1 = result1.nodes[i]!;
        const n2 = result2.nodes[i]!;
        expect(n1.id).toBe(n2.id);
        expect(n1.x).toBe(n2.x);
        expect(n1.y).toBe(n2.y);
      }
    });
  });

  describe('edge endpoint validity', () => {
    it('every edge source and target exist as a node', async () => {
      const engine = new ElkLayoutEngine();
      const graph = getFoldedGraph();
      const result = await engine.layout(graph, new Set<string>());

      const nodeIds = new Set(result.nodes.map((n) => n.id));

      for (const edge of result.edges) {
        expect(
          nodeIds.has(edge.source),
          `Edge ${edge.id} source "${edge.source}" not found in nodes`,
        ).toBe(true);
        expect(
          nodeIds.has(edge.target),
          `Edge ${edge.id} target "${edge.target}" not found in nodes`,
        ).toBe(true);
      }
    });

    it('edge endpoints exist using the big-repo fixture', async () => {
      // Import the big fixture to test with real data.
      const bigFixture = await import('../../../fixtures/big-repo.json');
      const graph = foldDirectories(bigFixture.default as AnalysisResult);
      const engine = new ElkLayoutEngine();
      const result = await engine.layout(graph, new Set<string>());

      const nodeIds = new Set(result.nodes.map((n) => n.id));

      expect(result.edges.length).toBeGreaterThan(0);
      for (const edge of result.edges) {
        expect(
          nodeIds.has(edge.source),
          `Edge ${edge.id} source "${edge.source}" not found in nodes`,
        ).toBe(true);
        expect(
          nodeIds.has(edge.target),
          `Edge ${edge.id} target "${edge.target}" not found in nodes`,
        ).toBe(true);
      }
    });
  });
});
