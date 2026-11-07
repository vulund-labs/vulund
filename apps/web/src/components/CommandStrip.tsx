import {
  Box,
  BoxSelect,
  Circle,
  Eye,
  EyeOff,
  Focus,
  Home,
  Maximize,
  Square,
  SquareDashed,
  View,
} from 'lucide-react';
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

const VIEW_ICONS: Record<StandardView, typeof Box> = {
  iso: Box,
  front: Square,
  back: SquareDashed,
  left: SquareDashed,
  right: SquareDashed,
  top: Circle,
  bottom: Circle,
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
            {(() => {
              const Icon = VIEW_ICONS[view.id];
              return <Icon size={14} strokeWidth={1.9} aria-hidden="true" />;
            })()}
          </button>
        ))}
        <button
          type="button"
          className="command-button wide"
          data-testid="fit-view"
          title="Fit to view"
          aria-label="Fit to view"
          onClick={onFit}
        >
          <Maximize size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Fit</span>
        </button>
        <button
          type="button"
          className="command-button wide"
          data-testid="reset-view"
          title="Home view"
          aria-label="Home view"
          onClick={onResetView}
        >
          <Home size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Home</span>
        </button>
        <button
          type="button"
          className="command-button wide"
          aria-pressed={state.projection === 'orthographic'}
          data-testid="toggle-projection"
          title="Toggle orthographic / perspective projection"
          onClick={() => onProjection(state.projection === 'perspective' ? 'orthographic' : 'perspective')}
        >
          <View size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>{state.projection === 'perspective' ? 'Persp' : 'Ortho'}</span>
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
          title="Isolate selection"
        >
          <Focus size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Isolate</span>
        </button>
        <button
          type="button"
          className="command-button wide"
          data-testid="hide-selection"
          disabled={!partId}
          onClick={onHideSelection}
          title="Hide selection"
        >
          {state.selection.kind === 'part' && state.hiddenPartIds.includes(state.selection.partId) ? (
            <EyeOff size={14} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Eye size={14} strokeWidth={1.9} aria-hidden="true" />
          )}
          <span>Hide</span>
        </button>
        <button
          type="button"
          className="command-button wide"
          data-testid="show-all"
          title="Show all parts"
          onClick={onShowAll}
        >
          <BoxSelect size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Show all</span>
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
