export * from "./core/index";

// Two generators of plain `.shape` source (ASSEMBLY.md): parts that fly apart
// and come back as `animate` blocks, and the `camera` block that cuts from
// one subject to another framed alike.
export {
  explodedView,
  matchCut,
  AssemblyError,
  MAX_ASSEMBLY_PARTS,
  MAX_ASSEMBLY_KEYS,
  MAX_ASSEMBLY_EXTENT,
} from "./movie/assembly";
export type {
  AssemblyPoint,
  AssemblyEase,
  AssemblyPart,
  ExplodedViewOptions,
  ExplodedPart,
  ExplodedView,
  MatchCutSubject,
  MatchCutCamera,
  MatchCutOptions,
  MatchCut,
} from "./movie/assembly";
