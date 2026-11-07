# Change Log

All notable changes to the "depgraph" extension will be documented in this file.

## [0.1.0] - 2026-11-03

### Added
- **Interactive Dependency Graph Visualization**:
  - High-performance React Flow canvas powered by ELK layered layout engine.
  - Collapsible and expandable folder nodes with dynamic panel sizing and virtualized file scrolling.
  - Category rail filtering by role (component, utility, service, hook, state, test, etc.).
- **Graph Mathematics & Architectural Insights**:
  - Cycle detection using iterative Tarjan's strongly connected components (SCC) algorithm.
  - Blast radius reachability calculation for impact analysis on file changes.
  - Shortest dependency chain path finding between any two project files.
  - Orphan and leaf module detection.
- **Framework Adapters & SFC Support**:
  - Auto-detection and specialized category/route mapping for Next.js, Nuxt, Angular, NestJS, and Vite/React.
  - CommonJS `require()` extraction alongside ES module imports and re-exports.
  - Single-File Component parsing for `.vue` and `.svelte` modules.
- **Performance & Background Execution**:
  - Worker thread execution preventing VS Code extension host UI stutters.
  - Fast disk caching in `.depgraph/cache.json` for near-instant repeated opens.
  - Incremental live file watching updating graph topology upon code modifications.
- **VS Code Integration**:
  - `depgraph.show`, `depgraph.refresh`, `depgraph.showHere`, and `depgraph.clearCache` commands.
  - Explorer folder context menu integration.
  - Default keyboard shortcut `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS).
  - Status bar item for instant access.

