// Node has no Canvas2D. Rasterize the same shaped glyph outlines in output
// pixels, after tone mapping. Each sprite uses even-odd fill (including holes)
// and fractional horizontal coverage at four vertical subpixel positions.
import {
  OVERLAY_HEIGHT,
  overlayAnchorPoint,
  overlayFrame,
} from "../../src/shapescript/overlay";

export function overlayInk(overlays, model, camera, width, height) {
  const scale = height / OVERLAY_HEIGHT;
  const span = width / scale;
  const labels = overlays
    .filter((o) => o.image === undefined)
    .map((o) => ({
      o,
      rgb: o.color
        .clone()
        .convertLinearToSRGB()
        .toArray()
        .map((c) => 255 * c),
      sprites: o.sprites.map((s) => ({
        cx: (s.box[0] + s.box[2]) / 2,
        cy: (s.box[1] + s.box[3]) / 2,
        paths: s.shapes.map((shape) => {
          const { shape: ring, holes } = shape.extractPoints(1);
          return [ring, ...holes];
        }),
      })),
    }));
  const coverage = new Float32Array(width);
  return (pixels, time) => {
    for (const { o, rgb, sprites } of labels) {
      const anchor =
        o.anchor === undefined
          ? undefined
          : overlayAnchorPoint(model, o.anchor, camera, span);
      for (const d of overlayFrame(o, time, span, anchor)) {
        const sprite = sprites[d.sprite];
        if (!sprite || !d.sx || !d.sy || !d.opacity) continue;
        const c = Math.cos(d.rotation),
          s = Math.sin(d.rotation);
        for (const path of sprite.paths) {
          const edges = [];
          let x0 = width,
            x1 = 0,
            y0 = height,
            y1 = 0;
          for (const ring of path) {
            const points = ring.map((p) => {
              const x = (p.x - sprite.cx) * d.sx,
                y = (p.y - sprite.cy) * d.sy;
              return [
                (d.x + x * c - y * s) * scale,
                height - (d.y + x * s + y * c) * scale,
              ];
            });
            let prev = points.at(-1);
            for (const p of points) {
              x0 = Math.min(x0, p[0]);
              x1 = Math.max(x1, p[0]);
              y0 = Math.min(y0, p[1]);
              y1 = Math.max(y1, p[1]);
              if (prev[1] !== p[1]) edges.push([prev, p]);
              prev = p;
            }
          }
          const left = Math.max(0, Math.floor(x0)),
            right = Math.min(width, Math.ceil(x1));
          if (left >= right) continue;
          for (
            let y = Math.max(0, Math.floor(y0));
            y < Math.min(height, y1);
            y++
          ) {
            coverage.fill(0, left, right);
            for (let j = 0; j < 4; j++) {
              const row = y + (j + 0.5) / 4;
              const xs = [];
              for (const [a, b] of edges) {
                if (a[1] > row !== b[1] > row)
                  xs.push(
                    a[0] + ((row - a[1]) / (b[1] - a[1])) * (b[0] - a[0]),
                  );
              }
              xs.sort((a, b) => a - b);
              for (let k = 1; k < xs.length; k += 2) {
                const a = Math.max(left, xs[k - 1]),
                  b = Math.min(right, xs[k]);
                for (let x = Math.floor(a); x < b; x++)
                  coverage[x] += (Math.min(x + 1, b) - Math.max(x, a)) * 0.25;
              }
            }
            for (let x = left; x < right; x++) {
              const a = Math.min(1, coverage[x] * d.opacity);
              if (!a) continue;
              const at = 4 * (y * width + x);
              for (let i = 0; i < 3; i++)
                pixels[at + i] = Math.round(
                  pixels[at + i] * (1 - a) + a * rgb[i],
                );
            }
          }
        }
      }
    }
  };
}
