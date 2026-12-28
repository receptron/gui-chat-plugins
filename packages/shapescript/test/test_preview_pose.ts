import assert from "node:assert/strict";
import { test } from "node:test";
import { Mesh, PlaneGeometry } from "three";
import { linkPreviewPose, previewPose } from "../src/shapescript/previewPose";

test("preview copies matching water poses without sharing writable buffers", () => {
  const host = new Mesh(new PlaneGeometry());
  const view = new Mesh(new PlaneGeometry());
  const update = previewPose(host.geometry, "water");
  const copy = previewPose(view.geometry, "water");
  linkPreviewPose(view, host);
  assert.equal(copy(0), false);
  for (const t of [3, 1, 3]) {
    assert.equal(update(t), false);
    host.geometry.getAttribute("position").setY(0, t);
    host.geometry.getAttribute("normal").setX(0, -t);
    host.geometry.computeBoundingSphere();
    assert.equal(copy(t), true);
    assert.equal(view.geometry.getAttribute("normal").getX(0), -t);
    assert.equal(view.geometry.getAttribute("position").getY(0), t);
    assert.deepEqual(
      view.geometry.boundingSphere,
      host.geometry.boundingSphere,
    );
    assert.equal(copy(t + 1), false);
    view.geometry.getAttribute("position").setY(0, 10);
    assert.equal(host.geometry.getAttribute("position").getY(0), t);
  }
});

test("preview falls back locally when effect kinds or vertex counts differ", () => {
  const host = new Mesh(new PlaneGeometry());
  previewPose(host.geometry, "wind")(1);
  for (const kind of ["wind", "water"] as const) {
    const view = new Mesh(new PlaneGeometry(1, 1, kind === "wind" ? 2 : 1));
    const copy = previewPose(view.geometry, kind);
    linkPreviewPose(view, host);
    assert.equal(copy(1), false);
  }
});
