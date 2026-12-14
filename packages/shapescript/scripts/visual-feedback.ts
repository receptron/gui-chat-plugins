// What an assistant is handed when it asks `renderShapeScript` for a
// viewer-quality still, shown on two corrections it could not make from the
// plain sheet: a material and a light. For developers: nothing ships it. It
// calls the tool itself (`executeRenderShapeScript`), as a host does, with a
// host's two functions: nothing is uploaded, and nothing is fetched.
//
//   yarn build && yarn tsx scripts/visual-feedback.ts <output directory>
//
// Two scenes, each a first draft and its correction:
//
// - `material`: a walnut table and a brass bowl. The draft's grain runs
//   across the top's thickness, and its bowl is brass-coloured clay. Seen
//   under the studio rig, where metal has a room to reflect.
// - `light`: a ceramic figure on a plinth. The draft's one lamp shines from
//   behind it, toward the camera. Seen under the default rig, where the
//   script's own lights are lit.
//
// Into the directory, for each scene and each of `before` and `after`:
// `<scene>-<step>-viewer.png` (`quality: "viewer"`), `<scene>-<step>-sheet.png`
// (the plain sheet's one view of the same script, which shows neither
// correction), and `<scene>-<step>.shape`. Then `fallback-sheet.png`, what a
// host whose browser cannot draw the still gets for the same call, and
// `messages.txt`: every sentence the tool answered with, as the assistant
// reads them.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderShapeScriptSheet } from "../src/render/renderer";
import { StillUnavailableError } from "../src/render/still";
import { executeRenderShapeScript } from "../src/render/tool";

const table = (
  grain: string,
  bowl: string,
): string => `// A walnut side table with a brass bowl on it
detail 48
camera {
    position 2.1 2.0 2.6
    fov 0.2
}

// The top: a board lying along x
material wood
color 0.5 0.31 0.17
${grain}
cube {
    position 0 1 0
    size 1.6 0.08 0.9
}

// The legs: upright, so their grain runs along y
grain y scale 0.5
for i in 0 to 1 {
    for j in 0 to 1 {
        cube {
            position (i - 0.5) * 1.4 0.48 (j - 0.5) * 0.7
            size 0.08 0.96 0.08
        }
    }
}

// The bowl
${bowl}
color 0.9 0.68 0.28
sphere {
    position 0 1.2 0
    size 0.55 0.32 0.55
}
`;

const figure = (
  lights: string,
): string => `// A ceramic figure on a plinth, lit by one lamp
detail 48
background 0.1 0.11 0.14
camera {
    position 0.6 1.5 4
    fov 0.22
}

${lights}

material ceramic
sphere {
    position 0 1.62 0
    size 0.7
}
cylinder {
    position 0 1.05 0
    size 0.34 0.5 0.34
}
cube {
    position 0 0.4 0
    size 1 0.8 1
    color 0.32 0.33 0.37
    roughness 0.7
}
`;

interface Scene {
  name: string;
  lighting: "default" | "studio";
  before: string;
  after: string;
}

const SCENES: Scene[] = [
  {
    name: "material",
    lighting: "studio",
    before: table("grain y scale 0.5", "material ceramic\nroughness 0.9"),
    after: table("grain x scale 0.5", "material metal\nroughness 0.2"),
  },
  {
    name: "light",
    lighting: "default",
    // A light that is not turned shines down -Z; a half-turn of yaw turns
    // it to shine toward the camera, from behind the figure.
    before: figure("light {\n    orientation 0 1 0\n}"),
    after: figure(
      "light {\n    color 1 0.95 0.85\n    orientation 0 0.2 0.15\n}\nlight {\n    color 0.25\n}",
    ),
  },
];

const [directory] = process.argv.slice(2);
if (!directory) {
  console.error(
    "usage: yarn tsx scripts/visual-feedback.ts <output directory>",
  );
  process.exit(2);
}
const out = resolve(directory);
mkdirSync(out, { recursive: true });

const messages: string[] = [];
/** One call of the tool, its picture saved under `name`. */
async function call(
  name: string,
  args: Record<string, unknown>,
  renderers?: Parameters<typeof executeRenderShapeScript>[2],
): Promise<void> {
  const file = `${name}.png`;
  const result = await executeRenderShapeScript(
    {
      readShape: () => Promise.reject(new Error("no file layer here")),
      saveImage: (base64) => {
        writeFileSync(join(out, file), Buffer.from(base64, "base64"));
        return Promise.resolve(file);
      },
      onWarning: (message) => console.warn(message),
    },
    args,
    renderers,
  );
  const { script: _script, ...asked } = args;
  messages.push(
    `## ${name}\n\n\`${JSON.stringify(asked)}\`\n\n\`\`\`\n${result.message}\n\`\`\`\n`,
  );
  console.log(`${file}: ${result.quality ?? "no picture"}`);
}

for (const scene of SCENES)
  for (const step of ["before", "after"] as const) {
    const script = scene[step];
    const name = `${scene.name}-${step}`;
    writeFileSync(join(out, `${name}.shape`), script);
    await call(`${name}-viewer`, {
      script,
      quality: "viewer",
      lighting: scene.lighting,
    });
    await call(`${name}-sheet`, { script, views: "single" });
  }

// A host whose browser cannot draw the still: the same call answers with the
// sheet, and says why.
await call(
  "fallback-sheet",
  { script: SCENES[0]?.after, quality: "viewer", lighting: "studio" },
  {
    sheet: renderShapeScriptSheet,
    still: () =>
      Promise.reject(
        new StillUnavailableError(
          "the still's page (dist/still-page.js of @gui-chat-plugin/shapescript) was not found",
        ),
      ),
  },
);

writeFileSync(
  join(out, "messages.txt"),
  `# What renderShapeScript answered\n\n${messages.join("\n")}`,
);
console.log(`written to ${out}`);
