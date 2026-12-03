/* じゅうゲーマース2。 公式サイト
   - 「◯日前」表示、横スクロールのボタン
   - 一覧ページ: 種類タブ・検索・シリーズ・並べ替え
   - 動画ページ: YouTube 埋め込み、連続再生（ページを読み直さずに次の動画へ切り替える） */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const page = document.body.dataset.page;

  // ---------- 共通 ----------
  function ago(iso) {
    const t = Date.parse(iso);
    if (!t) return null;
    const s = (Date.now() - t) / 1000;
    if (s < 60) return "たった今";
    const m = s / 60, h = m / 60, d = h / 24;
    if (m < 60) return `${Math.floor(m)}分前`;
    if (h < 24) return `${Math.floor(h)}時間前`;
    if (d < 7) return `${Math.floor(d)}日前`;
    if (d < 30) return `${Math.floor(d / 7)}週間前`;
    if (d < 365) return `${Math.floor(d / 30)}か月前`;
    return `${Math.floor(d / 365)}年前`;
  }
  function fillAgo(root = document) {
    $$("time[data-ago]", root).forEach((el) => {
      const a = ago(el.getAttribute("datetime"));
      if (a) { el.title = el.textContent; el.textContent = a; }
    });
  }
  fillAgo();

  function toast(msg) {
    let t = $(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  $$("[data-hscroll]").forEach((box) => {
    const track = $(".hs-track", box);
    const [prev, next] = [$(".prev", box), $(".next", box)];
    const update = () => {
      if (!prev) return;
      prev.disabled = track.scrollLeft < 8;
      next.disabled = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
    };
    $$(".hs-btn", box).forEach((b) => b.addEventListener("click", () => {
      track.scrollBy({ left: Number(b.dataset.dir) * track.clientWidth * 0.85, behavior: "smooth" });
    }));
    track.addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    update();
  });

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      toast("リンクをコピーしました");
    } catch {
      prompt("このリンクをコピーしてください", b.dataset.copy);
    }
  });

  // ---------- 一覧ページ ----------
  if (page === "list") {
    const grid = $("#grid"), cards = $$(".card", grid);
    const q = $("#q"), sort = $("#sort"), series = $("#series");
    const tabs = $$(".tab");
    const norm = (s) => (s || "").normalize("NFKC").toLowerCase().trim();
    const params = new URLSearchParams(location.search);
    q.value = params.get("q") || "";
    series.value = params.get("series") || "";
    const tabFromHash = () => {
      const h = location.hash.slice(1);
      return ["video", "short", "live"].includes(h) ? h : "all";
    };
    let tab = tabFromHash();

    function apply() {
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
      $$(".nav a").forEach((a) => a.removeAttribute("aria-current"));
      const navKey = tab === "short" ? "short" : tab === "live" ? "live" : "videos";
      $(`.nav a[data-nav="${navKey}"]`)?.setAttribute("aria-current", "page");
      grid.classList.toggle("is-short", tab === "short");
      const words = norm(q.value).split(/\s+/).filter(Boolean);
      const s = series.value;
      let shown = cards.filter((c) =>
        (tab === "all" || c.dataset.type === tab) &&
        (!s || c.dataset.series === s) &&
        words.every((w) => c.dataset.search.includes(w.replace(/^[#＃]/, "")))
      );
      const key = sort.value;
      shown.sort((a, b) =>
        key === "popular" ? b.dataset.views - a.dataset.views
        : key === "old" ? a.dataset.date.localeCompare(b.dataset.date)
        : b.dataset.date.localeCompare(a.dataset.date));
      cards.forEach((c) => (c.hidden = true));
      shown.forEach((c) => { c.hidden = false; grid.append(c); });
      $("#count").textContent = `${shown.length} 本`;
      $("#empty").hidden = shown.length > 0;
      const p = new URLSearchParams();
      if (q.value) p.set("q", q.value);
      if (s) p.set("series", s);
      history.replaceState(null, "", location.pathname + (p.size ? "?" + p : "") + (tab !== "all" ? "#" + tab : ""));
    }
    tabs.forEach((t) => t.addEventListener("click", () => { tab = t.dataset.tab; apply(); }));
    q.addEventListener("input", apply);
    sort.addEventListener("change", apply);
    series.addEventListener("change", apply);
    addEventListener("hashchange", () => { tab = tabFromHash(); apply(); });
    apply();
  }

  // ---------- 動画ページ ----------
  if (page === "watch") {
    const binge = $("#binge");
    binge.checked = localStorage.getItem("binge") !== "0";
    binge.addEventListener("change", () => {
      localStorage.setItem("binge", binge.checked ? "1" : "0");
      toast(binge.checked ? "連続再生: オン" : "連続再生: オフ");
    });

    let player = null, apiPromise = null;
    const watch = () => $("#watch");
    // ?t=秒 で途中から再生（カード図鑑の「この場面を見る」など）
    const tParam = () => Math.max(0, parseInt(new URLSearchParams(location.search).get("t"), 10) || 0);
    let startAt = tParam();

    function loadApi() {
      if (window.YT && window.YT.Player) return Promise.resolve();
      if (!apiPromise) {
        apiPromise = new Promise((res) => {
          window.onYouTubeIframeAPIReady = res;
          const s = document.createElement("script");
          s.src = "https://www.youtube.com/iframe_api";
          document.head.append(s);
        });
      }
      return apiPromise;
    }

    async function startPlayer(autoplay) {
      const vid = watch().dataset.vid;
      if (watch().dataset.embed === "0") return;
      await loadApi();
      if (player) { player.loadVideoById({ videoId: vid, startSeconds: startAt }); startAt = 0; return; }
      $(".facade")?.remove();
      const start = startAt;
      startAt = 0;
      player = new YT.Player("yt-target", {
        host: "https://www.youtube-nocookie.com",
        videoId: vid,
        playerVars: { autoplay: autoplay ? 1 : 0, playsinline: 1, rel: 0, ...(start ? { start } : {}) },
        events: {
          onReady: (e) => { if (autoplay) e.target.playVideo(); },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.ENDED && binge.checked) goNext();
          },
        },
      });
    }

    function goNext() {
      const next = $("#pb-nav [data-next]");
      if (next) swapTo(next.href, true);
    }

    // 次の動画ページの HTML を取ってきて、プレイヤーはそのままに中身だけ差し替える
    async function swapTo(href, push) {
      document.body.classList.add("swapping");
      let doc;
      try {
        const res = await fetch(href);
        if (!res.ok) throw new Error(res.status);
        doc = new DOMParser().parseFromString(await res.text(), "text/html");
      } catch {
        location.href = href;
        return;
      }
      const nw = $("#watch", doc);
      const cur = watch();
      const wasEmbed = cur.dataset.embed !== "0";
      Object.assign(cur.dataset, nw.dataset);
      $("#watch-info").replaceWith($("#watch-info", doc));
      $("#upnext").replaceWith($("#upnext", doc));
      $("#pb-nav").replaceWith($("#pb-nav", doc));
      $("#watch-bg").replaceWith($("#watch-bg", doc));
      const stage = $("#stage"), nstage = $("#stage", doc);
      stage.className = nstage.className;
      $(".stage-blur", stage).replaceWith($(".stage-blur", nstage));
      document.title = doc.title;
      ["description", "og:title", "og:url", "og:image"].forEach((n) => {
        const sel = n.startsWith("og:") ? `meta[property="${n}"]` : `meta[name="${n}"]`;
        const a = $(sel), b = $(sel, doc);
        if (a && b) a.content = b.content;
      });
      $('link[rel="canonical"]').href = $('link[rel="canonical"]', doc).href;
      if (push) history.pushState({ swap: true }, "", href);
      fillAgo($("#watch"));
      document.body.classList.remove("swapping");
      if (scrollY > 200) scrollTo({ top: 0, behavior: "smooth" });

      startAt = tParam();
      document.dispatchEvent(new CustomEvent("jg:swap", { detail: { vid: cur.dataset.vid } }));
      const isEmbed = cur.dataset.embed !== "0";
      if (player && isEmbed && wasEmbed) {
        player.loadVideoById({ videoId: cur.dataset.vid, startSeconds: startAt });
        startAt = 0;
      } else {
        // 埋め込み不可の動画との行き来はプレイヤーを作り直す
        if (player) { player.destroy(); player = null; }
        $("#frame").replaceWith($("#frame", doc));
        if (isEmbed && wasEmbed === false && binge.checked) startPlayer(true);
      }
    }

    document.addEventListener("click", (e) => {
      if (e.target.closest(".facade")) { startPlayer(true); return; }
      const a = e.target.closest("a[data-swap]");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      // プレイヤーが動いているときだけページ内で切り替え（自動再生を止めないため）
      if (player || watch().dataset.embed === "0") {
        e.preventDefault();
        swapTo(a.href, true);
      }
    });
    addEventListener("popstate", () => {
      if (location.pathname.includes("/v/")) swapTo(location.href, false);
    });

    // 再生ボタンを押したときにすぐ始まるよう、API は先に読んでおく
    if (watch().dataset.embed !== "0") loadApi();

    if (new URLSearchParams(location.search).has("autoplay") || startAt) {
      history.replaceState(null, "", location.pathname);
      startPlayer(true);
    }

    // 再生中は 0.5 秒ごとに「どこまで見たか」をカード機能（fun.js）に伝える
    let lastTick = performance.now();
    setInterval(() => {
      const now = performance.now(), dt = Math.min(1, (now - lastTick) / 1000);
      lastTick = now;
      if (!player || !window.JG || typeof player.getPlayerState !== "function") return;
      if (player.getPlayerState() !== YT.PlayerState.PLAYING) return;
      const vid = (player.getVideoData && player.getVideoData().video_id) || watch().dataset.vid;
      if (vid !== watch().dataset.vid) return;
      window.JG.watchTick(vid, player.getCurrentTime(), player.getDuration(), dt);
    }, 500);
  }
})();
