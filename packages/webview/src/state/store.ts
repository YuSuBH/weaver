import { create } from 'zustand';
import type { AnalysisResult } from '@depgraph/core';
import { foldDirectories, deriveFileTypeCategories } from '@depgraph/core';
import type { FoldedGraph } from '@depgraph/core';
import type { WebviewPersistedState } from '../sources/data-source';

export interface CategoryInfo {
  category: string;
  count: number;
}

export type ActiveTab = 'structure' | 'explanation';
export type RelationMode = 'blast' | 'dependency';

export interface GraphStore {
  /** Raw analysis result from the data source. */
  result: AnalysisResult | null;

  /** Folded graph derived from result + expanded set + foldTarget. */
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

  /** Fold target count (min 8, max 60, default 24). */
  foldTarget: number;

  /** Derived category list from the result. */
  categories: CategoryInfo[];

  /** Scroll offset for expanded panel nodes (nodeId -> file index offset). */
  scrollOffsets: Record<string, number>;

  /** Initialize store from persisted state (from vscode.getState). */
  initFromPersistedState: (state: WebviewPersistedState) => void;

  /** Set the analysis result and derive folded graph + categories. */
  setResult: (result: AnalysisResult) => void;

  /** Incremental update: preserves expanded, selection, hover, activeTab, activeCategory. */
  updateResult: (result: AnalysisResult) => void;

  /** Set fold target and re-fold. */
  setFoldTarget: (target: number) => void;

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
  foldTarget: number = 24,
): FoldedGraph {
  return foldDirectories(result, { targetMax: foldTarget });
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
  foldTarget: 24,
  categories: [],
  scrollOffsets: {},
  openFile: () => undefined,

  initFromPersistedState: (persisted: WebviewPersistedState) => {
    const nextExpanded = new Set<string>(persisted.expanded || []);
    const nextFoldTarget = persisted.foldTarget && persisted.foldTarget >= 8 && persisted.foldTarget <= 60
      ? persisted.foldTarget
      : get().foldTarget;
    set({
      expanded: nextExpanded,
      selection: persisted.selection ?? null,
      activeTab: persisted.activeTab ?? 'structure',
      activeCategory: persisted.activeCategory ?? null,
      foldTarget: nextFoldTarget,
    });
  },

  setResult: (result: AnalysisResult) => {
    const { expanded, selection, foldTarget } = get();
    const foldedGraph = deriveFoldedGraph(result, expanded, foldTarget);
    const categories = deriveFileTypeCategories(result);

    // If selection was restored from persisted state, check validity
    let validSelection = selection;
    if (selection) {
      const validFileIds = new Set(result.files.map((f) => f.id));
      const validFolderIds = new Set(foldedGraph.nodes.map((n) => n.id));
      if (!validFileIds.has(selection) && !validFolderIds.has(selection)) {
        validSelection = null;
      }
    }

    set({ result, foldedGraph, categories, selection: validSelection });
  },

  updateResult: (newResult: AnalysisResult) => {
    const { expanded, selection, hover, activeTab, activeCategory, foldTarget, scrollOffsets } = get();

    const validFileIds = new Set(newResult.files.map((f) => f.id));
    const foldedGraph = deriveFoldedGraph(newResult, expanded, foldTarget);
    const validFolderIds = new Set(foldedGraph.nodes.map((n) => n.id));

    // Keep expanded when the same ids still exist; drop ids that vanished
    const nextExpanded = new Set<string>();
    const nextOffsets: Record<string, number> = {};
    for (const id of expanded) {
      if (validFolderIds.has(id)) {
        nextExpanded.add(id);
        if (scrollOffsets[id] !== undefined) {
          nextOffsets[id] = scrollOffsets[id];
        }
      }
    }

    // Keep selection if exists, else null
    let nextSelection: string | null = null;
    if (selection) {
      if (validFileIds.has(selection) || validFolderIds.has(selection)) {
        nextSelection = selection;
      }
    }

    // Keep hover if exists, else null
    let nextHover: string | null = null;
    if (hover) {
      if (validFileIds.has(hover) || validFolderIds.has(hover)) {
        nextHover = hover;
      }
    }

    // Categories
    const categories = deriveFileTypeCategories(newResult);
    const validCategories = new Set(categories.map((c) => c.category));
    const nextCategory = activeCategory && validCategories.has(activeCategory) ? activeCategory : null;

    set({
      result: newResult,
      foldedGraph,
      expanded: nextExpanded,
      selection: nextSelection,
      hover: nextHover,
      activeTab, // keep activeTab
      activeCategory: nextCategory,
      categories,
      scrollOffsets: nextOffsets,
    });
  },

  setFoldTarget: (target: number) => {
    const clamped = Math.max(8, Math.min(60, target));
    const { result, expanded } = get();
    const foldedGraph = result ? deriveFoldedGraph(result, expanded, clamped) : null;
    set({ foldTarget: clamped, foldedGraph });
  },

  expandNode: (nodeId: string) => {
    const { expanded, result, foldTarget } = get();
    if (expanded.has(nodeId)) return;
    const next = new Set(expanded);
    next.add(nodeId);
    const foldedGraph = result ? deriveFoldedGraph(result, next, foldTarget) : null;
    set({ expanded: next, foldedGraph });
  },

  collapseNode: (nodeId: string) => {
    const { expanded, result, foldTarget, scrollOffsets } = get();
    if (!expanded.has(nodeId)) return;
    const next = new Set(expanded);
    next.delete(nodeId);
    const nextOffsets = { ...scrollOffsets };
    delete nextOffsets[nodeId];
    const foldedGraph = result ? deriveFoldedGraph(result, next, foldTarget) : null;
    set({ expanded: next, foldedGraph, scrollOffsets: nextOffsets });
  },

  toggleExpanded: (nodeId: string) => {
    const { expanded, result, foldTarget, scrollOffsets } = get();
    const next = new Set(expanded);
    const nextOffsets = { ...scrollOffsets };
    if (next.has(nodeId)) {
      next.delete(nodeId);
      delete nextOffsets[nodeId];
    } else {
      next.add(nodeId);
    }
    const foldedGraph = result ? deriveFoldedGraph(result, next, foldTarget) : null;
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
    const { result, foldedGraph, expanded, foldTarget } = get();
    const file = result?.files.find((candidate) => candidate.id === fileId);
    if (!file) return;
    const folderNode = foldedGraph?.nodes.find((node) => node.fileIds.includes(fileId));
    const nextExpanded = new Set(expanded);
    if (folderNode && !nextExpanded.has(folderNode.id)) {
      nextExpanded.add(folderNode.id);
      set({
        expanded: nextExpanded,
        foldedGraph: result ? deriveFoldedGraph(result, nextExpanded, foldTarget) : null,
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
