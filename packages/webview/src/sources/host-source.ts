import type { AnalysisResult, HostToWebviewMessage, WebviewToHostMessage } from '@depgraph/core';
import type { DataSource, WebviewPersistedState } from './data-source';

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void;
  getState(): WebviewPersistedState | undefined;
  setState(state: WebviewPersistedState): void;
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
  private readonly updateListeners = new Set<(result: AnalysisResult) => void>();
  private readonly foldTargetListeners = new Set<(foldTarget: number) => void>();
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
      } else if (event.data.type === 'update') {
        this.result = event.data.result;
        for (const listener of this.updateListeners) {
          listener(event.data.result);
        }
      } else if (event.data.type === 'setFoldTarget') {
        for (const listener of this.foldTargetListeners) {
          listener(event.data.foldTarget);
        }
      } else if (event.data.type === 'revealFile') {
        for (const listener of this.revealListeners) {
          listener(event.data.path);
        }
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

  onUpdate(listener: (result: AnalysisResult) => void): () => void {
    this.updateListeners.add(listener);
    return () => this.updateListeners.delete(listener);
  }

  onFoldTarget(listener: (foldTarget: number) => void): () => void {
    this.foldTargetListeners.add(listener);
    return () => this.foldTargetListeners.delete(listener);
  }

  onRevealFile(listener: (path: string) => void): () => void {
    this.revealListeners.add(listener);
    return () => this.revealListeners.delete(listener);
  }

  openFile(path: string): void {
    this.vscode.postMessage({ type: 'openFile', path });
  }

  getState(): WebviewPersistedState | undefined {
    try {
      return this.vscode.getState();
    } catch {
      return undefined;
    }
  }

  setState(state: WebviewPersistedState): void {
    try {
      this.vscode.setState(state);
    } catch {
      // ignore
    }
  }
}
