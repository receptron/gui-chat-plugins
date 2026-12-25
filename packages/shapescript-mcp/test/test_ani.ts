// The bundled avatar: what the server checks without its file, and what the
// view fetches for it. No file of hers is here: a stand-in on the server, and
// a fake fetch and loader for the view.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { VrmLibrary } from "@gui-chat-plugin/shapescript";
import type { LoadedVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import {
  CHECK_TOOL,
  guide,
  PRESENT_TOOL,
  serve,
  shapeKind,
  type ToolResult,
} from "../src/index";
import { HATENA_REF, ANI_MOTIONS, isAvatarRef, motionFile } from "../src/ani";
import { standIn } from "../src/standin";
import { aniFilesOf, avatarCreditLine, createAniLoader } from "../src/view/ani";

it("supplies Hatena to Ani-only views without rewriting comments or speaker names", async () => {
  const source =
    '// vrm "HatenaSensei.vrm"\nvrm "Ani.vrm" { name "ani" }\nvrm "HatenaSensei.vrm" { name "hatena_sensei" }';
  const { result } = await call(PRESENT_TOOL, source);
  const { script } = result._meta?.shape as { script: string };
  assert.equal(
    script,
    source.replace('vrm "HatenaSensei.vrm" {', `vrm "${HATENA_REF}" {`),
  );
  assert.ok(isAvatarRef(HATENA_REF));
  assert.deepEqual([...aniFilesOf(script)], ["Ani.vrm", HATENA_REF]);
});

const env = { view: async () => "" };

async function call(name: string, script: string, more = {}) {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: { title: "Ani", script, ...more } },
      }),
    }),
    env,
  );
  const { result } = (await response.json()) as { result: ToolResult };
  return {
    result,
    words: result.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n"),
    pictures: result.content.filter((part) => part.type === "image").length,
  };
}

const ani = (inside: string) => `vrm "Ani.vrm" {\n    ${inside}\n}`;

describe("the server, with the avatar", () => {
  it("builds every motion, with no picture and saying why", async () => {
    for (const name of ANI_MOTIONS) {
      const { result, words, pictures } = await call(
        PRESENT_TOOL,
        ani(`motion "${motionFile(name)}"`),
      );
      assert.ok(!result.isError, words);
      assert.equal(pictures, 0);
      assert.match(words, /stand-in/);
      assert.match(
        words,
        /No picture came with this answer: .*Ani\.vrm is loaded only in the user's view.*how it looks was not/,
      );
      assert.match(words, /no 3D file download/);
      assert.match(words, /Save Movie/);
      assert.match(words, /device TTS excluded/);
      assert.match(words, /captions not burned in/);
      assert.match(words, /silent GIF of the first 10 s/);
      assert.doesNotMatch(words, /download it as/);
      assert.deepEqual(result.structuredContent?.standIn, { motions: [name] });
      assert.ok(result._meta?.shape);
    }
  });

  it("knows how long a motion lasts, and takes a time in it", async () => {
    const { result, words } = await call(
      CHECK_TOOL,
      ani('motion "Salsa.vrma" repeat 2'),
      { time: 20 },
    );
    assert.ok(!result.isError, words);
    assert.match(words, /Posed at 20 s of 30 s/);
    assert.doesNotMatch(words, /too heavy/);
  });

  it("builds a dance", async () => {
    const script = `jingle {\n    tempo 120\n}\n${ani("dance {\n        step 4\n    }")}`;
    const checked = await call(CHECK_TOOL, script);
    // (Whatever the dance's own rules are, it is not the avatar that is
    // missing a bone.)
    assert.doesNotMatch(checked.words, /no humanoid bone|hips above/);
  });

  it("checks and shows the guide's example of gestures", async () => {
    const example = guide()
      .split("```")
      .find((block) => block.includes("gesture wave right"));
    assert.ok(example);
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const { result, words } = await call(tool, example);
      assert.ok(!result.isError, words);
      assert.deepEqual(result.structuredContent?.standIn, {
        motions: ["Walk"],
      });
    }
  });

  it("checks and shows the guide's example of a face", async () => {
    const example = guide()
      .split("```")
      .find((block) => block.includes("key 2 wink left"));
    assert.ok(example);
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const { result, words } = await call(tool, example);
      assert.ok(!result.isError, words);
      assert.deepEqual(result.structuredContent?.standIn, {
        motions: ["Talk"],
      });
    }
  });

  it("checks and shows the guide's example of speech", async () => {
    const example = guide()
      .split("```")
      .find((block) => block.includes('line "host" at 0.5'));
    assert.ok(example);
    assert.match(
      example,
      /gesture bone "leftUpperArm"[^}]*orientation 0\.44 0 0/,
    );
    assert.match(
      example,
      /gesture bone "rightUpperArm"[^}]*orientation -0\.44 0 0/,
    );
    assert.match(example, /gaze camera/);
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const { result, words } = await call(tool, example);
      assert.ok(!result.isError, words);
      assert.match(words, /Dialogue: 2 lines by "host"/);
      assert.deepEqual(result.structuredContent?.standIn, {
        motions: [],
      });
    }
  });

  it("checks and shows the guide's example of a gaze", async () => {
    const example = guide()
      .split("```")
      .find((block) => block.includes('gaze target "orb"'));
    assert.ok(example);
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const { result, words } = await call(tool, example);
      assert.ok(!result.isError, words);
      assert.deepEqual(result.structuredContent?.standIn, {
        motions: ["Talk"],
      });
    }
  });

  it("checks and shows the guide's example of a reach", async () => {
    const example = guide()
      .split("```")
      .find((block) => block.includes('reach left target "orb"'));
    assert.ok(example);
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const { result, words } = await call(tool, example);
      assert.ok(!result.isError, words);
      assert.deepEqual(result.structuredContent?.standIn, {
        motions: ["Talk"],
      });
    }
  });

  const face = (line: string) =>
    ani(`motion "Talk.vrma"\n    face {\n        ${line}\n    }`);

  it("takes every word of a VRM face", async () => {
    for (const line of [
      "blink none",
      "blink every 3",
      ...["neutral", "happy", "relaxed", "sad", "angry", "surprised"].map(
        (name) => `key 1 expression ${name}`,
      ),
      ...["a", "i", "u", "e", "o", "rest"].map((name) => `key 1 mouth ${name}`),
      "key 1 expression smile",
      "key 1 mouth n",
      "key 1 wink left",
      "key 1 wink right",
      "key 1 blink",
    ]) {
      const { result, words } = await call(CHECK_TOOL, face(line));
      assert.ok(!result.isError, `${line}: ${words}`);
    }
  });

  it("refuses what a VRM face does not take", async () => {
    for (const line of [
      "key 1 expression grin",
      "key 1 hands peace",
      "key 1 wink both",
      "key 1 gaze left",
    ]) {
      const { result, words } = await call(PRESENT_TOOL, face(line));
      assert.equal(result.isError, true, `${line}: ${words}`);
      assert.equal(result._meta, undefined, line);
    }
  });

  it("takes gestures with no motion, on any humanoid bone", async () => {
    for (const bone of ["leftShoulder", "rightIndexDistal", "jaw"]) {
      const { result, words } = await call(
        CHECK_TOOL,
        ani(
          `gesture bone "${bone}" start 0 duration 1 {\n        key 0 orientation 0\n        key 1 orientation 0.1 0 0\n    }`,
        ),
      );
      assert.ok(!result.isError, words);
      assert.deepEqual(result.structuredContent?.standIn, { motions: [] });
    }
  });

  it("refuses any other file, naming what there is", async () => {
    for (const script of [
      'vrm "other.vrm"',
      'vrm "https://elsewhere.example/a.vrm"',
      ani('motion "walk.vrma"'),
      ani('motion "https://elsewhere.example/Salsa.vrma"'),
    ]) {
      const { result, words } = await call(PRESENT_TOOL, script);
      assert.equal(result.isError, true, script);
      assert.match(
        words,
        /The only VRMs here are the bundled `vrm "Ani\.vrm"` and `vrm "HatenaSensei\.vrm"` and public shared avatars by their exact ref/,
        script,
      );
      assert.match(words, /A URL is not accepted/, script);
      assert.match(words, /The only motions, for any of them, are/, script);
      assert.equal(result.structuredContent?.standIn, undefined, script);
    }
  });

  it("takes four of her and no more", async () => {
    const four = await call(PRESENT_TOOL, 'vrm "Ani.vrm"\n'.repeat(4));
    assert.ok(!four.result.isError, four.words);
    const five = await call(PRESENT_TOOL, 'vrm "Ani.vrm"\n'.repeat(5));
    assert.equal(five.result.isError, true);
    assert.match(five.words, /more than 4 times/);
  });

  it("leaves a model without her as it was: its downloads, and no stand-in", async () => {
    const { result, words, pictures } = await call(PRESENT_TOOL, "cube");
    // (No picture of any model: of this one it is not for want of an avatar.)
    assert.equal(pictures, 0);
    assert.doesNotMatch(words, /stand-in|loaded only in the user's view/);
    assert.match(words, /download it as/);
    assert.equal(result.structuredContent?.standIn, undefined);
  });
});

/** A fetch and a loader that record what was asked of them. */
function fakes(fail: Set<string> = new Set(), headers: HeadersInit = {}) {
  const asked: string[] = [];
  const disposed: string[] = [];
  const fetchFile = (async (input: string | URL | Request) => {
    const address = String(input);
    asked.push(address);
    return fail.has(address.split("/").pop() as string)
      ? new Response("no", { status: 404 })
      : new Response(new Uint8Array(4), { headers });
  }) as typeof fetch;
  const load = async (
    files: Record<string, ArrayBuffer>,
  ): Promise<LoadedVrmLibrary> => {
    const name = Object.keys(files)[0] as string;
    const real = standIn().library as Required<VrmLibrary>;
    return {
      ...real,
      motion: (file) => real.motion(file),
      dispose: () => void disposed.push(name),
    };
  };
  return { asked, disposed, loader: createAniLoader(load, fetchFile) };
}

describe("the view's files of the avatar", () => {
  it("needs what the script asks for, and nothing without a vrm", () => {
    assert.equal(aniFilesOf("cube").size, 0);
    // (Not read at all: a script that does not build is the stage's to say.)
    assert.equal(aniFilesOf("nonsense {").size, 0);
    assert.deepEqual(
      [
        ...aniFilesOf(
          `define dancer {\n    ${ani('motion "Walk.vrma"')}\n}\ndancer`,
        ),
      ],
      ["Ani.vrm", "Walk.vrma"],
    );
  });

  const layered = (file: string) =>
    ani(`motion "Walk.vrma"\n    layer "${file}" upper start 0.25 duration 3`);

  it("needs a layer's file as it does the motion's", async () => {
    const files = aniFilesOf(layered("Talk.vrma"));
    assert.deepEqual([...files], ["Ani.vrm", "Walk.vrma", "Talk.vrma"]);
    const { asked, loader } = fakes();
    const library = await loader.load(files);
    assert.deepEqual(library.motionNames, ["Walk.vrma", "Talk.vrma"]);
    assert.ok(asked.some((one) => one.endsWith("/vrm/Talk.vrma")));
  });

  it("takes no other file for a layer", async () => {
    for (const file of [
      "Fly.vrma",
      "../Talk.vrma",
      "https://example.com/Talk.vrma",
      "Ani.vrm",
    ]) {
      assert.throws(() => aniFilesOf(layered(file)), /VRM Animation/, file);
      const { result, words } = await call(PRESENT_TOOL, layered(file));
      assert.equal(result.isError, true, words);
      assert.equal(result._meta, undefined);
      assert.match(words, /a `layer` line takes these same files/);
    }
  });

  it("fetches each file once, from the share site, when asked for", async () => {
    const { asked, loader } = fakes();
    const walk = new Set(["Ani.vrm", "Walk.vrma"]);
    assert.equal(loader.held(walk), null);
    await Promise.all([loader.load(walk), loader.load(walk)]);
    assert.deepEqual(asked, [
      "https://share.mulmocast.com/assets/9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda/vrm/Ani.vrm",
      "https://share.mulmocast.com/assets/9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda/vrm/Walk.vrma",
    ]);
    const library = await loader.load(new Set(["Ani.vrm", "Run.vrma"]));
    assert.equal(asked.length, 3);
    assert.deepEqual(library.motionNames, ["Run.vrma"]);
    assert.ok(loader.held(walk));
  });

  it("forgets a file that failed, so that it can be tried again", async () => {
    const fail = new Set(["Salsa.vrma"]);
    const { asked, loader } = fakes(fail);
    const files = new Set(["Ani.vrm", "Salsa.vrma"]);
    await assert.rejects(loader.load(files), /"Salsa\.vrma".*HTTP 404/);
    assert.equal(loader.held(files), null);
    fail.clear();
    await loader.load(files);
    assert.equal(asked.filter((one) => one.endsWith("Ani.vrm")).length, 1);
    assert.equal(asked.filter((one) => one.endsWith("Salsa.vrma")).length, 2);
  });

  it("lets the shared page fetch them, and the loader's blob:s", () => {
    const { csp } = shapeKind(async () => "");
    const connect = csp
      .split("; ")
      .find((one) => one.startsWith("connect-src"));
    assert.deepEqual(connect?.split(" ").slice(1), [
      "'self'",
      "https://share.mulmocast.com",
      "data:",
      "blob:",
    ]);
  });

  it("lets the shared page's speech Worker import from /yomi/v2/ only", () => {
    const { csp } = shapeKind(async () => "");
    const script = csp.split("; ").find((one) => one.startsWith("script-src"));
    assert.deepEqual(script?.split(" ").slice(1), [
      "'unsafe-inline'",
      "'wasm-unsafe-eval'",
      "blob:",
      "https://share.mulmocast.com/yomi/v2/",
    ]);
  });

  it("makes no address of a name that is not hers", async () => {
    const { asked, loader } = fakes();
    await assert.rejects(loader.load(new Set(["../secret"])));
    assert.deepEqual(asked, []);
  });

  it("frees what was loaded, and what comes after it was closed", async () => {
    const { disposed, loader } = fakes();
    await loader.load(new Set(["Ani.vrm"]));
    const late = loader.load(new Set(["Walk.vrma"]));
    loader.dispose();
    await assert.rejects(late, /closed/);
    assert.deepEqual(disposed.sort(), ["Ani.vrm", "Walk.vrma"]);
  });
});

/** The reference to a file of these bytes. */
const refTo = (bytes: Uint8Array, version = "1.2.3") =>
  `avatars/0123456789abcdef/${version}/${createHash("sha256").update(bytes).digest("hex")}.vrm`;

describe("an Avatar Library reference", () => {
  // (What `fakes` answers every fetch with.)
  const ref = refTo(new Uint8Array(4));
  const placed = `vrm "${ref}" {\n    motion "Walk.vrma"\n}`;

  it("is the whole immutable path, and nothing else", () => {
    assert.ok(isAvatarRef(ref));
    assert.ok(isAvatarRef(refTo(new Uint8Array(4), "0.10.200")));
    const [, id = "", version = "", file = ""] = ref.split("/");
    for (const other of [
      "Ani.vrm",
      `https://share.mulmocast.com/${ref}`,
      `/${ref}`,
      `${ref}?v=1`,
      `${ref}\n`,
      `avatars/${id}/latest/${file}`,
      `avatars/${id}/1.2/${file}`,
      `avatars/${id}/01.2.3/${file}`,
      `avatars/${id}/1.2.3-beta/${file}`,
      `avatars/${id.toUpperCase()}/${version}/${file}`,
      `avatars/${id.slice(1)}/${version}/${file}`,
      `avatars/${id}/${version}/${file.slice(1)}`,
      `avatars/${id}/${version}/${file.toUpperCase()}`,
      `avatars/${id}/${version}/../${file}`,
    ])
      assert.equal(isAvatarRef(other), false, other);
  });

  it("is built by the server's stand-in, and counted with Ani", async () => {
    // (`check_shapescript` answers a script that does not build with a
    // diagnostic, not with `isError`: `ok` is what says which.)
    const built = await call(CHECK_TOOL, placed);
    assert.equal(built.result.structuredContent?.ok, true, built.words);
    assert.deepEqual(built.result.structuredContent?.standIn, {
      motions: ["Walk"],
      avatars: [ref],
    });
    const five = await call(
      CHECK_TOOL,
      `vrm "Ani.vrm"\n${`vrm "${ref}"\n`.repeat(4)}`,
    );
    assert.equal(five.result.structuredContent?.ok, false, five.words);
    assert.match(five.words, /does not build.*more than 4 times/);
    const alias = await call(CHECK_TOOL, 'vrm "avatars/me/latest.vrm"');
    assert.equal(alias.result.structuredContent?.ok, false, alias.words);
    assert.match(alias.words, /no VRM model of that name was supplied/);
    assert.match(alias.words, /avatars\/me\/latest\.vrm/);
  });

  it("is fetched from the share site, and loaded where its SHA-256 matches", async () => {
    const { asked, loader } = fakes();
    const files = aniFilesOf(placed);
    assert.deepEqual([...files], [ref, "Walk.vrma"]);
    const library = await loader.load(files);
    assert.deepEqual(library.names, [ref]);
    assert.deepEqual(library.motionNames, ["Walk.vrma"]);
    assert.equal(asked[0], `https://share.mulmocast.com/${ref}`);
  });

  it("is not loaded where the bytes are others, and is asked for again", async () => {
    const { asked, loader } = fakes();
    const files = new Set([refTo(new Uint8Array(5))]);
    await assert.rejects(loader.load(files), /SHA-256 does not match/);
    assert.equal(loader.held(files), null);
    await assert.rejects(loader.load(files), /SHA-256 does not match/);
    assert.equal(asked.length, 2);
  });

  const said = {
    name: "<b>Robo</b> ロボ",
    owner: "alice",
    version: "1.2.3",
    license: "CC-BY-4.0",
  };
  const header = (value: unknown) => ({
    "x-avatar-credit": encodeURIComponent(JSON.stringify(value)),
  });
  const page = "https://share.mulmocast.com/avatars/0123456789abcdef";

  it("keeps whose it is while loaded, with no motion needed", async () => {
    const { asked, loader } = fakes(new Set(), header(said));
    assert.equal(loader.creditOf(ref), undefined);
    await loader.load(new Set([ref]));
    await loader.load(new Set([ref]));
    assert.equal(asked.length, 1);
    assert.deepEqual(loader.creditOf(ref), said);
    assert.deepEqual(avatarCreditLine(ref, loader.creditOf(ref)), {
      words: said.name,
      rest: " by alice · v1.2.3 · CC-BY-4.0",
      url: page,
    });
    loader.dispose();
    assert.equal(loader.creditOf(ref), undefined);
  });

  it("is loaded without a credit that is absent or malformed", async () => {
    for (const headers of [
      undefined,
      { "x-avatar-credit": "%" },
      { "x-avatar-credit": "not json" },
      header(null),
      header({ ...said, name: " " }),
      header({ ...said, owner: 1 }),
      header({ ...said, version: "9.9.9" }),
      header({ ...said, license: "https://elsewhere.example" }),
    ]) {
      const { loader } = fakes(new Set(), headers);
      const library = await loader.load(new Set([ref]));
      assert.deepEqual(library.names, [ref]);
      assert.equal(loader.creditOf(ref), undefined, JSON.stringify(headers));
    }
    assert.deepEqual(avatarCreditLine(ref, undefined), {
      words: "Library avatar 0123456789abcdef v1.2.3",
      rest: "",
      url: page,
    });
  });

  it("takes no credit from bytes that are others", async () => {
    const { loader } = fakes(new Set(), header(said));
    const other = refTo(new Uint8Array(5));
    await assert.rejects(loader.load(new Set([other])), /SHA-256/);
    assert.equal(loader.creditOf(other), undefined);
  });

  it("may be fetched by the animation renderer's page", async () => {
    const html = await readFile(
      new URL("../src/view/animation.html", import.meta.url),
      "utf8",
    );
    assert.match(
      html,
      /connect-src https:\/\/share\.mulmocast\.com data: blob:;/,
    );
  });
});
