import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import * as THREE from 'three';
import {DEMO_ASSET, assemblyParts} from '../data/assembly';
import {AssemblyScene, type RendererStats} from './scene';
import type {AssemblyState} from './state';
import type {NavigationPreset, ViewerTool} from './navigation';

interface ViewerProps {
  state: AssemblyState;
  onPick: (partId: string | null) => void;
  onViewerReady: (ready: boolean) => void;
  preset: NavigationPreset;
  tool: ViewerTool;
  onTool: (tool: ViewerTool) => void;
}

/**
 * Returns a manual drag intent when the preset needs a per-press override
 * (Ctrl/Shift + middle), or null to let camera-controls handle the drag.
 */
function manualIntentFor(
  scene: AssemblyScene,
  event: globalThis.PointerEvent,
): {intent: ViewerTool} | null {
  if (event.button !== 1) return null;
  const modified = event.ctrlKey || event.metaKey || event.shiftKey;
  if (!modified) return null;
  const intent = scene.resolveIntent(event, 'middle');
  return intent ? {intent} : null;
}

type LoadState = {status: 'loading'} | {status: 'ready'} | {status: 'error'; message: string};

/** Explosion offset in world metres at slider = 1, per part. */
export function explodeOffset(state: AssemblyState, partId: string): [number, number, number] {
  if (state.mode !== 'exploded') return [0, 0, 0];
  const part = assemblyParts.find((candidate) => candidate.id === partId);
  if (!part) return [0, 0, 0];
  const scale = state.explosion * part.explodeDistance;
  return [part.explodeDirection[0] * scale, part.explodeDirection[1] * scale, part.explodeDirection[2] * scale];
}

export function isVisible(state: AssemblyState, partId: string): boolean {
  if (state.hiddenPartIds.includes(partId)) return false;
  if (state.isolatedPartId && state.isolatedPartId !== partId) return false;
  return true;
}

interface ViewerHook {
  screenPointFor: (partId: string) => {x: number; y: number} | null;
  pickAt: (x: number, y: number) => string | null;
  camera: () => {position: [number, number, number]; target: [number, number, number]; distance: number};
  stats: () => RendererStats;
  triangles: () => number;
  settled: () => Promise<void>;
  orthoHeight: () => number;
  gizmoTips: () => Array<{axis: string; x: number; y: number}>;
  visibleWorldHeight: () => number;
  surfacePointAt: (x: number, y: number) => [number, number, number] | null;
  projectClientPoint: (point: [number, number, number]) => {x: number; y: number} | null;
}

/**
 * CAD-style viewport. Three.js draws shaded parts with cached edges, the shared
 * reducer owns selection/visibility/explosion, and camera-controls owns the
 * camera so standard views and fit can animate smoothly.
 */
export function AssemblyViewer({state, onPick, onViewerReady, preset, tool, onTool}: ViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<AssemblyScene | null>(null);
  const [load, setLoad] = useState<LoadState>({status: 'loading'});
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<RendererStats | null>(null);
  const [triangles, setTriangles] = useState(0);
  const manualDragRef = useRef<{intent: ViewerTool; pointerId: number; x: number; y: number} | null>(null);
  const leftDragRef = useRef<{pointerId: number; x: number; y: number; moved: boolean} | null>(null);
  const gizmoHoverRef = useRef<string | null>(null);
  const [gizmoAxis, setGizmoAxis] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: AssemblyScene;
    try {
      scene = new AssemblyScene(canvas);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'WebGL could not start');
      return;
    }
    sceneRef.current = scene;
    scene.resize();

    // Framing happens once, eagerly, in the load handler below. Resizes only
    // update the drawing buffer: they must never discard a camera the user has
    // orbited, panned or zoomed (List mode, sidebar drag, chat, window).
    const resize = () => {
      scene.resize();
    };
    window.addEventListener('resize', resize);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    // Modified middle drags are intercepted in the capture phase, before
    // camera-controls can start its own drag, and driven explicitly instead.
    const onCapturePointerDown = (nativeEvent: Event) => {
      const event = nativeEvent as globalThis.PointerEvent;
      const manual = manualIntentFor(scene, event);
      if (manual) {
        event.preventDefault();
        event.stopImmediatePropagation();
        manualDragRef.current = {intent: manual.intent, pointerId: event.pointerId, x: event.clientX, y: event.clientY};
        scene.beginManualDrag(manual.intent);
      }
    };
    const onCapturePointerMove = (nativeEvent: Event) => {
      const event = nativeEvent as globalThis.PointerEvent;
      const drag = manualDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      scene.dragBy(drag.intent, event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
    };
    const onCapturePointerUp = (nativeEvent: Event) => {
      const event = nativeEvent as globalThis.PointerEvent;
      const current = manualDragRef.current;
      if (!current || current.pointerId !== event.pointerId) return;
      manualDragRef.current = null;
      scene.endManualDrag();
    };
    canvas.addEventListener('pointerdown', onCapturePointerDown, {capture: true});
    canvas.addEventListener('pointermove', onCapturePointerMove, {capture: true});
    canvas.addEventListener('pointerup', onCapturePointerUp, {capture: true});
    canvas.addEventListener('pointercancel', onCapturePointerUp, {capture: true});
    // The viewer owns its context menu so right-drag can pan.
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    canvas.addEventListener('contextmenu', onContextMenu);

    // Trackpad scroll is a pan in that preset; ctrl+wheel is the browser's
    // pinch gesture and must always zoom (MDN WheelEvent.ctrlKey).
    // Capture phase runs before camera-controls' native wheel listener, so a
    // manually handled event can be stopped there and each delta is applied
    // exactly once. When handleWheel() declines, camera-controls handles it.
    const onWheel = (nativeEvent: Event) => {
      const event = nativeEvent as globalThis.WheelEvent;
      if (scene.handleWheel(event.deltaX, event.deltaY, event.clientX, event.clientY, event.ctrlKey)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    canvas.addEventListener('wheel', onWheel, {capture: true, passive: false});

    let cancelled = false;
    scene
      .load(
        assemblyParts.map((part) => ({id: part.id, nodeName: part.nodeName})),
        DEMO_ASSET.url,
      )
      .then(async () => {
        if (cancelled) return;
        setLoad({status: 'ready'});
        setTriangles(scene.getTriangleCount());
        onViewerReady(true);
        await scene.fit({visibleIds: assemblyParts.map((part) => part.id), animate: false});
        // Open on a readable isometric view rather than camera-controls' default.
        await scene.setStandardView('iso', false);
        setStats(scene.getStats());
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setLoad({status: 'error', message: cause instanceof Error ? cause.message : 'The demo mesh failed to load'});
        onViewerReady(false);
      });

    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onCapturePointerDown, {capture: true});
      canvas.removeEventListener('pointermove', onCapturePointerMove, {capture: true});
      canvas.removeEventListener('pointerup', onCapturePointerUp, {capture: true});
      canvas.removeEventListener('pointercancel', onCapturePointerUp, {capture: true});
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel, {capture: true});
      scene.dispose();
      if (sceneRef.current === scene) sceneRef.current = null;
    };
  }, [onViewerReady]);

  const visibleParts = useMemo(() => assemblyParts.filter((part) => isVisible(state, part.id)), [state]);

  // Selection, visibility and explosion come from the shared reducer.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || load.status !== 'ready') return;
    const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;
    const offsets = new Map<string, THREE.Vector3>(
      assemblyParts.map((part) => [part.id, new THREE.Vector3(...explodeOffset(state, part.id))]),
    );
    scene.setParts(
      assemblyParts.map((part) => ({
        id: part.id,
        offset: explodeOffset(state, part.id),
        visible: isVisible(state, part.id),
        selected: selectedId === part.id,
        dimmed: selectedId !== null && selectedId !== part.id,
      })),
      offsets,
    );
    setStats(scene.getStats());
  }, [state, load.status]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    sceneRef.current?.setPreset(preset);
  }, [preset, load.status]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    sceneRef.current?.setTool(tool);
  }, [tool, load.status]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    sceneRef.current?.setDisplay(state.display);
    setStats(sceneRef.current?.getStats() ?? null);
  }, [state.display, load.status]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    sceneRef.current?.setProjection(state.projection);
  }, [state.projection, load.status]);

  /**
   * Camera commands react to their own counters only. The visible set is read
   * through a ref at request time, so unrelated actions (selection, mode,
   * display) can never replay a Fit or Home and move the camera.
   */
  const latestRef = useRef({visibleIds: [] as string[], state});
  latestRef.current = {visibleIds: visibleParts.map((part) => part.id), state};

  useEffect(() => {
    if (load.status !== 'ready' || state.fitRequest === 0) return;
    // Fit once the state change has reached the scene, so exploded parts are
    // framed in their new positions.
    const frame = requestAnimationFrame(() => {
      void sceneRef.current?.fit({visibleIds: latestRef.current.visibleIds});
    });
    return () => cancelAnimationFrame(frame);
  }, [state.fitRequest, load.status]);

  useEffect(() => {
    if (load.status !== 'ready' || state.resetViewRequest === 0) return;
    void (async () => {
      await sceneRef.current?.fit({visibleIds: latestRef.current.visibleIds});
      await sceneRef.current?.setStandardView('iso');
    })();
  }, [state.resetViewRequest, load.status]);

  useEffect(() => {
    if (load.status !== 'ready' || !state.viewRequest) return;
    void sceneRef.current?.setStandardView(state.viewRequest.view);
  }, [state.viewRequest, load.status]);

  // Dev/test-only hook; absent unless the page is opened with ?e2e=1.
  useEffect(() => {
    if (load.status !== 'ready') return;
    if (!new URLSearchParams(window.location.search).has('e2e')) return;
    const scene = sceneRef.current;
    if (!scene) return;
    const hook: ViewerHook = {
      screenPointFor: () => null,
      pickAt: (x, y) => scene.pick(x, y),
      camera: () => scene.getCameraSnapshot(),
      stats: () => scene.getStats(),
      triangles: () => scene.getTriangleCount(),
      orthoHeight: () => scene.getOrthoHeight(),
      gizmoTips: () => scene.gizmoTipPoints(),
      visibleWorldHeight: () => scene.visibleWorldHeight(),
      surfacePointAt: (x: number, y: number) => scene.surfacePointAt(x, y),
      projectClientPoint: (point: [number, number, number]) => scene.projectClientPoint(point),
      /**
       * Resolves once the camera state stops changing. Polling the snapshot is
       * deterministic under load, unlike counting rendered frames (an idle
       * viewer correctly renders none).
       */
      settled: async () => {
        const deadline = performance.now() + 4000;
        let previous = JSON.stringify(scene.getCameraSnapshot());
        let stable = 0;
        while (performance.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 60));
          const current = JSON.stringify(scene.getCameraSnapshot());
          stable = current === previous ? stable + 1 : 0;
          previous = current;
          if (stable >= 4) return;
        }
      },
    };
    (window as unknown as {__vulundViewer?: ViewerHook}).__vulundViewer = hook;
    return () => {
      delete (window as unknown as {__vulundViewer?: ViewerHook}).__vulundViewer;
    };
  }, [load.status]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    const hook = (window as unknown as {__vulundViewer?: ViewerHook}).__vulundViewer;
    const scene = sceneRef.current;
    if (hook && scene) hook.screenPointFor = (partId: string) => scene.screenPointFor(partId);
  }, [load.status]);

  /** Left drag either selects (on release) or drives the active visible tool. */
  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const scene = sceneRef.current;
    if (!scene) return;
    // Gizmo clicks never reach camera-controls.
    // Gizmo axis clicks act immediately and never start a selection drag.
    if (event.button === 0) {
      const gizmoHit = scene.pickGizmo(event.clientX, event.clientY);
      if (gizmoHit) {
        event.preventDefault();
        void scene.goToAxis(gizmoHit.direction);
        return;
      }
    }
    if (event.button !== 0) return;
    const intent = scene.resolveIntent(event, 'left');
    leftDragRef.current = {pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false};
    if (intent) {
      event.currentTarget.setPointerCapture(event.pointerId);
      scene.beginManualDrag(intent);
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const scene = sceneRef.current;
    if (!scene) return;
    const drag = leftDragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 3) drag.moved = true;
      if (scene.isManualDragging()) scene.dragBy(scene.getTool(), event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
      return;
    }
    // Gizmo hover highlight (only repaints when the axis actually changes).
    const hit = scene.pickGizmo(event.clientX, event.clientY);
    const axis = hit?.axis ?? null;
    if (axis !== gizmoHoverRef.current) {
      gizmoHoverRef.current = axis;
      scene.hoverGizmo(axis);
      setGizmoAxis(axis);
    }
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const scene = sceneRef.current;
    const drag = leftDragRef.current;
    leftDragRef.current = null;
    if (!scene) return;
    if (drag && scene.isManualDragging()) scene.endManualDrag();
    if (!drag || drag.pointerId !== event.pointerId || drag.moved) return;
    onPick(scene.pick(event.clientX, event.clientY));
  }

  function handleDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    void sceneRef.current?.fit({visibleIds: visibleParts.map((part) => part.id)});
    event.preventDefault();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const scene = sceneRef.current;
    if (!scene) return;
    switch (event.key) {
      case 'ArrowLeft':
        scene.orbitBy(-0.18, 0);
        event.preventDefault();
        break;
      case 'ArrowRight':
        scene.orbitBy(0.18, 0);
        event.preventDefault();
        break;
      case 'ArrowUp':
        scene.orbitBy(0, 0.14);
        event.preventDefault();
        break;
      case 'ArrowDown':
        scene.orbitBy(0, -0.14);
        event.preventDefault();
        break;
      case '+':
      case '=':
        scene.zoomBy(1.25);
        event.preventDefault();
        break;
      case '-':
        scene.zoomBy(0.8);
        event.preventDefault();
        break;
      case 'f':
      case 'F':
        void scene.fit({visibleIds: visibleParts.map((part) => part.id)});
        event.preventDefault();
        break;
      default:
        break;
    }
  }

  const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;
  const selectedName = selectedId ? assemblyParts.find((part) => part.id === selectedId)?.name : null;

  return (
    <div className="viewport" data-testid="viewer-frame" data-mode={state.mode} data-display={state.display}>
      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        data-testid="assembly-canvas"
        data-projection={state.projection}
        tabIndex={0}
        role="img"
        aria-label={`Assembly viewport, ${state.mode} view, ${visibleParts.length} visible parts. Left click selects a component; middle drag orbits; Ctrl or Cmd middle drag pans; Shift middle drag dollies; wheel zooms.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(event) => event.preventDefault()}
        onPointerLeave={() => {
          leftDragRef.current = null;
          if (sceneRef.current?.isManualDragging()) sceneRef.current.endManualDrag();
          sceneRef.current?.hoverGizmo(null);
          gizmoHoverRef.current = null;
          setGizmoAxis(null);
        }}
        onKeyDown={handleKeyDown}
      />

      <div className="viewport-hud viewport-hud-top" data-testid="viewport-hud">
        <span className="hud-badge" data-testid="viewport-mode">
          {state.mode === 'exploded' ? `Exploded ${Math.round(state.explosion * 100)}%` : state.mode === 'list' ? 'List preview' : 'Assembled'}
        </span>
        <span className="hud-badge muted">{state.display === 'shaded-edges' ? 'Shaded + edges' : state.display === 'shaded' ? 'Shaded' : 'Wireframe'}</span>
        <span className="hud-badge muted">{state.projection === 'perspective' ? 'Perspective' : 'Orthographic'}</span>
        {stats ? (
          <span className="hud-badge muted" data-testid="viewport-stats">
            {triangles.toLocaleString()} tris · {stats.drawCalls} draws
          </span>
        ) : null}
      </div>

      {/* Keyboard-accessible equivalents for the 3D gizmo. */}

      <div className="viewport-hud viewport-hud-bottom">
        <span className="hud-hint">MMB orbit · Ctrl+MMB pan · Shift+MMB dolly · wheel zoom · LMB select · F fit</span>
      </div>

      {load.status === 'loading' ? <p className="viewer-notice">Loading demo mesh…</p> : null}
      {load.status === 'error' ? (
        <p className="viewer-notice viewer-error" role="alert" data-testid="viewer-error">
          {load.message}
        </p>
      ) : null}
      {error ? (
        <p className="viewer-notice viewer-error" role="alert">
          {error} The tree and parts grid still work.
        </p>
      ) : null}
      {load.status === 'ready' ? (
        <div className="viewport-badge" aria-hidden="true">
          DEMO MESH · ANIMATIONS STOPPED
        </div>
      ) : null}

      <ul className="viewport-mirror" aria-label="Parts visible in the viewport">
        {visibleParts.map((part) => (
          <li key={part.id}>
            <button
              type="button"
              data-testid={`viewport-part-${part.id}`}
              className={selectedId === part.id ? 'is-selected' : undefined}
              aria-pressed={selectedId === part.id}
              onClick={() => onPick(part.id)}
            >
              {part.name}
            </button>
          </li>
        ))}
      </ul>
      {selectedName ? <span className="visually-hidden" data-testid="viewport-selected-name">{selectedName}</span> : null}
    </div>
  );
}

