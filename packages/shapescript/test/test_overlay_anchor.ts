// Overlays that draw a host's picture, overlays anchored to a named part of
// the model, and the review of a frame's text (what collides, what leaves the
// frame). All of it is read without a renderer: a viewer only draws what
// these say.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as core from "../src/core/index";
import { parseShapeScript } from "../src/shapescript/parser";
import { seekPose } from "../src/shapescript/pose";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import type { TextureAssets } from "../src/shapescript/textures";
import {
  OVERLAY_HEIGHT,
  overlayAnchorPoint,
  overlayBounds,
  overlayFrame,
  reviewOverlays,
} from "../src/shapescript/overlay";

const face = (text: string) =>
  Object.fromEntries(
    [...text].map((char) => [
      char,
      { ha: 1000, o: "m 100 0 l 900 0 l 900 800 l 100 800" },
    ]),
  );
const build = (script: string, textures: TextureAssets = {}) => {
  const model = astToThreeJS(parseShapeScript(script), {
    textures,
    fonts: { "Noto Sans JP 700": face("ABCDEFGH") },
  });
  return { model, info: sceneInfoOf(model) };
};
const TEXT = `font "Noto Sans JP"\nweight 700\n`;
const WIDE = 1920;

describe("overlay image", () => {
  it("is one sprite of the picture's shape, named for a viewer", () => {
    const { info } = build(`overlay {\nimage "logo"\nwidth 400\n}`, {
      logo: { width: 4, height: 1, data: new Uint8Array(16) },
    });
    const made = info.overlays?.[0];
    assert.ok(made);
    assert.equal(made.kind, "image");
    assert.equal(made.image, "logo");
    assert.deepEqual(made.sprites[0]?.box, [0, 0, 400, 100]);
    assert.deepEqual(info.textures, ["logo"]);
    assert.deepEqual(info.warnings, []);
    assert.deepEqual(overlayBounds(made, 0, WIDE), [760, 112, 1160, 212]);
    // It stands still: the same picture, in the same place, at any time.
    assert.deepEqual(overlayFrame(made, 7, WIDE), overlayFrame(made, 0, WIDE));
  });

  it("warns of a picture the host did not supply", () => {
    const { info } = build(`overlay {\nimage "none"\nheight 90\n}`);
    assert.match(info.warnings.join(), /overlay image "none" was not drawn/);
    assert.deepEqual(info.overlays?.[0]?.sprites[0]?.box, [0, 0, 480, 90]);
    assert.equal(info.textures, undefined);
    assert.throws(
      () => build(`overlay {\nimage "a"\nshape rect\n}`),
      /one of text, shape, chart or counter/,
    );
  });
});

describe("overlay anchor", () => {
  const SCENE = `cube {\nname "crate"\nposition 2 1 0\n}\n`;
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
  const look = (x: number, y: number, z: number) => {
    camera.position.set(x, y, z);
    camera.lookAt(2, 1, 0);
  };

  it("projects the named part through the camera as it stands", () => {
    const { model } = build(SCENE);
    look(2, 1, 10);
    const centre = overlayAnchorPoint(model, "crate", camera, WIDE);
    assert.ok(centre);
    assert.ok(Math.abs(centre.x - WIDE / 2) < 1e-6);
    assert.ok(Math.abs(centre.y - OVERLAY_HEIGHT / 2) < 1e-6);
    // The camera one unit left: the part is right of centre by 1 unit at 10.
    camera.position.x = 1;
    camera.rotation.set(0, 0, 0);
    const right = overlayAnchorPoint(model, "crate", camera, WIDE);
    const perUnit = OVERLAY_HEIGHT / 2 / (10 * Math.tan(Math.PI / 9));
    assert.ok(right && Math.abs(right.x - (WIDE / 2 + perUnit)) < 1e-6);
    // The part moves, and the point with it.
    model.getObjectByName("crate")?.position.setY(2);
    const up = overlayAnchorPoint(model, "crate", camera, WIDE);
    assert.ok(up && Math.abs(up.y - (OVERLAY_HEIGHT / 2 + perUnit)) < 1e-6);
    // Behind the camera, or not there at all.
    look(2, 1, -10);
    camera.rotation.set(0, 0, 0);
    assert.equal(overlayAnchorPoint(model, "crate", camera, WIDE), null);
    assert.equal(overlayAnchorPoint(model, "nobody", camera, WIDE), null);
  });

  it("follows a part an animate block moves, as the model is sought", () => {
    const { model, info } = build(
      `animate {\nkey 0 position 0 0 0\nkey 2 position 4 0 0\ncube {\nname "crate"\n}\n}\n` +
        `overlay {\ntext "ABCD"\n${TEXT}anchor "crate"\noffset 0 90\n}`,
    );
    assert.deepEqual(info.warnings, []);
    const label = info.overlays?.[0];
    assert.ok(label);
    camera.position.set(2, 0, 10);
    camera.rotation.set(0, 0, 0);
    const perUnit = OVERLAY_HEIGHT / 2 / (10 * Math.tan(Math.PI / 9));
    const centreAt = (time: number) => {
      seekPose(model, time);
      const point = overlayAnchorPoint(model, "crate", camera, WIDE);
      const box = overlayBounds(label, time, WIDE, point);
      assert.ok(point && box);
      return {
        part: point.x,
        x: (box[0] + box[2]) / 2,
        y: (box[1] + box[3]) / 2 - point.y,
      };
    };
    const [start, middle, end] = [0, 1, 2].map(centreAt);
    assert.ok(start && middle && end);
    // The part travels 4 units across the frame, and the label with it,
    // 90 pixels above it all the way.
    assert.ok(Math.abs(end.part - start.part - 4 * perUnit) < 1e-6);
    assert.ok(start.part < middle.part && middle.part < end.part);
    for (const at of [start, middle, end]) {
      assert.ok(Math.abs(at.x - at.part) < 1e-6);
      assert.ok(Math.abs(at.y - 90) < 1e-6);
    }
    // Sought back, it is where it was: nothing is remembered.
    assert.deepEqual(centreAt(0), start);
  });

  it("stands an overlay at the point and its offset, or draws nothing", () => {
    const { info } = build(
      SCENE +
        `overlay {\nshape rect\nwidth 200\nheight 100\nanchor "crate"\noffset 30 -40\n}`,
    );
    const made = info.overlays?.[0];
    assert.ok(made);
    assert.equal(made.anchor, "crate");
    assert.deepEqual(info.warnings, []);
    assert.deepEqual(overlayFrame(made, 0, WIDE), []);
    assert.deepEqual(overlayFrame(made, 0, WIDE, null), []);
    const [draw] = overlayFrame(made, 0, WIDE, { x: 500, y: 600 });
    assert.deepEqual([draw?.x, draw?.y], [530, 560]);
    // With margins it is kept inside them, as any overlay is.
    const safe = build(
      SCENE + `overlay {\nshape rect\nanchor "crate"\nsafe 0.1\n}`,
    ).info.overlays?.[0];
    assert.ok(safe);
    assert.equal(overlayFrame(safe, 0, WIDE, { x: -900, y: 600 })[0]?.x, 292);
  });

  it("warns of an anchor that names no part", () => {
    const { info } = build(SCENE + `overlay {\nshape rect\nanchor "crane"\n}`);
    assert.match(
      info.warnings.join(),
      /overlay anchor "crane" was not drawn: no part of the model has that name/,
    );
  });

  it("is opt-in: an overlay without one does not read the point", () => {
    const plain = build(`overlay {\nshape rect\n}`).info.overlays?.[0];
    assert.ok(plain);
    assert.equal(plain.anchor, undefined);
    assert.deepEqual(
      overlayFrame(plain, 0, WIDE, { x: 1, y: 2 }),
      overlayFrame(plain, 0, WIDE),
    );
    for (const [fields, error] of [
      [`shape rect\noffset 1 2`, /offset is two numbers, with an anchor/],
      [`shape rect\nanchor "a"\noffset 1`, /offset is two numbers/],
      [`shape rect\nanchor ""`, /Invalid overlay anchor/],
      [`shape line\nto 1 1\nanchor "a"`, /line overlay takes no anchor/],
    ] as const)
      assert.throws(() => build(`overlay {\n${fields}\n}`), error);
  });
});

describe("reviewOverlays", () => {
  const overlays = (script: string) => build(script).info.overlays ?? [];
  const text = (fields: string) =>
    `overlay {\ntext "ABCD"\n${TEXT}${fields}\n}\n`;

  it("finds nothing wrong with texts apart and inside the frame", () => {
    const all = overlays(
      `overlay {\nshape rect\nwidth 4000\nheight 300\ny 0.2\n}\n` +
        text("y 0.2") +
        text("y 0.8"),
    );
    const review = reviewOverlays(all, 0, WIDE);
    // (The plate under a title, and off both sides, is measured, not judged.)
    assert.equal(review.bounds.length, 3);
    assert.deepEqual(review.collisions, []);
    assert.deepEqual(review.outOfFrame, []);
  });

  it("reports texts whose boxes overlap, while both are drawn", () => {
    const all = overlays(text("y 0.5") + text("y 0.51\nstart 2"));
    assert.deepEqual(reviewOverlays(all, 1, WIDE).collisions, []);
    const { collisions, bounds } = reviewOverlays(all, 2, WIDE);
    assert.equal(collisions.length, 1);
    assert.deepEqual(collisions[0]?.overlays, [0, 1]);
    const [a, b] = bounds;
    assert.ok(a && b);
    assert.deepEqual(collisions[0]?.box, [a[0], a[1], a[2], b[3]]);
    // Pure: asked again, the same answer.
    assert.deepEqual(reviewOverlays(all, 2, WIDE), {
      collisions,
      bounds,
      outOfFrame: [],
    });
  });

  it("reports text past an edge, and by how much", () => {
    const all = overlays(text("x 0\nalign right\nsize 100") + text("y 1"));
    const { outOfFrame } = reviewOverlays(all, 0, WIDE);
    assert.deepEqual(
      outOfFrame.map((o) => o.overlay),
      [0, 1],
    );
    const [left, bottom] = outOfFrame;
    assert.ok(left && bottom);
    assert.equal(left.past[0], -left.box[0]);
    // (Its right end stands at x 0, so all of it is past the left edge.)
    assert.ok(Math.abs(left.box[2]) < 1e-6 && left.past[0] > 50);
    assert.equal(left.past[2], 0);
    assert.ok(bottom.past[1] > 0 && bottom.past[0] === 0);
    // `safe` keeps the same texts in: nothing to report.
    const kept = overlays(
      text("x 0\nalign right\nsize 100\nsafe auto") + text("y 1\nsafe auto"),
    );
    assert.deepEqual(reviewOverlays(kept, 0, WIDE).outOfFrame, []);
  });

  it("reads an anchored text at its point", () => {
    const all = overlays(
      `cube {\nname "crate"\n}\n` + text(`anchor "crate"`) + text("y 0.5"),
    );
    assert.equal(reviewOverlays(all, 0, WIDE).bounds[0], null);
    const at = [{ x: WIDE / 2, y: OVERLAY_HEIGHT / 2 }];
    assert.equal(reviewOverlays(all, 0, WIDE, at).collisions.length, 1);
    const off = [{ x: WIDE, y: 900 }];
    assert.equal(reviewOverlays(all, 0, WIDE, off).outOfFrame[0]?.overlay, 0);
  });
});

describe("the package's entry", () => {
  it("gives a viewer what it draws and reviews overlays with", () => {
    for (const name of [
      "OVERLAY_HEIGHT",
      "overlayAnchorPoint",
      "overlayBounds",
      "overlayFrame",
      "overlayPlacement",
      "reviewOverlays",
      "findTextureAsset",
      "textureFromAsset",
    ])
      assert.ok(name in core, name);
    assert.equal(core.overlayFrame, overlayFrame);
    // And nothing of a host's video, which this does not draw.
    assert.deepEqual(
      Object.keys(core).filter((name) => /video/i.test(name)),
      [],
    );
  });
});
