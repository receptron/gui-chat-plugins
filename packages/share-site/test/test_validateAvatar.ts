// What the site takes as an avatar, and each way an upload is turned away.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateAvatar } from "../src/validateAvatar";
import { avatarBytes, validAvatarBytes, type Gltf } from "./fixtureAvatar";

type Change = Parameters<typeof avatarBytes>[0];

const refuses = (bytes: Uint8Array, why: RegExp) =>
  assert.throws(() => validateAvatar(bytes), why);

const cases: [name: string, why: RegExp, change: Change][] = [
  [
    "an external buffer",
    /outside the file/,
    (g) => (g.buffers[0].uri = "https://example.com/a.bin"),
  ],
  [
    "an external image",
    /outside the file/,
    (g) => (g.images[0] = { uri: "https://example.com/a.png" }),
  ],
  [
    "compression",
    /not supported/,
    (g) =>
      (g.meshes[0].primitives[0].extensions = {
        KHR_draco_mesh_compression: {},
      }),
  ],
  [
    "an unknown required extension",
    /unsupported extension/,
    (g) => (g.extensionsRequired = ["X_other"]),
  ],
  [
    "VRM 0",
    /not a VRM 1.0/,
    (g) => {
      g.extensionsUsed = ["VRM"];
      g.extensions = { VRM: {} };
    },
  ],
  [
    "a missing bone",
    /missing humanoid bone head/,
    (g) => delete g.extensions.VRMC_vrm.humanoid.humanBones.head,
  ],
  [
    "a bone on no node",
    /bone node/,
    (g) => (g.extensions.VRMC_vrm.humanoid.humanBones.head.node = 99),
  ],
  [
    "two bones on one node",
    /two humanoid bones/,
    (g) => (g.extensions.VRMC_vrm.humanoid.humanBones.head.node = 1),
  ],
  // (Nodes 16 and 17, each the other's child and reached from no root.)
  [
    "a cycle",
    /cycle/,
    (g) => g.nodes.push({ children: [17] }, { children: [16] }),
  ],
  ["two parents", /two parents/, (g) => (g.nodes[4].children = [3])],
  [
    "a deep hierarchy",
    /too deep/,
    (g) => {
      for (let i = 0; i < 200; i++) {
        g.nodes.push({});
        const last = g.nodes.length - 1;
        if (i) g.nodes[last - 1].children = [last];
      }
      g.nodes[0].children = [16];
    },
  ],
  ["no geometry", /no geometry/, (g) => delete g.nodes[0].mesh],
  [
    "a bufferView past the buffer",
    /past the buffer/,
    (g) => (g.bufferViews[2].byteLength = g.buffers[0].byteLength),
  ],
  [
    "an accessor past its view",
    /past its bufferView/,
    (g) => (g.accessors[0].count = 4),
  ],
  ["a vertex index out of range", /out of range/, (_g, bin) => (bin[36] = 9)],
  [
    "accessors of nothing that come to too much",
    /too much data/,
    (g) => {
      for (let i = 0; i < 9; i++)
        g.accessors.push({
          componentType: 5126,
          count: 4_000_000,
          type: "VEC3",
        });
    },
  ],
  [
    "a sparse index past the accessor",
    /bad sparse index/,
    (g, bin) => {
      bin[36] = 3;
      delete g.meshes[0].primitives[0].indices;
      g.accessors[0].sparse = {
        count: 1,
        indices: { bufferView: 1, componentType: 5123 },
        values: { bufferView: 0 },
      };
    },
  ],
  [
    "a picture that is not what it says",
    /JPEG/,
    (g) => (g.images[0].mimeType = "image/jpeg"),
  ],
  [
    "a huge picture",
    /dimensions/,
    // (The width, 16 bytes into the PNG.)
    (_g, bin) => new DataView(bin.buffer).setUint32(44 + 16, 100_000),
  ],
];

describe("validateAvatar", () => {
  it("takes a whole avatar, wherever it lies in its memory", () => {
    const bytes = validAvatarBytes();
    validateAvatar(bytes);
    const held = new Uint8Array(bytes.length + 3);
    held.set(bytes, 3);
    validateAvatar(held.subarray(3));
  });

  it("takes a JPEG and a sparse morph target", () => {
    validateAvatar(
      avatarBytes((g: Gltf, bin) => {
        // SOI, a 1×1 frame, a scan, EOI: over the PNG.
        const jpeg = [
          0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 1, 0, 1, 1, 1, 0x11, 0, 0xff,
          0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0, 0xff, 0xd9,
        ];
        bin.set(jpeg, 44);
        g.bufferViews[2].byteLength = jpeg.length;
        g.images[0].mimeType = "image/jpeg";
        g.accessors.push({
          componentType: 5126,
          count: 3,
          type: "VEC3",
          sparse: {
            count: 1,
            indices: { bufferView: 1, componentType: 5123 },
            values: { bufferView: 0 },
          },
        });
        g.meshes[0].primitives[0].targets = [{ POSITION: 2 }];
      }),
    );
  });

  for (const [name, why, change] of cases)
    it(`refuses ${name}`, () => refuses(avatarBytes(change), why));

  it("refuses bad framing", () => {
    const set = (offset: number, value: number) => {
      const bytes = validAvatarBytes();
      new DataView(bytes.buffer).setUint32(offset, value, true);
      return bytes;
    };
    refuses(new Uint8Array(8), /not a GLB/);
    refuses(set(0, 0), /not a GLB/);
    refuses(set(4, 1), /not glTF 2/);
    refuses(set(8, 4), /file length/);
    refuses(set(12, 0xfffffffc), /past the file/);
    refuses(set(16, 0), /unexpected chunk/);
    refuses(validAvatarBytes().subarray(0, -4), /file length/);
    refuses(new Uint8Array(48 * 1024 * 1024 + 1), /48 MiB/);
  });
});
