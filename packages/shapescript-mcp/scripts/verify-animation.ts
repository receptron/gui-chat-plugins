// Smoke test of render_frames and animationReview against a real headless
// Chrome, through the MCP server as an assistant calls it:
//
//   yarn build   (at the root)
//   yarn workspace @gui-chat-plugin/shapescript-mcp verify-animation <out dir> [mulmocast-media clone]
//
// With a clone, Ani's files are read out of its git objects at the pinned
// commit; without one they are fetched from there. Writes the contact sheet to
// <out dir>/frames.png and prints the review.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ANI_COMMIT } from "../src/ani";
import {
  CHECK_TOOL,
  FRAMES_TOOL,
  serve,
  type McpEnv,
  type ToolResult,
} from "../src/mcp";
import { puppeteerAnimationHost } from "./animationHost";

const [out, clone] = process.argv.slice(2);
if (!out) throw new Error("usage: verify-animation <out dir> [clone]");
mkdirSync(out, { recursive: true });

const env: McpEnv = {
  view: async () => "",
  animation: puppeteerAnimationHost({
    page: () =>
      readFile(join(import.meta.dirname, "../dist/animation.html"), "utf8"),
    ...(clone
      ? {
          file: async (name: string) =>
            execFileSync(
              "git",
              [
                "-C",
                resolve(clone),
                "cat-file",
                "blob",
                `${ANI_COMMIT}:vrm/${name}`,
              ],
              { maxBuffer: 256 * 1024 * 1024 },
            ),
        }
      : {}),
  }),
};

const call = async (
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> => {
  const answered = await serve(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    env,
  );
  return ((await answered.json()) as { result: ToolResult }).result;
};
const words = (result: ToolResult): string =>
  result.content.map((part) => ("text" in part ? part.text : "")).join("\n");

// A leap over two named hurdles: one low, one as tall as her waist.
const script = `camera {
    position 4 1.2 2.5
}
cube {
    name "low hurdle"
    position 0 0.05 0.5
    size 1 0.1 0.05
}
cube {
    name "tall hurdle"
    position 0 0.45 1
    size 1 0.9 0.1
}
vrm "Ani.vrm" {
    motion "Leap.vrma" speed 1 repeat 2
}`;

const frames = await call(FRAMES_TOOL, {
  script,
  times: [0, 0.6, 1, 1.4, 2.5, 3.7],
  width: 384,
  height: 288,
});
console.log(words(frames));
assert.ok(!frames.isError, "frames were drawn");
const picture = frames.content.find((part) => part.type === "image");
assert.ok(picture && picture.type === "image");
writeFileSync(join(out, "frames.png"), Buffer.from(picture.data, "base64"));

const checked = await call(CHECK_TOOL, { script, animationReview: {} });
console.log(words(checked));
const review = checked.structuredContent?.animationReview as {
  cameraCoverage?: { status: string };
  feet?: { status: string; contacts: { against: string }[] };
};
assert.equal(review.cameraCoverage?.status, "checked");
assert.equal(review.feet?.status, "checked");
assert.ok(
  review.feet.contacts.some((one) => one.against === "tall hurdle"),
  "a hurdle taller than the leap is hit",
);

// And an animated model with no avatar, which needs no file at all.
const plain = await call(CHECK_TOOL, {
  script: 'cube {\n    name "box"\n}',
  animationReview: {},
});
assert.match(words(plain), /Camera coverage NOT checked/);
console.log(`ok: ${join(out, "frames.png")}`);
