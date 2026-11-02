/**
 * Phase 1B – Graph Builder
 *
 * Wires together the walker (1A), extractor, and resolver to produce the
 * full set of edges, coverage stats, and annotated file nodes (fanIn /
 * fanOut).
 *
 * Public API: buildGraph(rootDir, walkResult)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WalkedFile, WalkResult } from './walker.js';
import { parseImports } from './extractor.js';
import {
  resolveImport,
  buildResolverContext,
  type ResolverContext,
  type UnresolvedReason,
} from './resolver.js';
import type { Edge, EdgeKind, Coverage, CoverageFailure, FailureExample } from './contract.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface GraphEdge {
  /** Posix-relative path of the importing file. */
  from: string;
  /** Posix-relative path of the imported file. */
  to: string;
  kind: EdgeKind;
  typeOnly: boolean;
}

export interface FileMetrics {
  path: string;
  fanIn: number;
  fanOut: number;
}

export interface GraphResult {
  /** Deduplicated edges (resolved-internal only). */
  edges: GraphEdge[];
  /** Per-file fan metrics. */
  metrics: Map<string, FileMetrics>;
  coverage: Coverage;
}

// ---------------------------------------------------------------------------
// Max failure examples kept per reason
// ---------------------------------------------------------------------------
const MAX_EXAMPLES = 5;

// ---------------------------------------------------------------------------
// Edge deduplication key
// ---------------------------------------------------------------------------
function edgeKey(from: string, to: string, kind: EdgeKind): string {
  return `${from}\0${to}\0${kind}`;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Build the dependency graph from a completed walk.
 *
 * For each included file, reads its source, extracts imports, resolves them,
 * and classifies the edge.  Returns deduplicated edges and coverage.
 */
export function buildGraph(
  rootDir: string,
  walkResult: WalkResult,
  onProgress?: (processed: number, total: number) => void,
): GraphResult {
  const { included, skipped } = walkResult;

  const ctx = buildResolverContext(rootDir, included, skipped);

  // Maps from edge key to (typeOnly: all duplicates were type-only).
  const edgeMap = new Map<string, { from: string; to: string; kind: EdgeKind; typeOnly: boolean }>();

  // Coverage accumulators
  let resolvedInternal = 0;
  let external = 0;
  let excluded = 0;
  let unresolved = 0;
  let reexportsFound = 0;
  let reexportsResolved = 0;

  // Failure tracking: reason → { count, examples }
  const failureMap = new Map<
    UnresolvedReason,
    { count: number; examples: Array<{ from: string; specifier: string }> }
  >();

  function recordFailure(reason: UnresolvedReason, fromFile: string, specifier: string): void {
    let rec = failureMap.get(reason);
    if (!rec) {
      rec = { count: 0, examples: [] };
      failureMap.set(reason, rec);
    }
    rec.count++;
    if (rec.examples.length < MAX_EXAMPLES) {
      rec.examples.push({ from: fromFile, specifier });
    }
  }

  // Process files in sorted order for deterministic example selection.
  const sortedFiles = [...included].sort((a, b) => a.path.localeCompare(b.path));

  for (let i = 0; i < sortedFiles.length; i++) {
    const file = sortedFiles[i];
    if (onProgress && (i % 25 === 0 || i === sortedFiles.length - 1)) {
      onProgress(i + 1, sortedFiles.length);
    }
    const absPath = path.join(rootDir, ...file.path.split('/'));

    let sourceText: string;
    try {
      sourceText = fs.readFileSync(absPath, 'utf8');
    } catch {
      // Unreadable at graph-build time — skip.
      continue;
    }

    const { imports, parseError } = parseImports(sourceText, absPath);

    if (parseError) {
      // Record a parse-error entry for this file itself (no specifier).
      recordFailure('parse-error', file.path, '<parse-error>');
    }

    for (const imp of imports) {
      // Non-literal dynamic import — unresolved by definition.
      if (imp.kind === 'non-literal') {
        unresolved++;
        recordFailure('non-literal', file.path, '<non-literal>');
        continue;
      }

      const { specifier, kind, typeOnly } = imp;

      // Track reexport stats.
      if (kind === 'reexport') reexportsFound++;

      const outcome = resolveImport(specifier, absPath, ctx);

      switch (outcome.kind) {
        case 'resolved-internal': {
          resolvedInternal++;
          if (kind === 'reexport') reexportsResolved++;

          const key = edgeKey(file.path, outcome.resolvedPath, kind);
          const existing = edgeMap.get(key);
          if (existing) {
            // Keep typeOnly=true only if ALL occurrences were type-only.
            existing.typeOnly = existing.typeOnly && typeOnly;
          } else {
            edgeMap.set(key, {
              from: file.path,
              to: outcome.resolvedPath,
              kind,
              typeOnly,
            });
          }
          break;
        }

        case 'external':
          external++;
          break;

        case 'excluded':
          excluded++;
          break;

        case 'unresolved':
          unresolved++;
          recordFailure(outcome.reason, file.path, specifier);
          break;
      }
    }
  }

  // Build sorted edge list.
  const edges: GraphEdge[] = [...edgeMap.values()].sort((a, b) => {
    const af = a.from.localeCompare(b.from);
    if (af !== 0) return af;
    const at = a.to.localeCompare(b.to);
    if (at !== 0) return at;
    return a.kind.localeCompare(b.kind);
  });

  // Compute fanIn / fanOut.
  const metrics = new Map<string, FileMetrics>();
  for (const f of included) {
    metrics.set(f.path, { path: f.path, fanIn: 0, fanOut: 0 });
  }
  for (const edge of edges) {
    const fromMetrics = metrics.get(edge.from);
    if (fromMetrics) fromMetrics.fanOut++;
    const toMetrics = metrics.get(edge.to);
    if (toMetrics) toMetrics.fanIn++;
  }

  // Build coverage failures list in deterministic order (by reason enum order).
  const REASON_ORDER: UnresolvedReason[] = [
    'file-not-found',
    'alias-unmatched',
    'unsupported-extension',
    'outside-root',
    'non-literal',
    'parse-error',
  ];

  const failures: CoverageFailure[] = [];
  for (const reason of REASON_ORDER) {
    const rec = failureMap.get(reason);
    if (!rec) continue;

    // Sort examples by from-file for determinism.
    const examples: FailureExample[] = rec.examples
      .sort((a, b) => a.from.localeCompare(b.from) || a.specifier.localeCompare(b.specifier))
      .slice(0, MAX_EXAMPLES);

    failures.push({ reason: reason as import('./contract.js').UnresolvedReason, count: rec.count, examples });
  }

  const coverage: Coverage = {
    resolvedInternal,
    external,
    excluded,
    unresolved,
    reexports: { found: reexportsFound, resolved: reexportsResolved },
    failures,
  };

  return { edges, metrics, coverage };
}

/**
 * Convert GraphEdge[] to the contract Edge[] shape (from/to are file paths,
 * not node IDs — the caller should remap if needed).
 */
export function toContractEdges(edges: GraphEdge[]): Edge[] {
  return edges.map((e) => ({
    from: e.from,
    to: e.to,
    kind: e.kind,
    typeOnly: e.typeOnly,
  }));
}
