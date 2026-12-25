// What a deployment that hands out the CLI (`McpEnv.cli`) tells an agent with
// a shell: work on a local file first, then present it. One line of the
// instructions and the tool's description, and nothing for anybody else.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHECK_TOOL,
  CLI_TOOL,
  GUIDE_TOOL,
  PRESENT_TOOL,
  serve,
  type CliKit,
} from "../src/index";

// The guidance is given for the deployment, not for what the kit holds.
const kit: CliKit = { manifest: async () => null };

async function rpc<T>(method: string, cli?: CliKit): Promise<T> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: { protocolVersion: "2025-06-18" },
      }),
    }),
    { view: async () => "<!doctype html>", ...(cli ? { cli } : {}) },
  );
  const answered = (await response.json()) as { result?: T; error?: unknown };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as T;
}
const instructionsOf = async (cli?: CliKit) =>
  (await rpc<{ instructions: string }>("initialize", cli)).instructions;
const lineOf = (instructions: string) =>
  instructions.split("\n").filter((line) => line.includes(CLI_TOOL));

/** The line that keeps a video file for when one is asked for. */
const EXPORT_ONLY = /only when the user explicitly asks for a downloadable/;

describe("CLI-first guidance (McpEnv.cli)", () => {
  it("says it in one short line, early in the instructions", async () => {
    const instructions = await instructionsOf(kit);
    const lines = lineOf(instructions);
    assert.equal(lines.length, 1);
    const [line] = lines as [string];
    assert.ok(line.length < 700, String(line.length));
    // After the feature index, which a host that keeps only the beginning
    // must still read first, and before the rest.
    assert.equal(
      instructions.slice(0, 500),
      (await instructionsOf()).slice(0, 500),
    );
    assert.ok(
      instructions.indexOf(line) <
        instructions.indexOf("For ordinary or calm talk"),
    );
  });

  it("is for a shell with Node 22+, and names the way back", async () => {
    const [line] = lineOf(await instructionsOf(kit)) as [string];
    assert.match(line, /^With a shell and Node 22\+/);
    assert.match(line, /prefer the Mulmo3D CLI/);
    assert.match(line, /\.shape file/);
    // The render is not promised: it needs a browser the user installed.
    assert.match(line, /render, where Puppeteer is installed/);
    // The language is still read from the server.
    assert.ok(line.includes(GUIDE_TOOL));
    assert.match(line, /search_features/);
    assert.ok(
      line.includes(
        `With no shell or Node 22+, or when the CLI cannot be fetched, use ${CHECK_TOOL} for diagnostics and ${PRESENT_TOOL} for the user.`,
      ),
    );
    assert.doesNotMatch(line, /always|never call|must not/i);
  });

  it("presents in the user's View, with no flag and no server picture", async () => {
    const [line] = lineOf(await instructionsOf(kit)) as [string];
    assert.ok(
      line.includes(
        `Then call ${PRESENT_TOOL} as usual to show the user the scene in their browser View.`,
      ),
    );
    // The assistant is not shown the View, and is not to say it was.
    assert.match(line, /never say you saw it\.$/);
    assert.doesNotMatch(line, /localPreview|render_frames/);
    const { tools } = await rpc<{
      tools: { name: string; description: string }[];
    }>("tools/list", kit);
    const tool = tools.find(({ name }) => name === CLI_TOOL);
    assert.ok(tool);
    assert.match(tool.description, /^For an agent with a shell and Node 22\+/);
    assert.match(tool.description, /creating a scene or changing one many/);
    assert.match(
      tool.description,
      /present_shapescript: it is drawn in their browser View and no picture comes back, so never say you saw it\./,
    );
    assert.match(
      tool.description,
      /Without a shell or Node 22\+ do not call this: use check_shapescript for diagnostics and present_shapescript for the user\./,
    );
    assert.doesNotMatch(tool.description, /localPreview|render_frames/);
    // What it said before is still said.
    assert.match(tool.description, /Call with no arguments first\./);
    assert.match(tool.description, /read one through this tool/);
  });

  it("changes nothing for a deployment without the CLI", async () => {
    const without = await instructionsOf();
    assert.ok(!without.includes(CLI_TOOL));
    assert.doesNotMatch(without, /Node 22/);
    // With it, the one line is all that was added.
    const withKit = await instructionsOf(kit);
    assert.doesNotMatch(withKit, /localPreview/);
    assert.equal(
      withKit
        .split("\n")
        .filter((line) => !line.includes(CLI_TOOL) && !EXPORT_ONLY.test(line))
        .join("\n"),
      without,
    );
    // And what the server's own tools are for is still said beside it.
    assert.ok(withKit.includes(`call ${PRESENT_TOOL} to present it`));
    assert.ok(withKit.includes(`${CHECK_TOOL} builds a script`));
  });

  // Agents with the CLI answered "make a video" with an MP4 nobody asked
  // for, installing FFmpeg on the way.
  it("makes a video file only when the user explicitly asks for one", async () => {
    const instructions = await instructionsOf(kit);
    const lines = instructions
      .split("\n")
      .filter((line) => EXPORT_ONLY.test(line));
    assert.equal(lines.length, 1);
    const [line] = lines as [string];
    assert.ok(line.length < 700, String(line.length));
    // Early, right after the CLI's line.
    assert.ok(
      instructions.indexOf(line) <
        instructions.indexOf("For ordinary or calm talk"),
    );
    assert.ok(instructions.indexOf(line) > instructions.indexOf(CLI_TOOL));
    // The default, in both languages: the View and its link.
    assert.match(line, /"Make a video", "make an animation"/);
    assert.match(line, /動画を作って/);
    assert.ok(line.includes(`present it with ${PRESENT_TOOL}`));
    assert.match(line, /private link/);
    // Frames to look at need no asking.
    assert.match(line, /check and render \(PNG frames\) are fine/);
    // The file, the preview and the setup do.
    assert.match(
      line,
      /Run its movie command, encode an MP4 preview or set up FFmpeg only when the user explicitly asks for a downloadable video file, an export or an MP4/,
    );
    assert.match(line, /動画ファイル/);

    const { tools } = await rpc<{
      tools: { name: string; description: string }[];
    }>("tools/list", kit);
    const describes = (name: string) =>
      tools.find((tool) => tool.name === name)?.description ?? "";
    assert.match(
      describes(CLI_TOOL),
      /run movie, encode an MP4 or set up FFmpeg only when the user explicitly asks for a downloadable video file, an export or an MP4/,
    );
    assert.match(
      describes(PRESENT_TOOL),
      /make no MP4 or other video file unless the user explicitly asks for a downloadable file or an export/,
    );
    assert.match(describes(PRESENT_TOOL), /動画を作って/);
  });

  it("keeps movie out of the skill's default workflow", () => {
    const skill = readFileSync(
      new URL("../../shapescript/skills/mulmo3d/SKILL.md", import.meta.url),
      "utf8",
    );
    const [before, after] = skill.split("## Video file, only on request");
    assert.ok(before && after);
    // No movie command and no FFmpeg install before that section.
    assert.doesNotMatch(before, /mulmo3d movie|install(?: -y)? ffmpeg/);
    assert.match(
      before,
      /Do not run `movie`, encode a preview MP4 or set up FFmpeg unless the user explicitly asks for a downloadable video file, an export or an MP4/,
    );
    assert.match(before, /動画を作って/);
    assert.match(before, /`present_shapescript` and its private link/);
    assert.match(after, /mulmo3d movie scene\.shape/);
    assert.match(after, /ask before installing it/);
  });
});
