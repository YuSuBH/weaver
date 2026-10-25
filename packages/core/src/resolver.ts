/**
 * Phase 1B – Import Resolver
 *
 * Given a raw module specifier and the file it came from, classifies the
 * import into exactly one outcome:
 *
 *   resolved-internal  – resolves to a file inside root that is a walker node
 *   external           – bare package name or resolves inside node_modules
 *   excluded           – resolves to a file inside root that the walker skipped
 *   unresolved         – cannot be resolved; includes a reason enum
 *
 * Resolution uses ts.resolveModuleName with the nearest tsconfig.json so
 * paths aliases, baseUrl, .js→.ts, and index files all work.
 */

import ts from 'typescript';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WalkedFile, SkippedEntry, SkipReason } from './walker.js';
import type { UnresolvedReason } from './contract.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ResolveOutcome =
  | { kind: 'resolved-internal'; resolvedPath: string }
  | { kind: 'external' }
  | { kind: 'excluded'; reason: SkipReason }
  | { kind: 'unresolved'; reason: UnresolvedReason };

// UnresolvedReason is imported from contract.ts (canonical source);
// re-exported from there via index.ts.
export type { UnresolvedReason };

/**
 * The context passed to every resolveImport call.  Build it once per
 * analysis run with `buildResolverContext`.
 */
export interface ResolverContext {
  /** Absolute root directory of the project. */
  rootDir: string;
  /** All files the walker included, keyed by their posix-relative path. */
  includedByRelPath: Map<string, WalkedFile>;
  /** All files the walker skipped, keyed by their posix-relative path. */
  skippedByRelPath: Map<string, SkippedEntry>;
  /** Compiler options derived from the nearest tsconfig.json. */
  compilerOptions: ts.CompilerOptions;
  /**
   * Map from workspace package name → absolute folder.
   * Used to resolve bare package names that point at workspace packages.
   */
  workspacePackages: Map<string, string>;
}

// ---------------------------------------------------------------------------
// Extensions that are unsupported (non-source assets people commonly import)
// ---------------------------------------------------------------------------

const UNSUPPORTED_EXTENSIONS = new Set([
  '.vue',
  '.svelte',
  '.astro',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.mp4',
  '.webm',
  '.json',
  '.graphql',
  '.gql',
  '.yaml',
  '.yml',
  '.html',
  '.htm',
  '.toml',
  '.txt',
]);

// ---------------------------------------------------------------------------
// tsconfig loading
// ---------------------------------------------------------------------------

/** Walk up from `startDir` and return the first tsconfig.json found. */
function findTsconfig(startDir: string): string | undefined {
  let current = startDir;
  while (true) {
    const candidate = path.join(current, 'tsconfig.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/** Default compiler options used when no tsconfig is found. */
function defaultCompilerOptions(): ts.CompilerOptions {
  return {
    allowJs: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    resolveJsonModule: false,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    strict: false,
  };
}

/**
 * Load tsconfig.json and return parsed CompilerOptions.
 * Falls back to safe defaults on any error.
 */
export function loadCompilerOptions(projectDir: string): ts.CompilerOptions {
  const tsconfigPath = findTsconfig(projectDir);
  if (!tsconfigPath) return defaultCompilerOptions();

  try {
    const { config, error } = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (error) return defaultCompilerOptions();

    const { options, errors } = ts.parseJsonConfigFileContent(
      config,
      ts.sys,
      path.dirname(tsconfigPath),
    );
    if (errors.length > 0) return defaultCompilerOptions();

    // Always ensure allowJs so .js specifiers resolve to .ts files.
    options.allowJs = true;

    return options;
  } catch {
    return defaultCompilerOptions();
  }
}

// ---------------------------------------------------------------------------
// Workspace package discovery
// ---------------------------------------------------------------------------

interface PackageJson {
  name?: string;
  workspaces?: string[] | { packages?: string[] };
}

function readPackageJson(dir: string): PackageJson | undefined {
  try {
    const raw = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
    return JSON.parse(raw) as PackageJson;
  } catch {
    return undefined;
  }
}

function workspaceGlobRoots(pkg: PackageJson): string[] {
  if (!pkg.workspaces) return [];
  const patterns =
    Array.isArray(pkg.workspaces) ? pkg.workspaces : (pkg.workspaces.packages ?? []);

  // Strip trailing wildcards – we just need the directory prefix.
  return patterns.map((p) => p.replace(/\/\*$/, '').replace(/\*$/, ''));
}

/**
 * Discover all workspace packages under `rootDir` by reading the root
 * package.json `workspaces` field and scanning the listed directories.
 *
 * Returns a Map from package name → absolute directory.
 */
export function discoverWorkspacePackages(rootDir: string): Map<string, string> {
  const result = new Map<string, string>();
  const rootPkg = readPackageJson(rootDir);
  if (!rootPkg) return result;

  const roots = workspaceGlobRoots(rootPkg);

  for (const globRoot of roots) {
    const dir = path.join(rootDir, globRoot);
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      const pkgDir = path.join(dir, entry);
      const pkg = readPackageJson(pkgDir);
      if (pkg?.name) {
        result.set(pkg.name, pkgDir);
      }
    }
  }

  // Also register the root package itself.
  if (rootPkg.name) {
    result.set(rootPkg.name, rootDir);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Context builder
// ---------------------------------------------------------------------------

/**
 * Build a ResolverContext from walker results.
 * Call this once per analysis run; pass the result to all resolveImport calls.
 */
export function buildResolverContext(
  rootDir: string,
  included: WalkedFile[],
  skipped: SkippedEntry[],
): ResolverContext {
  const includedByRelPath = new Map<string, WalkedFile>(
    included.map((f) => [f.path, f]),
  );
  const skippedByRelPath = new Map<string, SkippedEntry>(
    skipped.map((s) => [s.path, s]),
  );

  const compilerOptions = loadCompilerOptions(rootDir);
  const workspacePackages = discoverWorkspacePackages(rootDir);

  return {
    rootDir,
    includedByRelPath,
    skippedByRelPath,
    compilerOptions,
    workspacePackages,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** True when a specifier looks like a relative path. */
function isRelative(specifier: string): boolean {
  return specifier.startsWith('./') || specifier.startsWith('../');
}

/** True when a resolved absolute path lives inside node_modules. */
function isInsideNodeModules(absPath: string): boolean {
  return absPath.includes(`${path.sep}node_modules${path.sep}`) ||
    absPath.includes('/node_modules/');
}

/**
 * Convert an absolute path to a posix-relative path from rootDir.
 * Returns undefined if the path does not start with rootDir.
 */
function toRelPosix(rootDir: string, absPath: string): string | undefined {
  const rel = path.relative(rootDir, absPath);
  if (rel.startsWith('..')) return undefined; // outside root
  return rel.replace(/\\/g, '/');
}

/**
 * Check if a specifier looks like an alias (starts with @, letters, or
 * digits but not a relative path and not node:) and has no tsconfig paths
 * entry that could match it.
 */
function isLikelyAlias(
  specifier: string,
  compilerOptions: ts.CompilerOptions,
): boolean {
  if (isRelative(specifier)) return false;
  if (specifier.startsWith('node:')) return false;

  // Bare package names (e.g. 'react', '@scope/pkg') are NOT aliases.
  // An alias would typically look like '@/components' or '~/utils'.
  const pathsKeys = Object.keys(compilerOptions.paths ?? {});
  if (pathsKeys.length === 0) return false;

  // Check if any paths key pattern could match.
  for (const key of pathsKeys) {
    // Exact match or wildcard match.
    if (key === specifier) return true;
    if (key.endsWith('/*')) {
      const prefix = key.slice(0, -2);
      if (specifier.startsWith(prefix + '/') || specifier === prefix) return true;
    }
    if (key.endsWith('*')) {
      const prefix = key.slice(0, -1);
      if (specifier.startsWith(prefix)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Resolve a single import specifier to one of the four outcome kinds.
 *
 * @param specifier  The raw string from the import statement.
 * @param fromFile   Absolute path of the file containing the import.
 * @param ctx        Resolver context built from walker results.
 */
export function resolveImport(
  specifier: string,
  fromFile: string,
  ctx: ResolverContext,
): ResolveOutcome {
  const { rootDir, includedByRelPath, skippedByRelPath, compilerOptions } = ctx;

  // ------------------------------------------------------------------
  // 1. Unsupported extension check (before any resolution attempt)
  // ------------------------------------------------------------------
  const specExt = path.extname(specifier).toLowerCase();
  if (specExt && UNSUPPORTED_EXTENSIONS.has(specExt)) {
    return { kind: 'unresolved', reason: 'unsupported-extension' };
  }

  // ------------------------------------------------------------------
  // 2. Bare specifiers that might be workspace packages
  // ------------------------------------------------------------------
  if (!isRelative(specifier) && !specifier.startsWith('node:')) {
    const workspaceDir = ctx.workspacePackages.get(specifier);
    if (workspaceDir) {
      // Treat as internal – resolve its main entry later.
      // For now, treat the package directory as an internal resolution root.
      const relDir = toRelPosix(rootDir, workspaceDir);
      if (relDir !== undefined) {
        // It's a workspace-internal package; we still need to resolve to an
        // actual file.  Fall through to ts.resolveModuleName which will find
        // the entry via package.json exports / main.
      }
    }
  }

  // ------------------------------------------------------------------
  // 3. Let TypeScript's resolver do the heavy lifting
  // ------------------------------------------------------------------
  let resolved: ts.ResolvedModuleWithFailedLookupLocations;
  try {
    resolved = ts.resolveModuleName(
      specifier,
      fromFile,
      compilerOptions,
      ts.sys,
    );
  } catch {
    return { kind: 'unresolved', reason: 'file-not-found' };
  }

  const rm = resolved.resolvedModule;

  // ------------------------------------------------------------------
  // 4. Resolution failed
  // ------------------------------------------------------------------
  if (!rm) {
    // Distinguish between alias-unmatched and file-not-found.
    if (isLikelyAlias(specifier, compilerOptions)) {
      return { kind: 'unresolved', reason: 'alias-unmatched' };
    }
    if (isRelative(specifier)) {
      return { kind: 'unresolved', reason: 'file-not-found' };
    }
    // Could be a bare package not installed or a non-configured alias.
    return { kind: 'unresolved', reason: 'file-not-found' };
  }

  const resolvedAbs = rm.resolvedFileName;

  // ------------------------------------------------------------------
  // 5. External (inside node_modules)
  // ------------------------------------------------------------------
  if (rm.isExternalLibraryImport || isInsideNodeModules(resolvedAbs)) {
    return { kind: 'external' };
  }

  // ------------------------------------------------------------------
  // 6. Check for unsupported extension on the resolved file
  // ------------------------------------------------------------------
  const resolvedExt = path.extname(resolvedAbs).toLowerCase();
  if (resolvedExt && UNSUPPORTED_EXTENSIONS.has(resolvedExt)) {
    return { kind: 'unresolved', reason: 'unsupported-extension' };
  }

  // ------------------------------------------------------------------
  // 7. Convert to posix-relative from rootDir
  // ------------------------------------------------------------------
  const relPath = toRelPosix(rootDir, resolvedAbs);

  if (relPath === undefined) {
    return { kind: 'unresolved', reason: 'outside-root' };
  }

  // ------------------------------------------------------------------
  // 8. Classify: included node, skipped, or outside root
  // ------------------------------------------------------------------
  if (includedByRelPath.has(relPath)) {
    return { kind: 'resolved-internal', resolvedPath: relPath };
  }

  const skippedEntry = skippedByRelPath.get(relPath);
  if (skippedEntry) {
    return { kind: 'excluded', reason: skippedEntry.reason };
  }

  // The file exists on disk (TS resolved it) but wasn't in our walk results.
  // This can happen if the file was added after the walk – treat as unresolved.
  return { kind: 'unresolved', reason: 'file-not-found' };
}
