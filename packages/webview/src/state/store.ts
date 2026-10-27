import { create } from 'zustand';
import type { AnalysisResult } from '@depgraph/core';
import { foldDirectories, deriveCategories, deriveFileTypeCategories } from '@depgraph/core';
import type { FoldedGraph } from '@depgraph/core';

export interface CategoryInfo {
  category: string;
  count: number;
}

export type ActiveTab = 'structure' | 'explanation';
export type RelationMode = 'blast' | 'dependency';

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
  relationMode: RelationMode | null;
  relationDepth: number;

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
  selectFile: (fileId: string) => void;

  /** Set hover. */
  setHover: (nodeId: string | null) => void;

  /** Set active tab. */
  setActiveTab: (tab: ActiveTab) => void;

  /** Scroll offset for expanded panel nodes (nodeId -> file index offset). */
  scrollOffsets: Record<string, number>;

  /** Set scroll offset for an expanded panel node. */
  setScrollOffset: (nodeId: string, offset: number) => void;

  /** Set active category. */
  setActiveCategory: (category: string | null) => void;
  toggleRelation: (mode: RelationMode) => void;
  setRelationDepth: (depth: number) => void;
  setOpenFile: (handler: ((path: string) => void) | undefined) => void;
  openFile: (path: string) => void;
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
  activeTab: 'structure',
  activeCategory: null,
  relationMode: null,
  relationDepth: 2,
  categories: [],
  scrollOffsets: {},
  openFile: () => undefined,

  setResult: (result: AnalysisResult) => {
    const expanded = get().expanded;
    const foldedGraph = deriveFoldedGraph(result, expanded);
    const categories = deriveFileTypeCategories(result);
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
    const { expanded, result, scrollOffsets } = get();
    if (!expanded.has(nodeId)) return;
    const next = new Set(expanded);
    next.delete(nodeId);
    const nextOffsets = { ...scrollOffsets };
    delete nextOffsets[nodeId];
    const foldedGraph = result ? deriveFoldedGraph(result, next) : null;
    set({ expanded: next, foldedGraph, scrollOffsets: nextOffsets });
  },

  toggleExpanded: (nodeId: string) => {
    const { expanded, result, scrollOffsets } = get();
    const next = new Set(expanded);
    const nextOffsets = { ...scrollOffsets };
    if (next.has(nodeId)) {
      next.delete(nodeId);
      delete nextOffsets[nodeId];
    } else {
      next.add(nodeId);
    }
    const foldedGraph = result
      ? deriveFoldedGraph(result, next)
      : null;
    set({ expanded: next, foldedGraph, scrollOffsets: nextOffsets });
  },

  setScrollOffset: (nodeId: string, offset: number) => {
    const current = get().scrollOffsets[nodeId] ?? 0;
    const nextVal = Math.max(0, offset);
    if (current === nextVal) return;
    set((state) => ({
      scrollOffsets: {
        ...state.scrollOffsets,
        [nodeId]: nextVal,
      },
    }));
  },

  setSelection: (nodeId: string | null) => set({ selection: nodeId, relationMode: null }),
  selectFile: (fileId: string) => {
    const { result, foldedGraph, expanded } = get();
    const file = result?.files.find((candidate) => candidate.id === fileId);
    if (!file) return;
    const folderNode = foldedGraph?.nodes.find((node) => node.fileIds.includes(fileId));
    const nextExpanded = new Set(expanded);
    if (folderNode && !nextExpanded.has(folderNode.id)) {
      nextExpanded.add(folderNode.id);
      set({
        expanded: nextExpanded,
        foldedGraph: result ? deriveFoldedGraph(result, nextExpanded) : null,
        selection: fileId,
        relationMode: null,
      });
      return;
    }
    set({ selection: fileId, relationMode: null });
  },
  setHover: (nodeId: string | null) => set({ hover: nodeId }),
  setActiveTab: (tab: ActiveTab) => set({ activeTab: tab }),
  setActiveCategory: (category: string | null) =>
    set({ activeCategory: category }),
  toggleRelation: (mode: RelationMode) =>
    set((state) => ({ relationMode: state.relationMode === mode ? null : mode })),
  setRelationDepth: (depth: number) =>
    set({ relationDepth: Math.max(1, Math.min(4, depth)) }),
  setOpenFile: (handler) => set({ openFile: handler ?? (() => undefined) }),
}));
