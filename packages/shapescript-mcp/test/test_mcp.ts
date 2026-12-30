// The MCP server, asked as a host asks it: one POST, one JSON answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHECK_TOOL,
  GUIDE_TOOL,
  MOST_BATCH,
  MOST_REQUEST_BYTES,
  MOST_SCRIPT_BYTES,
  MOTION_TOOL,
  PRESENT_TOOL,
  SERVER_VERSION,
  VIEW_URI,
  serve,
  type ToolResult,
} from "../src/index";
import { features } from "../src/catalog";
import { EARLIER_VIEW_URIS, LANGUAGE, PRODUCT } from "../src/mcp";

/** The name before Mulmo3D, as it was written for a reader. Case matters:
 *  `shapescript` in lower case is the identifiers', which stay. */
const OLD_NAME = /ShapeScript/;

const VIEW_HTML = "<!doctype html><title>view</title>";
const env = {
  view: async () => VIEW_HTML,
  fontFetch: async (url: string) =>
    new Response(
      readFileSync(
        join(
          import.meta.dirname,
          "../../share-site/worker/public",
          new URL(url).pathname,
        ),
      ),
    ),
};
const ADDRESS = "https://shapes.example/mcp";

const post = (body: unknown, more: Parameters<typeof serve>[1] = env) =>
  serve(
    new Request(ADDRESS, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    more,
  );

async function ask<T>(method: string, params: unknown = {}): Promise<T> {
  const response = await post({ jsonrpc: "2.0", id: 1, method, params });
  assert.equal(response.status, 200);
  const answered = (await response.json()) as { result?: T; error?: unknown };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as T;
}

const callTool = (name: string, args: unknown) =>
  ask<ToolResult>("tools/call", { name, arguments: args });

const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");

type Tool = {
  name: string;
  description?: string;
  inputSchema: { required?: string[] };
  annotations: { readOnlyHint: boolean };
  _meta?: Record<string, unknown> & { ui?: { resourceUri: string } };
};

const CUT = `difference {
    cube {
        size 2
    }
    sphere {
        size 2.5
    }
}`;

describe("the handshake", () => {
  it("answers initialize with the version asked for, when it knows it", async () => {
    const result = await ask<{
      protocolVersion: string;
      serverInfo: { name: string; title: string; version: string };
      instructions: string;
    }>("initialize", { protocolVersion: "2025-06-18" });
    assert.equal(result.protocolVersion, "2025-06-18");
    assert.equal(result.serverInfo.name, "shapescript");
    assert.equal(result.serverInfo.version, SERVER_VERSION);
    assert.match(result.instructions, new RegExp(GUIDE_TOOL));
  });

  it("is Mulmo3D to read, and still `shapescript` to a host", async () => {
    const { serverInfo, instructions } = await ask<{
      serverInfo: { name: string; title: string };
      instructions: string;
    }>("initialize", { protocolVersion: "2025-06-18" });
    // The identifier a host keeps this server by does not change.
    assert.equal(serverInfo.name, "shapescript");
    assert.equal(serverInfo.title, "Mulmo3D");
    assert.equal(PRODUCT, "Mulmo3D");
    assert.equal(LANGUAGE, "Mulmo3DScript");
    assert.match(instructions, /Mulmo3DScript is a small text language/);
    assert.match(instructions, /This server, Mulmo3D, builds/);
    // The names in Japanese are the same, and said so in Japanese.
    assert.match(
      instructions,
      /日本語でも「Mulmo3D」「Mulmo3DScript」と表記する/,
    );
    assert.doesNotMatch(instructions, OLD_NAME);
  });

  it("keeps the tools' names and gives none an obsolete label", async () => {
    const { tools } = await ask<{ tools: Tool[] }>("tools/list");
    for (const name of [
      "get_shapescript_guide",
      "check_shapescript",
      "present_shapescript",
    ])
      assert.ok(
        tools.some((tool) => tool.name === name),
        name,
      );
    assert.equal(GUIDE_TOOL, "get_shapescript_guide");
    // Everything a host or a model reads: titles, descriptions, and the
    // descriptions of every argument. The names are identifiers, in lower case.
    assert.doesNotMatch(JSON.stringify(tools), OLD_NAME);
    const titled = (name: string) =>
      (tools.find((tool) => tool.name === name) as Tool & { title: string })
        .title;
    assert.equal(titled(GUIDE_TOOL), "Read how Mulmo3DScript is written");
    assert.equal(titled(CHECK_TOOL), "Check a Mulmo3DScript model");
    assert.equal(titled("list_characters"), "List Mulmo3D characters");
    const presents =
      tools.find((tool) => tool.name === PRESENT_TOOL)?.description ?? "";
    assert.match(presents, /^Sends a Mulmo3DScript model to a view/);
    // It is the view that builds it: no report or picture is promised here,
    // and the check is named for one.
    assert.match(presents, /read for its syntax only/);
    assert.match(presents, /no report, no warnings and no picture/);
    assert.match(presents, new RegExp(`call ${CHECK_TOOL} with it`));
    assert.doesNotMatch(presents, /picture of it in four views/);
    // Whether the host drew the view is not known: showing is not promised.
    assert.match(presents, /do not say that it was/);
    assert.doesNotMatch(presents, /and shows it|is shown to the user/);
  });

  it("names the language in the guides, but for the upstream it follows", async () => {
    const short = wordsOf(await callTool(GUIDE_TOOL, {}));
    assert.match(short, /^# Mulmo3DScript quick guide/);
    assert.doesNotMatch(short, OLD_NAME);
    const full = wordsOf(await callTool(GUIDE_TOOL, { topic: "full" }));
    assert.match(full, /# Mulmo3DScript reference\n/);
    assert.match(full, /\nMulmo3DScript code defining the 3D scene/);
    // What is left speaks of the ShapeScript this language follows (its app,
    // shapescript.info), or is an identifier of another host's.
    const left = [...full.matchAll(/[^\n]*ShapeScript[^\n]*/g)].map(
      ([line]) => line,
    );
    assert.ok(left.length > 0);
    for (const line of left)
      assert.match(line, /upstream ShapeScript|exportShapeScriptStl/, line);
  });

  it("names nothing obsolete in the catalog, the resources or the view's description", async () => {
    assert.doesNotMatch(JSON.stringify(features), OLD_NAME);
    assert.doesNotMatch(wordsOf(await callTool("list_features", {})), OLD_NAME);
    assert.doesNotMatch(
      wordsOf(await callTool("list_characters", {})),
      OLD_NAME,
    );
    const listed = await ask<{ resources: { uri: string; title: string }[] }>(
      "resources/list",
    );
    assert.doesNotMatch(JSON.stringify(listed), OLD_NAME);
    // Its address is a machine's, and keeps the name it began with.
    assert.equal(listed.resources[0]?.uri, VIEW_URI);
    assert.match(VIEW_URI, /^ui:\/\/shapescript\/view-/);
    const read = await ask<{
      contents: { _meta: Record<string, unknown> }[];
    }>("resources/read", { uri: VIEW_URI });
    const meta = read.contents[0]?._meta ?? {};
    assert.match(
      String(meta["openai/widgetDescription"]),
      /read its Mulmo3DScript source/,
    );
    assert.doesNotMatch(JSON.stringify(meta), OLD_NAME);
  });

  it("says Mulmo3DScript when a script is missing", async () => {
    const result = await callTool(CHECK_TOOL, {});
    assert.match(wordsOf(result), /the Mulmo3DScript source, as a string/);
    assert.doesNotMatch(wordsOf(result), OLD_NAME);
  });

  it("answers a version it does not know with its newest", async () => {
    const result = await ask<{ protocolVersion: string }>("initialize", {
      protocolVersion: "1999-01-01",
    });
    assert.equal(result.protocolVersion, "2025-11-25");
  });

  it("says the version its package.json says", () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../package.json"), "utf8"),
    ) as { version: string };
    assert.equal(SERVER_VERSION, manifest.version);
    // The widget cache key is independent of the server release.
    assert.equal(VIEW_URI, "ui://shapescript/view-0.18.0-r72.html");
    const view = readFileSync(
      join(import.meta.dirname, "../src/view/view.ts"),
      "utf8",
    );
    assert.ok(view.includes(`version: "${manifest.version}"`));
  });
});

describe("the tools", () => {
  it("lists six, all read-only, and only the present tool has the view", async () => {
    const { tools } = await ask<{ tools: Tool[] }>("tools/list");
    assert.deepEqual(
      tools.map((tool) => tool.name),
      [
        GUIDE_TOOL,
        "list_features",
        "get_feature",
        "search_features",
        CHECK_TOOL,
        PRESENT_TOOL,
        "list_characters",
        MOTION_TOOL,
        "list_shots",
        "search_shots",
        "get_shot",
        "get_timeline",
        "get_exploded_view",
      ],
    );
    for (const tool of tools)
      assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    const withView = tools.filter((tool) => tool._meta?.ui);
    assert.deepEqual(
      withView.map((tool) => tool.name),
      [PRESENT_TOOL],
    );
    // Both spellings of "this tool has a view": the standard one and ChatGPT's.
    assert.equal(withView[0]?._meta?.ui?.resourceUri, VIEW_URI);
    assert.equal(withView[0]?._meta?.["openai/outputTemplate"], VIEW_URI);
  });

  it("keeps the default guide compact and advertises feature discovery", async () => {
    const quick = wordsOf(await callTool(GUIDE_TOOL, {}));
    assert.ok(quick.length < 3500);
    assert.match(quick, /search_features/);
    assert.match(quick, /rainbow, water/);
    assert.match(quick, /topic:"full"/);
    assert.equal(
      quick,
      wordsOf(await callTool(GUIDE_TOOL, { topic: "overview" })),
    );
    const init = await ask<{ instructions: string }>("initialize", {
      protocolVersion: "2025-06-18",
    });
    assert.match(init.instructions.slice(0, 500), /search_features/);
  });

  it("routes lettering and movie title requests to named fonts before scripting", async () => {
    const init = await ask<{ instructions: string }>("initialize", {
      protocolVersion: "2025-06-18",
    });
    for (const start of [
      init.instructions,
      wordsOf(await callTool(GUIDE_TOOL, {})),
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
    ]) {
      assert.match(
        start.slice(0, 500),
        /font.*get_feature\(\{name:"text"\}\).*get_feature\(\{name:"overlay"\}\)/,
      );
    }
    for (const [name, queries] of [
      ["text", ["立体文字", "看板", "3D title", "lettering"]],
      ["overlay", ["テロップ", "字幕", "title", "subtitles", "credits"]],
    ] as const) {
      const detail = wordsOf(await callTool("get_feature", { name }));
      const example = detail.split("\n\n")[0] ?? "";
      assert.match(example, /font "/);
      assert.match(detail, name === "text" ? /half the depth/ : /1080/);
      for (const query of queries) {
        const result = wordsOf(await callTool("search_features", { query }));
        assert.ok(result.startsWith(example), query);
        assert.match(
          result,
          /Noto Sans JP.*Noto Serif JP.*Zen Maru Gothic.*Great Vibes/,
        );
      }
    }
    for (const query of [
      "書体",
      "筆記体",
      "fonts",
      "Great Vibes",
      "Noto Serif JP",
    ]) {
      const result = wordsOf(await callTool("search_features", { query }));
      assert.match(result, /text \{[\s\S]*overlay \{/);
    }
  });

  it("lists and retrieves every indexed feature and checks its example", async () => {
    const all = wordsOf(await callTool("list_features", {}));
    const quick = wordsOf(await callTool(GUIDE_TOOL, {}));
    const init = await ask<{ instructions: string }>("initialize", {
      protocolVersion: "2025-06-18",
    });
    assert.match(init.instructions.slice(0, 500), /海面 → water/);
    assert.equal(
      new Set(features.map((f) => f.name.toLowerCase())).size,
      features.length,
    );
    for (const f of features) {
      assert.ok(all.includes(`- ${f.name} — ${f.description}`), f.name);
      assert.ok(
        quick.includes(f.name) && init.instructions.includes(f.name),
        f.name,
      );
      const answer = wordsOf(await callTool("get_feature", { name: f.name }));
      assert.ok(f.example && answer.startsWith(f.example + "\n\n"), f.name);
      assert.ok(
        answer.includes(f.description) && answer.length <= 8000,
        f.name,
      );
      const built = await callTool(CHECK_TOOL, { script: f.example });
      assert.ok(!built.isError, f.name + " " + wordsOf(built));
    }
  });

  it("finds volume effects and volumetric cloud families in both languages", async () => {
    for (const query of [
      "体積レンダリング",
      "朝霧",
      "湯気",
      "densityAt",
      "自己遮蔽",
      "curlNoise",
      "worley3D",
      "volumetric",
    ]) {
      assert.match(
        wordsOf(await callTool("search_features", { query })),
        /export define MorningMist volume/,
      );
    }
    for (const query of ["積乱雲", "雲海", "supercell", "雲", "clouds"]) {
      assert.match(
        wordsOf(await callTool("search_features", { query })),
        /sky \{[^}]+\}\nvolume \{\s+type cumulus/,
      );
    }
  });

  it("filters the catalog and resolves keywords to the same detail", async () => {
    const environment = wordsOf(
      await callTool("list_features", { category: "Environment" }),
    );
    assert.match(environment, /water .*海面/);
    assert.doesNotMatch(environment, /^- clouds\b/m);
    assert.equal(
      wordsOf(await callTool("get_feature", { name: "clouds" })),
      wordsOf(await callTool("get_feature", { name: "volume" })),
    );
    assert.doesNotMatch(environment, /camera/);
    const detail = wordsOf(await callTool("get_feature", { name: "Water" }));
    for (const query of ["海面を描く", "波", "ＯＣＥＡＮ"])
      assert.equal(
        wordsOf(await callTool("search_features", { query })),
        detail,
      );
    for (const name of [
      undefined,
      42,
      "",
      "unknown",
      "constructor",
      "__proto__",
    ])
      assert.ok((await callTool("get_feature", { name })).isError);
    assert.ok(
      (await callTool("list_features", { category: "unknown" })).isError,
    );
  });

  it("teaches postprocess looks, vignette, grain and motion blur in both languages", async () => {
    for (const [query, syntax] of [
      ["映画風にしたい", "look cinematic"],
      ["ノワール", "look cinematic"],
      ["cinematic look", "look cinematic"],
      ["周辺減光", "vignette .4"],
      ["ビネット", "vignette .4"],
      ["フィルムグレイン", "grain .25"],
      ["add film grain", "grain .25"],
      ["モーションブラーをかけて", "motionBlur .5"],
      ["被写体ぶれ", "motionBlur .5"],
      ["motion blur", "motionBlur .5"],
      ["Motion-Blur for the animation", "motionBlur .5"],
    ] as const) {
      const answer = wordsOf(await callTool("search_features", { query }));
      const [example] = answer.split("\n\n");
      assert.ok(example?.includes(syntax), query + "\n" + example);
      // The reference's own lines on the film grade follow the example.
      assert.match(answer, /In postprocess add focus[^\n]*motionBlur 0\.\.1/);
      const built = await callTool(CHECK_TOOL, { script: example });
      assert.ok(!built.isError, query + " " + wordsOf(built));
    }
    for (const name of ["look", "vignette", "grain", "motionBlur"]) {
      const answer = wordsOf(await callTool("get_feature", { name }));
      assert.match(answer, /^(postprocess|animate) \{/);
      assert.match(answer, /Cinematography \/ /);
      assert.match(answer, /look cinematic, noir, vintage, dream, vivid/);
    }
    assert.match(
      wordsOf(await callTool("get_feature", { name: "postprocess" })),
      /look, vignette, grain, motionBlur/,
    );
    // Wood keeps its own grain.
    const wood = wordsOf(await callTool("search_features", { query: "木目" }));
    assert.match(wood.split("\n\n")[0] ?? "", /material wood\ngrain y/);
    assert.match(
      wordsOf(await callTool("search_features", { query: "wood grain" })),
      /^cube \{\nmaterial wood/,
    );
  });

  it("finds the glsl height by the words for relief, in both languages", async () => {
    const sine =
      'glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }"';
    const detail = wordsOf(await callTool("get_feature", { name: "glsl" }));
    assert.ok(detail.startsWith(`sphere {\n${sine}\n}\n\n`), detail);
    assert.match(detail, /Surfaces \/ glsl — /);
    // The reference's own line follows: what `w` is, and what it is not.
    assert.match(detail, /signed height in p's units/);
    assert.match(detail, /not an opacity/);
    // And what reads one: an older CLI or View refuses it at its line.
    assert.ok(
      detail.includes(
        "vec4 shade requires Mulmo3D 8.28.0+: if it is rejected, update an older CLI or reload the current View.",
      ),
      detail,
    );
    // The five-argument form is taught beside it, with what reads it: the
    // feature's own line and the reference's.
    assert.ok(
      detail.includes(
        "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)",
      ),
      detail,
    );
    assert.match(detail, /params \.28 \.004 6 0/);
    assert.match(
      detail,
      /time the scene's seconds \(0 in a scene with no motion\)/,
    );
    assert.ok(
      detail.includes(
        "A shade of five arguments (vec4 params, float time) and a params line require Mulmo3D 8.29.0+: if they are rejected, update an older CLI or reload the current View.",
      ),
      detail,
    );
    assert.match(detail, /a function gives a scene no length/);
    for (const query of ["設定値", "動く模様", "params", "shader uniform"]) {
      const answer = wordsOf(await callTool("search_features", { query }));
      assert.ok(answer.includes(sine), query + "\n" + answer.slice(0, 300));
    }
    for (const query of [
      "凹凸",
      "高さ",
      "bump",
      "height",
      "革の凹凸をつけたい",
      "surface height",
    ]) {
      const answer = wordsOf(await callTool("search_features", { query }));
      assert.ok(answer.includes(sine), query + "\n" + answer.slice(0, 300));
      assert.ok(answer.length <= 8000, query);
    }
    // A noise's bump is still found by its word, beside it.
    assert.match(
      wordsOf(await callTool("search_features", { query: "bump" })),
      /sphere \{ noise bump \.3 \}/,
    );
    // A height map is the terrain's, as it was.
    assert.match(
      wordsOf(await callTool("search_features", { query: "高さマップ" })),
      /^terrain \{/,
    );
    const built = await callTool(CHECK_TOOL, {
      script: `sphere {\n${sine}\n}`,
    });
    assert.ok(!built.isError, wordsOf(built));
  });

  it("finds reusable optical planes by name and in both languages", async () => {
    for (const answer of [
      await callTool("get_feature", { name: "surface" }),
      await callTool("search_features", { query: "雨粒" }),
      await callTool("search_features", { query: "puddle" }),
    ]) {
      const text = wordsOf(answer);
      assert.match(text, /export define Pool surface/);
      assert.match(text, /lifetime/);
      const built = await callTool(CHECK_TOOL, {
        script: text.split("\n\n")[0],
      });
      assert.equal(built.structuredContent?.ok, true, wordsOf(built));
    }
  });

  it("finds built-ins and serves working examples for water and rainbows", async () => {
    for (const [query, keyword] of [
      ["海面", "water"],
      ["二重虹", "rainbow"],
    ] as const) {
      const answer = wordsOf(await callTool("search_features", { query }));
      assert.ok(answer.includes(keyword + " {"));
      assert.ok(answer.length < 2000);
      const built = await callTool(CHECK_TOOL, {
        script: answer.split("\n\n")[0],
      });
      assert.ok(!built.isError, wordsOf(built));
    }
    // The winter blocks, by a Japanese and an English word each: the first
    // answer is a script that builds.
    for (const [query, block] of [
      ["雪原", "snowfield"],
      ["snowy footprints", "snowfield"],
      ["山小屋を建てる", "cottage"],
      ["log cabin", "cottage"],
      ["樹氷", "snowpine"],
      ["firs", "snowpine"],
      ["雪山の稜線", "ridge"],
      ["alpine mountains", "ridge"],
    ] as const) {
      const answer = wordsOf(await callTool("search_features", { query }));
      assert.ok(answer.startsWith(block + " {\n"), query);
      assert.match(answer, /- Winter root blocks/, query);
      assert.ok(answer.length <= 8000, query);
      const built = await callTool(CHECK_TOOL, {
        script: answer.split("\n\n")[0],
      });
      assert.ok(!built.isError, query + " " + wordsOf(built));
    }
    // A penguin is no built-in: the catalog has none, no query answers with
    // one, and a script that writes the block is refused as an unknown shape.
    assert.doesNotMatch(JSON.stringify(features), /penguin|ペンギン/i);
    assert.doesNotMatch(
      wordsOf(await callTool("list_features", {})),
      /penguin|ペンギン/i,
    );
    assert.ok((await callTool("get_feature", { name: "penguin" })).isError);
    for (const query of ["penguin", "ペンギン", "penguin with a lantern"])
      assert.doesNotMatch(
        wordsOf(await callTool("search_features", { query })),
        /penguin \{/,
        query,
      );
    assert.doesNotMatch(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /\bpenguin \{/,
    );
    const refused = await callTool(CHECK_TOOL, {
      script: "penguin {\n  height 2\n}",
    });
    assert.equal((refused.structuredContent as { ok: boolean }).ok, false);
    assert.match(wordsOf(refused), /Unknown shape: penguin/);
    for (const [query, match] of [
      ["ocean", /water \{/],
      ["雲", /cirrus/],
      ["天の川", /milkyWay/],
      ["物理演算", /physics/],
      ["影", /shadow true/],
      ["木目", /grain/],
      ["芝生", /fairway/],
      ["PARTICLES", /particles glow/],
      ["LiDAR", /target "Course"[\s\S]*boundary \{/],
      ["実測地形", /surface \{ model "model.glb"/],
      ["xxxxunknown", /No matching section/],
    ] as const) {
      const answer = wordsOf(await callTool("search_features", { query }));
      assert.match(answer, match);
      assert.ok(answer.length <= 8000);
    }
    for (const query of [undefined, 42, " ", "a".repeat(101)])
      assert.ok((await callTool("search_features", { query })).isError);
    assert.ok((await callTool(GUIDE_TOOL, { topic: "invalid" })).isError);
  });

  it("gives the engine's own reference as the guide, with this server's notes first", async () => {
    const words = wordsOf(await callTool(GUIDE_TOOL, { topic: "full" }));
    assert.ok(words.startsWith("# Before you write"));
    assert.match(words, /## SYNTAX OVERVIEW/);
    assert.match(words, /### CSG Operations/);
    assert.match(words, new RegExp(PRESENT_TOOL));
  });

  it("says in the instructions, the guide and the tool that a vrm has no 3D file but can be saved as a movie", async () => {
    const init = await ask<{ instructions: string }>("initialize", {
      protocolVersion: "2025-06-18",
    });
    const { tools } = await ask<{ tools: Tool[] }>("tools/list");
    const present = tools.find((tool) => tool.name === PRESENT_TOOL);
    const said = [
      init.instructions,
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      present?.description ?? "",
    ];
    for (const text of said) {
      assert.match(text, /no 3D file download/);
      assert.match(text, /Save Movie/);
    }
    assert.match(init.instructions, /silent GIF of its first 10 s/);
    assert.match(init.instructions, /device's own text-to-speech is not/);
    assert.match(init.instructions, /captions are not burned in/);
    assert.doesNotMatch(
      said.join("\n"),
      /has no downloads|cannot be downloaded/,
    );
  });
});

describe("check_shapescript", () => {
  it("reports what was built, and shows nothing", async () => {
    const result = await callTool(CHECK_TOOL, { script: CUT });
    assert.notEqual(result.isError, true);
    const words = wordsOf(result);
    assert.match(words, /^The script builds\./);
    assert.match(words, /Size 2 x 2 x 2 units/);
    assert.match(words, /`difference` of 2 shapes removed/);
    // The engine's own first line (where it saved, or the title) is not passed on.
    assert.doesNotMatch(
      words,
      /Created 3D visualization|Saved (?:Mulmo3DScript|ShapeScript)/,
    );
    assert.equal(result._meta, undefined);
    const structured = result.structuredContent as {
      ok: boolean;
      report: { triangles: number };
    };
    assert.equal(structured.ok, true);
    assert.ok(structured.report.triangles > 0);
  });

  it("names the line of a mistake", async () => {
    const result = await callTool(CHECK_TOOL, {
      script: "cube {\n    size 1\n",
    });
    const structured = result.structuredContent as {
      ok: boolean;
      error: { code: string; line?: number };
    };
    assert.equal(structured.ok, false);
    assert.equal(structured.error.code, "PARSE_ERROR");
    assert.equal(typeof structured.error.line, "number");
    assert.match(wordsOf(result), /does not build \(line \d+/);
  });

  it("says a cut that removed nothing, and to correct it before showing", async () => {
    const result = await callTool(CHECK_TOOL, {
      script: `difference {
    cube
    sphere {
        position 5 0 0
    }
}`,
    });
    const words = wordsOf(result);
    assert.match(words, /Warnings:/);
    assert.match(words, /removed nothing/);
    assert.match(words, /Correct each warning/);
  });

  it("says which kind of mistake it is, as the engine's own tool does", async () => {
    const codeOf = async (script: string) =>
      (
        (await callTool(CHECK_TOOL, { script })).structuredContent as {
          error: { code: string; message: string };
        }
      ).error;
    assert.equal(
      (await codeOf("cube { size missing }")).code,
      "EVALUATION_ERROR",
    );
    const limit = await codeOf("for i in 1 to 200000 {\n    cube\n}");
    assert.equal(limit.code, "LIMIT_EXCEEDED", limit.message);
  });

  it("builds thousands of one part, which the engine builds once", async () => {
    // 6,000 spheres are 6.5M vertices drawn: refused before repeats shared
    // a geometry. Nothing is drawn of it; the report stands.
    const script = "for i in 1 to 6000 {\n    translate 1.5 0 0\n    sphere\n}";
    const result = await callTool(CHECK_TOOL, { script });
    const structured = result.structuredContent as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(structured.ok, true, structured.error?.message);
    assert.deepEqual(
      result.content.map((part) => part.type),
      ["text"],
    );
    assert.match(wordsOf(result), /No picture came with this answer/);
    // Past what is drawn, it is refused with the ceiling and what to do.
    const limit = (
      (
        await callTool(CHECK_TOOL, {
          script: "detail 256\nfor i in 1 to 400 {\n    sphere\n}",
        })
      ).structuredContent as { error: { code: string; message: string } }
    ).error;
    assert.equal(limit.code, "LIMIT_EXCEEDED");
    assert.match(
      limit.message,
      /exceeds 20000000 drawn vertices: .* — lower `detail` or use fewer shapes/,
    );
  });

  it("refuses no script, and one too long, before building", async () => {
    const none = await callTool(CHECK_TOOL, {});
    assert.equal(
      (none.structuredContent as { error: { code: string } }).error.code,
      "INVALID_ARGUMENT",
    );
    const long = await callTool(CHECK_TOOL, {
      script: `// ${"x".repeat(MOST_SCRIPT_BYTES)}\ncube`,
    });
    assert.equal(
      (long.structuredContent as { error: { code: string } }).error.code,
      "LIMIT_EXCEEDED",
    );
  });
});

describe("a model that impacts play", () => {
  const DROP = `physics {
    duration 2
    restitution 0
    box {
        name "bar"
        position 0 -0.1 0
        size 2 0.2 2
        sound marimba "C5"
    }
    ball {
        radius 0.25
        position 0 1.25 0
    }
}`;

  it("is written about in the guide, and answered with what sounds and when", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- sound \(not upstream's: .*\n[\s\S]*sound marimba "C5" 0\.8/,
    );
    for (const tool of [CHECK_TOOL]) {
      const said = wordsOf(
        await callTool(tool, { title: "Bar", script: DROP }),
      );
      assert.match(
        said,
        /Impacts that sound: 1 \(0\.45 s box "bar" marimba C5 at 0\.8\)\./,
      );
      assert.match(said, /silent until the user presses its sound button/);
    }
  });

  it("is refused with the line of a sound that cannot be played", async () => {
    const refused = await callTool(CHECK_TOOL, {
      script: DROP.replace("C5", "C9"),
    });
    assert.equal(refused._meta?.shape, undefined);
    assert.match(wordsOf(refused), /`sound` \(line 8\).*does not reach C9/);
  });
});

describe("a model with a skeleton", () => {
  const ARM = `skeleton {
    bone "arm" {
        key 0 orientation 0
        key 1 orientation 0.25
        cube
        bone "hand" { position 0 1 0 }
    }
    attach "hand" { sphere }
}`;

  it("is written about in the guide, and answered with its bones", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- skeleton [\s\S]*bone "hips" \{[\s\S]*attach /,
    );
    for (const tool of [CHECK_TOOL])
      assert.match(
        wordsOf(await callTool(tool, { title: "Arm", script: ARM })),
        /Skeleton \(line 1\): 2 bones, 1 with motion: arm \(hand\)\./,
      );
  });

  it("is refused with the line of an attach to no bone", async () => {
    const refused = await callTool(CHECK_TOOL, {
      script: ARM.replace('attach "hand"', 'attach "foot"'),
    });
    assert.equal(refused._meta?.shape, undefined);
    assert.match(wordsOf(refused), /`attach "foot"` \(line 8\).*"arm", "hand"/);
  });

  it("is told how its feet are held, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- ik \(in a skeleton[\s\S]*pole 1 0 0[\s\S]*lock n \/ 2/,
    );
    const leg = (reach: number) => `skeleton {
    bone "thigh" {
        bone "shin" {
            position 0 -1 0
            bone "foot" {
                position 0 -1 0
                cube
            }
        }
    }
    ik "foot" {
        pole 1 0 0
        lock 0 1 position 0 ${-reach} 0
    }
}`;
    for (const tool of [CHECK_TOOL]) {
      const answer = async (reach: number) =>
        wordsOf(await callTool(tool, { title: "Leg", script: leg(reach) }));
      assert.match(
        await answer(1.5),
        /IK: foot by thigh and shin, 1 lock held within 0\.0001\./,
      );
      assert.match(await answer(3), /`ik "foot"` \(line 11\) is out of reach/);
    }
  });

  it("is told how one mesh bends over its bones, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- skinned \(in a skeleton[\s\S]*skinned \{\n\s+smoothUnion \{/,
    );
    const arm = (lines: string) => `skeleton {
    bone "upper" {
        bone "lower" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.5
        }
    }
    skinned {
        ${lines}
        cylinder {
            position 0 1 0
            size 0.4 2 0.4
        }
    }
}`;
    for (const tool of [CHECK_TOOL]) {
      const answer = async (lines: string, time?: number) =>
        callTool(tool, {
          title: "Arm",
          script: arm(lines),
          ...(time === undefined ? {} : { time }),
        });
      assert.match(
        wordsOf(await answer("blend 0.25")),
        /Skinned: line 9, \d+ vertices \(\d+ added to bend\), bends at lower \(blend 0\.25\)\./,
      );
      const refused = wordsOf(await answer('bones "elbow"'));
      assert.match(
        refused,
        /`bones` \(line 10\) names no bone.*"upper", "lower"/,
      );
    }
  });

  it("is told of ready-made characters, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- rig \(not upstream's[\s\S]*rig quadruped \{[\s\S]*clip walk repeat 4/,
    );
    for (const tool of [CHECK_TOOL]) {
      const answer = async (lines: string) =>
        wordsOf(
          await callTool(tool, {
            title: "Walker",
            script: `rig humanoid {\n${lines}\n}`,
          }),
        );
      assert.match(
        await answer("legs 1.2\nclip walk repeat 2"),
        /Rig \(line 1\): humanoid, 1\.8 high, 17 bones: hips, spine, chest, neck, head; upper arm, forearm, hand, thigh, shin, foot \(left, right\)\. walk x 2: [\d.]+ s, [\d.]+ forward, feet planted within 0\.000\d+\./,
      );
      assert.match(
        await answer("clip walk speed 2 duration 3"),
        /`rig` \(line 1\) gives its `clip` a `speed` and a `duration`/,
      );
    }
  });

  it("is told of dances to the music, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- dance \(not upstream's[\s\S]*jingle \{[\s\S]*rig robot \{[\s\S]*sidestep beats 4 left with wave right/,
    );
    for (const tool of [CHECK_TOOL]) {
      const answer = async (lines: string) =>
        wordsOf(
          await callTool(tool, {
            title: "Dancer",
            script: `jingle {\ntempo 140\nmarimba "C4 E4 G4 E4"\n}\nrig chibi {\ndance {\n${lines}\n}\n}`,
          }),
        );
      assert.match(
        await answer("tap beats 4\nspin beats 4 right with jazz"),
        /Dance at 140 beats a minute, 4 a bar: 2 bars \(8 beats\), 3\.43 s: tap 4, spin 4 right with jazz; it ends where it began, so it loops without a jump; feet planted within 0\.000\d+\./,
      );
      assert.match(
        await answer("tap beats 4 with juggle"),
        /`with` is one of wave, jazz, clap, point, hips, cheer, cheek, nod, not `juggle`/,
      );
    }
  });

  it("is told of hair that sways, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- sway \(not upstream's[\s\S]*sway "pigtail " side \{[\s\S]*collide "head"/,
    );
    const STRAND = `skeleton {\nduration 2\nbone "hand" {\nposition 0 2 0\nmotion position 0.6 * sin(pi * time) 0 0\ncube { size 0.1 }\nbone "s 1" {\nposition 0 -0.3 0\nbone "s 2" {\nposition 0 -0.3 0\nbone "s 3" {\nposition 0 -0.3 0\n}\n}\n}\n}\nSWAY\n}`;
    for (const tool of [CHECK_TOOL]) {
      const answer = async (sway: string) =>
        wordsOf(
          await callTool(tool, {
            title: "Strand",
            script: STRAND.replace("SWAY", sway),
          }),
        );
      assert.match(
        await answer('sway "s 1" { damping 3 }'),
        /Sway: "s 1" to "s 3" \(2 turned, 0 colliders\), up to \d+° from rest, settled in \d+ warm-up loops?\./,
      );
      assert.match(
        await answer('sway "s 1" { collide "nose" radius 0.1 }'),
        /`sway "s 1"` \(line 17\) puts its `collide` on line 17 on "nose", which is no bone/,
      );
    }
  });

  it("is told of a camera and lights that move, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- Directed camera and stage lights \(not upstream's\)[\s\S]*key bar 4 cut position[\s\S]*target "lead\/head"/,
    );
    const SHOT = `animate {\nname "box"\nkey 0 position 0\nkey 4 position 2\ncube\n}\ncamera {\nKEYS\n}\nlight {\nposition 0 4 0\ntarget "box"\nkey 0 color red\nkey 2 color blue\n}`;
    for (const tool of [CHECK_TOOL]) {
      const answer = async (keys: string) =>
        wordsOf(
          await callTool(tool, {
            title: "Shot",
            script: SHOT.replace("KEYS", keys),
          }),
        );
      assert.match(
        await answer(
          'key 0 position 0 1 5 target "box"\nkey 2 cut position 3 1 5',
        ),
        /Stage: the camera moves: 2 keys to 2 s \(1 cut\), linear, following "box"\. 1 light moves: a spot light, 2 keys to 2 s, linear, following "box"\./,
      );
      assert.match(
        await answer('key 0 position 0 1 5 target "nobody"'),
        /`target "nobody"` is not in the model/,
      );
    }
  });

  it("is told of characters that speak, in the guide and in an answer", async () => {
    assert.match(
      wordsOf(await callTool(GUIDE_TOOL, { topic: "full" })),
      /- dialogue \(not upstream's[\s\S]*speech device[\s\S]*16 kHz mono 8-bit[\s\S]*line "idol" at bar 1 "こんにちは!"/,
    );
    const SAID = `dialogue {\nLINES\n}\nrig anime {\nname "host"\n}`;
    for (const tool of [CHECK_TOOL]) {
      const answer = async (lines: string) =>
        wordsOf(
          await callTool(tool, {
            title: "Lines",
            script: SAID.replace("LINES", lines),
          }),
        );
      assert.match(
        await answer('speech device\nline "host" at 1 "こんにちは"'),
        /Dialogue: 1 line by "host" \(1 said by the device's own voice where it has one\), 0\.6 s said, 4 mouth keys; captions in the viewers and as WebVTT\./,
      );
      assert.match(
        await answer('line "host" at 1 "Hi" audio "AB"'),
        /`dialogue` \(line 1\): the `line` on line 2 its `audio` is not base64/,
      );
    }
  });
});

describe("present_shapescript", () => {
  it("shows a model: the script for the view alone, and no report of a build", async () => {
    const result = await callTool(PRESENT_TOOL, { title: "Cut", script: CUT });
    assert.notEqual(result.isError, true);
    assert.deepEqual(result._meta, { shape: { title: "Cut", script: CUT } });
    // What the model reads has neither a report (nothing was built here) nor
    // its own script again.
    assert.deepEqual(result.structuredContent, { title: "Cut", built: false });
    const words = wordsOf(result);
    assert.doesNotMatch(words, /Size 2 x 2 x 2 units/);
    assert.equal(words.includes("size 2.5"), false);
    assert.match(words, /It was not built/);
    // Whether a host drew the view is not known here, so it is not claimed.
    assert.doesNotMatch(words, /is shown to the user/);
    // No picture comes with it: the check's report is where a build is read.
    assert.ok(result.content.every((part) => part.type === "text"));
    assert.match(
      wordsOf(await callTool(CHECK_TOOL, { script: CUT })),
      /Size 2 x 2 x 2 units/,
    );
  });

  it("gives no link to play where no draft is kept", async () => {
    const result = await callTool(PRESENT_TOOL, { title: "Cut", script: CUT });
    assert.notEqual(result.isError, true);
    const structured = result.structuredContent as {
      draft?: string;
      playbackUrl?: string;
    };
    assert.equal(structured.draft, undefined);
    assert.equal(structured.playbackUrl, undefined);
    assert.doesNotMatch(JSON.stringify(result), /\/movie\/open/);
  });

  it("does not show a script that does not parse; what does not build is the check's to say", async () => {
    const result = await callTool(PRESENT_TOOL, {
      title: "Broken",
      script: 'cube { color "red }',
    });
    assert.equal(result.isError, true);
    assert.equal(result._meta, undefined);
    assert.match(wordsOf(result), /was not shown/);
    assert.match(wordsOf(result), /Unterminated string literal/);
    const script = "cube { size missing }";
    assert.ok((await callTool(PRESENT_TOOL, { title: "B", script }))._meta);
    assert.match(
      wordsOf(await callTool(CHECK_TOOL, { script })),
      /Undefined variable: missing/,
    );
  });

  it("shows a model without its warnings, which the check says to correct", async () => {
    const script = `difference {
    cube
    sphere {
        position 5 0 0
    }
}`;
    const result = await callTool(PRESENT_TOOL, { title: "Miss", script });
    assert.notEqual(result.isError, true);
    assert.ok(result._meta);
    assert.doesNotMatch(wordsOf(result), /built with warnings|Correct each/);
    assert.match(
      wordsOf(await callTool(CHECK_TOOL, { script })),
      /Correct each warning/,
    );
  });

  it("says to tell the user of commands that were not drawn", async () => {
    const script = 'texture "wood.png"\ncube';
    for (const tool of [CHECK_TOOL]) {
      const words = wordsOf(await callTool(tool, { title: "T", script }));
      assert.match(words, /Not rendered: /, tool);
      assert.match(words, /tell the user what is missing/, tool);
    }
    assert.doesNotMatch(
      wordsOf(await callTool(PRESENT_TOOL, { title: "T", script: "cube" })),
      /what is missing/,
    );
  });

  it("gives a model with no title one", async () => {
    const result = await callTool(PRESENT_TOOL, { script: "cube" });
    assert.equal(
      (result._meta as { shape: { title: string } }).shape.title,
      "3D model",
    );
  });
});

describe("the view", () => {
  type Read = {
    contents: {
      uri: string;
      mimeType: string;
      text: string;
      _meta: Record<string, unknown> & {
        ui: { csp: { resourceDomains: string[]; connectDomains: string[] } };
      };
    }[];
  };

  it("is listed, and read as an MCP Apps page", async () => {
    const { resources } = await ask<{ resources: { uri: string }[] }>(
      "resources/list",
    );
    assert.deepEqual(
      resources.map((one) => one.uri),
      [VIEW_URI, ...EARLIER_VIEW_URIS],
    );
    const { contents } = await ask<Read>("resources/read", { uri: VIEW_URI });
    assert.equal(contents[0]?.text, VIEW_HTML);
    assert.equal(contents[0]?.mimeType, "text/html;profile=mcp-app");
  });

  it("asks for no origin by itself, and tells ChatGPT whose it is", async () => {
    const { contents } = await ask<Read>("resources/read", { uri: VIEW_URI });
    const meta = contents[0]?._meta;
    // (But for the bundled avatar's and the speech Worker's files, and the
    // blob: its textures are.)
    assert.deepEqual(meta?.ui.csp, {
      resourceDomains: ["https://share.mulmocast.com", "blob:"],
      connectDomains: [
        "https://share.mulmocast.com",
        "blob:",
        "https://*.oaiusercontent.com",
        "https://oaiusercontent.com",
      ],
    });
    assert.deepEqual(
      (meta?.ui as { permissions?: unknown }).permissions,
      { clipboardWrite: {} },
      "the Copy button's permission is asked for",
    );
    assert.deepEqual(meta?.["openai/widgetCSP"], {
      resource_domains: ["https://share.mulmocast.com", "blob:"],
      connect_domains: [
        "https://share.mulmocast.com",
        "blob:",
        "https://*.oaiusercontent.com",
        "https://oaiusercontent.com",
      ],
    });
    assert.equal(meta?.["openai/widgetDomain"], "https://shapes.example");
  });

  it("asks for the origins a deployment names", async () => {
    const response = await post(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "resources/read",
        params: { uri: VIEW_URI },
      },
      { ...env, viewDomains: ["https://cdn.example"] },
    );
    const answered = (await response.json()) as { result: Read };
    assert.deepEqual(answered.result.contents[0]?._meta.ui.csp, {
      resourceDomains: [
        "https://cdn.example",
        "https://share.mulmocast.com",
        "blob:",
      ],
      connectDomains: [
        "https://cdn.example",
        "https://share.mulmocast.com",
        "blob:",
        "https://*.oaiusercontent.com",
        "https://oaiusercontent.com",
      ],
    });
  });

  it("answers the addresses of earlier releases with the view of today, under the address asked by", async () => {
    const now = await ask<Read>("resources/read", { uri: VIEW_URI });
    assert.equal(now.contents[0]?.uri, VIEW_URI);
    assert.equal(VIEW_URI, "ui://shapescript/view-0.18.0-r72.html");
    assert.deepEqual(EARLIER_VIEW_URIS, [
      "ui://shapescript/view-0.18.0-r71.html",
      "ui://shapescript/view-0.18.0-r70.html",
      "ui://shapescript/view-0.18.0-r69.html",
      "ui://shapescript/view-0.18.0-r68.html",
      "ui://shapescript/view-0.18.0-r67.html",
      "ui://shapescript/view-0.18.0-r66.html",
      "ui://shapescript/view-0.18.0-r65.html",
      "ui://shapescript/view-0.18.0-r64.html",
      "ui://shapescript/view-0.18.0-r63.html",
      "ui://shapescript/view-0.18.0-r62.html",
      "ui://shapescript/view-0.18.0-r61.html",
      "ui://shapescript/view-0.18.0-r60.html",
      "ui://shapescript/view-0.18.0-r59.html",
      "ui://shapescript/view-0.18.0-r58.html",
      "ui://shapescript/view-0.18.0-r57.html",
      "ui://shapescript/view-0.18.0-r56.html",
      "ui://shapescript/view-0.18.0-r55.html",
      "ui://shapescript/view-0.18.0-r54.html",
      "ui://shapescript/view-0.18.0-r53.html",
      "ui://shapescript/view-0.18.0-r52.html",
      "ui://shapescript/view-0.18.0-r51.html",
      "ui://shapescript/view-0.18.0-r50.html",
      "ui://shapescript/view-0.18.0-r49.html",
      "ui://shapescript/view-0.18.0-r48.html",
      "ui://shapescript/view-0.18.0-r47.html",
      "ui://shapescript/view-0.18.0-r46.html",
      "ui://shapescript/view-0.18.0-r45.html",
      "ui://shapescript/view-0.18.0-r44.html",
      "ui://shapescript/view-0.18.0-r43.html",
      "ui://shapescript/view-0.18.0-r42.html",
      "ui://shapescript/view-0.18.0-r41.html",
      "ui://shapescript/view-0.18.0-r40.html",
      "ui://shapescript/view-0.18.0-r39.html",
      "ui://shapescript/view-0.18.0-r38.html",
      "ui://shapescript/view-0.18.0-r37.html",
      "ui://shapescript/view-0.18.0-r36.html",
      "ui://shapescript/view-0.18.0-r35.html",
      "ui://shapescript/view-0.18.0-r34.html",
      "ui://shapescript/view-0.18.0-r33.html",
      "ui://shapescript/view-0.18.0-r32.html",
      "ui://shapescript/view-0.18.0-r31.html",
      "ui://shapescript/view-0.18.0-r30.html",
      "ui://shapescript/view-0.18.0-r29.html",
      "ui://shapescript/view-0.18.0-r28.html",
      "ui://shapescript/view-0.18.0-r27.html",
      "ui://shapescript/view-0.18.0-r26.html",
      "ui://shapescript/view-0.18.0-r25.html",
      "ui://shapescript/view-0.18.0-r24.html",
      "ui://shapescript/view-0.18.0-r23.html",
      "ui://shapescript/view-0.18.0-r22.html",
      "ui://shapescript/view-0.18.0-r21.html",
      "ui://shapescript/view-0.18.0-r20.html",
      "ui://shapescript/view-0.18.0-r19.html",
      "ui://shapescript/view-0.18.0-r18.html",
      "ui://shapescript/view-0.18.0-r17.html",
      "ui://shapescript/view-0.18.0-r16.html",
      "ui://shapescript/view-0.18.0-r15.html",
      "ui://shapescript/view-0.18.0-r14.html",
      "ui://shapescript/view-0.18.0-r13.html",
      "ui://shapescript/view-0.18.0-r12.html",
      "ui://shapescript/view-0.18.0-r11.html",
      "ui://shapescript/view-0.18.0-r10.html",
      "ui://shapescript/view-0.18.0-r9.html",
      "ui://shapescript/view-0.18.0-r8.html",
      "ui://shapescript/view-0.18.0-r7.html",
      "ui://shapescript/view-0.18.0-r6.html",
      "ui://shapescript/view-0.18.0-r5.html",
      "ui://shapescript/view-0.18.0-r4.html",
      "ui://shapescript/view-0.18.0-r3.html",
      "ui://shapescript/view-0.18.0-r2.html",
      "ui://shapescript/view-0.18.0.html",
      "ui://shapescript/view-0.17.0.html",
      "ui://shapescript/view-0.16.0.html",
      "ui://shapescript/view-0.15.0.html",
      "ui://shapescript/view-0.14.0.html",
      "ui://shapescript/view-0.13.0.html",
      "ui://shapescript/view-0.12.0.html",
      "ui://shapescript/view-0.11.0.html",
      "ui://shapescript/view-0.10.0.html",
      "ui://shapescript/view-0.9.0.html",
      "ui://shapescript/view-0.8.0.html",
      "ui://shapescript/view-0.7.0.html",
      "ui://shapescript/view-0.6.0.html",
      "ui://shapescript/view-0.5.0.html",
      "ui://shapescript/view-0.4.0.html",
      "ui://shapescript/view-0.3.0.html",
      "ui://shapescript/view-0.2.3.html",
      "ui://shapescript/view-0.2.2.html",
      "ui://shapescript/view-0.2.1.html",
      "ui://shapescript/view-0.2.0.html",
      "ui://shapescript/view-0.1.0.html",
    ]);
    for (const uri of EARLIER_VIEW_URIS) {
      const { contents } = await ask<Read>("resources/read", { uri });
      assert.equal(contents.length, 1);
      assert.equal(contents[0]?.uri, uri, "the address asked by");
      assert.equal(contents[0]?.text, VIEW_HTML);
      assert.equal(contents[0]?.mimeType, "text/html;profile=mcp-app");
      assert.deepEqual(contents[0]?._meta, now.contents[0]?._meta);
    }
  });

  it("lists today's view first, then every earlier address, with unique names; tools name only today's", async () => {
    const { resources } = await ask<{
      resources: { uri: string; name: string; mimeType: string }[];
    }>("resources/list");
    const { tools } = await ask<{ tools: Tool[] }>("tools/list");
    assert.deepEqual(
      resources.map((r) => r.uri),
      [VIEW_URI, ...EARLIER_VIEW_URIS],
    );
    assert.equal(resources[0]?.name, "view");
    assert.ok(
      resources.some((r) => r.uri === "ui://shapescript/view-0.2.0.html"),
    );
    assert.equal(new Set(resources.map((r) => r.name)).size, resources.length);
    for (const r of resources) assert.equal(r.mimeType, resources[0]?.mimeType);
    const said = JSON.stringify(tools);
    assert.ok(said.includes(VIEW_URI));
    for (const uri of EARLIER_VIEW_URIS) assert.ok(!said.includes(uri), uri);
    assert.ok(!EARLIER_VIEW_URIS.includes(VIEW_URI));
  });

  it("has nothing at another address", async () => {
    for (const uri of [
      "ui://shapescript/other.html",
      "ui://shapescript/view.html",
      "ui://shapescript/view-0.0.9.html",
      "ui://shapescript/view-0.2.4.html",
      "ui://shapescript/view-0.2.0.html?x",
      "ui://shapescript/VIEW-0.2.0.html",
      "ui://other/view-0.2.0.html",
      "",
      undefined,
      ["ui://shapescript/view-0.2.0.html"],
    ]) {
      const response = await post({
        jsonrpc: "2.0",
        id: 1,
        method: "resources/read",
        params: { uri },
      });
      const answered = (await response.json()) as {
        result?: unknown;
        error: { code: number };
      };
      assert.equal(answered.result, undefined, String(uri));
      assert.equal(answered.error.code, -32602, String(uri));
    }
  });
});

describe("the built view", () => {
  // (dist/view.html, where it is built: `yarn build`. CI builds before it
  // tests; without the file there is nothing to hold, and it is skipped.)
  const built = join(import.meta.dirname, "../dist/view.html");
  // (2 MB until the VRM loader came for the bundled avatar, at 2.14 MB.)
  const MOST_ANSWER_BYTES = 2_300_000;

  it(
    "is read as an answer under 2.3 MB, whole",
    { skip: !existsSync(built) && "dist/view.html is not built" },
    async (t) => {
      const html = readFileSync(built, "utf8");
      const response = await post(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "resources/read",
          params: { uri: VIEW_URI },
        },
        { view: async () => html },
      );
      const answer = await response.text();
      const bytes = Buffer.byteLength(answer);
      t.diagnostic(`resources/read answers with ${bytes} bytes`);
      assert.ok(bytes < MOST_ANSWER_BYTES, `${bytes} bytes`);
      const read = JSON.parse(answer) as {
        result: { contents: { text: string }[] };
      };
      assert.equal(read.result.contents[0]?.text, html);
      // The page is whole: one script, closed, with the engine's samples and
      // the MCP Apps client still in it.
      assert.equal(html.split("</script>").length - 1, 1);
      assert.match(html, /<\/script>\s*<\/body>\s*<\/html>\s*$/);
      assert.ok(html.includes("shapescript-view"));
    },
  );

  it(
    "has its schema library once, in English alone",
    { skip: !existsSync(built) && "dist/view.html is not built" },
    () => {
      // The MCP Apps client made ready to use (`ext-apps/app-with-deps`) has
      // all of zod in it, in some fifty languages: 380 kB nothing here reads.
      const html = readFileSync(built, "utf8");
      const english = /Invalid input: expected \$\{[^}]*\}, received/g;
      assert.equal(html.match(english)?.length, 1, "copies of zod");
      assert.ok(!html.includes("Неверный ввод"), "zod's Russian");
    },
  );
});

describe("the transport", () => {
  it("does not answer a notification", async () => {
    const response = await post({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    assert.equal(response.status, 202);
    assert.equal(await response.text(), "");
  });

  it("answers a batch in the order asked, notifications left out", async () => {
    const response = await post([
      { jsonrpc: "2.0", id: "a", method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: "b", method: "tools/list" },
    ]);
    const answered = (await response.json()) as { id: string }[];
    assert.deepEqual(
      answered.map((one) => one.id),
      ["a", "b"],
    );
  });

  it("says what it does not know: a method, a tool, JSON, a message", async () => {
    const codeOf = async (response: Response) =>
      ((await response.json()) as { error: { code: number } }).error.code;
    assert.equal(
      await codeOf(await post({ jsonrpc: "2.0", id: 1, method: "nope" })),
      -32601,
    );
    assert.equal(
      await codeOf(
        await post({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "nope", arguments: {} },
        }),
      ),
      -32602,
    );
    const notJson = await post("{");
    assert.equal(notJson.status, 400);
    assert.equal(await codeOf(notJson), -32700);
    const notMessage = await post("3");
    assert.equal(notMessage.status, 400);
    assert.equal(await codeOf(notMessage), -32600);
  });

  it("acts on JSON-RPC 2.0 alone: no version, no method, an empty batch are refused", async () => {
    for (const body of [
      { id: 1, method: "tools/list" },
      { jsonrpc: "1.0", id: 1, method: "tools/list" },
      { jsonrpc: "2.0", id: 1 },
      { jsonrpc: "2.0", id: {}, method: "ping" },
      {},
      [],
      [{ jsonrpc: "2.0", id: 1, method: "ping" }, {}],
    ]) {
      const response = await post(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      const answered = (await response.json()) as { error: { code: number } };
      assert.equal(answered.error.code, -32600, JSON.stringify(body));
    }
  });

  it("refuses a body longer than a request may be, said or unsaid", async () => {
    const long = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
      params: { pad: "x".repeat(MOST_REQUEST_BYTES) },
    });
    assert.equal((await post(long)).status, 413);
    // Without a length said: a stream.
    const streamed = await serve(
      new Request(ADDRESS, {
        method: "POST",
        body: new Blob([long]).stream(),
        duplex: "half",
      } as RequestInit),
      env,
    );
    assert.equal(streamed.status, 413);
  });

  it("bounds a batch: few messages, and one build or one page at most", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    const read = {
      jsonrpc: "2.0",
      id: 2,
      method: "resources/read",
      params: { uri: VIEW_URI },
    };
    assert.equal((await post([ping, read])).status, 200);
    assert.equal((await post([read, read])).status, 400);
    assert.equal(
      (await post(Array.from({ length: MOST_BATCH + 1 }, () => ping))).status,
      400,
    );
  });

  it("takes a page's call only from an origin the deployment names, and any call that names none", async () => {
    const from = (origin: string | null, allowedOrigins?: string[]) =>
      serve(
        new Request(ADDRESS, {
          method: "POST",
          headers: origin === null ? {} : { origin },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        }),
        { ...env, ...(allowedOrigins ? { allowedOrigins } : {}) },
      );
    const own = ["http://localhost:8791"];
    assert.equal((await from("https://elsewhere.example", own)).status, 403);
    assert.equal((await from("http://localhost:8791", own)).status, 200);
    assert.equal((await from(null, own)).status, 200);
    // With none named, the server is open, as a public one that keeps nothing is.
    assert.equal((await from("https://elsewhere.example")).status, 200);
    const preflight = await serve(
      new Request(ADDRESS, {
        method: "OPTIONS",
        headers: { origin: "https://elsewhere.example" },
      }),
      { ...env, allowedOrigins: own },
    );
    assert.equal(preflight.status, 403);
  });

  it("answers a browser's preflight, and refuses a GET", async () => {
    const preflight = await serve(
      new Request(ADDRESS, { method: "OPTIONS" }),
      env,
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    const get = await serve(new Request(ADDRESS), env);
    assert.equal(get.status, 405);
  });
});

it("returns both characters with their acting and voice profiles", async () => {
  const { characters } = JSON.parse(
    wordsOf(await callTool("list_characters", {})),
  );
  assert.equal(characters[0].voices.ja.default, "heroine");
  assert.match(characters[0].personality, /ツンデレ/);
  assert.equal(characters[1].vrm, "HatenaSensei.vrm");
  assert.equal(characters[1].voices.ja.default, "elder");
  assert.match(characters[1].personality, /落ち着いて説得力/);
});

it("includes profiles even for hosts without list_characters", async () => {
  const guide = wordsOf(await callTool(GUIDE_TOOL, { topic: "full" }));
  for (const word of [
    "ツンデレ",
    "落ち着いて説得力",
    "heroine",
    "elder",
    "hatena_sensei",
    "HatenaSensei.vrm",
    "relaxed",
  ])
    assert.ok(guide.includes(word), word);
});

describe("physics evidence for a chain reaction", () => {
  it("flags keyed motion in both tools without rejecting the scene", async () => {
    const sphere = `animate {
      key 0 position 0 2 0
      key 1 position 1 1 0
      key 2 position 2 0 0
      key 3 position 3 1 0
      key 4 position 4 0 0
      sphere
    }`;
    const tile = `animate {
      key 0 orientation 0
      key 1 orientation 0.2
      key 2 orientation 0.4
      cube
    }`;
    for (const tool of [CHECK_TOOL]) {
      const said = wordsOf(
        await callTool(tool, {
          title: "Chain",
          script: [sphere, tile, tile, tile].join("\n"),
        }),
      );
      assert.match(said, /sphere motion at line 1 and 3 cube rotations/);
      assert.match(said, /No impacts were verified/);
    }
    assert.doesNotMatch(
      wordsOf(await callTool(CHECK_TOOL, { script: tile })),
      /Physics advisory/,
    );
  });
  it("runs the guide sample and follows all twelve tiles to one bell strike", async () => {
    const guide = wordsOf(await callTool(GUIDE_TOOL, { topic: "full" }));
    const script = guide
      .split("## Ball, two ramps")[1]
      ?.match(/physics \{[\s\S]*?\n\}\n(?=\n)/)?.[0];
    assert.ok(script);
    const said = wordsOf(await callTool(CHECK_TOOL, { script }));
    assert.match(said, /Physics: start 25 s, 10 s/);
    assert.match(said, /Impacts that sound: 1 .*bell/);
    assert.match(said, /ball#1\/box#6 /);
    for (let i = 6; i <= 17; i++)
      assert.ok(
        said.includes([`box#${i}`, `box#${i + 1}`].sort().join("/")),
        said,
      );
  });
});

describe("sampled overlap advice", () => {
  const tile = (x: number, t: number) => `animate {
 ease linear
 key 0 position ${x} 0.33 0 orientation 0
 key ${t} orientation 0
 key ${t + 0.25} orientation 0.105
 key ${t + 0.43} orientation 0.42
 cube {
 position 0 0.18 0
 size 0.036 0.36 0.21
 }
 }`;
  it("reports the intersection during the fall even when the final pose clears", async () => {
    const script = [tile(-1, 29), tile(-0.852, 29.25)].join("\n");
    for (const tool of [CHECK_TOOL]) {
      const said = wordsOf(
        await callTool(tool, { title: "Tiles", script, time: 30 }),
      );
      assert.match(
        said,
        /Overlap warning: cube .*line 1\).*line 12\) at 29\..*rigid-body physics/,
      );
    }
  });
  it("ignores parallel tiles and permanent overlap", async () => {
    for (const x of [-0.852, -1]) {
      const script = [tile(-1, 29), tile(x, 29)].join("\n");
      assert.doesNotMatch(
        wordsOf(await callTool(CHECK_TOOL, { script })),
        /Overlap warning/,
      );
    }
  });
  it("checks between keys and ignores tangency", async () => {
    for (const y of [0, 1]) {
      const script = `cube
 animate {
 key 0 position -2 ${y} 0
 key 1 position 2 ${y} 0
 sphere
 }`;
      assert.equal(
        wordsOf(await callTool(CHECK_TOOL, { script })).includes(
          "Overlap warning",
        ),
        y === 0,
      );
    }
  });
});

it("checks dominoes in separate groups in the apparatus frame", async () => {
  const tile = (x: number, t: number) => `group {
 position ${x} .605 0
 animate {
 key ${t} orientation 0 0 0
 key ${t + 0.25} orientation .073 0 0
 key ${t + 0.54} orientation .35 0 0
 cube {
 position -.018 .121 0
 size .036 .242 .16
 }
 }
}`;
  const scene = (x: number) => `group {
 position 0 0 1
 animate {
 key 22 size .001
 key 22.65 size 1
 key 34.25 size 1
 key 34.75 size .001
 ${tile(0.19, 30)}
 ${tile(x, 30.25)}
 }
}`;
  for (const tool of [CHECK_TOOL]) {
    const said = wordsOf(
      await callTool(tool, { title: "Tiles", script: scene(0.274) }),
    );
    assert.match(said, /Overlap warning: cube .* and cube .* at 30\./);
  }
  assert.doesNotMatch(
    wordsOf(await callTool(CHECK_TOOL, { script: scene(0.8) })),
    /Overlap warning/,
  );
});
