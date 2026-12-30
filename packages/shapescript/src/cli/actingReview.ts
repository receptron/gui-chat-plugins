// Sample the final skeleton after posing, including delayed secondary motion.
// No renderer is needed. Report the direction of the head, not the eye line.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createViewerCamera } from "../display/camera";
import { motionReach } from "../display/playback";
import { disposeObject3D } from "../shapescript/dispose";
import { animationOf, poseModel } from "../shapescript/pose";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { buildScene } from "./check";
import { UsageError } from "./args";

export async function actingReview(argv: readonly string[], cwd: string) {
  const { positionals, values } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    options: {
      subject: { type: "string" },
      times: { type: "string" },
      aspect: { type: "string", default: "1.7777777777777777" },
      "max-turn": { type: "string" },
      "max-slip": { type: "string", default: ".01" },
    },
  });
  const [file] = positionals;
  const times = (values.times ?? "")
    .split(",")
    .map((x) => (x.trim() ? Number(x) : NaN));
  const aspect = Number(values.aspect),
    maxTurn = Number(values["max-turn"] ?? 180),
    maxSlip = Number(values["max-slip"]);
  if (
    !file ||
    positionals.length !== 1 ||
    !values.subject ||
    times.length > 256 ||
    times.some((t) => !Number.isFinite(t) || t < 0) ||
    !(
      aspect >= 0.1 &&
      aspect <= 10 &&
      maxTurn >= 0 &&
      maxTurn <= 180 &&
      Number.isFinite(maxSlip) &&
      maxSlip >= 0
    )
  )
    throw new UsageError(
      "acting-review FILE --subject NAME --times 0,1,... [--aspect 1.77778] [--max-turn 45] [--max-slip .01]",
    );
  const model = buildScene(await readFile(resolve(cwd, file), "utf8"));
  try {
    const info = sceneInfoOf(model);
    const rigs = info.skeletons?.filter(
      (s) => s.rig?.kind === "anime" && s.object.name === values.subject,
    );
    const [actor] = rigs ?? [];
    if (!actor?.rig || rigs?.length !== 1)
      throw new UsageError("Expected one named rig anime: " + values.subject);
    const path = info.camera;
    if (!path) throw new UsageError("An explicit camera is required");
    const duration = animationOf(model)?.duration ?? 0;
    if (times.some((t) => t > duration + 1e-6))
      throw new UsageError("Time outside scene duration " + duration);
    const height = actor.rig.height;
    const head = actor.bones.find((b) => b.name === "head")?.object;
    if (!head) throw new UsageError("Missing head bone");
    const camera = new PerspectiveCamera();
    const view = createViewerCamera(camera, new OrbitControls(camera));
    view.resize(900 * aspect, 900);
    view.setScript(path);
    view.setSubject(motionReach(model)?.room ?? model);
    view.reset();
    const issues: string[] = [];
    const contacts = (actor.iks ?? [])
      .filter((ik) => ik.locks.length)
      .map(({ end, slip, locks }) => {
        const bone = actor.bones[end]?.name ?? String(end);
        if (slip > maxSlip) issues.push(bone + " IK slip exceeds " + maxSlip);
        return { bone, slip, locks };
      });
    const samples = times.map((time) => {
      poseModel(model, time);
      view.setTime(time);
      model.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      const face = new Vector3(0.065, 0.06, 0)
        .multiplyScalar(height)
        .applyMatrix4(head.matrixWorld);
      const forward = new Vector3(1, 0, 0).transformDirection(head.matrixWorld);
      const toEye = camera.position.clone().sub(face);
      const turn = (forward.angleTo(toEye) * 180) / Math.PI;
      const p = face.project(camera);
      const inFrame = [p.x, p.y, p.z].every((n) => Math.abs(n) <= 1);
      if (!inFrame) issues.push(time + "s face center outside frame");
      if (turn > maxTurn)
        issues.push(time + "s head turn exceeds " + maxTurn + " degrees");
      return {
        time,
        inFrame,
        center: [(p.x + 1) / 2, (1 - p.y) / 2],
        headAngleDegrees: turn,
      };
    });
    return {
      ok: !issues.length,
      subject: values.subject,
      aspect,
      duration,
      contacts,
      samples,
      issues,
      limitations:
        "Estimated face center and head angle only. Does not test occlusion, pupils or collisions. IK slip is measured at solver samples in rig units.",
    };
  } finally {
    disposeObject3D(model);
  }
}
