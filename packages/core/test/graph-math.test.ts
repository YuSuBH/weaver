import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AnalysisResult, Edge, FileNode } from '../src/contract.js';
import { blastRadius, computeInsights, dependencyChain, findCycles, walk } from '../src/graph-math.js';

function edge(from: string, to: string): Edge {
  return { from, to, kind: 'import', typeOnly: false };
}

function file(id: string, overrides: Partial<FileNode> = {}): FileNode {
  return {
    id,
    path: `${id}.ts`,
    folder: '.',
    category: null,
    lines: 10,
    hash: id,
    fanIn: 0,
    fanOut: 0,
    reachedByFramework: false,
    ...overrides,
  };
}

describe('graph math', () => {
  it('walks forward and reverse with depth limits and cycles', () => {
    const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'a'), edge('c', 'd')];
    expect([...walk(edges, 'a', 'forward', 1)]).toEqual([['b', 1]]);
    expect([...walk(edges, 'a', 'forward', 2)]).toEqual([['b', 1], ['c', 2]]);
    expect([...walk(edges, 'a', 'forward', Infinity)]).toEqual([['b', 1], ['c', 2], ['d', 3]]);
    expect([...walk(edges, 'c', 'reverse', Infinity)]).toEqual([['b', 1], ['a', 2]]);
    expect(blastRadius(edges, 'c', Infinity)).toEqual(new Map([['b', 1], ['a', 2]]));
    expect(dependencyChain(edges, 'a', Infinity)).toEqual(new Map([['b', 1], ['c', 2], ['d', 3]]));
  });

  it('returns concrete closed cycle paths and handles a self-import', () => {
    const files = ['a', 'b', 'c', 'd'].map((id) => file(id));
    const cycles = findCycles(files, [edge('a', 'b'), edge('b', 'a'), edge('c', 'c'), edge('b', 'd')]);
    expect(cycles).toEqual([['a', 'b', 'a'], ['c', 'c']]);
  });

  it('finds a cycle in a 50,000-node graph without recursion', () => {
    const files = Array.from({ length: 50_000 }, (_, index) => file(`f${index}`));
    const edges = files.slice(0, -1).map((current, index) => edge(current.id, files[index + 1].id));
    edges.push(edge('f49999', 'f49998'));
    expect(findCycles(files, edges)).toEqual([['f49998', 'f49999', 'f49998']]);
  });
});

describe('computeInsights', () => {
  it('orders the fixed insights and excludes framework, entry, category, package, and tsconfig roots', () => {
    const files = [
      file('unused'),
      file('framework', { reachedByFramework: true }),
      file('entry', { path: 'src/index.ts', category: 'entry' }),
      file('config', { category: 'config' }),
      file('test', { category: 'test' }),
      file('types', { category: 'types' }),
      file('package-main', { path: 'src/cli.ts' }),
      file('central', { fanIn: 11 }),
      file('long', { lines: 700, fanIn: 1 }),
      file('cycle-a', { fanIn: 1 }),
      file('cycle-b', { fanIn: 1 }),
    ];
    const result: AnalysisResult = {
      schemaVersion: 1,
      root: 'C:/does-not-exist',
      framework: 'none',
      files,
      edges: [
        edge('cycle-a', 'cycle-b'),
        edge('cycle-b', 'cycle-a'),
        ...Array.from({ length: 11 }, (_, index) => edge(`importer-${index}`, 'central')),
      ],
      coverage: { resolvedInternal: 0, external: 0, excluded: 0, unresolved: 0, reexports: { found: 0, resolved: 0 }, failures: [] },
      stats: { found: files.length, parsed: files.length, skipped: 0 },
      skipped: [],
    };

    const insights = computeInsights(result);
    expect(insights.map((insight) => insight.kind)).toEqual(['unimported', 'high-fan-in', 'cycles', 'oversized']);
    expect(insights.map((insight) => insight.sentence)).toEqual([
      '1 files are not imported by any other file in the repository.',
      '1 files are imported by an unusually large number of other files.',
      '1 groups of files import each other in a loop.',
      '1 files are very long.',
    ]);
    expect(insights[0].fileIds).toEqual(['unused']);
    expect(insights[2].fileIds).toEqual(['cycle-a', 'cycle-b', 'cycle-a']);
  });

  it('excludes package.json targets and tsconfig files entries from unimported', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-insights-'));
    try {
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ main: './src/start.js' }), 'utf8');
      fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ files: ['./src/declared.ts'] }), 'utf8');
      const files = [
        file('start', { path: 'src/start.ts' }),
        file('declared', { path: 'src/declared.ts' }),
        file('orphan', { path: 'src/orphan.ts' }),
      ];
      const result: AnalysisResult = {
        schemaVersion: 1,
        root,
        framework: 'none',
        files,
        edges: [],
        coverage: { resolvedInternal: 0, external: 0, excluded: 0, unresolved: 0, reexports: { found: 0, resolved: 0 }, failures: [] },
        stats: { found: 3, parsed: 3, skipped: 0 },
        skipped: [],
      };
      expect(computeInsights(result)[0].fileIds).toEqual(['orphan']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
