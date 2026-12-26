/* カードガチャページ */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  // 一連の演出は画面タップでスキップできる（スキップ中の wait はすぐ終わる）
  let skipReq = false, skippable = false;
  // 演出中に押し始めたタップ／クリックは、その後の click で次を引いたりカードを開いたりしない
  let downBusy = false;
  const wakers = new Set();
  const wait = (ms) => new Promise((r) => {
    if (skipReq) return r();
    const f = () => { clearTimeout(t); wakers.delete(f); r(); };
    const t = setTimeout(f, ms);
    wakers.add(f);
  });
  function skip() {
    if (!skippable || skipReq) return;
    skipReq = true;
    stage.classList.add("skipping");
    [...wakers].forEach((f) => f());
  }
  const stage = $("#stage"), pack = $("#pack"), burst = $("#burst"), rays = $("#rays");
  const btnOne = $("#one"), btnTen = $("#ten"), btnHund = $("#hundred");
  let busy = false;

  // LEGEND（隠しカード）は通常コンプリートの後だけ出る
  const pool = () => J.list.filter((c) => c.gacha !== false && (!c.hidden || J.complete()));
  function table() {
    const p = pool();
    const rs = Object.keys(J.RARITY).filter((r) => p.some((c) => c.rarity === r));
    const sum = rs.reduce((a, r) => a + J.RARITY[r].rate, 0);
    return rs.map((r) => ({ r, rate: (J.RARITY[r].rate / sum) * 100, cards: p.filter((c) => c.rarity === r) }));
  }
  function roll(minOrder = 0) {
    const rs = table().filter((x) => J.RARITY[x.r].order >= minOrder);
    const sum = rs.reduce((a, x) => a + x.rate, 0);
    let x = Math.random() * sum;
    for (const it of rs) {
      x -= it.rate;
      if (x <= 0) return it.cards[Math.floor(Math.random() * it.cards.length)];
    }
    const last = rs[rs.length - 1].cards;
    return last[Math.floor(Math.random() * last.length)];
  }

  function controls() {
    // 一連の演出中は一連ボタンを押せるまま（押すとスキップ）。disabled だとスマホでタップが届かない
    btnOne.disabled = busy && !skippable;
    // 文字は重ねた 2 つの span（一連／スキップ）を is-skip で切り替える
    btnOne.classList.toggle("is-skip", busy && skippable);
    btnOne.setAttribute("aria-label", busy && skippable ? "スキップ" : "一連");
    btnTen.disabled = busy || S.coins < J.PRICE.ten;
    btnHund.disabled = busy || S.coins < J.PRICE.hundred;
  }

  function showPack() {
    stage.querySelector(".results")?.remove();
    stage.querySelector(".gacha-sum")?.remove();
    rays.classList.remove("go");
    pack.hidden = false;
    pack.className = "pack idle";
    pack.innerHTML = J.cardHTML({}, { back: true, label: "GACHA" }) + J.cardHTML({}, { back: true, label: "GACHA" });
  }

  // 一連はコインを使わず何回でも、10連と100連はコイン
  async function pull(n) {
    if (busy) return;
    if (n > 1 && !J.spend(n === 100 ? J.PRICE.hundred : J.PRICE.ten)) {
      const b = n === 100 ? btnHund : btnTen;
      b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
      J.notify("<b>コインが足りません</b><span>一連を引いたり、動画やミニゲームで集めよう</span>", "", 2600);
      J.sfx.bad();
      return;
    }
    busy = true;
    S.stats.pulls += n;
    const got = [];
    for (let i = 0; i < n; i++) got.push(roll());
    // 10 枚ごとに SR 以上を 1 枚保証（10連は 1 枚、100連は 10 枚）
    for (let i = 0; i + 10 <= n; i += 10) if (!got.slice(i, i + 10).some((c) => J.RARITY[c.rarity].order >= 3)) got[i + 9] = roll(3);
    const best = got.reduce((a, c) => (J.RARITY[c.rarity].order > J.RARITY[a.rarity].order ? c : a));
    const bo = J.RARITY[best.rarity].order;
    // スキップできるのは一連だけ。SSR 以上が出たときは演出を最後まで見せる
    skipReq = false;
    skippable = n === 1 && bo < 4;
    controls();
    stage.classList.toggle("can-skip", skippable);

    // ため → ピカッ
    showPack();
    pack.className = "pack charge";
    stage.style.setProperty("--glow", bo >= 4 ? J.RARITY[best.rarity].color : "#3347ff");
    J.sfx.flip();
    await wait(bo >= 4 ? 1300 : 800);
    burst.classList.remove("go"); void burst.offsetWidth; burst.classList.add("go");
    if (bo >= 4) { rays.classList.add("go"); J.sfx.rare(); } else J.sfx.pop();
    pack.hidden = true;

    // 結果（最初は裏向き）
    // レア度のコインはめくったときに 1 枚ずつ（最後にまとめて加算）
    let coins = 0, newN = 0;
    const res = got.map((c) => {
      const r = J.giveCard(c.id, { quiet: true, noCheck: true });
      if (r.isNew) newN++;
      coins += r.coin;
      return r;
    });
    const wrap = document.createElement("div");
    wrap.className = "results n" + n;
    wrap.innerHTML = res.map(({ card: c, isNew }) => {
      const o = J.RARITY[c.rarity].order;
      return `<div class="slot ${o >= 4 ? "glow-" + c.rarity + " big-rar" : ""}" data-id="${c.id}" role="button" tabindex="0" aria-label="カードをめくる">
        <span class="slot-coin rar-${c.rarity}">+${J.RARITY[c.rarity].coin}</span>
        <div class="flip"><div class="face back">${J.cardHTML({}, { back: true })}</div><div class="face front">${J.cardHTML(c, { isNew })}</div></div></div>`;
    }).join("");
    // 100連は縦に長いので、結果のまとめを上に出す（めくっている間は場所だけ取っておく）
    const sum = document.createElement("p");
    sum.className = "gacha-sum";
    if (n === 100) { sum.classList.add("top"); sum.textContent = "めくっています…"; stage.append(sum); }
    stage.append(wrap);
    const slots = [...wrap.children];
    for (const [i, s] of slots.entries()) { if (n < 100 || i % 10 === 0) await wait(i ? 70 : 150); s.classList.add("show"); }
    await wait(350);
    // 1 枚ずつめくる（レアはちょっと溜める）
    for (const [i, s] of slots.entries()) {
      if (s.classList.contains("open")) continue;
      const c = J.by[s.dataset.id];
      const o = J.RARITY[c.rarity].order;
      if (o >= 4) await wait(n === 100 ? 160 : 450);
      flip(s, n === 100 && o < 4 && i % 4 > 0);
      await wait(n === 100 ? (o >= 4 ? 220 : 30) : n === 10 ? (o >= 4 ? 420 : 160) : 300);
    }
    const cnt = n === 100 ? Object.keys(J.RARITY).map((r) => [r, got.filter((c) => c.rarity === r).length]).filter((x) => x[1]).map(([r, k]) => `<span class="rar-${r}">${r} ${k}</span>`).join(" · ") + "<br>" : "";
    sum.innerHTML = `${cnt}NEW <b>${newN}</b> 枚 · レア度のコイン <b>+${coins}</b> · カードを押すとくわしく見られます`;
    if (n < 100) stage.append(sum);
    if (coins) { J.addCoins(coins, "ガチャのカード", true); J.sfx.coin(); }
    J.checkAch();
    J.save(true);
    stage.classList.remove("can-skip");
    // スキップしたら 0.4 秒はクールダウン（連打で次を引いたりカードを開いたりしないように）
    if (skipReq) await new Promise((r) => setTimeout(r, 400));
    skipReq = skippable = false;
    stage.classList.remove("skipping");
    busy = false;
    controls();
    rates();
  }

  function flip(s, silent) {
    if (s.classList.contains("open")) return;
    s.classList.add("open");
    const c = J.by[s.dataset.id];
    const o = J.RARITY[c.rarity].order;
    if (o >= 6) J.sfx.legend(); else if (o >= 4) J.sfx.rare(); else if (!silent) J.sfx.flip();
    const card = s.querySelector(".face.front .tcard");
    if (card) J.tilt(card);
  }

  // 演出中に画面のどこかをタップしたらスキップ
  document.addEventListener("pointerdown", () => { downBusy = busy; if (busy) skip(); }, true);
  // キーボードの click は detail が 0（pointerdown が無い）
  const fromBusyTap = (e) => e.detail > 0 && downBusy;
  stage.addEventListener("click", (e) => {
    const s = e.target.closest(".slot");
    if (s) {
      // SSR 以上は演出中に先にめくれない（溜めてからめくる）
      if (!s.classList.contains("open")) { if (!(busy && J.RARITY[J.by[s.dataset.id].rarity].order >= 4)) flip(s); }
      else if (!busy && !fromBusyTap(e)) J.openCard(s.dataset.id);
      return;
    }
    if (e.target.closest("#pack") && !busy && !fromBusyTap(e)) {
      pull(1);
    }
  });
  stage.addEventListener("keydown", (e) => {
    const s = e.target.closest(".slot");
    if (s && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); s.click(); }
  });
  btnOne.addEventListener("click", (e) => {
    if (busy || fromBusyTap(e)) { skip(); return; }
    pull(1);
  });
  btnTen.addEventListener("click", () => pull(10));
  btnHund.addEventListener("click", () => pull(100));

  let ratesKey = "";
  function rates() {
    const key = J.complete() + ":" + pool().length;
    if (key === ratesKey) return;
    ratesKey = key;
    $("#rates").innerHTML = `<table><tr><th>レア度</th><th>確率</th><th>種類</th><th>1枚あたり</th><th>コイン</th></tr>${table().map((x) =>
      `<tr><td class="rar-${x.r}">${x.r}</td><td>${x.rate.toFixed(1)}%</td><td>${x.cards.length}</td><td>${(x.rate / x.cards.length).toFixed(2)}%</td><td>+${J.RARITY[x.r].coin}</td></tr>`).join("")}</table>
      <p class="muted">動画のカードはガチャでしか出ません。ガチャで出るのは全 ${pool().length} 種類。${J.complete() ? "通常コンプリートで LEGEND が出るようになりました。" : ""}</p>`;
  }
  J.cards().then(() => {
    rates();
    showPack();
    controls();
  });
  document.addEventListener("jg:change", controls);
  setInterval(controls, 1500);
})();
