/* ミニゲーム: ハイ＆ロー（再生回数が多いのはどっち？） */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = J.esc;
  const game = $("#game");
  let pool = [], left = null, right = null, streak = 0, lock = false;

  const thumb = (c) => c.vertical ? c.img : `https://i.ytimg.com/vi/${c.video}/hqdefault.jpg`;
  const pickOther = (not) => {
    const cand = pool.filter((c) => !not.includes(c.id));
    return cand[Math.floor(Math.random() * cand.length)];
  };
  const side = (c, id, hide) => `<div class="hl-side" id="${id}">
    ${c.vertical ? `<div class="hl-bg" style="background-image:url('${esc(thumb(c))}')"></div>` : ""}
    <img src="${esc(thumb(c))}" alt="" class="${c.vertical ? "vert" : ""}">
    ${hide ? '<div class="hl-q">?</div>' : ""}
    <div class="hl-info"><div class="hl-title">${esc(c.name)}</div><div class="hl-views">${hide ? "？" : c.views.toLocaleString()}<small>回</small></div></div></div>`;

  function start() {
    streak = 0;
    $("#streak").textContent = 0;
    left = pool[Math.floor(Math.random() * pool.length)];
    right = pickOther([left.id]);
    draw();
  }

  function draw() {
    lock = false;
    game.innerHTML = `<div class="hl">${side(left, "L")}<div class="hl-vs">VS</div>
      <div>${side(right, "R", true)}<div class="hl-btns">
        <button class="btn btn-primary" type="button" data-a="hi">▲ 多い</button>
        <button class="btn btn-ghost" type="button" data-a="lo">▼ 少ない</button></div></div></div>
      <p class="muted" style="text-align:center;margin:14px 0 0">右の動画の再生回数は、左より <b>多い</b>？ <b>少ない</b>？（キーボード ↑ / ↓ でもOK）</p>`;
  }

  async function answer(a) {
    if (lock || !right) return;
    lock = true;
    const ok = right.views === left.views || (a === "hi" ? right.views > left.views : right.views < left.views);
    const R = $("#R"), v = $(".hl-views", R);
    $(".hl-q", R)?.remove();
    // カウントアップ
    const to = right.views, t0 = performance.now();
    await new Promise((res) => {
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 600);
        v.innerHTML = `${Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString()}<small>回</small>`;
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
    v.classList.add("count");
    R.classList.add(ok ? "ok" : "ng");
    if (ok) {
      J.sfx.good();
      streak++;
      $("#streak").textContent = streak;
      await new Promise((r) => setTimeout(r, 850));
      left = right;
      right = pickOther([left.id]);
      draw();
    } else {
      J.sfx.bad();
      await new Promise((r) => setTimeout(r, 900));
      over();
    }
  }

  function over() {
    const nb = J.setBest("highlow", streak);
    $("#best").textContent = S.best.highlow || 0;
    const coins = streak * 20; // 2026-12-04 に 2 倍
    S.stats.games++;
    const el = document.createElement("div");
    el.className = "game-over";
    el.innerHTML = `<div><h2>ざんねん！</h2><p>連続正解</p><div class="go-score">${streak}</div>
      ${nb && streak ? '<p class="nb">ベスト更新！</p>' : `<p>ベスト ${S.best.highlow || 0}</p>`}
      <p>${coins ? `+${coins} コイン` : "1問正解するとコインがもらえます"}</p>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-retry>もう一回</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`;
    game.append(el);
    if (coins) J.addCoins(coins, `ハイ＆ロー ${streak}連続正解`);
  }

  game.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (b) return answer(b.dataset.a);
    if (e.target.closest("[data-retry], [data-start]")) start();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); answer("hi"); }
    if (e.key === "ArrowDown") { e.preventDefault(); answer("lo"); }
  });

  J.cards().then(() => {
    pool = J.list.filter((c) => c.kind === "thumb");
    $("#best").textContent = S.best.highlow || 0;
    game.innerHTML = `<div class="game-start"><h2>ハイ＆ロー</h2>
      <p>左の動画と右の動画、YouTube での再生回数が多いのはどっち？</p>
      <div class="rules"><span>・正解すると右の動画が左にきて、次の勝負へ</span><span>・1回まちがえたら終わり</span><span>・連続正解 × 20 コイン</span></div>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>スタート</button></div></div>`;
  });
})();
