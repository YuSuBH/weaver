import type { AnalysisResult } from '@depgraph/core';
import type { DataSource } from './data-source.ts';
import fixture from '../fixtures/big-repo.json';

/**
 * FixtureSource – loads the fixture JSON at import time (bundled by Vite).
 * Used in the dev harness; never shipped to production.
 */
export class FixtureSource implements DataSource {
  async getResult(): Promise<AnalysisResult> {
    return fixture as AnalysisResult;
  }
}
