# Dependency Graph (`depgraph`)

[![Visual Studio Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/depgraph.depgraph.svg)](https://marketplace.visualstudio.com/items?itemName=depgraph.depgraph)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An interactive, high-performance architecture and file dependency graph for JavaScript and TypeScript projects inside VS Code.

Visualize module relationships, detect circular dependencies, calculate blast radiuses for refactoring, inspect imports, and navigate your codebase with confidence.

---

## What It Does

- **Interactive Architecture Map**: Explore your repository's structure rendered with deterministic, layered layout algorithms (ELK).
- **Smart Directory Folding**: Aggregates hundreds of files into clean, readable directory clusters, avoiding tangled hairballs while keeping full structural accuracy.
- **Drill-down Panel Expansion**: Expand any folder directly on canvas to view its constituent files with virtualized scrolling.
- **Cycle Detection**: Identify circular dependency loops using Tarjan's Strongly Connected Components (SCC) algorithm.
- **Blast Radius Analysis**: See the exact transitive set of files impacted when modifying any single module.
- **Dependency Chains**: Find the shortest import path connecting any two files in your codebase.
- **Framework & SFC Aware**: Out-of-the-box routing and role recognition for Next.js, Nuxt, Angular, NestJS, Vite/React, Vue (`.vue`), and Svelte (`.svelte`).
- **Responsive Background Execution**: AST parsing runs in a dedicated Node worker thread with disk caching and incremental live file watching.

---

## Screenshots

<!-- Screenshot Placeholder: Overview -->
> **Graph Overview Canvas**
>
> ![Dependency Graph Overview](https://raw.githubusercontent.com/depgraph/depgraph/main/packages/extension/assets/screenshot-overview.png)
> *(Interactive dependency graph showing folded directories and inter-module edges)*

<!-- Screenshot Placeholder: Drilldown & Cycles -->
> **Folder Expansion & Circular Dependency Highlighting**
>
> ![Expanded Panels and Cycles](https://raw.githubusercontent.com/depgraph/depgraph/main/packages/extension/assets/screenshot-detail.png)
> *(Expanded directory panel with file-level metrics, fan-in/fan-out counts, and cycle tracing)*

---

## Commands

Access these commands from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`):

| Command | Title | Description |
| :--- | :--- | :--- |
| `depgraph.show` | **Dependency Graph: Show** | Analyzes the current workspace folder and opens the interactive graph panel. |
| `depgraph.refresh` | **Dependency Graph: Refresh** | Re-analyzes the workspace and refreshes the current graph view. |
| `depgraph.showHere` | **Show Dependency Graph Here** | Analyzes a specific directory selected from the VS Code Explorer context menu. |
| `depgraph.clearCache` | **Dependency Graph: Clear Cache** | Clears the `.depgraph/cache.json` disk cache for cold re-indexing. |

---

## Keyboard Shortcuts

| Shortcut (Win / Linux) | Shortcut (macOS) | Action | When |
| :--- | :--- | :--- | :--- |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>D</kbd> | <kbd>Cmd</kbd> + <kbd>Alt</kbd> + <kbd>D</kbd> | `depgraph.show` | `!terminalFocus` |

### Customizing Shortcuts
The default keybinding `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS) does not clash with standard VS Code shortcuts and is guarded by `!terminalFocus` to prevent accidental triggers in the integrated terminal.

You can customize this keybinding anytime:
1. Open **Keyboard Shortcuts** (`Ctrl+K Ctrl+S` or `Cmd+K Cmd+S`).
2. Search for `Dependency Graph: Show` or `depgraph.show`.
3. Click the edit icon to assign your preferred keybinding (e.g. `Ctrl+K D` or chord of your choice).

---

## Settings

Customize the extension via VS Code Settings (`Ctrl+,` or `Cmd+,`), search for `Dependency Graph`:

| Setting | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `depgraph.maxFileSizeKB` | `integer` | `1024` | Maximum file size in KB to analyze. Larger files are skipped to preserve performance. |
| `depgraph.extraIgnoreGlobs` | `string[]` | `[]` | Additional glob patterns or directory names to ignore during dependency analysis. |
| `depgraph.foldTarget` | `integer` | `24` | Target number of folded directory nodes displayed in the top-level view (range: 8–60). |

---

## Privacy & Security Statement

- **100% Local & Static Analysis**: All AST parsing, import resolution, and graph calculations occur completely locally on your machine.
- **No Code Execution**: Your code is never executed, evaluated, imported, or run in a runtime environment. Analysis is purely syntactic and structural.
- **Zero Network Calls**: Neither the extension host nor the webview visualization ever makes external network calls. No telemetry, usage data, or source code is transmitted anywhere.
- **AI Off by Default**: Any optional or future AI assistance capabilities remain strictly disabled by default.

---

## Publishing

To publish the extension to extension registries:

### Visual Studio Marketplace
```bash
# Requires VSCE_PAT environment variable or pass --pat <token>
pnpm publish:vsce
```
*Note: Tokens can be created in Azure DevOps under `Marketplace (Manage)` scope.*

### Open VSX Registry (Eclipse Theia / VSCodium / Gitpod)
```bash
# Requires OVSX_PAT environment variable or pass -p <token>
pnpm publish:ovsx
```
*Note: Tokens can be generated at [open-vsx.org](https://open-vsx.org) under Account Settings.*

---

## License

This project is licensed under the [MIT License](LICENSE).

