// The view's lights and viewpoint are the plugin View's: what is shared is
// what this checks, since the stage itself needs a browser to stand in.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import {
  HOME_VIEWPOINT,
  STUDIO_COMPARISON,
  createViewerLighting,
  readViewpoint,
} from "@gui-chat-plugin/shapescript";
import { PRESENT_TOOL, serve, type ToolResult } from "../src/index";

const source = (name: string): string =>
  readFileSync(join(import.meta.dirname, "../src/view", name), "utf8");

describe("the view's lights", () => {
  it("are the plugin View's, with none of the stage's own", () => {
    const stage = source("stage.ts");
    assert.match(stage, /createViewerLighting\(scene, renderer\)/);
    assert.doesNotMatch(stage, /new THREE\.\w*Light\(/);
    assert.match(stage, /PerspectiveCamera\(VIEWER_FOV,/);
    // Given back before the renderer that made their maps.
    assert.ok(
      stage.indexOf("lighting.dispose()") > 0 &&
        stage.indexOf("lighting.dispose()") <
          stage.indexOf("renderer.dispose()"),
    );
  });

  it("are the default ones until somebody asks for the studio", () => {
    const view = source("view.ts");
    assert.match(view, /let studio = false;/);
    // The one way in is the button.
    assert.equal(view.match(/stage\.light\(/g)?.length, 2);
    const scene = new THREE.Scene();
    const lighting = createViewerLighting(
      scene,
      {
        toneMapping: THREE.NoToneMapping,
        toneMappingExposure: 1,
        shadowMap: { enabled: false },
      } as unknown as THREE.WebGLRenderer,
      {
        makeEnvironment: () => {
          throw new Error("no map is made under the default lights");
        },
      },
    );
    assert.equal(lighting.mode, "default");
    assert.equal(scene.children.length, 3);
    assert.equal(scene.environment, null);
    lighting.dispose();
    assert.equal(scene.children.length, 0);
  });
});

describe("the view's camera", () => {
  it("is the plugin View's: fitted, or where a host said, and reset to the same", () => {
    const stage = source("stage.ts");
    // The fit, the host's viewpoint and the step back for a narrower frame
    // are the shared module's (its own tests are the plugin's
    // test_display_camera.ts); the stage places no camera itself.
    assert.match(stage, /createViewerCamera\(camera, controls\)/);
    assert.doesNotMatch(stage, /camera\.position\./);
    assert.doesNotMatch(stage, /controls\.target\./);
    assert.match(stage, /view\.resize\(width, height\)/);
    // A model put up is seen from its host's viewpoint, or fitted.
    const draw = stage.slice(
      stage.indexOf("draw(script, home, time, vrm, again, stream)"),
      stage.indexOf("light(mode)"),
    );
    // (`reach`: the room a model that moves takes; none for any other.)
    assert.match(
      draw,
      /view\.setSubject\(reach \?\? group\);\s+view\.setHome\(home \?\? null\);[^;]*\s+view\.reset\(\);/,
    );
    const view = source("view.ts");
    assert.match(
      view,
      /stage\.draw\(\s*shape\.script,\s*shape\.camera,\s*shape\.time,\s*vrm,\s*false,\s*shape\.stream/,
    );
    assert.match(view, /again\.onclick = \(\) => stage\?\.reset\(\);/);
    // What a host sent is read before it is believed.
    assert.match(view, /const camera = readViewpoint\(shape\.camera\);/);
  });
});

describe("the comparison scene", () => {
  const call = async (script: string): Promise<ToolResult> => {
    const response = await serve(
      new Request("https://example.test/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: PRESENT_TOOL,
            arguments: { title: STUDIO_COMPARISON.title, script },
          },
        }),
      }),
      { view: async () => "<!doctype html>" },
    );
    const answered = (await response.json()) as { result: ToolResult };
    return answered.result;
  };

  it("is presented by the server as any model is, with no camera of its own", async () => {
    const result = await call(STUDIO_COMPARISON.script);
    assert.notEqual(result.isError, true);
    const shape = (result._meta as { shape?: Record<string, unknown> }).shape;
    assert.equal(shape?.script, STUDIO_COMPARISON.script);
    // A host that compares pictures adds it; the view reads it with this.
    assert.equal(shape?.camera, undefined);
    assert.deepEqual(readViewpoint(STUDIO_COMPARISON.camera), HOME_VIEWPOINT);
  });
});
