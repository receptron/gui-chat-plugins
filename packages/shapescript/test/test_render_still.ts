// The viewer-quality still (`renderShapeScript` with `quality: "viewer"`)
// and what the sheet says it leaves out: what a model asks of a renderer,
// where the still's camera stands, what the still's page is served, and the
// tool's three outcomes: the still, the sheet in its place, and no picture.
// No browser is started here: the tool is given renderers of the test's own.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { grainAskedOf, grainOf } from "../src/shapescript/grain";
import { describeOmissions, sceneEffectsOf } from "../src/display/effects";
import { SCRIPT_CAMERA_FOV, fitFraming } from "../src/display/camera";
import { VIEWER_FOV } from "../src/display/lighting";
import {
  RenderUnavailableError,
  assetFor,
  type RenderShapeScriptOptions,
} from "../src/render/renderer";
import {
  STILL_PAGE_FILE,
  StillUnavailableError,
  buildStillPage,
  stillAssets,
  type RenderShapeScriptStillOptions,
} from "../src/render/still";
import { stillCamera, type StillDrawn } from "../src/render/stillScene";
import {
  SHEET_DRAWS,
  executeRenderShapeScript,
  savedMessage,
  viewAngles,
  type RenderToolRenderers,
} from "../src/render/tool";

const PACKAGE_DIR = join(import.meta.dirname, "..");

const build = (script: string, drawTextures = false): THREE.Group =>
  astToThreeJS(parseShapeScript(script), { drawTextures });

/** Everything a renderer may or may not draw, once each. */
const EVERYTHING = `background 0.1 0.1 0.2
camera {
    position 3 2 4
    fov 0.2
}
light {
    orientation 0 0.2 0.1
}
light {
    color 0.3
}
material wood
cube
material metal
sphere { position 2 0 0 }
material glass
sphere { position 4 0 0 }
material ceramic
noise color 0.3 0.2 0.1 scale 2
cube { position 6 0 0 }
cube {
    position 8 0 0
    texture "test-pattern"
}
path {
    point 0 0
    point 1 1
}`;

describe("sceneEffectsOf", () => {
  it("counts what a model asks of a renderer, built with or without its pictures", () => {
    for (const drawTextures of [false, true]) {
      const effects = sceneEffectsOf(build(EVERYTHING, drawTextures));
      assert.deepEqual(effects, {
        camera: true,
        lights: 2,
        background: true,
        grain: 1,
        noise: 1,
        textures: ["test-pattern"],
        blended: 1,
        refraction: 0,
        metal: 1,
        paths: 1,
      });
    }
  });

  it("finds nothing in a plain model", () => {
    assert.deepEqual(sceneEffectsOf(build("cube")), {
      camera: false,
      lights: 0,
      background: false,
      grain: 0,
      noise: 0,
      textures: [],
      blended: 0,
      refraction: 0,
      metal: 0,
      paths: 0,
    });
  });

  it("knows a grain that is not drawn, and still draws none", () => {
    const model = build("material wood\ncube");
    const { material } = model.children[0] as THREE.Mesh;
    assert.ok(grainAskedOf(material as THREE.Material));
    assert.equal(grainOf(material as THREE.Material), undefined);
    assert.equal((material as THREE.MeshStandardMaterial).map, null);
  });
});

describe("describeOmissions", () => {
  it("names what the sheet leaves out of this model, and only that", () => {
    const sentence = describeOmissions(
      sceneEffectsOf(build(EVERYTHING)),
      SHEET_DRAWS,
    );
    for (const said of [
      "the script's `camera`",
      "the script's 2 `light` blocks",
      "wood grain on 1 material ",
      "`noise` on 1 material ",
      '`texture` "test-pattern"',
      "reflections on 1 material ",
    ])
      assert.ok(sentence.includes(said), `${said} in: ${sentence}`);
    // What the sheet's page does draw.
    for (const unsaid of ["background", "opacity", "path"])
      assert.ok(!sentence.includes(unsaid), `${unsaid} in: ${sentence}`);
  });

  it("says nothing of a model the picture shows whole", () => {
    assert.equal(
      describeOmissions(sceneEffectsOf(build("cube")), SHEET_DRAWS),
      "",
    );
  });

  it("names everything for a picture that draws none of it", () => {
    const none = { ...SHEET_DRAWS };
    for (const key of Object.keys(none) as (keyof typeof none)[])
      none[key] = false;
    const sentence = describeOmissions(sceneEffectsOf(build(EVERYTHING)), none);
    for (const said of ["the `background`", "`opacity` below 1", "1 bare path"])
      assert.ok(sentence.includes(said), `${said} in: ${sentence}`);
  });
});

describe("stillCamera", () => {
  const model = build("cube { size 2 }");
  const script = { position: { x: 3, y: 2, z: 4 }, fov: 36 };

  it("looks from the script's camera, through its angle", () => {
    const view = stillCamera(model, script, { zoom: 2 }, 16 / 9);
    assert.equal(view.from, "script");
    assert.equal(view.fov, 36);
    // Where the script put it: a zoom does not move it.
    assert.deepEqual(view.framing.position, script.position);
    assert.equal(stillCamera(model, {}, { zoom: 1 }, 1).fov, SCRIPT_CAMERA_FOV);
  });

  it("opens as the viewers do for a script with no camera, nearer by the zoom", () => {
    const fitted = fitFraming(model, VIEWER_FOV, 16 / 9);
    const view = stillCamera(model, undefined, { zoom: 1 }, 16 / 9);
    assert.equal(view.from, "fitted");
    assert.equal(view.fov, VIEWER_FOV);
    assert.deepEqual(view.framing, fitted);
    const near = stillCamera(model, undefined, { zoom: 2 }, 16 / 9);
    const distance = (framing: typeof fitted): number =>
      new THREE.Vector3()
        .copy(framing.position)
        .distanceTo(new THREE.Vector3().copy(framing.target));
    assert.ok(Math.abs(distance(near.framing) * 2 - distance(fitted)) < 1e-9);
  });

  it("looks from a side the caller names, in place of the script's camera", () => {
    const view = stillCamera(model, script, { azimuth: 90, zoom: 1 }, 1);
    assert.equal(view.from, "angle");
    const { position, target } = view.framing;
    // From +X, above the horizon by the default elevation.
    assert.ok(position.x > 0 && position.y > 0);
    assert.ok(Math.abs(position.z - target.z) < 1e-9);
    // Straight down is as near as a camera whose up is +Y can look.
    const top = stillCamera(model, undefined, { elevation: 90, zoom: 1 }, 1);
    const offset = new THREE.Vector3()
      .copy(top.framing.position)
      .sub(new THREE.Vector3().copy(top.framing.target));
    assert.ok(Math.hypot(offset.x, offset.z) > 1e-6);
  });
});

describe("the still's page", () => {
  const HOSTILE = `cube { name "</script><script>alert(1)</script>" }`;
  const request = {
    script: HOSTILE,
    width: 320,
    height: 240,
    lighting: "studio" as const,
    zoom: 1,
  };

  it("holds nothing of the caller's: the script is fetched as data", () => {
    const html = buildStillPage("./three.module.js");
    assert.equal(html.match(/<script/g)?.length, 2);
    assert.match(html, /"three":"\.\/three\.module\.js"/);
    assert.ok(html.includes(`src="./${STILL_PAGE_FILE}"`));
    assert.ok(!html.includes("alert"));
  });

  it("is served its request and its script, and nothing else of its own", async () => {
    const beside = stillAssets(request, "/* the page */");
    const at = (url: string) => assetFor(url, "<html>", beside, "/nowhere");
    const origin = "https://shapescript.invalid";
    assert.deepEqual(
      JSON.parse((await at(`${origin}/still.json`))?.body ?? ""),
      request,
    );
    assert.equal(
      (await at(`${origin}/${STILL_PAGE_FILE}`))?.body,
      "/* the page */",
    );
    assert.equal((await at(`${origin}/render.html`))?.body, "<html>");
    assert.equal(await at(`${origin}/scene/0`), null);
    assert.equal(await at(`${origin}/other.json`), null);
    // Another host whose name begins as the page's does is not the page's.
    assert.equal(await at(`${origin}.example.com/still.json`), null);
  });

  it("is built by the package's build, under the name the driver reads", () => {
    const config = readFileSync(
      join(PACKAGE_DIR, "vite.still.config.ts"),
      "utf8",
    );
    assert.ok(config.includes(`"${STILL_PAGE_FILE}"`));
    assert.match(config, /external: \["three", "manifold-3d"\]/);
    const { scripts } = JSON.parse(
      readFileSync(join(PACKAGE_DIR, "package.json"), "utf8"),
    ) as { scripts: { build: string } };
    assert.ok(scripts.build.includes("vite.still.config.ts"));
  });
});

/** Renderers that start no browser: each builds the model as the real one
 *  does, hands it to `onBuilt`, and answers with a picture of its own name. */
function fakeRenderers(still?: () => Promise<never>): {
  renderers: RenderToolRenderers;
  calls: {
    sheet: RenderShapeScriptOptions[];
    still: RenderShapeScriptStillOptions[];
  };
} {
  const calls = {
    sheet: [] as RenderShapeScriptOptions[],
    still: [] as RenderShapeScriptStillOptions[],
  };
  const drawn: StillDrawn = {
    camera: "script",
    fov: 36,
    lighting: "default",
    scriptLights: 2,
    grain: 1,
    noise: 1,
    // (None under the default rig: the script has lights of its own.)
    reflections: false,
  };
  return {
    calls,
    renderers: {
      sheet: (options) => {
        calls.sheet.push(options);
        options.onBuilt?.(build(options.script));
        return Promise.resolve("SHEET");
      },
      still: (options) => {
        calls.still.push(options);
        if (still) return still();
        options.onBuilt?.(build(options.script));
        return Promise.resolve({
          png: "STILL",
          drawn: {
            ...drawn,
            lighting: options.lighting,
            reflections: options.lighting === "studio",
          },
        });
      },
    },
  };
}

function host(): {
  deps: Parameters<typeof executeRenderShapeScript>[0];
  saved: string[];
  warnings: string[];
} {
  const saved: string[] = [];
  const warnings: string[] = [];
  return {
    saved,
    warnings,
    deps: {
      readShape: () => Promise.reject(new Error("no files")),
      saveImage: (base64) => {
        saved.push(base64);
        return Promise.resolve("out.png");
      },
      onWarning: (message) => warnings.push(message),
    },
  };
}

describe("executeRenderShapeScript", () => {
  it("answers a plain model's sheet as it always did", async () => {
    const { renderers, calls } = fakeRenderers();
    const { deps, saved } = host();
    const result = await executeRenderShapeScript(
      deps,
      { script: "cube" },
      renderers,
    );
    assert.deepEqual(result, {
      message: savedMessage("out.png", viewAngles(30, 25, false)),
      rendered: true,
      quality: "sheet",
    });
    assert.deepEqual(saved, ["SHEET"]);
    assert.equal(calls.still.length, 0);
  });

  it("says beside the sheet what it left out of the model", async () => {
    const { renderers } = fakeRenderers();
    const { message } = await executeRenderShapeScript(
      host().deps,
      { script: EVERYTHING },
      renderers,
    );
    const [first, second, ...rest] = message.split("\n");
    assert.equal(first, savedMessage("out.png", viewAngles(30, 25, false)));
    assert.match(second ?? "", /^Not in this picture, .*wood grain on 1/);
    assert.match(second ?? "", /quality "viewer"/);
    assert.deepEqual(rest, []);
  });

  it("answers `quality: viewer` with the still, what it drew and the report", async () => {
    const { renderers, calls } = fakeRenderers();
    const { deps, saved } = host();
    const result = await executeRenderShapeScript(
      deps,
      { script: EVERYTHING, quality: "viewer", width: 5000 },
      renderers,
    );
    assert.equal(result.rendered, true);
    assert.equal(result.quality, "viewer");
    assert.equal(result.fallback, undefined);
    assert.deepEqual(saved, ["STILL"]);
    assert.equal(calls.sheet.length, 0);
    const [asked] = calls.still;
    assert.equal(asked?.lighting, "default");
    assert.equal(asked?.width, 1600);
    assert.equal(asked?.height, 540);
    // No side named: the script's camera is the still's.
    assert.ok(asked && !("azimuth" in asked) && !("elevation" in asked));
    const { message } = result;
    assert.match(message, /^Saved viewer still to out\.png \(1600 x 540, /);
    assert.match(message, /the script's `camera` \(fov 36°\)/);
    assert.match(message, /the script's 2 lights; wood grain on 1 material;/);
    // Left out of the still too, and said: a metal under the script's own
    // lights. The generated pattern is drawn, so no texture is.
    assert.match(message, /reflections on 1 material .*lighting "studio"/);
    assert.ok(!message.includes("`texture`"));
    // The report every other tool gives.
    assert.match(message, /\nSize .* units \(x y z\), 5 meshes, 1 path, /);
  });

  it("passes the studio rig and a side to look from", async () => {
    const { renderers, calls } = fakeRenderers();
    const { message } = await executeRenderShapeScript(
      host().deps,
      {
        script: EVERYTHING,
        quality: "viewer",
        lighting: "studio",
        azimuth: 120,
      },
      renderers,
    );
    assert.equal(calls.still[0]?.lighting, "studio");
    assert.equal(calls.still[0]?.azimuth, 120);
    assert.match(message, /studio lighting/);
    // Its own lights are off there, as in the viewers, and it reflects.
    assert.match(message, /the script's 2 `light` blocks/);
    assert.ok(!message.includes("reflections"));
  });

  it("falls back to the sheet where the still cannot be drawn, and says so", async () => {
    const { renderers, calls } = fakeRenderers(() =>
      Promise.reject(new StillUnavailableError("no page")),
    );
    const { deps, saved, warnings } = host();
    const result = await executeRenderShapeScript(
      deps,
      { script: EVERYTHING, quality: "viewer" },
      renderers,
    );
    assert.equal(result.rendered, true);
    assert.equal(result.quality, "sheet");
    assert.equal(result.fallback, "no page");
    assert.deepEqual(saved, ["SHEET"]);
    assert.equal(calls.sheet.length, 1);
    const lines = result.message.split("\n");
    assert.match(lines[0] ?? "", /could not be drawn here \(no page\)/);
    assert.equal(lines[1], savedMessage("out.png", viewAngles(30, 25, false)));
    assert.match(lines[2] ?? "", /^Not in this picture/);
    assert.match(result.message, /\nSize .* units/);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? "", /no viewer still/);
  });

  it("answers a host with no browser without a picture, and draws no sheet", async () => {
    const { renderers, calls } = fakeRenderers(() =>
      Promise.reject(new RenderUnavailableError("no browser")),
    );
    const { deps, saved } = host();
    const result = await executeRenderShapeScript(
      deps,
      { script: "cube", quality: "viewer" },
      renderers,
    );
    assert.deepEqual(result, { message: "no browser", rendered: false });
    assert.deepEqual(saved, []);
    assert.equal(calls.sheet.length, 0);
  });

  it("throws what is not the still's own failing: a timeout is not drawn twice", async () => {
    const { renderers, calls } = fakeRenderers(() =>
      Promise.reject(new Error("Waiting failed: 60000ms exceeded")),
    );
    await assert.rejects(
      executeRenderShapeScript(
        host().deps,
        { script: "cube", quality: "viewer" },
        renderers,
      ),
      /60000ms exceeded/,
    );
    assert.equal(calls.sheet.length, 0);
  });
});
