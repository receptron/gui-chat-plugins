// The Mulmo3D CLI and its skill, handed to an assistant that works in a
// terminal: `get_mulmo3d_cli` says where the two files are, how long they are
// and what they hash to, and what the CLI does. Neither file is in this
// package or in a deployment's script: a deployment keeps them as static files
// (`scripts/cli-kit.mjs` writes the directory) and gives a `CliKit` that reads
// them (`McpEnv.cli`; `assetsCli` for a directory served over `fetch`).
//
// A client that can reach the web downloads each file from its `url` and
// checks the digest. One that cannot (its MCP connection is its only way out)
// reads a file through the tool instead, a bounded chunk a call, each with its
// own digest and the whole file's. A file is named by one of two fixed names:
// no path of the caller's is ever read.

import type { ToolContent, ToolResult } from "./mcp";

export const CLI_TOOL = "get_mulmo3d_cli";

/** The files of the kit: the CLI (one ESM file for Node 22+) and the skill
 *  that tells an agent how to use it. The only names a call may ask for. */
export const CLI_FILES = [
  "mulmo3d.mjs",
  "SKILL.md",
  "mulmo3d-webgpu.mjs",
] as const;
export type CliFileName = (typeof CLI_FILES)[number];

const TYPES: Record<CliFileName, string> = {
  "mulmo3d.mjs": "text/javascript",
  "SKILL.md": "text/markdown",
  "mulmo3d-webgpu.mjs": "text/javascript",
};

/** The bytes of one chunk: what a call gets when it names no `length`, and
 *  the most it may ask for. */
export const CLI_CHUNK = 65_536;
export const MOST_CLI_CHUNK = 262_144;
/** The longest file a manifest may name. */
export const MOST_CLI_FILE = 32_000_000;

export type CliFile = {
  name: CliFileName;
  bytes: number;
  /** Lowercase hex. */
  sha256: string;
  /** Where the file is downloaded, when the deployment serves it. */
  url?: string;
};
export type CliManifest = { version: string; files: CliFile[] };

/** What a deployment gives (`McpEnv.cli`). */
export type CliKit = {
  /** What there is to hand out; null when the files were not deployed. */
  manifest: () => Promise<CliManifest | null>;
  /** One whole file, for a client that reads it in chunks. Left out, the
   *  files are only downloaded. */
  read?: (name: CliFileName) => Promise<Uint8Array | null>;
};

const isName = (value: unknown): value is CliFileName =>
  CLI_FILES.includes(value as CliFileName);

/** A manifest as `scripts/cli-kit.mjs` wrote it, or null: only the allowed names,
 *  a length and a digest for each. Anything else in it is not read. */
export function manifestOf(
  raw: unknown,
  urlOf?: (name: CliFileName) => string,
): CliManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const { version, files } = raw as Record<string, unknown>;
  if (typeof version !== "string" || !/^[\w.+-]{1,40}$/.test(version))
    return null;
  if (!Array.isArray(files)) return null;
  const read: CliFile[] = [];
  for (const name of CLI_FILES) {
    const file = files.find(
      (entry) => entry && typeof entry === "object" && entry.name === name,
    ) as Record<string, unknown> | undefined;
    if (!file) continue;
    const { bytes, sha256 } = file;
    if (
      !Number.isSafeInteger(bytes) ||
      (bytes as number) < 1 ||
      (bytes as number) > MOST_CLI_FILE ||
      typeof sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(sha256)
    )
      return null;
    read.push({
      name,
      bytes: bytes as number,
      sha256,
      ...(urlOf ? { url: urlOf(name) } : {}),
    });
  }
  return read.length ? { version, files: read } : null;
}

/**
 * The kit of a deployment that serves the directory `scripts/cli-kit.mjs`
 * wrote as static files: `fetch` reads a path of this server's own (a
 * Cloudflare `ASSETS` binding, a directory), and `origin` is where the same
 * paths are public. Without `origin` no address is given, only chunks.
 */
export function assetsCli(options: {
  fetch: (path: string) => Promise<Response>;
  origin?: string;
  /** The directory's path. */
  base?: string;
}): CliKit {
  const base = options.base ?? "/mulmo3d";
  const { origin } = options;
  return {
    async manifest() {
      const response = await options.fetch(`${base}/manifest.json`);
      if (!response.ok) return null;
      return manifestOf(
        await response.json().catch(() => null),
        origin ? (name) => new URL(`${base}/${name}`, origin).href : undefined,
      );
    },
    async read(name) {
      if (!isName(name)) return null;
      const response = await options.fetch(`${base}/${name}`);
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    },
  };
}

export const cliTool = {
  name: CLI_TOOL,
  title: "Get the Mulmo3D CLI",
  description: `For an agent with a shell and Node 22+, the first call when creating a scene or changing one many times: where to download the Mulmo3D CLI (mulmo3d.mjs, one file for Node 22+, no npm install) and its skill (SKILL.md), each with its length and SHA-256, and what the CLI's commands are (check, render, audio and movie on local .shape files). Check and render locally, then show the user the scene with present_shapescript, which is also the answer to "make a video" or "make an animation" (動画を作って); run movie, encode an MP4 or set up FFmpeg only when the user explicitly asks for a downloadable video file, an export or an MP4. The scene shown by present_shapescript: it is drawn in their browser View and no picture comes back, so never say you saw it. Without a shell or Node 22+ do not call this: use check_shapescript for diagnostics and present_shapescript for the user. Call with no arguments first. Only when the files cannot be downloaded over HTTP, read one through this tool: pass \`file\`, then follow \`next\` as \`offset\` until it is null, and check the digests.`,
  inputSchema: {
    type: "object",
    properties: {
      file: {
        type: "string",
        enum: [...CLI_FILES],
        description: "Read a chunk of this file instead of the summary.",
      },
      offset: { type: "integer", minimum: 0, default: 0 },
      length: {
        type: "integer",
        minimum: 1,
        maximum: MOST_CLI_CHUNK,
        default: CLI_CHUNK,
        description: "Bytes of the file in this chunk.",
      },
      encoding: {
        type: "string",
        enum: ["base64", "utf8"],
        default: "base64",
        description:
          "utf8 returns text and ends the chunk on a character: go on from `next`.",
      },
      sha256: {
        type: "string",
        pattern: "^[0-9a-f]{64}$",
        description:
          "The file's digest from the first chunk: a later chunk is refused if the file changed.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
    idempotentHint: true,
  },
};

const failed = (words: string): ToolResult => ({
  content: [{ type: "text", text: words }],
  isError: true,
});

const hex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function digest(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", copy)));
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** A digest as a page's `integrity` attribute writes it. */
const integrity = (sha256: string): string =>
  `sha256-${base64(Uint8Array.from(sha256.match(/../g) ?? [], (pair) => parseInt(pair, 16)))}`;

const UNAVAILABLE =
  "The Mulmo3D CLI is not available from this server right now.";

const COMMANDS = `Commands (outputs are written only where -o says):
  node mulmo3d.mjs check scene.shape --json
  node mulmo3d.mjs render scene.shape --time 1 -o frame.png
  node mulmo3d.mjs render scene.shape --times 0,1,2 -o frames
  node mulmo3d.mjs audio scene.shape -o audio.wav
With CLI 8.24.0 or later, review a whole scene in one picture (PNG and JSON only; SKILL.md says how, with recipes for materials, camera and lighting):
  node mulmo3d.mjs storyboard scene.shape -o sheet.png
  node mulmo3d.mjs compare before.shape after.shape -o pair.png
  node mulmo3d.mjs analyze-motion scene.shape --subject NAME --json
8.40+ compare --around 60 --fps 30 --json checks repairs.
8.35+ audition compares 2–6 equal-duration takes. Record a blind verdict.
8.36+ review and audition accept --crop x,y,width,height.
8.37+ refine compares the verified winner to an edit. Keep keys private (see SKILL.md).
Only when the user explicitly asks for a downloadable video file, an export or an MP4:
  node mulmo3d.mjs movie scene.shape --fps 24 -o movie.mp4
"Make a video" or "make an animation" (動画を作って) alone means present_shapescript and the link it answers: no MP4, no preview encode, no FFmpeg setup.
render and movie take --width, --height and --fonts <dir>.
check and audio need nothing but Node 22+ and work offline. render and movie also need Puppeteer 25 with Chromium, installed by the user; movie needs FFmpeg too.`;

/** Whether the host that asks reads a `resource_link` (MCP 2025-06-18): it
 *  says its protocol in a header from that version on. */
const readsLinks = (request: Request): boolean =>
  (request.headers.get("mcp-protocol-version") ?? "") >= "2025-06-18";

function summary(
  manifest: CliManifest,
  chunks: boolean,
  request: Request,
): ToolResult {
  const files = manifest.files.map((file) => ({
    ...file,
    mimeType: TYPES[file.name],
    integrity: integrity(file.sha256),
  }));
  const downloads = files.every((file) => file.url);
  const lines = [
    `Mulmo3D CLI ${manifest.version}: one file for Node 22+, no npm install.`,
    ...files.map(
      (file) =>
        `- ${file.name}: ${file.bytes} bytes, sha256 ${file.sha256}${file.url ? `, ${file.url}` : ""}`,
    ),
    downloads
      ? `Download each file beside the user's project, check its SHA-256, and keep SKILL.md as the skill mulmo3d/SKILL.md where the agent reads skills.${chunks ? ` With no HTTP access, read a file through ${CLI_TOOL} instead (\`file\`, then \`offset\`).` : ""}`
      : `Read each file through ${CLI_TOOL} (\`file\`, then \`offset\` from \`next\`), check its SHA-256, and keep SKILL.md as the skill mulmo3d/SKILL.md where the agent reads skills.`,
    ...(files.some((f) => f.name === "mulmo3d-webgpu.mjs")
      ? [
          `WebGPU preview for local render and movie only. Keep both .mjs files together. Use --backend webgpu for WebGPU tests. The View starts in WebGL. Use the WebGPU button if available. Report preview limitations. For a local test in a clean directory install Dawn with npm install --ignore-scripts webgpu@0.6.2. GPU-less Linux x64 can reuse the diagnostic kit's node_modules and sw directory with LD_LIBRARY_PATH="$PWD/sw" VK_ICD_FILENAMES="$PWD/sw/vk_swiftshader_icd.json" node mulmo3d.mjs render scene.shape --backend webgpu -o frame.png. No Chromium needed for this path.`,
        ]
      : []),
    COMMANDS,
  ];
  const links: ToolContent[] = readsLinks(request)
    ? files.flatMap((file) =>
        file.url
          ? [
              {
                type: "resource_link" as const,
                uri: file.url,
                name: file.name,
                mimeType: file.mimeType,
                size: file.bytes,
              },
            ]
          : [],
      )
    : [];
  return {
    content: [{ type: "text", text: lines.join("\n") }, ...links],
    structuredContent: {
      version: manifest.version,
      files,
      ...(chunks
        ? { chunks: { defaultBytes: CLI_CHUNK, mostBytes: MOST_CLI_CHUNK } }
        : {}),
    },
  };
}

const continues = (byte: number | undefined): boolean =>
  byte !== undefined && (byte & 0xc0) === 0x80;

async function chunk(
  kit: CliKit,
  manifest: CliManifest,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const file = manifest.files.find(({ name }) => name === args.file);
  if (!file)
    return failed(
      `No chunk was read: \`file\` is one of ${manifest.files.map(({ name }) => name).join(", ")}.`,
    );
  const offset = args.offset ?? 0;
  const length = args.length ?? CLI_CHUNK;
  const encoding = args.encoding ?? "base64";
  if (!Number.isSafeInteger(offset) || (offset as number) < 0)
    return failed("No chunk was read: `offset` is a whole number from 0.");
  if (
    !Number.isSafeInteger(length) ||
    (length as number) < 1 ||
    (length as number) > MOST_CLI_CHUNK
  )
    return failed(
      `No chunk was read: \`length\` is from 1 to ${MOST_CLI_CHUNK}.`,
    );
  if (encoding !== "base64" && encoding !== "utf8")
    return failed("No chunk was read: `encoding` is base64 or utf8.");
  if (args.sha256 !== undefined && args.sha256 !== file.sha256)
    return failed(
      `No chunk was read: ${file.name} changed (its sha256 is now ${file.sha256}). Start again from offset 0.`,
    );
  const start = offset as number;
  if (start >= file.bytes)
    return failed(
      `No chunk was read: ${file.name} has ${file.bytes} bytes, and \`offset\` is past them.`,
    );
  if (!kit.read)
    return failed(
      `This server does not hand out ${file.name} in chunks: download it${file.url ? ` from ${file.url}` : ""}.`,
    );
  const bytes = await kit.read(file.name);
  // What was read is what the manifest promised, or nothing is answered: a
  // chunk of another file would only fail the client's check at the end.
  if (
    !bytes ||
    bytes.length !== file.bytes ||
    (await digest(bytes)) !== file.sha256
  )
    return failed(UNAVAILABLE);
  let end = Math.min(file.bytes, start + (length as number));
  let data: string;
  if (encoding === "utf8") {
    if (continues(bytes[start]))
      return failed(
        "No chunk was read: `offset` is inside a character. Go on from the `next` of the chunk before.",
      );
    // End on a character: back to its first byte, or (a chunk shorter than
    // one character) on to its last.
    while (end < file.bytes && continues(bytes[end])) end -= 1;
    if (end <= start) {
      end = start + 1;
      while (end < file.bytes && continues(bytes[end])) end += 1;
    }
    try {
      data = new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(start, end),
      );
    } catch {
      return failed(
        `No chunk was read: ${file.name} is not text there. Use base64.`,
      );
    }
  } else data = base64(bytes.subarray(start, end));
  const part = bytes.subarray(start, end);
  const meta = {
    file: file.name,
    offset: start,
    length: part.length,
    total: file.bytes,
    next: end < file.bytes ? end : null,
    encoding,
    chunkSha256: await digest(part),
    sha256: file.sha256,
  };
  return {
    content: [
      { type: "text", text: JSON.stringify(meta) },
      { type: "text", text: data },
    ],
    structuredContent: meta,
  };
}

/** Answers `get_mulmo3d_cli`. */
export async function cliCall(
  kit: CliKit,
  args: Record<string, unknown>,
  request: Request,
): Promise<ToolResult> {
  const manifest = await kit.manifest().catch(() => null);
  if (!manifest) return failed(UNAVAILABLE);
  if (args.file === undefined) {
    const more = ["offset", "length", "encoding", "sha256"].find(
      (key) => args[key] !== undefined,
    );
    return more
      ? failed(`No chunk was read: \`${more}\` needs \`file\`.`)
      : summary(manifest, Boolean(kit.read), request);
  }
  try {
    return await chunk(kit, manifest, args);
  } catch {
    return failed(UNAVAILABLE);
  }
}
