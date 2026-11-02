import * as vscode from 'vscode';

export interface PanelRestoreHandler {
  restoreWebviewPanel(panel: vscode.WebviewPanel, state: unknown): Promise<void>;
}

export class DepgraphPanelSerializer implements vscode.WebviewPanelSerializer {
  private handler: PanelRestoreHandler;

  constructor(handler: PanelRestoreHandler) {
    this.handler = handler;
  }

  async deserializeWebviewPanel(
    webviewPanel: vscode.WebviewPanel,
    state: unknown,
  ): Promise<void> {
    await this.handler.restoreWebviewPanel(webviewPanel, state);
  }
}

