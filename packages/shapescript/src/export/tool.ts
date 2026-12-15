// The `exportShapeScriptUsdz` TOOL: schema, description and what one call does.
//
// Like `renderShapeScript` it lives in the package so the parts a MODEL sees
// cannot drift between hosts. Unlike it, nothing here is host-shaped: reading
// a `.shape` and writing the `.usdz` both go through the generic
// gui-chat-protocol `files` capability the dispatch router already uses, so a
// host wires this tool with the SAME `{ files }` context it built for
// `executeShapeScriptDispatch` — no new file layer, no browser, no `node:*`.

import { locateShape, type ShapeScriptDispatchContext } from "../core/dispatch";
import { usdzArtifactPath } from "../core/paths";
import { DEFAULT_MAX_DURATION_MS } from "../shapescript/toThreeJS";
import { shapeScriptToUsdz } from "./usdz";
import {
  describePoseAt,
  describePoseClip,
  poseTimeOf,
  type PoseAt,
  type PoseClip,
} from "../shapescript/pose";

export const EXPORT_USDZ_TOOL_NAME = "exportShapeScriptUsdz";

/** Milliseconds a host must allow this tool before its own transport gives up.
 *  Conversion may legitimately spend its whole `DEFAULT_MAX_DURATION_MS` on a
 *  near-limit model, and serialising the result to USDZ (plus the write) comes
 *  AFTER that — a transport sized to the conversion alone aborts an export that
 *  was about to succeed, exactly as #3056 found for `renderShapeScript`. */
export const EXPORT_USDZ_TOOL_TIMEOUT_MS = DEFAULT_MAX_DURATION_MS + 30_000;

export const EXPORT_USDZ_DESCRIPTION =
  "Export a ShapeScript model to a USDZ file (Apple's AR / 3D format, openable with AR Quick Look on iPhone, iPad and Mac) and save it under artifacts/shapes/. Returns the saved path. Takes the same source as presentShapeScript: inline `script`, or `path` to a saved .shape file. A model that moves is exported as one still pose: its first, or the one at `time` seconds; with `animation: true` the file also plays its whole motion. USDZ units are metres, so a `size 1` cube becomes a one-metre object in AR — scale the model in the script if that is not what the user wants.";

export const EXPORT_USDZ_PROMPT =
  "Use exportShapeScriptUsdz when the user wants to take a 3D model out of the chat — to view it in AR, open it in a 3D app, or share the file. It saves a .usdz next to the model's .shape file and returns the path; tell the user where it is. The user can also pick USDZ from the Download menu in the model's view themselves.";

/** The tool's JSON schema, in the shape both a gui-chat-protocol `ToolDefinition`
 *  (`parameters`) and an MCP tool (`inputSchema`) take. */
export const EXPORT_USDZ_SCHEMA = {
  type: "object" as const,
  properties: {
    script: {
      type: "string",
      description:
        "ShapeScript source to export. Provide either this or `path`, not both.",
    },
    path: {
      type: "string",
      description:
        "Path to an existing .shape file to export (e.g. one presentShapeScript saved under artifacts/shapes/).",
    },
    title: {
      type: "string",
      description:
        "Name for the exported file; it is slugified into the filename. Defaults to the .shape file's own name when `path` is given.",
    },
    time: {
      type: "number",
      description:
        "Optional, for a model that moves (`animate`, `skeleton`, `rig` or `physics`): seconds into its motion to export it at, as a still model (0 to its latest key; a later time is the last pose). Leave it out for the model as built, its first pose.",
    },
    animation: {
      type: "boolean",
      description:
        "Optional, for a model that moves (`animate`, `skeleton`, `rig` or `physics`): true to write its whole motion into the file as an animation that USD viewers play. The file's own pose is still the first, or the one at `time`. Leave it out for a still model.",
    },
  },
  required: [] as string[],
};

/** What one call did: the sentence the agent reads, and the path for a host
 *  that wants to log or link it. */
export interface ExportUsdzResult {
  message: string;
  /** Workspace-relative, `artifacts/shapes/<slug>-<epoch>-<token>.usdz`. */
  filePath: string;
  bytes: number;
  /** Where the model was stood, when the call gave a `time`. */
  pose?: PoseAt;
  /** The motion the file plays, when the call asked for `animation` and the
   *  model moves: its length in seconds and how much was written. */
  animation?: { duration: number; parts: number; samples: number };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The basename of a source path without its extension — the natural title of
 *  an export made from a file the user already named. */
function stemOf(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? filePath;
  return base.replace(/\.shape$/i, "");
}

/** The source one tool call names — inline `script`, or `path` to a saved `.shape`
 *  — plus the title the call gave it or the file's stem. Shared by the export
 *  and publish tools so both accept exactly the same paths. */
export async function resolveShapeSource(
  context: ShapeScriptDispatchContext,
  args: Record<string, unknown>,
): Promise<{ script: string; title: string | undefined }> {
  const script = optionalString(args.script);
  const filePath = optionalString(args.path);
  const title = optionalString(args.title);
  if (script && filePath)
    throw new Error("Provide either `script` or `path`, not both");
  if (script) return { script, title };
  if (!filePath)
    throw new Error(
      "Provide either `script` (inline source) or `path` (an existing .shape file)",
    );
  const target = locateShape(context, filePath);
  if (!target)
    throw new Error(
      "`path` must name a .shape file, without `.` / `..` segments",
    );
  if (!(await target.files.exists(target.rel)))
    throw new Error(`No ShapeScript exists at ${filePath}`);
  return {
    script: await target.files.read(target.rel),
    title: title ?? stemOf(filePath),
  };
}

/**
 * Run one `exportShapeScriptUsdz` call. Throws on a missing / invalid source
 * and on ShapeScript errors — the host's own error path reports those to the
 * model, exactly as it does for `renderShapeScript`.
 */
export async function executeExportShapeScriptUsdz(
  context: ShapeScriptDispatchContext,
  args: Record<string, unknown>,
): Promise<ExportUsdzResult> {
  const time = poseTimeOf(args.time);
  if (args.animation !== undefined && typeof args.animation !== "boolean")
    throw new Error("`animation` must be true or false");
  const animated = args.animation === true;
  const { script, title } = await resolveShapeSource(context, args);
  let pose: PoseAt | undefined;
  let clip: PoseClip | undefined;
  // (No `time` and no `animation`, no options: the call is what it was
  // before there was either.)
  const bytes = await shapeScriptToUsdz(script, {
    ...(time === undefined
      ? {}
      : {
          time,
          onPosed: (at: PoseAt) => {
            pose = at;
          },
        }),
    ...(animated
      ? {
          animation: true,
          onClip: (sampled: PoseClip | undefined) => {
            clip = sampled;
          },
        }
      : {}),
  });
  const { relPath, filePath } = usdzArtifactPath(title);
  await context.files.artifacts.write(relPath, bytes);
  return {
    message: `Saved USDZ to ${filePath} (${bytes.byteLength} bytes). Open it with AR Quick Look or any USD viewer.${pose ? `\n${describePoseAt(pose)}` : ""}${animated ? `\n${describePoseClip(clip)}` : ""}`,
    filePath,
    bytes: bytes.byteLength,
    ...(pose ? { pose } : {}),
    ...(clip
      ? {
          animation: {
            duration: clip.duration,
            parts: clip.tracks.length,
            samples: clip.samples,
          },
        }
      : {}),
  };
}
