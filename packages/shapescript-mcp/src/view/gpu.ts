import type { InstancedMesh, Object3D, PerspectiveCamera } from "three";
import { LiveWebGpuTimer, type WebGpuTiming } from "./liveWebGpuTimer";
type Stage = {
  timing?: WebGpuTiming;
  ready?(): Promise<void>;
  present(
    time: number,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    mode: string,
    previousTime?: number,
    lodHeight?: number,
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

// Check the generated instances, including inactive LODs. Searching the
// source would also match unused shader definitions and miss imported parts.
// These are the same shader key tags used for the WGSL geometry path.
export function hasLayeredMaterial(model: Object3D): boolean {
  let found = false;
  model.traverse((node) => {
    const mesh = node as InstancedMesh;
    if (found || !mesh.isInstancedMesh) return;
    for (const material of [mesh.material].flat()) {
      const key = material.customProgramCacheKey();
      if (
        key.startsWith("shapescript-glsl-") &&
        /:(?:shell|strands)(?:$|:)/.test(key)
      ) {
        found = true;
        break;
      }
    }
  });
  return found;
}

// A missing API is a property of this browsing context. Do not infer a GPU
// driver or scene failure until an adapter was actually requested.
export function gpuUnavailable(
  blocked: string | undefined,
  secure: boolean,
  exposed: boolean,
  embedded: boolean,
) {
  if (blocked) return blocked + " requires WebGL";
  if (!secure) return "WebGPU needs a secure context. Open the HTTPS page.";
  if (!exposed)
    return embedded
      ? "WebGPU API missing in this view. Open in a browser."
      : "WebGPU API missing. Try a WebGPU-enabled browser.";
  return undefined;
}

export function gpuFailure(
  phase: "load" | "start" | "draw" | "device",
  error: unknown,
) {
  const detail = error instanceof Error ? error.message : String(error);
  if (phase === "load") return "WebGPU module failed to load. " + detail;
  if (phase === "start" && detail === "No WebGPU adapter")
    return "No WebGPU adapter. Check hardware acceleration.";
  if (phase === "start") return "WebGPU startup failed. " + detail;
  if (phase === "device") return "WebGPU device error. " + detail;
  return "WebGPU draw failed. " + detail;
}

export function gpuSwitch(
  holder: HTMLElement,
  gl: HTMLCanvasElement,
  redraw: () => void,
  script: string,
  options: object,
  blocked: string | undefined,
  updateStream: () => void,
  preferGPU = false,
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
  let warmup: "cold" | "pending" | "ready" = "cold";
  const unavailable = gpuUnavailable(
    blocked,
    window.isSecureContext,
    typeof navigator.gpu?.requestAdapter === "function",
    window.self !== window.top,
  );
  const reset = (why = unavailable ?? "") => {
    generation++;
    timer?.reset();
    timer = undefined;
    gpuMs = undefined;
    canvas.remove();
    gl.style.opacity = "";
    const old = active;
    active = undefined;
    button.disabled = !!unavailable;
    button.textContent = why
      ? "WebGL · " + why.slice(0, 65)
      : "WebGL → WebGPU β";
    button.title = why;
    old?.dispose();
  };
  reset();
  button.onclick = async () => {
    if (unavailable) return;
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
    let phase: "load" | "start" = "load";
    try {
      const mod: Module = await import(/* @vite-ignore */ previewUrl);
      if (token !== generation) return;
      phase = "start";
      const next = await mod.preview(
        script,
        options,
        canvas,
        gl.width,
        gl.height,
        (detail) => fail(gpuFailure("device", detail)),
      );
      if (token !== generation) {
        next.dispose();
        return;
      }
      warmup = next.ready ? "cold" : "ready";
      active = next;
      timer = new LiveWebGpuTimer(next.timing);
      redraw();
    } catch (e) {
      fail(gpuFailure(phase, e));
    }
  };
  // Keep the first WebGL frame visible until the GPU queue completes.
  if (preferGPU && !unavailable) button.click();
  return {
    timeMs: () => gpuMs,
    draw(
      time: number,
      eye: PerspectiveCamera,
      mode: string,
      previousTime?: number,
      measure = false,
      lodHeight = gl.height,
    ) {
      const stage = active;
      if (!stage || !timer) return false;
      if (warmup === "pending") return false;
      try {
        updateStream();
        gpuMs = timer.draw(measure, () =>
          stage.present(
            time,
            eye,
            gl.width,
            gl.height,
            mode,
            previousTime,
            lodHeight,
          ),
        );
        const missing = stage.fallbackReason();
        if (missing) {
          reset(missing);
          return false;
        }
        // Submission can precede the first completed GPU frame by seconds.
        // Keep WebGL visible and redraw even when paused. Ignore stale queues.
        if (warmup === "cold" && stage.ready) {
          warmup = "pending";
          stage.ready().then(
            () => {
              if (stage !== active) return;
              warmup = "ready";
              redraw();
            },
            (error) => {
              if (stage !== active) return;
              reset(gpuFailure("draw", error));
              redraw();
            },
          );
          return false;
        }
        if (!canvas.isConnected) {
          button.disabled = false;
          const warnings = stage.gaps();
          button.before(canvas);
          gl.style.opacity = "0";
          button.textContent =
            "WebGPU β" + (warnings.length ? " ⚠" : "") + " → WebGL";
          button.title = warnings.join("\n");
        }
        return true;
      } catch (e) {
        reset(gpuFailure("draw", e));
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
