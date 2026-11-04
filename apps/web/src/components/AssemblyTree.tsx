import {useMemo, useState, type KeyboardEvent} from 'react';
import {assemblyGroups, assemblyParts} from '../data/assembly';
import type {AssemblyState} from '../assembly/state';

interface TreeRow {
  id: string;
  kind: 'assembly' | 'group' | 'part';
  name: string;
  depth: number;
  partIds: string[];
}

/** Depth-first reading order: assembly → groups → their parts. */
export function treeRows(): TreeRow[] {
  const rows: TreeRow[] = [{id: 'asm-planetary', kind: 'assembly', name: 'Planetary gearbox', depth: 0, partIds: assemblyParts.map((p) => p.id)}];
  for (const group of assemblyGroups) {
    rows.push({id: group.id, kind: 'group', name: group.name, depth: 1, partIds: group.partIds});
    for (const partId of group.partIds) {
      const part = assemblyParts.find((candidate) => candidate.id === partId)!;
      rows.push({id: part.id, kind: 'part', name: part.name, depth: 2, partIds: [part.id]});
    }
  }
  return rows;
}

interface AssemblyTreeProps {
  state: AssemblyState;
  onSelect: (selection: {kind: 'assembly'} | {kind: 'part'; partId: string}) => void;
  onToggleVisibility: (partId: string) => void;
  onIsolate: (partId: string | null) => void;
}

/**
 * Assembly structure. ARIA tree with one roving tab stop: arrows move the
 * selection, Home/End jump to the ends, and Enter/Space select a node's first
 * part. Which node is "selected" mirrors the shared selection from any source.
 */
export function AssemblyTree({state, onSelect, onToggleVisibility, onIsolate}: AssemblyTreeProps) {
  const [query, setQuery] = useState('');
  const allRows = treeRows();
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return allRows;
    const matches = allRows.filter((row) => row.name.toLowerCase().includes(needle) || row.id.includes(needle));
    // Keep a matching part's ancestors visible so the tree stays a hierarchy.
    const keep = new Set(matches.map((row) => row.id));
    for (const match of matches) {
      if (match.depth === 2) {
        for (const group of allRows.filter((row) => row.depth === 1 && row.partIds.includes(match.id))) keep.add(group.id);
      }
    }
    if (matches.length) keep.add('asm-planetary');
    return allRows.filter((row) => keep.has(row.id));
  }, [allRows, query]);
  const selectedId = state.selection.kind === 'part' ? state.selection.partId : allRows[0].id;
  // Keyboard focus follows the roving tab stop and can sit on a group row even
  // though selecting a group selects its first child. Tracking it separately
  // keeps repeated ArrowUp/ArrowLeft moving through group boundaries.
  const [focusedId, setFocusedId] = useState(selectedId);
  // If selection changes from elsewhere, move the tab stop with it.
  const selectedIndex = Math.max(0, rows.findIndex((row) => row.id === selectedId));
  const focusedIndex = rows.findIndex((row) => row.id === focusedId);
  const tabStopIndex = focusedIndex >= 0 ? focusedIndex : selectedIndex;

  function selectRow(row: TreeRow) {
    if (row.kind === 'assembly') onSelect({kind: 'assembly'});
    else if (row.kind === 'part') onSelect({kind: 'part', partId: row.id});
    else onSelect({kind: 'part', partId: row.partIds[0]});
  }

  function moveTo(index: number) {
    const next = rows[Math.min(rows.length - 1, Math.max(0, index))];
    selectRow(next);
    setFocusedId(next.id);
    document.getElementById(`assembly-node-${next.id}`)?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const currentIndex = tabStopIndex;
    const current = rows[currentIndex];
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(currentIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(currentIndex - 1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (current.depth < 2) moveTo(currentIndex + 1);
        break;
      case 'ArrowLeft': {
        event.preventDefault();
        if (current.depth === 0) break;
        let index = currentIndex - 1;
        while (index > 0 && rows[index].depth > current.depth - 1) index -= 1;
        moveTo(index);
        break;
      }
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(rows.length - 1);
        break;
      case 'Enter':
      case ' ':
        // Only the node button uses the tree's activation keys; the row's
        // visibility/isolate buttons must keep their native activation.
        if (event.target !== event.currentTarget && (event.target as HTMLElement).closest('.icon-toggle')) {
          break;
        }
        event.preventDefault();
        selectRow(current);
        break;
      default:
        break;
    }
  }

  return (
    <section className="panel assembly-panel" aria-labelledby="assembly-heading">
      <div className="panel-heading tree-heading">
        <h2 id="assembly-heading">Assembly tree</h2>
        <span className="panel-count">{allRows.filter((row) => row.kind === 'part').length} parts</span>
      </div>
      <div className="tree-search">
        <label className="visually-hidden" htmlFor="tree-search-input">
          Filter assembly tree
        </label>
        <input
          id="tree-search-input"
          type="search"
          placeholder="Filter components…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          data-testid="tree-search"
        />
      </div>
      {rows.length === 0 ? <p className="tree-empty">No components match “{query}”.</p> : null}
      <ul className="tree" role="tree" aria-label="Assembly component tree" onKeyDown={handleKeyDown}>
        {rows.map((row, index) => {
          const selected = row.id === selectedId;
          const isPart = row.kind === 'part';
          const hidden = isPart && state.hiddenPartIds.includes(row.id);
          const isolated = isPart && state.isolatedPartId === row.id;
          return (
            <li
              key={row.id}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-selected={selected}
              aria-expanded={row.kind === 'assembly' || row.kind === 'group' ? true : undefined}
            >
              <div className={`tree-row ${selected ? 'is-selected' : ''}`} style={{paddingInlineStart: `${0.4 + row.depth * 0.9}rem`}}>
                <button
                  type="button"
                  id={`assembly-node-${row.id}`}
                  className={`tree-item kind-${row.kind}`}
                  tabIndex={index === tabStopIndex ? 0 : -1}
                  onClick={() => {
                    setFocusedId(row.id);
                    selectRow(row);
                  }}
                  onFocus={() => setFocusedId(row.id)}
                >
                  <span className={`kind-badge kind-${row.kind}`}>{row.kind === 'assembly' ? 'ASM' : row.kind === 'group' ? 'GRP' : 'PT'}</span>
                  <span className={`tree-name ${hidden ? 'is-hidden' : ''}`}>{row.name}</span>
                </button>
                {isPart ? (
                  <span className="tree-toggles">
                    <button
                      type="button"
                      className="icon-toggle"
                      aria-pressed={hidden}
                      aria-label={`${hidden ? 'Show' : 'Hide'} ${row.name}`}
                      title={hidden ? 'Show part' : 'Hide part'}
                      onClick={() => onToggleVisibility(row.id)}
                    >
                      {hidden ? '◌' : '◉'}
                    </button>
                    <button
                      type="button"
                      className="icon-toggle"
                      aria-pressed={isolated}
                      aria-label={`${isolated ? 'Stop isolating' : 'Isolate'} ${row.name}`}
                      title="Isolate part"
                      onClick={() => onIsolate(row.id)}
                    >
                      ⊚
                    </button>
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="panel-footnote">Node names come from the bundled demo mesh. No import, mates or BOM rollups exist.</p>
    </section>
  );
}
