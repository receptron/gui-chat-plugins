// The winter root blocks (`snowfield`, `cottage`, `snowpine`, `ridge`) as the
// parser reads them and the converter places them, and the Snowbound scenes
// in examples/winter: that each builds whole and within the budgets, that its
// lights are of the kinds the viewer draws well, and that what stands in a
// scene stands on its snow and in its frame. What a scene looks like beyond
// that (its colours, its cottages, its composition) is the scene's own to
// change. A character is no winter block: the village's wanderer is modelled
// in its script from ordinary shapes, in an `animate` named "wanderer".
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseShapeScript } from "../src/shapescript/parser";
import type { SceneField, SceneNode } from "../src/shapescript/types";

const KINDS = ["snowfield", "cottage", "snowpine", "ridge"] as const;
/** What the village's script names the figure it models by hand. */
const WANDERER = "wanderer";
const SCENES = [
  "cottage-day",
  "cottage-night",
  "village-night",
  "cottage-window",
] as const;
type Scene = (typeof SCENES)[number];
const NIGHT: readonly string[] = ["cottage-night", "village-night"];
/** The frame every scene is composed for. */
const ASPECT = 16 / 9;
/** The most firs one `snowpine` plants, by its detail. */
const MOST_FIRS = [120, 16, 4] as const;
const example = (name: string): string =>
  readFileSync(
    join(import.meta.dirname, "../examples/winter", name + ".shape"),
    "utf8",
  );
const converter = () => import("../src/shapescript/toThreeJS");

type Nature = Extract<SceneNode, { type: "nature" }>;
const natureOf = (script: string): Nature[] =>
  parseShapeScript(script).filter((n): n is Nature => n.type === "nature");
const blocksOf = (script: string, type: "light" | "postprocess" | "camera") =>
  parseShapeScript(script).filter(
    (n): n is Extract<SceneNode, { type: typeof type }> => n.type === type,
  ) as { fields: SceneField[] }[];
const numbersOf = (field: SceneField): number[] => {
  const { value } = field;
  const all = value.type === "tuple" ? value.elements : [value];
  return all.map((one) => {
    const negative = one.type === "unary" && one.operator === "-";
    const digits = negative ? one.operand : one;
    assert.equal(digits.type, "number", field.name);
    const { value } = digits as { value: number };
    return negative ? -value : value;
  });
};
const written = (fields: SceneField[]): Record<string, number[]> =>
  Object.fromEntries(fields.map((f) => [f.name, numbersOf(f)]));
/** The first block of a kind, as written. */
const blockOf = (script: string, kind: string): Record<string, number[]> =>
  written(natureOf(script).find((b) => b.kind === kind)?.fields ?? []);
/** A scene's camera, as written. */
const framingOf = (script: string): Record<string, number[]> =>
  written(blocksOf(script, "camera")[0]?.fields ?? []);
/** A scene's winter blocks as written, each without its `lit`. */
const winterOf = (script: string) =>
  natureOf(script)
    .filter((b) => (KINDS as readonly string[]).includes(b.kind))
    .map((b) => {
      const { lit, ...rest } = written(b.fields);
      return { kind: b.kind, lit, rest };
    });
/** A scene without its camera, its comments and where each line is. */
const withoutCamera = (script: string): unknown =>
  JSON.parse(
    JSON.stringify(
      parseShapeScript(script).filter((n) => n.type !== "camera"),
      (key, value: unknown) =>
        key === "line" || key === "column" ? undefined : value,
    ),
  );

/** Each scene as the converter builds it, once for all the tests. */
const built = new Map<Scene, Promise<import("three").Group>>();
const sceneOf = (name: Scene) => {
  const made =
    built.get(name) ??
    converter().then(({ astToThreeJS }) => {
      const root = astToThreeJS(parseShapeScript(example(name)));
      root.updateMatrixWorld(true);
      return root;
    });
  built.set(name, made);
  return made;
};
/** A scene's camera as the renderer's, at the frame it is composed for. */
async function cameraOf(script: string) {
  const { PerspectiveCamera } = await import("three");
  const { position, target, fov } = framingOf(script);
  assert.ok(position && target && fov, "a camera with position, target, fov");
  const camera = new PerspectiveCamera((fov[0] ?? 0) * 180, ASPECT, 0.1, 1000);
  camera.position.fromArray(position);
  camera.lookAt(target[0] ?? 0, target[1] ?? 0, target[2] ?? 0);
  camera.updateMatrixWorld(true);
  return camera;
}
/** How high a scene's snow lies at a point of the world. */
async function snowOf(script: string) {
  const { snowHeight } = await import("../src/shapescript/snowfield");
  const field = blockOf(script, "snowfield");
  const [fx = 0, fy = 0, fz = 0] = field.position ?? [];
  const spec = {
    size: field.size as [number, number],
    seed: field.seed?.[0] ?? 0,
    depth: field.depth?.[0] ?? 0,
    path: field.path?.[0] ?? 0,
    tracks: field.tracks?.[0] ?? 0,
    wind: field.wind as [number, number],
  };
  return (x: number, z: number) => fy + snowHeight(x - fx, z - fz, spec);
}
/** The furthest any vertex of `part` is from the middle of the frame, in
 *  halves of the frame: under 1 when all of it is inside. */
async function reachOf(
  part: import("three").Object3D,
  camera: import("three").Camera,
  only: (name: string) => boolean = () => true,
): Promise<number> {
  const { Vector3 } = await import("three");
  const point = new Vector3();
  let reach = 0;
  part.traverse((one) => {
    const mesh = one as import("three").Mesh;
    if (!mesh.isMesh || !only(one.name)) return;
    const at = mesh.geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
      point.project(camera);
      reach = Math.max(reach, Math.abs(point.x), Math.abs(point.y));
    }
  });
  return reach;
}

describe("winter blocks in the parser", () => {
  it("reads each as a root nature block with its numeric fields", () => {
    const script = `snowfield {
 position 0 -.1 2
 size 40 30
 seed 7
 depth .4
 path 1.2
 tracks 1
 wind .6 -.2
 detail 2
}
cottage {
 position 1 0 -2
 width 5
 depth 4
 height 3
 pitch 40
 floors 2
 seed 3
 snow .35
 lit 1
 yaw -.25
 detail 0
}
snowpine {
 position 0 0 -6
 height 5
 seed 2
 snow .8
 count 9
 size 16 8
 detail 1
}
ridge {
 position 0 0 -70
 size 200 40
 height 24
 seed 4
 snow .8
 detail 1
}`;
    const blocks = natureOf(script);
    assert.deepEqual(
      blocks.map((b) => b.kind),
      KINDS,
    );
    const [field, house, firs, range] = blocks.map((b) => written(b.fields));
    assert.deepEqual(field, {
      position: [0, -0.1, 2],
      size: [40, 30],
      seed: [7],
      depth: [0.4],
      path: [1.2],
      tracks: [1],
      wind: [0.6, -0.2],
      detail: [2],
    });
    assert.deepEqual(house?.yaw, [-0.25]);
    assert.deepEqual(house?.floors, [2]);
    assert.deepEqual(firs?.count, [9]);
    assert.deepEqual(range?.size, [200, 40]);
    assert.deepEqual(blocks[0]?.line, 1);
  });

  it("takes expressions and an empty block", () => {
    const [firs, house] = natureOf(
      "define tall 1.5\nsnowpine {\n height (tall * 2)\n position 0 0 tall\n}\ncottage {}",
    );
    assert.equal(firs?.kind, "snowpine");
    assert.deepEqual(
      firs?.fields.map((f) => f.name),
      ["height", "position"],
    );
    assert.deepEqual(house?.fields, []);
  });

  it("has no built-in penguin: the word is the script's own to define", async () => {
    const { astToThreeJS } = await converter();
    const block = "penguin {\n position 0 0 4\n height 2\n}";
    // Not a nature block for the parser, nor a shape the converter knows.
    assert.throws(() => {
      const nodes = parseShapeScript(block);
      assert.ok(!nodes.some((n) => n.type === "nature"));
      astToThreeJS(nodes);
    }, /Unknown shape: penguin/);
    assert.ok(!(KINDS as readonly string[]).includes("penguin"));
    // A script's own penguin is a custom shape like any other, and builds.
    const own = parseShapeScript(
      `define penguin {\n option height 1\n sphere { size height }\n}\n${block}`,
    );
    assert.ok(!own.some((n) => n.type === "nature"));
    assert.ok(own.some((n) => n.type === "customShape"));
    const root = astToThreeJS(own);
    let meshes = 0;
    root.traverse((part) => {
      if ((part as import("three").Mesh).isMesh) meshes++;
    });
    assert.equal(meshes, 1);
  });

  it("leaves a script's own shape of the same name to the script", () => {
    for (const kind of KINDS) {
      const nodes = parseShapeScript(
        `define ${kind} {\n option height 1\n cube { size height }\n}\n${kind} { height 2 }`,
      );
      assert.ok(!nodes.some((n) => n.type === "nature"), kind);
      assert.ok(
        nodes.some((n) => n.type === "customShape"),
        kind,
      );
      // (And a value of that name is still a value.)
      assert.ok(
        !parseShapeScript(`define ${kind} 2\ncube { size ${kind} }`).some(
          (n) => n.type === "nature",
        ),
        kind,
      );
    }
  });
});

describe("winter blocks in the converter", () => {
  it("builds each at the root, charged to the budget and the 16 natural effects", async () => {
    const { astToThreeJS } = await converter();
    const build = (script: string) => astToThreeJS(parseShapeScript(script));
    for (const kind of KINDS) {
      // The coarsest each takes: a snowfield's detail starts at a quarter.
      const detail = kind === "snowfield" ? 0.25 : 0;
      const root = build(
        `${kind} {\n position 3 0 -2\n seed 5\n detail ${detail}\n}`,
      );
      assert.equal(root.children.length, 1, kind);
      let vertices = 0;
      root.traverse((part) => {
        const mesh = part as import("three").Mesh;
        if (mesh.isMesh)
          vertices += mesh.geometry.getAttribute("position").count;
      });
      assert.ok(vertices > 0, kind);
      assert.throws(
        () => build(`group {\n ${kind} {}\n}`),
        /natural effects at the root/,
        kind,
      );
      assert.throws(
        () => build(`${kind} {\n position 1 2 3 4\n}`),
        /position/,
        kind,
      );
    }
    const trees = "snowpine { detail 0 }\n";
    build(trees.repeat(15) + "sky {}\ncube");
    // A stand has as many firs as its detail allows.
    for (const [detail, most] of MOST_FIRS.entries())
      build(`snowpine {\n size 40 12\n count ${most}\n detail ${detail}\n}`);
    assert.throws(
      () => build(trees.repeat(16) + "ridge { detail 0 }"),
      /ridge.*up to 16 natural effects/,
    );
  });
});

describe("the Snowbound scenes", () => {
  for (const name of SCENES)
    it(`builds ${name} whole, within the budgets, with its lights and motion`, async () => {
      const { sceneInfoOf, MAX_SCRIPT_LIGHTS } = await converter();
      const { animationOf, seekPose } = await import("../src/shapescript/pose");
      const script = example(name);
      const blocks = natureOf(script);
      assert.ok(blocks.length <= 16, "at most 16 natural effects");
      for (const kind of ["sky", "snowfield"] as const)
        assert.equal(blocks.filter((b) => b.kind === kind).length, 1, kind);
      assert.equal(blocksOf(script, "postprocess").length, 1);
      assert.equal(blocksOf(script, "camera").length, 1);
      // As written, so a light the viewer would drop is counted too.
      const placed = blocksOf(script, "light").filter((l) =>
        l.fields.some((f) => f.name === "position" || f.name === "orientation"),
      );
      assert.ok(placed.length <= MAX_SCRIPT_LIGHTS, `${placed.length} lights`);

      const root = await sceneOf(name);
      const info = sceneInfoOf(root);
      assert.deepEqual(info.warnings, []);
      assert.ok(info.camera && info.postprocess);
      const lights = info.lights ?? [];
      assert.equal(
        lights.filter((l) => l.kind === "ambient").length,
        1,
        "one ambient fill",
      );
      // One key casts the shadows, from above: the sun or the moon.
      const keys = lights.filter((l) => l.shadow);
      assert.equal(keys.length, 1, "one light casts shadows");
      assert.equal(keys[0]?.kind, "directional");
      assert.ok((keys[0]?.direction?.y ?? 0) < -0.2, "the key comes down");
      // No point light: the viewer's have no falloff (display/lighting.ts),
      // so one by a window lights every snowfield and ridge as brightly as
      // the snow below it, which is what burnt the first renders out. A light
      // with a place is a cone, and only the night has them.
      assert.deepEqual(
        [...new Set(lights.map((l) => l.kind))].sort(),
        NIGHT.includes(name)
          ? ["ambient", "directional", "spot"]
          : ["ambient", "directional"],
      );
      const moves = animationOf(root);
      if (name === "village-night") {
        assert.equal(moves?.duration, 8);
        // The wanderer's lantern swings on its arm, and is back where it
        // began when the loop is: the scene's own motion, of ordinary keys.
        const lamp = root.getObjectByName(WANDERER + " lantern");
        assert.ok(lamp, "a lantern that moves");
        assert.equal(seekPose(root, 0), 0);
        const start = lamp.quaternion.clone();
        assert.equal(seekPose(root, 2), 2);
        assert.ok(lamp.quaternion.angleTo(start) > 0.05, "it swings");
        assert.equal(seekPose(root, 8), 8);
        assert.ok(lamp.quaternion.angleTo(start) < 1e-6, "and goes round");
        assert.equal(seekPose(root, 4), 4);
      }
    });

  for (const name of ["cottage-night", "village-night"] as const)
    it(`${name}: a cool moon, a fill that shows the timber, and warm cones that stay where they shine`, async () => {
      const { sceneInfoOf } = await converter();
      const lights = sceneInfoOf(await sceneOf(name)).lights ?? [];
      const moon = lights.find((l) => l.kind === "directional");
      const fill = lights.find((l) => l.kind === "ambient");
      assert.ok(moon && fill);
      const lit = (l: typeof moon) => l.color.map((c) => c * l.intensity);
      const [mr = 0, , mb = 0] = lit(moon);
      const [fr = 0, fg = 0, fb = 0] = lit(fill);
      assert.ok(mb > mr, "the moon is cool");
      // The fill is what shows a wall the moon does not reach: there in
      // every channel (timber is red-brown), and under the moon, so the
      // shadows stay shadows.
      assert.ok(fb > fr && fr >= 0.05, `the fill is ${[fr, fg, fb].join(" ")}`);
      assert.ok(Math.max(fr, fg, fb) < 0.5 * mb, "the fill is under the moon");
      const cones = lights.filter((l) => l.kind === "spot");
      assert.ok(cones.length > 0);
      for (const cone of cones) {
        const where = `the cone at ${JSON.stringify(cone.position)}`;
        const [r, , b] = cone.color;
        assert.ok(r > b, where + " is warm");
        assert.ok((cone.direction?.y ?? 0) < -0.3, where + " shines down");
        assert.ok((cone.spread ?? 180) <= 110, where + " is narrow");
        assert.ok((cone.penumbra ?? 0) >= 0.5, where + " has a soft edge");
        assert.ok(cone.intensity <= 0.7 && !cone.shadow, where + " is dim");
      }
    });

  it("lights the village wanderer's face with a cone from above and before it", async () => {
    const { sceneInfoOf } = await converter();
    const { Box3, Quaternion, Vector3 } = await import("three");
    const script = example("village-night");
    const root = await sceneOf("village-night");
    const figure = root.getObjectByName(WANDERER);
    const eye = root.getObjectByName(WANDERER + " eye");
    assert.ok(figure && eye, "a figure with a face");
    // It is modelled facing +Z about its feet, and turned as its block is;
    // its face is where its eyes are.
    const feet = figure.getWorldPosition(new Vector3());
    const faces = new Vector3(0, 0, 1)
      .applyQuaternion(figure.getWorldQuaternion(new Quaternion()))
      .setY(0)
      .normalize();
    const face = new Box3().setFromObject(eye).getCenter(new Vector3());
    assert.ok(face.y > feet.y + 0.8, "the face is well above the feet");
    const cones = (
      sceneInfoOf(await sceneOf("village-night")).lights ?? []
    ).filter((l) => {
      if (l.kind !== "spot" || !l.position || !l.direction) return false;
      const from = new Vector3().copy(l.position);
      const axis = new Vector3().copy(l.direction);
      const half = (((l.spread ?? 0) / 2) * Math.PI) / 180;
      const off = (to: typeof face) => to.clone().sub(from).angleTo(axis);
      // The face well inside the cone, the feet within it.
      return off(face) < 0.5 * half && off(feet) < half;
    });
    assert.equal(cones.length, 1, "one cone on the wanderer");
    const toLight = new Vector3().copy(cones[0]?.position ?? face).sub(face);
    assert.ok(toLight.y > 0, "from above");
    assert.ok(toLight.clone().normalize().dot(faces) > 0.3, "from before it");
    // And from the camera's side of it, so the side the camera sees is lit.
    const camera = await cameraOf(script);
    const toCamera = camera.position.clone().sub(face).normalize();
    assert.ok(toLight.normalize().dot(toCamera) > 0.5, "on the camera's side");
  });

  it("shows the same cottage, snow and frame by day and by night, and by day close up", () => {
    const day = example("cottage-day");
    const night = example("cottage-night");
    const close = example("cottage-window");
    assert.deepEqual(framingOf(day), framingOf(night));
    const rest = (script: string) =>
      winterOf(script).map(({ kind, rest }) => ({ kind, rest }));
    assert.deepEqual(rest(day), rest(night));
    const lit = (script: string) =>
      winterOf(script).find((b) => b.kind === "cottage")?.lit?.[0] ?? 0;
    assert.ok(lit(day) < lit(night), "the windows are lit at night");
    // The close-up is the day's scene from another camera.
    assert.deepEqual(withoutCamera(close), withoutCamera(day));
    assert.notDeepEqual(framingOf(close), framingOf(day));
  });

  for (const name of SCENES)
    it(`${name}: what stands in the snow stands in it, before a camera above it`, async () => {
      const { Box3, Vector3 } = await import("three");
      const script = example(name);
      const snow = await snowOf(script);
      const root = await sceneOf(name);
      const camera = await cameraOf(script);
      const eye = camera.position;
      assert.ok(
        eye.y - snow(eye.x, eye.z) > 0.3,
        "the camera is over the snow",
      );
      // The posts a script stands up itself (a fence's, a lamp's: anything
      // upright, thin and within reach of the ground) are sunk in the snow
      // there, not on it or over it, and rise out of it.
      const posts: import("three").Box3[] = [];
      root.traverse((part) => {
        if (!(part as import("three").Mesh).isMesh) return;
        for (let up = part.parent; up && up !== root; up = up.parent)
          if (up.name) return; // (Inside a cottage, a fir or a named figure.)
        const box = new Box3().setFromObject(part);
        const size = box.getSize(new Vector3());
        if (size.y > 3 * Math.max(size.x, size.z) && box.min.y < 1)
          posts.push(box);
      });
      for (const box of posts) {
        const { x, z } = box.getCenter(new Vector3());
        const ground = snow(x, z);
        assert.ok(
          box.min.y < ground && box.max.y > ground + 0.3,
          `a post at ${x} ${z} is ${box.min.y} to ${box.max.y}, the snow ${ground}`,
        );
      }
      assert.equal(posts.length > 0, name !== "village-night", "posts");
      // The village's wanderer stands with its feet on the snow, and all of
      // it (lantern and pole too) is in the frame.
      const figure = root.getObjectByName(WANDERER);
      assert.equal(!!figure, name === "village-night", "a wanderer");
      if (figure) {
        const at = figure.getWorldPosition(new Vector3());
        const ground = snow(at.x, at.z);
        assert.ok(
          Math.abs(at.y - ground) < 0.1,
          `the wanderer is at ${at.y}, the snow ${ground}`,
        );
        const lowest = new Box3().setFromObject(figure).min.y;
        assert.ok(
          Math.abs(lowest - ground) < 0.15,
          `its feet are at ${lowest}, the snow ${ground}`,
        );
        const reach = await reachOf(figure, camera);
        assert.ok(
          reach > 0.1 && reach < 1,
          `the wanderer reaches ${reach} of the frame`,
        );
      }
    });

  it("frames the whole cottage, chimney and all, by day and by night", async () => {
    for (const name of ["cottage-day", "cottage-night"] as const) {
      const root = await sceneOf(name);
      const camera = await cameraOf(example(name));
      const house = root.children.find((part) => part.name === "cottage");
      assert.ok(house, name);
      // Its timber, stone and snow (not the light its windows lay around).
      const reach = await reachOf(
        house,
        camera,
        (part) => part === "cottage-stone" || part === "cottage-snow",
      );
      assert.ok(reach > 0.3 && reach < 1, `${name}: it reaches ${reach}`);
    }
  });

  for (const name of SCENES)
    it(`${name}: no sight line below the horizon passes between the snow and the ridges`, async () => {
      const { Raycaster, Vector2 } = await import("three");
      const root = await sceneOf(name);
      const camera = await cameraOf(example(name));
      // The ground alone: the snowfield, the ridges and whatever a script
      // lays between them. (A fir or a cottage before a gap does not close
      // it: the next camera sees round it.)
      const ground = root.children.filter(
        (part) =>
          !["cottage", "snowpine"].includes(part.name) &&
          !part.getObjectByName(WANDERER),
      );
      const ray = new Raycaster();
      let looked = 0;
      for (let x = -0.975; x < 1; x += 0.15)
        for (let y = -0.99; y < 1; y += 0.02) {
          ray.setFromCamera(new Vector2(x, y), camera);
          // Down from the horizon, to where the snowfield would end: nearer
          // lines meet the field itself, and higher ones the ridges or sky.
          const down = -ray.ray.direction.y;
          if (down < 0.02 || down > 0.12) continue;
          looked++;
          assert.ok(
            ray.intersectObjects(ground, true).length > 0,
            `the line through ${x.toFixed(3)} ${y.toFixed(2)} of the frame meets no ground`,
          );
        }
      assert.ok(looked > 20, `${looked} lines`);
    });
});
