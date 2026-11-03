/**
 * Phase 1A – Repository Walker
 *
 * Walks a directory tree iteratively and classifies every file as either
 * "included" (a source file we care about) or "skipped" (with an explicit
 * reason).  The invariant  found = included.length + skipped.length  always
 * holds.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import ignore, { type Ignore } from 'ignore';
import { isVueCompilerAvailable, isSvelteCompilerAvailable } from './sfc.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface WalkedFile {
  /** Posix-style path relative to rootDir, e.g. "src/index.ts" */
  path: string;
  /** Dirname of path; "." for files directly in root */
  folder: string;
  /** Number of newline-separated lines in the file */
  lines: number;
  /** SHA-1 hex digest of the file contents */
  hash: string;
}

export interface SkippedEntry {
  /** Posix-style path relative to rootDir */
  path: string;
  reason: SkipReason;
}

export type SkipReason =
  | 'ignored-directory'
  | 'not-source-extension'
  | 'gitignored'
  | 'too-large'
  | 'unreadable';

export interface WalkResult {
  included: WalkedFile[];
  skipped: SkippedEntry[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Base source-file extensions that become graph nodes. */
const BASE_SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
]);

/** Directory names that are always skipped (one entry per directory). */
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
]);

/** 1 MiB */
const MAX_FILE_BYTES = 1_048_576;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isSourceExtension(ext: string): boolean {
  if (BASE_SOURCE_EXTENSIONS.has(ext)) return true;
  if (ext === '.vue' && isVueCompilerAvailable()) return true;
  if (ext === '.svelte' && isSvelteCompilerAvailable()) return true;
  return false;
}

/** Convert an absolute path to a forward-slash path relative to rootDir. */
function toPosixRelative(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

/** Return true if the filename is a .d.ts or .d.mts / .d.cts declaration file. */
function isDeclarationFile(name: string): boolean {
  return (
    name.endsWith('.d.ts') ||
    name.endsWith('.d.mts') ||
    name.endsWith('.d.cts')
  );
}

/** Count newline-separated lines in a Buffer (same as wc -l + 1 for trailing). */
function countLines(buf: Buffer): number {
  let count = 1;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) count++;
  }
  // Empty file → 0 lines
  return buf.length === 0 ? 0 : count;
}

/** Compute SHA-1 hex digest. */
function sha1(buf: Buffer): string {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

/** Load and parse the root .gitignore if it exists; returns an Ignore instance. */
function loadGitignore(rootDir: string): Ignore {
  const ig = ignore();
  const gitignorePath = path.join(rootDir, '.gitignore');
  try {
    const content = fs.readFileSync(gitignorePath, 'utf8');
    ig.add(content);
  } catch {
    // No .gitignore or unreadable — treat as empty
  }
  return ig;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Walk `rootDir` and classify every filesystem entry.
 *
 * The walk is iterative (explicit stack) and entries within each directory
 * are sorted alphabetically so the result is deterministic across runs.
 */
export function walkRepository(rootDir: string): WalkResult {
  const ig = loadGitignore(rootDir);

  const included: WalkedFile[] = [];
  const skipped: SkippedEntry[] = [];

  // Stack holds absolute paths of directories yet to be visited.
  const stack: string[] = [rootDir];

  while (stack.length > 0) {
    // Non-null assertion is safe: we just checked length > 0.
    const currentDir = stack.pop()!;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      // Unreadable directory — record each entry we cannot see as unreadable.
      // We don't know the children, so record the directory itself.
      const rel = toPosixRelative(rootDir, currentDir);
      skipped.push({ path: rel || '.', reason: 'unreadable' });
      continue;
    }

    // Sort for determinism.
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const absPath = path.join(currentDir, entry.name);
      const relPath = toPosixRelative(rootDir, absPath);

      if (entry.isDirectory()) {
        // 1. Hard-coded ignored directories
        if (IGNORED_DIRS.has(entry.name)) {
          skipped.push({ path: relPath, reason: 'ignored-directory' });
          continue;
        }

        // 2. Gitignored directories
        if (ig.ignores(relPath + '/') || ig.ignores(relPath)) {
          skipped.push({ path: relPath, reason: 'gitignored' });
          continue;
        }

        // Push to stack for later processing (we'll sort children when we pop).
        stack.push(absPath);
        continue;
      }

      if (!entry.isFile()) {
        // Symlinks and other special entries — skip as unreadable.
        skipped.push({ path: relPath, reason: 'unreadable' });
        continue;
      }

      // --- File classification ---

      // 3. Gitignored files
      if (ig.ignores(relPath)) {
        skipped.push({ path: relPath, reason: 'gitignored' });
        continue;
      }

      // 4. Extension filtering
      const ext = path.extname(entry.name);
      const isDecl = isDeclarationFile(entry.name);

      if (!isSourceExtension(ext) && !isDecl) {
        skipped.push({ path: relPath, reason: 'not-source-extension' });
        continue;
      }

      // 5. Size check (stat before reading)
      let stat: fs.Stats;
      try {
        stat = fs.statSync(absPath);
      } catch {
        skipped.push({ path: relPath, reason: 'unreadable' });
        continue;
      }

      if (stat.size > MAX_FILE_BYTES) {
        skipped.push({ path: relPath, reason: 'too-large' });
        continue;
      }

      // 6. Read & hash
      let buf: Buffer;
      try {
        buf = fs.readFileSync(absPath);
      } catch {
        skipped.push({ path: relPath, reason: 'unreadable' });
        continue;
      }

      const folder = path.posix.dirname(relPath);

      included.push({
        path: relPath,
        folder: folder === '.' ? '.' : folder,
        lines: countLines(buf),
        hash: sha1(buf),
      });
    }
  }

  // Sort included files by path for deterministic output order.
  included.sort((a, b) => a.path.localeCompare(b.path));

  return { included, skipped };
}
