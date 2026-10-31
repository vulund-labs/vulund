import {useCallback, useEffect, useRef, useState} from 'react';
import {fetchCapabilities, type CapabilitiesResult} from './api/capabilities';
import {ApiStatus} from './components/ApiStatus';
import {Navigation} from './components/Navigation';
import {demoTree, findNode, navigationRows} from './data/navigation';

type LoadState = CapabilitiesResult | {status: 'idle'} | {status: 'loading'};

const KIND_LABEL = {
  workspace: 'Workspace',
  project: 'Project',
  assembly: 'Assembly',
  part: 'Part',
} as const;

function WorkSummary({nodeId, onBack}: {nodeId: string; onBack: () => void}) {
  const node = findNode(demoTree, nodeId) ?? demoTree;
  return (
    <section className="panel work-panel" aria-labelledby="work-heading" aria-live="polite">
      <div className="panel-heading">
        <p className="eyebrow">Current selection · {KIND_LABEL[node.kind]}</p>
        <h2 id="work-heading" data-testid="work-heading">
          {node.name}
        </h2>
      </div>
      <p className="work-summary" data-testid="work-summary">
        {node.summary}
      </p>
      <p className="work-detail">{node.detail}</p>
      <dl className="work-facts">
        <div>
          <dt>Selection ID</dt>
          <dd>
            <code>{node.id}</code>
          </dd>
        </div>
        <div>
          <dt>Processing</dt>
          <dd>Not available — planned capability</dd>
        </div>
        <div>
          <dt>Data</dt>
          <dd>Fixed demo content, nothing uploaded</dd>
        </div>
      </dl>
      <div className="work-actions">
        {node.id !== demoTree.id ? (
          <button type="button" className="text-button" onClick={onBack}>
            ← Back to DEMO workspace
          </button>
        ) : null}
        <button type="button" className="text-button" disabled aria-describedby="disabled-note">
          Upload drawing (planned)
        </button>
      </div>
      <p id="disabled-note" className="disabled-note">
        Upload, chat and CAD processing are planned and disabled in this shell. Nothing you see here is a working CAD
        result.
      </p>
    </section>
  );
}

export function App() {
  const [selectedId, setSelectedId] = useState(demoTree.id);
  const [api, setApi] = useState<LoadState>({status: 'idle'});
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

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            V
          </span>
          <div>
            <h1>Vulund</h1>
            <p>Workshop engineering tools</p>
          </div>
        </div>
        <p className="header-note">Desktop-first shell preview · demo data · no CAD processing</p>
      </header>
      <div className="layout">
        <Navigation rows={navigationRows} selectedId={selectedId} onSelect={(node) => setSelectedId(node.id)} />
        <main className="center-column" id="main-content">
          <WorkSummary nodeId={selectedId} onBack={() => setSelectedId(demoTree.id)} />
        </main>
        <ApiStatus result={api} onRetry={load} />
      </div>
    </div>
  );
}
