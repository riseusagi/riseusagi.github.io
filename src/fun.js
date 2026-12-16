/* じゅうゲーマース2。 あそび機能の共通部分（全ページで読み込む）
   - セーブデータ（localStorage）: コイン・カード・実績・ベストスコア・デイリー
   - カードの描画、カード詳細ウィンドウ、ごほうびの通知、効果音
   - 動画を見たときのカード入手（app.js から JG.watchTick が呼ばれる）
   - 隠し要素（血迷いモード） */
(() => {
  "use strict";
  const KEY = "jg2-fun-v1";
  const ROOT = document.body.dataset.root || "./";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // coin … そのカードを手に入れたときにもらえるコイン（ダブっても毎回）
  const RARITY = {
    LEGEND: { label: "LEGEND", rate: 1, order: 6, color: "#7fd8ff", coin: 500 },
    UR: { label: "UR", rate: 3, order: 5, color: "#ff7ad9", coin: 100 },
    SSR: { label: "SSR", rate: 8, order: 4, color: "#ffc23a", coin: 30 },
    SR: { label: "SR", rate: 18.5, order: 3, color: "#6f8bff", coin: 10 },
    R: { label: "R", rate: 30, order: 2, color: "#4fd18b", coin: 3 },
    N: { label: "N", rate: 39.5, order: 1, color: "#9aa3c7", coin: 1 },
  };
  const PRICE = { one: 0, ten: 400 };

  // ---------- セーブデータ ----------
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fresh = () => ({
    v: 1, coins: 0, earned: 0, cards: {}, newCards: {}, watched: {}, watchDone: {}, sceneSeen: {}, best: {}, ach: {}, flags: {},
    stats: { pulls: 0, games: 0, days: 0 }, daily: {}, lastDay: "", mute: false,
  });
  let S;
  try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { S = fresh(); }
  S.stats = Object.assign(fresh().stats, S.stats);
  let saveTimer = 0, dead = false;
  function save(now) {
    if (dead) return;
    clearTimeout(saveTimer);
    const w = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 容量オーバー等は無視 */ } };
    if (now) w(); else saveTimer = setTimeout(w, 300);
    updateChip();
  }
  addEventListener("pagehide", () => save(true));

  // 日付が変わったらデイリーをリセット
  if (S.lastDay !== today()) {
    S.lastDay = today();
    S.stats.days += 1;
    S.daily = { date: today() };
    save(true);
  }

  // ---------- カードデータ ----------
  let cardsP = null, CARDS = [], BY = {};
  function cards() {
    if (!cardsP) {
      cardsP = fetch(ROOT + "cards.json", { cache: "no-cache" }).then((r) => r.json()).then((j) => {
        CARDS = j.cards;
        BY = Object.fromEntries(CARDS.map((c) => [c.id, c]));
        return CARDS;
      });
    }
    return cardsP;
  }
  const owned = (id) => S.cards[id] || 0;
  const ownedCount = () => CARDS.filter((c) => S.cards[c.id]).length;
  // 通常カード = ガチャで出る動画のカード。隠しカード（hidden: LEGEND・ブルーダイヤ・血迷い）は
  // 通常コンプリートの後にしか出ず、それまでは図鑑・排出率・実績の一覧にも出さない（持っていれば図鑑には出す）
  const normalCards = () => CARDS.filter((c) => !c.hidden);
  const hiddenCards = () => CARDS.filter((c) => c.hidden);
  const normalOwned = () => normalCards().filter((c) => S.cards[c.id]).length;
  const complete = () => !!S.ach.cardall || (CARDS.length > 0 && normalOwned() >= normalCards().length);
  const trueComplete = () => complete() && hiddenCards().every((c) => S.cards[c.id]);
  const visible = () => CARDS.filter((c) => !c.hidden || complete() || S.cards[c.id]);

  // ---------- 効果音（WebAudio で鳴らす小さなピコピコ音） ----------
  let ac = null;
  function actx() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { ac = null; } }
    if (ac && ac.state === "suspended") ac.resume();
    return ac;
  }
  function tone(f, dur, type = "square", vol = 0.05, when = 0, to = 0) {
    if (S.mute) return;
    const a = actx(); if (!a) return;
    const t = a.currentTime + when;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(dur = 0.12, vol = 0.08) {
    if (S.mute) return;
    const a = actx(); if (!a) return;
    const b = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = a.createBufferSource(), g = a.createGain();
    g.gain.value = vol; s.buffer = b; s.connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    coin: () => { tone(988, 0.07); tone(1319, 0.2, "square", 0.05, 0.07); },
    pop: () => tone(520, 0.07, "triangle", 0.08, 0, 760),
    click: () => tone(880, 0.03, "square", 0.03),
    good: () => [523, 659, 784].forEach((f, i) => tone(f, 0.12, "square", 0.045, i * 0.07)),
    bad: () => tone(240, 0.3, "sawtooth", 0.05, 0, 90),
    flip: () => tone(260, 0.14, "triangle", 0.07, 0, 980),
    rare: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.18, "square", 0.04, i * 0.075)),
    legend: () => { [392, 523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.3, "triangle", 0.06, i * 0.09)); },
    dig: () => noise(0.07, 0.06),
    boom: () => { noise(0.45, 0.16); tone(90, 0.4, "sawtooth", 0.08, 0, 40); },
    level: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.16, "square", 0.05, i * 0.1)),
    // 3D ゲーム用
    swing: () => noise(0.06, 0.035),
    hit: () => { noise(0.05, 0.09); tone(170, 0.08, "square", 0.04, 0, 80); },
    hurt: () => tone(330, 0.2, "sawtooth", 0.06, 0, 110),
    dash: () => tone(280, 0.12, "triangle", 0.05, 0, 900),
    jump: () => tone(330, 0.12, "square", 0.035, 0, 660),
    crash: () => { noise(0.3, 0.13); tone(110, 0.28, "sawtooth", 0.07, 0, 45); },
    drop: () => tone(520, 0.07, "triangle", 0.07, 0, 300),
    perfect: () => [784, 1047, 1319].forEach((f, i) => tone(f, 0.1, "triangle", 0.06, i * 0.05)),
    horn: () => { tone(415, 0.28, "square", 0.04); tone(523, 0.28, "square", 0.03); },
    siren: () => { tone(700, 0.25, "triangle", 0.03, 0, 950); tone(950, 0.25, "triangle", 0.03, 0.25, 700); },
  };

  // ---------- 通知 ----------
  let stack = null;
  function notify(html, cls = "", ms = 3400) {
    if (!stack) { stack = document.createElement("div"); stack.className = "jg-stack"; stack.setAttribute("aria-live", "polite"); document.body.append(stack); }
    const n = document.createElement("div");
    n.className = "jg-note " + cls;
    n.innerHTML = html;
    stack.append(n);
    requestAnimationFrame(() => n.classList.add("in"));
    setTimeout(() => { n.classList.remove("in"); setTimeout(() => n.remove(), 400); }, ms);
    return n;
  }
  const COIN_SVG = '<svg class="coin-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#ffc23a"/><circle cx="12" cy="12" r="7" fill="none" stroke="#b97a00" stroke-width="2"/><path d="M12 7.5l3 4.5-3 4.5-3-4.5z" fill="#3347ff"/></svg>';

  // ---------- コイン・レベル ----------
  const level = (xp = S.earned) => Math.floor(Math.sqrt(xp / 40)) + 1;
  const levelXp = (lv) => (lv - 1) * (lv - 1) * 40;
  const TITLES = [[1, "見習いリスナー"], [3, "常連リスナー"], [6, "古参リスナー"], [10, "血迷いリスナー"], [15, "伝説のリスナー"], [25, "じゅうゲーマース神"]];
  const title = (lv = level()) => TITLES.filter(([l]) => lv >= l).pop()[1];

  function addCoins(n, reason, quiet) {
    if (!n) return;
    const before = level();
    S.coins += n;
    if (n > 0) S.earned += n;
    if (!quiet) {
      notify(`${COIN_SVG}<b>${n > 0 ? "+" : ""}${n}</b><span>${esc(reason || "")}</span>`, "note-coin", 2600);
      if (n > 0) sfx.coin();
    }
    bump();
    const after = level();
    if (after > before) {
      setTimeout(() => {
        notify(`<b>LEVEL UP!</b><span>Lv.${after}「${title(after)}」になりました</span>`, "note-level", 4200);
        sfx.level();
      }, 500);
    }
    save();
    checkAch();
  }
  function spend(n) {
    if (S.coins < n) return false;
    S.coins -= n; save(); bump(); return true;
  }

  // ---------- カード入手 ----------
  // カードを渡す。レア度のコインもここで渡す（quiet のときは呼んだ側でまとめて渡す）
  function giveCard(id, opts = {}) {
    const c = BY[id];
    if (!c) return null;
    const isNew = !S.cards[id];
    const coin = RARITY[c.rarity].coin || 0;
    S.cards[id] = (S.cards[id] || 0) + 1;
    if (isNew) S.newCards[id] = 1;
    if (!opts.quiet) {
      const n = notify(`<span class="nc-card">${cardHTML(c, { mini: true })}</span><span><b>${isNew ? "カードGET!" : "もう1枚GET"}</b><span>${esc(c.name)}</span><em class="rar-${c.rarity}">${RARITY[c.rarity].label}</em></span>`,
        "note-card r-" + c.rarity, 4600);
      n.addEventListener("click", () => openCard(id));
      (RARITY[c.rarity].order >= 4 ? sfx.rare : sfx.pop)();
      if (coin) setTimeout(() => addCoins(coin, `${RARITY[c.rarity].label} カードのコイン`), 600);
    }
    save();
    if (!opts.noCheck) checkAch();
    return { card: c, isNew, coin };
  }

  // ---------- 実績 ----------
  const rarOwned = (r) => CARDS.some((c) => c.rarity === r && S.cards[c.id]);
  const ACH = [
    { id: "card1", name: "はじめの一枚", desc: "カードを1枚手に入れる", coins: 30, test: () => ownedCount() >= 1 },
    { id: "card10", name: "コレクター見習い", desc: "カードを10種類集める", coins: 100, test: () => ownedCount() >= 10 },
    { id: "card30", name: "コレクター", desc: "カードを30種類集める", coins: 200, test: () => ownedCount() >= 30 },
    { id: "cardhalf", name: "図鑑はんぶん", desc: "図鑑の半分をうめる", coins: 400, test: () => CARDS.length && normalOwned() >= normalCards().length / 2 },
    { id: "cardall", name: "図鑑コンプリート", desc: "ガチャのカードをすべて集める", coins: 3000, test: () => CARDS.length && normalOwned() >= normalCards().length },
    { id: "pull1", name: "ガチャデビュー", desc: "ガチャを1回まわす", coins: 20, test: () => S.stats.pulls >= 1 },
    { id: "pull50", name: "ガチャ沼", desc: "ガチャを50回まわす", coins: 300, test: () => S.stats.pulls >= 50 },
    { id: "ssr", name: "キラキラ", desc: "SSR以上のカードを手に入れる", coins: 80, test: () => rarOwned("SSR") || rarOwned("UR") || rarOwned("LEGEND") },
    { id: "ur", name: "神引き", desc: "URカードを手に入れる", coins: 200, test: () => rarOwned("UR") },
    { id: "legend", name: "伝説", desc: "LEGENDカードを手に入れる", coins: 777, hidden: true, test: () => rarOwned("LEGEND") },
    { id: "watch3", name: "視聴者", desc: "このサイトで動画を3本見る", coins: 50, test: () => Object.keys(S.watchDone).length >= 3 },
    { id: "watch15", name: "常連さん", desc: "このサイトで動画を15本見る", coins: 300, test: () => Object.keys(S.watchDone).length >= 15 },
    { id: "hl10", name: "再生回数マスター", desc: "ハイ＆ローで10連続正解", coins: 150, test: () => (S.best.highlow || 0) >= 10 },
    { id: "quiz10", name: "サムネ博士", desc: "サムネクイズで全問正解", coins: 200, test: () => (S.best.quizCorrect || 0) >= 10 },
    { id: "dig3000", name: "ダイヤの匠", desc: "ダイヤ掘りで3000点", coins: 200, test: () => (S.best.dig || 0) >= 3000 },
    { id: "arena10", name: "アリーナの勇者", desc: "ブロックアリーナで WAVE 10 に到達", coins: 200, test: () => (S.best.arena || 0) >= 10 },
    { id: "arena25", name: "アリーナの覇者", desc: "ブロックアリーナで WAVE 25 に到達", coins: 600, test: () => (S.best.arena || 0) >= 25 },
    { id: "arenaboss", name: "ボスハンター", desc: "ブロックアリーナのボス 11 体をすべてたおす", coins: 1000, test: () => (S.best.arenaBoss || 0) >= 11 },
    { id: "city1", name: "街の便利屋", desc: "GTA（じゅうゲーマースとてもあほ）で仕事を 10 回こなす", coins: 200, test: () => (S.best.cityJobs || 0) >= 10 },
    { id: "cityall", name: "街のすみずみまで", desc: "GTA（じゅうゲーマースとてもあほ）の隠しパッケージを 50 個すべて見つける", coins: 500, test: () => (S.best.cityFound || 0) >= 50 },
    { id: "tower30", name: "高層建築", desc: "ブロックタワーで 30 段つむ", coins: 150, test: () => (S.best.tower || 0) >= 30 },
    { id: "days7", name: "毎日来てる", desc: "7日このサイトに来る", coins: 300, test: () => S.stats.days >= 7 },
    { id: "daikichi", name: "大吉", desc: "おみくじで大吉を引く", coins: 77, test: () => !!S.flags.daikichi },
    { id: "chimayoi", name: "？？？", realName: "常に血迷ってます", desc: "隠し要素を見つける", coins: 77, secret: true, test: () => !!S.flags.chimayoi },
    // 隠し実績: 通常コンプリートの後に一覧に出る
    { id: "truecomp", name: "真のコンプリート", desc: "隠しカードもすべて集める", coins: 3000, hidden: true, test: () => trueComplete() },
  ];
  // 一覧に出す実績（hidden は通常コンプリートの後か、達成したら出る）
  const achList = () => ACH.filter((a) => !a.hidden || complete() || S.ach[a.id]);
  let checking = false;
  function checkAch() {
    if (checking || !CARDS.length) return;
    checking = true;
    for (const a of ACH) {
      if (!S.ach[a.id] && a.test()) {
        S.ach[a.id] = today();
        const name = a.realName || a.name;
        setTimeout(() => {
          notify(`<b>🏆 実績解除</b><span>${esc(name)}</span>`, "note-ach", 4200);
          sfx.good();
        }, 700);
        setTimeout(() => addCoins(a.coins, `実績「${name}」`), 1300);
        if (a.id === "cardall") setTimeout(() => {
          notify("<b>？？？ が解放された</b><span>LEGEND と隠しカード、隠し実績が出てくるようになりました</span>", "note-level", 6000);
          sfx.legend();
        }, 3200);
      }
    }
    checking = false;
    save();
  }

  // ---------- カード描画 ----------
  const fmtN = (n) => n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "万" : (n ?? 0).toLocaleString();
  const fmtT = (s) => { s = Math.floor(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
  const KIND = { thumb: "サムネ", scene: "ネタ", special: "隠し" };
  const VTYPE = { video: "動画", short: "ショート", live: "配信" };
  function stats(c) {
    if (c.kind === "thumb") return [["再生", fmtN(c.views)], ["いいね", fmtN(c.likes || 0)], ["長さ", fmtT(c.dur)]];
    if (c.kind === "scene") {
      const d = c.date ? new Date(c.date) : null;
      return [["場面", fmtT(c.t)], ["盛り上がり", "★".repeat(c.hype || 1)],
        c.ep ? [VTYPE[c.vtype] || "動画", c.ep] : ["公開", d ? `${d.getFullYear()}.${d.getMonth() + 1}` : "—"]];
    }
    return c.stats || [["?", "?"], ["?", "?"], ["?", "?"]];
  }
  const src = (c) => (/^https?:/.test(c.img) ? c.img : ROOT + c.img);
  function cardHTML(c, o = {}) {
    if (o.back) {
      return `<div class="tcard back${o.mini ? " mini" : ""}"><div class="tc-inner"><div class="tc-backart"><i></i><b>JG2</b></div>${o.label ? `<div class="tc-backlabel">${o.label}</div>` : ""}</div></div>`;
    }
    const st = stats(c).map(([k, v]) => `<span><b>${esc(v)}</b>${esc(k)}</span>`).join("");
    const cls = ["tcard", "r-" + c.rarity, "k-" + c.kind, c.vertical ? "full" : "", o.mini ? "mini" : "", c.artClass || ""].join(" ");
    const art = c.img ? `<img src="${esc(src(c))}" alt="" loading="lazy" decoding="async"${c.pos ? ` style="object-position:${c.pos}"` : ""}>` : `<span class="tc-arttext">${esc(c.artText || "")}</span>`;
    const cnt = o.count > 1 ? `<span class="tc-count">×${o.count}</span>` : "";
    const nw = o.isNew ? `<span class="tc-new">NEW</span>` : "";
    return `<div class="${cls}" data-id="${esc(c.id)}"><div class="tc-inner">
<div class="tc-art">${art}</div>
<div class="tc-top"><span class="tc-no">No.${String(c.no).padStart(3, "0")}</span><span class="tc-kind">${KIND[c.kind]}</span><span class="tc-rar">${RARITY[c.rarity].label}</span></div>
<div class="tc-body"><div class="tc-name">${esc(c.name)}</div>
<div class="tc-sub">${esc(c.sub || "")}</div>
<div class="tc-stats">${st}</div>
<div class="tc-flavor">${esc(c.flavor || "")}</div></div>
</div><div class="tc-holo"></div><div class="tc-glare"></div>${cnt}${nw}</div>`;
  }

  // カードを傾けるとキラッと光る
  function tilt(el) {
    if (!el || el.dataset.tilt) return;
    el.dataset.tilt = "1";
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width), y = ((e.clientY - r.top) / r.height);
      el.style.setProperty("--rx", `${(0.5 - y) * 18}deg`);
      el.style.setProperty("--ry", `${(x - 0.5) * 22}deg`);
      el.style.setProperty("--mx", `${x * 100}%`);
      el.style.setProperty("--my", `${y * 100}%`);
      el.classList.add("tilting");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", () => { el.classList.remove("tilting"); el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); });
  }

  // ---------- カード詳細ウィンドウ ----------
  // 動画のカードはガチャ限定、スペシャルは hint に入手方法
  function howText(c) {
    return c.hint || "ガチャで出ます";
  }
  function openCard(id) {
    const c = BY[id];
    if (!c) return;
    const has = owned(id);
    delete S.newCards[id]; save();
    const m = document.createElement("div");
    m.className = "jg-modal";
    // 未開放のカードは動画へのボタンを出さない（どの場面か分かってネタバレになる）
    const link = has && c.video ? `${ROOT}v/${c.video}/${c.kind === "scene" ? `?t=${Math.max(0, Math.floor(c.t - 6))}` : ""}` : "";
    const share = `https://twitter.com/intent/tweet?text=${encodeURIComponent(`「${c.name}」(${RARITY[c.rarity].label}) のカードをゲット！ #じゅうゲーマース2`)}&url=${encodeURIComponent(location.origin + new URL(ROOT + "cards/", location.href).pathname)}`;
    m.innerHTML = `<div class="jg-modal-bg" data-close></div>
<div class="jg-modal-box" role="dialog" aria-modal="true" aria-label="${esc(c.name)}">
  <button class="jg-x" data-close aria-label="閉じる">×</button>
  <div class="jg-modal-card">${has ? cardHTML(c, { count: has }) : cardHTML(c, { back: true, label: `No.${String(c.no).padStart(3, "0")}<br>？？？` })}</div>
  <div class="jg-modal-info">
    <p class="jg-mi-rar rar-${c.rarity}">${RARITY[c.rarity].label} · ${KIND[c.kind]} · 手に入れると ${RARITY[c.rarity].coin} コイン</p>
    <h3>${has ? esc(c.name) : "？？？"}</h3>
    ${has ? `<p class="jg-mi-flavor">${esc(c.flavor || "")}</p>` : ""}
    <p class="jg-mi-how"><b>入手方法</b>${esc(howText(c))}</p>
    ${has ? `<p class="jg-mi-own">所持: ${has} 枚</p>` : ""}
    <div class="jg-mi-act">
      ${link && c.embed !== false ? `<a class="btn btn-primary btn-sm" href="${link}">${c.kind === "scene" ? "この場面を見る" : "この動画を見る"}</a>` : link ? `<a class="btn btn-ghost btn-sm" href="${link}">動画ページへ</a>` : ""}
      ${has ? `<a class="btn btn-ghost btn-sm" href="${share}" target="_blank" rel="noopener">X で自慢</a>` : ""}
      ${has && tradable(c) ? `<a class="btn btn-ghost btn-sm" href="${ROOT}market/?sell=${encodeURIComponent(c.id)}">マーケットに出品</a>` : ""}
    </div>
  </div>
</div>`;
    document.body.append(m);
    document.body.classList.add("jg-modal-open");
    requestAnimationFrame(() => m.classList.add("in"));
    tilt($(".tcard", m));
    const close = () => { m.classList.remove("in"); document.body.classList.remove("jg-modal-open"); setTimeout(() => m.remove(), 250); removeEventListener("keydown", key); document.dispatchEvent(new CustomEvent("jg:change")); };
    const key = (e) => { if (e.key === "Escape") close(); };
    addEventListener("keydown", key);
    m.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
    sfx.flip();
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-open-card]");
    if (t) { e.preventDefault(); cards().then(() => openCard(t.dataset.openCard)); }
  });

  // ---------- ヘッダーのコイン表示 ----------
  function updateChip() {
    $$("[data-coins]").forEach((el) => (el.textContent = S.coins.toLocaleString()));
    $$("[data-level]").forEach((el) => (el.textContent = level()));
  }
  function bump() {
    $$(".coin-chip").forEach((el) => { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); });
  }

  // ---------- 両替（サイトのコイン・GTA のお金・ブロックアリーナのソウル） ----------
  // 価値の目安: 1 コイン = ¥80 = ソウル 1。両替するたびに 2 割の手数料（行って戻ると損をする）。
  // 両替で増えたコインはレベルの経験値（earned）には数えない
  const XR = {
    coin: { name: "コイン", unit: "", v: 1, get: () => S.coins, set: (n) => { S.coins = n; } },
    yen: { name: "GTA のお金", unit: "¥", v: 1 / 80, get: () => (S.city && S.city.money) || 0, set: (n) => { if (!S.city) S.city = { money: 0, jobs: 0 }; S.city.money = n; } },
    soul: { name: "アリーナのソウル", unit: "◆", v: 1, get: () => (S.arena && S.arena.souls) || 0, set: (n) => { if (!S.arena) S.arena = { souls: 0, perks: {}, bestWave: 0, kills: 0, bosses: 0, runs: 0, bossLog: {} }; S.arena.souls = n; } },
  };
  const XFEE = 0.8;
  const xOut = (from, to, n) => Math.floor(n * XR[from].v / XR[to].v * XFEE + 1e-9);
  function exchange(from, to, n) {
    n = Math.floor(Number(n) || 0);
    if (!XR[from] || !XR[to] || from === to || n <= 0 || XR[from].get() < n) return 0;
    const out = xOut(from, to, n);
    if (out <= 0) return 0;
    XR[from].set(XR[from].get() - n);
    XR[to].set(XR[to].get() + out);
    save(); bump(); updateChip();
    document.dispatchEvent(new CustomEvent("jg:change"));
    return out;
  }
  const xFmt = (k, n) => `${XR[k].unit}${Math.floor(n).toLocaleString()}${k === "coin" ? " コイン" : ""}`;
  function openExchange(from = "yen", to = "coin") {
    const host = document.fullscreenElement || document.body; // ゲームの全画面の中でも出す
    const m = document.createElement("div");
    m.className = "jg-modal jg-xmodal";
    let F = from, T = to;
    const seg = (sel, k) => Object.keys(XR).map((x) => `<button type="button" data-${k}="${x}" class="${x === sel ? "on" : ""}">${XR[x].name}</button>`).join("");
    const draw = () => {
      if (T === F) T = Object.keys(XR).find((x) => x !== F);
      const amt = m.querySelector("[data-amt]"), keep = amt ? amt.value : "";
      m.innerHTML = `<div class="jg-modal-bg" data-close></div>
<div class="jg-modal-box jg-xbox" role="dialog" aria-modal="true" aria-label="両替">
  <button class="jg-x" data-close aria-label="閉じる">×</button>
  <h3>両替</h3>
  <div class="jg-xbal">${Object.keys(XR).map((k) => `<div><span>${XR[k].name}</span><b>${xFmt(k, XR[k].get())}</b></div>`).join("")}</div>
  <p class="jg-xlab">出すもの</p><div class="jg-xseg">${seg(F, "xf")}</div>
  <p class="jg-xlab">もらうもの</p><div class="jg-xseg">${seg(T, "xt")}</div>
  <div class="jg-xrow"><input type="number" min="1" step="1" inputmode="numeric" data-amt placeholder="いくつ出す？" value="${esc(keep)}"><button type="button" class="btn btn-ghost btn-sm" data-max>ぜんぶ</button></div>
  <p class="jg-xprev" data-prev></p>
  <button type="button" class="btn btn-primary" data-go>両替する</button>
  <p class="jg-xnote">めやす: 1 コイン ＝ ¥80 ＝ ソウル 1。両替するたびに 2 割の手数料がかかります</p>
</div>`;
      const inp = m.querySelector("[data-amt]"), prev = m.querySelector("[data-prev]"), go = m.querySelector("[data-go]");
      const upd = () => {
        const n = Math.floor(Number(inp.value) || 0), out = n > 0 ? xOut(F, T, n) : 0, have = XR[F].get();
        prev.textContent = n <= 0 ? `${xFmt(F, 1)} → ${xFmt(T, xOut(F, T, 1) || 0)}${xOut(F, T, 1) ? "" : `（${xFmt(F, Math.ceil(1 / (XR[F].v / XR[T].v * XFEE)))} から）`}` : n > have ? "足りません" : `${xFmt(F, n)} → ${xFmt(T, out)}`;
        go.disabled = !(n > 0 && n <= have && out > 0);
      };
      inp.oninput = upd; upd();
      m.querySelector("[data-max]").onclick = () => { inp.value = XR[F].get(); upd(); };
      go.onclick = () => {
        const n = Math.floor(Number(inp.value) || 0), out = exchange(F, T, n);
        if (out) { notify(`${COIN_SVG}<b>両替</b><span>${esc(xFmt(F, n))} → ${esc(xFmt(T, out))}</span>`, "note-coin", 2600); sfx.coin(); inp.value = ""; draw(); }
      };
    };
    draw();
    m.addEventListener("click", (e) => {
      const f = e.target.closest("[data-xf]"), t = e.target.closest("[data-xt]");
      if (f) { F = f.dataset.xf; draw(); } else if (t) { T = t.dataset.xt; draw(); }
      else if (e.target.closest("[data-close]")) close();
    });
    host.append(m);
    document.body.classList.add("jg-modal-open");
    requestAnimationFrame(() => m.classList.add("in"));
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", key, true);
    function close() { m.classList.remove("in"); document.body.classList.remove("jg-modal-open"); setTimeout(() => m.remove(), 250); removeEventListener("keydown", key, true); document.dispatchEvent(new CustomEvent("jg:change")); }
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-jg-exchange]");
    if (t) { e.preventDefault(); openExchange(t.dataset.jgExchange || "yen", t.dataset.jgTo || "coin"); }
  });

  // ---------- 動画を見てカード入手 ----------
  const last = {};
  let tickN = 0;
  function needFor(dur) { return Math.min(30, Math.max(3, Math.floor((dur || 30) * 0.6))); }
  function watchTick(vid, cur, dur, dt) {
    if (!CARDS.length) return;
    S.watched[vid] = (S.watched[vid] || 0) + dt;
    S.stats.watchSec = (S.stats.watchSec || 0) + dt;
    if (Math.floor(S.stats.watchSec / 60) > Math.floor((S.stats.watchSec - dt) / 60)) addCoins(5, "視聴ボーナス（1分）");
    const prev = last[vid];
    last[vid] = cur;
    // 動画のカードはガチャ限定。動画を見るとコインだけもらえる
    // ネタ場面: 再生中にその時刻を通り過ぎたら +20（シークで飛び越えた場合は除く、1場面1回）
    if (prev != null && cur > prev && cur - prev < 3) {
      for (const c of CARDS) {
        if (c.kind === "scene" && c.video === vid && !S.sceneSeen[c.id] && prev <= c.t + 0.3 && cur >= c.t + 0.3) {
          S.sceneSeen[c.id] = 1;
          addCoins(20, `ネタ場面「${c.name}」`);
        }
      }
    }
    if (!S.watchDone[vid] && S.watched[vid] >= needFor(dur)) {
      S.watchDone[vid] = today();
      addCoins(30, "はじめて見たボーナス");
      checkAch();
    }
    if (++tickN % 4 === 0) save();
    strip();
  }

  // 動画ページの「この動画のカード」欄
  function strip() {
    const el = $("#cardstrip");
    if (!el || !CARDS.length) return;
    const vid = el.dataset.vid;
    const list = CARDS.filter((c) => c.video === vid);
    el.hidden = !list.length;
    if (!list.length) return;
    const got = list.filter((c) => S.cards[c.id]).length;
    const key = list.map((c) => (S.cards[c.id] ? 1 : 0)).join("");
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.innerHTML = `<div class="cs-head"><b>この動画のカード</b><span>${got} / ${list.length}</span>
      <a href="${ROOT}cards/">図鑑へ</a></div>
      <div class="cs-row">${list.map((c) => S.cards[c.id]
        ? `<button class="cs-card" data-open-card="${c.id}" aria-label="${esc(c.name)}">${cardHTML(c, { mini: true })}</button>`
        : `<button class="cs-card" data-open-card="${c.id}" aria-label="まだ持っていないカード">${cardHTML(c, { back: true, mini: true, label: c.kind === "scene" ? "ネタ" : "サムネ" })}</button>`).join("")}</div>
      <p class="cs-note">この動画のカードは <a href="${ROOT}gacha/">ガチャ</a> で出ます。ネタ場面を見るとコインがもらえます。</p>`;
  }
  document.addEventListener("jg:swap", () => { const el = $("#cardstrip"); if (el) el.dataset.key = ""; strip(); });

  // ---------- 隠し要素: 血迷いモード ----------
  function chimayoi() {
    if (document.body.classList.contains("chimayoi")) return;
    document.body.classList.add("chimayoi");
    sfx.legend();
    notify("<b>血迷いモード発動！</b><span>常に血迷ってます。</span>", "note-level", 4000);
    for (let i = 0; i < 40; i++) {
      const p = document.createElement("i");
      p.className = "chimayoi-dia";
      p.style.left = Math.random() * 100 + "vw";
      p.style.animationDelay = Math.random() * 1.5 + "s";
      p.style.setProperty("--s", 0.5 + Math.random() * 1.2);
      document.body.append(p);
      setTimeout(() => p.remove(), 5200);
    }
    setTimeout(() => document.body.classList.remove("chimayoi"), 5200);
    cards().then(() => {
      if (!S.flags.chimayoi) { S.flags.chimayoi = today(); save(); checkAch(); }
      // 隠しカードは通常コンプリートの後だけ
      if (complete() && !owned("sp-chimayoi")) giveCard("sp-chimayoi");
    });
  }
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
  let kpos = 0;
  addEventListener("keydown", (e) => {
    kpos = e.key === KONAMI[kpos] ? kpos + 1 : e.key === KONAMI[0] ? 1 : 0;
    if (kpos === KONAMI.length) { kpos = 0; chimayoi(); }
  });
  let taps = 0, tapT = 0;
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".hero-avatar, .about-avatar")) return;
    const now = Date.now();
    taps = now - tapT < 700 ? taps + 1 : 1;
    tapT = now;
    sfx.click();
    if (taps >= 7) { taps = 0; chimayoi(); }
  });

  // トップやあそぶページの見本カード（SR 以上から3枚）
  function showcase() {
    const pool = CARDS.filter((c) => c.gacha !== false && !c.hidden && c.img && RARITY[c.rarity].order >= 3);
    $$("[data-showcase]").forEach((el) => {
      const p = pool.slice(), pick = [];
      while (pick.length < 3 && p.length) pick.push(p.splice(Math.floor(Math.random() * p.length), 1)[0]);
      pick.sort((a, b) => RARITY[a.rarity].order - RARITY[b.rarity].order);
      el.innerHTML = [pick[0], pick[2], pick[1]].filter(Boolean).map((c) => cardHTML(c)).join("");
    });
  }

  // ---------- マーケット（カードの売り買い） ----------
  // 出品・購入・売上の受け渡しだけサーバー（market/api/market.js、Vercel + Upstash Redis）。
  // コインとカードはこのブラウザに保存したまま。本人確認はこのブラウザで作る秘密のキー S.market.key
  const MARKET_API = "https://jg2-market.vercel.app/api/market";
  // 出品できるのは動画のカードと LEGEND（ほかの隠しカードは不可）。最低価格はレア度のコイン、上限は 999,999,999
  const tradable = (c) => !!c && (c.id === "sp-legend" || (!c.hidden && c.kind !== "special" && RARITY[c.rarity].order <= 5));
  const floorPrice = (c) => RARITY[c.rarity].coin;
  const MAX_PRICE = 999999999;
  // 公式ショップ: 持っていないカードも、決まった値段でいつでも買える（通信なし）
  const SHOP_PRICE = { N: 30, R: 100, SR: 300, SSR: 1000, UR: 3000, LEGEND: 30000 };
  const shopItems = () => CARDS.filter((c) => tradable(c));
  const shopPrice = (c) => SHOP_PRICE[c.rarity] || 0;
  function shopBuy(id) {
    const c = BY[id];
    if (!c || !tradable(c)) throw Object.assign(new Error("bad_card"), { code: "bad_card" });
    if (!spend(shopPrice(c))) throw Object.assign(new Error("coins"), { code: "coins" });
    S.stats.shop = (S.stats.shop || 0) + 1;
    // ショップで買ったカードではレア度のコインは出さない（買ってすぐ戻ってくるのを防ぐ）
    giveCard(id, { quiet: true });
    notify(`<span class="nc-card">${cardHTML(c, { mini: true })}</span><span><b>ショップで買った</b><span>${esc(c.name)} · ${shopPrice(c).toLocaleString("ja-JP")} コイン</span><em class="rar-${c.rarity}">${RARITY[c.rarity].label}</em></span>`,
      "note-card r-" + c.rarity, 4200);
    (RARITY[c.rarity].order >= 4 ? sfx.rare : sfx.coin)();
    document.dispatchEvent(new CustomEvent("jg:change"));
    return c;
  }
  function mstate() {
    if (!S.market) S.market = {};
    const m = S.market;
    if (!m.key) {
      const a = new Uint8Array(16);
      crypto.getRandomValues(a);
      m.key = [...a].map((x) => x.toString(16).padStart(2, "0")).join("");
    }
    m.done ||= {}; m.ack ||= []; m.sold ||= 0; m.bought ||= 0; m.income ||= 0; m.listed ||= 0;
    return m;
  }
  async function marketCall(body) {
    let r;
    try {
      r = await fetch(MARKET_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: mstate().key, ...body }) });
    } catch {
      throw Object.assign(new Error("network"), { code: "network" });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "http"), { code: j.error || "http", data: j });
    return j;
  }
  // 受け取り箱（売れた・買った・戻ってきた）をこのブラウザに反映する。同じものは 2 回反映しない
  function marketApply(list) {
    const m = mstate();
    let n = 0;
    for (const e of list || []) {
      if (!e || !e.f) continue;
      if (!m.done[e.f]) {
        m.done[e.f] = Date.now();
        n++;
        const c = BY[e.c], name = c ? c.name : "カード";
        if (e.t === "sold") {
          m.sold++; m.income += e.p;
          addCoins(e.p, `マーケットで「${name}」が売れた`);
        } else if (e.t === "buy") {
          S.coins = Math.max(0, S.coins - e.p);
          m.bought++;
          if (c) giveCard(e.c, { quiet: true, noCheck: true });
          bump();
          notify(`${c ? `<span class="nc-card">${cardHTML(c, { mini: true })}</span>` : ""}<span><b>カードを買った</b><span>${esc(name)} · ${e.p} コイン</span></span>`, "note-card" + (c ? " r-" + c.rarity : ""), 4200);
          sfx.coin();
        } else if (e.t === "return") {
          if (c) giveCard(e.c, { quiet: true, noCheck: true });
          notify(`<b>${e.why === "expire" ? "出品の期限が切れました" : "出品を取り下げました"}</b><span>「${esc(name)}」が戻ってきました</span>`, "", 3600);
        }
      }
      if (!m.ack.includes(e.f)) m.ack.push(e.f);
    }
    // 反映した記録は 120 日で捨てる（サーバーの受け取り箱は 90 日で消える）
    const old = Date.now() - 120 * 864e5;
    for (const [f, t] of Object.entries(m.done)) if (t < old) delete m.done[f];
    save(true);
    if (n) { checkAch(); document.dispatchEvent(new CustomEvent("jg:change")); }
    return n;
  }
  // 受け取り箱を見る。マーケットを一度も使っていない人は通信しない。force でなければ 15 秒に 1 回まで
  let syncing = null;
  function marketSync(force) {
    if (!S.market || !S.market.key) return Promise.resolve(null);
    const m = mstate();
    if (!force && Date.now() - (m.lastSync || 0) < 15000) return Promise.resolve(null);
    if (syncing) return syncing;
    syncing = (async () => {
      const ack = m.ack.slice(0, 200);
      const j = await marketCall({ a: "sync", ack });
      m.ack = m.ack.filter((f) => !ack.includes(f));
      m.lastSync = Date.now();
      m.sid = j.sid;
      if (marketApply(j.inbox)) {
        // 反映したぶんはすぐ消してもらう（失敗しても次の sync で消える）
        const more = m.ack.slice(0, 200);
        marketCall({ a: "sync", ack: more }).then(() => { m.ack = m.ack.filter((f) => !more.includes(f)); save(); }).catch(() => {});
      }
      save();
      return j;
    })().finally(() => { syncing = null; });
    return syncing;
  }
  async function marketBrowse() {
    let r;
    try { r = await fetch(MARKET_API, { cache: "no-store" }); } catch { throw Object.assign(new Error("network"), { code: "network" }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "http"), { code: j.error || "http" });
    return j;
  }
  // 出品。先にこのブラウザから 1 枚抜いて、失敗したら戻す
  async function marketList(id, price) {
    const c = BY[id];
    if (!tradable(c) || !owned(id)) throw Object.assign(new Error("bad_card"), { code: "bad_card" });
    const m = mstate();
    S.cards[id] -= 1;
    if (S.cards[id] <= 0) { delete S.cards[id]; delete S.newCards[id]; }
    save(true);
    try {
      const j = await marketCall({ a: "list", card: id, price });
      m.listed++;
      save(true);
      document.dispatchEvent(new CustomEvent("jg:change"));
      return j.listing;
    } catch (e) {
      S.cards[id] = (S.cards[id] || 0) + 1;
      save(true);
      throw e;
    }
  }
  async function marketBuy(l) {
    if (S.coins < l.p) throw Object.assign(new Error("coins"), { code: "coins" });
    const j = await marketCall({ a: "buy", id: l.id, price: l.p });
    marketApply([j.entry]);
    return j.entry;
  }
  async function marketCancel(id) {
    const j = await marketCall({ a: "cancel", id });
    marketApply([j.entry]);
    return j.entry;
  }
  const market = {
    tradable, floorPrice, MAX_PRICE, shopItems, shopPrice, shopBuy, sync: marketSync, browse: marketBrowse, list: marketList, buy: marketBuy, cancel: marketCancel,
    get state() { return mstate(); }, get used() { return !!(S.market && S.market.key); },
  };

  // ---------- 初回とデイリー ----------
  cards().then(() => {
    marketSync().catch(() => {});
    if (!S.flags.welcome) {
      S.flags.welcome = today();
      setTimeout(() => {
        notify("<b>ようこそ！</b><span>カードを集めて遊べます。ガチャ3回分のコインをどうぞ</span>", "note-level", 5200);
        addCoins(300, "ようこそボーナス");
      }, 1200);
    }
    strip();
    showcase();
    checkAch();
    document.dispatchEvent(new CustomEvent("jg:ready"));
  }).catch(() => {});

  window.JG = {
    S, RARITY, PRICE, ACH, TITLES, sfx, cards, get list() { return CARDS; }, get by() { return BY; },
    owned, ownedCount, normalCards, hiddenCards, normalOwned, complete, trueComplete, visible, achList, addCoins, spend, giveCard, checkAch, cardHTML, openCard, tilt, notify, save, today, market,
    exchange, openExchange,
    level, levelXp, title, watchTick, needFor, strip, chimayoi, esc, fmtN, fmtT, COIN_SVG, ROOT,
    reset() { dead = true; try { localStorage.removeItem(KEY); } catch { /* 消せなくても再読み込みする */ } location.reload(); },
    setBest(key, val) { const nb = val > (S.best[key] || 0); if (nb) S.best[key] = val; save(); checkAch(); return nb; },
  };
  updateChip();
})();
