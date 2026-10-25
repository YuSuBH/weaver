/**
 * Manual test script for Phase 3 – fold.ts
 *
 * Usage:
 *   pnpm tsx scripts/print-fold.ts fixtures/big-repo.json
 *   pnpm tsx scripts/print-fold.ts fixtures/tiny.json
 *
 * Prints each folded node: label, file count, fan-in, fan-out.
 * Also prints cross-node edges.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseAnalysisResult } from '@depgraph/core';
import { foldDirectories, deriveCategories } from '@depgraph/core';

const fixturePath = process.argv[2];
if (!fixturePath) {
  console.error('Usage: pnpm tsx scripts/print-fold.ts <fixture.json>');
  process.exit(1);
}

const absPath = path.resolve(fixturePath);
if (!fs.existsSync(absPath)) {
  console.error(`File not found: ${absPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(absPath, 'utf8');
const result = parseAnalysisResult(raw);

console.log(`\n═══ Fold result for: ${absPath} ═══`);
console.log(`Total files: ${result.files.length}`);
console.log(`Total edges: ${result.edges.length}\n`);

const graph = foldDirectories(result);

console.log(`Nodes: ${graph.nodes.length}  Threshold: ${graph.threshold}  ReachedTarget: ${graph.reachedTarget}\n`);

const labelWidth = Math.max(...graph.nodes.map((n) => n.label.length), 5);
const header = `${'Label'.padEnd(labelWidth)}  Files  FanIn  FanOut  Folder`;
console.log(header);
console.log('─'.repeat(header.length));

for (const node of graph.nodes.sort((a, b) => a.label.localeCompare(b.label))) {
  const label = node.label.padEnd(labelWidth);
  const files = String(node.fileCount).padStart(5);
  const fanIn = String(node.fanIn).padStart(6);
  const fanOut = String(node.fanOut).padStart(7);
  console.log(`${label}  ${files}  ${fanIn}  ${fanOut}  ${node.folder}`);
}

if (graph.edges.length > 0) {
  console.log(`\n── Folded edges (${graph.edges.length}) ──`);
  // Find label for a node id.
  const idToLabel = new Map(graph.nodes.map((n) => [n.id, n.label]));
  for (const edge of graph.edges) {
    const from = (idToLabel.get(edge.from) ?? edge.from).padEnd(labelWidth);
    const to = idToLabel.get(edge.to) ?? edge.to;
    console.log(`  ${from}  →  ${to}  (weight=${edge.weight})`);
  }
}

console.log(`\n── Categories ──`);
const cats = deriveCategories(result);
for (const { category, count } of cats) {
  console.log(`  ${category}: ${count}`);
}

console.log('');
