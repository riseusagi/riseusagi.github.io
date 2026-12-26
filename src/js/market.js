/* マーケット（コインでカードを売り買い）。サーバーとのやりとりは fun.js の JG.market */
(() => {
  "use strict";
  const J = window.JG, S = J.S, M = J.market;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = J.esc;
  const yen = (n) => Number(n).toLocaleString("ja-JP");
  const RAR_ORDER = ["LEGEND", "UR", "SSR", "SR", "R", "N"];
  const MAX = M.MAX_PRICE;

  let listings = [], mine = [], tab = "buy", picked = null, loaded = false, busy = false;
  const ERR = {
    network: "サーバーにつながりませんでした。少し待ってからもう一度どうぞ",
    gone: "そのカードはもう売れたか、取り下げられました",
    coins: "コインが足りません",
    too_many: "出品できるのは 1 人 20 枚までです",
    market_full: "マーケットがいっぱいです。少し待ってからどうぞ",
    bad_price: "値段が正しくありません",
    bad_card: "このカードは出品できません",
    slow_down: "操作が早すぎます。少し待ってからどうぞ",
    not_ready: "マーケットは準備中です",
    own: "自分の出品は買えません",
    price: "値段が変わりました。もう一度たしかめてください",
  };
  const errText = (e) => ERR[e && e.code] || "うまくいきませんでした。もう一度どうぞ";
  function showErr(e) {
    J.notify(`<b>マーケット</b><span>${esc(errText(e))}</span>`, "", 3800);
    J.sfx.bad();
  }

  const ago = (t) => {
    const m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? "たった今" : m < 60 ? `${m} 分前` : m < 1440 ? `${Math.floor(m / 60)} 時間前` : `${Math.floor(m / 1440)} 日前`;
  };
  const left = (t) => {
    const h = Math.max(0, Math.ceil((t + 7 * 864e5 - Date.now()) / 3600000));
    return h >= 24 ? `のこり ${Math.floor(h / 24)} 日` : `のこり ${h} 時間`;
  };

  // ---------- 読み込み ----------
  async function refresh() {
    try {
      const [b, s] = await Promise.all([M.browse(), M.used ? M.sync(true) : null]);
      listings = b.listings || [];
      if (s) mine = s.mine || [];
      loaded = true;
      $("#mk-error").hidden = true;
    } catch (e) {
      $("#mk-error").hidden = false;
      $("#mk-error").textContent = errText(e);
    }
    render();
  }

  // ---------- 表示 ----------
  function item(l, own) {
    const c = J.by[l.c];
    if (!c) return "";
    const has = J.owned(c.id);
    const act = own
      ? `<button class="btn btn-ghost btn-sm" type="button" data-cancel="${esc(l.id)}">取り下げる</button>`
      : `<button class="btn btn-gold btn-sm" type="button" data-buy="${esc(l.id)}"${S.coins < l.p ? " disabled" : ""}>買う</button>`;
    return `<div class="mk-item${own ? " own" : ""}">
  <div class="mk-card">${J.cardHTML(c)}</div>
  <div class="mk-meta">
    <span class="mk-price">${J.COIN_SVG}<b>${yen(l.p)}</b></span>
    <span class="mk-sub">${own ? `自分の出品 · ${left(l.t)}` : `出品者 #${esc(l.i)} · ${ago(l.t)}`}</span>
    <span class="mk-sub">${has ? `所持 ${has} 枚` : `<em>まだ持っていない</em>`}</span>
  </div>
  ${act}
</div>`;
  }

  // 検索・レア度・持っていないカードだけ（買う・ショップ共通）
  function pass(c) {
    const q = $("#q").value.trim().toLowerCase(), rar = $("#rar").value, notown = $("#notown").checked;
    if (!c) return false;
    if (rar && c.rarity !== rar) return false;
    if (notown && J.owned(c.id)) return false;
    if (q && !(c.name + " " + (c.sub || "")).toLowerCase().includes(q)) return false;
    return true;
  }
  function renderBuy() {
    const ids = new Set(mine.map((l) => l.id));
    const sort = $("#sort").value;
    let list = listings.filter((l) => pass(J.by[l.c]));
    list.sort(sort === "cheap" ? (a, b) => a.p - b.p || b.t - a.t : sort === "high" ? (a, b) => b.p - a.p || b.t - a.t : (a, b) => b.t - a.t);
    $("#buy-list").innerHTML = list.map((l) => item(l, ids.has(l.id))).join("");
    $("#buy-empty").hidden = !loaded || list.length > 0;
    $("#buy-empty").innerHTML = (listings.length ? "この条件の出品はありません。" : "いま出品されているカードはありません。") +
      `<br><button class="btn btn-ghost btn-sm" type="button" data-tab="shop">ショップを見る（どのカードもいつでも買えます）</button>`;
    $("#n-buy").textContent = listings.length || "";
  }

  // 公式ショップ（決まった値段。持っていないカードも LEGEND も買える）
  function renderShop() {
    const sort = $("#sort").value;
    const list = M.shopItems().filter(pass);
    const ro = (c) => RAR_ORDER.indexOf(c.rarity);
    list.sort(sort === "cheap" ? (a, b) => M.shopPrice(a) - M.shopPrice(b) || a.no - b.no
      : sort === "high" ? (a, b) => M.shopPrice(b) - M.shopPrice(a) || a.no - b.no
      : (a, b) => ro(a) - ro(b) || (a.no || 0) - (b.no || 0));
    $("#shop-list").innerHTML = list.map((c) => {
      const p = M.shopPrice(c), has = J.owned(c.id);
      return `<div class="mk-item">
  <div class="mk-card">${J.cardHTML(c)}</div>
  <div class="mk-meta">
    <span class="mk-price">${J.COIN_SVG}<b>${yen(p)}</b></span>
    <span class="mk-sub">公式ショップ</span>
    <span class="mk-sub">${has ? `所持 ${has} 枚` : `<em>まだ持っていない</em>`}</span>
  </div>
  <button class="btn btn-gold btn-sm" type="button" data-shop="${esc(c.id)}"${S.coins < p ? " disabled" : ""}>買う</button>
</div>`;
    }).join("");
    $("#shop-empty").hidden = list.length > 0;
  }

  function renderMine() {
    $("#mine-list").innerHTML = mine.slice().sort((a, b) => b.t - a.t).map((l) => item(l, true)).join("");
    $("#mine-empty").hidden = !loaded || mine.length > 0;
    $("#n-mine").textContent = mine.length || "";
    const m = M.used ? M.state : null;
    $("#mk-stats").innerHTML = m
      ? `売れた <b>${m.sold}</b> 枚 · 売上 <b>${yen(m.income)}</b> コイン · 買った <b>${m.bought}</b> 枚 · 出品中 <b>${mine.length}</b> / 20 枚`
      : "まだ出品も購入もしていません。";
    $("#mk-me").textContent = m && m.sid ? `あなたの出品者番号 #${m.sid}` : "";
  }

  // 出品できるカード（持っている動画のカード）
  function sellable() {
    return J.list.filter((c) => M.tradable(c) && J.owned(c.id))
      .sort((a, b) => RAR_ORDER.indexOf(a.rarity) - RAR_ORDER.indexOf(b.rarity) || a.no - b.no);
  }
  function renderSell() {
    const list = sellable();
    if (picked && !J.owned(picked)) picked = null;
    $("#sell-pick").innerHTML = list.map((c) => `<button class="dex-item${c.id === picked ? " on" : ""}" type="button" data-pick="${esc(c.id)}" aria-label="${esc(c.name)} を選ぶ">${J.cardHTML(c, { count: J.owned(c.id) })}</button>`).join("");
    $("#sell-empty").hidden = list.length > 0;
    const f = $("#sell-form");
    const c = picked && J.by[picked];
    if (!c) {
      f.innerHTML = `<p class="mk-hint">右（スマホでは下）のカードから、出品するカードを選んでください。</p>`;
      return;
    }
    const min = M.floorPrice(c), has = J.owned(c.id);
    const same = listings.filter((l) => l.c === c.id).map((l) => l.p);
    const low = same.length ? Math.min(...same) : 0;
    const def = Math.max(min, low || J.RARITY[c.rarity].coin * 5);
    f.innerHTML = `<div class="mk-form-card">${J.cardHTML(c)}</div>
<label class="mk-field"><span>値段（${yen(min)} 〜 ${yen(MAX)} コイン）</span>
  <span class="mk-input">${J.COIN_SVG}<input type="number" id="price" inputmode="numeric" min="${min}" max="${MAX}" step="1" value="${def}"></span></label>
<p class="mk-hint">${same.length ? `いま出品中の同じカード: ${same.length} 枚（いちばん安くて ${yen(low)} コイン）` : "いま同じカードは出品されていません。"}</p>
${has === 1 ? `<p class="mk-warn">最後の 1 枚です。出品中は図鑑で「まだ持っていない」になります。</p>` : `<p class="mk-hint">出品すると所持が ${has} 枚 → ${has - 1} 枚になります。</p>`}
<button class="btn btn-gold" type="button" id="do-sell">この値段で出品する</button>`;
    J.tilt($(".mk-form-card .tcard", f));
  }

  function render() {
    renderBuy();
    renderMine();
    if (tab === "shop") renderShop();
    if (tab === "sell") renderSell();
  }

  function setTab(t) {
    tab = t;
    $$("#mk-tabs .tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    for (const k of ["buy", "shop", "sell", "mine"]) $("#p-" + k).hidden = k !== t;
    $("#buy-tools").hidden = t !== "buy" && t !== "shop";
    if (t === "shop") renderShop();
    if (t === "sell") renderSell();
  }

  // ---------- 操作 ----------
  async function run(fn) {
    if (busy) return;
    busy = true;
    document.body.classList.add("mk-busy");
    try { await fn(); } catch (e) { showErr(e); } finally {
      busy = false;
      document.body.classList.remove("mk-busy");
    }
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t && (t.closest("#mk-tabs") || t.closest(".empty"))) { setTab(t.dataset.tab); return; }

    // ショップで買う: 1 回目で値段の確認、2 回目で買う
    const sb = e.target.closest("[data-shop]");
    if (sb) {
      const c = J.by[sb.dataset.shop];
      if (!c) return;
      const p = M.shopPrice(c);
      if (S.coins < p) { showErr({ code: "coins" }); return; }
      if (!sb.dataset.sure) {
        sb.dataset.sure = "1";
        sb.textContent = `${yen(p)} コインで買う？`;
        sb.classList.add("sure");
        setTimeout(() => { if (sb.isConnected) { delete sb.dataset.sure; sb.textContent = "買う"; sb.classList.remove("sure"); } }, 3500);
        return;
      }
      try { M.shopBuy(c.id); } catch (err) { showErr(err); }
      render();
      return;
    }

    const pk = e.target.closest("[data-pick]");
    if (pk) { picked = pk.dataset.pick; renderSell(); J.sfx.click(); $("#sell-form").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }

    // 買う: 1 回目で値段の確認、2 回目で買う
    const bb = e.target.closest("[data-buy]");
    if (bb) {
      const l = listings.find((x) => x.id === bb.dataset.buy);
      if (!l) return;
      if (S.coins < l.p) { showErr({ code: "coins" }); return; }
      if (!bb.dataset.sure) {
        bb.dataset.sure = "1";
        bb.textContent = `${yen(l.p)} コインで買う？`;
        bb.classList.add("sure");
        setTimeout(() => { if (bb.isConnected) { delete bb.dataset.sure; bb.textContent = "買う"; bb.classList.remove("sure"); } }, 3500);
        return;
      }
      run(async () => {
        try {
          await M.buy(l);
        } catch (err) {
          if (err.code === "gone" || err.code === "price") await refresh();
          throw err;
        }
        listings = listings.filter((x) => x.id !== l.id);
        render();
        refresh();
      });
      return;
    }

    const cb = e.target.closest("[data-cancel]");
    if (cb) {
      if (!cb.dataset.sure) {
        cb.dataset.sure = "1";
        cb.textContent = "取り下げる？";
        setTimeout(() => { if (cb.isConnected) { delete cb.dataset.sure; cb.textContent = "取り下げる"; } }, 3500);
        return;
      }
      run(async () => {
        await M.cancel(cb.dataset.cancel);
        mine = mine.filter((x) => x.id !== cb.dataset.cancel);
        listings = listings.filter((x) => x.id !== cb.dataset.cancel);
        render();
        refresh();
      });
      return;
    }

    if (e.target.closest("#do-sell")) {
      const c = J.by[picked];
      const p = Number($("#price").value);
      const min = M.floorPrice(c);
      if (!Number.isInteger(p) || p < min || p > MAX) { showErr({ code: "bad_price" }); $("#price").focus(); return; }
      run(async () => {
        const l = await M.list(c.id, p);
        J.notify(`<span class="nc-card">${J.cardHTML(c, { mini: true })}</span><span><b>出品しました</b><span>${esc(c.name)} · ${yen(p)} コイン</span></span>`, "note-card r-" + c.rarity, 4000);
        J.sfx.pop();
        mine.push(l);
        listings.push(l);
        picked = J.owned(c.id) ? c.id : null;
        render();
        renderSell();
        refresh();
      });
    }
  });
  for (const id of ["#q", "#rar", "#sort", "#notown"]) $(id).addEventListener("input", () => { renderBuy(); if (tab === "shop") renderShop(); });
  // 売れた・戻ってきたなどでカードやコインが変わったら描き直す
  document.addEventListener("jg:change", () => { if (loaded) render(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && loaded) refresh(); });
  setInterval(() => { if (!document.hidden && !busy) refresh(); }, 60000);

  J.cards().then(() => {
    // カード詳細の「マーケットに出品」から来たら、そのカードを選んだ状態で出品タブを開く
    const want = new URLSearchParams(location.search).get("sell");
    if (want && J.owned(want) && M.tradable(J.by[want])) { picked = want; setTab("sell"); }
    else if (location.hash === "#shop") setTab("shop");
    render();
    refresh();
  });
})();
