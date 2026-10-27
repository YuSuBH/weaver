import type { DerivedGraphEdge } from '../layout/edges';

export interface ActiveElements {
  nodeIds: Set<string>;
  rowIds: Set<string>;
  edgeIds: Set<string>;
}

/**
 * Computes the 1-hop neighbourhood of a selected item (folded node or file row).
 * Returns null if selection is empty (indicating everything is active at full opacity).
 */
export function computeActiveElements(
  selection: string | null,
  edges: DerivedGraphEdge[],
): ActiveElements | null {
  if (!selection) {
    return null;
  }

  const nodeIds = new Set<string>();
  const rowIds = new Set<string>();
  const edgeIds = new Set<string>();

  // Add the selected item itself
  nodeIds.add(selection);
  rowIds.add(selection);

  for (const edge of edges) {
    // Check if edge connects directly to the selected item (as node or as row)
    const sourceMatches =
      edge.source === selection ||
      edge.sourceRowId === selection;
    const targetMatches =
      edge.target === selection ||
      edge.targetRowId === selection;

    if (sourceMatches || targetMatches) {
      edgeIds.add(edge.id);
      nodeIds.add(edge.source);
      nodeIds.add(edge.target);
      if (edge.sourceRowId) {
        rowIds.add(edge.sourceRowId);
      }
      if (edge.targetRowId) {
        rowIds.add(edge.targetRowId);
      }
    }
  }

  return { nodeIds, rowIds, edgeIds };
}
