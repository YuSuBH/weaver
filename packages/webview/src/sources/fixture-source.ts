import type { AnalysisResult } from '@depgraph/core';
import type { DataSource, WebviewPersistedState } from './data-source';
import fixture from '../../fixtures/big-repo.json';

/**
 * FixtureSource – loads the fixture JSON at import time (bundled by Vite).
 * Used in the dev harness; never shipped to production.
 */
export class FixtureSource implements DataSource {
  private persistedState?: WebviewPersistedState;

  async getResult(): Promise<AnalysisResult> {
    return fixture as AnalysisResult;
  }

  openFile(path: string): void {
    console.info(`[depgraph] openFile: ${path}`);
  }

  getState(): WebviewPersistedState | undefined {
    return this.persistedState;
  }

  setState(state: WebviewPersistedState): void {
    this.persistedState = state;
  }
}
