import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import CameraControls from 'camera-controls';
import type {DisplayMode, StandardView} from './state';
import {OrientationGizmo, type GizmoAxis} from './gizmo';
import {PRESET_MAP, resolveDragIntent, resolveWheelIntent, type NavigationPreset, type ViewerTool} from './navigation';

CameraControls.install({THREE});

export interface ScenePartInput {
  id: string;
  nodeName: string;
}

export interface ScenePartState {
  id: string;
  offset: [number, number, number];
  visible: boolean;
  selected: boolean;
  dimmed: boolean;
}

export interface RendererStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  meshes: number;
  frames: number;
  idleFramesAfterSettle: number;
}

export interface CameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  distance: number;
}

export const STANDARD_VIEW_DIRECTIONS: Record<StandardView, [number, number, number]> = {
  iso: [1, 0.85, 1],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
};

const HIGHLIGHT = new THREE.Color(0xd9782f);
const DIMMED = new THREE.Color(0xb9b6ae);
/** Light engineering canvas: neutral, low-glare, with readable grey edges. */
const BACKGROUND = new THREE.Color(0xf2f3f1);
const GRID_MAJOR = new THREE.Color(0xd7d9d5);
const GRID_MINOR = new THREE.Color(0xe4e6e2);

/**
 * Three.js assembly viewport.
 *
 * The scene is built once per load. Every frame is requested explicitly
 * (invalidate) or by camera-controls transitions, so an idle viewport draws
 * nothing at all. Edges are generated once per mesh and only toggled after.
 */
export class AssemblyScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly cameraControls: CameraControls;

  private scene = new THREE.Scene();
  private perspective: THREE.PerspectiveCamera;
  private orthographic: THREE.OrthographicCamera;
  private canvas: HTMLCanvasElement;
  private root = new THREE.Group();
  private parts = new Map<string, {object: THREE.Mesh; edges: THREE.LineSegments; baseColor: THREE.Color}>();
  private baseColor = new Map<string, THREE.Color>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private disposed = false;
  private frameRequested = false;
  private pendingFrame: number | null = null;
  private needsRender = true;
  /** Fitted orthographic height; camera.zoom is the single source of zoom. */
  private orthoHeight = 1;
  private projection: 'perspective' | 'orthographic' = 'perspective';
  private display: DisplayMode = 'shaded-edges';
  private frameCount = 0;
  private lastTick = 0;
  private idleFrames = 0;
  private preset: NavigationPreset = 'solidworks';
  /** Visible tool for presets that use explicit Orbit/Pan/Zoom buttons. */
  private tool: ViewerTool = 'orbit';
  private gizmo = new OrientationGizmo();
  private manualDrag: ViewerTool | null = null;
  private restPositions = new Map<string, THREE.Vector3>();
  private _dir = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false, preserveDrawingBuffer: true});
    this.renderer.setPixelRatio(this.cappedDpr());
    this.renderer.setClearColor(BACKGROUND, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = BACKGROUND;
    this.scene.add(this.root);
    this.addLights();

    this.perspective = new THREE.PerspectiveCamera(38, 1, 0.005, 50);
    this.perspective.position.set(0.26, 0.22, 0.26);
    this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 50);
    this.orthographic.position.copy(this.perspective.position);

    this.cameraControls = new CameraControls(this.perspective, canvas);
    this.cameraControls.dollyToCursor = true;
    this.cameraControls.smoothTime = 0.25;
    this.cameraControls.draggingSmoothTime = 0.12;
    this.cameraControls.minDistance = 0.01;
    this.cameraControls.maxDistance = 20;
    this.applyPreset();
    this.bindControlEvents(this.cameraControls);
    this.addGrid();

    this.resize();
  }

  private cappedDpr() {
    return Math.min(window.devicePixelRatio || 1, 1.75);
  }

  /** Engineering ground grid; part of the reference frame, not a measurement. */
  private addGrid() {
    const grid = new THREE.GridHelper(1, 20, GRID_MAJOR, GRID_MINOR);
    grid.name = 'reference-grid';
    grid.position.y = -0.075;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.9;
    this.grid = grid;
    this.scene.add(grid);
  }

  private grid: THREE.GridHelper | null = null;
  /** Framing distance from the last fit, reused by standard views. */
  private fitDistance = 0;
  private lastFitBox: THREE.Box3 | null = null;

  private addLights() {
    const hemi = new THREE.HemisphereLight(0xf5f7fa, 0xbfc3c8, 1.1);
    hemi.position.set(0, 1, 0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(2.4, 3.4, 2.2);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xcfd8e6, 0.85);
    fill.position.set(-2.6, 0.8, -1.8);
    this.scene.add(fill);
  }

  setPreset(preset: NavigationPreset) {
    if (this.preset === preset) return;
    this.preset = preset;
    this.tool = 'orbit';
    this.applyPreset();
  }

  getPreset(): NavigationPreset {
    return this.preset;
  }

  setTool(tool: ViewerTool) {
    if (this.tool === tool) return;
    this.tool = tool;
    this.applyPreset();
  }

  getTool(): ViewerTool {
    return this.tool;
  }

  /** Orthographic cameras zoom via ZOOM; perspective dollies toward the cursor. */
  /**
   * Native zoom action. camera-controls' own wheel handler carries the tested
   * cursor-centred compensation, so zoom is always left to it.
   */
  private zoomAction() {
    return this.projection === 'orthographic' ? CameraControls.ACTION.ZOOM : CameraControls.ACTION.DOLLY;
  }

  /**
   * Applies the active preset through camera-controls' public mouseButtons API.
   * Left drag is handled by the viewer for selection or by the active tool;
   * middle/right mapping comes straight from PRESET_MAP so the hint, the tests
   * and the behaviour share one source.
   */
  private applyPreset() {
    const mapping = PRESET_MAP[this.preset];
    const toAction = (intent: ViewerTool | null | undefined) =>
      intent === 'orbit'
        ? CameraControls.ACTION.ROTATE
        : intent === 'pan'
          ? CameraControls.ACTION.TRUCK
          : intent === 'zoom'
            ? this.zoomAction()
            : CameraControls.ACTION.NONE;
    const controls = this.cameraControls;
    controls.mouseButtons.left = CameraControls.ACTION.NONE;
    controls.mouseButtons.middle = toAction(mapping.middleDrag);
    controls.mouseButtons.right = toAction(mapping.rightDrag);
    controls.mouseButtons.wheel =
      mapping.wheel === 'pan' ? CameraControls.ACTION.TRUCK : this.zoomAction();
  }

  /**
   * Resolves a drag start for the adapter. Left-drag tools are applied by the
   * viewer; middle/right come from camera-controls unless a per-press tool
   * override is required (ModifierLock-style presets).
   */
  resolveIntent(event: {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean}, button: 'left' | 'middle' | 'right') {
    return resolveDragIntent(this.preset, event, button, this.tool);
  }

  resolveWheel(ctrlKey: boolean) {
    return resolveWheelIntent(this.preset, ctrlKey);
  }

  /**
   * Applies the preset's wheel intent. Trackpad uses plain scroll for pan
   * (camera-controls' mouseButtons cannot express pan-on-wheel there), so the
   * viewer routes it through camera-controls' public truck() instead.
   * Returns true when the event was handled manually.
   */
  /**
   * Trackpad pan interception.
   *
   * Only plain (non-pinch) wheel events in the Trackpad preset are handled
   * here; returning true makes the viewer stop propagation so camera-controls
   * never applies a second transform. Everything else — every preset's zoom and
   * the browser's ctrl+wheel pinch — returns false and is left entirely to
   * camera-controls' native listener, which owns the cursor-centred dolly.
   */
  handleWheel(
    deltaX: number,
    deltaY: number,
    clientX: number,
    clientY: number,
    ctrlKey: boolean,
  ): boolean {
    // ctrl+wheel is the browser's pinch gesture (MDN WheelEvent.ctrlKey) and
    // must zoom in every preset. camera-controls maps it to ACTION.ZOOM, which
    // on a perspective camera does not change the view, so dolly explicitly.
    if (ctrlKey) {
      // ctrl+wheel / pinch must anchor on the real surface under the cursor in
      // both projections: camera-controls' dollyToCursor only anchors the
      // target plane for perspective, and its ZOOM action is not distance-based.
      this.zoomToCursor(clientX, clientY, deltaY);
      return true;
    }
    const intent = resolveWheelIntent(this.preset, false);
    if (intent !== 'pan') {
      // Both projections use the explicit anchor path so a mesh point under
      // the cursor stays under it; handled once, native listener stopped.
      this.zoomToCursor(clientX, clientY, deltaY);
      return true;
    }
    // Both scroll axes, converted once through the pixel→world scale.
    const clampPixels = (value: number) => Math.max(-120, Math.min(120, value));
    const world = this.pixelDeltaToWorld(clampPixels(deltaX), clampPixels(deltaY));
    void this.cameraControls.truck(world.x, world.y, false);
    this.invalidate();
    return true;
  }

  /**
   * Cursor-anchored zoom for both projections, applied exactly once.
   *
   * A fixed world anchor A is captured from the geometry under the cursor
   * *before* zooming (falling back to the camera-facing plane at the target
   * when the ray misses). Then:
   *   perspective: scale eye C and target T about A by s = Dnew / D,
   *                giving C' = A + s(C - A), T' = A + s(T - A).
   *   orthographic: translate C and T by the camera-plane offset O of the
   *                 cursor times (1 - z / znew).
   * Both keep A pinned to the same pixel. The native listener is stopped by the
   * caller, so nothing is applied twice.
   */
  private zoomToCursor(clientX: number, clientY: number, deltaY: number) {
    const [u, v] = this.clientToNdc(clientX, clientY);
    const anchor = this.surfacePointUnder(u, v);
    if (!anchor) return;

    const camera = this.activeCamera();
    camera.updateMatrixWorld();
    const target = new THREE.Vector3();
    const position = new THREE.Vector3();
    this.cameraControls.getTarget(target, true);
    this.cameraControls.getPosition(position, true);

    // camera-controls' own wheel response, so the feel is not arbitrary:
    // q = deltaY / k and distanceFactor = 0.95 ^ (-q * dollySpeed).
    const deltasPerLine = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? 1 : 3;
    // Wheel up (negative deltaY) zooms in, so the distance shrinks.
    const q = Math.max(-120, Math.min(120, deltaY)) / (10 * deltasPerLine);
    // Distance multiplier: wheel up (q < 0) must shorten the distance.
    const distanceFactor = Math.pow(0.95, -q * this.cameraControls.dollySpeed);
    const distance = Math.max(0.01, position.distanceTo(target));

    if (this.projection === 'orthographic') {
      const zOld = Math.max(1e-6, this.orthographic.zoom);
      // zoom is the inverse of extent: zooming in means a larger zoom value.
      const zNew = Math.max(0.05, Math.min(40, zOld / distanceFactor));
      if (zNew === zOld) return;
      const extent = this.getOrthoHeight();
      const rect = this.canvas.getBoundingClientRect();
      const aspect = Math.max(0.2, rect.width / Math.max(1, rect.height));
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      // Offset of the cursor from the view centre, in camera-plane world units.
      const shift = 1 - zOld / zNew;
      const offset = right
        .multiplyScalar(((u * extent * aspect) / 2) * shift)
        .add(up.multiplyScalar(((v * extent) / 2) * shift));
      void this.cameraControls.setLookAt(
        position.x + offset.x,
        position.y + offset.y,
        position.z + offset.z,
        target.x + offset.x,
        target.y + offset.y,
        target.z + offset.z,
        false,
      );
      void this.cameraControls.zoomTo(zNew, false);
      this.orthographic.zoom = zNew;
      this.orthographic.updateProjectionMatrix();
      this.invalidate();
      return;
    }

    const scale = distanceFactor;
    const nextDistance = distance * scale;
    if (!Number.isFinite(scale) || nextDistance < this.cameraControls.minDistance ||
        nextDistance > this.cameraControls.maxDistance) {
      return;
    }
    const cNew = anchor.clone().add(position.clone().sub(anchor).multiplyScalar(scale));
    const tNew = anchor.clone().add(target.clone().sub(anchor).multiplyScalar(scale));
    void this.cameraControls.setLookAt(cNew.x, cNew.y, cNew.z, tNew.x, tNew.y, tNew.z, false);
    this.invalidate();
  }

  /**
   * World-space surface point under a client point (or the target-plane point
   * when the ray misses). Tests capture it once and re-project the same world
   * point after zooming — re-picking by NDC would self-cancel and hide drift.
   */
  /** Smoothly moves to one of the standard views around the current target. */
  beginManualDrag(intent: ViewerTool): void {
    this.manualDrag = intent;
    this.cameraControls.enabled = false;
  }

  dragBy(intent: ViewerTool, dx: number, dy: number): void {
    if (this.manualDrag !== intent) return;
    const controls = this.cameraControls;
    if (intent === 'orbit') {
      void controls.rotate(-dx * 0.0055, -dy * 0.0055, false);
    } else if (intent === 'pan') {
      // truck() takes world units, so convert the pixel delta through the view
      // height at the target distance (or the orthographic extent).
      const world = this.pixelDeltaToWorld(dx, dy);
      void controls.truck(world.x, world.y, false);
    } else if (this.projection === 'orthographic') {
      // Orthographic zoom is camera.zoom, not eye distance.
      const next = Math.max(0.05, Math.min(40, this.orthographic.zoom * Math.exp(-dy * 0.004)));
      void controls.zoomTo(next, false);
    } else {
      const distance = Math.max(0.01, controls.distance);
      void controls.dolly(dy * distance * 0.004, false);
    }
    this.invalidate();
  }

  /**
   * Converts a client-pixel drag delta into world-space translation using the
   * visible world height at the target, mirroring camera-controls' pan adapter.
   * Deliberately bounded so a runaway delta can never fling the model away.
   */
  pixelDeltaToWorld(dx: number, dy: number): {x: number; y: number} {
    const height = Math.max(1, this.canvas.clientHeight);
    const worldHeight =
      this.projection === 'orthographic'
        ? this.getOrthoHeight()
        : 2 * Math.max(0.01, this.cameraControls.distance) * Math.tan((38 * Math.PI) / 180 / 2);
    const perPixel = worldHeight / height;
    const max = worldHeight * 2;
    const clamp = (value: number) => Math.max(-max, Math.min(max, value));
    return {x: clamp(-dx * perPixel), y: clamp(dy * perPixel)};
  }

  endManualDrag(): void {
    if (!this.manualDrag) return;
    this.manualDrag = null;
    this.cameraControls.enabled = true;
    this.invalidate();
  }

  isManualDragging(): boolean {
    return this.manualDrag !== null;
  }

  async load(parts: ScenePartInput[], url: string): Promise<void> {
    const loader = new GLTFLoader();
    let gltf;
    try {
      gltf = await loader.loadAsync(url);
    } catch (cause) {
      const status = (cause as {target?: {status?: number}} | null)?.target?.status;
      throw new Error(
        `The demo mesh could not be loaded${status ? ` (HTTP ${status})` : ''}. It is a bundled asset at ${url}.`,
      );
    }
    if (this.disposed) {
      disposeObject(gltf.scene);
      return;
    }
    // Built-in animations are intentionally never started and their clips are
    // discarded; node transforms remain at the loaded rest values.
    const byName = new Map<string, THREE.Object3D>();
    gltf.scene.traverse((object) => {
      if (object.name) byName.set(object.name, object);
    });

    const missing = parts.filter((part) => !byName.has(part.nodeName));
    if (missing.length) {
      disposeObject(gltf.scene);
      throw new Error(`Demo mesh is missing expected components: ${missing.map((part) => part.nodeName).join(', ')}`);
    }

    for (const part of parts) {
      const source = byName.get(part.nodeName) as THREE.Mesh;
      if (!source?.isMesh) throw new Error(`${part.nodeName} is not a mesh node`);
      const geometry = source.geometry.clone();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const sourceMaterial = Array.isArray(source.material) ? source.material[0] : source.material;
      const sourceColor =
        sourceMaterial instanceof THREE.MeshStandardMaterial ? sourceMaterial.color.clone() : new THREE.Color(0x9aa3ad);
      // Shift the demo palette toward engineering greys while keeping each
      // component distinguishable; colours are not measurements.
      const cadColor = sourceColor.clone();
      cadColor.offsetHSL(0, 0.06, -0.12);
      const material = new THREE.MeshStandardMaterial({
        color: cadColor,
        metalness: 0.2,
        roughness: 0.5,
        flatShading: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = part.id;
      mesh.userData.partId = part.id;
      // Preserve the loaded world transform of the source node in the scene graph.
      source.updateWorldMatrix(true, false);
      const world = new THREE.Matrix4();
      world.copy(source.matrixWorld);
      world.decompose(mesh.position, mesh.quaternion, mesh.scale);

      // Edges are computed exactly once from the loaded geometry.
      const edgeGeometry = new THREE.EdgesGeometry(geometry, 26);
      const edges = new THREE.LineSegments(
        edgeGeometry,
        new THREE.LineBasicMaterial({color: 0x14161a, transparent: true, opacity: 0.55}),
      );
      edges.raycast = () => undefined;
      mesh.add(edges);

      this.root.add(mesh);
      this.parts.set(part.id, {object: mesh, edges, baseColor: cadColor});
      this.baseColor.set(part.id, cadColor);
      // Rest pose is captured before any explosion offset is applied.
      this.restPositions.set(part.id, mesh.position.clone());
    }

    this.root.updateMatrixWorld(true);
    this.applyDisplay();
    this.invalidate();
  }

  /** Returns the part id under a client-space point, or null. */
  pick(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const camera = this.activeCamera();
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointer, camera);
    const meshes = [...this.parts.values()].map((entry) => entry.object).filter((mesh) => mesh.visible);
    const hits = this.raycaster.intersectObjects(meshes, false);
    return (hits[0]?.object.userData.partId as string | undefined) ?? null;
  }

  /**
   * Projects the part's current bounding-sphere centre and verifies the point
   * actually picks back to that part, so tests click real, visible geometry.
   */
  screenPointFor(partId: string): {x: number; y: number} | null {
    const part = this.parts.get(partId);
    if (!part || !part.object.visible) return null;
    const rect = this.canvas.getBoundingClientRect();
    const camera = this.activeCamera();
    camera.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(part.object);
    const centre = box.getCenter(new THREE.Vector3()).project(camera);
    let x = rect.left + ((centre.x + 1) / 2) * rect.width;
    let y = rect.top + ((1 - centre.y) / 2) * rect.height;
    if (this.pick(x, y) === partId) return {x, y};
    // Nudge outward to clear an overlapping neighbour seen from this angle.
    const scale = Math.max(rect.width, rect.height);
    for (const fraction of [0.02, 0.04, 0.07, 0.11, 0.16, 0.22]) {
      const radius = scale * fraction;
      for (let step = 0; step < 24; step += 1) {
        const angle = (step / 24) * Math.PI * 2;
        const candidateX = x + Math.cos(angle) * radius;
        const candidateY = y + Math.sin(angle) * radius;
        if (this.pick(candidateX, candidateY) === partId) return {x: candidateX, y: candidateY};
      }
    }
    return null;
  }

  /** Applies per-part offsets, visibility and selection highlight. */
  setParts(states: ScenePartState[], offsets: Map<string, THREE.Vector3>) {
    for (const state of states) {
      const entry = this.parts.get(state.id);
      if (!entry) continue;
      entry.object.visible = state.visible;
      const offset = offsets.get(state.id);
      if (offset) {
        // Offsets are authored in world metres; keep the rest transform and add
        // the display offset so explosion 0 restores the exact original pose.
        entry.object.position.set(offset.x, offset.y, offset.z).add(this.restPosition(state.id));
      } else {
        entry.object.position.copy(this.restPosition(state.id));
      }
      const material = entry.object.material as THREE.MeshStandardMaterial;
      const base = this.baseColor.get(state.id) ?? entry.baseColor;
      if (state.selected) material.color.copy(base).lerp(HIGHLIGHT, 0.55);
      else if (state.dimmed) material.color.copy(base).lerp(DIMMED, 0.68);
      else material.color.copy(base);
      material.needsUpdate = true;
    }
    this.invalidate();
  }

  /** Loaded rest position of a part; explosion 0 restores exactly this. */
  private restPosition(id: string): THREE.Vector3 {
    return this.restPositions.get(id) ?? new THREE.Vector3();
  }

  setDisplay(display: DisplayMode) {
    this.display = display;
    this.applyDisplay();
    this.invalidate();
  }

  private applyDisplay() {
    for (const {object, edges} of this.parts.values()) {
      const material = object.material as THREE.MeshStandardMaterial;
      edges.visible = this.display === 'shaded-edges';
      material.wireframe = this.display === 'wireframe';
      material.needsUpdate = true;
    }
  }

  setProjection(projection: 'perspective' | 'orthographic') {
    if (this.projection === projection) return;
    // Preserve the eye/target direction across projection changes.
    const snapshot = this.getCameraSnapshot();
    this.projection = projection;
    const next = projection === 'perspective' ? this.perspective : this.orthographic;
    if (projection === 'orthographic') {
      this.orthoHeight = Math.max(this.orthoHeight, snapshot.distance * Math.tan((38 * Math.PI) / 180 / 2) * 2);
      this.updateOrthoFrustum();
    }
    next.position.set(...snapshot.position);
    next.up.set(0, 1, 0);
    next.lookAt(new THREE.Vector3(...snapshot.target));
    next.updateMatrixWorld();

    this.disposeCameraControls();
    const controls = new CameraControls(next, this.canvas);
    // A new CameraControls starts targeting the origin; restore the captured
    // eye *and* target so projection changes never move the view.
    void controls.setLookAt(
      snapshot.position[0],
      snapshot.position[1],
      snapshot.position[2],
      snapshot.target[0],
      snapshot.target[1],
      snapshot.target[2],
      false,
    );
    controls.dollyToCursor = true;
    controls.smoothTime = 0.25;
    controls.draggingSmoothTime = 0.12;
    controls.minDistance = 0.01;
    controls.maxDistance = 20;
    this.bindControlEvents(controls);
    (this as unknown as {cameraControls: CameraControls}).cameraControls = controls;
    this.applyPreset();
    this.invalidate();
  }

  /**
   * Sets the fitted frustum. Zoom is applied by OrthographicCamera itself via
   * `camera.zoom`, so the frustum is never scaled here (that would apply zoom
   * twice) and keyboard/pointer zoom share one source of truth.
   */
  private updateOrthoFrustum() {
    const rect = this.canvas.getBoundingClientRect();
    const aspect = Math.max(0.2, rect.width / Math.max(1, rect.height));
    const half = this.orthoHeight / 2;
    this.orthographic.left = -half * aspect;
    this.orthographic.right = half * aspect;
    this.orthographic.top = half;
    this.orthographic.bottom = -half;
    this.orthographic.updateProjectionMatrix();
  }

  /** Effective visible height after camera zoom; used for viewport zoom tests. */
  getOrthoHeight(): number {
    return this.orthoHeight / Math.max(this.orthographic.zoom, 1e-6);
  }

  activeCamera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.projection === 'perspective' ? this.perspective : this.orthographic;
  }

  /** Frames the visible parts in their current (possibly exploded) positions. */
  async fit(options: {visibleIds?: string[]; animate?: boolean} = {}): Promise<void> {
    const ids = options.visibleIds ?? [...this.parts.keys()];
    const box = new THREE.Box3();
    for (const id of ids) {
      const part = this.parts.get(id);
      if (!part || !part.object.visible) continue;
      box.expandByObject(part.object);
    }
    if (box.isEmpty()) return;
    const size = new THREE.Vector3();
    box.getSize(size);
    this.orthoHeight = Math.max(size.x, size.y, size.z) * 1.35;
    this.orthographic.zoom = 1;
    this.updateOrthoFrustum();
    const animation = this.cameraControls.fitToBox(box, options.animate ?? true, {
      paddingLeft: 0.06,
      paddingRight: 0.06,
      paddingTop: 0.06,
      paddingBottom: 0.06,
    });
    // Start the loop before awaiting so the transition can progress at all.
    this.invalidate();
    await animation;
    // fitToBox keeps the current orientation. Normalise it to a fixed isometric
    // direction so framing is deterministic regardless of prior navigation.
    const fitTarget = new THREE.Vector3();
    this.cameraControls.getTarget(fitTarget, true);
    const isoDir = new THREE.Vector3(1, 0.85, 1).normalize();
    const isoPos = fitTarget.clone().add(isoDir.multiplyScalar(this.cameraControls.distance));
    await this.cameraControls.setLookAt(isoPos.x, isoPos.y, isoPos.z, fitTarget.x, fitTarget.y, fitTarget.z, false);
    // Record the distance camera-controls actually chose, so later standard
    // views frame the model identically instead of guessing.
    this.fitDistance = this.cameraControls.distance;
    this.lastFitBox = box.clone();
    this.invalidate();
  }

  /**
   * Keyboard zoom. camera-controls' `dolly()` takes an additive distance
   * (negative moves outward), so derive a small delta from the current
   * distance instead of passing a multiplier.
   */
  zoomBy(factor: number): void {
    const distance = Math.max(0.01, this.cameraControls.distance);
    if (this.projection === 'orthographic') {
      // Single source of truth: camera.zoom, via camera-controls.
      const next = Math.max(0.05, Math.min(40, this.orthographic.zoom * factor));
      void this.cameraControls.zoomTo(next, false);
    } else {
      // dolly() subtracts its argument: positive moves in, negative moves out.
      const delta = distance - distance / factor;
      void this.cameraControls.dolly(delta, false);
    }
    this.invalidate();
  }

  /** One keyboard step of orbit, used for the accessible arrow-key path. */
  orbitBy(azimuth: number, polar: number): void {
    void this.cameraControls.rotate(azimuth, polar, false);
    this.invalidate();
  }



  /**
   * World-space surface point under a client point (or the target-plane point
   * when the ray misses). Tests capture it once and re-project the same world
   * point after zooming — re-picking by NDC would self-cancel and hide drift.
   */
  surfacePointAt(clientX: number, clientY: number): [number, number, number] | null {
    const point = this.surfacePointUnder(...this.clientToNdc(clientX, clientY));
    return point ? [point.x, point.y, point.z] : null;
  }

  /** Client-space position of a world point, or null when it is off-view. */
  projectClientPoint(point: [number, number, number]): {x: number; y: number} | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = this.projectToNdc(new THREE.Vector3(...point));
    if (!ndc) return null;
    return {x: rect.left + ((ndc[0] + 1) / 2) * rect.width, y: rect.top + ((1 - ndc[1]) / 2) * rect.height};
  }

  private clientToNdc(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ];
  }

  /** Nearest mesh-surface point along a pointer ray, else the target plane. */
  private surfacePointUnder(nx: number, ny: number): THREE.Vector3 | null {
    const camera = this.activeCamera();
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const meshes = [...this.parts.values()].map((entry) => entry.object).filter((mesh) => mesh.visible);
    const hit = ray.intersectObjects(meshes, false)[0]?.point as THREE.Vector3 | undefined;
    if (hit) return hit.clone();
    const target = new THREE.Vector3();
    this.cameraControls.getTarget(target, true);
    const normal = new THREE.Vector3();
    camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, target);
    const point = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, point) ? point : null;
  }

  /** NDC position of a world point, or null when behind the camera. */
  private projectToNdc(point: THREE.Vector3): [number, number] | null {
    const camera = this.activeCamera();
    camera.updateMatrixWorld();
    const projected = point.clone().project(camera);
    if (projected.z > 1) return null;
    return [projected.x, projected.y];
  }

  /** Smoothly moves to one of the standard views around the current target. */
  async setStandardView(view: StandardView, animate = true): Promise<void> {
    const direction = new THREE.Vector3(...STANDARD_VIEW_DIRECTIONS[view]).normalize();
    // Prefer the fitted framing distance so a view change never crops the model.
    const distance = Math.max(0.08, this.fitDistance || this.cameraControls.distance) * 1.05;
    const target = new THREE.Vector3();
    this.cameraControls.getTarget(target, true);
    const position = target.clone().add(direction.multiplyScalar(distance));
    const transition = this.cameraControls.setLookAt(
      position.x,
      position.y,
      position.z,
      target.x,
      target.y,
      target.z,
      animate,
    );
    this.invalidate();
    await transition;
    this.invalidate();
  }

  getCameraSnapshot(): CameraSnapshot {
    const position = new THREE.Vector3();
    const target = new THREE.Vector3();
    this.cameraControls.getPosition(position, true);
    this.cameraControls.getTarget(target, true);
    return {
      position: [position.x, position.y, position.z],
      target: [target.x, target.y, target.z],
      distance: position.distanceTo(target),
    };
  }

  /**
   * camera-controls fires `update` many times per pointer move. The scene is
   * invalidated at most once per animation frame, keeping drags smooth without
   * perpetually scheduling frames.
   */
  private bindControlEvents(controls: CameraControls) {
    this.boundControls = controls;
    controls.addEventListener('update', this.onControlsUpdate);
    controls.addEventListener('rest', this.onControlsRest);
    // Every path that can change the camera must wake the loop:
    // 'controlstart'/'controlend' cover drags, 'control' covers wheel input
    // (which explicitly does not emit start/end), and 'transitionstart' covers
    // programmatic animated moves such as setStandardView/fitToBox.
    controls.addEventListener('controlstart', this.onControlsStart);
    controls.addEventListener('control', this.onControlsStart);
    controls.addEventListener('controlend', this.onControlsRest);
    controls.addEventListener('transitionstart', this.onControlsStart);
  }

  private onControlsUpdate = () => {
    this.needsRender = true;
    this.scheduleFrame();
  };
  private onControlsStart = () => this.scheduleFrame();
  private onControlsRest = () => this.scheduleFrame();

  /** Controls instance currently carrying our listeners. */
  private boundControls: CameraControls | null = null;

  /**
   * camera-controls only advances inside `update(delta)`; it never animates on
   * its own. So frames are scheduled while a transition or drag is settling and
   * stop as soon as `update()` reports nothing left to do. Idle therefore means
   * zero animation frames, not a low frame rate.
   */
  invalidate() {
    this.needsRender = true;
    this.scheduleFrame();
  }

  private scheduleFrame() {
    if (this.frameRequested || this.disposed) return;
    this.frameRequested = true;
    this.pendingFrame = requestAnimationFrame(this.loop);
  }

  private loop = (now: number) => {
    this.frameRequested = false;
    this.pendingFrame = null;
    if (this.disposed) return;
    const delta = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0.016;
    this.lastTick = now;
    const cameraMoving = this.cameraControls.update(delta);
    if (cameraMoving || this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.activeCamera());
      this.renderGizmo();
      this.frameCount += 1;
      if (cameraMoving) this.idleFrames = 0;
    } else {
      this.idleFrames += 1;
      this.lastTick = 0;
    }
    if (cameraMoving) this.scheduleFrame();
  };

  private disposeCameraControls() {
    const controls = this.boundControls;
    if (!controls) return;
    controls.removeEventListener('update', this.onControlsUpdate);
    controls.removeEventListener('rest', this.onControlsRest);
    controls.removeEventListener('controlstart', this.onControlsStart);
    controls.removeEventListener('control', this.onControlsStart);
    controls.removeEventListener('controlend', this.onControlsRest);
    controls.removeEventListener('transitionstart', this.onControlsStart);
    controls.dispose();
    this.boundControls = null;
  }

  /** Gizmo overlay geometry, drawn by the same renderer in its corner viewport. */
  private renderGizmo() {
    this.gizmo.syncFrom(this.activeCamera());
    const pixelSize = Math.round(Math.min(this.canvas.width, this.canvas.height) * 0.22);
    const size = Math.max(72, Math.min(120, pixelSize));
    const margin = Math.round(size * 0.18);
    // Screen space puts the gizmo at the top-right; WebGL's viewport/scissor
    // origin is bottom-left, so convert the y coordinate once, here.
    this.gizmo.render(
      this.renderer,
      {
        x: this.canvas.width - size - margin,
        y: this.canvas.height - size - margin,
        size,
      },
      {viewport: {width: this.canvas.width, height: this.canvas.height}, clearColor: BACKGROUND},
    );
  }

  /** Client-space rectangle of the gizmo, for pointer hit testing. */
  /** Gizmo square in CSS client space, matching where renderGizmo draws it. */
  gizmoRect(): {left: number; top: number; size: number} {
    const rect = this.canvas.getBoundingClientRect();
    const pixelSize = Math.round(Math.min(this.canvas.width, this.canvas.height) * 0.22);
    const size = Math.max(72, Math.min(120, pixelSize));
    const margin = Math.round(size * 0.18);
    const scale = rect.width / Math.max(1, this.canvas.width);
    const cssSize = size * scale;
    // Drawn at the top-right: x from the right edge, y from the top edge.
    return {left: rect.right - cssSize - margin * scale, top: rect.top + margin * scale, size: cssSize};
  }

  /** Projects each gizmo axis tip to client coordinates (dev/test hook). */
  gizmoTipPoints(): Array<{axis: string; x: number; y: number}> {
    const rect = this.gizmoRect();
    return this.gizmo.projectTips().map((entry) => ({
      axis: entry.axis,
      x: rect.left + ((entry.ndc[0] + 1) / 2) * rect.size,
      y: rect.top + ((1 - entry.ndc[1]) / 2) * rect.size,
    }));
  }

  pickGizmo(clientX: number, clientY: number) {
    return this.gizmo.pick(clientX, clientY, this.gizmoRect());
  }

  hoverGizmo(axis: GizmoAxis | null) {
    if (this.gizmo.hover(axis)) this.invalidate();
  }

  /**
   * Animates to an axis while preserving the current target. Distance is kept
   * sensible: at least the fitted extent, at most twice the current distance.
   */
  async goToAxis(direction: [number, number, number]): Promise<void> {
    const target = new THREE.Vector3();
    this.cameraControls.getTarget(target, true);
    const dir = new THREE.Vector3(...direction).normalize();
    const current = Math.max(0.02, this.cameraControls.distance);
    const position = target.clone().add(dir.multiplyScalar(current));
    const move = this.cameraControls.setLookAt(
      position.x,
      position.y,
      position.z,
      target.x,
      target.y,
      target.z,
      true,
    );
    this.invalidate();
    await move;
    this.invalidate();
  }

  resize(): boolean {
    const width = Math.max(1, Math.floor(this.canvas.clientWidth));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight));
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const dpr = this.cappedDpr();
    const changed = size.x !== width || size.y !== height || this.renderer.getPixelRatio() !== dpr;
    if (!changed) return false;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.perspective.aspect = width / height;
    this.perspective.updateProjectionMatrix();
    this.updateOrthoFrustum();
    this.invalidate();
    return true;
  }

  /** World-space height currently visible, for bounded-pan assertions. */
  visibleWorldHeight(): number {
    if (this.projection === 'orthographic') return this.getOrthoHeight();
    return 2 * Math.max(0.01, this.cameraControls.distance) * Math.tan((38 * Math.PI) / 180 / 2);
  }

  getStats(): RendererStats {
    const info = this.renderer.info;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      meshes: this.parts.size,
      frames: this.frameCount,
      idleFramesAfterSettle: this.idleFrames,
    };
  }

  /** Total triangles across loaded part geometries. */
  getTriangleCount(): number {
    let total = 0;
    for (const {object} of this.parts.values()) {
      const index = object.geometry.getIndex();
      total += (index ? index.count : object.geometry.getAttribute('position').count) / 3;
    }
    return Math.round(total);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.pendingFrame !== null) cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = null;
    this.frameRequested = false;
    this.disposeCameraControls();
    for (const {object, edges} of this.parts.values()) {
      object.geometry.dispose();
      const material = object.material as THREE.Material;
      material.dispose();
      edges.geometry.dispose();
      (edges.material as THREE.Material).dispose();
      object.remove(edges);
      this.root.remove(object);
    }
    this.parts.clear();
    this.baseColor.clear();
    this.restPositions.clear();
    this.grid?.geometry.dispose();
    this.grid?.material && (this.grid.material as THREE.Material).dispose();
    this.gizmo.dispose();
    this.scene.clear();
    this.renderer.dispose();
  }
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else material?.dispose();
  });
}
