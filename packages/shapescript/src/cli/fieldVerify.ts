import {
  generatorInputs,
  checkGeneratorOverride,
} from "../shapescript/generator";
import { Box3 } from "three";
import { parseShapeScript } from "../shapescript/parser";
import { animationOf } from "../shapescript/pose";
import { disposeObject3D } from "../shapescript/dispose";
import { buildScene } from "./check";
import { identifier } from "./fieldScatter";

export function readGenerator(source: string) {
  const nodes = parseShapeScript(source);
  const def = nodes[0];
  if (
    nodes.length !== 1 ||
    def?.type !== "define" ||
    def.part !== "export" ||
    !def.generator
  )
    throw Error("Expected a single export define NAME generator block");
  const inputs = generatorInputs(def);
  const name = identifier(def.name);
  const unit = inputs.find((o) => o.name === "unit");
  if (unit && unit.default !== "m") throw Error(name + ' requires unit "m"');
  for (const key of ["width", "depth", "floors", "storey", "paint"]) {
    if (!inputs.some((o) => o.name === key))
      throw Error(name + " needs option " + key);
    checkGeneratorOverride(name, inputs, key, key === "paint" ? [0, 0, 0] : 1);
  }
  return {
    name,
    check(supplied: Record<string, number>) {
      for (const [key, value] of Object.entries(supplied)) {
        if (!inputs.some((o) => o.name === key))
          throw Error("Unknown " + name + " option " + key);
        checkGeneratorOverride(name, inputs, key, value);
      }
    },
  };
}

type Lot = {
  id: string;
  x: number;
  z: number;
  width: number;
  height: number;
  depth: number;
};

// Build the emitted source once so seeded choices and transforms are identical
// to the final scene. Each generator call contributes one top-level group.
export function verifyLots(source: string, lots: readonly Lot[]) {
  const scene = buildScene(source);
  try {
    if (animationOf(scene)?.duration)
      throw Error("Only static generator bounds can be verified");
    if (scene.children.length !== lots.length)
      throw Error("Expected one generated group for each lot");
    scene.updateMatrixWorld(true);
    return lots.map((lot, i) => {
      const child = scene.children[i];
      if (!child) throw Error("Missing geometry for " + lot.id);
      const bounds = new Box3().setFromObject(child, true);
      const actual = { min: bounds.min.toArray(), max: bounds.max.toArray() };
      if (
        bounds.isEmpty() ||
        ![...actual.min, ...actual.max].every(Number.isFinite)
      )
        throw Error("Empty or non-finite geometry for " + lot.id);
      for (const axis of ["x", "y", "z"] as const) {
        const center = axis === "y" ? lot.height / 2 : lot[axis];
        const width =
          axis === "x" ? lot.width : axis === "z" ? lot.depth : lot.height;
        const lo = center - width / 2,
          hi = center + width / 2;
        // Float32 mesh buffers can round a boundary vertex by a few ulps.
        const tolerance = Math.max(1e-6, width * 2e-7);
        if (
          bounds.min[axis] < lo - tolerance ||
          bounds.max[axis] > hi + tolerance
        )
          throw Error(
            lot.id +
              " exceeds " +
              axis +
              " envelope [" +
              lo +
              ", " +
              hi +
              "] with [" +
              bounds.min[axis] +
              ", " +
              bounds.max[axis] +
              "]",
          );
      }
      return actual;
    });
  } finally {
    disposeObject3D(scene);
  }
}
