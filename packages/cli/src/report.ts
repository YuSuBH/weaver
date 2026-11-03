import type { AnalysisResult, EdgeKind } from '@depgraph/core';

/**
 * Formats an AnalysisResult into the human-readable CLI report.
 */
export function formatHumanReport(result: AnalysisResult): string {
  const lines: string[] = [];

  // 1. Root & Framework
  lines.push(`Root:        ${result.root}`);
  lines.push(`Framework:   ${result.framework}`);
  lines.push('');

  // 2. Files & Skip Reasons table
  lines.push('Files:');
  lines.push(`  Found:     ${result.stats.found}`);
  lines.push(`  Parsed:    ${result.stats.parsed}`);
  lines.push(`  Skipped:   ${result.stats.skipped}`);
  lines.push('');

  const skipCounts = new Map<string, number>();
  for (const item of result.skipped) {
    skipCounts.set(item.reason, (skipCounts.get(item.reason) ?? 0) + 1);
  }

  lines.push('Skip Reasons:');
  if (skipCounts.size === 0) {
    lines.push('  (none)');
  } else {
    // Sort reasons alphabetically for deterministic output
    const sortedReasons = [...skipCounts.keys()].sort();
    const maxReasonLen = Math.max('Reason'.length, ...sortedReasons.map((r) => r.length));
    const padReason = (s: string) => s.padEnd(maxReasonLen);
    const padCount = (n: number | string) => String(n).padStart(6);

    lines.push(`  ${padReason('Reason')}  ${padCount('Count')}`);
    lines.push(`  ${'-'.repeat(maxReasonLen)}  ${'-'.repeat(6)}`);
    for (const reason of sortedReasons) {
      const count = skipCounts.get(reason)!;
      lines.push(`  ${padReason(reason)}  ${padCount(count)}`);
    }
    lines.push(`  ${'-'.repeat(maxReasonLen)}  ${'-'.repeat(6)}`);
    lines.push(`  ${padReason('Total Skipped')}  ${padCount(result.stats.skipped)}`);
  }
  lines.push('');

  // 3. Distinct Folders
  const distinctFolders = new Set(result.files.map((f) => f.folder)).size;
  lines.push(`Distinct Folders: ${distinctFolders}`);
  lines.push('');

  // 4. Edges by Kind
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
  lines.push('Edges by Kind:');
  lines.push(`  import:    ${edgeCounts.import}`);
  lines.push(`  reexport:  ${edgeCounts.reexport}`);
  lines.push(`  dynamic:   ${edgeCounts.dynamic}`);
  lines.push(`  require:   ${edgeCounts.require}`);
  lines.push(`  Total:     ${result.edges.length}`);
  lines.push('');

  // 5. Coverage table
  lines.push('Coverage:');
  lines.push(`  Resolved internal:  ${result.coverage.resolvedInternal}`);
  lines.push(`  External:           ${result.coverage.external}`);
  lines.push(`  Excluded:           ${result.coverage.excluded}`);
  lines.push(`  Unresolved:         ${result.coverage.unresolved}`);
  lines.push('');

  // 6. Re-exports
  lines.push('Re-exports:');
  lines.push(`  Found:     ${result.coverage.reexports.found}`);
  lines.push(`  Resolved:  ${result.coverage.reexports.resolved}`);
  lines.push('');

  // 7. Failures
  lines.push('Failures:');
  if (result.coverage.failures.length === 0) {
    lines.push('  (none)');
  } else {
    for (const failure of result.coverage.failures) {
      lines.push(`  ${failure.reason} (count: ${failure.count}):`);
      const examples = failure.examples.slice(0, 5);
      if (examples.length === 0) {
        lines.push('    (no examples recorded)');
      } else {
        for (const ex of examples) {
          lines.push(`    - from "${ex.from}" -> "${ex.specifier}"`);
        }
      }
    }
  }

  return lines.join('\n');
}
