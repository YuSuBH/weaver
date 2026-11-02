import { computeInsights, dependencyChain, fileDetail, folderDetail, repoSummary, getFileType, blastRadius } from '@depgraph/core';
import { useMemo, useState } from 'react';
import { useGraphStore } from '../state/store';
import { categoryColour } from '../styles/palette';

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

function DetailFileRow({
  path,
  badge,
  badgeType,
  hover,
  onSelect,
  onHover,
  onLeave,
  onOpen,
}: {
  id: string;
  path: string;
  badge?: React.ReactNode;
  badgeType?: 'in' | 'out' | 'tag';
  hover: boolean;
  onSelect: () => void;
  onHover: () => void;
  onLeave: () => void;
  onOpen: () => void;
}) {
  const { dir, name } = splitPath(path);

  return (
    <div
      className={`detail-pane__row ${hover ? 'detail-pane__row--hovered' : ''}`}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onSelect}
      onDoubleClick={onOpen}
      title={path}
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
        {badge ? (
          <span
            className={`detail-pane__row-badge detail-pane__row-badge--${badgeType ?? 'tag'}`}
          >
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function DetailPane() {
  const result = useGraphStore((s) => s.result);
  const foldedGraph = useGraphStore((s) => s.foldedGraph);
  const selection = useGraphStore((s) => s.selection);
  const hover = useGraphStore((s) => s.hover);
  const categories = useGraphStore((s) => s.categories);
  const activeTab = useGraphStore((s) => s.activeTab);
  const setActiveTab = useGraphStore((s) => s.setActiveTab);
  const selectFile = useGraphStore((s) => s.selectFile);
  const setHover = useGraphStore((s) => s.setHover);
  const openFile = useGraphStore((s) => s.openFile);
  const relationMode = useGraphStore((s) => s.relationMode);
  const relationDepth = useGraphStore((s) => s.relationDepth);
  const toggleRelation = useGraphStore((s) => s.toggleRelation);
    const setRelationDepth = useGraphStore((s) => s.setRelationDepth);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const insights = useMemo(() => (result ? computeInsights(result) : []), [result]);

  if (!result) return <aside className="detail-pane" />;
  const selectedFile = fileDetail(result, selection ?? '');
  const selectedFolder = foldedGraph?.nodes.find((node) => node.id === selection);
  const selectedFolderDetail = selectedFolder ? folderDetail(selectedFolder, result) : null;
  const summary = repoSummary(result);

  const selectedFileSplit = selectedFile ? splitPath(selectedFile.path) : null;
  const fileType = selectedFile ? getFileType(selectedFile.path) : null;
  const catIndex = fileType ? categories.findIndex((c) => c.category === fileType) : -1;
  const swatchColor = catIndex >= 0 ? categoryColour(catIndex) : '#8c8c8c';

  return (
    <aside className="detail-pane">
      {selectedFile && selectedFileSplit ? (
        <>
          <div className="detail-pane__file-header">
            <span className="detail-pane__file-label">file</span>
            <h3 className="detail-pane__file-title" title={selectedFile.path}>
              <span className="detail-pane__file-title-dir">{selectedFileSplit.dir}</span>
              <span className="detail-pane__file-title-name">{selectedFileSplit.name}</span>
              <button
                type="button"
                className="detail-pane__row-open"
                title="Open in editor"
                onClick={() => openFile(selectedFile.path)}
              >
                ↗
              </button>
            </h3>
          </div>
          <div className="detail-pane__tabs">
            <button type="button" className={activeTab === 'structure' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('structure')}>Structure</button>
            <button type="button" className={activeTab === 'explanation' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('explanation')}>Explanation</button>
          </div>
          {activeTab === 'explanation' ? (
            <p className="detail-pane__empty">Explanations arrive in a later version.</p>
          ) : (
            <div className="detail-pane__content">
              <div className="detail-pane__meta-table">
                <span className="detail-pane__meta-label">Kind</span>
                <span className="detail-pane__meta-value detail-pane__meta-kind">
                  <span className="detail-pane__swatch" style={{ backgroundColor: swatchColor }} />
                  <span>{fileType}{selectedFile.category ? ` (${selectedFile.category})` : ''}</span>
                </span>

                <span className="detail-pane__meta-label">Folder</span>
                <span className="detail-pane__meta-value detail-pane__meta-folder" title={selectedFile.folder || selectedFileSplit.dir}>
                  {selectedFile.folder || selectedFileSplit.dir.replace(/\/+$/, '') || '.'}
                </span>

                <span className="detail-pane__meta-label">Length</span>
                <span className="detail-pane__meta-value">{selectedFile.lines} lines</span>

                <span className="detail-pane__meta-label">Depends on</span>
                <span className="detail-pane__meta-value">
                  <span className="detail-pane__row-badge--out">{selectedFile.dependencies.length}</span> files
                </span>

                <span className="detail-pane__meta-label">Depended on by</span>
                <span className="detail-pane__meta-value">
                  <span className="detail-pane__row-badge--in">{selectedFile.dependents.length}</span> files
                </span>
              </div>

              <div className="detail-pane__section">
                <div className="detail-pane__section-heading">
                  <strong>Explore relationships</strong>
                </div>
                <div className="detail-pane__relation-controls">
                  {(['blast', 'dependency'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={relationMode === mode ? 'detail-pane__relation-button--active' : ''}
                      onClick={() => toggleRelation(mode)}
                    >
                      {mode === 'blast' ? 'Blast radius' : 'Dependency chain'}
                    </button>
                  ))}
                  <label>
                    Depth
                    <select value={relationDepth} onChange={(event) => setRelationDepth(Number(event.target.value))}>
                      {[1, 2, 3, 4].map((depth) => <option key={depth} value={depth}>{depth}</option>)}
                    </select>
                  </label>
                </div>
                <p className="detail-pane__relation-note">Deeper returns most of the repository.</p>
                {relationMode ? (
                  <div className="detail-pane__rows-list">
                    {[...(relationMode === 'blast' ? blastRadius(result.edges, selectedFile.id, relationDepth) : dependencyChain(result.edges, selectedFile.id, relationDepth))]
                      .map(([id, distance]) => {
                        const related = result.files.find((file) => file.id === id);
                        return related ? (
                          <DetailFileRow
                            key={id}
                            id={id}
                            path={related.path}
                            badge={`distance ${distance}`}
                            badgeType="tag"
                            hover={hover === id}
                            onSelect={() => selectFile(id)}
                            onHover={() => setHover(id)}
                            onLeave={() => setHover(null)}
                            onOpen={() => openFile(related.path)}
                          />
                        ) : null;
                      })}
                  </div>
                ) : null}
              </div>

              <div className="detail-pane__section">
                <div className="detail-pane__section-heading">
                  <span className="detail-pane__section-title">
                    <strong>Imports</strong>
                  </span>
                  <span className="detail-pane__row-badge detail-pane__row-badge--out">
                    {selectedFile.dependencies.length}→
                  </span>
                </div>
                <div className="detail-pane__rows-list">
                  {selectedFile.dependencies.map((item) => (
                    <DetailFileRow
                      key={`${item.id}-${item.kind}`}
                      id={item.id}
                      path={item.path}
                      badge={item.typeOnly ? 'type' : item.kind !== 'import' ? item.kind : undefined}
                      badgeType="tag"
                      hover={hover === item.id}
                      onSelect={() => selectFile(item.id)}
                      onHover={() => setHover(item.id)}
                      onLeave={() => setHover(null)}
                      onOpen={() => openFile(item.path)}
                    />
                  ))}
                </div>
              </div>

              <div className="detail-pane__section">
                <div className="detail-pane__section-heading">
                  <span className="detail-pane__section-title">
                    <strong>Imported by</strong>
                  </span>
                  <span className="detail-pane__row-badge detail-pane__row-badge--in">
                    ←{selectedFile.dependents.length}
                  </span>
                </div>
                <div className="detail-pane__rows-list">
                  {selectedFile.dependents.map((item) => (
                    <DetailFileRow
                      key={`${item.id}-${item.kind}`}
                      id={item.id}
                      path={item.path}
                      badge={item.typeOnly ? 'type' : item.kind !== 'import' ? item.kind : undefined}
                      badgeType="tag"
                      hover={hover === item.id}
                      onSelect={() => selectFile(item.id)}
                      onHover={() => setHover(item.id)}
                      onLeave={() => setHover(null)}
                      onOpen={() => openFile(item.path)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      ) : selectedFolder && selectedFolderDetail ? (
        <>
          <div className="detail-pane__file-header">
            <span className="detail-pane__file-label">folder</span>
            <h3 className="detail-pane__file-title" title={selectedFolder.folder}>
              <span className="detail-pane__file-title-name">
                {selectedFolder.folder === '.' ? './' : `${selectedFolder.folder.replace(/\\/g, '/').replace(/\/+$/, '')}/`}
              </span>
            </h3>
          </div>
          <div className="detail-pane__tabs">
            <button type="button" className={activeTab === 'structure' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('structure')}>Structure</button>
            <button type="button" className={activeTab === 'explanation' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('explanation')}>Explanation</button>
          </div>
          {activeTab === 'explanation' ? (
            <p className="detail-pane__empty">Explanations arrive in a later version.</p>
          ) : (
            <div className="detail-pane__content">
              <div className="detail-pane__meta-table">
                <span className="detail-pane__meta-label">Files</span>
                <span className="detail-pane__meta-value">{selectedFolderDetail.fileCount}</span>

                <span className="detail-pane__meta-label">Imported from outside by</span>
                <span className="detail-pane__meta-value">
                  <span className="detail-pane__row-badge--in">{selectedFolderDetail.fanIn}</span> files
                </span>

                <span className="detail-pane__meta-label">Imports from outside</span>
                <span className="detail-pane__meta-value">
                  {selectedFolderDetail.fanOut} files
                </span>
              </div>

              <div className="detail-pane__section">
                <div className="detail-pane__section-heading">
                  <span className="detail-pane__section-title">
                    <span className="detail-pane__unidentified-heading">Kinds of file inside</span>
                  </span>
                </div>
                <div className="detail-pane__rows-list">
                  {selectedFolderDetail.fileTypes.length === 0 ? (
                    <div className="detail-pane__more-count">No files inside</div>
                  ) : (
                    selectedFolderDetail.fileTypes.map((item) => {
                      const catIdx = categories.findIndex((c) => c.category === item.category);
                      const color = catIdx >= 0 ? categoryColour(catIdx) : '#8c8c8c';
                      return (
                        <div key={item.category} className="detail-pane__row detail-pane__row--static">
                          <div className="detail-pane__meta-kind">
                            <span className="detail-pane__swatch" style={{ backgroundColor: color }} />
                            <span className="detail-pane__meta-value">{item.category}</span>
                          </div>
                          <span className="detail-pane__section-total">{item.count}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="detail-pane__tabs">
            <button type="button" className={activeTab === 'structure' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('structure')}>Structure</button>
            <button type="button" className={activeTab === 'explanation' ? 'detail-pane__tab--active' : ''} onClick={() => setActiveTab('explanation')}>Explanation</button>
          </div>
          {activeTab === 'explanation' ? (
            <p className="detail-pane__empty">Explanations arrive in a later version.</p>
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
                    <DetailFileRow
                      key={file.id}
                      id={file.id}
                      path={file.path}
                      badge={`←${file.fanIn}`}
                      badgeType="in"
                      hover={hover === file.id}
                      onSelect={() => selectFile(file.id)}
                      onHover={() => setHover(file.id)}
                      onLeave={() => setHover(null)}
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
                    <DetailFileRow
                      key={file.id}
                      id={file.id}
                      path={file.path}
                      badge={`${file.fanOut}→`}
                      badgeType="out"
                      hover={hover === file.id}
                      onSelect={() => selectFile(file.id)}
                      onHover={() => setHover(file.id)}
                      onLeave={() => setHover(null)}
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
                <div className="detail-pane__section detail-pane__insights">
                  <button type="button" className="detail-pane__insights-toggle" onClick={() => setInsightsOpen((open) => !open)}>
                    <span>{insightsOpen ? '▾' : '▸'} Insights</span>
                  </button>
                  {insightsOpen ? insights.map((insight) => (
                    <div key={insight.kind} className="detail-pane__insight">
                      <p>{insight.sentence}</p>
                      <div className="detail-pane__rows-list">
                        {[...new Set(insight.fileIds)].map((id) => {
                          const file = result.files.find((candidate) => candidate.id === id);
                          return file ? (
                            <DetailFileRow
                              key={id}
                              id={id}
                              path={file.path}
                              hover={hover === id}
                              onSelect={() => selectFile(id)}
                              onHover={() => setHover(id)}
                              onLeave={() => setHover(null)}
                              onOpen={() => openFile(file.path)}
                            />
                          ) : null;
                        })}
                      </div>
                    </div>
                  )) : null}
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
        </>
      )}
    </aside>
  );
}
