import * as THREE from 'three';

export type GizmoAxis = 'x+' | 'x-' | 'y+' | 'y-' | 'z+' | 'z-';

export interface GizmoHit {
  axis: GizmoAxis;
  /** Direction from the model centre towards that axis, in world space. */
  direction: [number, number, number];
}

const AXIS_COLOR = {
  x: new THREE.Color(0xc0442f),
  y: new THREE.Color(0x2f7d3f),
  z: new THREE.Color(0x2f5fa8),
} as const;

const AXIS_ORDER: Array<{axis: GizmoAxis; dir: [number, number, number]}> = [
  {axis: 'x+', dir: [1, 0, 0]},
  {axis: 'x-', dir: [-1, 0, 0]},
  {axis: 'y+', dir: [0, 1, 0]},
  {axis: 'y-', dir: [0, -1, 0]},
  {axis: 'z+', dir: [0, 0, 1]},
  {axis: 'z-', dir: [0, 0, -1]},
];

/**
 * 3D orientation gizmo.
 *
 * It renders as a fixed-size overlay with the *same* WebGLRenderer and follows
 * the main camera's orientation, so there is no second context and no separate
 * camera state. The gizmo camera never mutates the navigation camera; clicks are
 * returned as world directions and applied by the caller through camera-controls.
 *
 * Reference: Three.js ViewHelper uses a similar layout but mutates the main
 * camera directly, which conflicts with camera-controls, so only the layout is
 * reused here.
 */
export class OrientationGizmo {
  private scene = new THREE.Scene();
  private camera = (() => {
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10);
    camera.position.set(0, 0, 3);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    return camera;
  })();
  private root = new THREE.Group();
  private hits: Array<{
    mesh: THREE.Mesh;
    axis: GizmoAxis;
    dir: [number, number, number];
    label?: THREE.Sprite;
  }> = [];
  private picks: Array<{mesh: THREE.Mesh; axis: GizmoAxis; dir: [number, number, number]}> = [];
  private centreMesh: THREE.Mesh | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hovered: GizmoAxis | null = null;
  private size = 104;

  constructor() {
    this.scene.add(this.root);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(1.6, 2, 2.4);
    this.scene.add(key);

    for (const {axis, dir} of AXIS_ORDER) {
      const colour = AXIS_COLOR[axis[0] as 'x' | 'y' | 'z'];
      const direction = new THREE.Vector3(...dir);
      const negative = dir.some((value) => value < 0);

      // Shaft: a thin cylinder from the centre towards the axis tip.
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 0.62, 10),
        new THREE.MeshStandardMaterial({color: colour, roughness: 0.5, metalness: 0.05}),
      );
      shaft.position.copy(direction.clone().multiplyScalar(negative ? 0.2 : 0.42));
      shaft.scale.setScalar(negative ? 0.55 : 1);
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      this.root.add(shaft);

      // Positive axes get a sphere at the arrow head. Negative axes get a flat
      // disc on the far side of the centre: it stays visible (and clickable)
      // whichever way the camera faces, like conventional CAD view cubes.
      const tip = negative
        ? new THREE.Mesh(
            new THREE.CircleGeometry(0.16, 24),
            new THREE.MeshStandardMaterial({color: colour, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide}),
          )
        : new THREE.Mesh(
            new THREE.SphereGeometry(0.17, 20, 16),
            new THREE.MeshStandardMaterial({color: colour, roughness: 0.4, metalness: 0.05}),
          );
      tip.position.copy(direction.clone().multiplyScalar(negative ? 0.34 : 0.78));
      if (negative) tip.lookAt(0, 0, 0);
      tip.userData.axis = axis;
      this.root.add(tip);

      // Axis letter on the arrowhead, so the direction is readable and the
      // arrowhead is obvious even at small sizes.
      const label = createAxisLabel(axis[0].toUpperCase(), colour);
      label.position.copy(direction.clone().multiplyScalar(negative ? 0.34 : 0.78));
      label.position.multiplyScalar(1.05);
      this.root.add(label);

      this.hits.push({mesh: tip, axis, dir, label});
    }

    // Clickable centre cube.
    const centre = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.34, 0.34),
      new THREE.MeshStandardMaterial({color: 0xb7bcc2, roughness: 0.65}),
    );
    this.root.add(centre);
    this.centreMesh = centre;
    // Tips are picked first; the centre cube is only a fallback so it can never
    // shadow an axis arrow that sits behind it on screen.
    this.picks.push(...this.hits);

  }

  getSize(): number {
    return this.size;
  }

  /** Copies the main camera's orientation so the gizmo tracks rotation. */
  syncFrom(camera: THREE.Camera) {
    this.root.quaternion.copy(camera.quaternion).invert();
  }

  /** Hit-tests a client point inside the gizmo rectangle. */
  /**
   * Picks the axis whose *projected* tip is nearest the pointer, using the tip's
   * on-screen radius as the hit test. This is deliberately occlusion-free: an
   * arrow pointing away from the camera still shows a small disc (see below) and
   * must stay clickable, which raycasting against the sphere would prevent.
   */
  pick(clientX: number, clientY: number, rect: {left: number; top: number; size: number}): GizmoHit | null {
    const nx = (clientX - rect.left) / rect.size;
    const ny = (clientY - rect.top) / rect.size;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;

    let best: {hit: GizmoHit; distance: number} | null = null;
    for (const {axis, dir, mesh} of this.hits) {
      const projected = this.projectTip(mesh);
      if (!projected) continue;
      // Pointer in the gizmo's normalised space; tips project to 0..1 as well.
      const dx = projected[0] - nx;
      const dy = projected[1] - ny;
      const distance = Math.hypot(dx, dy);
      if (distance <= 0.185 && (!best || distance < best.distance)) {
        best = {hit: {axis, direction: dir}, distance};
      }
    }
    if (best) return best.hit;
    // Centre cube position (origin) selects the isometric home direction.
    const centre = this.projectTip(this.centreMesh);
    if (centre && Math.hypot(centre[0] - nx, centre[1] - ny) <= 0.16) {
      return {axis: 'z+', direction: [0, 0, 1]};
    }
    return null;
  }

  /** Projected tip positions in NDC, for deterministic pointer tests. */
  projectTips(): Array<{axis: GizmoAxis; ndc: [number, number]}> {
    return this.hits.flatMap(({mesh, axis}) => {
      const projected = this.projectTip(mesh);
      return projected ? [{axis, ndc: [projected[0] * 2 - 1, 1 - projected[1] * 2] as [number, number]}] : [];
    });
  }

  /** Projected tip position in 0..1 gizmo space, or null if behind the camera. */
  private projectTip(object: THREE.Object3D | null): [number, number] | null {
    if (!object) return null;
    this.camera.updateMatrix();
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.root.updateMatrixWorld(true);
    const p = object.getWorldPosition(new THREE.Vector3()).project(this.camera);
    if (p.z > 1) return null;
    return [(p.x + 1) / 2, (1 - p.y) / 2];
  }

  hover(axis: GizmoAxis | null) {
    if (this.hovered === axis) return false;
    this.hovered = axis;
    for (const {mesh, axis: meshAxis, label} of this.hits) {
      const scale = meshAxis === axis ? 1.32 : 1;
      mesh.scale.setScalar(scale);
      label?.scale.setScalar(meshAxis === axis ? 0.36 : 0.28);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.emissive.set(axis === meshAxis ? 0x333333 : 0x000000);
      material.emissiveIntensity = axis === meshAxis ? 0.6 : 0;
    }
    return true;
  }

  render(
    renderer: THREE.WebGLRenderer,
    rect: {x: number; y: number; size: number},
    restore: {viewport: {width: number; height: number}; clearColor: THREE.Color},
  ) {
    this.size = rect.size;
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    // Two things matter for a correct overlay on top of the main pass:
    //  1. render into a viewport/scissor in the renderer's *pixel* space (which
    //     already includes its pixel ratio), then restore the full viewport;
    //  2. clear only the gizmo's depth so it draws over the model without
    //     wiping the colour buffer the model lives in.
    const previousAutoClear = renderer.autoClear;
    const previousScissorTest = renderer.getScissorTest();
    const previousViewport = new THREE.Vector4();
    renderer.getViewport(previousViewport);
    const previousSize = new THREE.Vector2();
    renderer.getSize(previousSize);
    const pixelRatio = renderer.getPixelRatio();
    // Renderer viewport/scissor are in CSS pixels; the drawing buffer is scaled
    // by the pixel ratio, so convert the rect once here.
    const rectX = rect.x / pixelRatio;
    const rectY = rect.y / pixelRatio;
    const rectSize = rect.size / pixelRatio;
    renderer.setScissorTest(true);
    renderer.setScissor(rectX, rectY, rectSize, rectSize);
    renderer.setViewport(rectX, rectY, rectSize, rectSize);
    renderer.autoClear = false;
    // Only depth is cleared, so the gizmo floats over the model with no card.
    renderer.clearDepth();
    // Keep depth testing so nearer gizmo parts win; the scissor + viewport
    // confine the pass to its corner and leave the model untouched.
    renderer.render(this.scene, this.camera);
    renderer.autoClear = previousAutoClear;
    renderer.setScissorTest(previousScissorTest);
    renderer.setViewport(0, 0, previousSize.x, previousSize.y);
    renderer.setClearColor(restore.clearColor, 1);
  }

  dispose() {
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.Material & {map?: THREE.Texture | null};
      if (Array.isArray(material)) {
        material.forEach((entry) => {
          const mapped = entry as THREE.Material & {map?: THREE.Texture | null};
          mapped.map?.dispose();
          entry.dispose();
        });
      } else if (material) {
        material.map?.dispose();
        material.dispose();
      }
    });
    this.scene.clear();
    this.hits = [];
    this.picks = [];
  }
}

/** Canvas-textured sprite showing one axis letter (crisp at any gizmo size). */
function createAxisLabel(letter: string, colour: THREE.Color): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, 64, 64);
    context.fillStyle = '#ffffff';
    context.strokeStyle = `#${colour.getHexString()}`;
    context.lineWidth = 6;
    context.beginPath();
    context.arc(32, 32, 26, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = `#${colour.getHexString()}`;
    context.font = 'bold 34px ui-sans-serif, system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(letter, 32, 34);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({map: texture, transparent: true, depthTest: false});
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(0.28);
  sprite.renderOrder = 2;
  return sprite;
}
