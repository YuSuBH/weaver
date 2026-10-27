import type { FoldedGraph } from '@depgraph/core';

/** Position and size of a laid-out node. */
export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A positioned edge (source and target are node IDs). */
export interface LayoutEdge {
  id: string;
  source: string;
  target: string;
}

/** The result of a layout computation. */
export interface LayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

/**
 * LayoutEngine interface – takes a folded graph and expanded set,
 * returns computed positions and sizes. Implementations are swappable.
 */
export interface LayoutEngine {
  layout(
    graph: FoldedGraph,
    expanded: Set<string>,
  ): Promise<LayoutResult>;
}
