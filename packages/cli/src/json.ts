/**
 * Stable JSON serialization with 2-space indentation and recursively sorted object keys.
 */
export function stableStringify(value: unknown, indent: number = 2): string {
  function sortKeys(val: unknown): unknown {
    if (val === null || typeof val !== 'object') {
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(sortKeys);
    }
    const record = val as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const result: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      result[key] = sortKeys(record[key]);
    }
    return result;
  }

  return JSON.stringify(sortKeys(value), null, indent);
}
