// A small VRM 1.0 made here, so that no character file is kept in the
// repository: a skinned box figure with the humanoid bones VRM requires, an
// MToon material with an outline, a morph target and an arm posed in the file.

export interface SyntheticVrmOptions {
  /** A PNG for the body's colour and shade textures. */
  png?: Uint8Array;
  /** A spring bone collider on the head. */
  collider?: boolean;
  /** Changes the glTF JSON before it is written. */
  edit?: (json: GltfDraft) => void;
}

/** The parts of the JSON a test changes. */
export interface GltfDraft {
  extensions: { VRMC_vrm: Record<string, unknown> };
  accessors: { count: number }[];
  buffers: { byteLength: number; uri?: string }[];
  images?: object[] | undefined;
}

type Vec = [number, number, number];

interface Node {
  name: string;
  translation?: Vec;
  rotation?: number[];
  children?: number[];
  mesh?: number;
  skin?: number;
}

/** name, parent, offset from the parent. */
const BONES: [string, string | null, Vec][] = [
  ["hips", null, [0, 0.8, 0]],
  ["spine", "hips", [0, 0.2, 0]],
  ["head", "spine", [0, 0.4, 0]],
  ["leftUpperArm", "spine", [0.2, 0.25, 0]],
  ["leftLowerArm", "leftUpperArm", [0.25, 0, 0]],
  ["leftHand", "leftLowerArm", [0.25, 0, 0]],
  ["rightUpperArm", "spine", [-0.2, 0.25, 0]],
  ["rightLowerArm", "rightUpperArm", [-0.25, 0, 0]],
  ["rightHand", "rightLowerArm", [-0.25, 0, 0]],
  ["leftUpperLeg", "hips", [0.1, -0.05, 0]],
  ["leftLowerLeg", "leftUpperLeg", [0, -0.35, 0]],
  ["leftFoot", "leftLowerLeg", [0, -0.35, 0]],
  ["rightUpperLeg", "hips", [-0.1, -0.05, 0]],
  ["rightLowerLeg", "rightUpperLeg", [0, -0.35, 0]],
  ["rightFoot", "rightLowerLeg", [0, -0.35, 0]],
];

/** The box each bone carries, in the model's space: centre and size. */
const PARTS: [string, Vec, Vec][] = [
  ["hips", [0, 0.85, 0], [0.3, 0.15, 0.18]],
  ["spine", [0, 1.12, 0], [0.34, 0.4, 0.2]],
  ["head", [0, 1.55, 0], [0.3, 0.3, 0.3]],
  ["leftUpperArm", [0.32, 1.25, 0], [0.24, 0.09, 0.09]],
  ["leftLowerArm", [0.57, 1.25, 0], [0.24, 0.08, 0.08]],
  ["rightUpperArm", [-0.32, 1.25, 0], [0.24, 0.09, 0.09]],
  ["rightLowerArm", [-0.57, 1.25, 0], [0.24, 0.08, 0.08]],
  ["leftUpperLeg", [0.1, 0.57, 0], [0.13, 0.34, 0.13]],
  ["leftLowerLeg", [0.1, 0.22, 0], [0.11, 0.34, 0.11]],
  ["rightUpperLeg", [-0.1, 0.57, 0], [0.13, 0.34, 0.13]],
  ["rightLowerLeg", [-0.1, 0.22, 0], [0.11, 0.34, 0.11]],
];

/** A face's normal and the two axes across it. */
const FACES: [Vec, Vec, Vec][] = [
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
];

export function syntheticVrm(options: SyntheticVrmOptions = {}): Uint8Array {
  const names = BONES.map(([name]) => name);
  const world = new Map<string, number[]>();
  const nodes: Node[] = BONES.map(([name, parent, at]) => {
    const above = parent ? (world.get(parent) as number[]) : [0, 0, 0];
    world.set(
      name,
      at.map((value, i) => value + (above[i] as number)),
    );
    const children = BONES.flatMap(([, of], i) => (of === name ? [i] : []));
    return {
      name,
      translation: at,
      ...(children.length ? { children } : {}),
    };
  });

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const morph: number[] = [];
  for (const [bone, centre, size] of PARTS)
    for (const [normal, right, up] of FACES) {
      const first = positions.length / 3;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        for (const i of [0, 1, 2] as const)
          positions.push(
            centre[i] + ((normal[i] + u * right[i] + v * up[i]) * size[i]) / 2,
          );
        normals.push(...normal);
        uvs.push((u + 1) / 2, (1 - v) / 2);
        joints.push(names.indexOf(bone), 0, 0, 0);
        weights.push(1, 0, 0, 0);
        morph.push(0, bone === "head" && v > 0 ? 0.1 : 0, 0);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }

  const chunks: Uint8Array[] = [];
  const bufferViews: Record<string, number>[] = [];
  let length = 0;
  const view = (bytes: Uint8Array): number => {
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: bytes.length,
    });
    chunks.push(padded);
    length += padded.length;
    return bufferViews.length - 1;
  };
  const accessors: { count: number; [key: string]: unknown }[] = [];
  const accessor = (
    data: Float32Array | Uint16Array,
    type: string,
    items: number,
    bounds = false,
  ): number => {
    const column = (i: number) =>
      Array.from(data).filter((_, at) => at % items === i);
    accessors.push({
      bufferView: view(new Uint8Array(data.buffer)),
      componentType: data instanceof Float32Array ? 5126 : 5123,
      count: data.length / items,
      type,
      ...(bounds
        ? {
            min: [0, 1, 2].map((i) => Math.min(...column(i))),
            max: [0, 1, 2].map((i) => Math.max(...column(i))),
          }
        : {}),
    });
    return accessors.length - 1;
  };

  // Each bone's inverse bind: a translation back to the origin.
  const inverse = new Float32Array(
    names.flatMap((name) => {
      const [x, y, z] = world.get(name) as [number, number, number];
      return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1];
    }),
  );
  const mesh = {
    primitives: [
      {
        attributes: {
          POSITION: accessor(new Float32Array(positions), "VEC3", 3, true),
          NORMAL: accessor(new Float32Array(normals), "VEC3", 3),
          TEXCOORD_0: accessor(new Float32Array(uvs), "VEC2", 2),
          JOINTS_0: accessor(new Uint16Array(joints), "VEC4", 4),
          WEIGHTS_0: accessor(new Float32Array(weights), "VEC4", 4),
        },
        indices: accessor(new Uint16Array(indices), "SCALAR", 1),
        material: 0,
        targets: [
          { POSITION: accessor(new Float32Array(morph), "VEC3", 3, true) },
        ],
      },
    ],
    weights: [0.25],
  };
  const inverseBindMatrices = accessor(inverse, "MAT4", 16);

  // The left arm hangs, as the file has it: a pose that must survive.
  (nodes[names.indexOf("leftUpperArm")] as Node).rotation = [
    0,
    0,
    -Math.SQRT1_2,
    Math.SQRT1_2,
  ];
  nodes.push({ name: "body", mesh: 0, skin: 0 });
  const images = options.png
    ? [{ bufferView: view(options.png), mimeType: "image/png" }]
    : undefined;
  const texture = images ? { index: 0 } : undefined;

  const spring = {
    specVersion: "1.0",
    colliders: [
      {
        node: names.indexOf("head"),
        shape: { sphere: { offset: [0, 0, 0], radius: 0.1 } },
      },
    ],
    colliderGroups: [{ colliders: [0] }],
    springs: [
      {
        joints: [
          { node: names.indexOf("leftLowerArm") },
          { node: names.indexOf("leftHand") },
        ],
        colliderGroups: [0],
      },
    ],
  };
  const extensions = [
    "VRMC_vrm",
    "VRMC_materials_mtoon",
    ...(options.collider ? ["VRMC_springBone"] : []),
  ];
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, nodes.length - 1] }],
    nodes,
    meshes: [mesh],
    skins: [{ joints: names.map((_, i) => i), inverseBindMatrices }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
    ...(images ? { images, textures: [{ source: 0 }] } : {}),
    materials: [
      {
        name: "skin",
        pbrMetallicRoughness: {
          baseColorFactor: [1, 0.55, 0.35, 1],
          ...(texture ? { baseColorTexture: texture } : {}),
        },
        extensions: {
          VRMC_materials_mtoon: {
            specVersion: "1.0",
            shadeColorFactor: [0.6, 0.2, 0.2],
            ...(texture ? { shadeMultiplyTexture: texture } : {}),
            shadingToonyFactor: 0.9,
            outlineWidthMode: "worldCoordinates",
            outlineWidthFactor: 0.008,
            outlineColorFactor: [0.1, 0.05, 0.05],
          },
        },
      },
    ],
    extensionsUsed: extensions,
    extensions: {
      VRMC_vrm: {
        specVersion: "1.0",
        meta: {
          name: "synthetic",
          authors: ["test"],
          licenseUrl: "https://vrm.dev/licenses/1.0/",
        },
        humanoid: {
          humanBones: Object.fromEntries(
            names.map((name, node) => [name, { node }]),
          ),
        },
      },
      ...(options.collider ? { VRMC_springBone: spring } : {}),
    },
  };
  options.edit?.(json);
  return glbOf(json, chunks);
}

/** A binary glTF of a JSON chunk and one buffer. */
export function glbOf(
  json: unknown,
  chunks: readonly Uint8Array[] = [],
): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const binLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const total = 20 + jsonLength + (binLength ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, total, jsonLength, 0x4e4f534a].forEach((value, i) =>
    view.setUint32(i * 4, value, true),
  );
  out.fill(32, 20, 20 + jsonLength);
  out.set(text, 20);
  if (binLength) {
    let at = 20 + jsonLength;
    view.setUint32(at, binLength, true);
    view.setUint32(at + 4, 0x004e4942, true);
    at += 8;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
  }
  return out;
}
