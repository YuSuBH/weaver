import { useEffect, useState } from 'react';
import { Shell } from './Shell.tsx';
import { useGraphStore } from './store.ts';
import type { DataSource } from './data-source.ts';
import './index.css';

export interface AppProps {
  dataSource: DataSource;
}

/**
 * App – top-level component. Loads data from the DataSource on mount
 * and feeds it into the zustand store.
 */
export function App({ dataSource }: AppProps) {
  const setResult = useGraphStore((s) => s.setResult);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dataSource
      .getResult()
      .then((result) => {
        setResult(result);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [dataSource, setResult]);

  if (error) {
    return (
      <div className="app-error">
        <h2>Failed to load data</h2>
        <pre>{error}</pre>
      </div>
    );
  }

  return <Shell />;
}
