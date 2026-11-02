import * as vscode from 'vscode';

export interface ExtensionSettings {
  maxFileSizeKB: number;
  maxFileBytes: number;
  extraIgnoreGlobs: string[];
  foldTarget: number;
}

export function getSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration('depgraph');
  const maxFileSizeKB = config.get<number>('maxFileSizeKB', 1024);
  const extraIgnoreGlobs = config.get<string[]>('extraIgnoreGlobs', []);
  const rawFoldTarget = config.get<number>('foldTarget', 24);
  const foldTarget = Math.max(8, Math.min(60, rawFoldTarget));

  return {
    maxFileSizeKB,
    maxFileBytes: maxFileSizeKB * 1024,
    extraIgnoreGlobs,
    foldTarget,
  };
}

