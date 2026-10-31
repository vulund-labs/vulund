import type {KeyboardEvent} from 'react';
import type {NodeKind, TreeNode} from '../data/navigation';

const KIND_LABEL: Record<NodeKind, string> = {
  workspace: 'Workspace',
  project: 'Project',
  assembly: 'Assembly',
  part: 'Part',
};

interface NavigationProps {
  rows: Array<{node: TreeNode; depth: number}>;
  selectedId: string;
  onSelect: (node: TreeNode) => void;
}

/**
 * Storage navigation. Uses an ARIA tree with one roving tab stop so arrow keys
 * move selection and Home/End jump to the ends of the hierarchy.
 */
export function Navigation({rows, selectedId, onSelect}: NavigationProps) {
  const selectedIndex = Math.max(
    0,
    rows.findIndex((row) => row.node.id === selectedId),
  );

  function moveTo(index: number, focusTree: boolean) {
    const next = rows[Math.min(rows.length - 1, Math.max(0, index))];
    onSelect(next.node);
    if (focusTree) {
      const element = document.getElementById(`nav-item-${next.node.id}`);
      element?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const current = rows[selectedIndex];
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(selectedIndex + 1, true);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(selectedIndex - 1, true);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (current.node.children?.length) moveTo(selectedIndex + 1, true);
        break;
      case 'ArrowLeft': {
        event.preventDefault();
        if (current.depth === 0) break;
        let index = selectedIndex - 1;
        while (index > 0 && rows[index].depth > current.depth - 1) index -= 1;
        moveTo(index, true);
        break;
      }
      case 'Home':
        event.preventDefault();
        moveTo(0, true);
        break;
      case 'End':
        event.preventDefault();
        moveTo(rows.length - 1, true);
        break;
      default:
        break;
    }
  }

  return (
    <nav className="panel storage-panel" aria-labelledby="storage-heading">
      <div className="panel-heading">
        <h2 id="storage-heading">Storage</h2>
        <p className="eyebrow">DEMO content only</p>
      </div>
      <ul
        className="tree"
        role="tree"
        aria-label="Demo workspace hierarchy"
        onKeyDown={handleKeyDown}
      >
        {rows.map(({node, depth}, index) => {
          const selected = node.id === selectedId;
          return (
            <li
              key={node.id}
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={selected}
              aria-expanded={node.children?.length ? true : undefined}
            >
              <button
                type="button"
                id={`nav-item-${node.id}`}
                className={`tree-item ${selected ? 'is-selected' : ''}`}
                style={{paddingInlineStart: `${0.75 + depth * 1.1}rem`}}
                tabIndex={index === selectedIndex ? 0 : -1}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(node)}
              >
                <span className={`kind-badge kind-${node.kind}`}>{KIND_LABEL[node.kind]}</span>
                <span className="tree-name">{node.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="panel-footnote">
        Chat, upload and processing are planned and disabled. This shell does not perform CAD work.
      </p>
    </nav>
  );
}
