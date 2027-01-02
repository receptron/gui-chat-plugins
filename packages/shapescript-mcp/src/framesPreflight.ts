// What `render_frames` does before a renderer is asked, and what it says when
// the renderer could not draw (RENDER-PREFLIGHT.md).
//
// The renderer builds the scene itself, with the same engine. So a script
// with no pictures and no uploaded model is only read here (parsed, and its
// font pages loaded), not built a second time: nothing of a built scene is in
// the job. Nothing here needs Node or a DOM.
import {
  diagnosticOf,
  parseShapeScript,
  type ShapeScriptDiagnostic,
} from "@gui-chat-plugin/shapescript";
import { loadFonts, type Faces, type FontFetch } from "./fonts";
import { MAP_BYTES, MOST_VIEW_TEXTURE_BYTES } from "./textures";

/** Whether a call's scene can go to the renderer unbuilt: with no pictures
 *  (the deployment's or the call's) the job's `textures` are `{}` whatever
 *  the script says, and with no uploaded model there is none to find unused.
 *  Otherwise the scene is built here first, as before. */
export const readAlone = (assets: object, glb: unknown): boolean =>
  !glb && Object.keys(assets).length === 0;

/**
 * A script read for the renderer without being built: its syntax, and the
 * faces of its lettering. What the engine refuses on building (a name not
 * defined, a limit) is the renderer's to meet and to say (422, a
 * `ScriptRejectedError`): it is never built here to ask.
 */
export async function readForRenderer(
  script: string,
  fontFetch?: FontFetch,
  authoring = false,
): Promise<
  { ok: true; fonts: Faces } | { ok: false; error: ShapeScriptDiagnostic }
> {
  try {
    parseShapeScript(script, { authoring });
    return { ok: true, fonts: await loadFonts(script, fontFetch) };
  } catch (cause) {
    return {
      ok: false,
      error: diagnosticOf(cause, "EVALUATION_ERROR", script),
    };
  }
}

/** The renderer's own bounds on a job (scripts/renderService.ts, `jobIn` and
 *  `MOST_JOB_BYTES`): change both together. */
export const MOST_JOB_FACES = 6;
export const MOST_OUTLINE_LENGTH = 65536;
export const MOST_GLB_BASE64 = 16_000_000;
export const mostJobBytes = (mostScriptBytes: number): number =>
  mostScriptBytes * 2 +
  Math.ceil((MAP_BYTES + MOST_VIEW_TEXTURE_BYTES) / 3) * 4 +
  64 * 1024;

const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(1);

/**
 * Why the renderer would refuse this job unread (its 400 and 413 say only
 * "not a valid job" and "too large"), or nothing where it would take it.
 * Sizes are counted without writing the job out. Each picture is bounded
 * where it is read; a model file and the pictures together are counted here,
 * since the renderer's bound on a job has room for the pictures alone.
 */
export function jobRefusal(
  job: {
    script: string;
    fonts?: Faces;
    glb?: string;
    textures?: Readonly<Record<string, { rgba?: string } | null>>;
  },
  mostBytes: number,
): string | undefined {
  if (job.glb !== undefined && job.glb.length > MOST_GLB_BASE64)
    return `the uploaded model is too large to draw frames of (${megabytes((job.glb.length / 4) * 3)} MB; the renderer takes ${megabytes((MOST_GLB_BASE64 / 4) * 3)} MB). The script is not at fault: ask the user for a smaller GLB or terrain ZIP`;
  const faces = Object.entries(job.fonts ?? {});
  if (faces.length > MOST_JOB_FACES)
    return `the lettering uses ${faces.length} font faces and the renderer takes ${MOST_JOB_FACES}: use fewer families or weights`;
  let lettering = 0;
  for (const [name, face] of faces)
    for (const [char, glyph] of Object.entries(face)) {
      const outline = glyph.o ?? "";
      if (outline.length >= MOST_OUTLINE_LENGTH)
        return `the outline of "${char}" in ${name} is longer than the renderer takes: write that character in another font, or leave it out`;
      // (As JSON: the character, `ha`, and what stands around them.)
      lettering += outline.length + 40;
    }
  const bytes =
    new TextEncoder().encode(JSON.stringify(job.script)).length + lettering;
  // What the script says and is lettered with, past the bound by itself: as
  // it always was said.
  if (bytes > mostBytes)
    return `the script and the outlines of its lettering are about ${megabytes(bytes)} MB, and the renderer takes a job of ${megabytes(mostBytes)} MB: use fewer different characters, or one font family and weight`;
  // The files, as they are in the job: base64, with what stands around
  // each. (A name with no picture is a few bytes, and no picture.)
  let pictures = 0;
  for (const picture of Object.values(job.textures ?? {}))
    if (picture?.rgba) pictures += picture.rgba.length;
  const files = (job.glb?.length ?? 0) + pictures;
  // The job as it is written, to the byte: everything but the three long
  // kinds of string is written out here (its times, its size, every name,
  // the faces), and each of those is added once by its length. (Base64 is
  // one byte a character; the script's is its JSON without the two quotes
  // the empty one already has.)
  const encoder = new TextEncoder();
  const rest = encoder.encode(
    JSON.stringify({
      ...job,
      script: "",
      ...(job.glb === undefined ? {} : { glb: "" }),
      ...(job.textures
        ? {
            textures: Object.fromEntries(
              Object.entries(job.textures).map(([name, picture]) => [
                name,
                picture && { ...picture, rgba: "" },
              ]),
            ),
          }
        : {}),
    }),
  ).length;
  const written =
    rest + encoder.encode(JSON.stringify(job.script)).length - 2 + files;
  if (written <= mostBytes) return undefined;
  const what =
    job.glb === undefined
      ? "the pictures are"
      : pictures > 0
        ? "the model file (a GLB or a terrain ZIP, a part's included) and the pictures are"
        : "the model file (a GLB or a terrain ZIP, a part's included) is";
  const sent = `${what} about ${megabytes(files)} MB as sent`;
  const most = `the renderer takes a job of ${megabytes(mostBytes)} MB`;
  // The files alone past the bound: nothing of the script's would help.
  if (written - bytes > mostBytes)
    return `${sent}, and ${most}. The script is not at fault, and each file is one the View draws: frames of this scene cannot be drawn with them together, so say so and go by the View`;
  // They fit, and what is sent beside them does not: said of what can be
  // made less, the lettering where there is any.
  return lettering > 0
    ? `the script and the outlines of its lettering are about ${megabytes(bytes)} MB, ${sent}, and ${most}: use fewer different characters, or one font family and weight`
    : `the script is about ${megabytes(bytes)} MB, ${sent}, and ${most}: frames of this scene are drawn only with a shorter script or smaller files. The script is not shown to be wrong`;
}

/**
 * What a renderer's failure is, as far as it can be told here:
 * - `refused`: it would not read the job (400, 413). Not the script's meaning.
 * - `late`: it ran out of time. Nothing is known of the script.
 * - `unreachable`: it was not reached, or its answer was not one.
 * - `failed`: it began and failed, and does not say why (the service answers
 *   500 "render failed" for a job past its time and for a browser that
 *   ended alike, and an older service, from before its 422, for a script
 *   the engine refuses too). Only this one may be the script's fault.
 *   Nothing is built here to ask (`failedUnexplained`).
 *
 * A script the renderer's engine refused is none of these: it comes as a
 * `ScriptRejectedError` (./animation) with the engine's diagnostic.
 */
export type RendererFailure = {
  kind: "refused" | "late" | "unreachable" | "failed";
  /** What happened and what to do, for an assistant. */
  words: string;
};

const LIGHTER =
  "A lighter call may be drawn: fewer times, or a smaller width and height";

export function rendererFailure(cause: unknown): RendererFailure {
  const said = (cause instanceof Error ? cause.message : String(cause)).slice(
    0,
    200,
  );
  const status = /^the animation service answered (\d{3})$/.exec(said)?.[1];
  if (status === "400")
    return {
      kind: "refused",
      words:
        "the renderer did not accept the job (it answered 400, not a valid job). It reads a job's fields and not the script's meaning, so this server and its renderer disagree about what a job may carry: the script is not shown to be wrong, and the same call will be refused again. Tell the user frames cannot be drawn of this scene for now",
    };
  if (status === "413")
    return {
      kind: "refused",
      words:
        "the job is larger than the renderer takes (it answered 413). The script is not shown to be wrong: send smaller pictures or a smaller model, or use fewer different characters of lettering",
    };
  if (/did not answer in \d+ s|took more than \d+ s|timed out/.test(said))
    return {
      kind: "late",
      words: `the renderer ran out of time (${said}). Nothing was learnt about the script. ${LIGHTER}; or make the same call again later`,
    };
  if (
    status
      ? status !== "500"
      : /answered with something else|answered more than is read|no frames came back/.test(
          said,
        )
  )
    return {
      kind: "unreachable",
      words: `the renderer could not be used (${said}). Nothing was drawn and nothing was learnt about the script: make the same call again later, unchanged`,
    };
  return { kind: "failed", words: `the renderer failed (${said})` };
}

/** What is said of a `failed` render: the renderer gave no reason, none is
 *  made up, and the scene is not built here to look for one (a scene a
 *  browser could not draw may be more than this server has room for). Where
 *  the script may be at fault, it can be asked on the user's own machine. */
export const failedUnexplained = (
  failure: RendererFailure,
  check: string,
  script: string,
): string =>
  `${failure.words}. The renderer gave no reason, so nothing was learnt about the script: it may be the script (something the engine refuses on building), the time the scene takes, or the renderer itself. ${LIGHTER}; or make the same call again once${/\bvrm\b/.test(script) ? ". (An avatar's or a motion's file that the renderer could not load fails this way too.)" : ""}. To learn whether the script is at fault without this server, use the mulmo3d CLI where the user has it: \`mulmo3d check scene.shape --json\` says what the engine refuses and where, and \`mulmo3d render scene.shape --time 1 -o frame.png\` draws a frame on their machine. If it fails again and nothing is found, tell the user the frames could not be drawn: do not rewrite a script that ${check} accepts on account of this`;
