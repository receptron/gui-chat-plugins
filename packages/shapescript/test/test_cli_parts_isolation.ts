// A textured part a script imports (src/cli/parts) is this run's alone: the
// builds in Node are told of its `texture.png` one build at a time, so the
// pictures set package-wide (`setTextureAssets`) are as they were after any
// command, and a scene run next in the same process, with no import, is
// reported as it always was. And a part said to be textured that holds no
// picture, from the cache or from the catalog, is not a part.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  run,
  type CliDeps,
  type CommandGroup,
  type WithFrames,
} from "../src/cli/main";
import type { Spawn } from "../src/cli/movie";
import { cacheFile, type Fetch } from "../src/cli/parts";
import {
  setTextureAssets,
  textureAssets,
  type TextureAssets,
} from "../src/shapescript/textures";

const REF = "alice/crate@1.0";

/** A PNG's signature and header, of a size: all that is read of one here. */
function png(width: number, height: number): string {
  const bytes = Buffer.alloc(33);
  bytes.write("\x89PNG\r\n\x1a\n", 0, "latin1");
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

const TEXTURED = {
  ref: REF,
  name: "Crate",
  kind: "shape",
  category: "props",
  tags: ["box"],
  author: "alice",
  license: "CC0-1.0",
  workId: "w1",
  usage: "Crate",
  textured: true,
  block: '{\n texture "texture.png"\n cube\n}',
  texture: png(4, 2),
};

const IMPORTING = `import "${REF}" as Crate\nCrate`;
/** No import: `texture.png` is a name nobody supplied. */
const PLAIN = 'texture "texture.png"\ncube';

let dir = "";
let before: TextureAssets;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-isolation-"));
  before = textureAssets();
});
afterEach(async () => {
  setTextureAssets(before);
  await rm(dir, { recursive: true, force: true });
});

const env = (): NodeJS.ProcessEnv => ({ MULMO3D_CACHE_DIR: "cache" });
const cached = (): string => cacheFile(path.join(dir, "cache"), REF);

function keep(content: unknown): void {
  mkdirSync(path.dirname(cached()), { recursive: true });
  writeFileSync(
    cached(),
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

const scene = (script: string, name = "scene.shape"): string => {
  writeFileSync(path.join(dir, name), script);
  return name;
};

const noFetch: Fetch = () => {
  throw new Error("the network was asked");
};
const answering =
  (answer: unknown, asked: string[] = []): Fetch =>
  async (url) => {
    asked.push(url);
    return new Response(JSON.stringify(answer));
  };

const fakeFrames =
  (asked: Parameters<WithFrames>[0][] = []): WithFrames =>
  async (options, use) => {
    asked.push(options);
    await use(async () => new TextEncoder().encode("png"), {
      pass: async () => ({ png: new TextEncoder().encode("pass") }),
      inspect: async (time: number) => ({
        time,
        width: options.width,
        height: options.height,
        background: options.width * options.height,
        objects: [],
      }),
    } as never);
  };

const noSpawn: Spawn = () => {
  throw new Error("a process was started");
};
const noGroup: CommandGroup = async () => {
  throw new Error("a command group was loaded");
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
    frames: fakeFrames(),
    spawn: noSpawn,
    doctor: noGroup,
    docs: noGroup,
    fetch: noFetch,
    env: env(),
    ...deps,
  });
  return { code, out, err };
}

/** `check --json` of a scene with no import. */
async function plainCheck(): Promise<{ ok: boolean; notRendered: string[] }> {
  const { code, out } = await cli([
    "check",
    scene(PLAIN, "plain.shape"),
    "--json",
  ]);
  assert.equal(code, 0);
  return JSON.parse(out);
}

/** Every command that builds a script in Node, on scene.shape. */
const COMMANDS: Record<string, string[]> = {
  check: ["check", "scene.shape", "--json"],
  render: ["render", "scene.shape", "-o", "frame.png"],
  inspect: ["inspect", "scene.shape", "--json"],
  // (No sound and no motion: each stops after its build, with exit code 1.)
  audio: ["audio", "scene.shape", "-o", "sound.wav"],
  movie: ["movie", "scene.shape", "-o", "movie.mp4"],
  benchmark: ["benchmark", "scene.shape", "--json"],
};
const FAILING = ["audio", "movie"];

describe("a textured part's picture is its own run's", () => {
  it("builds the importing script with its picture, and warns of none", async () => {
    keep(TEXTURED);
    const asked: Parameters<WithFrames>[0][] = [];
    const { code, out, err } = await cli(
      ["check", scene(IMPORTING), "--offline", "--json"],
      { frames: fakeFrames(asked) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const report = JSON.parse(out);
    assert.equal(report.ok, true);
    assert.deepEqual(report.notRendered, []);
    assert.deepEqual(report.parts, [
      { ref: REF, author: "alice", license: "CC0-1.0" },
    ]);
  });

  for (const [command, argv] of Object.entries(COMMANDS))
    it(`${command} leaves the package's pictures as they were`, async () => {
      keep(TEXTURED);
      scene(IMPORTING);
      const asked: Parameters<WithFrames>[0][] = [];
      const { code, err } = await cli([...argv, "--offline"], {
        frames: fakeFrames(asked),
      });
      assert.equal(code, FAILING.includes(command) ? 1 : 0, err);
      // (A page that draws is handed the picture itself.)
      for (const options of asked)
        assert.equal(options.texture, TEXTURED.texture);
      if (["render", "inspect", "benchmark"].includes(command))
        assert.equal(asked.length, 1);

      assert.equal(textureAssets(), before);
      assert.equal(Object.hasOwn(textureAssets(), "texture.png"), false);
      // The next scene in this process, with no import, has no such picture.
      const plain = await plainCheck();
      assert.equal(plain.notRendered.length, 1);
      assert.match(plain.notRendered[0] as string, /texture/);
    });

  it("reports a scene the same before and after a textured one", async () => {
    keep(TEXTURED);
    const first = await plainCheck();
    assert.equal(first.notRendered.length, 1);
    assert.equal(
      (await cli(["check", scene(IMPORTING), "--offline", "--json"])).code,
      0,
    );
    assert.deepEqual((await plainCheck()).notRendered, first.notRendered);
  });

  it("leaves a host's own pictures set, and reads them for a plain scene", async () => {
    const mine: TextureAssets = {
      "texture.png": { width: 1, height: 1, data: new Uint8Array(4) },
    };
    setTextureAssets(mine);
    keep(TEXTURED);
    assert.deepEqual((await plainCheck()).notRendered, []);
    assert.equal(
      (await cli(["check", scene(IMPORTING), "--offline", "--json"])).code,
      0,
    );
    assert.equal(textureAssets(), mine);
    assert.deepEqual((await plainCheck()).notRendered, []);
  });

  it("does not let one run's picture into another that overlaps it", async () => {
    keep(TEXTURED);
    scene(IMPORTING);
    const [textured, plain] = await Promise.all([
      cli(["check", "scene.shape", "--offline", "--json"]),
      plainCheck(),
    ]);
    assert.deepEqual(JSON.parse(textured.out).notRendered, []);
    assert.equal(plain.notRendered.length, 1);
  });
});

describe("a part said to be textured has its picture", () => {
  const { texture: _picture, ...bare } = TEXTURED;

  it("refuses a cached one without it, offline, and says which file", async () => {
    keep(bare);
    const { code, out, err } = await cli([
      "check",
      scene(IMPORTING),
      "--offline",
    ]);
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(
      err,
      /--offline: the cached alice\/crate@1\.0 cannot be used \(it is textured and has no texture\.png\)/,
    );
    assert.ok(err.includes(cached()));
    const fetched = await cli(["fetch", REF, "--offline"]);
    assert.equal(fetched.code, 1);
    assert.match(fetched.err, /it is textured and has no texture\.png/);
  });

  it("asks the catalog again for one, and keeps what it answers", async () => {
    keep(bare);
    const asked: string[] = [];
    const { code, out, err } = await cli(
      ["check", scene(IMPORTING), "--json"],
      { fetch: answering(TEXTURED, asked) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(out).notRendered, []);
    assert.equal(asked.length, 1);
    assert.equal(JSON.parse(readFileSync(cached(), "utf8")).texture, png(4, 2));
    // From the cache now: nothing more is asked.
    assert.equal(
      (await cli(["check", "scene.shape", "--offline", "--json"])).code,
      0,
    );
  });

  it("refuses the catalog's answer without it, and caches nothing", async () => {
    const { code, err } = await cli(["fetch", REF], {
      fetch: answering(bare),
    });
    assert.equal(code, 1);
    assert.match(
      err,
      /the parts catalog's answer for alice\/crate@1\.0 cannot be used: it is textured and has no texture\.png/,
    );
    assert.equal((await cli(["fetch", REF, "--offline"])).code, 1);
  });

  it("still takes a part with no picture that says nothing of one", async () => {
    const { textured: _textured, ...untextured } = bare;
    keep({ ...untextured, block: "{\n cube\n}" });
    const { code, out } = await cli(["fetch", REF, "--offline", "--json"]);
    assert.equal(code, 0);
    assert.equal(JSON.parse(out).textured, undefined);
  });

  const corrupt: Record<string, { kept: unknown; says: RegExp }> = {
    "a file cut short": {
      kept: JSON.stringify(TEXTURED).slice(0, 120),
      says: /it is not JSON/,
    },
    "a picture that is not base64": {
      kept: { ...TEXTURED, texture: `${TEXTURED.texture.slice(0, -3)}!` },
      says: /its texture is not a PNG as base64/,
    },
    "a picture that is not a PNG": {
      kept: {
        ...TEXTURED,
        texture: `data:image/png;base64,${Buffer.alloc(40).toString("base64")}`,
      },
      says: /its texture is not a PNG/,
    },
    "a picture that is not text": {
      kept: { ...TEXTURED, texture: null },
      says: /its texture is not a PNG as base64/,
    },
    "a picture too large": {
      kept: { ...TEXTURED, texture: png(4096, 4) },
      says: /its texture is 4096 x 4 pixels/,
    },
    "another part's file": {
      kept: { ...TEXTURED, ref: "alice/barrel@1.0" },
      says: /it is alice\/barrel@1\.0/,
    },
  };
  for (const [what, { kept, says }] of Object.entries(corrupt))
    it(`does not use a corrupt cache: ${what}`, async () => {
      keep(kept);
      scene(IMPORTING);
      const offline = await cli(["check", "scene.shape", "--offline"]);
      assert.equal(offline.code, 1);
      assert.match(offline.err, /--offline: the cached .+ cannot be used/);
      assert.match(offline.err, says);
      assert.equal(textureAssets(), before);

      // With a network it is fetched again, and the file made whole.
      const asked: string[] = [];
      const online = await cli(["check", "scene.shape", "--json"], {
        fetch: answering(TEXTURED, asked),
      });
      assert.equal(online.code, 0, online.err);
      assert.equal(asked.length, 1);
      assert.deepEqual(JSON.parse(readFileSync(cached(), "utf8")), TEXTURED);
      assert.equal(textureAssets(), before);
    });
});
