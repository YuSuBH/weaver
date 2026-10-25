/** Derive a stable node id from the posix-relative file path. */
export function fileId(relPath: string): string {
  return `file:${relPath}`;
}
