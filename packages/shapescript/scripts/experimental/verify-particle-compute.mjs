// Compare both bundled WebGPU paths on the same adapter, including a
// backwards seek over a ring-buffer reset. Keep all PNGs for inspection.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const [entry, directory] = process.argv.slice(2);
if (!entry || !directory)
  throw Error("usage: node verify-particle-compute.mjs CLI.mjs NEW_DIRECTORY");
const root = resolve(directory);
mkdirSync(root);
writeFileSync(
  resolve(root, "particles.shape"),
  `particles glow {
 count 1001
 emitter disk
 radius 3
 vortex .8
 attraction -.3
 color #5588FF
 color #FF88CC
 motion position cos(i) * sqrt(i) * .02 sin(i) * sqrt(i) * .02 sin(time + age + i) * .1
 noise .2 1 .3
}
group {
 position 2 0 0
 animate {
 name "comet"
 key 0 position 0 0 0
 key 5 position 5 0 0
 sphere { size .1 }
 }
}
particles trail {
 follow "comet"
 forceField 4 0 0 3 -.4 -1
 curlFlow .45 3 1.2
 rate 4
 life 1
 blend normal
}
particles trail {
 follow "comet"
 forceField3D 4 1 0 3 -.4 -1
 morph (.5+.5*cos(time)) sin(i) cos(age) 0
 rate 4
 life 1
 blend normal
}
`,
);
for (const mode of ["vertex", "compute"]) {
  const start = performance.now();
  const result = spawnSync(
    process.execPath,
    [
      resolve(entry),
      "render",
      "particles.shape",
      "--times",
      "0,1,0.45,1",
      "--width",
      "480",
      "--height",
      "256",
      "--backend",
      "webgpu",
      "-o",
      mode,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 120000,
      env: {
        ...process.env,
        MULMO3D_PARTICLE_COMPUTE: mode === "compute" ? "1" : "0",
      },
    },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  if (mode === "compute")
    assert.match(result.stderr, /particle compute: 3 \/ 3 blocks/);
  else assert.doesNotMatch(result.stderr, /particle compute:/);
  console.log(
    mode,
    Math.round(performance.now() - start),
    "ms including startup",
  );
}
const png = (mode, i) => readFileSync(resolve(root, mode, `frame-000${i}.png`));
for (let i = 1; i <= 4; i++)
  assert.ok(
    png("compute", i).equals(png("vertex", i)),
    `Frame ${i} differs between paths`,
  );
assert.ok(!png("compute", 1).equals(png("compute", 2)), "motion was static");
assert.ok(png("compute", 2).equals(png("compute", 4)), "rewind changed PNG");
console.log("All four WebGPU frames match, including the repeated seek.");
