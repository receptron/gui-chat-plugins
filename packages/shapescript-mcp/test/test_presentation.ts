// present_shapescript for a script that stands alone: read for its syntax and
// handed to the view as written. Nothing is built, reported or drawn here.
// One that is said aloud or has an avatar is still built first: nothing is
// sent to be said, and no avatar is loaded, for a script that does not build.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encodeLineAudio } from "@gui-chat-plugin/shapescript";
import { challengeOf, site, type Site } from "@gui-chat-plugin/mcp-site";
import {
  CHECK_TOOL,
  MOST_SCRIPT_BYTES,
  PRESENT_TOOL,
  SHARE_TOOL,
  serve,
  shapeKind,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { HATENA_REF } from "../src/ani";
import type { YomiHost } from "../src/yomi";
import { database, fakeX } from "../scripts/sqlite";

const ORIGIN = "https://shapes.example";
const base: McpEnv = { view: async () => "<title>view</title>" };

async function ask<T>(
  env: McpEnv,
  method: string,
  params: unknown = {},
  token?: string,
): Promise<T> {
  const response = await serve(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  return ((await response.json()) as { result: T }).result;
}
const call = (env: McpEnv, name: string, args: unknown, token?: string) =>
  ask<ToolResult>(env, "tools/call", { name, arguments: args }, token);
const present = (args: unknown, env = base, token?: string) =>
  call(env, PRESENT_TOOL, args, token);
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
const shapeOf = (result: ToolResult) =>
  result._meta?.shape as Record<string, unknown> & { script: string };

/** Parses, and does not build: `missing` is no variable. */
const UNBUILDABLE = "cube {\n    size missing\n}";
/** Does not parse: the string on line 2 never ends. */
const UNPARSEABLE = 'cube {\n    color "red\n}';

const SITE: Site = {
  name: "Mulmo3D",
  about: "3D models.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "Mulmo3D", about: "3D models." }],
  kinds: [shapeKind(base.view)],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share as ${handle}?`,
      what: "It will publish models.",
      blocked: "This account cannot share models here.",
    },
  },
};

const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");

/** A site that keeps drafts, and the token of somebody signed in to it
 *  through an assistant's host. */
async function signedIn() {
  const db = database();
  const env: McpEnv = {
    ...base,
    site: SITE,
    db,
    xClientId: "x-app",
    xClientSecret: "x-secret",
    outside: fakeX({ id: "1001", username: "Alice_3D", name: "Alice" }),
  };
  const at = async (path: string, init: RequestInit = {}) =>
    (await site(new Request(`${ORIGIN}${path}`, init), env, SITE)) as Response;
  const started = await at("/api/auth/x/start?next=/");
  const state = new URL(started.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  const cookie = cookiesOf(
    await at(`/api/auth/x/callback?code=c&state=${state}`, {
      headers: { cookie: cookiesOf(started) },
    }),
  );
  const callback = "https://chat.example/callback";
  const { client_id } = (await (
    await at("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ redirect_uris: [callback], client_name: "Chat" }),
    })
  ).json()) as { client_id: string };
  const verifier = "v".repeat(64);
  const me = (await (
    await at("/api/auth/me", { headers: { cookie } })
  ).json()) as { user: { id: string } };
  const begun = await at(
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: callback,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: "S256",
      resource: `${ORIGIN}/mcp`,
    })}`,
  );
  const agreed = await at("/oauth/authorize", {
    method: "POST",
    headers: {
      cookie,
      origin: ORIGIN,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      request:
        new URL(begun.headers.get("location") ?? "").searchParams.get(
          "request",
        ) ?? "",
      as: me.user.id,
      answer: "yes",
    }),
  });
  const { access_token } = (await (
    await at("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id,
        redirect_uri: callback,
        code:
          new URL(agreed.headers.get("location") ?? "").searchParams.get(
            "code",
          ) ?? "",
        code_verifier: verifier,
      }),
    })
  ).json()) as { access_token: string };
  /** The drafts kept, oldest first: each its id, title, script and source. */
  const drafts = () =>
    (
      db.raw
        .prepare("SELECT id, title, script, source FROM drafts ORDER BY rowid")
        .all() as {
        id: string;
        title: string;
        script: string;
        source: string | null;
      }[]
    ).map((one) => [one.id, one.title, one.script, one.source]);
  return { env, token: access_token, drafts };
}

describe("a script that stands alone", () => {
  it("is handed to the view as written, and not built", async () => {
    const result = await present({ title: "Cube", script: UNBUILDABLE });
    assert.equal(result.isError, undefined, wordsOf(result));
    // The view is given the source, and builds it.
    assert.deepEqual(result._meta, {
      shape: { title: "Cube", script: UNBUILDABLE },
    });
    // Nothing is said of a model that was not built: no report, no pose, no
    // stand-in, and no picture.
    assert.deepEqual(result.structuredContent, { title: "Cube", built: false });
    assert.deepEqual(
      result.content.map((part) => part.type),
      ["text"],
    );
    const words = wordsOf(result);
    assert.match(words, /^"Cube" was sent to the view as written\./);
    assert.match(words, /Only its syntax was read here\. It was not built/);
    assert.match(words, /Do not say it was built, checked or displayed/);
    assert.ok(words.includes(CHECK_TOOL));
    assert.doesNotMatch(
      words,
      /Size |triangles|warnings, listed above|Not rendered|Look at the picture|No picture came|is shown to the user/,
    );
    assert.equal(words.includes("size missing"), false);
    // The same script is still built, and refused with its line, by a check.
    const checked = await call(base, CHECK_TOOL, { script: UNBUILDABLE });
    assert.deepEqual(
      [checked.structuredContent?.ok, checked._meta],
      [false, undefined],
    );
    assert.match(wordsOf(checked), /\(line 2.*Undefined variable: missing/);
  });

  it("loads no font here: the view loads its own", async () => {
    let fetched = 0;
    const env: McpEnv = {
      ...base,
      fontFetch: async () => {
        fetched++;
        return new Response("", { status: 404 });
      },
    };
    // (A check reads the fonts a script names, wherever it names them.)
    const script = '// font "Noto Sans JP"\ncube';
    const shown = await present({ title: "Words", script }, env);
    assert.equal(shown.isError, undefined, wordsOf(shown));
    assert.equal(shapeOf(shown).script, script);
    assert.equal(fetched, 0);
    await call(env, CHECK_TOOL, { script });
    assert.ok(fetched > 0, "the check does ask for them");
  });

  it("is not sent with a mistake of syntax, which is answered with its line", async () => {
    const result = await present({ title: "Broken", script: UNPARSEABLE });
    assert.equal(result.isError, true);
    assert.equal(result._meta, undefined);
    const words = wordsOf(result);
    assert.match(words, /was not shown/);
    assert.match(words, /\(line 2/);
    assert.match(words, /Unterminated string literal/);
    const { error } = result.structuredContent as {
      error: { code: string; line: number };
    };
    assert.deepEqual([error.code, error.line], ["PARSE_ERROR", 2]);
  });

  it("is not sent when it is no source, too long, or asked at no time", async () => {
    for (const [args, said] of [
      [{ script: 3 }, /`script` is required/],
      [{ script: " " }, /`script` is required/],
      [
        { script: "cube\n".repeat(MOST_SCRIPT_BYTES / 5 + 1) },
        /longer than \d+ bytes/,
      ],
      [{ script: "cube", time: -1 }, /`time` must be a number of seconds/],
      [{ script: "cube", time: "2" }, /`time` must be a number of seconds/],
    ] as const) {
      const result = await present({ title: "No", ...args });
      assert.equal(result.isError, true, String(said));
      assert.equal(result._meta, undefined);
      assert.match(wordsOf(result), said);
    }
  });

  it("opens the view at the time asked, as it was asked", async () => {
    const result = await present({ title: "Cube", script: "cube", time: 2.5 });
    assert.deepEqual(result._meta, {
      shape: { title: "Cube", script: "cube", time: 2.5 },
    });
    assert.match(wordsOf(result), /opens paused at the time asked for/);
    // (No pose is answered: where the model stands then is not known here.)
    assert.deepEqual(result.structuredContent, { title: "Cube", built: false });
  });

  it("takes no word from the host for it: there is no flag", async () => {
    const { tools } = await ask<{
      tools: { name: string; inputSchema: { properties: object } }[];
    }>(base, "tools/list");
    const tool = tools.find((one) => one.name === PRESENT_TOOL);
    assert.deepEqual(
      Object.keys(tool?.inputSchema.properties ?? {}).filter((name) =>
        /preview|checked|valid|skip|trust/i.test(name),
      ),
      [],
    );
    const plain = await present({ title: "Cube", script: UNBUILDABLE });
    for (const localPreview of [true, false])
      assert.deepEqual(
        await present({ title: "Cube", script: UNBUILDABLE, localPreview }),
        plain,
      );
    // Nor does one make a mistake of syntax pass.
    assert.equal(
      (await present({ script: UNPARSEABLE, localPreview: true })).isError,
      true,
    );
  });
});

describe("a script with an avatar", () => {
  const TEACHER = 'vrm "HatenaSensei.vrm"';

  it("is still built here, with a stand-in, and sent with its ref pinned", async () => {
    const result = await present({ title: "Teacher", script: TEACHER });
    assert.equal(result.isError, undefined, wordsOf(result));
    assert.equal(shapeOf(result).script, `vrm ${JSON.stringify(HATENA_REF)}`);
    assert.deepEqual(result.structuredContent?.standIn, { motions: [] });
    // So a mistake past syntax is answered with its line, and nothing is sent.
    const broken = await present({
      title: "Teacher",
      script: `${TEACHER}\n${UNBUILDABLE}`,
    });
    assert.equal(broken.isError, true);
    assert.equal(broken._meta, undefined);
    assert.match(
      wordsOf(broken),
      /was not shown: the script does not build \(line 3.*Undefined variable: missing/,
    );
  });
});

describe("a script that stands alone, for somebody signed in", () => {
  it("is kept as a private draft, answered with its link and reopened by it", async () => {
    const { env, token, drafts } = await signedIn();
    const shown = await present(
      { title: "Cube", script: UNBUILDABLE },
      env,
      token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const { draft, playbackUrl, built } = shown.structuredContent as {
      draft: string;
      playbackUrl: string;
      built: boolean;
    };
    assert.match(draft, /^[A-Za-z0-9]{12}$/);
    assert.equal(playbackUrl, `${ORIGIN}/movie/open/${draft}`);
    assert.equal(built, false);
    const words = wordsOf(shown);
    assert.ok(words.startsWith(`BROWSER PLAYBACK LINK: ${playbackUrl}\n`));
    assert.match(words, /clickable link/);
    // (Nothing of it is a file: the link plays all there is.)
    assert.doesNotMatch(words, /Limitation: the draft keeps/);
    // The source is kept as it was written, and the view is told whose it is.
    assert.deepEqual(drafts(), [[draft, "Cube", UNBUILDABLE, null]]);
    const { publish } = shapeOf(shown) as unknown as {
      publish: { draft: string; author: string };
    };
    assert.equal(publish.draft, draft);
    assert.equal(typeof publish.author, "string");
    assert.ok(words.includes(`${SHARE_TOOL} with { "draft": "${draft}" }`));

    // Reopened by its id: the same source to a fresh view, and no new draft.
    const again = await present({ draft }, env, token);
    assert.equal(again.isError, undefined, wordsOf(again));
    assert.equal(shapeOf(again).script, UNBUILDABLE);
    assert.deepEqual(again.structuredContent, {
      title: "Cube",
      draft,
      playbackUrl,
      built: false,
    });
    assert.equal(drafts().length, 1);

    // What is not sent is not kept; and nobody's is kept nowhere.
    assert.equal(
      (await present({ title: "Broken", script: UNPARSEABLE }, env, token))
        .isError,
      true,
    );
    const nobody = await present({ title: "Cube", script: "cube" }, env);
    assert.deepEqual(nobody.structuredContent, { title: "Cube", built: false });
    assert.doesNotMatch(JSON.stringify(nobody), /\/movie\/open/);
    assert.equal(drafts().length, 1);
  });

  it("has its imports linked, and the source as written beside what they became", async () => {
    const { env, token, drafts } = await signedIn();
    const shared = await call(
      env,
      SHARE_TOOL,
      {
        title: "Crate",
        script: "export define Crate { cube }\nCrate\nlight { color 0.5 }",
        part: { name: "Crate", category: "Props", tags: ["box"] },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const ref = String(shared.structuredContent?.partRef);
    // (What the import is placed with is not evaluated either.)
    const written = `import "${ref}" as Crate\nCrate {\n    position missing 0 0\n}`;
    const before = drafts().length;
    const shown = await present(
      { title: "Crates", script: written },
      env,
      token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const shape = shapeOf(shown) as { script: string; source?: string };
    assert.equal(shape.source, written);
    assert.notEqual(shape.script, written);
    assert.match(shape.script, /cube/);
    assert.match(shape.script, /position missing 0 0/);
    assert.equal(shown.structuredContent?.built, false);
    // Kept as it is sent: what the import became, and what was written.
    assert.deepEqual(drafts().slice(before), [
      [shown.structuredContent?.draft, "Crates", shape.script, written],
    ]);
    // An import that resolves to nothing is refused as it was.
    const lost = await present(
      { title: "Lost", script: 'import "Alice_3D/no-such-part@1.0" as Crate' },
      env,
      token,
    );
    assert.equal(lost.isError, true);
    assert.equal(lost._meta, undefined);
    assert.equal(drafts().length, before + 1);
  });
});

describe("a script that is said aloud", () => {
  const AUDIO = encodeLineAudio(
    Array.from({ length: 1600 }, (_, at) => Math.sin(at / 5) / 2),
  );
  const LINE = {
    speaker: "host",
    at: 0.5,
    words: [
      { text: "今日は", reading: "きょうは" },
      { text: "。", reading: "" },
    ],
  };
  const SAID = `dialogue {\n    line "host" at 0.500 "今日は。" reading "きょうは。" audio "${AUDIO}"\n}\n`;
  /** The two ways a call asks for speech: the `yomi` argument, and the
   *  `// @yomi` line of a host without it. */
  const MODES: [string, (script: string) => object][] = [
    ["yomi", (script) => ({ script, yomi: [LINE] })],
    [
      "// @yomi",
      (script) => ({ script: `// @yomi ${JSON.stringify([LINE])}\n${script}` }),
    ],
  ];
  const speaking = () => {
    const asked: unknown[] = [];
    const yomi: YomiHost = async (lines) => {
      asked.push(lines);
      return [AUDIO];
    };
    return { asked, env: { ...base, yomi } };
  };

  it("has its lines synthesized and written into it, either way", async () => {
    for (const [mode, asking] of MODES) {
      const { asked, env } = speaking();
      const result = await present({ title: "Hello", ...asking("cube") }, env);
      assert.equal(result.isError, undefined, `${mode}: ${wordsOf(result)}`);
      assert.equal(asked.length, 1, mode);
      // (A `// @yomi` line leaves its line break where it was.)
      const { script } = shapeOf(result);
      assert.ok(script.startsWith(SAID), mode);
      assert.equal(script.slice(SAID.length).trim(), "cube", mode);
      const told = wordsOf(result);
      assert.match(told, /sound button/, mode);
      assert.ok(!told.includes(AUDIO), mode);
    }
  });

  it("is built first, and refused before anything is sent to be said", async () => {
    const { asked, env } = speaking();
    const refusals: [object, RegExp][] = [
      ...MODES.flatMap(([, asking]): [object, RegExp][] => [
        [asking(UNPARSEABLE), /Unterminated string literal/],
        // A mistake past syntax is not paid for either.
        [
          asking(UNBUILDABLE),
          /does not build \(line \d+.*Undefined variable: missing/,
        ],
        [
          asking('dialogue {\n    line "host" at 0 "a"\n}\ncube'),
          /already has a `dialogue`/,
        ],
        [{ ...asking("cube"), time: -1 }, /`time` must be/],
      ]),
      [{ script: "cube", yomi: [] }, /`yomi` is not as its description says/],
    ];
    for (const [args, said] of refusals) {
      const result = await present({ title: "No", ...args }, env);
      const of = `${JSON.stringify(args).slice(0, 80)} ${said}`;
      assert.equal(result.isError, true, of);
      assert.equal(result._meta, undefined, of);
      assert.match(wordsOf(result), said, of);
    }
    assert.deepEqual(asked, []);
  });
});

describe("a script that needs a file from this server", () => {
  it("is still built here, and refused as it was", async () => {
    // Its surface map was not sent: said, and nothing goes to the view.
    const unmapped = await present({
      title: "Globe",
      script: 'sphere {\n    texture "texture.png"\n}',
    });
    assert.equal(unmapped.isError, true);
    assert.equal(unmapped._meta, undefined);
    assert.match(wordsOf(unmapped), /This model requires texture\.png/);
    // And a mistake past syntax is the server's to find, with its line.
    const broken = await present({
      title: "Globe",
      script: 'sphere {\n    texture "texture.png"\n    size missing\n}',
    });
    assert.equal(broken.isError, true);
    assert.equal(broken._meta, undefined);
    assert.match(
      wordsOf(broken),
      /was not shown: the script does not build \(line 3.*Undefined variable: missing/,
    );
  });
});
