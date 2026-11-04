import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {DEMO_ASSET, assemblyParts} from '../data/assembly';
import {loadDemoModel, type LoadedModel} from './glb';
import {AssemblyRenderer} from './renderer';
import type {AssemblyState} from './state';

interface ViewerProps {
  state: AssemblyState;
  onPick: (partId: string | null) => void;
  onViewerReady: (ready: boolean) => void;
  fitSignal: number;
  resetSignal: number;
}

type LoadState = {status: 'loading'} | {status: 'ready'; model: LoadedModel} | {status: 'error'; message: string};

/** Distance in metres at slider = 1, scaled per part by its authored direction. */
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

/**
 * WebGL assembly canvas. Pointer picks select a part instance; keyboard users
 * reach the same selection through the visible-part list that mirrors the canvas.
 */
export function AssemblyViewer({state, onPick, onViewerReady, fitSignal, resetSignal}: ViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<AssemblyRenderer | null>(null);
  const [load, setLoad] = useState<LoadState>({status: 'loading'});
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const animationRef = useRef<number | null>(null);
  const displayedExplosionRef = useRef(state.explosion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: AssemblyRenderer;
    try {
      renderer = new AssemblyRenderer(canvas);
    } catch (error) {
      setCanvasError(error instanceof Error ? error.message : 'WebGL could not start');
      return;
    }
    rendererRef.current = renderer;
    renderer.resize();
    renderer.requestRender();
    // Only redraw on an actual size change; an idle viewer requests no frames.
    const resize = () => {
      if (renderer.resize()) renderer.requestRender();
    };
    window.addEventListener('resize', resize);

    const controller = new AbortController();
    loadDemoModel(DEMO_ASSET.url, controller.signal)
      .then((model) => {
        if (controller.signal.aborted) return;
        const known = new Set(assemblyParts.map((part) => part.nodeName));
        const missing = [...known].filter((name) => !model.parts.some((part) => part.nodeName === name));
        if (missing.length) {
          throw new Error(`Demo mesh is missing expected components: ${missing.join(', ')}`);
        }
        // Animations in the asset are intentionally never started; transforms
        // stay at the node rest values that were captured on load.
        renderer.setGeometry(
          assemblyParts.map((part) => ({
            id: part.id,
            geometry: model.parts.find((candidate) => candidate.nodeName === part.nodeName)!,
          })),
        );
        setLoad({status: 'ready', model});
        onViewerReady(true);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({status: 'error', message: error instanceof Error ? error.message : 'The demo mesh failed to load'});
        onViewerReady(false);
      });

    return () => {
      controller.abort();
      window.removeEventListener('resize', resize);
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
      renderer.dispose();
      if (rendererRef.current === renderer) rendererRef.current = null;
    };
  }, [onViewerReady]);


  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || load.status !== 'ready') return;
    const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;
    const geometryFor = (nodeName: string) =>
      load.model.parts.find((candidate) => candidate.nodeName === nodeName)!;
    const emit = (explosion: number) =>
      renderer.setParts(
        assemblyParts.map((part) => ({
          id: part.id,
          geometry: geometryFor(part.nodeName),
          offset: explodeOffset({...state, explosion}, part.id),
          visible: isVisible(state, part.id),
          selected: selectedId === part.id,
          dimmed: selectedId !== null && selectedId !== part.id,
        })),
      );

    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const target = state.mode === 'exploded' ? state.explosion : 0;
    const start = displayedExplosionRef.current;

    // Explosion tweens so the slider reads as reversible motion; reduced-motion
    // users get the final transform directly.
    if (reducedMotion || Math.abs(start - target) < 0.001) {
      displayedExplosionRef.current = target;
      emit(target);
      return;
    }

    const startedAt = performance.now();
    const duration = 220;
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = t * t * (3 - 2 * t);
      const value = start + (target - start) * eased;
      displayedExplosionRef.current = value;
      emit(value);
      if (t < 1) {
        animationRef.current = requestAnimationFrame(step);
      } else {
        displayedExplosionRef.current = target;
        animationRef.current = null;
      }
    };
    animationRef.current = requestAnimationFrame(step);
    return () => {
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    };
  }, [state, load]);

  useEffect(() => {
    if (load.status !== 'ready') return;
    rendererRef.current?.fit({partId: state.isolatedPartId ?? undefined});
  }, [fitSignal, load.status, state.isolatedPartId]);

  useEffect(() => {
    if (resetSignal === 0) return;
    rendererRef.current?.resetView();
  }, [resetSignal]);

  // Dev/test-only hook: lets Playwright click real projected geometry instead
  // of guessing pixels. Never installed without ?e2e=1.
  useEffect(() => {
    if (load.status !== 'ready') return;
    if (!new URLSearchParams(window.location.search).has('e2e')) return;
    const viewer = rendererRef.current;
    if (!viewer) return;
    (window as unknown as {__vulundViewer?: unknown}).__vulundViewer = {
      screenPointFor: (partId: string) => viewer.screenPointFor(partId),
      pickAt: (x: number, y: number) => viewer.pick(x, y),
      camera: () => viewer.getCamera(),
    };
    return () => {
      delete (window as unknown as {__vulundViewer?: unknown}).__vulundViewer;
    };
  }, [load.status]);

  const visibleParts = useMemo(
    () => assemblyParts.filter((part) => isVisible(state, part.id)),
    [state],
  );

  const pointer = useRef<{active: boolean; x: number; y: number; moved: boolean}>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
  });

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    pointer.current = {active: true, x: event.clientX, y: event.clientY, moved: false};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const current = pointer.current;
    if (!current.active || !rendererRef.current) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) current.moved = true;
    rendererRef.current.orbit(dx * 0.008, -dy * 0.008);
    current.x = event.clientX;
    current.y = event.clientY;
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    const current = pointer.current;
    pointer.current.active = false;
    if (current.moved) return;
    onPick(rendererRef.current?.pick(event.clientX, event.clientY) ?? null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!rendererRef.current) return;
    switch (event.key) {
      case 'ArrowLeft':
        rendererRef.current.orbit(-0.12, 0);
        event.preventDefault();
        break;
      case 'ArrowRight':
        rendererRef.current.orbit(0.12, 0);
        event.preventDefault();
        break;
      case 'ArrowUp':
        rendererRef.current.orbit(0, 0.08);
        event.preventDefault();
        break;
      case 'ArrowDown':
        rendererRef.current.orbit(0, -0.08);
        event.preventDefault();
        break;
      case '+':
      case '=':
        rendererRef.current.zoom(0.9);
        event.preventDefault();
        break;
      case '-':
        rendererRef.current.zoom(1.1);
        event.preventDefault();
        break;
      default:
        break;
    }
  }

  const selectedId = state.selection.kind === 'part' ? state.selection.partId : null;

  return (
    <div className="viewer-frame" data-testid="viewer-frame" data-mode={state.mode}>
      <canvas
        ref={canvasRef}
        className="viewer-canvas"
        data-testid="assembly-canvas"
        tabIndex={0}
        role="img"
        aria-label={`Assembly viewport, ${state.mode} view, ${visibleParts.length} visible parts. Use the parts list to select a component; arrows orbit and plus or minus zoom.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={(event) => {
          event.preventDefault();
          rendererRef.current?.zoom(event.deltaY > 0 ? 1.08 : 0.92);
        }}
        onKeyDown={handleKeyDown}
      />
      {load.status === 'loading' ? <p className="viewer-notice">Loading demo mesh…</p> : null}
      {load.status === 'error' ? (
        <p className="viewer-notice viewer-error" role="alert" data-testid="viewer-error">
          {load.message}
        </p>
      ) : null}
      {canvasError ? (
        <p className="viewer-notice viewer-error" role="alert">
          {canvasError} The parts list and tree still work.
        </p>
      ) : null}
      {load.status === 'ready' ? (
        <div className="viewer-badge">
          <span>Demo mesh · 9 components</span>
          <span>Animations stopped</span>
        </div>
      ) : null}
      <ul className="viewer-mirror" aria-label="Parts visible in the viewport">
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
    </div>
  );
}
