/**
 * Phase 8 – Incremental analysis
 *
 * analyzeIncremental(rootDir, previous, changedPaths, options?)
 * Re-reads only changed, added and deleted files (comparing content hash),
 * re-parses and re-resolves only those files, rebuilds edges, then
 * recomputes fanIn/fanOut and coverage for the whole result.
 *
 * Falls back to a full analyze when tsconfig*.json, package.json or .gitignore changed.
 *
 * No network, no vscode, no DOM.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type {
  AnalysisResult,
  FileNode,
  Edge,
  SkippedFile,
  EdgeKind,
  Coverage,
  CoverageFailure,
  FailureExample,
  UnresolvedReason,
} from './contract.js';
import { parseAnalysisResult } from './contract.js';
import { analyze, type AnalyzeOptions, type ProgressReport } from './analyze.js';
import { type WalkedFile, type SkippedEntry, type SkipReason } from './walker.js';
import { parseImports, type ParsedImport } from './extractor.js';
import {
  resolveImport,
  buildResolverContext,
  type ResolverContext,
  type ResolveOutcome,
} from './resolver.js';
import { noneAdapter, detectAdapter, type Adapter, type FsView } from './adapter.js';
import { fileId } from './id.js';

// ---------------------------------------------------------------------------
// In-memory cache for parsed files and their resolve outcomes
// ---------------------------------------------------------------------------

export interface CachedFileItem {
  path: string; // posix relative
  folder: string;
  lines: number;
  hash: string;
  imports: ParsedImport[];
  parseError: boolean;
  outcomes: Map<string, ResolveOutcome>; // key: specifier
}

/** Global cache of parsed files keyed by absolute path */
const parsedFileCache = new Map<string, CachedFileItem>();

/** Exported for testing or resetting cache */
export function clearFileCache(): void {
  parsedFileCache.clear();
}

/** Record a file in the cache (called during analyze or incremental) */
export function cacheFileParse(absPath: string, item: CachedFileItem): void {
  parsedFileCache.set(absPath, item);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts',
]);

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.turbo', '.cache',
]);

const CONFIG_PATTERNS = [
  /^tsconfig[^/]*\.json$/,
  /^package\.json$/,
  /^\.gitignore$/,
];

export function isConfigFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  const basename = normalized.split('/').pop() ?? normalized;
  return CONFIG_PATTERNS.some((re) => re.test(basename));
}

function toPosixRelative(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

function sha1(buf: Buffer): string {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

function countLines(buf: Buffer): number {
  let count = 1;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) count++;
  }
  return buf.length === 0 ? 0 : count;
}

function isDeclarationFile(name: string): boolean {
  return name.endsWith('.d.ts') || name.endsWith('.d.mts') || name.endsWith('.d.cts');
}

const MAX_FILE_BYTES = 1_048_576; // 1 MiB
const MAX_EXAMPLES = 5;

function edgeKey(from: string, to: string, kind: EdgeKind): string {
  return `${from}\0${to}\0${kind}`;
}

const REASON_ORDER: UnresolvedReason[] = [
  'file-not-found',
  'alias-unmatched',
  'unsupported-extension',
  'outside-root',
  'non-literal',
  'parse-error',
];

function makeFsView(rootDir: string): FsView {
  return {
    exists(relPath: string): boolean {
      try {
        fs.accessSync(path.join(rootDir, ...relPath.split('/')));
        return true;
      } catch {
        return false;
      }
    },
    readText(relPath: string): string | undefined {
      try {
        return fs.readFileSync(path.join(rootDir, ...relPath.split('/')), 'utf8');
      } catch {
        return undefined;
      }
    },
    list(relPath: string): string[] {
      try {
        return fs.readdirSync(path.join(rootDir, ...relPath.split('/')));
      } catch {
        return [];
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface IncrementalOptions extends AnalyzeOptions {
  maxFileBytes?: number;
}

/**
 * Incrementally update an AnalysisResult given changed paths.
 *
 * 1. Checks if any config files changed (tsconfig*.json, package.json, .gitignore).
 *    If so, runs a full analyze().
 * 2. Re-reads and checks content hash ONLY for changed/added/deleted files.
 * 3. Re-parses and re-resolves only files that actually changed.
 * 4. Rebuilds edges and recalculates metrics and coverage for the whole graph.
 * 5. Returns a deterministic AnalysisResult deep-equal to fresh analyze().
 */
export function analyzeIncremental(
  rootDir: string,
  previous: AnalysisResult,
  changedPaths: string[],
  options: IncrementalOptions = {},
): AnalysisResult {
  const normRootDir = rootDir.replace(/\\/g, '/');

  // Normalise changed paths to posix relative
  const normChanged = changedPaths.map((p) => {
    if (path.isAbsolute(p)) {
      return toPosixRelative(rootDir, p);
    }
    return p.replace(/\\/g, '/');
  });

  // If any config file changed, fallback to full analyze
  if (normChanged.some(isConfigFile)) {
    return analyze(rootDir, options);
  }

  const fsView = makeFsView(rootDir);
  const adapter = options.adapter ?? detectAdapter(fsView);
  const maxBytes = options.maxFileBytes ?? MAX_FILE_BYTES;

  // Build maps from previous result
  const prevFilesByPath = new Map<string, FileNode>(
    previous.files.map((f) => [f.path, f]),
  );
  const prevSkippedByPath = new Map<string, SkippedFile>(
    previous.skipped.map((s) => [s.path, s]),
  );

  const changedSet = new Set<string>(normChanged);
  const actuallyChanged = new Set<string>();
  const deletedFiles = new Set<string>();
  const addedFiles = new Set<string>();

  // Check which changed paths actually changed by checking existence and content hash
  for (const relPath of changedSet) {
    // Ignore paths in ignored directories
    const parts = relPath.split('/');
    if (parts.some((p) => IGNORED_DIRS.has(p))) {
      continue;
    }

    const absPath = path.join(rootDir, ...parts);
    let exists = false;
    let stat: fs.Stats | undefined;
    try {
      stat = fs.statSync(absPath);
      exists = stat.isFile();
    } catch {
      exists = false;
    }

    const wasKnown = prevFilesByPath.has(relPath) || prevSkippedByPath.has(relPath);

    if (!exists) {
      if (wasKnown) {
        deletedFiles.add(relPath);
        actuallyChanged.add(relPath);
        parsedFileCache.delete(absPath);
      }
      continue;
    }

    // Check size limit
    if (stat && stat.size > maxBytes) {
      // Skipped as too-large
      if (!prevSkippedByPath.has(relPath) || prevSkippedByPath.get(relPath)?.reason !== 'too-large') {
        actuallyChanged.add(relPath);
      }
      continue;
    }

    // Check extension
    const ext = path.extname(relPath).toLowerCase();
    const isDecl = isDeclarationFile(relPath);
    if (!SOURCE_EXTENSIONS.has(ext) && !isDecl) {
      // Not a source extension
      continue;
    }

    // Read buffer and compare hash
    let buf: Buffer;
    try {
      buf = fs.readFileSync(absPath);
    } catch {
      continue;
    }

    const currentHash = sha1(buf);
    const prevFile = prevFilesByPath.get(relPath);

    if (prevFile && prevFile.hash === currentHash) {
      // Content hash is identical – file did not actually change!
      continue;
    }

    // File content changed or newly added
    if (!wasKnown) {
      addedFiles.add(relPath);
    }
    actuallyChanged.add(relPath);

    // Re-read and re-parse this file
    const sourceText = buf.toString('utf8');
    const { imports, parseError } = parseImports(sourceText, absPath);
    const folder = path.posix.dirname(relPath);

    parsedFileCache.set(absPath, {
      path: relPath,
      folder: folder === '.' ? '.' : folder,
      lines: countLines(buf),
      hash: currentHash,
      imports,
      parseError,
      outcomes: new Map(), // will be re-resolved
    });
  }

  // If nothing actually changed on disk, return previous result as is
  if (actuallyChanged.size === 0) {
    return previous;
  }

  options.onProgress?.({ phase: 'Updating dependency graph', processed: 0, total: 1 });

  // Build the complete list of included WalkedFiles
  const currentIncluded: WalkedFile[] = [];
  const currentSkipped: SkippedEntry[] = [];

  // Carry over previous skipped files (excluding deleted/changed ones)
  for (const s of previous.skipped) {
    if (!deletedFiles.has(s.path) && !actuallyChanged.has(s.path)) {
      currentSkipped.push({ path: s.path, reason: s.reason as SkipReason });
    }
  }

  // Carry over previous files (excluding deleted/changed ones)
  for (const f of previous.files) {
    if (!deletedFiles.has(f.path) && !actuallyChanged.has(f.path)) {
      currentIncluded.push({
        path: f.path,
        folder: f.folder,
        lines: f.lines,
        hash: f.hash,
      });

      // Ensure cache has parsed imports for unchanged file
      const absPath = path.join(rootDir, ...f.path.split('/'));
      if (!parsedFileCache.has(absPath)) {
        try {
          const sourceText = fs.readFileSync(absPath, 'utf8');
          const { imports, parseError } = parseImports(sourceText, absPath);
          parsedFileCache.set(absPath, {
            path: f.path,
            folder: f.folder,
            lines: f.lines,
            hash: f.hash,
            imports,
            parseError,
            outcomes: new Map(),
          });
        } catch {
          // If unreadable, skip
        }
      }
    }
  }

  // Add the newly parsed/updated files
  for (const relPath of actuallyChanged) {
    if (deletedFiles.has(relPath)) continue;
    const absPath = path.join(rootDir, ...relPath.split('/'));
    const cached = parsedFileCache.get(absPath);
    if (cached) {
      currentIncluded.push({
        path: cached.path,
        folder: cached.folder,
        lines: cached.lines,
        hash: cached.hash,
      });
    }
  }

  // Sort included and skipped deterministically
  currentIncluded.sort((a, b) => a.path.localeCompare(b.path));
  currentSkipped.sort((a, b) => a.path.localeCompare(b.path));

  // Build resolver context with current files
  const ctx: ResolverContext = buildResolverContext(rootDir, currentIncluded, currentSkipped);

  // Set of included relative paths
  const includedPaths = new Set<string>(currentIncluded.map((f) => f.path));

  // Re-resolve imports:
  // - For actually changed files: resolve all imports freshly
  // - For unchanged files: reuse cached outcomes, EXCEPT if an outcome resolved to a deleted file
  //   or was unresolved and a new file was added
  const edgeMap = new Map<string, { from: string; to: string; kind: EdgeKind; typeOnly: boolean }>();

  let resolvedInternal = 0;
  let external = 0;
  let excluded = 0;
  let unresolved = 0;
  let reexportsFound = 0;
  let reexportsResolved = 0;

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

  for (let i = 0; i < currentIncluded.length; i++) {
    const file = currentIncluded[i];
    const absPath = path.join(rootDir, ...file.path.split('/'));
    const cached = parsedFileCache.get(absPath);
    if (!cached) continue;

    if (cached.parseError) {
      recordFailure('parse-error', file.path, '<parse-error>');
    }

    const isChanged = actuallyChanged.has(file.path);

    for (const imp of cached.imports) {
      if (imp.kind === 'non-literal') {
        unresolved++;
        recordFailure('non-literal', file.path, '<non-literal>');
        continue;
      }

      const { specifier, kind, typeOnly } = imp;
      if (kind === 'reexport') reexportsFound++;

      let outcome: ResolveOutcome | undefined = isChanged ? undefined : cached.outcomes.get(specifier);

      // If cached outcome pointed to a deleted file, it must be re-resolved
      if (outcome && outcome.kind === 'resolved-internal' && !includedPaths.has(outcome.resolvedPath)) {
        outcome = undefined;
      }

      // If cached outcome was unresolved and new files were added, re-resolve
      if (outcome && outcome.kind === 'unresolved' && addedFiles.size > 0) {
        outcome = undefined;
      }

      // Re-resolve if needed
      if (!outcome) {
        outcome = resolveImport(specifier, absPath, ctx);
        cached.outcomes.set(specifier, outcome);
      }

      switch (outcome.kind) {
        case 'resolved-internal': {
          resolvedInternal++;
          if (kind === 'reexport') reexportsResolved++;

          const key = edgeKey(file.path, outcome.resolvedPath, kind);
          const existing = edgeMap.get(key);
          if (existing) {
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

  // Build sorted graph edges
  const graphEdges = [...edgeMap.values()].sort((a, b) => {
    const af = a.from.localeCompare(b.from);
    if (af !== 0) return af;
    const at = a.to.localeCompare(b.to);
    if (at !== 0) return at;
    return a.kind.localeCompare(b.kind);
  });

  // Compute metrics
  const metrics = new Map<string, { fanIn: number; fanOut: number }>();
  for (const f of currentIncluded) {
    metrics.set(f.path, { fanIn: 0, fanOut: 0 });
  }
  for (const edge of graphEdges) {
    const fromM = metrics.get(edge.from);
    if (fromM) fromM.fanOut++;
    const toM = metrics.get(edge.to);
    if (toM) toM.fanIn++;
  }

  // Build coverage failures
  const failures: CoverageFailure[] = [];
  for (const reason of REASON_ORDER) {
    const rec = failureMap.get(reason);
    if (!rec) continue;
    const examples: FailureExample[] = rec.examples
      .sort((a, b) => a.from.localeCompare(b.from) || a.specifier.localeCompare(b.specifier))
      .slice(0, MAX_EXAMPLES);
    failures.push({ reason, count: rec.count, examples });
  }

  const coverage: Coverage = {
    resolvedInternal,
    external,
    excluded,
    unresolved,
    reexports: { found: reexportsFound, resolved: reexportsResolved },
    failures,
  };

  // Adapter classification
  const entryPaths = new Set(adapter.entryPoints(fsView));

  const files: FileNode[] = currentIncluded.map((walkedFile) => {
    const m = metrics.get(walkedFile.path) ?? { fanIn: 0, fanOut: 0 };
    const classification =
      adapter.classify(walkedFile.path) ?? noneAdapter.classify(walkedFile.path);
    const isEntryPoint = entryPaths.has(walkedFile.path);
    const category: string | null = classification?.category ?? null;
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

  const skippedList: SkippedFile[] = currentSkipped
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((s) => ({ path: s.path, reason: s.reason }));

  const parsed = currentIncluded.length;
  const skippedCount = currentSkipped.length;
  const found = parsed + skippedCount;
  const stats = { found, parsed, skipped: skippedCount };

  const routes = adapter.routes?.(fsView) ?? [];

  const raw: AnalysisResult = {
    schemaVersion: 2,
    root: normRootDir,
    framework: adapter.id,
    files,
    edges,
    coverage,
    stats,
    skipped: skippedList,
    routes,
  };

  return parseAnalysisResult(raw);
}
