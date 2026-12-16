/* あそぶページ（ステータス・デイリー・おみくじ・実績・設定） */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = J.esc;

  const prog = () => { const v = J.visible(); return `${v.filter((c) => J.owned(c.id)).length} / ${v.length}`; };
  function status() {
    const lv = J.level(), cur = J.levelXp(lv), nxt = J.levelXp(lv + 1);
    const pct = Math.min(100, ((S.earned - cur) / (nxt - cur)) * 100);
    $("#st-main").innerHTML = `<div class="st-lv"><b>Lv.${lv}</b><span>${esc(J.title(lv))}</span></div>
      <div class="st-bar"><i style="width:${pct}%"></i></div>
      <div class="st-sub"><span>次のレベルまで <b>${(nxt - S.earned).toLocaleString()}</b></span>
      <span>カード <b>${prog()}</b></span>
      <span>見た動画 <b>${Object.keys(S.watchDone).length}</b></span>
      <span>来た日数 <b>${S.stats.days}</b></span></div>
      <div class="jg-xentry"><button type="button" class="btn btn-ghost btn-sm" data-jg-exchange="yen" data-jg-to="coin">両替所（コイン・GTA のお金・アリーナのソウル）</button></div>`;
    $("#daily").hidden = !!S.daily.bonus;
    $("#dex-count").textContent = `${prog()} 種類あつめた`;
    $("#mute").textContent = `効果音: ${S.mute ? "オフ" : "オン"}`;
  }

  function achs() {
    const list = J.achList();
    const done = list.filter((a) => S.ach[a.id]).length;
    $("#ach-count").textContent = `${done} / ${list.length} 達成`;
    $("#ach").innerHTML = list.map((a) => {
      const ok = !!S.ach[a.id];
      const name = a.secret && !ok ? "？？？" : a.realName || a.name;
      return `<div class="ach${ok ? " done" : ""}"><i>${ok ? "🏆" : a.secret ? "❓" : "🏆"}</i><div><b>${esc(name)}</b><span>${esc(a.desc)}</span><em>+${a.coins} コイン${ok ? ` · ${esc(S.ach[a.id])}` : ""}</em></div></div>`;
    }).join("");
  }

  // ---------- おみくじ ----------
  const FORTUNES = [
    { r: "大吉", w: 10, coins: 100, cls: "omi-dk", msg: "最高の一日になりそう！" },
    { r: "中吉", w: 18, coins: 50, msg: "いい感じ。ガチャを回すならいまかも" },
    { r: "小吉", w: 22, coins: 30, msg: "ちょっといいことがありそう" },
    { r: "吉", w: 25, coins: 20, msg: "ふつうがいちばん" },
    { r: "末吉", w: 15, coins: 10, msg: "あとからじわじわ良くなる" },
    { r: "凶", w: 10, coins: 5, cls: "omi-kyo", msg: "溶岩に気をつけて…（なぐさめの5コイン）" },
  ];
  const BLOCKS = ["ダイヤモンド鉱石", "桜の木", "ランタン", "TNT", "スライムブロック", "エンドロッド", "ネザライト", "苔ブロック", "紫水晶", "ジャック・オ・ランタン", "金のリンゴ", "水バケツ"];
  const pickW = (list) => {
    let x = Math.random() * list.reduce((a, f) => a + f.w, 0);
    return list.find((f) => (x -= f.w) <= 0) || list[0];
  };

  function omiView(o, anim) {
    const f = FORTUNES.find((x) => x.r === o.r) || FORTUNES[3];
    const v = J.by["t-" + o.vid];
    $("#omi-result").className = "omi-result" + (anim ? " pop" : "");
    $("#omi-result").innerHTML = `<h3 class="${f.cls || ""}">${f.r}</h3><p class="omi-msg">${esc(f.msg)}</p>
      <div class="omi-luck"><span>ラッキーブロック <b>${esc(o.block)}</b></span>
      ${v ? `<span>ラッキー動画 <a href="${J.ROOT}v/${v.video}/"><b>${esc(v.name)}</b></a></span>` : ""}</div>
      <p class="muted">また明日引けます</p>`;
    $("#omi-box").disabled = true;
  }

  function omiIdle() {
    $("#omi-result").innerHTML = `<h3>？</h3><p class="omi-msg">筒をクリックして、今日の運勢をうらなおう</p><button class="btn btn-primary" type="button" id="omi-btn">おみくじを引く</button>`;
  }

  async function draw() {
    if (S.daily.omikuji) return;
    const f = pickW(FORTUNES);
    const thumbs = J.list.filter((c) => c.kind === "thumb");
    const o = { r: f.r, block: BLOCKS[Math.floor(Math.random() * BLOCKS.length)], vid: thumbs.length ? thumbs[Math.floor(Math.random() * thumbs.length)].video : "" };
    S.daily.omikuji = o;
    J.save(true);
    const box = $("#omi-box");
    box.disabled = true;
    box.classList.add("shake");
    for (let i = 0; i < 8; i++) setTimeout(() => J.sfx.dig(), i * 120);
    await new Promise((r) => setTimeout(r, 1100));
    box.classList.remove("shake");
    omiView(o, true);
    if (f.r === "大吉") {
      J.sfx.rare();
      S.flags.daikichi = J.today();
    } else if (f.r === "凶") J.sfx.bad(); else J.sfx.good();
    setTimeout(() => { J.addCoins(f.coins, `おみくじ「${f.r}」`); J.checkAch(); }, 900);
  }

  $("#omi-box").addEventListener("click", draw);
  document.addEventListener("click", (e) => { if (e.target.closest("#omi-btn")) draw(); });
  $("#daily").addEventListener("click", () => {
    if (S.daily.bonus) return;
    S.daily.bonus = 1;
    J.addCoins(100, "今日のボーナス");
    status();
  });
  $("#mute").addEventListener("click", () => { S.mute = !S.mute; J.save(true); status(); if (!S.mute) J.sfx.click(); });
  $("#reset").addEventListener("click", () => {
    if (confirm("コイン・カード・実績など、このサイトのあそびデータをすべて消します。もとに戻せません。消しますか？")) J.reset();
  });

  J.cards().then(() => {
    status();
    achs();
    if (S.daily.omikuji) omiView(S.daily.omikuji); else omiIdle();
  });
  document.addEventListener("jg:change", () => { status(); achs(); });
  setInterval(() => { if (J.list.length) { status(); achs(); } }, 2000);
})();
