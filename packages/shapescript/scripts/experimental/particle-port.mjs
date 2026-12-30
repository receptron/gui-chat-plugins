// Experiment: `particles glow` and `particles trail` of
// `src/shapescript/glow.ts` as a node material, for three's WebGPURenderer
// (the Dawn stage beside this file). An optional compute pass evaluates
// the motion once per instance before projecting its four corners.
//
//   const particles = portParticles(scene, { draftOf: glowDraftOf });
//   …
//   particles();                 // each frame, after the seek, before the draw
//
// The engine draws a block as one `THREE.Points` with a GLSL `ShaderMaterial`
// whose vertex shader derives each particle's place, size and opacity from
// absolute time. WebGPU has neither that GLSL nor a point wider than a pixel.
// `portParticles` puts, in place of each such Points, one instanced quad with
// a `NodeMaterial` of the same arithmetic in TSL:
//
// - Except for packed static morph shading, the numbers are not copied. Each particle attribute here is over the very
//   Float32Array the engine's attribute holds (start, push, tint, birth,
//   origin, diameter), and each uniform reads the engine's uniform at every
//   draw, so what a seek writes (time, period, a trail's births and origins)
//   is what is drawn.
// - A block's `motion position X Y Z` is not GLSL text here and is never
//   JavaScript: the expression IR the parser made (`draftOf(points).formula`,
//   the hook `glowDraftOf` in glow.ts) is walked into TSL nodes by
//   `motionNodes`, which takes what `particleFormula` takes and nothing else.
// - The camera is three's own nodes (`cameraProjectionMatrix`,
//   `modelViewMatrix`, `screenSize`), so a second camera or target sees them
//   by its own projection and height.
//
// A block that cannot be drawn as written is left as the engine made it (the
// stage then says "ShaderMaterial is not drawn") and its reason is in
// `unsupported`. Nothing is drawn by a nearby formula. See `LIMITS` for what
// differs whatever the scene.
import {
  Discard,
  Fn,
  abs,
  attribute,
  cameraProjectionMatrix,
  ceil,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  instanceIndex,
  instancedArray,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  pow,
  screenSize,
  select,
  sin,
  sqrt,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  NodeMaterial,
} from "three/webgpu";

/** What this port does not do, whatever the scene. */
export const LIMITS = [
  "a particle is a quad of two triangles, not a GL point. A point is clipped by its centre, and so is the quad here (as the WebGL reference on ANGLE Metal does); a GL driver that keeps a point whose centre is just outside the frame draws more than this",
  "the shader's 128 pixels is the widest a particle gets; a GL driver whose own widest point is less (ALIASED_POINT_SIZE_RANGE) draws it smaller than this",
  "without postprocess, WebGL draws the particles straight onto its sRGB canvas: blended after encoding, and not tone mapped (toneMapped false). This renderer blends everything in linear light and encodes in its output pass, so a translucent edge is wider and brighter here (the stage says so in a gap). With postprocess both blend in linear light",
  "the stage draws with 4 samples a pixel; where WebGL draws to a single-sample target (postprocess), a particle a pixel or two across is spread over its neighbours by coverage here",
  "a quad is a new object: among transparent objects at the same depth key, three orders by id, and these come after the engine's own",
  "32-bit float results the shader languages leave open (sin and cos of large arguments, mod at an exact multiple, pow of a negative base) are the WGSL compiler's and driver's here, GLSL's there: a particle exactly at a `%` wrap may be on the other side of it",
  "confetti and stars are not this port's: they are instanced meshes the WebGPU renderer draws as they are",
];

/** As `particleFormula` in glow.ts: the most nodes of X, Y and Z together. */
const MAX_MOTION_NODES = 512;
/** `pi` as glow.ts writes it into GLSL. */
const PI = 3.14159265359;

const ONE = { sin, cos, sqrt, abs, floor, ceil, exp };
const TWO = { min, max, pow };
const BINARY = { "+": "add", "-": "sub", "*": "mul", "/": "div" };
/** The same operations on numbers, to know a constant part before WGSL does. */
const FOLD = {
  sin: Math.sin,
  cos: Math.cos,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": (a, b) => a - b * Math.floor(a / b),
};

/**
 * A block's `motion position` expressions (the parser's IR, three of them)
 * as three TSL float nodes, of the nodes given for `i`, `time` and `age`.
 * Accepts exactly what `particleFormula` accepts (finite numbers, i, time,
 * age, pi, unary minus, + - * / %, sin cos sqrt abs floor ceil exp, min max
 * pow) and throws on anything else: no name from a script reaches a shader
 * and no script is run.
 *
 * `%` is GLSL's mod, `x - y * floor(x / y)` (three's `mod` node writes that
 * function into WGSL, whose own `%` truncates instead).
 *
 * Throws too where a part made of constants alone is not a finite 32-bit
 * float (`1 / 0`, `sqrt(-1)`, `exp(1000)`): WGSL refuses such a shader where
 * GLSL draws an inf or a NaN, and neither is drawn here in its place.
 */
export function motionNodes(values, names, arity = 3) {
  if (arity === 4 && (!Array.isArray(values) || values.length !== 4))
    throw Error("morph needs weight and three target expressions on one line");
  if (!Array.isArray(values) || values.length !== arity)
    throw Error("motion position needs three expressions on one line");
  let budget = MAX_MOTION_NODES;
  /** A node, and its value where it is of constants alone. */
  const made = (node, fold, ...parts) => {
    if (parts.some((part) => part.value === undefined)) return { node };
    const value = Math.fround(fold(...parts.map((part) => part.value)));
    if (!Number.isFinite(value))
      throw Error(
        "a constant part of its motion is not a finite 32-bit float: WGSL refuses the shader",
      );
    return { node, value };
  };
  const scalar = (e) => {
    if (--budget < 0)
      throw Error(
        `particle motion exceeds ${MAX_MOTION_NODES} expression nodes across X, Y and Z`,
      );
    if (
      e?.type === "number" &&
      Number.isFinite(e.value) &&
      Math.abs(e.value) <= 1e12
    ) {
      // (The digits GLSL was given: `toExponential` and back is the number.)
      const value = Number(e.value.toExponential());
      return { node: float(value), value: Math.fround(value) };
    }
    if (e?.type === "identifier") {
      if (e.name === "pi") return { node: float(PI), value: Math.fround(PI) };
      if (e.name === "i" || e.name === "time" || e.name === "age")
        return { node: names[e.name] };
    }
    if (e?.type === "unary" && e.operator === "-") {
      const a = scalar(e.operand);
      return made(a.node.negate(), (x) => -x, a);
    }
    if (e?.type === "binary" && (e.operator in BINARY || e.operator === "%")) {
      const a = scalar(e.left);
      const b = scalar(e.right);
      const node =
        e.operator === "%"
          ? mod(a.node, b.node)
          : a.node[BINARY[e.operator]](b.node);
      return made(node, FOLD[e.operator], a, b);
    }
    if (e?.type === "call" && Array.isArray(e.args)) {
      const table =
        e.args.length === 1 ? ONE : e.args.length === 2 ? TWO : null;
      if (table && Object.hasOwn(table, e.name)) {
        const args = e.args.map(scalar);
        return made(
          table[e.name](...args.map((arg) => arg.node)),
          FOLD[e.name],
          ...args,
        );
      }
    }
    throw Error(
      "particle motion accepts numbers, i, time, age, pi, arithmetic and scalar math functions",
    );
  };
  return values.map((value) => scalar(value).node);
}

/** The engine's glow or trail Points: by its name and what only its material
 *  has. */
const isGlow = (object) => {
  const uniforms = object.isPoints && object.material?.uniforms;
  return (
    !!uniforms &&
    object.material.isShaderMaterial === true &&
    /^shapescript-particles-(glow|trail)$/.test(object.name) &&
    !!uniforms.time &&
    !!uniforms.period &&
    !!uniforms.life &&
    !!uniforms.terminal &&
    !!object.geometry?.getAttribute("birth") &&
    !!object.geometry.getAttribute("pointDiameter")
  );
};

/** The engine's `fieldShader`: a lattice of hashed vectors, trilinear. */
const lattice = Fn(([at]) => {
  const p = fract(at.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  p.addAssign(dot(p, p.yxz.add(33.33)));
  return fract(p.xxy.add(p.yxx).mul(p.zyx)).mul(2).sub(1);
});
const turbulence = Fn(([at]) => {
  const base = floor(at).toVar();
  const f = fract(at);
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const x = vec3(1, 0, 0);
  const y = vec3(0, 1, 0);
  const z = vec3(0, 0, 1);
  return mix(
    mix(
      mix(lattice(base), lattice(base.add(x)), u.x),
      mix(lattice(base.add(y)), lattice(base.add(y).add(x)), u.x),
      u.y,
    ),
    mix(
      mix(lattice(base.add(z)), lattice(base.add(z).add(x)), u.x),
      mix(lattice(base.add(z).add(y)), lattice(base.add(z).add(y).add(x)), u.x),
      u.y,
    ),
    u.z,
  );
});

/** A unit quad's corners, shared: two triangles, -1 to 1. */
const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
const FACES = [0, 1, 2, 2, 1, 3];

/** The engine's per-particle attributes, and what each is called here
 *  (`position` is the quad's corner). */
const SHARED = [
  ["position", "start", 3],
  ["push", "push", 3],
  ["tint", "tint", 3],
  ["origin", "origin", 3],
  ["birth", "birth", 1],
  ["pointDiameter", "pointDiameter", 1],
];

/** One block: the mesh and material in place of `points`, or a throw. */
function portBlock(points, draft, renderer) {
  const old = points.material;
  const from = old.uniforms;
  const count = points.geometry.getAttribute("position").count;

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(CORNERS, 3));
  geometry.setIndex(FACES);
  geometry.instanceCount = count;
  /** [ours, the engine's, the engine's version last seen]. */
  const attributes = draft.morphSurface
    ? [...SHARED, ["morphEnd", "morphEnd", 3]]
    : SHARED;
  const intervals = (draft.morphShadowSamples ?? 4) - 1;
  // WebGPU guarantees eight vertex buffers. The quad and six potentially
  // dynamic inputs leave one slot for all immutable shading attributes.
  if (draft.morphShadow) {
    const fields = [
      ["tint", 3],
      ["pointDiameter", 1],
      ["shadowKeys", 4],
    ];
    if (intervals >= 4) fields.push(["shadowTail", 4]);
    const stride = intervals >= 4 ? 12 : 8;
    const packed = new InstancedInterleavedBuffer(
      new Float32Array(count * stride),
      stride,
    );
    let offset = 0;
    for (const [name, size] of fields) {
      const source = points.geometry.getAttribute(name);
      if (source?.itemSize !== size || source.count !== count)
        throw Error("Invalid morph shading attribute " + name);
      for (let j = 0; j < count; j++)
        for (let k = 0; k < size; k++)
          packed.array[j * stride + offset + k] = source.array[j * size + k];
      geometry.setAttribute(
        name,
        new InterleavedBufferAttribute(packed, size, offset),
      );
      offset += size;
    }
  }
  const shared = attributes
    .filter(([, name]) => !geometry.hasAttribute(name))
    .map(([theirs, ours, size]) => {
      const source = points.geometry.getAttribute(theirs);
      if (!source || source.itemSize !== size || source.count !== count)
        throw Error(`its ${theirs} attribute is not as glow.ts makes it`);
      const copy = new InstancedBufferAttribute(source.array, size);
      geometry.setAttribute(ours, copy);
      return { copy, source, version: source.version };
    });

  // The engine's uniforms, read at each draw: a seek writes `time` and
  // `period`; the rest stand as built.
  const read = (key, type) =>
    type
      ? uniform(from[key].value, type).onRenderUpdate(() => from[key].value)
      : uniform(from[key].value);
  const time = read("time", "float");
  const period = read("period", "float");
  const life = read("life", "float");
  const fade = read("fade", "float");
  const drag = read("drag", "float");
  const vortex = read("vortex", "float");
  const attraction = read("attraction", "float");
  const salt = read("salt", "float");
  const centre = read("centre");
  const terminal = read("terminal");
  const field = read("field");

  const tint = attribute("tint", "vec3");
  const diameter = attribute("pointDiameter", "float");
  const corner = attribute("position", "vec3").xy;
  // Storage vec4s keep a 16-byte stride. Keep the engine's triples intact.
  const buffers = [];
  function input(name, fourth) {
    if (!renderer) return attribute(name, "vec3");
    const source = geometry.getAttribute(name);
    const extra = fourth && geometry.getAttribute(fourth);
    const node = instancedArray(count, "vec4").toReadOnly();
    const packed = node.value;
    geometry.setAttribute("storage_" + name, packed);
    let last = -1,
      other = -1;
    buffers.push(() => {
      if (source.version === last && extra?.version === other) return;
      last = source.version;
      other = extra?.version;
      for (let j = 0; j < count; j++)
        packed.setXYZW(
          j,
          source.getX(j),
          source.getY(j),
          source.getZ(j),
          extra?.getX(j) ?? 0,
        );
      packed.needsUpdate = true;
    });
    const item = node.element(instanceIndex);
    return fourth ? item : item.xyz;
  }
  const start = input("start");
  // Glow emits zero pushes when only a motion formula drives the block.
  // Skip packing a storage buffer and evaluating drag for these emitters.
  const drifts =
    draft.speed !== 0 ||
    draft.velocity?.some((v) => v !== 0) ||
    from.terminal.value.lengthSq() !== 0;
  const push = drifts ? input("push") : null;
  const emitter = input("origin", "birth");
  const origin = renderer ? emitter.xyz : emitter;
  const birth = renderer ? emitter.w : attribute("birth", "float");
  // float age=time-birth; if(period>0.0)age=mod(age,period);
  const born = time.sub(birth);
  const age = select(period.greaterThan(0), mod(born, period), born).toVar(
    "age",
  );

  // float i=float(gl_VertexID): a Points' vertex is this quad's instance.
  const i = float(instanceIndex);

  // vec3 p=position+formula;
  let p = start;
  if (draft.formula) {
    const [x, y, z] = motionNodes(draft.formula, { i, time, age });
    p = p.add(vec3(x, y, z));
  }
  if (draft.morph) {
    const [weight, x, y, z] = motionNodes(draft.morph, { i, time, age }, 4);
    p = mix(p, vec3(x, y, z), clamp(weight, 0, 1));
  }
  if (draft.morphSurface) {
    const [weight] = motionNodes(
      [draft.morphSurface.weight],
      { i, time, age },
      1,
    );
    p = mix(p, input("morphEnd"), clamp(weight, 0, 1));
  }
  // p+=terminal*age+(push-terminal)*((1.-exp(-drag*age))/drag);
  if (push)
    p = p
      .add(terminal.mul(age))
      .add(
        push
          .sub(terminal)
          .mul(exp(drag.negate().mul(age)).oneMinus().div(drag)),
      );
  if (draft.curlFlow) {
    const flow = read("curlFlow");
    const coord = p
      .add(origin)
      .mul(flow.y)
      .add(vec3(salt, time.mul(flow.z), 0))
      .toVar("curlCoord");
    const scale = flow.x.mul(0.5).mul(age).div(age.add(1));
    p = p.add(sin(coord.zxy).add(cos(coord.yzx)).mul(scale));
  }
  // p+=field.x*turbulence((p+origin)*field.y+vec3(salt,time*field.z,0.));
  if (draft.noise)
    p = p.add(
      field.x.mul(
        turbulence(
          p
            .add(origin)
            .mul(field.y)
            .add(vec3(salt, time.mul(field.z), 0)),
        ),
      ),
    );
  // float angle=vortex*age; p.xz=mat2(cos,sin,-sin,cos)*p.xz;
  if (draft.vortex) {
    const angle = vortex.mul(age);
    const turned = p.toVar("turned");
    p = vec3(
      cos(angle).mul(turned.x).sub(sin(angle).mul(turned.z)),
      turned.y,
      sin(angle).mul(turned.x).add(cos(angle).mul(turned.z)),
    );
  }
  // p*=exp(clamp(-attraction*age,-20.,20.));
  if (draft.attraction)
    p = p.mul(exp(clamp(attraction.negate().mul(age), -20, 20)));
  // Store world-independent centre and age once, then use a normal
  // instance attribute in every view. No CPU readback or vertex storage.
  let position = centre.add(origin).add(p);
  if (draft.forceField) {
    const rates = read("fieldRates");
    const delta = position.sub(read("fieldCentre")).toVar("fieldDelta");
    const w = max(0, dot(delta, delta).div(rates.x.mul(rates.x)).oneMinus());
    const a = rates.z.mul(age).mul(w).mul(w);
    const q = rates.y.mul(age);
    const gain = w.mul(w).mul(q).div(abs(q).add(1)).oneMinus();
    const radial = draft.forceField.spatial ? delta : vec3(delta.x, 0, delta.z);
    const turn = vec3(
      cos(a).mul(delta.x).sub(sin(a).mul(delta.z)),
      radial.y,
      sin(a).mul(delta.x).add(cos(a).mul(delta.z)),
    );
    position = position.add(turn.mul(gain).sub(radial));
  }
  let elapsed = age;
  let kernel;
  if (renderer) {
    const output = instancedArray(count, "vec4");
    geometry.setAttribute("storage_result", output.value);
    const result = vec4(position, age);
    kernel = Fn(() => {
      output.element(instanceIndex).assign(result);
    })().compute(count);
    const sample = output.toAttribute();
    elapsed = sample.w;
    position = sample.xyz;
  }
  const expired = elapsed.lessThan(0).or(elapsed.greaterThanEqual(life));
  // gl_Position=projectionMatrix*modelViewMatrix*vec4(centre+origin+p,1.);
  const clip = cameraProjectionMatrix
    .mul(modelViewMatrix)
    .mul(vec4(position, 1))
    .toVar("clip");
  // float size=pointDiameter*viewportHeight*projectionMatrix[1][1]*0.5/max(gl_Position.w,0.00001);
  const size = diameter
    .mul(screenSize.y)
    .mul(cameraProjectionMatrix.element(1).y)
    .mul(0.5)
    .div(max(clip.w, 0.00001))
    .toVar("size");
  // gl_PointSize=clamp(size,1.,128.): a square that many pixels across,
  // about the point. Here: its four corners, at the point's own depth.
  const pixels = clamp(size, 1, 128);
  const placed = vec4(
    clip.xy.add(corner.mul(pixels).div(screenSize).mul(clip.w)),
    clip.zw,
  );
  // float alpha=fade>0.?min(1.,(life-age)/(fade*life)):1.;
  // shade=vec4(tint,alpha*min(1.,size));
  const alpha = select(
    fade.greaterThan(0),
    min(1, life.sub(elapsed).div(fade.mul(life))),
    float(1),
  );
  let rgb = tint;
  if (draft.morphShadow) {
    const [weight] = motionNodes(
      [draft.morphSurface.weight],
      { i, time, age: elapsed },
      1,
    );
    const keyIndex = clamp(weight, 0, 1).mul(intervals);
    const sample = (name, indices) =>
      dot(
        attribute(name, "vec4"),
        max(vec4(0), abs(indices.sub(keyIndex)).oneMinus()),
      );
    let gain = sample("shadowKeys", vec4(0, 1, 2, 3));
    if (intervals >= 4) gain = gain.add(sample("shadowTail", vec4(4, 5, 6, 7)));
    rgb = tint.mul(gain);
  }
  const shade = varying(vec4(rgb, alpha.mul(min(1, size))));
  // vec2 uv=gl_PointCoord*2.-1.: the corner, across the quad.
  const uv = varying(vec2(corner));

  const material = new NodeMaterial();
  material.name = "particle-port";
  material.transparent = old.transparent;
  material.depthWrite = old.depthWrite;
  material.depthTest = old.depthTest;
  material.blending = old.blending;
  material.toneMapped = old.toneMapped;
  material.side = DoubleSide;
  material.fog = false;
  material.lights = false;
  // if(age<0.0 || age>=life){ gl_Position=vec4(2.,2.,2.,1.); … }
  // And GL's own rule for a point, which a quad has to be told: one whose
  // centre is outside the frame is not drawn at all. (Near and far need no
  // telling: the four corners have the centre's depth.)
  const outside = abs(clip.x)
    .greaterThan(clip.w)
    .or(abs(clip.y).greaterThan(clip.w));
  material.vertexNode = select(expired.or(outside), vec4(2, 2, 2, 1), placed);
  material.fragmentNode = Fn(() => {
    const r = dot(uv, uv).toVar();
    Discard(r.greaterThanEqual(1));
    // (No colour space here: the renderer's output pass does it.)
    return vec4(
      shade.rgb,
      shade.a.mul(
        exp(r.mul(-12)).mul(0.72).add(r.oneMinus().mul(r.oneMinus()).mul(0.28)),
      ),
    );
  })();

  const mesh = new Mesh(geometry, material);
  mesh.name = points.name;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = points.renderOrder;
  mesh.visible = points.visible;
  mesh.layers.mask = points.layers.mask;
  mesh.position.copy(points.position);
  mesh.quaternion.copy(points.quaternion);
  mesh.scale.copy(points.scale);
  return { points, mesh, material, geometry, shared, count, buffers, kernel };
}

/**
 * Replaces every glow and trail Points under `scene` with an instanced quad
 * and a node material. `draftOf(points)` answers what the block was drawn
 * from (`glowDraftOf` of glow.ts): its `formula` is the only way a `motion`
 * gets here. Returns the function to call before each draw, after the seek:
 * it hands on what a seek wrote into the engine's attributes (a `rate`
 * block's births and origins). It carries `blocks` and `particles` (how many
 * were ported), `unsupported` (a line for each block left as it was, with
 * why) and `dispose()`, which puts the engine's Points back.
 */
export function portParticles(scene, { draftOf, renderer }) {
  const found = [];
  scene.traverse((object) => {
    if (isGlow(object) && object.parent) found.push(object);
  });
  const ported = [];
  const unsupported = [];
  for (const points of found) {
    const draft = draftOf?.(points);
    const where = `${points.name}${draft?.line === undefined ? "" : ` (line ${draft.line})`}`;
    if (!draft) {
      unsupported.push(
        `${where}: no draft for it (glowDraftOf), so its motion is unknown`,
      );
      continue;
    }
    try {
      ported.push(portBlock(points, draft, renderer));
    } catch (error) {
      unsupported.push(`${where}: ${error.message}`);
    }
  }
  // In the Points' place, in the engine's order.
  for (const { points, mesh } of ported) {
    const { parent } = points;
    const at = parent.children.indexOf(points);
    parent.add(mesh);
    parent.children.splice(parent.children.indexOf(mesh), 1);
    parent.children.splice(at, 0, mesh);
    parent.remove(points);
    mesh.userData.portOf = points;
  }

  const kernels = ported.flatMap((block) =>
    block.kernel ? [block.kernel] : [],
  );
  const update = () => {
    // Compute results live in model space. Pauses, camera changes and
    // additional views at the same time can reuse the last dispatch.
    const pending = [];
    for (const block of ported) {
      const { points, mesh, shared, kernel, buffers } = block;
      mesh.visible = points.visible;
      if (!mesh.visible) continue;
      let changed = false;
      for (const each of shared)
        if (each.source.version !== each.version) {
          each.version = each.source.version;
          each.copy.needsUpdate = true;
          changed = true;
        }
      if (!kernel) continue;
      const { time, period } = points.material.uniforms;
      if (
        !changed &&
        block.lastTime === time.value &&
        block.lastPeriod === period.value
      )
        continue;
      for (const sync of buffers) sync();
      pending.push(block);
    }
    if (pending.length) {
      renderer.compute(pending.map((block) => block.kernel));
      for (const block of pending) {
        const { time, period } = block.points.material.uniforms;
        block.lastTime = time.value;
        block.lastPeriod = period.value;
      }
    }
  };
  return Object.assign(update, {
    computeBlocks: kernels.length,
    blocks: ported.length,
    particles: ported.reduce((sum, { count }) => sum + count, 0),
    meshes: ported.map(({ mesh }) => mesh),
    unsupported,
    /** The engine disposes its own Points, geometry and material. */
    dispose() {
      for (const kernel of kernels) kernel.dispose();
      for (const { points, mesh, material, geometry } of ported) {
        const { parent } = mesh;
        if (parent) {
          const at = parent.children.indexOf(mesh);
          parent.remove(mesh);
          parent.add(points);
          parent.children.splice(parent.children.indexOf(points), 1);
          parent.children.splice(at, 0, points);
        }
        // (Its arrays are the engine's: only the GPU's copies go.)
        geometry.dispose();
        material.dispose();
      }
    },
  });
}
