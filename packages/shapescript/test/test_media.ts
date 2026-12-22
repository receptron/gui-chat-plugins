// Host-supplied video frames (`media.ts`) as textures and overlay images,
// overlays anchored to a named part, and the review of a frame's text. All
// of it is read without a renderer: a viewer only draws what these say.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  MAX_VIDEO_FRAMES,
  seekVideoTextures,
  videoAssetProblem,
  videoDuration,
  videoFrameAt,
  videoFrameIndex,
  videoTextureAssets,
  type VideoAsset,
} from "../src/shapescript/media";
import {
  OVERLAY_HEIGHT,
  overlayAnchorPoint,
  overlayBounds,
  overlayFrame,
  reviewOverlays,
} from "../src/shapescript/overlay";

/** A 2 × 2 video whose frame `i` has `10 * i + row` in every byte of a row. */
const clip = (times: number[], more: Partial<VideoAsset> = {}): VideoAsset => ({
  width: 2,
  height: 2,
  frames: times.map((time, i) => ({
    time,
    data: Uint8Array.from({ length: 16 }, (_, at) => 10 * i + (at >> 3)),
  })),
  ...more,
});
const face = (text: string) =>
  Object.fromEntries(
    [...text].map((char) => [
      char,
      { ha: 1000, o: "m 100 0 l 900 0 l 900 800 l 100 800" },
    ]),
  );
const build = (script: string, videos: Record<string, VideoAsset> = {}) => {
  const model = astToThreeJS(parseShapeScript(script), {
    textures: videoTextureAssets(videos),
    fonts: { "Noto Sans JP 700": face("ABCDEFGH") },
  });
  return { model, info: sceneInfoOf(model) };
};
const TEXT = `font "Noto Sans JP"\nweight 700\n`;
const WIDE = 1920;

describe("video frames", () => {
  it("refuses what is not a bounded run of frames in order", () => {
    assert.equal(videoAssetProblem(clip([0, 0.5, 1])), null);
    assert.match(videoAssetProblem(clip([])) ?? "", /no frames/);
    assert.match(videoAssetProblem(clip([0, 1, 1])) ?? "", /frame 2 is not/);
    assert.match(videoAssetProblem(clip([-1])) ?? "", /frame 0 has no time/);
    assert.match(videoAssetProblem(clip([0, NaN])) ?? "", /frame 1/);
    assert.match(
      videoAssetProblem(clip([0, 1], { duration: 1 })) ?? "",
      /duration/,
    );
    assert.match(
      videoAssetProblem({ ...clip([0]), width: 3 }) ?? "",
      /frame 0: it holds 16 bytes/,
    );
    const long = clip(
      Array.from({ length: MAX_VIDEO_FRAMES + 1 }, (_, i) => i),
    );
    assert.match(videoAssetProblem(long) ?? "", /the most is 600/);
    assert.match(videoAssetProblem(null) ?? "", /no frames/);
  });

  it("seeks the same frame for the same time, whatever came before", () => {
    const video = clip([0.5, 1, 1.5]);
    const at = (t: number) => videoFrameIndex(video, t);
    assert.deepEqual(
      [0, 0.5, 0.99, 1, 1.49, 1.5, 99].map(at),
      [0, 0, 0, 1, 1, 2, 2],
    );
    assert.deepEqual([NaN, -3, Infinity].map(at), [0, 0, 0]);
    // Out of order, twice: nothing is remembered.
    assert.deepEqual([99, 0, 1.2, 99, 1.2].map(at), [2, 0, 1, 2, 1]);
    // A time computed another way lands on its frame.
    const tenths = clip([0, 0.1, 0.2, 0.3]);
    assert.equal(videoFrameIndex(tenths, 0.1 + 0.2), 3);
    assert.equal(videoFrameIndex(tenths, 3 / 10 - 1e-9), 3);
    assert.equal(videoFrameAt(video, 1.2).data, video.frames[1]?.data);
  });

  it("holds its last frame, or starts again with loop", () => {
    assert.equal(videoDuration(clip([0, 0.5, 1])), 1.5);
    assert.equal(videoDuration(clip([0])), 0);
    assert.equal(videoDuration(clip([0, 1], { duration: 4 })), 4);
    const loop = clip([0, 0.5, 1], { loop: true });
    assert.deepEqual(
      [1.4, 1.5, 2.1, 2.6, 3, 4.5 + 0.6].map((t) => videoFrameIndex(loop, t)),
      [2, 0, 1, 2, 0, 1],
    );
    assert.equal(videoFrameIndex(clip([0], { loop: true }), 7), 0);
  });

  it("is a texture asset of its name, and leaves out a broken video", () => {
    const assets = videoTextureAssets(
      { clip: clip([0, 1]), broken: clip([1, 0]) },
      1,
    );
    assert.deepEqual(Object.keys(assets), ["clip"]);
    assert.equal(assets.clip?.data[0], 10);
  });
});

describe("a video on a model", () => {
  const videos = { clip: clip([0, 1, 2]) };
  const mapOf = (model: THREE.Object3D): THREE.DataTexture => {
    let map: THREE.Texture | null = null;
    model.traverse((o) => {
      const material = (o as THREE.Mesh).material as
        THREE.MeshStandardMaterial | undefined;
      map ??= material?.map ?? null;
    });
    assert.ok(map);
    return map as THREE.DataTexture;
  };

  it('is drawn as texture "name" is, then sought in place', () => {
    const { model, info } = build(`texture "clip"\nsphere`, videos);
    assert.deepEqual(info.textures, ["clip"]);
    assert.deepEqual(info.warnings, []);
    const map = mapOf(model);
    const pixels = map.image.data as Uint8Array;
    // Bottom row first: the first frame's second row, then its first.
    assert.deepEqual([pixels[0], pixels[8]], [1, 0]);
    const version = map.version;
    assert.equal(seekVideoTextures(model, videos, 1.5), 1);
    assert.deepEqual([pixels[0], pixels[8]], [11, 10]);
    assert.ok(map.version > version);
    // The same frame again is nothing to send; an earlier one is.
    assert.equal(seekVideoTextures(model, videos, 1.9), 0);
    assert.equal(seekVideoTextures(model, videos, 0), 1);
    assert.deepEqual([pixels[0], pixels[8]], [1, 0]);
  });

  it("leaves other textures, and a picture of another size, alone", () => {
    const { model } = build(`texture "test-pattern"\nsphere`);
    const before = mapOf(model).version;
    assert.equal(seekVideoTextures(model, videos, 1), 0);
    assert.equal(
      seekVideoTextures(model, { "test-pattern": clip([0, 1]) }, 1),
      0,
    );
    assert.equal(mapOf(model).version, before);
  });

  it("changes nothing for a script with no host video", () => {
    const { info } = build(`texture "clip"\nsphere`);
    assert.equal(info.textures, undefined);
    assert.equal(info.warnings.length, 1);
  });
});

describe("overlay image", () => {
  it("is one sprite of the picture's shape, named for a viewer", () => {
    const wide = { ...clip([0, 1]), width: 4, height: 1 };
    const { info } = build(`overlay {\nimage "clip"\nwidth 400\n}`, {
      clip: wide,
    });
    const made = info.overlays?.[0];
    assert.equal(made?.kind, "image");
    assert.equal(made?.image, "clip");
    assert.deepEqual(made?.sprites[0]?.box, [0, 0, 400, 100]);
    assert.deepEqual(info.textures, ["clip"]);
    assert.deepEqual(overlayBounds(made, 0, WIDE), [760, 112, 1160, 212]);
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

  it("stands an overlay at the point and its offset, or draws nothing", () => {
    const { info } = build(
      SCENE +
        `overlay {\nshape rect\nwidth 200\nheight 100\nanchor "crate"\noffset 30 -40\n}`,
    );
    const made = info.overlays?.[0];
    assert.ok(made);
    assert.equal(made.anchor, "crate");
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
    const all = overlays(text(`anchor "crate"`) + text("y 0.5"));
    assert.equal(reviewOverlays(all, 0, WIDE).bounds[0], null);
    const at = [{ x: WIDE / 2, y: OVERLAY_HEIGHT / 2 }];
    assert.equal(reviewOverlays(all, 0, WIDE, at).collisions.length, 1);
    const off = [{ x: WIDE, y: 900 }];
    assert.equal(reviewOverlays(all, 0, WIDE, off).outOfFrame[0]?.overlay, 0);
  });
});
