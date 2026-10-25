import { describe, it, expect } from 'vitest';
import { foldDirectories, type AnalysisResult, type FoldedGraph } from '@depgraph/core';
import { ElkLayoutEngine, calculateNodeSize, PANEL_HEADER_HEIGHT, PANEL_ROW_HEIGHT, PANEL_PADDING } from '../src/elk-layout';
import { deriveGraphEdges, deriveFileFanMetrics } from '../src/edges';
import { computeActiveElements } from '../src/selection';
import {
  computeFitZoom,
  computeRefitZoom,
  computeRefitViewport,
  getNodesBounds,
} from '../src/viewport';
import bigRepoJson from '../../../fixtures/big-repo.json';

const FIXTURE: AnalysisResult = {
  schemaVersion: 1,
  root: '/workspace',
  framework: 'none',
  files: [
    { id: 'f01', path: 'src/a.ts', folder: 'src', category: 'service', lines: 10, hash: 'h1', fanIn: 2, fanOut: 1, reachedByFramework: false },
    { id: 'f02', path: 'src/b.ts', folder: 'src', category: 'service', lines: 20, hash: 'h2', fanIn: 1, fanOut: 2, reachedByFramework: false },
    { id: 'f03', path: 'src/c.ts', folder: 'src', category: 'service', lines: 30, hash: 'h3', fanIn: 0, fanOut: 1, reachedByFramework: false },
    { id: 'f04', path: 'lib/d.ts', folder: 'lib', category: 'util', lines: 15, hash: 'h4', fanIn: 3, fanOut: 0, reachedByFramework: false },
    { id: 'f05', path: 'lib/e.ts', folder: 'lib', category: 'util', lines: 12, hash: 'h5', fanIn: 1, fanOut: 1, reachedByFramework: false },
    { id: 'f06', path: 'ui/f.ts', folder: 'ui', category: 'component', lines: 25, hash: 'h6', fanIn: 0, fanOut: 2, reachedByFramework: false },
    { id: 'f07', path: 'ui/g.ts', folder: 'ui', category: 'component', lines: 40, hash: 'h7', fanIn: 0, fanOut: 1, reachedByFramework: false },
  ],
  edges: [
    { from: 'f01', to: 'f04', kind: 'import', typeOnly: false },
    { from: 'f02', to: 'f04', kind: 'import', typeOnly: false },
    { from: 'f02', to: 'f05', kind: 'import', typeOnly: false },
    { from: 'f03', to: 'f05', kind: 'import', typeOnly: false },
    { from: 'f05', to: 'f04', kind: 'import', typeOnly: false }, // internal to lib, skipped
    { from: 'f06', to: 'f01', kind: 'import', typeOnly: false },
    { from: 'f06', to: 'f04', kind: 'import', typeOnly: false },
    { from: 'f07', to: 'f02', kind: 'import', typeOnly: false },
  ],
  coverage: {
    resolvedInternal: 8,
    external: 0,
    excluded: 0,
    unresolved: 0,
    reexports: { found: 0, resolved: 0 },
    failures: [],
  },
  stats: { found: 7, parsed: 7, skipped: 0 },
  skipped: [],
};

describe('Phase 4B – Expandable Folder Panels', () => {
  describe('Panel sizing & Layout determinism with open panels', () => {
    it('computes node height dependent on row count when expanded', () => {
      const foldedSize = calculateNodeSize('test', 2, 5, false);
      const expandedSize = calculateNodeSize('test', 2, 5, true);

      // Expanded height must be larger than folded and depend on row count
      expect(expandedSize.height).toBeGreaterThan(foldedSize.height);
      const expectedHeight = PANEL_HEADER_HEIGHT + 5 * PANEL_ROW_HEIGHT + PANEL_PADDING;
      expect(expandedSize.height).toBe(expectedHeight);

      // Max rows capped at 14 rows
      const overflowSize = calculateNodeSize('test', 2, 30, true);
      const maxExpectedHeight = PANEL_HEADER_HEIGHT + 14 * PANEL_ROW_HEIGHT + PANEL_PADDING;
      expect(overflowSize.height).toBe(maxExpectedHeight);
    });

    it('layout remains deterministic when panels are open', async () => {
      const engine = new ElkLayoutEngine();
      const graph = foldDirectories(FIXTURE);
      const expanded = new Set(['src', 'lib']);

      const res1 = await engine.layout(graph, expanded);
      const res2 = await engine.layout(graph, expanded);

      expect(res1.nodes.length).toBe(res2.nodes.length);
      for (let i = 0; i < res1.nodes.length; i++) {
        const n1 = res1.nodes[i]!;
        const n2 = res2.nodes[i]!;
        expect(n1.id).toBe(n2.id);
        expect(n1.x).toBe(n2.x);
        expect(n1.y).toBe(n2.y);
        expect(n1.width).toBe(n2.width);
        expect(n1.height).toBe(n2.height);
      }
    });

    it('layout on big-repo fixture with open panels is deterministic', async () => {
      const engine = new ElkLayoutEngine();
      const graph = foldDirectories(bigRepoJson as AnalysisResult);
      const expanded = new Set([graph.nodes[0]!.id, graph.nodes[1]!.id]);

      const res1 = await engine.layout(graph, expanded);
      const res2 = await engine.layout(graph, expanded);

      expect(res1.nodes.length).toBe(res2.nodes.length);
      for (let i = 0; i < res1.nodes.length; i++) {
        expect(res1.nodes[i]!.x).toBe(res2.nodes[i]!.x);
        expect(res1.nodes[i]!.y).toBe(res2.nodes[i]!.y);
      }
    });
  });

  describe('Edge derivation and handles across folded/open panels', () => {
    it('aggregates duplicates between nodes when both are folded', () => {
      const graph = foldDirectories(FIXTURE);
      const edges = deriveGraphEdges(FIXTURE.files, FIXTURE.edges, graph, new Set());

      // Between src and lib, there are f01->f04, f02->f04, f02->f05, f03->f05 (4 raw edges)
      const srcToLib = edges.find((e) => e.source === 'src' && e.target === 'lib');
      expect(srcToLib).toBeDefined();
      expect(srcToLib!.sourceHandle).toBe('folded-source');
      expect(srcToLib!.targetHandle).toBe('folded-target');
      expect(srcToLib!.weight).toBe(4);
    });

    it('connects row to folded node when one side is open and aggregates duplicates for folded side', () => {
      const graph = foldDirectories(FIXTURE);
      // 'src' is open, 'lib' is folded
      const edges = deriveGraphEdges(FIXTURE.files, FIXTURE.edges, graph, new Set(['src']));

      // In src:
      // f01 imports f04 (in lib) -> edge from row f01 to folded lib
      // f02 imports f04 and f05 (both in lib) -> duplicate targets in folded lib aggregated to weight 2
      // f03 imports f05 (in lib) -> edge from row f03 to folded lib
      const f01Edge = edges.find((e) => e.source === 'src' && e.sourceHandle === 'source-f01' && e.target === 'lib');
      expect(f01Edge).toBeDefined();
      expect(f01Edge!.targetHandle).toBe('folded-target');
      expect(f01Edge!.weight).toBe(1);

      const f02Edge = edges.find((e) => e.source === 'src' && e.sourceHandle === 'source-f02' && e.target === 'lib');
      expect(f02Edge).toBeDefined();
      expect(f02Edge!.targetHandle).toBe('folded-target');
      expect(f02Edge!.weight).toBe(2); // f04 + f05 aggregated for folded target lib!

      const f03Edge = edges.find((e) => e.source === 'src' && e.sourceHandle === 'source-f03' && e.target === 'lib');
      expect(f03Edge).toBeDefined();
      expect(f03Edge!.weight).toBe(1);
    });

    it('connects between rows when both panels are open', () => {
      const graph = foldDirectories(FIXTURE);
      // both 'src' and 'lib' are open
      const edges = deriveGraphEdges(FIXTURE.files, FIXTURE.edges, graph, new Set(['src', 'lib']));

      const f01ToF04 = edges.find(
        (e) => e.source === 'src' && e.sourceHandle === 'source-f01' && e.target === 'lib' && e.targetHandle === 'target-f04',
      );
      expect(f01ToF04).toBeDefined();
      expect(f01ToF04!.weight).toBe(1);

      const f02ToF05 = edges.find(
        (e) => e.source === 'src' && e.sourceHandle === 'source-f02' && e.target === 'lib' && e.targetHandle === 'target-f05',
      );
      expect(f02ToF05).toBeDefined();
      expect(f02ToF05!.weight).toBe(1);
    });

    it('attaches edges to the "+N more" row for files hidden under overflow', () => {
      // Create a node with 20 files
      const files: AnalysisResult['files'] = [];
      for (let i = 1; i <= 20; i++) {
        const id = `file_${String(i).padStart(3, '0')}`;
        files.push({
          id,
          path: `bigfolder/f${i}.ts`,
          folder: 'bigfolder',
          category: 'component',
          lines: 10,
          hash: `h${i}`,
          fanIn: 0,
          fanOut: 1,
          reachedByFramework: false,
        });
      }
      files.push({
        id: 'target_file',
        path: 'other/other.ts',
        folder: 'other',
        category: 'util',
        lines: 10,
        hash: 'ho',
        fanIn: 1,
        fanOut: 0,
        reachedByFramework: false,
      });
      files.push({
        id: 'other_file_2',
        path: 'other/other2.ts',
        folder: 'other',
        category: 'util',
        lines: 10,
        hash: 'ho2',
        fanIn: 0,
        fanOut: 0,
        reachedByFramework: false,
      });

      // Edges from file 18 and file 19 (which are > 13 and therefore in the overflow "+N more" row)
      const rawEdges: AnalysisResult['edges'] = [
        { from: 'file_018', to: 'target_file', kind: 'import', typeOnly: false },
        { from: 'file_019', to: 'target_file', kind: 'import', typeOnly: false },
      ];

      const bigResult: AnalysisResult = {
        schemaVersion: 1,
        root: '/test',
        framework: 'none',
        files,
        edges: rawEdges,
        coverage: { resolvedInternal: 2, external: 0, excluded: 0, unresolved: 0, reexports: { found: 0, resolved: 0 }, failures: [] },
        stats: { found: 21, parsed: 21, skipped: 0 },
        skipped: [],
      };

      const graph = foldDirectories(bigResult);
      const edges = deriveGraphEdges(files, rawEdges, graph, new Set(['bigfolder', 'other']));

      // Both file_18 and file_19 are in overflow, so their edges must attach to source-more and aggregate
      const moreEdge = edges.find((e) => e.source === 'bigfolder' && e.sourceHandle === 'source-more');
      expect(moreEdge).toBeDefined();
      expect(moreEdge!.weight).toBe(2);
      expect(moreEdge!.targetHandle).toBe('target-target_file');
    });
  });

  describe('Refit viewport on open', () => {
    it('computes refit from the state AFTER the change', async () => {
      const engine = new ElkLayoutEngine();
      const graph = foldDirectories(bigRepoJson as AnalysisResult);
      const viewport = { width: 1000, height: 700 };

      // State before opening: all folded
      const layoutFolded = await engine.layout(graph, new Set());
      const boundsFolded = getNodesBounds(layoutFolded.nodes);
      const fitZoomFolded = computeFitZoom(viewport, boundsFolded, 0.15);

      // State after opening a large folder (first node)
      const openedId = graph.nodes[0]!.id;
      const layoutExpanded = await engine.layout(graph, new Set([openedId]));
      const boundsExpanded = getNodesBounds(layoutExpanded.nodes);
      const fitZoomExpanded = computeFitZoom(viewport, boundsExpanded, 0.15);

      // State AFTER change has larger bounding box, so fitZoom must be strictly computed from it
      expect(boundsExpanded.width * boundsExpanded.height).toBeGreaterThanOrEqual(
        boundsFolded.width * boundsFolded.height,
      );

      const refitState = computeRefitViewport(fitZoomFolded, viewport, layoutExpanded.nodes, 0.15);
      // The refit zoom must equal min(fitZoomFolded, fitZoomExpanded)
      expect(refitState.zoom).toBe(Math.min(fitZoomFolded, fitZoomExpanded));
    });

    it('opening a panel never increases zoom (zoom <= currentZoom)', async () => {
      const engine = new ElkLayoutEngine();
      const graph = foldDirectories(bigRepoJson as AnalysisResult);
      const viewport = { width: 1200, height: 800 };

      // Current zoom can be any value
      const testCurrentZooms = [0.2, 0.5, 0.8, 1.0, 1.5];

      for (const currentZoom of testCurrentZooms) {
        // Expand 3 folders
        const expanded = new Set([graph.nodes[0]!.id, graph.nodes[1]!.id, graph.nodes[2]!.id]);
        const layout = await engine.layout(graph, expanded);
        const bounds = getNodesBounds(layout.nodes);
        const fitZoom = computeFitZoom(viewport, bounds, 0.15);

        const newZoom = computeRefitZoom(currentZoom, fitZoom);

        // Crucial invariant: newZoom must NEVER exceed currentZoom!
        expect(newZoom).toBeLessThanOrEqual(currentZoom);
      }
    });
  });

  describe('1-Hop Neighbourhood selection and opacity', () => {
    it('sets full opacity for selected item, direct edges, and connected endpoints; others drop to 0.2', () => {
      const graph = foldDirectories(FIXTURE);
      const edges = deriveGraphEdges(FIXTURE.files, FIXTURE.edges, graph, new Set(['src', 'lib']));

      // Select row 'f01' (which imports f04 in lib)
      const active = computeActiveElements('f01', edges);
      expect(active).not.toBeNull();
      expect(active!.rowIds.has('f01')).toBe(true);
      expect(active!.rowIds.has('f04')).toBe(true); // connected row
      expect(active!.nodeIds.has('src')).toBe(true);
      expect(active!.nodeIds.has('lib')).toBe(true);

      // Unrelated row 'f07' and node 'ui' must NOT be active
      expect(active!.rowIds.has('f07')).toBe(false);

      // Edge from f01 to f04 is active
      const edgeF01 = edges.find((e) => e.sourceHandle === 'source-f01');
      expect(active!.edgeIds.has(edgeF01!.id)).toBe(true);

      // Edge from f07 to f02 is NOT active
      const edgeF07 = edges.find((e) => e.sourceHandle === 'source-f07');
      if (edgeF07) {
        expect(active!.edgeIds.has(edgeF07.id)).toBe(false);
      }
    });

    it('returns null when selection is null (all full opacity)', () => {
      const graph = foldDirectories(FIXTURE);
      const edges = deriveGraphEdges(FIXTURE.files, FIXTURE.edges, graph, new Set());
      const active = computeActiveElements(null, edges);
      expect(active).toBeNull();
    });
  });

  describe('Store expandNode and collapseNode actions', () => {
    it('expandNode adds node to expanded idempotently and collapseNode removes it', async () => {
      const { useGraphStore } = await import('../src/store');
      const store = useGraphStore.getState();

      store.setResult(FIXTURE);
      expect(useGraphStore.getState().expanded.has('src')).toBe(false);

      // Expand
      store.expandNode('src');
      expect(useGraphStore.getState().expanded.has('src')).toBe(true);

      // Calling expand again is idempotent
      store.expandNode('src');
      expect(useGraphStore.getState().expanded.has('src')).toBe(true);

      // Collapse
      store.collapseNode('src');
      expect(useGraphStore.getState().expanded.has('src')).toBe(false);
    });
  });

  describe('Graph-accurate per-file fan-in and fan-out metrics', () => {
    it('excludes intra-folder self-edges from file fan metrics', () => {
      const graph = foldDirectories(FIXTURE);
      const metrics = deriveFileFanMetrics(FIXTURE.edges, graph);

      // In FIXTURE:
      // f05 and f04 are both in folder 'lib'
      // Edge f05 -> f04 is internal to 'lib', so it should NOT be counted in f05.fanOut or f04.fanIn
      // External edges to f04: f01 (src), f02 (src), f06 (ui) => fanIn = 3, fanOut = 0
      expect(metrics.get('f04')).toEqual({ fanIn: 3, fanOut: 0 });

      // External edges to f05: f02 (src), f03 (src) => fanIn = 2, fanOut = 0 (intra edge ignored)
      expect(metrics.get('f05')).toEqual({ fanIn: 2, fanOut: 0 });
    });

    it('accurately matches node fan-in/fan-out on big-repo fixture (e.g. shared/src)', () => {
      const analysisResult = bigRepoJson as AnalysisResult;
      const graph = foldDirectories(analysisResult);
      const metrics = deriveFileFanMetrics(analysisResult.edges, graph);

      const sharedNode = graph.nodes.find((n) => n.label === 'shared/src');
      expect(sharedNode).toBeDefined();
      expect(sharedNode!.fanIn).toBe(4);
      expect(sharedNode!.fanOut).toBe(0);

      // Find files in shared/src
      const sharedFiles = analysisResult.files.filter((f) => f.folder === 'packages/shared/src');
      const loggerFile = sharedFiles.find((f) => f.path.endsWith('logger.ts'))!;
      const errorsFile = sharedFiles.find((f) => f.path.endsWith('errors.ts'))!;
      const otherFiles = sharedFiles.filter(
        (f) => !f.path.endsWith('logger.ts') && !f.path.endsWith('errors.ts'),
      );

      // logger.ts is imported by middleware/logging.ts and src/index.ts (2 incoming external edges)
      expect(metrics.get(loggerFile.id)).toEqual({ fanIn: 2, fanOut: 0 });

      // errors.ts is imported by middleware/error.ts and src/index.ts (2 incoming external edges)
      expect(metrics.get(errorsFile.id)).toEqual({ fanIn: 2, fanOut: 0 });

      // Remaining files have 0 external imports and 0 external exports in the graph
      for (const file of otherFiles) {
        expect(metrics.get(file.id)).toEqual({ fanIn: 0, fanOut: 0 });
      }

      // Total incoming matches the node's fanIn (4) and total outgoing matches node's fanOut (0)
      const totalFanIn = sharedFiles.reduce((acc, f) => acc + (metrics.get(f.id)?.fanIn ?? 0), 0);
      const totalFanOut = sharedFiles.reduce((acc, f) => acc + (metrics.get(f.id)?.fanOut ?? 0), 0);
      expect(totalFanIn).toBe(sharedNode!.fanIn);
      expect(totalFanOut).toBe(sharedNode!.fanOut);
    });

    it('every node fanIn and fanOut strictly equals the sum of its files fanIn and fanOut', () => {
      const analysisResult = bigRepoJson as AnalysisResult;
      const graph = foldDirectories(analysisResult);
      const metrics = deriveFileFanMetrics(analysisResult.edges, graph);

      for (const node of graph.nodes) {
        const sumFanIn = node.fileIds.reduce((sum, fid) => sum + (metrics.get(fid)?.fanIn ?? 0), 0);
        const sumFanOut = node.fileIds.reduce((sum, fid) => sum + (metrics.get(fid)?.fanOut ?? 0), 0);
        expect(node.fanIn, `Node "${node.label}" fanIn matches sum of file fanIns`).toBe(sumFanIn);
        expect(node.fanOut, `Node "${node.label}" fanOut matches sum of file fanOuts`).toBe(sumFanOut);
      }
    });
  });
});
