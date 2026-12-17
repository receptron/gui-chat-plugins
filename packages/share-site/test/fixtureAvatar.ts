// The smallest avatar the site takes: one triangle, one 1×1 picture and the
// bones a humanoid must have. `avatarBytes` makes one that is wrong in a way
// of the caller's choosing.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Gltf = any;

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

/** hips → spine → head and arms; hips → legs. Node 0 shows the mesh. */
const BONES: [name: string, parent: string | null][] = [
  ["hips", null],
  ["spine", "hips"],
  ["head", "spine"],
  ["leftUpperArm", "spine"],
  ["leftLowerArm", "leftUpperArm"],
  ["leftHand", "leftLowerArm"],
  ["rightUpperArm", "spine"],
  ["rightLowerArm", "rightUpperArm"],
  ["rightHand", "rightLowerArm"],
  ["leftUpperLeg", "hips"],
  ["leftLowerLeg", "leftUpperLeg"],
  ["leftFoot", "leftLowerLeg"],
  ["rightUpperLeg", "hips"],
  ["rightLowerLeg", "rightUpperLeg"],
  ["rightFoot", "rightLowerLeg"],
];

export function avatarGltf(): { gltf: Gltf; bin: Uint8Array } {
  // Positions (36 bytes), indices (6 and 2 of padding), then the picture.
  const bin = new Uint8Array(44 + Math.ceil(PNG.length / 4) * 4);
  new Float32Array(bin.buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  new Uint16Array(bin.buffer, 36, 3).set([0, 1, 2]);
  bin.set(PNG, 44);

  const nodes: Gltf[] = [{ mesh: 0 }, ...BONES.map(([name]) => ({ name }))];
  const nodeOf = (name: string) => BONES.findIndex(([n]) => n === name) + 1;
  for (const [name, parent] of BONES)
    if (parent) (nodes[nodeOf(parent)].children ??= []).push(nodeOf(name));

  const gltf: Gltf = {
    asset: { version: "2.0" },
    extensionsUsed: ["VRMC_vrm"],
    extensions: {
      VRMC_vrm: {
        specVersion: "1.0",
        meta: {
          name: "Fixture",
          authors: ["test"],
          licenseUrl: "https://vrm.dev/licenses/1.0/",
        },
        humanoid: {
          humanBones: Object.fromEntries(
            BONES.map(([name]) => [name, { node: nodeOf(name) }]),
          ),
        },
      },
    },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
      { buffer: 0, byteOffset: 44, byteLength: PNG.length },
    ],
    buffers: [{ byteLength: bin.length }],
    images: [{ bufferView: 2, mimeType: "image/png" }],
    textures: [{ source: 0 }],
  };
  return { gltf, bin };
}

/** A GLB of the two chunks, whatever is in them. */
export function glb(gltf: Gltf, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const binLength = Math.ceil(bin.length / 4) * 4;
  const bytes = new Uint8Array(28 + jsonLength + binLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  bytes.set(bin, 28 + jsonLength);
  return bytes;
}

export function avatarBytes(
  change: (gltf: Gltf, bin: Uint8Array) => void = () => {},
): Uint8Array {
  const { gltf, bin } = avatarGltf();
  change(gltf, bin);
  return glb(gltf, bin);
}

export const validAvatarBytes = (): Uint8Array => avatarBytes();
