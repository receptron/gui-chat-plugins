// `grass` and `terrain` in the body of a definition placed at the root: a
// local `define`, an `export define`, and an imported part as `linkParts`
// pins it (`part define`). Each was refused before ("at the root"), so a
// course could not be published or reused. What they draw is what the same
// block draws at the root under the same transform; where they are still
// refused (a group, a loop, CSG, an animation, a value, a surface); that a
// part's `target` cannot name a model of the scene; one terrain a scene; and
// the terrain ZIP's loader, which lives here now.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { zipSync } from "three/examples/jsm/libs/fflate.module.js";
import {
  astToThreeJS,
  linkParts,
  loadGlb,
  loadTerrainZip,
  parseShapeScript,
  shapeScriptToGlb,
  Survey,
  surveyLOD,
  type ConversionOptions,
} from "../src/core/index";
import * as root from "../src/index";
import { seekPose } from "../src/shapescript/pose";
import { TOOL_DEFINITION } from "../src/core/definition";

const draw = (script: string, options?: ConversionOptions) => {
  const scene = astToThreeJS(parseShapeScript(script), options);
  scene.updateMatrixWorld(true);
  return scene;
};
const meshes = (scene: THREE.Object3D) => {
  const found: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) found.push(o);
  });
  return found;
};
/** What a mesh draws, where: its points in the world, and its material as
 *  the renderer would compile it. */
function drawn(mesh: THREE.Mesh) {
  const position = mesh.geometry.getAttribute("position");
  const p = new THREE.Vector3();
  const world = Array.from({ length: position.count }, (_, i) =>
    p
      .fromBufferAttribute(position, i)
      .applyMatrix4(mesh.matrixWorld)
      .toArray()
      .map((v) => Math.round(v * 1e4) / 1e4),
  );
  const material = mesh.material as THREE.MeshStandardMaterial;
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader as never, undefined as never);
  return {
    world,
    local: [...position.array],
    type: material.type,
    color: material.color?.getHex(),
    roughness: material.roughness,
    offset: material.polygonOffset,
    vertex: shader.vertexShader,
    fragment: shader.fragmentShader,
    uniforms: JSON.stringify(shader.uniforms),
  };
}
const same = (a: THREE.Object3D, b: THREE.Object3D) => {
  const [x, y] = [meshes(a), meshes(b)];
  assert.ok(x.length > 0);
  assert.equal(x.length, y.length);
  x.forEach((mesh, i) =>
    assert.deepEqual(drawn(mesh), drawn(y[i] as THREE.Mesh)),
  );
};

/** A sloping quad written as a mesh, in the patch's own coordinates. */
const SLOPE = `mesh {
   polygon {
    point 0 0 0
    point 0 0 4
    point 4 1 4
    point 4 1 0
   }
  }`;
const PATCH = (count = "20") => `grass {
  type fairway
  count ${count}
  mowing stripes
  stripe .5
  direction 30
  color .2 .5 .1
  surface {
  ${SLOPE}
  }
  boundary {
   point 0 0
   point 4 0
   point 4 2
   point 0 4
  }
 }`;
/** The three ways a script holds a definition, each used as `Turf`. */
const HELD = {
  define: (body: string) => `define Turf {\n ${body}\n}\n`,
  "export define": (body: string) => `export define Turf {\n ${body}\n}\n`,
  "a pinned import": (body: string) =>
    linkParts(
      'import "maker/turf@1" as Turf\n',
      new Map([["maker/turf@1", `{\n ${body}\n}`]]),
    ),
};
const PLACED = "position 10 1 2\n orientation 0 .25 0\n size 2 1 2";
const AT_ROOT = "translate 10 1 2\nrotate 0 .25 0\nscale 2 1 2\n";

describe("grass in a definition", () => {
  it("was refused in every kind of definition, and is drawn now", () => {
    for (const [kind, hold] of Object.entries(HELD)) {
      const scene = draw(hold(PATCH()) + "Turf");
      const turf = meshes(scene)[0] as THREE.Mesh;
      assert.ok(turf, kind);
      // The ground, and the tufts on it as its child.
      assert.equal(meshes(scene).length, 2, kind);
      assert.equal(turf.children.length, 1, kind);
    }
    assert.match(
      HELD["a pinned import"](PATCH()),
      /^\/\/ @part .*\npart define/,
    );
  });

  it("draws a mesh surface in the definition's own coordinates, as at the root", () => {
    const top = draw(AT_ROOT + PATCH());
    const local = drawn(meshes(draw(PATCH()))[0] as THREE.Mesh).local;
    for (const [kind, hold] of Object.entries(HELD)) {
      const scene = draw(hold(PATCH()) + `Turf {\n ${PLACED}\n}`);
      same(scene, top);
      const [ground] = meshes(scene);
      assert.ok(ground, kind);
      // The geometry is the unplaced patch's: mowing lines and the boundary
      // are read in it, and the placement is the object's.
      assert.deepEqual(drawn(ground).local, local, kind);
      const at = new THREE.Vector3(),
        turn = new THREE.Quaternion(),
        scale = new THREE.Vector3();
      ground.matrixWorld.decompose(at, turn, scale);
      assert.deepEqual(at.toArray(), [10, 1, 2], kind);
      assert.ok(scale.distanceTo(new THREE.Vector3(2, 1, 2)) < 1e-9, kind);
      assert.ok(Math.abs(turn.w) < 0.999, kind);
    }
  });

  it("keeps its own colours whatever the call's material says", () => {
    const plain = draw(HELD.define(PATCH()) + "Turf");
    const tinted = draw(
      HELD.define(PATCH()) +
        "Turf {\n color 1 0 0\n opacity .5\n roughness 0\n}",
    );
    same(tinted, plain);
    const material = (meshes(tinted)[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    assert.equal(material.transparent, false);
    assert.ok(material.color.g > material.color.r);
  });

  it("reads the part's options, and nothing of the scene's", () => {
    const part = `option tufts 20\n ${PATCH("tufts")}`;
    const blades = (script: string) =>
      (meshes(draw(script))[1] as THREE.Mesh).geometry.getAttribute("position")
        .count;
    const pinned = HELD["a pinned import"](part);
    assert.equal(blades(pinned + "Turf"), 300);
    assert.equal(blades(pinned + "Turf {\n tufts 4\n}"), 60);
    assert.throws(
      () => draw("define n 3\n" + HELD["a pinned import"](PATCH("n")) + "Turf"),
      /n/,
    );
  });

  it("draws a realistic golf hole from a part, placed twice", () => {
    const hole = `option tufts 400
 grass {
  type fairway
  size 30 24
  green 5 4
  bunker 6 -3 2 2
  mowing checker
  stripe 2
  direction 30
  cup 0 0
  count tufts
  seed 3
 }`;
    const lone = `grass {\n type fairway\n size 30 24\n green 5 4\n bunker 6 -3 2 2\n mowing checker\n stripe 2\n direction 30\n cup 0 0\n count 400\n seed 3\n}`;
    for (const [kind, hold] of Object.entries(HELD)) {
      const scene = draw(
        hold(hole) +
          "Turf {\n position 40 0 0\n orientation 0 .5 0\n}\nTurf {\n position -40 2 0\n tufts 90\n}",
      );
      const [first, second] = scene.children as [THREE.Group, THREE.Group];
      same(first, draw("translate 40 0 0\nrotate 0 .5 0\n" + lone));
      same(
        second,
        draw("translate -40 2 0\n" + lone.replace("count 400", "count 90")),
      );
      // The mowing pattern, the green and the bunker are the shader's.
      const { uniforms, vertex } = drawn(meshes(first)[0] as THREE.Mesh);
      assert.match(uniforms, /cutInfo/, kind);
      assert.match(vertex, /lawn=vec4\(position\.xz,edges\)/, kind);
      assert.equal(meshes(first).length, meshes(second).length, kind);
    }
  });

  it("rolls a putt on the green where the definition was placed", () => {
    const green = `grass {
  type green
  count 0
  size 4 6
  slope .025 0
  putt .2 1.5 0 -1.32
  cup 0 0
 }`;
    const scene = draw(
      HELD["export define"](green) + "Turf {\n position 5 1 0\n}",
    );
    const ball = scene.getObjectByName("putt");
    assert.ok(ball);
    const where = () => {
      scene.updateMatrixWorld(true);
      return ball.getWorldPosition(new THREE.Vector3());
    };
    seekPose(scene, 0);
    assert.ok(where().distanceTo(new THREE.Vector3(5.2, 1.0264, 1.5)) < 0.01);
    seekPose(scene, 1.4);
    assert.ok(where().x < 5.1);
    seekPose(scene, 3);
    assert.ok(where().y < 1 - 0.09);
  });

  it("is still refused in a block, a loop, CSG, an animation, a value and a surface", () => {
    const patch = PATCH("0");
    const define = HELD.define(patch);
    for (const script of [
      `group {\n ${patch}\n}`,
      `for i in 1 to 2 {\n ${patch}\n}`,
      `if 1 {\n ${patch}\n}`,
      define + "group {\n Turf\n}",
      define + "for i in 1 to 2 {\n Turf\n}",
      define + "difference {\n cube\n Turf\n}",
      define +
        "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n Turf\n}",
      define + "define kept group {\n Turf\n}\nkept",
      define + "extrude {\n Turf\n}",
      // (An option's default is built where the definition is placed, and
      // is not one of its lines.)
      define +
        "define make() {\n Turf\n}\ndefine Lawn {\n option under make()\n cube\n}\nLawn",
      define + "define make() {\n Turf\n}\nmake()",
      // Inside a definition, a group is a group.
      `define Turf {\n group {\n ${patch}\n }\n}\nTurf`,
      define + "grass {\n type green\n count 0\n surface {\n Turf\n }\n}",
    ])
      assert.throws(() => draw(script), /at the root|static/, script);
    // Another name for the definition is the definition, drawn afresh.
    assert.equal(
      meshes(draw(define + "define kept Turf\nkept\nkept")).length,
      2,
    );
    // One definition directly in another, both placed.
    same(
      draw(
        define +
          "define Lawn {\n Turf {\n position 2 0 0\n }\n}\nLawn {\n size 2\n}",
      ),
      draw("scale 2\ntranslate 2 0 0\n" + patch),
    );
  });

  it("leaves the other effects of the root at the root", () => {
    for (const block of [
      "tree {\n type oak\n}",
      "tree {\n type kiawe\n}",
      "water {\n size 4 4\n}",
      "snowfield {\n size 4 4\n}",
      "sky {\n}",
      'overlay {\n text "x"\n}',
      "particles snow {\n count 10\n}",
      "postprocess {\n bloom .5\n}",
    ])
      assert.throws(
        () => draw(`define Held {\n ${block}\n}\nHeld`),
        /root/,
        block,
      );
    // (And a light or a camera in one is not looked from: unchanged.)
  });

  it("counts against the same sixteen effects and the same budget", () => {
    const define = HELD.define(PATCH("0"));
    assert.ok(draw(define + "Turf\n".repeat(16)));
    assert.throws(() => draw(define + "Turf\n".repeat(17)), /16 natural/);
    assert.throws(
      () =>
        astToThreeJS(parseShapeScript(HELD.define(PATCH("4000")) + "Turf"), {
          maxVertices: 20000,
        }),
      /vertices/,
    );
    // A definition that places itself stops at the same count.
    assert.throws(
      () => draw(`define Turf {\n ${PATCH("0")}\n Turf\n}\nTurf`),
      /16 natural/,
    );
  });

  it("takes no decal", () => {
    assert.throws(
      () =>
        draw(
          HELD.define(PATCH("0")) +
            'Turf {\n decal {\n texture "texture.png"\n position 0 1 0\n size 1 1\n }\n}',
        ),
      /no decal/,
    );
  });
});

describe("a grass target in a definition", () => {
  const slope = "parametric {\n segments 4 4\n point (4*u) (u+2*v) (4*v)\n}";
  const models = async () => {
    const model = await loadGlb(await shapeScriptToGlb(slope), false);
    return { models: new Map([["model.glb", model]]) };
  };
  const course =
    'model "model.glb" {\n name "Course"\n position 10 1 2\n size 2\n}';
  const over = 'grass {\n type green\n count 0\n target "Course"\n}';

  it("cannot name a model of the scene, from any kind of definition", async () => {
    const options = await models();
    for (const [kind, hold] of Object.entries(HELD)) {
      assert.throws(
        () => draw(course + "\n" + hold(over) + "Turf", options),
        /grass target needs a unique earlier root model named Course: inside a definition/,
        kind,
      );
      // (Nor one of another definition, or of the one that placed it.)
      assert.throws(
        () =>
          draw(
            `define Land {\n ${course}\n}\nLand\n` + hold(over) + "Turf",
            options,
          ),
        /grass target/,
        kind,
      );
    }
    assert.throws(
      () =>
        draw(
          HELD.define(over) + `define Land {\n ${course}\n Turf\n}\nLand`,
          options,
        ),
      /grass target/,
    );
  });

  it("names a model of its own body, and the scene cannot name that one", async () => {
    const options = await models();
    const top = draw(course + "\n" + over, options);
    const held = draw(`define Land {\n ${course}\n ${over}\n}\nLand`, options);
    same(held, top);
    // Placed, the model and its turf move together.
    const moved = draw(
      `define Land {\n ${course}\n ${over}\n}\nLand {\n position 0 5 0\n}`,
      options,
    );
    const boxes = meshes(moved).map((m) => new THREE.Box3().setFromObject(m));
    assert.equal(boxes.length, 2);
    for (const box of boxes) {
      assert.ok(box.min.distanceTo(new THREE.Vector3(10, 6, 2)) < 1e-4);
      assert.ok(box.max.distanceTo(new THREE.Vector3(18, 12, 10)) < 1e-4);
    }
    assert.throws(
      () => draw(`define Land {\n ${course}\n}\nLand\n` + over, options),
      /grass target needs a unique earlier root model named Course$/,
    );
    // The scene's own are as they were, after a definition was placed.
    const after = draw(
      course + "\ndefine Box {\n cube\n}\nBox\n" + over,
      options,
    );
    same(
      after.children[2] as THREE.Object3D,
      top.children[1] as THREE.Object3D,
    );
  });
});

describe("terrain in a definition", () => {
  const grid = {
    height: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
    surface: [3, 2, 1, 1, 0, 0.5, 0, 0.5],
    size: [2, 2],
    datum: 10,
  };
  const survey = () =>
    new Survey(
      new Float32Array([10, 12, 14, 16]),
      new Uint8Array([0, 1, 2, 3, 4, 5]),
      grid,
    );
  const options = () => ({ models: new Map([["terrain.zip", survey()]]) });
  const terrain =
    'terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n surface 2 firstcut\n}';

  it("was refused, and draws the scene's survey as at the root", () => {
    const top = draw(AT_ROOT + terrain, options());
    for (const [kind, hold] of Object.entries(HELD)) {
      const used: string[] = [];
      const scene = draw(hold(terrain) + `Turf {\n ${PLACED}\n}`, {
        ...options(),
        onModelUsed: (name) => used.push(name),
      });
      assert.deepEqual(used, ["terrain.zip"], kind);
      const [a, b] = [meshes(scene), meshes(top)];
      assert.ok(a.length > 0 && a.length === b.length, kind);
      a.forEach((mesh, i) => {
        const other = b[i] as THREE.Mesh;
        assert.deepEqual(
          mesh.matrixWorld.toArray(),
          other.matrixWorld.toArray(),
        );
        assert.deepEqual(
          [...mesh.geometry.getAttribute("position").array],
          [...other.geometry.getAttribute("position").array],
        );
        const [m, n] = [mesh, other].map(
          (each) => each.material as THREE.ShaderMaterial,
        ) as [THREE.ShaderMaterial, THREE.ShaderMaterial];
        assert.equal(m.type, n.type);
        assert.equal(m.vertexShader, n.vertexShader);
        assert.equal(m.fragmentShader, n.fragmentShader);
      });
      // Its detail still follows the eye.
      const tile = a[0] as THREE.Mesh;
      const coarse = tile.geometry.getAttribute("position").count;
      const lod = surveyLOD(scene);
      lod(tile.getWorldPosition(new THREE.Vector3()));
      assert.ok(tile.geometry.getAttribute("position").count > coarse, kind);
    }
  });

  it("is one a scene, wherever it is written", () => {
    const define = HELD["a pinned import"](terrain);
    for (const script of [
      define + "Turf\nTurf",
      define + "Turf\n" + terrain,
      terrain + "\n" + define + "Turf",
      `define Twice {\n ${terrain}\n ${terrain}\n}\nTwice`,
    ])
      assert.throws(() => draw(script, options()), /one terrain/, script);
  });

  it("needs the ZIP, and is refused below a definition's own lines", () => {
    const define = HELD.define(terrain);
    assert.throws(() => draw(define + "Turf"), /upload_model/);
    for (const script of [
      `group {\n ${terrain}\n}`,
      define + "group {\n Turf\n}",
      define + "for i in 1 to 1 {\n Turf\n}",
      define +
        "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n Turf\n}",
      define + "union {\n Turf\n}",
      `define Turf {\n group {\n ${terrain}\n }\n}\nTurf`,
      define +
        'Turf {\n decal {\n texture "texture.png"\n position 0 1 0\n size 1 1\n }\n}',
    ])
      assert.throws(
        () => draw(script, options()),
        /one terrain at the root|no decal/,
        script,
      );
  });

  it("stands with a part's turf in one definition", () => {
    const scene = draw(
      HELD["export define"](terrain + "\n " + PATCH("5")) +
        "Turf {\n position 0 3 0\n}",
      options(),
    );
    assert.equal(scene.children.length, 1);
    assert.equal(scene.children[0]?.children.length, 2);
  });
});

describe("loadTerrainZip", () => {
  const registration = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
  const files = {
    "terrain.json": new TextEncoder().encode(
      JSON.stringify({
        size: [2, 2],
        height: registration,
        surface: registration,
        datum: 0,
      }),
    ),
    "height.f32": new Uint8Array(new Float32Array([0, 1, 2, 3]).buffer),
    "surface.u8": new Uint8Array([3, 4, 5, 6]),
  };

  it("is the package's, and reads a survey at once", () => {
    assert.equal(root.loadTerrainZip, loadTerrainZip);
    for (const level of [0, 6] as const) {
      const survey = loadTerrainZip(
        zipSync(
          { ...files, "routing.jsonl": new Uint8Array([123, 125]) },
          {
            level,
          },
        ),
      );
      assert.ok(survey instanceof Survey);
      assert.deepEqual([...survey.heights], [0, 1, 2, 3]);
      assert.deepEqual([...survey.mask], [3, 4, 5, 6]);
      assert.equal(survey.elevation(1, 1), 3);
      // What a `terrain` block in a part draws.
      const scene = draw(
        'export define Course {\n terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n }\n}\nCourse',
        { models: new Map([["terrain.zip", survey]]) },
      );
      assert.ok(meshes(scene).length > 0);
    }
    // Bytes that do not start on a float's boundary.
    const zip = zipSync(files, { level: 0 });
    const shifted = new Uint8Array(zip.length + 1);
    shifted.set(zip, 1);
    assert.deepEqual(
      [...loadTerrainZip(shifted.subarray(1)).heights],
      [0, 1, 2, 3],
    );
  });

  it("refuses what is not such an archive, each for its reason", () => {
    const bytes = zipSync(files);
    assert.throws(() => loadTerrainZip(bytes.slice(0, -1)), /ZIP directory/);
    assert.throws(() => loadTerrainZip(new Uint8Array(4)), /ZIP directory/);
    assert.throws(
      () => loadTerrainZip(new Uint8Array(12_000_001)),
      /exceeds 12 MB/,
    );
    assert.throws(
      () =>
        loadTerrainZip(zipSync({ ...files, "extra.txt": files["surface.u8"] })),
      /Unexpected/,
    );
    const damaged = zipSync(files, { level: 0 });
    damaged[30 + "terrain.json".length] = 0;
    assert.throws(() => loadTerrainZip(damaged), /Damaged/);
    const { "surface.u8": _mask, ...unmasked } = files;
    assert.throws(() => loadTerrainZip(zipSync(unmasked)), /Expected height/);
    assert.throws(
      () =>
        loadTerrainZip(
          zipSync({ ...files, "height.f32": new Uint8Array([1, 2, 3]) }),
        ),
      /Expected height/,
    );
    const { "terrain.json": _grid, ...bare } = files;
    assert.throws(
      () =>
        loadTerrainZip(
          zipSync({ ...bare, "README.txt": new Uint8Array([104, 105]) }),
        ),
      /Missing terrain\.json/,
    );
    assert.throws(
      () =>
        loadTerrainZip(
          zipSync({ ...files, "surface.u8": new Uint8Array([1, 2, 3]) }),
        ),
      /Invalid terrain grid/,
    );
  });

  it("still reads the original Kukio archive, registered by its README", () => {
    const readme = [
      "height.f32: 1400 x 1880, column 110.5+1.822*u-0.032*v, row 58.5+0.032*u+1.822*v",
      "surface.u8: 2864 x 3984, column 4*u, row 4*v",
      "0<=u<=704, 0<=v<=996",
      "world: (u-352)*hypot(1.822,0.032), height-120, (v-498)*hypot(1.822,0.032)",
    ].join("\n");
    const heights = new Float32Array(1400 * 1880).fill(120);
    heights[940 * 1400 + 700] = 150;
    const survey = loadTerrainZip(
      zipSync(
        {
          "README.txt": new TextEncoder().encode(readme),
          "height.f32": new Uint8Array(heights.buffer),
          "surface.u8": new Uint8Array(2864 * 3984).fill(3),
        },
        { level: 1 },
      ),
    );
    const k = Math.hypot(1.822, 0.032);
    assert.deepEqual(survey.grid.size, [704 * k, 996 * k]);
    assert.equal(survey.grid.datum, 120);
    assert.deepEqual(survey.grid.height.slice(0, 2), [1400, 1880]);
    assert.deepEqual(survey.grid.surface.slice(0, 2), [2864, 3984]);
    assert.equal(survey.surface(0, 0), 3);
    assert.equal(survey.elevation(-600, -800), 0);
    // The raised sample is where the README's affine puts it.
    const column = 700 - (110.5 + 1.822 * 352 - 0.032 * 498),
      row = 940 - (58.5 + 0.032 * 352 + 1.822 * 498);
    const at = survey.elevation(
      (1.822 * column + 0.032 * row) / k,
      (1.822 * row - 0.032 * column) / k,
    );
    assert.ok(Math.abs(at - 30) < 0.01, String(at));
  });
});

it("says so in the tool definition", () => {
  assert.match(
    TOOL_DEFINITION.parameters.properties.script.description,
    /grass and terrain may also stand directly in a definition placed at the root/,
  );
});
