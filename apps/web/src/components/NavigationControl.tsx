import {Hand, Move3d, ZoomIn} from 'lucide-react';
import {NAVIGATION_PRESETS, type NavigationPreset, type ViewerTool} from '../assembly/navigation';

interface NavigationControlProps {
  preset: NavigationPreset;
  tool: ViewerTool;
  onPreset: (preset: NavigationPreset) => void;
  onTool: (tool: ViewerTool) => void;
}

const TOOLS: Array<{id: ViewerTool; label: string; Icon: typeof Hand}> = [
  {id: 'orbit', label: 'Orbit', Icon: Move3d},
  {id: 'pan', label: 'Pan', Icon: Hand},
  {id: 'zoom', label: 'Zoom', Icon: ZoomIn},
];

/**
 * Preset dropdown plus visible tools. Simple presets (Trackpad, Mouse) drive
 * left drag through these tools; CAD presets keep their button mappings and
 * only show the contextual hint.
 */
export function NavigationControl({preset, tool, onPreset, onTool}: NavigationControlProps) {
  const active = NAVIGATION_PRESETS.find((entry) => entry.id === preset) ?? NAVIGATION_PRESETS[0];
  const usesTools = preset === 'trackpad' || preset === 'mouse';
  return (
    <div className="nav-control">
      <label className="nav-preset">
        <span className="command-group-label">Navigate</span>
        <select
          data-testid="nav-preset"
          value={preset}
          onChange={(event) => onPreset(event.target.value as NavigationPreset)}
        >
          {NAVIGATION_PRESETS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      {usesTools ? (
        <div className="tool-group" role="group" aria-label="Viewport tools">
          {TOOLS.map(({id, label, Icon}) => (
            <button
              key={id}
              type="button"
              className="tool-button"
              data-testid={`tool-${id}`}
              aria-pressed={tool === id}
              aria-label={`${label} tool`}
              title={`${label} tool`}
              onClick={() => onTool(id)}
            >
              <Icon size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
      <p className="nav-hint" data-testid="nav-hint">
        {active.hint}
      </p>
    </div>
  );
}
