---
name: movie-director
description: ShapeScript の短編動画や製品広告を、絵コンテから試写、ショットの修正、音声付きの出力まで制作するときに使う。
---

# ShapeScript で短編を監督する

完成時に観客に伝えたいことを一文で決める。依頼に合わせて尺、画面比、音、納品形式を決め、指定がなければ仮の値を明記して試写まで進める。

## ショット表を作る

1. ショットごとに、名前、主役、カメラの動き、フレーム数、入りの転換、音のきっかけを書く。
2. 場面を `.shape` にし、編集を `.movie.json` にする。[編集形式](../../docs/TIMELINE.md)と[カメラの例](../../CAMERA-SHOTS.md)を参照する。MCP の `list_shots`、`search_shots`、`get_shot` でカメラの記述を作り、`get_timeline` で尺を確認できる。
3. 総フレーム数は各ショットの長さの合計から重なりを引く。転換は後から入るショットに指定する。音楽に合わせる場合、1 拍は `fps × 60 ÷ tempo` フレーム。端数は曲の先頭からの累計で丸める。
4. [文字と図解](../../OVERLAYS.md)は画面比ごとに確認する。音は曲の `.shape`、WAV、複数音源の `.cues.json` で指定できる。複数ショットの場面内の音が自動で混ざるとは限らない。
5. 転換は `cut` / `dissolve` / `wipe` / `fadeBlack` / `luma`。`luma` は去るショットの明るさの順に進むディゾルブで、`order` (`bright` か `dark`) と `softness` (0〜1) を [LUMA](../../docs/LUMA.md) に従って指定する。作例は `luma.movie.json`。

## 作例で試写する

リポジトリのルートで `yarn build` 後、`packages/shapescript-mcp` で実行する。Chromium、FFmpeg、ffprobe が必要。下記は[架空の腕時計 NOVA / 01](../../examples/movie/watch/README.md)の例。出力先には新しい名前を使う。

```sh
W=../shapescript/examples/movie/watch
node --import tsx scripts/render-movie.ts "$W/watch.movie.json" --storyboard board.png
node --import tsx scripts/render-movie.ts "$W/watch.movie.json" --draft -o draft.mp4 --audio "$W/music.shape"
node --import tsx scripts/review-movie.ts draft.mp4
```

| ショット   | 見せるもの                   | フレーム | 開始 |
| ---------- | ---------------------------- | -------- | ---- |
| `macro`    | 文字盤とテンプへの接写       | 144      | 0    |
| `assembly` | 部品がケースに収まる様子     | 240      | 132  |
| `orbit`    | 完成した時計の周囲を回る視点 | 240      | 360  |
| `hero`     | 全体像と製品名               | 132      | 588  |

24 fps で 756 フレームから 3 回の転換を各 12 フレーム引くと、720 フレームで 30 秒。96 拍/分では 1 拍 15 フレーム。最後の転換が終わる 600 フレーム目で曲調が変わる。

## エディタで直す

[動画エディタ](../../../shapescript-mcp/editor/README.md) (`yarn editor`) でショットの並べ替え、長さ、転換 (`luma` の `order` と `softness` を含む) を画面で直せる。

- カメラ: **Camera** で動きを検索して選び、**Try** でステージ上だけで試す (**Cancel** か他の編集で元に戻る)。良ければ **Apply** で反映する。Apply は取り消せる編集。
- 音: 字幕 (`.vtt`) と音のきっかけ (`.cues.json`) のトラックがある。**Sound: off** を **on** にして **Play** すると、きっかけの音を再生位置から聞ける。場面自体の音は鳴らず、きっかけだけが鳴る。
- オフライン: `yarn editor:build` の後に `yarn editor:export -o 新しい名前.html` で、サーバーもネットワークも要らない 1 ファイルのエディタを書き出せる ([手順](../../../shapescript-mcp/EDITOR-EXPORT.md))。`--watch` で NOVA / 01 の作例を同梱する。既存のファイルは `--force` なしでは置き換えない。

## 見て直す

絵コンテで主役の大きさと文字の切れを確認し、試写で動きと音のタイミングを確認する。検査の JSON と一覧画像で暗転、白飛び、長い静止、音声の欠落を探す。緩やかな転換は検出できない場合がある。編集表の境界前・途中・後を直接見る。指摘が意図した演出なら理由を残す。

```sh
node --import tsx scripts/render-movie.ts "$W/watch.movie.json" --shot hero --audio "$W/music.shape" -o hero.mp4
node --import tsx scripts/render-movie.ts "$W/watch.movie.json" -o output.mp4 --audio "$W/music.shape"
node --import tsx scripts/review-movie.ts output.mp4
```

修正は影響する区間を先に出力し、尺が変わったら後続の音と転換も再確認する。書き出し後に映像と音声の長さ、色、字幕、転換を確認し、再生できる映像、再編集用の素材、検査結果を渡す。ホストが動画機能を提供する場合の手順は [MCP での動画制作](../../../shapescript-mcp/MOVIE-MCP.md) を参照する。
