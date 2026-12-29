import type { PerspectiveCamera } from "three";
import { LiveWebGpuTimer, type WebGpuTiming } from "./liveWebGpuTimer";
type Stage = {
  timing?: WebGpuTiming;
  present(
    time: number,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    mode: string,
    previousTime?: number,
  ): void;
  gaps(): string[];
  fallbackReason(): string | undefined;
  dispose(): void;
};
type Module = {
  preview(
    script: string,
    options: object,
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    fail: (message: string) => void,
  ): Promise<Stage>;
};
// The deployment supplies this fixed URL. Never import code named by a scene.
declare const __GPU_VIEW_URL__: string;
export const previewUrl =
  typeof __GPU_VIEW_URL__ === "string" ? __GPU_VIEW_URL__ : "";

export function gpuSwitch(
  holder: HTMLElement,
  gl: HTMLCanvasElement,
  redraw: () => void,
  script: string,
  options: object,
  blocked: string | undefined,
  updateStream: () => void,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "backend";
  button.style.cssText =
    "position:absolute;bottom:10px;right:10px;z-index:3;max-width:90%;background:#182332;color:white;border-radius:8px;padding:6px 10px;font-size:12px";
  holder.append(button);
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;pointer-events:none";
  let active: Stage | undefined,
    generation = 0;
  let timer: LiveWebGpuTimer | undefined;
  let gpuMs: number | undefined;
  const reset = (why = "") => {
    generation++;
    timer?.reset();
    timer = undefined;
    gpuMs = undefined;
    canvas.remove();
    gl.style.opacity = "";
    const old = active;
    active = undefined;
    button.disabled = false;
    button.textContent = why
      ? "WebGL · " + why.slice(0, 65)
      : "WebGL → WebGPU β";
    button.title = why;
    old?.dispose();
  };
  reset();
  if (blocked || !("gpu" in navigator)) {
    button.disabled = true;
    button.textContent = blocked
      ? "WebGL · " + blocked + " requires WebGL"
      : "WebGL · WebGPU unavailable";
  }
  button.onclick = async () => {
    if (active) {
      reset();
      redraw();
      return;
    }
    const token = ++generation;
    const fail = (why: string) => {
      if (token !== generation) return;
      reset(why);
      redraw();
    };
    button.disabled = true;
    button.textContent = "Starting WebGPU…";
    try {
      const mod: Module = await import(/* @vite-ignore */ previewUrl);
      if (token !== generation) return;
      const next = await mod.preview(
        script,
        options,
        canvas,
        gl.width,
        gl.height,
        fail,
      );
      if (token !== generation) {
        next.dispose();
        return;
      }
      active = next;
      timer = new LiveWebGpuTimer(next.timing);
      button.disabled = false;
      redraw();
    } catch (e) {
      fail(String(e));
    }
  };
  return {
    timeMs: () => gpuMs,
    draw(
      time: number,
      eye: PerspectiveCamera,
      mode: string,
      previousTime?: number,
      measure = false,
    ) {
      const stage = active;
      if (!stage || !timer) return false;
      try {
        updateStream();
        gpuMs = timer.draw(measure, () =>
          stage.present(time, eye, gl.width, gl.height, mode, previousTime),
        );
        const missing = stage.fallbackReason();
        if (missing) {
          reset(missing);
          return false;
        }
        if (!canvas.isConnected) {
          const warnings = stage.gaps();
          button.before(canvas);
          gl.style.opacity = "0";
          button.textContent =
            "WebGPU β" + (warnings.length ? " ⚠" : "") + " → WebGL";
          button.title = warnings.join("\n");
        }
        return true;
      } catch (e) {
        reset(String(e));
        return false;
      }
    },
    restore: () => reset(),
    dispose() {
      button.remove();
      reset();
    },
  };
}
