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
