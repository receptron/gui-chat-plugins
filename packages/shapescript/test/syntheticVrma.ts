// A small VRM Animation 1.0 made here, so that no motion file is kept in the
// repository. Its skeleton is twice as tall as `syntheticVrm`'s, and stands
// under an armature node turned and scaled as some converters leave one, so
// that both are seen to be undone.
//
// Over 2 s: the hips go 2 forward (+Z) and 0.4 up and down again, the spine
// turns a quarter about +Y, and the left upper arm a quarter about +Z.
import { glbOf } from "./syntheticVrm";

export interface VrmaDraft {
  asset: object;
  extensionsRequired?: string[];
  buffers: { byteLength: number; uri?: string }[];
  nodes: { children?: number[] }[];
  accessors: { count: number; [key: string]: unknown }[];
  extensions: {
    VRMC_vrm_animation: {
      specVersion: string;
      humanoid: { humanBones: Record<string, { node: number }> };
    };
  };
  animations: { samplers: { interpolation: string }[] }[];
}

export interface SyntheticVrmaOptions {
  /** Changes the glTF JSON before it is written. */
  edit?: (json: VrmaDraft) => void;
  /** The keys' interpolation. */
  interpolation?: "LINEAR" | "STEP" | "CUBICSPLINE";
  /** The last key's time, in seconds; the middle one is half of it. */
  end?: number;
}

const half = Math.SQRT1_2;

export function syntheticVrma(options: SyntheticVrmaOptions = {}): Uint8Array {
  const { interpolation = "LINEAR", end = 2 } = options;
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [];
  const accessors: VrmaDraft["accessors"] = [];
  let length = 0;
  const accessor = (numbers: number[], type: string, items: number): number => {
    const data = new Uint8Array(new Float32Array(numbers).buffer);
    bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: data.length,
    });
    chunks.push(data);
    length += data.length;
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: 5126,
      count: numbers.length / items,
      type,
    });
    return accessors.length - 1;
  };
  const times = accessor([0, end / 2, end], "SCALAR", 1);
  const keys = (values: number[][]): number => {
    const items = (values[0] as number[]).length;
    const zero = Array<number>(items).fill(0);
    return accessor(
      values.flatMap((value) =>
        interpolation === "CUBICSPLINE" ? [...zero, ...value, ...zero] : value,
      ),
      items === 4 ? "VEC4" : "VEC3",
      items,
    );
  };
  // Under the armature, one unit is 0.01, its +Z is up and its -Y is ahead.
  const place = (x: number, y: number, z: number): number[] => [
    x * 100,
    -z * 100,
    y * 100,
  ];
  const outputs = [
    {
      node: 1,
      path: "translation",
      output: keys([place(0, 1.6, 0), place(0, 2, 1), place(0, 1.6, 2)]),
    },
    {
      node: 2,
      path: "rotation",
      output: keys([
        [0, 0, 0, 1],
        // About the armature's +Z, which is the world's +Y.
        [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)],
        [0, 0, half, half],
      ]),
    },
    {
      node: 3,
      path: "rotation",
      output: keys([
        [0, 0, 0, 1],
        // About the armature's -Y, which is the world's +Z.
        [0, -Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)],
        [0, -half, 0, half],
      ]),
    },
  ];
  const json: VrmaDraft & Record<string, unknown> = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      {
        rotation: [-half, 0, 0, half],
        scale: [0.01, 0.01, 0.01],
        children: [1],
      },
      { translation: place(0, 1.6, 0), children: [2] },
      { translation: place(0, 0.4, 0), children: [3] },
      { translation: place(0.4, 0.5, 0) },
    ] as unknown as VrmaDraft["nodes"],
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
    animations: [
      {
        samplers: outputs.map(({ output }) => ({
          input: times,
          output,
          interpolation,
        })),
        channels: outputs.map(({ node, path }, sampler) => ({
          sampler,
          target: { node, path },
        })),
      },
    ] as unknown as VrmaDraft["animations"],
    extensionsUsed: ["VRMC_vrm_animation"],
    extensions: {
      VRMC_vrm_animation: {
        specVersion: "1.0",
        humanoid: {
          humanBones: {
            hips: { node: 1 },
            spine: { node: 2 },
            leftUpperArm: { node: 3 },
          },
        },
      },
    },
  };
  options.edit?.(json);
  return glbOf(json, chunks);
}
