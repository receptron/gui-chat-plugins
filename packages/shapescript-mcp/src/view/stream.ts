import {
  TileStream,
  interactiveTileBudget,
  astToThreeJS,
  parseShapeScript,
  sceneInfoOf,
  disposeObject3D,
  cameraAt,
  scriptFraming,
  type ScriptCamera,
  type Tile,
} from "@gui-chat-plugin/shapescript";
import type { PerspectiveCamera, Group } from "three";
import type { StreamPlan } from "../parts";
import { loadMapAsset } from "./mapFile";

export type StreamView = {
  plan: StreamPlan;
  status: (summary: string) => void;
  error: (message: string) => void;
};

/** The browser receives public references only. Never send the private
 * composition, credentials or referring URL to the asset host. */
export function streamParts(
  view: StreamView,
  redraw: () => void,
  model: Group,
  shot?: ScriptCamera,
) {
  const { origin, tiles } = view.plan;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin))
    throw Error("Invalid public part origin");
  const links = new Map<
    string,
    Record<
      string,
      NonNullable<StreamPlan["tiles"][number]["levels"][number]["textureLink"]>
    >
  >();
  const entries: Tile[] = tiles.map(({ id, bounds, levels, priority = 0 }) => {
    if (
      !/^[a-z0-9_]{1,15}\/[a-z0-9-]{1,60}@[1-9]\d{0,4}\.0$/i.test(id) ||
      levels.length > 3
    )
      throw Error("Invalid streamed part");
    return {
      id,
      priority,
      bounds,
      levels: levels.map(
        ({ script, until, textureLink, textureLinks }, index) => {
          if (
            script !==
            "/api/mulmo3d/parts?ref=" +
              encodeURIComponent(id) +
              "&asset=level&level=" +
              index
          )
            throw Error("Invalid pinned level for " + id);
          const maps =
            textureLinks ?? (textureLink ? { "texture.png": textureLink } : {});
          const textures: NonNullable<Tile["levels"][number]["textures"]> =
            Object.create(null);
          for (const [name, link] of Object.entries(maps)) {
            if (
              !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(name) ||
              !/^\/api\/textures\/(?:[a-f0-9]{32}\?token=[a-f0-9]{32}|[A-Za-z0-9]{10}\/permanent\/[a-f0-9]{32}\.maps\/(?:0|[1-9]\d*)\.png)$/.test(
                link.url,
              )
            )
              throw Error("Invalid pinned texture");
            textures[name] = {
              file: link.url,
              width: link.width,
              height: link.height,
            };
          }
          links.set(script, maps);
          return {
            script,
            ...(until === undefined ? {} : { until }),
            textures,
          };
        },
      ),
    };
  });
  const stream = new TileStream(
    entries,
    async (_, level, signal) => {
      const abort = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
      const res = await fetch(origin + level.script, {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: abort,
      });
      if (!res.ok || !res.headers.get("content-type")?.startsWith("text/plain"))
        throw Error("Level unavailable");
      const ast = parseShapeScript(await res.text());
      abort.throwIfAborted();
      const textures: Record<
        string,
        Awaited<ReturnType<typeof loadMapAsset>>
      > = Object.create(null);
      for (const [name, link] of Object.entries(
        links.get(level.script) ?? {},
      )) {
        abort.throwIfAborted();
        textures[name] = await loadMapAsset(
          { ...link, url: origin + link.url },
          (url, init) => fetch(url, { ...init, signal: abort }),
        );
      }
      abort.throwIfAborted();
      const group = astToThreeJS(ast, { textures });
      const problem = sceneInfoOf(group).warnings[0];
      if (problem) {
        disposeObject3D(group);
        throw Error(problem);
      }
      return group;
    },
    {
      budget: interactiveTileBudget(navigator),
      hysteresis: 0.1,
      mipmaps: "auto",
      retain: 2,
      onChange: redraw,
      onError: (id, error) =>
        view.error(
          id + " · " + (error instanceof Error ? error.message : String(error)),
        ),
    },
  );
  let last = "";
  let loading = true;
  return {
    root: stream.root,
    get loading() {
      return loading;
    },
    waitForVisible: () => stream.waitForVisible(),
    dispose: () => stream.dispose(),
    update(camera: PerspectiveCamera, time?: number) {
      let future: PerspectiveCamera | undefined;
      if (time !== undefined && shot?.stage) {
        const next = cameraAt(shot, time + 2.5, camera.aspect);
        future = camera.clone();
        future.fov = next.fov ?? camera.fov;
        const { position, target, near, far } = scriptFraming(
          next,
          model,
          future.fov,
          camera.aspect,
        );
        future.position.copy(position);
        future.lookAt(target.x, target.y, target.z);
        future.near = near;
        future.far = far;
        future.updateProjectionMatrix();
      }
      stream.update(camera, future);
      const { loaded, visiblePending, errors, omitted, bytes, budget } =
        stream.stats();
      loading = visiblePending > 0;
      const summary =
        loaded +
        " / " +
        tiles.length +
        " parts visible · " +
        (bytes / 1048576).toFixed(1) +
        " / " +
        budget / 1048576 +
        " MiB" +
        (visiblePending ? " · " + visiblePending + " loading" : "") +
        (omitted.length ? " · over budget: " + omitted.length : "") +
        (errors ? " · " + errors + " failed" : "");
      if (last !== summary) {
        last = summary;
        view.status(summary);
      }
    },
  };
}
