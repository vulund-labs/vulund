import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {fetchCapabilities, type CapabilitiesResult} from './api/capabilities';
import {AssemblyViewer} from './assembly/AssemblyViewer';
import {assemblyParts, partsById} from './data/assembly';
import {assemblyReducer, initialAssemblyState, type DisplayMode, type StandardView, type ViewMode} from './assembly/state';
import {AssemblyTree} from './components/AssemblyTree';
import {CapabilityStatus} from './components/CapabilityStatus';
import {ChatDock} from './components/ChatDock';
import {CommandStrip} from './components/CommandStrip';
import {PartsList} from './components/PartsList';
import {ProvenanceCard} from './components/ProvenanceCard';
import {SelectionOutputs} from './components/SelectionOutputs';
import {ViewControls} from './components/ViewControls';

type LoadState = CapabilitiesResult | {status: 'idle'} | {status: 'loading'};

const MODE_DESCRIPTION: Record<ViewMode, string> = {
  list: 'List mode promotes the parts grid; the viewport stays live as a preview.',
  assembled: 'Assembled view shows every visible component at its rest position.',
  exploded: 'Exploded view separates components along display-only directions set by the slider.',
};

export function App() {
  const [state, dispatch] = useReducer(assemblyReducer, initialAssemblyState);
  const [api, setApi] = useState<LoadState>({status: 'idle'});
  const [viewerReady, setViewerReady] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setApi({status: 'loading'});
    fetchCapabilities(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setApi(result);
      })
      .catch(() => {
        /* aborted by a newer request */
      });
  }, []);

  useEffect(() => {
    load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const selectPart = useCallback((partId: string | null) => {
    dispatch({type: 'select', selection: partId ? {kind: 'part', partId} : {kind: 'assembly'}});
  }, []);

  const handlePick = useCallback((partId: string | null) => selectPart(partId), [selectPart]);

  const handleIsolate = useCallback((partId: string | null) => {
    dispatch({type: 'set-isolation', partId});
    if (partId) dispatch({type: 'request-fit'});
  }, []);

  const selectedPartId = state.selection.kind === 'part' ? state.selection.partId : null;

  const visibleCount = assemblyParts.filter((part) => {
    if (state.hiddenPartIds.includes(part.id)) return false;
    if (state.isolatedPartId && state.isolatedPartId !== part.id) return false;
    return true;
  }).length;

  const selectedName =
    state.selection.kind === 'part' ? partsById.get(state.selection.partId)?.name ?? 'Unknown part' : 'Planetary gearbox';

  return (
    <div className="workbench">
      <header className="app-bar">
        <div className="app-brand">
          <span className="brand-mark" aria-hidden="true">
            V
          </span>
          <h1>Vulund</h1>
          <span className="app-context" data-testid="app-context">
            DEMO workspace / Planetary gearbox project / <strong>Planetary gearbox</strong>
          </span>
        </div>
        <div className="app-status">
          <span className={`status-dot status-${api.status}`} aria-hidden="true" data-testid="header-api-indicator" />
          <span className="status-text" data-testid="header-api">
            {api.status === 'ready' ? 'API available' : api.status === 'error' ? 'API unavailable' : 'Checking API…'}
          </span>
          <span className="demo-chip" data-testid="demo-chip">
            Demo mesh · no CAD processing
          </span>
        </div>
      </header>

      <CommandStrip
        state={state}
        onView={(view: StandardView) => dispatch({type: 'request-view', view})}
        onFit={() => dispatch({type: 'request-fit'})}
        onResetView={() => dispatch({type: 'request-reset-view'})}
        onProjection={(projection) => dispatch({type: 'set-projection', projection})}
        onDisplay={(display: DisplayMode) => dispatch({type: 'set-display', display})}
        onIsolateSelection={() => handleIsolate(state.isolatedPartId ? null : selectedPartId)}
        onHideSelection={() => selectedPartId && dispatch({type: 'toggle-visibility', partId: selectedPartId})}
        onShowAll={() => dispatch({type: 'show-all-parts'})}
      />

      <div className="workbench-body" data-mode={state.mode}>
        <aside className="rail rail-left" aria-label="Assembly structure">
          <AssemblyTree
            state={state}
            onSelect={(selection) => dispatch({type: 'select', selection})}
            onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
            onIsolate={(partId) => handleIsolate(state.isolatedPartId === partId ? null : partId)}
          />
        </aside>

        <main className="workbench-center" id="main-content">
          <section className="viewport-panel" aria-labelledby="viewer-heading">
            <div className="viewport-titlebar">
              <div className="viewport-title">
                <h2 id="viewer-heading">Planetary gearbox</h2>
                <span className="viewport-subtitle" data-testid="viewer-selection">
                  {selectedName} · {visibleCount}/{assemblyParts.length} visible
                </span>
              </div>
              <ViewControls
                state={state}
                onMode={(mode) => dispatch({type: 'set-mode', mode})}
                onExplosion={(value) => dispatch({type: 'set-explosion', value})}
                onResetExplosion={() => dispatch({type: 'reset-explosion'})}
              />
            </div>
            <p className="visually-hidden" data-testid="mode-note" aria-live="polite">
              {MODE_DESCRIPTION[state.mode]}
            </p>
            <div className={`viewport-host ${state.mode === 'list' ? 'is-list' : ''}`}>
              <AssemblyViewer state={state} onPick={handlePick} onViewerReady={setViewerReady} />
              {!viewerReady ? (
                <p className="viewer-hint" data-testid="viewer-hint">
                  Preparing the demo viewport. The tree and parts grid remain fully usable.
                </p>
              ) : null}
            </div>
            <PartsList
              state={state}
              onSelect={selectPart}
              onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
              onShow={(partId) => dispatch({type: 'show', partId})}
              onIsolate={(partId) => handleIsolate(state.isolatedPartId === partId ? null : partId)}
            />
          </section>
          <ChatDock state={state} />
        </main>

        <aside className="rail rail-right" aria-label="Selection inspector and capability status">
          <SelectionOutputs
            state={state}
            onIsolate={(partId) => handleIsolate(partId)}
            onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
          />
          <details className="rail-section" open>
            <summary>Capability status</summary>
            <CapabilityStatus result={api} onRetry={load} />
          </details>
          <details className="rail-section">
            <summary>Demo source &amp; attribution</summary>
            <ProvenanceCard />
          </details>
        </aside>
      </div>

      <footer className="status-bar" data-testid="status-bar">
        <span data-testid="status-mode">Mode: {state.mode}</span>
        <span data-testid="status-selection">Selection: {selectedName}</span>
        <span data-testid="status-visible">
          Visible: {visibleCount}/{assemblyParts.length}
        </span>
        <span className="status-spacer" />
        <span className="status-hint">LMB select · MMB orbit · Ctrl+MMB pan · Shift+MMB dolly · wheel zoom</span>
      </footer>
    </div>
  );
}
