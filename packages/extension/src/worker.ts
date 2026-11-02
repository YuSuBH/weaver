/**
 * Worker thread script for running depgraph analysis.
 * Bundled separately by esbuild into dist/worker.js.
 */

import { parentPort } from 'node:worker_threads';
import {
  analyze,
  analyzeIncremental,
  type AnalysisResult,
  type ProgressReport,
} from '@depgraph/core';

export type WorkerRequest =
  | { type: 'analyze'; id: string; rootDir: string; maxFileBytes?: number }
  | {
      type: 'analyzeIncremental';
      id: string;
      rootDir: string;
      previous: AnalysisResult;
      changedPaths: string[];
      maxFileBytes?: number;
    };

export type WorkerResponse =
  | {
      type: 'progress';
      id: string;
      phase: string;
      processed?: number;
      total?: number;
    }
  | { type: 'done'; id: string; result: AnalysisResult }
  | { type: 'error'; id: string; error: string };

if (parentPort) {
  const port = parentPort;
  port.on('message', (req: WorkerRequest) => {
    try {
      if (req.type === 'analyze') {
        const result = analyze(req.rootDir, {
          onProgress: (p: ProgressReport) => {
            port.postMessage({
              type: 'progress',
              id: req.id,
              phase: p.phase,
              processed: p.processed,
              total: p.total,
            });
          },
        });
        port.postMessage({ type: 'done', id: req.id, result });
      } else if (req.type === 'analyzeIncremental') {
        const result = analyzeIncremental(
          req.rootDir,
          req.previous,
          req.changedPaths,
          {
            maxFileBytes: req.maxFileBytes,
            onProgress: (p: ProgressReport) => {
              port.postMessage({
                type: 'progress',
                id: req.id,
                phase: p.phase,
                processed: p.processed,
                total: p.total,
              });
            },
          },
        );
        port.postMessage({ type: 'done', id: req.id, result });
      }
    } catch (err) {
      port.postMessage({
        type: 'error',
        id: req.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
