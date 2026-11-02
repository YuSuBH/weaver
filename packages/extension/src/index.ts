import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { AnalysisResult, WebviewToHostMessage } from '@depgraph/core';
import { AnalysisWorkerClient, type WorkerProgress } from './worker-host';
import { CacheManager } from './cache';
import { WorkspaceWatcher } from './watcher';
import { getSettings } from './settings';
import { DepgraphPanelSerializer } from './serializer';

let panel: vscode.WebviewPanel | undefined;
let currentRoot: string | undefined;
let currentResult: AnalysisResult | undefined;
let workerClient: AnalysisWorkerClient | undefined;
let cacheManager: CacheManager | undefined;
let watcher: WorkspaceWatcher | undefined;

function nonce(): string {
  return randomBytes(16).toString('base64');
}

async function chooseRoot(contextUri?: vscode.Uri): Promise<string | undefined> {
  if (contextUri) {
    const stat = await fs.promises.stat(contextUri.fsPath).catch(() => undefined);
    if (stat?.isDirectory()) return contextUri.fsPath;
  }
  const roots = vscode.workspace.workspaceFolders ?? [];
  if (roots.length === 0) {
    void vscode.window.showWarningMessage('Open a workspace folder to analyze it.');
    return undefined;
  }
  if (roots.length === 1) return roots[0].uri.fsPath;
  const picked = await vscode.window.showQuickPick(
    roots.map((root) => ({ label: root.name, description: root.uri.fsPath, root })),
    { placeHolder: 'Choose a workspace folder to analyze' },
  );
  return picked?.root.uri.fsPath;
}

function webviewHtml(context: vscode.ExtensionContext, webview: vscode.Webview): string {
  const webviewRoot = path.join(context.extensionPath, 'dist', 'webview');
  const html = fs.readFileSync(path.join(webviewRoot, 'index.html'), 'utf8');
  const resourceUri = (resourcePath: string): string => {
    const segments = resourcePath.split(/[/\\]+/).filter(Boolean);
    const fileUri = vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview', ...segments);
    return webview.asWebviewUri(fileUri).toString();
  };
  const scriptNonce = nonce();
  const withResources = html
    .replace(/(src|href)="\.\/([^"]+)"/g, (_match, attribute: string, resourcePath: string) =>
      `${attribute}="${resourceUri(resourcePath)}"`,
    )
    .replace(/<script\b(?![^>]*\bnonce=)/g, `<script nonce="${scriptNonce}"`);
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${scriptNonce}' ${webview.cspSource}`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `img-src ${webview.cspSource} data:`,
    `font-src ${webview.cspSource}`,
    `worker-src ${webview.cspSource} blob:`,
    `connect-src ${webview.cspSource} data:`,
  ].join('; ');
  return withResources.replace(
    '<head>',
    `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`,
  );
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

async function openFile(root: string, relativePath: string): Promise<void> {
  const candidate = path.resolve(root, relativePath);
  if (!isWithinRoot(path.resolve(root), candidate)) {
    void vscode.window.showErrorMessage('Cannot open a file outside the analyzed workspace folder.');
    return;
  }
  try {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(candidate));
    await vscode.window.showTextDocument(document);
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Could not open "${relativePath}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function revealActiveEditor(): void {
  if (!panel || !currentRoot || !currentResult) return;
  const document = vscode.window.activeTextEditor?.document;
  if (!document) return;
  const relativePath = path.relative(currentRoot, document.uri.fsPath).split(path.sep).join('/');
  if (currentResult.files.some((file) => file.path === relativePath)) {
    void panel.webview.postMessage({ type: 'revealFile', path: relativePath });
  }
}

function setupPanelListeners(context: vscode.ExtensionContext, webviewPanel: vscode.WebviewPanel): void {
  webviewPanel.onDidDispose(() => {
    if (panel === webviewPanel) {
      panel = undefined;
    }
  }, undefined, context.subscriptions);

  webviewPanel.webview.onDidReceiveMessage(
    async (message: WebviewToHostMessage | { type: 'error'; error: string }) => {
      if (message.type === 'ready') {
        if (currentResult) {
          const settings = getSettings();
          await webviewPanel.webview.postMessage({ type: 'init', result: currentResult });
          await webviewPanel.webview.postMessage({ type: 'setFoldTarget', foldTarget: settings.foldTarget });
        }
      } else if (message.type === 'openFile' && currentRoot) {
        await openFile(currentRoot, message.path);
      } else if (message.type === 'error') {
        void vscode.window.showErrorMessage(`Webview error: ${message.error}`);
      }
    },
    undefined,
    context.subscriptions,
  );
}

function showPanel(context: vscode.ExtensionContext, result: AnalysisResult): void {
  currentResult = result;
  const settings = getSettings();

  if (panel) {
    panel.reveal(vscode.ViewColumn.Active);
    panel.webview.html = webviewHtml(context, panel.webview);
    void panel.webview.postMessage({ type: 'init', result: currentResult });
    void panel.webview.postMessage({ type: 'setFoldTarget', foldTarget: settings.foldTarget });
  } else {
    const webviewRoot = vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview');
    // Notice: retainContextWhenHidden is intentionally FALSE to be retainContextWhenHidden-free
    panel = vscode.window.createWebviewPanel('depgraph', 'Dependency Graph', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: false,
      localResourceRoots: [webviewRoot],
    });

    setupPanelListeners(context, panel);
    panel.webview.html = webviewHtml(context, panel.webview);
  }
}

async function runBackgroundAnalysis(root: string): Promise<void> {
  if (!workerClient || !cacheManager) return;
  const settings = getSettings();
  try {
    const newResult = await workerClient.runAnalyze(root, {
      maxFileBytes: settings.maxFileBytes,
    });
    currentResult = newResult;
    cacheManager.set(root, newResult);
    if (panel) {
      await panel.webview.postMessage({ type: 'update', result: newResult });
    }
  } catch {
    // Background refresh silently ignores cancellation/errors
  }
}

async function analyzeAndShow(context: vscode.ExtensionContext, contextUri?: vscode.Uri): Promise<void> {
  const root = await chooseRoot(contextUri);
  if (!root) return;
  currentRoot = root;

  if (watcher) {
    watcher.setRoot(root);
  }

  // Check cache first
  const cached = cacheManager?.get(root);
  if (cached) {
    // Show cached result immediately
    showPanel(context, cached);
    // Refresh quietly in the background
    void runBackgroundAnalysis(root);
    return;
  }

  // Cold analysis with progress notification and cancellation support
  const settings = getSettings();
  try {
    const result = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Analyzing dependency graph',
        cancellable: true,
      },
      async (progress, token) => {
        progress.report({ message: 'Starting worker…' });
        return workerClient!.runAnalyze(root, {
          maxFileBytes: settings.maxFileBytes,
          cancellationToken: token,
          onProgress: (p: WorkerProgress) => {
            const msg = p.total !== undefined && p.processed !== undefined
              ? `${p.phase} (${p.processed}/${p.total})`
              : p.phase;
            progress.report({ message: msg });
          },
        });
      },
    );

    cacheManager?.set(root, result);
    showPanel(context, result);
  } catch (error) {
    if (error instanceof vscode.CancellationError) {
      // User cancelled
      return;
    }
    void vscode.window.showErrorMessage(
      `Dependency graph analysis failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function activate(context: vscode.ExtensionContext): void {
  workerClient = new AnalysisWorkerClient(context.extensionPath);
  cacheManager = new CacheManager(context);

  watcher = new WorkspaceWatcher(async (changedPaths) => {
    if (!currentRoot || !currentResult || !workerClient) return;
    const settings = getSettings();
    try {
      const newResult = await workerClient.runAnalyzeIncremental(
        currentRoot,
        currentResult,
        changedPaths,
        { maxFileBytes: settings.maxFileBytes },
      );
      currentResult = newResult;
      cacheManager?.set(currentRoot, newResult);
      if (panel) {
        await panel.webview.postMessage({ type: 'update', result: newResult });
      }
    } catch (err) {
      console.error('[depgraph watcher] incremental update failed:', err);
    }
  });

  const serializer = new DepgraphPanelSerializer({
    restoreWebviewPanel: async (webviewPanel) => {
      panel = webviewPanel;
      setupPanelListeners(context, panel);
      panel.webview.html = webviewHtml(context, panel.webview);

      const roots = vscode.workspace.workspaceFolders ?? [];
      const root = roots.length > 0 ? roots[0].uri.fsPath : undefined;
      if (root) {
        currentRoot = root;
        watcher?.setRoot(root);
        const cached = cacheManager?.get(root);
        if (cached) {
          currentResult = cached;
          await panel.webview.postMessage({ type: 'init', result: cached });
          void runBackgroundAnalysis(root);
        } else {
          void analyzeAndShow(context, vscode.Uri.file(root));
        }
      }
    },
  });

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.text = 'Dep Graph';
  status.command = 'depgraph.show';
  status.tooltip = 'Show Dependency Graph';
  status.show();

  context.subscriptions.push(
    status,
    watcher,
    vscode.window.registerWebviewPanelSerializer('depgraph', serializer),
    vscode.commands.registerCommand('depgraph.show', (uri?: vscode.Uri) => analyzeAndShow(context, uri)),
    vscode.commands.registerCommand('depgraph.showHere', (uri?: vscode.Uri) => analyzeAndShow(context, uri)),
    vscode.commands.registerCommand('depgraph.refresh', () =>
      analyzeAndShow(context, currentRoot ? vscode.Uri.file(currentRoot) : undefined),
    ),
    vscode.commands.registerCommand('depgraph.clearCache', () => {
      cacheManager?.clear();
      void vscode.window.showInformationMessage('Dependency graph cache cleared.');
    }),
    vscode.window.onDidChangeActiveTextEditor(revealActiveEditor),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('depgraph.foldTarget')) {
        const { foldTarget } = getSettings();
        if (panel) {
          void panel.webview.postMessage({ type: 'setFoldTarget', foldTarget });
        }
      } else if (
        e.affectsConfiguration('depgraph.maxFileSizeKB') ||
        e.affectsConfiguration('depgraph.extraIgnoreGlobs')
      ) {
        if (currentRoot) {
          void analyzeAndShow(context, vscode.Uri.file(currentRoot));
        }
      }
    }),
  );
}

export function deactivate(): void {
  panel?.dispose();
  watcher?.dispose();
  workerClient?.dispose();
}
