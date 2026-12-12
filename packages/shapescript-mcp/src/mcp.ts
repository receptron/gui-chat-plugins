// ShapeScript spoken as MCP, for an assistant (ChatGPT, Claude) to make a 3D
// model with somebody: it reads how ShapeScript is written, writes a model,
// has it checked until it builds, and shows it in the conversation (an MCP
// Apps view) to be turned, read and downloaded.
//
// Stateless JSON-RPC over HTTP: one POST, one JSON answer, no session, and
// nothing kept. Written out by hand, as MulmoGames' server is, so that it runs
// anywhere a Request can be answered: a Cloudflare Worker, a Firebase
// function, node's own http (scripts/dev.ts).
import type { Object3D } from "three";
import {
  astToThreeJS,
  describeShapeReport,
  parseShapeScript,
  sceneInfoOf,
  shapeReportOf,
  TOOL_DEFINITION,
  type ShapeReport,
  type ShapeScriptDiagnostic,
} from "@gui-chat-plugin/shapescript";
import { renderSheet, SHEET_CAPTION } from "./render";

/** This package's version: what a host is told, and part of the view's name. */
export const SERVER_VERSION = "0.1.0";

/** What a deployment gives the server. */
export interface McpEnv {
  /** The view's page (this package's `view.html`), read however the
   *  deployment keeps files. */
  view: () => Promise<string>;
  /** Origins the view may load from and call, for a deployment whose view is
   *  not the one self-contained file. The shipped view needs none. */
  viewDomains?: readonly string[];
  /** The origins a browser page may call this server from. A request that
   *  names another `Origin` is refused (403); one that names none — an
   *  assistant's host calling from its own servers — is always taken. Left
   *  out, any page may call: right for a public server that keeps nothing,
   *  wrong for one on somebody's own machine (scripts/dev.ts names its own). */
  allowedOrigins?: readonly string[];
}

/** The view's address. A host keeps a view by its address, so the version is
 *  in it: a new release is a view the host has not kept. */
export const VIEW_URI = `ui://shapescript/view-${SERVER_VERSION}.html`;
const VIEW_TYPE = "text/html;profile=mcp-app";
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const GUIDE_TOOL = "get_shapescript_guide";
export const CHECK_TOOL = "check_shapescript";
export const PRESENT_TOOL = "present_shapescript";

/** A script longer than this is refused before it is parsed. The longest
 *  model shipped with the engine is under 10 kB. */
export const MOST_SCRIPT_BYTES = 200_000;

const INSTRUCTIONS = [
  "ShapeScript is a small text language for 3D models: primitives, constructive solid geometry (union, difference, intersection), extrusions, lathes, lofts, loops and functions. This server builds a model from ShapeScript and shows it to the user inside the conversation, where they can turn it, zoom, read its source and download it as USDZ (AR on Apple devices), GLB or STL.",
  `When the user asks for a 3D model, a part, a mechanism, a piece of furniture, a molecule, a geometric or mathematical figure, or anything else best seen in three dimensions: 1) call ${GUIDE_TOOL} once and follow it closely — this dialect has rules a guess gets wrong (one statement per line, sizes are diameters, orientations are half-turns); 2) write the model; 3) call ${PRESENT_TOOL} to show it. A script with a mistake is not shown: the mistake is returned with its line, to be corrected and sent again. ${CHECK_TOOL} builds a script without showing it, for a step you want to verify first.`,
  "Every successful build returns a report — the model's size, its mesh and triangle counts, what each CSG block did, and warnings (a `difference` that removed nothing, a block that left nothing) — and, wherever one can be drawn, a PICTURE of the model as built, in four views. You cannot see the user's view, so this picture is how you see your own work: look at it every time, and compare it with what you meant. A part lying at an angle to the rest, parts floating apart, a part facing the wrong way or far out of scale is a mistake in the script: correct it and show the model again before telling the user it is done.",
  "Nothing is saved or published here, and there is no file to give the user: to keep a model they use the view's Download menu or copy its source.",
].join("\n");

/** What comes before the language reference: what differs here from the hosts
 *  the reference was written for, and the rules most often missed. */
const FIRST = [
  "# Before you write",
  "",
  `- Show a model with ${PRESENT_TOOL} (a title and the script). It is built first: a script that fails is not shown, and the answer names the line.`,
  "- ONE STATEMENT PER LINE. `sphere { position 0 1 0 size 2 }` is refused: each property goes on its own line.",
  "- `size` is a DIAMETER for sphere, cylinder, cone, circle, polygon and torus; an edge length for cube and square.",
  "- `orientation` and `rotate` take HALF-TURNS (0.5 = 90°), as roll yaw pitch. `sin` / `cos` take radians.",
  "- Y is up. One unit is one metre in a USDZ opened in AR.",
  "- Read the report in the answer, and LOOK AT THE PICTURE that comes with it: four views of the model as built (a model of lines alone, or a very heavy one, has the report and no picture). A script that builds is not yet the model you meant. The usual mistakes show at once there: a body turned or tilted against its details (an `orientation` in the wrong unit, or about the wrong axis), a `translate` or `rotate` inside a loop that carried on after it, parts built in different frames.",
  "- Build a long model along ONE axis and keep it there: give every part its place with `position` in the same frame, and avoid turning the whole body with `orientation` when its details are placed without it.",
  "- This server has no files and no other tools. Where the reference below mentions `exportShapeScriptStl`, `artifacts/shapes/` or a `path`, that is another host: here the user downloads USDZ, GLB or STL from the view. A lattice is still best written as loose overlapping parts with no `union` block.",
  "",
  "# ShapeScript reference",
  "",
].join("\n");

/** The language reference: the one the engine's own tool carries, so the two
 *  cannot drift apart. */
export const guide = (): string =>
  `${FIRST}${TOOL_DEFINITION.parameters.properties.script.description}`;

const SCRIPT_INPUT = {
  type: "string",
  description: `The ShapeScript source, as ${GUIDE_TOOL} describes it.`,
};
// (Every tool only reads: nothing is kept, changed or sent anywhere.)
const reads = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
};
const shows = {
  ui: { resourceUri: VIEW_URI, visibility: ["model", "app"] },
  "openai/outputTemplate": VIEW_URI,
  "openai/toolInvocation/invoking": "Building the model",
  "openai/toolInvocation/invoked": "Model ready",
};

const TOOLS = [
  {
    name: GUIDE_TOOL,
    title: "Read how ShapeScript is written",
    description:
      "Returns the ShapeScript reference for this server: syntax, primitives, materials, CSG, paths and builders, units, and complete examples. Call it once before writing a model.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: reads,
  },
  {
    name: CHECK_TOOL,
    title: "Check a ShapeScript model",
    description: `Builds a ShapeScript model without showing it. Returns the mistake with its line when it does not build, and otherwise the report of what was built: size, mesh and triangle counts, what each CSG block did, and warnings, with a picture of the model in four views for you to look at. Use it for a model of many parts, to see and correct it before the user does; ${PRESENT_TOOL} builds and answers in the same way.`,
    inputSchema: {
      type: "object",
      properties: { script: SCRIPT_INPUT },
      required: ["script"],
      additionalProperties: false,
    },
    annotations: reads,
  },
  {
    name: PRESENT_TOOL,
    title: "Show a 3D model here",
    description:
      "Builds a ShapeScript model and shows it to the user in the conversation, where they can turn it, zoom, read its source and download it as USDZ, GLB or STL. A script that does not build is not shown: the mistake is returned with its line instead. Returns the report of what was built and a picture of it in four views, which is how you see what the user sees.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "A short title for the model, shown above it.",
        },
        script: SCRIPT_INPUT,
      },
      required: ["title", "script"],
      additionalProperties: false,
    },
    annotations: reads,
    _meta: shows,
  },
];

type Rpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};
export type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };
export type ToolResult = {
  content: ToolContent[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
};

const text = (
  words: string,
  more: Omit<ToolResult, "content"> = {},
): ToolResult => ({ content: [{ type: "text", text: words }], ...more });

/** What a build came to: the mistake, or what the engine said of the model
 *  and a picture of it. */
type Built =
  | { ok: false; error: ShapeScriptDiagnostic }
  | {
      ok: true;
      described: string;
      report: ShapeReport;
      sheet: Uint8Array | null;
      /** Commands the engine took and did not draw (a texture, a camera). */
      skipped: string[];
    };

function release(root: Object3D): void {
  root.traverse((object) => {
    const held = object as {
      geometry?: { dispose(): void };
      material?: { dispose(): void } | { dispose(): void }[];
    };
    held.geometry?.dispose();
    for (const material of [held.material ?? []].flat()) material.dispose();
  });
}

/** A picture as an MCP content part. */
function pictured(bytes: Uint8Array): ToolContent {
  let binary = "";
  // In pieces: one call with every byte as an argument overflows the stack.
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return { type: "image", data: btoa(binary), mimeType: "image/png" };
}

/**
 * What the engine threw, as the diagnostic its own tool would answer. Told by
 * the errors' names, which the engine sets itself: a script that fails is not
 * built a second time to ask, since failing may have taken all the time there
 * was.
 */
function diagnosed(
  cause: unknown,
  otherwise: ShapeScriptDiagnostic["code"],
): ShapeScriptDiagnostic {
  const thrown = (cause ?? {}) as {
    name?: unknown;
    line?: unknown;
    column?: unknown;
  };
  const parse = thrown.name === "ParseError";
  return {
    code: parse
      ? "PARSE_ERROR"
      : thrown.name === "ShapeScriptLimitError"
        ? "LIMIT_EXCEEDED"
        : otherwise,
    message: cause instanceof Error ? cause.message : String(cause),
    ...(parse && typeof thrown.line === "number" ? { line: thrown.line } : {}),
    ...(parse && typeof thrown.column === "number"
      ? { column: thrown.column }
      : {}),
  };
}

/**
 * Builds a script once, with the engine's own parser and converter, and reads
 * off it what the engine's tool would say (the report in sentences, the
 * commands it skipped, what `print` wrote) and a picture. Nothing is written:
 * there is no file layer here.
 */
async function build(script: unknown): Promise<Built> {
  if (typeof script !== "string" || script.trim() === "")
    return {
      ok: false,
      error: {
        code: "INVALID_ARGUMENT",
        message: "`script` is required: the ShapeScript source, as a string",
      },
    };
  if (new TextEncoder().encode(script).length > MOST_SCRIPT_BYTES)
    return {
      ok: false,
      error: {
        code: "LIMIT_EXCEEDED",
        message: `The script is longer than ${MOST_SCRIPT_BYTES} bytes. Use loops and \`define\` rather than writing each part out.`,
      },
    };
  let group: Object3D;
  try {
    group = astToThreeJS(parseShapeScript(script));
  } catch (cause) {
    return { ok: false, error: diagnosed(cause, "EVALUATION_ERROR") };
  }
  try {
    const info = sceneInfoOf(group);
    const report = shapeReportOf(group);
    const lines = [describeShapeReport(report)];
    if (info.warnings.length)
      lines.push(`Not rendered: ${info.warnings.join("; ")}`);
    if (info.logs.length) lines.push(`Output:\n${info.logs.join("\n")}`);
    // A picture that could not be drawn is a report without one.
    const sheet = await renderSheet(group).catch(() => null);
    return {
      ok: true,
      described: lines.join("\n"),
      report,
      sheet,
      skipped: info.warnings,
    };
  } finally {
    release(group);
  }
}

/** The sentences and the picture of a model that built. */
const withPicture = (
  words: string,
  built: Extract<Built, { ok: true }>,
  more: Omit<ToolResult, "content">,
): ToolResult => ({
  content: built.sheet
    ? [
        { type: "text", text: `${words}\n${SHEET_CAPTION}` },
        pictured(built.sheet),
      ]
    : [{ type: "text", text: `${words}\n${NO_SHEET}` }],
  ...more,
});

/** Said of a model some of whose commands were taken and not drawn: it is
 *  not what its script says, and the user is not left to find that out. */
const skippedNote = (built: Extract<Built, { ok: true }>): string =>
  built.skipped.length
    ? "\nSome of the script was not drawn (the `Not rendered` line above): take those commands out, or tell the user what is missing."
    : "";

/** Said where a model has no picture, so that none is looked for and the
 *  model is not built again to get one. */
const NO_SHEET =
  "No picture came with this answer: the model has no surface to draw (lines alone) or is too heavy to draw here. Go by the report, and do not say you looked at it.";

const where = (error: ShapeScriptDiagnostic): string =>
  error.line === undefined
    ? ""
    : ` (line ${error.line}${error.column === undefined ? "" : `, column ${error.column}`})`;

async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  if (name === GUIDE_TOOL) return text(guide());
  if (name === CHECK_TOOL) {
    const built = await build(args.script);
    if (!built.ok)
      return text(
        `The script does not build${where(built.error)}: ${built.error.message}\nCorrect it and check again.`,
        { structuredContent: { ok: false, error: built.error } },
      );
    return withPicture(
      `The script builds.\n${built.described}\n${built.report.warnings.length ? "Correct each warning, then show" : built.sheet ? "Look at the picture: if it is the model you meant, show" : "Show"} it with ${PRESENT_TOOL}.${skippedNote(built)}`,
      built,
      { structuredContent: { ok: true, report: built.report } },
    );
  }
  if (name === PRESENT_TOOL) {
    const title =
      typeof args.title === "string" && args.title.trim()
        ? args.title.trim()
        : "3D model";
    const built = await build(args.script);
    if (!built.ok)
      return text(
        `The model was not shown: the script does not build${where(built.error)}: ${built.error.message}\nCorrect it and call ${PRESENT_TOOL} again.`,
        { isError: true, structuredContent: { error: built.error } },
      );
    const warned = Boolean(built.report.warnings.length);
    return withPicture(
      `"${title}" is shown to the user: they can turn it, zoom, read its source and download it as USDZ, GLB or STL from the view.\n${built.described}\n${
        warned
          ? `It was built with warnings, listed above. Correct each one and call ${PRESENT_TOOL} again, or tell the user about it.`
          : built.sheet
            ? `Look at the picture before you answer: if a part is turned, tilted, floating or out of place, correct the script and call ${PRESENT_TOOL} again without waiting to be told. Otherwise tell the user it is shown, in a line; do not repeat the script.`
            : "Tell the user it is shown, in a line; do not repeat the script."
      }${skippedNote(built)}`,
      built,
      {
        structuredContent: { title, report: built.report },
        // The source goes to the view only: the model wrote it and need not
        // read it again.
        _meta: { shape: { title, script: args.script } },
      },
    );
  }
  throw new RangeError(`there is no tool called ${name}`);
}

async function answer(
  message: Rpc,
  env: McpEnv,
  request: Request,
): Promise<unknown> {
  const params = message.params ?? {};
  switch (message.method) {
    case "initialize": {
      const asked = String(params.protocolVersion ?? "");
      return {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false, subscribe: false },
        },
        serverInfo: {
          name: "shapescript",
          title: "ShapeScript",
          version: SERVER_VERSION,
        },
        instructions: INSTRUCTIONS,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call":
      try {
        return await call(
          String(params.name),
          (params.arguments ?? {}) as Record<string, unknown>,
        );
      } catch (error) {
        if (error instanceof RangeError) throw error;
        return text("Something went wrong here while doing that. Try again.", {
          isError: true,
        });
      }
    case "resources/list":
      return {
        resources: [
          {
            uri: VIEW_URI,
            name: "view",
            title: "A 3D model, shown",
            mimeType: VIEW_TYPE,
          },
        ],
      };
    case "resources/templates/list":
      return { resourceTemplates: [] };
    case "prompts/list":
      return { prompts: [] };
    case "resources/read": {
      if (params.uri !== VIEW_URI)
        throw new RangeError(`there is nothing at ${String(params.uri)}`);
      const domains = [...(env.viewDomains ?? [])];
      // Both ways of saying the same: the MCP Apps fields, and the keys
      // ChatGPT read before it knew them. Which origin the view stands at is
      // each host's own to say, so the standard `domain` is left out;
      // ChatGPT is given this server's, by its own key.
      const ui = {
        csp: { resourceDomains: domains, connectDomains: domains },
        // For the source's Copy button. A host that does not grant it leaves
        // the text to be selected by hand.
        permissions: { clipboardWrite: {} },
        prefersBorder: true,
      };
      const legacy = {
        "openai/widgetCSP": {
          resource_domains: domains,
          connect_domains: domains,
        },
        "openai/widgetDomain": new URL(request.url).origin,
        "openai/widgetPrefersBorder": true,
        "openai/widgetDescription":
          "A 3D model, shown ready to turn: the user drags to orbit, scrolls to zoom, and can read its ShapeScript source or download it.",
      };
      return {
        contents: [
          {
            uri: VIEW_URI,
            mimeType: VIEW_TYPE,
            text: await env.view(),
            _meta: { ui, ...legacy },
          },
        ],
      };
    }
    default:
      throw new TypeError(`method not found: ${String(message.method)}`);
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers":
    "content-type, authorization, mcp-protocol-version, mcp-session-id, accept",
  "access-control-expose-headers": "mcp-session-id",
};
const sent = (body: unknown, status = 200): Response =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { "content-type": "application/json" }),
      "cache-control": "no-store",
      ...CORS,
    },
  });

async function one(
  message: Rpc,
  env: McpEnv,
  request: Request,
): Promise<unknown | undefined> {
  // A notification is not answered.
  if (message.id === undefined || message.id === null) return undefined;
  try {
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: await answer(message, env, request),
    };
  } catch (error) {
    const code =
      error instanceof TypeError
        ? -32601
        : error instanceof RangeError
          ? -32602
          : -32603;
    return {
      jsonrpc: "2.0",
      id: message.id,
      error: {
        code,
        message:
          error instanceof Error && code !== -32603
            ? error.message
            : "internal error",
      },
    };
  }
}

/** The most bytes in one request: a script at its longest, and room for the
 *  envelope around it. */
export const MOST_REQUEST_BYTES = MOST_SCRIPT_BYTES * 2;

/** The request's body as text, or null when it is longer than the limit —
 *  by what it says of itself, or, said or not, by what arrives. */
async function bounded(request: Request): Promise<string | null> {
  const said = Number(request.headers.get("content-length") ?? 0);
  if (said > MOST_REQUEST_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const pieces: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MOST_REQUEST_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    pieces.push(value);
  }
  const whole = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return new TextDecoder().decode(whole);
}

/** The most messages in one batch. */
export const MOST_BATCH = 8;

/** A JSON-RPC 2.0 request or notification: anything else is not acted on. */
const isRpc = (value: unknown): value is Rpc => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const message = value as Rpc;
  return (
    message.jsonrpc === "2.0" &&
    typeof message.method === "string" &&
    (message.id === undefined ||
      message.id === null ||
      typeof message.id === "string" ||
      typeof message.id === "number")
  );
};

/** Answers one request to the MCP server, wherever it is mounted. */
export async function serve(request: Request, env: McpEnv): Promise<Response> {
  const origin = request.headers.get("origin");
  if (
    origin !== null &&
    env.allowedOrigins &&
    !env.allowedOrigins.includes(origin)
  )
    return new Response("This origin may not call this server.", {
      status: 403,
    });
  if (request.method === "OPTIONS") return sent(null, 204);
  // There is no stream to open and no session to end: only questions and
  // answers.
  if (request.method !== "POST")
    return new Response("This is an MCP server: POST JSON-RPC here.", {
      status: 405,
      headers: { allow: "POST, OPTIONS", ...CORS },
    });
  // Read to a limit, not whole: the limits on a script and on a batch are
  // looked at after parsing, which a body of any length would never reach.
  const read = await bounded(request);
  if (read === null)
    return new Response(`A request is at most ${MOST_REQUEST_BYTES} bytes.`, {
      status: 413,
      headers: CORS,
    });
  let body: unknown;
  try {
    body = JSON.parse(read);
  } catch {
    return sent(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "that is not JSON" },
      },
      400,
    );
  }
  const invalid = {
    jsonrpc: "2.0",
    id: null,
    error: { code: -32600, message: "that is not a JSON-RPC message" },
  };
  if (Array.isArray(body)) {
    if (body.length === 0 || !body.every(isRpc)) return sent(invalid, 400);
    // A batch is for the small questions of a handshake. Unbounded, it is a
    // way to ask for the view's page a hundred times in one answer, or for a
    // hundred builds in one request's time.
    const heavy = body.filter(
      (message) =>
        message.method === "tools/call" || message.method === "resources/read",
    ).length;
    if (body.length > MOST_BATCH || heavy > 1)
      return sent(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32600,
            message: `a batch has at most ${MOST_BATCH} messages, and at most one tools/call or resources/read`,
          },
        },
        400,
      );
    // One after another: a build holds the thread, so side by side gains
    // nothing, and the answers come in the order asked.
    const answers: unknown[] = [];
    for (const message of body) {
      const answered = await one(message, env, request);
      if (answered !== undefined) answers.push(answered);
    }
    return answers.length > 0 ? sent(answers) : sent(null, 202);
  }
  if (!isRpc(body)) return sent(invalid, 400);
  const answered = await one(body, env, request);
  return answered === undefined ? sent(null, 202) : sent(answered);
}
