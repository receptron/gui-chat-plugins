// Whether an upload is an avatar the site can keep: a VRM 1.0 model in one
// binary glTF file that asks for nothing outside itself, and that a page can
// open without being made to allocate or loop without limit. It runs in the
// Worker, so it reads the bytes as they are: no Node, nothing decoded.

const MiB = 1024 * 1024;

const LIMITS = {
  bytes: 48 * MiB,
  json: 8 * MiB,
  nodes: 4096,
  depth: 128,
  meshes: 1024,
  primitives: 4096,
  targets: 512,
  materials: 512,
  textures: 512,
  images: 128,
  bufferViews: 32768,
  accessors: 32768,
  skins: 256,
  joints: 1024,
  animations: 64,
  /** Elements of one accessor. */
  elements: 4_000_000,
  /** What all accessors come to once laid out, sparse and empty ones too. */
  decoded: 384 * MiB,
  /** Values all sparse accessors replace. */
  sparse: 8_000_000,
  /** Triangles drawn, a mesh counted once for each node that shows it. */
  triangles: 2_000_000,
  side: 8192,
  /** Pixels of all images together. */
  pixels: 200_000_000,
};

const REQUIRED_BONES = [
  "hips",
  "spine",
  "head",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
];

/** What a file may require of whoever opens it. */
const REQUIRABLE = new Set([
  "VRMC_vrm",
  "VRMC_springBone",
  "VRMC_node_constraint",
  "VRMC_materials_mtoon",
  "KHR_materials_unlit",
  "KHR_materials_emissive_strength",
  "KHR_texture_transform",
  "KHR_mesh_quantization",
]);

/** Compressed or other-format data, whose size here says nothing of its size
 *  once opened. */
const REFUSED = [
  "KHR_draco_mesh_compression",
  "EXT_meshopt_compression",
  "KHR_meshopt_compression",
  "KHR_texture_basisu",
  "EXT_texture_webp",
  "EXT_texture_avif",
  "EXT_mesh_gpu_instancing",
];

const COMPONENT_BYTES: Record<number, number> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};
/** Columns and rows of each accessor type. */
const SHAPES = new Map<string, [number, number]>([
  ["SCALAR", [1, 1]],
  ["VEC2", [1, 2]],
  ["VEC3", [1, 3]],
  ["VEC4", [1, 4]],
  ["MAT2", [2, 2]],
  ["MAT3", [3, 3]],
  ["MAT4", [4, 4]],
]);
const UNSIGNED = [5121, 5123, 5125];

type Obj = Record<string, unknown>;

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(`invalid avatar: ${why}`);
}

const obj = (value: unknown, what: string): Obj => {
  check(
    typeof value === "object" && value !== null && !Array.isArray(value),
    `${what} is not an object`,
  );
  return value as Obj;
};

/** An array of objects, absent meaning none. */
const list = (value: unknown, what: string, most: number): Obj[] => {
  if (value === undefined) return [];
  check(Array.isArray(value), `${what} is not an array`);
  check(value.length <= most, `too many ${what}`);
  return value.map((item) => obj(item, what));
};

const int = (
  value: unknown,
  what: string,
  least = 0,
  most = 2 ** 31,
): number => {
  check(
    typeof value === "number" &&
      Number.isInteger(value) &&
      value >= least &&
      value <= most,
    `bad ${what}`,
  );
  return value;
};

const at = <T>(items: readonly T[], index: unknown, what: string): T =>
  items[int(index, `${what} index`, 0, items.length - 1)] as T;

/** The JSON and binary chunks of a GLB whose lengths all add up. */
function chunks(bytes: Uint8Array): { json: Uint8Array; bin: Uint8Array } {
  check(bytes.length <= LIMITS.bytes, "larger than 48 MiB");
  check(bytes.length >= 20, "not a GLB file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  check(view.getUint32(0, true) === 0x46546c67, "not a GLB file");
  check(view.getUint32(4, true) === 2, "not glTF 2");
  check(view.getUint32(8, true) === bytes.length, "wrong file length");
  const found: Uint8Array[] = [];
  let offset = 12;
  for (const type of [0x4e4f534a, 0x004e4942]) {
    check(offset + 8 <= bytes.length, "missing chunk");
    const length = view.getUint32(offset, true);
    check(view.getUint32(offset + 4, true) === type, "unexpected chunk");
    check(length > 0 && length % 4 === 0, "bad chunk length");
    offset += 8;
    check(length <= bytes.length - offset, "chunk runs past the file");
    found.push(bytes.subarray(offset, offset + length));
    offset += length;
  }
  check(offset === bytes.length, "data after the binary chunk");
  const [json, bin] = found as [Uint8Array, Uint8Array];
  check(json.length <= LIMITS.json, "JSON chunk too large");
  return { json, bin };
}

function parse(json: Uint8Array): Obj {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch {
    check(false, "JSON chunk cannot be read");
  }
  return obj(value, "JSON chunk");
}

/** No `uri` anywhere a loader reads (`extras` is the author's own notes), and
 *  no extension that hides what the file comes to. */
function noOutsideResources(gltf: Obj): void {
  const waiting: unknown[] = [gltf];
  while (waiting.length) {
    const value = waiting.pop();
    if (typeof value !== "object" || value === null) continue;
    for (const [key, inner] of Object.entries(value)) {
      if (key === "extras") continue;
      check(key !== "uri", "refers to a resource outside the file");
      check(!REFUSED.includes(key), `${key} is not supported`);
      waiting.push(inner);
    }
  }
  const required = gltf["extensionsRequired"] ?? [];
  check(Array.isArray(required), "extensionsRequired is not an array");
  for (const name of required)
    check(REQUIRABLE.has(name), "requires an unsupported extension");
}

interface View {
  offset: number;
  length: number;
  stride: number | undefined;
}

function bufferViews(gltf: Obj, bin: Uint8Array): View[] {
  const buffers = list(gltf["buffers"], "buffers", 1);
  check(buffers.length === 1, "needs exactly one buffer");
  const size = int(buffers[0]?.["byteLength"], "buffer length", 1, bin.length);
  check(bin.length - size <= 3, "buffer and binary chunk lengths differ");
  return list(gltf["bufferViews"], "bufferViews", LIMITS.bufferViews).map(
    (view) => {
      check(view["buffer"] === 0, "bad buffer index");
      const offset = int(view["byteOffset"] ?? 0, "bufferView offset", 0, size);
      const length = int(view["byteLength"], "bufferView length", 1, size);
      check(offset + length <= size, "bufferView runs past the buffer");
      const given = view["byteStride"];
      const stride =
        given === undefined ? undefined : int(given, "byteStride", 4, 252);
      check(stride === undefined || stride % 4 === 0, "bad byteStride");
      return { offset, length, stride };
    },
  );
}

interface Accessor {
  count: number;
  component: number;
  type: string;
  /** Where its values are, when they can be read one after another. */
  plain?: { start: number; step: number };
}

/** Checks that `count` elements of `size` bytes lie inside the view, and says
 *  where they begin. */
function span(
  view: View,
  byteOffset: unknown,
  count: number,
  size: number,
  component: number,
): { start: number; step: number } {
  const offset = int(byteOffset ?? 0, "byteOffset", 0, view.length);
  const step = view.stride ?? size;
  check(step >= size, "byteStride smaller than an element");
  check(
    offset + step * (count - 1) + size <= view.length,
    "accessor runs past its bufferView",
  );
  const start = view.offset + offset;
  check(start % component === 0, "misaligned accessor");
  return { start, step };
}

const read = (data: DataView, at: number, component: number): number =>
  component === 5121
    ? data.getUint8(at)
    : component === 5123
      ? data.getUint16(at, true)
      : data.getUint32(at, true);

function accessors(gltf: Obj, views: View[], data: DataView): Accessor[] {
  let decoded = 0;
  let replaced = 0;
  return list(gltf["accessors"], "accessors", LIMITS.accessors).map((raw) => {
    const count = int(raw["count"], "accessor count", 1, LIMITS.elements);
    const component = int(raw["componentType"], "componentType");
    const bytes = COMPONENT_BYTES[component];
    const type = raw["type"];
    const shape = typeof type === "string" ? SHAPES.get(type) : undefined;
    check(bytes && shape, "bad accessor type");
    const [columns, rows] = shape;
    // (Each column of a matrix begins on four bytes.)
    const size =
      columns === 1
        ? rows * bytes
        : columns * (Math.ceil((rows * bytes) / 4) * 4);
    decoded += count * size;
    check(decoded <= LIMITS.decoded, "geometry expands to too much data");

    const accessor: Accessor = { count, component, type: type as string };
    if (raw["bufferView"] === undefined)
      check(raw["byteOffset"] === undefined, "byteOffset without bufferView");
    else {
      const view = at(views, raw["bufferView"], "bufferView");
      const plain = span(view, raw["byteOffset"], count, size, bytes);
      if (raw["sparse"] === undefined) accessor.plain = plain;
    }
    if (raw["sparse"] !== undefined) {
      const sparse = obj(raw["sparse"], "sparse");
      const changes = int(sparse["count"], "sparse count", 1, count);
      replaced += changes;
      check(replaced <= LIMITS.sparse, "too much sparse data");
      const indices = obj(sparse["indices"], "sparse indices");
      const kind = int(indices["componentType"], "sparse componentType");
      check(UNSIGNED.includes(kind), "bad sparse componentType");
      const width = COMPONENT_BYTES[kind] as number;
      const where = at(views, indices["bufferView"], "bufferView");
      const values = obj(sparse["values"], "sparse values");
      const what = at(views, values["bufferView"], "bufferView");
      check(
        where.stride === undefined && what.stride === undefined,
        "sparse data with a byteStride",
      );
      const { start } = span(
        where,
        indices["byteOffset"],
        changes,
        width,
        width,
      );
      span(what, values["byteOffset"], changes, size, bytes);
      let last = -1;
      for (let i = 0; i < changes; i++) {
        const index = read(data, start + i * width, kind);
        check(index > last && index < count, "bad sparse index");
        last = index;
      }
    }
    return accessor;
  });
}

/** The triangles each mesh draws. */
function meshes(gltf: Obj, all: Accessor[], data: DataView): number[] {
  const materials = list(gltf["materials"], "materials", LIMITS.materials);
  const largest = new Map<Accessor, number>();
  const highest = (indices: Accessor): number => {
    let most = largest.get(indices);
    if (most !== undefined) return most;
    const { plain, component, count } = indices;
    check(plain, "indices must be stored in full");
    most = 0;
    for (let i = 0; i < count; i++)
      most = Math.max(
        most,
        read(data, plain.start + i * plain.step, component),
      );
    largest.set(indices, most);
    return most;
  };

  let primitives = 0;
  return list(gltf["meshes"], "meshes", LIMITS.meshes).map((mesh) => {
    const parts = list(mesh["primitives"], "primitives", LIMITS.primitives);
    check(parts.length > 0, "a mesh with no primitives");
    primitives += parts.length;
    check(primitives <= LIMITS.primitives, "too many primitives");
    let triangles = 0;
    for (const part of parts) {
      const attributes = obj(part["attributes"], "attributes");
      const position = at(all, attributes["POSITION"], "POSITION accessor");
      const vertices = position.count;
      check(
        position.type === "VEC3" &&
          (position.component === 5126 ||
            (position.component !== 5125 &&
              String(gltf["extensionsRequired"]).includes(
                "KHR_mesh_quantization",
              ))),
        "bad POSITION accessor",
      );
      for (const index of Object.values(attributes))
        check(
          at(all, index, "attribute accessor").count === vertices,
          "attribute counts differ",
        );
      const targets = list(part["targets"], "morph targets", LIMITS.targets);
      for (const target of targets)
        for (const index of Object.values(target))
          check(
            at(all, index, "target accessor").count === vertices,
            "morph target counts differ",
          );
      if (part["material"] !== undefined)
        at(materials, part["material"], "material");
      let corners = vertices;
      if (part["indices"] !== undefined) {
        const indices = at(all, part["indices"], "indices accessor");
        check(
          indices.type === "SCALAR" && UNSIGNED.includes(indices.component),
          "bad indices accessor",
        );
        check(highest(indices) < vertices, "vertex index out of range");
        corners = indices.count;
      }
      const mode = int(part["mode"] ?? 4, "primitive mode", 0, 6);
      if (mode === 4) triangles += Math.floor(corners / 3);
      else if (mode > 4) triangles += Math.max(0, corners - 2);
    }
    return triangles;
  });
}

/** The nodes, once they are a forest the default scene draws something of. */
function hierarchy(
  gltf: Obj,
  all: Accessor[],
  drawn: number[],
): { nodes: Obj[]; shown: Set<number> } {
  const nodes = list(gltf["nodes"], "nodes", LIMITS.nodes);
  const skins = list(gltf["skins"], "skins", LIMITS.skins);
  for (const skin of skins) {
    const joints = skin["joints"];
    check(
      Array.isArray(joints) &&
        joints.length > 0 &&
        joints.length <= LIMITS.joints &&
        new Set(joints).size === joints.length,
      "bad skin joints",
    );
    for (const joint of joints) at(nodes, joint, "joint");
    if (skin["skeleton"] !== undefined) at(nodes, skin["skeleton"], "skeleton");
    if (skin["inverseBindMatrices"] !== undefined) {
      const matrices = at(all, skin["inverseBindMatrices"], "matrices");
      check(
        matrices.type === "MAT4" &&
          matrices.component === 5126 &&
          matrices.count >= joints.length,
        "bad inverseBindMatrices",
      );
    }
  }

  const parented = new Set<number>();
  const children = nodes.map((node) => {
    if (node["mesh"] !== undefined) at(drawn, node["mesh"], "mesh");
    if (node["skin"] !== undefined) at(skins, node["skin"], "skin");
    const own = node["children"] ?? [];
    check(Array.isArray(own), "children is not an array");
    return own.map((child) => {
      const index = int(child, "child index", 0, nodes.length - 1);
      check(!parented.has(index), "a node with two parents");
      parented.add(index);
      return index;
    });
  });

  // With one parent each, whatever no root leads to is in a cycle.
  const walk = (roots: number[]): Set<number> => {
    const seen = new Set<number>();
    const waiting = roots.map((node) => ({ node, depth: 1 }));
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      check(next.depth <= LIMITS.depth, "hierarchy too deep");
      seen.add(next.node);
      for (const node of children[next.node] ?? [])
        waiting.push({ node, depth: next.depth + 1 });
    }
    return seen;
  };
  const roots = [...nodes.keys()].filter((index) => !parented.has(index));
  check(walk(roots).size === nodes.length, "hierarchy has a cycle");

  const scenes = list(gltf["scenes"], "scenes", 16).map((scene) => {
    const own = scene["nodes"] ?? [];
    check(
      Array.isArray(own) && new Set(own).size === own.length,
      "bad scene nodes",
    );
    return own.map((node) => {
      const index = int(node, "scene node", 0, nodes.length - 1);
      check(!parented.has(index), "scene node is not a root");
      return index;
    });
  });
  const shown = walk(at(scenes, gltf["scene"] ?? 0, "scene"));

  // (Every scene's, as a loader builds them all.)
  let triangles = 0;
  for (const scene of scenes)
    for (const index of walk(scene)) {
      const mesh = nodes[index]?.["mesh"];
      if (mesh !== undefined) triangles += drawn[mesh as number] ?? 0;
    }
  check(triangles <= LIMITS.triangles, "too many triangles");
  check(
    [...shown].some((index) => {
      const mesh = nodes[index]?.["mesh"];
      return mesh !== undefined && (drawn[mesh as number] ?? 0) > 0;
    }),
    "no geometry to show",
  );
  return { nodes, shown };
}

function animations(gltf: Obj, all: Accessor[], nodes: Obj[]): void {
  for (const animation of list(
    gltf["animations"],
    "animations",
    LIMITS.animations,
  )) {
    const samplers = list(animation["samplers"], "samplers", LIMITS.nodes * 3);
    for (const sampler of samplers) {
      at(all, sampler["input"], "animation input");
      at(all, sampler["output"], "animation output");
    }
    for (const channel of list(
      animation["channels"],
      "channels",
      LIMITS.nodes * 4,
    )) {
      at(samplers, channel["sampler"], "sampler");
      const target = obj(channel["target"], "animation target");
      if (target["node"] !== undefined)
        at(nodes, target["node"], "target node");
    }
  }
}

type Size = [width: number, height: number];

function pngSize(image: Uint8Array): Size {
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength);
  check(
    image.length >= 45 &&
      data.getUint32(0) === 0x89504e47 &&
      data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 &&
      data.getUint32(12) === 0x49484452,
    "bad PNG image",
  );
  let pixels = false;
  let offset = 8;
  while (offset + 12 <= image.length) {
    const length = data.getUint32(offset);
    const type = data.getUint32(offset + 4);
    check(length <= image.length - offset - 12, "bad PNG image");
    // acTL: an animated PNG is many pictures.
    check(type !== 0x6163544c, "animated PNG");
    check(type !== 0x49484452 || offset === 8, "bad PNG image");
    if (type === 0x49444154) pixels = true;
    if (type === 0x49454e44) {
      check(pixels, "PNG image with no data");
      return [data.getUint32(16), data.getUint32(20)];
    }
    offset += length + 12;
  }
  check(false, "truncated PNG image");
}

function jpegSize(image: Uint8Array): Size {
  check(image[0] === 0xff && image[1] === 0xd8, "bad JPEG image");
  let end = image.length;
  while (end > 2 && image[end - 1] === 0) end--;
  check(image[end - 2] === 0xff && image[end - 1] === 0xd9, "truncated JPEG");
  let size: Size | undefined;
  let offset = 2;
  while (offset + 4 <= end) {
    check(image[offset] === 0xff, "bad JPEG image");
    const marker = image[offset + 1] as number;
    if (marker === 0xff) {
      offset++;
      continue;
    }
    const length =
      ((image[offset + 2] as number) << 8) | (image[offset + 3] as number);
    check(length >= 2 && offset + 2 + length <= end, "bad JPEG segment");
    if (marker === 0xda) {
      check(size, "JPEG image with no size");
      return size;
    }
    // Start of frame: C0–CF but for the tables among them.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      check(!size && length >= 8, "bad JPEG frame");
      size = [
        ((image[offset + 7] as number) << 8) | (image[offset + 8] as number),
        ((image[offset + 5] as number) << 8) | (image[offset + 6] as number),
      ];
    }
    offset += 2 + length;
  }
  check(false, "JPEG image with no picture");
}

function images(gltf: Obj, views: View[], bin: Uint8Array): void {
  let pixels = 0;
  const all = list(gltf["images"], "images", LIMITS.images);
  for (const image of all) {
    const view = at(views, image["bufferView"], "image bufferView");
    const data = bin.subarray(view.offset, view.offset + view.length);
    const type = image["mimeType"];
    check(
      type === "image/png" || type === "image/jpeg",
      "images must be PNG or JPEG",
    );
    const [width, height] =
      type === "image/png" ? pngSize(data) : jpegSize(data);
    check(
      width > 0 && height > 0 && width <= LIMITS.side && height <= LIMITS.side,
      "image dimensions out of range",
    );
    pixels += width * height;
    check(pixels <= LIMITS.pixels, "images have too many pixels");
  }
  for (const texture of list(gltf["textures"], "textures", LIMITS.textures))
    at(all, texture["source"], "texture source");
}

function humanoid(gltf: Obj, nodes: Obj[], shown: Set<number>): void {
  const used = gltf["extensionsUsed"];
  check(
    Array.isArray(used) && used.includes("VRMC_vrm"),
    "not a VRM 1.0 model",
  );
  const vrm = obj(
    obj(gltf["extensions"], "extensions")["VRMC_vrm"],
    "VRMC_vrm",
  );
  check(vrm["specVersion"] === "1.0", "not a VRM 1.0 model");
  const bones = obj(
    obj(vrm["humanoid"], "humanoid")["humanBones"],
    "humanBones",
  );
  for (const name of REQUIRED_BONES)
    check(Object.hasOwn(bones, name), `missing humanoid bone ${name}`);
  const taken = new Set<number>();
  for (const bone of Object.values(bones)) {
    const index = int(
      obj(bone, "humanoid bone")["node"],
      "bone node",
      0,
      nodes.length - 1,
    );
    check(shown.has(index), "humanoid bone outside the scene");
    check(!taken.has(index), "two humanoid bones on one node");
    taken.add(index);
  }
}

/** Throws unless `bytes` is a VRM 1.0 avatar that can be kept and shown. */
export function validateAvatar(bytes: Uint8Array): void {
  const { json, bin } = chunks(bytes);
  const gltf = parse(json);
  check(obj(gltf["asset"], "asset")["version"] === "2.0", "not glTF 2");
  noOutsideResources(gltf);
  const views = bufferViews(gltf, bin);
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const all = accessors(gltf, views, data);
  const { nodes, shown } = hierarchy(gltf, all, meshes(gltf, all, data));
  animations(gltf, all, nodes);
  images(gltf, views, bin);
  humanoid(gltf, nodes, shown);
}
