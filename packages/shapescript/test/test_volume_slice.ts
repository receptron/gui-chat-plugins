import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { sliceData, sliceHtml, sliceOptions } from "../src/cli/volumeSlice";
import { UsageError } from "../src/cli/args";

const base = ["scene.shape", "-o", "report.html"];
it("validates the plane, time, and volume before generating a report", () => {
  for (const args of [
    ["--volume", "0"],
    ["--volume", "1.5"],
    ["--at", "NaN"],
    ["--at", "1.05"],
    ["--axis", "xy"],
    ["--time", "-2"],
    ["--time", "Infinity"],
    ["-o", "other"],
    ["--at"],
  ])
    assert.throws(() => sliceOptions([...base, ...args]), UsageError);
});
it("selects the requested scene volume and resolves the sky", () => {
  const source = "volume { type fog }\nvolume { type sea }\nsky { sun 1 0 0 }";
  assert.throws(() => sliceData(source, sliceOptions(base)), /no baked grids/);
  assert.throws(
    () => sliceData(source, sliceOptions([...base, "--volume", "3"])),
    /No volume 3/,
  );
  const data = sliceData(source, sliceOptions([...base, "--volume", "2"]));
  assert.deepEqual(data.spec.sun, [1, 0, 0]);
  assert.equal(data.spec.type, "sea");
  assert.equal(data.axis, "z");
  assert.equal(data.at, 0.5);
});
it("retains custom GLSL and its inputs in a script-safe report", () => {
  const data = sliceData(
    readFileSync(
      new URL("../demos/volume/CumulusStudy.shape", import.meta.url),
      "utf8",
    ),
    sliceOptions([...base, "--time", "20", "--axis", "x", "--at", ".25"]),
  );
  assert.equal(data.time, 8);
  assert.equal(data.axis, "x");
  assert.equal(data.at, 0.25);
  assert.equal(data.spec.params[3], 6.5);
  assert.match(data.spec.glsl ?? "", /densityAt/);
  data.spec.glsl += " // </script>";
  const html = sliceHtml(data, 'console.log("</script>")');
  assert.equal(html.match(/<\/script>/gi)?.length, 2);
  assert.deepEqual(
    JSON.parse(html.split('id="data">')[1]?.split("</script>")[0] ?? ""),
    data,
  );
});
