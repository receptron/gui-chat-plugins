import type { App } from "@modelcontextprotocol/ext-apps";
import type { Shape } from "./shape";
import type { FileBridge } from "./mapFile";

export type Publication = {
  parts?: string[];
  shaderParts?: string[];
  draft?: string;
  author?: string;
  textureId?: string;
  partTexture?: boolean;
  modelId?: string;
  fileId?: string;
  base64?: string;
};

type Choice = { id: string; title: string; updated: string };
type Host = FileBridge & {
  callTool?: (
    name: string,
    args: Record<string, unknown>,
  ) => ReturnType<App["callServerTool"]>;
};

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
  const ja = (app.getHostContext()?.locale ?? navigator.language).startsWith(
    "ja",
  );
  const tr = (en: string, jp: string) => (ja ? jp : en);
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
  description.textContent =
    (info.author
      ? "@" + info.author + " · "
      : tr(
          "Sign in with X to publish. ",
          "公開にはXでログインしてください。",
        )) +
    (info.modelId
      ? tr(
          "Anyone can download the entire GLB or terrain ZIP and view the source.",
          "GLBまたは地形ZIPの全内容とソースコードが公開されます。",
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
  const kind = () =>
    shaders.includes(part.value)
      ? tr(
          " Publish as a reusable shader",
          " 再利用できるシェーダーとしても公開",
        )
      : tr(" Publish as a reusable part", " 再利用できる部品としても公開");
  const fields = document.createElement("fieldset");
  fields.hidden = true;
  const part = document.createElement("select");
  for (const key of info.parts ?? [])
    part.add(
      new Option(
        shaders.length
          ? key +
              (shaders.includes(key)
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
  const refresh = () => {
    fields.disabled =
      reuse.disabled =
      title.disabled =
      choices.disabled =
      consent.disabled =
      cancel.disabled =
        busy;
    submit.disabled =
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
  title.oninput = () => {
    choices.hidden = true;
    choices.replaceChildren();
    status.textContent = "";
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
    const name = "share_shapescript";
    const args: Record<string, unknown> = {
      title: title.value.trim(),
      acceptLicense: true,
      ...(reuse.checked
        ? {
            part: {
              name: part.value,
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
      if (info.modelId) args.model_id = info.modelId;
      if (map && !info.partTexture) {
        if (info.textureId) args.texture_id = info.textureId;
        else if (info.base64)
          args.textures = [{ name: "texture.png", data: info.base64 }];
        else if (info.fileId && host?.getFileDownloadUrl) {
          const file = await host.getFileDownloadUrl({ fileId: info.fileId });
          args.textureImage = {
            file_id: info.fileId,
            download_url: file.downloadUrl,
          };
        } else {
          status.textContent = tr(
            "Show the model again with its original texture before publishing.",
            "元の画像付きで作品を再表示してから公開してください。",
          );
          return;
        }
      }
      if (!dialog.isConnected) return;
      const result =
        host?.callTool && !app.getHostContext()
          ? await host.callTool(name, args)
          : await app.callServerTool(
              { name, arguments: args },
              { timeout: 120000 },
            );
      if (!dialog.isConnected) return;
      const output = result.structuredContent as
        Record<string, unknown> | undefined;
      if (
        result.isError &&
        Array.isArray(output?.conflicts) &&
        output.conflicts.length
      ) {
        choices.replaceChildren(
          new Option(tr("Choose how to publish…", "公開方法を選択…"), ""),
          new Option(tr("Publish a new copy", "新規公開"), "new"),
        );
        for (const item of output.conflicts as Choice[])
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
      if (result.isError) {
        const message = result.content?.find((c) => c.type === "text")?.text;
        status.textContent = result._meta?.["mcp/www_authenticate"]
          ? tr(
              "Connect ShapeScript with X in ChatGPT, then try again.",
              "ChatGPT で ShapeScript に X でログインし、再度お試しください。",
            )
          : message ||
            tr("Publication was declined.", "公開が拒否されました。");
        return;
      }
      const url = output?.url;
      if (
        !output?.shared ||
        typeof url !== "string" ||
        !/^https:\/\//.test(url)
      )
        throw Error();
      published(url, String(output.title ?? args.title));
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
      if (output.partRef) status.textContent = String(output.partRef);
      link.focus();
    } catch {
      status.textContent = tr(
        "Could not confirm publication. Check your shared works before trying again.",
        "公開を確認できませんでした。再試行の前に公開済みの作品をご確認ください。",
      );
    } finally {
      busy = false;
      refresh();
    }
  }
}
