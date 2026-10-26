import type { AnalysisResult } from '@depgraph/core';

/**
 * DataSource abstraction – the app depends only on this interface.
 * Two implementations: FixtureSource (dev harness) and HostSource (VS Code postMessage).
 */
export interface DataSource {
  getResult(): Promise<AnalysisResult>;
  onResult?(listener: (result: AnalysisResult) => void): () => void;
  onRevealFile?(listener: (path: string) => void): () => void;
  openFile?(path: string): void;
}
