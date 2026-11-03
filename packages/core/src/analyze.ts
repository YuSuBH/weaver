/**
 * Phase 1C – Top-level analyze() function
 *
 * Runs: walkRepository → buildGraph → adapter classification → assemble
 * AnalysisResult → validate with parseAnalysisResult → return.
 *
 * No network, no vscode, no DOM.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { walkRepository } from './walker.js';
import { buildGraph } from './graph.js';
import {
  parseAnalysisResult,
  type AnalysisResult,
  type FileNode,
  type Edge,
  type SkippedFile,
} from './contract.js';
import { noneAdapter, detectAdapter, type Adapter, type FsView } from './adapter.js';
import { fileId } from './id.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface ProgressReport {
  phase: string;
  processed?: number;
  total?: number;
}

export interface AnalyzeOptions {
  /**
   * Adapter to use. Defaults to automatic detection.
   * Pass a custom adapter to override detection.
   */
  adapter?: Adapter;
  /**
   * Progress callback to stream phase name and files processed.
   */
  onProgress?: (progress: ProgressReport) => void;
}

// ---------------------------------------------------------------------------
// FsView implementation backed by node:fs
// ---------------------------------------------------------------------------

function makeFsView(rootDir: string): FsView {
  function toAbs(relPath: string): string {
    // Always treat relPath as posix; join handles OS separators.
    return path.join(rootDir, ...relPath.split('/'));
  }

  return {
    exists(relPath: string): boolean {
      try {
        fs.accessSync(toAbs(relPath));
        return true;
      } catch {
        return false;
      }
    },

    readText(relPath: string): string | undefined {
      try {
        return fs.readFileSync(toAbs(relPath), 'utf8');
      } catch {
        return undefined;
      }
    },

    list(relPath: string): string[] {
      try {
        return fs.readdirSync(toAbs(relPath));
      } catch {
        return [];
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Analyse the JavaScript/TypeScript project rooted at `rootDir`.
 *
 * Returns a fully-validated `AnalysisResult` that passes parseAnalysisResult.
 */
export function analyze(rootDir: string, options: AnalyzeOptions = {}): AnalysisResult {
  const fsView = makeFsView(rootDir);
  const adapter = options.adapter ?? detectAdapter(fsView);

  // ── 1. Walk ──────────────────────────────────────────────────────────────
  options.onProgress?.({ phase: 'Scanning workspace' });
  const walkResult = walkRepository(rootDir);
  const { included, skipped } = walkResult;

  // ── 2. Build graph (edges, metrics, coverage) ─────────────────────────────
  options.onProgress?.({ phase: 'Building dependency graph', processed: 0, total: included.length });
  const { edges: graphEdges, metrics, coverage } = buildGraph(
    rootDir,
    walkResult,
    (processed, total) => options.onProgress?.({ phase: 'Building dependency graph', processed, total }),
  );

  // ── 3. Adapter classification ─────────────────────────────────────────────
  options.onProgress?.({ phase: 'Classifying and validating' });
  //    Build a Set of entry-point paths returned by the adapter.
  const entryPaths = new Set(adapter.entryPoints(fsView));

  // ── 4. Assemble FileNode list ─────────────────────────────────────────────
  //    Sort by path (walker already returns sorted, but be explicit).
  const sortedIncluded = [...included].sort((a, b) => a.path.localeCompare(b.path));

  const files: FileNode[] = sortedIncluded.map((walkedFile) => {
    const m = metrics.get(walkedFile.path) ?? { fanIn: 0, fanOut: 0 };

    // Adapter classification (falls back to generic conventions if adapter has no opinion).
    const classification =
      adapter.classify(walkedFile.path) ?? noneAdapter.classify(walkedFile.path);
    const isEntryPoint = entryPaths.has(walkedFile.path);

    const category: string | null = classification?.category ?? null;
    // reachedByFramework is true if the adapter explicitly flags it OR if
    // the adapter listed this file as an entry point.
    const reachedByFramework =
      (classification?.reachedByFramework ?? false) || isEntryPoint;

    return {
      id: fileId(walkedFile.path),
      path: walkedFile.path,
      folder: walkedFile.folder,
      category,
      lines: walkedFile.lines,
      hash: walkedFile.hash,
      fanIn: m.fanIn,
      fanOut: m.fanOut,
      reachedByFramework,
    };
  });

  // ── 5. Assemble Edge list ─────────────────────────────────────────────────
  //    graphEdges are already sorted by (from, to, kind).
  //    Map posix-relative paths → node ids.
  const pathToId = new Map<string, string>(files.map((f) => [f.path, f.id]));

  const edges: Edge[] = graphEdges
    .map((ge) => {
      const fromId = pathToId.get(ge.from);
      const toId = pathToId.get(ge.to);
      if (!fromId || !toId) return null;
      return {
        from: fromId,
        to: toId,
        kind: ge.kind,
        typeOnly: ge.typeOnly,
      };
    })
    .filter((e): e is Edge => e !== null);

  // ── 6. Skipped list ───────────────────────────────────────────────────────
  const skippedList: SkippedFile[] = skipped
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((s) => ({ path: s.path, reason: s.reason }));

  // ── 7. Stats ──────────────────────────────────────────────────────────────
  const parsed = included.length;
  const skippedCount = skipped.length;
  const found = parsed + skippedCount;

  const stats = { found, parsed, skipped: skippedCount };

  // ── 8. Routes ─────────────────────────────────────────────────────────────
  const routes = adapter.routes?.(fsView) ?? [];

  // ── 9. Assemble and validate ──────────────────────────────────────────────
  const raw: AnalysisResult = {
    schemaVersion: 2,
    root: rootDir.replace(/\\/g, '/'),
    framework: adapter.id,
    files,
    edges,
    coverage,
    stats,
    skipped: skippedList,
    routes,
  };

  // parseAnalysisResult throws on schema violations, acting as a final guard.
  return parseAnalysisResult(raw);
}
