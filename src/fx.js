/* 見た目の演出（hud.css とセット）
   - スクロールで要素がふわっと出てくる（最初から見えている所はそのまま）
   - サムネやタイルの上でカーソルの位置がほんのり光る（--mx / --my）
   - トップの数字をカウントアップ */
(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const page = document.body.dataset.page;

  // カーソルの位置
  document.addEventListener("pointermove", (e) => {
    const el = e.target.closest && e.target.closest(".thumb, .fun-tile");
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, { passive: true });

  if (reduce) return;

  // スクロールで出てくる。動画ページは中身を差し替えるので使わない
  if (page !== "watch" && "IntersectionObserver" in window) {
    const SEL = ".sec-head, .feature, .grid > .card, .hscroll, .rank-item, .series, .play-band, .about-inner, .fun-tile, .status, .omikuji, .ach, .howto li";
    const io = new IntersectionObserver((ents) => {
      let n = 0;
      for (const en of ents) {
        if (!en.isIntersecting) continue;
        const el = en.target, d = Math.min(n++, 8) * 70;
        io.unobserve(el);
        el.style.setProperty("--d", `${d}ms`);
        el.classList.add("in");
        // 出終わったら元に戻す（ホバーの動きと混ざらないように）
        setTimeout(() => { el.classList.remove("rv", "in"); el.style.removeProperty("--d"); }, 900 + d);
      }
    }, { rootMargin: "0px 0px -6% 0px" });
    const fold = innerHeight;
    document.querySelectorAll(SEL).forEach((el) => {
      if (el.getBoundingClientRect().top < fold) return;
      el.classList.add("rv");
      io.observe(el);
    });
  }

  // 数字のカウントアップ（「501」「10.3万」など）
  document.querySelectorAll(".stats b").forEach((b) => {
    const text = b.textContent.trim();
    const m = text.match(/^([\d,]+(?:\.\d+)?)(.*)$/);
    if (!m) return;
    const target = parseFloat(m[1].replace(/,/g, ""));
    const dec = (m[1].split(".")[1] || "").length;
    const comma = m[1].includes(",");
    const t0 = performance.now(), dur = 1300;
    const fmt = (v) => {
      const s = v.toFixed(dec);
      return comma ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : s;
    };
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      b.textContent = p < 1 ? fmt(target * e) + m[2] : text;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
})();
