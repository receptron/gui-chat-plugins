import {
  type Texture,
  NearestFilter,
  LinearFilter,
  NearestMipmapNearestFilter,
  LinearMipmapNearestFilter,
  NearestMipmapLinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  Group,
  LoadingManager,
  Mesh,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export const MAX_GLB_BYTES = 12_000_000;

function check(ok: unknown): asserts ok {
  if (!ok)
    throw Error(
      "Invalid or oversized GLB. Use a self-contained glTF 2.0 triangle scene with embedded PNG/JPEG.",
    );
}

// Inspect dimensions before handing compressed images to the browser.
function pixels(b: Uint8Array, mime: string): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  if (
    mime === "image/png" &&
    v.getUint32(0) === 0x89504e47 &&
    v.getUint32(4) === 0x0d0a1a0a
  )
    return [v.getUint32(16), v.getUint32(20)];
  if (mime === "image/jpeg" && v.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 255;) {
      if ([192, 193, 194].includes(b[i + 1] ?? 0))
        return [v.getUint16(i + 5), v.getUint16(i + 7)];
      i += 2 + v.getUint16(i + 2);
    }
  }
  throw Error("Expected an embedded PNG or JPEG");
}

type NodeDef = { children?: number[]; mesh?: number };
type Primitive = {
  attributes: Record<string, number>;
  indices?: number;
  mode?: number;
  targets?: unknown;
};
type Glb = {
  asset: { version: string };
  buffers: { byteLength: number }[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }[];
  accessors: {
    bufferView: number;
    count: number;
    sparse?: unknown;
    componentType: number;
    type: string;
    byteOffset?: number;
  }[];
  images?: { bufferView: number; mimeType: string }[];
  textures?: unknown[];
  materials?: unknown[];
  scenes: { nodes: number[] }[];
  scene?: number;
  nodes: NodeDef[];
  meshes: { primitives: Primitive[] }[];
  skins?: unknown[];
  animations?: unknown[];
  extensionsRequired?: string[];
};
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Load a static default scene. The CPU checker needs geometry and base colours only. */
export async function loadGlb(
  bytes: Uint8Array,
  images = true,
  decode?: (bytes: Uint8Array, mime: string) => Promise<Texture>,
): Promise<Group> {
  check(bytes.length >= 32 && bytes.length <= MAX_GLB_BYTES);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u = (i: number) => v.getUint32(i, true);
  const end = 20 + u(12);
  check(
    u(0) === 0x46546c67 &&
      u(4) === 2 &&
      u(8) === bytes.length &&
      end <= 2_000_020 &&
      end % 4 === 0 &&
      end + 8 <= bytes.length &&
      u(16) === 0x4e4f534a &&
      u(end + 4) === 0x004e4942 &&
      end + 8 + u(end) === bytes.length,
  );
  const bin = bytes.subarray(end + 8);
  const doc: Glb = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, end)),
    (key, value) => {
      if (key === "uri")
        throw Error(
          "External or data URI in GLB. Embed all resources in the binary chunk.",
        );
      if (
        [
          "extras",
          "__proto__",
          "extensions",
          "extensionsUsed",
          "animations",
          "cameras",
          "camera",
        ].includes(key)
      )
        return undefined;
      if (!images && key.endsWith("Texture")) return undefined;
      return value;
    },
  );
  if (doc.extensionsRequired?.length || doc.skins?.length)
    throw Error(
      "Use an uncompressed static GLB without skins or required extensions.",
    );
  check(
    doc.asset.version === "2.0" &&
      doc.buffers.length === 1 &&
      (doc.buffers[0]?.byteLength ?? Infinity) <= bin.length &&
      doc.nodes.length <= 1024 &&
      doc.meshes.length <= 512 &&
      (doc.textures?.length ?? 0) <= 32 &&
      (doc.materials?.length ?? 0) <= 256,
  );
  for (const b of doc.bufferViews)
    check(
      b.buffer === 0 &&
        integer(b.byteOffset ?? 0) &&
        integer(b.byteLength) &&
        (b.byteOffset ?? 0) + b.byteLength <= bin.length,
    );
  let total = 0;
  for (const a of doc.accessors) {
    const b = doc.bufferViews[a.bufferView];
    const stride =
      ([1, 1, 2, 2, 0, 4, 4][a.componentType - 5120] ?? 0) *
      ["", "SCALAR", "VEC2", "VEC3", "VEC4"].indexOf(a.type);
    check(
      !a.sparse &&
        b &&
        stride > 0 &&
        integer(a.count) &&
        a.count > 0 &&
        integer(a.byteOffset ?? 0) &&
        integer(b.byteStride ?? stride) &&
        (b.byteStride ?? stride) >= stride &&
        (a.byteOffset ?? 0) +
          (a.count - 1) * (b.byteStride ?? stride) +
          stride <=
          b.byteLength,
    );
    total += b.byteLength;
    check(total <= 96_000_000);
  }
  let triangles = 0,
    parts = 0;
  let vertices = 0;
  const seen = new Set<number>();
  function walk(i: number, d: number) {
    check(integer(i) && !seen.has(i) && d <= 64);
    seen.add(i);
    const n = doc.nodes[i];
    check(n);
    if (n.mesh !== undefined) {
      const mesh = doc.meshes[n.mesh];
      check(mesh);
      for (const p of mesh.primitives) {
        check(
          !p.targets &&
            (p.mode ?? 4) === 4 &&
            Object.hasOwn(p.attributes, "POSITION") &&
            Object.keys(p.attributes).every((k) =>
              /^(POSITION|NORMAL|TANGENT|TEXCOORD_[0-3]|COLOR_0)$/.test(k),
            ),
        );
        const index = p.attributes.POSITION;
        check(index !== undefined);
        const pos = doc.accessors[index];
        check(pos);
        check(
          pos.type === "VEC3" &&
            pos.componentType === 5126 &&
            Object.values(p.attributes).every(
              (a) => doc.accessors[a]?.count === pos.count,
            ),
        );
        vertices += pos.count;
        check(vertices <= 1500000);
        const indices = doc.accessors[p.indices ?? index];
        check(
          indices &&
            (p.indices === undefined ||
              (indices.type === "SCALAR" &&
                [5121, 5123, 5125].includes(indices.componentType))),
        );
        const count = indices.count;
        triangles += count / 3;
        check(++parts <= 512 && count % 3 === 0 && triangles <= 500000);
      }
    }
    for (const child of n.children ?? []) walk(child, d + 1);
  }
  const scene = doc.scenes[doc.scene ?? 0];
  check(scene);
  for (const i of scene.nodes) walk(i, 0);
  check(parts > 0);
  doc.scenes = [scene];
  doc.scene = 0;
  check((doc.images?.length ?? 0) <= 32);
  let area = 0;
  for (const image of doc.images ?? []) {
    const b = doc.bufferViews[image.bufferView];
    check(b);
    const start = b.byteOffset ?? 0;
    const [w, h] = pixels(
      bin.subarray(start, start + b.byteLength),
      image.mimeType,
    );
    area += w * h;
    check(w > 0 && h > 0 && Math.max(w, h) <= 4096 && area <= 24000000);
  }
  if (!images) {
    delete doc.images;
    delete doc.textures;
  }
  // Repack the static scene. No loader can fetch a URL from the file.
  const json = new TextEncoder().encode(JSON.stringify(doc));
  const size = (json.length + 3) & ~3;
  const data = new Uint8Array(28 + size + bin.length);
  data.set(bytes.subarray(0, 20));
  data.fill(32, 20, 20 + size);
  data.set(json, 20);
  data.set(bytes.subarray(end), 20 + size);
  const out = new DataView(data.buffer);
  out.setUint32(8, data.length, true);
  out.setUint32(12, size, true);
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    check(url.startsWith("blob:"));
    return url;
  });
  let failed = false;
  manager.onError = () => {
    failed = true;
  };
  const loader = new GLTFLoader(manager);
  const decoded = new Map<number, Promise<Texture>>();
  if (decode && images)
    loader.register((parser) => ({
      name: "MulmoEmbeddedImages",
      async loadTexture(index: number) {
        const spec = parser.json.textures[index];
        const image = doc.images?.[spec.source];
        if (!image) throw Error("Missing embedded GLB image");
        const b = doc.bufferViews[image.bufferView];
        check(b);
        const start = b.byteOffset ?? 0;
        let source = decoded.get(image.bufferView);
        if (!source) {
          source = decode(
            bin.subarray(start, start + b.byteLength),
            image.mimeType,
          );
          decoded.set(image.bufferView, source);
        }
        const texture = (await source).clone();
        const sampler = parser.json.samplers?.[spec.sampler];
        const wrap = (mode: number) =>
          mode === 33071
            ? ClampToEdgeWrapping
            : mode === 33648
              ? MirroredRepeatWrapping
              : RepeatWrapping;
        texture.wrapS = wrap(sampler?.wrapS);
        texture.wrapT = wrap(sampler?.wrapT);
        texture.magFilter =
          sampler?.magFilter === 9728 ? NearestFilter : LinearFilter;
        const filters = new Map([
          [9728, NearestFilter],
          [9729, LinearFilter],
          [9984, NearestMipmapNearestFilter],
          [9985, LinearMipmapNearestFilter],
          [9986, NearestMipmapLinearFilter],
          [9987, LinearMipmapLinearFilter],
        ] as const);
        texture.minFilter =
          filters.get(sampler?.minFilter) ?? LinearMipmapLinearFilter;
        texture.flipY = false;
        texture.needsUpdate = true;
        return texture;
      },
    }));
  const result = await loader.parseAsync(data.buffer, "");
  if (failed) throw Error("GLB texture decoding failed");
  result.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry;
    for (const index of g.index?.array ?? [])
      check(index < g.attributes.position.count);
    check(g.attributes.position.itemSize === 3);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.computeBoundingSphere();
    check(Number.isFinite(g.boundingSphere?.radius));
  });
  return result.scene;
}
