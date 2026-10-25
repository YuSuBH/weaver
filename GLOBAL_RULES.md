PROJECT: A VS Code extension that shows a file dependency graph for JavaScript/TypeScript projects.

GLOBAL RULES (apply to every task):

1. Monorepo with pnpm workspaces. Packages: core, cli, webview, extension. TypeScript strict mode everywhere.
2. packages/core must NEVER import 'vscode', React, or any DOM/browser API. It takes a directory path and returns plain data. No network calls anywhere in core.
3. The AnalysisResult data contract (packages/core/src/contract.ts) is frozen after Phase 0. Do not reshape it to suit a UI. If a consumer needs another shape, derive it in a separate function.
4. File selection is structural: whole directories, or seed from entry points and walk outward. NEVER pick 'top N files by line count'.
5. An import that cannot be resolved is reported as unresolved WITH a reason enum and example. Never silently drop it, never guess.
6. All output must be deterministic: same input gives byte-identical output (sort everything, no Date.now or Math.random in results).
7. The webview makes zero network requests. Everything it shows is already in memory.
8. Write tests with vitest. Every acceptance check in the phase must exist as an automated test or a script I can run.
9. Prefer small, typed, pure functions. No 'any'. Use iterative algorithms (no recursion) for graph traversal.
10. When finished, print: what you built, the exact commands to run it, and the numbers from the acceptance checks. Do not claim success without running the commands.
