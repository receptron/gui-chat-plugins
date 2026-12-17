// The Avatar Library's own pages: /avatars (search, mine, a new upload) and
// /avatars/<id> (its versions). One document with its style and script in it,
// which asks /api/avatars for everything it shows: nothing of anybody's is
// written into the HTML here, and the script puts what it is told on the page
// as text, never as markup.
//
// A file is looked at in /avatar-preview, a page of this site held in a
// sandbox: it says {type:"ready"} once, and is then sent {type:"avatar",bytes}.

const PATH = /^\/avatars(\/[0-9a-f]{16})?\/?$/;

const STYLE = String.raw`
:root{color-scheme:light dark;--bg:#f5f6f8;--raised:#fff;--text:#1c2027;--quiet:#5d6675;--line:#d3d8e0;--link:#1d4ed8;--bad:#b91c1c;--good:#166534}
@media (prefers-color-scheme:dark){:root{--bg:#16181d;--raised:#20242b;--text:#e8ebf0;--quiet:#9aa3b2;--line:#343a45;--link:#8ab4ff;--bad:#fca5a5;--good:#86efac}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--text);margin:0}
header,.layout{max-width:72rem;margin:0 auto;padding:1rem}
header{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;justify-content:space-between}
h1{font-size:1.4rem;margin:0}h2{font-size:1.05rem;margin:1.4rem 0 .5rem}h3{font-size:1rem;margin:0}
a{color:var(--link)}.quiet{color:var(--quiet);font-size:.9rem}
.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.layout{display:grid;gap:1rem;padding-top:0}
@media (min-width:60rem){.layout{grid-template-columns:minmax(0,1fr) 24rem}aside{position:sticky;top:1rem;align-self:start}}
button,input,select{font:inherit;color:inherit;background:var(--raised);border:1px solid var(--line);border-radius:.4rem;padding:.4rem .7rem;min-height:2.4rem}
button{cursor:pointer}button:disabled{cursor:wait;opacity:.6}button.main{background:#1d4ed8;border-color:#1d4ed8;color:#fff}button.danger{color:var(--bad)}
:focus-visible{outline:2px solid var(--link);outline-offset:2px}
nav a{padding:.3rem 0;margin-right:1rem}nav a[aria-current]{font-weight:700}
#search input{flex:1;min-width:10rem}
ul.cards{list-style:none;padding:0;margin:1rem 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(16rem,100%),1fr));gap:1rem}
.card,form.upload{border:1px solid var(--line);border-radius:.6rem;background:var(--raised);padding:.8rem;min-width:0}
.card{display:flex;flex-direction:column;gap:.4rem;overflow-wrap:anywhere}
.tag{border:1px solid var(--line);border-radius:1rem;padding:0 .55rem;font-size:.8rem}
code{display:block;background:var(--bg);border:1px solid var(--line);border-radius:.3rem;padding:.25rem .45rem;font-size:.8rem;overflow-wrap:anywhere;user-select:all}
form.upload{display:grid;gap:.7rem}
form.upload label{display:grid;gap:.2rem;font-weight:600}
form.upload label.check{display:flex;gap:.5rem;align-items:flex-start;font-weight:400}
label.check input{min-height:0;margin-top:.35rem}
input,select{max-width:100%;width:100%}input[type=checkbox]{width:auto}#search input{width:auto}
#error{color:var(--bad);font-weight:600}#notice{color:var(--good);font-weight:600}
#error:empty,#notice:empty{display:none}
.feedback{position:sticky;top:0;z-index:1;background:var(--bg)}.feedback p{margin:0;padding:.4rem 0}
iframe{display:block;width:100%;height:24rem;border:1px solid var(--line);border-radius:.6rem;background:var(--raised)}
`;

const SCRIPT = String.raw`
"use strict";
(function () {
  var MOST_BYTES = 48 * 1024 * 1024;
  var ID = /^[0-9a-f]{16}$/;
  var SHA = /^[0-9a-f]{64}$/;
  // (As the API takes them: three numbers.)
  var VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
  var VISIBILITY = ["private", "unlisted", "public"];
  var LICENSES = {
    "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
    "private": ""
  };
  var TEXT = {
    en: {
      title: "Avatar Library", other: "日本語", about: "Keep VRM avatars, share the ones you may, and use a fixed version of one in ShapeScript.",
      search: "Search", searchLabel: "Search avatars by name or maker", all: "All avatars", mine: "My avatars", back: "← All avatars",
      signIn: "Sign in with X", signOut: "Sign out", signedAs: "Signed in as @{0}", noSignIn: "Signing in is not available right now.",
      signInToUpload: "Sign in to upload avatars and manage your own.", signInForMine: "Sign in to see your avatars.",
      loading: "Loading…", none: "No avatars found.", notFound: "This avatar was not found, or it is private.",
      versions: "Versions", by: "by @{0}",
      private: "Private", unlisted: "Unlisted", public: "Public",
      privateLicense: "Private (no license granted)", licenseLabel: "License", visibility: "Visibility", choose: "Choose a license…",
      privateNote: "Private: only you can preview it. It cannot be shared.",
      preview: "Preview", previewTitle: "Avatar preview", previewHint: "Press a Preview button to see an avatar here.",
      previewLoading: "Loading {0}…", previewSent: "Sent to the preview: {0}", previewFailed: "The preview did not start. Reload the page and try again.",
      copy: "Copy script", copied: "Copied the script line.", copyFailed: "Could not copy. Select the line and copy it yourself.",
      snippet: "ShapeScript line, pinned to this exact file",
      withdraw: "Withdraw", withdrawing: "Withdrawing…", confirm: "Withdraw {0} {1}? Scripts that use this version will stop loading it (a cached copy may last a few minutes), and this version number cannot be used again. Copies already downloaded, and licenses already granted, are not taken back.",
      withdrawn: "Withdrew version {0}.",
      upload: "Upload a new avatar", addVersion: "Upload a new version", immutable: "An uploaded version cannot be changed. To change the file, upload a new version.",
      name: "Name", version: "Version (e.g. 1.0.0)", file: "VRM file (up to 48 MiB)", previewFile: "Preview file", submit: "Upload",
      visibilityHelp: "Unlisted: anyone with the address can get it. Public: also listed in search.",
      rights: "I have the right to share this model (its shape, textures, likeness, and any terms written in the VRM) under the chosen license. I understand others may copy it, and that a CC license cannot be revoked for copies they already have.",
      uploading: "Uploading… keep this page open.", uploaded: "Uploaded version {0}.",
      needName: "Enter a name.", needVersion: "Enter a version like 1.0.0.", needFile: "Choose a .vrm file.", tooBig: "The file is larger than 48 MiB.",
      needLicense: "Choose a license.", needRights: "Confirm that you have the right to share this model.",
      e401: "Sign in to do this.", e403: "You are not allowed to do this.", e404: "Not found.", e409: "That version number was already used, or your library is full. Give a new number, or withdraw a version.", e413: "The file is too large.", e429: "Too many requests. Try again later.", failed: "Something went wrong. Check your connection and try again."
    },
    ja: {
      title: "アバターライブラリ", other: "English", about: "VRM アバターを保管し、権利のあるものは共有して、版を固定したまま ShapeScript で使えます。",
      search: "検索", searchLabel: "名前や作者でアバターを検索", all: "すべてのアバター", mine: "自分のアバター", back: "← すべてのアバター",
      signIn: "X でログイン", signOut: "ログアウト", signedAs: "@{0} でログイン中", noSignIn: "現在ログインは利用できません。",
      signInToUpload: "ログインすると、アバターのアップロードと管理ができます。", signInForMine: "自分のアバターを見るにはログインしてください。",
      loading: "読み込み中…", none: "アバターが見つかりません。", notFound: "このアバターは存在しないか、非公開です。",
      versions: "バージョン一覧", by: "作者 @{0}",
      private: "非公開", unlisted: "限定公開", public: "公開",
      privateLicense: "非公開(利用許諾なし)", licenseLabel: "ライセンス", visibility: "公開範囲", choose: "ライセンスを選択…",
      privateNote: "非公開: 本人がプレビューできるだけで、共有はできません。",
      preview: "プレビュー", previewTitle: "アバターのプレビュー", previewHint: "「プレビュー」ボタンを押すとここに表示されます。",
      previewLoading: "{0} を読み込み中…", previewSent: "プレビューに送りました: {0}", previewFailed: "プレビューを開始できませんでした。ページを再読み込みしてください。",
      copy: "スクリプトをコピー", copied: "スクリプトの行をコピーしました。", copyFailed: "コピーできませんでした。行を選択してコピーしてください。",
      snippet: "このファイルに固定した ShapeScript の行",
      withdraw: "取り下げる", withdrawing: "取り下げ中…", confirm: "{0} {1} を取り下げますか? このバージョンを使うスクリプトは読み込めなくなります(キャッシュが数分残る場合があります)。このバージョン番号は二度と使えません。ダウンロード済みのコピーや、許諾済みのライセンスは取り消せません。",
      withdrawn: "バージョン {0} を取り下げました。",
      upload: "新しいアバターをアップロード", addVersion: "新しいバージョンをアップロード", immutable: "アップロードしたバージョンは変更できません。ファイルを直すには新しいバージョンをアップロードしてください。",
      name: "名前", version: "バージョン(例: 1.0.0)", file: "VRM ファイル(48 MiB まで)", previewFile: "ファイルをプレビュー", submit: "アップロード",
      visibilityHelp: "限定公開: アドレスを知っている人が取得できます。公開: 検索にも表示されます。",
      rights: "このモデル(形状、テクスチャ、肖像、VRM に書かれた利用条件を含む)を、選んだライセンスで共有する権利があります。他の人がコピーできること、入手済みのコピーには CC ライセンスを取り消せないことを理解しています。",
      uploading: "アップロード中… このページを開いたままにしてください。", uploaded: "バージョン {0} をアップロードしました。",
      needName: "名前を入力してください。", needVersion: "1.0.0 のようなバージョンを入力してください。", needFile: ".vrm ファイルを選んでください。", tooBig: "ファイルが 48 MiB を超えています。",
      needLicense: "ライセンスを選んでください。", needRights: "共有する権利があることを確認してください。",
      e401: "ログインしてください。", e403: "この操作は許可されていません。", e404: "見つかりません。", e409: "そのバージョン番号は使用済みか、ライブラリが上限です。別の番号にするか、バージョンを取り下げてください。", e413: "ファイルが大きすぎます。", e429: "リクエストが多すぎます。時間をおいて試してください。", failed: "失敗しました。通信状況を確認してもう一度お試しください。"
    }
  };

  var lang = "en";
  try {
    lang = localStorage.getItem("avatar-lang") || (/^ja/i.test(navigator.language) ? "ja" : "en");
  } catch (error) { /* no storage: the browser's language is not kept */ }
  if (!TEXT[lang]) lang = "en";

  function t(key) {
    var args = arguments;
    return String(TEXT[lang][key]).replace(/\{(\d)\}/g, function (_, n) { return String(args[Number(n) + 1]); });
  }

  // ---- the preview (listened for before anything else can answer) ----
  var isReady;
  var ready = new Promise(function (done) { isReady = done; });
  window.addEventListener("message", function (event) {
    var frame = document.getElementById("preview");
    if (frame && event.source === frame.contentWindow && event.data && event.data.type === "ready") isReady();
  });

  function init() {
    var $ = function (id) { return document.getElementById(id); };
    var url = new URL(location.href);
    var detailId = (url.pathname.match(/^\/avatars\/([0-9a-f]{16})\/?$/) || [])[1] || "";
    var mine = !detailId && url.searchParams.get("mine") === "1";
    var user = null;
    var signIn = false;
    var items = null; // null: not loaded
    var loading = true;
    var asked = 0;
    var previews = 0;
    var uploading = false;
    var messages = { notice: null, error: null, "preview-status": ["previewHint"], "upload-status": null };

    function say(id, parts) {
      messages[id] = parts;
      $(id).textContent = parts ? (parts.text !== undefined ? parts.text : t.apply(null, parts)) : "";
    }
    function clear() { say("notice", null); say("error", null); }
    function fail(error) { say("error", error && error.parts ? error.parts : ["failed"]); }
    function problem(key) { var error = new Error(key); error.parts = [key]; return error; }

    function api(address, options) {
      return fetch(address, Object.assign({ credentials: "same-origin" }, options || {})).then(function (response) {
        return response.json().catch(function () { return null; }).then(function (body) {
          if (response.ok && body) return body;
          var key = "e" + response.status;
          var known = TEXT.en[key] ? key : "failed";
          var error = problem(known);
          // What the server says of it, when the status alone does not.
          if (known === "failed" && body && typeof body.error === "string") error.parts = { text: body.error.slice(0, 300) };
          throw error;
        });
      });
    }

    // Only what is shaped as agreed is shown, fetched or written into a script.
    function valid(a) {
      return !!a && typeof a.id === "string" && ID.test(a.id) &&
        typeof a.name === "string" && typeof a.owner === "string" &&
        typeof a.version === "string" && VERSION.test(a.version) &&
        typeof a.sha256 === "string" && SHA.test(a.sha256) &&
        VISIBILITY.indexOf(a.visibility) >= 0 &&
        Object.prototype.hasOwnProperty.call(LICENSES, a.license) &&
        a.ref === "avatars/" + a.id + "/" + a.version + "/" + a.sha256 + ".vrm";
    }

    function compare(a, b) { return a.localeCompare(b, "en", { numeric: true }); }

    function el(tag, props, children) {
      var node = document.createElement(tag);
      Object.keys(props || {}).forEach(function (key) { node[key] = props[key]; });
      (children || []).forEach(function (child) { if (child) node.appendChild(child); });
      return node;
    }
    var text = function (tag, value, className) { return el(tag, { textContent: value, className: className || "" }); };
    var owns = function (a) { return !!user && a.owner.toLowerCase() === user.handle.toLowerCase(); };
    var licenseName = function (license) { return license === "private" ? t("privateLicense") : license; };
    var size = function (bytes) { return typeof bytes === "number" ? (bytes / 1048576).toFixed(1) + " MiB" : ""; };

    function tags(a) {
      var license = LICENSES[a.license]
        ? el("a", { className: "tag", textContent: a.license, href: LICENSES[a.license], rel: "noopener noreferrer", target: "_blank" })
        : text("span", licenseName(a.license), "tag");
      return el("div", { className: "row" }, [text("span", t(a.visibility), "tag"), license, text("span", size(a.bytes), "quiet")]);
    }

    // ---- preview ----
    function preview(name, bytesOf, button) {
      var mineNow = ++previews;
      clear();
      say("preview-status", ["previewLoading", name]);
      button.disabled = true;
      $("preview-box").scrollIntoView({ block: "nearest" });
      var timer;
      return Promise.resolve().then(bytesOf).then(function (bytes) {
        if (bytes.byteLength > MOST_BYTES) throw problem("tooBig");
        var late = new Promise(function (_, no) { timer = setTimeout(function () { no(problem("previewFailed")); }, 15000); });
        return Promise.race([ready, late]).then(function () {
          if (mineNow !== previews) return;
          $("preview").contentWindow.postMessage({ type: "avatar", bytes: bytes }, "*", [bytes]);
          say("preview-status", ["previewSent", name]);
        });
      }).catch(function (error) {
        if (mineNow !== previews) return;
        say("preview-status", error && error.parts ? error.parts : ["failed"]);
        fail(error);
      }).then(function () {
        clearTimeout(timer);
        button.disabled = false;
      });
    }

    function previewButton(a) {
      var button = el("button", { type: "button", textContent: t("preview") });
      button.setAttribute("aria-label", t("preview") + ": " + a.name + " " + a.version);
      button.addEventListener("click", function () {
        preview(a.name + " " + a.version, function () {
          return fetch("/" + a.ref, { credentials: "same-origin" }).then(function (response) {
            if (!response.ok) throw problem(TEXT.en["e" + response.status] ? "e" + response.status : "failed");
            return response.arrayBuffer();
          });
        }, button);
      });
      return button;
    }

    // ---- lists ----
    function versionCard(a) {
      var line = 'vrm "' + a.ref + '"';
      var shared = a.visibility !== "private";
      var copy = null;
      if (shared) {
        copy = el("button", { type: "button", textContent: t("copy") });
        copy.addEventListener("click", function () {
          clear();
          Promise.resolve().then(function () { return navigator.clipboard.writeText(line); })
            .then(function () { say("notice", ["copied"]); }, function () { say("error", ["copyFailed"]); });
        });
      }
      var withdraw = null;
      if (owns(a)) {
        withdraw = el("button", { type: "button", className: "danger", textContent: t("withdraw") });
        withdraw.addEventListener("click", function () {
          if (!window.confirm(t("confirm", a.name, a.version))) return;
          clear();
          withdraw.disabled = true;
          withdraw.textContent = t("withdrawing");
          api("/api/avatars/" + a.id + "/" + encodeURIComponent(a.version), { method: "DELETE" }).then(function () {
            say("notice", ["withdrawn", a.version]);
            return load();
          }, function (error) {
            withdraw.disabled = false;
            withdraw.textContent = t("withdraw");
            fail(error);
          });
        });
      }
      return el("li", { className: "card" }, [
        text("h3", a.name + " " + a.version),
        text("div", t("by", a.owner), "quiet"),
        tags(a),
        text("div", "SHA-256 " + a.sha256, "quiet"),
        shared ? text("div", t("snippet"), "quiet") : text("div", t("privateNote"), "quiet"),
        shared ? text("code", line) : null,
        el("div", { className: "row" }, [previewButton(a), copy, withdraw])
      ]);
    }

    function summaryCard(versions) {
      var a = versions[0];
      return el("li", { className: "card" }, [
        el("h3", {}, [el("a", { href: "/avatars/" + a.id, textContent: a.name })]),
        text("div", t("by", a.owner) + " · " + a.version, "quiet"),
        tags(a),
        el("div", { className: "row" }, [previewButton(a)])
      ]);
    }

    // Each avatar's versions together, the newest first.
    function grouped() {
      var byId = new Map();
      items.forEach(function (a) {
        if (!byId.has(a.id)) byId.set(a.id, []);
        byId.get(a.id).push(a);
      });
      return Array.from(byId.values()).map(function (versions) {
        return versions.sort(function (a, b) { return compare(b.version, a.version); });
      });
    }

    function render() {
      document.documentElement.lang = lang;
      document.title = t("title") + " — Mulmocast";
      document.querySelectorAll("[data-i18n]").forEach(function (node) { node.textContent = t(node.getAttribute("data-i18n")); });
      Object.keys(messages).forEach(function (id) { say(id, messages[id]); });
      $("preview").title = t("previewTitle");

      $("who").textContent = user ? t("signedAs", user.handle) : "";
      $("sign-out").hidden = !user;
      $("sign-in").hidden = !!user || !signIn;
      var href = "/api/auth/x/start?next=" + encodeURIComponent(location.pathname + location.search);
      $("sign-in").href = href;
      $("upload-sign-in").href = href;

      $("list-view").hidden = !!detailId;
      $("detail-view").hidden = !detailId;
      [["tab-all", !mine], ["tab-mine", mine]].forEach(function (tab) {
        if (tab[1]) $(tab[0]).setAttribute("aria-current", "page");
        else $(tab[0]).removeAttribute("aria-current");
      });
      $("search").hidden = mine;

      var groups = items ? grouped() : [];
      var versions = detailId && groups[0] ? groups[0] : [];
      var latest = versions[0];
      $("detail-name").textContent = latest ? latest.name : "";
      var cards = detailId ? versions.map(versionCard) : groups.map(summaryCard);
      var list = $(detailId ? "versions" : "items");
      list.textContent = "";
      cards.forEach(function (card) { list.appendChild(card); });

      var state = "";
      if (loading) state = t("loading");
      else if (mine && !user) state = t("signInForMine");
      else if (items && !items.length) state = t(detailId ? "notFound" : "none");
      $("state").textContent = state;

      // A version is added by its owner; a new avatar by anybody signed in.
      var may = !detailId || (!!latest && owns(latest));
      $("upload-section").hidden = !may || loading;
      $("upload-heading").textContent = t(detailId ? "addVersion" : "upload");
      $("upload").hidden = !user;
      $("upload-signed-out").hidden = !!user;
      $("upload-sign-in").hidden = !signIn;
      $("upload-no-sign-in").hidden = signIn;
      if (detailId && latest && !$("f-name").value) $("f-name").value = latest.name;
      choices();
    }

    function load() {
      var turn = ++asked;
      var address = detailId ? "/api/avatars/" + detailId
        : mine ? "/api/avatars?mine=1"
        : "/api/avatars?q=" + encodeURIComponent($("q").value.trim());
      if (mine && !user) { items = null; loading = false; render(); return Promise.resolve(); }
      loading = true;
      items = null;
      render();
      return api(address).then(function (body) {
        if (turn !== asked) return;
        items = (Array.isArray(body.items) ? body.items : []).filter(valid);
        if (detailId) items = items.filter(function (a) { return a.id === detailId; });
      }).catch(function (error) {
        if (turn !== asked) return;
        if (detailId && error.parts && error.parts[0] === "e404") items = [];
        else fail(error);
      }).then(function () {
        if (turn !== asked) return;
        loading = false;
        render();
      });
    }

    // ---- upload ----
    // What visibility allows of the license, and whether rights are asked.
    function choices() {
      var shared = $("f-visibility").value !== "private";
      $("license-private").disabled = shared;
      if (shared && $("f-license").value === "private") $("f-license").value = "";
      if (!shared && !$("f-license").value) $("f-license").value = "private";
      $("rights-row").hidden = !shared;
    }
    function chosen() { return $("f-file").files && $("f-file").files[0]; }
    function fileProblem(file) {
      if (!file || !/\.vrm$/i.test(file.name)) return "needFile";
      return file.size > MOST_BYTES ? "tooBig" : "";
    }
    function refuse(key, id) {
      say("error", [key]);
      $(id).focus();
    }

    ["f-visibility", "f-license", "f-file"].forEach(function (id) {
      $(id).addEventListener("change", function () {
        // What was agreed to was said of the choices as they were.
        $("f-rights").checked = false;
        choices();
      });
    });
    $("f-preview").addEventListener("click", function () {
      var file = chosen();
      var wrong = fileProblem(file);
      if (wrong) { clear(); return refuse(wrong, "f-file"); }
      preview(file.name, function () { return file.arrayBuffer(); }, $("f-preview"));
    });
    $("upload").addEventListener("submit", function (event) {
      event.preventDefault();
      if (uploading || !user) return;
      clear();
      var name = $("f-name").value.trim();
      var version = $("f-version").value.trim();
      var visibility = $("f-visibility").value;
      var license = $("f-license").value;
      var file = chosen();
      if (!name) return refuse("needName", "f-name");
      if (!VERSION.test(version)) return refuse("needVersion", "f-version");
      var wrong = fileProblem(file);
      if (wrong) return refuse(wrong, "f-file");
      if (!Object.prototype.hasOwnProperty.call(LICENSES, license)) return refuse("needLicense", "f-license");
      var query = new URLSearchParams({ name: name, version: version, visibility: visibility, license: license });
      if (detailId) query.set("id", detailId);
      if (visibility !== "private") {
        if (!$("f-rights").checked) return refuse("needRights", "f-rights");
        query.set("rights", "1");
      }
      uploading = true;
      $("f-submit").disabled = true;
      say("upload-status", ["uploading"]);
      api("/api/avatars?" + query.toString(), { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file })
        .then(function (body) {
          if (!body.item || !ID.test(body.item.id)) throw problem("failed");
          uploading = false;
          if (!detailId) {
            location.assign("/avatars/" + body.item.id + "?uploaded=" + encodeURIComponent(version));
            return;
          }
          $("upload").reset();
          say("notice", ["uploaded", version]);
          return load();
        })
        .catch(fail)
        .then(function () {
          uploading = false;
          $("f-submit").disabled = false;
          say("upload-status", null);
        });
    });
    window.addEventListener("beforeunload", function (event) {
      if (uploading) { event.preventDefault(); event.returnValue = ""; }
    });

    // ---- the rest ----
    $("lang").addEventListener("click", function () {
      lang = lang === "en" ? "ja" : "en";
      try { localStorage.setItem("avatar-lang", lang); } catch (error) { /* not kept */ }
      render();
    });
    $("sign-out").addEventListener("click", function () {
      clear();
      api("/api/auth/logout", { method: "POST" }).then(function () { location.reload(); }, fail);
    });
    $("search").addEventListener("submit", function (event) {
      event.preventDefault();
      clear();
      var q = $("q").value.trim();
      history.replaceState(null, "", q ? "/avatars?q=" + encodeURIComponent(q) : "/avatars");
      load();
    });

    $("q").value = url.searchParams.get("q") || "";
    var uploaded = url.searchParams.get("uploaded");
    if (uploaded && VERSION.test(uploaded)) say("notice", ["uploaded", uploaded]);
    render();
    api("/api/auth/me").then(function (body) {
      user = body.user && typeof body.user.handle === "string" ? body.user : null;
      signIn = !!body.signIn;
    }).catch(fail).then(load);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
`;

const page = (nonce: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Avatar Library — Mulmocast</title>
<style>${STYLE}</style>
<script nonce="${nonce}">${SCRIPT}</script>
</head>
<body>
<header>
<div><a href="/">Mulmocast</a><h1 data-i18n="title">Avatar Library</h1></div>
<div class="row">
<span id="who" class="quiet"></span>
<a id="sign-in" data-i18n="signIn" href="/api/auth/x/start?next=%2Favatars" hidden>Sign in with X</a>
<button id="sign-out" type="button" data-i18n="signOut" hidden>Sign out</button>
<button id="lang" type="button" data-i18n="other">日本語</button>
</div>
</header>
<div class="layout">
<main>
<noscript><p>This page needs JavaScript. / このページには JavaScript が必要です。</p></noscript>
<p class="quiet" data-i18n="about"></p>
<div class="feedback">
<p id="error" role="alert"></p>
<p id="notice" role="status"></p>
</div>
<div id="list-view">
<nav><a id="tab-all" href="/avatars" data-i18n="all">All avatars</a><a id="tab-mine" href="/avatars?mine=1" data-i18n="mine">My avatars</a></nav>
<form id="search" class="row" role="search">
<input id="q" type="search" maxlength="100" aria-labelledby="search-label">
<span id="search-label" data-i18n="searchLabel" class="quiet"></span>
<button type="submit" data-i18n="search">Search</button>
</form>
<ul id="items" class="cards"></ul>
</div>
<div id="detail-view" hidden>
<a href="/avatars" data-i18n="back">← All avatars</a>
<h2 id="detail-name"></h2>
<p class="quiet" data-i18n="versions"></p>
<ul id="versions" class="cards"></ul>
</div>
<p id="state" class="quiet" role="status"></p>
<section id="upload-section" aria-labelledby="upload-heading" hidden>
<h2 id="upload-heading"></h2>
<p id="upload-signed-out"><span data-i18n="signInToUpload"></span> <a id="upload-sign-in" data-i18n="signIn" href="/api/auth/x/start?next=%2Favatars"></a> <span id="upload-no-sign-in" data-i18n="noSignIn"></span></p>
<form id="upload" class="upload" novalidate hidden>
<p class="quiet" data-i18n="immutable"></p>
<label><span data-i18n="name"></span><input id="f-name" maxlength="100" required></label>
<label><span data-i18n="version"></span><input id="f-version" maxlength="64" placeholder="1.0.0" autocapitalize="off" spellcheck="false" required></label>
<label><span data-i18n="file"></span><input id="f-file" type="file" accept=".vrm" required></label>
<div><button id="f-preview" type="button" data-i18n="previewFile"></button></div>
<label><span data-i18n="visibility"></span><select id="f-visibility" aria-describedby="visibility-help">
<option value="private" data-i18n="private" selected></option>
<option value="unlisted" data-i18n="unlisted"></option>
<option value="public" data-i18n="public"></option>
</select></label>
<span id="visibility-help" class="quiet" data-i18n="visibilityHelp"></span>
<label><span data-i18n="licenseLabel"></span><select id="f-license" required>
<option value="" data-i18n="choose" disabled></option>
<option id="license-private" value="private" data-i18n="privateLicense" selected></option>
<option value="CC0-1.0">CC0 1.0</option>
<option value="CC-BY-4.0">CC BY 4.0</option>
</select></label>
<label id="rights-row" class="check" hidden><input id="f-rights" type="checkbox"><span data-i18n="rights"></span></label>
<div class="row"><button id="f-submit" type="submit" class="main" data-i18n="submit"></button><span id="upload-status" role="status"></span></div>
</form>
</section>
</main>
<aside id="preview-box">
<iframe id="preview" src="/avatar-preview" sandbox="allow-scripts" title="Avatar preview"></iframe>
<p id="preview-status" class="quiet" role="status"></p>
</aside>
</div>
</body>
</html>`;

/** The library's page for `/avatars` and `/avatars/<id>`; null for any other
 *  address. */
export function avatarPage(request: Request): Response | null {
  if (!PATH.test(new URL(request.url).pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("GET only", {
      status: 405,
      headers: { allow: "GET, HEAD" },
    });
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(request.method === "HEAD" ? null : page(nonce), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}
