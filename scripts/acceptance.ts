import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as assert from 'node:assert';
import {
  analyze,
  parseAnalysisResult,
  parseImports,
  resolveImport,
  buildResolverContext,
  walkRepository,
  type AnalysisResult,
} from '@depgraph/core';
import { stableStringify } from '../packages/cli/src/json.js';

/**
 * Acceptance test suite for depgraph.
 *
 * Runs checks a through e on the specified target directory.
 */
function runAcceptance(targetDir: string): boolean {
  console.log(`Running depgraph acceptance checks on: ${targetDir}\n`);

  if (!fs.existsSync(targetDir)) {
    console.error(`Error: Directory not found: "${targetDir}"`);
    return false;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(targetDir);
  } catch (err) {
    console.error(`Error: Cannot read directory "${targetDir}": ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }

  if (!stat.isDirectory()) {
    console.error(`Error: Path is not a directory: "${targetDir}"`);
    return false;
  }

  let allPassed = true;
  let result: AnalysisResult;
  try {
    result = analyze(targetDir);
  } catch (err) {
    console.error(`Error analyzing "${targetDir}": ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }

  // ---------------------------------------------------------------------------
  // Check a: found = parsed + skipped, and every skip has a non-empty reason
  // ---------------------------------------------------------------------------
  const mathValid = result.stats.found === result.stats.parsed + result.stats.skipped;
  const parsedValid = result.stats.parsed === result.files.length;
  const skippedValid = result.stats.skipped === result.skipped.length;
  const skipsHaveReason = result.skipped.every(
    (s) => typeof s.reason === 'string' && s.reason.trim().length > 0,
  );
  const passA = mathValid && parsedValid && skippedValid && skipsHaveReason;

  if (passA) {
    console.log(
      `[PASS] Check a: found = parsed + skipped (${result.stats.found} = ${result.stats.parsed} + ${result.stats.skipped}), and all ${result.skipped.length} skip entries have non-empty reasons.`,
    );
  } else {
    allPassed = false;
    console.log(
      `[FAIL] Check a: math or reason check failed (found=${result.stats.found}, parsed=${result.stats.parsed}, skipped=${result.stats.skipped}, filesCount=${result.files.length}, skipsHaveReason=${skipsHaveReason})`,
    );
  }

  // ---------------------------------------------------------------------------
  // Check b: every file has a non-empty 'folder'; print distinct folders,
  // WARN if < 12 for repo of 150+ files
  // ---------------------------------------------------------------------------
  const allFilesHaveFolder = result.files.every(
    (f) => typeof f.folder === 'string' && f.folder.trim().length > 0,
  );
  const distinctFolders = new Set(result.files.map((f) => f.folder)).size;

  let warnB = '';
  if (result.files.length >= 150 && distinctFolders < 12) {
    warnB = `\n  WARN: fewer than 12 folders (${distinctFolders}) for a repo of ${result.files.length} files.`;
  }

  const passB = allFilesHaveFolder;
  if (passB) {
    console.log(
      `[PASS] Check b: every file has a non-empty 'folder'. Distinct folders: ${distinctFolders}.${warnB}`,
    );
  } else {
    allPassed = false;
    console.log(
      `[FAIL] Check b: one or more files have empty 'folder'. Distinct folders: ${distinctFolders}.${warnB}`,
    );
  }

  // ---------------------------------------------------------------------------
  // Check c: re-exports: print found vs resolved; for any gap list named reason
  // from coverage.failures
  // ---------------------------------------------------------------------------
  const reFound = result.coverage.reexports.found;
  const reResolved = result.coverage.reexports.resolved;
  const gap = reFound - reResolved;

  console.log(`Re-exports: found=${reFound}, resolved=${reResolved}`);
  if (gap > 0) {
    console.log(`  Gap of ${gap} unresolved re-export(s). Failure reasons:`);
    for (const f of result.coverage.failures) {
      console.log(`    - ${f.reason} (count: ${f.count})`);
    }
  }

  const passC = reFound >= 0 && reResolved >= 0 && reFound >= reResolved;
  if (passC) {
    console.log(
      `[PASS] Check c: re-exports found vs resolved valid (found: ${reFound}, resolved: ${reResolved}, gap: ${gap}).`,
    );
  } else {
    allPassed = false;
    console.log(
      `[FAIL] Check c: invalid re-exports counts (found: ${reFound}, resolved: ${reResolved}).`,
    );
  }

  // ---------------------------------------------------------------------------
  // Check d: rename test: copy repo to temp dir, rename one file that at least
  // one other file imports, re-run analyze, assert 'file-not-found' failures
  // increased by exactly 1, and example names the importing file and old specifier
  // ---------------------------------------------------------------------------
  let passD = false;
  if (result.edges.length === 0) {
    console.log('[FAIL] Check d: no import edges found in repository to test rename.');
    allPassed = false;
  } else {
    // Map each target file to its incoming edges
    const inEdgesByTo = new Map<string, typeof result.edges>();
    for (const edge of result.edges) {
      const list = inEdgesByTo.get(edge.to) ?? [];
      list.push(edge);
      inEdgesByTo.set(edge.to, list);
    }

    // Build resolver context on original repo to identify specifiers
    const walkRes = walkRepository(targetDir);
    const ctx = buildResolverContext(targetDir, walkRes.included, walkRes.skipped);

    // Find candidate: candidate file + importer + old specifier
    interface RenameCandidate {
      candidatePath: string;
      importerPath: string;
      specifier: string;
    }

    let selectedCandidate: RenameCandidate | undefined;

    // Filter candidate files that have incoming edges
    const candidateFiles = [...result.files].filter((f) => inEdgesByTo.has(f.id));

    // Prefer candidate whose importer comes earliest alphabetically to ensure the example is captured
    candidateFiles.sort((a, b) => {
      const aImporter = result.files.find((f) => f.id === inEdgesByTo.get(a.id)?.[0]?.from)?.path ?? '';
      const bImporter = result.files.find((f) => f.id === inEdgesByTo.get(b.id)?.[0]?.from)?.path ?? '';
      return aImporter.localeCompare(bImporter);
    });

    for (const cand of candidateFiles) {
      const edges = inEdgesByTo.get(cand.id)!;
      // We want a candidate that is imported by exactly one file
      if (edges.length !== 1) continue;

      const importer = result.files.find((f) => f.id === edges[0].from);
      if (!importer) continue;

      const importerAbs = path.join(targetDir, ...importer.path.split('/'));
      let importerText = '';
      try {
        importerText = fs.readFileSync(importerAbs, 'utf8');
      } catch {
        continue;
      }

      const { imports } = parseImports(importerText, importerAbs);
      let foundSpecifier: string | undefined;
      let matchingCount = 0;

      for (const imp of imports) {
        if (imp.kind === 'non-literal') continue;
        const outcome = resolveImport(imp.specifier, importerAbs, ctx);
        if (outcome.kind === 'resolved-internal' && outcome.resolvedPath === cand.path) {
          foundSpecifier = imp.specifier;
          matchingCount++;
        }
      }

      if (foundSpecifier && matchingCount === 1) {
        selectedCandidate = {
          candidatePath: cand.path,
          importerPath: importer.path,
          specifier: foundSpecifier,
        };
        break;
      }
    }

    if (!selectedCandidate) {
      console.log('[FAIL] Check d: could not find suitable candidate file with exactly 1 incoming import.');
      allPassed = false;
    } else {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'depgraph-acceptance-'));
      try {
        // Copy target repo to temp dir
        fs.cpSync(targetDir, tempDir, {
          recursive: true,
          filter: (src) => {
            const base = path.basename(src);
            return !['node_modules', '.git', 'dist', '.turbo', '.cache', 'coverage'].includes(base);
          },
        });

        // Establish pre-rename baseline in tempDir
        const preResult = analyze(tempDir);
        const baselineFails =
          preResult.coverage.failures.find((f) => f.reason === 'file-not-found')?.count ?? 0;

        // Rename the candidate file
        const oldAbs = path.join(tempDir, ...selectedCandidate.candidatePath.split('/'));
        const newAbs = `${oldAbs}.renamed`;
        fs.renameSync(oldAbs, newAbs);

        // Re-run analyze
        const postResult = analyze(tempDir);
        const postFailures = postResult.coverage.failures.find((f) => f.reason === 'file-not-found');
        const postCount = postFailures?.count ?? 0;
        const diff = postCount - baselineFails;

        // Check that an example names the importing file and old specifier
        const matchingExample = postFailures?.examples.find(
          (ex) =>
            ex.from === selectedCandidate!.importerPath &&
            ex.specifier === selectedCandidate!.specifier,
        );

        if (diff === 1 && matchingExample) {
          passD = true;
          console.log(
            `[PASS] Check d: rename test passed. Renamed '${selectedCandidate.candidatePath}' (imported by '${selectedCandidate.importerPath}' via '${selectedCandidate.specifier}'). 'file-not-found' failures increased by 1 (from ${baselineFails} to ${postCount}), example confirmed.`,
          );
        } else {
          allPassed = false;
          console.log(
            `[FAIL] Check d: rename test failed. Diff was ${diff} (expected 1). Example found: ${!!matchingExample}. Examples: ${JSON.stringify(postFailures?.examples ?? [])}`,
          );
        }
      } catch (err) {
        allPassed = false;
        console.log(`[FAIL] Check d: rename test threw error: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        try {
          fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Check e: round trip: write JSON, read back, parseAnalysisResult succeeds,
  // deep-equal to the original
  // ---------------------------------------------------------------------------
  const tempJsonFile = path.join(os.tmpdir(), `depgraph-roundtrip-${Date.now()}.json`);
  try {
    const serialized = stableStringify(result, 2);
    fs.writeFileSync(tempJsonFile, serialized, 'utf8');

    const readBack = fs.readFileSync(tempJsonFile, 'utf8');
    const parsed = parseAnalysisResult(readBack);

    assert.deepStrictEqual(parsed, result);
    console.log(
      '[PASS] Check e: round trip succeeded. Serialized JSON read back, validated with parseAnalysisResult, and deep-equal to original.',
    );
  } catch (err) {
    allPassed = false;
    console.log(`[FAIL] Check e: round trip failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    try {
      if (fs.existsSync(tempJsonFile)) {
        fs.rmSync(tempJsonFile, { force: true });
      }
    } catch {
      // ignore cleanup errors
    }
  }

  console.log('');
  if (allPassed) {
    console.log('ALL ACCEPTANCE CHECKS PASSED.');
    return true;
  } else {
    console.error('ONE OR MORE ACCEPTANCE CHECKS FAILED.');
    return false;
  }
}

// ---------------------------------------------------------------------------
// Main execution
// ---------------------------------------------------------------------------
const target = process.argv[2];
if (!target) {
  console.error('Usage: pnpm acceptance <dir>');
  process.exit(1);
}

const success = runAcceptance(target);
process.exit(success ? 0 : 1);
