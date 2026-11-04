import {assemblyParts} from '../data/assembly';

export type ViewMode = 'list' | 'assembled' | 'exploded';

/** How the mesh is drawn. Edges are a separate cached overlay, not a rebuild. */
export type DisplayMode = 'shaded-edges' | 'shaded' | 'wireframe';

/** Standard CAD views plus an isometric default. */
export type StandardView = 'iso' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

export const DISPLAY_MODES: Array<{id: DisplayMode; label: string}> = [
  {id: 'shaded-edges', label: 'Shaded with edges'},
  {id: 'shaded', label: 'Shaded'},
  {id: 'wireframe', label: 'Wireframe'},
];

export const STANDARD_VIEWS: Array<{id: StandardView; label: string}> = [
  {id: 'iso', label: 'Isometric'},
  {id: 'front', label: 'Front'},
  {id: 'back', label: 'Back'},
  {id: 'left', label: 'Left'},
  {id: 'right', label: 'Right'},
  {id: 'top', label: 'Top'},
  {id: 'bottom', label: 'Bottom'},
];

/** Selection can be a single part, the whole assembly, or nothing yet. */
export type Selection = {kind: 'assembly'} | {kind: 'part'; partId: string};

export interface AssemblyState {
  mode: ViewMode;
  selection: Selection;
  /** Explosion position 0..1; only rendered in exploded mode. */
  explosion: number;
  /** Parts explicitly hidden by the user. */
  hiddenPartIds: string[];
  /** When set, only this part (and its ancestors) are shown. */
  isolatedPartId: string | null;
  display: DisplayMode;
  /** Projection used by the viewport camera. */
  projection: 'perspective' | 'orthographic';
  /** Monotonic counters: the viewer reacts to these without owning camera state. */
  fitRequest: number;
  resetViewRequest: number;
  viewRequest: {view: StandardView; nonce: number} | null;
}

export type AssemblyAction =
  | {type: 'set-mode'; mode: ViewMode}
  | {type: 'select'; selection: Selection}
  | {type: 'set-explosion'; value: number}
  | {type: 'reset-explosion'}
  | {type: 'toggle-visibility'; partId: string}
  | {type: 'show'; partId: string}
  | {type: 'set-isolation'; partId: string | null}
  | {type: 'set-display'; display: DisplayMode}
  | {type: 'set-projection'; projection: 'perspective' | 'orthographic'}
  | {type: 'request-fit'}
  | {type: 'request-reset-view'}
  | {type: 'request-view'; view: StandardView}
  | {type: 'show-all-parts'};

export const EXPLOSION_MAX = 1;

export const initialAssemblyState: AssemblyState = {
  mode: 'assembled',
  selection: {kind: 'assembly'},
  explosion: 0,
  hiddenPartIds: [],
  isolatedPartId: null,
  display: 'shaded-edges',
  projection: 'perspective',
  fitRequest: 0,
  resetViewRequest: 0,
  viewRequest: null,
};

const clamp01 = (value: number) => Math.min(EXPLOSION_MAX, Math.max(0, value));

export function assemblyReducer(state: AssemblyState, action: AssemblyAction): AssemblyState {
  switch (action.type) {
    case 'set-mode':
      // Switching modes preserves the explosion value and the selection, so
      // going Assembled → Exploded → Assembled is lossless.
      if (action.mode === state.mode) return state;
      return {...state, mode: action.mode, explosion: state.explosion};
    case 'select':
      return {...state, selection: action.selection};
    case 'set-explosion':
      return {...state, explosion: clamp01(action.value)};
    case 'reset-explosion':
      return {...state, explosion: 0};
    case 'toggle-visibility': {
      const hidden = state.hiddenPartIds.includes(action.partId)
        ? state.hiddenPartIds.filter((id) => id !== action.partId)
        : [...state.hiddenPartIds, action.partId];
      return {...state, hiddenPartIds: hidden};
    }
    case 'show':
      // Show is an explicit reveal: clear both hiding and any isolation that
      // would keep this part out of view.
      return {
        ...state,
        hiddenPartIds: state.hiddenPartIds.filter((id) => id !== action.partId),
        isolatedPartId: state.isolatedPartId === action.partId ? state.isolatedPartId : null,
      };
    case 'set-isolation':
      // Toggling the same part clears isolation.
      return {...state, isolatedPartId: state.isolatedPartId === action.partId ? null : action.partId};
    case 'set-display':
      return {...state, display: action.display};
    case 'set-projection':
      return {...state, projection: action.projection};
    case 'request-fit':
      return {...state, fitRequest: state.fitRequest + 1};
    case 'request-reset-view':
      return {...state, resetViewRequest: state.resetViewRequest + 1};
    case 'request-view':
      return {...state, viewRequest: {view: action.view, nonce: (state.viewRequest?.nonce ?? 0) + 1}};
    case 'show-all-parts':
      // Reveal everything: explicit hiding and isolation both cleared.
      return {...state, hiddenPartIds: [], isolatedPartId: null};
    default:
      return state;
  }
}

/** Effective visibility: hidden wins over isolation, isolation hides everything else. */
export function isPartVisible(state: AssemblyState, partId: string): boolean {
  if (state.hiddenPartIds.includes(partId)) return false;
  if (state.isolatedPartId && state.isolatedPartId !== partId) return false;
  return true;
}

export function selectionLabel(selection: Selection): string {
  if (selection.kind === 'assembly') return 'Planetary gearbox assembly';
  return assemblyParts.find((part) => part.id === selection.partId)?.name ?? 'Unknown part';
}
