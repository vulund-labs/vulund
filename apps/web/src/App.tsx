import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {fetchCapabilities, type CapabilitiesResult} from './api/capabilities';
import {AssemblyViewer} from './assembly/AssemblyViewer';
import {assemblyParts, partsById} from './data/assembly';
import {assemblyReducer, initialAssemblyState, type DisplayMode, type StandardView, type ViewMode} from './assembly/state';
import {WorkspaceTree} from './components/WorkspaceTree';
import {SidebarResizer} from './components/SidebarResizer';
import {NavigationControl} from './components/NavigationControl';
import {usePersistedState, isNumberInRange} from './hooks/usePersistedState';
import {isNavigationPreset, type NavigationPreset, type ViewerTool} from './assembly/navigation';
import {
  ancestorsOf,
  buildRows,
  defaultWorkspaces,
  findFolder,
  loadWorkspaces,
  mapTree,
  saveWorkspaces,
  type DocumentNode,
  type FolderNode,
  type WorkspaceEntry,
  type WorkspaceNode,
} from './data/workspaces';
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

/** Component nodes shown under an expanded assembly document. */
const ASSEMBLY_COMPONENTS: Record<string, Array<{id: string; name: string}>> = {
  'doc-assembly': assemblyParts.map((part) => ({id: part.id, name: part.name})),
};

const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 440;
let idCounter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(idCounter += 1)}`;

/** Removes entries by id, returning the tree and what was removed. */
function removeEntries(
  entries: WorkspaceEntry[],
  ids: Set<string>,
): {kept: WorkspaceEntry[]; removedDocs: number; removedFolders: number} {
  let removedDocs = 0;
  let removedFolders = 0;
  const kept: WorkspaceEntry[] = [];
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      if (entry.kind === 'folder') {
        removedFolders += 1;
        const countChildren = (child: FolderNode) => {
          for (const nested of child.children) {
            if (nested.kind === 'folder') {
              removedFolders += 1;
              countChildren(nested);
            } else removedDocs += 1;
          }
        };
        countChildren(entry);
        removedDocs += entry.children.filter((child) => child.kind !== 'folder').length;
      } else removedDocs += 1;
      continue;
    }
    if (entry.kind === 'folder') {
      const child = removeEntries(entry.children, ids);
      removedDocs += child.removedDocs;
      removedFolders += child.removedFolders;
      kept.push({...entry, children: child.kept});
    } else kept.push(entry);
  }
  return {kept, removedDocs, removedFolders};
}

function insertFolder(entries: WorkspaceEntry[], parentId: string, folder: FolderNode): WorkspaceEntry[] {
  return entries.map((entry) =>
    entry.kind === 'folder'
      ? entry.id === parentId
        ? {...entry, children: [...entry.children, folder]}
        : {...entry, children: insertFolder(entry.children, parentId, folder)}
      : entry,
  );
}

function renameEntry(entries: WorkspaceEntry[], id: string, name: string): WorkspaceEntry[] {
  return entries.map((entry) => {
    if (entry.id === id) return {...entry, name};
    return entry.kind === 'folder' ? {...entry, children: renameEntry(entry.children, id, name)} : entry;
  });
}

function firstFolder(workspaces: WorkspaceNode[]): string | null {
  const row = buildRows(workspaces, new Set(workspaces.flatMap((workspace) => [workspace.id])));
  return row.find((entry) => entry.kind === 'folder')?.id ?? null;
}

export function App() {
  const [state, dispatch] = useReducer(assemblyReducer, initialAssemblyState);
  const [workspaces, setWorkspaces] = useState<WorkspaceNode[]>(() => loadWorkspaces());
  // Mirrors the latest workspaces for callbacks that must stay identity-stable.
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const [selectedDocId, setSelectedDocId] = useState('doc-assembly');
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['ws-demo', 'folder-projects', 'folder-drivetrain']),
  );
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [preset, setPreset] = usePersistedState<NavigationPreset>('vulund.nav-preset.v1', 'solidworks', isNavigationPreset);
  const [tool, setTool] = useState<ViewerTool>('orbit');
  const [sidebarWidth, setSidebarWidth] = usePersistedState<number>(
    'vulund.sidebar-width.v1',
    258,
    isNumberInRange(SIDEBAR_MIN, SIDEBAR_MAX),
  );

  useEffect(() => {
    saveWorkspaces(workspaces);
  }, [workspaces]);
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

  const selectPart = useCallback(
    (partId: string | null) => {
      dispatch({type: 'select', selection: partId ? {kind: 'part', partId} : {kind: 'assembly'}});
      if (!partId) return;
      // Reveal the matching component row and every ancestor folder.
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const id of ancestorsOf(workspacesRef.current, 'doc-assembly')) next.add(id);
        next.add('doc-assembly');
        return next;
      });
    },
    [],
  );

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

  const openDocument = (row: {id: string; partIds: string[]}) => {
    setSelectedDocId(row.id);
    setExpanded((previous) => new Set([...previous, ...ancestorsOf(workspaces, row.id)]));
    // Opening a document selects the whole assembly; components are chosen
    // explicitly from the tree, viewport, BOM or inspector.
    dispatch({type: 'select', selection: {kind: 'assembly'}});
  };

  const addWorkspace = () => {
    const name = window.prompt('New workspace name', 'Workspace');
    if (!name?.trim()) return;
    const id = nextId('ws');
    setWorkspaces((previous) => [...previous, {id, kind: 'workspace', name: name.trim(), children: []}]);
    setExpanded((previous) => new Set([...previous, id]));
    setNotice(`Created workspace “${name.trim()}”.`);
  };

  const addFolder = (parentId: string) => {
    const name = window.prompt('New folder name', 'New folder');
    if (!name?.trim()) return;
    const folder: FolderNode = {id: nextId('folder'), kind: 'folder', name: name.trim(), children: []};
    setWorkspaces((previous) =>
      previous.map((workspace) =>
        workspace.id === parentId
          ? {...workspace, children: [...workspace.children, folder]}
          : {...workspace, children: insertFolder(workspace.children, parentId, folder)},
      ),
    );
    setExpanded((previous) => new Set([...previous, parentId, folder.id]));
    setNotice(`Created folder “${folder.name}”.`);
  };

  const renameFolder = (id: string) => {
    const folder = findFolder(workspaces, id);
    const name = window.prompt('Rename folder', folder?.name ?? '');
    if (!name?.trim() || !folder) return;
    setWorkspaces((previous) => previous.map((workspace) => ({...workspace, children: renameEntry(workspace.children, id, name.trim())})));
    setNotice(`Renamed folder to “${name.trim()}”.`);
  };

  const renameWorkspace = (id: string) => {
    const workspace = workspaces.find((entry) => entry.id === id);
    const name = window.prompt('Rename workspace', workspace?.name ?? '');
    if (!name?.trim() || !workspace) return;
    setWorkspaces((previous) => previous.map((entry) => (entry.id === id ? {...entry, name: name.trim()} : entry)));
    setNotice(`Renamed workspace to “${name.trim()}”.`);
  };

  const deleteFolder = (id: string) => {
    const folder = findFolder(workspaces, id);
    if (!folder) return;
    const removed = removeEntries([folder], new Set([id]));
    const documents = removed.removedDocs;
    const confirmed = window.confirm(
      `Delete folder “${folder.name}” and everything inside it? ` +
        `This permanently removes ${documents} document${documents === 1 ? '' : 's'} and ` +
        `${removed.removedFolders} nested folder${removed.removedFolders === 1 ? '' : 's'} from this demo workspace.`,
    );
    if (!confirmed) return;
    setWorkspaces((previous) => previous.map((workspace) => ({...workspace, children: removeEntries(workspace.children, new Set([id])).kept})));
    if (buildRows(workspaces, new Set()).some((row) => row.id === selectedDocId)) {
      const next = firstFolder(workspaces);
      if (next) setSelectedDocId(next);
    }
    setNotice(`Deleted folder “${folder.name}” and ${documents} document${documents === 1 ? '' : 's'}.`);
  };

  const deleteWorkspace = (id: string) => {
    const workspace = workspaces.find((entry) => entry.id === id);
    if (!workspace) return;
    const confirmed = window.confirm(
      `Delete workspace “${workspace.name}” and all of its folders and documents? This cannot be undone in this demo.`,
    );
    if (!confirmed) return;
    setWorkspaces((previous) => previous.filter((entry) => entry.id !== id));
    setNotice(`Deleted workspace “${workspace.name}”.`);
  };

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

      <div className="command-row">
        <NavigationControl preset={preset} tool={tool} onPreset={setPreset} onTool={setTool} />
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
      </div>

      <div
        className="workbench-body"
        data-mode={state.mode}
        style={{['--sidebar-width' as string]: `${sidebarWidth}px`}}
      >
        <div className="left-column">
          <aside className="rail rail-left" aria-label="Workspace structure">
          <WorkspaceTree
            workspaces={workspaces}
            expanded={expanded}
            filter={filter}
            state={state}
            selectedDocId={selectedDocId}
            onFilter={setFilter}
            onToggleExpanded={(id) =>
              setExpanded((previous) => {
                const next = new Set(previous);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onOpenDocument={openDocument}
            onSelectPart={(partId) => selectPart(partId)}
            onAddWorkspace={addWorkspace}
            onAddFolder={addFolder}
            onRename={renameFolder}
            onRenameWorkspace={renameWorkspace}
            onDelete={deleteFolder}
            onDeleteWorkspace={deleteWorkspace}
            components={ASSEMBLY_COMPONENTS}
          />
          </aside>
          <SidebarResizer width={sidebarWidth} min={SIDEBAR_MIN} max={SIDEBAR_MAX} onWidth={setSidebarWidth} />
        </div>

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
              <AssemblyViewer
                state={state}
                onPick={handlePick}
                onViewerReady={setViewerReady}
                preset={preset}
                tool={tool}
                onTool={setTool}
              />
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
