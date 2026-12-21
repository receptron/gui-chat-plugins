// `get_motion_info`, on the numbers worked out from the real files, and the
// rule its takeoff and landing are found by.

import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { airborneEvents } from "../scripts/airborne";
import {
  GUIDE_TOOL,
  MOTION_TOOL,
  serve,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { LIBRARY_ANI_ID } from "../src/libraryAni";
import {
  comparedWithStill,
  VERIFIED_AVATAR,
  VERIFIED_AVATARS,
} from "../src/motionEquivalence";
import {
  ANI_BASE,
  ANI_FILES,
  ANI_MOTION_SECONDS,
  ANI_MOTIONS,
  motionFile,
} from "../src/ani";
import { MOTION_BONES } from "../src/motionBones";
import { MOTION_DATA } from "../src/motionData";

async function call(
  args: Record<string, unknown>,
  env: Partial<McpEnv> = {},
  name: string = MOTION_TOOL,
) {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    { view: async () => "", ...env },
  );
  const { result } = (await response.json()) as { result: ToolResult };
  const [part] = result.content;
  assert.equal(part?.type, "text");
  return { result, words: part.type === "text" ? part.text : "" };
}

type Info = {
  duration: number;
  hipsDisplacement: { x: number; y: number; z: number };
  events: Record<"takeoff" | "apex" | "landing", number | null> & {
    apexPosition: number[] | null;
  };
  samples: ({ time: number; groundClearance: number } & Record<
    string,
    number[]
  >)[];
};

async function info(args: Record<string, unknown>): Promise<Info> {
  const { result, words } = await call(args);
  assert.ok(!result.isError, words);
  return JSON.parse(words) as Info;
}

describe("the stored motions", () => {
  it("are of the files the view fetches", () => {
    assert.ok(ANI_BASE.includes(`/${MOTION_DATA.source.commit}/`));
    assert.deepEqual(Object.keys(MOTION_DATA.source.sha256), [...ANI_FILES]);
    for (const hash of Object.values(MOTION_DATA.source.sha256))
      assert.match(hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(MOTION_DATA.bones, MOTION_BONES);
    assert.equal(MOTION_DATA.rate, 60);
  });

  it("have every frame of every motion", () => {
    for (const name of ANI_MOTIONS) {
      const { duration, positions, clearance } = MOTION_DATA.motions[name];
      assert.ok(Math.abs(duration - ANI_MOTION_SECONDS[name]) < 1e-3, name);
      const frames = Math.ceil(duration * MOTION_DATA.rate - 1e-4) + 1;
      assert.equal(positions.length, frames, name);
      assert.equal(clearance.length, frames, name);
      for (const frame of positions)
        assert.equal(frame.length, MOTION_BONES.length * 3, name);
    }
  });
});

describe("get_motion_info", () => {
  it("answers every motion, from its start to its end", async () => {
    for (const name of ANI_MOTIONS) {
      const { duration, samples } = await info({ motion: motionFile(name) });
      assert.equal(samples[0]?.time, 0);
      assert.equal(samples.at(-1)?.time, duration, name);
      assert.ok(Number(samples.at(-2)?.time) < duration);
      // A person's: hips about a metre up, the head above them.
      const first = samples[0] as Info["samples"][number];
      const height = (bone: string) => Number(first[bone]?.[1]);
      assert.ok(height("hips") > 0.6 && height("hips") < 1.2, name);
      assert.ok(height("head") > height("hips"), name);
      assert.deepEqual(Object.keys(first), [
        "time",
        "groundClearance",
        "hips",
        "head",
        "leftFoot",
        "rightFoot",
      ]);
    }
  });

  it("finds the jump and the leap, and no flight in a walk", async () => {
    for (const motion of ["Jump.vrma", "Leap.vrma"]) {
      const { events, samples } = await info({ motion, sampleInterval: 0.05 });
      const [takeoff, apex, landing] = [
        events.takeoff,
        events.apex,
        events.landing,
      ].map((time) => time ?? NaN) as [number, number, number];
      assert.ok(takeoff < apex && apex < landing, motion);
      assert.ok(landing - takeoff > 0.4, motion);
      assert.ok(Math.max(...samples.map((s) => s.groundClearance)) > 0.4);
    }
    const walk = await info({ motion: "Walk.vrma" });
    assert.deepEqual(walk.events, {
      takeoff: null,
      apex: null,
      apexPosition: null,
      landing: null,
    });
    assert.ok(walk.hipsDisplacement.z > 1, "she walks forward, to +Z");
  });

  it("says where the hips are at the apex, asked for or not", async () => {
    for (const name of ["Jump", "Leap", "Run"] as const) {
      const { events } = await info({
        motion: motionFile(name),
        sampleInterval: 2,
        bones: ["head"],
      });
      const { positions, events: stored } = MOTION_DATA.motions[name];
      const frame = Number(stored.apex) * MOTION_DATA.rate;
      assert.ok(Math.abs(frame - Math.round(frame)) < 1e-6, name);
      const first = MOTION_BONES.indexOf("hips") * 3;
      assert.deepEqual(
        events.apexPosition,
        positions[Math.round(frame)]
          ?.slice(first, first + 3)
          .map((millimetres) => millimetres / 1000),
        name,
      );
      assert.equal(events.apex, Number(Number(stored.apex).toFixed(4)));
    }
  });

  it("gives the bones asked for, between the stored frames", async () => {
    const { samples } = await info({
      motion: "Run.vrma",
      sampleInterval: 0.075,
      bones: ["leftToes"],
    });
    const first = MOTION_BONES.indexOf("leftToes") * 3;
    const { positions } = MOTION_DATA.motions.Run;
    // 0.075 s is half way from the frame at 4/60 s to the one at 5/60 s.
    const z = (frame: number) => Number(positions[frame]?.[first + 2]);
    const half = (z(4) + z(5)) / 2000;
    assert.ok(Math.abs(Number(samples[1]?.leftToes?.[2]) - half) <= 0.0006);
    assert.equal(samples[1]?.hips, undefined);
  });

  it("refuses what it cannot answer", async () => {
    for (const args of [
      {},
      { motion: "Jump" },
      { motion: "Jump.vrma", model: "other.vrm" },
      { motion: "Jump.vrma", sampleInterval: 0.01 },
      { motion: "Jump.vrma", sampleInterval: 3 },
      { motion: "Jump.vrma", sampleInterval: "0.1" },
      { motion: "Jump.vrma", bones: [] },
      { motion: "Jump.vrma", bones: ["tail"] },
      { motion: "Jump.vrma", bones: ["hips", "hips"] },
      { motion: "Jump.vrma", bones: "hips" },
      { motion: "Jump.vrma", speed: 2 },
      {
        motion: "Salsa.vrma",
        sampleInterval: 0.05,
        bones: [...MOTION_BONES],
      },
    ]) {
      const { result, words } = await call(args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(words, /^No motion was read/);
    }
  });
});

describe("get_motion_info for the library's Ani", () => {
  const { ref, sha256 } = VERIFIED_AVATAR;
  const otherRef = `avatars/${LIBRARY_ANI_ID}/0.21.1/${"a".repeat(64)}.vrm`;
  const listing = (...refs: string[]) => {
    const asked: unknown[][] = [];
    const env: Partial<McpEnv> = {
      searchAvatars: async (...args) => {
        asked.push(args);
        return {
          items: refs.map((one) => ({
            id: LIBRARY_ANI_ID,
            ref: one,
            visibility: "public",
          })),
        };
      },
    };
    return { env, asked };
  };
  const walk = { motion: "Walk.vrma" };
  type Resolved = Info & {
    model: string;
    resolvedRef?: string;
    sha256?: string;
    caveats?: string[];
    source: { commit: string };
  };
  const answered = async (model?: string, env: Partial<McpEnv> = {}) => {
    const args = model === undefined ? walk : { ...walk, model };
    const { result, words } = await call(args, env);
    assert.ok(!result.isError, words);
    return JSON.parse(words) as Resolved;
  };

  it("was compared with the numbers stored today", () => {
    // Even with unchanged inputs, a new retargeter can change the data.
    // Re-run --verify against the library file before updating this digest.
    assert.equal(
      createHash("sha256").update(JSON.stringify(MOTION_DATA)).digest("hex"),
      "cf4e64fa5559a58d1db2fdf3e0743b098102eb2944e92d4f65f9c9cf7ba0ffef",
    );
    assert.ok(comparedWithStill(MOTION_DATA.source));
    assert.ok(ref.endsWith(`/${sha256}.vrm`));
    assert.ok(
      !comparedWithStill({ ...MOTION_DATA.source, commit: "0".repeat(40) }),
    );
    assert.ok(
      !comparedWithStill({
        ...MOTION_DATA.source,
        sha256: { ...MOTION_DATA.source.sha256, "Walk.vrma": "0".repeat(64) },
      }),
    );
  });

  it("leaves the bundled and the omitted model as they were", async () => {
    const { env, asked } = listing(ref);
    const omitted = await answered(undefined, env);
    assert.deepEqual(await answered("Ani.vrm", env), omitted);
    assert.equal(omitted.model, "Ani.vrm");
    assert.equal(omitted.resolvedRef, undefined);
    assert.deepEqual(asked, []);
  });

  it('resolves "Ani" to the latest version and says so', async () => {
    const { env, asked } = listing(ref);
    const info = await answered("Ani", env);
    assert.deepEqual(asked, [["", LIBRARY_ANI_ID]]);
    assert.equal(info.model, "Ani");
    assert.equal(info.resolvedRef, ref);
    assert.equal(info.sha256, sha256);
    assert.equal(info.source.commit, MOTION_DATA.source.commit);
    assert.ok(info.caveats?.length);
    assert.deepEqual(info.samples, (await answered()).samples);
  });

  it("takes the verified ref, with a library or without", async () => {
    for (const env of [{}, listing(otherRef).env]) {
      const info = await answered(ref, env);
      assert.equal(info.model, ref);
      assert.equal(info.resolvedRef, ref);
      assert.equal(info.sha256, sha256);
    }
  });

  it("takes every verified version, and the latest is the last", async () => {
    assert.ok(VERIFIED_AVATARS.length >= 3);
    assert.equal(ref, VERIFIED_AVATARS.at(-1)?.ref);
    assert.match(ref, /\/0\.21\.0\//);
    for (const older of ["0.20.1", "0.20.2"]) {
      assert.ok(VERIFIED_AVATARS.some((one) => one.ref.includes(`/${older}/`)));
    }
    for (const one of VERIFIED_AVATARS) {
      assert.ok(one.ref.endsWith(`/${one.sha256}.vrm`));
      const info = await answered(one.ref);
      assert.equal(info.resolvedRef, one.ref);
      assert.equal(info.sha256, one.sha256);
    }
  });

  const refused = async (
    model: unknown,
    env: Partial<McpEnv>,
    expected: RegExp,
  ) => {
    const { result, words } = await call({ ...walk, model }, env);
    assert.equal(result.isError, true, words);
    assert.match(words, expected);
    assert.ok(words.includes(ref), "says what can be asked for");
  };

  it("refuses a later version that was not verified", async () => {
    const { env } = listing(ref, otherRef);
    await refused("Ani", env, /not been verified for .*0\.21\.1/);
  });

  it('refuses "Ani" where her file cannot be told', async () => {
    await refused("Ani", {}, /cannot search/);
    await refused("Ani", listing().env, /could not give Ani/);
    await refused(
      "Ani",
      { searchAvatars: async () => Promise.reject(new Error("down")) },
      /could not give Ani/,
    );
  });

  it("refuses every other ref and name", async () => {
    for (const model of [
      otherRef,
      `avatars/0123456789abcdef/0.20.1/${sha256}.vrm`,
      `https://share.mulmocast.com/${ref}`,
      "latest",
      "ani",
      7,
    ])
      await refused(model, listing(ref).env, /^No motion was read/);
  });

  it("preserves a requested YomiScript voice in the guide", async () => {
    const { words } = await call({ topic: "full" }, {}, GUIDE_TOOL);
    assert.match(words, /YomiScript dialogue, embed the actual recording/);
    assert.match(words, /Only use `speech device` with permission/);
  });
});

describe("the airborne rule", () => {
  const times = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
  const hips = [1, 1, 1.2, 1.4, 1.1, 1, 1];

  it("takes the longest stretch off the ground", () => {
    assert.deepEqual(
      airborneEvents(times, [0.1, 0, 0.2, 0.4, 0.1, 0, 0], hips),
      { takeoff: 0.2, apex: 0.3, landing: 0.5 },
    );
  });

  it("has no time for a side the clip ends in the air on", () => {
    assert.deepEqual(airborneEvents(times, [0, 0, 0, 0, 0.1, 0.1, 0.1], hips), {
      takeoff: 0.4,
      apex: 0.4,
      landing: null,
    });
  });

  it("counts nothing low or brief", () => {
    const none = { takeoff: null, apex: null, landing: null };
    assert.deepEqual(
      airborneEvents(times, [0, 0.03, 0.02, 0, 0, 0, 0], hips),
      none,
    );
    assert.deepEqual(
      airborneEvents([0, 0.05, 0.1], [0, 0.2, 0], [1, 1, 1]),
      none,
    );
  });
});
