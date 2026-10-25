import { useEffect, useState, useMemo, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  type Node,
  type Edge,
  type NodeTypes,
  type NodeProps,
  Handle,
  Position,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FoldedGraph, FoldedEdge } from '@depgraph/core';
import type { LayoutEngine, LayoutResult } from './layout-engine.ts';

// ---------------------------------------------------------------------------
// Custom node component
// ---------------------------------------------------------------------------

type FoldedNodeData = {
  label: string;
  fileCount: number;
  fanIn: number;
};

function FoldedNodeComponent({ data }: NodeProps<Node<FoldedNodeData>>) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: 'var(--vscode-editor-background, #1e1e1e)',
        border: '1px solid var(--vscode-panel-border, #3c3c3c)',
        borderRadius: 6,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '4px 8px',
        boxSizing: 'border-box',
        cursor: 'default',
        color: 'var(--vscode-foreground, #cccccc)',
        fontSize: 12,
        fontFamily:
          "var(--vscode-editor-font-family, 'Segoe UI', system-ui, sans-serif)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ visibility: 'hidden', width: 0, height: 0 }}
      />
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          userSelect: 'none',
        }}
      >
        {data.label}
      </span>
      <Handle
        type="source"
        position={Position.Right}
        style={{ visibility: 'hidden', width: 0, height: 0 }}
      />
    </div>
  );
}

const nodeTypes: NodeTypes = {
  folded: FoldedNodeComponent,
};

// ---------------------------------------------------------------------------
// Edge thickness scaling
// ---------------------------------------------------------------------------

function edgeWidth(weight: number): number {
  // Gentle scaling: 1px base + log1p for larger weights
  return Math.max(1, 1 + Math.log1p(weight - 1) * 0.8);
}

// ---------------------------------------------------------------------------
// Canvas component – holds no store logic
// ---------------------------------------------------------------------------

export interface CanvasProps {
  graph: FoldedGraph;
  expanded: Set<string>;
  layoutEngine: LayoutEngine;
}

export function Canvas({ graph, expanded, layoutEngine }: CanvasProps) {
  const [layoutResult, setLayoutResult] = useState<LayoutResult | null>(null);
  const [fitDone, setFitDone] = useState(false);

  // Compute layout when graph or expanded changes.
  useEffect(() => {
    let cancelled = false;
    setFitDone(false);

    layoutEngine.layout(graph, expanded).then((result) => {
      if (!cancelled) {
        setLayoutResult(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [graph, expanded, layoutEngine]);

  // Build React Flow nodes from layout result.
  const rfNodes: Node<FoldedNodeData>[] = useMemo(() => {
    if (!layoutResult) return [];

    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    return layoutResult.nodes.map((ln) => {
      const foldedNode = nodeMap.get(ln.id);
      return {
        id: ln.id,
        type: 'folded',
        position: { x: ln.x, y: ln.y },
        data: {
          label: foldedNode?.label ?? ln.id,
          fileCount: foldedNode?.fileCount ?? 0,
          fanIn: foldedNode?.fanIn ?? 0,
        },
        style: {
          width: ln.width,
          height: ln.height,
        },
        draggable: false,
        selectable: true,
        connectable: false,
        deletable: false,
      };
    });
  }, [layoutResult, graph.nodes]);

  // Build React Flow edges.
  const rfEdges: Edge[] = useMemo(() => {
    if (!layoutResult) return [];

    // Build a weight lookup from the graph edges.
    const weightMap = new Map<string, number>();
    for (const e of graph.edges) {
      weightMap.set(`${e.from}\0${e.to}`, e.weight);
    }

    return layoutResult.edges.map((le) => {
      const w = weightMap.get(`${le.source}\0${le.target}`) ?? 1;
      return {
        id: le.id,
        source: le.source,
        target: le.target,
        style: {
          stroke: 'var(--vscode-panel-border, #555)',
          strokeWidth: edgeWidth(w),
        },
        type: 'default',
        deletable: false,
        selectable: false,
      };
    });
  }, [layoutResult, graph.edges]);

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        fitView={!fitDone}
        fitViewOptions={{ padding: 0.15, minZoom: 0.1, maxZoom: 2 }}
        onInit={() => {
          setFitDone(true);
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={true}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        panOnDrag={true}
        zoomOnScroll={true}
        proOptions={{ hideAttribution: true }}
        minZoom={0.05}
        maxZoom={3}
      >
        <Background
          color="var(--vscode-panel-border, #2a2a2a)"
          gap={20}
          size={1}
        />
        <FitViewOnLayout layoutResult={layoutResult} />
      </ReactFlow>
    </div>
  );
}

/**
 * Internal component to trigger fitView after layout changes.
 * Must be a child of ReactFlow to access the useReactFlow hook.
 */
function FitViewOnLayout({
  layoutResult,
}: {
  layoutResult: LayoutResult | null;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (layoutResult && layoutResult.nodes.length > 0) {
      // Small delay to let React Flow update its internal state.
      const timer = setTimeout(() => {
        fitView({ padding: 0.15, duration: 300 });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [layoutResult, fitView]);

  return null;
}
