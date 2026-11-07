# depgraph

An interactive, high-performance architecture and file dependency graph for JavaScript and TypeScript projects.

The repository is structured as a monorepo with `pnpm` workspaces:
- **`packages/core`** (`@depgraph/core`): AST parser, import resolver, graph math algorithms (cycles, blast radius, paths), and data contract.
- **`packages/cli`** (`@depgraph/cli`): Command-line tool for running analysis in terminal or CI pipelines (`depgraph analyze`, `depgraph verify`).
- **`packages/webview`** (`@depgraph/webview`): Interactive React Flow & ELK visualization canvas.
- **`packages/extension`** (`depgraph`): VS Code extension integrating the visualizer, background worker thread, disk cache, and incremental file watcher.

---

## Extension Quick Start

See [Extension README](packages/extension/README.md) for full extension documentation, settings, and screenshots.

### Commands
- `Dependency Graph: Show` (`Ctrl+Alt+D` / `Cmd+Alt+D`)
- `Dependency Graph: Refresh`
- `Show Dependency Graph Here` (Explorer context menu)
- `Dependency Graph: Clear Cache`

### Privacy & Security
- **Static & Local**: AST-based static analysis runs 100% locally on your machine.
- **No Code Execution**: Source code is never executed or evaluated.
- **Zero Network Calls**: Zero network requests or telemetry.
- **AI Off by Default**: Any optional AI functionality remains strictly disabled by default.

---

## Development

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run unit and integration test suite
pnpm test

# Typecheck all packages
pnpm typecheck

# Package the VS Code extension (.vsix)
pnpm package

# Publishing (requires authentication tokens; do not run in local dev)
pnpm publish:vsce   # Visual Studio Marketplace (requires VSCE_PAT)
pnpm publish:ovsx   # Open VSX Registry (requires OVSX_PAT)
```

## License

This project is licensed under the [MIT License](LICENSE).

