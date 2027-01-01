# 地図の航空写真の作り方

街（道・建物・地形）を変えたら作り直す。島全体で約 3,400 枚 × 昼夜、3 タブで 40〜60 分。

1. `python tools/build.py` のあと `tools/aerial/shoot.js` を `public/js/city/_shoot.js` に置き、public/ を配るローカルサーバーを立てる（`POST /<名前>` を `<名前>.jpg` に保存できるもの）
2. ゲームのページを開き、`const m = await import('/js/city/_shoot.js'); await m.init(); await m.tile(0, 0, 1.25); m.all(番号, タブ数)`。
   タブはホスト名を変えて開く（localhost / 127.0.0.1 / b.localhost）。同じホストだと 1 つの処理を取り合って速くならない
   一部だけなら `const [昼, 夜] = await m.tile(x, z, 1.25)`（800m 四方。番号 = 座標 / 800）を `am_<x+100>_<z+100>` / `an_…` で保存
3. `python tools/aerial/pack.py <元画像のフォルダ>` → `src/js/city/assets/map/` と `aerialidx.js`
4. `public/js/city/_shoot.js` を消してから公開

一部だけ変えたとき: 2 の「一部だけなら」で撮り、`python tools/aerial/patch.py <元画像のフォルダ> x,z …` で差し替える（引いた地図の段 1〜3 は変わらない）

小さな物だけ変えたとき（庭のプールなど）: 場所の一覧を json にして、`m.tile(x, z, 1.25, new Set(['街区x,街区z', …]))` でその街区だけを撮り（380 区画で 1 分）、`python tools/aerial/spots.py <元画像のフォルダ> <json>` でその場所だけ切り貼りする（段 0 と段 1）
