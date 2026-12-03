/* ミニゲーム: ダイヤ掘り（60秒で地下を掘って鉱石を集める。ブロックの絵はこのゲーム用に描いたもの） */
(() => {
  "use strict";
  const J = window.JG, S = J.S;
  const $ = (s, el = document) => el.querySelector(s);
  const cv = $("#cv"), g = cv.getContext("2d");
  const box = $(".dig-box");
  const W = 480, H = 480, T = 40, COLS = 12, SURF = 3, TIME = 60;
  g.imageSmoothingEnabled = false;

  // ブロックの種類
  const AIR = 0, GRASS = 1, DIRT = 2, STONE = 3, COAL = 4, RED = 5, IRON = 6, GOLD = 7, DIA = 8, LAVA = 9, DEEP = 10;
  const ORE = { [COAL]: { pts: 5, c: "#2b2b33", hi: "#4a4a58", name: "石炭" }, [RED]: { pts: 10, c: "#e8262a", hi: "#ff7a6a", name: "レッドストーン" },
    [IRON]: { pts: 15, c: "#d8946a", hi: "#f6c9a6", name: "鉄" }, [GOLD]: { pts: 40, c: "#ffcc2e", hi: "#fff1a0", name: "金" },
    [DIA]: { pts: 100, c: "#38d6f5", hi: "#c8fbff", name: "ダイヤ" } };
  const HARD = { [GRASS]: 0.12, [DIRT]: 0.12, [STONE]: 0.2, [DEEP]: 0.26, [LAVA]: 0.05 };
  const hard = (t) => HARD[t] ?? 0.22;
  const isOre = (t) => !!ORE[t];

  // ---------- 絵（8x8 のドット絵を 5 倍に） ----------
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  function tile(base, fn) {
    const c = document.createElement("canvas");
    c.width = c.height = T;
    const x = c.getContext("2d");
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      x.fillStyle = fn ? fn(i, j) : base[Math.floor(rnd() * base.length)];
      x.fillRect(i * 5, j * 5, 5, 5);
    }
    return c;
  }
  const STONE_C = ["#7f7f87", "#86868e", "#797981", "#8b8b93"], DEEP_C = ["#47474f", "#42424a", "#4c4c55", "#3f3f47"];
  const DIRT_C = ["#7a5131", "#8a5d39", "#6b4629", "#93653f"];
  const TEX = {};
  const variants = (fn) => [0, 1, 2].map(fn);
  TEX[STONE] = variants(() => tile(STONE_C));
  TEX[DEEP] = variants(() => tile(DEEP_C));
  TEX[DIRT] = variants(() => tile(DIRT_C));
  TEX[GRASS] = variants(() => tile(null, (i, j) => j < 2 || (j === 2 && rnd() < 0.5) ? ["#4fae3a", "#5cc244", "#3f9a2f"][Math.floor(rnd() * 3)] : DIRT_C[Math.floor(rnd() * 4)]));
  const oreTex = (o, baseC) => variants(() => {
    // 2x2 くらいのかたまりを 3 つ（遠目でも鉱石だと分かるように）
    const spots = new Set();
    for (let k = 0; k < 3; k++) {
      const cx = 1 + Math.floor(rnd() * 5), cy = 1 + Math.floor(rnd() * 5);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (rnd() < 0.85) spots.add(cx + dx + "," + (cy + dy));
    }
    return tile(null, (i, j) => spots.has(i + "," + j) ? (rnd() < 0.3 ? o.hi : o.c) : baseC[Math.floor(rnd() * baseC.length)]);
  });
  for (const k of Object.keys(ORE)) { TEX[k] = oreTex(ORE[k], STONE_C); TEX["d" + k] = oreTex(ORE[k], DEEP_C); }
  const CAVE = variants(() => tile(["#1d1a17", "#221e1a", "#191613"]));

  // ---------- 世界 ----------
  let rows = [], baseOf = [];
  function genRow(y) {
    const r = [], d = y - SURF, deep = d > 45;
    for (let x = 0; x < COLS; x++) {
      let t;
      if (y < SURF) t = AIR;
      else if (y === SURF) t = GRASS;
      else if (d < 4) t = Math.random() < 0.15 * d ? STONE : DIRT;
      else {
        const base = deep ? DEEP : STONE;
        t = base;
        const ps = [
          [DIA, Math.min(0.02, 0.001 + d * 0.0003)],
          [GOLD, Math.min(0.025, 0.004 + d * 0.0003)],
          [IRON, 0.025],
          [RED, 0.015 + Math.min(0.015, d * 0.0002)],
          [COAL, Math.max(0.012, 0.045 - d * 0.0005)],
          [LAVA, d < 8 ? 0 : Math.min(0.035, 0.005 + d * 0.0004)],
          [AIR, d < 6 ? 0 : 0.025],
        ];
        let q = Math.random();
        for (const [k, p] of ps) { if (q < p) { t = k; break; } q -= p; }
        // 鉱脈・溶岩だまり・洞窟は上や左とつながりやすく
        const up = rows[y - 1] && rows[y - 1][x], lf = r[x - 1];
        if (t === base && up !== undefined && (isOre(up) || up === LAVA || (up === AIR && y - 1 > SURF)) && Math.random() < 0.3) t = up;
        if (t === base && lf !== undefined && (isOre(lf) || lf === LAVA || lf === AIR) && Math.random() < 0.25) t = lf;
      }
      r.push(t);
    }
    return r;
  }
  const at = (x, y) => {
    if (x < 0 || x >= COLS) return STONE;
    while (rows.length <= y) { baseOf.push(rows.length - SURF > 45 ? "d" : ""); rows.push(genRow(rows.length)); }
    return y < 0 ? AIR : rows[y][x];
  };
  const set = (x, y, t) => { at(x, y); rows[y][x] = t; };

  // ---------- 状態 ----------
  let st = "idle", left = TIME, score = 0, maxY = 0, combo = 0, lastOre = -9, flash = 0, shake = 0, now = 0;
  let P, act, camY, parts, floats, hold = null, queued = null, ores = {};
  function reset() {
    rows = []; baseOf = [];
    left = TIME; score = 0; combo = 0; lastOre = -9; flash = 0; shake = 0;
    P = { x: 6, y: SURF - 1, fx: 6, fy: SURF - 1, face: 1 };
    maxY = P.y; act = null; camY = 0; parts = []; floats = []; hold = null; queued = null; ores = {};
    hud();
  }
  function hud() {
    $("#time").textContent = Math.ceil(left);
    $("#score").textContent = score;
  }

  function addFloat(x, y, text, color) { floats.push({ x, y, text, color, life: 1 }); }
  function burst(x, y, colors, n = 10) {
    for (let i = 0; i < n; i++) parts.push({ x: x * T + T / 2, y: y * T + T / 2, vx: (Math.random() - 0.5) * 260, vy: -Math.random() * 220 - 40, life: 0.6 + Math.random() * 0.4, c: colors[i % colors.length] });
  }

  function finishDig() {
    const { x, y, t } = act;
    act = null;
    set(x, y, AIR);
    if (t === LAVA) {
      left = Math.max(0, left - 3); flash = 1; shake = 0.35;
      J.sfx.boom();
      burst(x, y, ["#ff7a1a", "#ffcc2e", "#ff3d00"], 16);
      addFloat(x, y, "-3秒", "#ff6a3a");
      combo = 0;
    } else if (isOre(t)) {
      const o = ORE[t];
      combo = now - lastOre < 1.2 ? combo + 1 : 0;
      lastOre = now;
      const mul = 1 + Math.min(combo, 10) * 0.1;
      const pts = Math.round(o.pts * mul);
      score += pts;
      ores[t] = (ores[t] || 0) + 1;
      burst(x, y, [o.c, o.hi], 14);
      addFloat(x, y, `+${pts}${combo ? ` ×${mul.toFixed(1)}` : ""}`, o.hi);
      (t === DIA ? J.sfx.rare : J.sfx.coin)();
    } else if (t !== AIR) {
      burst(x, y, t === DIRT || t === GRASS ? DIRT_C : t === DEEP ? DEEP_C : STONE_C, 6);
      J.sfx.dig();
    }
    P.x = x; P.y = y;
    if (y > P.fy + 0.5 && t === AIR) P.fy = y;
    if (P.y > maxY) { score += P.y - maxY; maxY = P.y; }
    hud();
  }

  function step(dt) {
    now += dt;
    if (st !== "play") return;
    left -= dt;
    if (left <= 0) { left = 0; hud(); return over(); }
    if (Math.ceil(left) !== Math.ceil(left + dt)) hud();
    if (act) {
      act.p += dt / act.need;
      if (act.drop) P.fy = P.y + Math.min(1, act.p);
      if (act.p >= 1) finishDig();
    } else if (at(P.x, P.y + 1) === AIR) {
      act = { x: P.x, y: P.y + 1, t: AIR, p: 0, need: 0.05, drop: true };
    } else {
      const d = queued ?? hold;
      queued = null;
      if (d !== null) {
        const nx = d === 0 ? P.x : P.x + d, ny = d === 0 ? P.y + 1 : P.y;
        if (d) P.face = d;
        if (nx >= 0 && nx < COLS) {
          const t = at(nx, ny);
          act = { x: nx, y: ny, t, p: 0, need: t === AIR ? 0.07 : hard(t) };
        }
      }
    }
    // 見た目の位置をなめらかに
    P.fx += (P.x - P.fx) * Math.min(1, dt * 18);
    if (!(act && act.drop)) P.fy += (P.y - P.fy) * Math.min(1, dt * 18);
  }

  // ---------- 描画 ----------
  function drawPlayer(px, py) {
    const s = 5, f = P.face;
    g.fillStyle = "rgba(0,0,0,.55)";
    g.fillRect(px + 2, py - 3, 36, 43);
    const pix = (i, j, c) => { g.fillStyle = c; g.fillRect(px + (f > 0 ? i : 7 - i) * s, py + j * s, s, s); };
    // ふつうの炭鉱夫（黄色いヘルメット＋ライト・オレンジの作業着・茶色のズボン）
    for (let i = 0; i < 8; i++) pix(i, 0, i === 7 ? "#fff6c2" : "#f2c230");
    for (let i = 1; i < 7; i++) pix(i, 1, i === 1 ? "#d9a520" : "#e0ad6e");
    for (let i = 1; i < 7; i++) pix(i, 2, "#e0ad6e");
    pix(4, 2, "#2a1d14"); pix(6, 2, "#2a1d14");
    for (let i = 1; i < 7; i++) pix(i, 3, i > 3 ? "#7a4a2a" : "#e0ad6e");
    for (let j = 4; j < 6; j++) for (let i = 1; i < 7; i++) pix(i, j, i === 1 || i === 6 ? "#e0ad6e" : j === 4 && (i === 3 || i === 4) ? "#ffe066" : "#ef7d22");
    for (let j = 6; j < 8; j++) for (let i = 2; i < 6; i++) pix(i, j, "#6b4a2b");
    // つるはし
    const sw = act && act.t !== AIR ? Math.sin(now * 40) * 0.6 : 0;
    g.save();
    g.translate(px + (f > 0 ? 36 : 4), py + 22);
    g.rotate((f > 0 ? -0.6 : 0.6) + sw * f);
    g.fillStyle = "#8a5d39"; g.fillRect(-2, -14, 4, 18);
    g.fillStyle = "#5ad8ff"; g.fillRect(-9, -16, 18, 4);
    g.restore();
  }

  function draw() {
    camY += (Math.max(0, P.fy - 3.2) - camY) * 0.15;
    const ox = shake > 0 ? (Math.random() - 0.5) * 10 * shake : 0, oy = shake > 0 ? (Math.random() - 0.5) * 10 * shake : 0;
    g.save();
    g.translate(ox, oy);
    // 空
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#7fc4ff"); sky.addColorStop(1, "#cbe8ff");
    g.fillStyle = sky; g.fillRect(-10, -10, W + 20, H + 20);
    const y0 = Math.floor(camY);
    for (let y = y0; y < y0 + 14; y++) {
      const sy = Math.round((y - camY) * T);
      for (let x = 0; x < COLS; x++) {
        const t = at(x, y), sx = x * T, v = (x * 7 + y * 13) % 3;
        if (t === AIR) { if (y > SURF) g.drawImage(CAVE[v], sx, sy); continue; }
        if (t === LAVA) {
          g.fillStyle = "#e85a0c"; g.fillRect(sx, sy, T, T);
          for (let k = 0; k < 6; k++) {
            const fx = (Math.sin(now * 2 + k * 1.7 + x) * 0.5 + 0.5) * 35, fy = (Math.cos(now * 1.3 + k * 2.1 + y) * 0.5 + 0.5) * 35;
            g.fillStyle = k % 2 ? "#ffb02e" : "#ff7a1a"; g.fillRect(sx + Math.floor(fx / 5) * 5, sy + Math.floor(fy / 5) * 5, 5, 5);
          }
          continue;
        }
        const tex = isOre(t) ? TEX[(baseOf[y] || "") + t] || TEX[t] : TEX[t];
        g.drawImage(tex[v], sx, sy);
        if (isOre(t) && t >= GOLD) { // キラッ
          const tw = (Math.sin(now * 4 + x * 3 + y) + 1) / 2;
          g.fillStyle = `rgba(255,255,255,${tw * 0.5})`; g.fillRect(sx + 15, sy + 10, 5, 5);
        }
      }
    }
    // 掘っている途中のヒビ
    if (act && act.t !== AIR) {
      const sx = act.x * T, sy = (act.y - camY) * T, k = Math.min(1, act.p);
      g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 3; g.beginPath();
      const n = Math.ceil(k * 5);
      for (let i = 0; i < n; i++) { g.moveTo(sx + 20, sy + 20); g.lineTo(sx + 20 + Math.cos(i * 1.9) * 18 * k, sy + 20 + Math.sin(i * 1.9) * 18 * k); }
      g.stroke();
    }
    // プレイヤー
    drawPlayer(P.fx * T, (P.fy - camY) * T);
    // 粒・文字
    for (const p of parts) { g.fillStyle = p.c; g.fillRect(p.x - 3, p.y - camY * T - 3, 6, 6); }
    g.font = "bold 20px DotGothic16, sans-serif"; g.textAlign = "center";
    for (const f of floats) {
      g.globalAlpha = Math.min(1, f.life * 2);
      g.fillStyle = "#000"; g.fillText(f.text, f.x * T + 22, (f.y - camY) * T - (1 - f.life) * 40 + 2);
      g.fillStyle = f.color; g.fillText(f.text, f.x * T + 20, (f.y - camY) * T - (1 - f.life) * 40);
    }
    g.globalAlpha = 1;
    g.restore();
    // 深さ・コンボ
    g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(8, 8, 118, 30);
    g.fillStyle = "#fff"; g.font = "18px DotGothic16, sans-serif"; g.textAlign = "left";
    g.fillText(`深さ ${Math.max(0, P.y - SURF + 1)}m`, 16, 29);
    if (combo > 0 && now - lastOre < 1.2) {
      g.fillStyle = "#ffd25a"; g.textAlign = "right"; g.font = "22px DotGothic16, sans-serif";
      g.fillText(`${combo + 1} COMBO!`, W - 14, 32);
    }
    if (flash > 0) { g.fillStyle = `rgba(255,60,0,${flash * 0.45})`; g.fillRect(0, 0, W, H); }
  }

  let last = 0;
  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    step(dt);
    for (const p of parts) { p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    parts = parts.filter((p) => p.life > 0);
    for (const f of floats) f.life -= dt * 0.9;
    floats = floats.filter((f) => f.life > 0);
    flash = Math.max(0, flash - dt * 2.5);
    shake = Math.max(0, shake - dt);
    draw();
    requestAnimationFrame(loop);
  }

  // ---------- 開始・終了 ----------
  function overlay(html, cls) {
    box.querySelector(".game-start, .game-over")?.remove();
    const el = document.createElement("div");
    el.className = cls;
    el.innerHTML = html;
    box.append(el);
    return el;
  }
  function begin() {
    box.querySelector(".game-start, .game-over")?.remove();
    reset();
    st = "play";
    J.sfx.good();
    cv.focus({ preventScroll: true });
  }
  function over() {
    st = "over";
    act = null;
    const nb = J.setBest("dig", score);
    $("#best").textContent = S.best.dig || 0;
    S.stats.games++;
    const coins = Math.floor(score / 20);
    const list = Object.keys(ORE).filter((k) => ores[k]).map((k) => `${ORE[k].name} ×${ores[k]}`).join(" · ");
    overlay(`<div><h2>タイムアップ！</h2><div class="go-score">${score}</div>
      <p>${nb && score ? '<span class="nb">ベスト更新！</span> · ' : ""}深さ ${Math.max(0, maxY - SURF + 1)}m</p>
      <p>${list || "鉱石なし"}</p><p>+${coins} コイン</p>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>もう一回</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`, "game-over");
    if (coins) J.addCoins(coins, `ダイヤ掘り ${score}点`);
  }

  // ---------- 操作 ----------
  const KEYS = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1, ArrowDown: 0, s: 0, S: 0 };
  addEventListener("keydown", (e) => {
    if (!(e.key in KEYS)) {
      if ((e.key === " " || e.key === "Enter") && st !== "play" && !e.target.closest("button, a")) { e.preventDefault(); begin(); }
      return;
    }
    if (st !== "play") return;
    e.preventDefault();
    hold = KEYS[e.key];
    if (!e.repeat) queued = KEYS[e.key];
  });
  addEventListener("keyup", (e) => { if (e.key in KEYS && hold === KEYS[e.key]) hold = null; });
  addEventListener("blur", () => (hold = null));
  const pad = $("#pad");
  pad.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-d]");
    if (!b || st !== "play") return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    b.classList.add("on");
    hold = queued = +b.dataset.d;
  });
  const up = (e) => { const b = e.target.closest("[data-d]"); if (b) b.classList.remove("on"); hold = null; };
  pad.addEventListener("pointerup", up);
  pad.addEventListener("pointercancel", up);
  pad.addEventListener("contextmenu", (e) => e.preventDefault());
  // 画面タップ: プレイヤーより左右・下を押した方向に掘る
  cv.addEventListener("pointerdown", (e) => {
    if (st !== "play") return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    const dx = x - (P.fx * T + 20), dy = y - ((P.fy - camY) * T + 20);
    hold = queued = dy > Math.abs(dx) ? 0 : dx < 0 ? -1 : 1;
  });
  cv.addEventListener("pointerup", () => (hold = null));
  cv.addEventListener("pointercancel", () => (hold = null));
  box.addEventListener("click", (e) => { if (e.target.closest("[data-start]")) begin(); });

  reset();
  requestAnimationFrame(loop);
  box.insertAdjacentHTML("afterend", '<p class="dig-hint">操作: ← → ↓（A / D / S）。押しっぱなしで掘り続けます</p>');
  J.cards().then(() => {
    $("#best").textContent = S.best.dig || 0;
    overlay(`<div><h2>ダイヤ掘り</h2><p>60秒で地下を掘りすすめて、鉱石を集めよう。</p>
      <div class="rules"><span>・深く行くほどダイヤや金が増える</span><span>・鉱石を続けて掘るとコンボで点数アップ</span><span>・溶岩を掘ると −3 秒</span><span>・3000 点で実績「ダイヤの匠」</span></div>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>スタート</button></div></div>`, "game-start");
  });
})();
