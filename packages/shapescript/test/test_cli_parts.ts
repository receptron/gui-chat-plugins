// `mulmo3d search`, `mulmo3d fetch` and a script's `import` lines
// (src/cli/parts): what is asked of the parts catalog and how, what of its
// answer is refused, what is kept in the cache and read back from it, and
// that `--offline` and a script with no import ask nothing at all. The
// catalog is a stand-in: no test reaches a network.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { crc32, encodeRgbaPng } from "../src/export/png";
import { HELP, parseArgs } from "../src/cli/args";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import {
  MOST_PART_SOURCE_BYTES,
  PARTS_URL,
  cacheDirectory,
  cacheFile,
  isPartRef,
  linkImports,
  type Fetch,
} from "../src/cli/parts";
import { setTextureAssets } from "../src/shapescript/textures";

/** A 1 × 1 PNG. */
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const WAVE = "alice/ocean-wave@2.0";
const info = (ref: string, name: string, more: object = {}) => ({
  ref,
  name,
  kind: "shape",
  category: "nature",
  tags: ["sea", "water"],
  author: ref.split("/")[0],
  license: "CC BY 4.0",
  workId: "abc123",
  usage: `import "${ref}" as ${name}\n${name} { }`,
  ...more,
});
const part = (ref: string, name: string, more: object = {}) => ({
  ...info(ref, name),
  options: [{ name: "paint", default: "#ffffff" }],
  block: "{\n option paint #ffffff\n cube {\n size 2\n color paint\n }\n}",
  ...more,
});

let dir = "";
let cache = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-parts-"));
  cache = path.join(dir, "cache");
});
afterEach(async () => {
  setTextureAssets(null);
  await rm(dir, { recursive: true, force: true });
});

interface Asked {
  url: string;
  init: RequestInit;
}

/** A catalog that answers each address with what `answer` says of it. */
function catalog(
  answer: (url: URL) => { status?: number; body: unknown } | Response,
): { fetch: Fetch; asked: Asked[] } {
  const asked: Asked[] = [];
  return {
    asked,
    fetch: async (url, init) => {
      asked.push({ url, init });
      const made = answer(new URL(url));
      if (made instanceof Response) return made;
      return new Response(
        typeof made.body === "string" ? made.body : JSON.stringify(made.body),
        { status: made.status ?? 200 },
      );
    },
  };
}

/** The catalog of `parts`, by ref: anything else is 404. */
const serving = (...parts: { ref: string; texture?: string }[]) =>
  catalog((url) => {
    const found = parts.find((one) => one.ref === url.searchParams.get("ref"));
    return found
      ? { body: found }
      : { status: 404, body: { error: "No available part" } };
  });

const noNetwork: Fetch = async () => {
  throw new Error("the network was asked");
};

async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
    frames: async () => {
      throw new Error("a browser was asked for");
    },
    spawn: () => {
      throw new Error("a process was started");
    },
    fetch: noNetwork,
    env: { MULMO3D_CACHE_DIR: cache },
    ...deps,
  });
  return { code, out, err };
}

const scene = (script: string, name = "scene.shape"): string => {
  writeFileSync(path.join(dir, name), script);
  return name;
};

/** Every file under the cache, from its root. */
function cached(): string[] {
  if (!existsSync(cache)) return [];
  return (readdirSync(cache, { recursive: true }) as string[])
    .filter((each) => /\.[a-z]+$/.test(each))
    .map((each) => each.split(path.sep).join("/"))
    .sort();
}

describe("mulmo3d search", () => {
  it("asks the one catalog, with nothing but the query, and lists what it finds", async () => {
    const { fetch, asked } = catalog(() => ({
      body: {
        parts: [
          info(WAVE, "OceanWave"),
          info("bob/foam@1.0", "Foam", {
            kind: "shader",
            shader: "water",
            textured: true,
            block: "{ never listed }",
          }),
        ],
      },
    }));
    const { code, out } = await cli(
      ["search", "ocean waves & more", "--kind", "shader", "--category=sea"],
      { fetch },
    );
    assert.equal(code, 0);
    assert.equal(asked.length, 1);
    assert.equal(
      asked[0]?.url,
      `${PARTS_URL}?query=ocean+waves+%26+more&kind=shader&category=sea`,
    );
    assert.equal(PARTS_URL, "https://share.mulmocast.com/api/mulmo3d/parts");
    const init = asked[0]?.init as RequestInit;
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.deepEqual(init.headers, { accept: "application/json" });
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.body, undefined);
    assert.match(out, /^alice\/ocean-wave@2\.0\tshape\tnature\tsea, water\t/);
    assert.match(
      out,
      /\nbob\/foam@1\.0\tshader \(water\)\t.*CC BY 4\.0, textured\n/,
    );

    const json = await cli(["search", "ocean", "--json"], { fetch });
    const { parts } = JSON.parse(json.out);
    assert.deepEqual(parts[0], info(WAVE, "OceanWave"));
    // Only what a search lists is passed on.
    assert.equal(parts[1].block, undefined);
    assert.deepEqual(cached(), []);
  });

  it("refuses a line it cannot run, and --offline, before asking", async () => {
    for (const argv of [
      ["search", "a", "b"],
      ["search", "a", "--kind", "mesh"],
      ["search", "a", "--kind"],
      ["search", "a", "--url", "https://example.com"],
      ["search", "a", "--json", "--json"],
      ["search", "x".repeat(201)],
      ["fetch", WAVE, "--kind", "shape"],
    ]) {
      const { code, err } = await cli(argv);
      assert.equal(code, 2, argv.join(" "));
      assert.match(err, /^mulmo3d: /);
    }
    const offline = await cli(["search", "ocean", "--offline"]);
    assert.equal(offline.code, 1);
    assert.match(offline.err, /--offline/);
  });

  it("says what the catalog said, and refuses an answer that is not a list", async () => {
    const down = await cli(["search", "ocean"], {
      fetch: catalog(() => ({
        status: 404,
        body: { error: "unavailable\u001b[2J" },
      })).fetch,
    });
    assert.equal(down.code, 1);
    assert.match(down.err, /\(404\): unavailable \[2J\n$/);
    for (const body of [
      { parts: "none" },
      { parts: [info("alice/../x@1.0", "X")] },
      { parts: [info(WAVE, "bad name")] },
      "<html>",
    ]) {
      const { code, err, out } = await cli(["search", "ocean"], {
        fetch: catalog(() => ({ body })).fetch,
      });
      assert.equal(code, 1);
      assert.equal(out, "");
      assert.match(err, /cannot be used/);
    }
    const lost = await cli(["search", "ocean"], {
      fetch: async () => {
        throw new TypeError("redirect mode is set to error");
      },
    });
    assert.equal(lost.code, 1);
    assert.match(lost.err, /cannot reach the parts catalog/);
  });
});

describe("mulmo3d fetch", () => {
  it("takes an exact version only, and asks nothing for anything else", async () => {
    for (const ref of [
      "alice/ocean-wave",
      "alice/ocean-wave@latest",
      "alice/ocean-wave@2",
      "alice/ocean-wave@2.1",
      "alice/ocean-wave@0.0",
      "alice/ocean-wave@^2.0",
      "../ocean-wave@2.0",
      "alice/../../etc@1.0",
      "alice/ocean-wave@2.0/..",
      "https://example.com/alice/ocean-wave@2.0",
      "alice/ocean-wave@2.0&ref=bob/x@1.0",
      "alice\\wave@1.0",
    ]) {
      assert.equal(isPartRef(ref), false, ref);
      const { code } = await cli(["fetch", ref]);
      assert.equal(code, 2, ref);
    }
    assert.equal((await cli(["fetch"])).code, 2);
    assert.deepEqual(cached(), []);
  });

  it("downloads a pinned public texture once, checks pixels and caches it inline", async () => {
    const id = "AbCd123456";
    const path =
      "/api/textures/" +
      Buffer.from(id).toString("hex") +
      "000000000000?token=" +
      "a".repeat(32);
    const pixels = new Uint8Array([12, 23, 34, 255]);
    const png = await encodeRgbaPng(pixels, 1, 1);
    const link = { url: path, width: 1, height: 1, checksum: crc32(pixels) };
    const source = (textureLink: object) =>
      part(WAVE, "OceanWave", { workId: id, textured: true, textureLink });
    const serve = (
      textureLink: object,
      response = () =>
        new Response(new Uint8Array(png), {
          headers: { "content-type": "image/png" },
        }),
    ) =>
      catalog((url) =>
        url.searchParams.has("ref")
          ? { body: source(textureLink) }
          : response(),
      );
    for (const bad of [
      "https://other.example/" + path,
      "/api/textures/" + "f".repeat(32) + "?token=" + "b".repeat(32),
      path + "#x",
      path.replace("41", "42"),
    ]) {
      const invalid = serve({ ...link, url: bad });
      assert.equal((await cli(["fetch", WAVE], invalid)).code, 1);
      assert.equal(invalid.asked.length, 1);
    }
    for (const invalid of [
      serve({ ...link, checksum: 0 }),
      serve({ ...link, width: 2 }),
      serve(link, () => new Response("", { status: 302 })),
      serve(
        link,
        () =>
          new Response("", {
            headers: {
              "content-type": "image/png",
              "content-length": "4000001",
            },
          }),
      ),
    ]) {
      assert.equal((await cli(["fetch", WAVE], invalid)).code, 1);
      assert.deepEqual(cached(), []);
    }
    const server = serve(link);
    const result = await cli(["fetch", WAVE], server);
    assert.equal(result.code, 0, result.err);
    assert.equal(
      new Headers(server.asked[0]?.init.headers).get("X-Mulmo-Texture"),
      "link",
    );
    assert.equal(server.asked[1]?.url, "https://share.mulmocast.com" + path);
    assert.equal(server.asked[1]?.init.redirect, "error");
    assert.equal(server.asked[1]?.init.credentials, "omit");
    const saved = JSON.parse(readFileSync(cacheFile(cache, WAVE), "utf8"));
    assert.equal(saved.textureLink, undefined);
    assert.equal(
      saved.texture,
      "data:image/png;base64," + Buffer.from(png).toString("base64"),
    );
    assert.equal((await cli(["fetch", WAVE, "--offline"])).code, 0);
  });

  it("keeps the part in the cache, whole, and asks once", async () => {
    const { fetch, asked } = serving(
      part(WAVE, "OceanWave", { texture: PNG, extra: "dropped" }),
    );
    const first = await cli(["fetch", WAVE], { fetch });
    assert.equal(first.code, 0, first.err);
    assert.equal(asked[0]?.url, `${PARTS_URL}?ref=alice%2Focean-wave%402.0`);
    assert.equal(asked[0]?.init.redirect, "error");
    assert.deepEqual(cached(), ["parts/alice/ocean-wave@2.0.json"]);
    const file = cacheFile(cache, WAVE);
    const kept = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(kept.block, part(WAVE, "OceanWave").block);
    assert.equal(kept.texture, PNG);
    assert.equal(kept.extra, undefined);
    assert.match(first.out, /^alice\/ocean-wave@2\.0\tOceanWave\tshape\n/);
    assert.match(first.out, /\nby alice, CC BY 4\.0\n/);
    assert.match(first.out, /\ntexture\.png 1 x 1: /);
    assert.match(
      first.out,
      /\n {2}import "alice\/ocean-wave@2\.0" as OceanWave\n/,
    );
    assert.ok(first.out.includes(`\ncached: ${file}\n`));

    // From the cache: with no network, as JSON, the picture's bytes not said.
    const again = await cli(["fetch", WAVE, "--json", "--offline"]);
    assert.equal(again.code, 0, again.err);
    const said = JSON.parse(again.out);
    assert.equal(said.cached, true);
    assert.equal(said.file, file);
    assert.equal(said.license, "CC BY 4.0");
    assert.deepEqual(said.options, [{ name: "paint", default: "#ffffff" }]);
    assert.deepEqual(said.texture, { width: 1, height: 1, bytes: 70 });
    assert.ok(!again.out.includes("iVBOR"));
    assert.equal(asked.length, 1);
  });

  it("says a part is unavailable, and caches nothing of a failure", async () => {
    const { code, err } = await cli(["fetch", WAVE], {
      fetch: serving().fetch,
    });
    assert.equal(code, 1);
    assert.match(err, /no alice\/ocean-wave@2\.0 \(404\): No available part/);
    const offline = await cli(["fetch", WAVE, "--offline"]);
    assert.equal(offline.code, 1);
    assert.match(
      offline.err,
      /--offline: alice\/ocean-wave@2\.0 is not cached/,
    );
    assert.deepEqual(cached(), []);
  });

  it("refuses an answer that is not that part, and keeps none of it", async () => {
    const answers: unknown[] = [
      part("alice/ocean-wave@3.0", "OceanWave"),
      part("mallory/ocean-wave@2.0", "OceanWave"),
      part(WAVE, "OceanWave", { block: "{ cube }\ncamera { }" }),
      part(WAVE, "OceanWave", { block: "{ cube" }),
      part(WAVE, "OceanWave", { block: '{ import "bob/x@1.0" as X\n X }' }),
      part(WAVE, "OceanWave", { block: 7 }),
      part(WAVE, "OceanWave", {
        block: `{${" ".repeat(MOST_PART_SOURCE_BYTES)}}`,
      }),
      part(WAVE, "OceanWave", { texture: "https://example.com/texture.png" }),
      part(WAVE, "OceanWave", {
        texture:
          "data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      }),
      part(WAVE, "OceanWave", { license: 5 }),
      { parts: [] },
      null,
      "not json",
    ];
    for (const body of answers) {
      const { code, err } = await cli(["fetch", WAVE], {
        fetch: catalog(() => ({ body })).fetch,
      });
      assert.equal(code, 1, JSON.stringify(body)?.slice(0, 80));
      assert.match(err, /cannot be used/);
    }
    assert.deepEqual(cached(), []);
  });

  it("reads no more of an answer than a part can be", async () => {
    let pulled = 0;
    const long = new ReadableStream<Uint8Array>({
      pull(controller) {
        // (Long enough to be over; not endless, so a test that reads it all ends.)
        if (++pulled > 30) controller.close();
        else controller.enqueue(new Uint8Array(1_000_000).fill(32));
      },
    });
    const { code, err } = await cli(["fetch", WAVE], {
      fetch: async () => new Response(long),
    });
    assert.equal(code, 1);
    assert.match(err, /an answer of over 8000000 bytes/);
    assert.ok(pulled < 20, String(pulled));
    const declared = await cli(["fetch", WAVE], {
      fetch: async () =>
        new Response("{}", { headers: { "content-length": "90000000" } }),
    });
    assert.match(declared.err, /an answer of over 8000000 bytes/);
    assert.deepEqual(cached(), []);
  });

  it("does not trust a cached file: it is checked, and fetched again", async () => {
    const file = cacheFile(cache, WAVE);
    mkdirSync(path.dirname(file), { recursive: true });
    for (const text of [
      "{ torn",
      JSON.stringify(part("alice/other@2.0", "Other")),
      JSON.stringify(part(WAVE, "OceanWave", { block: "{ cube }\nsphere" })),
    ]) {
      writeFileSync(file, text);
      const offline = await cli(["fetch", WAVE, "--offline"]);
      assert.equal(offline.code, 1);
      assert.match(offline.err, /--offline: the cached .* cannot be used/);
      const { fetch, asked } = serving(part(WAVE, "OceanWave"));
      const online = await cli(["fetch", WAVE, "--json"], { fetch });
      assert.equal(online.code, 0, online.err);
      assert.equal(asked.length, 1);
      assert.equal(JSON.parse(online.out).cached, false);
      assert.equal(JSON.parse(readFileSync(file, "utf8")).ref, WAVE);
    }
    assert.deepEqual(cached(), ["parts/alice/ocean-wave@2.0.json"]);
  });

  it("still answers where the cache cannot be written, and says so", async () => {
    writeFileSync(cache, "a file where the cache directory would be");
    const { code, out, err } = await cli(["fetch", WAVE], {
      fetch: serving(part(WAVE, "OceanWave")).fetch,
    });
    assert.equal(code, 0);
    assert.match(err, /^warning: alice\/ocean-wave@2\.0 is not cached: /);
    assert.doesNotMatch(out, /cached:/);
  });

  it("keeps the cache where it is told, or in the user's own", () => {
    const home = homedir();
    assert.equal(
      cacheDirectory({ MULMO3D_CACHE_DIR: "kept" }, "/work", "linux"),
      path.resolve("/work", "kept"),
    );
    assert.equal(
      cacheDirectory({}, "/work", "darwin"),
      path.join(home, "Library", "Caches", "mulmo3d"),
    );
    assert.equal(
      cacheDirectory({}, "/work", "linux"),
      path.join(home, ".cache", "mulmo3d"),
    );
    assert.equal(
      cacheDirectory({ XDG_CACHE_HOME: "/var/cache/me" }, "/work", "linux"),
      path.join("/var/cache/me", "mulmo3d"),
    );
    assert.equal(
      cacheDirectory({ LOCALAPPDATA: "/local" }, "/work", "win32"),
      path.join("/local", "mulmo3d", "Cache"),
    );
    // A name in the cache is made of the ref's own checked pieces.
    assert.equal(
      cacheFile("/c", "Alice_1/Ocean-Wave@12.0"),
      path.join("/c", "parts", "alice_1", "ocean-wave@12.0.json"),
    );
    assert.throws(() => cacheFile("/c", "../../x@1.0"));
  });
});

describe("mulmo3d: a generator", () => {
  const TOWER = "alice/tower@3.0";
  const BLOCK =
    "{\n option floors 3\n option footprint 8 6\n for i in 1 to floors {\n  cube {\n   position 0 (i * 3) 0\n   size footprint.x 3 footprint.y\n  }\n }\n}";
  const tower = (more: object = {}) =>
    part(TOWER, "Tower", {
      kind: "generator",
      block: BLOCK,
      // (What the catalog says of them is not what is told: the block is.)
      inputs: [{ name: "floors", type: "number", default: 99 }],
      ...more,
    });

  it("is searched by its kind", async () => {
    const { fetch, asked } = catalog(() => ({
      body: { parts: [info(TOWER, "Tower", { kind: "generator" })] },
    }));
    const { code, out } = await cli(
      ["search", "tower", "--kind", "generator"],
      {
        fetch,
      },
    );
    assert.equal(code, 0);
    assert.equal(asked[0]?.url, `${PARTS_URL}?query=tower&kind=generator`);
    assert.match(out, /^alice\/tower@3\.0\tgenerator\t/);
  });

  it("is fetched with its inputs, read from its own block", async () => {
    const { fetch } = serving(tower());
    const first = await cli(["fetch", TOWER], { fetch });
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /^alice\/tower@3\.0\tTower\tgenerator\n/);
    assert.ok(
      first.out.includes(
        "\ninputs:\n  floors\tnumber\t3\n  footprint\tvector\t[8,6]\nusage:\n",
      ),
      first.out,
    );
    const again = await cli(["fetch", TOWER, "--json", "--offline"]);
    assert.equal(again.code, 0, again.err);
    assert.deepEqual(JSON.parse(again.out).inputs, [
      { name: "floors", type: "number", default: 3 },
      { name: "footprint", type: "vector", default: [8, 6] },
    ]);
  });

  it("is imported pinned and called in a loop, as any part", async () => {
    const { fetch, asked } = serving(tower());
    const file = scene(
      `import "${TOWER}" as Tower\nfor lot in 0 to 2 {\n Tower {\n  position (lot * 12) 0 0\n  floors (lot + 1)\n }\n}`,
    );
    const first = await cli(["check", file, "--json"], { fetch });
    assert.equal(first.code, 0, first.out + first.err);
    const report = JSON.parse(first.out);
    assert.equal(report.counts.meshes, 6);
    assert.deepEqual(report.parts, [
      { ref: TOWER, author: "alice", license: "CC BY 4.0" },
    ]);
    assert.equal(asked.length, 1);
    assert.equal((await cli(["check", file, "--offline"])).code, 0);
  });

  it("stays a generator under its alias: a call's value is of the input's type, offline too", async () => {
    const { fetch, asked } = serving(tower());
    const calling = (lines: string) =>
      scene(`import "${TOWER}" as High\nHigh {\n${lines}\n}`);
    const good = await cli(
      ["check", calling(" floors 2\n footprint 4 5"), "--json"],
      { fetch },
    );
    assert.equal(good.code, 0, good.out + good.err);
    assert.equal(JSON.parse(good.out).counts.meshes, 2);
    for (const [lines, said] of [
      [
        ' floors "three"',
        /`floors` of `High` takes a number, and text is given/,
      ],
      [
        " footprint 8 6 2",
        /`footprint` of `High` takes a vector of 2 numbers, and a vector of 3 numbers is given/,
      ],
    ] as const) {
      const file = calling(lines);
      for (const flags of [[], ["--offline"]]) {
        const { code, out, err } = await cli(["check", file, ...flags], {
          fetch,
        });
        assert.equal(code, 1, lines + flags);
        assert.match(out + err, said);
      }
    }
    // Asked for once, and read from the cache since: the cached file says
    // what it is as the answer did.
    assert.equal(asked.length, 1);
  });

  it("refuses one whose block is not a generator's, and keeps none of it", async () => {
    for (const block of [
      // No input at all, and a default that is not a constant.
      "{\n cube\n}",
      "{\n option floors rnd * unknown\n cube\n}",
    ]) {
      const { fetch } = serving(tower({ block }));
      const { code, err } = await cli(["fetch", TOWER], { fetch });
      assert.equal(code, 1, block);
      assert.match(err, /listed as a generator and its block is not one/);
      assert.deepEqual(cached(), []);
    }
    // The same blocks are a shape's: nothing changed for a plain part.
    const { fetch } = serving(tower({ kind: "shape", block: "{\n cube\n}" }));
    const plainPart = await cli(["fetch", TOWER, "--json"], { fetch });
    assert.equal(plainPart.code, 0, plainPart.err);
    assert.equal(JSON.parse(plainPart.out).inputs, undefined);
  });
});

describe("mulmo3d: a script's imports", () => {
  const SCRIPT = `import "${WAVE}" as OceanWave\nOceanWave { paint #ff0000 }\nOceanWave`;

  it("asks nothing for a script that imports nothing", async () => {
    const file = scene('// import "alice/x@1.0" as X\ncube\nprint "import"');
    const { code, out } = await cli(["check", file, "--json"]);
    assert.equal(code, 0);
    assert.equal(JSON.parse(out).parts, undefined);
    assert.equal(existsSync(cache), false);
    assert.equal(parseArgs(["check", file]) === "help", false);
  });

  it("reuses a pinned model in a swarm, including offline", async () => {
    const { fetch, asked } = serving(part(WAVE, "OceanWave"));
    const file = scene(`import "${WAVE}" as Glider
swarm Flight {
 model Glider
 count 7
 seed 17
 spawn box(4 4 4)
 duration 2
 behavior Boids
}`);
    for (const flags of [[], ["--offline"]]) {
      const result = await cli(["check", file, "--json", ...flags], { fetch });
      assert.equal(result.code, 0, result.out + result.err);
      const report = JSON.parse(result.out);
      assert.equal(report.duration, 2);
      assert.equal(report.counts.triangles, 7 * 12);
      assert.deepEqual(report.parts, [
        { ref: WAVE, author: "alice", license: "CC BY 4.0" },
      ]);
    }
    assert.equal(asked.length, 1);
  });

  it("fetches each part once, links it, and credits it", async () => {
    const { fetch, asked } = serving(part(WAVE, "OceanWave"));
    const first = await cli(["check", scene(SCRIPT), "--json"], { fetch });
    assert.equal(first.code, 0, first.out + first.err);
    const report = JSON.parse(first.out);
    assert.equal(report.ok, true);
    assert.equal(report.counts.meshes, 2);
    assert.deepEqual(report.parts, [
      { ref: WAVE, author: "alice", license: "CC BY 4.0" },
    ]);
    assert.equal(asked.length, 1);
    assert.deepEqual(cached(), ["parts/alice/ocean-wave@2.0.json"]);

    // Then from the cache, with or without a network.
    const again = await cli(["check", "scene.shape", "--offline"]);
    assert.equal(again.code, 0, again.err);
    assert.match(
      again.out,
      /\npart: alice\/ocean-wave@2\.0 by alice \(CC BY 4\.0\)\n$/,
    );
    assert.equal((await cli(["check", "scene.shape"])).code, 0);
    // The script on disk is as it was.
    assert.equal(readFileSync(path.join(dir, "scene.shape"), "utf8"), SCRIPT);
  });

  it("resolves them before every command that reads a script", async () => {
    await cli(["fetch", WAVE], {
      fetch: serving(part(WAVE, "OceanWave")).fetch,
    });
    const asked: Parameters<WithFrames>[0][] = [];
    const frames: WithFrames = async (options, use) => {
      asked.push(options);
      await use(async () => new Uint8Array([1]), {
        pass: async () => ({ png: new Uint8Array([2]) }),
        inspect: async (time) => ({
          time,
          width: options.width,
          height: options.height,
          background: 0,
          objects: [],
        }),
      });
    };
    scene(SCRIPT);
    for (const argv of [
      ["render", "scene.shape", "-o", "frame.png"],
      ["inspect", "scene.shape", "--json"],
      ["benchmark", "scene.shape", "--json"],
    ]) {
      const { code, err } = await cli([...argv, "--offline"], { frames });
      assert.equal(code, 0, `${argv[0]}: ${err}`);
      const { script, texture } = asked.at(-1) as Parameters<WithFrames>[0];
      assert.match(
        script,
        /^\/\/ @part alice\/ocean-wave@2\.0 \(CC BY 4\.0\)\npart define OceanWave \{/,
      );
      assert.doesNotMatch(script, /import/);
      assert.equal(texture, undefined);
    }
    // audio and movie get as far as saying this script has no sound or
    // motion: they read it linked, too.
    const audio = await cli([
      "audio",
      "scene.shape",
      "-o",
      "a.wav",
      "--offline",
    ]);
    assert.match(audio.err, /has no sound to render/);
    const movie = await cli(
      ["movie", "scene.shape", "-o", "m.mp4", "--offline"],
      { frames },
    );
    assert.match(movie.err, /does not move/);
  });

  it("asks nothing with --offline, and says which part is missing", async () => {
    for (const argv of [
      ["check", "scene.shape"],
      ["render", "scene.shape", "-o", "frame.png"],
      ["inspect", "scene.shape"],
      ["movie", "scene.shape", "-o", "m.mp4"],
      ["audio", "scene.shape", "-o", "a.wav"],
      ["benchmark", "scene.shape"],
    ]) {
      scene(SCRIPT);
      const { code, err } = await cli([...argv, "--offline"]);
      assert.equal(code, 1, argv[0]);
      assert.match(
        err,
        /^mulmo3d: --offline: alice\/ocean-wave@2\.0 is not cached\. Run mulmo3d fetch "alice\/ocean-wave@2\.0"/,
      );
    }
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });

  it("fails the command when a part is unavailable or is not an exact version", async () => {
    const gone = await cli(["check", scene(SCRIPT)], {
      fetch: serving().fetch,
    });
    assert.equal(gone.code, 1);
    assert.match(gone.err, /no alice\/ocean-wave@2\.0 \(404\)/);
    for (const ref of [
      "alice/ocean-wave@2.5",
      "alice/ocean-wave",
      "a/b/c@1.0",
    ]) {
      const loose = await cli(["check", scene(`import "${ref}" as A\nA`)]);
      assert.equal(loose.code, 1);
      assert.match(loose.err, /is not an exact part version/);
    }
    // A line that is not an import at all is the script's own error.
    const wrong = await cli(["check", scene('import "alice/x@1.0"\ncube')]);
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /scene\.shape:1/);
  });

  it("checks more than eight imports and more than 200 kB of linked source", async () => {
    const names = [..."ABCDEFGHI"];
    const many = names
      .map((name) => `import "alice/part-${name.toLowerCase()}@1.0" as ${name}`)
      .join("\n");
    const catalog = serving(
      ...names.map((name) =>
        part(`alice/part-${name.toLowerCase()}@1.0`, "House"),
      ),
    );
    const nine = await cli(
      ["check", scene([many, ...names].join("\n"))],
      catalog,
    );
    assert.equal(nine.code, 0, nine.err);
    assert.equal(catalog.asked.length, 9);

    const big = part(WAVE, "OceanWave", {
      block: `{\n// ${"x".repeat(MOST_PART_SOURCE_BYTES / 2)}\n cube\n}`,
    });
    const twice = `import "${WAVE}" as A\nimport "${WAVE}" as B\nA`;
    const { fetch, asked } = serving(big);
    const large = await cli(["check", scene(twice)], { fetch });
    assert.equal(large.code, 0, large.err);
    // One part imported twice is asked for once.
    assert.equal(asked.length, 1);
  });

  it("deduplicates matching part pictures and binds separate ones by name", async () => {
    const decal = (name: string) =>
      part(`alice/${name}@1.0`, "Sign", {
        block: '{\n cube {\n texture "texture.png"\n }\n}',
        texture: PNG,
      });
    const other = part("bob/poster@1.0", "Poster", {
      block: '{\n sphere {\n texture "texture.png"\n }\n}',
    });
    const second =
      "data:image/png;base64," +
      Buffer.from(
        await encodeRgbaPng(new Uint8Array([255, 0, 0, 255]), 1, 1),
      ).toString("base64");
    const { fetch } = serving(decal("sign"), decal("sign-two"), {
      ...other,
      texture: second,
    });
    const asked: Parameters<WithFrames>[0][] = [];
    const frames: WithFrames = async (options, use) => {
      asked.push(options);
      await use(async () => new Uint8Array([1]));
    };
    // Two parts with the same picture are one picture.
    const same = scene(
      'import "alice/sign@1.0" as A\nimport "alice/sign-two@1.0" as B\nA\nB',
    );
    const drawn = await cli(["render", same, "-o", "frame.png"], {
      fetch,
      frames,
    });
    assert.equal(drawn.code, 0, drawn.err);
    assert.equal(asked[0]?.texture, PNG);
    // In Node the script is checked as one whose picture is supplied.
    const checked = JSON.parse((await cli(["check", same, "--json"])).out);
    assert.deepEqual(checked.notRendered, []);

    const two = scene(
      'import "alice/sign@1.0" as A\nimport "bob/poster@1.0" as B\nA\nB',
    );
    const rendered = await cli(["render", two, "-o", "two.png"], {
      fetch,
      frames,
    });
    assert.equal(rendered.code, 0, rendered.err);
    const expected = { "texture.png": PNG, "part-2.png": second };
    assert.deepEqual(asked[1]?.texture, expected);
    assert.match(asked[1]?.script ?? "", /cube[^}]*texture "texture\.png"/);
    assert.match(asked[1]?.script ?? "", /sphere[^}]*texture "part-2\.png"/);
    const offline = await cli(["check", two, "--json", "--offline"]);
    assert.equal(offline.code, 0, offline.err);
    assert.deepEqual(JSON.parse(offline.out).notRendered, []);
    const bench = await cli(["benchmark", two, "--offline"], { frames });
    assert.equal(bench.code, 0, bench.err);
    assert.deepEqual(asked[2]?.texture, expected);
  });

  it("reserves direct scene names without renaming the caller's textures", async () => {
    const { fetch } = serving(
      part(WAVE, "Photo", {
        texture: PNG,
        block: '{\n cube {\n texture "texture.png"\n }\n}',
      }),
    );
    const script = `import "${WAVE}" as Wall\nWall\nsphere { texture "texture.png" }`;
    const deps = { cwd: dir, fetch, env: { MULMO3D_CACHE_DIR: cache } };
    for (const [names, slot] of [
      [["texture.png"], "part-1.png"],
      [["texture.png", "part-1.png", "part-2.png"], "part-3.png"],
    ] as const) {
      const linked = await linkImports(script, deps, false, undefined, names);
      assert.ok(linked);
      assert.equal(linked.pictures[0]?.name, slot);
      assert.ok(linked.script.includes(`texture "${slot}"`));
      assert.ok(linked.script.includes('sphere { texture "texture.png" }'));
    }
  });

  it("checks combined decoded pixels before allocating placeholders or opening a browser", async () => {
    // 16 distinct 2048 × 1024 IHDRs (128 MiB), plus one extra pixel.
    // The linker reads dimensions only. Vary a trailing byte to distinguish maps.
    const refs = Array.from({ length: 17 }, (_, i) => {
      const bytes = Buffer.from(PNG.split(",")[1] as string, "base64");
      if (i < 16) {
        bytes.writeUInt32BE(2048, 16);
        bytes.writeUInt32BE(1024, 20);
        bytes[bytes.length - 1] = i;
      }
      return part(`alice/photo-${i}@1.0`, "Photo", {
        texture: "data:image/png;base64," + bytes.toString("base64"),
        block: '{\n cube {\n texture "texture.png"\n }\n}',
      });
    });
    const source = refs.map(
      ({ ref }, i) => `import "${ref}" as Photo${i}\nPhoto${i}`,
    );
    const catalog = serving(...refs);
    const exact = await cli(
      ["check", scene(source.slice(0, 16).join("\n"))],
      catalog,
    );
    assert.equal(exact.code, 0, exact.err);
    const failed = await cli(["check", scene(source.join("\n"))], catalog);
    assert.equal(failed.code, 1);
    assert.match(failed.err, /134217728 decoded bytes at alice\/photo-16/);
    writeFileSync(
      path.join(dir, "extra.png"),
      Buffer.from(PNG.split(",")[1] as string, "base64"),
    );
    const mixed = await cli(
      [
        "check",
        scene(source.slice(0, 16).join("\n")),
        "--texture",
        "extra=extra.png",
      ],
      catalog,
    );
    assert.equal(mixed.code, 1);
    assert.match(
      mixed.err,
      /--texture extra=extra.png: textures exceed 134217728 decoded bytes/,
    );
  });

  it("is in the help", () => {
    assert.ok(
      HELP.includes(
        '  mulmo3d search "ocean waves" [--kind shape|shader|material|generator|scatter|motion|behavior|sound]',
      ),
    );
    assert.ok(HELP.includes('  mulmo3d fetch "author/slug@1.0"'));
    assert.match(HELP, /--offline/);
    assert.match(HELP, /MULMO3D_CACHE_DIR/);
  });
});

it("pins an LOD part's separate PNGs, rebinds colliding slots once and links offline", async () => {
  const workId = "AbCd123456";
  const path =
    "/api/textures/" + workId + "/permanent/" + "a".repeat(32) + ".maps/";
  const pixels = [
    new Uint8Array([1, 2, 3, 255]),
    new Uint8Array([4, 5, 6, 255]),
  ];
  const pngs = await Promise.all(pixels.map((p) => encodeRgbaPng(p, 1, 1)));
  const textureLinks = Object.fromEntries(
    pixels.map((p, i) => [
      i === 0 ? "part-2.png" : "texture.png",
      { width: 1, height: 1, checksum: crc32(p), url: path + i + ".png" },
    ]),
  );
  const block =
    '{\n lod {\n near 10 { cube { texture "part-2.png" } }\n far { cube { texture "texture.png" } }\n }\n}';
  const serve = (links: object) =>
    catalog((url) => {
      if (url.searchParams.has("ref"))
        return {
          body: part(WAVE, "OceanWave", {
            workId,
            textured: true,
            priority: 18,
            textureNames: ["part-2.png", "texture.png"],
            block,
            textureLinks: links,
          }),
        };
      return new Response(
        new Uint8Array(pngs[url.pathname.endsWith("0.png") ? 0 : 1] ?? []),
        { headers: { "content-type": "image/png" } },
      );
    });
  const invalid = serve({
    "a.png": { url: path.replace(workId, "BbCd123456") + "0.png" },
  });
  assert.equal((await cli(["fetch", WAVE], invalid)).code, 1);
  assert.equal(invalid.asked.length, 1);
  const server = serve(textureLinks);
  const result = await cli(["fetch", WAVE, "--json"], server);
  assert.equal(result.code, 0, result.err);
  assert.equal(JSON.parse(result.out).priority, 18);
  assert.doesNotMatch(result.out, /;base64/);
  assert.equal(server.asked.length, 3);
  const script = `import "${WAVE}" as Wall\nWall`;
  const linked = await linkImports(
    script,
    { cwd: dir, env: { MULMO3D_CACHE_DIR: cache }, fetch: noNetwork },
    true,
  );
  assert.ok(linked);
  assert.equal(linked.pictures.length, 2);
  assert.match(linked.script, /near 10 .*texture "texture.png"/);
  assert.match(linked.script, /far .*texture "part-2.png"/);
  writeFileSync(dir + "/city.shape", script);
  const check = await cli(["check", dir + "/city.shape", "--offline"]);
  assert.equal(check.code, 0, check.err);
});

it("searches, fetches, caches and uses a pinned textured material offline", async () => {
  const rock = part("demo/rock@2.0", "Rock", {
    kind: "material",
    shader: "material",
    block: 'material { texture "texture.png" }',
    textured: true,
    texture: PNG,
  });
  const search = catalog(() => ({ body: { parts: [rock] } }));
  const result = await cli(["search", "rock", "--kind", "material"], search);
  assert.equal(result.code, 0, result.err);
  assert.equal(search.asked[0]?.url, `${PARTS_URL}?query=rock&kind=material`);
  const barnacles = part("demo/barnacles@1.0", "Barnacles", {
    kind: "material",
    shader: "material",
    block: `material {
    displacement .012
    coverageMode mask
    glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
      return Surface(vec3(.85), .01, vec3(0.0), .8, .0, max(0.0,p.x));
    }"
    }`,
  });
  for (const entry of [rock, barnacles]) {
    const pulled = await cli(["fetch", entry.ref], serving(entry));
    assert.equal(pulled.code, 0, pulled.err);
  }
  const checked = await cli([
    "check",
    scene(`import "${rock.ref}" as Stone
import "${barnacles.ref}" as Shells
cube {
 material Stone
 overlay Shells
}`),
    "--offline",
  ]);
  assert.equal(checked.code, 0, checked.err);
});
it("rejects a shape advertised as a material", async () => {
  const wrong = part("demo/fake@1.0", "Fake", { kind: "material" });
  const pulled = await cli(["fetch", wrong.ref], serving(wrong));
  assert.equal(pulled.code, 1);
  assert.match(pulled.err, /invalid material/);
});

describe("independent rules", () => {
  const rules = [
    [
      "scatter",
      "scatter { count 8 }",
      "scatter { pattern LocalRule\n surface { cube {} }\n sphere { size .05 } }",
    ],
    [
      "motion",
      "motion { key 0 position 0 0 0\n key 1 position 0 1 0 }",
      "animate { motion LocalRule\n cube {} }",
    ],
    [
      "sound",
      String.raw`sound { score "{\"format\":\"jinglescript/1\",\"tempo\":60,\"length\":{\"seconds\":0.25},\"master\":{\"reverb\":\"none\"},\"instruments\":{\"tap\":{\"kind\":\"sfx\",\"blocks\":[{\"noise\":\"pink\",\"decay\":0.1}]}},\"tracks\":[{\"instrument\":\"tap\",\"notes\":[{\"at\":0}]}]}" }`,
      "sound LocalRule { time 0 }\ncube {}",
    ],
    [
      "behavior",
      "behavior { cohesion .9 }",
      "define Dart { cube { size .05 } }\nswarm Flight { model Dart\n behavior LocalRule }",
    ],
  ] as const;
  for (const [kind, block, use] of rules) {
    it(
      "searches, caches and uses an aliased " + kind + " offline",
      async () => {
        const entry = part("demo/" + kind + "@1.0", "RemoteRule", {
          kind,
          block,
          options: [],
        });
        const search = catalog(() => ({ body: { parts: [entry] } }));
        const result = await cli(["search", "test", "--kind", kind], search);
        assert.equal(result.code, 0, result.err);
        assert.equal(
          search.asked[0]?.url,
          PARTS_URL + "?query=test&kind=" + kind,
        );
        const pulled = await cli(["fetch", entry.ref], serving(entry));
        assert.equal(pulled.code, 0, pulled.err);
        const checked = await cli([
          "check",
          scene(`import "${entry.ref}" as LocalRule\n${use}`),
          "--offline",
        ]);
        assert.equal(checked.code, 0, checked.err);
      },
    );
  }
  it("rejects malformed or mistyped rules before caching them", async () => {
    for (const [kind, block] of [
      ["motion", "{ cube {} }"],
      ["shape", "scatter { count 5 }"],
      ["behavior", "motion { key 0 position 0 0 0 }"],
      ["behavior", "behavior { cube {} }"],
      ["sound", 'sound { score "invalid" }'],
      ["sound", "behavior { cohesion .9 }"],
    ]) {
      const entry = part("demo/invalid@1.0", "BadRule", { kind, block });
      const result = await cli(["fetch", entry.ref], serving(entry));
      assert.equal(result.code, 1, result.out);
      assert.equal((await cli(["fetch", entry.ref, "--offline"])).code, 1);
    }
  });
});
