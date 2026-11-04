import {useCallback, useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {fetchCapabilities, type CapabilitiesResult} from './api/capabilities';
import {AssemblyViewer} from './assembly/AssemblyViewer';
import {assemblyParts, partsById} from './data/assembly';
import {assemblyReducer, initialAssemblyState, type ViewMode} from './assembly/state';
import {AssemblyTree} from './components/AssemblyTree';
import {CapabilityStatus} from './components/CapabilityStatus';
import {ChatDock} from './components/ChatDock';
import {PartsList} from './components/PartsList';
import {ProvenanceCard} from './components/ProvenanceCard';
import {SelectionOutputs} from './components/SelectionOutputs';
import {ViewControls} from './components/ViewControls';

type LoadState = CapabilitiesResult | {status: 'idle'} | {status: 'loading'};

const MODE_DESCRIPTION: Record<ViewMode, string> = {
  list: 'List view shows the component table. The viewer stays available beside it.',
  assembled: 'Assembled view shows every visible component at its rest position.',
  exploded: 'Exploded view separates components along display-only directions set by the slider.',
};

export function App() {
  const [state, dispatch] = useReducer(assemblyReducer, initialAssemblyState);
  const [api, setApi] = useState<LoadState>({status: 'idle'});
  const [viewerReady, setViewerReady] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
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

  const handleMode = useCallback((mode: ViewMode) => {
    dispatch({type: 'set-mode', mode});
  }, []);

  const handleIsolate = useCallback((partId: string | null) => {
    dispatch({type: 'set-isolation', partId});
    if (partId) setFitSignal((value) => value + 1);
  }, []);

  const visibleSelections = useMemo(
    () => assemblyParts.filter((part) => {
      if (state.hiddenPartIds.includes(part.id)) return false;
      if (state.isolatedPartId && state.isolatedPartId !== part.id) return false;
      return true;
    }),
    [state],
  );

  const selectedName =
    state.selection.kind === 'part' ? partsById.get(state.selection.partId)?.name ?? 'Unknown part' : 'Planetary gearbox';

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            V
          </span>
          <div>
            <h1>Vulund</h1>
            <p>Workshop engineering tools · demo workspaces</p>
          </div>
        </div>
        <div className="header-status">
          <span
            className={`status-dot status-${api.status}`}
            aria-hidden="true"
            data-testid="header-api-indicator"
          />
          <span className="header-note" data-testid="header-api">
            {api.status === 'ready'
              ? 'API available'
              : api.status === 'error'
                ? 'API unavailable'
                : 'Checking API…'}
          </span>
          <span className="header-note">Demo mesh · no CAD processing</span>
        </div>
      </header>

      <div className="workspace" data-mode={state.mode}>
        <aside className="workspace-left" aria-label="Storage and assembly structure">
          <section className="panel storage-panel" aria-labelledby="storage-heading">
            <div className="panel-heading">
              <h2 id="storage-heading">Storage</h2>
              <p className="eyebrow">DEMO content only</p>
            </div>
            <ol className="breadcrumb" aria-label="Demo workspace breadcrumb">
              <li>DEMO workspace</li>
              <li>Planetary gearbox project</li>
              <li aria-current="page">Planetary gearbox assembly</li>
            </ol>
            <p className="panel-footnote">Fixed demo content. No upload, persistence or customer data.</p>
          </section>
          <AssemblyTree
            state={state}
            onSelect={(selection) => dispatch({type: 'select', selection})}
            onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
            onIsolate={handleIsolate}
          />
        </aside>

        <main className="workspace-center" id="main-content">
          <section className="panel viewer-panel" aria-labelledby="viewer-heading">
            <div className="viewer-header">
              <div>
                <p className="eyebrow">Assembly inspection · demo</p>
                <h2 id="viewer-heading">Planetary gearbox</h2>
                <p className="viewer-subtitle" data-testid="viewer-selection">
                  Selected: <strong>{selectedName}</strong> · {visibleSelections.length} of {assemblyParts.length} parts visible
                </p>
              </div>
              <ViewControls
                state={state}
                onMode={handleMode}
                onExplosion={(value) => dispatch({type: 'set-explosion', value})}
                onResetExplosion={() => dispatch({type: 'reset-explosion'})}
                onFit={() => setFitSignal((value) => value + 1)}
                onResetView={() => setResetSignal((value) => value + 1)}
              />
            </div>
            <p className="mode-note" data-testid="mode-note" aria-live="polite">
              {MODE_DESCRIPTION[state.mode]}
            </p>

            <div className={`viewer-stack ${state.mode === 'list' ? 'is-list' : ''}`}>
              <AssemblyViewer
                state={state}
                onPick={handlePick}
                onViewerReady={setViewerReady}
                fitSignal={fitSignal}
                resetSignal={resetSignal}
              />
              {!viewerReady ? (
                <p className="viewer-hint" data-testid="viewer-hint">
                  Preparing the demo viewport. The tree and parts list remain fully usable.
                </p>
              ) : null}
            </div>

            {/* Always mounted in the same position so switching modes cannot
                move the controls under the pointer. */}
            <PartsList
              state={state}
              onSelect={selectPart}
              onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
              onShow={(partId) => dispatch({type: 'show', partId})}
              onIsolate={handleIsolate}
            />
          </section>
          <ChatDock state={state} />
        </main>

        <aside className="workspace-right" aria-label="Selection outputs and capability status">
          <SelectionOutputs
            state={state}
            onIsolate={handleIsolate}
            onToggleVisibility={(partId) => dispatch({type: 'toggle-visibility', partId})}
          />
          <CapabilityStatus result={api} onRetry={load} />
          <ProvenanceCard />
        </aside>
      </div>
    </div>
  );
}
