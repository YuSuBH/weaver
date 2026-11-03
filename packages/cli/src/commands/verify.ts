import * as fs from 'node:fs';
import { parseAnalysisResult, type AnalysisResult, type EdgeKind } from '@depgraph/core';

/**
 * Executes the `depgraph verify` command.
 *
 * Reads a JSON file, validates it with parseAnalysisResult, and prints OK plus counts.
 * Returns exit code 0 on success, 1 on error.
 */
export function verifyCommand(filePath: string): number {
  if (!filePath || typeof filePath !== 'string') {
    console.error('Error: Missing required argument <result.json>');
    return 1;
  }

  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    console.error(`Error: Cannot read file "${filePath}": ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  let result: AnalysisResult;
  try {
    result = parseAnalysisResult(content);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }

  const distinctFolders = new Set(result.files.map((f) => f.folder)).size;
  const edgeCounts: Record<EdgeKind, number> = {
    import: 0,
    reexport: 0,
    dynamic: 0,
    require: 0,
  };
  for (const edge of result.edges) {
    if (edge.kind in edgeCounts) {
      edgeCounts[edge.kind]++;
    }
  }

  console.log(`OK: ${filePath} is valid AnalysisResult`);
  console.log(`  Files:            ${result.files.length} (found: ${result.stats.found}, parsed: ${result.stats.parsed}, skipped: ${result.stats.skipped})`);
  console.log(`  Distinct folders: ${distinctFolders}`);
  console.log(`  Edges:            ${result.edges.length} (import: ${edgeCounts.import}, reexport: ${edgeCounts.reexport}, dynamic: ${edgeCounts.dynamic}, require: ${edgeCounts.require})`);
  console.log(`  Coverage:         ${result.coverage.resolvedInternal} resolved internal, ${result.coverage.external} external, ${result.coverage.excluded} excluded, ${result.coverage.unresolved} unresolved`);
  console.log(`  Re-exports:       ${result.coverage.reexports.found} found, ${result.coverage.reexports.resolved} resolved`);

  return 0;
}
