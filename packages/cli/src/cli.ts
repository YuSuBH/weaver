import { analyzeCommand } from './commands/analyze.js';
import { verifyCommand } from './commands/verify.js';

export function printHelp(): void {
  console.log(`depgraph - JavaScript/TypeScript Project Dependency Graph Analyzer

Usage:
  depgraph analyze <dir> [--out result.json] [--json]
  depgraph verify <result.json>

Commands:
  analyze <dir>          Analyze a project directory and produce graph results
  verify <result.json>   Validate AnalysisResult JSON file and print counts

Options:
  --out <file>           Write AnalysisResult JSON to file (2-space indent, stable key order)
  --json                 Print JSON to stdout instead of the human report
  -h, --help             Show help
`);
}

/**
 * Entry point for CLI argument dispatching.
 *
 * @param argv Command line arguments (without node executable and script name)
 * @returns Exit code (0 for success, 1 for failure)
 */
export function runCli(argv: string[]): number {
  if (argv.length === 0) {
    console.error('Error: No command specified.\n');
    printHelp();
    return 1;
  }

  const [command, ...rest] = argv;

  if (command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    return 0;
  }

  if (command === 'analyze') {
    let dir: string | undefined;
    let out: string | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i];
      if (arg === '--json') {
        json = true;
      } else if (arg === '--out') {
        i++;
        if (i >= rest.length || rest[i].startsWith('-')) {
          console.error('Error: Option --out requires a file path argument');
          return 1;
        }
        out = rest[i];
      } else if (arg.startsWith('--out=')) {
        out = arg.slice('--out='.length);
        if (!out) {
          console.error('Error: Option --out requires a file path argument');
          return 1;
        }
      } else if (arg === '-h' || arg === '--help') {
        printHelp();
        return 0;
      } else if (arg.startsWith('-')) {
        console.error(`Error: Unknown option "${arg}"`);
        return 1;
      } else {
        if (dir === undefined) {
          dir = arg;
        } else {
          console.error(`Error: Unexpected argument "${arg}"`);
          return 1;
        }
      }
    }

    if (!dir) {
      console.error('Error: Missing required argument <dir> for "analyze"');
      return 1;
    }

    return analyzeCommand(dir, { out, json });
  }

  if (command === 'verify') {
    let file: string | undefined;

    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i];
      if (arg === '-h' || arg === '--help') {
        printHelp();
        return 0;
      } else if (arg.startsWith('-')) {
        console.error(`Error: Unknown option "${arg}"`);
        return 1;
      } else {
        if (file === undefined) {
          file = arg;
        } else {
          console.error(`Error: Unexpected argument "${arg}"`);
          return 1;
        }
      }
    }

    if (!file) {
      console.error('Error: Missing required argument <result.json> for "verify"');
      return 1;
    }

    return verifyCommand(file);
  }

  console.error(`Error: Unknown command "${command}"\n`);
  printHelp();
  return 1;
}
