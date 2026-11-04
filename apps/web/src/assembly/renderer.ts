import type {MeshPartGeometry} from './glb';

export interface Camera {
  /** Orbit angles in radians. */
  yaw: number;
  pitch: number;
  distance: number;
  target: [number, number, number];
}

export interface RenderPart {
  id: string;
  geometry: MeshPartGeometry;
  /** World offset in metres (model space) added to the part's rest position. */
  offset: [number, number, number];
  visible: boolean;
  selected: boolean;
  dimmed: boolean;
}

type Vec3 = [number, number, number];

/** Column-major 4x4 multiply: out = a * b. */
function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      out[col * 4 + row] =
        a[row] * b[col * 4] +
        a[4 + row] * b[col * 4 + 1] +
        a[8 + row] * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function perspective(fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

function lookAt(eye: Vec3, target: Vec3, up: Vec3): Float32Array {
  const z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}

function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Column-major translation from the model-space offset. */
function translation(x: number, y: number, z: number): Float32Array {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

/** Compose quaternion + translation + scale into a column-major 4x4 matrix. */
function compose(rest: MeshPartGeometry['rest']): Float32Array {
  const [x, y, z, w] = rest.rotation;
  const [sx, sy, sz] = rest.scale;
  const [tx, ty, tz] = rest.translation;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  return new Float32Array([
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ]);
}

function transformPoint(m: Float32Array, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

const VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec3 aNormal;
uniform mat4 uModel;
uniform mat4 uViewProjection;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  gl_Position = uViewProjection * world;
}`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec3 vNormal;
varying vec3 vWorld;
uniform vec3 uBaseColor;
uniform vec3 uCamera;
uniform float uSelected;
uniform float uDimmed;
void main() {
  vec3 normal = normalize(vNormal);
  vec3 keyDir = normalize(vec3(0.45, 0.75, 0.6));
  vec3 fillDir = normalize(vec3(-0.6, 0.2, -0.7));
  vec3 viewDir = normalize(uCamera - vWorld);
  float key = max(dot(normal, keyDir), 0.0);
  float fill = max(dot(normal, fillDir), 0.0);
  float rim = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.5);
  vec3 base = mix(uBaseColor, vec3(0.95, 0.52, 0.2), uSelected * 0.55);
  vec3 color = base * (0.34 + 0.62 * key + 0.22 * fill) + vec3(0.28) * rim;
  color = mix(color, vec3(0.72, 0.7, 0.66), uDimmed * 0.68);
  gl_FragColor = vec4(color, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL could not create a shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compilation failed: ${gl.getShaderInfoLog(shader) ?? 'unknown error'}`);
  }
  return shader;
}

interface GpuPart {
  positionBuffer: WebGLBuffer;
  normalBuffer: WebGLBuffer;
  indexBuffer: WebGLBuffer;
  indexCount: number;
  /** Triangle indices kept on the CPU for picking. */
  indices: Uint32Array;
  /** Parent chain above the mesh node (library root: Y-up rotation + unit scale). */
  parentMatrix: Float32Array;
  /** Rest TRS of the mesh node itself. */
  rest: MeshPartGeometry['rest'];
  baseColor: [number, number, number, number];
  /** Cached positions in world space at rest, used by the CPU picker. */
  worldPositions: Float32Array;
}

export class AssemblyRenderer {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private attributes: {position: number; normal: number};
  private uniforms: Record<string, WebGLUniformLocation | null>;
  private canvas: HTMLCanvasElement;
  private gpu = new Map<string, GpuPart>();
  private camera: Camera = {yaw: 0.7, pitch: 0.55, distance: 1, target: [0, 0, 0]};
  private defaultCamera: Camera | null = null;
  private frameRequested = false;
  private pendingFrame: number | null = null;
  private disposed = false;
  private parts: RenderPart[] = [];

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {antialias: true, alpha: false, preserveDrawingBuffer: true});
    if (!gl) throw new Error('WebGL is not available in this browser');
    this.canvas = canvas;
    this.gl = gl;
    this.program = gl.createProgram() as WebGLProgram;
    gl.attachShader(this.program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(this.program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(`Shader link failed: ${gl.getProgramInfoLog(this.program) ?? 'unknown error'}`);
    }
    this.attributes = {
      position: gl.getAttribLocation(this.program, 'aPosition'),
      normal: gl.getAttribLocation(this.program, 'aNormal'),
    };
    this.uniforms = {
      model: gl.getUniformLocation(this.program, 'uModel'),
      viewProjection: gl.getUniformLocation(this.program, 'uViewProjection'),
      baseColor: gl.getUniformLocation(this.program, 'uBaseColor'),
      camera: gl.getUniformLocation(this.program, 'uCamera'),
      selected: gl.getUniformLocation(this.program, 'uSelected'),
      dimmed: gl.getUniformLocation(this.program, 'uDimmed'),
    };
    // WebGL 1 needs this extension enabled before UNSIGNED_INT index buffers work;
    // without it drawElements raises INVALID_ENUM and nothing is drawn.
    const uintIndices = gl.getExtension('OES_element_index_uint');
    if (!uintIndices) throw new Error('This browser cannot draw 32-bit index buffers');
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  /** Uploads geometry once. Rest transforms are kept so reset is exact. */
  setGeometry(parts: Array<{id: string; geometry: MeshPartGeometry}>): void {
    const gl = this.gl;
    this.gpu.clear();
    for (const {id, geometry} of parts) {
      const positionBuffer = gl.createBuffer();
      const normalBuffer = gl.createBuffer();
      const indexBuffer = gl.createBuffer();
      if (!positionBuffer || !normalBuffer || !indexBuffer) throw new Error('WebGL buffer allocation failed');
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, geometry.normals, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);

      const restModel = multiply(geometry.parentMatrix, compose(geometry.rest));
      const worldPositions = new Float32Array(geometry.positions.length);
      for (let i = 0; i < geometry.positions.length; i += 3) {
        const p = transformPoint(restModel, [
          geometry.positions[i],
          geometry.positions[i + 1],
          geometry.positions[i + 2],
        ]);
        worldPositions[i] = p[0];
        worldPositions[i + 1] = p[1];
        worldPositions[i + 2] = p[2];
      }
      this.gpu.set(id, {
        positionBuffer,
        normalBuffer,
        indexBuffer,
        indexCount: geometry.indices.length,
        indices: geometry.indices,
        parentMatrix: geometry.parentMatrix,
        rest: geometry.rest,
        baseColor: geometry.baseColor,
        worldPositions,
      });
    }
    this.fit();
  }

  setParts(parts: RenderPart[]): void {
    this.parts = parts;
    this.requestRender();
  }

  /** Frames every mesh at its rest position (or the selection when given). */
  fit(options: {partId?: string} = {}): void {
    const ids = options.partId ? [options.partId] : [...this.gpu.keys()];
    let min: Vec3 = [Infinity, Infinity, Infinity];
    let max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const id of ids) {
      const gpu = this.gpu.get(id);
      if (!gpu) continue;
      // Frame the current on-screen positions (rest + explosion offset), so Fit
      // still works in exploded mode.
      const renderPart = this.parts.find((candidate) => candidate.id === id);
      const offset = renderPart ? this.worldOffset(renderPart) : [0, 0, 0];
      const p = gpu.worldPositions;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i] + offset[0];
        const y = p[i + 1] + offset[1];
        const z = p[i + 2] + offset[2];
        min = [Math.min(min[0], x), Math.min(min[1], y), Math.min(min[2], z)];
        max = [Math.max(max[0], x), Math.max(max[1], y), Math.max(max[2], z)];
      }
    }
    if (!Number.isFinite(min[0])) return;
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const radius = Math.max(0.02, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    const distance = radius / Math.sin((50 * Math.PI) / 180 / 2) * 0.92;
    this.camera = {
      yaw: options.partId ? this.camera.yaw : 0.72,
      pitch: options.partId ? this.camera.pitch : 0.62,
      distance,
      target: center,
    };
    // Only the unfiltered rest fit becomes the Reset view target.
    if (!options.partId && this.parts.every((part) => part.offset[0] === 0 && part.offset[1] === 0 && part.offset[2] === 0)) {
      this.defaultCamera = {...this.camera, target: [...center]};
    }
    this.requestRender();
  }

  resetView(): void {
    if (this.defaultCamera) this.camera = {...this.defaultCamera, target: [...this.defaultCamera.target]};
    this.requestRender();
  }

  getCamera(): Camera {
    return {...this.camera, target: [...this.camera.target]};
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    this.camera.yaw += deltaYaw;
    this.camera.pitch = Math.max(-1.45, Math.min(1.45, this.camera.pitch + deltaPitch));
    this.requestRender();
  }

  zoom(factor: number): void {
    this.camera.distance = Math.max(0.01, Math.min(10, this.camera.distance * factor));
    this.requestRender();
  }

  /** Resizes the drawing buffer only when it actually changed; callers decide when to redraw. */
  resize(): boolean {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width === width && this.canvas.height === height) return false;
    this.canvas.width = width;
    this.canvas.height = height;
    return true;
  }

  /** Returns the part id under a client-space point, or null. */
  pick(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const viewProjection = this.viewProjection();
    let best: {id: string; distance: number} | null = null;
    for (const part of this.parts) {
      if (!part.visible) continue;
      const gpu = this.gpu.get(part.id);
      if (!gpu) continue;
      const offset = this.worldOffset(part);
      const world = gpu.worldPositions;
      const index = gpu.indices;
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i];
        const b = index[i + 1];
        const c = index[i + 2];
        const p0 = project(viewProjection, rect, world[a * 3] + offset[0], world[a * 3 + 1] + offset[1], world[a * 3 + 2] + offset[2]);
        const p1 = project(viewProjection, rect, world[b * 3] + offset[0], world[b * 3 + 1] + offset[1], world[b * 3 + 2] + offset[2]);
        const p2 = project(viewProjection, rect, world[c * 3] + offset[0], world[c * 3 + 1] + offset[1], world[c * 3 + 2] + offset[2]);
        if (!p0 || !p1 || !p2) continue;
        const bary = barycentric(x, y, p0, p1, p2);
        if (!bary) continue;
        // NDC z is in [-1, 1] after perspective divide; smaller is nearer.
        const depth = bary[0] * p0[2] + bary[1] * p1[2] + bary[2] * p2[2];
        if (!best || depth < best.distance) best = {id: part.id, distance: depth};
      }
    }
    return best?.id ?? null;
  }

  /**
   * Projects a visible part's world-space centre to client coordinates. Used by
   * the dev-only test hook so end-to-end checks click real geometry rather than
   * guessing at pixels.
   */
  screenPointFor(partId: string): {x: number; y: number} | null {
    const part = this.parts.find((candidate) => candidate.id === partId && candidate.visible);
    const gpu = this.gpu.get(partId);
    if (!part || !gpu) return null;
    const rect = this.canvas.getBoundingClientRect();
    const vp = this.viewProjection();
    const offset = this.worldOffset(part);
    const positions = gpu.worldPositions;
    // Test projected vertices until one actually picks back to this part, so a
    // part hidden behind another from this angle yields null instead of a
    // misleading point.
    const step = Math.max(3, Math.floor(positions.length / 3 / 256) * 3);
    for (let i = 0; i < positions.length; i += step) {
      const p = project(vp, rect, positions[i] + offset[0], positions[i + 1] + offset[1], positions[i + 2] + offset[2]);
      if (!p) continue;
      const client = {x: rect.left + p[0], y: rect.top + p[1]};
      if (client.x < rect.left || client.x > rect.right || client.y < rect.top || client.y > rect.bottom) continue;
      if (this.pick(client.x, client.y) === partId) return client;
    }
    return null;
  }

  requestRender(): void {
    if (this.frameRequested || this.disposed) return;
    this.frameRequested = true;
    this.pendingFrame = requestAnimationFrame(() => {
      this.frameRequested = false;
      this.pendingFrame = null;
      this.draw();
    });
  }

  /** Cancels pending frames and releases GPU resources; the renderer is unusable afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.pendingFrame !== null) cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = null;
    this.frameRequested = false;
    const gl = this.gl;
    for (const gpu of this.gpu.values()) {
      gl.deleteBuffer(gpu.positionBuffer);
      gl.deleteBuffer(gpu.normalBuffer);
      gl.deleteBuffer(gpu.indexBuffer);
    }
    this.gpu.clear();
    this.parts = [];
    gl.deleteProgram(this.program);
    // Deliberately no loseContext(): the canvas is shared across StrictMode
    // remounts, so forcing context loss would break the live renderer.
  }



  /** Applies the display offset in world space, i.e. after the library Y-up parent. */
  private modelMatrix(part: RenderPart): Float32Array {
    const gpu = this.gpu.get(part.id);
    if (!gpu) return translation(0, 0, 0);
    // Offsets are authored in world metres, so they are added after the parent
    // chain (which carries the library's Y-up rotation and 0.001 unit scale).
    // Offset 0 therefore reproduces the loaded rest transform exactly.
    const model = multiply(gpu.parentMatrix, compose(gpu.rest));
    model[12] += part.offset[0];
    model[13] += part.offset[1];
    model[14] += part.offset[2];
    return model;
  }

  /** Translates a model-frame offset into the viewer's world frame. */
  private worldOffset(part: RenderPart): Vec3 {
    // Offsets are already world-space metres.
    return part.offset;
  }

  private eye(): Vec3 {
    const cam = this.camera;
    const cp = Math.cos(cam.pitch);
    return [
      cam.target[0] + cam.distance * cp * Math.cos(cam.yaw),
      cam.target[1] + cam.distance * Math.sin(cam.pitch),
      cam.target[2] + cam.distance * cp * Math.sin(cam.yaw),
    ];
  }

  private viewProjection(): Float32Array {
    const aspect = Math.max(0.2, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const projection = perspective((50 * Math.PI) / 180, aspect, this.camera.distance * 0.01, this.camera.distance * 100);
    const view = lookAt(this.eye(), this.camera.target, [0, 1, 0]);
    return multiply(projection, view);
  }

  private draw(): void {
    if (this.disposed) return;
    const gl = this.gl;
    this.resize();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.945, 0.937, 0.906, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.viewProjection, false, this.viewProjection());
    const eye = this.eye();
    gl.uniform3f(this.uniforms.camera, eye[0], eye[1], eye[2]);

    for (const part of this.parts) {
      if (!part.visible) continue;
      const gpu = this.gpu.get(part.id);
      if (!gpu) continue;
      gl.uniformMatrix4fv(this.uniforms.model, false, this.modelMatrix(part));
      gl.uniform3f(this.uniforms.baseColor, gpu.baseColor[0], gpu.baseColor[1], gpu.baseColor[2]);
      gl.uniform1f(this.uniforms.selected, part.selected ? 1 : 0);
      gl.uniform1f(this.uniforms.dimmed, part.dimmed ? 1 : 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.positionBuffer);
      gl.enableVertexAttribArray(this.attributes.position);
      gl.vertexAttribPointer(this.attributes.position, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.normalBuffer);
      gl.enableVertexAttribArray(this.attributes.normal);
      gl.vertexAttribPointer(this.attributes.normal, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.indexBuffer);
      gl.drawElements(gl.TRIANGLES, gpu.indexCount, gl.UNSIGNED_INT, 0);
    }
  }
}

function project(vp: Float32Array, rect: DOMRect, x: number, y: number, z: number): [number, number, number] | null {
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (cw <= 0) return null;
  return [((cx / cw + 1) / 2) * rect.width, ((1 - cy / cw) / 2) * rect.height, cz / cw];
}

/** Barycentric weights of a point in a screen-space triangle, or null when outside. */
function barycentric(
  px: number,
  py: number,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
): [number, number, number] | null {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-9) return null;
  const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
  const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
  const w2 = 1 - w0 - w1;
  const epsilon = -1e-6;
  if (w0 < epsilon || w1 < epsilon || w2 < epsilon) return null;
  return [w0, w1, w2];
}
