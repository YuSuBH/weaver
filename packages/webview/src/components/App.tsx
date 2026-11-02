import React, { useEffect, useState } from 'react';
import { Shell } from './Shell';
import { useGraphStore } from '../state/store';
import type { DataSource } from '../sources/data-source';
import '../styles/index.css';

export interface AppProps {
  dataSource: DataSource;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[DepGraph Webview Render Error]:', error, errorInfo);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, color: '#f48771', fontFamily: 'monospace', whiteSpace: 'pre-wrap', background: '#1e1e1e' }}>
          <h2>Webview Rendering Error</h2>
          <pre>{this.state.error?.message}</pre>
          <pre>{this.state.error?.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * App – top-level component. Loads data from the DataSource on mount
 * and feeds it into the zustand store, persisting selection and UI state.
 */
export function App({ dataSource }: AppProps) {
  const setResult = useGraphStore((s) => s.setResult);
  const updateResult = useGraphStore((s) => s.updateResult);
  const setFoldTarget = useGraphStore((s) => s.setFoldTarget);
  const setOpenFile = useGraphStore((s) => s.setOpenFile);
  const selectFile = useGraphStore((s) => s.selectFile);
  const initFromPersistedState = useGraphStore((s) => s.initFromPersistedState);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Restore from vscode.getState if available
    const persisted = dataSource.getState?.();
    if (persisted) {
      initFromPersistedState(persisted);
    }

    const unsubscribeResult = dataSource.onResult?.((result) => {
      setResult(result);
      setError(null);
    });

    const unsubscribeUpdate = dataSource.onUpdate?.((result) => {
      updateResult(result);
      setError(null);
    });

    const unsubscribeFoldTarget = dataSource.onFoldTarget?.((foldTarget) => {
      setFoldTarget(foldTarget);
    });

    const unsubscribeReveal = dataSource.onRevealFile?.((path) => {
      const result = useGraphStore.getState().result;
      const file = result?.files.find((candidate) => candidate.path === path);
      if (file) selectFile(file.id);
    });

    setOpenFile(dataSource.openFile ? (path) => dataSource.openFile?.(path) : undefined);

    // Save state changes to vscode.setState
    const unsubscribeStore = useGraphStore.subscribe((state) => {
      dataSource.setState?.({
        expanded: [...state.expanded],
        selection: state.selection,
        activeTab: state.activeTab,
        activeCategory: state.activeCategory,
        foldTarget: state.foldTarget,
      });
    });

    dataSource
      .getResult()
      .then((result) => {
        setResult(result);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      unsubscribeResult?.();
      unsubscribeUpdate?.();
      unsubscribeFoldTarget?.();
      unsubscribeReveal?.();
      unsubscribeStore();
      setOpenFile(undefined);
    };
  }, [dataSource, selectFile, setOpenFile, setResult, updateResult, setFoldTarget, initFromPersistedState]);

  if (error) {
    return (
      <div className="app-error" style={{ padding: 24, color: '#f48771', fontFamily: 'monospace' }}>
        <h2>Failed to load data</h2>
        <pre>{error}</pre>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <Shell />
    </ErrorBoundary>
  );
}
