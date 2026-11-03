import type { FsView, Route } from '../adapter.js';

/**
 * Iteratively lists all file paths under `startDir` using only the FsView interface.
 * Paths are posix-relative to the root.
 */
export function listFilesRecursive(fs: FsView, startDir: string): string[] {
  const files: string[] = [];
  const queue: string[] = [startDir];

  while (queue.length > 0) {
    const currentDir = queue.shift()!;
    const entries = fs.list(currentDir);

    for (const entry of entries) {
      const rel = currentDir ? `${currentDir}/${entry}` : entry;
      const children = fs.list(rel);
      if (children.length > 0) {
        queue.push(rel);
      } else if (fs.readText(rel) !== undefined) {
        files.push(rel);
      }
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

/**
 * Reads and parses package.json from the FsView.
 */
export function readPackageJson(fs: FsView): Record<string, unknown> | undefined {
  const text = fs.readText('package.json');
  if (!text) return undefined;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/**
 * Returns true if a given dependency name is in dependencies, devDependencies, or peerDependencies.
 */
export function hasDependency(fs: FsView, depName: string): boolean {
  const pkg = readPackageJson(fs);
  if (!pkg) return false;
  const deps = {
    ...(pkg.dependencies as Record<string, unknown> | undefined),
    ...(pkg.devDependencies as Record<string, unknown> | undefined),
    ...(pkg.peerDependencies as Record<string, unknown> | undefined),
  };
  return Boolean(deps[depName]);
}

/**
 * Helper to construct a Route object with both new and backward-compatible fields.
 */
export function makeRoute(path: string, file: string): Route {
  return {
    path,
    file,
    pattern: path,
    filePath: file,
  };
}
