import type { AnalysisResult } from './contract.js';

export type HostToWebviewMessage =
  | { type: 'init'; result: AnalysisResult }
  | { type: 'update'; result: AnalysisResult }
  | { type: 'progress'; message: string; increment?: number }
  | { type: 'revealFile'; path: string }
  | { type: 'setFoldTarget'; foldTarget: number };

export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'openFile'; path: string };
