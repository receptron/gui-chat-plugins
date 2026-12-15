// The captions of a model that speaks (a script's `dialogue`), as a WebVTT
// file a video player shows under a movie made of the model: one cue a line,
// its speaker as the cue's voice, over one round of the motion. Text only:
// no model file holds captions or sound. Browser-safe like the other
// exporters.
import { dialogueVtt } from "../shapescript/dialogue";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { exportShapeScript, type ExportOptions } from "./model";

export { VTT_EXTENSION, VTT_MIME_TYPE } from "../shapescript/dialogue";

/** The captions of a ShapeScript source, as a WebVTT file's bytes (UTF-8).
 *  Throws for a script whose model says nothing (no `dialogue`, or one whose
 *  model does not move). */
export function shapeScriptToVtt(
  script: string,
  options: ExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  return exportShapeScript(
    script,
    async (model) => {
      const dialogue = sceneInfoOf(model).dialogue;
      if (!dialogue)
        throw new Error("this model says nothing: it has no `dialogue` lines");
      return new TextEncoder().encode(
        dialogueVtt(dialogue),
      ) as Uint8Array<ArrayBuffer>;
    },
    options,
  );
}
