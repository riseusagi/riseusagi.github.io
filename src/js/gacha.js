/* カードガチャページ */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const stage = $("#stage"), pack = $("#pack"), burst = $("#burst"), rays = $("#rays");
  const btnFree = $("#free"), btnOne = $("#one"), btnTen = $("#ten");
  let busy = false;

  const pool = () => J.list.filter((c) => c.gacha !== false);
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
    btnFree.hidden = !!S.daily.freeGacha;
    btnOne.disabled = busy || S.coins < J.PRICE.one;
    btnTen.disabled = busy || S.coins < J.PRICE.ten;
    btnFree.disabled = busy;
  }

  function showPack() {
    stage.querySelector(".results")?.remove();
    stage.querySelector(".gacha-sum")?.remove();
    rays.classList.remove("go");
    pack.hidden = false;
    pack.className = "pack idle";
    pack.innerHTML = J.cardHTML({}, { back: true, label: "GACHA" }) + J.cardHTML({}, { back: true, label: "GACHA" });
  }

  async function pull(n, how) {
    if (busy) return;
    if (how === "free") {
      if (S.daily.freeGacha) return;
      S.daily.freeGacha = 1;
    } else if (!J.spend(n === 10 ? J.PRICE.ten : J.PRICE.one)) {
      const b = n === 10 ? btnTen : btnOne;
      b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
      J.notify("<b>コインが足りません</b><span>動画を見たりミニゲームで集めよう</span>", "", 2600);
      J.sfx.bad();
      return;
    }
    busy = true;
    controls();
    S.stats.pulls += n;
    const got = [];
    for (let i = 0; i < n; i++) got.push(roll());
    // 10連は SR 以上を 1 枚保証
    if (n === 10 && !got.some((c) => J.RARITY[c.rarity].order >= 3)) got[9] = roll(3);
    const best = got.reduce((a, c) => (J.RARITY[c.rarity].order > J.RARITY[a.rarity].order ? c : a));
    const bo = J.RARITY[best.rarity].order;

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
    let dupCoins = 0, newN = 0;
    const res = got.map((c) => {
      const r = J.giveCard(c.id, { quiet: true, noCheck: true });
      if (r.isNew) newN++; else dupCoins += 10;
      return r;
    });
    const wrap = document.createElement("div");
    wrap.className = "results " + (n === 10 ? "n10" : "n1");
    wrap.innerHTML = res.map(({ card: c, isNew }) => {
      const o = J.RARITY[c.rarity].order;
      return `<div class="slot ${o >= 4 ? "glow-" + c.rarity + " big-rar" : ""}" data-id="${c.id}" role="button" tabindex="0" aria-label="カードをめくる">
        <div class="flip"><div class="face back">${J.cardHTML({}, { back: true })}</div><div class="face front">${J.cardHTML(c, { isNew })}</div></div></div>`;
    }).join("");
    stage.append(wrap);
    const slots = [...wrap.children];
    for (const [i, s] of slots.entries()) { await wait(i ? 70 : 150); s.classList.add("show"); }
    await wait(350);
    // 1 枚ずつめくる（レアはちょっと溜める）
    for (const s of slots) {
      if (s.classList.contains("open")) continue;
      const c = J.by[s.dataset.id];
      const o = J.RARITY[c.rarity].order;
      if (o >= 4) await wait(450);
      flip(s);
      await wait(n === 10 ? (o >= 4 ? 420 : 160) : 300);
    }
    const sum = document.createElement("p");
    sum.className = "gacha-sum";
    sum.innerHTML = `NEW <b>${newN}</b> 枚` + (dupCoins ? ` · ダブり <b>+${dupCoins}</b> コイン` : "") + " · カードを押すとくわしく見られます";
    stage.append(sum);
    if (dupCoins) J.addCoins(dupCoins, "ダブりカード", true);
    J.checkAch();
    J.save(true);
    busy = false;
    controls();
  }

  function flip(s) {
    if (s.classList.contains("open")) return;
    s.classList.add("open");
    const c = J.by[s.dataset.id];
    const o = J.RARITY[c.rarity].order;
    if (o >= 6) J.sfx.legend(); else if (o >= 4) J.sfx.rare(); else J.sfx.flip();
    const card = s.querySelector(".face.front .tcard");
    if (card) J.tilt(card);
  }

  stage.addEventListener("click", (e) => {
    const s = e.target.closest(".slot");
    if (s) {
      if (!s.classList.contains("open")) flip(s);
      else if (!busy) J.openCard(s.dataset.id);
      return;
    }
    if (e.target.closest("#pack") && !busy) {
      if (!S.daily.freeGacha) pull(1, "free"); else pull(1);
    }
  });
  stage.addEventListener("keydown", (e) => {
    const s = e.target.closest(".slot");
    if (s && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); s.click(); }
  });
  btnFree.addEventListener("click", () => pull(1, "free"));
  btnOne.addEventListener("click", () => pull(1));
  btnTen.addEventListener("click", () => pull(10));

  J.cards().then(() => {
    $("#rates").innerHTML = `<table><tr><th>レア度</th><th>確率</th><th>種類</th><th>1枚あたり</th></tr>${table().map((x) =>
      `<tr><td class="rar-${x.r}">${x.r}</td><td>${x.rate.toFixed(1)}%</td><td>${x.cards.length}</td><td>${(x.rate / x.cards.length).toFixed(2)}%</td></tr>`).join("")}</table>
      <p class="muted">ガチャで出ないカード: ${J.list.filter((c) => c.gacha === false).map((c) => J.esc(c.hint || c.name)).join(" / ")}</p>`;
    showPack();
    controls();
  });
  document.addEventListener("jg:change", controls);
  setInterval(controls, 1500);
})();
