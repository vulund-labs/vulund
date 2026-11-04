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

/** List view: every part instance as a row, sharing the same selection state. */
export function PartsList({state, onSelect, onToggleVisibility, onShow, onIsolate}: PartsListProps) {
  const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;
  return (
    <section className="parts-list" aria-labelledby="parts-list-heading">
      <h3 id="parts-list-heading">Parts list</h3>
      <table>
        <caption className="visually-hidden">Demo assembly parts, one row per independently selectable instance</caption>
        <thead>
          <tr>
            <th scope="col">Component</th>
            <th scope="col">Type</th>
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
            const quantity = assemblyParts.filter((candidate) => candidate.nodeName.startsWith(part.category === 'planet' ? 'planet_gear' : part.category === 'pin' ? 'planet_pin' : 'never')).length;
            return (
              <tr key={part.id} className={selected ? 'is-selected' : undefined} data-selected={selected}>
                <th scope="row">
                  <button
                    type="button"
                    className="part-link"
                    data-testid={`parts-list-row-${part.id}`}
                    aria-pressed={selected}
                    onClick={() => onSelect(part.id)}
                  >
                    <span className="part-index">{String(index + 1).padStart(2, '0')}</span>
                    {part.name}
                  </button>
                </th>
                <td>{CATEGORY_LABEL[part.category]}</td>
                <td>{part.category === 'planet' || part.category === 'pin' ? `1 of ${quantity}` : '1'}</td>
                <td data-testid={`parts-list-state-${part.id}`}>
                  {hidden ? 'Hidden' : isolated ? 'Isolated' : visible ? 'Visible' : 'Hidden by isolation'}
                </td>
                <td className="row-actions">
                  <button
                    type="button"
                    className="icon-toggle"
                    aria-pressed={!visible}
                    aria-label={`${visible ? 'Hide' : 'Show'} ${part.name}`}
                    // Show always reveals the part: it clears explicit hiding and
                    // isolation, so the label can never mask a part it just hid.
                    onClick={() => (visible ? onToggleVisibility(part.id) : onShow(part.id))}
                  >
                    {visible ? '◉' : '◌'}
                  </button>
                  <button
                    type="button"
                    className="icon-toggle"
                    aria-pressed={isolated}
                    aria-label={`${isolated ? 'Stop isolating' : 'Isolate'} ${part.name}`}
                    onClick={() => onIsolate(part.id)}
                  >
                    ⊚
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
