import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App';
import { FixtureSource } from './sources/fixture-source';
import { HostSource } from './sources/host-source';
import type { DataSource } from './sources/data-source';

let dataSource: DataSource;
try {
  dataSource = (typeof window !== 'undefined' && window.acquireVsCodeApi)
    ? new HostSource()
    : new FixtureSource();
} catch (err) {
  console.error('[depgraph] Failed to initialize HostSource, falling back to FixtureSource:', err);
  dataSource = new FixtureSource();
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App dataSource={dataSource} />
    </StrictMode>,
  );
} else {
  console.error('[depgraph] #root element not found in DOM');
}
