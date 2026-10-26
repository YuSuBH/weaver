import { fileDetail, folderDetail, repoSummary, getFileType } from '@depgraph/core';
import { useGraphStore } from './store';

export function DetailPane() {
  const result = useGraphStore((s) => s.result);
  const foldedGraph = useGraphStore((s) => s.foldedGraph);
  const selection = useGraphStore((s) => s.selection);
  const hover = useGraphStore((s) => s.hover);
  const activeTab = useGraphStore((s) => s.activeTab);
  const setActiveTab = useGraphStore((s) => s.setActiveTab);
  const selectFile = useGraphStore((s) => s.selectFile);
  const setHover = useGraphStore((s) => s.setHover);
  const openFile = useGraphStore((s) => s.openFile);
  if (!result) return <aside className="detail-pane" />;
  const selectedFile = fileDetail(result, selection ?? '');
  const selectedFolder = foldedGraph?.nodes.find((node) => node.id === selection);
  const summary = repoSummary(result);

  const FileLink = ({ id, path }: { id: string; path: string }) => (
    <span
      className={`detail-pane__file ${hover === id ? 'detail-pane__file--hovered' : ''}`}
      onMouseEnter={() => setHover(id)}
      onMouseLeave={() => setHover(null)}
    >
      <button type="button" onClick={() => selectFile(id)}>{path}</button>
      <button type="button" className="detail-pane__open" title="Open in editor" onClick={() => openFile(path)}>↗</button>
    </span>
  );

  return (
    <aside className="detail-pane">
      <div className="detail-pane__tabs">
        <button type="button" className={activeTab === 'structure' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('structure')}>Structure</button>
        <button type="button" className={activeTab === 'explanation' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('explanation')}>Explanation</button>
      </div>
      {activeTab === 'explanation' ? <p className="detail-pane__empty">Explanations arrive in a later version.</p> : selectedFile ? (
        <div className="detail-pane__content">
          <h3 title={selectedFile.path}><FileLink id={selectedFile.id} path={selectedFile.path} /></h3>
          <p>{getFileType(selectedFile.path)}{selectedFile.category ? ` (${selectedFile.category})` : ''} · {selectedFile.lines} lines</p>
          <h4>Depends on {selectedFile.dependencies.length}</h4>
          {selectedFile.dependencies.map((item) => <div key={`${item.id}-${item.kind}`}><FileLink {...item} /> <small>{item.kind}</small></div>)}
          <h4>Depended on by {selectedFile.dependents.length}</h4>
          {selectedFile.dependents.map((item) => <div key={`${item.id}-${item.kind}`}><FileLink {...item} /> <small>{item.kind}</small></div>)}
        </div>
      ) : selectedFolder ? (
        <div className="detail-pane__content">
          <h3>{selectedFolder.label}</h3>
          <p>{selectedFolder.fileCount} files</p>
          {folderDetail(selectedFolder, result).categories.map((item) => <p key={item.category}>{item.category}: {item.count}</p>)}
        </div>
      ) : (
        <div className="detail-pane__content">
          <h3>{summary.name}</h3>
          <p>{summary.framework} · {summary.fileCount} files · {summary.importCount} imports · {summary.routeCount} routes</p>
          <h4>Most depended on</h4>
          {summary.mostDependedOn.map((item) => <div key={item.id}><FileLink {...item} /></div>)}
          <h4>Files nothing imports</h4>
          {summary.unimported.map((item) => <div key={item.id}><FileLink {...item} /></div>)}
          <p>{summary.unidentifiedCount} unidentified files</p>
        </div>
      )}
    </aside>
  );
}
