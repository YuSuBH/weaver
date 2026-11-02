import * as path from 'node:path';
import * as vscode from 'vscode';
import { getSettings } from './settings';

export class WorkspaceWatcher implements vscode.Disposable {
  private watchers: vscode.FileSystemWatcher[] = [];
  private debounceTimer: NodeJS.Timeout | null = null;
  private changedPaths = new Set<string>();
  private currentRoot: string | null = null;
  private onBatchChanged: (changedPaths: string[]) => void;

  constructor(onBatchChanged: (changedPaths: string[]) => void) {
    this.onBatchChanged = onBatchChanged;
  }

  public setRoot(root: string | null): void {
    this.currentRoot = root;
    this.stop();
    if (root) {
      this.start(root);
    }
  }

  private isIgnored(fsPath: string, root: string): boolean {
    const rel = path.relative(root, fsPath).replace(/\\/g, '/');
    if (rel.startsWith('..')) return true; // outside root

    const segments = rel.split('/');
    if (segments.includes('node_modules') || segments.includes('dist')) {
      return true;
    }

    const { extraIgnoreGlobs } = getSettings();
    for (const glob of extraIgnoreGlobs) {
      if (glob && rel.includes(glob)) {
        return true;
      }
    }

    return false;
  }

  private handleFileEvent(uri: vscode.Uri): void {
    if (!this.currentRoot) return;
    if (this.isIgnored(uri.fsPath, this.currentRoot)) return;

    const rel = path.relative(this.currentRoot, uri.fsPath).replace(/\\/g, '/');
    this.changedPaths.add(rel);

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.flush();
    }, 500);
  }

  private flush(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.changedPaths.size === 0) return;

    const paths = Array.from(this.changedPaths);
    this.changedPaths.clear();
    this.onBatchChanged(paths);
  }

  public start(root: string): void {
    this.stop();
    this.currentRoot = root;

    // Watch source and json files
    const sourcePattern = new vscode.RelativePattern(root, '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,json}');
    const watcher1 = vscode.workspace.createFileSystemWatcher(sourcePattern);
    watcher1.onDidChange((uri) => this.handleFileEvent(uri));
    watcher1.onDidCreate((uri) => this.handleFileEvent(uri));
    watcher1.onDidDelete((uri) => this.handleFileEvent(uri));

    // Watch .gitignore
    const gitignorePattern = new vscode.RelativePattern(root, '**/.gitignore');
    const watcher2 = vscode.workspace.createFileSystemWatcher(gitignorePattern);
    watcher2.onDidChange((uri) => this.handleFileEvent(uri));
    watcher2.onDidCreate((uri) => this.handleFileEvent(uri));
    watcher2.onDidDelete((uri) => this.handleFileEvent(uri));

    this.watchers.push(watcher1, watcher2);
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.changedPaths.clear();
    for (const w of this.watchers) {
      w.dispose();
    }
    this.watchers = [];
  }

  public dispose(): void {
    this.stop();
  }
}

