import {
  TileStream,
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
    NonNullable<StreamPlan["tiles"][number]["levels"][number]["textureLink"]>
  >();
  const entries: Tile[] = tiles.map(({ id, bounds, levels }) => {
    if (
      !/^[a-z0-9_]{1,15}\/[a-z0-9-]{1,60}@[1-9]\d{0,4}\.0$/i.test(id) ||
      levels.length > 3
    )
      throw Error("Invalid streamed part");
    return {
      id,
      bounds,
      levels: levels.map(({ script, until, textureLink }, index) => {
        if (
          script !==
          "/api/mulmo3d/parts?ref=" +
            encodeURIComponent(id) +
            "&asset=level&level=" +
            index
        )
          throw Error("Invalid pinned level for " + id);
        if (textureLink) {
          if (
            !/^\/api\/textures\/[a-f0-9]{32}\?token=[a-f0-9]{32}$/.test(
              textureLink.url,
            )
          )
            throw Error("Invalid pinned texture");
          links.set(script, textureLink);
        }
        return {
          script,
          ...(until === undefined ? {} : { until }),
          ...(textureLink
            ? {
                textures: {
                  "texture.png": {
                    file: textureLink.url,
                    width: textureLink.width,
                    height: textureLink.height,
                  },
                },
              }
            : {}),
        };
      }),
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
      const link = links.get(level.script);
      const textures = link
        ? {
            "texture.png": await loadMapAsset(
              { ...link, url: origin + link.url },
              (url, init) => fetch(url, { ...init, signal: abort }),
            ),
          }
        : {};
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
  return {
    root: stream.root,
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
      const { loaded, visiblePending, errors, omitted } = stream.stats();
      const summary =
        loaded +
        " / " +
        tiles.length +
        " parts visible" +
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
