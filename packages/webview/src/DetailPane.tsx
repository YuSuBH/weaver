import { fileDetail, folderDetail, repoSummary, getFileType, type SummaryFile } from '@depgraph/core';
import { useGraphStore } from './store';

function splitPath(filePath: string): { dir: string; name: string } {
  const lastSlash = filePath.lastIndexOf('/');
  if (lastSlash === -1) {
    return { dir: '', name: filePath };
  }
  return {
    dir: filePath.slice(0, lastSlash + 1),
    name: filePath.slice(lastSlash + 1),
  };
}

function ProjectFileRow({
  file,
  badge,
  badgeType,
  hover,
  onSelect,
  onHover,
  onOpen,
}: {
  file: SummaryFile;
  badge: string;
  badgeType: 'in' | 'out';
  hover: string | null;
  onSelect: () => void;
  onHover: (id: string | null) => void;
  onOpen: () => void;
}) {
  const { dir, name } = splitPath(file.path);
  const isHovered = hover === file.id;

  return (
    <div
      className={`detail-pane__row ${isHovered ? 'detail-pane__row--hovered' : ''}`}
      onMouseEnter={() => onHover(file.id)}
      onMouseLeave={() => onHover(null)}
      onClick={onSelect}
      onDoubleClick={onOpen}
      title={file.path}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSelect();
      }}
    >
      <div className="detail-pane__row-path">
        {dir ? <span className="detail-pane__row-dir">{dir}</span> : null}
        <span className="detail-pane__row-name">{name}</span>
      </div>
      <div className="detail-pane__row-actions">
        <button
          type="button"
          className="detail-pane__row-open"
          title="Open in editor"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          ↗
        </button>
        <span className={`detail-pane__row-badge detail-pane__row-badge--${badgeType}`}>
          {badge}
        </span>
      </div>
    </div>
  );
}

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
        <div className="detail-pane__content detail-pane__overview">
          <div className="detail-pane__project-header">
            <h3 className="detail-pane__project-title">{summary.name}</h3>
            <div className="detail-pane__framework-line">
              <span className="detail-pane__text-dim">Framework </span>
              <span className="detail-pane__framework-badge">
                {summary.framework === 'none' ? 'none detected' : summary.framework}
              </span>
            </div>
          </div>

          <div className="detail-pane__stats-card">
            <div className="detail-pane__stat-column">
              <span className="detail-pane__stat-title">Files</span>
              <span className="detail-pane__stat-figure">{summary.fileCount}</span>
              <span className="detail-pane__stat-annotation">{summary.skippedCount} skipped</span>
            </div>
            <div className="detail-pane__stat-column">
              <span className="detail-pane__stat-title">Imports</span>
              <span className="detail-pane__stat-figure">{summary.importCount}</span>
              <span className="detail-pane__stat-annotation">{summary.unresolvedCount} unresolved</span>
            </div>
            <div className="detail-pane__stat-column">
              <span className="detail-pane__stat-title">Routes</span>
              <span className="detail-pane__stat-figure">
                {summary.framework === 'none' || summary.routeCount === 0 ? '—' : summary.routeCount}
              </span>
              <span className="detail-pane__stat-annotation">
                {summary.framework === 'none' ? 'no adapter' : `${summary.routeCount} routes`}
              </span>
            </div>
          </div>

          <div className="detail-pane__section">
            <div className="detail-pane__section-heading">
              <span className="detail-pane__section-title">
                <strong>Most depended on</strong>
                <span className="detail-pane__section-tag">by files importing it</span>
              </span>
              <span className="detail-pane__section-total">{summary.totalDependedOnCount}</span>
            </div>
            <div className="detail-pane__rows-list">
              {summary.dependedOn.map((file) => (
                <ProjectFileRow
                  key={file.id}
                  file={file}
                  badge={`←${file.fanIn}`}
                  badgeType="in"
                  hover={hover}
                  onSelect={() => selectFile(file.id)}
                  onHover={setHover}
                  onOpen={() => openFile(file.path)}
                />
              ))}
            </div>
            {summary.totalDependedOnCount > summary.dependedOn.length && (
              <div className="detail-pane__more-count">
                {summary.totalDependedOnCount - summary.dependedOn.length} more not listed
              </div>
            )}
          </div>

          <div className="detail-pane__section">
            <div className="detail-pane__section-heading">
              <span className="detail-pane__section-title">
                <strong>Imported by nothing</strong>
                <span className="detail-pane__section-tag">where reading starts</span>
              </span>
              <span className="detail-pane__section-total">{summary.totalImportedByNothingCount}</span>
            </div>
            <div className="detail-pane__rows-list">
              {summary.importedByNothing.map((file) => (
                <ProjectFileRow
                  key={file.id}
                  file={file}
                  badge={`${file.fanOut}→`}
                  badgeType="out"
                  hover={hover}
                  onSelect={() => selectFile(file.id)}
                  onHover={setHover}
                  onOpen={() => openFile(file.path)}
                />
              ))}
            </div>
            {summary.totalImportedByNothingCount > summary.importedByNothing.length && (
              <div className="detail-pane__more-count">
                {summary.totalImportedByNothingCount - summary.importedByNothing.length} more not listed
              </div>
            )}
          </div>

          <div className="detail-pane__section detail-pane__section--unidentified">
            <div className="detail-pane__section-heading">
              <span className="detail-pane__unidentified-heading">Unidentified by convention</span>
              <span className="detail-pane__section-total">{summary.unidentifiedCount}</span>
            </div>
            <p className="detail-pane__unidentified-info">
              {summary.framework === 'none'
                ? 'No framework adapter applied, so no file was matched to a role.'
                : summary.unidentifiedCount === 0
                ? 'All files matched to a framework role.'
                : `${summary.unidentifiedCount} files could not be matched to a role.`}
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
