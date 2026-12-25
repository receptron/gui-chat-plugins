# Mulmo3D の描画

share-site はブラウザの View とローカルの CLI で描画します。
Worker のリリースに Cloud Run のレンダラーの更新は不要です。
[デプロイ手順](../../packages/share-site/README.md#deploying)に従ってください。

更新後は `tools/list` に `render_frames` と `animationReview` が含まれず、
`present_shapescript` で View に作品が届くことを確認します。
音声は通常 `YOMI=view` で処理します。旧設定の `YOMI=on` は引き続き
`ANIMATION_URL` と `ANIMATION_TOKEN` を音声用の `/yomi` に使います。

## 独自ホストで使う場合

share-site では使いません。`render_frames` と `animationReview` は shapescript-mcp の機能のままで、
`McpEnv.animation` を渡すホストで使えます(`packages/shapescript-mcp/README.md` の「A renderer」
「A private renderer over HTTP」、数値は `packages/shapescript-mcp/RENDER-REVIEW.md`)。
この `Dockerfile` 用の最小コンテキストは次のように作ります。

```sh
root="$(pwd)"
yarn build

p="$(mktemp -d)"
cp ops/renderer/Dockerfile "$p/Dockerfile"
mkdir "$p/dist" "$p/scripts"

cd packages/shapescript-mcp
cp dist/animation.html "$p/dist/animation.html"
../../node_modules/.bin/esbuild scripts/renderServer.ts \
  --platform=node --bundle --format=esm \
  --external:puppeteer --external:manifold-3d \
  --target=node24 \
  --outfile="$p/scripts/render.mjs" \
  --banner:js='import { createRequire } from "node:module"; const require=createRequire(import.meta.url);'
cd "$root"
```

`$p` を自分のレジストリ向けにビルドし、自分の環境で動かします。

- `RENDERER_TOKEN`(32文字以上)が必須です。認証はアプリ側の Bearer トークンで行います。ホストは
  `serviceAnimationHost` に渡すサービスで、同じ値を `authorization: Bearer …` として送ります。
- レンダラーは内部に順番待ちの列(描画中1件+待機3件、待機は20秒まで)を持ち、満杯のときは `Retry-After`
  付きの 503 を返します。前段の同時実行数が 1 だとこの列は使われません。
- 前段のタイムアウトは、ホスト側の待ち時間 150 秒以上にしてください。
- パーサーや描画機能を変えたら、同じビルドの `dist/animation.html` を含むイメージに更新します。

`check-decals.mjs` は `render_frames` と `animationReview` を呼ぶ確認用スクリプトです。`endpoint` が
`https://share.mulmocast.com/mcp/shapescript` に固定されているので、本番に対しては失敗します。
使うときは、レンダラーを持つ自分のサーバーのアドレスに書き換えてください。
