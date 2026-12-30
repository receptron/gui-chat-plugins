// `mulmo3d render --pass` and `mulmo3d inspect` (src/cli/passes, passData):
// what the command line takes and writes, with a stand-in for the browser,
// and what is worked out without one: the shader a material is given, the
// objects of a model, what a buffer of ids says of them, a depth as grey
// levels, and the 16-bit PNG it is written as. The drawing itself is tried
// in a real browser by scripts/verify-passes.mjs.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import { UsageError, parseArgs } from "../src/cli/args";
import type { FrameViews } from "../src/cli/frames";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import {
  PASSES,
  depthLevels,
  idColor,
  idOfColor,
  idPicture,
  inspectionOf,
  type ObjectEntry,
} from "../src/cli/passData";
import { objectsOf, passFragment } from "../src/cli/passes";
import { encodeGray16Png } from "../src/export/png";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const SCENE = `cube {
name "crate"
}
sphere {
position 3 0 0
}`;

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-passes-"));
  writeFileSync(path.join(dir, "scene.shape"), SCENE);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Call = [string, ...unknown[]];
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** A page that says what it was asked: a picture, a pass, an inspection. */
const fakeFrames =
  (calls: Call[] = []): WithFrames =>
  async (options, use) => {
    const views: FrameViews = {
      async pass(time, pass, range) {
        calls.push(["pass", time, pass, range]);
        return {
          png: text(`${pass} ${time}`),
          ...(pass === "depth"
            ? { depth: range ? [range[0], range[1]] : [2.5, 7.25] }
            : {}),
        };
      },
      async inspect(time) {
        calls.push(["inspect", time]);
        const entries: ObjectEntry[] = [
          { id: 1, name: "crate", parent: null, drawables: 1 },
          { id: 2, name: "lid", parent: 1, drawables: 1 },
          { id: 3, name: "ghost", parent: null, drawables: 0 },
        ];
        // 4 x 2: the crate in the left half of the top row.
        const ids = [1, 1, 0, 0, 0, 0, 0, 0];
        return inspectionOf(entries, ids, 4, 2, time);
      },
    };
    await use(async (time) => {
      calls.push(["frame", time, options.width, options.height]);
      return text(`png ${time}`);
    }, views);
  };

async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (said) => (out += said),
    stderr: (said) => (err += said),
    frames: fakeFrames(),
    spawn: () => {
      throw new Error("a process was started");
    },
    ...deps,
  });
  return { code, out, err };
}

const read = (name: string): string =>
  readFileSync(path.join(dir, name), "utf8");

describe("mulmo3d render --pass", () => {
  it("takes each pass, and nothing else", () => {
    for (const pass of PASSES) {
      const options = parseArgs([
        "render",
        "a.shape",
        "--pass",
        pass,
        "-o",
        "a.png",
      ]);
      assert.equal(options !== "help" && options.pass, pass);
    }
    const plain = parseArgs(["render", "a.shape", "-o", "a.png"]);
    assert.equal(plain !== "help" && plain.pass, undefined);
    const refused: [string[], RegExp][] = [
      [
        ["render", "a.shape", "--pass", "albedo", "-o", "a.png"],
        /unknown --pass "albedo" \(one of depth, normals, object-id, shadows, lighting\)/,
      ],
      [
        ["movie", "a.shape", "--pass", "depth", "-o", "a.mp4"],
        /movie takes no --pass/,
      ],
      [
        ["render", "a.shape", "--depth-range", "1,2", "-o", "a.png"],
        /goes with --pass depth/,
      ],
      [
        [
          "render",
          "a.shape",
          "--pass",
          "normals",
          "--depth-range",
          "1,2",
          "-o",
          "a.png",
        ],
        /goes with --pass depth/,
      ],
      [
        [
          "render",
          "a.shape",
          "--pass",
          "depth",
          "--depth-range",
          "5,2",
          "-o",
          "a.png",
        ],
        /the nearer first/,
      ],
      [
        [
          "render",
          "a.shape",
          "--pass",
          "depth",
          "--depth-range",
          "5",
          "-o",
          "a.png",
        ],
        /two depths/,
      ],
      [
        [
          "render",
          "a.shape",
          "--pass",
          "depth",
          "--depth-range",
          "1,2,3",
          "-o",
          "a.png",
        ],
        /two depths/,
      ],
      [
        [
          "render",
          "a.shape",
          "--pass",
          "depth",
          "--depth-range",
          "a,2",
          "-o",
          "a.png",
        ],
        /takes a number/,
      ],
    ];
    for (const [argv, message] of refused)
      assert.throws(
        () => parseArgs(argv),
        (error) => {
          assert.ok(error instanceof UsageError, argv.join(" "));
          assert.match(error.message, message);
          return true;
        },
      );
  });

  it("writes the pass in place of the picture, at the time asked", async () => {
    const calls: Call[] = [];
    const { code, out } = await cli(
      [
        "render",
        "scene.shape",
        "--pass",
        "normals",
        "--time",
        "0.5",
        "-o",
        "n.png",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 0);
    assert.equal(out, "n.png\n");
    assert.equal(read("n.png"), "normals 0.5");
    assert.deepEqual(calls, [["pass", 0.5, "normals", undefined]]);
  });

  it("says the depths a depth pass is between, a frame a line", async () => {
    const calls: Call[] = [];
    const one = await cli(
      ["render", "scene.shape", "--pass", "depth", "-o", "d.png"],
      { frames: fakeFrames(calls) },
    );
    assert.equal(one.out, "d.png\tdepth 2.5..7.25\n");
    const many = await cli(
      [
        "render",
        "scene.shape",
        "--pass",
        "depth",
        "--depth-range",
        "2,10",
        "--times",
        "0,1",
        "-o",
        "d",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(many.code, 0);
    assert.equal(
      many.out,
      `${path.join("d", "frame-0001.png")}\t0\tdepth 2..10\n${path.join("d", "frame-0002.png")}\t1\tdepth 2..10\n`,
    );
    assert.equal(read(path.join("d", "frame-0002.png")), "depth 1");
    assert.deepEqual(calls, [
      ["pass", 0, "depth", undefined],
      ["pass", 0, "depth", [2, 10]],
      ["pass", 1, "depth", [2, 10]],
    ]);
  });

  it("draws the picture, and no pass, where none is asked for", async () => {
    const calls: Call[] = [];
    await cli(["render", "scene.shape", "-o", "f.png"], {
      frames: fakeFrames(calls),
    });
    assert.equal(read("f.png"), "png 0");
    assert.deepEqual(calls, [["frame", 0, 1280, 720]]);
  });

  it("never writes over a file, and says so where a page has no passes", async () => {
    writeFileSync(path.join(dir, "n.png"), "mine");
    const kept = await cli([
      "render",
      "scene.shape",
      "--pass",
      "normals",
      "-o",
      "n.png",
    ]);
    assert.equal(kept.code, 1);
    assert.match(kept.err, /already exists/);
    assert.equal(read("n.png"), "mine");
    const plain = await cli(
      ["render", "scene.shape", "--pass", "normals", "-o", "m.png"],
      { frames: async (_options, use) => use(async () => text("png")) },
    );
    assert.equal(plain.code, 1);
    assert.match(plain.err, /no passes/);
    assert.ok(!existsSync(path.join(dir, "m.png")));
  });
});

describe("mulmo3d inspect", () => {
  it("answers every object as JSON, the unseen too", async () => {
    const calls: Call[] = [];
    const { code, out } = await cli(
      [
        "inspect",
        "scene.shape",
        "--time",
        "0",
        "--json",
        "--width",
        "64",
        "--height",
        "32",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 0);
    assert.deepEqual(calls, [["inspect", 0]]);
    assert.deepEqual(JSON.parse(out), {
      file: "scene.shape",
      checks: [],
      time: 0,
      width: 4,
      height: 2,
      background: 6,
      objects: [
        {
          id: 1,
          name: "crate",
          parent: null,
          drawables: 1,
          color: "#3779b1",
          pixels: 2,
          coverage: 0.25,
          visible: true,
          bbox: { x: 0, y: 0, width: 2, height: 1 },
        },
        {
          id: 2,
          name: "lid",
          parent: 1,
          drawables: 1,
          color: "#6ef362",
          pixels: 0,
          coverage: 0,
          visible: false,
          bbox: null,
        },
        {
          id: 3,
          name: "ghost",
          parent: null,
          drawables: 0,
          color: "#a66d13",
          pixels: 0,
          coverage: 0,
          visible: false,
          bbox: null,
        },
      ],
    });
  });

  it("answers a table, and takes a time", async () => {
    const calls: Call[] = [];
    const { code, out } = await cli(
      ["inspect", "scene.shape", "--time", "1.5"],
      {
        frames: fakeFrames(calls),
      },
    );
    assert.equal(code, 0);
    assert.deepEqual(calls, [["inspect", 1.5]]);
    assert.deepEqual(out.split("\n"), [
      "scene.shape at 1.5 s, 4x2: 1 of 3 objects seen, 75.00% empty",
      "id\tcolor\tpixels\tshare\tbox (x y width height)\tname",
      "1\t#3779b1\t2\t25.00%\t0 0 2 1\tcrate",
      "2\t#6ef362\t0\t0.00%\thidden\tlid",
      "3\t#a66d13\t0\t0.00%\tnot drawn\tghost",
      "",
    ]);
  });

  it("refuses what it does not take, and a script that does not build", async () => {
    assert.throws(() => parseArgs(["inspect"]), /needs a \.shape file/);
    assert.throws(
      () => parseArgs(["inspect", "a.shape", "-o", "a.json"]),
      /inspect takes no --output/,
    );
    assert.throws(
      () => parseArgs(["inspect", "a.shape", "--pass", "depth"]),
      /inspect takes no --pass/,
    );
    writeFileSync(path.join(dir, "bad.shape"), "cube {\n");
    const { code, err } = await cli(["inspect", "bad.shape"], {
      frames: async () => {
        throw new Error("a browser was asked for");
      },
    });
    assert.equal(code, 1);
    assert.match(err, /bad\.shape/);
  });
});

describe("the colour of an id", () => {
  it("is one id's only, and 0 is black", () => {
    assert.equal(idColor(0), 0);
    const seen = new Set<number>();
    for (let id = 0; id < 5000; id++) {
      const color = idColor(id);
      assert.ok(color >= 0 && color <= 0xffffff);
      assert.equal(idOfColor(color), id);
      seen.add(color);
    }
    assert.equal(seen.size, 5000);
    assert.equal(idOfColor(idColor(0xffffff)), 0xffffff);
    assert.deepEqual(
      [...idPicture([0, 1])],
      [0, 0, 0, 255, 0x37, 0x79, 0xb1, 255],
    );
  });
});

describe("what a buffer of ids says", () => {
  it("counts each object's pixels and boxes them", () => {
    const entries: ObjectEntry[] = [
      { id: 1, name: "a", parent: null, drawables: 1 },
      { id: 2, name: "b", parent: 1, drawables: 2 },
      { id: 3, name: null, parent: null, drawables: 1 },
    ];
    // 5 x 3. (9 is an id nobody has: counted as nothing.)
    const ids = [0, 1, 1, 0, 2, 0, 1, 0, 0, 2, 9, 0, 0, 1, 2];
    const seen = inspectionOf(entries, ids, 5, 3, 0.5);
    assert.equal(seen.background, 8);
    assert.deepEqual(
      seen.objects.map((object) => [
        object.pixels,
        object.bbox,
        object.visible,
      ]),
      [
        [4, { x: 1, y: 0, width: 3, height: 3 }, true],
        [3, { x: 4, y: 0, width: 1, height: 3 }, true],
        [0, null, false],
      ],
    );
    assert.equal(seen.objects[0]?.coverage, 4 / 15);
    assert.equal(seen.objects[1]?.parent, 1);
  });
});

describe("a depth as grey levels", () => {
  it("spreads a frame between its nearest and farthest, nearer the brighter", () => {
    const { levels, near, far } = depthLevels([0, 2, 4, 6]);
    assert.deepEqual([near, far], [2, 6]);
    assert.deepEqual([...levels], [0, 65535, 32768, 1]);
    // The depth is the level's again, to a step of the range.
    const back = (level: number): number =>
      far - ((level - 1) / 65534) * (far - near);
    assert.ok(Math.abs(back(levels[2] as number) - 4) < 4 / 65534);
  });

  it("keeps to a range it is given, and 0 for nothing alone", () => {
    const { levels, near, far } = depthLevels([0, 1, 4, 5, 12], [2, 10]);
    assert.deepEqual([near, far], [2, 10]);
    assert.deepEqual([...levels], [0, 65535, 49152, 40960, 1]);
    assert.deepEqual(depthLevels([0, 0]), {
      levels: new Uint16Array(2),
      near: 0,
      far: 0,
    });
    assert.deepEqual([...depthLevels([3, 3, 0]).levels], [65535, 65535, 0]);
  });

  it("is written as a PNG of 16 bits", async () => {
    const values = Uint16Array.from([0, 1, 258, 65535, 4660, 7]);
    const png = await encodeGray16Png(values, 3, 2);
    const view = new DataView(png.buffer);
    assert.deepEqual(
      [view.getUint32(16), view.getUint32(20), png[24], png[25]],
      [3, 2, 16, 0],
    );
    const length = view.getUint32(33);
    assert.equal(String.fromCharCode(...png.subarray(37, 41)), "IDAT");
    const raw = inflateSync(png.subarray(41, 41 + length));
    // A row: its filter (none), then each value, the high byte first.
    assert.deepEqual(
      [...raw],
      [0, 0, 0, 0, 1, 1, 2, 0, 255, 255, 0x12, 0x34, 0, 7],
    );
  });
});

describe("the objects of a model", () => {
  it("are what the script named, in its order, and the rest as one", () => {
    const model = astToThreeJS(parseShapeScript(SCENE), {});
    const { entries, owner } = objectsOf(model);
    assert.deepEqual(entries, [
      { id: 1, name: "crate", parent: null, drawables: 1 },
      { id: 2, name: null, parent: null, drawables: 1 },
    ]);
    assert.equal(owner.size, 2);
  });

  it("gives a mesh to the nearest name above it, and none to what is off", () => {
    const mesh = (name = ""): THREE.Mesh => {
      const made = new THREE.Mesh();
      made.name = name;
      return made;
    };
    const root = new THREE.Group();
    const car = new THREE.Group();
    car.name = "car";
    const body = mesh();
    const wheel = mesh("wheel");
    const cap = mesh();
    wheel.add(cap);
    const off = new THREE.Group();
    off.name = "spare";
    off.visible = false;
    const tyre = mesh("tyre");
    off.add(tyre);
    car.add(body, wheel, off);
    root.add(car, new THREE.Points());
    const { entries, owner } = objectsOf(root);
    assert.deepEqual(entries, [
      { id: 1, name: "car", parent: null, drawables: 1 },
      { id: 2, name: "wheel", parent: 1, drawables: 2 },
      { id: 3, name: "spare", parent: 1, drawables: 0 },
      { id: 4, name: "tyre", parent: 3, drawables: 0 },
      { id: 5, name: null, parent: null, drawables: 1 },
    ]);
    assert.deepEqual(
      [owner.get(body), owner.get(wheel), owner.get(cap), owner.get(tyre)],
      [1, 2, 2, undefined],
    );
  });
});

describe("a material's shader with the passes", () => {
  const { fragmentShader: standard } = THREE.ShaderLib.standard;
  const { fragmentShader: basic } = THREE.ShaderLib.basic;
  const { fragmentShader: catcher } = THREE.ShaderLib.shadow;

  it("keeps the material's own main, and writes after it", () => {
    const made = passFragment(standard) ?? "";
    assert.equal(made.match(/void main\(\)/g)?.length, 1);
    assert.equal(made.match(/void mulmoMain\(\)/g)?.length, 1);
    assert.ok(made.indexOf("void mulmoMain()") < made.indexOf("void main()"));
    // Everything the material's main had is still there, in its order.
    const body = standard.slice(standard.indexOf("void main()") + 11);
    const kept = body.split("#include <lights_").map((part) => part.trim());
    let at = 0;
    for (const part of kept) {
      const found = made.indexOf(part.slice(0, 40), at);
      assert.ok(found >= at, part.slice(0, 40));
      at = found;
    }
  });

  it("reads a lit material's normal, whitens it, and asks for its shadow", () => {
    const made = passFragment(standard) ?? "";
    assert.match(made, /#define MULMO_LIT\n#define MULMO_SHADOW\n/);
    assert.match(
      made,
      /mulmoNormal = normal;\n#include <lights_fragment_begin>/,
    );
    assert.match(
      made,
      /if \(mulmoPass == 4\) \{ diffuseColor\.rgb = vec3\(1\.0\); metalnessFactor = 0\.0; \}\n#include <lights_physical_fragment>/,
    );
    assert.equal(made.match(/#include <shadowmask_pars_fragment>/g)?.length, 1);
    const phong = passFragment(THREE.ShaderLib.phong.fragmentShader) ?? "";
    assert.match(
      phong,
      /diffuseColor\.rgb = vec3\(1\.0\); \}\n#include <lights_phong_fragment>/,
    );
    assert.ok(!phong.includes("metalnessFactor = 0.0"));
  });

  it("gives an unlit one its face's normal and no shadow", () => {
    const made = passFragment(basic) ?? "";
    assert.ok(!made.includes("#define MULMO_LIT"));
    assert.ok(!made.includes("#define MULMO_SHADOW"));
    assert.ok(!made.includes("mulmoNormal = normal"));
    assert.ok(!made.includes("#include <shadowmask_pars_fragment>"));
  });

  it("uses the shadow a shadow-only ground already reads, once", () => {
    const made = passFragment(catcher) ?? "";
    assert.ok(made.includes("#define MULMO_SHADOW"));
    assert.equal(made.match(/#include <shadowmask_pars_fragment>/g)?.length, 1);
  });

  it("is added once, and not to a shader with no main", () => {
    assert.equal(passFragment(passFragment(basic) ?? ""), null);
    assert.equal(passFragment("uniform float a;"), null);
    assert.ok(passFragment("void main ( void ) { gl_FragColor = vec4(1.0); }"));
  });
});

describe("render with --evidence", () => {
  it("exports a portable visibility report without additional renders", async () => {
    const calls: Call[] = [];
    const args = [
      "render",
      "scene.shape",
      "--times",
      "1,0,1",
      "--evidence",
      "--preview",
      "review.html",
      "-o",
      "shots",
    ];
    const result = await cli(args, { frames: fakeFrames(calls) });
    assert.equal(result.code, 0, result.err);
    assert.equal(calls.length, 6);
    const html = read("review.html");
    assert.match(html, /data:image\/png;base64/);
    assert.match(html, /"repeat":true/);
    assert.equal(html.split('"image":').length, 4);
    const again = await cli([...args.slice(0, -1), "other"], {
      frames: fakeFrames(calls),
    });
    assert.notEqual(again.code, 0);
    assert.equal(calls.length, 6);
    assert.equal(read("review.html"), html);
    assert.throws(
      () => parseArgs(args.filter((s) => s !== "--evidence")),
      /needs --evidence/,
    );
  });

  it("pairs each image and inspection at the requested time, including reverse seeks", async () => {
    const calls: Call[] = [];
    const result = await cli(
      ["render", "scene.shape", "--times", "1,0", "--evidence", "-o", "frames"],
      { frames: fakeFrames(calls) },
    );
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(
      calls.map((c) => c.slice(0, 2)),
      [
        ["frame", 1],
        ["inspect", 1],
        ["frame", 0],
        ["inspect", 0],
      ],
    );
    const frame = JSON.parse(read("frames/frame-0002.json"));
    assert.equal(frame.image, "frame-0002.png");
    assert.equal(frame.previous.image, "frame-0001.png");
    assert.equal(frame.time, 0);
    assert.equal(frame.objects[0].pixels, 2);
    assert.match(frame.pngSha256, /^[0-9a-f]{64}$/);
  });

  it("refuses existing metadata before rendering or writing any PNG", async () => {
    writeFileSync(path.join(dir, "frame.json"), "original");
    const calls: Call[] = [];
    const result = await cli(
      ["render", "scene.shape", "--evidence", "-o", "frame.png"],
      { frames: fakeFrames(calls) },
    );
    assert.notEqual(result.code, 0);
    assert.equal(read("frame.json"), "original");
    assert.deepEqual(calls, []);
    assert.ok(!existsSync(path.join(dir, "frame.png")));
  });

  it("rejects modes without a matching ID pass", () => {
    const gpu = parseArgs([
      "render",
      "scene.shape",
      "--backend",
      "webgpu",
      "--evidence",
      "-o",
      "frame.png",
    ]);
    assert.ok(gpu !== "help");
    assert.equal(gpu.evidence, true);
    for (const flags of [
      ["--pass", "depth"],
      ["--supersample", "2"],
    ])
      assert.throws(
        () =>
          parseArgs([
            "render",
            "scene.shape",
            "--evidence",
            "-o",
            "frame.png",
            ...flags,
          ]),
        /evidence/,
      );
  });
});
