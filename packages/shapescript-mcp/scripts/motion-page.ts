// The page `generate-motion-data.ts` runs in a browser: it loads the avatar
// and a motion with ShapeScript's own loader, poses them as the view does, and
// reads where the bones and the soles of the shoes are.
import {
  astToThreeJS,
  parseShapeScript,
  seekPose,
} from "@gui-chat-plugin/shapescript";
import { loadVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import { Vector3, type Object3D, type SkinnedMesh } from "three";

const BONE = "shapescriptVrmBone";
const FOOT = /^(left|right)(Foot|Toes)$/;

const bytesOf = async (name: string): Promise<ArrayBuffer> => {
  const response = await fetch(`/vrm/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.arrayBuffer();
};

/** The vertices that move mostly with a foot: each mesh's, by index. */
function shoesOf(root: Object3D): [SkinnedMesh, number[]][] {
  const found: [SkinnedMesh, number[]][] = [];
  root.traverse((object) => {
    const mesh = object as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const onFoot = mesh.skeleton.bones.map((bone) => {
      for (let at: Object3D | null = bone; at; at = at.parent) {
        const name = at.userData[BONE] as string | undefined;
        if (name) return FOOT.test(name);
      }
      return false;
    });
    const skin = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    const vertices: number[] = [];
    for (let at = 0; at < skin.count; at++) {
      let share = 0;
      for (let k = 0; k < 4; k++)
        if (onFoot[skin.getComponent(at, k)])
          share += weight.getComponent(at, k);
      if (share > 0.5) vertices.push(at);
    }
    if (vertices.length) found.push([mesh, vertices]);
  });
  return found;
}

async function read(
  motion: string | null,
  bones: string[],
  rate: number,
): Promise<{
  duration: number;
  times: number[];
  positions: number[][];
  sole: number[];
}> {
  const files: Record<string, ArrayBuffer> = {
    "Ani.vrm": await bytesOf("Ani.vrm"),
  };
  if (motion) files[motion] = await bytesOf(motion);
  const library = await loadVrmLibrary(files);
  const root = astToThreeJS(
    parseShapeScript(
      motion ? `vrm "Ani.vrm" {\n    motion "${motion}"\n}` : 'vrm "Ani.vrm"',
    ),
    { vrm: library },
  );
  const nodes = new Map<string, Object3D>();
  root.traverse((object) => {
    const name = object.userData[BONE] as string | undefined;
    if (name) nodes.set(name, object);
  });
  const missing = bones.filter((name) => !nodes.has(name));
  if (missing.length) throw new Error(`no bone: ${missing.join(", ")}`);
  const shoes = shoesOf(root);
  if (!shoes.length) throw new Error("no vertices on the feet");
  const duration = motion ? library.motion(motion).duration : 0;
  const times: number[] = [];
  for (let k = 0; k / rate < duration - 1e-6; k++) times.push(k / rate);
  times.push(duration);
  const positions: number[][] = [];
  const sole: number[] = [];
  const point = new Vector3();
  for (const time of times) {
    seekPose(root, time);
    root.updateMatrixWorld(true);
    positions.push(
      bones.flatMap((name) =>
        point
          .setFromMatrixPosition((nodes.get(name) as Object3D).matrixWorld)
          .toArray(),
      ),
    );
    let lowest = Infinity;
    for (const [mesh, vertices] of shoes)
      for (const at of vertices) {
        mesh.getVertexPosition(at, point).applyMatrix4(mesh.matrixWorld);
        if (point.y < lowest) lowest = point.y;
      }
    sole.push(lowest);
  }
  library.dispose();
  return { duration, times, positions, sole };
}

Object.assign(window, { readMotion: read });
