import { it } from "node:test";
import assert from "node:assert/strict";
import { boundedDevice } from "./budget.mjs";
it("bounds resource allocation before invoking the device and tracks host uploads", () => {
  let calls = 0;
  const device = {
    limits: {
      maxBufferSize: 128,
      maxStorageBufferBindingSize: 64,
      maxTextureDimension3D: 8,
      maxTextureDimension2D: 16,
    },
    createBuffer() {
      calls++;
    },
    createTexture() {
      calls++;
    },
    queue: {
      submit() {},
      writeBuffer() {
        calls++;
      },
    },
  };
  const { local, stats } = boundedDevice(device, 160, 128);
  local.createBuffer({ size: 32, usage: 0 });
  local.queue.writeBuffer({}, 0, new Float32Array(4));
  assert.equal(stats.uploadBytes, 16);
  const tex = { size: [2, 2, 4], dimension: "3d", format: "rgba16float" };
  assert.throws(
    () => local.createTexture({ ...tex, size: [2, 2, 9] }),
    /adapter/,
  );
  assert.throws(
    () => local.createTexture({ ...tex, mipLevelCount: 3 }),
    /layout/,
  );
  assert.throws(() => local.createBuffer({ size: 80, usage: 128 }), /adapter/);
  assert.throws(() => local.createBuffer({ size: 256 }), /adapter/);
  local.createTexture(tex);
  assert.throws(() => local.createBuffer({ size: 4 }), /budget/);
  assert.equal(stats.bufferBytes + stats.textureBytes, 160);
  assert.equal(calls, 3);
});
