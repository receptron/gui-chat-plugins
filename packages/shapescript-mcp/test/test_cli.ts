// `get_mulmo3d_cli`: the CLI and its skill handed out as files a deployment
// keeps beside its script — where they are and what they hash to, and, for a
// client with no way to the web, the same bytes a bounded chunk at a time.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CLI_CHUNK,
  CLI_TOOL,
  MOST_CLI_CHUNK,
  assetsCli,
  manifestOf,
  serve,
  type CliKit,
  type ToolResult,
} from "../src/index";
import { writeCliKit } from "../scripts/cli-kit.mjs";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

// A stand-in engine: a CLI longer than one chunk, and a skill whose text has
// characters of two and three bytes.
const engine = mkdtempSync(join(tmpdir(), "mulmo3d-engine-"));
mkdirSync(join(engine, "dist"));
mkdirSync(join(engine, "skills/mulmo3d"), { recursive: true });
writeFileSync(join(engine, "package.json"), '{"version":"9.8.7"}');
const CLI = Uint8Array.from({ length: CLI_CHUNK * 2 + 1234 }, (_, at) =>
  at % 251 === 0 ? 0xff : at % 256,
);
const SKILL = "# Mulmo3D\n\né 形を作る。\n".repeat(40);
writeFileSync(join(engine, "dist/mulmo3d.mjs"), CLI);
writeFileSync(join(engine, "skills/mulmo3d/SKILL.md"), SKILL);

const out = mkdtempSync(join(tmpdir(), "mulmo3d-kit-"));
const written = writeCliKit(join(out, "mulmo3d"), engine);

/** The directory as a deployment's static files: only what is in it. */
const asked: string[] = [];
const fetchFile = async (path: string) => {
  asked.push(path);
  const file = join(out, path);
  return existsSync(file)
    ? new Response(readFileSync(file))
    : new Response("not found", { status: 404 });
};
const ORIGIN = "https://kit.example";
const kit = assetsCli({ fetch: fetchFile, origin: ORIGIN });

const view = async () => "<!doctype html>";
async function rpc<T>(
  method: string,
  params: unknown,
  cli?: CliKit,
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    { view, ...(cli ? { cli } : {}) },
  );
  const answered = (await response.json()) as { result?: T; error?: unknown };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as T;
}
const call = (
  args: Record<string, unknown> = {},
  cli: CliKit = kit,
  headers?: Record<string, string>,
) =>
  rpc<ToolResult>(
    "tools/call",
    { name: CLI_TOOL, arguments: args },
    cli,
    headers,
  );
const said = (result: ToolResult) =>
  result.content.map((part) => ("text" in part ? part.text : "")).join("\n");

type Chunk = {
  file: string;
  offset: number;
  length: number;
  total: number;
  next: number | null;
  encoding: string;
  chunkSha256: string;
  sha256: string;
};
const dataOf = (result: ToolResult) => {
  const [, data] = result.content;
  assert.ok(data && "text" in data);
  return data.text;
};

describe("the kit a deployment serves (scripts/cli-kit.mjs)", () => {
  it("copies the two files and writes their lengths and digests", () => {
    assert.deepEqual(readdirSync(join(out, "mulmo3d")).sort(), [
      "SKILL.md",
      "manifest.json",
      "mulmo3d.mjs",
    ]);
    assert.deepEqual(written, {
      version: "9.8.7",
      files: [
        { name: "mulmo3d.mjs", bytes: CLI.length, sha256: sha(CLI) },
        {
          name: "SKILL.md",
          bytes: Buffer.byteLength(SKILL),
          sha256: sha(Buffer.from(SKILL)),
        },
      ],
    });
    assert.deepEqual(
      new Uint8Array(readFileSync(join(out, "mulmo3d/mulmo3d.mjs"))),
      CLI,
    );
  });

  it("refuses to write a kit without the built CLI", () => {
    const empty = mkdtempSync(join(tmpdir(), "mulmo3d-empty-"));
    writeFileSync(join(empty, "package.json"), '{"version":"1.0.0"}');
    assert.throws(
      () => writeCliKit(join(empty, "out"), empty),
      /mulmo3d\.mjs is missing/,
    );
  });
});

describe("a manifest, read", () => {
  const good = { name: "SKILL.md", bytes: 3, sha256: "a".repeat(64) };
  it("takes only the two names", () => {
    const read = manifestOf({
      version: "1.0.0",
      files: [good, { ...good, name: "../worker.ts" }],
    });
    assert.deepEqual(read, { version: "1.0.0", files: [good] });
  });
  it("is nothing when a length or a digest is not one", () => {
    for (const file of [
      { ...good, bytes: 0 },
      { ...good, bytes: 1.5 },
      { ...good, bytes: 1e12 },
      { ...good, sha256: "A".repeat(64) },
      { ...good, sha256: "abc" },
    ])
      assert.equal(manifestOf({ version: "1.0.0", files: [file] }), null);
    assert.equal(manifestOf({ version: "1 0", files: [good] }), null);
    assert.equal(manifestOf({ version: "1.0.0", files: [] }), null);
    assert.equal(manifestOf(null), null);
  });
});

describe(CLI_TOOL, () => {
  it("is offered only by a deployment that has the files", async () => {
    const names = async (cli?: CliKit) =>
      (
        await rpc<{ tools: { name: string }[] }>("tools/list", {}, cli)
      ).tools.map((tool) => tool.name);
    assert.ok((await names(kit)).includes(CLI_TOOL));
    assert.ok(!(await names()).includes(CLI_TOOL));
    const response = await serve(
      new Request("https://shapes.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: CLI_TOOL, arguments: {} },
        }),
      }),
      { view },
    );
    const { error } = (await response.json()) as { error?: unknown };
    assert.ok(error, "without the files there is no such tool");
  });

  it("says where each file is, how long, and what it hashes to", async () => {
    const result = await call();
    assert.equal(result.isError, undefined);
    const { version, files, chunks } = result.structuredContent as {
      version: string;
      files: Record<string, unknown>[];
      chunks: unknown;
    };
    assert.equal(version, "9.8.7");
    assert.deepEqual(files[0], {
      name: "mulmo3d.mjs",
      bytes: CLI.length,
      sha256: sha(CLI),
      url: `${ORIGIN}/mulmo3d/mulmo3d.mjs`,
      mimeType: "text/javascript",
      integrity: `sha256-${createHash("sha256").update(CLI).digest("base64")}`,
    });
    assert.equal(files[1]?.url, `${ORIGIN}/mulmo3d/SKILL.md`);
    assert.deepEqual(chunks, {
      defaultBytes: CLI_CHUNK,
      mostBytes: MOST_CLI_CHUNK,
    });
    const words = said(result);
    for (const part of [
      sha(CLI),
      `${ORIGIN}/mulmo3d/mulmo3d.mjs`,
      "check scene.shape --json",
      "render scene.shape --times 0,1,2 -o frames",
      "movie scene.shape --fps 24 -o movie.mp4",
      "audio scene.shape -o audio.wav",
      "Puppeteer 25",
      "FFmpeg",
    ])
      assert.ok(words.includes(part), part);
    // A video file is not part of the default: it is listed apart, for when
    // the user explicitly asks for one.
    const asked = words.indexOf(
      "Only when the user explicitly asks for a downloadable video file, an export or an MP4:",
    );
    assert.ok(asked > words.indexOf("audio scene.shape -o audio.wav"));
    assert.ok(asked < words.indexOf("movie scene.shape --fps 24"));
    assert.ok(
      words.includes("no MP4, no preview encode, no FFmpeg setup"),
      words,
    );
    // Short: an answer to read, not the files.
    assert.ok(words.length < 2000, String(words.length));
    assert.ok(JSON.stringify(result).length < 4000);
    // (Only the manifest was read for it.)
    assert.equal(result.content.length, 1);
  });

  it("links the files for a host that reads resource links", async () => {
    const result = await call({}, kit, {
      "mcp-protocol-version": "2025-06-18",
    });
    assert.deepEqual(result.content.slice(1), [
      {
        type: "resource_link",
        uri: `${ORIGIN}/mulmo3d/mulmo3d.mjs`,
        name: "mulmo3d.mjs",
        mimeType: "text/javascript",
        size: CLI.length,
      },
      {
        type: "resource_link",
        uri: `${ORIGIN}/mulmo3d/SKILL.md`,
        name: "SKILL.md",
        mimeType: "text/markdown",
        size: Buffer.byteLength(SKILL),
      },
    ]);
    const older = await call({}, kit, {
      "mcp-protocol-version": "2025-03-26",
    });
    assert.equal(older.content.length, 1);
  });

  it("reads the summary without reading a file", async () => {
    asked.length = 0;
    await call();
    assert.deepEqual(asked, ["/mulmo3d/manifest.json"]);
  });

  it("hands the CLI out in chunks that add up to the file", async () => {
    const parts: Buffer[] = [];
    let offset: number | null = 0;
    let calls = 0;
    while (offset !== null) {
      const result = await call({
        file: "mulmo3d.mjs",
        offset,
        sha256: sha(CLI),
      });
      assert.equal(result.isError, undefined, said(result));
      const meta = result.structuredContent as Chunk;
      const first = result.content[0];
      assert.ok(first && "text" in first);
      assert.deepEqual(JSON.parse(first.text), meta);
      const bytes = Buffer.from(dataOf(result), "base64");
      assert.equal(bytes.length, meta.length);
      assert.ok(meta.length <= CLI_CHUNK);
      assert.equal(meta.offset, offset);
      assert.equal(meta.total, CLI.length);
      assert.equal(meta.sha256, sha(CLI));
      assert.equal(meta.chunkSha256, sha(bytes));
      parts.push(bytes);
      offset = meta.next;
      calls += 1;
      assert.ok(calls < 10);
    }
    assert.equal(calls, 3);
    assert.deepEqual(new Uint8Array(Buffer.concat(parts)), CLI);
  });

  it("gives the skill as text, each chunk ending on a character", async () => {
    let text = "";
    let offset: number | null = 0;
    while (offset !== null) {
      const result = await call({
        file: "SKILL.md",
        offset,
        length: 50,
        encoding: "utf8",
      });
      assert.equal(result.isError, undefined, said(result));
      const meta = result.structuredContent as Chunk;
      const data = dataOf(result);
      assert.equal(Buffer.byteLength(data), meta.length);
      assert.ok(meta.length <= 50 && meta.length > 0);
      assert.ok(!data.includes("\ufffd"));
      text += data;
      offset = meta.next;
    }
    assert.equal(text, SKILL);
    // A chunk shorter than a character still moves on.
    const at = Buffer.from(SKILL).indexOf(Buffer.from("形"));
    const one = await call({
      file: "SKILL.md",
      offset: at,
      length: 1,
      encoding: "utf8",
    });
    assert.equal(dataOf(one), "形");
    const inside = await call({
      file: "SKILL.md",
      offset: at + 1,
      encoding: "utf8",
    });
    assert.equal(inside.isError, true);
    // Bytes that are not text are not passed off as text.
    const binary = await call({ file: "mulmo3d.mjs", encoding: "utf8" });
    assert.equal(binary.isError, true);
    assert.match(said(binary), /base64/);
  });

  it("refuses what is out of bounds, and any name but the two", async () => {
    for (const args of [
      { file: "manifest.json" },
      { file: "../manifest.json" },
      { file: "/etc/passwd" },
      { file: "mulmo3d.mjs", offset: -1 },
      { file: "mulmo3d.mjs", offset: 1.5 },
      { file: "mulmo3d.mjs", offset: CLI.length },
      { file: "mulmo3d.mjs", length: 0 },
      { file: "mulmo3d.mjs", length: MOST_CLI_CHUNK + 1 },
      { file: "mulmo3d.mjs", encoding: "hex" },
      { file: "mulmo3d.mjs", sha256: "0".repeat(64) },
      { offset: 10 },
    ]) {
      asked.length = 0;
      const result = await call(args);
      assert.equal(result.isError, true, JSON.stringify(args));
      // Nothing but the manifest was asked for: no path of the caller's.
      assert.deepEqual(asked, ["/mulmo3d/manifest.json"], JSON.stringify(args));
    }
    const most = await call({ file: "mulmo3d.mjs", length: MOST_CLI_CHUNK });
    assert.equal((most.structuredContent as Chunk).length, CLI.length);
  });

  it("answers nothing of a file that is not what the manifest says", async () => {
    const manifest = await kit.manifest();
    assert.ok(manifest);
    const swapped: CliKit = {
      manifest: async () => manifest,
      read: async () => CLI.map((byte, at) => (at === 5 ? byte ^ 1 : byte)),
    };
    const result = await call({ file: "mulmo3d.mjs" }, swapped);
    assert.equal(result.isError, true);
    assert.equal(result.content.length, 1);
    const shorter: CliKit = { ...swapped, read: async () => CLI.subarray(1) };
    assert.equal((await call({ file: "mulmo3d.mjs" }, shorter)).isError, true);
  });

  it("says so when the files were not deployed", async () => {
    const none = assetsCli({
      fetch: async () => new Response("not found", { status: 404 }),
      origin: ORIGIN,
    });
    const result = await call({}, none);
    assert.equal(result.isError, true);
    assert.match(said(result), /not available/);
  });

  it("works with no address to download from: chunks only", async () => {
    const offline = assetsCli({ fetch: fetchFile });
    const result = await call({}, offline, {
      "mcp-protocol-version": "2025-06-18",
    });
    assert.equal(result.content.length, 1);
    assert.ok(!said(result).includes("http"));
    assert.match(said(result), /Read each file through/);
    const chunk = await call({ file: "SKILL.md", encoding: "utf8" }, offline);
    assert.equal(dataOf(chunk), SKILL);
  });

  it("with files that are only downloaded, sends a chunk's asker there", async () => {
    const manifest = await kit.manifest();
    assert.ok(manifest);
    const links: CliKit = { manifest: async () => manifest };
    const summary = await call({}, links);
    assert.equal(
      (summary.structuredContent as { chunks?: unknown }).chunks,
      undefined,
    );
    const result = await call({ file: "SKILL.md" }, links);
    assert.equal(result.isError, true);
    assert.ok(said(result).includes(`${ORIGIN}/mulmo3d/SKILL.md`));
    // The review commands, by the version that has them, and no video.
    assert.match(
      said(summary),
      /With CLI 8\.24\.0 or later, review a whole scene in one picture \(PNG and JSON only/,
    );
    for (const command of ["storyboard", "compare", "analyze-motion"])
      assert.ok(said(summary).includes(`node mulmo3d.mjs ${command} `));
  });
});

it("only distributes the WebGPU sidecar in an opt-in kit", () => {
  const name = "mulmo3d-webgpu.mjs";
  const body = Buffer.from("export const preview = true");
  writeFileSync(join(engine, "dist", name), body);
  const beta = writeCliKit(join(out, "beta"), engine, true);
  assert.deepEqual(
    manifestOf(beta)?.files.find((f) => f.name === name),
    { name, bytes: body.length, sha256: sha(body) },
  );
  assert.deepEqual(readFileSync(join(out, "beta", name)), body);
  assert.equal(
    writeCliKit(join(out, "ordinary"), engine).files.some(
      (f) => f.name === name,
    ),
    false,
  );
});
