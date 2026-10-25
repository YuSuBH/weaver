import type { AnalysisResult } from '@depgraph/core';

/**
 * DataSource abstraction – the app depends only on this interface.
 * Two implementations: FixtureSource (dev harness) and HostSource (VS Code postMessage, later).
 */
export interface DataSource {
  getResult(): Promise<AnalysisResult>;
}
