import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AnalysisResult, Edge, FileNode } from './contract.js';

export type WalkDirection = 'forward' | 'reverse';

export interface Insight {
  kind: 'unimported' | 'high-fan-in' | 'cycles' | 'oversized';
  sentence: string;
  count: number;
  fileIds: string[];
}

function adjacencyMaps(edges: Edge[]): {
  forward: Map<string, string[]>;
  reverse: Map<string, string[]>;
} {
  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const edge of edges) {
    let outgoing = forward.get(edge.from);
    if (!outgoing) {
      outgoing = new Set<string>();
      forward.set(edge.from, outgoing);
    }
    outgoing.add(edge.to);

    let incoming = reverse.get(edge.to);
    if (!incoming) {
      incoming = new Set<string>();
      reverse.set(edge.to, incoming);
    }
    incoming.add(edge.from);
  }
  return {
    forward: new Map([...forward].map(([id, neighbors]) => [id, [...neighbors].sort()])),
    reverse: new Map([...reverse].map(([id, neighbors]) => [id, [...neighbors].sort()])),
  };
}

export function walk(
  edges: Edge[],
  startId: string,
  direction: WalkDirection,
  maxDepth = 2,
): Map<string, number> {
  const adjacency = adjacencyMaps(edges)[direction];
  const distances = new Map<string, number>();
  if (maxDepth < 1) return distances;

  const queue: Array<{ id: string; distance: number }> = [{ id: startId, distance: 0 }];
  const visited = new Set<string>([startId]);
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    if (current.distance >= maxDepth) continue;
    for (const neighbor of adjacency.get(current.id) ?? []) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      const distance = current.distance + 1;
      distances.set(neighbor, distance);
      queue.push({ id: neighbor, distance });
    }
  }
  return distances;
}

export function blastRadius(edges: Edge[], startId: string, maxDepth = 2): Map<string, number> {
  return walk(edges, startId, 'reverse', maxDepth);
}

export function dependencyChain(edges: Edge[], startId: string, maxDepth = 2): Map<string, number> {
  return walk(edges, startId, 'forward', maxDepth);
}

interface TarjanFrame {
  id: string;
  nextNeighbor: number;
}

export function findCycles(files: FileNode[], edges: Edge[]): string[][] {
  const fileIds = [...files.map((file) => file.id)].sort();
  const knownIds = new Set(fileIds);
  const { forward: allForward } = adjacencyMaps(edges);
  const forward = new Map<string, string[]>();
  for (const id of fileIds) {
    forward.set(id, (allForward.get(id) ?? []).filter((neighbor) => knownIds.has(neighbor)));
  }
  const indices = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  let nextIndex = 0;

  for (const root of fileIds) {
    if (indices.has(root)) continue;
    indices.set(root, nextIndex);
    lowLinks.set(root, nextIndex);
    nextIndex++;
    stack.push(root);
    onStack.add(root);
    const frames: TarjanFrame[] = [{ id: root, nextNeighbor: 0 }];

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const neighbors = forward.get(frame.id) ?? [];
      if (frame.nextNeighbor < neighbors.length) {
        const neighbor = neighbors[frame.nextNeighbor++];
        const neighborIndex = indices.get(neighbor);
        if (neighborIndex === undefined) {
          indices.set(neighbor, nextIndex);
          lowLinks.set(neighbor, nextIndex);
          nextIndex++;
          stack.push(neighbor);
          onStack.add(neighbor);
          frames.push({ id: neighbor, nextNeighbor: 0 });
        } else if (onStack.has(neighbor)) {
          lowLinks.set(frame.id, Math.min(lowLinks.get(frame.id)!, neighborIndex));
        }
        continue;
      }

      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent) {
        lowLinks.set(parent.id, Math.min(lowLinks.get(parent.id)!, lowLinks.get(frame.id)!));
      }
      if (lowLinks.get(frame.id) === indices.get(frame.id)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.id);
        components.push(component.sort());
      }
    }
  }

  const cycles: string[][] = [];
  for (const component of components) {
    const members = new Set(component);
    const hasSelfImport = component.length === 1 && (forward.get(component[0]) ?? []).includes(component[0]);
    if (component.length < 2 && !hasSelfImport) continue;

    if (component.length === 1) {
      cycles.push([component[0], component[0]]);
      continue;
    }

    const start = component[0];
    let cycle: string[] | undefined;
    for (const firstStep of (forward.get(start) ?? []).filter((id) => members.has(id))) {
      const returnPath = bfsPath(firstStep, start, members, forward);
      if (returnPath) {
        cycle = [start, ...returnPath];
        break;
      }
    }
    if (cycle) cycles.push(cycle);
  }
  return cycles.sort((a, b) => a[0].localeCompare(b[0]));
}

function bfsPath(
  start: string,
  target: string,
  allowed: Set<string>,
  adjacency: Map<string, string[]>,
): string[] | undefined {
  const previous = new Map<string, string | undefined>([[start, undefined]]);
  const queue = [start];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    if (current === target) {
      const path: string[] = [];
      let item: string | undefined = current;
      while (item !== undefined) {
        path.push(item);
        item = previous.get(item);
      }
      return path.reverse();
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!allowed.has(neighbor) || previous.has(neighbor)) continue;
      previous.set(neighbor, current);
      queue.push(neighbor);
    }
  }
  return undefined;
}

function isEntryLike(file: FileNode): boolean {
  const parts = file.path.split('/');
  const basename = parts[parts.length - 1] ?? file.path;
  const name = basename.replace(/\.[^.]+$/, '').toLowerCase();
  return ['index', 'main', 'cli', 'bin'].includes(name);
}

function packageAndTsconfigTargets(result: AnalysisResult): Set<string> {
  const targets = new Set<string>();
  const addTarget = (value: unknown): void => {
    if (typeof value !== 'string') return;
    const normalized = value.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\?.*$/, '');
    targets.add(normalized);
    const withoutDist = normalized.replace(/^dist\//, '');
    if (withoutDist !== normalized) targets.add(withoutDist);
  };
  const readJson = (name: string): Record<string, unknown> | undefined => {
    try {
      if (typeof fs?.readFileSync !== 'function' || typeof path?.join !== 'function') return undefined;
      const value: unknown = JSON.parse(fs.readFileSync(path.join(result.root, name), 'utf8'));
      return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
    } catch {
      return undefined;
    }
  };

  const packageJson = readJson('package.json');
  if (packageJson) {
    for (const key of ['main', 'module', 'bin']) {
      const value = packageJson[key];
      if (typeof value === 'string') addTarget(value);
      else if (typeof value === 'object' && value !== null) {
        for (const target of Object.values(value)) addTarget(target);
      }
    }
    const exports = packageJson.exports;
    const collectExports = (value: unknown): void => {
      if (typeof value === 'string') addTarget(value);
      else if (typeof value === 'object' && value !== null) {
        for (const nested of Object.values(value)) collectExports(nested);
      }
    };
    collectExports(exports);
  }

  const tsconfig = readJson('tsconfig.json');
  if (tsconfig && Array.isArray(tsconfig.files)) {
    for (const target of tsconfig.files) addTarget(target);
  }
  return targets;
}

function matchesTarget(file: FileNode, targets: Set<string>): boolean {
  if (targets.has(file.path)) return true;
  const withoutExtension = file.path.replace(/\.[^.]+$/, '');
  if (targets.has(withoutExtension)) return true;
  for (const target of targets) {
    if (target.replace(/\.[^.]+$/, '') === withoutExtension) return true;
  }
  return false;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function computeInsights(result: AnalysisResult): Insight[] {
  const targets = packageAndTsconfigTargets(result);
  const actionableUnimported = result.files
    .filter((file) =>
      file.fanIn === 0 &&
      !file.reachedByFramework &&
      !isEntryLike(file) &&
      !matchesTarget(file, targets) &&
      file.category !== 'config' &&
      file.category !== 'test' &&
      file.category !== 'types',
    )
    .map((file) => file.id);

  const mean = result.files.reduce((sum, file) => sum + file.fanIn, 0) / (result.files.length || 1);
  const standardDeviation = Math.sqrt(
    result.files.reduce((sum, file) => sum + (file.fanIn - mean) ** 2, 0) / (result.files.length || 1),
  );
  const highFanIn = result.files
    .filter((file) => file.fanIn > Math.max(10, mean + 3 * standardDeviation))
    .map((file) => file.id)
    .sort();
  const cycles = findCycles(result.files, result.edges);
  const oversized = result.files
    .filter((file) => file.lines > Math.max(600, percentile(result.files.map((item) => item.lines), 0.95)))
    .map((file) => file.id)
    .sort();

  const insights: Insight[] = [];
  const add = (kind: Insight['kind'], count: number, fileIds: string[], sentence: string): void => {
    if (count > 0) insights.push({ kind, sentence: sentence.replace('N', String(count)), count, fileIds });
  };
  add('unimported', actionableUnimported.length, actionableUnimported, 'N files are not imported by any other file in the repository.');
  add('high-fan-in', highFanIn.length, highFanIn, 'N files are imported by an unusually large number of other files.');
  add('cycles', cycles.length, cycles.flat(), 'N groups of files import each other in a loop.');
  add('oversized', oversized.length, oversized, 'N files are very long.');
  return insights;
}
