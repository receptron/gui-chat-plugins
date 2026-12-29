import { walkScenery } from "./walkScenery";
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
  const path = new Set(w.path);
  const refreshScenery = walkScenery(w, scene, point);
  if (span > 130) scene.background = scene.fog.color;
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
    if (refreshScenery(state.at, removed))
      renderer.shadowMap.needsUpdate = true;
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
    if (id && !state.removed.includes(id)) {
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
