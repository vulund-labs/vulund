/**
 * Minimal, dependency-free glTF 2.0 (binary .glb) reader for the demo asset.
 *
 * Scope is deliberately narrow: it reads node transforms, triangle position and
 * normal attributes and PBR base colours, which is everything the inspection
 * viewer draws. Unsupported features throw instead of silently drawing wrong
 * geometry, so a future asset swap cannot quietly misrepresent a model.
 */

export interface MeshPartGeometry {
  /** glTF node name. */
  nodeName: string;
  /** Interleaved xyz positions in the node's local space, in metres. */
  positions: Float32Array;
  /** Matching xyz normals; zero-filled when the asset has none. */
  normals: Float32Array;
  indices: Uint32Array;
  baseColor: [number, number, number, number];
  /** Rest transform from the glTF node: translation, rotation (quaternion), scale. */
  rest: {translation: [number, number, number]; rotation: [number, number, number, number]; scale: [number, number, number]};
  /** Parent transform chain applied on load (e.g. unit conversion). */
  parentMatrix: Float32Array;
}

export interface LoadedModel {
  parts: MeshPartGeometry[];
  animationNames: string[];
  generator: string;
}

interface GltfJson {
  asset?: {version?: string; generator?: string};
  scenes?: Array<{nodes?: number[]}>;
  scene?: number;
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  materials?: GltfMaterial[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: Array<{byteLength?: number}>;
  animations?: Array<{name?: string}>;
  extensionsRequired?: string[];
}

interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface GltfMesh {
  name?: string;
  primitives?: Array<{attributes?: Record<string, number>; indices?: number; mode?: number; material?: number}>;
}

interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: {baseColorFactor?: number[]};
}

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType?: number;
  count?: number;
  type?: string;
}

interface GltfBufferView {
  buffer?: number;
  byteOffset?: number;
  byteLength?: number;
  byteStride?: number;
}

const COMPONENT = {
  5120: {bytes: 1, read: (v: DataView, o: number) => v.getInt8(o)},
  5121: {bytes: 1, read: (v: DataView, o: number) => v.getUint8(o)},
  5122: {bytes: 2, read: (v: DataView, o: number) => v.getInt16(o, true)},
  5123: {bytes: 2, read: (v: DataView, o: number) => v.getUint16(o, true)},
  5125: {bytes: 4, read: (v: DataView, o: number) => v.getUint32(o, true)},
  5126: {bytes: 4, read: (v: DataView, o: number) => v.getFloat32(o, true)},
} as const;

const TYPE_SIZE: Record<string, number> = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};

function parseGlb(buffer: ArrayBuffer): {json: GltfJson; bin: ArrayBuffer} {
  const view = new DataView(buffer);
  if (view.byteLength < 20) throw new Error('File is too small to be a GLB');
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file (bad magic)');
  if (view.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 GLB files are supported');
  const total = view.getUint32(8, true);
  if (total > buffer.byteLength) throw new Error('GLB declares more bytes than the file contains');

  let offset = 12;
  let json: GltfJson | null = null;
  let bin: ArrayBuffer | null = null;
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > total) throw new Error('GLB chunk exceeds the file');
    if (type === 0x4e4f534a) {
      const text = new TextDecoder().decode(new Uint8Array(buffer, start, length));
      json = JSON.parse(text) as GltfJson;
    } else if (type === 0x004e4942) {
      bin = buffer.slice(start, start + length);
    }
    offset = start + length + ((4 - (length % 4)) % 4);
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  if (!bin) throw new Error('GLB has no binary chunk');
  return {json, bin};
}

function readAccessor(json: GltfJson, bin: ArrayBuffer, index: number): number[] {
  const accessor = json.accessors?.[index];
  if (!accessor || accessor.bufferView === undefined) throw new Error(`Accessor ${index} is unavailable`);
  const viewDef = json.bufferViews?.[accessor.bufferView];
  const component = accessor.componentType ? COMPONENT[accessor.componentType as keyof typeof COMPONENT] : undefined;
  if (!viewDef || !component) throw new Error(`Accessor ${index} uses an unsupported layout`);
  const size = TYPE_SIZE[accessor.type ?? 'SCALAR'] ?? 1;
  const count = accessor.count ?? 0;
  const stride = viewDef.byteStride ?? component.bytes * size;
  const base = (viewDef.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const data = new DataView(bin);
  const out: number[] = new Array(count * size);
  for (let i = 0; i < count; i += 1) {
    for (let c = 0; c < size; c += 1) {
      out[i * size + c] = component.read(data, base + i * stride + c * component.bytes);
    }
  }
  return out;
}

function readFloatAccessor(json: GltfJson, bin: ArrayBuffer, index: number): Float32Array {
  return Float32Array.from(readAccessor(json, bin, index));
}

function readIndexAccessor(json: GltfJson, bin: ArrayBuffer, index: number): Uint32Array {
  return Uint32Array.from(readAccessor(json, bin, index));
}

function mat4Identity(): Float32Array {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function composeTrs(t: number[], r: number[], s: number[]): Float32Array {
  const [x, y, z, w] = r;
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
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}

function multiply(a: Float32Array, b: Float32Array, out = new Float32Array(16)): Float32Array {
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

/** Loads the demo GLB from bytes. Never starts its animations. */
export function parseGlbModel(buffer: ArrayBuffer): LoadedModel {
  const {json, bin} = parseGlb(buffer);
  const unsupported = json.extensionsRequired ?? [];
  if (unsupported.length) throw new Error(`Unsupported required glTF extensions: ${unsupported.join(', ')}`);

  const sceneDef = json.scenes?.[json.scene ?? 0];
  const rootNodes = sceneDef?.nodes ?? [];
  const parts: MeshPartGeometry[] = [];

  const visit = (nodeIndex: number, parent: Float32Array) => {
    const node = json.nodes?.[nodeIndex];
    if (!node) return;
    const local = node.matrix
      ? Float32Array.from(node.matrix)
      : composeTrs(node.translation ?? [0, 0, 0], node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1]);
    const world = multiply(parent, local);

    if (node.mesh !== undefined) {
      const mesh = json.meshes?.[node.mesh];
      if (!mesh?.primitives?.length) throw new Error(`Mesh ${node.mesh} has no primitives`);
      if (mesh.primitives.length !== 1) throw new Error('Multi-primitive meshes are not supported');
      const primitive = mesh.primitives[0];
      if (primitive.mode !== undefined && primitive.mode !== 4) throw new Error('Only triangle meshes are supported');
      const positionAccessor = primitive.attributes?.POSITION;
      const indexAccessor = primitive.indices;
      if (positionAccessor === undefined || indexAccessor === undefined) {
        throw new Error(`Mesh ${node.mesh} needs indexed POSITION data`);
      }
      const positions = readFloatAccessor(json, bin, positionAccessor);
      const normals =
        primitive.attributes?.NORMAL !== undefined
          ? readFloatAccessor(json, bin, primitive.attributes.NORMAL)
          : new Float32Array(positions.length);
      const indices = readIndexAccessor(json, bin, indexAccessor);
      const material = primitive.material !== undefined ? json.materials?.[primitive.material] : undefined;
      const factor = material?.pbrMetallicRoughness?.baseColorFactor ?? [0.7, 0.7, 0.7, 1];
      /**
       * The mesh keeps its own rest TRS so explosion can be applied to it and
       * reset exactly; `parentMatrix` carries the rest chain above it (here the
       * single scene root with its unit scale and Y-up rotation).
       */
      const parentMatrix = parent.slice();
      parts.push({
        nodeName: node.name ?? `node-${nodeIndex}`,
        positions,
        normals,
        indices,
        baseColor: [factor[0], factor[1], factor[2], factor[3] ?? 1],
        rest: {
          translation: (node.translation ?? [0, 0, 0]) as [number, number, number],
          rotation: (node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number],
          scale: (node.scale ?? [1, 1, 1]) as [number, number, number],
        },
        parentMatrix: new Float32Array(parentMatrix),
      });
    }

    for (const child of node.children ?? []) visit(child, world);
  };

  for (const root of rootNodes) visit(root, mat4Identity());
  if (!parts.length) throw new Error('The model contains no drawable meshes');
  return {
    parts,
    animationNames: (json.animations ?? []).map((animation) => animation.name ?? 'unnamed'),
    generator: json.asset?.generator ?? 'unknown',
  };
}

export async function loadDemoModel(url: string, signal?: AbortSignal): Promise<LoadedModel> {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error(`The demo mesh answered with HTTP ${response.status}`);
  return parseGlbModel(await response.arrayBuffer());
}
