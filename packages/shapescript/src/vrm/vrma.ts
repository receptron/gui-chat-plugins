// A VRM Animation 1.0 (`VRMC_vrm_animation`, a binary glTF) read into a
// `VrmMotion`. Read here, from the bytes alone, with no loader: nothing can be
// fetched. The first animation of the file is the clip; of it, the turns and
// places of the nodes are used, and the hips' place is what travels.
// Expressions and look-at are not read.
import * as THREE from "three";
import { MAX_VRM_MOTION_SECONDS, type VrmMotion } from "../shapescript/vrm";
import { jsonOf } from "./check";

const BIN_CHUNK = 0x004e4942;
const MAX_NODES = 1024;
const MAX_CHANNELS = 1024;
const MAX_KEYS = 100_000;
const MAX_NUMBERS = 4_000_000;

interface VrmaJson {
  extensionsRequired?: unknown[];
  extensions?: {
    VRMC_vrm_animation?: {
      specVersion?: unknown;
      humanoid?: { humanBones?: Record<string, { node?: unknown }> };
    };
  };
  buffers?: { uri?: unknown; byteLength?: unknown }[];
  images?: { uri?: unknown }[];
  bufferViews?: {
    buffer?: number;
    byteOffset?: number;
    byteLength?: number;
    byteStride?: number;
  }[];
  accessors?: {
    bufferView?: number;
    byteOffset?: number;
    componentType?: number;
    normalized?: boolean;
    count?: number;
    type?: string;
    sparse?: unknown;
  }[];
  nodes?: {
    children?: unknown[];
    translation?: unknown;
    rotation?: unknown;
    scale?: unknown;
    matrix?: unknown;
  }[];
  animations?: {
    channels?: {
      sampler?: number;
      target?: { node?: number; path?: string };
    }[];
    samplers?: { input?: number; output?: number; interpolation?: string }[];
  }[];
}

type Fail = (why: string) => never;

/** How a component type is read, and what its whole range is when normalized. */
const COMPONENTS: Record<
  number,
  { size: number; most: number; read: (view: DataView, at: number) => number }
> = {
  5120: { size: 1, most: 127, read: (v, at) => v.getInt8(at) },
  5121: { size: 1, most: 255, read: (v, at) => v.getUint8(at) },
  5122: { size: 2, most: 32767, read: (v, at) => v.getInt16(at, true) },
  5123: { size: 2, most: 65535, read: (v, at) => v.getUint16(at, true) },
  5126: { size: 4, most: 0, read: (v, at) => v.getFloat32(at, true) },
};

const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** The bytes of the file's one buffer: its binary chunk, or a `data:` URI. */
function bufferOf(bytes: ArrayBuffer, json: VrmaJson, fail: Fail): Uint8Array {
  const buffers = json.buffers ?? [];
  for (const each of [...buffers, ...(json.images ?? [])]) {
    const { uri } = each;
    if (
      uri !== undefined &&
      !(typeof uri === "string" && uri.startsWith("data:"))
    )
      fail("it refers to a file outside itself, which is never fetched");
  }
  if (buffers.length !== 1) fail("it must have one buffer");
  const { uri } = buffers[0] as { uri?: string };
  if (uri !== undefined) {
    const found = /^data:[^,]*;base64,(.*)$/s.exec(uri);
    if (!found) fail("its buffer's data is not base64");
    try {
      return Uint8Array.from(
        atob((found as RegExpExecArray)[1] as string),
        (c) => c.charCodeAt(0),
      );
    } catch {
      fail("its buffer's data is not base64");
    }
  }
  const view = new DataView(bytes);
  for (let at = 12; at < bytes.byteLength;) {
    const length = view.getUint32(at, true);
    if (view.getUint32(at + 4, true) === BIN_CHUNK)
      return new Uint8Array(bytes, at + 8, length);
    at += 8 + length;
  }
  return fail("it has no binary data");
}

/** The numbers of an accessor, `items` to an element. */
function numbersOf(
  json: VrmaJson,
  buffer: Uint8Array,
  index: unknown,
  type: "SCALAR" | "VEC3" | "VEC4",
  budget: { left: number },
  fail: Fail,
): number[] {
  const accessor = whole(index) ? json.accessors?.[index] : undefined;
  if (!accessor) fail("an animation names an accessor it does not have");
  const { count, componentType, sparse } = accessor as NonNullable<
    typeof accessor
  >;
  const view = json.bufferViews?.[accessor?.bufferView ?? -1];
  const component = COMPONENTS[componentType ?? 0];
  const float = componentType === 5126;
  if (
    !view ||
    !component ||
    sparse !== undefined ||
    accessor?.type !== type ||
    !(float || accessor.normalized === true) ||
    !whole(count) ||
    count < 1
  )
    fail("an animation's accessor is of a kind that is not read");
  const items = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
  const many = count as number;
  if (many > MAX_KEYS) fail(`an animation has more than ${MAX_KEYS} keys`);
  budget.left -= many * items;
  if (budget.left < 0) fail("its animation is too large");
  const { size, most, read } = component as NonNullable<typeof component>;
  const {
    byteOffset = 0,
    byteLength,
    byteStride = size * items,
  } = view as NonNullable<typeof view>;
  const offset = accessor?.byteOffset ?? 0;
  const end = offset + byteStride * (many - 1) + size * items;
  if (
    ![byteOffset, byteLength, byteStride, offset].every(whole) ||
    byteStride < size * items ||
    end > (byteLength as number) ||
    byteOffset + (byteLength as number) > buffer.byteLength
  )
    fail("an animation's data runs past its buffer");
  const data = new DataView(
    buffer.buffer,
    buffer.byteOffset + byteOffset,
    byteLength,
  );
  const out: number[] = [];
  for (let element = 0; element < many; element++)
    for (let item = 0; item < items; item++) {
      const value = read(data, offset + element * byteStride + item * size);
      if (!Number.isFinite(value))
        fail("an animation has a value that is not a number");
      out.push(float ? value : Math.max(-1, value / most));
    }
  return out;
}

interface Channel {
  node: THREE.Object3D;
  path: "rotation" | "translation" | "scale";
  times: number[];
  values: number[];
  interpolation: "LINEAR" | "STEP" | "CUBICSPLINE";
}

/** Writes a channel's value at `time` to its node. */
function apply(channel: Channel, time: number): void {
  const { times, values, interpolation, path, node } = channel;
  const items = path === "rotation" ? 4 : 3;
  const cubic = interpolation === "CUBICSPLINE";
  // A cubic key is its tangent in, its value and its tangent out.
  const width = cubic ? items * 3 : items;
  const middle = cubic ? items : 0;
  let low = 0;
  let high = times.length - 1;
  while (low < high) {
    const at = (low + high + 1) >> 1;
    if ((times[at] as number) <= time) low = at;
    else high = at - 1;
  }
  const from = times[low] as number;
  const to = times[low + 1];
  const share =
    to === undefined || time <= from || interpolation === "STEP"
      ? 0
      : (time - from) / (to - from);
  const value = (key: number, item: number, part = middle): number =>
    values[key * width + part + item] as number;
  const out: number[] = [];
  for (let item = 0; item < items; item++) out.push(value(low, item));
  if (share > 0) {
    const next = low + 1;
    if (cubic) {
      const span = (to as number) - from;
      const s2 = share * share;
      const s3 = s2 * share;
      for (let item = 0; item < items; item++)
        out[item] =
          (2 * s3 - 3 * s2 + 1) * value(low, item) +
          (s3 - 2 * s2 + share) * span * value(low, item, items * 2) +
          (-2 * s3 + 3 * s2) * value(next, item) +
          (s3 - s2) * span * value(next, item, 0);
    } else if (path === "rotation") {
      new THREE.Quaternion()
        .fromArray(out)
        .normalize()
        .slerp(
          new THREE.Quaternion().fromArray(values, next * width).normalize(),
          share,
        )
        .toArray(out);
    } else
      for (let item = 0; item < items; item++)
        out[item] =
          (out[item] as number) +
          (value(next, item) - (out[item] as number)) * share;
  }
  if (path === "rotation") node.quaternion.fromArray(out).normalize();
  else (path === "translation" ? node.position : node.scale).fromArray(out);
}

/** The file's nodes, as they stand at rest. */
function treeOf(json: VrmaJson, fail: Fail): THREE.Object3D[] {
  const described = json.nodes ?? [];
  if (described.length > MAX_NODES) fail(`it has more than ${MAX_NODES} nodes`);
  const numbers = (value: unknown, count: number): number[] => {
    if (
      !Array.isArray(value) ||
      value.length !== count ||
      !value.every((each) => Number.isFinite(each))
    )
      fail("a node's transform cannot be read");
    return value as number[];
  };
  const nodes = described.map((each) => {
    const node = new THREE.Object3D();
    if (each.matrix !== undefined)
      new THREE.Matrix4()
        .fromArray(numbers(each.matrix, 16))
        .decompose(node.position, node.quaternion, node.scale);
    if (each.translation !== undefined)
      node.position.fromArray(numbers(each.translation, 3));
    if (each.rotation !== undefined)
      node.quaternion.fromArray(numbers(each.rotation, 4)).normalize();
    if (each.scale !== undefined) node.scale.fromArray(numbers(each.scale, 3));
    return node;
  });
  described.forEach((each, index) => {
    const parent = nodes[index] as THREE.Object3D;
    for (const at of each.children ?? []) {
      const child = whole(at) ? nodes[at] : undefined;
      if (!child || child.parent) fail("its nodes are not a tree");
      // (A node with one parent can still close a loop.)
      for (
        let above: THREE.Object3D | null = parent;
        above;
        above = above.parent
      )
        if (above === child) fail("its nodes are not a tree");
      parent.add(child as THREE.Object3D);
    }
  });
  return nodes;
}

/** Reads `bytes` as a VRM Animation 1.0 of one humanoid clip. */
export function loadVrma(name: string, bytes: ArrayBuffer): VrmMotion {
  const fail: Fail = (why) => {
    throw new Error(`VRMA "${name}" was not loaded: ${why}`);
  };
  const json = jsonOf(bytes, fail) as unknown as VrmaJson;
  const extension = json.extensions?.VRMC_vrm_animation;
  if (extension?.specVersion !== "1.0")
    fail("it is not a VRM Animation 1.0 file");
  if (json.extensionsRequired?.some((each) => each !== "VRMC_vrm_animation"))
    fail("it requires a glTF extension that is not read");
  const buffer = bufferOf(bytes, json, fail);
  const nodes = treeOf(json, fail);

  const bones = new Map<string, THREE.Object3D>();
  for (const [bone, { node }] of Object.entries(
    extension?.humanoid?.humanBones ?? {},
  )) {
    const found = whole(node) ? nodes[node] : undefined;
    if (!found) fail(`its bone \`${bone}\` names a node it does not have`);
    bones.set(bone, found as THREE.Object3D);
  }
  const hips = bones.get("hips") ?? fail("it has no `hips` bone");

  const animation = json.animations?.[0];
  const channels: Channel[] = [];
  const asked = animation?.channels ?? [];
  if (asked.length === 0) fail("it has no animation");
  if (asked.length > MAX_CHANNELS)
    fail(`its animation has more than ${MAX_CHANNELS} channels`);
  const budget = { left: MAX_NUMBERS };
  let duration = 0;
  for (const { sampler: at, target } of asked) {
    const path = target?.path;
    // (A channel with no node, or of morph weights, moves no bone.)
    if (target?.node === undefined || path === "weights") continue;
    const node = nodes[target.node];
    const sampler = animation?.samplers?.[at ?? -1];
    if (
      !node ||
      !sampler ||
      (path !== "rotation" && path !== "translation" && path !== "scale")
    )
      fail("its animation has a channel that cannot be read");
    const {
      interpolation = "LINEAR",
      input,
      output,
    } = sampler as NonNullable<typeof sampler>;
    if (
      interpolation !== "LINEAR" &&
      interpolation !== "STEP" &&
      interpolation !== "CUBICSPLINE"
    )
      fail("its animation has an interpolation that is not known");
    const times = numbersOf(json, buffer, input, "SCALAR", budget, fail);
    if (
      times.some(
        (time, i) => time < 0 || (i > 0 && time <= (times[i - 1] as number)),
      )
    )
      fail("its animation's times do not go forward");
    const type = path === "rotation" ? "VEC4" : "VEC3";
    const values = numbersOf(json, buffer, output, type, budget, fail);
    const items = path === "rotation" ? 4 : 3;
    const per = interpolation === "CUBICSPLINE" ? 3 : 1;
    if (values.length !== times.length * items * per)
      fail("its animation has keys and values that do not match");
    duration = Math.max(duration, times[times.length - 1] as number);
    channels.push({
      node: node as THREE.Object3D,
      path: path as Channel["path"],
      times,
      values,
      interpolation: interpolation as Channel["interpolation"],
    });
  }
  if (duration > MAX_VRM_MOTION_SECONDS)
    fail(`it is longer than ${MAX_VRM_MOTION_SECONDS} seconds`);

  const roots = nodes.filter((node) => !node.parent);
  const update = (): void =>
    roots.forEach((root) => root.updateMatrixWorld(true));
  update();
  const rest = new Map(
    [...bones].map(([bone, node]) => [
      bone,
      node.getWorldQuaternion(new THREE.Quaternion()).invert(),
    ]),
  );
  const hipsHeight = hips.getWorldPosition(new THREE.Vector3()).y;
  if (!(hipsHeight > 0 && Number.isFinite(hipsHeight)))
    fail("its hips are not above y 0 at rest");

  return {
    duration,
    hipsHeight,
    sample(time) {
      for (const channel of channels) apply(channel, time);
      update();
      const turns = new Map<string, THREE.Quaternion>();
      for (const [bone, node] of bones)
        turns.set(
          bone,
          node
            .getWorldQuaternion(new THREE.Quaternion())
            .multiply(rest.get(bone) as THREE.Quaternion),
        );
      return { turns, hips: hips.getWorldPosition(new THREE.Vector3()) };
    },
  };
}
