// node yui-gnm-audit.mjs baseline.html candidate.html > audit.json
// For trusted, locally generated Yui III demos only. No runtime hook is shipped.
// A reversed normal relative to rest is a review flag, not proof of a fold:
// a healthy eyelid can rotate through >90 degrees. Inspect the reported faces.
import { readFile } from "node:fs/promises";
import { Vector3 } from "three";
import puppeteer from "puppeteer";
import assert from "node:assert/strict";

const [baseline, candidate] = process.argv.slice(2);
assert(
  baseline && candidate,
  "Supply baseline and candidate Yui III HTML paths",
);
const poses = [
  "rest",
  10,
  20,
  30,
  40,
  50,
  60,
  70,
  80,
  90,
  "joy",
  "glance",
  "wink",
  "wonder",
  "portrait",
];

async function capture(browser, path) {
  const html = await readFile(path, "utf8");
  // Match the minified head geometry and original vertex IDs. The IDs survive
  // UV seams, so two atlas layouts can still have identical surface topology.
  const bindings = html.match(
    /poses:(\w+),tri:(\w+),uv:(\w+),weld:(\w+),eyeIds:/,
  );
  assert(bindings, "Unrecognized Yui III model");
  const [, , tri, uv, weld] = bindings;
  const hook = new RegExp(
    String.raw`(\w+)\.setIndex\(${tri}\),\1\.setAttribute\("position",\w+\),\1\.setAttribute\("uv",new \w+\(${uv},2\)\)`,
    "g",
  );
  assert.equal(
    [...html.matchAll(hook)].length,
    1,
    "Expected a single Yui head",
  );
  const page = await browser.newPage();
  try {
    await page.setOfflineMode(true);
    await page.setViewport({ width: 480, height: 600 });
    await page.setContent(
      html.replace(hook, `$&,window.auditHead={mesh:$1,weld:${weld}}`),
    );
    await page.waitForFunction(() => window.ready);
    const result = await page.evaluate((poses) => {
      const { mesh, weld } = window.auditHead;
      function encode(arr) {
        const bytes = new Uint8Array(arr.buffer);
        let s = "";
        for (let i = 0; i < bytes.length; i += 16384)
          s += String.fromCharCode(...bytes.subarray(i, i + 16384));
        return btoa(s);
      }
      const positions = {};
      for (const pose of poses) {
        if (typeof pose === "number") {
          const slider = document.getElementById("amount");
          slider.value = pose;
          slider.dispatchEvent(new Event("input"));
        } else document.getElementById(pose).click();
        positions[pose] = encode(mesh.attributes.position.array);
      }
      return {
        positions,
        indices: encode(Uint32Array.from(mesh.index.array)),
        topology: encode(Uint32Array.from(mesh.index.array, (i) => weld[i])),
      };
    }, poses);
    const decode = (s) => Uint8Array.from(Buffer.from(s, "base64")).buffer;
    return {
      indices: new Uint32Array(decode(result.indices)),
      topology: result.topology,
      positions: Object.fromEntries(
        poses.map((p) => [p, new Float32Array(decode(result.positions[p]))]),
      ),
    };
  } finally {
    await page.close();
  }
}

// Approximate rest-space anatomical zones. Use the baseline partition for
// both versions so that moving a triangle cannot remove it from its region.
function region(x, y, z) {
  if (y < -98) return "neck";
  if (z < 43) return "other";
  if (Math.abs(x) < 34 && Math.abs(y + 61) < 16) return "mouth";
  if (Math.abs(x) < 54 && Math.abs(x) > 6 && Math.abs(y) < 19)
    return x < 0 ? "eyeLeftInImage" : "eyeRightInImage";
  if (Math.abs(x) < 17 && y < 0 && y >= -45) return "nose";
  return "face";
}
const a = new Vector3(),
  b = new Vector3(),
  c = new Vector3(),
  ab = new Vector3(),
  ac = new Vector3(),
  normal = new Vector3(),
  center = new Vector3();
function measure(model, i, pose) {
  const { indices, positions } = model,
    p = positions[pose];
  a.fromArray(p, 3 * indices[i]);
  b.fromArray(p, 3 * indices[i + 1]);
  c.fromArray(p, 3 * indices[i + 2]);
  ab.subVectors(b, a);
  ac.subVectors(c, a);
  normal.crossVectors(ab, ac);
  const area = normal.length() / 2;
  assert(Number.isFinite(area), "Non-finite face " + i / 3 + " at " + pose);
  return {
    area,
    normal: normal.clone().normalize(),
    lengths: [ab.length(), ac.length(), b.distanceTo(c)],
  };
}
function assess(rest, current) {
  const collapsed = current.area < 1e-8 || current.area < rest.area * 0.05;
  const reversed = !collapsed && current.normal.dot(rest.normal) < 0;
  const stretch = Math.max(
    ...current.lengths.map((len, i) => len / rest.lengths[i]),
  );
  return { collapsed, reversed, stretch, stretched: stretch > 2 };
}
function compare(old, next) {
  assert(
    old.topology === next.topology,
    "Face correspondence changed, cannot compare",
  );
  const report = { triangles: old.indices.length / 3, regions: {} };
  for (let i = 0; i < old.indices.length; i += 3) {
    const ref = measure(old, i, "rest");
    center.copy(a).add(b).add(c).divideScalar(3);
    const name = region(center.x, center.y, center.z);
    const zone = (report.regions[name] ??= {
      faces: 0,
      degenerateBaseline: 0,
      degenerateCandidate: 0,
      poses: {},
    });
    zone.faces++;
    const cmp = measure(next, i, "rest");
    if (cmp.area < 1e-8) zone.degenerateCandidate++;
    if (ref.area < 1e-8) {
      zone.degenerateBaseline++;
      continue;
    }
    for (const pose of poses) {
      const original = measure(old, i, pose);
      const candidate = measure(next, i, pose);
      const pre = assess(ref, original);
      const post = assess(cmp.area < 1e-8 ? ref : cmp, candidate);
      const summary = (zone.poses[pose] ??= {
        samePose: { maxVertexShift: 0, turnedOver: 0, examples: [] },
        maxStretch: 0,
        baselineMaxStretch: 0,
      });
      // Compare matching expressions directly too. This catches edits that
      // invert the rest mesh itself and persist throughout the animation.
      const same = summary.samePose;
      for (let k = i; k < i + 3; k++) {
        a.fromArray(old.positions[pose], 3 * old.indices[k]);
        b.fromArray(next.positions[pose], 3 * next.indices[k]);
        const distance = a.distanceTo(b);
        if (distance > same.maxVertexShift) {
          same.maxVertexShift = distance;
          same.worstFace = i / 3;
        }
      }
      if (original.normal.dot(candidate.normal) < 0) {
        same.turnedOver++;
        if (same.examples.length < 5) same.examples.push(i / 3);
      }
      for (const key of ["reversed", "collapsed", "stretched"]) {
        const count = (summary[key] ??= {
          before: 0,
          after: 0,
          added: 0,
          removed: 0,
          examples: [],
        });
        if (pre[key]) count.before++;
        if (post[key]) count.after++;
        if (pre[key] && !post[key]) count.removed++;
        if (!pre[key] && post[key]) {
          count.added++;
          if (count.examples.length < 5) count.examples.push(i / 3);
        }
      }
      if (post.stretch > summary.maxStretch) {
        summary.maxStretch = post.stretch;
        summary.worstFace = i / 3;
      }
      summary.baselineMaxStretch = Math.max(
        summary.baselineMaxStretch,
        pre.stretch,
      );
    }
  }
  return report;
}

const browser = await puppeteer.launch({ args: ["--enable-unsafe-webgpu"] });
try {
  const old = await capture(browser, baseline);
  const next = await capture(browser, candidate);
  console.log(JSON.stringify(compare(old, next), null, 2));
} finally {
  await browser.close();
}
