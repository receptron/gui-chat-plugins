# ShapeScript レンダラー 本番デプロイ手順(ローカル実行)

対象: Cloud Run `shapescript-render`(project `mulmoserver` / `asia-northeast1`)と、share-site の Cloudflare Worker。
デプロイ元は `local/shape-prod-1217`(commit `03c7d6d`)。`gcloud` と `wrangler` の認証が必要です。
コマンドは、特記がなければリポジトリのルートで、**同じシェル**のまま順に実行してください。

## 更新対象の判断

`yarn deploy` で更新されるのは Worker と View です。パーサー、描画機能、画像転送を変更した場合は、同じビルドの `dist/animation.html` を含む Cloud Run も更新してください。新構文の追加時はレンダラーを先に更新します。既存の本番設定を維持するイメージ更新には、手順3の deploy の代わりに次を使えます。

```sh
gcloud run services update shapescript-render --project mulmoserver --region asia-northeast1 --image "$image"
```

## 1. ビルドと最小コンテキストの作成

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

## 2. イメージのビルド

タグは毎回一意にします(現行は `v128`。上書きしないこと)。

```sh
tag="v128-$(date +%Y%m%d-%H%M%S)"
image="asia-northeast1-docker.pkg.dev/mulmoserver/shapescript/renderer:$tag"

gcloud builds submit "$p" --project mulmoserver --region asia-northeast1 --tag "$image"
```

## 3. Cloud Run へのデプロイ

先に現在のリビジョンを控えます(ロールバック用)。

```sh
gcloud run services describe shapescript-render --project mulmoserver --region asia-northeast1 \
  --format='yaml(status.traffic,status.url)'
```

```sh
gcloud run deploy shapescript-render \
  --project mulmoserver --region asia-northeast1 \
  --image "$image" \
  --service-account=shapescript-render@mulmoserver.iam.gserviceaccount.com \
  --set-secrets=RENDERER_TOKEN=shapescript-renderer-token:1 \
  --cpu=2 --memory=4Gi --concurrency=1 \
  --max-instances=2 --min-instances=0 --timeout=160 \
  --allow-unauthenticated
```

`--allow-unauthenticated` は意図どおりです。認証はアプリ側の Bearer トークンで行います。

レンダラーは内部に順番待ちの列(描画中1件+待機3件、待機は20秒まで)を持ち、満杯のときは `Retry-After` 付きの 503 を返します。`--concurrency=1` のままではこの列は使われず、混雑時は Cloud Run 自身の 429(`Retry-After` なし)になります。列を有効にするには `--concurrency=4` にします(描画は各インスタンスで常に1件ずつ)。`--timeout=160` は Worker 側の待ち時間 150 秒以上を保ってください。単一フレームの 1280px 対応はレンダラー側の検証も変わるため、Worker より先にレンダラーを更新します。詳細は `packages/shapescript-mcp/RENDER-REVIEW.md`。

## 4. Worker のデプロイ

設定は `packages/share-site/worker/wrangler.toml`(`03c7d6d` 版)を使います。更新時も次を**必ず残してください**。

- 独立した `/mcp/yomiscript` ルート(`src/site.ts`、`worker/worker.ts`)
- レート制限 `YOMI_LIMIT` と変数 `YOMI_ORIGIN`(`wrangler.toml`)

シークレット `YOMI_SERVICE_KEY`、`ANIMATION_URL`、`ANIMATION_TOKEN` は設定済みなので、再登録は不要です。
値をファイル、ログ、この文書に書かないでください。`ANIMATION_TOKEN` は Cloud Run の `RENDERER_TOKEN` と一致している必要があります。

```sh
cd packages/share-site
wrangler deployments list --config worker/wrangler.toml   # 現行バージョンIDを控える
wrangler deploy --config worker/wrangler.toml
cd "$root"
```

## 5. 確認

### 認証なしは 401

```sh
url="$(gcloud run services describe shapescript-render --project mulmoserver --region asia-northeast1 --format='value(status.url)')"
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$url/" \
  -H 'content-type: application/json' -d '{}'
# 期待値: 401
```

### 公開エンドポイントの `render_frames`

```sh
curl -sS https://share.mulmocast.com/mcp/shapescript \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"render_frames","arguments":{"script":"cube","times":[0]}}}'
```

期待値: エラー(`error` / `isError`)がなく、画像が返ること。Worker → Cloud Run の認証もこれで確認できます。
あわせて `/mcp/yomiscript` が引き続き応答することを、接続済みのホストから確認してください。

### デカールとアニメーションの動作確認

リポジトリルートで次を実行します。通常の球の静止画と回転モデルの animationReview を本番で検証します。`--golf` 付きでは公開部品 snakajima/golf-ball@1.0 に5枚のデカールを貼り、3フレームとレビューを確認します。作品は公開しません。

```sh
node --import tsx ops/renderer/check-decals.mjs --golf
```

出力された decal-sphere.png と decal-ball.png で赤い H が見えることを確認します。

## 6. ロールバック

Cloud Run(手順 3 で控えたリビジョンに戻す):

```sh
gcloud run revisions list --service shapescript-render --project mulmoserver --region asia-northeast1
gcloud run services update-traffic shapescript-render --project mulmoserver --region asia-northeast1 \
  --to-revisions=<旧リビジョン名>=100
```

この後はトラフィックが固定されます。次のデプロイを反映するには `update-traffic ... --to-latest` を実行してください。

Worker(手順 4 で控えたバージョンに戻す):

```sh
cd packages/share-site
wrangler rollback <旧バージョンID> --config worker/wrangler.toml
cd "$root"
```

ロールバック後は、手順 5 を再実行してください。
