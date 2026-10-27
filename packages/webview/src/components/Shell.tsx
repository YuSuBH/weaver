import { useEffect, useMemo } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useGraphStore } from '../state/store';
import { LeftRail } from './LeftRail';
import { Canvas } from './Canvas';
import { DetailPane } from './DetailPane';
import { ElkLayoutEngine } from '../layout/elk-layout';

/**
 * Shell – the three-column CSS grid layout.
 * Left rail (~220px) | Map (fills middle) | Detail pane (~340px).
 * Fixed from now on – never rearranged later.
 */
export function Shell() {
  const foldedGraph = useGraphStore((s) => s.foldedGraph);
  const expanded = useGraphStore((s) => s.expanded);
  const result = useGraphStore((s) => s.result);
  const selection = useGraphStore((s) => s.selection);
  const hover = useGraphStore((s) => s.hover);
  const categories = useGraphStore((s) => s.categories);
  const activeCategory = useGraphStore((s) => s.activeCategory);
  const relationMode = useGraphStore((s) => s.relationMode);
  const relationDepth = useGraphStore((s) => s.relationDepth);
  const setSelection = useGraphStore((s) => s.setSelection);
  const setHover = useGraphStore((s) => s.setHover);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelection(null);
        setHover(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setHover, setSelection]);
  const toggleExpanded = useGraphStore((s) => s.toggleExpanded);
  const expandNode = useGraphStore((s) => s.expandNode);
  const collapseNode = useGraphStore((s) => s.collapseNode);
  const scrollOffsets = useGraphStore((s) => s.scrollOffsets);
  const setScrollOffset = useGraphStore((s) => s.setScrollOffset);

  // Stable layout engine instance (never recreated).
  const layoutEngine = useMemo(() => new ElkLayoutEngine(), []);

  return (
    <div className="shell">
      <LeftRail />
      <main className="shell__map">
        {foldedGraph && result ? (
          <ReactFlowProvider>
            <Canvas
              graph={foldedGraph}
              expanded={expanded}
              files={result.files}
              rawEdges={result.edges}
              selection={selection}
              hover={hover}
              categories={categories}
              activeCategory={activeCategory}
              relationMode={relationMode}
              relationDepth={relationDepth}
              layoutEngine={layoutEngine}
              scrollOffsets={scrollOffsets}
              onScrollOffsetChange={setScrollOffset}
              onSelect={setSelection}
              onHover={setHover}
              onToggleExpand={toggleExpanded}
              onExpand={expandNode}
              onCollapse={collapseNode}
            />
          </ReactFlowProvider>
        ) : (
          <div className="shell__loading">Loading…</div>
        )}
      </main>
      <DetailPane />
    </div>
  );
}
