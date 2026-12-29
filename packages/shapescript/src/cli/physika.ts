// Only the CLI needs Python. The driver is fixed source, bundled with the CLI.
// Scene data travels on stdin and never supplies Python expressions or paths.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Quaternion } from "three";
import { at } from "../shapescript/at";
import { MAX_PHYSICS_SECONDS, type BallPath } from "../shapescript/physics";
import {
  MAX_BAKE_BODY_FRAMES,
  MAX_BAKE_BYTES,
} from "../shapescript/physicsBake";
import type { RigidScene } from "../shapescript/rigid";

const driver = `
import json, math, sys
import physika as pk

# Change basis from Y-up to Z-up, including the vector part of XYZW.
def up(v):
    return [v[0], -v[2], v[1], *v[3:]]

data = json.load(sys.stdin)
fps, frames = data["fps"], data["frames"]
world = pk.Scene(fps=fps, gravity=up(data["gravity"]), substeps=math.ceil(240/fps))
moving = []
for i, b in enumerate(data["balls"] + data["boxes"]):
    name = "body%d" % i
    mass = 4*math.pi*b["radius"]**3/3 if "radius" in b else b["mass"]
    material = pk.Material(friction=b["friction"], restitution=b["restitution"],
                           linear_damping=0, angular_damping=0.01)
    opts = dict(position=up(b["position"]), orient=up(b["quaternion"]),
                velocity=up(b["velocity"]), angular_velocity=up(b.get("angularVelocity", [0,0,0])),
                static=mass == 0, mass=mass or 1, material=material)
    if mass:
        moving.append(name)
    if "radius" in b:
        world.sphere(name, b["radius"], **opts)
    else:
        x, y, z = b["size"]
        world.box(name, (x,z,y), **opts)

take = world.bake("scene.vsim", frames=frames, threads=1)
# The engine sorts objects by name. Look up each piece in script order.
pieces = {o["name"]: int(o["piece"]) for o in take.manifest["objects"]}
paths = [[] for name in moving]
for tick in range(frames):
    poses = take.poses(tick)
    for name, path in zip(moving, paths):
        (x,y,z), (a,b,c,w) = poses[pieces[name]]
        path.extend(map(float, (x,z,-y,a,c,-b,w)))
json.dump(paths, sys.stdout, allow_nan=False, separators=(",",":"))
`;

async function runDriver(input: string): Promise<string> {
  const executable = process.env.MULMO3D_PYTHON || "python3";
  const python = /[\\/]/.test(executable) ? resolve(executable) : executable;
  const cwd = await mkdtemp(join(tmpdir(), "mulmo3d-physika-"));
  try {
    return await new Promise<string>((accept, reject) => {
      // Physika launches a native solver. Give the pair a process group so
      // that a timeout also stops a solver that is still writing the take.
      const detached = process.platform !== "win32";
      const child = spawn(python, ["-I", "-c", driver], {
        cwd,
        detached,
        env: { ...process.env, TMPDIR: cwd, TEMP: cwd, TMP: cwd },
      });
      let failure: string | undefined;
      let output = "",
        errors = "";
      function stop(reason: string) {
        if (failure) return;
        failure = reason;
        if (detached && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
            return;
          } catch {
            /* May already have exited. */
          }
        }
        child.kill("SIGKILL");
      }
      const timer = setTimeout(
        () => stop("timed out after 120 seconds"),
        120000,
      );
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        if (output.length + chunk.length > MAX_BAKE_BYTES)
          stop("too much output");
        else output += chunk;
      });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        errors = (errors + chunk).slice(-4096);
      });
      child.on("error", (e) => {
        failure = e.message;
      });
      child.stdin.on("error", (e) => {
        errors ||= e.message;
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (failure || code !== 0)
          reject(
            new Error(
              `Physika failed (${python}). ${failure || errors.trim() || "Solver exited unexpectedly"}. Set MULMO3D_PYTHON to a Python with physika installed.`,
            ),
          );
        else accept(output);
      });
      child.stdin.end(input);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function simulatePhysika(
  scene: RigidScene,
  fps: number,
): Promise<BallPath[]> {
  const { duration, gravity, balls, boxes } = scene;
  if (boxes.some((b) => b.joint))
    throw new Error("Physika does not support joints in this CLI");
  const count = balls.length + boxes.filter((b) => b.mass > 0).length;
  const last = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const frames = last + 1;
  const input = JSON.stringify({ fps, frames, gravity, balls, boxes });
  if (
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 60 ||
    !(duration > 0 && duration <= MAX_PHYSICS_SECONDS) ||
    !count ||
    count * frames > MAX_BAKE_BODY_FRAMES ||
    input.length > 256000
  )
    throw new Error("Invalid or oversized Physika bake");
  const result: unknown = JSON.parse(await runDriver(input));
  if (!Array.isArray(result) || result.length !== count)
    throw new Error("Wrong Physika body count");
  return result.map((row: unknown) => {
    if (
      !Array.isArray(row) ||
      row.length !== frames * 7 ||
      !row.every(Number.isFinite)
    )
      throw new Error("Invalid Physika trajectory");
    const values: number[] = row;
    const path: BallPath = { times: [], positions: [], quaternions: [] };
    for (let i = 0; i < frames; i++) {
      const offset = i * 7;
      path.times.push(i === last ? duration : i / fps);
      path.positions.push(...values.slice(offset, offset + 3));
      path.quaternions.push(...values.slice(offset + 3, offset + 7));
    }
    // Trim the final interval to the requested time, even for a subframe shot.
    const alpha = duration * fps - (last - 1);
    if (alpha < 1) {
      const { positions: p, quaternions: q } = path;
      for (let k = p.length - 3; k < p.length; k++)
        p[k] = at(p, k - 3) * (1 - alpha) + at(p, k) * alpha;
      Quaternion.slerpFlat(
        q,
        q.length - 4,
        q,
        q.length - 8,
        q,
        q.length - 4,
        alpha,
      );
    }
    return path;
  });
}
