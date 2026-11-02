import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { analyze, type AnalysisResult, type WebviewToHostMessage } from '@depgraph/core';

let panel: vscode.WebviewPanel | undefined;
let currentRoot: string | undefined;
let currentResult: AnalysisResult | undefined;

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

function showPanel(context: vscode.ExtensionContext, result: AnalysisResult): void {
  currentResult = result;
  if (panel) {
    panel.reveal(vscode.ViewColumn.Active);
    panel.webview.html = webviewHtml(context, panel.webview);
    void panel.webview.postMessage({ type: 'init', result: currentResult });
  } else {
    const webviewRoot = vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview');
    panel = vscode.window.createWebviewPanel('depgraph', 'Dependency Graph', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [webviewRoot],
    });
    panel.onDidDispose(() => {
      panel = undefined;
    }, undefined, context.subscriptions);
    panel.webview.onDidReceiveMessage(
      async (message: WebviewToHostMessage | { type: 'error'; error: string }) => {
        if (message.type === 'ready') {
          if (currentResult) {
            await panel?.webview.postMessage({ type: 'init', result: currentResult });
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
    panel.webview.html = webviewHtml(context, panel.webview);
  }
}

async function analyzeAndShow(context: vscode.ExtensionContext, contextUri?: vscode.Uri): Promise<void> {
  const root = await chooseRoot(contextUri);
  if (!root) return;
  currentRoot = root;
  try {
    const result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Analyzing dependency graph', cancellable: false },
      async (progress) => {
        progress.report({ message: 'Scanning workspace…' });
        return analyze(root);
      },
    );
    showPanel(context, result);
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Dependency graph analysis failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.text = 'Dep Graph';
  status.command = 'depgraph.show';
  status.tooltip = 'Show Dependency Graph';
  status.show();
  context.subscriptions.push(
    status,
    vscode.commands.registerCommand('depgraph.show', (uri?: vscode.Uri) => analyzeAndShow(context, uri)),
    vscode.commands.registerCommand('depgraph.showHere', (uri?: vscode.Uri) => analyzeAndShow(context, uri)),
    vscode.commands.registerCommand('depgraph.refresh', () =>
      analyzeAndShow(context, currentRoot ? vscode.Uri.file(currentRoot) : undefined),
    ),
    vscode.window.onDidChangeActiveTextEditor(revealActiveEditor),
  );
}

export function deactivate(): void {
  panel?.dispose();
}
