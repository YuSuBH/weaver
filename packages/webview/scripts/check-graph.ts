import { foldDirectories, type AnalysisResult } from '@depgraph/core';
import { ElkLayoutEngine } from '../src/layout/elk-layout';
import fixture from '../../../fixtures/big-repo.json';

async function main() {
  const result = fixture as AnalysisResult;
  const graph = foldDirectories(result);
  const engine = new ElkLayoutEngine();
  const layout = await engine.layout(graph, new Set());

  const nodeCount = layout.nodes.length;
  // Rule: no node has fileCount < 2 unless it is the only node (sole file in whole repo)
  const nodesWithFileCountLessThan2 = graph.nodes.filter(
    (n) => n.fileCount < 2 && graph.nodes.length > 1,
  ).length;

  const nodeIds = new Set(layout.nodes.map((n) => n.id));
  const missingEndpoints = layout.edges.filter(
    (e) => !nodeIds.has(e.source) || !nodeIds.has(e.target),
  ).length;

  console.log(`node count: ${nodeCount}`);
  console.log(`nodes with fileCount < 2: ${nodesWithFileCountLessThan2}`);
  console.log(`edges whose endpoints do not exist: ${missingEndpoints}`);

  if (nodesWithFileCountLessThan2 !== 0 || missingEndpoints !== 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
