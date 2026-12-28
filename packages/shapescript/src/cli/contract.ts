// Offline geometric framing checks. Use the same camera and timeline as page.ts,
// but never start a browser or resolve a part.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createViewerCamera } from "../display/camera";
import { setLodViewport } from "../shapescript/screenLod";
import { motionReach } from "../display/playback";
import { disposeObject3D } from "../shapescript/dispose";
import { animationOf, poseModel } from "../shapescript/pose";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { buildScene } from "./check";

type Bounds = [number, number, number, number];
type Sample = {
  subject: string;
  time: number;
  bounds: Bounds | null;
  issues: string[];
};
export type ContractReport = {
  ok: boolean;
  sourceSha256: string;
  width: number;
  height: number;
  duration: number;
  issues: string[];
  samples: Sample[];
};

function fields(value: unknown, label: string, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(label + " must be an object");
  for (const key of Object.keys(value))
    if (!keys.includes(key)) throw Error("Unknown " + label + " field " + key);
  return value as Record<string, unknown>;
}

function number(value: unknown, label: string, max = Infinity) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > max
  )
    throw Error("Invalid " + label);
  return value;
}

function range(value: unknown, label: string): [number, number] {
  if (value === undefined) return [0, 1];
  if (!Array.isArray(value) || value.length !== 2)
    throw Error(label + " needs [min,max]");
  const a = number(value[0], label, 1),
    b = number(value[1], label, 1);
  if (a > b) throw Error("Reversed " + label);
  return [a, b];
}

export function specOf(value: unknown) {
  const spec = fields(value, "spec", ["width", "height", "duration", "shots"]);
  const dimension = (key: string, fallback: number) => {
    if (spec[key] === undefined) return fallback;
    const n = number(spec[key], key, 8192);
    if (!Number.isInteger(n) || n < 1) throw Error("Invalid " + key);
    return n;
  };
  if (!Array.isArray(spec.shots) || !spec.shots.length)
    throw Error("Expected non-empty shots");
  let count = 0;
  const shots = spec.shots.map((raw: unknown, i: number) => {
    const label = "shots[" + i + "]";
    const s = fields(raw, label, [
      "subject",
      "times",
      "margin",
      "minHeight",
      "maxHeight",
      "centerX",
      "centerY",
    ]);
    const { subject, times } = s;
    if (typeof subject !== "string" || !subject.trim())
      throw Error(label + " needs a subject name");
    if (!Array.isArray(times) || !times.length)
      throw Error(label + " needs sample times in seconds");
    count += times.length;
    if (count > 256) throw Error("At most 256 sample times in total");
    const fraction = (name: string, d: number) =>
      s[name] === undefined ? d : number(s[name], label + "." + name, 1);
    const margin = fraction("margin", 0),
      minHeight = fraction("minHeight", 0),
      maxHeight = fraction("maxHeight", 1);
    if (margin >= 0.5 || minHeight > maxHeight)
      throw Error("Inconsistent margin or height in " + label);
    return {
      subject,
      times: times.map((t) => number(t, label + ".times")),
      margin,
      minHeight,
      maxHeight,
      centerX: range(s.centerX, label + ".centerX"),
      centerY: range(s.centerY, label + ".centerY"),
    };
  });
  return {
    width: dimension("width", 960),
    height: dimension("height", 540),
    duration:
      spec.duration === undefined
        ? undefined
        : number(spec.duration, "duration"),
    shots,
  };
}

type Shot = ReturnType<typeof specOf>["shots"][number];

// Project the eight corners of each drawable's local box before taking
// their union. A single world AABB around the entire group would introduce
// empty corners, especially when the camera circles a thin subject.
function project(
  object: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
): Bounds | null {
  const point = new THREE.Vector3();
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  let clipped = false;
  object.traverseVisible((node) => {
    if (
      clipped ||
      !(
        node instanceof THREE.Mesh ||
        node instanceof THREE.Line ||
        node instanceof THREE.Points
      )
    )
      return;
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    if (!materials.some((m) => m.visible && (!m.transparent || m.opacity > 0)))
      return;
    const source =
      node instanceof THREE.InstancedMesh || node instanceof THREE.SkinnedMesh
        ? node
        : node.geometry;
    if (!source.boundingBox || source instanceof THREE.SkinnedMesh)
      source.computeBoundingBox();
    const box = source.boundingBox;
    if (!box || box.isEmpty()) return;
    for (let i = 0; i < 8; i++) {
      point
        .set(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z,
        )
        .applyMatrix4(node.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse);
      if (-point.z < camera.near || -point.z > camera.far) {
        clipped = true;
        return;
      }
      point.applyMatrix4(camera.projectionMatrix);
      const x = (point.x + 1) / 2,
        y = (1 - point.y) / 2;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  });
  if (
    clipped ||
    !Number.isFinite(left + top + right + bottom) ||
    left >= right ||
    top >= bottom
  )
    return null;
  return [left, top, right, bottom];
}

function checkBounds(bounds: Bounds, shot: Shot, issues: string[]) {
  const [l, t, r, b] = bounds;
  const { margin: m, minHeight, maxHeight, centerX, centerY } = shot;
  const check = (label: string, n: number, lo: number, hi: number) => {
    if (n < lo - 1e-8 || n > hi + 1e-8)
      issues.push(
        label + " " + n.toFixed(4) + " outside [" + lo + ", " + hi + "]",
      );
  };
  check("left", l, m, 1 - m);
  check("right", r, m, 1 - m);
  check("top", t, m, 1 - m);
  check("bottom", b, m, 1 - m);
  check("height", b - t, minHeight, maxHeight);
  check("centerX", (l + r) / 2, ...centerX);
  check("centerY", (t + b) / 2, ...centerY);
}

export async function evaluateContract(
  argv: readonly string[],
  cwd: string,
): Promise<{
  report: ContractReport;
  script: string;
  spec: ReturnType<typeof specOf>;
}> {
  let source: string | undefined,
    specPath: string | undefined,
    json = false;
  for (let i = 1; i < argv.length; i++) {
    const token = argv[i] ?? "";
    if (
      token === "--spec" &&
      !specPath &&
      argv[i + 1] &&
      !argv[i + 1]?.startsWith("-")
    )
      specPath = argv[++i];
    else if (token === "--json" && !json) json = true;
    else if (!token.startsWith("-") && !source) source = token;
    else throw Error("Unexpected contract argument " + token);
  }
  if (!source || !specPath)
    throw Error("Usage: contract scene.shape --spec shots.json [--json]");
  const file = path.resolve(cwd, specPath);
  if ((await stat(file)).size > 1024 * 1024)
    throw Error("Contract exceeds 1 MiB");
  const spec = specOf(JSON.parse(await readFile(file, "utf8")));
  const bytes = await readFile(path.resolve(cwd, source));
  const script = bytes.toString("utf8");
  if (!bytes.equals(Buffer.from(script))) throw Error("Source must be UTF-8");
  return { script, spec, report: measureShot(script, spec) };
}

export function measureShot(
  script: string,
  spec: ReturnType<typeof specOf>,
): ContractReport {
  const { width, height } = spec;
  const model = buildScene(script);
  const camera = new THREE.PerspectiveCamera();
  const view = createViewerCamera(camera, new OrbitControls(camera));
  try {
    const path = sceneInfoOf(model).camera;
    if (!path) throw Error("Contract requires an explicit camera block");
    const duration = animationOf(model)?.duration ?? 0;
    const samples: Sample[] = [],
      issues: string[] = [];
    if (
      spec.duration !== undefined &&
      Math.abs(duration - spec.duration) > 1e-6
    )
      issues.push(
        "Expected duration " + spec.duration + "s, got " + duration + "s",
      );
    view.resize(width, height);
    setLodViewport(camera, height);
    view.setScript(path);
    view.setSubject(motionReach(model)?.room ?? model);
    view.reset();
    const subjects = new Map<string, THREE.Object3D | null>();
    model.traverse((obj) => {
      if (obj.name) subjects.set(obj.name, subjects.has(obj.name) ? null : obj);
    });
    const byTime = new Map<number, [Shot, Sample][]>();
    for (const shot of spec.shots) {
      for (const time of shot.times) {
        const sample: Sample = {
          subject: shot.subject,
          time,
          bounds: null,
          issues: [],
        };
        samples.push(sample);
        if (time > duration + 1e-6) {
          sample.issues.push("Time exceeds duration " + duration + "s");
          continue;
        }
        const group = byTime.get(time) ?? [];
        group.push([shot, sample]);
        byTime.set(time, group);
      }
    }
    for (const time of [...byTime.keys()].sort((a, b) => a - b)) {
      poseModel(model, time);
      view.setTime(time);
      camera.updateMatrixWorld();
      model.traverse((node) => {
        if (node instanceof THREE.LOD && node.autoUpdate) node.update(camera);
      });
      for (const [shot, sample] of byTime.get(time) ?? []) {
        const obj = subjects.get(shot.subject);
        if (!obj) {
          sample.issues.push(
            obj === null ? "Ambiguous subject" : "Unknown subject",
          );
          continue;
        }
        let hidden = false;
        obj.traverseAncestors((parent) => {
          if (!parent.visible) hidden = true;
        });
        sample.bounds = hidden ? null : project(obj, camera);
        if (!sample.bounds)
          sample.issues.push("No visible bounds or clipped by camera depth");
        else checkBounds(sample.bounds, shot, sample.issues);
      }
    }
    return {
      ok: !issues.length && samples.every((s) => !s.issues.length),
      sourceSha256: createHash("sha256").update(script).digest("hex"),
      width,
      height,
      duration,
      issues,
      samples,
    };
  } finally {
    view.dispose();
    disposeObject3D(model);
  }
}

export async function contract(
  argv: readonly string[],
  cwd: string,
): Promise<{ ok: boolean; report: string }> {
  const json = argv.includes("--json");
  try {
    const { report } = await evaluateContract(argv, cwd);
    const lines = [
      "Contract " +
        (report.ok ? "passed" : "failed") +
        " (" +
        report.samples.length +
        " samples, " +
        report.duration +
        "s)",
      ...report.issues,
    ];
    for (const s of report.samples)
      lines.push(
        s.subject + " @ " + s.time + "s " + (s.issues.join(", ") || "OK"),
      );
    return {
      ok: report.ok,
      report: json ? JSON.stringify(report) : lines.join("\n"),
    };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      report: json ? JSON.stringify({ ok: false, error }) : error,
    };
  }
}
