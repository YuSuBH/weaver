import type { AnalysisResult } from './contract.js';

export type HostToWebviewMessage =
  | { type: 'init'; result: AnalysisResult }
  | { type: 'progress'; message: string; increment?: number }
  | { type: 'revealFile'; path: string };

export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'openFile'; path: string };
