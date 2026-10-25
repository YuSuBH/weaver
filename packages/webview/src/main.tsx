import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { FixtureSource } from './fixture-source';

/**
 * Dev harness entry point.
 * Loads fixtures/big-repo.json via FixtureSource and renders the real app.
 */
const dataSource = new FixtureSource();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App dataSource={dataSource} />
  </StrictMode>,
);
