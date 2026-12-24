// Shader parts from end to end on this machine alone: a site in an in-memory
// SQLite, a stand-in for X, and a real headless Chrome for the pictures.
// Nothing is published anywhere and no network is reached.
//
//   yarn build   (at the root)
//   yarn workspace @gui-chat-plugin/shapescript-mcp tsx scripts/verify-shader-parts.ts [out dir]
//
// Shares a material and an aurora as parts, asks get_part for each (its real
// swatch goes to <out dir>/material-swatch.png and aurora-swatch.png), then
// draws a scene of somebody else's that imports both pinned versions
// (<out dir>/consumer.png). Without an out dir, a new one under the system's
// temporary folder, which is printed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { challengeOf, site, type Site } from "@gui-chat-plugin/mcp-site";
import {
  FRAMES_TOOL,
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
const VIEW = "<!doctype html><title>ShapeScript</title>";
const SITE: Site = {
  name: "ShapeScript",
  about: "3D models written as text with an assistant.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "ShapeScript", about: "3D models." }],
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
const env: McpEnv = {
  view: async () => VIEW,
  site: SITE,
  db,
  xClientId: "x-app",
  xClientSecret: "x-secret",
  adminToken: "an-admin-token-long-enough-000",
  outside: fakeX({ id: "1001", username: "Alice_3D", name: "Alice" }),
  animation: puppeteerAnimationHost({
    page: () =>
      readFile(join(import.meta.dirname, "../dist/animation.html"), "utf8"),
    // (No avatar is drawn here: a file asked for would be a mistake.)
    file: async (name) => {
      throw new Error(`unexpected file ${name}`);
    },
  }),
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
  return result;
};

/** The one picture of an answer, written to `file`: its path. */
const saved = (result: ToolResult, file: string): string => {
  const pictures = result.content.flatMap((part) =>
    part.type === "image" ? [part.data] : [],
  );
  assert.equal(pictures.length, 1, `${file}: one picture`);
  const bytes = Buffer.from(pictures[0] as string, "base64");
  assert.equal(bytes.subarray(1, 4).toString(), "PNG", `${file} is a PNG`);
  // (A frame of one flat colour is small: a drawn one is not.)
  assert.ok(bytes.length > 2_000, `${file} has something in it`);
  const path = join(out, file);
  writeFileSync(path, bytes);
  return path;
};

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

const paths: string[] = [];
for (const [ref, file] of [
  [frost, "material-swatch.png"],
  [borealis, "aurora-swatch.png"],
] as const) {
  const part = await call("get_part", { ref });
  assert.equal(part.structuredContent?.previewType, "swatch", ref);
  console.log(`${ref}: ${part.structuredContent?.preview}`);
  paths.push(saved(part, file));
}

// Somebody's scene with both, from the pinned versions.
const consumer = await call(FRAMES_TOOL, {
  script: `import "${frost}" as Ice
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
}`,
  times: [3],
  width: 512,
  height: 384,
});
paths.push(saved(consumer, "consumer.png"));

console.log(`\nShader parts drawn locally. Pictures:\n${paths.join("\n")}`);
