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

export interface PanelWindowInfo {
  topCount: number;
  startIndex: number;
  visibleCount: number;
  bottomCount: number;
  visibleFileIds: string[];
  topFileIds: string[];
  bottomFileIds: string[];
}

/**
 * Computes the visible window of files for an expanded panel, keeping total rendered rows <= maxVisible (14).
 * If total <= maxVisible, all files are visible (0 top, 0 bottom).
 * If total > maxVisible:
 * - At top (offset 0): 0 top overflow, 13 visible files, (total - 13) bottom overflow (14 rows total).
 * - In middle: offset top overflow, 12 visible files, (total - offset - 12) bottom overflow (14 rows total).
 * - At bottom (offset maxOffset): (total - 13) top overflow, 13 visible files, 0 bottom overflow (14 rows total).
 */
export function computePanelWindow(
  fileIds: string[],
  offset: number = 0,
  maxVisible: number = MAX_VISIBLE_ROWS,
): PanelWindowInfo {
  const total = fileIds.length;
  if (total <= maxVisible) {
    return {
      topCount: 0,
      startIndex: 0,
      visibleCount: total,
      bottomCount: 0,
      visibleFileIds: fileIds,
      topFileIds: [],
      bottomFileIds: [],
    };
  }

  const maxOffset = Math.max(0, total - (maxVisible - 1));
  const clampedOffset = Math.max(0, Math.min(offset, maxOffset));

  let topCount: number;
  let startIndex: number;
  let visibleCount: number;
  let bottomCount: number;

  if (clampedOffset === 0) {
    topCount = 0;
    startIndex = 0;
    visibleCount = maxVisible - 1;
    bottomCount = total - visibleCount;
  } else if (clampedOffset === maxOffset) {
    topCount = maxOffset;
    startIndex = maxOffset;
    visibleCount = maxVisible - 1;
    bottomCount = 0;
  } else {
    topCount = clampedOffset;
    startIndex = clampedOffset;
    visibleCount = maxVisible - 2;
    bottomCount = total - (startIndex + visibleCount);
  }

  const topFileIds = fileIds.slice(0, startIndex);
  const visibleFileIds = fileIds.slice(startIndex, startIndex + visibleCount);
  const bottomFileIds = fileIds.slice(startIndex + visibleCount);

  return {
    topCount,
    startIndex,
    visibleCount,
    bottomCount,
    visibleFileIds,
    topFileIds,
    bottomFileIds,
  };
}

/**
 * Derives the rendered edges between folded nodes and open panel rows.
 *
 * Rules:
 * - Edge between two files is drawn between their rows when both panels are open.
 * - Between a row and a folded node when one side is folded.
 * - Between nodes when both are folded.
 * - Aggregate duplicates for folded sides.
 * - For files hidden under top '+N more', attach the edge to the top '+N more' row handle ('source-more-top' / 'target-more-top').
 * - For files hidden under bottom '+N more', attach the edge to the bottom '+N more' row handle ('source-more' / 'target-more').
 */
export function deriveGraphEdges(
  files: FileNode[],
  rawEdges: Edge[],
  foldedGraph: FoldedGraph,
  expanded: Set<string>,
  scrollOffsets?: Record<string, number> | Map<string, number>,
): DerivedGraphEdge[] {
  // Map fileId -> folder (node id)
  const fileToNodeId = new Map<string, string>();
  for (const node of foldedGraph.nodes) {
    for (const fid of node.fileIds) {
      fileToNodeId.set(fid, node.id);
    }
  }

  // Precompute windows for expanded nodes
  interface NodeWindowSets {
    visible: Set<string>;
    top: Set<string>;
    bottom: Set<string>;
  }

  const nodeWindows = new Map<string, NodeWindowSets>();
  for (const node of foldedGraph.nodes) {
    if (expanded.has(node.id)) {
      const offset = scrollOffsets instanceof Map
        ? (scrollOffsets.get(node.id) ?? 0)
        : (scrollOffsets?.[node.id] ?? 0);
      const win = computePanelWindow(node.fileIds, offset);
      nodeWindows.set(node.id, {
        visible: new Set(win.visibleFileIds),
        top: new Set(win.topFileIds),
        bottom: new Set(win.bottomFileIds),
      });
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
      const win = nodeWindows.get(sourceNode);
      if (win && win.visible.has(raw.from)) {
        sourceHandle = `source-${raw.from}`;
        sourceRowId = raw.from;
      } else if (win && win.top.has(raw.from)) {
        sourceHandle = 'source-more-top';
        sourceRowId = `${sourceNode}:more-top`;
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
      const win = nodeWindows.get(targetNode);
      if (win && win.visible.has(raw.to)) {
        targetHandle = `target-${raw.to}`;
        targetRowId = raw.to;
      } else if (win && win.top.has(raw.to)) {
        targetHandle = 'target-more-top';
        targetRowId = `${targetNode}:more-top`;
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

