// Account for the fixed resources of a single experiment. The host owns
// the canvas and query/readback targets. Count allocations cumulatively
// so the estimate remains conservative even if destruction is deferred.
export function boundedDevice(
  device,
  limit = 32 * 1024 * 1024,
  storage = GPUBufferUsage.STORAGE,
) {
  const stats = { limit, bufferBytes: 0, textureBytes: 0, uploadBytes: 0 };
  const reserve = (key, size) => {
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size + stats.bufferBytes + stats.textureBytes > limit
    )
      throw Error("Experiment exceeds its local resource budget");
    stats[key] += size;
  };
  function createBuffer(desc) {
    if (
      desc.size > device.limits.maxBufferSize ||
      (desc.usage & storage &&
        desc.size > device.limits.maxStorageBufferBindingSize)
    )
      throw Error("Buffer exceeds adapter limits");
    reserve("bufferBytes", desc.size);
    return device.createBuffer(desc);
  }
  function createTexture(desc) {
    const [w, h, d = 1] = desc.size;
    const max =
      desc.dimension === "3d"
        ? device.limits.maxTextureDimension3D
        : device.limits.maxTextureDimension2D;
    if (Math.max(w, h, d) > max) throw Error("Texture exceeds adapter limits");
    const stride = { rgba16float: 8, depth24plus: 4 }[desc.format];
    if (
      !stride ||
      (desc.mipLevelCount ?? 1) !== 1 ||
      (desc.sampleCount ?? 1) !== 1
    )
      throw Error("Unsupported lab texture layout");
    reserve("textureBytes", w * h * d * stride);
    return device.createTexture(desc);
  }
  const queue = Object.freeze({
    submit: device.queue.submit.bind(device.queue),
    writeBuffer(buffer, offset, data) {
      stats.uploadBytes += data.byteLength;
      device.queue.writeBuffer(buffer, offset, data);
    },
  });
  const local = new Proxy(device, {
    get(target, key) {
      if (key === "queue") return queue;
      if (key === "createTexture") return createTexture;
      if (key === "createBuffer") return createBuffer;
      const value = target[key];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { local, stats };
}
