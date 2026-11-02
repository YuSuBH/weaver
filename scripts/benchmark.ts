/**
 * Benchmark script for depgraph Phase 8.
 *
 * Generates a synthetic repository of 5,000 files, then measures:
 * 1. Cold analysis time (full analyze)
 * 2. Cached load time (reading and parsing serialized AnalysisResult)
 * 3. Incremental analysis time after a single file edit
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  analyze,
  analyzeIncremental,
  parseAnalysisResult,
  type AnalysisResult,
} from '../packages/core/src/index.js';

const TOTAL_FILES = 5000;
const DIRS_COUNT = 50;
const FILES_PER_DIR = TOTAL_FILES / DIRS_COUNT; // 100

function formatMs(ms: number): string {
  return `${ms.toFixed(1)} ms (${(ms / 1000).toFixed(2)} s)`;
}

function generateSyntheticRepo(targetDir: string): void {
  console.log(`Generating synthetic repository with ${TOTAL_FILES} files in ${targetDir}…`);
  const start = performance.now();

  fs.mkdirSync(targetDir, { recursive: true });

  // package.json & tsconfig.json
  fs.writeFileSync(
    path.join(targetDir, 'package.json'),
    JSON.stringify({ name: 'synthetic-benchmark-repo', version: '1.0.0' }, null, 2),
    'utf8',
  );

  fs.writeFileSync(
    path.join(targetDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
      },
    }, null, 2),
    'utf8',
  );

  for (let d = 0; d < DIRS_COUNT; d++) {
    const dirRel = `src/pkg_${d}`;
    const dirAbs = path.join(targetDir, dirRel);
    fs.mkdirSync(dirAbs, { recursive: true });

    for (let f = 0; f < FILES_PER_DIR; f++) {
      const fileName = `file_${f}.ts`;
      const fileAbs = path.join(dirAbs, fileName);

      // Sibling import if f > 0
      const imports: string[] = [];
      if (f > 0) {
        imports.push(`import { fn_${f - 1} } from './file_${f - 1}.js';`);
      }
      // Cross-directory import if d > 0 and f === 0
      if (d > 0 && f === 0) {
        imports.push(`import { fn_0 } from '../pkg_${d - 1}/file_0.js';`);
      }
      // External import
      if (f % 10 === 0) {
        imports.push("import React from 'react';");
      }

      const content = [
        ...imports,
        `export function fn_${f}() {`,
        `  return 'value_${d}_${f}';`,
        `}`,
      ].join('\n');

      fs.writeFileSync(fileAbs, content, 'utf8');
    }
  }

  const duration = performance.now() - start;
  console.log(`Generated ${TOTAL_FILES} files in ${formatMs(duration)}.\n`);
}

async function runBenchmark(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-benchmark-'));

  try {
    generateSyntheticRepo(tmpDir);

    console.log('='.repeat(60));
    console.log('BENCHMARK: 5,000 SYNTHETIC FILES TIMING');
    console.log('='.repeat(60));

    // ── 1. Cold analysis ──────────────────────────────────────────────────
    console.log('1. Cold analysis (full analyze())…');
    const t0Cold = performance.now();
    const coldResult = analyze(tmpDir);
    const t1Cold = performance.now();
    const coldTime = t1Cold - t0Cold;

    console.log(`   Cold analysis time:        ${formatMs(coldTime)}`);
    console.log(`   Files analyzed:            ${coldResult.files.length}`);
    console.log(`   Internal edges discovered: ${coldResult.edges.length}`);
    console.log(`   Unresolved imports:        ${coldResult.coverage.unresolved}`);
    console.log();

    // ── 2. Cached load ────────────────────────────────────────────────────
    console.log('2. Cached load (read from disk & parse AnalysisResult)…');
    const cacheFile = path.join(tmpDir, 'cache.json');
    fs.writeFileSync(cacheFile, JSON.stringify(coldResult), 'utf8');

    const t0Cache = performance.now();
    const cacheRaw = fs.readFileSync(cacheFile, 'utf8');
    const parsedJson = JSON.parse(cacheRaw);
    const cachedResult = parseAnalysisResult(parsedJson);
    const t1Cache = performance.now();
    const cacheTime = t1Cache - t0Cache;

    console.log(`   Cached load time:          ${formatMs(cacheTime)}`);
    console.log(`   Cached files:              ${cachedResult.files.length}`);
    console.log(`   Speedup vs cold:           ${(coldTime / cacheTime).toFixed(1)}x faster`);
    console.log();

    // ── 3. Incremental analysis after one edit ─────────────────────────────
    console.log('3. Incremental analysis after editing one file…');
    const editFileRel = 'src/pkg_0/file_0.ts';
    const editFileAbs = path.join(tmpDir, editFileRel);

    // Edit file_0.ts: add an import of file_99 in the same directory
    const existingContent = fs.readFileSync(editFileAbs, 'utf8');
    const updatedContent = `import { fn_99 } from './file_99.js';\n${existingContent}\nexport const edited = true;\n`;
    fs.writeFileSync(editFileAbs, updatedContent, 'utf8');

    const t0Inc = performance.now();
    const incResult = analyzeIncremental(tmpDir, coldResult, [editFileRel]);
    const t1Inc = performance.now();
    const incTime = t1Inc - t0Inc;

    console.log(`   Incremental analysis time: ${formatMs(incTime)}`);
    console.log(`   Speedup vs cold:           ${(coldTime / incTime).toFixed(1)}x faster`);
    console.log(`   Edges after edit:          ${incResult.edges.length} (was ${coldResult.edges.length})`);

    // Verify the edit was captured
    const editedNode = incResult.files.find((f) => f.path === editFileRel);
    console.log(`   Edited file fanOut:        ${editedNode?.fanOut} (was ${coldResult.files.find((f) => f.path === editFileRel)?.fanOut})`);
    console.log();

    console.log('='.repeat(60));
    console.log('SUMMARY');
    console.log(`  Cold analysis:        ${formatMs(coldTime)}`);
    console.log(`  Cached load:          ${formatMs(cacheTime)}`);
    console.log(`  Incremental (1 edit): ${formatMs(incTime)}`);
    console.log('='.repeat(60));
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

void runBenchmark();

