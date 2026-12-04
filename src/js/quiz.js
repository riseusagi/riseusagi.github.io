/* ミニゲーム: サムネクイズ（ぼやけたサムネがだんだんハッキリ → どの動画か当てる） */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = J.esc;
  const game = $("#game");
  const Q = 10, LIMIT = 10; // 問題数・1問の制限時間（秒）
  let pool = [], qs = [], qi = 0, score = 0, correct = 0, t0 = 0, timer = 0, lock = false;

  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const img = (c) => c.vertical ? c.img : `https://i.ytimg.com/vi/${c.video}/hqdefault.jpg`;

  function start() {
    // 同じタイトルの動画が選択肢に並ばないよう、タイトルごとに1本
    const seen = new Set();
    const uniq = shuffle(pool.slice()).filter((c) => !seen.has(c.name) && seen.add(c.name));
    qs = uniq.slice(0, Q).map((c) => {
      const others = shuffle(uniq.filter((x) => x.id !== c.id)).slice(0, 3);
      return { c, choices: shuffle([c, ...others]) };
    });
    qi = 0; score = 0; correct = 0;
    $("#score").textContent = 0;
    next();
  }

  function next() {
    if (qi >= qs.length) return over();
    lock = false;
    const { c, choices } = qs[qi];
    $("#qno").textContent = `${qi + 1} / ${qs.length}`;
    const ox = 20 + Math.random() * 60, oy = 20 + Math.random() * 60;
    game.innerHTML = `<div class="qz-img" id="qimg" style="--ox:${ox}%;--oy:${oy}%;--dur:${LIMIT}s">
        ${c.vertical ? `<div class="qz-bg" style="background-image:url('${esc(img(c))}')"></div>` : ""}
        <img src="${esc(img(c))}" alt="" class="${c.vertical ? "vert" : ""}">
        <span class="badge badge-${c.vtype} qz-kind">${{ video: "動画", short: "ショート", live: "配信" }[c.vtype] || ""}</span></div>
      <div class="qz-time"><i id="qbar"></i></div>
      <div class="qz-choices">${choices.map((x, i) => `<button type="button" data-i="${i}">${esc(x.name)}</button>`).join("")}</div>`;
    const im = $("#qimg img");
    const go = () => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        $("#qimg")?.classList.add("run");
        t0 = performance.now();
        tick();
      }));
    };
    if (im.complete) go(); else { im.onload = go; im.onerror = go; }
  }

  function tick() {
    cancelAnimationFrame(timer);
    const left = Math.max(0, LIMIT - (performance.now() - t0) / 1000);
    const bar = $("#qbar");
    if (bar) bar.style.transform = `scaleX(${left / LIMIT})`;
    if (left <= 0) return pick(-1);
    timer = requestAnimationFrame(tick);
  }

  function pick(i) {
    if (lock) return;
    lock = true;
    cancelAnimationFrame(timer);
    const { c, choices } = qs[qi];
    const left = Math.max(0, LIMIT - (performance.now() - t0) / 1000);
    const btns = [...game.querySelectorAll(".qz-choices button")];
    btns.forEach((b) => (b.disabled = true));
    const ans = choices.indexOf(c);
    btns[ans].classList.add("ok");
    $("#qimg").classList.add("done");
    if (i === ans) {
      const pts = 100 + Math.round((left / LIMIT) * 400);
      score += pts; correct++;
      $("#score").textContent = score;
      $("#qimg").insertAdjacentHTML("beforeend", `<span class="qz-pts">+${pts}</span>`);
      J.sfx.good();
    } else {
      if (i >= 0) btns[i].classList.add("ng");
      J.sfx.bad();
    }
    qi++;
    setTimeout(next, 1500);
  }

  function over() {
    const nb = J.setBest("quiz", score);
    J.setBest("quizCorrect", correct);
    $("#best").textContent = S.best.quiz || 0;
    S.stats.games++;
    const coins = Math.floor(score / 25) * 2; // 2026-12-04 に 2 倍
    game.innerHTML = `<div class="game-start"><h2>${correct === qs.length ? "全問正解！" : "おつかれさま！"}</h2>
      <div class="go-score" style="font-family:var(--pixel);font-size:64px;color:#ffd25a">${score}</div>
      <p>${correct} / ${qs.length} 問 正解${nb ? ' · <span class="nb" style="color:var(--amber)">ベスト更新！</span>' : ""}</p>
      <p>+${coins} コイン</p>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>もう一回</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`;
    if (coins) J.addCoins(coins, `サムネクイズ ${correct}問正解`);
  }

  game.addEventListener("click", (e) => {
    const b = e.target.closest(".qz-choices button");
    if (b) return pick(+b.dataset.i);
    if (e.target.closest("[data-start]")) start();
  });
  addEventListener("keydown", (e) => {
    if (/^[1-4]$/.test(e.key) && qs[qi] && !lock) pick(+e.key - 1);
  });

  J.cards().then(() => {
    pool = J.list.filter((c) => c.kind === "thumb");
    $("#best").textContent = S.best.quiz || 0;
    game.innerHTML = `<div class="game-start"><h2>サムネクイズ</h2>
      <p>ぼやけてズームされたサムネが、だんだんハッキリしていきます。どの動画のサムネか当てよう！</p>
      <div class="rules"><span>・全 ${Math.min(Q, pool.length)} 問、1問 ${LIMIT} 秒</span><span>・早く当てるほど高得点（最大 500 点）</span><span>・スコア ÷ 25 × 2 のコイン（キー 1〜4 でも答えられます）</span></div>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>スタート</button></div></div>`;
  });
})();
