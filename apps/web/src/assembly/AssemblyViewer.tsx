import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import * as THREE from 'three';
import {DEMO_ASSET, assemblyParts} from '../data/assembly';
import {AssemblyScene, type RendererStats} from './scene';
import type {AssemblyState} from './state';

interface ViewerProps {
  state: AssemblyState;
  onPick: (partId: string | null) => void;
  onViewerReady: (ready: boolean) => void;
  onDisplayMode?: never;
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
}

/**
 * CAD-style viewport. Three.js draws shaded parts with cached edges, the shared
 * reducer owns selection/visibility/explosion, and camera-controls owns the
 * camera so standard views and fit can animate smoothly.
 */
export function AssemblyViewer({state, onPick, onViewerReady}: ViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<AssemblyScene | null>(null);
  const [load, setLoad] = useState<LoadState>({status: 'loading'});
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<RendererStats | null>(null);
  const [triangles, setTriangles] = useState(0);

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

    const resize = () => scene.resize();
    window.addEventListener('resize', resize);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    // Modifiers must be read before camera-controls' own native pointerdown
    // handler starts the drag, so listen in the capture phase.
    const syncModifiers = (event: Event) => {
      const source = event as {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean};
      scene.setModifiers(source);
    };
    const clearModifiers = () => scene.setModifiers({});
    canvas.addEventListener('pointerdown', syncModifiers, {capture: true});
    canvas.addEventListener('pointermove', syncModifiers, {capture: true});
    window.addEventListener('keydown', syncModifiers, {capture: true});
    window.addEventListener('keyup', syncModifiers, {capture: true});
    // Pointer moves outside the canvas (e.g. over a scrollbar) still need the
    // current modifier state to match the drag that started on the canvas.
    window.addEventListener('pointermove', syncModifiers, {capture: true});
    window.addEventListener('blur', clearModifiers);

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
        setStats(scene.getStats());
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setLoad({status: 'error', message: cause instanceof Error ? cause.message : 'The demo mesh failed to load'});
        onViewerReady(false);
      });

    return () => {
      cancelled = true;
      clearModifiers();
      observer.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', syncModifiers, {capture: true});
      canvas.removeEventListener('pointermove', syncModifiers, {capture: true});
      window.removeEventListener('keydown', syncModifiers, {capture: true});
      window.removeEventListener('keyup', syncModifiers, {capture: true});
      window.removeEventListener('pointermove', syncModifiers, {capture: true});
      window.removeEventListener('blur', clearModifiers);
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
      settled: async () => {
        await new Promise<void>((resolve) => {
          let last = -1;
          let stable = 0;
          const tick = () => {
            const frames = scene.getStats().frames;
            if (frames === last) stable += 1;
            else {
              stable = 0;
              last = frames;
            }
            if (stable >= 3) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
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

  const drag = useRef<{id: number; button: number; x: number; y: number; moved: boolean} | null>(null);
  const middleMoved = useRef(false);

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button === 0) {
      drag.current = {id: event.pointerId, button: 0, x: event.clientX, y: event.clientY, moved: false};
    } else if (event.button === 1) {
      middleMoved.current = false;
    }
    if (event.button === 1) event.preventDefault();
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button === 1) middleMoved.current = true;
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    if (Math.abs(event.clientX - current.x) + Math.abs(event.clientY - current.y) > 3) current.moved = true;
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    const current = drag.current;
    drag.current = null;
    if (!current || current.id !== event.pointerId || current.moved) return;
    onPick(sceneRef.current?.pick(event.clientX, event.clientY) ?? null);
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
        tabIndex={0}
        role="img"
        aria-label={`Assembly viewport, ${state.mode} view, ${visibleParts.length} visible parts. Left click selects a component; middle drag orbits; Ctrl or Cmd middle drag pans; Shift middle drag dollies; wheel zooms.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => (drag.current = null)}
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

      <AxisTriad projection={state.projection} />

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

/** Small orthographic axis triad that follows the main camera orientation. */
function AxisTriad({projection}: {projection: 'perspective' | 'orthographic'}) {
  const axes: Array<{label: string; transform: string; className: string}> = [
    {label: 'X', transform: 'translate(26px, 26px)', className: 'axis-x'},
    {label: 'Y', transform: 'translate(14px, 8px)', className: 'axis-y'},
    {label: 'Z', transform: 'translate(6px, 34px)', className: 'axis-z'},
  ];
  return (
    <div className="axis-triad" aria-hidden="true" data-testid="axis-triad" data-projection={projection}>
      {axes.map((axis) => (
        <span key={axis.label} className={`axis-label ${axis.className}`} style={{transform: axis.transform}}>
          {axis.label}
        </span>
      ))}
    </div>
  );
}
