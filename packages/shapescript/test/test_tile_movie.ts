import assert from "node:assert/strict";
import { it } from "node:test";
import { tileMovieArgs, movieData } from "../src/cli/tileMovie";

it("requires MP4 output, even dimensions and a valid movie rate", () => {
  const args = ["tile-movie", "standalone.html", "-o", "city.mp4"];
  assert.deepEqual(tileMovieArgs(args), {
    file: "standalone.html",
    out: "city.mp4",
    width: 1280,
    height: 720,
    fps: 24,
  });
  for (const extra of [
    ["--width", "11"],
    ["--height", "481"],
    ["--fps", "NaN"],
    ["--fps", "61"],
    ["--width", "5000"],
  ])
    assert.throws(() => tileMovieArgs([...args, ...extra]));
  assert.throws(() => tileMovieArgs(args.slice(0, 2)));
  assert.throws(() => tileMovieArgs([...args.slice(0, 3), "file.html"]));
});
it("extracts only inert standalone data and rejects missing assets or timeline", () => {
  const page = (overrides: object) =>
    '<script type="application/json" id="mulmo-tiles">' +
    JSON.stringify({
      duration: 2.5,
      camera: "camera {}",
      tiles: [{}],
      assets: {},
      title: "A < B",
      ...overrides,
    }) +
    '</script><script>throw Error("untrusted")</script>';
  const { duration, manifest } = movieData(page({}));
  assert.equal(duration, 2.5);
  assert.equal(JSON.parse(manifest).title, "A < B");
  assert.doesNotMatch(manifest, /untrusted|</);
  for (const invalid of [
    { assets: undefined },
    { duration: 301 },
    { duration: 0 },
    { camera: null },
    { tiles: [] },
  ])
    assert.throws(() => movieData(page(invalid)));
  assert.throws(() => movieData("<html></html>"));
});

it("accepts a single PNG and nonnegative time for tile-shot only", () => {
  const args = ["tile-shot", "standalone.html", "-o", "capture.png"];
  assert.equal(tileMovieArgs(args).time, 0);
  assert.equal(tileMovieArgs([...args, "--time", "1.75"]).time, 1.75);
  for (const flag of [
    ["--time", "NaN"],
    ["--fps", "12"],
    ["--time", "-1"],
  ])
    assert.throws(() => tileMovieArgs([...args, ...flag]));
  assert.throws(() =>
    tileMovieArgs(["tile-movie", "a.html", "-o", "a.mp4", "--time", "2"]),
  );
});
