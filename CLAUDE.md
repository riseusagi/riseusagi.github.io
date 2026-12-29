# じゅうゲーマース2。 公式サイト

くわしい仕様とこれまでの決めごとは `README.md`。長いので、さわる機能の名前で `grep` してから読む。仕様を変えたら README の該当箇所も直す。

## 作業の流れ（スマホ・クラウドでも PC でも同じ）

持ち主はスマホの Claude アプリから頼むことがある。ローカルで開いて確かめてもらうことはできないので、画像で見せる。

1. 始める前に最新の `main` を取り込む（毎朝 6:00 に自動コミットが入り、PC からも push される）
2. `src/`・`tools/build.py`・`data/` を直す。`public/` は生成物なので直接さわらない
3. `python tools/build.py` でサイトを作る（追加の pip は不要）
4. `node tools/preview.mjs /変えたページ/` で撮る。エラーが出たら直す。使い方はファイルの先頭
   - ふつうはスマホの縦画面。`--land` で横、`--pc` でパソコン
   - ゲームは `--eval` で始めてから撮る。例: `node tools/preview.mjs --land --wait 9000 --eval "document.querySelector('#oc-go').click(); document.querySelector('canvas').scrollIntoView()" /fun/city/`
5. `work/preview/` の画像を自分で見て確かめ、持ち主に送る
6. **`main` に push すると、そのまま本番に公開される**。公開してよいと言われてから push する。それまでは作業ブランチに push しておく

## クラウドではできないこと（ネットワークの設定や PC のファイルが必要）

- YouTube につなぐ作業: `tools/fetch_videos.py`、`tools/scenes.py`（ネタカード作り）。動画リストの更新だけなら GitHub の Actions →「動画リストを更新して公開」→ Run workflow でスマホからもできる
- 撮影では YouTube のサムネと動画は映らず、マーケットは通信エラーの表示になる（正常）
- 3D ゲームの速さ（fps）は GPU がないので測れない。操作感と速さは公開後に実機で見てもらう
- `market/` の API は GitHub に push しても更新されない（Vercel へ別に出す）。手順は README の「API を更新するとき」、鍵は PC だけにある
