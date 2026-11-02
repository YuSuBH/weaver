import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import * as vscode from 'vscode';
import type { AnalysisResult } from '@depgraph/core';
import type { WorkerRequest, WorkerResponse } from './worker';

export interface WorkerProgress {
  phase: string;
  processed?: number;
  total?: number;
}

export class AnalysisWorkerClient {
  private worker: Worker | null = null;
  private readonly workerPath: string;
  private nextId = 1;
  private activeJobs = new Map<
    string,
    {
      resolve: (result: AnalysisResult) => void;
      reject: (err: Error) => void;
      onProgress?: (progress: WorkerProgress) => void;
    }
  >();

  constructor(extensionPath: string) {
    this.workerPath = path.join(extensionPath, 'dist', 'worker.js');
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(this.workerPath);
      this.worker.on('message', (res: WorkerResponse) => {
        const job = this.activeJobs.get(res.id);
        if (!job) return;

        if (res.type === 'progress') {
          job.onProgress?.({
            phase: res.phase,
            processed: res.processed,
            total: res.total,
          });
        } else if (res.type === 'done') {
          this.activeJobs.delete(res.id);
          job.resolve(res.result);
        } else if (res.type === 'error') {
          this.activeJobs.delete(res.id);
          job.reject(new Error(res.error));
        }
      });

      this.worker.on('error', (err) => {
        for (const [id, job] of this.activeJobs) {
          job.reject(err);
        }
        this.activeJobs.clear();
        this.dispose();
      });

      this.worker.on('exit', (code) => {
        if (code !== 0 && this.activeJobs.size > 0) {
          const err = new Error(`Worker exited with code ${code}`);
          for (const [id, job] of this.activeJobs) {
            job.reject(err);
          }
          this.activeJobs.clear();
        }
        this.worker = null;
      });
    }
    return this.worker;
  }

  public runAnalyze(
    rootDir: string,
    options: {
      maxFileBytes?: number;
      onProgress?: (progress: WorkerProgress) => void;
      cancellationToken?: vscode.CancellationToken;
    } = {},
  ): Promise<AnalysisResult> {
    const id = String(this.nextId++);
    const worker = this.ensureWorker();

    return new Promise<AnalysisResult>((resolve, reject) => {
      let isSettled = false;

      const safeResolve = (res: AnalysisResult) => {
        if (isSettled) return;
        isSettled = true;
        resolve(res);
      };

      const safeReject = (err: Error) => {
        if (isSettled) return;
        isSettled = true;
        reject(err);
      };

      this.activeJobs.set(id, {
        resolve: safeResolve,
        reject: safeReject,
        onProgress: options.onProgress,
      });

      if (options.cancellationToken) {
        options.cancellationToken.onCancellationRequested(() => {
          if (isSettled) return;
          this.activeJobs.delete(id);
          this.terminateCurrent();
          safeReject(new vscode.CancellationError());
        });
      }

      const req: WorkerRequest = {
        type: 'analyze',
        id,
        rootDir,
        maxFileBytes: options.maxFileBytes,
      };
      worker.postMessage(req);
    });
  }

  public runAnalyzeIncremental(
    rootDir: string,
    previous: AnalysisResult,
    changedPaths: string[],
    options: {
      maxFileBytes?: number;
      onProgress?: (progress: WorkerProgress) => void;
      cancellationToken?: vscode.CancellationToken;
    } = {},
  ): Promise<AnalysisResult> {
    const id = String(this.nextId++);
    const worker = this.ensureWorker();

    return new Promise<AnalysisResult>((resolve, reject) => {
      let isSettled = false;

      const safeResolve = (res: AnalysisResult) => {
        if (isSettled) return;
        isSettled = true;
        resolve(res);
      };

      const safeReject = (err: Error) => {
        if (isSettled) return;
        isSettled = true;
        reject(err);
      };

      this.activeJobs.set(id, {
        resolve: safeResolve,
        reject: safeReject,
        onProgress: options.onProgress,
      });

      if (options.cancellationToken) {
        options.cancellationToken.onCancellationRequested(() => {
          if (isSettled) return;
          this.activeJobs.delete(id);
          this.terminateCurrent();
          safeReject(new vscode.CancellationError());
        });
      }

      const req: WorkerRequest = {
        type: 'analyzeIncremental',
        id,
        rootDir,
        previous,
        changedPaths,
        maxFileBytes: options.maxFileBytes,
      };
      worker.postMessage(req);
    });
  }

  public terminateCurrent(): void {
    if (this.worker) {
      void this.worker.terminate();
      this.worker = null;
    }
  }

  public dispose(): void {
    this.terminateCurrent();
  }
}

