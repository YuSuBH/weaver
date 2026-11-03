/**
 * Phase 1C – Adapter interface + fallback adapter
 *
 * An Adapter plugs into analyze() to provide framework-specific knowledge:
 * which files are entry points, how to classify files, and (optionally) which
 * routes a framework exposes.
 *
 * Adapters MUST NOT import 'node:fs' directly. Use FsView instead.
 */

import * as path from 'node:path';
import type { Route } from './contract.js';
import { BUILTIN_ADAPTERS } from './adapters/index.js';

export type { Route };

// ---------------------------------------------------------------------------
// FsView – read-only filesystem abstraction
// ---------------------------------------------------------------------------

/**
 * Minimal read-only view of the filesystem given to adapters.
 * Paths are always posix-style and relative to the project root.
 */
export interface FsView {
  /** True if the given relative path exists (file or directory). */
  exists(relPath: string): boolean;
  /** Read a text file; returns undefined if missing or unreadable. */
  readText(relPath: string): string | undefined;
  /** List the direct children of a directory; returns [] if not a directory. */
  list(relPath: string): string[];
}

// ---------------------------------------------------------------------------
// Adapter interface
// ---------------------------------------------------------------------------

export interface Adapter {
  /** Short machine-readable id, e.g. 'none', 'custom'. */
  readonly id: string;

  /**
   * Return true if this adapter recognises the project layout.
   * Called in adapter-selection order; the first match wins.
   */
  detect(fs: FsView): boolean;

  /**
   * Return the set of entry-point paths (posix-relative) for the project.
   * These files are used as seeds for reachability analysis.
   */
  entryPoints(fs: FsView): string[];

  /**
   * Classify a file path.
   * Returns { category, reachedByFramework } or null when the adapter has
   * no opinion (the caller should then leave category as null).
   */
  classify(filePath: string): { category: string; reachedByFramework: boolean } | null;

  /**
   * Optionally return a list of routes.
   * Adapters that do not support routing may omit this method.
   */
  routes?(fs: FsView): Route[];
}

// ---------------------------------------------------------------------------
// Generic filename conventions (shared helpers, no framework-specific logic)
// ---------------------------------------------------------------------------

/** Matches test / spec files by common filename conventions. */
const TEST_RE = /(?:\.test\.|\.spec\.|__tests__[\\/])/;

/** Matches config files: *.config.ts, *.config.js, etc. */
const CONFIG_RE = /\.config\.[cm]?[jt]sx?$/;

/** Matches type declaration files. */
const TYPES_RE = /\.d\.[cm]?ts$/;

/** Matches common "entry" filenames at any depth. */
const ENTRY_NAMES = new Set(['index', 'main', 'app', 'server', 'client', 'entry', 'bootstrap']);

function basenameWithoutExt(filePath: string): string {
  const base = path.posix.basename(filePath);
  // Strip one or two extensions (handles .d.ts, .config.ts, etc.)
  return base.replace(/(\.[cm]?[jt]sx?)+$/, '').replace(/\.d$/, '');
}

// ---------------------------------------------------------------------------
// Fallback adapter – id 'none'
// ---------------------------------------------------------------------------

/**
 * The fallback adapter. Detects nothing; classify() uses only generic
 * filename conventions that apply to any JavaScript/TypeScript project.
 *
 * No framework-specific directories (pages/, app/, routes/, etc.) are
 * referenced here.
 */
export const noneAdapter: Adapter = {
  id: 'none',

  detect(_fs: FsView): boolean {
    // Never selected automatically; used only as the fallback.
    return false;
  },

  entryPoints(_fs: FsView): string[] {
    // The 'none' adapter provides no framework-specific entry points.
    // The caller may still seed from all included files.
    return [];
  },

  classify(filePath: string): { category: string; reachedByFramework: boolean } | null {
    // 1. Type declaration files
    if (TYPES_RE.test(filePath)) {
      return { category: 'types', reachedByFramework: false };
    }

    // 2. Test / spec files
    if (TEST_RE.test(filePath)) {
      return { category: 'test', reachedByFramework: false };
    }

    // 3. Config files
    if (CONFIG_RE.test(filePath)) {
      return { category: 'config', reachedByFramework: false };
    }

    // 4. Generic entry files by conventional base name
    const name = basenameWithoutExt(filePath);
    if (ENTRY_NAMES.has(name.toLowerCase())) {
      return { category: 'entry', reachedByFramework: false };
    }

    // No opinion.
    return null;
  },

  routes(_fs: FsView): Route[] {
    return [];
  },
};

/**
 * Adapter selection: chooses the first adapter whose detect() returns true,
 * otherwise falls back to noneAdapter.
 */
export function detectAdapter(fs: FsView, adapters: Adapter[] = BUILTIN_ADAPTERS): Adapter {
  for (const adapter of adapters) {
    if (adapter.detect(fs)) {
      return adapter;
    }
  }
  return noneAdapter;
}
