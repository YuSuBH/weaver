import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode, ElkExtendedEdge } from 'elkjs/lib/elk.bundled.js';
import { nodeHeight, measureLabelWidth } from '@depgraph/core';
import type { FoldedGraph } from '@depgraph/core';
import type { LayoutEngine, LayoutResult, LayoutNode, LayoutEdge } from './layout-engine.ts';

/**
 * Minimum node width / height constraints to keep labels readable.
 * Labels must be ≥12px at initial fitView, so we ensure generous sizing.
 */
const MIN_NODE_WIDTH = 100;
const MIN_NODE_HEIGHT = 40;
const NODE_SPACING = 60;
const LAYER_SPACING = 80;

/**
 * ELK-based layout engine. Uses the layered algorithm with fixed options
 * and sorted node order for deterministic output.
 */
export class ElkLayoutEngine implements LayoutEngine {
  private readonly elk: InstanceType<typeof ELK>;

  constructor() {
    this.elk = new ELK();
  }

  async layout(
    graph: FoldedGraph,
    _expanded: Set<string>,
  ): Promise<LayoutResult> {
    if (graph.nodes.length === 0) {
      return { nodes: [], edges: [] };
    }

    // Sort nodes by id for determinism.
    const sortedNodes = [...graph.nodes].sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    // Sort edges for determinism.
    const sortedEdges = [...graph.edges].sort((a, b) => {
      const f = a.from.localeCompare(b.from);
      if (f !== 0) return f;
      return a.to.localeCompare(b.to);
    });

    const elkNodes: ElkNode[] = sortedNodes.map((node) => {
      const w = Math.max(MIN_NODE_WIDTH, measureLabelWidth(node.label));
      const h = Math.max(MIN_NODE_HEIGHT, nodeHeight(node.fanIn));
      return {
        id: node.id,
        width: w,
        height: h,
      };
    });

    const elkEdges: ElkExtendedEdge[] = sortedEdges.map((edge, i) => ({
      id: `e-${i}`,
      sources: [edge.from],
      targets: [edge.to],
    }));

    const elkGraph: ElkNode = {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'RIGHT',
        'elk.spacing.nodeNode': String(NODE_SPACING),
        'elk.layered.spacing.nodeNodeBetweenLayers': String(LAYER_SPACING),
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
        'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        // Fixed order from sorted IDs for determinism.
        'elk.layered.crossingMinimization.semiInteractive': 'true',
      },
      children: elkNodes,
      edges: elkEdges,
    };

    const laid = await this.elk.layout(elkGraph);

    const nodes: LayoutNode[] = (laid.children ?? []).map((child: ElkNode) => ({
      id: child.id,
      x: child.x ?? 0,
      y: child.y ?? 0,
      width: child.width ?? MIN_NODE_WIDTH,
      height: child.height ?? MIN_NODE_HEIGHT,
    }));

    const edges: LayoutEdge[] = sortedEdges.map((edge, i) => ({
      id: `e-${i}`,
      source: edge.from,
      target: edge.to,
    }));

    return { nodes, edges };
  }
}
