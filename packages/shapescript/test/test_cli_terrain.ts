// `mulmo3d` and a terrain: the ZIP an imported terrain part brings (fetched
// with it, kept with it, read from the cache with it) and the one `--terrain`
// names, each reaching the checks in Node and the page that draws.
//
// The catalog is a stand-in and so, but for the last test, is the loader:
// here a "ZIP" is `PK` and a JSON of the survey's numbers. Nothing is asked
// of a network and no browser is started.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { crc32 } from "node:zlib";
import { UsageError, parseArgs } from "../src/cli/args";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import type { Spawn } from "../src/cli/movie";
import {
  MOST_TERRAIN_BYTES,
  PARTS_URL,
  cacheFile,
  terrainFile,
  type Fetch,
  type TerrainLoader,
} from "../src/cli/parts";
import { Survey } from "../src/shapescript/survey";

const REF = "alice/course@1.0";
const OTHER = "bob/links@2.0";
const TERRAIN = `terrain {
 heightMap "height.f32"
 surfaceMap "surface.u8"
}`;
const GRID = {
  height: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
  surface: [3, 2, 1, 1, 0, 0.5, 0, 0.5],
  size: [2, 2],
  datum: 10,
};
const HEIGHTS = [10, 12, 14, 16];
const MASK = [0, 1, 2, 3, 4, 5];

/** A stand-in ZIP: told from any other bytes by its heights. */
const fakeZip = (heights: number[] = HEIGHTS): Uint8Array =>
  new TextEncoder().encode(
    `PK${JSON.stringify({ grid: GRID, heights, mask: MASK })}`,
  );
const ZIP = fakeZip();
const ZIP_TEXT = Buffer.from(ZIP).toString("latin1");
const ZIP_BASE64 = Buffer.from(ZIP).toString("base64");

/** Reads a stand-in ZIP, as `loadTerrainZip` reads a real one: the survey,
 *  or it throws. */
function fakeLoader(loaded: Uint8Array[] = []): TerrainLoader {
  return (bytes) => {
    loaded.push(bytes);
    let given: { grid: typeof GRID; heights: number[]; mask: number[] };
    try {
      given = JSON.parse(Buffer.from(bytes.subarray(2)).toString("utf8"));
    } catch {
      throw new Error("Invalid terrain ZIP directory");
    }
    return new Survey(
      new Float32Array(given.heights),
      new Uint8Array(given.mask),
      given.grid,
    );
  };
}

const part = (ref: string, more: Record<string, unknown> = {}): object => ({
  ref,
  name: "Course",
  kind: "shape",
  category: "nature",
  tags: ["golf"],
  author: ref.split("/")[0],
  license: "CC-BY-4.0",
  workId: "w1",
  usage: `import "${ref}" as Course\nCourse`,
  block: `{\n${TERRAIN}\n}`,
  terrain: true,
  ...more,
});

interface Asked {
  url: string;
  accept: string;
}

/** The catalog: a part's JSON for `ref`, its ZIP for `asset=terrain`. */
function catalog(
  given: {
    parts?: Record<string, object>;
    zips?: Record<string, Uint8Array | Response>;
  } = {},
): { fetch: Fetch; asked: Asked[] } {
  const parts = given.parts ?? { [REF]: part(REF) };
  const zips = given.zips ?? { [REF]: ZIP };
  const asked: Asked[] = [];
  const fetch: Fetch = async (url, init) => {
    assert.ok(url.startsWith(`${PARTS_URL}?`), url);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.ok(init.signal);
    asked.push({
      url,
      accept: (init.headers as Record<string, string>).accept ?? "",
    });
    const query = new URL(url).searchParams;
    const ref = query.get("ref") ?? "";
    if (query.get("asset") === "terrain") {
      const zip = zips[ref];
      if (zip instanceof Response) return zip;
      return zip
        ? new Response(new Uint8Array(zip), {
            status: 200,
            headers: { "content-type": "application/zip" },
          })
        : Response.json({ error: "no terrain" }, { status: 404 });
    }
    assert.equal(query.get("asset"), null);
    return parts[ref]
      ? Response.json(parts[ref])
      : Response.json({ error: "no such part" }, { status: 404 });
  };
  return { fetch, asked };
}

const noFetch: Fetch = async () => {
  throw new Error("the network was asked");
};
const noFrames: WithFrames = async () => {
  throw new Error("a browser was asked for");
};
const noSpawn: Spawn = () => {
  throw new Error("a process was started");
};

let dir = "";
let cache = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-terrain-"));
  cache = path.join(dir, "cache");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const file = (name: string, content: string | Uint8Array): string => {
  writeFileSync(path.join(dir, name), content);
  return name;
};

/** Runs a line with the stand-in loader, or (`real`) with the engine's. */
async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
  real = false,
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
    frames: noFrames,
    spawn: noSpawn,
    fetch: noFetch,
    env: { MULMO3D_CACHE_DIR: cache },
    ...(real ? {} : { terrain: fakeLoader() }),
    ...deps,
  });
  return { code, out, err };
}

const cached = (ref = REF): { json: string; zip: string } => {
  const json = cacheFile(cache, ref);
  return { json, zip: terrainFile(json) };
};

/** Every file under the cache, by its name. */
const cachedNames = (): string[] =>
  existsSync(cache)
    ? (readdirSync(cache, { recursive: true }) as string[])
        .map((name) => path.basename(name))
        .filter((name) => name.includes("."))
        .sort()
    : [];

/** Nothing that was printed holds the ZIP: as it is, or as base64. */
function assertNoZip(...printed: string[]): void {
  for (const text of printed) {
    assert.ok(!text.includes(ZIP_TEXT), "the ZIP's bytes were printed");
    assert.ok(!text.includes(ZIP_BASE64), "the ZIP was printed as base64");
    assert.ok(!text.includes('"heights"'), "the survey was printed");
  }
}

describe("mulmo3d fetch: a terrain part", () => {
  it("asks for the part, then its ZIP at the same address, and keeps both", async () => {
    const { fetch, asked } = catalog();
    const loaded: Uint8Array[] = [];
    const { code, out, err } = await cli(["fetch", REF], {
      fetch,
      terrain: fakeLoader(loaded),
    });
    assert.equal(code, 0, err);
    assert.deepEqual(asked, [
      {
        url: `${PARTS_URL}?ref=${encodeURIComponent(REF)}`,
        accept: "application/json",
      },
      {
        url: `${PARTS_URL}?ref=${encodeURIComponent(REF)}&asset=terrain`,
        accept: "application/zip",
      },
    ]);
    // Read before it is kept: what is cached is a ZIP the loader took.
    assert.equal(loaded.length, 1);
    assert.deepEqual([...(loaded[0] as Uint8Array)], [...ZIP]);
    const { json, zip } = cached();
    assert.deepEqual([...readFileSync(zip)], [...ZIP]);
    const kept = JSON.parse(readFileSync(json, "utf8"));
    assert.equal(kept.terrain, true);
    assert.equal(kept.terrainZip.bytes, ZIP.length);
    assert.match(kept.terrainZip.sha256, /^[0-9a-f]{64}$/);
    // The part's file names the ZIP: it does not hold it.
    assert.ok(readFileSync(json).length < 2000);
    assert.deepEqual(cachedNames(), [
      "course@1.0.json",
      "course@1.0.terrain.zip",
    ]);
    assert.match(out, new RegExp(`terrain\\.zip ${ZIP.length} bytes`));
    assertNoZip(out, err);
  });

  it("says a terrain as its length and its file in --json, never its bytes", async () => {
    const { fetch } = catalog();
    const { code, out, err } = await cli(["fetch", REF, "--json"], { fetch });
    assert.equal(code, 0, err);
    const said = JSON.parse(out);
    assert.deepEqual(said.terrain, {
      bytes: ZIP.length,
      file: cached().zip,
    });
    assert.equal(said.terrainZip, undefined);
    assert.equal(said.cached, false);
    assertNoZip(out, err);
  });

  it("reads both from the cache after that, with no network and offline", async () => {
    await cli(["fetch", REF], catalog());
    for (const more of [[], ["--offline"]]) {
      const loaded: Uint8Array[] = [];
      const { code, out, err } = await cli(["fetch", REF, "--json", ...more], {
        terrain: fakeLoader(loaded),
      });
      assert.equal(code, 0, err);
      const said = JSON.parse(out);
      assert.equal(said.cached, true);
      assert.deepEqual(said.terrain, { bytes: ZIP.length, file: cached().zip });
      // The cached ZIP is read by the loader too: a cache is a file somebody
      // else may have written.
      assert.equal(loaded.length, 1);
    }
  });

  it("says so offline when the part or its ZIP is not cached, and asks nothing", async () => {
    const none = await cli(["fetch", REF, "--offline"]);
    assert.equal(none.code, 1);
    assert.match(none.err, /--offline: alice\/course@1\.0 is not cached/);

    await cli(["fetch", REF], catalog());
    rmSync(cached().zip);
    const half = await cli(["fetch", REF, "--offline"]);
    assert.equal(half.code, 1);
    assert.match(half.err, /--offline: the cached .* cannot be used/);
    assert.match(half.err, /its terrain ZIP is not cached/);
    assert.equal(half.out, "");
  });

  it("does not use a cached ZIP that is not the one the part was kept with", async () => {
    await cli(["fetch", REF], catalog());
    const { zip } = cached();
    // Another ZIP, as good as the first and as long: only its hash differs.
    const other = fakeZip([10, 12, 14, 17]);
    assert.equal(other.length, ZIP.length);
    writeFileSync(zip, other);
    const offline = await cli(["fetch", REF, "--offline"]);
    assert.equal(offline.code, 1);
    assert.match(offline.err, /not the one it was cached with/);

    writeFileSync(zip, ZIP.subarray(0, ZIP.length - 1));
    const short = await cli(["fetch", REF, "--offline"]);
    assert.equal(short.code, 1);
    assert.match(short.err, /not the one it was cached with/);

    // With a network, both are fetched again and the pair is whole again.
    const { fetch, asked } = catalog();
    const again = await cli(["fetch", REF, "--json"], { fetch });
    assert.equal(again.code, 0, again.err);
    assert.equal(asked.length, 2);
    assert.equal(JSON.parse(again.out).cached, false);
    assert.deepEqual([...readFileSync(zip)], [...ZIP]);
    assert.equal((await cli(["fetch", REF, "--offline"])).code, 0);
  });

  it("does not use a cached part that does not say which ZIP is its own", async () => {
    await cli(["fetch", REF], catalog());
    const { json } = cached();
    const { terrainZip: _seal, ...bare } = JSON.parse(
      readFileSync(json, "utf8"),
    );
    writeFileSync(json, JSON.stringify(bare));
    const { code, err } = await cli(["fetch", REF, "--offline"]);
    assert.equal(code, 1);
    assert.match(err, /does not say which terrain ZIP is its own/);
  });

  it("does not use a cached ZIP the loader refuses", async () => {
    await cli(["fetch", REF], catalog());
    const refuse: TerrainLoader = () => {
      throw new Error("Damaged terrain ZIP entry");
    };
    const { code, err } = await cli(["fetch", REF, "--offline"], {
      terrain: refuse,
    });
    assert.equal(code, 1);
    assert.match(err, /cannot be read: Damaged terrain ZIP entry/);
  });

  it("keeps nothing of a part whose ZIP is missing, not one, or refused", async () => {
    const cases: [Record<string, Uint8Array | Response>, RegExp][] = [
      [{}, /has no terrain of alice\/course@1\.0 \(404\): no terrain/],
      [
        { [REF]: new TextEncoder().encode("<html>not a zip</html>") },
        /terrain for alice\/course@1\.0 cannot be used: it is not a ZIP/,
      ],
      [
        { [REF]: new TextEncoder().encode("PK{not json") },
        /cannot be used: Invalid terrain ZIP directory/,
      ],
      [
        // A survey the engine refuses: heights that do not fill its grid.
        { [REF]: fakeZip([1, 2, 3]) },
        /cannot be used: Invalid terrain grid/,
      ],
    ];
    for (const [zips, said] of cases) {
      const { code, out, err } = await cli(["fetch", REF], catalog({ zips }));
      assert.equal(code, 1);
      assert.match(err, said);
      assert.equal(out, "");
      // Not the part without its terrain either.
      assert.deepEqual(cachedNames(), []);
    }
  });

  it("reads at most 12 MB of a ZIP, by its length or as it comes", async () => {
    assert.equal(MOST_TERRAIN_BYTES, 12_000_000);
    const loaded: Uint8Array[] = [];
    const declared = await cli(["fetch", REF], {
      ...catalog({
        zips: {
          [REF]: new Response(new Uint8Array(ZIP), {
            status: 200,
            headers: { "content-length": String(MOST_TERRAIN_BYTES + 1) },
          }),
        },
      }),
      terrain: fakeLoader(loaded),
    });
    assert.equal(declared.code, 1);
    assert.match(declared.err, /an answer of over 12000000 bytes/);

    const piece = new Uint8Array(1_000_000).fill(0x50);
    let sent = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += piece.length;
        controller.enqueue(piece);
      },
      cancel() {
        cancelled = true;
      },
    });
    const streamed = await cli(["fetch", REF], {
      ...catalog({ zips: { [REF]: new Response(endless, { status: 200 }) } }),
      terrain: fakeLoader(loaded),
    });
    assert.equal(streamed.code, 1);
    assert.match(streamed.err, /an answer of over 12000000 bytes/);
    assert.ok(cancelled);
    assert.ok(sent <= MOST_TERRAIN_BYTES + 3 * piece.length);
    assert.equal(loaded.length, 0);
    assert.deepEqual(cachedNames(), []);
  });

  it("asks for no ZIP of a part that is not a terrain", async () => {
    const plainPart = part(REF, { terrain: undefined, block: "{ cube }" });
    const { fetch, asked } = catalog({ parts: { [REF]: plainPart } });
    const { code, out, err } = await cli(["fetch", REF, "--json"], { fetch });
    assert.equal(code, 0, err);
    assert.equal(asked.length, 1);
    assert.equal(JSON.parse(out).terrain, undefined);
    assert.deepEqual(cachedNames(), ["course@1.0.json"]);
  });

  it("marks a terrain part in a search", async () => {
    const fetch: Fetch = async () =>
      Response.json({ parts: [{ ...part(REF), block: undefined }] });
    const lines = await cli(["search", "golf"], { fetch });
    assert.equal(lines.code, 0, lines.err);
    assert.match(lines.out, /CC-BY-4\.0, terrain/);
    const json = await cli(["search", "golf", "--json"], { fetch });
    assert.equal(JSON.parse(json.out).parts[0].terrain, true);
  });
});

/** Frames that keep what they were asked with. */
const fakeFrames =
  (asked: Parameters<WithFrames>[0][]): WithFrames =>
  async (options, use) => {
    asked.push(options);
    await use(async (time) => new TextEncoder().encode(`png ${time}`), {
      pass: async (time, pass) => ({
        png: new TextEncoder().encode(`${pass} ${time}`),
      }),
      inspect: async (time) => ({
        time,
        width: options.width,
        height: options.height,
        background: 0,
        objects: [],
      }),
    });
  };

/** A stand-in for ffmpeg: reads its frames and writes its last argument. */
const fakeFfmpeg: Spawn = (_command, args) => {
  const child = new EventEmitter() as ChildProcess;
  const stderr = new PassThrough();
  const stdin = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
    final(done) {
      writeFileSync(args.at(-1) as string, "movie");
      stderr.end("");
      setImmediate(() => child.emit("close", 0, null));
      done();
    },
  });
  Object.assign(child, { stdin, stderr, kill: () => true });
  return child;
};

const IMPORTING = `import "${REF}" as Course\nCourse\n`;

describe("mulmo3d: a script that imports a terrain part", () => {
  it("checks it in Node with the part's survey, fetched once", async () => {
    const { fetch, asked } = catalog();
    const shape = file("scene.shape", IMPORTING);
    const first = await cli(["check", shape, "--json"], { fetch });
    assert.equal(first.code, 0, first.out + first.err);
    const result = JSON.parse(first.out);
    assert.equal(result.ok, true);
    assert.ok(result.counts.triangles > 0);
    assert.deepEqual(result.parts, [
      { ref: REF, author: "alice", license: "CC-BY-4.0" },
    ]);
    assert.equal(asked.length, 2);
    assertNoZip(first.out, first.err);

    // From the cache after that: no network, and none with --offline.
    for (const more of [[], ["--offline"]]) {
      const again = await cli(["check", shape, "--json", ...more]);
      assert.equal(again.code, 0, again.out + again.err);
      assert.equal(
        JSON.parse(again.out).counts.triangles,
        result.counts.triangles,
      );
    }
  });

  it("says so offline before anything is built, when the ZIP is not cached", async () => {
    await cli(["fetch", REF], catalog());
    rmSync(cached().zip);
    const shape = file("scene.shape", IMPORTING);
    const { code, out, err } = await cli(["check", shape, "--offline"]);
    assert.equal(code, 1);
    assert.match(
      err,
      /--offline: the cached .* cannot be used \(its terrain ZIP is not cached\)/,
    );
    assert.equal(out, "");
  });

  it("hands the survey to the page of render, inspect, benchmark and movie", async () => {
    await cli(["fetch", REF], catalog());
    const shape = file("scene.shape", IMPORTING);
    const lines: [string[], Partial<CliDeps>][] = [
      [["render", shape, "-o", "frame.png"], {}],
      [["render", shape, "--pass", "depth", "-o", "depth.png"], {}],
      [["inspect", shape, "--json"], {}],
      [["benchmark", shape, "--json"], {}],
      [["movie", shape, "--end", "0.1", "-o", "m.mp4"], { spawn: fakeFfmpeg }],
    ];
    for (const [argv, deps] of lines) {
      const asked: Parameters<WithFrames>[0][] = [];
      const { code, out, err } = await cli([...argv, "--offline"], {
        frames: fakeFrames(asked),
        ...deps,
      });
      assert.equal(code, 0, `${argv[0]}: ${out}${err}`);
      assert.equal(asked.length, 1, argv[0]);
      const { terrain } = asked[0] as Parameters<WithFrames>[0];
      assert.ok(terrain instanceof Survey, argv[0]);
      assert.deepEqual([...terrain.heights], HEIGHTS);
      assert.deepEqual([...terrain.mask], MASK);
      assert.deepEqual(terrain.grid, GRID);
      assertNoZip(out, err);
    }
  });

  it("hands the page no terrain for a script that has none", async () => {
    const shape = file("scene.shape", "cube\n");
    const asked: Parameters<WithFrames>[0][] = [];
    const { code, err } = await cli(["render", shape, "-o", "frame.png"], {
      frames: fakeFrames(asked),
    });
    assert.equal(code, 0, err);
    assert.ok(!("terrain" in (asked[0] as object)));
  });

  it("refuses two terrain parts in one scene", async () => {
    const { fetch } = catalog({
      parts: { [REF]: part(REF), [OTHER]: part(OTHER, { name: "Links" }) },
      zips: { [REF]: ZIP, [OTHER]: ZIP },
    });
    const shape = file(
      "scene.shape",
      `import "${REF}" as Course\nimport "${OTHER}" as Links\nCourse\n`,
    );
    const { code, err } = await cli(["check", shape], { fetch });
    assert.equal(code, 1);
    assert.match(
      err,
      /Only one terrain part .* alice\/course@1\.0 and bob\/links@2\.0/,
    );
    // The same part under two names is one terrain.
    const twice = file(
      "twice.shape",
      `import "${REF}" as Course\nimport "${REF}" as Again\nCourse\n`,
    );
    assert.equal((await cli(["check", twice], { fetch })).code, 0);
  });
});

describe("mulmo3d: one part file a scene, as the servers have it", () => {
  /** A 1 × 1 PNG. */
  const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const textured = part(OTHER, {
    name: "Links",
    block: '{\n cube {\n texture "texture.png"\n }\n}',
    terrain: undefined,
    textured: true,
    texture: PNG,
  });

  it("refuses a terrain part beside a textured part, in either order", async () => {
    const { fetch } = catalog({
      parts: { [REF]: part(REF), [OTHER]: textured },
    });
    const lines = [`import "${REF}" as Course`, `import "${OTHER}" as Links`];
    for (const [name, order] of [
      ["terrain-first.shape", lines],
      ["texture-first.shape", [...lines].reverse()],
    ] as const) {
      const shape = file(name, `${order.join("\n")}\nCourse\nLinks\n`);
      const { code, out, err } = await cli(["check", shape], { fetch });
      assert.equal(code, 1, name);
      assert.match(
        err,
        /A scene uses one part file: a terrain part or a textured part, not both\./,
        name,
      );
      assertNoZip(out, err);
    }
    // Each alone is a scene still.
    const alone = file("alone.shape", `import "${OTHER}" as Links\nLinks\n`);
    const one = await cli(["check", alone], { fetch });
    assert.equal(one.code, 0, one.err);
  });

  it("refuses one part marked both, and keeps nothing of it", async () => {
    for (const more of [{ texture: PNG }, { textured: true }]) {
      const { fetch, asked } = catalog({ parts: { [REF]: part(REF, more) } });
      const shape = file("scene.shape", `import "${REF}" as Course\nCourse\n`);
      for (const argv of [
        ["check", shape],
        ["fetch", REF],
      ]) {
        const { code, err } = await cli(argv, { fetch });
        assert.equal(code, 1);
        assert.match(err, /marked both a terrain part and a textured part/);
      }
      // Refused before its ZIP is asked for.
      assert.ok(asked.every(({ url }) => !url.includes("asset=terrain")));
      assert.deepEqual(cachedNames(), []);
    }
  });
});

describe("mulmo3d --terrain", () => {
  it("is read for every command about a file, once, and for no other", () => {
    for (const line of [
      "check a.shape --terrain t.zip",
      "render a.shape --terrain=t.zip -o a.png",
      "inspect a.shape --terrain t.zip",
      "benchmark a.shape --terrain t.zip",
      "movie a.shape --terrain t.zip -o a.mp4",
      "audio a.shape --terrain t.zip -o a.wav",
    ]) {
      const options = parseArgs(line.split(" "));
      assert.equal(options !== "help" && options.terrain, "t.zip", line);
    }
    const none = parseArgs(["check", "a.shape"]);
    assert.ok(none !== "help" && !("terrain" in none));
    assert.throws(
      () =>
        parseArgs("check a.shape --terrain a.zip --terrain b.zip".split(" ")),
      UsageError,
    );
    assert.throws(
      () => parseArgs(["check", "a.shape", "--terrain"]),
      UsageError,
    );
  });

  it("is not an option of search or fetch", async () => {
    for (const argv of [
      ["fetch", REF, "--terrain", "t.zip"],
      ["search", "golf", "--terrain", "t.zip"],
    ]) {
      const { code, err } = await cli(argv);
      assert.equal(code, 2);
      assert.match(err, /unknown option --terrain/);
    }
  });

  it("gives a script's own terrain its survey, from a local ZIP, with no network", async () => {
    const shape = file("scene.shape", `${TERRAIN}\n`);
    const without = await cli(["check", shape]);
    assert.equal(without.code, 1);
    assert.match(without.err, /Supply the terrain ZIP/);

    file("course.zip", ZIP);
    const loaded: Uint8Array[] = [];
    const { code, out, err } = await cli(
      ["check", shape, "--terrain", "course.zip", "--offline", "--json"],
      { terrain: fakeLoader(loaded) },
    );
    assert.equal(code, 0, out + err);
    assert.ok(JSON.parse(out).counts.triangles > 0);
    assert.deepEqual([...(loaded[0] as Uint8Array)], [...ZIP]);
    assertNoZip(out, err);
    // Nothing is cached of a local file.
    assert.deepEqual(cachedNames(), []);
  });

  it("hands the page that survey too", async () => {
    const shape = file("scene.shape", `${TERRAIN}\n`);
    file("course.zip", ZIP);
    const lines: [string[], Partial<CliDeps>][] = [
      [["render", shape, "-o", "frame.png"], {}],
      [["inspect", shape], {}],
      [["benchmark", shape], {}],
      [["movie", shape, "--end", "0.1", "-o", "m.mp4"], { spawn: fakeFfmpeg }],
    ];
    for (const [argv, deps] of lines) {
      const asked: Parameters<WithFrames>[0][] = [];
      const { code, out, err } = await cli(
        [...argv, "--terrain", "course.zip"],
        { frames: fakeFrames(asked), ...deps },
      );
      assert.equal(code, 0, `${argv[0]}: ${out}${err}`);
      const terrain = asked[0]?.terrain;
      assert.ok(terrain instanceof Survey, argv[0]);
      assert.deepEqual([...terrain.heights], HEIGHTS);
      assertNoZip(out, err);
    }
  });

  it("says what is wrong with the file, and starts no browser", async () => {
    const shape = file("scene.shape", `${TERRAIN}\n`);
    file("not.zip", "<html>");
    file("bad.zip", "PK{");
    file("big.zip", new Uint8Array(MOST_TERRAIN_BYTES + 1));
    const cases: [string, RegExp][] = [
      ["missing.zip", /cannot read --terrain missing\.zip: .*ENOENT/],
      [".", /cannot read --terrain \.: it is not a file/],
      ["big.zip", /cannot read --terrain big\.zip: it is over 12000000 bytes/],
      ["not.zip", /--terrain not\.zip is not a terrain ZIP: it is not a ZIP/],
      [
        "bad.zip",
        /--terrain bad\.zip is not a terrain ZIP: Invalid terrain ZIP directory/,
      ],
    ];
    for (const [name, said] of cases) {
      const { code, out, err } = await cli([
        "render",
        shape,
        "--terrain",
        name,
        "-o",
        "frame.png",
      ]);
      assert.equal(code, 1, name);
      assert.match(err, said);
      assert.equal(out, "");
    }
    assert.ok(!existsSync(path.join(dir, "frame.png")));
  });

  it("is refused beside an imported terrain part, which brings its own", async () => {
    await cli(["fetch", REF], catalog());
    const shape = file("scene.shape", IMPORTING);
    file("course.zip", ZIP);
    const loaded: Uint8Array[] = [];
    const { code, out, err } = await cli(
      ["render", shape, "--terrain", "course.zip", "-o", "frame.png"],
      { terrain: fakeLoader(loaded) },
    );
    assert.equal(code, 1);
    assert.match(
      err,
      /--terrain course\.zip and the terrain of the imported alice\/course@1\.0/,
    );
    assert.equal(out, "");
    // The part's own was read from the cache; the local file was not.
    assert.equal(loaded.length, 1);

    // Beside a part that is not a terrain, it is the script's own.
    const cubePart = part(OTHER, {
      name: "Box",
      terrain: undefined,
      block: "{ cube }",
    });
    const mixed = file(
      "mixed.shape",
      `import "${OTHER}" as Box\nBox\n${TERRAIN}\n`,
    );
    const ok = await cli(
      ["check", mixed, "--terrain", "course.zip"],
      catalog({ parts: { [OTHER]: cubePart }, zips: {} }),
    );
    assert.equal(ok.code, 0, ok.out + ok.err);
  });
});

// ---------------------------------------------------------------------------
// The engine's own loader, on a ZIP made here.

/** A ZIP of stored (uncompressed) files. */
function storedZip(files: Record<string, Uint8Array>): Uint8Array {
  const locals: Buffer[] = [];
  const entries: Buffer[] = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(Buffer.byteLength(name), 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(at, 42);
    locals.push(head, Buffer.from(name), Buffer.from(data));
    entries.push(entry, Buffer.from(name));
    at += 30 + Buffer.byteLength(name) + data.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe("mulmo3d and the engine's loadTerrainZip", () => {
  it("reads a real ZIP for --terrain and for a part, and refuses a damaged one", async () => {
    const zip = storedZip({
      "height.f32": new Uint8Array(new Float32Array(HEIGHTS).buffer),
      "surface.u8": new Uint8Array(MASK),
      "terrain.json": new TextEncoder().encode(JSON.stringify(GRID)),
    });
    const shape = file("scene.shape", `${TERRAIN}\n`);
    file("course.zip", zip);
    const asked: Parameters<WithFrames>[0][] = [];
    const drawn = await cli(
      ["render", shape, "--terrain", "course.zip", "-o", "frame.png"],
      { frames: fakeFrames(asked) },
      true,
    );
    assert.equal(drawn.code, 0, drawn.err);
    const terrain = asked[0]?.terrain;
    assert.ok(terrain instanceof Survey);
    assert.deepEqual([...terrain.heights], HEIGHTS);
    assert.deepEqual([...terrain.mask], MASK);

    const damaged = Uint8Array.from(zip);
    const first = 30 + "height.f32".length;
    damaged[first] = (damaged[first] ?? 0) ^ 0xff;
    file("damaged.zip", damaged);
    const refused = await cli(
      ["check", shape, "--terrain", "damaged.zip"],
      {},
      true,
    );
    assert.equal(refused.code, 1);
    assert.match(refused.err, /--terrain damaged\.zip is not a terrain ZIP/);

    const importing = file("importing.shape", IMPORTING);
    const fetched = await cli(
      ["check", importing, "--json"],
      catalog({ zips: { [REF]: zip } }),
      true,
    );
    assert.equal(fetched.code, 0, fetched.out + fetched.err);
    const offline = await cli(["check", importing, "--offline"], {}, true);
    assert.equal(offline.code, 0, offline.err);
    const bad = await cli(
      ["fetch", OTHER],
      catalog({ parts: { [OTHER]: part(OTHER) }, zips: { [OTHER]: damaged } }),
      true,
    );
    assert.equal(bad.code, 1);
    assert.match(bad.err, /terrain for bob\/links@2\.0 cannot be used/);
  });
});
