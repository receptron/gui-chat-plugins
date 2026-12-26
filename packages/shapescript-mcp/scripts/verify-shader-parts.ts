// Shader parts from end to end on this machine alone: a site in an in-memory
// SQLite and a stand-in for X. Nothing is published anywhere and no network
// is reached.
//
//   yarn build   (at the root)
//   yarn workspace @gui-chat-plugin/shapescript-mcp tsx scripts/verify-shader-parts.ts [out dir]
//
// Shares a material and an aurora as parts, asks get_part for each (what it
// is in words, its own lines, and no picture), then presents a scene that
// imports both pinned versions. The server draws nothing: every answer is
// text, and its renderer is never asked. What the view is handed is drawn
// here, in a real headless Chrome (<out dir>/consumer.png). Without an out
// dir, a new one under the system's temporary folder, which is printed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { challengeOf, site, type Site } from "@gui-chat-plugin/mcp-site";
import {
  PRESENT_TOOL,
  SHARE_TOOL,
  serve,
  shapeKind,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { puppeteerAnimationHost } from "./animationHost";
import { database, fakeX } from "./sqlite";

const out = resolve(
  process.argv[2] ?? mkdtempSync(join(tmpdir(), "shader-parts-")),
);
mkdirSync(out, { recursive: true });

const ORIGIN = "https://shapes.example";
const VIEW = "<!doctype html><title>Mulmo3D</title>";
const SITE: Site = {
  name: "Mulmo3D",
  about: "3D models written as text with an assistant.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "Mulmo3D", about: "3D models." }],
  kinds: [shapeKind(async () => VIEW)],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share as ${handle}?`,
      what: "It will publish the models you ask it to.",
      blocked: "This account cannot share models here.",
    },
  },
};
const db = database();
/** How often the server asked its renderer: once is a mistake. */
let rendered = 0;
const env: McpEnv = {
  view: async () => VIEW,
  site: SITE,
  db,
  xClientId: "x-app",
  xClientSecret: "x-secret",
  adminToken: "an-admin-token-long-enough-000",
  outside: fakeX({ id: "1001", username: "Alice_3D", name: "Alice" }),
  animation: async () => {
    rendered++;
    throw new Error("the server draws nothing");
  },
};

const at = async (
  path: string,
  init: RequestInit & { cookie?: string } = {},
): Promise<Response> => {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.method === "POST") headers.set("origin", ORIGIN);
  const found = await site(
    new Request(`${ORIGIN}${path}`, { ...init, headers }),
    env,
    SITE,
  );
  assert.ok(found, path);
  return found;
};
const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");
const form = { "content-type": "application/x-www-form-urlencoded" };

/** Signs in through X's stand-in and a host's OAuth: the token it then has. */
async function signedIn(): Promise<string> {
  const started = await at("/api/auth/x/start?next=%2F");
  const state = new URL(started.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  const cookie = cookiesOf(
    await at(`/api/auth/x/callback?code=c&state=${state}`, {
      cookie: cookiesOf(started),
    }),
  );
  const redirect = "https://host.example/callback";
  const registered = await at("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [redirect], client_name: "Host" }),
  });
  const client = ((await registered.json()) as { client_id: string }).client_id;
  const verifier = "v".repeat(64);
  const begun = await at(
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: redirect,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: "S256",
      state: "s1",
      resource: `${ORIGIN}/mcp`,
    })}`,
  );
  const waiting = new URL(begun.headers.get("location") ?? "");
  const me = (await (await at("/api/auth/me", { cookie })).json()) as {
    user: { id: string };
  };
  const yes = await at("/oauth/authorize", {
    method: "POST",
    cookie,
    headers: form,
    body: new URLSearchParams({
      request: waiting.searchParams.get("request") ?? "",
      as: me.user.id,
      answer: "yes",
    }).toString(),
  });
  const traded = await at("/oauth/token", {
    method: "POST",
    headers: form,
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code:
        new URL(yes.headers.get("location") ?? "").searchParams.get("code") ??
        "",
      code_verifier: verifier,
      client_id: client,
      redirect_uri: redirect,
    }).toString(),
  });
  assert.equal(traded.status, 200, "signed in");
  return ((await traded.json()) as { access_token: string }).access_token;
}

const token = await signedIn();
const call = async (
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> => {
  const answered = await serve(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    env,
  );
  const { result } = (await answered.json()) as { result: ToolResult };
  assert.ok(
    result && !result.isError,
    `${name}: ${JSON.stringify(result?.content)}`,
  );
  assert.ok(
    result.content.every((part) => part.type === "text"),
    `${name} answers in words alone`,
  );
  return result;
};
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");

/** Presents a script and shares one export of it as a part: its ref. */
async function shared(
  title: string,
  script: string,
  name: string,
): Promise<string> {
  const shown = await call(PRESENT_TOOL, { title, script });
  const published = await call(SHARE_TOOL, {
    draft: shown.structuredContent?.draft,
    part: { name },
    acceptLicense: true,
  });
  return String(published.structuredContent?.partRef);
}

const frost = await shared(
  "Frost",
  `export define Frost shader {
 color .75 .88 1
 roughness .3
 metallicity .4
 glow .03 .06 .12
 noise color #ffffff bump .5 scale 3 seed 3
}
sphere {
 material Frost
}`,
  "Frost",
);
const borealis = await shared(
  "Night",
  `export define Borealis aurora {
 intensity 1.2
 curtains 3
 azimuth .25
 seed 43
}
sky {
 aurora Borealis
 duration 12
}
cube {
 position 0 -.05 0
 size 4 .1 4
}`,
  "Borealis",
);

for (const [ref, shader, line] of [
  [frost, "material", "glow .03 .06 .12"],
  [borealis, "aurora", "curtains 3"],
] as const) {
  const part = await call("get_part", { ref });
  const told = part.structuredContent ?? {};
  assert.deepEqual(
    [told.ref, told.kind, told.shader, told.author, told.license],
    [ref, "shader", shader, ref.split("/")[0], "CC BY 4.0"],
  );
  assert.ok(String(told.usage).startsWith(`import "${ref}" as `), ref);
  assert.ok(String(told.definition).includes(line), `${ref}: its own lines`);
  assert.ok(told.size, `${ref}: a size`);
  assert.match(String(told.preview), /^NO PICTURE: this server draws none\./);
  assert.equal(told.previewType, undefined, ref);
  assert.deepEqual(JSON.parse(wordsOf(part)), told);
  console.log(`${ref}: ${told.preview}`);
}

// A scene with both, from the pinned versions: linked by the server and
// handed to the view as source.
const written = `import "${frost}" as Ice
import "${borealis}" as Lights
sky {
 aurora Lights
 stars 1
 duration 12
}
sphere {
 position .4 .5 0
 material Ice
}
cube {
 position 1.8 .5 0
 material Ice
}
cube {
 position 0 -.05 0
 size 6 .1 6
 color .1 .12 .16
}
light {
 color .3
}
light {
 orientation 0 -.15 .2
}
camera {
 position 0 .7 4
 target 2.5 2.2 -2.5
 fov .3
}`;
const shown = await call(PRESENT_TOOL, { title: "Borrowed", script: written });
const shape = shown._meta?.shape as { script: string; source?: string };
assert.equal(shape.source, written);
assert.doesNotMatch(shape.script, /^import /m);
for (const line of ["glow .03 .06 .12", "curtains 3"])
  assert.ok(shape.script.includes(line), `linked: ${line}`);
assert.equal(rendered, 0, "the server asked its renderer");

// Drawn here, as the view would: the server has no part in it.
const draw = puppeteerAnimationHost({
  page: () =>
    readFile(join(import.meta.dirname, "../dist/animation.html"), "utf8"),
  // (No avatar is drawn here: a file asked for would be a mistake.)
  file: async (name) => {
    throw new Error(`unexpected file ${name}`);
  },
});
const drawn = await draw({
  kind: "frames",
  script: shape.script,
  times: [3],
  width: 512,
  height: 384,
});
if (drawn.kind !== "frames") throw new Error("no frames came back");
const bytes = Buffer.from(drawn.png);
assert.equal(bytes.subarray(1, 4).toString(), "PNG", "consumer.png is a PNG");
// (A frame of one flat colour is small: a drawn one is not.)
assert.ok(bytes.length > 2_000, "consumer.png has something in it");
const path = join(out, "consumer.png");
writeFileSync(path, bytes);

console.log(`\nShader parts in words; their consumer drawn locally: ${path}`);

// The same pinned layers must render like the local definition at both
// distances. Keep the camera fixed and vary only the shell cutoff.
const swatch = (far: number) => `export define Pile shader {
 color .3 .07 .01
 shells 12
 thickness .09
 lod 0 ${far}
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {
   return Surface(base + layer*vec3(.03,.51,.12),0.0,vec3(0.0),.9,0.0,1.0-step(.85-.5*layer,length(fract(p.xz*35.0)-.5)));
 }"
}`;
const sample = `cube {
 material Pile
 surfaceMask up
 size 1.5 .3 1
}
camera {
 position 0 1.7 2.2
 target 0 0 0
 fov .21
}
light { color 1 1 1 1 }`;
async function renderSwatch(script: string) {
  const frame = await draw({
    kind: "frames",
    script,
    times: [0],
    width: 384,
    height: 216,
  });
  if (frame.kind !== "frames") throw Error("Missing swatch");
  return Buffer.from(frame.png);
}
const results: Buffer[] = [];
for (const far of [1, 10]) {
  const local = swatch(far) + "\n" + sample;
  const name = far === 1 ? "ShortPile" : "LongPile";
  const ref = await shared(name, local.replaceAll("Pile", name), name);
  const info = await call("get_part", { ref });
  assert.match(String(info.structuredContent?.requires), /8\.39\.0/);
  const presented = await call(PRESENT_TOOL, {
    title: "Pile",
    script: `import "${ref}" as Pile\n${sample}`,
  });
  const linked = (presented._meta?.shape as { script: string }).script;
  const actual = await renderSwatch(linked);
  assert.ok(
    actual.equals(await renderSwatch(local)),
    "linked layers match local pixels",
  );
  results.push(actual);
  writeFileSync(join(out, `pile-${far}.png`), actual);
}
assert.ok(
  Buffer.compare(results[0] as Buffer, results[1] as Buffer) !== 0,
  "the shell cutoff changes the image",
);

// A sphere is not a valid preview for a grid. Run the exact usage supplied
// to a consumer and verify both sides of the transition at fixed framing.
const grid = `export define Tufts shader {
 color .13 .36 .04
 params 60 .39 0 0
 shells 10
 thickness .05
 strands gridXZ
 maxWidth .006
 lod 2 8
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {
  vec2 cell=fract(p.xz*params.x)-.5;
  float mask=1.0-step(params.y*(1.0-.8*layer),length(cell))*step(.001,layer);
  return Surface(base*(.5+.75*layer),0.0,vec3(0.0),.85,0.0,mask);
 }"
}
cube {
 material Tufts
 surfaceMask up
 size 1 .04 1
}`;
const gridRef = await shared("Tufts", grid, "Tufts");
const gridInfo = await call("get_part", { ref: gridRef });
const usage = String(gridInfo.structuredContent?.usage);
assert.match(usage, /surfaceMask up/);
const framing =
  "\ncamera {\n position 0 .68 1.25\n target 0 0 0\n fov .23\n}\nlight { color 1 1 1 1 }";
const gridScene = await call(PRESENT_TOOL, {
  title: "Grid",
  script: usage + framing,
});
const imported = (gridScene._meta?.shape as { script: string }).script;
const near = await renderSwatch(imported);
assert.ok(
  near.equals(await renderSwatch(grid + framing)),
  "pinned grid matches the local definition",
);
assert.ok(
  !near.equals(
    await renderSwatch(grid.replace("lod 2 8", "lod .1 8") + framing),
  ),
  "near blades differ from shells",
);
assert.equal(rendered, 0);
writeFileSync(join(out, "grid.png"), near);

const wind = grid.replaceAll("Tufts", "Reeds").replace(
  "maxWidth .006",
  `maxWidth .006
 segments 3
 maxBend .04
 grow "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) {
  return vec4(.04*sin(time+seed)*layer*layer,0.0,0.0,.006*(1.0-layer));
 }"`,
);
const reeds = await shared("Reeds", wind, "Reeds");
const details = await call("get_part", { ref: reeds });
assert.match(String(details.structuredContent?.requires), /8\.41\.0/);
const scene = await call(PRESENT_TOOL, {
  title: "Reeds",
  script: String(details.structuredContent?.usage) + framing,
});
const moving = await renderSwatch(
  (scene._meta?.shape as { script: string }).script,
);
assert.ok(moving.equals(await renderSwatch(wind + framing)));
assert.ok(!moving.equals(near));
assert.equal(rendered, 0);
