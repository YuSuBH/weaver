/**
 * Phase 3 – Folding and graph view-model
 *
 * foldDirectories(result, opts?) collapses a flat AnalysisResult into a
 * FoldedGraph whose node count is ≤ opts.targetMax (default 24).
 *
 * Algorithm summary:
 *  1. Build one node per distinct directory that directly contains source files.
 *  2. For threshold t = 2, 3, 4, ...: run a folding pass:
 *       – group directory nodes by depth (deepest first)
 *       – at each depth level, snapshot the current state, compute every
 *         merge decision from that snapshot, then apply all merges together
 *         (so sibling decisions never see each other's effects)
 *       – a node with fileCount < t merges into its parent directory node
 *         (parent node is created if not already present)
 *  3. After a full pass, if nodeCount > targetMax, increment t and restart
 *     from the ORIGINAL directory list (fresh each iteration).
 *  4. Enforce: no node has fileCount < 2 unless it is the only node (sole
 *     file in the whole repo). Any remaining single-file node is merged up.
 *  5. FoldedNode.fanIn / fanOut = total external graph edges entering /
 *     leaving files inside this node (excluding intra-node self-edges).
 *  6. Labels: shortest unique path suffix (last 1, 2, 3 … segments). '.'
 *     root nodes use '.' as their label.
 *  7. Edges between folded nodes are aggregated (weight = file-level edges),
 *     self-edges are removed.
 */

import type { AnalysisResult, FileNode, Edge } from './contract.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A folded directory node in the graph view-model. */
export interface FoldedNode {
  /** Unique identifier for this node (equals the canonical folder path). */
  id: string;
  /** The canonical folder path (equals id). */
  folder: string;
  /** Sorted list of source-file IDs that belong to this node. */
  fileIds: string[];
  /** Number of source files in this node. */
  fileCount: number;
  /** Counts of files by adapter category, including Unclassified. */
  categories?: { category: string; count: number }[];
  /**
   * Count of external edges entering files inside this node from outside
   * (computed from the deduplicated edge list, excluding intra-node self-edges).
   */
  fanIn: number;
  /**
   * Count of external edges leaving files inside this node to files outside
   * (computed from the deduplicated edge list, excluding intra-node self-edges).
   */
  fanOut: number;
  /** Shortest unique path suffix that distinguishes this node from all others. */
  label: string;
}

/** An aggregated directed edge between two folded nodes. Self-edges excluded. */
export interface FoldedEdge {
  /** Source node id. */
  from: string;
  /** Target node id. */
  to: string;
  /** Number of file-level edges that contribute to this folded edge. */
  weight: number;
}

/** The complete folded graph. */
export interface FoldedGraph {
  nodes: FoldedNode[];
  edges: FoldedEdge[];
  /**
   * The threshold value t that produced this result.
   * A node had to have fileCount >= t to survive without merging.
   */
  threshold: number;
  /**
   * Set to false when even a very high threshold cannot reach targetMax.
   * In that case the returned graph is the best possible result.
   */
  reachedTarget: boolean;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Posix parent path of a folder string. '.' is its own parent (root). */
function parentFolder(folder: string): string {
  if (folder === '.') return '.';
  const idx = folder.lastIndexOf('/');
  if (idx <= 0) return '.';
  return folder.slice(0, idx);
}

/** Depth = number of '/' separators (root '.' = depth 0). */
function folderDepth(folder: string): number {
  if (folder === '.') return 0;
  let count = 1;
  for (let i = 0; i < folder.length; i++) {
    if (folder[i] === '/') count++;
  }
  return count;
}

/**
 * Run one folding pass at threshold t.
 * Returns the resulting folder→fileIds map.
 * Does NOT mutate the input map.
 */
function foldPass(
  original: Map<string, string[]>,
  t: number,
): Map<string, string[]> {
  // Work on a mutable copy
  let state: Map<string, string[]> = new Map(
    [...original.entries()].map(([k, v]) => [k, [...v]]),
  );

  // Collect all depths that exist in the current state, sort descending.
  const depths = [...new Set([...state.keys()].map(folderDepth))].sort(
    (a, b) => b - a,
  );

  for (const depth of depths) {
    // Snapshot the set of nodes at THIS depth from the CURRENT state.
    const nodesAtDepth = [...state.keys()].filter(
      (f) => folderDepth(f) === depth,
    );

    // Compute all merge decisions from the SNAPSHOT (independent reads).
    const merges: Array<{ src: string; dst: string }> = [];
    for (const folder of nodesAtDepth) {
      const files = state.get(folder);
      if (files && files.length < t) {
        const parent = parentFolder(folder);
        if (parent !== folder) {
          merges.push({ src: folder, dst: parent });
        }
      }
    }

    // Apply all merges together (order within the same depth doesn't matter
    // because no two merges at the same depth can target the same source).
    for (const { src, dst } of merges) {
      const srcFiles = state.get(src);
      if (!srcFiles) continue; // already merged (shouldn't happen at same depth)

      // Ensure destination exists.
      if (!state.has(dst)) {
        state.set(dst, []);
      }
      const dstFiles = state.get(dst)!;
      for (const f of srcFiles) {
        dstFiles.push(f);
      }
      state.delete(src);
    }
  }

  return state;
}

/**
 * Enforce the minimum-2-files rule by merging any remaining single-file nodes
 * upward until they reach ≥ 2 files or become the root node.
 * Operates in a loop until stable.
 */
function enforceMinTwo(state: Map<string, string[]>): Map<string, string[]> {
  let changed = true;
  while (changed) {
    changed = false;
    // Sort by depth descending so we merge leaves first.
    const nodes = [...state.keys()].sort(
      (a, b) => folderDepth(b) - folderDepth(a),
    );
    for (const folder of nodes) {
      const files = state.get(folder);
      if (!files || files.length >= 2) continue;
      const parent = parentFolder(folder);
      if (parent === folder) continue; // root, leave as-is
      if (!state.has(parent)) {
        state.set(parent, []);
      }
      const parentFiles = state.get(parent)!;
      for (const f of files) {
        parentFiles.push(f);
      }
      state.delete(folder);
      changed = true;
    }
  }
  return state;
}

/**
 * Compute the shortest unique label suffix for each folder path.
 * The label is the last N path segments (N = 1, 2, 3 ...) that makes it
 * unique among all folders. Root '.' stays as '.'.
 */
function computeLabels(folders: string[]): Map<string, string> {
  const result = new Map<string, string>();

  for (const folder of folders) {
    if (folder === '.') {
      result.set(folder, '.');
      continue;
    }
    const segments = folder.split('/');
    let label = '';
    for (let n = 1; n <= segments.length; n++) {
      const candidate = segments.slice(-n).join('/');
      // Check uniqueness against all other folders.
      const unique =
        folders.filter((other) => {
          if (other === folder || other === '.') return false;
          const otherSegs = other.split('/');
          if (n > otherSegs.length) return false;
          return otherSegs.slice(-n).join('/') === candidate;
        }).length === 0;
      if (unique) {
        label = candidate;
        break;
      }
    }
    // Fallback: use the full path (shouldn't happen in practice).
    result.set(folder, label || folder);
  }

  return result;
}

/**
 * Build FoldedEdge list and compute fanIn/fanOut for each node.
 *
 * @param fileToNode  Map from file ID → node id (folder).
 * @param edges       Original deduplicated edge list from AnalysisResult.
 */
function buildEdgesAndFan(
  fileToNode: Map<string, string>,
  edges: Edge[],
): {
  foldedEdges: FoldedEdge[];
  fanIn: Map<string, number>;
  fanOut: Map<string, number>;
} {
  // fanIn[nodeId] = total count of external edges entering this node.
  const fanIn = new Map<string, number>();
  // fanOut[nodeId] = total count of external edges leaving this node.
  const fanOut = new Map<string, number>();

  // Aggregated edge weights: key = "fromNodeId\0toNodeId" → count
  const edgeWeights = new Map<string, number>();

  for (const edge of edges) {
    const fromNode = fileToNode.get(edge.from);
    const toNode = fileToNode.get(edge.to);
    if (!fromNode || !toNode) continue;
    if (fromNode === toNode) continue; // self-edge, skip

    // Aggregated edge weight.
    const key = `${fromNode}\0${toNode}`;
    edgeWeights.set(key, (edgeWeights.get(key) ?? 0) + 1);

    // fanOut: external edges leaving fromNode.
    fanOut.set(fromNode, (fanOut.get(fromNode) ?? 0) + 1);

    // fanIn: external edges entering toNode.
    fanIn.set(toNode, (fanIn.get(toNode) ?? 0) + 1);
  }

  // Build sorted FoldedEdge list.
  const foldedEdges: FoldedEdge[] = [...edgeWeights.entries()]
    .map(([key, weight]) => {
      const [from, to] = key.split('\0') as [string, string];
      return { from, to, weight };
    })
    .sort((a, b) => {
      const f = a.from.localeCompare(b.from);
      if (f !== 0) return f;
      return a.to.localeCompare(b.to);
    });

  return { foldedEdges, fanIn, fanOut };
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

const DEFAULT_TARGET_MAX = 24;
/** Upper bound on threshold to prevent infinite loops. */
const MAX_THRESHOLD = 10000;

/**
 * Fold the flat AnalysisResult into a FoldedGraph.
 *
 * @param result     Validated AnalysisResult from core.
 * @param opts.targetMax  Desired maximum number of nodes (default 24).
 */
export function foldDirectories(
  result: AnalysisResult,
  opts?: { targetMax?: number },
): FoldedGraph {
  const targetMax = opts?.targetMax ?? DEFAULT_TARGET_MAX;

  // ── Step 1: build original folder → fileId[] map ──────────────────────────
  const originalMap = new Map<string, string[]>();
  for (const file of result.files) {
    const folder = file.folder.length > 0 ? file.folder : '.';
    if (!originalMap.has(folder)) {
      originalMap.set(folder, []);
    }
    originalMap.get(folder)!.push(file.id);
  }

  // Edge case: 0 files.
  if (originalMap.size === 0) {
    return { nodes: [], edges: [], threshold: 0, reachedTarget: true };
  }

  // ── Step 2–3: iterate thresholds until nodeCount ≤ targetMax ─────────────
  let bestState: Map<string, string[]> = new Map(
    [...originalMap.entries()].map(([k, v]) => [k, [...v]]),
  );

  let chosenThreshold = 1;
  let reachedTarget = false;

  if (originalMap.size <= targetMax) {
    // Already within budget; no folding needed (threshold=1 means no merges).
    bestState = new Map(
      [...originalMap.entries()].map(([k, v]) => [k, [...v]]),
    );
    chosenThreshold = 1;
    reachedTarget = true;
  } else {
    for (let t = 2; t <= MAX_THRESHOLD; t++) {
      // Always restart from the ORIGINAL map.
      const folded = foldPass(new Map(
        [...originalMap.entries()].map(([k, v]) => [k, [...v]]),
      ), t);

      // Enforce min-2 rule on this result.
      enforceMinTwo(folded);

      if (folded.size <= targetMax) {
        bestState = folded;
        chosenThreshold = t;
        reachedTarget = true;
        break;
      }
      // Keep track of smallest result seen (best effort).
      if (folded.size < bestState.size) {
        bestState = folded;
        chosenThreshold = t;
      }
    }
    if (!reachedTarget) {
      // bestState holds the smallest we could achieve.
      enforceMinTwo(bestState);
    }
  }

  // Always enforce min-2 on the final state as a safety net.
  enforceMinTwo(bestState);

  // ── Step 4: sort fileIds for determinism ───────────────────────────────────
  for (const ids of bestState.values()) {
    ids.sort();
  }

  // ── Step 5: build fileToNode map ──────────────────────────────────────────
  const fileToNode = new Map<string, string>();
  for (const [folder, ids] of bestState.entries()) {
    for (const id of ids) {
      fileToNode.set(id, folder);
    }
  }

  // ── Step 6: build edges & fan metrics ─────────────────────────────────────
  const { foldedEdges, fanIn, fanOut } = buildEdgesAndFan(
    fileToNode,
    result.edges,
  );

  // ── Step 7: compute labels ─────────────────────────────────────────────────
  const sortedFolders = [...bestState.keys()].sort();
  const labelMap = computeLabels(sortedFolders);

  // ── Step 8: assemble FoldedNode list (sorted by folder for determinism) ───
  const nodes: FoldedNode[] = sortedFolders.map((folder) => {
    const fileIds = bestState.get(folder)!;
    const categories = new Map<string, number>();
    for (const fileId of fileIds) {
      const file = result.files.find((candidate) => candidate.id === fileId);
      const category = file?.category ?? 'Unclassified';
      categories.set(category, (categories.get(category) ?? 0) + 1);
    }
    return {
      id: folder,
      folder,
      fileIds,
      fileCount: fileIds.length,
      categories: [...categories.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, count]) => ({ category, count })),
      fanIn: fanIn.get(folder) ?? 0,
      fanOut: fanOut.get(folder) ?? 0,
      label: labelMap.get(folder) ?? folder,
    };
  });

  return {
    nodes,
    edges: foldedEdges,
    threshold: chosenThreshold,
    reachedTarget,
  };
}

// ---------------------------------------------------------------------------
// deriveCategories
// ---------------------------------------------------------------------------

/**
 * Derive a category summary for the left rail.
 *
 * Returns one entry per distinct category in result.files, sorted by count
 * descending then name ascending. null category becomes 'Unclassified'.
 */
export function deriveCategories(
  result: AnalysisResult,
): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const file of result.files) {
    const cat = file.category ?? 'Unclassified';
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => {
      const byCount = b.count - a.count;
      if (byCount !== 0) return byCount;
      return a.category.localeCompare(b.category);
    });
}

/**
 * Extract the file type / extension from a file path.
 * Handles TypeScript declaration files (.d.ts, .d.mts, .d.cts)
 * as distinct file types, and returns the lowercase extension (e.g. '.ts', '.tsx').
 */
export function getFileType(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const baseName = normalized.slice(normalized.lastIndexOf('/') + 1);

  if (baseName.endsWith('.d.ts')) return '.d.ts';
  if (baseName.endsWith('.d.mts')) return '.d.mts';
  if (baseName.endsWith('.d.cts')) return '.d.cts';

  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx > 0) {
    return baseName.slice(dotIdx).toLowerCase();
  }
  if (dotIdx === 0) {
    return baseName.toLowerCase();
  }
  return 'other';
}

/**
 * Derive a file type summary for categories (e.g. left rail and swatches).
 * Groups files by extension (.ts, .tsx, .js, .jsx, etc.), sorted by
 * count descending then name ascending.
 */
export function deriveFileTypeCategories(
  result: AnalysisResult,
): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const file of result.files) {
    const ext = getFileType(file.path);
    counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => {
      const byCount = b.count - a.count;
      if (byCount !== 0) return byCount;
      return a.category.localeCompare(b.category);
    });
}


// ---------------------------------------------------------------------------
// Visual helpers
// ---------------------------------------------------------------------------

/**
 * nodeHeight(fanIn) – monotonically increasing height in logical pixels.
 *
 * Formula:
 *   height = BASE + SCALE * Math.log1p(fanIn)
 *
 * where log1p(x) = ln(x+1).
 *
 * Rationale: fanIn can span several orders of magnitude (0 … hundreds).
 * A logarithmic scale gives a visually pleasing range without overly giant
 * nodes for very-high-fanIn files, while still growing monotonically with
 * fanIn (log1p(0) = 0 → base height; log1p(n) grows without bound).
 *
 * Constants tuned for a typical target range of ~40–120 px:
 *   BASE  = 40
 *   SCALE = 18
 *
 * Examples:
 *   fanIn=0  → 40 px
 *   fanIn=1  → ~52 px
 *   fanIn=9  → ~81 px
 *   fanIn=99 → ~123 px
 */
export function nodeHeight(fanIn: number): number {
  const BASE = 40;
  const SCALE = 18;
  return BASE + SCALE * Math.log1p(Math.max(0, fanIn));
}

/**
 * measureLabelWidth(label) – character-count heuristic for label width.
 *
 * Formula:
 *   width = CHAR_WIDTH * label.length + PADDING
 *
 * Constants:
 *   CHAR_WIDTH = 7.5  (approximate px width of one monospace/proportional char)
 *   PADDING    = 24   (horizontal internal padding, 12 px each side)
 *
 * The result is the minimum node width needed to display the label.
 * Actual rendering may differ; this is intentionally conservative.
 */
export function measureLabelWidth(label: string): number {
  const CHAR_WIDTH = 7.5;
  const PADDING = 24;
  return Math.ceil(CHAR_WIDTH * label.length + PADDING);
}
