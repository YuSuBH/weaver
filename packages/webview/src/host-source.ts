import type { AnalysisResult, HostToWebviewMessage, WebviewToHostMessage } from '@depgraph/core';
import type { DataSource } from './data-source';

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

export class HostSource implements DataSource {
  private readonly vscode: VsCodeApi;
  private result: AnalysisResult | null = null;
  private readonly listeners = new Set<(result: AnalysisResult) => void>();
  private readonly revealListeners = new Set<(path: string) => void>();
  private readonly resultPromise: Promise<AnalysisResult>;
  private resolveResult!: (result: AnalysisResult) => void;

  constructor() {
    if (!window.acquireVsCodeApi) {
      throw new Error('VS Code API is not available');
    }
    this.vscode = window.acquireVsCodeApi();
    this.resultPromise = new Promise<AnalysisResult>((resolve) => {
      this.resolveResult = resolve;
    });
    window.addEventListener('message', (event: MessageEvent<HostToWebviewMessage>) => {
      if (event.data.type === 'init') {
        this.result = event.data.result;
        this.resolveResult(event.data.result);
        for (const listener of this.listeners) {
          listener(event.data.result);
        }
      } else if (event.data.type === 'revealFile') {
        for (const listener of this.revealListeners) listener(event.data.path);
      }
    });
    this.vscode.postMessage({ type: 'ready' });
  }

  getResult(): Promise<AnalysisResult> {
    return this.result ? Promise.resolve(this.result) : this.resultPromise;
  }

  onResult(listener: (result: AnalysisResult) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onRevealFile(listener: (path: string) => void): () => void {
    this.revealListeners.add(listener);
    return () => this.revealListeners.delete(listener);
  }

  openFile(path: string): void {
    this.vscode.postMessage({ type: 'openFile', path });
  }
}
