// What a built model is, so the agent can check it against what it meant: how
// big it is, how much is drawn, and what each CSG block did. A boolean that
// removes nothing, or everything, is not an error to the engine, and a script
// that draws nothing is a valid script; both come back as a success, and
// without this the agent reports a model the user is not looking at.
//
// It is read off the converted scene, so the tool (on the server, where the
// script is validated) and the View (in the page, where it is drawn, and
// redrawn after an edit) compute the same report from the same code.

import * as THREE from "three";
import { sceneInfoOf, type CsgBlockRecord } from "./toThreeJS";

export interface ShapeReport {
  /** Bounding box of everything drawn, in ShapeScript units: width (X),
   *  height (Y), depth (Z). Null when nothing is drawn. */
  size: [number, number, number] | null;
  particlesOnly?: true;
  /** Meshes drawn. A CSG block is one, however many shapes went into it. */
  meshes: number;
  /** Bare paths and text outlines, which draw as lines. */
  paths: number;
  triangles: number;
  /** What each CSG block did, in the order the blocks were first evaluated. */
  csg: CsgBlockRecord[];
  /** What the agent should correct or tell the user about, each with what to
   *  do. Not the commands the viewer skipped: those are the scene's own
   *  `warnings`. */
  warnings: string[];
}

/** A block's name in a sentence: "line 4: `difference`". */
function blockName(record: CsgBlockRecord): string {
  const name = `\`${record.operation}\``;
  return record.line === undefined ? name : `line ${record.line}: ${name}`;
}

/** "in 3 of 12 runs" for a block evaluated more than once, else "". */
function inRuns(count: number, record: CsgBlockRecord): string {
  return record.runs > 1 ? ` in ${count} of ${record.runs} runs` : "";
}

const EMPTY_ADVICE: Record<CsgBlockRecord["operation"], string> = {
  difference:
    "the shapes after the first cover all of it. Make them smaller or move them",
  intersection:
    "there is no place all of its shapes share. Move them so they overlap",
  union: "its shapes have no triangles",
  xor: "its shapes fill the same space",
  stencil: "its first shape has no triangles",
};

const UNCHANGED_ADVICE: Partial<Record<CsgBlockRecord["operation"], string>> = {
  difference:
    "no shape after the first reaches into it. Move them into the first shape, or take them out of the block",
  intersection:
    "the first shape lies inside all the others. Move or shrink the others, or take the block away",
};

function csgWarnings(record: CsgBlockRecord): string[] {
  const warnings: string[] = [];
  if (record.empty > 0)
    warnings.push(
      `${blockName(record)} left nothing${inRuns(record.empty, record)}: ${EMPTY_ADVICE[record.operation]}.`,
    );
  const advice = UNCHANGED_ADVICE[record.operation];
  if (record.unchanged > 0 && advice)
    warnings.push(
      `${blockName(record)} removed nothing${inRuns(record.unchanged, record)}: ${advice}.`,
    );
  return warnings;
}

/** The report of a converted scene (`astToThreeJS`'s group). */
export function shapeReportOf(group: THREE.Object3D): ShapeReport {
  group.updateMatrixWorld(true);
  let meshes = 0;
  let paths = 0;
  let triangles = 0;
  group.traverse((object) => {
    const { geometry } = object as Partial<THREE.Mesh>;
    const count =
      geometry?.getIndex()?.count ??
      geometry?.getAttribute("position")?.count ??
      0;
    if (count === 0) return;
    // Duck-typed, as the converter does: a bundle may carry its own three.
    if ((object as THREE.Mesh).isMesh) {
      meshes++;
      const mesh = object as THREE.InstancedMesh;
      triangles +=
        Math.floor(count / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
    } else if ((object as THREE.Line).isLine) paths++;
  });
  // By vertex: a rotated shape's own box, turned, is larger than the shape.
  const box = new THREE.Box3().setFromObject(group, true);
  const extent = box.isEmpty() ? null : box.getSize(new THREE.Vector3());
  const { csg, particles } = sceneInfoOf(group);
  const warnings = csg.flatMap(csgWarnings);
  if (meshes + paths === 0 && !particles?.length)
    warnings.unshift(
      "Nothing is drawn: the script places no shape, or every block came out empty. The user sees an empty view.",
    );
  return {
    ...(!extent && particles?.length ? { particlesOnly: true as const } : {}),
    size: extent ? [extent.x, extent.y, extent.z] : null,
    meshes,
    paths,
    triangles,
    csg,
    warnings,
  };
}

/** A length or a share to three significant decimals, without trailing zeros. */
const rounded = (value: number): string =>
  Number(
    Math.abs(value) >= 1 ? value.toFixed(3) : value.toPrecision(3),
  ).toString();

/** A share as a percentage. A share too small to print is said to be small,
 *  not rounded to a "0%" that reads as nothing. */
const percent = (share: number): string =>
  share > 0 && share < 1e-5
    ? "under 0.001%"
    : `${Number((share * 100).toPrecision(3))}%`;

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** How many CSG blocks the text lists. The rest are counted, and every one
 *  that went wrong is still in the warnings. */
const MAX_CSG_LINES = 20;

function describeCsg(record: CsgBlockRecord): string {
  const head = `${blockName(record)} of ${plural(record.operands, "shape", "shapes")}`;
  if (record.runs > 1) return `${head}, run ${record.runs} times`;
  if (record.kept === undefined || record.empty > 0 || record.operands < 2)
    return head;
  if (record.unchanged > 0) return `${head} removed nothing`;
  const share = Math.min(1, Math.max(0, record.kept));
  if (record.operation === "difference")
    return `${head} removed ${percent(1 - share)} of the first`;
  if (record.operation === "intersection")
    return `${head} kept ${percent(share)} of the first`;
  return head;
}

/** One line of what is drawn: size and counts. The View shows it too. */
export function summarizeShapeReport(report: ShapeReport): string {
  if (report.particlesOnly) return "Particles only. Play the view to see them.";
  if (!report.size) return "Nothing is drawn.";
  const [x, y, z] = report.size.map(rounded);
  const drawn = [
    ...(report.meshes ? [plural(report.meshes, "mesh", "meshes")] : []),
    ...(report.paths ? [plural(report.paths, "path", "paths")] : []),
    plural(report.triangles, "triangle", "triangles"),
  ];
  return `Size ${x} x ${y} x ${z} units (x y z), ${drawn.join(", ")}.`;
}

/** The report as the sentences the agent reads: warnings first, since a
 *  warning below a list is a warning nobody acts on. */
export function describeShapeReport(report: ShapeReport): string {
  const lines: string[] = [];
  if (report.warnings.length) {
    lines.push("Warnings:");
    for (const warning of report.warnings) lines.push(`  ${warning}`);
  }
  lines.push(summarizeShapeReport(report));
  if (report.csg.length) {
    lines.push("CSG:");
    for (const record of report.csg.slice(0, MAX_CSG_LINES))
      lines.push(`  ${describeCsg(record)}`);
    if (report.csg.length > MAX_CSG_LINES)
      lines.push(`  … and ${report.csg.length - MAX_CSG_LINES} more`);
  }
  return lines.join("\n");
}
