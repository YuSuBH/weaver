import * as fs from 'node:fs';
import * as path from 'node:path';
import { analyze, type AnalysisResult } from '@depgraph/core';
import { formatHumanReport } from '../report.js';
import { stableStringify } from '../json.js';

export interface AnalyzeCommandOptions {
  out?: string;
  json?: boolean;
}

/**
 * Executes the `depgraph analyze` command.
 *
 * Returns exit code 0 on success, 1 on error.
 */
export function analyzeCommand(dir: string, options: AnalyzeCommandOptions = {}): number {
  if (!dir || typeof dir !== 'string') {
    console.error('Error: Missing required argument <dir>');
    return 1;
  }

  if (!fs.existsSync(dir)) {
    console.error(`Error: Directory not found: "${dir}"`);
    return 1;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch (err) {
    console.error(`Error: Cannot read directory "${dir}": ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  if (!stat.isDirectory()) {
    console.error(`Error: Path is not a directory: "${dir}"`);
    return 1;
  }

  let result: AnalysisResult;
  try {
    result = analyze(dir);
  } catch (err) {
    console.error(`Error during analysis of "${dir}": ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  const jsonString = stableStringify(result, 2) + '\n';

  if (options.out) {
    try {
      const outDir = path.dirname(options.out);
      if (outDir && !fs.existsSync(outDir)) {
        fs.mkdirSync(outDir, { recursive: true });
      }
      fs.writeFileSync(options.out, jsonString, 'utf8');
    } catch (err) {
      console.error(`Error writing output to "${options.out}": ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
  }

  if (options.json) {
    process.stdout.write(jsonString);
  } else {
    console.log(formatHumanReport(result));
  }

  return 0;
}
