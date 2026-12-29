import { Matrix4 } from "three";
import {
  ivec2,
  mix,
  screenCoordinate,
  textureLoad,
  uniform,
  vec4,
} from "three/tsl";

// The lens pipeline is recreated on resize, so the two buffers and the
// projection offsets always use the current framebuffer size.
export function temporalPass(input, source, strength, target, pass) {
  const { width, height } = input;
  let read = target(width, height);
  let write = target(width, height);
  const feedback = uniform(0);
  const p = ivec2(screenCoordinate);
  const current = textureLoad(input.texture, p);
  const history = textureLoad(read.texture, p);
  // The first live frame binds the current input to both slots. Keep
  // separate uniforms so subsequent draws can read the previous result.
  history.mergeable = false;
  let lo = current.rgb,
    hi = current.rgb;
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      if (!x && !y) continue;
      const q = p
        .add(ivec2(x, y))
        .clamp(ivec2(0), ivec2(width - 1, height - 1));
      const sample = textureLoad(input.texture, q).rgb;
      lo = lo.min(sample);
      hi = hi.max(sample);
    }
  }
  const colour = mix(current.rgb, history.rgb.clamp(lo, hi), feedback);
  const resolve = pass(write, vec4(colour, current.a), null);
  const view = new Matrix4(),
    projection = new Matrix4(),
    inverse = new Matrix4();
  let lastTime = NaN,
    phase = 0;
  return {
    begin(camera, time, previousTime) {
      camera.updateWorldMatrix(true, false);
      const valid =
        previousTime === lastTime &&
        time > lastTime &&
        time - lastTime <= 0.15 &&
        view.equals(camera.matrixWorld) &&
        projection.equals(camera.projectionMatrix);
      lastTime = NaN;
      resolve.enabled = previousTime !== undefined && time > previousTime;
      resolve.dest = write;
      source.value = resolve.enabled ? write.texture : input.texture;
      history.value = valid ? read.texture : input.texture;
      feedback.value = valid ? strength : 0;
      view.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      inverse.copy(camera.projectionMatrixInverse);
      if (!valid) {
        phase = 0;
        return;
      }
      const p = camera.projectionMatrix.elements;
      const offset = camera.isPerspectiveCamera ? 8 : 12;
      p[offset] += (phase === 0 || phase === 3 ? -0.5 : 0.5) / width;
      p[offset + 1] += (phase < 2 ? -0.5 : 0.5) / height;
      phase = (phase + 1) % 4;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
    commit(time) {
      if (!resolve.enabled) return;
      [read, write] = [write, read];
      lastTime = time;
    },
    restore(camera) {
      camera.projectionMatrix.copy(projection);
      camera.projectionMatrixInverse.copy(inverse);
    },
  };
}
