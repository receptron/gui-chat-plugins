// A WebGPU shadow or reflection pass can project the scene after the main
// render list is built, before its instance buffers are uploaded. Keep the
// main camera's choices and compacted buffers for the entire frame.
export function pinLodCamera(root, camera) {
  root.traverse((object) => {
    if (!object.isLOD || !object.autoUpdate) return;
    const update = object.update.bind(object);
    object.update = (eye) => {
      if (eye === camera) update(eye);
    };
  });
}
