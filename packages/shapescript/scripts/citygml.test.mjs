import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { convert } from "./citygml.mjs";

test("PLATEAU facades and aerial tiles use bottom-left UVs, with no duplicate LOD", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "citygml-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tile = join(dir, "city.gml"),
    png = join(dir, "a.png");
  await sharp({
    create: { width: 4, height: 4, channels: 3, background: "red" },
  })
    .png()
    .toFile(png);
  const polygon =
    '<gml:Polygon><gml:exterior><gml:LinearRing gml:id="wall"><gml:posList>0 0 0 10 0 0 10 10 0 0 10 0 0 0 0</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>';
  writeFileSync(
    tile,
    `<CityModel><bldg:lod1Solid>${polygon}</bldg:lod1Solid><bldg:lod2MultiSurface>${polygon}</bldg:lod2MultiSurface>
 <app:ParameterizedTexture><app:imageURI>a.png</app:imageURI><app:target uri="#poly"><app:TexCoordList><app:textureCoordinates ring="#wall">0 1 1 1 1 0 0 0 0 1</app:textureCoordinates></app:TexCoordList></app:target></app:ParameterizedTexture></CityModel>`,
  );
  const run = (opts) => convert(tile, dir, { side: 16, ...opts });
  const shape = () => readFileSync(join(dir, "tile.shape"), "utf8");
  assert.deepEqual(await run(), { images: 1, triangles: 2 });
  assert.match(shape(), /0 0 0 0.125 0.875/);
  assert.deepEqual(await run({ ground: png, bounds: "0,0,10,10" }), {
    images: 1,
    triangles: 2,
  });
  assert.match(shape(), /0 0 0 0.125 0.125/);
  await assert.rejects(run({ ground: png, bounds: "0,0,9,10" }), /UV outside/);
  await run({ tiles: true });
  const [tileInfo] = JSON.parse(
    readFileSync(join(dir, "tiles.json"), "utf8"),
  ).tiles;
  assert.deepEqual(tileInfo.bounds, [0, 0, -10, 10, 0, 0]);
  assert.deepEqual(
    tileInfo.levels.map((l) => l.until),
    [800, 1800, undefined],
  );
  assert.doesNotMatch(
    readFileSync(join(dir, "tile-far.shape"), "utf8"),
    /texture/,
  );

  assert.match(shape(), /geometry "wall.bin"/);
  assert.equal(
    readFileSync(join(dir, "wall.bin")).subarray(0, 4).toString(),
    "M3D1",
  );
});

test("two facade images share an atlas while a courtyard stays open", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tile = join(dir, "block.gml");
  const ring = (id, pos) =>
    `<LinearRing id="${id}"><posList>${pos}</posList></LinearRing>`;
  const outer = ring("outer", "0 0 0 10 0 0 10 10 0 0 10 0 0 0 0");
  const inner = ring("inner", "2 2 0 2 4 0 4 4 0 4 2 0 2 2 0");
  const facade = ring("wall", "0 0 0 10 0 0 10 0 7 0 0 7 0 0 0");
  const tex = (name, ...ids) =>
    `<ParameterizedTexture><imageURI>${name}</imageURI><target><TexCoordList>${ids.map((id) => `<textureCoordinates ring="#${id}">0 0 1 0 1 1 0 1 0 0</textureCoordinates>`).join("")}</TexCoordList></target></ParameterizedTexture>`;
  writeFileSync(
    tile,
    `<CityModel><Polygon><exterior>${outer}</exterior><interior>${inner}</interior></Polygon><Polygon><exterior>${facade}</exterior></Polygon>${tex("red.png", "outer", "inner")}${tex("blue.png", "wall")}</CityModel>`,
  );
  for (const background of ["red", "blue"])
    await sharp({ create: { width: 8, height: 8, channels: 3, background } })
      .png()
      .toFile(join(dir, background + ".png"));
  assert.deepEqual(await convert(tile, dir, { side: 32 }), {
    images: 2,
    triangles: 10,
  });
  const { data, info } = await sharp(join(dir, "texture.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgb = (x) => [
    ...data.subarray(x * info.channels, x * info.channels + 3),
  ];
  assert.deepEqual(rgb(0), [255, 0, 0]);
  assert.deepEqual(rgb(16), [0, 0, 255]);
});

test("distant individual buildings use one untextured convex hull", async (t) => {
  const { textureLevels } = await import("./texture-levels.mjs");
  const dir = mkdtempSync(join(tmpdir(), "hull-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await sharp({
    create: { width: 8, height: 8, channels: 3, background: "blue" },
  })
    .png()
    .toFile(join(dir, "blue.png"));
  const manifest = await textureLevels(
    dir,
    "Tower",
    'mesh {\ncolor 1 1 1\ntexture "blue.png"\ngeometry "detail.bin"\n}',
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0.1, 0.1, 0.1],
    ],
    "blue.png",
    true,
  );
  assert.deepEqual(manifest.levels[2].geometry, {
    "Tower-hull.bin": "Tower-hull.bin",
  });
  assert.equal(readFileSync(join(dir, "Tower-hull.bin")).readUInt32LE(8), 4);
});
