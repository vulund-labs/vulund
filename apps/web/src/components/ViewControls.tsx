import type {AssemblyState, ViewMode} from '../assembly/state';

interface ViewControlsProps {
  state: AssemblyState;
  onMode: (mode: ViewMode) => void;
  onExplosion: (value: number) => void;
  onResetExplosion: () => void;
  onFit: () => void;
  onResetView: () => void;
}

const MODES: Array<{id: ViewMode; label: string}> = [
  {id: 'list', label: 'List'},
  {id: 'assembled', label: 'Assembled'},
  {id: 'exploded', label: 'Exploded'},
];

/** View switch, reversible explosion slider and fit/reset controls. */
export function ViewControls({state, onMode, onExplosion, onResetExplosion, onFit, onResetView}: ViewControlsProps) {
  const explosionPercent = Math.round(state.explosion * 100);
  return (
    <div className="view-controls" role="toolbar" aria-label="Assembly view controls">
      <div className="mode-switch" role="group" aria-label="View mode">
        {MODES.map((mode) => (
          <button
            key={mode.id}
            type="button"
            data-testid={`mode-${mode.id}`}
            className={state.mode === mode.id ? 'is-active' : undefined}
            aria-pressed={state.mode === mode.id}
            onClick={() => onMode(mode.id)}
          >
            {mode.label}
          </button>
        ))}
      </div>
      <div className="explode-control">
        <label htmlFor="explode-slider">Explosion</label>
        <input
          id="explode-slider"
          data-testid="explode-slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={explosionPercent}
          aria-valuetext={`${explosionPercent}% exploded`}
          onChange={(event) => onExplosion(Number(event.target.value) / 100)}
        />
        <output htmlFor="explode-slider" data-testid="explode-value">
          {explosionPercent}%
        </output>
        <button type="button" className="text-button compact" data-testid="reset-explosion" onClick={onResetExplosion}>
          Reset
        </button>
      </div>
      <div className="view-actions">
        <button type="button" className="text-button compact" data-testid="fit-view" onClick={onFit}>
          Fit
        </button>
        <button type="button" className="text-button compact" data-testid="reset-view" onClick={onResetView}>
          Reset view
        </button>
      </div>
    </div>
  );
}
