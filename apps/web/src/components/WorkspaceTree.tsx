import {useEffect, useRef, useState, type KeyboardEvent} from 'react';
import {
  Boxes,
  ChevronDown,
  CircleDot,
  ChevronRight,
  FileBox,
  FileCog,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
import type {AssemblyState} from '../assembly/state';
import {isVisible} from '../assembly/AssemblyViewer';
import {
  ancestorsOf,
  buildRows,
  collectFolderIds,
  type TreeRow,
  type WorkspaceNode,
} from '../data/workspaces';

interface WorkspaceTreeProps {
  workspaces: WorkspaceNode[];
  expanded: Set<string>;
  filter: string;
  state: AssemblyState;
  selectedDocId: string;
  onFilter: (value: string) => void;
  onToggleExpanded: (id: string) => void;
  onOpenDocument: (doc: TreeRow) => void;
  onSelectPart: (partId: string) => void;
  onAddWorkspace: () => void;
  onAddFolder: (parentId: string) => void;
  onRename: (id: string) => void;
  onRenameWorkspace: (id: string) => void;
  onDelete: (id: string) => void;
  onDeleteWorkspace: (id: string) => void;
  /** Component nodes shown beneath an expanded assembly document. */
  components: Record<string, Array<{id: string; name: string}>>;
}

interface MenuState {
  id: string;
  kind: 'workspace' | 'folder';
  x: number;
  y: number;
}

/**
 * Workspace → nested folders → documents tree with a contextual action menu.
 * Folder labels open the menu; the chevron only expands/collapses.
 */
export function WorkspaceTree(props: WorkspaceTreeProps) {
  const {
    workspaces,
    expanded,
    filter,
    state,
    selectedDocId,
    onFilter,
    onToggleExpanded,
    onOpenDocument,
    onSelectPart,
    onAddWorkspace,
    onAddFolder,
    onRename,
    onRenameWorkspace,
    onDelete,
    onDeleteWorkspace,
    components,
  } = props;
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [focusedId, setFocusedId] = useState<string>(selectedDocId);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const rows = buildRows(workspaces, expanded, filter, components);
  const selectedPartId = state.selection.kind === 'part' ? state.selection.partId : null;
  const focusedIndex = Math.max(0, rows.findIndex((row) => row.id === focusedId));

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  function openMenu(row: TreeRow, element: HTMLElement) {
    if (row.kind === 'workspace') {
      const rect = element.getBoundingClientRect();
      setMenu({id: row.id, kind: 'workspace', x: rect.left, y: rect.bottom + 2});
    } else if (row.kind === 'folder') {
      const rect = element.getBoundingClientRect();
      setMenu({id: row.id, kind: 'folder', x: rect.left, y: rect.bottom + 2});
    }
  }

  /**
   * Moves the roving tab stop and real DOM focus to a row. If the move expands
   * ancestors (revealing component rows), focus is re-applied after the render
   * so the element that receives focus is the row the user actually landed on.
   */
  function focusRow(index: number) {
    const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
    if (!next) return;
    setFocusedId(next.id);
    const apply = () => document.getElementById(`assembly-node-${next.id}`)?.focus();
    apply();
    requestAnimationFrame(apply);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const current = rows[focusedIndex];
    if (!current) return;
    const select = () => {
      if (current.kind === 'folder' || current.kind === 'workspace') onToggleExpanded(current.id);
      else if (current.kind === 'assembly') onOpenDocument(current);
      // Components are the selectable leaf nodes: Enter/Space must drive the
      // same shared selection as a viewport or BOM click.
      else if (current.kind === 'component' && current.partId) onSelectPart(current.partId);
    };
    // Action buttons inside a row keep their own native activation.
    const fromActionButton = Boolean(
      (event.target as HTMLElement).closest('button.chevron-button, button.icon-button'),
    );
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusRow(focusedIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusRow(focusedIndex - 1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (current.hasChildren && !expanded.has(current.id)) onToggleExpanded(current.id);
        else focusRow(focusedIndex + 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        if (current.hasChildren && expanded.has(current.id)) onToggleExpanded(current.id);
        else if (current.depth > 0) {
          let index = focusedIndex - 1;
          while (index > 0 && rows[index].depth >= current.depth) index -= 1;
          focusRow(index);
        }
        break;
      case 'Home':
        event.preventDefault();
        focusRow(0);
        break;
      case 'End':
        event.preventDefault();
        focusRow(rows.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (fromActionButton) break;
        event.preventDefault();
        select();
        break;
      case 'ContextMenu':
        event.preventDefault();
        openMenu(current, document.getElementById(`ws-row-${current.id}`) as HTMLElement);
        break;
      default:
        break;
    }
  }

  const ancestors = ancestorsOf(workspaces, selectedDocId);

  return (
    <section className="panel workspace-panel" aria-labelledby="workspaces-heading">
      <div className="tree-heading">
        <h2 id="workspaces-heading">Workspaces</h2>
        <button
          type="button"
          className="icon-button"
          data-testid="add-workspace"
          aria-label="New workspace"
          title="New workspace"
          onClick={onAddWorkspace}
        >
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="tree-search">
        <label className="visually-hidden" htmlFor="workspace-filter">
          Filter workspaces
        </label>
        <input
          id="workspace-filter"
          type="search"
          placeholder="Filter…"
          value={filter}
          data-testid="tree-search"
          onChange={(event) => onFilter(event.target.value)}
        />
      </div>
      {rows.length === 0 ? <p className="tree-empty">Nothing matches “{filter}”.</p> : null}
      <ul className="tree" role="tree" aria-label="Workspace tree" onKeyDown={handleKeyDown}>
        {rows.map((row, index) => {
          const isDoc = row.kind === 'assembly' || row.kind === 'part';
          const isComponent = row.kind === 'component';
          const isOpenDoc = row.kind === 'assembly' && row.id === selectedDocId;
          const componentSelected = isComponent && row.partId === selectedPartId;
          const inPath = isOpenDoc || ancestors.includes(row.id);
          // Exactly one node reflects the shared selection: the selected
          // component when one is selected, otherwise the open document.
          const selectionNodeSelected = isComponent
            ? componentSelected
            : selectedPartId === null && isOpenDoc;
          const hiddenPart = isComponent && row.partId ? !isVisible(state, row.partId) : false;
          return (
            <li
              key={row.id}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-selected={selectionNodeSelected}
              aria-expanded={row.hasChildren ? row.expanded : undefined}
            >
              <div
                id={`ws-row-${row.id}`}
                className={`tree-row ${selectionNodeSelected ? 'is-selected' : ''} ${(inPath || (isComponent && !componentSelected)) ? 'is-path' : ''}`}
                style={{paddingInlineStart: `${0.25 + row.depth * 0.72}rem`}}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    className="chevron-button"
                    aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.name}`}
                    aria-expanded={row.expanded}
                    data-testid={`chevron-${row.id}`}
                    onClick={() => onToggleExpanded(row.id)}
                  >
                    {row.expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                  </button>
                ) : (
                  <span className="chevron-spacer" aria-hidden="true" />
                )}
                <button
                  type="button"
                  id={`assembly-node-${row.id}`}
                  className={`tree-item kind-${row.kind}`}
                  tabIndex={index === focusedIndex ? 0 : -1}
                  onFocus={() => setFocusedId(row.id)}
                  onClick={() => {
                    // Left click is ordinary selection/expansion only.
                    setFocusedId(row.id);
                    if (row.kind === 'workspace' || row.kind === 'folder') onToggleExpanded(row.id);
                    else if (row.kind === 'assembly') onOpenDocument(row);
                    else if (row.kind === 'component' && row.partId) onSelectPart(row.partId);
                    else if (row.partIds[0]) onSelectPart(row.partIds[0]);
                  }}
                  onContextMenu={(event) => {
                    // Right click opens the contextual actions menu (the
                    // keyboard equivalent is the context-menu button / Shift+F10).
                    if (row.kind !== 'workspace' && row.kind !== 'folder') return;
                    event.preventDefault();
                    setFocusedId(row.id);
                    openMenu(row, event.currentTarget);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                      if (row.kind !== 'workspace' && row.kind !== 'folder') return;
                      event.preventDefault();
                      event.stopPropagation();
                      openMenu(row, event.currentTarget);
                    }
                  }}
                >
                  <span className="tree-icon" aria-hidden="true">
                    {row.kind === 'workspace' ? (
                      <Boxes size={13} />
                    ) : row.kind === 'folder' ? (
                      row.expanded ? <FolderOpen size={13} /> : <Folder size={13} />
                    ) : row.kind === 'assembly' ? (
                      <FileBox size={13} />
                    ) : row.kind === 'component' ? (
                      <CircleDot size={13} />
                    ) : (
                      <FileCog size={13} />
                    )}
                  </span>
                  <span className={`tree-name ${hiddenPart ? 'is-hidden' : ''}`}>{row.name}</span>
                </button>
                {row.kind === 'folder' ? (
                  <button
                    type="button"
                    className="icon-button"
                    data-testid={`folder-actions-${row.id}`}
                    aria-label={`Actions for ${row.name}`}
                    title="Folder actions (or right-click the folder)"
                    aria-haspopup="menu"
                    onClick={(event) => openMenu(row, event.currentTarget)}
                  >
                    <MoreHorizontal size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {menu ? (
        <div
          ref={menuRef}
          className="context-menu"
          role="menu"
          aria-label={menu.kind === 'workspace' ? 'Workspace actions' : 'Folder actions'}
          style={{left: menu.x, top: menu.y}}
          data-testid="context-menu"
        >
          {menu.kind === 'workspace' ? (
            <>
              <button type="button" role="menuitem" onClick={() => {onAddFolder(menu.id); setMenu(null);}}>
                <FolderPlus size={13} aria-hidden="true" /> New folder
              </button>
              <button type="button" role="menuitem" onClick={() => {onRenameWorkspace(menu.id); setMenu(null);}}>
                <Pencil size={13} aria-hidden="true" /> Rename workspace
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {onDeleteWorkspace(menu.id); setMenu(null);}}
              >
                <Trash2 size={13} aria-hidden="true" /> Delete workspace and contents…
              </button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" onClick={() => {onAddFolder(menu.id); setMenu(null);}}>
                <FolderPlus size={13} aria-hidden="true" /> New folder
              </button>
              <button type="button" role="menuitem" onClick={() => {onRename(menu.id); setMenu(null);}}>
                <Pencil size={13} aria-hidden="true" /> Rename folder
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {onDelete(menu.id); setMenu(null);}}
              >
                <Trash2 size={13} aria-hidden="true" /> Delete folder and contents…
              </button>
            </>
          )}
        </div>
      ) : null}
      <p className="panel-footnote">
        Left click selects or expands. Right click a workspace or folder for its menu, or use the actions button
        (keyboard: Shift+F10). Demo data only — edits are stored in this browser.
      </p>
    </section>
  );
}

export {collectFolderIds};
