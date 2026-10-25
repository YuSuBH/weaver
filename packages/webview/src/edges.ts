import type { FileNode, Edge, FoldedGraph } from '@depgraph/core';

export const MAX_VISIBLE_ROWS = 14;

export interface DerivedGraphEdge {
  id: string;
  source: string;
  sourceHandle?: string;
  target: string;
  targetHandle?: string;
  sourceRowId?: string;
  targetRowId?: string;
  weight: number;
}

/**
 * Derives the rendered edges between folded nodes and open panel rows.
 *
 * Rules:
 * - Edge between two files is drawn between their rows when both panels are open.
 * - Between a row and a folded node when one side is folded.
 * - Between nodes when both are folded.
 * - Aggregate duplicates for folded sides.
 * - For files hidden under '+N more', attach the edge to the '+N more' row.
 */
export function deriveGraphEdges(
  files: FileNode[],
  rawEdges: Edge[],
  foldedGraph: FoldedGraph,
  expanded: Set<string>,
): DerivedGraphEdge[] {
  // Map fileId -> folder (node id)
  const fileToNodeId = new Map<string, string>();
  for (const node of foldedGraph.nodes) {
    for (const fid of node.fileIds) {
      fileToNodeId.set(fid, node.id);
    }
  }

  // Precompute visible files for expanded nodes
  const nodeVisibleFiles = new Map<string, Set<string>>();
  for (const node of foldedGraph.nodes) {
    if (expanded.has(node.id)) {
      if (node.fileIds.length <= MAX_VISIBLE_ROWS) {
        nodeVisibleFiles.set(node.id, new Set(node.fileIds));
      } else {
        nodeVisibleFiles.set(
          node.id,
          new Set(node.fileIds.slice(0, MAX_VISIBLE_ROWS - 1)),
        );
      }
    }
  }

  interface Aggregated {
    source: string;
    sourceHandle?: string;
    target: string;
    targetHandle?: string;
    sourceRowId?: string;
    targetRowId?: string;
    weight: number;
  }

  const edgeMap = new Map<string, Aggregated>();

  for (const raw of rawEdges) {
    const sourceNode = fileToNodeId.get(raw.from);
    const targetNode = fileToNodeId.get(raw.to);

    // Skip missing nodes and internal intra-folder self-edges
    if (!sourceNode || !targetNode || sourceNode === targetNode) {
      continue;
    }

    const sourceExpanded = expanded.has(sourceNode);
    const targetExpanded = expanded.has(targetNode);

    let sourceHandle: string | undefined = undefined;
    let sourceRowId: string | undefined = undefined;

    if (sourceExpanded) {
      const visible = nodeVisibleFiles.get(sourceNode);
      if (visible && visible.has(raw.from)) {
        sourceHandle = `source-${raw.from}`;
        sourceRowId = raw.from;
      } else {
        sourceHandle = 'source-more';
        sourceRowId = `${sourceNode}:more`;
      }
    } else {
      sourceHandle = 'folded-source';
      sourceRowId = sourceNode;
    }

    let targetHandle: string | undefined = undefined;
    let targetRowId: string | undefined = undefined;

    if (targetExpanded) {
      const visible = nodeVisibleFiles.get(targetNode);
      if (visible && visible.has(raw.to)) {
        targetHandle = `target-${raw.to}`;
        targetRowId = raw.to;
      } else {
        targetHandle = 'target-more';
        targetRowId = `${targetNode}:more`;
      }
    } else {
      targetHandle = 'folded-target';
      targetRowId = targetNode;
    }

    const key = `${sourceNode}::${sourceHandle}-->${targetNode}::${targetHandle}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight += 1;
    } else {
      edgeMap.set(key, {
        source: sourceNode,
        sourceHandle,
        target: targetNode,
        targetHandle,
        sourceRowId,
        targetRowId,
        weight: 1,
      });
    }
  }

  // Deterministic edge list sorted by source, sourceHandle, target, targetHandle
  const sortedKeys = [...edgeMap.keys()].sort();

  return sortedKeys.map((k) => {
    const item = edgeMap.get(k)!;
    const id = `e-${item.source}:${item.sourceHandle ?? ''}->${item.target}:${item.targetHandle ?? ''}`;
    return {
      id,
      source: item.source,
      sourceHandle: item.sourceHandle,
      target: item.target,
      targetHandle: item.targetHandle,
      sourceRowId: item.sourceRowId,
      targetRowId: item.targetRowId,
      weight: item.weight,
    };
  });
}

export interface FileFanMetrics {
  fanIn: number;
  fanOut: number;
}

/**
 * Computes graph-accurate fan-in and fan-out metrics for each file.
 * Internal intra-folder edges (where fromNode === toNode) are ignored,
 * so metrics accurately reflect the external graph connections shown in the graph view.
 */
export function deriveFileFanMetrics(
  rawEdges: Edge[],
  foldedGraph: FoldedGraph,
): Map<string, FileFanMetrics> {
  const fileToNodeId = new Map<string, string>();
  const metrics = new Map<string, FileFanMetrics>();

  for (const node of foldedGraph.nodes) {
    for (const fid of node.fileIds) {
      fileToNodeId.set(fid, node.id);
      metrics.set(fid, { fanIn: 0, fanOut: 0 });
    }
  }

  for (const edge of rawEdges) {
    const sourceNode = fileToNodeId.get(edge.from);
    const targetNode = fileToNodeId.get(edge.to);

    // Skip missing nodes and internal intra-folder self-edges
    if (!sourceNode || !targetNode || sourceNode === targetNode) {
      continue;
    }

    const fromMetric = metrics.get(edge.from);
    if (fromMetric) {
      fromMetric.fanOut += 1;
    }

    const toMetric = metrics.get(edge.to);
    if (toMetric) {
      toMetric.fanIn += 1;
    }
  }

  return metrics;
}

