# @depgraph/cli

Command-line interface for the `depgraph` project dependency graph analyzer.

## Installation & Setup

From the monorepo root:

```bash
# Build all packages
pnpm build

# Run CLI directly
pnpm depgraph <command> [options]

# Or run via pnpm filter
pnpm --filter @depgraph/cli depgraph <command> [options]
```

## Commands

### 1. `depgraph analyze <dir> [--out result.json] [--json]`

Analyzes a JavaScript/TypeScript project directory and produces dependency graph results.

- Calls `analyze()` from `@depgraph/core`.
- Default: Prints a human-readable report to stdout.
- `--out <file>`: Writes the validated `AnalysisResult` JSON to the specified file (formatted with 2-space indentation and stable, alphabetical key order).
- `--json`: Prints the `AnalysisResult` JSON directly to stdout instead of the human report.
- Exit code: `0` on success, `1` on bad arguments or unreadable directory.

#### Human Report Format

The human report includes:
- `Root` and `Framework`
- `Files`: Found, Parsed, Skipped
- `Skip Reasons`: An aligned table of skip reasons with counts that visibly sum to `Skipped` (so Found = Parsed + Skipped)
- `Distinct Folders`: Total count of distinct folders across files
- `Edges by Kind`: Count of `import`, `reexport`, `dynamic`, and Total
- `Coverage Table`: Resolved internal, external, excluded, and unresolved counts
- `Re-exports`: Found vs resolved counts
- `Failures`: Count and up to 5 examples (`from` -> `specifier`) for each unresolved reason

#### Examples

```bash
# Analyze and display human report
pnpm depgraph analyze packages/core

# Analyze, write result JSON to a file, and display human report
pnpm depgraph analyze packages/core --out result.json

# Analyze and print JSON directly to stdout (useful for piping)
pnpm depgraph analyze packages/core --json
```

---

### 2. `depgraph verify <result.json>`

Reads an analysis result JSON file, validates it against `AnalysisResultSchema` using `parseAnalysisResult()`, and prints `OK` plus summary counts.

This serves as the *"write it, read it back, types hold"* contract verification check.

- Exit code: `0` if valid, `1` on invalid schema, unreadable file, or invalid JSON.

#### Example

```bash
pnpm depgraph verify fixtures/tiny.json
```

Output:
```
OK: fixtures/tiny.json is valid AnalysisResult
  Files:            6 (found: 7, parsed: 6, skipped: 1)
  Distinct folders: 4
  Edges:            5 (import: 3, reexport: 1, dynamic: 1)
  Coverage:         5 resolved internal, 3 external, 0 excluded, 1 unresolved
  Re-exports:       1 found, 1 resolved
```

---

## Acceptance Testing

Run the acceptance suite on any target directory:

```bash
pnpm acceptance <dir>
```

The acceptance script (`scripts/acceptance.ts`) performs and prints PASS/FAIL for:

1. **Check a**: `found = parsed + skipped`, and every skip entry has a non-empty reason.
2. **Check b**: Every file has a non-empty `folder`; prints distinct folders count and warns if fewer than 12 folders for repos with 150+ files.
3. **Check c**: Re-exports found vs resolved; for any gap lists named reasons from `coverage.failures`.
4. **Check d**: Rename test: copies target repo to a temp directory, renames one imported file, re-runs analyze, and asserts `file-not-found` failures increased by exactly 1 with example confirming importing file and old specifier.
5. **Check e**: Round-trip test: writes JSON, reads it back, verifies with `parseAnalysisResult`, and confirms deep equality to original.

Example:

```bash
pnpm acceptance packages/core
```
