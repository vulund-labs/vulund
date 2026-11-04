import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import CameraControls from 'camera-controls';
import type {DisplayMode, StandardView} from './state';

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
const BACKGROUND = new THREE.Color(0x2b2d31);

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
  private orthoHeight = 1;
  private baseOrthoHeight = 1;
  private projection: 'perspective' | 'orthographic' = 'perspective';
  private display: DisplayMode = 'shaded-edges';
  private frameCount = 0;
  private lastTick = 0;
  private idleFrames = 0;
  private modifierMiddleAction: 'rotate' | 'truck' | 'dolly' | null = null;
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
    this.applyControlMapping();
    this.bindControlEvents(this.cameraControls);

    this.resize();
  }

  private cappedDpr() {
    return Math.min(window.devicePixelRatio || 1, 1.75);
  }

  private addLights() {
    const hemi = new THREE.HemisphereLight(0xe7ecf2, 0x303338, 1.35);
    hemi.position.set(0, 1, 0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2.4, 3.4, 2.2);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xcfd8e6, 0.85);
    fill.position.set(-2.6, 0.8, -1.8);
    this.scene.add(fill);
  }

  /**
   * CAD input mapping: left selects (handled outside), middle orbits, middle +
   * Ctrl/Cmd pans, middle + Shift dollies, wheel zooms toward the cursor, and
   * right-drag pans as a trackpad fallback.
   */
  private applyControlMapping() {
    // Orthographic cameras cannot dolly: ACTION.DOLLY only slides the eye and
    // leaves the frustum unchanged. ZOOM adjusts the extent, which is what a
    // CAD user expects from wheel and Shift+middle in that projection.
    const zoomAction =
      this.projection === 'orthographic' ? CameraControls.ACTION.ZOOM : CameraControls.ACTION.DOLLY;
    const middle =
      this.modifierMiddleAction === 'rotate'
        ? CameraControls.ACTION.ROTATE
        : this.modifierMiddleAction === 'truck'
          ? CameraControls.ACTION.TRUCK
          : this.modifierMiddleAction === 'dolly'
            ? zoomAction
            : CameraControls.ACTION.ROTATE;
    this.cameraControls.mouseButtons.left = CameraControls.ACTION.NONE;
    this.cameraControls.mouseButtons.middle = middle;
    this.cameraControls.mouseButtons.right = CameraControls.ACTION.TRUCK;
    this.cameraControls.mouseButtons.wheel = zoomAction;
  }

  /**
   * camera-controls' ZOOM path changes `camera.zoom`; mirror it into the
   * frustum so wheel and Shift+middle visibly rescale the model.
   */
  private syncOrthoFromCamera() {
    const zoom = this.orthographic.zoom;
    if (!Number.isFinite(zoom) || zoom <= 0) return;
    const desired = this.baseOrthoHeight / zoom;
    if (Math.abs(desired - this.orthoHeight) > 1e-6) {
      this.orthoHeight = desired;
      this.updateOrthoFrustum();
    }
  }

  /** Current orthographic view height, exposed for zoom assertions. */
  getOrthoHeight(): number {
    return this.orthoHeight;
  }

  /** Applies Ctrl/Cmd (pan) and Shift (dolly) modifiers to middle-drag. */
  setModifiers(event: {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean}) {
    const next = event.ctrlKey || event.metaKey ? 'truck' : event.shiftKey ? 'dolly' : 'rotate';
    if (next === this.modifierMiddleAction) return;
    this.modifierMiddleAction = next;
    this.applyControlMapping();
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
    this.applyControlMapping();
    this.invalidate();
  }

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
    this.baseOrthoHeight = this.orthoHeight;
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
      // Orthographic extent is controlled by orthoHeight; factor > 1 zooms in.
      this.orthoHeight = Math.max(0.02, Math.min(20, this.orthoHeight / factor));
      this.updateOrthoFrustum();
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

  /** Smoothly moves to one of the standard views around the current target. */
  async setStandardView(view: StandardView, animate = true): Promise<void> {
    const direction = new THREE.Vector3(...STANDARD_VIEW_DIRECTIONS[view]).normalize();
    const distance = Math.max(0.08, this.cameraControls.distance);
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
    if (this.projection === 'orthographic') this.syncOrthoFromCamera();
    if (cameraMoving || this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.activeCamera());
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
