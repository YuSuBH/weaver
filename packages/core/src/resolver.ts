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
import { isVueCompilerAvailable, isSvelteCompilerAvailable } from './sfc.js';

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

export function isUnsupportedExtension(ext: string): boolean {
  if (ext === '.vue' && isVueCompilerAvailable()) return false;
  if (ext === '.svelte' && isSvelteCompilerAvailable()) return false;
  return UNSUPPORTED_EXTENSIONS.has(ext);
}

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

function discoverWorkspacePackages(rootDir: string): Map<string, string> {
  const result = new Map<string, string>();
  const rootPkg = readPackageJson(rootDir);

  let patterns: string[] = [];
  if (Array.isArray(rootPkg?.workspaces)) {
    patterns = rootPkg.workspaces;
  } else if (Array.isArray(rootPkg?.workspaces?.packages)) {
    patterns = rootPkg.workspaces.packages;
  } else {
    try {
      const pnpmYaml = fs.readFileSync(
        path.join(rootDir, 'pnpm-workspace.yaml'),
        'utf8',
      );
      const lines = pnpmYaml.split('\n');
      let inPackages = false;
      for (const line of lines) {
        if (/^\s*packages\s*:/.test(line)) {
          inPackages = true;
          continue;
        }
        if (inPackages) {
          const match = /^\s*-\s*['"]?([^'"]+)['"]?/.exec(line);
          if (match) {
            patterns.push(match[1].trim());
          } else if (/^\S/.test(line)) {
            break;
          }
        }
      }
    } catch {
      // No pnpm-workspace.yaml either
    }
  }

  for (const pattern of patterns) {
    const normalized = pattern.replace(/[\\/]+$/, '');
    if (normalized.endsWith('/*')) {
      const baseDir = path.join(rootDir, normalized.slice(0, -2));
      try {
        const entries = fs.readdirSync(baseDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const pkgDir = path.join(baseDir, entry.name);
            const pkg = readPackageJson(pkgDir);
            if (pkg?.name) {
              result.set(pkg.name, pkgDir);
            }
          }
        }
      } catch {
        // Directory doesn't exist, ignore
      }
    } else {
      const pkgDir = path.join(rootDir, normalized);
      const pkg = readPackageJson(pkgDir);
      if (pkg?.name) {
        result.set(pkg.name, pkgDir);
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Context builder
// ---------------------------------------------------------------------------

export function buildResolverContext(
  rootDir: string,
  included: WalkedFile[],
  skipped: SkippedEntry[],
): ResolverContext {
  const includedByRelPath = new Map<string, WalkedFile>();
  for (const f of included) {
    includedByRelPath.set(f.path, f);
  }

  const skippedByRelPath = new Map<string, SkippedEntry>();
  for (const s of skipped) {
    skippedByRelPath.set(s.path, s);
  }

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
// Helpers for classifying ts.resolveModuleName results
// ---------------------------------------------------------------------------

function isRelative(specifier: string): boolean {
  return specifier.startsWith('./') || specifier.startsWith('../');
}

function isInsideNodeModules(absPath: string): boolean {
  const normalized = absPath.replace(/\\/g, '/');
  return normalized.includes('/node_modules/');
}

function toRelPosix(rootDir: string, absPath: string): string | undefined {
  const rel = path.relative(rootDir, absPath);
  if (rel.startsWith('..')) return undefined;
  return rel.replace(/\\/g, '/');
}

function isLikelyAlias(
  specifier: string,
  compilerOptions: ts.CompilerOptions,
): boolean {
  if (isRelative(specifier)) return false;
  if (specifier.startsWith('node:')) return false;

  // Bare package names (e.g. 'lodash', '@scope/pkg') are NOT aliases.
  // An alias would typically look like '@/components' or '~/utils'.
  const pathsKeys = Object.keys(compilerOptions.paths ?? {});
  if (pathsKeys.length === 0) return false;

  for (const key of pathsKeys) {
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
  if (specExt && isUnsupportedExtension(specExt)) {
    return { kind: 'unresolved', reason: 'unsupported-extension' };
  }

  // ------------------------------------------------------------------
  // 2. Built-in Node modules are external
  // ------------------------------------------------------------------
  if (specifier.startsWith('node:')) {
    return { kind: 'external' };
  }

  // ------------------------------------------------------------------
  // 2b. Bare specifiers that might be workspace packages
  // ------------------------------------------------------------------
  if (!isRelative(specifier)) {
    const workspaceDir = ctx.workspacePackages.get(specifier);
    if (workspaceDir) {
      const relDir = toRelPosix(rootDir, workspaceDir);
      if (relDir !== undefined) {
        // Handled via ts.resolveModuleName
      }
    }
  }

  // Helper to check if a relative posix path exists in included or skipped
  function checkCandidateRelPath(relCandidate: string): ResolveOutcome | undefined {
    if (includedByRelPath.has(relCandidate)) {
      return { kind: 'resolved-internal', resolvedPath: relCandidate };
    }
    const skippedEntry = skippedByRelPath.get(relCandidate);
    if (skippedEntry) {
      return { kind: 'excluded', reason: skippedEntry.reason };
    }
    return undefined;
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
  // 4. Resolution failed in TypeScript resolver
  // ------------------------------------------------------------------
  if (!rm) {
    // Check candidate relative resolution (e.g. for .vue / .svelte files)
    if (isRelative(specifier)) {
      const candidateAbs = path.resolve(path.dirname(fromFile), specifier);
      const relDirect = toRelPosix(rootDir, candidateAbs);
      if (relDirect) {
        const directOutcome = checkCandidateRelPath(relDirect);
        if (directOutcome) return directOutcome;

        if (!path.extname(specifier)) {
          if (isVueCompilerAvailable()) {
            const outcomeVue = checkCandidateRelPath(relDirect + '.vue');
            if (outcomeVue) return outcomeVue;
          }
          if (isSvelteCompilerAvailable()) {
            const outcomeSvelte = checkCandidateRelPath(relDirect + '.svelte');
            if (outcomeSvelte) return outcomeSvelte;
          }
        }
      }
    }

    // Check candidate alias resolution (e.g. for @/components/App.vue)
    const paths = compilerOptions.paths ?? {};
    const baseUrl = compilerOptions.baseUrl ? path.resolve(rootDir, compilerOptions.baseUrl) : rootDir;
    for (const [key, targets] of Object.entries(paths)) {
      let matchedSuffix: string | undefined;
      if (key === specifier) {
        matchedSuffix = '';
      } else if (key.endsWith('/*')) {
        const prefix = key.slice(0, -2);
        if (specifier.startsWith(prefix + '/')) {
          matchedSuffix = specifier.slice(prefix.length + 1);
        }
      }
      if (matchedSuffix !== undefined) {
        for (const target of targets) {
          const targetSub = target.replace('*', matchedSuffix);
          const targetAbs = path.resolve(baseUrl, targetSub);
          const relTarget = toRelPosix(rootDir, targetAbs);
          if (relTarget) {
            const aliasOutcome = checkCandidateRelPath(relTarget);
            if (aliasOutcome) return aliasOutcome;
            if (!path.extname(targetSub)) {
              if (isVueCompilerAvailable()) {
                const outcomeVue = checkCandidateRelPath(relTarget + '.vue');
                if (outcomeVue) return outcomeVue;
              }
              if (isSvelteCompilerAvailable()) {
                const outcomeSvelte = checkCandidateRelPath(relTarget + '.svelte');
                if (outcomeSvelte) return outcomeSvelte;
              }
            }
          }
        }
      }
    }

    // Distinguish between alias-unmatched and file-not-found.
    if (isLikelyAlias(specifier, compilerOptions)) {
      return { kind: 'unresolved', reason: 'alias-unmatched' };
    }
    if (isRelative(specifier)) {
      return { kind: 'unresolved', reason: 'file-not-found' };
    }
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
  if (resolvedExt && isUnsupportedExtension(resolvedExt)) {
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

  return { kind: 'unresolved', reason: 'file-not-found' };
}
