import {Eye, EyeOff, Focus, FocusIcon} from 'lucide-react';
import {partsById} from '../data/assembly';
import type {AssemblyState} from '../assembly/state';

interface SelectionOutputsProps {
  state: AssemblyState;
  onIsolate: (partId: string | null) => void;
  onToggleVisibility: (partId: string) => void;
}

const CATEGORY_MEANING: Record<string, string> = {
  carrier: 'Carries the planet pins; the output member in this simplified train.',
  ring: 'Outer internal gear, treated here as the fixed reaction member.',
  sun: 'Central input gear driven by the shaft.',
  planet: 'Orbits between the sun and ring gear.',
  pin: 'Locates a planet gear on the carrier.',
};

/**
 * Right column: contextual facts for the current shared selection plus the
 * truthful capability status. Nothing here measures or prices geometry.
 */
export function SelectionOutputs({state, onIsolate, onToggleVisibility}: SelectionOutputsProps) {
  const part = state.selection.kind === 'part' ? partsById.get(state.selection.partId) : undefined;
  const hidden = part ? state.hiddenPartIds.includes(part.id) : false;
  const isolated = part ? state.isolatedPartId === part.id : false;

  return (
    <section className="panel outputs-panel" aria-labelledby="selection-heading" aria-live="polite">
      <div className="panel-heading">
        <h2 id="selection-heading">Selection</h2>
        <p className="eyebrow">Contextual outputs</p>
      </div>
      {part ? (
        <>
          <h3 className="selection-name" data-testid="selection-name">
            {part.name}
          </h3>
          <p className="selection-summary">{part.summary}</p>
          <dl className="selection-facts">
            <div>
              <dt>Selection ID</dt>
              <dd>
                <code data-testid="selection-id">{part.id}</code>
              </dd>
            </div>
            <div>
              <dt>Mesh node</dt>
              <dd>
                <code>{part.nodeName}</code>
              </dd>
            </div>
            <div>
              <dt>Function</dt>
              <dd>{CATEGORY_MEANING[part.category]}</dd>
            </div>
            <div>
              <dt>Visibility</dt>
              <dd data-testid="selection-visibility">{hidden ? 'Hidden' : isolated ? 'Isolated' : 'Visible'}</dd>
            </div>
            <div>
              <dt>Explosion offset</dt>
              <dd>{state.mode === 'exploded' ? `${(state.explosion * part.explodeDistance * 1000).toFixed(0)} mm` : 'Assembled'}</dd>
            </div>
            <div>
              <dt>Engineering data</dt>
              <dd>Not available — analysis planned</dd>
            </div>
          </dl>
          <div className="selection-actions" data-testid="selection-actions">
            <button
              type="button"
              className="text-button icon-text"
              title={hidden ? 'Show part in viewport' : 'Hide part from viewport'}
              onClick={() => onToggleVisibility(part.id)}
            >
              {hidden ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
              {hidden ? 'Show part' : 'Hide part'}
            </button>
            <button
              type="button"
              className="text-button icon-text"
              title={isolated ? 'Stop isolating' : 'Isolate this part'}
              onClick={() => onIsolate(isolated ? null : part.id)}
            >
              {isolated ? <FocusIcon size={13} aria-hidden="true" /> : <Focus size={13} aria-hidden="true" />}
              {isolated ? 'Stop isolate' : 'Isolate'}
            </button>
          </div>
        </>
      ) : (
        <div className="selection-assembly" data-testid="selection-assembly">
          <h3 className="selection-name">Planetary gearbox</h3>
          <p className="selection-summary">
            Nine independently selectable components: carrier plate, ring gear, sun gear, three planet gears and three
            planet pins. Click a component in the viewport, tree or parts list.
          </p>
          <dl className="selection-facts">
            <div>
              <dt>Source</dt>
              <dd>Demo mesh, MIT licence</dd>
            </div>
            <div>
              <dt>Components</dt>
              <dd>9</dd>
            </div>
            <div>
              <dt>Measurements</dt>
              <dd>Not available — planned</dd>
            </div>
          </dl>
        </div>
      )}
      <p className="capability-note" data-testid="capability-note">
        Read-only inspection of a demo mesh. No STEP/DXF import, CAD analysis, measurements or quoting exist in this
        build.
      </p>
    </section>
  );
}
