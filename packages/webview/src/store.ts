import { create } from 'zustand';
import type { AnalysisResult } from '@depgraph/core';
import { foldDirectories, deriveCategories } from '@depgraph/core';
import type { FoldedGraph } from '@depgraph/core';

export interface CategoryInfo {
  category: string;
  count: number;
}

export type ActiveTab = 'files' | 'edges';

export interface GraphStore {
  /** Raw analysis result from the data source. */
  result: AnalysisResult | null;

  /** Folded graph derived from result + expanded set. */
  foldedGraph: FoldedGraph | null;

  /** Set of expanded node IDs (folders that should be unfolded). */
  expanded: Set<string>;

  /** Currently selected node ID (or null). */
  selection: string | null;

  /** Currently hovered node ID (or null). */
  hover: string | null;

  /** Active tab in the detail pane. */
  activeTab: ActiveTab;

  /** Active category filter (or null for 'all'). */
  activeCategory: string | null;

  /** Derived category list from the result. */
  categories: CategoryInfo[];

  /** Set the analysis result and derive folded graph + categories. */
  setResult: (result: AnalysisResult) => void;

  /** Expand a node into an open panel. */
  expandNode: (nodeId: string) => void;

  /** Collapse an open panel back to a folded node. */
  collapseNode: (nodeId: string) => void;

  /** Toggle expansion of a folded node. */
  toggleExpanded: (nodeId: string) => void;

  /** Set selection. */
  setSelection: (nodeId: string | null) => void;

  /** Set hover. */
  setHover: (nodeId: string | null) => void;

  /** Set active tab. */
  setActiveTab: (tab: ActiveTab) => void;

  /** Set active category. */
  setActiveCategory: (category: string | null) => void;
}

function deriveFoldedGraph(
  result: AnalysisResult,
  _expanded: Set<string>,
): FoldedGraph {
  // For now, expanded set is unused (folding uses default targetMax).
  // Future phases will use it to selectively unfold nodes.
  return foldDirectories(result);
}

export const useGraphStore = create<GraphStore>((set, get) => ({
  result: null,
  foldedGraph: null,
  expanded: new Set<string>(),
  selection: null,
  hover: null,
  activeTab: 'files',
  activeCategory: null,
  categories: [],

  setResult: (result: AnalysisResult) => {
    const expanded = get().expanded;
    const foldedGraph = deriveFoldedGraph(result, expanded);
    const categories = deriveCategories(result);
    set({ result, foldedGraph, categories });
  },

  expandNode: (nodeId: string) => {
    const { expanded, result } = get();
    if (expanded.has(nodeId)) return;
    const next = new Set(expanded);
    next.add(nodeId);
    const foldedGraph = result ? deriveFoldedGraph(result, next) : null;
    set({ expanded: next, foldedGraph });
  },

  collapseNode: (nodeId: string) => {
    const { expanded, result } = get();
    if (!expanded.has(nodeId)) return;
    const next = new Set(expanded);
    next.delete(nodeId);
    const foldedGraph = result ? deriveFoldedGraph(result, next) : null;
    set({ expanded: next, foldedGraph });
  },

  toggleExpanded: (nodeId: string) => {
    const { expanded, result } = get();
    const next = new Set(expanded);
    if (next.has(nodeId)) {
      next.delete(nodeId);
    } else {
      next.add(nodeId);
    }
    const foldedGraph = result
      ? deriveFoldedGraph(result, next)
      : null;
    set({ expanded: next, foldedGraph });
  },

  setSelection: (nodeId: string | null) => set({ selection: nodeId }),
  setHover: (nodeId: string | null) => set({ hover: nodeId }),
  setActiveTab: (tab: ActiveTab) => set({ activeTab: tab }),
  setActiveCategory: (category: string | null) =>
    set({ activeCategory: category }),
}));
