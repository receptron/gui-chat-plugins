// The three Yui study plates are optional build inputs. Sample in their
// native 1536 x 1024 coordinate system. No image planes are added to the rig.
import * as T from "three";
async function plate(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, 384, 256);
  const pixels = ctx.getImageData(0, 0, 384, 256).data;
  return (x, y, channel = 0) =>
    pixels[4 * (Math.floor(y / 4) * 384 + Math.floor(x / 4)) + channel] / 255;
}
export async function optics(images) {
  if (!images) return null;
  const [eye, lashes, skin] = await Promise.all(images.map(plate));
  // Fit the root band to the maximum opacity in each strip, then use
  // the upper envelope to drive individual tapered 3D lash lengths.
  const fringe = Array.from({ length: 34 }, (_, i) => {
    const x = 420 + (770 * i) / 33;
    let root = 0,
      peak = 0;
    for (let y = 260; y < 560; y += 4) {
      const a = lashes(x, y, 3);
      if (a > peak) {
        root = y;
        peak = a;
      }
    }
    let reach = 0;
    for (let j = 4; j <= 108; j += 4)
      if (lashes(x, root - j, 3) > 0.12) reach = j;
    return {
      u: 0.19 + (0.79 * i) / 33,
      length: 1.2 + reach * 0.024,
      thickness: 0.09 + 0.18 * peak,
    };
  });
  return {
    fringe,
    iris(x, y) {
      // Mirror only the upper-right studio glints out of the pigment lookup.
      // The corneal highlight is evaluated separately for the current view.
      const u = 758 + 39 * (y > 0 ? -Math.abs(x) : x),
        v = 513 - 40 * y;
      return new T.Color(
        eye(u, v),
        eye(u, v, 1),
        eye(u, v, 2),
      ).convertSRGBToLinear();
    },
    lid(u, t, upper) {
      const x = 390 + 710 * u;
      const y = upper
        ? 602 - 106 * u - 164 * Math.sin(Math.PI * u) - 40 - 65 * t
        : 657 - 154 * u + 94 * Math.sin(Math.PI * u) + 45 + 75 * t;
      return new T.Color(
        skin(x, y),
        skin(x, y, 1),
        skin(x, y, 2),
      ).convertSRGBToLinear();
    },
  };
}
