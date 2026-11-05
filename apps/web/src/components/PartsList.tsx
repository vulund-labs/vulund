import {Circle, CircleDashed, Disc, Eye, EyeOff, Focus, Hexagon, Pin} from 'lucide-react';
import {assemblyParts} from '../data/assembly';
import type {AssemblyState} from '../assembly/state';
import {isVisible} from '../assembly/AssemblyViewer';

interface PartsListProps {
  state: AssemblyState;
  onSelect: (partId: string) => void;
  onToggleVisibility: (partId: string) => void;
  onShow: (partId: string) => void;
  onIsolate: (partId: string) => void;
}

const CATEGORY_LABEL: Record<string, string> = {
  carrier: 'Carrier',
  ring: 'Ring',
  sun: 'Sun',
  planet: 'Planet',
  pin: 'Pin',
};

const CATEGORY_ICON: Record<string, typeof Disc> = {
  carrier: Hexagon,
  ring: CircleDashed,
  sun: Circle,
  planet: Disc,
  pin: Pin,
};

/** Dense parts/BOM grid; every row shares the one selection state. */
export function PartsList({state, onSelect, onToggleVisibility, onShow, onIsolate}: PartsListProps) {
  const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;
  const visibleCount = assemblyParts.filter((part) => isVisible(state, part.id)).length;
  return (
    <section className="parts-grid" aria-labelledby="parts-list-heading" data-testid="parts-grid">
      <div className="grid-heading">
        <h3 id="parts-list-heading">Parts / BOM</h3>
        <span className="panel-count">
          {visibleCount}/{assemblyParts.length} visible
        </span>
      </div>
      <div className="grid-scroll">
        <table>
          <caption className="visually-hidden">
            Demo assembly parts, one row per independently selectable instance
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Component</th>
              <th scope="col">Type</th>
              <th scope="col">Mesh node</th>
              <th scope="col">Qty</th>
              <th scope="col">State</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {assemblyParts.map((part, index) => {
              const selected = selectedId === part.id;
              const visible = isVisible(state, part.id);
              const hidden = state.hiddenPartIds.includes(part.id);
              const isolated = state.isolatedPartId === part.id;
              const repeat = part.category === 'planet' || part.category === 'pin';
              const quantity = repeat
                ? assemblyParts.filter((candidate) => candidate.category === part.category).length
                : 1;
              return (
                <tr key={part.id} className={selected ? 'is-selected' : undefined} data-selected={selected}>
                  <td className="cell-index">{String(index + 1).padStart(2, '0')}</td>
                  <th scope="row">
                    <button
                      type="button"
                      className="part-link"
                      data-testid={`parts-list-row-${part.id}`}
                      aria-pressed={selected}
                      onClick={() => onSelect(part.id)}
                    >
                      <span className="part-icon" aria-hidden="true">
                        {(() => {
                          const Icon = CATEGORY_ICON[part.category];
                          return <Icon size={12} strokeWidth={1.9} />;
                        })()}
                      </span>
                      {part.name}
                    </button>
                  </th>
                  <td>{CATEGORY_LABEL[part.category]}</td>
                  <td>
                    <code>{part.nodeName}</code>
                  </td>
                  <td>{repeat ? `1 / ${quantity}` : '1'}</td>
                  <td data-testid={`parts-list-state-${part.id}`}>
                    <span className={`state-chip ${!visible ? 'is-off' : isolated ? 'is-iso' : 'is-on'}`}>
                      {hidden ? 'Hidden' : isolated ? 'Isolated' : visible ? 'Visible' : 'Hidden by isolation'}
                    </span>
                  </td>
                  <td className="row-actions">
                    <button
                      type="button"
                      className="icon-toggle"
                      aria-pressed={!visible}
                      aria-label={`${visible ? 'Hide' : 'Show'} ${part.name}`}
                      title={visible ? 'Hide part' : 'Show part'}
                      onClick={() => (visible ? onToggleVisibility(part.id) : onShow(part.id))}
                    >
                      {visible ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className="icon-toggle"
                      aria-pressed={isolated}
                      aria-label={`${isolated ? 'Stop isolating' : 'Isolate'} ${part.name}`}
                      title={isolated ? 'Stop isolating' : 'Isolate part'}
                      onClick={() => onIsolate(part.id)}
                    >
                      <Focus size={13} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
