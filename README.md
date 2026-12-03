# じゅうゲーマース2。 公式サイト

YouTube チャンネル [じゅうゲーマース2。(@jjjjjjjuuuuuuugames)](https://www.youtube.com/@jjjjjjjuuuuuuugames) の公式サイトです。
動画・ショート・配信アーカイブを、1本ずつの専用ページで埋め込み再生できます。

公開URL: https://riseusagi.github.io/

## できること

- **トップ**: 最新動画、新着、ショート、人気ランキング、シリーズ（幻想的なMODサバイバル / DonutSMP）、配信アーカイブ、チャンネル紹介
- **すべての動画** (`/videos/`): 種類タブ（動画・ショート・配信）、タイトルや #タグ の検索、シリーズ絞り込み、並べ替え
- **動画ごとの専用ページ** (`/v/<動画ID>/`): YouTube 埋め込みプレイヤー、説明文、タグ、共有ボタン（コピー / X / LINE）、次に再生リスト
- **連続再生**: 動画が終わると、ページを読み直さずに次の動画へ自動で切り替わります（シリーズは話数順）。オン/オフはプレイヤー下のスイッチで
- ショートは縦型のまま表示、SNS で共有したときのサムネイル（OGP）も動画ごとに出ます

## あそび機能（カード・ガチャ・ミニゲーム）

データ（コイン・カード・実績）は見ている人のブラウザ（localStorage）に保存されます。サーバーは使いません。

- **カード 約100種類**: ネタ場面（73）＋動画のサムネ（25）＋スペシャル（4）。レア度は N / R / SR / SSR / UR / LEGEND
  - ネタカード: 動画のおもしろい場面。その場面を再生すると手に入る（動画ページ下の「この動画のカード」に一覧）
  - サムネカード: このサイトでその動画を少し見ると手に入る。レア度は再生回数の順位で自動
  - スペシャル: LEGEND（ガチャで 0.5%）、ブルーダイヤ（ダイヤ掘り 3000 点）、大吉（おみくじ）、隠しカード
- **カード図鑑** (`/cards/`)、**ガチャ** (`/gacha/`, 1回は何回でも無料・10連は900コインで SR 以上確定)
- **あそぶ** (`/fun/`): レベル、毎日ボーナス、おみくじ、実績、ミニゲーム
  - ハイ＆ロー（再生回数が多いのはどっち）、サムネクイズ、ダイヤ掘り（60 秒の採掘ゲーム）
- コイン: 視聴 1 分 +5、はじめて見た動画 +30、ネタ場面 +20、ゲームのスコア、実績、毎日ボーナス

### カードのルール

- **カードにじゅうゲーマース2のマイクラスキンを映さない**（三人称の姿・一人称の腕や手も）。例外は「編集が全て逆のMinecraft」(415_qQqU07o) だけ
- 呼び方は「じゅうゲーマース2」で統一。昔のタイトルにある別の呼び名は `build.py` の `OLD_NAMES` で置き換えて表示
- 名前（ゲーム内の ID 表示）や視聴者のチャット欄も映さない（`crop` で外すか `blur` でモザイク）

### ネタカードの作り方

1. `python tools/scenes.py [動画ID ...]` … 自動字幕と音量から盛り上がった瞬間を探し、候補の静止画と一覧画像を `work/scenes/` に作る（動画は `D:\ytsite_work` に一時保存。環境変数 `SCENES_VIDEO_DIR` で変更可）
2. 字幕を読んでネタになる場面を選び、`data/scenes.json` に書く: `ft`（絵にするコマの秒）・`t`（再生を始める秒）・名前・セリフ・レア度・★、必要なら `crop`（0〜1 の割合 `[x0, y0, x1, y1]`）と `blur`
3. `python tools/scenes.py --frames` … `ft` のコマを YouTube から高画質（HLS）で切り出す
4. `python tools/scenes.py --export` … 切り抜いてカード画像を `src/cards/` に書き出す（その後 `build.py`）

サムネカードは `data/scenes.json` の `thumb_cards` に入っている動画だけ（スキンが映っていないと確認したもの）。新しい動画は毎日の自動更新でサイトには載りますが、サムネカードはサムネを確認してから `thumb_cards` に足します。

## 自動更新のしくみ

GitHub Actions（`.github/workflows/pages.yml`）が **毎日 6:00（日本時間）** に動きます。

1. `tools/fetch_videos.py` が YouTube から動画リストを取得して `data/videos.json` を更新（新しい動画だけ説明文などを取りに行く）
2. 変わっていればコミット
3. `tools/build.py` がサイトを `public/` に生成して GitHub Pages に公開

すぐ反映したいときは、GitHub の **Actions → 動画リストを更新して公開 → Run workflow** を押してください。

## 「YouTubeで再生」と出る動画について

YouTube 側で「埋め込みを許可」がオフになっている動画は、このサイトでは再生できないので「YouTube で見る」ボタンを出しています。
YouTube Studio → 該当の動画 → 詳細 → 「すべて表示」→ **埋め込みを許可** にチェックを入れると、次の自動更新でこのサイトでも再生できるようになります。

## 手元で動かす

```powershell
pip install yt-dlp
python tools/fetch_videos.py   # 動画リストを取得
python tools/build.py          # public/ にサイトを生成
python -m http.server 5190 --directory public
```

- シリーズの追加は `tools/build.py` の `SERIES`（タイトルに含まれる言葉で判定）
- SNS 共有用画像 `src/assets/og.jpg` は `python tools/make_og.py <DotGothic16-Regular.ttf>` で作り直せます
- 見た目は `src/style.css`、動きは `src/app.js`
- あそび機能は `src/fun.js`・`src/fun.css`（共通）と `src/js/*.js`（ページごと）。全カードはビルド時に `public/cards.json` へ
