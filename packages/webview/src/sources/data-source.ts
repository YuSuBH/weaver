import type { AnalysisResult } from '@depgraph/core';

export interface WebviewPersistedState {
  expanded: string[];
  selection: string | null;
  activeTab: 'structure' | 'explanation';
  activeCategory: string | null;
  foldTarget?: number;
}

/**
 * DataSource abstraction – the app depends only on this interface.
 * Two implementations: FixtureSource (dev harness) and HostSource (VS Code postMessage).
 */
export interface DataSource {
  getResult(): Promise<AnalysisResult>;
  onResult?(listener: (result: AnalysisResult) => void): () => void;
  onUpdate?(listener: (result: AnalysisResult) => void): () => void;
  onFoldTarget?(listener: (foldTarget: number) => void): () => void;
  onRevealFile?(listener: (path: string) => void): () => void;
  openFile?(path: string): void;
  getState?(): WebviewPersistedState | undefined;
  setState?(state: WebviewPersistedState): void;
}
