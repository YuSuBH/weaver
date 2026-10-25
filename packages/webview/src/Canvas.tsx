import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  type Node,
  type Edge as RfEdge,
  type NodeTypes,
  type NodeProps,
  Handle,
  Position,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FoldedGraph, FileNode, Edge as RawEdge } from '@depgraph/core';
import type { LayoutEngine, LayoutResult } from './layout-engine';
import {
  deriveGraphEdges,
  deriveFileFanMetrics,
  type DerivedGraphEdge,
  MAX_VISIBLE_ROWS,
} from './edges';
import { computeActiveElements } from './selection';
import { computeRefitViewport } from './viewport';
import { categoryColour } from './palette';
import type { CategoryInfo } from './store';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getCategoryColor(category: string | null, categories: CategoryInfo[]): string {
  const cat = category ?? 'Unclassified';
  const idx = categories.findIndex((c) => c.category === cat);
  return categoryColour(idx >= 0 ? idx : 0);
}

function getFileName(filePath: string, folder: string): string {
  if (folder !== '.' && filePath.startsWith(folder + '/')) {
    return filePath.slice(folder.length + 1);
  }
  const lastSlash = filePath.lastIndexOf('/');
  return lastSlash >= 0 ? filePath.slice(lastSlash + 1) : filePath;
}

function edgeWidth(weight: number): number {
  return Math.max(1, 1 + Math.log1p(weight - 1) * 0.8);
}

// ---------------------------------------------------------------------------
// Folded Node Component
// ---------------------------------------------------------------------------

interface FoldedNodeData extends Record<string, unknown> {
  id: string;
  label: string;
  fileCount: number;
  fanIn: number;
  fanOut: number;
  opacity: number;
  isSelected: boolean;
  onExpand: (id: string) => void;
  onSelect: (id: string) => void;
}

function FoldedNodeComponent({ data }: NodeProps<Node<FoldedNodeData>>) {
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      data.onExpand(data.id);
      data.onSelect(data.id);
    },
    [data],
  );

  return (
    <div
      onClick={handleClick}
      className={`folded-node nodrag nopan ${data.isSelected ? 'folded-node--selected' : ''}`}
      style={{
        width: '100%',
        height: '100%',
        opacity: data.opacity,
        transition: 'opacity 0.15s ease, border-color 0.15s ease',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="folded-target"
        isConnectable={false}
        className="graph-handle"
      />
      <div className="folded-node__content">
        <div className="folded-node__label" title={data.label}>
          {data.label}
        </div>
        <div className="folded-node__meta">
          <span className="folded-node__count">{data.fileCount}</span>
          <span className="folded-node__metrics">
            ↓{data.fanIn} ↑{data.fanOut}
          </span>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        id="folded-source"
        isConnectable={false}
        className="graph-handle"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panel Node Component (Open Folder Panel)
// ---------------------------------------------------------------------------

export interface PanelRowInfo {
  id: string;
  name: string;
  category: string | null;
  swatchColor: string;
  fanIn: number;
  fanOut: number;
  opacity: number;
  isSelected: boolean;
}

interface PanelNodeData extends Record<string, unknown> {
  id: string;
  label: string;
  fileCount: number;
  fanIn: number;
  fanOut: number;
  panelOpacity: number;
  isSelected: boolean;
  visibleRows: PanelRowInfo[];
  overflowCount: number;
  overflowOpacity: number;
  isOverflowSelected: boolean;
  onCollapse: (id: string) => void;
  onSelect: (id: string) => void;
}

function PanelNodeComponent({ data }: NodeProps<Node<PanelNodeData>>) {
  const handleHeaderClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      data.onCollapse(data.id);
    },
    [data],
  );

  return (
    <div
      className={`panel-node nodrag nopan ${data.isSelected ? 'panel-node--selected' : ''}`}
      style={{
        width: '100%',
        height: '100%',
        opacity: data.panelOpacity,
        transition: 'opacity 0.15s ease, border-color 0.15s ease',
      }}
    >
      <div
        className="panel-node__header"
        onClick={handleHeaderClick}
        title="Click header to collapse"
      >
        <span className="panel-node__collapse-icon">▾</span>
        <span className="panel-node__label">{data.label}</span>
        <span className="panel-node__count">{data.fileCount}</span>
        <span className="panel-node__metrics">
          ↓{data.fanIn} ↑{data.fanOut}
        </span>
      </div>

      <div className="panel-node__rows">
        {data.visibleRows.map((row) => (
          <div
            key={row.id}
            className={`panel-node__row ${row.isSelected ? 'panel-node__row--selected' : ''}`}
            style={{
              opacity: row.opacity,
              transition: 'opacity 0.15s ease',
            }}
            onClick={(e) => {
              e.stopPropagation();
              data.onSelect(row.id);
            }}
          >
            <Handle
              type="target"
              position={Position.Left}
              id={`target-${row.id}`}
              isConnectable={false}
              className="graph-handle"
            />
            <span
              className="panel-node__swatch"
              style={{ backgroundColor: row.swatchColor }}
            />
            <span className="panel-node__filename" title={row.name}>
              {row.name}
            </span>
            <span
              className="panel-node__file-metrics"
              title={`fan-in: ${row.fanIn}, fan-out: ${row.fanOut}`}
            >
              ↓{row.fanIn} ↑{row.fanOut}
            </span>
            <Handle
              type="source"
              position={Position.Right}
              id={`source-${row.id}`}
              isConnectable={false}
              className="graph-handle"
            />
          </div>
        ))}

        {data.overflowCount > 0 && (
          <div
            className={`panel-node__row panel-node__row--more ${
              data.isOverflowSelected ? 'panel-node__row--selected' : ''
            }`}
            style={{
              opacity: data.overflowOpacity,
              transition: 'opacity 0.15s ease',
            }}
            onClick={(e) => {
              e.stopPropagation();
              data.onSelect(`${data.id}:more`);
            }}
          >
            <Handle
              type="target"
              position={Position.Left}
              id="target-more"
              isConnectable={false}
              className="graph-handle"
            />
            <span className="panel-node__more-text">
              +{data.overflowCount} more
            </span>
            <Handle
              type="source"
              position={Position.Right}
              id="source-more"
              isConnectable={false}
              className="graph-handle"
            />
          </div>
        )}
      </div>
    </div>
  );
}

const nodeTypes: NodeTypes = {
  folded: FoldedNodeComponent,
  panel: PanelNodeComponent,
};

// ---------------------------------------------------------------------------
// Viewport Refit Controller Component
// ---------------------------------------------------------------------------

function ViewportController({
  layoutResult,
  expanded,
}: {
  layoutResult: LayoutResult | null;
  expanded: Set<string>;
}) {
  const { getZoom, setViewport, fitView } = useReactFlow();
  const prevExpandedCountRef = useRef<number>(0);
  const isInitialRef = useRef<boolean>(true);

  useEffect(() => {
    if (!layoutResult || layoutResult.nodes.length === 0) return;

    if (isInitialRef.current) {
      isInitialRef.current = false;
      prevExpandedCountRef.current = expanded.size;
      const timer = setTimeout(() => {
        fitView({ padding: 0.15, duration: 250 });
      }, 50);
      return () => clearTimeout(timer);
    }

    const prevCount = prevExpandedCountRef.current;
    prevExpandedCountRef.current = expanded.size;

    // Refit on open: when a panel is opened (expanded size increased)
    if (expanded.size > prevCount) {
      const currentZoom = getZoom();
      const container = document.querySelector('.shell__map');
      const width = container?.clientWidth || 800;
      const height = container?.clientHeight || 600;

      const nextViewport = computeRefitViewport(
        currentZoom,
        { width, height },
        layoutResult.nodes,
        0.15,
      );

      const timer = setTimeout(() => {
        setViewport(nextViewport, { duration: 250 });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [layoutResult, expanded, getZoom, setViewport, fitView]);

  return null;
}

// ---------------------------------------------------------------------------
// Main Canvas Component – holds no store logic
// ---------------------------------------------------------------------------

export interface CanvasProps {
  graph: FoldedGraph;
  expanded: Set<string>;
  files: FileNode[];
  rawEdges: RawEdge[];
  selection: string | null;
  categories: CategoryInfo[];
  layoutEngine: LayoutEngine;
  onSelect: (id: string | null) => void;
  onToggleExpand: (id: string) => void;
  onExpand?: (id: string) => void;
  onCollapse?: (id: string) => void;
}

export function Canvas({
  graph,
  expanded,
  files,
  rawEdges,
  selection,
  categories,
  layoutEngine,
  onSelect,
  onToggleExpand,
  onExpand,
  onCollapse,
}: CanvasProps) {
  const handleExpand = onExpand ?? onToggleExpand;
  const handleCollapse = onCollapse ?? onToggleExpand;
  const [layoutResult, setLayoutResult] = useState<LayoutResult | null>(null);

  // Layout re-computes whenever graph or expanded changes
  useEffect(() => {
    let cancelled = false;

    layoutEngine.layout(graph, expanded).then((result) => {
      if (!cancelled) {
        setLayoutResult(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [graph, expanded, layoutEngine]);

  // Derive graph edges connecting folded nodes and open panel rows
  const derivedEdges = useMemo(() => {
    return deriveGraphEdges(files, rawEdges, graph, expanded);
  }, [files, rawEdges, graph, expanded]);

  // Derive per-file graph fan-in and fan-out metrics (excluding intra-folder self-edges)
  const fileFanMetrics = useMemo(() => {
    return deriveFileFanMetrics(rawEdges, graph);
  }, [rawEdges, graph]);

  // 1-hop selection neighbourhood
  const activeElements = useMemo(() => {
    return computeActiveElements(selection, derivedEdges);
  }, [selection, derivedEdges]);

  // Files map for fast lookup
  const filesById = useMemo(() => {
    return new Map(files.map((f) => [f.id, f]));
  }, [files]);

  // Build React Flow nodes
  const rfNodes = useMemo<Node[]>(() => {
    if (!layoutResult) return [];

    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));

    return layoutResult.nodes.map((ln) => {
      const foldedNode = nodeMap.get(ln.id);
      const isExpanded = expanded.has(ln.id);
      const label = foldedNode?.label ?? ln.id;
      const fileCount = foldedNode?.fileCount ?? 0;
      const fanIn = foldedNode?.fanIn ?? 0;
      const fanOut = foldedNode?.fanOut ?? 0;

      // Determine active opacity
      const isNodeActive = !activeElements || activeElements.nodeIds.has(ln.id);
      const nodeOpacity = isNodeActive ? 1 : 0.2;
      const isNodeSelected = selection === ln.id;

      if (!isExpanded) {
        return {
          id: ln.id,
          type: 'folded',
          position: { x: ln.x, y: ln.y },
          data: {
            id: ln.id,
            label,
            fileCount,
            fanIn,
            fanOut,
            opacity: nodeOpacity,
            isSelected: isNodeSelected,
            onExpand: handleExpand,
            onSelect,
          } satisfies FoldedNodeData,
          style: { width: ln.width, height: ln.height },
          draggable: false,
          selectable: false,
          connectable: false,
          deletable: false,
        };
      }

      // Expanded Panel Node
      const nodeFileIds = foldedNode?.fileIds ?? [];
      const hasOverflow = nodeFileIds.length > MAX_VISIBLE_ROWS;
      const visibleIds = hasOverflow
        ? nodeFileIds.slice(0, MAX_VISIBLE_ROWS - 1)
        : nodeFileIds;
      const overflowCount = hasOverflow
        ? nodeFileIds.length - (MAX_VISIBLE_ROWS - 1)
        : 0;

      const visibleRows: PanelRowInfo[] = visibleIds.map((fid) => {
        const fileObj = filesById.get(fid);
        const name = fileObj ? getFileName(fileObj.path, ln.id) : fid;
        const category = fileObj?.category ?? null;
        const swatchColor = getCategoryColor(category, categories);
        const metrics = fileFanMetrics.get(fid);
        const fanIn = metrics?.fanIn ?? 0;
        const fanOut = metrics?.fanOut ?? 0;
        const isRowActive = !activeElements || activeElements.rowIds.has(fid);
        const rowOpacity = isRowActive ? 1 : 0.2;
        const isRowSelected = selection === fid;

        return {
          id: fid,
          name,
          category,
          swatchColor,
          fanIn,
          fanOut,
          opacity: rowOpacity,
          isSelected: isRowSelected,
        };
      });

      const overflowId = `${ln.id}:more`;
      const isOverflowActive = !activeElements || activeElements.rowIds.has(overflowId);
      const overflowOpacity = isOverflowActive ? 1 : 0.2;
      const isOverflowSelected = selection === overflowId;

      return {
        id: ln.id,
        type: 'panel',
        position: { x: ln.x, y: ln.y },
        data: {
          id: ln.id,
          label,
          fileCount,
          fanIn,
          fanOut,
          panelOpacity: nodeOpacity,
          isSelected: isNodeSelected,
          visibleRows,
          overflowCount,
          overflowOpacity,
          isOverflowSelected,
          onCollapse: handleCollapse,
          onSelect,
        } satisfies PanelNodeData,
        style: { width: ln.width, height: ln.height },
        draggable: false,
        selectable: false,
        connectable: false,
        deletable: false,
      };
    });
  }, [
    layoutResult,
    graph.nodes,
    expanded,
    activeElements,
    selection,
    filesById,
    fileFanMetrics,
    categories,
    handleExpand,
    handleCollapse,
    onSelect,
  ]);

  // Build React Flow edges
  const rfEdges = useMemo<RfEdge[]>(() => {
    return derivedEdges.map((de) => {
      const isEdgeActive = !activeElements || activeElements.edgeIds.has(de.id);
      const opacity = isEdgeActive ? 1 : 0.2;

      return {
        id: de.id,
        source: de.source,
        sourceHandle: de.sourceHandle,
        target: de.target,
        targetHandle: de.targetHandle,
        style: {
          stroke: isEdgeActive
            ? 'var(--vscode-focusBorder, #61afef)'
            : 'var(--vscode-panel-border, #555)',
          strokeWidth: edgeWidth(de.weight),
          opacity,
          transition: 'opacity 0.15s ease, stroke 0.15s ease',
        },
        type: 'default',
        deletable: false,
        selectable: false,
      };
    });
  }, [derivedEdges, activeElements]);

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodeClick={(_event, node) => {
          if (node.type === 'folded') {
            handleExpand(node.id);
            onSelect(node.id);
          }
        }}
        onPaneClick={() => onSelect(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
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
        <ViewportController
          layoutResult={layoutResult}
          expanded={expanded}
        />
      </ReactFlow>
    </div>
  );
}
