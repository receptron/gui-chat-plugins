# Foliage at four samples per pixel

From `packages/shapescript`, use an absolute path to a built CLI with Dawn
installed beside it. The WebGL control requires Puppeteer and Chrome.
Set `PUPPETEER_EXECUTABLE_PATH` if necessary.

```sh
D=$(mktemp -d)
yarn tsx scripts/experimental/verify-leaf-msaa.mjs "$CLI" "$D/report"
```

Open `report/index.html` inside that temporary directory. Point at either
image to enlarge the same crop in both renders. The third panel brightens
absolute channel differences eightfold. The JSON files use raw RGB bytes.
The experiment runs locally and leaves the original scenes untouched.

For each scene, the runner changes only the sample count. Each backend
renders 640 × 360 at 0, 1 and 0 seconds. A static pair or a changed return
frame fails the run. The edge mask includes any pixel differing from one
of its eight neighbours by at least 24 in one channel in either single-sample
image. Both sample counts use the same mask. This proxy includes internal
contrast and may miss thin blades between pixel centres.

## Local measurements

CLI 8.91.0, macOS, Chrome WebGL and Dawn on Apple Metal. The numbers
are mean absolute RGB differences out of 255. All eight reverse seeks
matched the first frame exactly.

| Scene   | Seconds | 1× full | 4× full | 4× edges | 4× elsewhere |
| ------- | ------: | ------: | ------: | -------: | -----------: |
| RiceLOD |       0 |   0.005 |   3.209 |    5.558 |        0.096 |
| RiceLOD |       1 |   0.007 |   3.115 |    5.473 |        0.103 |
| canopy  |       0 |   0.002 |   0.178 |    1.722 |        0.017 |
| canopy  |       1 |   0.002 |   0.175 |    1.748 |        0.018 |

The diagonal blade control in `blade.json` isolates constant shading.
At 4× the direct difference was 0.079. Reversing the blade angle in WebGL
and mirroring the resulting pixels horizontally reduced it to zero. This
is consistent with reflected subpixel sample patterns on this device.
Keep the requested sample count in production. For a suspected shader
regression, compare single-sample frames first and inspect the enlarged
4× crops separately. These measurements do not rank image quality.
