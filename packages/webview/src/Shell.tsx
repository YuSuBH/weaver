import { useMemo } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useGraphStore } from './store.ts';
import { LeftRail } from './LeftRail.tsx';
import { Canvas } from './Canvas.tsx';
import { DetailPane } from './DetailPane.tsx';
import { ElkLayoutEngine } from './elk-layout.ts';

/**
 * Shell – the three-column CSS grid layout.
 * Left rail (~220px) | Map (fills middle) | Detail pane (~340px).
 * Fixed from now on – never rearranged later.
 */
export function Shell() {
  const foldedGraph = useGraphStore((s) => s.foldedGraph);
  const expanded = useGraphStore((s) => s.expanded);

  // Stable layout engine instance (never recreated).
  const layoutEngine = useMemo(() => new ElkLayoutEngine(), []);

  return (
    <div className="shell">
      <LeftRail />
      <main className="shell__map">
        {foldedGraph ? (
          <ReactFlowProvider>
            <Canvas
              graph={foldedGraph}
              expanded={expanded}
              layoutEngine={layoutEngine}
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
