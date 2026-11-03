import type { AnalysisResult, Edge, FileNode } from './contract.js';
import { getFileType, type FoldedNode } from './fold.js';

export interface SummaryFile {
  id: string;
  path: string;
  fanIn: number;
  fanOut: number;
}

export interface RepoSummary {
  name: string;
  framework: string;
  fileCount: number;
  skippedCount: number;
  importCount: number;
  unresolvedCount: number;
  routeCount: number;
  mostDependedOn: SummaryFile[];
  totalDependedOnCount: number;
  dependedOn: SummaryFile[];
  unimported: SummaryFile[];
  importedByNothing: SummaryFile[];
  totalImportedByNothingCount: number;
  unidentifiedCount: number;
}

export interface FileReference {
  id: string;
  path: string;
  kind: Edge['kind'];
  typeOnly?: boolean;
}

export interface FileDetail {
  id: string;
  path: string;
  folder: string;
  category: string | null;
  lines: number;
  fanIn: number;
  fanOut: number;
  dependencies: FileReference[];
  dependents: FileReference[];
}

export interface FolderDetail {
  folder: string;
  fileCount: number;
  categories: { category: string; count: number }[];
  fileTypes: { category: string; count: number }[];
  fanIn: number;
  fanOut: number;
}

function sortedByPath<T extends { path: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.path.localeCompare(b.path));
}

function summaryFile(file: FileNode): SummaryFile {
  return { id: file.id, path: file.path, fanIn: file.fanIn, fanOut: file.fanOut };
}

function isEntryLike(file: FileNode): boolean {
  const basename = file.path.slice(file.path.lastIndexOf('/') + 1);
  const name = basename.replace(/\.[^.]+$/, '').toLowerCase();
  return name === 'index' || name === 'main';
}

export function repoSummary(result: AnalysisResult): RepoSummary {
  const ranked = sortedByPath(result.files)
    .sort((a, b) => b.fanIn - a.fanIn)
    .slice(0, 10)
    .map(summaryFile);
  const unimported = sortedByPath(result.files)
    .filter((file) =>
      file.fanIn === 0 &&
      !file.reachedByFramework &&
      !isEntryLike(file) &&
      file.category !== 'config' &&
      file.category !== 'test' &&
      file.category !== 'types',
    )
    .map(summaryFile);

  const dependedOnAll = sortedByPath(result.files)
    .filter((file) => file.fanIn > 0)
    .sort((a, b) => b.fanIn - a.fanIn || a.path.localeCompare(b.path));

  const zeroFanInAll = sortedByPath(result.files)
    .filter((file) => file.fanIn === 0)
    .sort((a, b) => b.fanOut - a.fanOut || a.path.localeCompare(b.path));

  const normalizedRoot = result.root.replace(/\\/g, '/').replace(/\/+$/, '');
  const name = normalizedRoot.slice(normalizedRoot.lastIndexOf('/') + 1) || normalizedRoot;

  return {
    name,
    framework: result.framework,
    fileCount: result.files.length,
    skippedCount: result.stats?.skipped ?? result.skipped?.length ?? 0,
    importCount: result.edges.length,
    unresolvedCount: result.coverage?.unresolved ?? 0,
    routeCount: result.routes ? result.routes.length : (result.framework === 'none'
      ? 0
      : result.files.filter((file) => file.category === 'route').length),
    mostDependedOn: ranked,
    totalDependedOnCount: dependedOnAll.length,
    dependedOn: dependedOnAll.slice(0, 10).map(summaryFile),
    unimported,
    importedByNothing: zeroFanInAll.slice(0, 10).map(summaryFile),
    totalImportedByNothingCount: zeroFanInAll.length,
    unidentifiedCount: result.files.filter((file) => file.category === null).length,
  };
}

function reference(file: FileNode, edge: Edge): FileReference {
  return { id: file.id, path: file.path, kind: edge.kind, typeOnly: edge.typeOnly };
}

export function fileDetail(result: AnalysisResult, fileId: string): FileDetail | null {
  const file = result.files.find((candidate) => candidate.id === fileId);
  if (!file) return null;
  const filesById = new Map(result.files.map((candidate) => [candidate.id, candidate]));
  const dependencies = result.edges
    .filter((edge) => edge.from === fileId)
    .map((edge) => {
      const target = filesById.get(edge.to);
      return target ? reference(target, edge) : null;
    })
    .filter((item): item is FileReference => item !== null)
    .sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  const dependents = result.edges
    .filter((edge) => edge.to === fileId)
    .map((edge) => {
      const source = filesById.get(edge.from);
      return source ? reference(source, edge) : null;
    })
    .filter((item): item is FileReference => item !== null)
    .sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));

  return {
    id: file.id,
    path: file.path,
    folder: file.folder,
    category: file.category,
    lines: file.lines,
    fanIn: file.fanIn,
    fanOut: file.fanOut,
    dependencies,
    dependents,
  };
}

export function folderDetail(node: FoldedNode, result?: AnalysisResult): FolderDetail {
  const files = result
    ? result.files.filter((file) => node.fileIds.includes(file.id))
    : [];
  const categories = node.categories ?? (() => {
    const categoryCounts = new Map<string, number>();
    for (const file of files) {
      const category = file.category ?? 'Unclassified';
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
    }
    return [...categoryCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, count]) => ({ category, count }));
  })();

  const typeCounts = new Map<string, number>();
  for (const file of files) {
    const type = getFileType(file.path);
    typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
  }
  const fileTypes = [...typeCounts.entries()]
    .sort(([aType, aCount], [bType, bCount]) => bCount - aCount || aType.localeCompare(bType))
    .map(([category, count]) => ({ category, count }));

  return {
    folder: node.folder,
    fileCount: node.fileCount,
    categories,
    fileTypes,
    fanIn: node.fanIn,
    fanOut: node.fanOut,
  };
}
