import { useEffect, useState } from 'react';
import { Shell } from './Shell';
import { useGraphStore } from '../state/store';
import type { DataSource } from '../sources/data-source';
import '../styles/index.css';

export interface AppProps {
  dataSource: DataSource;
}

/**
 * App – top-level component. Loads data from the DataSource on mount
 * and feeds it into the zustand store.
 */
export function App({ dataSource }: AppProps) {
  const setResult = useGraphStore((s) => s.setResult);
  const setOpenFile = useGraphStore((s) => s.setOpenFile);
  const selectFile = useGraphStore((s) => s.selectFile);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = dataSource.onResult?.((result) => {
      setResult(result);
      setError(null);
    });
    const unsubscribeReveal = dataSource.onRevealFile?.((path) => {
      const result = useGraphStore.getState().result;
      const file = result?.files.find((candidate) => candidate.path === path);
      if (file) selectFile(file.id);
    });
    setOpenFile(dataSource.openFile ? (path) => dataSource.openFile?.(path) : undefined);
    dataSource
      .getResult()
      .then((result) => {
        setResult(result);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      unsubscribe?.();
      unsubscribeReveal?.();
      setOpenFile(undefined);
    };
  }, [dataSource, selectFile, setOpenFile, setResult]);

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
