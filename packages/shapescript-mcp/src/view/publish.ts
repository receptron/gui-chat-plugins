import { namedSurfaces } from "../textures";
import type { App } from "@modelcontextprotocol/ext-apps";
import type { Shape } from "./shape";
import type { FileBridge } from "./mapFile";

export type Publication = {
  parts?: string[];
  shaderParts?: string[];
  /** What each of `shaderParts` is ("material", "aurora", "particles", "effect",
   *  "water", "surface", "clouds", "volume"). Absent from a server from before. */
  shaderTypes?: Record<string, string>;
  ruleTypes?: Record<string, string>;
  draft?: string;
  author?: string;
  textureId?: string;
  partTexture?: boolean;
  modelId?: string;
  /** The model's file is a terrain ZIP, published whole: true for the archive
   *  of an imported public part (copied by the server: no `modelId` is sent),
   *  false for one the user uploaded (`modelId`). Absent for a GLB, and from
   *  a server from before. */
  partTerrain?: boolean;
  /** Its files are imported parts' alone (a terrain ZIP beside maps): shared,
   *  it keeps no copy of them and is drawn from those part versions. */
  pinnedFiles?: boolean;
  fileId?: string;
  base64?: string;
};

type Choice = { id: string; title: string; updated: string };
// ChatGPT's bridge (window.openai). What its callTool answers is read as
// unknown: the documented { structuredContent, content, isError, result,
// _meta }, or the tool's structured output alone.
type Host = FileBridge & {
  locale?: unknown;
  callTool?: (name: string, args: Record<string, unknown>) => unknown;
};

/** How long an answer is waited for, on either route. */
const TIMEOUT = 120000;

/** Where a publication stopped: on the dialog's status (`data-stage`) and in
 *  the console, with nothing of what the host or the server said. */
type Stage =
  | "unavailable"
  | "texture"
  | "conflict"
  | "auth"
  | "declined"
  | "cancelled"
  | "timeout"
  | "rejected"
  | "unconfirmed";

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const SIGN_IN = "mcp/www_authenticate";

/** A tool's answer from either route, with nothing in it trusted. */
function answerOf(raw: unknown) {
  const whole = record(raw);
  if (!whole) return null;
  const direct = whole.shared === true || Array.isArray(whole.conflicts);
  const output =
    record(whole.structuredContent) ?? (direct ? whole : undefined);
  const said = (Array.isArray(whole.content) ? whole.content : [])
    .map((each) => record(each))
    .find((each) => each?.type === "text" && typeof each.text === "string");
  const words = said?.text ?? whole.result;
  return {
    output,
    isError: whole.isError === true,
    auth: Boolean(record(whole._meta)?.[SIGN_IN]),
    message: typeof words === "string" ? words.trim().slice(0, 300) : "",
  };
}

/** The address of what was published: https, with nobody's name in it. */
function linkIn(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

function conflictsIn(value: unknown): Choice[] {
  const short = (text: unknown): text is string =>
    typeof text === "string" && text.length > 0 && text.length <= 200;
  return (Array.isArray(value) ? value : [])
    .map((each) => record(each))
    .filter(
      (each): each is Choice =>
        !!each && short(each.id) && short(each.title) && short(each.updated),
    )
    .slice(0, 20);
}

/** Why a call gave no answer, as far as it can be told. Only a call the user
 *  is said to have refused is not ambiguous: an abort with nobody named may
 *  have published. */
function stageOf(error: unknown, late: boolean): Stage {
  if (late) return "timeout";
  const thrown = record(error);
  const words = (
    typeof thrown?.message === "string"
      ? thrown.message
      : typeof error === "string"
        ? error
        : ""
  ).slice(0, 500);
  // (Not by -32001 alone: the SDK's timeout has it, with "Request timed out"
  // and `data.timeout`, but some ChatGPT hosts answer an unknown tool with it.)
  if (
    thrown?.name === "TimeoutError" ||
    /tim(?:e|ed)[ -]?out/i.test(words) ||
    (thrown?.code === -32001 &&
      typeof record(thrown.data)?.timeout === "number")
  )
    return "timeout";
  if (
    record(thrown?._meta)?.[SIGN_IN] ||
    record(thrown?.data)?.[SIGN_IN] ||
    /www_authenticate|unauthori[sz]ed|not authenticated|oauth|sign(?:ed)?[ -]?in\b/i.test(
      words,
    )
  )
    return "auth";
  if (thrown?.name === "AbortError") return "rejected";
  if (
    /\buser\b.{0,40}(?:cancel|declin|denied|dismiss|reject)|(?:cancel|declin|denied|dismiss|reject)\w*\s+by\s+(?:the\s+)?user\b|not approved/i.test(
      words,
    )
  )
    return "cancelled";
  return "rejected";
}

export function dismissPublish() {
  document.getElementById("publication")?.remove();
}

export function publishDialog(
  app: App,
  host: Host | undefined,
  shape: Shape,
  info: Publication,
  published: (url: string, title: string) => void,
) {
  if (document.getElementById("publication")) return;
  const bridged = typeof host?.locale === "string" ? host.locale : undefined;
  const ja = (
    app.getHostContext()?.locale ??
    bridged ??
    navigator.language
  ).startsWith("ja");
  const tr = (en: string, jp: string) => (ja ? jp : en);
  // Who can publish in the view's place: named where the bridge says so.
  const helper = host ? "ChatGPT" : tr("the assistant", "アシスタント");
  const check = tr(
    ` Check your shared works first; if it is not there, ask ${helper} to publish it.`,
    `まず公開済みの作品を確認し、無ければ ${helper} に公開を依頼してください。`,
  );
  const reasons: Record<Exclude<Stage, "conflict" | "declined">, string> = {
    unavailable: tr(
      `This view cannot publish here. Nothing was sent: ask ${helper} to publish this model.`,
      `このビューからは公開できません。何も送信していません。${helper} に公開を依頼してください。`,
    ),
    texture: tr(
      `The original texture could not be read, so nothing was sent. Show the model again, or ask ${helper} to publish it.`,
      `元の画像を取得できず、何も送信していません。作品を再表示するか、${helper} に公開を依頼してください。`,
    ),
    auth: tr(
      "Connect Mulmo3D with X in ChatGPT, then try again.",
      "ChatGPT で Mulmo3D に X でログインし、再度お試しください。",
    ),
    cancelled: tr(
      `Publishing was cancelled or not approved. Approve the request when asked, or ask ${helper} to publish this model.`,
      `公開はキャンセルされたか、承認されませんでした。確認画面で許可するか、${helper} に公開を依頼してください。`,
    ),
    timeout:
      tr(
        "No answer came in time, so it may or may not be published.",
        "時間内に応答がなく、公開されたか確認できません。",
      ) + check,
    rejected:
      tr(
        "The request failed before an answer came back.",
        "応答を受け取る前にリクエストが失敗しました。",
      ) + check,
    unconfirmed:
      tr(
        "The answer could not be read, so publication is unconfirmed.",
        "応答を読み取れず、公開を確認できません。",
      ) + check,
  };
  const dialog = document.createElement("dialog");
  dialog.id = "publication";
  dialog.setAttribute("aria-labelledby", "publish-heading");
  const heading = document.createElement("h2");
  heading.id = "publish-heading";
  heading.textContent = tr("Publish your creation", "作品を公開");
  const actions = document.createElement("div");
  actions.className = "publish-actions";
  const button = (label: string, click: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = click;
    return b;
  };
  const open = (url: string) =>
    void app
      .openLink({ url })
      .then((result) => {
        if (result.isError) throw Error();
      })
      .catch(() => window.open(url, "_blank", "noopener"));
  const title = document.createElement("input");
  title.type = "text";
  title.maxLength = 100;
  title.value = shape.title.slice(0, 100);
  const label = document.createElement("label");
  label.append(tr("Title", "タイトル"), title);
  const description = document.createElement("p");
  const map = shape.textures?.["texture.png"];
  const zip = info.partTerrain;
  description.textContent =
    (info.author
      ? "@" + info.author + " · "
      : tr(
          "Sign in with X to publish. ",
          "公開にはXでログインしてください。",
        )) +
    // (One sentence for a GLB and for either archive: the page is close to
    // its size limit. A server from before says `modelId` alone.)
    (info.pinnedFiles
      ? tr(
          "No copy of the imported parts' terrain ZIP or textures is kept: the page draws them from those parts, and stops drawing if one is withdrawn. Anyone can view the source.",
          "インポートした部品の地形ZIPと画像はコピーされません。公開ページは各部品から読み込むため、部品が取り下げられると表示できなくなります。ソースコードは誰でも閲覧できます。",
        )
      : info.modelId || zip
        ? tr(
            `Anyone can download the ${zip ? "imported part's " : ""}entire ${zip == null ? "GLB, .physics file or terrain ZIP" : "terrain ZIP, with routing metadata,"} and view the source.`,
            `${zip ? "部品の" : ""}${zip == null ? "GLB、.physicsファイル、または地形ZIP" : "地形ZIP（ルーティング情報を含む）"}の全内容とソースコードが公開されます。`,
          )
        : shape.partMaps
          ? tr(
              "Anyone can view the source and all surface textures.",
              "ソースコードと表面の画像を誰でも閲覧できます。",
            )
          : map
            ? tr(
                "Anyone can view the model, source and surface texture.",
                "作品、ソースコード、表面の画像を誰でも閲覧できます。",
              )
            : tr(
                "Anyone can view the model and its source.",
                "作品とソースコードを誰でも閲覧できます。",
              )) +
    (/\banimeHead\b/.test(shape.script)
      ? tr(
          " Character reference images stay private.",
          "キャラクターの参照画像は公開されません。",
        )
      : "");
  const consent = document.createElement("input");
  consent.type = "checkbox";
  const reuse = document.createElement("input");
  reuse.type = "checkbox";
  const opt = document.createElement("label");
  const shaders = info.shaderParts ?? [];
  const rules = new Map(
    Object.entries(info.ruleTypes ?? {}).filter(([, type]) =>
      ["scatter", "motion", "behavior", "sound"].includes(type),
    ),
  );
  const types = new Map([...Object.entries(info.shaderTypes ?? {}), ...rules]);
  const effects = new Map([
    ["material", tr("material", "マテリアル")],
    ["effect", tr("compound effect", "複合エフェクト")],
    ["particles", tr("particles", "パーティクル")],
    ["surface", tr("optical surface", "光学面")],
    ["water", tr("water", "水面")],
    ["clouds", tr("clouds", "雲")],
    ["volume", tr("volume", "ボリューム")],
    ["scatter", tr("scatter pattern", "配置パターン")],
    ["motion", tr("motion", "モーション")],
    ["behavior", tr("swarm behavior", "群れの行動規則")],
    ["sound", tr("sound", "効果音")],
  ]);
  const effect = (key: string) => effects.get(String(types.get(key)));
  const kind = () => {
    const named = effect(part.value);
    return named
      ? tr(` Publish as reusable ${named}`, ` 再利用できる${named}としても公開`)
      : shaders.includes(part.value)
        ? tr(
            " Publish as a reusable shader",
            " 再利用できるシェーダーとしても公開",
          )
        : tr(" Publish as a reusable part", " 再利用できる部品としても公開");
  };
  const fields = document.createElement("fieldset");
  fields.hidden = true;
  const part = document.createElement("select");
  for (const key of info.parts ?? [])
    part.add(
      new Option(
        shaders.length || rules.size
          ? key +
              (effect(key)
                ? " · " + effect(key)
                : shaders.includes(key)
                  ? tr(" · shader", " · シェーダー")
                  : tr(" · model", " · モデル"))
          : key,
        key,
      ),
    );
  const what = new Text(kind());
  opt.append(reuse, what);
  const category = document.createElement("input"),
    tags = document.createElement("input");
  category.maxLength = 60;
  for (const [control, caption] of [
    [part, tr("Definition", "公開する定義")],
    [category, tr("Category", "カテゴリ")],
    [tags, tr("Tags (comma-separated)", "タグ（カンマ区切り）")],
  ] as const) {
    const row = document.createElement("label");
    row.append(caption, control);
    fields.append(row);
  }
  fields.oninput = reuse.onchange = () => {
    fields.hidden = !reuse.checked;
    what.data = kind();
    consent.checked = false;
    refresh();
  };
  const agree = document.createElement("label");
  agree.append(
    consent,
    tr(
      " I agree to publish under CC BY 4.0. Anyone may reuse and adapt this work, including commercially, with attribution.",
      " CC BY 4.0 での公開に同意します。作者の表示などの条件を守れば、商用利用や改変も可能です。",
    ),
  );
  const license = button(tr("View license", "ライセンスを確認"), () =>
    open("https://creativecommons.org/licenses/by/4.0/"),
  );
  const choices = document.createElement("select");
  choices.hidden = true;
  choices.setAttribute("aria-label", tr("Publication options", "公開方法"));
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  let busy = false;
  const cancel = button(tr("Cancel", "キャンセル"), () => dialog.close());
  const submit = button(tr("Publish", "公開する"), () => void send());
  submit.className = "primary";
  const needsMaps = Object.values(shape.textures ?? {}).some((asset) =>
    namedSurfaces.has(asset),
  );
  if (needsMaps)
    description.textContent = tr(
      "Ask the assistant to publish with the original named textures.",
      "元の画像を名前付きで添えて、アシスタントに公開を依頼してください。",
    );
  const refresh = () => {
    fields.disabled =
      reuse.disabled =
      title.disabled =
      choices.disabled =
      consent.disabled =
      cancel.disabled =
        busy;
    submit.disabled =
      needsMaps ||
      busy ||
      !consent.checked ||
      !title.value.trim() ||
      (!choices.hidden && !choices.value);
    submit.textContent = busy
      ? tr("Publishing…", "公開中…")
      : choices.value && choices.value !== "new"
        ? tr("Replace model", "上書き公開")
        : tr("Publish", "公開する");
  };
  let route = "none";
  /** Says where it stopped. After a failure that may have published, the
   *  agreement is taken back: trying again is the user's own decision. */
  const stop = (stage: Stage, words?: string) => {
    status.dataset.stage = stage;
    status.textContent =
      words ?? reasons[stage as Exclude<Stage, "conflict" | "declined">];
    if (stage === "timeout" || stage === "rejected" || stage === "unconfirmed")
      consent.checked = false;
    console.info("[ShapeScript publish]", { stage, route });
  };
  title.oninput = () => {
    choices.hidden = true;
    choices.replaceChildren();
    status.textContent = "";
    delete status.dataset.stage;
    consent.checked = false;
    refresh();
  };
  choices.onchange = () => {
    consent.checked = false;
    refresh();
  };
  consent.onchange = refresh;
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = () => dialog.remove();
  actions.append(cancel, submit);
  dialog.append(
    heading,
    label,
    description,
    choices,
    ...(info.parts?.length ? [opt, fields] : []),
    agree,
    license,
    status,
    actions,
  );
  document.body.append(dialog);
  refresh();
  dialog.showModal();

  async function send() {
    refresh();
    if (submit.disabled || !dialog.isConnected) return;
    busy = true;
    refresh();
    status.textContent = "";
    delete status.dataset.stage;
    const name = "share_shapescript";
    const args: Record<string, unknown> = {
      title: title.value.trim(),
      acceptLicense: true,
      ...(reuse.checked
        ? {
            part: {
              name: part.value,
              ...(rules.has(part.value)
                ? { kind: rules.get(part.value) }
                : types.get(part.value) === "material"
                  ? { kind: "material" }
                  : {}),
              category: category.value,
              tags: tags.value
                .split(/[,、，]/)
                .map((t) => t.trim())
                .filter(Boolean),
            },
          }
        : {}),
      ...(info.draft
        ? { draft: info.draft }
        : { script: shape.source ?? shape.script }),
      ...(choices.value === "new"
        ? { fresh: true }
        : choices.value
          ? { update: choices.value }
          : {}),
    };
    try {
      // The host's own proxy where it says it has one (MCP Apps). ChatGPT can
      // answer the handshake without one: then its bridge calls the tool.
      const native = Boolean(app.getHostCapabilities()?.serverTools);
      const bridge = typeof host?.callTool === "function" ? host : undefined;
      route = native ? "serverTools" : bridge ? "bridge" : "none";
      if (!native && !bridge) return stop("unavailable");
      // (An imported part's terrain is the server's to copy: never an id.)
      if (info.modelId && !zip) args.model_id = info.modelId;
      if (
        map &&
        (shape.partMaps
          ? !Object.hasOwn(shape.partMaps, "texture.png")
          : !info.partTexture)
      ) {
        if (info.textureId) args.texture_id = info.textureId;
        else if (info.base64)
          args.textures = [{ name: "texture.png", data: info.base64 }];
        else if (info.fileId && host?.getFileDownloadUrl) {
          const fileId = info.fileId;
          const from = await host
            .getFileDownloadUrl({ fileId })
            .then((file) => record(file)?.downloadUrl)
            .catch(() => undefined);
          if (!dialog.isConnected) return;
          if (typeof from !== "string" || !from) return stop("texture");
          args.textureImage = { file_id: fileId, download_url: from };
        } else
          return stop(
            "texture",
            tr(
              "Show the model again with its original texture before publishing.",
              "元の画像付きで作品を再表示してから公開してください。",
            ),
          );
      }
      if (!dialog.isConnected) return;
      // Asked once. However it ends, it is never asked again from here: a
      // call that gave no answer may still have published.
      let raw: unknown;
      let late = false;
      let timer: number | undefined;
      try {
        raw = await (native
          ? app.callServerTool({ name, arguments: args }, { timeout: TIMEOUT })
          : Promise.race([
              Promise.resolve(bridge?.callTool?.(name, args)),
              new Promise<never>((_, reject) => {
                timer = window.setTimeout(() => {
                  late = true;
                  reject(Error("timeout"));
                }, TIMEOUT);
              }),
            ]));
      } catch (error) {
        if (dialog.isConnected) stop(stageOf(error, late));
        return;
      } finally {
        window.clearTimeout(timer);
      }
      if (!dialog.isConnected) return;
      const answer = answerOf(raw);
      if (!answer) return stop("unconfirmed");
      const { output, message } = answer;
      const conflicts = conflictsIn(output?.conflicts);
      if (output?.shared !== true && conflicts.length) {
        status.dataset.stage = "conflict";
        choices.replaceChildren(
          new Option(tr("Choose how to publish…", "公開方法を選択…"), ""),
          new Option(tr("Publish a new copy", "新規公開"), "new"),
        );
        for (const item of conflicts)
          choices.add(
            new Option(
              tr("Replace ", "上書き ") +
                item.title +
                " · " +
                item.updated.slice(0, 10) +
                " · " +
                item.id,
              item.id,
            ),
          );
        choices.hidden = false;
        consent.checked = false;
        status.textContent = tr(
          "That title is already in use. Replacing a work changes it at its current link.",
          "同名の作品があります。上書きすると既存のリンク先の作品が置き換わります。",
        );
        return;
      }
      // (The server's own words for nobody signed in, where a host drops
      // `_meta`; every refusal of its begins "Not shared".)
      if (
        answer.auth ||
        /^Not shared yet: the user needs to sign in\b/.test(message)
      )
        return stop("auth");
      if (answer.isError || /^Not shared\b/.test(message))
        return stop(
          "declined",
          message || tr("Publication was declined.", "公開が拒否されました。"),
        );
      const url = linkIn(output?.url);
      if (output?.shared !== true || !url) return stop("unconfirmed");
      published(
        url,
        typeof output.title === "string" ? output.title : String(args.title),
      );
      heading.textContent = tr("Published", "公開しました");
      const link = document.createElement("input");
      link.readOnly = true;
      link.value = url;
      link.setAttribute("aria-label", tr("Public link", "共有リンク"));
      const copy = button(tr("Copy link", "リンクをコピー"), async () => {
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = tr("Copied", "コピー済み");
        } catch {
          link.select();
          status.textContent = tr(
            "Copy the selected link.",
            "選択されたリンクをコピーしてください。",
          );
        }
      });
      actions.replaceChildren(
        copy,
        button(tr("Open page", "作品を見る"), () => open(url)),
        button(tr("Share on X", "Xでシェア"), () =>
          open(
            "https://twitter.com/intent/tweet?url=" + encodeURIComponent(url),
          ),
        ),
        button(tr("Done", "閉じる"), () => dialog.close()),
      );
      dialog.replaceChildren(heading, link, status, actions);
      if (typeof output.partRef === "string")
        status.textContent = output.partRef.slice(0, 200);
      link.focus();
    } catch {
      if (dialog.isConnected) stop("unconfirmed");
    } finally {
      busy = false;
      refresh();
    }
  }
}
