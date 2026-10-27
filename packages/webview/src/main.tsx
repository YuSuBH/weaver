import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App';
import { FixtureSource } from './sources/fixture-source';
import { HostSource } from './sources/host-source';

/**
 * Dev harness entry point.
 * Loads fixtures/big-repo.json via FixtureSource and renders the real app.
 */
const dataSource = window.acquireVsCodeApi ? new HostSource() : new FixtureSource();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App dataSource={dataSource} />
  </StrictMode>,
);
