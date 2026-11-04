import {DISPLAY_MODES, STANDARD_VIEWS, type AssemblyState, type StandardView} from '../assembly/state';

interface CommandStripProps {
  state: AssemblyState;
  onView: (view: StandardView) => void;
  onFit: () => void;
  onResetView: () => void;
  onProjection: (projection: 'perspective' | 'orthographic') => void;
  onDisplay: (display: AssemblyState['display']) => void;
  onIsolateSelection: () => void;
  onHideSelection: () => void;
  onShowAll: () => void;
}

const VIEW_ICONS: Record<StandardView, string> = {
  iso: '◇',
  front: '▣',
  back: '▢',
  left: '◧',
  right: '◨',
  top: '▤',
  bottom: '▥',
};

/** Compact command strip grouped into View, Selection and Display. */
export function CommandStrip({
  state,
  onView,
  onFit,
  onResetView,
  onProjection,
  onDisplay,
  onIsolateSelection,
  onHideSelection,
  onShowAll,
}: CommandStripProps) {
  const partId = state.selection.kind === 'part' ? state.selection.partId : null;
  return (
    <nav className="command-strip" aria-label="Assembly commands">
      <div className="command-group" role="group" aria-label="View">
        <span className="command-group-label">View</span>
        {STANDARD_VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className="command-button"
            title={view.label}
            aria-label={`${view.label} view`}
            data-testid={`view-${view.id}`}
            onClick={() => onView(view.id)}
          >
            <span aria-hidden="true">{VIEW_ICONS[view.id]}</span>
          </button>
        ))}
        <button type="button" className="command-button wide" data-testid="fit-view" onClick={onFit}>
          Fit
        </button>
        <button type="button" className="command-button wide" data-testid="reset-view" onClick={onResetView}>
          Home
        </button>
        <button
          type="button"
          className="command-button wide"
          aria-pressed={state.projection === 'orthographic'}
          data-testid="toggle-projection"
          title="Toggle orthographic / perspective projection"
          onClick={() => onProjection(state.projection === 'perspective' ? 'orthographic' : 'perspective')}
        >
          {state.projection === 'perspective' ? 'Persp' : 'Ortho'}
        </button>
      </div>

      <div className="command-group" role="group" aria-label="Selection">
        <span className="command-group-label">Selection</span>
        <button
          type="button"
          className="command-button wide"
          data-testid="isolate-selection"
          disabled={!partId}
          onClick={onIsolateSelection}
        >
          Isolate
        </button>
        <button
          type="button"
          className="command-button wide"
          data-testid="hide-selection"
          disabled={!partId}
          onClick={onHideSelection}
        >
          Hide
        </button>
        <button type="button" className="command-button wide" data-testid="show-all" onClick={onShowAll}>
          Show all
        </button>
      </div>

      <div className="command-group" role="group" aria-label="Display">
        <span className="command-group-label">Display</span>
        <label className="command-select">
          <span className="visually-hidden">Display mode</span>
          <select
            data-testid="display-mode"
            value={state.display}
            onChange={(event) => onDisplay(event.target.value as AssemblyState['display'])}
          >
            {DISPLAY_MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </nav>
  );
}
