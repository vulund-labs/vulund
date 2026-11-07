/**
 * Viewport navigation presets.
 *
 * Each preset maps physical input to camera intent. The mapping is data so the
 * UI hint, the tool buttons and the camera-controls adapter all read the same
 * source, and so tests can assert the mapping without simulating every device.
 *
 * References consulted for the presets:
 * - camera-controls README: mouseButtons / touches / wheel ACTION model.
 * - Autodesk 3D navigation docs: AutoCAD middle-button pan, Shift+middle orbit.
 * - SolidWorks mouse-gesture docs: middle-button rotate, Ctrl+middle pan,
 *   Shift+middle zoom.
 * - MDN WheelEvent: trackpad pinch arrives as a wheel event with ctrlKey set.
 */

export type NavigationPreset = 'trackpad' | 'mouse' | 'autocad' | 'solidworks';

export type ViewerTool = 'orbit' | 'pan' | 'zoom';

/** What a bare drag on each mouse button does in a preset. */
export interface PresetMapping {
  leftDrag?: ViewerTool;
  middleDrag: ViewerTool;
  ctrlMiddleDrag: ViewerTool;
  shiftMiddleDrag: ViewerTool;
  rightDrag: ViewerTool;
  /** Plain wheel intent. */
  wheel: 'zoom' | 'pan';
  /** Wheel with ctrlKey (trackpad pinch on browsers). */
  ctrlWheel: 'zoom' | 'pan';
  /** Two-finger touch scroll (trackpad on some platforms). */
  twoFinger: 'pan' | 'zoom';
  /** When true the viewport uses visible Orbit/Pan/Zoom tools for left drag. */
  usesTools: boolean;
}

export const NAVIGATION_PRESETS: Array<{id: NavigationPreset; label: string; hint: string}> = [
  {
    id: 'trackpad',
    label: 'Trackpad',
    hint: 'Drag to orbit · two-finger scroll to pan · pinch (⌘/Ctrl+scroll) to zoom',
  },
  {id: 'mouse', label: 'Mouse', hint: 'Left drag orbit · right drag pan · wheel zoom'},
  {id: 'autocad', label: 'AutoCAD', hint: 'Middle drag pan · Shift+middle drag orbit · wheel zoom'},
  {
    id: 'solidworks',
    label: 'SolidWorks',
    hint: 'Middle drag orbit · Ctrl/⌘+middle pan · Shift+middle zoom · wheel zoom',
  },
];

export const PRESET_MAP: Record<NavigationPreset, PresetMapping> = {
  trackpad: {
    middleDrag: 'orbit',
    ctrlMiddleDrag: 'orbit',
    shiftMiddleDrag: 'zoom',
    rightDrag: 'pan',
    wheel: 'pan',
    ctrlWheel: 'zoom',
    twoFinger: 'pan',
    usesTools: true,
  },
  mouse: {
    leftDrag: 'orbit',
    middleDrag: 'zoom',
    ctrlMiddleDrag: 'pan',
    shiftMiddleDrag: 'pan',
    rightDrag: 'pan',
    wheel: 'zoom',
    ctrlWheel: 'zoom',
    twoFinger: 'pan',
    usesTools: true,
  },
  autocad: {
    middleDrag: 'pan',
    ctrlMiddleDrag: 'pan',
    shiftMiddleDrag: 'orbit',
    rightDrag: 'orbit',
    wheel: 'zoom',
    ctrlWheel: 'zoom',
    twoFinger: 'pan',
    usesTools: false,
  },
  solidworks: {
    middleDrag: 'orbit',
    ctrlMiddleDrag: 'pan',
    shiftMiddleDrag: 'zoom',
    rightDrag: 'pan',
    wheel: 'zoom',
    ctrlWheel: 'zoom',
    twoFinger: 'pan',
    usesTools: false,
  },
};

export function isNavigationPreset(value: unknown): value is NavigationPreset {
  return typeof value === 'string' && NAVIGATION_PRESETS.some((preset) => preset.id === value);
}

/**
 * Resolves the camera intent for one drag start. `tool` is the active visible
 * tool, used only when the preset maps left drag to a tool.
 */
export function resolveDragIntent(
  preset: NavigationPreset,
  modifiers: {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean},
  button: 'left' | 'middle' | 'right',
  tool: ViewerTool = 'orbit',
): ViewerTool | null {
  const mapping = PRESET_MAP[preset];
  if (button === 'left') return mapping.usesTools ? tool : mapping.leftDrag ?? null;
  if (button === 'right') return mapping.rightDrag;
  if (modifiers.ctrlKey || modifiers.metaKey) return mapping.ctrlMiddleDrag;
  if (modifiers.shiftKey) return mapping.shiftMiddleDrag;
  return mapping.middleDrag;
}

/** Wheel intent; ctrlKey marks a browser pinch gesture (MDN WheelEvent). */
export function resolveWheelIntent(preset: NavigationPreset, ctrlKey: boolean): 'zoom' | 'pan' {
  const mapping = PRESET_MAP[preset];
  return ctrlKey ? mapping.ctrlWheel : mapping.wheel;
}
