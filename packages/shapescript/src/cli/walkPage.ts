import * as T from "three";
import { adjacent, level, neighbors, restoreWalk, type World } from "./walk";

export function openTrail(node: HTMLElement) {
  const { world: w, save } = JSON.parse(node.textContent ?? "") as {
    world: World;
    save: unknown;
  };
  let state = restoreWalk(w, save);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1, 0.05, 500),
    renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  document.body.append(renderer.domElement);
  scene.background = new T.Color(0xc4e0de);
  scene.fog = new T.FogExp2(0xe0e8d6, 0.021);
  scene.add(new T.HemisphereLight(0xfff7de, 0x73928c, 1.8));
  const sun = new T.DirectionalLight(0xffe2ad, 2.3);
  sun.position.set(-8, 9, 3);
  const span = Math.max(w.w, w.cells.length / w.w) * w.cell;
  if (span <= 130) {
    const r = span * 0.78;
    sun.target.position.set(
      ((w.w - 1) * w.cell) / 2,
      0,
      ((w.cells.length / w.w - 1) * w.cell) / 2,
    );
    scene.add(sun.target);
    sun.position
      .normalize()
      .multiplyScalar(2 * span)
      .add(sun.target.position);
    Object.assign(sun.shadow.camera, {
      left: -r,
      right: r,
      top: r,
      bottom: -r,
      near: 0.1,
      far: 4 * span,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.normalBias = 0.045;
    sun.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  scene.add(sun);
  const point = (i: number) =>
    new T.Vector3(
      (i % w.w) * w.cell,
      level(w, i),
      Math.floor((i % w.cells.length) / w.w) * w.cell,
    );
  const path = new Set(w.path),
    trees = new Map<string, T.Group>();
  const box = new T.BoxGeometry(),
    cone = new T.ConeGeometry(1, 1, 7);
  const roof = new T.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4);
  const materials = new Map<number, T.MeshStandardMaterial>();
  function mesh(
    root: T.Object3D,
    c: number,
    h: number,
    width: number,
    base: number,
    taper = false,
  ) {
    const material =
      materials.get(c) ??
      new T.MeshStandardMaterial({ color: c, flatShading: true });
    materials.set(c, material);
    const m = new T.Mesh(taper ? cone : box, material);
    m.position.y = base + h / 2;
    m.scale.set(width, h, width);
    root.add(m);
    return m;
  }
  const baseHeight = Math.min(...w.y);
  const covered = new Set(w.blocks?.covered);
  const glass = new Map<number, T.CanvasTexture>();
  for (const b of w.blocks?.buildings ?? []) {
    const style = Math.abs(Math.floor(b.x * 7 + b.z * 11 + b.height)) % 5;
    let map = glass.get(style);
    if (!map) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Canvas unavailable");
      ctx.fillStyle = "#e4e3e0";
      ctx.fillRect(0, 0, 128, 128);
      const margin = style * 3 + 2;
      const gradient = ctx.createLinearGradient(0, 14, 0, 105);
      gradient.addColorStop(0, "#253345");
      gradient.addColorStop(1, "#97c0d5");
      ctx.fillStyle = gradient;
      ctx.fillRect(margin, 12 + style * 3, 128 - margin * 2, 87 - style * 4);
      ctx.fillStyle = "#526373";
      ctx.fillRect(0, 121, 128, 7);
      if (style % 2) ctx.fillRect(62, 12, 4, 86);
      map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      map.wrapS = map.wrapT = T.RepeatWrapping;
      glass.set(style, map);
    }
    const geom = new T.BoxGeometry(b.width, b.height, b.depth);
    const uv = geom.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 4);
      const cols = Math.max(
        1,
        Math.round((face < 2 ? b.depth : b.width) / (2 + style * 0.48)),
      );
      if (face === 2 || face === 3) uv.setXY(i, 0.5, 0.1);
      else uv.setXY(i, uv.getX(i) * cols, uv.getY(i) * b.floors);
    }
    const block = new T.Mesh(
      geom,
      new T.MeshStandardMaterial({ color: b.color, map }),
    );
    block.position.set(b.x, b.base + b.height / 2, b.z);
    scene.add(block);
  }
  for (let i = 0; i < w.cells.length; i++) {
    const symbol = w.cells[i],
      g = new T.Group();
    g.position.copy(point(i));
    scene.add(g);
    const deck = w.decks?.[i];
    if (deck) {
      const bridge = new T.Group();
      bridge.position.y = deck.height - g.position.y;
      if (!deck.alongX) bridge.rotation.y = Math.PI / 2;
      g.add(bridge);
      mesh(bridge, 0xc29262, 0.2, w.cell, -0.2);
      for (const side of [-1, 1]) {
        const rail = mesh(bridge, 0x63544a, 0.7, w.cell, 0);
        rail.scale.z = 0.1;
        rail.position.z = side * (w.cell / 2 - 0.05);
      }
    }
    const river = symbol === "~";
    const depth = g.position.y - baseHeight + 3;
    mesh(
      g,
      river ? 0x37778c : path.has(i) ? 0xd1a771 : i % 3 ? 0x74985c : 0x87a563,
      depth,
      w.cell,
      -depth - (river ? 0.45 : 0),
    );
    if (symbol === "X" && !covered.has(i)) {
      mesh(g, 0xe6c293, 3, w.cell * 0.84, 0);
      mesh(g, 0x944c35, 2, w.cell * 0.68, 3, true).geometry = roof;
      mesh(g, 0x6f5545, 1.6, 0.38, 3.35).position.x = w.cell * 0.23;
      for (let d = 0; d < 4; d++) {
        const face = new T.Group();
        face.rotation.y = (d * Math.PI) / 2;
        g.add(face);
        const door = mesh(face, 0x584036, 1.9, 0.85, 0);
        door.scale.z = 0.07;
        door.position.z = w.cell * 0.42;
        for (const sign of [-1, 1]) {
          const frame = mesh(face, 0x573d30, 0.94, 0.61, 0.92);
          frame.position.x = sign * w.cell * 0.26;
          frame.position.z = w.cell * 0.42;
          frame.scale.z = 0.08;
          const pane = mesh(face, 0xffcf80, 0.78, 0.46, 1);
          pane.position.x = frame.position.x;
          pane.position.z = frame.position.z + 0.04;
          pane.scale.z = 0.035;
        }
      }
    }
    if (symbol === "T") {
      const tower = new T.Group();
      g.add(tower);
      tower.position.x = w.cell * 0.35;
      mesh(tower, 0xffebc0, 8, 1.6, 0);
      mesh(tower, 0xffaa32, 1.6, 1.9, 8);
      mesh(tower, 0xaa4625, 2.8, 1.65, 9.6, true);
    }
    const id = w.trees[i];
    if (id) {
      const tree = new T.Group();
      g.add(tree);
      trees.set(id, tree);
      const h = 4 + ((i * 17) % 13) / 4;
      mesh(tree, 0x624535, h * 0.75, 0.32, 0);
      for (let k = 0; k < 3; k++)
        mesh(
          tree,
          [0x214d40, 0x32654c, 0x4d8559][k] ?? 0,
          h * 0.58,
          w.cell * (0.42 - 0.075 * k),
          h * (0.16 + 0.18 * k),
          true,
        );
    }
  }
  // Batch static geometry by shape and finish. Cutting hides only that tree's instances.
  scene.updateMatrixWorld(true);
  const batches = new Map<
    string,
    T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]
  >();
  const owners = new Map<T.Object3D, string>();
  for (const [id, tree] of trees) owners.set(tree, id);
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const key = o.geometry.uuid + o.material.uuid;
    const list = batches.get(key) ?? [];
    list.push(o);
    batches.set(key, list);
  });
  const roots = new Map<
    string,
    Array<{ batch: T.InstancedMesh; index: number; original: T.Matrix4 }>
  >();
  for (const group of scene.children.slice())
    if (group instanceof T.Group) scene.remove(group);
  for (const list of batches.values()) {
    const first = list[0];
    if (!first) continue;
    const batch = new T.InstancedMesh(
      first.geometry,
      first.material,
      list.length,
    );
    batch.receiveShadow = true;
    batch.castShadow = true;
    list.forEach((m, index) => {
      batch.setMatrixAt(index, m.matrixWorld);
      const id = m.parent && owners.get(m.parent);
      if (!id) return;
      const records = roots.get(id) ?? [];
      records.push({ batch, index, original: m.matrixWorld });
      roots.set(id, records);
    });
    batch.computeBoundingSphere();
    scene.add(batch);
  }
  if (w.collision) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(w.collision.positions, 3),
    );
    geometry.computeVertexNormals();
    const walls = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color: 0x96715a, side: T.DoubleSide }),
    );
    walls.castShadow = walls.receiveShadow = true;
    scene.add(walls);
  }
  const hidden = new T.Matrix4().makeScale(0, 0, 0);
  const info = document.getElementById("info");
  let auto = false,
    angle = (state.dir * Math.PI) / 2,
    turn = angle,
    last = 0;
  camera.position.copy(point(state.at));
  camera.position.y += 1.65;
  const canvas = document.querySelector<HTMLCanvasElement>("#map");
  const ctx = canvas?.getContext("2d");
  if (canvas) {
    canvas.width = w.w * 12;
    canvas.height = (w.cells.length / w.w) * 12;
  }
  let dirty = true;
  function refresh(msg = "") {
    dirty = true;
    if (info)
      info.textContent =
        (state.at === w.goal ? "塔に到着！" : msg || "↑ ↓ 移動　← → 向き") +
        "　・　伐採 " +
        state.removed.length +
        " 本";
    const removed = new Set(state.removed);
    for (const [id, t] of trees) {
      if (t.visible === removed.has(id)) {
        t.visible = !removed.has(id);
        for (const { batch, index, original } of roots.get(id) ?? []) {
          batch.setMatrixAt(index, t.visible ? original : hidden);
          batch.instanceMatrix.needsUpdate = true;
        }
        renderer.shadowMap.needsUpdate = true;
      }
    }
    if (ctx) {
      for (let i = 0; i < w.cells.length; i++) {
        const id = w.trees[i];
        ctx.fillStyle =
          i === w.goal
            ? "#fe8d44"
            : path.has(i) || path.has(i + w.cells.length)
              ? "#edd3a3"
              : w.cells[i] === "~"
                ? "#5099b9"
                : w.cells[i] === "X"
                  ? "#895949"
                  : id && !removed.has(id)
                    ? "#2e594c"
                    : "#839774";
        ctx.fillRect((i % w.w) * 12, Math.floor(i / w.w) * 12, 12, 12);
      }
      ctx.save();
      ctx.translate(
        (state.at % w.w) * 12 + 6,
        Math.floor((state.at % w.cells.length) / w.w) * 12 + 6,
      );
      ctx.rotate((state.dir * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(-8, 8);
      ctx.lineTo(8, 8);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#162f32";
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  function move(back = false, cut = false) {
    if (
      camera.position.distanceTo(
        point(state.at).add(new T.Vector3(0, 1.65, 0)),
      ) > 0.12
    )
      return;
    const d = (state.dir + (back ? 2 : 0)) % 4;
    const next = adjacent(w, state.at, d);
    if (!neighbors(w, state.at).includes(next)) {
      refresh("通行できません");
      return;
    }
    const id = w.trees[next];
    if (id && trees.get(id)?.visible) {
      if (cut) state.removed.push(id);
      refresh(cut ? "木を伐採しました" : "前方に木があります");
      return;
    }
    if (!cut) {
      // Finish the previous segment before turning onto a swept edge.
      if (w.collision || w.decks)
        camera.position.copy(point(state.at)).y += 1.65;
      state.at = next;
    }
    refresh();
  }
  const load = document.querySelector<HTMLInputElement>("#loadFile");
  if (load)
    load.onchange = async () => {
      const file = load.files?.[0];
      if (!file) return;
      load.value = "";
      try {
        if (file.size > 1024 * 1024) throw Error();
        state = restoreWalk(w, JSON.parse(await file.text()));
        auto = false;
        angle = turn = (state.dir * Math.PI) / 2;
        camera.position.copy(point(state.at));
        camera.position.y += 1.65;
        refresh("保存地点から再開");
      } catch {
        refresh("このマップの保存データを選んでください");
      }
    };
  function action(key: string) {
    auto = false;
    if (key === "go") {
      if (!path.has(state.at)) {
        refresh("道に戻ってください");
        return;
      }
      auto = true;
      last = 0;
    } else if (key === "turn" || key === "right") {
      state.dir = (state.dir + (key === "turn" ? 3 : 1)) % 4;
      turn += ((key === "turn" ? -1 : 1) * Math.PI) / 2;
    } else if (key === "reset") {
      state = restoreWalk(w, undefined);
      angle = turn = 0;
      camera.position.copy(point(state.at));
      camera.position.y += 1.65;
    } else if (key === "load") {
      load?.click();
    } else if (key === "save") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(state)], { type: "application/json" }),
      );
      a.download = "trail-save.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } else {
      move(key === "back", key === "cut");
      return;
    }
    refresh();
  }
  document
    .querySelectorAll("button")
    .forEach((b) => (b.onclick = () => action(b.id)));
  addEventListener("keydown", (e) => {
    const key = new Map([
      ["ArrowUp", "forward"],
      ["ArrowDown", "back"],
      ["ArrowLeft", "turn"],
      ["ArrowRight", "right"],
    ]).get(e.key);
    if (key) {
      e.preventDefault();
      action(key);
    }
  });
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    dirty = true;
  };
  addEventListener("resize", resize);
  resize();
  refresh();
  let previous = 0;
  function frame(t: number) {
    if (auto && t - last > 680) {
      last = t;
      const target = w.path[w.path.indexOf(state.at) + 1];
      if (target === undefined) auto = false;
      else {
        const d = [0, 1, 2, 3].findIndex(
          (k) => adjacent(w, state.at, k) === target,
        );
        turn += ((((d - state.dir + 5) % 4) - 1) * Math.PI) / 2;
        state.dir = d;
        move();
      }
    }
    const target = point(state.at);
    target.y += 1.65;
    const f = 1 - Math.exp(-Math.min(t - previous, 65) * 0.009);
    previous = t;
    angle += (turn - angle) * f;
    camera.position.lerp(target, f);
    camera.rotation.order = "YXZ";
    camera.rotation.y = -angle;
    camera.rotation.x = -0.13;
    if (
      dirty ||
      Math.abs(turn - angle) > 0.0001 ||
      target.distanceTo(camera.position) > 0.0001
    ) {
      renderer.render(scene, camera);
      dirty = false;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
