/* ブロックアリーナ — 3D アクション。ウェーブごとに強化を選び、5 ウェーブごとにボス。
   集めたソウルで永続強化できる（やりこみ要素）。three.js は g3d.js 経由で読む */
(() => {
  "use strict";
  const J = window.JG, S = J.S, G = window.G3D;
  const $ = (s, r = document) => r.querySelector(s);
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const turn = (a, to, max) => { const d = angDiff(to, a); return a + clamp(d, -max, max); };
  const easeBack = (x) => { const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const sfx = (k) => J.sfx[k] && J.sfx[k]();
  const ARENA_R = 19.4;

  // ---------- セーブ（永続強化） ----------
  const AR = (S.arena = Object.assign({ souls: 0, perks: {}, bestWave: 0, kills: 0, bosses: 0, runs: 0, bossLog: {} }, S.arena || {}));
  const pl = (id) => AR.perks[id] || 0;
  // キーの割り当て（1 つの操作に 3 つまで）とスマホのボタン配置
  const ACTS = [["up", "上へ"], ["down", "下へ"], ["left", "左へ"], ["right", "右へ"], ["atk", "攻撃"], ["dash", "回避"], ["sp", "必殺"], ["pause", "一時停止"]];
  const DEF_KEYS = { up: ["KeyW", "ArrowUp", ""], down: ["KeyS", "ArrowDown", ""], left: ["KeyA", "ArrowLeft", ""], right: ["KeyD", "ArrowRight", ""], atk: ["KeyJ", "Enter", ""], dash: ["KeyK", "Space", "ShiftLeft"], sp: ["KeyL", "KeyE", ""], pause: ["Escape", "KeyP", ""] };
  const keyCopy = (k) => JSON.parse(JSON.stringify(k));
  if (!AR.keys) AR.keys = keyCopy(DEF_KEYS);
  for (const [a] of ACTS) if (!Array.isArray(AR.keys[a])) AR.keys[a] = DEF_KEYS[a].slice();
  let codeAct = {};
  const remap = () => { codeAct = {}; for (const [a] of ACTS) for (const c of AR.keys[a]) if (c && !codeAct[c]) codeAct[c] = a; };
  remap();
  const keyName = (c) => {
    if (!c) return "—";
    const N = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "スペース", Enter: "Enter", Escape: "Esc", ShiftLeft: "左 Shift", ShiftRight: "右 Shift", ControlLeft: "左 Ctrl", ControlRight: "右 Ctrl", AltLeft: "左 Alt", AltRight: "右 Alt", Tab: "Tab", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\" };
    if (N[c]) return N[c];
    if (/^Key[A-Z]$/.test(c)) return c.slice(3);
    if (/^Digit\d$/.test(c)) return c.slice(5);
    if (/^Numpad/.test(c)) return "テンキー " + c.slice(6);
    return c;
  };
  // 永続強化に上限はない。防御だけは 8 段目までは 4% ずつ、そのあとは 100% に近づくだけ（無敵にならない）
  const perkDef = (l) => (l <= 8 ? l * 0.04 : 1 - 0.68 * Math.pow(0.96, l - 8));
  const PERKS = [
    { id: "hp", name: "体力", desc: (l) => `最大HP +${l * 10}`, cost: (l) => 20 + l * 15 },
    { id: "atk", name: "攻撃", desc: (l) => `攻撃力 +${l * 6}%`, cost: (l) => 25 + l * 20 },
    { id: "def", name: "防御", desc: (l) => `受けるダメージ -${+(perkDef(l) * 100).toFixed(1)}%`, cost: (l) => 30 + l * 25 },
    { id: "spd", name: "素早さ", desc: (l) => `移動速度 +${l * 4}%`, cost: (l) => 30 + l * 30 },
    { id: "heal", name: "休けい", desc: (l) => `ウェーブの合間の回復 +${l * 6}%`, cost: (l) => 25 + l * 25 },
    { id: "luck", name: "運", desc: (l) => `ソウルの量 +${l * 15}%`, cost: (l) => 60 + l * 60 },
    { id: "reroll", name: "引き直し", desc: (l) => `強化の引き直し ${l} 回`, cost: (l) => 80 + l * 100 },
    { id: "start", name: "スタートダッシュ", desc: (l) => `最初に強化を ${l} つ選ぶ`, cost: (l) => 120 + l * 150, max: () => UPS.reduce((a, u) => a + u.max, 0) }, // 強化の総数より多く選んでも意味がない
  ];

  // ---------- 画面 ----------
  const card = $("#game");
  card.innerHTML = `<div class="g3d-box ar-box" id="box" tabindex="-1">
    <canvas class="g3d-cv" id="cv"></canvas>
    <div class="ar-hud" id="hud" hidden>
      <div class="ar-bars"><div class="ar-hp"><i></i><span></span></div><div class="ar-sp"><i></i><span>必殺</span></div></div>
      <div class="ar-info"><b class="ar-wave"></b><span class="ar-left"></span><span class="ar-soul"></span></div>
    </div>
    <div class="ar-boss" id="bossbar" hidden><span>キングゴーレム</span><div><i></i></div></div>
    <div class="ar-banner" id="banner"></div>
    <div class="g3d-nums" id="nums"></div>
    <div class="g3d-touch" id="touch" hidden>
      <div class="g3d-zone" id="zone"></div>
      <div class="g3d-btns ar-btns"><button type="button" class="b-sp" data-b="sp">必殺</button><button type="button" class="b-dash" data-b="dash">回避</button><button type="button" class="b-atk" data-b="atk">攻撃</button></div>
    </div>
    <button class="g3d-fs" type="button" id="fs" aria-label="全画面">⛶</button>
  </div>`;
  card.insertAdjacentHTML("afterend", `<p class="g3d-hint">移動 WASD / 矢印 · 攻撃 J / クリック · 回避 K / スペース · 必殺 L / 右クリック · 一時停止 Esc（キーとスマホのボタン配置は「操作設定」で変えられる。途中でやめても、つぎはそのウェーブから再開）</p>
  <section class="ar-shop-sec">
    <div class="sec-head"><div><h2>強化</h2><p class="sec-sub">集めたソウルで、ずっと強くなる。いまのソウル <b id="ar-souls">0</b> <button type="button" class="btn btn-ghost btn-sm" data-jg-exchange="coin" data-jg-to="soul">両替</button></p></div></div>
    <div class="ar-shop" id="ar-shop"></div>
    <div class="ar-stats" id="ar-stats"></div>
    <h3 class="ar-bh">ボス図鑑</h3>
    <div class="ar-bosses" id="ar-bosses"></div>
  </section>`);
  const box = $("#box"), cv = $("#cv"), hud = $("#hud"), nums = $("#nums"), bannerEl = $("#banner"), bossbar = $("#bossbar");
  const hpI = $(".ar-hp i", hud), hpT = $(".ar-hp span", hud), spEl = $(".ar-sp", hud), spI = $(".ar-sp i", hud);
  const waveT = $(".ar-wave", hud), leftT = $(".ar-left", hud), soulT = $(".ar-soul", hud);
  const touchEl = $("#touch"), btnsEl = $(".ar-btns", box);
  // 保存したボタンの配置（x, y は枠の中の割合、s は大きさ px）
  function applyLayout() {
    const L = AR.touch;
    btnsEl.classList.toggle("custom", !!L);
    for (const b of btnsEl.querySelectorAll("[data-b]")) {
      const o = L && L[b.dataset.b];
      if (!o) { b.style.cssText = ""; continue; }
      b.style.left = o.x * 100 + "%"; b.style.top = o.y * 100 + "%";
      b.style.width = b.style.height = o.s + "px"; b.style.fontSize = Math.round(10 + o.s * 0.08) + "px";
    }
  }
  applyLayout();

  // ---------- 状態 ----------
  let THREE, R, scene, cam, sun, hero, trail, partMesh, V, D, C;
  let state = "load"; // load / title / play / choose / pause / over
  let P = null, foes = [], shots = [], gems = [], fxs = [], tele = [], pts = [], numArr = [];
  let wave = 0, toSpawn = [], spawnT = 0, clearT = 0, hitstop = 0, shakeA = 0, now = 0, kills = 0, bossKills = 0, boss = null;
  let hpMul = 1, dmgMul = 1, spdMul = 1, rerolls = 0;
  const ct = { x: 0, z: 0 };
  const keys = {};
  let stick = { x: 0, y: 0 };

  // ---------- three.js の部品 ----------
  const geos = {};
  const geo = (w, h, d) => geos[w + "," + h + "," + d] || (geos[w + "," + h + "," + d] = new THREE.BoxGeometry(w, h, d));
  const mats = {};
  const lam = (c, em) => { const k = c + "/" + (em || 0); return mats[k] || (mats[k] = new THREE.MeshLambertMaterial({ color: c, emissive: em || 0 })); };
  function cube(parent, w, h, d, m, x = 0, y = 0, z = 0) {
    const me = new THREE.Mesh(geo(w, h, d), m);
    me.position.set(x, y, z);
    me.castShadow = true;
    parent.add(me);
    return me;
  }
  function piv(parent, x = 0, y = 0, z = 0) { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p; }

  // ---------- 主人公（オリジナルのブロックの騎士） ----------
  function makeHero() {
    const g = new THREE.Group();
    const skin = lam(0xf1c7a1), armor = lam(0x2f62ff), dark = lam(0x1b2142), steel = lam(0xcfd6e6), gold = lam(0xffc43d), red = lam(0xe8343f);
    const legL = piv(g, -0.16, 0.8, 0), legR = piv(g, 0.16, 0.8, 0);
    for (const l of [legL, legR]) { cube(l, 0.26, 0.72, 0.3, dark, 0, -0.36, 0); cube(l, 0.3, 0.2, 0.38, lam(0x3a2a20), 0, -0.7, 0.04); }
    const body = piv(g, 0, 0.8, 0);
    cube(body, 0.64, 0.72, 0.38, armor, 0, 0.38, 0);
    cube(body, 0.68, 0.13, 0.42, lam(0x4a3322), 0, 0.05, 0);
    cube(body, 0.18, 0.18, 0.04, gold, 0, 0.46, 0.2);
    const head = piv(body, 0, 0.74, 0);
    cube(head, 0.5, 0.5, 0.5, skin, 0, 0.26, 0);
    cube(head, 0.58, 0.2, 0.58, steel, 0, 0.46, 0);
    cube(head, 0.08, 0.34, 0.58, steel, -0.27, 0.29, 0);
    cube(head, 0.08, 0.34, 0.58, steel, 0.27, 0.29, 0);
    cube(head, 0.58, 0.36, 0.08, steel, 0, 0.3, -0.27);
    cube(head, 0.1, 0.2, 0.46, red, 0, 0.64, -0.06);
    cube(head, 0.08, 0.09, 0.02, lam(0x16182a), -0.11, 0.24, 0.255);
    cube(head, 0.08, 0.09, 0.02, lam(0x16182a), 0.11, 0.24, 0.255);
    const armL = piv(body, -0.43, 0.66, 0), armR = piv(body, 0.43, 0.66, 0);
    for (const a of [armL, armR]) { cube(a, 0.22, 0.62, 0.24, armor, 0, -0.3, 0); cube(a, 0.28, 0.2, 0.3, steel, 0, -0.02, 0); cube(a, 0.2, 0.16, 0.22, skin, 0, -0.66, 0); }
    cube(armL, 0.08, 0.56, 0.48, lam(0x2a3f9a), -0.15, -0.4, 0.04);
    cube(armL, 0.09, 0.2, 0.2, gold, -0.16, -0.4, 0.04);
    const sw = piv(armR, 0, -0.66, 0);
    cube(sw, 0.08, 0.08, 0.3, lam(0x5a3a22), 0, 0, 0);
    cube(sw, 0.36, 0.08, 0.1, gold, 0, 0, 0.17);
    cube(sw, 0.05, 0.14, 1.25, lam(0xd8f0ff, 0x2a6ab0), 0, 0, 0.84);
    // 斬撃の軌跡（扇形・一周）
    const tm = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const arc = new THREE.Mesh(new THREE.RingGeometry(0.35, 1, 28, 1, -Math.PI / 2 - 1.3, 2.6), tm);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 1, 48, 1, 0, TAU), tm);
    for (const m of [arc, ring]) { m.rotation.x = -Math.PI / 2; m.position.y = 1.15; m.visible = false; g.add(m); }
    trail = { arc, ring, m: tm, t: 0, dur: 0.2 };
    return { g, body, legL, legR, armL, armR, head, sw };
  }

  // ---------- 敵（オリジナル） ----------
  function emat(e, c, em = 0, extra) {
    const m = new THREE.MeshLambertMaterial(Object.assign({ color: c, emissive: em }, extra || {}));
    m.userData.em = em;
    e.mats.push(m);
    return m;
  }
  const legs = (e, g, m, w, h, gap) => { e.legL = piv(g, -gap, h, 0); e.legR = piv(g, gap, h, 0); cube(e.legL, w, h, w, m, 0, -h / 2, 0); cube(e.legR, w, h, w, m, 0, -h / 2, 0); };
  const BUILD = {
    slime(e, g) {
      const m = emat(e, 0x63d65b, 0, { transparent: true, opacity: 0.82 });
      e.body = piv(g);
      cube(e.body, 0.95, 0.85, 0.95, m, 0, 0.43, 0);
      cube(e.body, 0.42, 0.38, 0.42, emat(e, 0x2f8a2c), 0, 0.4, 0);
      const k = lam(0x10140f);
      cube(e.body, 0.13, 0.17, 0.04, k, -0.18, 0.56, 0.48); cube(e.body, 0.13, 0.17, 0.04, k, 0.18, 0.56, 0.48);
      cube(e.body, 0.22, 0.06, 0.04, k, 0, 0.36, 0.48);
      e.hpY = 1.25;
    },
    grunt(e, g) {
      const skin = emat(e, 0x86b34f), cloth = emat(e, 0x7a4a2a), met = emat(e, 0x6e7080);
      legs(e, g, cloth, 0.24, 0.55, 0.14);
      e.body = piv(g, 0, 0.55, 0);
      cube(e.body, 0.56, 0.6, 0.36, cloth, 0, 0.3, 0);
      cube(e.body, 0.5, 0.46, 0.46, skin, 0, 0.86, 0.02);
      cube(e.body, 0.56, 0.18, 0.52, met, 0, 1.1, 0);
      cube(e.body, 0.12, 0.08, 0.02, lam(0xffe14a, 0x6a5000), -0.11, 0.9, 0.26); cube(e.body, 0.12, 0.08, 0.02, lam(0xffe14a, 0x6a5000), 0.11, 0.9, 0.26);
      cube(e.body, 0.1, 0.1, 0.2, skin, 0, 0.78, 0.3);
      e.armL = piv(e.body, -0.37, 0.52, 0); e.armR = piv(e.body, 0.37, 0.52, 0);
      cube(e.armL, 0.18, 0.52, 0.2, skin, 0, -0.24, 0); cube(e.armR, 0.18, 0.52, 0.2, skin, 0, -0.24, 0);
      const club = piv(e.armR, 0, -0.5, 0);
      cube(club, 0.1, 0.1, 0.5, lam(0x6a4424), 0, 0, 0.2); cube(club, 0.22, 0.22, 0.42, lam(0x5a3a1e), 0, 0, 0.6);
      e.club = club;
      e.hpY = 1.95;
    },
    archer(e, g) {
      const robe = emat(e, 0x4b2f7d), dark = emat(e, 0x1c1430);
      legs(e, g, dark, 0.22, 0.55, 0.13);
      e.body = piv(g, 0, 0.55, 0);
      cube(e.body, 0.56, 0.7, 0.36, robe, 0, 0.35, 0);
      cube(e.body, 0.6, 0.3, 0.4, robe, 0, -0.05, 0);
      cube(e.body, 0.52, 0.5, 0.5, robe, 0, 0.95, -0.02);
      cube(e.body, 0.4, 0.36, 0.06, dark, 0, 0.92, 0.23);
      const eye = lam(0xff6ae6, 0xd02ab8);
      cube(e.body, 0.08, 0.06, 0.02, eye, -0.09, 0.95, 0.27); cube(e.body, 0.08, 0.06, 0.02, eye, 0.09, 0.95, 0.27);
      e.armL = piv(e.body, -0.36, 0.6, 0); e.armR = piv(e.body, 0.36, 0.6, 0);
      cube(e.armL, 0.17, 0.5, 0.2, robe, 0, -0.23, 0); cube(e.armR, 0.17, 0.5, 0.2, robe, 0, -0.23, 0);
      const bow = piv(e.armL, 0, -0.48, 0.05);
      const wood = lam(0x8a5a2a);
      cube(bow, 0.06, 0.06, 0.06, wood, 0, 0, 0); cube(bow, 0.06, 0.5, 0.06, wood, 0, 0.26, 0.08); cube(bow, 0.06, 0.5, 0.06, wood, 0, -0.26, 0.08);
      cube(bow, 0.02, 1.0, 0.02, lam(0xeeeeee), 0, 0, 0.13);
      e.armL.rotation.x = -1.3;
      e.hpY = 1.85;
    },
    bomber(e, g) {
      const m = emat(e, 0x2b2b38), band = emat(e, 0xd23b3b);
      legs(e, g, emat(e, 0x1a1a22), 0.2, 0.3, 0.2);
      e.body = piv(g, 0, 0.3, 0);
      cube(e.body, 0.86, 0.8, 0.86, m, 0, 0.4, 0);
      cube(e.body, 0.9, 0.16, 0.9, band, 0, 0.3, 0);
      cube(e.body, 0.14, 0.2, 0.14, lam(0x9a8a6a), 0, 0.9, 0);
      e.spark = cube(e.body, 0.12, 0.12, 0.12, lam(0xffd24a, 0xffa020), 0, 1.04, 0);
      const w = lam(0xffffff), k = lam(0x111111);
      cube(e.body, 0.18, 0.18, 0.03, w, -0.18, 0.58, 0.44); cube(e.body, 0.18, 0.18, 0.03, w, 0.18, 0.58, 0.44);
      cube(e.body, 0.08, 0.1, 0.03, k, -0.16, 0.56, 0.46); cube(e.body, 0.08, 0.1, 0.03, k, 0.16, 0.56, 0.46);
      e.hpY = 1.55;
    },
    knight(e, g) {
      const arm = emat(e, 0x8d96ab), dark = emat(e, 0x3c4152), sh = emat(e, 0x31428c), gold = emat(e, 0xd9a93a);
      legs(e, g, dark, 0.27, 0.7, 0.16);
      e.body = piv(g, 0, 0.7, 0);
      cube(e.body, 0.7, 0.74, 0.42, arm, 0, 0.37, 0);
      cube(e.body, 0.52, 0.52, 0.52, arm, 0, 1.0, 0);
      cube(e.body, 0.44, 0.08, 0.02, lam(0xff4030, 0xb01810), 0, 1.0, 0.27);
      cube(e.body, 0.1, 0.24, 0.4, gold, 0, 1.34, -0.04);
      e.armL = piv(e.body, -0.45, 0.62, 0); e.armR = piv(e.body, 0.45, 0.62, 0);
      cube(e.armL, 0.22, 0.6, 0.24, arm, 0, -0.28, 0); cube(e.armR, 0.22, 0.6, 0.24, arm, 0, -0.28, 0);
      const shield = piv(e.body, 0, 0.3, 0.42);
      cube(shield, 0.95, 1.2, 0.1, sh, 0, 0, 0); cube(shield, 1.03, 0.1, 0.12, gold, 0, 0.58, 0); cube(shield, 1.03, 0.1, 0.12, gold, 0, -0.58, 0);
      cube(shield, 0.2, 0.5, 0.04, gold, 0, 0.05, 0.06); cube(shield, 0.44, 0.14, 0.04, gold, 0, 0.12, 0.06);
      const blade = piv(e.armR, 0, -0.58, 0);
      cube(blade, 0.06, 0.12, 1.0, lam(0xbfc6d6), 0, 0, 0.5);
      e.blade = blade;
      e.hpY = 2.2;
    },
    golem(e, g) {
      const st = emat(e, 0x7f7b73), st2 = emat(e, 0x625f59), moss = emat(e, 0x4f7c39), core = emat(e, 0xffa040, 0xff6a10);
      legs(e, g, st2, 0.75, 1.3, 0.55);
      e.body = piv(g, 0, 1.3, 0);
      cube(e.body, 2.2, 1.7, 1.3, st, 0, 0.9, 0);
      cube(e.body, 2.3, 0.4, 1.4, moss, 0, 1.75, -0.05);
      cube(e.body, 0.5, 0.5, 0.1, core, 0, 1.0, 0.66);
      cube(e.body, 1.0, 0.8, 0.9, st2, 0, 2.1, 0.2);
      const eye = lam(0xffb04a, 0xff7a1a);
      cube(e.body, 0.2, 0.12, 0.04, eye, -0.22, 2.15, 0.66); cube(e.body, 0.2, 0.12, 0.04, eye, 0.22, 2.15, 0.66);
      e.armL = piv(e.body, -1.4, 1.5, 0); e.armR = piv(e.body, 1.4, 1.5, 0);
      for (const a of [e.armL, e.armR]) { cube(a, 0.7, 1.6, 0.7, st, 0, -0.7, 0); cube(a, 0.95, 0.8, 0.95, st2, 0, -1.7, 0.05); cube(a, 0.75, 0.3, 0.75, moss, 0, 0, 0); }
      e.hpY = 4.4;
    },
  };
  const TYPES = {
    slime: { hp: 30, r: 0.55, spd: 3.2, dmg: 8, gems: 1 },
    grunt: { hp: 55, r: 0.5, spd: 3.4, dmg: 12, gems: 2 },
    archer: { hp: 38, r: 0.5, spd: 3.0, dmg: 10, gems: 2 },
    bomber: { hp: 26, r: 0.55, spd: 5.4, dmg: 24, gems: 2 },
    knight: { hp: 115, r: 0.62, spd: 2.5, dmg: 16, gems: 4 },
    golem: { hp: 650, r: 1.6, spd: 2.7, dmg: 26, gems: 40 },
  };

  // ---------- ボスと手下の見た目（オリジナル） ----------
  Object.assign(BUILD, {
    slimeking(e, g) {
      const m = emat(e, 0x52c6ff, 0, { transparent: true, opacity: 0.82 }), gold = lam(0xffc43d, 0x5a3a00), k = lam(0x0a1420);
      e.body = piv(g);
      cube(e.body, 3.2, 2.7, 3.2, m, 0, 1.35, 0);
      cube(e.body, 1.4, 1.2, 1.4, emat(e, 0x2470b0), 0, 1.25, 0);
      cube(e.body, 1.7, 0.36, 1.7, gold, 0, 2.86, 0);
      for (const [x, z] of [[-0.65, -0.65], [0.65, -0.65], [-0.65, 0.65], [0.65, 0.65], [0, 0.65], [0, -0.65]]) cube(e.body, 0.28, 0.5, 0.28, gold, x, 3.25, z);
      cube(e.body, 0.3, 0.3, 0.06, lam(0xff3a5a, 0xa01030), 0, 2.9, 0.88);
      cube(e.body, 0.36, 0.52, 0.06, k, -0.6, 1.75, 1.62); cube(e.body, 0.36, 0.52, 0.06, k, 0.6, 1.75, 1.62);
      cube(e.body, 0.9, 0.16, 0.06, k, 0, 1.05, 1.62);
      e.sz = 1;
      e.hpY = 4.3;
    },
    ignis(e, g) {
      const robe = emat(e, 0xa8321e), dark = emat(e, 0x2a0e08), gold = emat(e, 0xe0a030), eye = lam(0xffe060, 0xffa000);
      e.body = piv(g, 0, 0.35, 0);
      cube(e.body, 1.2, 1.5, 0.9, robe, 0, 0.75, 0);
      cube(e.body, 1.3, 0.14, 1.0, gold, 0, 1.5, 0);
      cube(e.body, 0.95, 0.85, 0.65, robe, 0, 1.95, 0);
      cube(e.body, 0.75, 0.75, 0.75, robe, 0, 2.72, -0.02);
      cube(e.body, 0.3, 0.5, 0.3, robe, 0, 3.2, -0.15);
      cube(e.body, 0.52, 0.48, 0.08, dark, 0, 2.66, 0.36);
      cube(e.body, 0.12, 0.08, 0.03, eye, -0.12, 2.7, 0.41); cube(e.body, 0.12, 0.08, 0.03, eye, 0.12, 2.7, 0.41);
      e.armL = piv(e.body, -0.62, 2.3, 0); e.armR = piv(e.body, 0.62, 2.3, 0);
      cube(e.armL, 0.3, 0.9, 0.32, robe, 0, -0.42, 0); cube(e.armR, 0.3, 0.9, 0.32, robe, 0, -0.42, 0);
      const st = piv(e.armR, 0, -0.85, 0.1);
      cube(st, 0.1, 2.6, 0.1, lam(0x5a3a22), 0, 0.5, 0);
      e.flame = cube(st, 0.36, 0.36, 0.36, lam(0xffb347, 0xff6a10), 0, 1.9, 0);
      e.orbit = piv(g, 0, 2.2, 0);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; cube(e.orbit, 0.32, 0.32, 0.32, lam(0xff9a30, 0xff5a00), Math.sin(a) * 1.4, 0, Math.cos(a) * 1.4).castShadow = false; }
      e.fly = 0.35;
      e.hpY = 3.9;
    },
    zephyr(e, g) {
      const arm = emat(e, 0x2a2d38), dark = emat(e, 0x15161c), red = emat(e, 0xb02030), steel = emat(e, 0x6a7080);
      legs(e, g, dark, 0.34, 1.0, 0.22);
      e.body = piv(g, 0, 1.0, 0);
      cube(e.body, 1.0, 1.0, 0.6, arm, 0, 0.5, 0);
      cube(e.body, 0.46, 0.34, 0.6, steel, -0.68, 0.95, 0); cube(e.body, 0.46, 0.34, 0.6, steel, 0.68, 0.95, 0);
      cube(e.body, 0.68, 0.68, 0.68, arm, 0, 1.38, 0);
      cube(e.body, 0.5, 0.07, 0.03, lam(0xff2a2a, 0xd01010), 0, 1.4, 0.35);
      cube(e.body, 0.1, 0.5, 0.1, red, -0.3, 1.85, 0); cube(e.body, 0.1, 0.5, 0.1, red, 0.3, 1.85, 0);
      e.cape = piv(e.body, 0, 1.0, -0.33);
      cube(e.cape, 1.05, 1.9, 0.07, red, 0, -0.95, 0);
      e.armL = piv(e.body, -0.7, 0.85, 0); e.armR = piv(e.body, 0.7, 0.85, 0);
      cube(e.armL, 0.3, 0.9, 0.32, arm, 0, -0.42, 0); cube(e.armR, 0.3, 0.9, 0.32, arm, 0, -0.42, 0);
      const sw = piv(e.armR, 0, -0.85, 0);
      cube(sw, 0.1, 0.1, 0.4, dark, 0, 0, 0.1); cube(sw, 0.5, 0.1, 0.12, steel, 0, 0, 0.3);
      cube(sw, 0.1, 0.3, 2.3, lam(0x3a3f4f, 0x400808), 0, 0, 1.5);
      cube(sw, 0.04, 0.32, 2.3, lam(0xff4a4a, 0xc01010), 0, 0, 1.5);
      e.hpY = 3.6;
    },
    arachne(e, g) {
      const shell = emat(e, 0x3a2350), dark = emat(e, 0x1a1024), mark = lam(0xff3a7a, 0xa01040), eye = lam(0xff2a2a, 0xd01010), fang = lam(0xeeeeee);
      e.body = piv(g, 0, 1.15, 0);
      cube(e.body, 2.1, 1.5, 2.3, shell, 0, 0.35, -1.3);
      cube(e.body, 0.5, 0.1, 1.2, mark, 0, 1.12, -1.3); cube(e.body, 1.1, 0.1, 0.3, mark, 0, 1.12, -1.0);
      cube(e.body, 1.4, 0.9, 1.3, dark, 0, 0.1, 0.35);
      cube(e.body, 0.95, 0.75, 0.75, shell, 0, 0.25, 1.25);
      for (const [x, y] of [[-0.25, 0.45], [0.25, 0.45], [-0.12, 0.6], [0.12, 0.6], [-0.36, 0.3], [0.36, 0.3]]) cube(e.body, 0.13, 0.13, 0.04, eye, x, y, 1.63);
      cube(e.body, 0.12, 0.35, 0.12, fang, -0.2, -0.2, 1.6); cube(e.body, 0.12, 0.35, 0.12, fang, 0.2, -0.2, 1.6);
      e.lg = [];
      for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) {
        const p = piv(e.body, sd * 0.65, 0.1, 0.85 - i * 0.42);
        p.rotation.y = sd * (0.5 - i * 0.33);
        cube(p, 1.5, 0.17, 0.17, dark, sd * 0.75, 0.3, 0);
        const k = piv(p, sd * 1.5, 0.3, 0);
        cube(k, 0.17, 1.4, 0.17, shell, 0, -0.65, 0);
        k.rotation.z = sd * 0.35;
        e.lg.push({ p, ph: i * 1.3 + (sd > 0 ? Math.PI : 0) });
      }
      e.hpY = 3.4;
    },
    spiderling(e, g) {
      const m = emat(e, 0x4a2a66), eye = lam(0xff2a2a, 0xd01010);
      e.body = piv(g, 0, 0.35, 0);
      cube(e.body, 0.55, 0.4, 0.7, m, 0, 0.05, -0.1); cube(e.body, 0.36, 0.3, 0.3, m, 0, 0.05, 0.35);
      cube(e.body, 0.08, 0.08, 0.03, eye, -0.08, 0.1, 0.51); cube(e.body, 0.08, 0.08, 0.03, eye, 0.08, 0.1, 0.51);
      e.lg = [];
      for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) {
        const p = piv(e.body, sd * 0.25, 0, 0.2 - i * 0.2);
        cube(p, 0.5, 0.07, 0.07, m, sd * 0.25, 0, 0);
        p.rotation.z = -sd * 0.5;
        e.lg.push({ p, ph: i * 1.3 + (sd > 0 ? Math.PI : 0) });
      }
      e.hpY = 0.95;
    },
    frost(e, g) {
      const gown = emat(e, 0x7fd0ff), deep = emat(e, 0x2a6ab0), skin = emat(e, 0xe4ecff), hair = emat(e, 0xf4f8ff), ice = lam(0xc8f4ff, 0x3aa0d0), eye = lam(0x4ad8ff, 0x2a9ad0);
      e.body = piv(g, 0, 0.25, 0);
      cube(e.body, 1.5, 1.6, 1.2, gown, 0, 0.8, 0);
      cube(e.body, 1.6, 0.2, 1.3, deep, 0, 0.1, 0);
      cube(e.body, 0.85, 0.95, 0.55, gown, 0, 2.05, 0);
      cube(e.body, 0.55, 0.55, 0.55, skin, 0, 2.82, 0);
      cube(e.body, 0.62, 0.3, 0.62, hair, 0, 3.05, -0.02); cube(e.body, 0.62, 0.7, 0.14, hair, 0, 2.7, -0.3);
      cube(e.body, 0.1, 0.07, 0.03, eye, -0.12, 2.84, 0.28); cube(e.body, 0.1, 0.07, 0.03, eye, 0.12, 2.84, 0.28);
      for (let i = 0; i < 5; i++) cube(e.body, 0.12, i === 2 ? 0.6 : i % 2 ? 0.42 : 0.5, 0.12, ice, (i - 2) * 0.15, 3.38 + (i === 2 ? 0.1 : 0), 0.1).castShadow = false;
      e.armL = piv(e.body, -0.55, 2.4, 0); e.armR = piv(e.body, 0.55, 2.4, 0);
      cube(e.armL, 0.22, 0.85, 0.24, gown, 0, -0.4, 0); cube(e.armR, 0.22, 0.85, 0.24, gown, 0, -0.4, 0);
      e.orbit = piv(g, 0, 1.8, 0);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU, c = cube(e.orbit, 0.22, 0.6, 0.22, ice, Math.sin(a) * 1.6, 0, Math.cos(a) * 1.6); c.rotation.z = 0.4; c.castShadow = false; }
      e.fly = 0.25;
      e.hpY = 4.0;
    },
    volt(e, g) {
      const core = emat(e, 0xffe94a, 0xffa000), plate = emat(e, 0x2a3570), bolt = lam(0xfff27a, 0xffd000);
      e.body = piv(g, 0, 1.7, 0);
      cube(e.body, 1.15, 1.15, 1.15, core, 0, 0, 0);
      for (const [x, y, z] of [[0.72, 0, 0], [-0.72, 0, 0], [0, 0.72, 0], [0, -0.72, 0], [0, 0, -0.72]]) cube(e.body, x ? 0.2 : 0.9, y ? 0.2 : 0.9, z ? 0.2 : 0.9, plate, x, y, z);
      cube(e.body, 0.9, 0.9, 0.12, plate, 0, 0, 0.7);
      cube(e.body, 0.56, 0.2, 0.04, lam(0x9affff, 0x30e0ff), 0, 0.05, 0.77);
      e.r1 = piv(e.body); e.r2 = piv(e.body);
      e.r1.rotation.z = 0.35; e.r2.rotation.x = 1.1;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        cube(e.r1, 0.18, 0.18, 0.18, bolt, Math.sin(a) * 1.7, 0, Math.cos(a) * 1.7).castShadow = false;
        if (i % 2 === 0) cube(e.r2, 0.16, 0.16, 0.16, bolt, Math.sin(a) * 1.35, 0, Math.cos(a) * 1.35).castShadow = false;
      }
      e.hpY = 3.7;
    },
    dragon(e, g) {
      const bone = emat(e, 0xe8e0cc), dark = emat(e, 0x2e2a30), eye = lam(0x50ff8a, 0x20c060), wing = emat(e, 0x4a3a5a, 0, { transparent: true, opacity: 0.85 });
      e.body = piv(g, 0, 1.7, 0);
      cube(e.body, 1.4, 1.1, 2.4, dark, 0, 0, 0);
      for (let i = 0; i < 4; i++) cube(e.body, 1.7, 1.25, 0.18, bone, 0, 0, 0.9 - i * 0.55);
      cube(e.body, 0.3, 0.3, 3.0, bone, 0, 0.7, 0);
      e.neck = piv(e.body, 0, 0.4, 1.2);
      cube(e.neck, 0.4, 0.4, 1.3, bone, 0, 0.35, 0.55).rotation.x = -0.5;
      e.head = piv(e.neck, 0, 0.75, 1.2);
      cube(e.head, 0.95, 0.7, 1.2, bone, 0, 0, 0.3);
      e.jaw = piv(e.head, 0, -0.3, -0.1);
      cube(e.jaw, 0.75, 0.22, 1.0, bone, 0, -0.1, 0.5);
      cube(e.head, 0.18, 0.14, 0.04, eye, -0.25, 0.12, 0.91); cube(e.head, 0.18, 0.14, 0.04, eye, 0.25, 0.12, 0.91);
      cube(e.head, 0.14, 0.14, 0.7, bone, -0.32, 0.4, -0.35).rotation.x = 0.5; cube(e.head, 0.14, 0.14, 0.7, bone, 0.32, 0.4, -0.35).rotation.x = 0.5;
      e.tail = [];
      let par = e.body, z = -1.2;
      for (let i = 0; i < 4; i++) { const p = piv(par, 0, i ? 0 : 0.1, z); cube(p, 0.32 - i * 0.05, 0.32 - i * 0.05, 0.9, bone, 0, 0, -0.45); e.tail.push(p); par = p; z = -0.9; }
      e.lg = [[-0.7, 0.7], [0.7, 0.7], [-0.7, -0.8], [0.7, -0.8]].map(([x, z2], i) => {
        const p = piv(e.body, x, -0.3, z2);
        cube(p, 0.26, 1.2, 0.26, bone, 0, -0.55, 0); cube(p, 0.36, 0.14, 0.5, bone, 0, -1.15, 0.12);
        return { p, ph: i % 2 ? Math.PI : 0 };
      });
      e.wingL = piv(e.body, -0.7, 0.75, 0.3); e.wingR = piv(e.body, 0.7, 0.75, 0.3);
      for (const [w, sd] of [[e.wingL, -1], [e.wingR, 1]]) { cube(w, 2.8, 0.14, 0.14, bone, sd * 1.4, 0, 0); cube(w, 2.6, 0.04, 1.8, wing, sd * 1.4, -0.02, -0.9); cube(w, 0.12, 0.1, 1.8, bone, sd * 2.7, 0, -0.9); }
      e.hpY = 4.8;
    },
    mimic(e, g) {
      const wood = emat(e, 0x8a5a2a), wood2 = emat(e, 0x6a4220), gold = emat(e, 0xffc43d, 0x4a3000), tooth = lam(0xf4f0e0), eye = lam(0xff3a2a, 0xd01a10);
      e.body = piv(g);
      cube(e.body, 2.6, 1.3, 1.9, wood, 0, 0.65, 0);
      cube(e.body, 2.7, 0.16, 2.0, gold, 0, 0.12, 0); cube(e.body, 0.2, 1.3, 2.0, gold, -1.25, 0.65, 0); cube(e.body, 0.2, 1.3, 2.0, gold, 1.25, 0.65, 0);
      cube(e.body, 2.3, 0.08, 1.6, emat(e, 0x2a0a0a), 0, 1.31, 0);
      for (let i = 0; i < 8; i++) cube(e.body, 0.16, 0.26, 0.16, tooth, -1.05 + i * 0.3, 1.42, 0.85);
      cube(e.body, 0.7, 0.14, 1.1, emat(e, 0xd83a5a), 0, 1.38, 0.2);
      e.lid = piv(e.body, 0, 1.3, -0.95);
      cube(e.lid, 2.6, 0.75, 1.9, wood2, 0, 0.375, 0.95);
      cube(e.lid, 2.7, 0.16, 2.0, gold, 0, 0.78, 0.95);
      cube(e.lid, 0.4, 0.5, 0.12, gold, 0, 0.2, 1.92);
      for (let i = 0; i < 8; i++) cube(e.lid, 0.16, 0.24, 0.16, tooth, -1.05 + i * 0.3, -0.1, 1.8);
      cube(e.lid, 0.3, 0.2, 0.05, eye, -0.6, 0.45, 1.92); cube(e.lid, 0.3, 0.2, 0.05, eye, 0.6, 0.45, 1.92);
      e.hpY = 3.3;
    },
    shade(e, g) {
      const s = piv(g);
      s.scale.setScalar(1.3);
      const dark = emat(e, 0x17121f), purple = emat(e, 0x3e2468), glow = lam(0xc080ff, 0x9040ff);
      legs(e, s, dark, 0.26, 0.8, 0.16);
      e.body = piv(s, 0, 0.8, 0);
      cube(e.body, 0.64, 0.72, 0.38, purple, 0, 0.38, 0);
      cube(e.body, 0.68, 0.13, 0.42, dark, 0, 0.05, 0);
      cube(e.body, 0.5, 0.5, 0.5, dark, 0, 1.0, 0);
      cube(e.body, 0.58, 0.2, 0.58, purple, 0, 1.2, 0);
      cube(e.body, 0.1, 0.06, 0.03, glow, -0.11, 1.02, 0.26); cube(e.body, 0.1, 0.06, 0.03, glow, 0.11, 1.02, 0.26);
      cube(e.body, 0.72, 0.14, 0.44, glow, 0, 0.72, 0).castShadow = false;
      e.armL = piv(e.body, -0.43, 0.66, 0); e.armR = piv(e.body, 0.43, 0.66, 0);
      cube(e.armL, 0.22, 0.62, 0.24, purple, 0, -0.3, 0); cube(e.armR, 0.22, 0.62, 0.24, purple, 0, -0.3, 0);
      const sw = piv(e.armR, 0, -0.66, 0);
      cube(sw, 0.36, 0.08, 0.1, dark, 0, 0, 0.17);
      cube(sw, 0.05, 0.14, 1.25, lam(0xb080ff, 0x7020d0), 0, 0, 0.84);
      e.hpY = 3.2;
    },
    shadeclone(e, g) { BUILD.shade(e, g); for (const m of e.mats) { m.transparent = true; m.opacity = 0.7; } },
    maou(e, g) {
      const s = piv(g);
      s.scale.setScalar(1.45);
      const arm = emat(e, 0x1e1a2a), red = emat(e, 0x7a0e1c), gold = emat(e, 0xd0a040), glow = lam(0xff4040, 0xff1010), horn = emat(e, 0xd8d0c0);
      legs(e, s, arm, 0.36, 1.0, 0.24);
      e.body = piv(s, 0, 1.0, 0);
      cube(e.body, 1.1, 1.05, 0.62, arm, 0, 0.52, 0);
      cube(e.body, 0.5, 0.4, 0.66, gold, -0.74, 1.0, 0); cube(e.body, 0.5, 0.4, 0.66, gold, 0.74, 1.0, 0);
      cube(e.body, 0.12, 0.45, 0.12, horn, -0.74, 1.35, 0); cube(e.body, 0.12, 0.45, 0.12, horn, 0.74, 1.35, 0);
      cube(e.body, 0.3, 0.3, 0.06, glow, 0, 0.65, 0.33);
      cube(e.body, 0.64, 0.64, 0.64, arm, 0, 1.4, 0);
      cube(e.body, 0.46, 0.07, 0.03, glow, 0, 1.42, 0.33);
      for (const sd of [-1, 1]) { cube(e.body, 0.14, 0.5, 0.14, horn, sd * 0.36, 1.85, 0).rotation.z = -sd * 0.35; cube(e.body, 0.12, 0.4, 0.12, horn, sd * 0.5, 2.2, 0).rotation.z = -sd * 0.9; }
      cube(e.body, 0.5, 0.12, 0.5, gold, 0, 1.76, 0);
      e.cape = piv(e.body, 0, 1.05, -0.34);
      cube(e.cape, 1.3, 2.0, 0.07, red, 0, -1.0, 0);
      e.armL = piv(e.body, -0.74, 0.88, 0); e.armR = piv(e.body, 0.74, 0.88, 0);
      cube(e.armL, 0.34, 0.95, 0.36, arm, 0, -0.45, 0); cube(e.armR, 0.34, 0.95, 0.36, arm, 0, -0.45, 0);
      const sc = piv(e.armR, 0, -0.9, 0);
      cube(sc, 0.1, 0.1, 2.0, gold, 0, 0, 0.5);
      e.orb = cube(sc, 0.36, 0.36, 0.36, glow, 0, 0, 1.55);
      e.hpY = 5.6;
    },
  });
  Object.assign(TYPES, {
    slimeking: { hp: 820, r: 1.9, spd: 2.4, dmg: 24, gems: 45 },
    ignis: { hp: 640, r: 0.9, spd: 3.4, dmg: 20, gems: 45 },
    zephyr: { hp: 900, r: 0.9, spd: 4.4, dmg: 26, gems: 50 },
    arachne: { hp: 820, r: 1.6, spd: 3.8, dmg: 20, gems: 50 },
    frost: { hp: 880, r: 1.0, spd: 2.8, dmg: 22, gems: 55 },
    volt: { hp: 860, r: 1.2, spd: 3.0, dmg: 22, gems: 55 },
    dragon: { hp: 1150, r: 1.9, spd: 3.2, dmg: 28, gems: 70 },
    mimic: { hp: 1000, r: 1.5, spd: 3.0, dmg: 24, gems: 150 },
    shade: { hp: 950, r: 0.7, spd: 5.6, dmg: 24, gems: 60 },
    maou: { hp: 1900, r: 1.9, spd: 2.8, dmg: 32, gems: 200 },
    spiderling: { hp: 16, r: 0.4, spd: 6.2, dmg: 7, gems: 1 },
    shadeclone: { hp: 24, r: 0.6, spd: 4.2, dmg: 14, gems: 0 },
  });

  // ---------- 強化（1 回の挑戦の中だけ） ----------
  const UPS = [
    { id: "atk", icon: "攻", name: "攻撃力アップ", desc: "攻撃力 +20%", max: 10, f: () => (P.atk *= 1.2) },
    { id: "hp", icon: "体", name: "タフネス", desc: "最大HP +25（回復も）", max: 10, f: () => { P.maxHp += 25; P.hp += 25; } },
    { id: "spd", icon: "速", name: "俊足", desc: "移動速度 +10%", max: 5, f: () => (P.spd *= 1.1) },
    { id: "crit", icon: "会", name: "会心", desc: "会心率 +8%（ダメージ 2 倍）", max: 6, f: () => (P.crit += 0.08) },
    { id: "aspd", icon: "連", name: "連撃", desc: "攻撃の速さ +12%", max: 5, f: () => (P.aspd *= 1.12) },
    { id: "range", icon: "長", name: "長剣", desc: "攻撃の届く距離 +15%", max: 4, f: () => (P.range *= 1.15) },
    { id: "steal", icon: "吸", name: "吸血", desc: "攻撃が当たるたび HP +1", max: 5, f: () => (P.steal += 1) },
    { id: "dash", icon: "軽", name: "身軽", desc: "回避の待ち時間 -20%", max: 3, f: () => (P.dashCd *= 0.8) },
    { id: "dashdmg", icon: "抜", name: "すり抜け斬り", desc: "回避でぶつかった敵にダメージ", max: 3, f: () => (P.dashDmg += 1) },
    { id: "sp", icon: "闘", name: "闘志", desc: "必殺ゲージのたまり方 +30%", max: 5, f: () => (P.spGain += 0.3) },
    { id: "wave", icon: "気", name: "剣気", desc: "3 段目の攻撃で斬撃が飛ぶ", max: 5, f: () => (P.wave += 1) },
    { id: "fire", icon: "炎", name: "炎の剣", desc: "当てた敵が 3 秒燃える", max: 5, f: () => (P.fire += 1) },
    { id: "thorns", icon: "棘", name: "トゲの鎧", desc: "攻撃を受けると周りの敵に反撃", max: 3, f: () => (P.thorns += 1) },
    { id: "magnet", icon: "磁", name: "磁石", desc: "ソウルを引き寄せる範囲 +60%", max: 3, f: () => (P.magnet *= 1.6) },
    { id: "revive", icon: "命", name: "不死鳥", desc: "一度だけ HP 50% で復活", max: 1, rare: true, f: () => (P.revive += 1) },
  ];
  const upLv = (id) => P.ups[id] || 0;
  function rollUps(n) {
    const pool = UPS.filter((u) => upLv(u.id) < u.max);
    const out = [];
    while (out.length < n && pool.length) {
      const w = pool.map((u) => (u.rare ? 0.35 : 1));
      let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
      while ((r -= w[i]) > 0) i++;
      out.push(pool.splice(Math.min(i, pool.length - 1), 1)[0]);
    }
    return out;
  }

  // ---------- 世界 ----------
  function buildWorld() {
    scene.add(new THREE.HemisphereLight(0xb4c4ff, 0x3a2a1c, 1.5));
    sun = new THREE.DirectionalLight(0xffe2c0, 2.6);
    sun.castShadow = true;
    const sz = G.touch ? 1024 : 2048;
    sun.shadow.mapSize.set(sz, sz);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -17; sc.right = sc.top = 17; sc.near = 1; sc.far = 70;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    const col = new THREE.Color();
    // 床（石のタイル）
    const tiles = [];
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) if (x * x + z * z <= 20.2 * 20.2) tiles.push([x, z]);
    const fm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.97, 0.5, 0.97), new THREE.MeshLambertMaterial(), tiles.length);
    const o = new THREE.Object3D();
    tiles.forEach(([x, z], i) => {
      o.position.set(x, -0.25 + (Math.random() < 0.08 ? -0.04 : 0), z);
      o.updateMatrix();
      fm.setMatrixAt(i, o.matrix);
      const r = Math.hypot(x, z);
      if (r > 6.4 && r < 7.6) col.setHex(0x9a7c3e);
      else if (r < 1.6) col.setHex(0x5a4c86);
      else col.setHex([0x585d6e, 0x51566a, 0x5f6476, 0x4b5062][(x * 7 + z * 13 + 400) % 4]);
      col.offsetHSL(0, 0, rnd(-0.03, 0.03));
      fm.setColorAt(i, col);
    });
    fm.receiveShadow = true;
    scene.add(fm);
    const under = new THREE.Mesh(new THREE.CylinderGeometry(20.8, 20.8, 0.6, 64), lam(0x1d2030));
    under.position.y = -0.32;
    scene.add(under);
    // 外周の壁
    const n = 140, wm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, h = 0.9 + ((i * 37) % 5) * 0.35 + (i % 9 === 0 ? 1.2 : 0);
      o.position.set(Math.sin(a) * 21, h / 2 - 0.1, Math.cos(a) * 21);
      o.rotation.set(0, a, 0);
      o.scale.set(1.0, h, 1.1);
      o.updateMatrix();
      wm.setMatrixAt(i, o.matrix);
      wm.setColorAt(i, col.setHex(i % 3 ? 0x4a4f63 : 0x434759).offsetHSL(0, 0, rnd(-0.03, 0.03)));
    }
    wm.castShadow = wm.receiveShadow = true;
    scene.add(wm);
    // 柱とたいまつ
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2, x = Math.sin(a) * 22.4, z = Math.cos(a) * 22.4;
      const p = cube(scene, 1.4, 5, 1.4, lam(0x3d4152), x, 2.4, z);
      p.receiveShadow = true;
      cube(scene, 1.7, 0.4, 1.7, lam(0x2c2f3c), x, 5, z);
      cube(scene, 0.6, 0.6, 0.6, lam(0xffb347, 0xff7a10), x, 5.5, z).castShadow = false;
      if (i % 2 === 0) {
        const L = new THREE.PointLight(0xff9440, 60, 22, 1.7);
        L.position.set(x * 0.92, 5.6, z * 0.92);
        scene.add(L);
      }
    }
    const ground = new THREE.Mesh(new THREE.CircleGeometry(140, 48), lam(0x101421));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.2;
    scene.add(ground);
    // 星
    const sp = [];
    for (let i = 0; i < 500; i++) {
      const a = Math.random() * TAU, e = rnd(0.12, 1.2), r = 110;
      sp.push(Math.cos(e) * Math.sin(a) * r, Math.sin(e) * r, Math.cos(e) * Math.cos(a) * r);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 0.6, fog: false })));
    // 粒
    partMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 420);
    partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    partMesh.setColorAt(0, col.setHex(0xffffff));
    partMesh.count = 0;
    partMesh.frustumCulled = false;
    scene.add(partMesh);
  }

  // ---------- 効果 ----------
  function burst(x, y, z, color, n = 10, spd = 5, size = 0.16, life = 0.6, grav = 14) {
    for (let i = 0; i < n; i++) {
      if (pts.length >= 420) pts.shift();
      const a = Math.random() * TAU, u = rnd(0.2, 1);
      pts.push({ x, y, z, vx: Math.cos(a) * spd * u, vy: rnd(0.3, 1.2) * spd, vz: Math.sin(a) * spd * u, life: life * rnd(0.6, 1), max: life, s: size * rnd(0.7, 1.3), c: new THREE.Color(color), g: grav });
    }
  }
  const ownMat = (m) => { m = m.clone(); return m; };
  function addFx(mesh, dur, upd) { scene.add(mesh); fxs.push({ m: mesh, t: 0, dur, upd }); }
  const basic = (c, op = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  let ringGeo, discGeo, colGeo, ballGeo, crescentGeo, arrowGeo, gemGeo, heartGeo, planeGeo, spikeGeo, rootRing;
  function ringFx(x, z, r0, r1, color, dur = 0.45, y = 0.1) {
    const m = new THREE.Mesh(ringGeo, basic(color, 0.9));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    addFx(m, dur, (mm, k) => { mm.scale.setScalar(r0 + (r1 - r0) * (1 - Math.pow(1 - k, 2))); mm.material.opacity = 0.9 * (1 - k); });
  }
  function boomFx(x, z, r, color = 0xff8a30) {
    const m = new THREE.Mesh(ballGeo, basic(color, 0.85));
    m.position.set(x, 0.6, z);
    addFx(m, 0.4, (mm, k) => { mm.scale.setScalar(r * (0.3 + k)); mm.material.opacity = 0.85 * (1 - k); });
    burst(x, 0.6, z, color, 26, 8, 0.22, 0.7);
    burst(x, 0.6, z, 0x333333, 12, 4, 0.3, 0.9, 4);
    ringFx(x, z, 0.5, r, 0xffc070, 0.35);
  }
  function shake(a) { shakeA = Math.max(shakeA, a); }
  function num(x, y, z, text, cls = "") {
    const el = document.createElement("span");
    el.className = "g3d-num " + cls;
    el.textContent = text;
    nums.append(el);
    numArr.push({ el, x: x + rnd(-0.3, 0.3), y, z, t: 0 });
    if (numArr.length > 40) numArr.shift().el.remove();
  }
  function banner(html, cls = "", ms = 1600) {
    bannerEl.className = "ar-banner " + cls;
    bannerEl.innerHTML = html;
    void bannerEl.offsetWidth;
    bannerEl.classList.add("show");
    clearTimeout(banner.t);
    banner.t = setTimeout(() => bannerEl.classList.remove("show"), ms);
  }

  // 床に出す予告（赤い円・線）
  function teleCircle(x, z, r, dur) {
    const g = new THREE.Group();
    const a = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.22, depthWrite: false }));
    const b = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.35, depthWrite: false }));
    const edge = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.8, depthWrite: false }));
    for (const m of [a, b, edge]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    a.scale.setScalar(r); edge.scale.setScalar(r); b.position.y = 0.01;
    g.position.set(x, 0.04, z);
    scene.add(g);
    const t = { g, t: 0, dur, upd: (k) => b.scale.setScalar(Math.max(0.01, r * k)) };
    tele.push(t);
    return t;
  }
  function teleLine(x, z, ang, len, w, dur) {
    const g = new THREE.Group();
    const a = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.25, depthWrite: false }));
    const b = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.4, depthWrite: false }));
    for (const m of [a, b]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    a.scale.set(w, len, 1); a.position.z = len / 2;
    b.position.y = 0.01;
    g.position.set(x, 0.04, z);
    g.rotation.y = ang;
    scene.add(g);
    const t = { g, t: 0, dur, upd: (k) => { b.scale.set(w, Math.max(0.01, len * k), 1); b.position.z = (len * k) / 2; } };
    tele.push(t);
    return t;
  }
  function dropTele(t) { if (!t || t.done) return; scene.remove(t.g); t.g.traverse((m) => m.material && m.material.dispose()); if (t.geo) t.geo.dispose(); t.done = true; }

  // ---------- 挑戦のはじめ ----------
  function newRun(resume) {
    const sus = resume && AR.sus;
    if (!sus) delete AR.sus;
    clearWorld();
    P = {
      x: 0, z: 0, face: Math.PI, kx: 0, kz: 0, mvx: 0, mvz: 0, walk: 0,
      maxHp: 100 + pl("hp") * 10, atk: 20 * (1 + pl("atk") * 0.06), def: perkDef(pl("def")), spd: 7.2 * (1 + pl("spd") * 0.04),
      crit: 0.05, aspd: 1, range: 2.5, dashCd: 0.8, spGain: 1, steal: 0, wave: 0, fire: 0, thorns: 0, dashDmg: 0, magnet: 3, revive: 0,
      ups: {}, sp: 0, inv: 0, dashT: 0, dashCdT: 0, dx: 0, dz: 1, dashHit: null, atkT: 0, swDur: 0.3, combo: 0, comboWin: 0, buf: false, hitDone: true,
      spinT: 0, spinHits: 0, lunge: 0, souls: 0, hurtT: 0, slowT: 0, rootT: 0,
    };
    P.hp = P.maxHp;
    wave = 0; kills = 0; bossKills = 0; boss = null; rerolls = pl("reroll");
    ct.x = 0; ct.z = 0;
    hero.g.visible = true;
    G.clear(box);
    hud.hidden = false;
    $("#touch").hidden = !G.touch;
    if (sus) {
      // 中断したところから: 強化・HP・ソウルを戻して、そのウェーブの最初から
      for (const k of SUS_KEYS) if (sus.P[k] !== undefined) P[k] = sus.P[k];
      kills = sus.kills || 0; bossKills = sus.bossKills || 0; rerolls = sus.rerolls || 0;
      wave = sus.wave - 1;
      renderShop();
      if (sus.choose) choose(sus.choose, () => nextWave());
      else { state = "play"; nextWave(); }
      sfx("good");
      box.focus({ preventScroll: true });
      return;
    }
    AR.runs++;
    J.save();
    renderShop();
    const startUps = pl("start");
    if (startUps) choose(startUps, () => nextWave(), "スタートダッシュ");
    else { state = "play"; nextWave(); }
    sfx("good");
    box.focus({ preventScroll: true });
  }
  // 中断データ（ウェーブの始まりとクリア直後に保存。死ぬかあきらめると消える）
  const SUS_KEYS = ["maxHp", "hp", "atk", "def", "spd", "crit", "aspd", "range", "dashCd", "spGain", "steal", "wave", "fire", "thorns", "dashDmg", "magnet", "revive", "ups", "sp", "souls"];
  function saveRun(chooseN) {
    if (!P || P.hp <= 0) return;
    const sp = {};
    for (const k of SUS_KEYS) sp[k] = k === "ups" ? { ...P.ups } : P[k];
    AR.sus = { wave, choose: chooseN || 0, kills, bossKills, rerolls, P: sp, at: Date.now() };
    J.save();
  }
  function clearWorld() {
    for (const e of foes) removeFoe(e);
    for (const s of shots) scene.remove(s.m);
    for (const g of gems) scene.remove(g.m);
    for (const f of fxs) { scene.remove(f.m); f.m.material.dispose(); }
    for (const t of tele) dropTele(t);
    foes = []; shots = []; gems = []; fxs = []; tele = []; pts = [];
    numArr.forEach((n) => n.el.remove()); numArr = [];
    bossbar.hidden = true;
  }
  function nextWave() {
    wave++;
    saveRun(0);
    hpMul = 1 + (wave - 1) * 0.14 + Math.max(0, wave - 10) * 0.06;
    dmgMul = 1 + (wave - 1) * 0.06;
    spdMul = 1 + Math.min(0.35, wave * 0.012);
    toSpawn = [];
    const isBoss = wave % 5 === 0;
    if (isBoss) {
      const id = bossFor(wave);
      spawnFoe(id, 0, -9);
      const tier = wave / 5;
      for (let i = 0; i < Math.min(6, tier * 2 - 2); i++) toSpawn.push(pick(["slime", "grunt", "archer"]));
      banner(`<small>WAVE ${wave} · BOSS</small>${BOSS[id].name}`, "boss boss-name", 2600);
      sfx("legend");
    } else {
      const n = Math.round(5 + wave * 1.8);
      const pool = [["slime", 3]];
      if (wave >= 2) pool.push(["grunt", 3]);
      if (wave >= 3) pool.push(["archer", 2]);
      if (wave >= 4) pool.push(["bomber", 2]);
      if (wave >= 7) pool.push(["knight", 1.6]);
      const tw = pool.reduce((a, p) => a + p[1], 0);
      for (let i = 0; i < n; i++) {
        let r = Math.random() * tw, j = 0;
        while ((r -= pool[j][1]) > 0) j++;
        toSpawn.push(pool[j][0]);
      }
      banner(`<small>WAVE</small>${wave}`, "", 1500);
      sfx("level");
    }
    spawnT = isBoss ? 3 : 1;
    clearT = 0;
  }

  // ---------- 敵を出す・消す ----------
  function spawnFoe(type, x, z) {
    const T = TYPES[type];
    const e = { type, T, x, z, kx: 0, kz: 0, face: Math.atan2(-x, -z), mats: [], st: "spawn", t: 0.7, cd: rnd(0.6, 1.6), r: T.r, walk: 0, fl: 0, warn: false, burn: 0, bdps: 0, btick: 0, touchCd: 0, vy: 0, y: 0, sd: Math.random() < 0.5 ? -1 : 1 };
    const big = !!BOSS[type];
    e.hp = e.max = T.hp * hpMul * (big ? 1 + (wave / 5 - 1) * 0.55 : 1);
    e.dmg = T.dmg * dmgMul;
    e.spd = T.spd * spdMul;
    e.g = new THREE.Group();
    BUILD[type](e, e.g);
    if (!BOSS[type] && !(AR.seen || (AR.seen = {}))[type]) AR.seen[type] = 1; // 図鑑: 出会ったモンスター
    e.g.position.set(x, 0, z);
    e.g.scale.setScalar(0.01);
    scene.add(e.g);
    // 体力バー
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthTest: false }));
    const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: big ? 0xff8a30 : 0xff4a5a, depthTest: false }));
    for (const s of [bg, fg]) { s.center.set(0, 0.5); s.renderOrder = 10; s.visible = false; scene.add(s); }
    e.bar = { bg, fg, w: big ? 3 : 1.1 };
    // 出てくる光
    const m = new THREE.Mesh(colGeo, basic(big ? BOSS[type].col : 0xa060ff, 0.7));
    m.position.set(x, 2, z);
    addFx(m, 0.8, (mm, k) => { mm.scale.set(1 - k * 0.6, 1 + k, 1 - k * 0.6); mm.material.opacity = 0.7 * (1 - k); });
    if (big) {
      boss = e;
      bossbar.hidden = false;
      $("span", bossbar).textContent = BOSS[type].name;
      e.t = 1.4;
      e.tier = 1 + Math.floor(wave / 30);
      e.summonCd = 6;
      e.rest = 1.2; e.act = null; e.own = []; e.cdm = {}; e.y = 0;
    }
    foes.push(e);
    return e;
  }
  function removeFoe(e) {
    if (e.act && e.act.end) e.act.end(e);
    dropOwn(e);
    for (const L of e.lines || []) dropTele(L.tl);
    for (const B of e.bm || []) dropTele(B.tl);
    scene.remove(e.g, e.bar.bg, e.bar.fg);
    e.bar.bg.material.dispose(); e.bar.fg.material.dispose();
    e.mats.forEach((m) => m.dispose());
    if (e.tl) dropTele(e.tl);
  }
  function spawnAround() {
    let x, z, tries = 0;
    do {
      const a = Math.random() * TAU, r = rnd(13, 18);
      x = Math.sin(a) * r; z = Math.cos(a) * r;
    } while (Math.hypot(x - P.x, z - P.z) < 8 && ++tries < 12);
    return [x, z];
  }

  // ---------- ダメージ ----------
  function hitFoe(e, dmg, nx, nz, kb, opts = {}) {
    if (e.dead || e.st === "spawn") return;
    let crit = false;
    if (!opts.noCrit && Math.random() < P.crit) { dmg *= 2; crit = true; }
    if (e.type === "knight" && !opts.pierce) {
      const toP = Math.atan2(P.x - e.x, P.z - e.z);
      if (Math.abs(angDiff(toP, e.face)) < 1.0) { dmg *= 0.2; kb *= 0.3; num(e.x, e.hpY || 2, e.z, "ガード", "guard"); sfx("click"); }
    }
    if (e === boss && e.st === "stun") dmg *= 1.5;
    if (e.guard) { dmg *= 0.15; kb *= 0.2; e.counter = true; num(e.x, (e.hpY || 2) * 0.9, e.z, "受け流し", "guard"); }
    if (e.hidden) { dmg *= 0.1; kb = 0; num(e.x, (e.hpY || 2) * 0.9, e.z, "カキン", "guard"); }
    e.hp -= dmg;
    e.fl = 0.09;
    const res = isBoss(e) ? 0.12 : e.type === "knight" ? 0.6 : 1;
    e.kx += nx * kb * res; e.kz += nz * kb * res;
    num(e.x, (e.hpY || 2) * 0.8, e.z, Math.round(dmg), crit ? "crit" : opts.cls || "");
    if (!opts.noGain) {
      P.sp = Math.min(100, P.sp + dmg * 0.32 * P.spGain * (e === boss ? 0.5 : 1));
      if (P.steal) P.hp = Math.min(P.maxHp, P.hp + P.steal);
      if (P.fire && !opts.noFire) { e.burn = 3; e.bdps = P.atk * 0.22 * P.fire; }
    }
    burst(e.x, 1, e.z, crit ? 0xffe14a : 0xffffff, crit ? 10 : 6, 5, 0.12, 0.35);
    if (e.hp <= 0) killFoe(e);
  }
  function killFoe(e) {
    if (e.dead) return;
    e.dead = true;
    kills++;
    const big = isBoss(e);
    const col = big ? BOSS[e.type].col : { slime: 0x63d65b, grunt: 0x86b34f, archer: 0x8a5ad8, bomber: 0x444455, knight: 0x9aa3b8, spiderling: 0x4a2a66, shadeclone: 0x6a40b0 }[e.type] || 0xffffff;
    burst(e.x, 0.8, e.z, col, big ? 60 : 16, big ? 10 : 6, big ? 0.35 : 0.2, 0.8);
    let n = e.T.gems * (1 + pl("luck") * 0.15) * (1 + wave * 0.04);
    while (n > 0) { const v = n >= 5 && big ? 5 : 1; dropGem(e.x, e.z, v, false); n -= v; }
    if (Math.random() < (big ? 1 : e.type === "shadeclone" ? 0 : 0.06)) dropGem(e.x, e.z, 0, true);
    if (e.type === "bomber") explode(e, true);
    if (e === boss) {
      bossKills++;
      boss = null;
      bossbar.hidden = true;
      const B = BOSS[e.type];
      if (B.onDeath) B.onDeath(e);
      const first = !AR.bossLog[e.type];
      AR.bossLog[e.type] = (AR.bossLog[e.type] || 0) + 1;
      J.setBest("arenaBoss", Object.keys(AR.bossLog).length);
      if (first) { P.souls += 100; setTimeout(() => state === "play" && banner(`<small>${B.name}</small>初撃破 ソウル +100`, "gold", 1800), 1900); }
      hitstop = 0.35;
      shake(1);
      boomFx(e.x, e.z, 5, 0xffa040);
      banner("<small>BOSS</small>撃破！", "boss", 1800);
      sfx("rare");
    } else sfx("pop");
    removeFoe(e);
  }
  function hurt(dmg, sx, sz) {
    if (state !== "play" || P.inv > 0 || P.dashT > 0 || P.spinT > 0) return false;
    dmg *= 1 - P.def;
    P.hp -= dmg;
    P.inv = 0.7;
    const dx = P.x - sx, dz = P.z - sz, d = Math.hypot(dx, dz) || 1;
    P.kx += (dx / d) * 9; P.kz += (dz / d) * 9;
    num(P.x, 2.2, P.z, "-" + Math.round(dmg), "hurt");
    shake(0.45);
    hitstop = 0.06;
    box.classList.remove("hit"); void box.offsetWidth; box.classList.add("hit");
    sfx("hurt");
    if (P.thorns) {
      for (const e of foes) if (!e.dead && Math.hypot(e.x - P.x, e.z - P.z) < 3.6) hitFoe(e, 22 * P.thorns * (1 + wave * 0.1), (e.x - P.x) / 3, (e.z - P.z) / 3, 6, { noCrit: true, noGain: true, cls: "thorn" });
      ringFx(P.x, P.z, 0.5, 3.6, 0x9aff6a, 0.3);
    }
    if (P.hp <= 0) {
      if (P.revive > 0) {
        P.revive--;
        P.hp = P.maxHp * 0.5;
        P.inv = 2;
        banner("<small>不死鳥</small>復活！", "gold", 1600);
        ringFx(P.x, P.z, 0.5, 7, 0xffb030, 0.6);
        for (const e of foes) if (!e.dead) { const ex = e.x - P.x, ez = e.z - P.z, l = Math.hypot(ex, ez) || 1; if (l < 7) { e.kx += (ex / l) * 14; e.kz += (ez / l) * 14; } }
        sfx("legend");
      } else gameOver();
    }
    return true;
  }
  function explode(e, byPlayer) {
    boomFx(e.x, e.z, 3.2);
    shake(0.5);
    sfx("boom");
    if (!byPlayer && Math.hypot(P.x - e.x, P.z - e.z) < 3.2) hurt(e.dmg, e.x, e.z);
    for (const o of foes) {
      if (o === e || o.dead) continue;
      const dx = o.x - e.x, dz = o.z - e.z, d = Math.hypot(dx, dz);
      if (d < 3.2) hitFoe(o, 70 * (1 + wave * 0.08), dx / (d || 1), dz / (d || 1), 10, { noCrit: true, noGain: true, pierce: true, cls: "boom" });
    }
  }

  // ---------- 主人公の動き ----------
  function nearest(x, z, maxD) {
    let best = null, bd = maxD;
    for (const e of foes) { if (e.dead || e.st === "spawn") continue; const d = Math.hypot(e.x - x, e.z - z) - e.r; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function attackPress() {
    if (state !== "play" || P.spinT > 0) return;
    if (P.atkT > 0 || P.dashT > 0) { P.buf = true; return; }
    startSwing(P.comboWin > 0 ? P.combo + 1 : 1);
  }
  function startSwing(n) {
    if (n > 3) n = 1;
    P.combo = n;
    P.swDur = (n === 3 ? 0.42 : 0.28) / P.aspd;
    P.atkT = P.swDur;
    P.hitDone = false;
    P.buf = false;
    P.comboWin = 0;
    const t = nearest(P.x, P.z, P.range + 3.5);
    if (t) P.face = Math.atan2(t.x - P.x, t.z - P.z);
    else if (Math.hypot(P.mvx, P.mvz) > 0.2) P.face = Math.atan2(P.mvx, P.mvz);
    P.lunge = n === 3 ? 8 : 5;
    const full = n === 3;
    trail.arc.visible = !full; trail.ring.visible = full;
    (full ? trail.ring : trail.arc).scale.setScalar(P.range * (full ? 1.15 : 1) + 0.2);
    trail.t = 0; trail.dur = P.swDur * 0.9;
    trail.m.opacity = 0;
    sfx("swing");
  }
  function doHit(n) {
    const full = n === 3, rng = P.range * (full ? 1.15 : 1), mult = [0, 1, 1.15, 1.9][n];
    let any = false;
    for (const e of foes) {
      if (e.dead || e.st === "spawn") continue;
      const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz);
      if (d > rng + e.r) continue;
      if (!full && Math.abs(angDiff(Math.atan2(dx, dz), P.face)) > 1.25 + Math.atan2(e.r, Math.max(d, 0.1))) continue;
      hitFoe(e, P.atk * mult, dx / (d || 1), dz / (d || 1), full ? 10 : 5);
      any = true;
    }
    if (any) { hitstop = full ? 0.08 : 0.045; shake(full ? 0.3 : 0.15); sfx("hit"); }
    if (full && P.wave) {
      const m = new THREE.Mesh(crescentGeo, basic(0x9ad8ff, 0.9));
      m.rotation.order = "YXZ";
      m.rotation.set(-Math.PI / 2, P.face, 0);
      m.position.set(P.x, 1, P.z);
      shots.push({ kind: "slash", m, x: P.x, z: P.z, vx: Math.sin(P.face) * 16, vz: Math.cos(P.face) * 16, life: 0.75, hit: new Set(), dmg: P.atk * 0.8 * P.wave });
      scene.add(m);
    }
  }
  function dashPress() {
    if (state !== "play" || P.dashCdT > 0 || P.spinT > 0) return;
    let ix = P.mvx, iz = P.mvz;
    const l = Math.hypot(ix, iz);
    if (l < 0.2) { ix = Math.sin(P.face); iz = Math.cos(P.face); } else { ix /= l; iz /= l; }
    P.dx = ix; P.dz = iz;
    P.face = Math.atan2(ix, iz);
    P.dashT = 0.2;
    P.dashCdT = P.dashCd;
    if (P.rootT > 0) { P.rootT = 0; burst(P.x, 0.5, P.z, 0xffffff, 10, 4, 0.15, 0.4); }
    P.atkT = 0; P.comboWin = 0;
    P.dashHit = new Set();
    trail.arc.visible = trail.ring.visible = false;
    burst(P.x, 0.3, P.z, 0xbfe0ff, 8, 3, 0.14, 0.4, 2);
    sfx("dash");
  }
  function specialPress() {
    if (state !== "play" || P.sp < 100 || P.spinT > 0) return;
    P.sp = 0;
    P.spinT = 0.6;
    P.spinHits = 0;
    P.atkT = 0; P.dashT = 0;
    trail.arc.visible = false;
    trail.ring.visible = true;
    trail.ring.scale.setScalar(5.4);
    trail.t = 0; trail.dur = 0.6;
    banner("必殺！", "gold", 700);
    sfx("rare");
  }
  function spinHit() {
    for (const e of foes) {
      if (e.dead || e.st === "spawn") continue;
      const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz);
      if (d < 5.4 + e.r) hitFoe(e, P.atk * 2.4, dx / (d || 1), dz / (d || 1), 13, { pierce: true, noGain: true });
    }
    ringFx(P.x, P.z, 1, 6, 0xffe08a, 0.4, 0.6);
    shake(0.6);
    hitstop = 0.07;
    sfx("boom");
  }

  function updatePlayer(dt) {
    let ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + stick.x;
    let iz = (keys.down ? 1 : 0) - (keys.up ? 1 : 0) - stick.y;
    const il = Math.hypot(ix, iz);
    if (il > 1) { ix /= il; iz /= il; }
    P.mvx = ix; P.mvz = iz;
    P.inv = Math.max(0, P.inv - dt);
    P.dashCdT = Math.max(0, P.dashCdT - dt);
    P.slowT = Math.max(0, P.slowT - dt);
    P.rootT = Math.max(0, P.rootT - dt);
    let vx, vz;
    if (P.dashT > 0) {
      P.dashT -= dt;
      vx = P.dx * 24; vz = P.dz * 24;
      if (P.dashDmg) for (const e of foes) {
        if (e.dead || e.st === "spawn" || P.dashHit.has(e)) continue;
        if (Math.hypot(e.x - P.x, e.z - P.z) < e.r + 0.9) { P.dashHit.add(e); hitFoe(e, P.atk * 0.8 * P.dashDmg, P.dx, P.dz, 4, { cls: "thorn" }); }
      }
      if (Math.random() < 0.6) burst(P.x, 0.5, P.z, 0x9ad0ff, 1, 1, 0.12, 0.3, 0);
      if (P.dashT <= 0 && P.buf) startSwing(1);
    } else {
      const sp = P.rootT > 0 ? 0 : P.spd * (P.atkT > 0 ? 0.3 : P.spinT > 0 ? 0.6 : 1) * (P.slowT > 0 ? 0.5 : 1);
      vx = ix * sp; vz = iz * sp;
      if (il > 0.15 && P.atkT <= 0 && P.spinT <= 0) P.face = turn(P.face, Math.atan2(ix, iz), dt * 16);
    }
    if (P.atkT > 0) {
      vx += Math.sin(P.face) * P.lunge; vz += Math.cos(P.face) * P.lunge;
      P.lunge *= Math.exp(-12 * dt);
      P.atkT -= dt;
      const f = 1 - P.atkT / P.swDur;
      if (!P.hitDone && f >= 0.32) { P.hitDone = true; doHit(P.combo); }
      if (P.atkT <= 0) {
        if (P.buf) startSwing(P.combo + 1);
        else P.comboWin = 0.32;
      }
    } else if (P.comboWin > 0) {
      P.comboWin -= dt;
      if (P.comboWin <= 0) P.combo = 0;
    }
    if (P.spinT > 0) {
      const before = P.spinT;
      P.spinT -= dt;
      if (before > 0.45 && P.spinT <= 0.45) spinHit();
      if (before > 0.15 && P.spinT <= 0.15) spinHit();
    }
    P.x += (vx + P.kx) * dt; P.z += (vz + P.kz) * dt;
    P.kx *= Math.exp(-9 * dt); P.kz *= Math.exp(-9 * dt);
    const d = Math.hypot(P.x, P.z);
    if (d > ARENA_R - 0.4) { P.x *= (ARENA_R - 0.4) / d; P.z *= (ARENA_R - 0.4) / d; }
  }

  function animHero(dt) {
    const h = hero;
    h.g.position.set(P ? P.x : 0, 0, P ? P.z : 0);
    if (!P) { h.body.position.y = 0.8 + Math.sin(now * 2) * 0.02; return; }
    h.g.rotation.y = P.face;
    const sp = P.dashT > 0 ? 0 : Math.hypot(P.mvx, P.mvz) * (P.atkT > 0 ? 0.3 : 1);
    P.walk += dt * sp * 11;
    const sw = Math.sin(P.walk) * Math.min(1, sp) * 0.8;
    h.legL.rotation.x = sw; h.legR.rotation.x = -sw;
    h.body.position.y = 0.8 + Math.abs(Math.sin(P.walk)) * 0.06 * Math.min(1, sp);
    h.body.rotation.x = P.dashT > 0 ? 0.45 : 0;
    if (P.spinT > 0) {
      h.body.rotation.y = -(1 - P.spinT / 0.6) * TAU * 2;
      h.armR.rotation.x = -1.5; h.sw.rotation.x = 1.5;
    } else if (P.atkT > 0) {
      const f = 1 - P.atkT / P.swDur, e = 1 - Math.pow(1 - Math.min(1, f / 0.6), 3);
      const [a0, a1] = P.combo === 1 ? [1.4, -1.5] : P.combo === 2 ? [-1.5, 1.4] : [0.3, -TAU + 0.3];
      h.body.rotation.y = a0 + (a1 - a0) * e;
      h.armR.rotation.x = -1.45; h.sw.rotation.x = 1.45;
      trail.arc.rotation.z = P.combo === 2 ? Math.PI : 0;
    } else {
      h.body.rotation.y *= Math.exp(-14 * dt);
      h.armR.rotation.x = -0.3 - sw * 0.3; h.sw.rotation.x = 0.9;
    }
    h.armL.rotation.x = P.atkT > 0 ? -0.6 : -sw * 0.6;
    h.g.visible = !(P.inv > 0 && Math.floor(P.inv * 14) % 2 === 0) || state !== "play";
    if (!rootRing) { rootRing = new THREE.Mesh(ringGeo, basic(0xffffff, 0.8)); rootRing.rotation.x = -Math.PI / 2; rootRing.visible = false; scene.add(rootRing); }
    rootRing.visible = state === "play" && P.rootT > 0;
    if (rootRing.visible) { rootRing.position.set(P.x, 0.3, P.z); rootRing.scale.setScalar(0.85 + Math.sin(now * 20) * 0.06); }
    if (state === "play" && P.slowT > 0 && Math.random() < 0.3) burst(P.x, 1.2, P.z, 0xaef4ff, 1, 1.5, 0.1, 0.4, 1);
    // 軌跡
    if (trail.arc.visible || trail.ring.visible) {
      trail.t += dt;
      const k = trail.t / trail.dur;
      trail.m.opacity = k < 0.25 ? k * 3 : Math.max(0, 0.75 * (1 - (k - 0.25) / 0.75));
      if (k >= 1) trail.arc.visible = trail.ring.visible = false;
    }
  }

  // ---------- 敵の動き ----------
  function walkAnim(e, dt, sp) {
    e.walk += dt * sp * 3;
    const s = Math.sin(e.walk) * Math.min(1, sp / 2) * 0.7;
    if (e.legL) { e.legL.rotation.x = s; e.legR.rotation.x = -s; }
    return s;
  }
  function moveTo(e, dx, dz, d, sp, dt) { e.x += (dx / d) * sp * dt; e.z += (dz / d) * sp * dt; }
  const AI = {
    slime(e, dt, dx, dz, d) {
      e.cd -= dt;
      if (e.st === "move") {
        const s = 1 + Math.sin(now * 7 + e.x) * 0.06;
        e.body.scale.set(1 / s, s, 1 / s);
        if (e.cd <= 0) { e.st = "hop"; e.t = 0; e.hd = 0.55; const l = Math.min(d, 4.6) / e.hd; e.vx = (dx / d) * l; e.vz = (dz / d) * l; e.face = Math.atan2(dx, dz); }
      } else {
        e.t += dt;
        const f = Math.min(1, e.t / e.hd);
        e.x += e.vx * dt; e.z += e.vz * dt;
        e.y = Math.sin(f * Math.PI) * 1.3;
        e.body.scale.set(0.9, 1.15, 0.9);
        if (f >= 1) {
          e.st = "move"; e.y = 0; e.cd = rnd(0.45, 1.0);
          e.body.scale.set(1.25, 0.7, 1.25);
          if (Math.hypot(P.x - e.x, P.z - e.z) < e.r + 0.65) hurt(e.dmg, e.x, e.z);
        }
      }
    },
    grunt(e, dt, dx, dz, d) {
      if (e.st === "move") {
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 6);
        if (d > 1.7) { moveTo(e, dx, dz, d, e.spd, dt); const s = walkAnim(e, dt, e.spd); e.armL.rotation.x = -s; e.armR.rotation.x = s * 0.5; }
        else { e.st = "wind"; e.t = 0.55; e.warn = true; }
      } else if (e.st === "wind") {
        e.t -= dt;
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 3);
        e.armR.rotation.x = -2.7 * (1 - e.t / 0.55);
        if (e.t <= 0) {
          e.st = "strike"; e.t = 0.2; e.warn = false;
          if (d < 2.4 && Math.abs(angDiff(Math.atan2(dx, dz), e.face)) < 1.1) hurt(e.dmg, e.x, e.z);
          e.kx += Math.sin(e.face) * 4; e.kz += Math.cos(e.face) * 4;
        }
      } else if (e.st === "strike") {
        e.t -= dt;
        e.armR.rotation.x = -2.7 + (1 - e.t / 0.2) * 3.4;
        if (e.t <= 0) { e.st = "rest"; e.t = 0.6; }
      } else { e.t -= dt; e.armR.rotation.x *= 0.9; if (e.t <= 0) e.st = "move"; }
    },
    archer(e, dt, dx, dz, d) {
      e.cd -= dt;
      e.face = turn(e.face, Math.atan2(dx, dz), dt * 7);
      if (e.st === "move") {
        let mx = 0, mz = 0;
        if (d < 6.5) { mx = -dx / d; mz = -dz / d; }
        else if (d > 11) { mx = dx / d; mz = dz / d; }
        else { mx = (-dz / d) * e.sd * 0.6; mz = (dx / d) * e.sd * 0.6; }
        if (Math.hypot(e.x, e.z) > ARENA_R - 2) { mx -= e.x / ARENA_R; mz -= e.z / ARENA_R; e.sd = -e.sd; }
        e.x += mx * e.spd * dt; e.z += mz * e.spd * dt;
        walkAnim(e, dt, Math.hypot(mx, mz) * e.spd);
        if (e.cd <= 0 && d < 17) { e.st = "aim"; e.t = 0.7; e.warn = true; }
      } else {
        e.t -= dt;
        e.armR.rotation.x = -1.3;
        if (e.t <= 0) {
          e.st = "move"; e.warn = false; e.cd = rnd(1.8, 2.8); e.armR.rotation.x = 0;
          const m = new THREE.Mesh(arrowGeo, lam(0xe8d8b0, 0x5a4a2a));
          m.position.set(e.x, 1.2, e.z);
          m.rotation.y = e.face;
          scene.add(m);
          shots.push({ kind: "arrow", m, x: e.x, z: e.z, vx: Math.sin(e.face) * 15, vz: Math.cos(e.face) * 15, life: 2, dmg: e.dmg });
          sfx("click");
        }
      }
    },
    bomber(e, dt, dx, dz, d) {
      e.spark.visible = Math.floor(now * 12) % 2 === 0;
      if (e.st === "move") {
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 8);
        moveTo(e, dx, dz, d, e.spd, dt);
        walkAnim(e, dt, e.spd * 1.4);
        if (d < 1.9) { e.st = "fuse"; e.t = 0.85; e.warn = true; sfx("click"); }
      } else {
        e.t -= dt;
        const s = 1 + Math.sin(now * 40) * 0.08 + (1 - e.t / 0.85) * 0.25;
        e.body.scale.setScalar(s);
        if (e.t <= 0) { e.dead = true; explode(e, false); removeFoe(e); }
      }
    },
    knight(e, dt, dx, dz, d) {
      if (e.st === "move") {
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 2.2);
        if (d > 2.0) { moveTo(e, dx, dz, d, e.spd, dt); walkAnim(e, dt, e.spd); }
        else if (Math.abs(angDiff(Math.atan2(dx, dz), e.face)) < 0.9) { e.st = "wind"; e.t = 0.6; e.warn = true; }
      } else if (e.st === "wind") {
        e.t -= dt;
        e.armR.rotation.x = -2.6 * (1 - e.t / 0.6);
        if (e.t <= 0) {
          e.st = "strike"; e.t = 0.2; e.warn = false;
          if (d < 2.7 && Math.abs(angDiff(Math.atan2(dx, dz), e.face)) < 1.0) hurt(e.dmg, e.x, e.z);
        }
      } else if (e.st === "strike") {
        e.t -= dt;
        e.armR.rotation.x = -2.6 + (1 - e.t / 0.2) * 3.2;
        if (e.t <= 0) { e.st = "rest"; e.t = 0.8; }
      } else { e.t -= dt; e.armR.rotation.x *= 0.9; if (e.t <= 0) e.st = "move"; }
    },
    golem(e, dt, dx, dz, d) {
      const tier = e.tier;
      const fast = tier >= 3 ? 0.8 : 1;
      e.summonCd -= dt;
      e.touchCd -= dt;
      if (e.st === "move") {
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 2.5);
        if (d > 3) { moveTo(e, dx, dz, d, e.spd, dt); const s = walkAnim(e, dt, e.spd * 0.7); e.armL.rotation.x = -s * 0.6; e.armR.rotation.x = s * 0.6; }
        e.t -= dt;
        if (e.t <= 0) {
          const opts = ["slam", "charge"];
          if (tier >= 2) opts.push("quake");
          if (e.hp < e.max * 0.5 && e.summonCd <= 0) opts.push("summon", "summon");
          e.st = pick(opts);
          if (e.st === "slam") { e.t = 1.0 * fast; e.tx = P.x; e.tz = P.z; e.sx = e.x; e.sz = e.z; e.tl = teleCircle(e.tx, e.tz, 3.6, e.t); e.warn = true; }
          if (e.st === "charge") { e.t = 0.85 * fast; e.face = Math.atan2(dx, dz); e.tl = teleLine(e.x, e.z, e.face, 16, 3, e.t); e.warn = true; }
          if (e.st === "quake") { e.t = 0.75 * fast; e.warn = true; }
          if (e.st === "summon") { e.t = 0.8; e.summonCd = 12; e.warn = true; }
        }
      } else if (e.st === "slam") {
        e.t -= dt;
        e.armL.rotation.x = e.armR.rotation.x = -2.8 * (1 - e.t / fast);
        e.body.position.y = 1.3 - 0.3 * (1 - e.t / fast);
        if (e.t <= 0) { e.st = "leap"; e.t = 0; e.warn = false; }
      } else if (e.st === "leap") {
        e.t += dt / 0.5;
        const f = Math.min(1, e.t);
        e.x = e.sx + (e.tx - e.sx) * f; e.z = e.sz + (e.tz - e.sz) * f;
        e.y = Math.sin(f * Math.PI) * 5;
        e.body.position.y = 1.3;
        if (f >= 1) {
          e.y = 0;
          dropTele(e.tl); e.tl = null;
          if (Math.hypot(P.x - e.tx, P.z - e.tz) < 3.6) hurt(e.dmg * 1.2, e.tx, e.tz);
          boomFx(e.tx, e.tz, 3.8, 0xc0a070);
          shake(0.9);
          e.armL.rotation.x = e.armR.rotation.x = 0;
          e.st = "rest"; e.t = 0.9;
        }
      } else if (e.st === "charge") {
        e.t -= dt;
        e.body.rotation.x = 0.3 * (1 - e.t / 0.85);
        if (e.t <= 0) { e.st = "rush"; e.t = 0.85; e.warn = false; dropTele(e.tl); e.tl = null; sfx("dash"); }
      } else if (e.st === "rush") {
        e.t -= dt;
        e.x += Math.sin(e.face) * 19 * dt; e.z += Math.cos(e.face) * 19 * dt;
        walkAnim(e, dt, 9);
        if (Math.random() < 0.5) burst(e.x, 0.3, e.z, 0x8a8070, 2, 3, 0.25, 0.5);
        if (Math.hypot(P.x - e.x, P.z - e.z) < e.r + 0.7) hurt(e.dmg, e.x, e.z);
        if (Math.hypot(e.x, e.z) > ARENA_R - 1.6) {
          e.st = "stun"; e.t = 1.6; e.body.rotation.x = -0.3;
          shake(0.8); boomFx(e.x, e.z, 2.5, 0xc0a070);
          num(e.x, 4.5, e.z, "ダウン！", "crit");
        } else if (e.t <= 0) { e.st = "rest"; e.t = 0.6; e.body.rotation.x = 0; }
      } else if (e.st === "quake") {
        e.t -= dt;
        e.armL.rotation.x = e.armR.rotation.x = -3 * (1 - e.t / (0.75 * fast));
        if (e.t <= 0) {
          e.warn = false;
          e.armL.rotation.x = e.armR.rotation.x = 0;
          const n = tier >= 3 ? 2 : 1;
          for (let i = 0; i < n; i++) setTimeout(() => { if (!e.dead && state !== "over") quake(e); }, i * 650);
          e.st = "rest"; e.t = 1.0 + n * 0.5;
        }
      } else if (e.st === "summon") {
        e.t -= dt;
        if (e.t <= 0) {
          e.warn = false;
          for (let i = 0; i < 2 + Math.min(3, tier); i++) { const a = rnd(0, TAU); const f = spawnFoe(tier >= 2 && i % 2 ? "bomber" : "slime", e.x + Math.sin(a) * 3, e.z + Math.cos(a) * 3); f.x = clamp(f.x, -15, 15); f.z = clamp(f.z, -15, 15); }
          e.st = "rest"; e.t = 0.8;
        }
      } else {
        e.t -= dt;
        e.body.rotation.x *= 0.9;
        e.body.position.y = 1.3;
        if (e.t <= 0) { e.st = "move"; e.t = rnd(1.4, 2.4) * fast; }
      }
      if (e.st !== "leap" && e.touchCd <= 0 && Math.hypot(P.x - e.x, P.z - e.z) < e.r + 0.55) { e.touchCd = 0.8; hurt(e.dmg * 0.5, e.x, e.z); }
    },
  };
  function quake(e) {
    const m = new THREE.Mesh(ringGeo, basic(0xff7a4a, 0.9));
    m.rotation.x = -Math.PI / 2;
    m.position.set(e.x, 0.15, e.z);
    scene.add(m);
    shots.push({ kind: "ring", m, x: e.x, z: e.z, r: 1, life: 3, dmg: e.dmg * 0.75, done: false });
    shake(0.5);
    sfx("boom");
  }


  // ================= ボス（5 ウェーブごとに順番に出る。全 11 体） =================
  const BOSS_ORDER = ["golem", "slimeking", "ignis", "zephyr", "arachne", "frost", "volt", "dragon", "mimic", "shade", "maou"];
  const isBoss = (e) => !!(e && BOSS[e.type]);
  function bossFor(w) {
    const i = w / 5 - 1;
    if (i < BOSS_ORDER.length) return BOSS_ORDER[i];
    if (w % 50 === 0) return "maou";
    return BOSS_ORDER[(i * 7) % (BOSS_ORDER.length - 1)];
  }
  // 弾・落雷・床の毒・光線などの部品
  const bulMats = {};
  const bulMat = (c) => bulMats[c] || (bulMats[c] = basic(c, 0.95));
  const sharedMat = (m) => Object.values(bulMats).includes(m);
  function inArena(x, z, m = 1) { const r = Math.hypot(x, z), lim = ARENA_R - m; return r > lim ? [(x * lim) / r, (z * lim) / r] : [x, z]; }
  function fire(e, ang, spd, o = {}) {
    const r = o.r || 0.35, y = o.y ?? 1.1, off = o.off ?? e.r * 0.8;
    const m = new THREE.Mesh(o.geo || ballGeo, bulMat(o.col || 0xff7a30));
    const cres = o.geo === crescentGeo;
    if (cres) { m.rotation.order = "YXZ"; m.rotation.set(-Math.PI / 2, ang, 0); m.scale.setScalar(o.sc || 1); } else m.scale.setScalar(r);
    const x = (o.x ?? e.x) + Math.sin(ang) * off, z = (o.z ?? e.z) + Math.cos(ang) * off;
    m.position.set(x, y, z);
    scene.add(m);
    shots.push({ kind: "bullet", m, x, z, y, ang, spd, vx: Math.sin(ang) * spd, vz: Math.cos(ang) * spd, r: o.hit || r, life: o.life || 3.5,
      dmg: o.dmg ?? e.dmg * 0.6, slow: o.slow || 0, root: o.root || 0, home: o.home || 0, puddle: o.puddle || null, shared: true, cres });
  }
  function fan(e, base, n, step, spd, o) { for (let i = 0; i < n; i++) fire(e, base + (i - (n - 1) / 2) * step, spd, o); }
  function ringShot(e, n, spd, off, o) { for (let i = 0; i < n; i++) fire(e, off + (i / n) * TAU, spd, o); }
  function strike(x, z, r, delay, dmg, col, o = {}) {
    [x, z] = inArena(x, z, 0.5);
    shots.push({ kind: "strike", m: null, x, z, r, t: delay, tl: teleCircle(x, z, r, delay), dmg, col, o, life: 99 });
  }
  function zone(x, z, r, life, o) {
    const m = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: o.col, transparent: true, opacity: 0, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.06, z);
    m.scale.setScalar(r);
    scene.add(m);
    shots.push({ kind: "zone", m, x, z, r, life, max: life, slow: o.slow || 0, dmg: o.dmg || 0 });
  }
  function pillarFx(x, z, r, col) {
    const m = new THREE.Mesh(colGeo, basic(col, 0.8));
    m.position.set(x, 2, z);
    addFx(m, 0.45, (mm, k) => { const s = (r / 0.8) * (1 - k * 0.4); mm.scale.set(s, 1 + k * 0.8, s); mm.material.opacity = 0.8 * (1 - k); });
    burst(x, 0.4, z, col, 12, 6, 0.2, 0.6);
    ringFx(x, z, 0.4, r, col, 0.3);
  }
  function iceLine(x, z, a, len) {
    for (let s = 1; s < len; s += 1.3) {
      const m = new THREE.Mesh(spikeGeo, basic(0xaef4ff, 0.9));
      m.position.set(x + Math.sin(a) * s, 0, z + Math.cos(a) * s);
      m.rotation.set(rnd(-0.3, 0.3), rnd(0, 3), rnd(-0.3, 0.3));
      addFx(m, 0.8, (mm, k) => { const h = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8; mm.scale.set(1, 0.01 + h * 1.8, 1); mm.position.y = h * 0.9; mm.material.opacity = 0.9 * h; });
    }
  }
  function teleCone(x, z, ang, len, half, dur) {
    const g = new THREE.Group();
    const geo = new THREE.CircleGeometry(len, 28, -Math.PI / 2 - half, half * 2);
    const a = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    const b = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    for (const m of [a, b]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    b.position.y = 0.01;
    g.position.set(x, 0.05, z);
    g.rotation.y = ang;
    scene.add(g);
    const t = { g, t: 0, dur, geo, upd: (k) => b.scale.setScalar(Math.max(0.01, k)) };
    tele.push(t);
    return t;
  }
  function inCone(e, ang, len, half) {
    const dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz);
    return d < len + 0.3 && Math.abs(angDiff(Math.atan2(dx, dz), ang)) < half + Math.atan2(0.4, Math.max(d, 0.5));
  }
  function beam(e, ang, len, w, col) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(planeGeo, basic(col, 0.85));
    m.rotation.x = -Math.PI / 2; m.scale.set(w, len, 1); m.position.z = len / 2;
    const core = new THREE.Mesh(planeGeo, basic(0xffffff, 0.9));
    core.rotation.x = -Math.PI / 2; core.scale.set(w * 0.35, len, 1); core.position.set(0, 0.02, len / 2);
    g.add(m, core);
    g.position.set(e.x, 1.0, e.z);
    g.rotation.y = ang;
    scene.add(g);
    e.own.push(g);
    return { g, ang, len, w };
  }
  function beamHit(e, b) {
    const dx = P.x - e.x, dz = P.z - e.z, s = Math.sin(b.ang), c = Math.cos(b.ang);
    const along = dx * s + dz * c, perp = Math.abs(dx * c - dz * s);
    return along > 0 && along < b.len && perp < b.w / 2 + 0.35;
  }
  function dropOwn(e) {
    if (!e.own) return;
    for (const o of e.own) { scene.remove(o); o.traverse((m) => { if (m.material && !sharedMat(m.material)) m.material.dispose(); }); }
    e.own = [];
  }
  function hurtS(dmg, sx, sz, o) {
    if (!hurt(dmg, sx, sz) || !o || state !== "play") return;
    if (o.slow) { P.slowT = Math.max(P.slowT, o.slow); num(P.x, 2.7, P.z, "スロー", "guard"); }
    if (o.root) { P.rootT = Math.max(P.rootT, o.root); num(P.x, 2.7, P.z, "動けない！ 回避で抜ける", "hurt"); }
  }
  function land(e, r, k, col) {
    if (Math.hypot(P.x - e.x, P.z - e.z) < r) hurt(e.dmg * k, e.x, e.z);
    boomFx(e.x, e.z, r, col);
    shake(0.8);
    sfx("boom");
  }
  function shock(e, col = 0xff7a4a, k = 0.6) {
    const m = new THREE.Mesh(ringGeo, basic(col, 0.9));
    m.rotation.x = -Math.PI / 2;
    m.position.set(e.x, 0.15, e.z);
    scene.add(m);
    shots.push({ kind: "ring", m, x: e.x, z: e.z, r: 1, life: 3, dmg: e.dmg * k, done: false });
  }
  function minion(e, type, ang, dist) { const [x, z] = inArena(e.x + Math.sin(ang) * dist, e.z + Math.cos(ang) * dist, 1); return spawnFoe(type, x, z); }
  function leapStart(e, tx, tz, r, dur) { [tx, tz] = inArena(tx, tz, e.r); e.lp = { sx: e.x, sz: e.z, tx, tz }; e.tl = teleCircle(tx, tz, r, dur); e.warn = true; }
  function leapStep(e, f, h) {
    const L = e.lp;
    e.x = L.sx + (L.tx - L.sx) * f; e.z = L.sz + (L.tz - L.sz) * f;
    e.y = Math.sin(f * Math.PI) * h;
    if (f < 1) return false;
    e.y = 0; dropTele(e.tl); e.tl = null;
    return true;
  }
  // 距離をとって回り込む（基本の動き）
  function keepDist(e, dt, dx, dz, d, keep, turnR = 4) {
    e.face = turn(e.face, Math.atan2(dx, dz), dt * turnR);
    let s;
    if (d > keep + 1) { moveTo(e, dx, dz, d, e.spd, dt); s = e.spd; }
    else if (d < keep - 1.5) { moveTo(e, -dx, -dz, d, e.spd * 0.6, dt); s = e.spd * 0.6; }
    else {
      e.x += (-dz / d) * e.sd * e.spd * 0.4 * dt; e.z += (dx / d) * e.sd * e.spd * 0.4 * dt; s = e.spd * 0.4;
      if (Math.random() < dt * 0.3) e.sd = -e.sd;
    }
    return walkAnim(e, dt, s);
  }
  function spiderLegs(e) { for (const l of e.lg) l.p.rotation.x = Math.sin(e.walk * 1.6 + l.ph) * 0.35; }
  // 回る光線（雷精と魔王）
  const laserMove = (n0, n1, col, spd) => ({
    n: "laser", w: 1.6, cd: 7,
    s(e, dx, dz) {
      const n = e.enr ? n1 : n0, b = Math.atan2(dx, dz) + Math.PI / n;
      e.bm = []; e.bdir = Math.random() < 0.5 ? -1 : 1; e.warn = true;
      for (let i = 0; i < n; i++) { const a = b + (i / n) * TAU; e.bm.push({ a, tl: teleLine(e.x, e.z, a, 24, 1.2, 1.0) }); }
    },
    u(e, dt, dx, dz, d, t) {
      if (t < 1.0) return false;
      if (e.bm[0].tl) { for (const B of e.bm) { dropTele(B.tl); B.tl = null; B.b = beam(e, B.a, 24, 1.2, col); } e.warn = false; sfx("boom"); }
      for (const B of e.bm) {
        B.a += e.bdir * dt * spd * (e.enr ? 1.25 : 1);
        B.b.ang = B.a; B.b.g.rotation.y = B.a; B.b.g.position.set(e.x, 1.0, e.z);
        if (beamHit(e, B.b)) hurt(e.dmg * 0.8, e.x, e.z);
      }
      if (t > 4.2) { dropOwn(e); e.bm = []; return true; }
      return false;
    },
    end(e) { for (const B of e.bm || []) dropTele(B.tl); dropOwn(e); e.bm = []; },
  });
  const blinkMove = (col) => ({
    n: "blink", w: 1, cd: 5,
    s(e) { e.k2 = 0; },
    u(e, dt, dx, dz, d, t) {
      if (t < 0.25) { e.body.scale.setScalar(Math.max(0.05, 1 - t / 0.25)); return false; }
      if (!e.k2) { e.k2 = 1; const a = rnd(0, TAU); [e.x, e.z] = inArena(P.x + Math.sin(a) * 8.5, P.z + Math.cos(a) * 8.5, 2); burst(e.x, 1.5, e.z, col, 16, 5, 0.2, 0.5); }
      e.body.scale.setScalar(Math.min(1, (t - 0.25) / 0.25));
      return t > 0.5;
    },
    end(e) { e.body.scale.setScalar(1); },
  });

  const BOSS = {
    golem: { name: "キングゴーレム", col: 0x9a948a },
    slimeking: {
      name: "キングプルン", col: 0x52c6ff, rest: [0.9, 1.6],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 2.5, 3); const s = 1 + Math.sin(now * 5) * 0.05; e.body.scale.set(e.sz / s, e.sz * s, e.sz / s); },
      tick(e) {
        for (const th of [0.66, 0.33]) if (e.hp < e.max * th && !e["sp" + th]) {
          e["sp" + th] = true;
          e.sz = Math.max(0.7, e.sz - 0.12);
          for (let i = 0; i < 4; i++) minion(e, "slime", (i / 4) * TAU, 3);
          burst(e.x, 1.5, e.z, 0x52c6ff, 30, 7, 0.3, 0.8);
          num(e.x, 4.5, e.z, "分裂！", "crit");
          sfx("pop");
        }
      },
      moves: [
        { n: "jump", w: 3, s(e) { leapStart(e, P.x, P.z, 3.4 * e.sz, 0.9); }, u(e, dt, dx, dz, d, t) {
          if (t < 0.9) { const k = t / 0.9; e.body.scale.set(e.sz * (1 + k * 0.2), e.sz * (1 - k * 0.25), e.sz * (1 + k * 0.2)); return false; }
          e.body.scale.set(e.sz * 0.85, e.sz * 1.2, e.sz * 0.85);
          if (leapStep(e, Math.min(1, (t - 0.9) / 0.6), 7)) { e.warn = false; land(e, 3.4 * e.sz, 1.2, 0x52c6ff); shock(e, 0x52c6ff, 0.5); return true; }
          return false;
        } },
        { n: "spit", w: 2, s(e) { e.k = 0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 4);
          if (t > 0.4 + e.k * 0.45 && e.k < 3) {
            e.k++; e.warn = false;
            fan(e, Math.atan2(dx, dz) + rnd(-0.15, 0.15), 5, 0.3, 9, { col: 0x52c6ff, r: 0.45, slow: 1.4, puddle: { col: 0x3aa0e0, r: 1.5, life: 4, slow: 1 }, life: 1.6, y: 1.4 });
            sfx("pop");
          }
          return t > 1.8;
        } },
        { n: "roll", w: 1.5, c: (e) => e.enr, s(e, dx, dz) { e.face = Math.atan2(dx, dz); e.tl = teleLine(e.x, e.z, e.face, 18, 3.6, 0.8); e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.8) return false;
          if (e.tl) { dropTele(e.tl); e.tl = null; e.warn = false; sfx("dash"); }
          e.x += Math.sin(e.face) * 17 * dt; e.z += Math.cos(e.face) * 17 * dt;
          e.body.rotation.x += dt * 9;
          if (Math.hypot(P.x - e.x, P.z - e.z) < e.r + 0.6) hurt(e.dmg, e.x, e.z);
          if (Math.hypot(e.x, e.z) > ARENA_R - e.r - 0.2 || t > 2) { e.body.rotation.x = 0; shake(0.6); boomFx(e.x, e.z, 2.5, 0x52c6ff); return true; }
          return false;
        }, end(e) { e.body.rotation.x = 0; } },
      ],
    },
    ignis: {
      name: "炎の魔導士イグニス", col: 0xff7a30, rest: [0.8, 1.5],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 8, 4); },
      tick(e, dt) { e.orbit.rotation.y += dt * 2.5; e.y = e.fly + Math.sin(now * 2.2) * 0.15; e.flame.scale.setScalar(1 + Math.sin(now * 13) * 0.15); },
      moves: [
        { n: "volley", w: 3, s(e) { e.k = 0; e.warn = true; e.armR.rotation.x = -1.2; }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 6);
          const n = e.enr ? 4 : 3;
          if (t > 0.45 + e.k * 0.4 && e.k < n) { e.k++; e.warn = false; fan(e, Math.atan2(dx, dz), e.enr ? 7 : 5, 0.2, 12, { col: 0xff7a30, r: 0.38, y: 1.6 }); sfx("swing"); }
          if (t > 0.6 + n * 0.4) { e.armR.rotation.x = 0; return true; }
          return false;
        } },
        { n: "pillar", w: 2, s(e) {
          e.warn = true; e.armL.rotation.x = e.armR.rotation.x = -2.6;
          const n = e.enr ? 7 : 5;
          for (let i = 0; i < n; i++) { const a = rnd(0, TAU), r = i ? rnd(1.5, 4.5) : 0; strike(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, 1.7, 1.0 + i * 0.08, e.dmg, 0xff6a20); }
        }, u(e, dt, dx, dz, d, t) { if (t > 1.5) { e.armL.rotation.x = e.armR.rotation.x = 0; return true; } return false; } },
        { n: "blink", w: 1.5, cd: 4, s(e) { e.k = 0; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.3) { e.body.scale.setScalar(Math.max(0.05, 1 - t / 0.3)); return false; }
          if (!e.k) {
            e.k = 1;
            zone(e.x, e.z, 2, 4, { col: 0xff5a10, dmg: e.dmg * 0.35 });
            const a = rnd(0, TAU);
            [e.x, e.z] = inArena(P.x + Math.sin(a) * 9, P.z + Math.cos(a) * 9, 2);
            burst(e.x, 1.5, e.z, 0xff7a30, 16, 5, 0.2, 0.5);
          }
          e.body.scale.setScalar(Math.min(1, (t - 0.3) / 0.3));
          return t > 0.6;
        }, end(e) { e.body.scale.setScalar(1); } },
        { n: "meteor", w: 2, cd: 7, c: (e) => e.enr, s(e) {
          e.warn = true; e.armL.rotation.x = e.armR.rotation.x = -3;
          banner("メテオ！", "boss", 900);
          for (let i = 0; i < 14; i++) { const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * (ARENA_R - 2); strike(Math.sin(a) * r, Math.cos(a) * r, 2.2, 1.0 + i * 0.13, e.dmg * 1.2, 0xff4a10); }
          strike(P.x, P.z, 2.2, 1.2, e.dmg * 1.2, 0xff4a10);
          strike(P.x, P.z, 2.2, 2.4, e.dmg * 1.2, 0xff4a10);
        }, u(e, dt, dx, dz, d, t) { if (t > 3) { e.armL.rotation.x = e.armR.rotation.x = 0; return true; } return false; } },
        { n: "nova", w: 1, c: (e) => e.enr, s(e) { e.k = 0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t > 0.5 + e.k * 0.5 && e.k < 2) { e.k++; e.warn = false; ringShot(e, 18, 8, e.k * 0.17, { col: 0xff9a40, r: 0.34, y: 1.3 }); sfx("boom"); }
          return t > 1.6;
        } },
      ],
    },
    zephyr: {
      name: "黒騎士ゼファー", col: 0xd03040, rest: [0.6, 1.2],
      idle(e, dt, dx, dz, d) { const s = keepDist(e, dt, dx, dz, d, 2.6, 6); e.armL.rotation.x = -s * 0.5; e.armR.rotation.x = -0.4; e.cape.rotation.x = 0.15 + Math.abs(s) * 0.3; },
      moves: [
        { n: "dash", w: 3, s(e) { e.k = 0; e.ph = 0; e.pt = 0; }, u(e, dt, dx, dz, d) {
          const n = e.enr ? 4 : 3, aim = e.enr ? 0.36 : 0.5;
          e.pt += dt;
          if (e.ph === 0) {
            if (!e.tl) { e.face = Math.atan2(dx, dz); e.tl = teleLine(e.x, e.z, e.face, 13, 2.4, aim); e.warn = true; e.armR.rotation.x = -2.2; e.hitK = false; e.pt = 0; }
            if (e.pt >= aim) { dropTele(e.tl); e.tl = null; e.warn = false; e.ph = 1; e.pt = 0; sfx("dash"); }
          } else {
            e.x += Math.sin(e.face) * 46 * dt; e.z += Math.cos(e.face) * 46 * dt;
            e.armR.rotation.x = -2.2 + (e.pt / 0.28) * 3;
            if (!e.hitK && Math.hypot(P.x - e.x, P.z - e.z) < 1.7) { e.hitK = true; hurt(e.dmg, e.x, e.z); }
            if (Math.random() < 0.7) burst(e.x, 1, e.z, 0xff3a3a, 2, 2, 0.15, 0.3, 0);
            if (e.pt >= 0.28 || Math.hypot(e.x, e.z) > ARENA_R - 1) { e.k++; e.ph = 0; if (e.k >= n) { e.armR.rotation.x = 0; return true; } }
          }
          return false;
        } },
        { n: "wave", w: 2, s(e) { e.k = 0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 8);
          if (t > 0.35 + e.k * 0.32 && e.k < 3) {
            e.k++; e.warn = false; e.armR.rotation.x = e.k % 2 ? -2.4 : 0.6;
            fire(e, e.face + (e.k - 2) * 0.25, 14, { geo: crescentGeo, col: 0xff4a4a, hit: 1.1, y: 1.1, sc: 1.2, dmg: e.dmg * 0.8 });
            sfx("swing");
          }
          if (t > 1.4) { e.armR.rotation.x = 0; return true; }
          return false;
        } },
        { n: "guard", w: 1.5, cd: 6, s(e) { e.guard = true; e.counter = false; num(e.x, 3.9, e.z, "カウンターの構え", "guard"); }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 5);
          e.armR.rotation.x = -2.9; e.armL.rotation.x = -1.2;
          if (e.counter && !e.tl) { e.guard = false; e.tl = teleCircle(e.x, e.z, 3.8, 0.3); e.ct = t; e.warn = true; }
          if (e.tl && t - e.ct >= 0.3) {
            dropTele(e.tl); e.tl = null; e.warn = false;
            ringFx(e.x, e.z, 1, 3.8, 0xff4a4a, 0.3, 1);
            if (Math.hypot(P.x - e.x, P.z - e.z) < 3.8) hurt(e.dmg * 1.3, e.x, e.z);
            sfx("hit"); shake(0.4);
            e.armR.rotation.x = 0; e.armL.rotation.x = 0;
            return true;
          }
          if (!e.counter && t > 1.8) { e.guard = false; e.armR.rotation.x = 0; e.armL.rotation.x = 0; return true; }
          return false;
        }, end(e) { e.guard = false; } },
        { n: "whirl", w: 2, c: (e) => e.enr, s(e) { e.warn = true; e.tl = teleCircle(e.x, e.z, 3.2, 0.4); }, u(e, dt, dx, dz, d, t) {
          if (t < 0.4) return false;
          if (e.tl) { dropTele(e.tl); e.tl = null; e.warn = false; }
          e.body.rotation.y += dt * 18; e.armR.rotation.x = -1.5;
          moveTo(e, dx, dz, d, e.spd * 0.9, dt);
          if (d < 3.2) hurt(e.dmg * 0.7, e.x, e.z);
          e.rk = (e.rk || 0) - dt;
          if (e.rk <= 0) { e.rk = 0.22; ringFx(e.x, e.z, 2.6, 3.3, 0xff4a4a, 0.2, 1); }
          if (t > 2.2) { e.body.rotation.y = 0; e.armR.rotation.x = 0; return true; }
          return false;
        }, end(e) { e.body.rotation.y = 0; } },
      ],
    },
    arachne: {
      name: "女王グモ アラクネ", col: 0xa060e0, rest: [0.8, 1.5],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 5, 3.5); spiderLegs(e); },
      moves: [
        { n: "web", w: 3, s(e) { e.k = 0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 6);
          if (t > 0.45 + e.k * 0.25 && e.k < 3) { e.k++; e.warn = false; fire(e, Math.atan2(dx, dz) + (e.k - 2) * 0.22, 11, { col: 0xf0f0ff, r: 0.45, root: 1.2, y: 1.2, dmg: e.dmg * 0.4 }); sfx("pop"); }
          return t > 1.3;
        } },
        { n: "brood", w: 1.5, cd: 10, s(e) { e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.6) return false;
          const n = e.enr ? 6 : 4;
          for (let i = 0; i < n; i++) minion(e, "spiderling", (i / n) * TAU, 2.5);
          sfx("pop");
          return true;
        } },
        { n: "pounce", w: 2, s(e) { leapStart(e, P.x, P.z, 2.8, 0.7); }, u(e, dt, dx, dz, d, t) {
          if (t < 0.7) { e.body.position.y = 1.15 - (t / 0.7) * 0.4; return false; }
          e.body.position.y = 1.15;
          if (leapStep(e, Math.min(1, (t - 0.7) / 0.45), 4)) { e.warn = false; land(e, 2.8, 1.1, 0xa060e0); return true; }
          return false;
        }, end(e) { e.body.position.y = 1.15; } },
        { n: "poison", w: 1.5, s(e) {
          e.warn = true;
          const n = e.enr ? 6 : 4;
          for (let i = 0; i < n; i++) { const a = rnd(0, TAU), r = i ? rnd(2, 5) : 0; strike(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, 1.6, 0.9 + i * 0.12, e.dmg * 0.6, 0x7adf3a, { zone: { col: 0x5abf2a, r: 1.6, life: 4, dmg: e.dmg * 0.35 } }); }
        }, u(e, dt, dx, dz, d, t) { return t > 1.2; } },
      ],
    },
    frost: {
      name: "氷の女王フロスティア", col: 0x7fd0ff, rest: [0.8, 1.5],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 7, 4); },
      tick(e, dt) { e.orbit.rotation.y -= dt * 1.8; e.y = e.fly + Math.sin(now * 2) * 0.12; },
      moves: [
        { n: "shards", w: 3, s(e) { e.k = 0; e.warn = true; e.armL.rotation.z = -1.2; e.armR.rotation.z = 1.2; }, u(e, dt, dx, dz, d, t) {
          const n = e.enr ? 3 : 2;
          if (t > 0.5 + e.k * 0.45 && e.k < n) { e.k++; e.warn = false; ringShot(e, 16, 9, e.k * 0.2 + Math.atan2(dx, dz), { col: 0xaef4ff, r: 0.3, slow: 1.6, y: 1.3, dmg: e.dmg * 0.6 }); sfx("click"); }
          if (t > 0.7 + n * 0.45) { e.armL.rotation.z = e.armR.rotation.z = 0; return true; }
          return false;
        }, end(e) { e.armL.rotation.z = e.armR.rotation.z = 0; } },
        { n: "spikes", w: 2, s(e, dx, dz) {
          e.warn = true;
          const b = Math.atan2(dx, dz);
          e.lines = [];
          for (const o of e.enr ? [-0.6, -0.3, 0, 0.3, 0.6] : [-0.45, 0, 0.45]) e.lines.push({ a: b + o, tl: teleLine(e.x, e.z, b + o, 17, 1.6, 0.9) });
          e.sx = e.x; e.sz = e.z;
        }, u(e, dt, dx, dz, d, t) {
          if (t < 0.9) return false;
          for (const L of e.lines) {
            dropTele(L.tl); L.tl = null;
            iceLine(e.sx, e.sz, L.a, 17);
            const px = P.x - e.sx, pz = P.z - e.sz, s = Math.sin(L.a), c = Math.cos(L.a), al = px * s + pz * c, pe = Math.abs(px * c - pz * s);
            if (al > 0 && al < 17 && pe < 1.15) hurtS(e.dmg, e.sx, e.sz, { slow: 2 });
          }
          e.lines = []; e.warn = false; sfx("boom"); shake(0.4);
          return true;
        }, end(e) { for (const L of e.lines || []) dropTele(L.tl); e.lines = []; } },
        { n: "trap", w: 1.5, cd: 7, s(e) {
          e.warn = true;
          const cx = P.x, cz = P.z;
          strike(cx, cz, 1.4, 1.2, e.dmg * 0.7, 0x9ae8ff, { root: 1.2 });
          for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; strike(cx + Math.sin(a) * 2.8, cz + Math.cos(a) * 2.8, 1.4, 1.2, e.dmg * 0.7, 0x9ae8ff, { root: 1.2 }); }
        }, u(e, dt, dx, dz, d, t) { return t > 1.4; } },
        { n: "hail", w: 1.5, cd: 9, c: (e) => e.enr, s(e) { e.hk = 0; banner("ブリザード！", "boss", 900); }, u(e, dt, dx, dz, d, t) {
          e.hk -= dt;
          if (e.hk <= 0) {
            e.hk = 0.09;
            const a = rnd(0, TAU), x = Math.sin(a) * (ARENA_R - 0.5), z = Math.cos(a) * (ARENA_R - 0.5);
            fire(e, Math.atan2(P.x - x, P.z - z) + rnd(-0.5, 0.5), 11, { x, z, off: 0, col: 0xcff8ff, r: 0.28, slow: 1.2, y: 1.0, dmg: e.dmg * 0.45, life: 4 });
          }
          return t > 3.2;
        } },
      ],
    },
    volt: {
      name: "雷精ボルテクス", col: 0xffe94a, rest: [0.8, 1.4],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 6, 3); },
      tick(e, dt) { e.r1.rotation.y += dt * 3; e.r2.rotation.y -= dt * 2.2; e.body.position.y = 1.7 + Math.sin(now * 2.5) * 0.2; },
      moves: [
        { n: "bolts", w: 3, s(e) {
          e.warn = true;
          strike(P.x, P.z, 1.6, 0.8, e.dmg, 0xfff27a);
          for (let i = 0; i < (e.enr ? 9 : 6); i++) { const a = rnd(0, TAU), r = rnd(2, 8); strike(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, 1.6, 0.8 + rnd(0, 0.5), e.dmg, 0xfff27a); }
        }, u(e, dt, dx, dz, d, t) { return t > 1.4; } },
        laserMove(2, 4, 0xfff27a, 1.0),
        { n: "orbs", w: 2, s(e) { e.k = 0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t > 0.4 + e.k * 0.3 && e.k < (e.enr ? 4 : 3)) { e.k++; e.warn = false; fire(e, Math.atan2(dx, dz) + rnd(-1.2, 1.2), 5.5, { col: 0x80ffff, r: 0.5, home: 2.0, life: 6, y: 1.5, dmg: e.dmg * 0.7 }); sfx("click"); }
          return t > 1.6;
        } },
        blinkMove(0xfff27a),
      ],
    },
    dragon: {
      name: "骨竜ドラコレム", col: 0x50ff8a, rest: [0.9, 1.6],
      idle(e, dt, dx, dz, d) { keepDist(e, dt, dx, dz, d, 4.5, 2.5); for (const l of e.lg) l.p.rotation.x = Math.sin(e.walk + l.ph) * 0.45; },
      tick(e) {
        const f = e.flap || 0;
        e.wingL.rotation.z = -0.25 - Math.sin(now * (f ? 9 : 2)) * (f ? 0.6 : 0.12);
        e.wingR.rotation.z = -e.wingL.rotation.z;
        e.tail.forEach((p, i) => (p.rotation.y = Math.sin(now * 2 - i * 0.6) * 0.25));
      },
      moves: [
        { n: "breath", w: 3, s(e, dx, dz) { e.face = Math.atan2(dx, dz); e.tl = teleCone(e.x, e.z, e.face, 11, 0.45, 0.8); e.warn = true; e.jaw.rotation.x = 0.6; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.8) { e.neck.rotation.x = -0.2 * t; return false; }
          if (e.tl) { dropTele(e.tl); e.tl = null; e.warn = false; sfx("boom"); }
          if (e.enr) e.face = turn(e.face, Math.atan2(dx, dz), dt * 0.7);
          for (let i = 0; i < 4 && pts.length < 400; i++) {
            const a = e.face + rnd(-0.45, 0.45), sp = rnd(8, 13);
            pts.push({ x: e.x + Math.sin(e.face) * 2.4, y: 2.2, z: e.z + Math.cos(e.face) * 2.4, vx: Math.sin(a) * sp, vy: rnd(-1.5, 0.5), vz: Math.cos(a) * sp, life: 0.75, max: 0.75, s: rnd(0.25, 0.45), c: new THREE.Color(pick([0xff7a20, 0xffb040, 0x50ff8a])), g: -1 });
          }
          if (inCone(e, e.face, 11, 0.45)) hurt(e.dmg * 0.7, e.x, e.z);
          if (t > 2.2) { e.jaw.rotation.x = 0; e.neck.rotation.x = 0; return true; }
          return false;
        }, end(e) { e.jaw.rotation.x = 0; e.neck.rotation.x = 0; } },
        { n: "dive", w: 2, cd: 7, s(e) { e.flap = 1; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.8) { e.y = (t / 0.8) * 8; return false; }
          if (t < 2.4) {
            if (!e.tl) e.tl = teleCircle(P.x, P.z, 4, 1.6);
            e.x += (P.x - e.x) * Math.min(1, dt * 3); e.z += (P.z - e.z) * Math.min(1, dt * 3);
            e.tl.g.position.set(e.x, 0.04, e.z);
            return false;
          }
          e.y = Math.max(0, 8 - ((t - 2.4) / 0.3) * 8);
          if (e.y > 0) return false;
          dropTele(e.tl); e.tl = null; e.flap = 0; e.warn = false;
          land(e, 4, 1.4, 0x50ff8a);
          ringShot(e, 10, 9, 0, { col: 0xff7a20, r: 0.38, y: 0.9 });
          return true;
        }, end(e) { e.flap = 0; e.y = 0; } },
        { n: "tail", w: 2, c: (e, d) => d < 5.5, s(e) { e.tl = teleCircle(e.x, e.z, 4.6, 0.6); e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.6) return false;
          if (e.tl) { dropTele(e.tl); e.tl = null; e.warn = false; ringFx(e.x, e.z, 1, 4.6, 0xe8e0cc, 0.35, 0.8); if (d < 4.6) hurt(e.dmg, e.x, e.z); sfx("swing"); }
          e.face += dt * 14;
          return t > 1.05;
        } },
        { n: "rain", w: 1.5, cd: 8, c: (e) => e.enr, s(e) {
          e.flap = 1;
          for (let i = 0; i < 10; i++) { const a = rnd(0, TAU), r = rnd(0, 7); strike(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, 2, 0.8 + i * 0.15, e.dmg, 0xff7a20); }
        }, u(e, dt, dx, dz, d, t) { e.y = Math.sin(Math.min(1, t / 2.4) * Math.PI) * 4; if (t > 2.4) { e.y = 0; e.flap = 0; return true; } return false; }, end(e) { e.y = 0; e.flap = 0; } },
      ],
    },
    mimic: {
      name: "ミミック大将タカラバコ", col: 0xffc43d, rest: [0.8, 1.4],
      idle(e, dt, dx, dz, d) {
        e.face = turn(e.face, Math.atan2(dx, dz), dt * 4);
        e.hop = (e.hop || 0) + dt * 3.2;
        const h = Math.abs(Math.sin(e.hop));
        e.y = h * 0.6;
        if (d > 3) moveTo(e, dx, dz, d, e.spd * h, dt);
        e.lid.rotation.x = -h * 0.35;
      },
      moves: [
        { n: "chomp", w: 3, s(e) { e.k = 0; e.pt = 0; }, u(e, dt, dx, dz, d) {
          if (e.pt === 0) { const l = Math.min(d, 5.5); e.face = Math.atan2(dx, dz); leapStart(e, e.x + (dx / d) * l, e.z + (dz / d) * l, 2.4, 0.35); }
          e.pt += dt;
          if (e.pt < 0.35) { e.lid.rotation.x = -(e.pt / 0.35) * 0.9; return false; }
          if (leapStep(e, Math.min(1, (e.pt - 0.35) / 0.4), 2.5)) {
            e.lid.rotation.x = 0; e.warn = false;
            land(e, 2.4, 1, 0xffc43d);
            e.k++; e.pt = 0;
            if (e.k >= (e.enr ? 4 : 3)) return true;
          }
          return false;
        }, end(e) { e.y = 0; } },
        { n: "coins", w: 2, s(e, dx, dz) { e.ca = Math.atan2(dx, dz); e.ck = 0; e.lid.rotation.x = -1.0; e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.4) return false;
          e.warn = false;
          e.ck -= dt;
          if (e.ck <= 0) {
            e.ck = 0.07; e.ca += 0.42;
            const arms = e.enr ? 3 : 2;
            for (let i = 0; i < arms; i++) fire(e, e.ca + (i / arms) * TAU, 8.5, { col: 0xffd34a, r: 0.26, y: 1.4, dmg: e.dmg * 0.45 });
            if (Math.random() < 0.3) sfx("coin");
          }
          if (t > 2.4) { e.lid.rotation.x = 0; return true; }
          return false;
        } },
        { n: "bombs", w: 1.5, s(e) {
          e.lid.rotation.x = -0.8;
          for (let i = 0; i < (e.enr ? 9 : 6); i++) { const a = rnd(0, TAU), r = rnd(1, 7); strike(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, 2, 1.3 + i * 0.1, e.dmg, 0xffc43d); }
        }, u(e, dt, dx, dz, d, t) { if (t > 1.0) { e.lid.rotation.x = 0; return true; } return false; } },
        { n: "hide", w: 1, cd: 9, s(e) { e.hidden = true; e.lp2 = 0; e.y = 0; e.lid.rotation.x = 0; num(e.x, 3.5, e.z, "カチッ", "guard"); }, u(e, dt, dx, dz, d, t) {
          if (t < 1.6) { e.body.position.x = t > 1.2 ? Math.sin(now * 40) * 0.06 : 0; return false; }
          e.hidden = false; e.body.position.x = 0;
          if (!e.lp2) { e.lp2 = 1; leapStart(e, P.x, P.z, 3, 0.45); }
          if (t < 2.05) { e.lid.rotation.x = -((t - 1.6) / 0.45) * 1.1; return false; }
          if (leapStep(e, Math.min(1, (t - 2.05) / 0.5), 5)) { e.lid.rotation.x = 0; e.warn = false; land(e, 3, 1.4, 0xffc43d); return true; }
          return false;
        }, end(e) { e.hidden = false; e.body.position.x = 0; e.y = 0; } },
      ],
      onDeath(e) { for (let i = 0; i < 24; i++) dropGem(e.x, e.z, 1, false); },
    },
    shade: {
      name: "影の剣士シェイド", col: 0xa060ff, rest: [0.5, 1.0],
      idle(e, dt, dx, dz, d) { const s = keepDist(e, dt, dx, dz, d, 3.5, 8); e.armR.rotation.x = -0.3 - s * 0.3; e.armL.rotation.x = -s * 0.6; },
      moves: [
        { n: "combo", w: 3, s(e) { e.k = 0; e.pt = 0; e.ph = 0; }, u(e, dt, dx, dz, d) {
          e.pt += dt;
          if (e.ph === 0) {
            e.face = Math.atan2(dx, dz);
            if (d > 2.2 && e.pt < 0.5) { moveTo(e, dx, dz, d, 20, dt); walkAnim(e, dt, 12); return false; }
            e.ph = 1; e.pt = 0;
          }
          if (!e.tl) { e.tl = teleCone(e.x, e.z, e.face, 3, 1.2, 0.28); e.warn = true; e.armR.rotation.x = -1.5; }
          if (e.pt >= 0.28) {
            dropTele(e.tl); e.tl = null; e.warn = false;
            e.body.rotation.y = e.k % 2 ? -1.2 : 1.2;
            if (inCone(e, e.face, 3, 1.2)) hurt(e.dmg * 0.8, e.x, e.z);
            sfx("swing");
            e.k++; e.pt = 0;
            e.face = Math.atan2(dx, dz);
            e.kx += Math.sin(e.face) * 5; e.kz += Math.cos(e.face) * 5;
            if (e.k >= 3) { e.body.rotation.y = 0; return true; }
          }
          return false;
        }, end(e) { e.body.rotation.y = 0; } },
        { n: "wave", w: 2, s(e) { e.k = 0; }, u(e, dt, dx, dz, d, t) {
          e.face = turn(e.face, Math.atan2(dx, dz), dt * 10);
          if (t > 0.25 + e.k * 0.28 && e.k < 3) { e.k++; e.armR.rotation.x = e.k % 2 ? -2.3 : 0.5; fire(e, e.face, 15, { geo: crescentGeo, col: 0xb080ff, hit: 1.0, y: 1.1, sc: 1.0, dmg: e.dmg * 0.7 }); sfx("swing"); }
          return t > 1.1;
        } },
        { n: "clones", w: 2, cd: 14, c: (e) => e.hp < e.max * 0.6, s(e) { e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.5) return false;
          for (let i = 0; i < 3; i++) minion(e, "shadeclone", (i / 3) * TAU + rnd(0, 1), 5);
          const a = rnd(0, TAU);
          [e.x, e.z] = inArena(P.x + Math.sin(a) * 6, P.z + Math.cos(a) * 6, 2);
          burst(e.x, 1.5, e.z, 0xa060ff, 20, 5, 0.2, 0.6);
          num(e.x, 4, e.z, "分身！", "crit");
          return true;
        } },
        { n: "spin", w: 1.5, cd: 6, s(e) { e.tl = teleCircle(e.x, e.z, 5, 0.7); e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.7) return false;
          if (e.tl) { dropTele(e.tl); e.tl = null; e.warn = false; ringFx(e.x, e.z, 1, 5.4, 0xb080ff, 0.4, 0.8); if (d < 5) hurt(e.dmg * 1.2, e.x, e.z); sfx("boom"); shake(0.4); }
          e.body.rotation.y -= dt * 20;
          if (t > 1.2) { e.body.rotation.y = 0; return true; }
          return false;
        }, end(e) { e.body.rotation.y = 0; } },
      ],
      onDeath() { for (const f of foes) if (f.type === "shadeclone" && !f.dead) killFoe(f); },
    },
    maou: {
      name: "魔王ネザリオン", col: 0xff4050, rest: [0.7, 1.3],
      idle(e, dt, dx, dz, d) { const s = keepDist(e, dt, dx, dz, d, 5, 2.5); e.cape.rotation.x = 0.1 + Math.abs(s) * 0.25; e.armL.rotation.x = -s * 0.4; },
      tick(e, dt) {
        e.orb.scale.setScalar(1 + Math.sin(now * 6) * 0.15);
        if (e.enr) { e.rk = (e.rk ?? 4) - dt; if (e.rk <= 0) { e.rk = 6; shock(e, 0xff3a3a, 0.5); sfx("boom"); } }
      },
      moves: [
        { n: "spiral", w: 2, s(e) { e.ca = 0; e.ck = 0; e.warn = true; e.armR.rotation.x = -2.8; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.5) return false;
          e.warn = false;
          e.ck -= dt;
          if (e.ck <= 0) { e.ck = 0.075; e.ca += 0.23; const n = e.enr ? 5 : 3; for (let i = 0; i < n; i++) fire(e, e.ca + (i / n) * TAU, 7.5, { col: 0xd04aff, r: 0.3, y: 1.6, dmg: e.dmg * 0.45, off: 1.5 }); }
          if (t > 3.4) { e.armR.rotation.x = 0; return true; }
          return false;
        }, end(e) { e.armR.rotation.x = 0; } },
        { n: "meteor", w: 2, cd: 8, s(e) {
          e.warn = true; e.armL.rotation.x = e.armR.rotation.x = -3;
          banner("闇の流星", "boss", 900);
          for (let i = 0; i < 16; i++) { const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * (ARENA_R - 2); strike(Math.sin(a) * r, Math.cos(a) * r, 2.3, 1.0 + i * 0.12, e.dmg * 1.1, 0xb03aff); }
          for (let i = 0; i < 3; i++) strike(P.x, P.z, 2.3, 1.1 + i * 0.9, e.dmg * 1.1, 0xb03aff);
        }, u(e, dt, dx, dz, d, t) { if (t > 3.2) { e.armL.rotation.x = e.armR.rotation.x = 0; return true; } return false; } },
        laserMove(4, 6, 0xff3a5a, 0.8),
        { n: "summon", w: 1, cd: 16, s(e) { e.warn = true; }, u(e, dt, dx, dz, d, t) {
          if (t < 0.7) return false;
          minion(e, "knight", 0, 3); minion(e, "knight", Math.PI, 3); minion(e, "archer", Math.PI / 2, 4); minion(e, "archer", -Math.PI / 2, 4);
          return true;
        } },
        { n: "slam", w: 2, s(e) { leapStart(e, P.x, P.z, 4, 1.0); e.armL.rotation.x = e.armR.rotation.x = -2.8; }, u(e, dt, dx, dz, d, t) {
          if (t < 1.0) return false;
          if (leapStep(e, Math.min(1, (t - 1.0) / 0.55), 6)) { e.warn = false; e.armL.rotation.x = e.armR.rotation.x = 0; land(e, 4, 1.3, 0xff3a5a); shock(e, 0xff3a5a, 0.6); return true; }
          return false;
        }, end(e) { e.y = 0; } },
      ],
    },
  };
  // ボスの共通の頭脳: 待ち → 技を選ぶ → 技が終わるまで
  function runBoss(e, dt, dx, dz, d) {
    const B = BOSS[e.type];
    e.touchCd -= dt;
    if (!e.enr && e.hp < e.max * 0.5) { e.enr = true; banner(`<small>${B.name}</small>本気`, "boss", 1300); sfx("legend"); }
    if (B.tick) B.tick(e, dt, dx, dz, d);
    if (e.act) {
      e.at += dt;
      if (e.act.u(e, dt, dx, dz, d, e.at) || e.at > 12) {
        if (e.act.end) e.act.end(e);
        if (e.tl) { dropTele(e.tl); e.tl = null; }
        e.act = null; e.warn = false;
        e.rest = rnd(B.rest[0], B.rest[1]) * (e.enr ? 0.65 : 1);
      }
    } else {
      B.idle(e, dt, dx, dz, d);
      e.rest -= dt;
      if (e.rest <= 0) {
        const opts = B.moves.filter((m) => (!m.c || m.c(e, d)) && !(e.cdm[m.n] > now));
        let r = Math.random() * opts.reduce((a, m) => a + (m.w || 1), 0), mv = opts[0];
        for (const m of opts) { r -= m.w || 1; if (r <= 0) { mv = m; break; } }
        if (mv) { e.act = mv; e.at = 0; if (mv.cd) e.cdm[mv.n] = now + mv.cd; mv.s(e, dx, dz, d); }
      }
    }
    if (e.y < 1 && e.touchCd <= 0 && d < e.r + 0.55) { e.touchCd = 0.8; hurt(e.dmg * 0.5, e.x, e.z); }
  }
  for (const k of Object.keys(BOSS)) if (k !== "golem") AI[k] = runBoss;
  AI.spiderling = (e, dt, dx, dz, d) => {
    e.cd -= dt;
    e.face = turn(e.face, Math.atan2(dx, dz), dt * 9);
    if (d > 1.1) { moveTo(e, dx, dz, d, e.spd, dt); walkAnim(e, dt, e.spd); spiderLegs(e); }
    else if (e.cd <= 0) { e.cd = 0.9; hurt(e.dmg, e.x, e.z); e.kx -= (dx / d) * 6; e.kz -= (dz / d) * 6; }
  };
  AI.shadeclone = (e, dt, dx, dz, d) => {
    e.cd -= dt;
    const s = keepDist(e, dt, dx, dz, d, 4, 6);
    e.armL.rotation.x = -s * 0.6;
    if (e.cd <= 0) { e.cd = rnd(1.8, 2.6); e.armR.rotation.x = -2.3; fire(e, Math.atan2(dx, dz), 12, { geo: crescentGeo, col: 0x9a70ff, hit: 0.9, y: 1.1, sc: 0.9, dmg: e.dmg * 0.7 }); }
    else e.armR.rotation.x *= 0.92;
  };

  function updateFoes(dt) {
    for (const e of foes) {
      if (e.dead) continue;
      if (e.st === "spawn") {
        e.t -= dt;
        const k = clamp(1 - e.t / (isBoss(e) ? 1.4 : 0.7), 0, 1);
        e.g.scale.setScalar(Math.max(0.01, easeBack(k)));
        if (e.t <= 0) { e.st = isBoss(e) ? "rest" : "move"; e.t = 0.5; e.g.scale.setScalar(1); }
        continue;
      }
      if (e.burn > 0) {
        e.burn -= dt; e.btick -= dt;
        if (e.btick <= 0) { e.btick = 0.5; hitFoe(e, e.bdps * 0.5, 0, 0, 0, { noCrit: true, noGain: true, noFire: true, pierce: true, cls: "fire" }); burst(e.x, 1, e.z, 0xff7a20, 3, 2, 0.12, 0.4, -3); if (e.dead) continue; }
      }
      e.fl -= dt;
      const dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz) || 0.001;
      AI[e.type](e, dt, dx, dz, d);
      if (e.dead) continue;
      e.x += e.kx * dt; e.z += e.kz * dt;
      e.kx *= Math.exp(-7 * dt); e.kz *= Math.exp(-7 * dt);
      const r = Math.hypot(e.x, e.z), lim = ARENA_R - e.r;
      if (r > lim) { e.x *= lim / r; e.z *= lim / r; }
    }
    // 押し合い
    for (let i = 0; i < foes.length; i++) {
      const a = foes[i];
      if (a.dead || a.st === "spawn") continue;
      for (let j = i + 1; j < foes.length; j++) {
        const b = foes[j];
        if (b.dead || b.st === "spawn") continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
        if (d < m && d > 0.001) {
          const p = (m - d) / 2, wa = isBoss(a) ? 0.1 : 1, wb = isBoss(b) ? 0.1 : 1;
          a.x -= (dx / d) * p * wa; a.z -= (dz / d) * p * wa; b.x += (dx / d) * p * wb; b.z += (dz / d) * p * wb;
        }
      }
      const dx = a.x - P.x, dz = a.z - P.z, d = Math.hypot(dx, dz), m = a.r + 0.4;
      if (d < m && d > 0.001 && a.y < 0.5 && P.dashT <= 0) {
        if (isBoss(a)) { P.x -= (dx / d) * (m - d); P.z -= (dz / d) * (m - d); }
        else { a.x += (dx / d) * (m - d); a.z += (dz / d) * (m - d); }
      }
    }
    foes = foes.filter((e) => !e.dead);
    // 見た目
    for (const e of foes) {
      e.g.position.set(e.x, e.y, e.z);
      e.g.rotation.y = e.face;
      const w = e.fl > 0, rr = e.warn ? 0.35 + 0.3 * Math.sin(now * 28) : 0;
      for (const m of e.mats) {
        if (w) m.emissive.setRGB(1, 1, 1);
        else if (rr) m.emissive.setRGB(rr, 0.03, 0.02);
        else m.emissive.setHex(m.userData.em);
      }
      const show = e.hp < e.max && !isBoss(e);
      e.bar.bg.visible = e.bar.fg.visible = show;
      if (show) {
        const y = e.y + e.hpY, k = Math.max(0, e.hp / e.max);
        e.bar.bg.position.set(e.x - e.bar.w / 2, y, e.z);
        e.bar.bg.scale.set(e.bar.w, 0.14, 1);
        e.bar.fg.position.set(e.x - e.bar.w / 2, y, e.z);
        e.bar.fg.scale.set(e.bar.w * k, 0.14, 1);
      }
    }
  }

  function updateShots(dt) {
    for (const s of shots) {
      s.life -= dt;
      if (s.kind === "arrow") {
        s.x += s.vx * dt; s.z += s.vz * dt;
        s.m.position.set(s.x, 1.2, s.z);
        if (Math.hypot(P.x - s.x, P.z - s.z) < 0.6) { hurt(s.dmg, s.x - s.vx, s.z - s.vz); s.life = 0; }
        if (Math.hypot(s.x, s.z) > ARENA_R + 1) s.life = 0;
      } else if (s.kind === "slash") {
        s.x += s.vx * dt; s.z += s.vz * dt;
        s.m.position.set(s.x, 1, s.z);
        s.m.material.opacity = Math.min(0.9, s.life * 2);
        for (const e of foes) {
          if (e.dead || s.hit.has(e) || e.st === "spawn") continue;
          if (Math.hypot(e.x - s.x, e.z - s.z) < 1.7 + e.r) { s.hit.add(e); hitFoe(e, s.dmg, s.vx / 16, s.vz / 16, 5, { pierce: true }); }
        }
      } else if (s.kind === "ring") {
        s.r += 8.5 * dt;
        s.m.scale.setScalar(s.r);
        s.m.material.opacity = Math.min(0.9, s.life);
        const d = Math.hypot(P.x - s.x, P.z - s.z);
        if (!s.done && Math.abs(d - s.r) < 0.6) { s.done = true; hurt(s.dmg, s.x, s.z); }
        if (s.r > 24) s.life = 0;
      } else if (s.kind === "bullet") {
        if (s.home) { s.ang = turn(s.ang, Math.atan2(P.x - s.x, P.z - s.z), s.home * dt); s.vx = Math.sin(s.ang) * s.spd; s.vz = Math.cos(s.ang) * s.spd; }
        s.x += s.vx * dt; s.z += s.vz * dt;
        s.m.position.set(s.x, s.y, s.z);
        if (s.cres) s.m.rotation.y = s.ang; else s.m.rotation.y += dt * 6;
        if (Math.hypot(P.x - s.x, P.z - s.z) < s.r + 0.4) { hurtS(s.dmg, s.x - s.vx * 0.1, s.z - s.vz * 0.1, s); s.life = 0; }
        if (Math.hypot(s.x, s.z) > ARENA_R + 0.5) s.life = 0;
        if (s.life <= 0 && s.puddle) { const [x, z] = inArena(s.x, s.z, 1); zone(x, z, s.puddle.r, s.puddle.life, s.puddle); }
      } else if (s.kind === "strike") {
        s.t -= dt;
        if (s.t <= 0) {
          dropTele(s.tl);
          pillarFx(s.x, s.z, s.r, s.col);
          if (Math.hypot(P.x - s.x, P.z - s.z) < s.r + 0.3) hurtS(s.dmg, s.x, s.z, s.o);
          if (s.o.zone) zone(s.x, s.z, s.o.zone.r, s.o.zone.life, s.o.zone);
          if (Math.random() < 0.4) sfx("boom");
          s.life = 0;
        }
      } else if (s.kind === "zone") {
        const k = s.life / s.max;
        s.m.material.opacity = Math.min(0.42, (1 - k) * 4, k * 3);
        if (Math.hypot(P.x - s.x, P.z - s.z) < s.r) { if (s.slow) P.slowT = Math.max(P.slowT, 0.25); if (s.dmg) hurt(s.dmg, P.x, P.z); }
      }
      if (s.life <= 0 && s.m) { scene.remove(s.m); if (s.kind !== "arrow" && !s.shared) s.m.material.dispose(); }
    }
    shots = shots.filter((s) => s.life > 0);
  }

  function dropGem(x, z, val, heart) {
    const m = new THREE.Mesh(heart ? heartGeo : gemGeo, heart ? lam(0xff4a6a, 0xa01030) : lam(0x6ae8ff, 0x1a8ab0));
    const a = Math.random() * TAU, s = rnd(1.5, 4);
    const g = { m, x, z, y: 0.6, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rnd(4, 7), val, heart, t: 0, pull: false };
    m.position.set(x, 0.6, z);
    m.castShadow = true;
    scene.add(m);
    gems.push(g);
  }
  let coinSfxT = 0;
  function updateGems(dt, all) {
    coinSfxT -= dt;
    for (const g of gems) {
      g.t += dt;
      const dx = P.x - g.x, dz = P.z - g.z, d = Math.hypot(dx, dz);
      if (g.t > 0.4 && (d < P.magnet || all)) g.pull = true;
      if (g.pull) {
        const sp = 6 + g.t * 10;
        g.x += (dx / (d || 1)) * Math.min(d, sp * dt); g.z += (dz / (d || 1)) * Math.min(d, sp * dt);
        g.y += (1 - g.y) * Math.min(1, dt * 8);
      } else {
        g.x += g.vx * dt; g.z += g.vz * dt; g.vx *= Math.exp(-3 * dt); g.vz *= Math.exp(-3 * dt);
        g.vy -= 20 * dt; g.y += g.vy * dt;
        if (g.y < 0.35) { g.y = 0.35; g.vy = Math.abs(g.vy) * 0.4; }
      }
      g.m.position.set(g.x, g.y + Math.sin(now * 4 + g.x) * 0.08, g.z);
      g.m.rotation.y += dt * 3;
      if (d < 0.7 && g.t > 0.3) {
        g.got = true;
        scene.remove(g.m);
        if (g.heart) { const h = 15; P.hp = Math.min(P.maxHp, P.hp + h); num(P.x, 2.2, P.z, "+" + h, "heal"); sfx("good"); }
        else { P.souls += g.val; if (coinSfxT <= 0) { sfx("coin"); coinSfxT = 0.08; } }
      }
    }
    gems = gems.filter((g) => !g.got);
  }

  function updateSpawns(dt) {
    if (!toSpawn.length) return;
    spawnT -= dt;
    const alive = foes.filter((e) => e !== boss).length;
    if (spawnT <= 0 && alive < Math.min(14, 5 + Math.floor(wave / 2))) {
      const [x, z] = spawnAround();
      spawnFoe(toSpawn.shift(), x, z);
      spawnT = Math.max(0.25, 0.7 - wave * 0.02);
    }
  }

  function checkClear(dt) {
    if (toSpawn.length || foes.length) return;
    clearT += dt;
    if (clearT > 0.2 && clearT - dt <= 0.2) { banner(`<small>WAVE ${wave}</small>クリア！`, "clear", 1400); sfx("good"); }
    updateGems(0, true);
    if (clearT > 1.4) {
      const heal = P.maxHp * (0.2 + pl("heal") * 0.06);
      P.hp = Math.min(P.maxHp, P.hp + heal);
      num(P.x, 2.2, P.z, "+" + Math.round(heal), "heal");
      for (const g of gems) { if (!g.heart) P.souls += g.val; scene.remove(g.m); }
      gems = [];
      const cn = wave % 5 === 0 ? 2 : 1;
      wave++; saveRun(cn); wave--;
      choose(cn, () => nextWave());
    }
  }

  // ---------- 強化を選ぶ画面 ----------
  function choose(count, after, title) {
    state = "choose";
    $("#touch").hidden = true;
    const ups = rollUps(3);
    // 選べる強化が尽きたら（スタートダッシュが強化の総数より多いときなど）、前の選択画面を消してそのまま始める
    if (!ups.length) { G.clear(box); state = "play"; $("#touch").hidden = !G.touch; after(); box.focus({ preventScroll: true }); return; }
    const ov = G.overlay(box, `<div class="ar-choose"><h2>${title || "強化を選ぶ"}</h2><p>${count > 1 ? `あと ${count} 回選べます` : "ひとつ選んでください"}</p>
      <div class="ar-ups">${ups.map((u, i) => `<button type="button" data-up="${u.id}" class="${u.rare ? "rare" : ""}"><i>${u.icon}</i><b>${u.name}</b><span>${u.desc}</span><em>Lv ${upLv(u.id)} → ${upLv(u.id) + 1}</em><kbd>${i + 1}</kbd></button>`).join("")}</div>
      ${rerolls > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-reroll>引き直す（のこり ${rerolls}）</button>` : ""}</div>`, "game-start ar-ov");
    sfx("flip");
    const done = (id) => {
      const u = UPS.find((x) => x.id === id);
      u.f();
      P.ups[id] = upLv(id) + 1;
      sfx("good");
      if (count > 1) choose(count - 1, after, title);
      else { G.clear(box); state = "play"; $("#touch").hidden = !G.touch; after(); box.focus({ preventScroll: true }); }
    };
    ov.addEventListener("click", (e) => {
      const b = e.target.closest("[data-up]");
      if (b) done(b.dataset.up);
      if (e.target.closest("[data-reroll]")) { rerolls--; choose(count, after, title); }
    });
    choose.keys = (k) => { const b = ov.querySelectorAll("[data-up]")[k - 1]; if (b) done(b.dataset.up); };
  }

  // ---------- 終わり ----------
  function gameOver() {
    state = "over";
    delete AR.sus;
    P.hp = 0;
    $("#touch").hidden = true;
    hero.g.visible = true;
    hero.body.rotation.x = 1.4;
    hero.body.position.y = 0.4;
    const soulBonus = (wave - 1) * 3 + bossKills * 25;
    const earned = Math.round(P.souls + soulBonus);
    AR.souls += earned;
    AR.kills += kills;
    AR.bosses += bossKills;
    const nbW = wave > AR.bestWave;
    if (nbW) AR.bestWave = wave;
    S.stats.games++;
    J.setBest("arena", wave);
    const coins = (wave - 1) * 15 + kills + bossKills * 50;
    if (coins) J.addCoins(coins, `ブロックアリーナ WAVE ${wave}`);
    J.save();
    updateOuter();
    renderShop();
    sfx("bad");
    setTimeout(() => {
      if (state !== "over") return;
      G.overlay(box, `<div><h2>力つきた…</h2><div class="go-score">WAVE ${wave}</div>
        <p>${nbW ? '<span class="nb">ベスト更新！</span> · ' : ""}たおした敵 ${kills}${bossKills ? ` · ボス ${bossKills}` : ""}</p>
        <p>ソウル +${earned}（拾った ${Math.round(P.souls)} ＋ ボーナス ${soulBonus}） · +${coins} コイン</p>
        <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>もう一回</button><button class="btn btn-ghost" type="button" data-shop>強化する</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`, "game-over");
    }, 900);
  }
  function title() {
    state = "title";
    hud.hidden = true;
    G.overlay(box, `<div><h2>ブロックアリーナ</h2><p>押し寄せるモンスターを剣でたおせ。ウェーブをこえるたびに強化を選び、5 ウェーブごとにボスが出ます（全 11 体）。</p>
      <div class="rules"><span>・攻撃は 3 段コンボ。3 段目は回転斬り</span><span>・回避中は無敵。赤い予告から逃げよう</span><span>・攻撃を当てると必殺ゲージがたまる</span><span>・ソウルを集めて、下の「強化」でずっと強くなる</span></div>
      <p class="ar-rec">${AR.bestWave ? `ベスト WAVE ${AR.bestWave} · ` : ""}ソウル ${G.fmt(AR.souls)}</p>
      <div class="hero-cta">${AR.sus ? `<button class="btn btn-primary" type="button" data-cont>つづきから（WAVE ${AR.sus.wave}）</button><button class="btn btn-ghost" type="button" data-start>はじめから</button>` : `<button class="btn btn-primary" type="button" data-start>スタート</button>`}<button class="btn btn-ghost" type="button" data-set>操作設定</button><button class="btn btn-ghost" type="button" data-book>図鑑</button></div>
      ${AR.sus ? `<p class="ar-sus">前回の挑戦が WAVE ${AR.sus.wave} で中断されています。「はじめから」を選ぶと消えます</p>` : ""}</div>`, "game-start ar-ov");
  }
  function pause(on) {
    if (on && state === "play") {
      state = "pause";
      $("#touch").hidden = true;
      pauseOv();
    } else if (!on && state === "pause") {
      G.clear(box);
      state = "play";
      $("#touch").hidden = !G.touch;
      box.focus({ preventScroll: true });
    }
  }

  function pauseOv() {
    G.overlay(box, `<div><h2>一時停止</h2><p>ブラウザを閉じても、つぎに開いたときにこのウェーブの最初から再開できます</p><div class="hero-cta"><button class="btn btn-primary" type="button" data-resume>つづける</button><button class="btn btn-ghost" type="button" data-set>操作設定</button><button class="btn btn-ghost" type="button" data-quit>あきらめる</button></div></div>`, "game-start ar-ov");
  }
  const backFromSet = () => (state === "pause" ? pauseOv() : title());

  // ---------- 操作設定（キーの割り当て・ボタンの配置） ----------
  let bindWait = null, editing = false;
  function settings() {
    bindWait = null;
    const row = ([a, name]) => `<tr><th>${name}</th>${[0, 1, 2].map((i) => `<td><button type="button" class="ar-key${AR.keys[a][i] ? "" : " none"}" data-key="${a}:${i}">${keyName(AR.keys[a][i])}</button></td>`).join("")}</tr>`;
    G.overlay(box, `<div class="ar-set"><h2>操作設定</h2>
      <p>枠を押してから、割り当てたいキーを押す（Delete で消す、Esc でやめる）。マウスは 左クリック 攻撃・右クリック 必殺</p>
      <table class="ar-keys">${ACTS.map(row).join("")}</table>
      <div class="hero-cta"><button class="btn btn-ghost btn-sm" type="button" data-keyreset>キーを初期設定に戻す</button><button class="btn btn-ghost btn-sm" type="button" data-layout>スマホのボタン配置・大きさ</button></div>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-setback>もどる</button></div></div>`, "game-start ar-ov");
  }
  addEventListener("keydown", (e) => {
    if (!bindWait) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const [a, i] = bindWait;
    if (e.code !== "Escape") {
      const c = e.code === "Delete" || e.code === "Backspace" ? "" : e.code;
      // 同じキーがほかの操作にあれば外す
      if (c) for (const [b] of ACTS) AR.keys[b] = AR.keys[b].map((x) => (x === c ? "" : x));
      AR.keys[a][i] = c;
      remap(); J.save(); sfx("flip");
    }
    settings();
  }, true);
  function layoutEdit() {
    editing = true;
    const r = box.getBoundingClientRect();
    if (!AR.touch) {
      // いまの見た目の位置から始める
      const L = {};
      for (const b of btnsEl.querySelectorAll("[data-b]")) {
        touchEl.hidden = false;
        const q = b.getBoundingClientRect();
        L[b.dataset.b] = { x: (q.left + q.width / 2 - r.left) / r.width, y: (q.top + q.height / 2 - r.top) / r.height, s: Math.round(q.width) || 64 };
      }
      AR.touch = L;
    }
    applyLayout();
    touchEl.hidden = false;
    touchEl.classList.add("edit");
    let sel = "atk";
    const ov = G.overlay(box, `<div class="ar-lay"><b>ボタンをドラッグして動かす</b>
      <label>大きさ <input type="range" min="40" max="170" data-size></label><span data-selname></span>
      <button type="button" class="btn btn-ghost btn-sm" data-layreset>初期配置</button><button type="button" class="btn btn-primary btn-sm" data-laydone>完了</button></div>`, "ar-layov");
    const size = ov.querySelector("[data-size]"), selName = ov.querySelector("[data-selname]");
    const NAMES = { atk: "攻撃", dash: "回避", sp: "必殺" };
    const pickB = (k) => {
      sel = k; size.value = AR.touch[k].s; selName.textContent = `（${NAMES[k]}）`;
      for (const b of btnsEl.querySelectorAll("[data-b]")) b.classList.toggle("sel", b.dataset.b === k);
    };
    pickB(sel);
    size.oninput = () => { AR.touch[sel].s = +size.value; applyLayout(); };
    size.onchange = () => J.save();
    ov.querySelector("[data-layreset]").onclick = () => { delete AR.touch; applyLayout(); J.save(); endEdit(); settings(); };
    ov.querySelector("[data-laydone]").onclick = () => { J.save(); endEdit(); settings(); };
    layoutEdit.pick = pickB;
  }
  function endEdit() {
    editing = false;
    touchEl.classList.remove("edit");
    for (const b of btnsEl.querySelectorAll("[data-b]")) b.classList.remove("sel");
    touchEl.hidden = !(G.touch && state === "play");
  }
  // 編集中のドラッグ
  for (const b of btnsEl.querySelectorAll("[data-b]")) {
    let drag = null;
    b.addEventListener("pointerdown", (e) => {
      if (!editing) return;
      layoutEdit.pick(b.dataset.b);
      const o = AR.touch[b.dataset.b];
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: o.x, oy: o.y };
    });
    b.addEventListener("pointermove", (e) => {
      if (!editing || !drag || e.pointerId !== drag.id) return;
      const r = box.getBoundingClientRect(), o = AR.touch[b.dataset.b];
      o.x = clamp(drag.ox + (e.clientX - drag.sx) / r.width, 0.03, 0.97);
      o.y = clamp(drag.oy + (e.clientY - drag.sy) / r.height, 0.05, 0.97);
      applyLayout();
    });
    const up = () => { if (drag) { drag = null; J.save(); } };
    b.addEventListener("pointerup", up);
    b.addEventListener("pointercancel", up);
  }

  // ---------- 外の表示・強化ショップ ----------
  function updateOuter() {
    $("#wave").textContent = P && state !== "title" ? wave : "-";
    $("#best").textContent = AR.bestWave || 0;
  }
  document.addEventListener("jg:change", () => renderShop()); // 両替でソウルが変わったとき
  function renderShop() {
    $("#ar-souls").textContent = G.fmt(AR.souls);
    const busy = state === "play" || state === "choose" || state === "pause";
    $("#ar-shop").innerHTML = PERKS.map((p) => {
      const l = pl(p.id), c = p.cost(l), full = p.max && l >= p.max();
      return `<div class="ar-perk"><b>${p.name}</b><span class="ar-lv">Lv ${l}</span>
        <p>${l ? p.desc(Math.min(l, p.max ? p.max() : l)) : "まだ強化していない"}<br><small>${full ? "これ以上は強化できません" : `次: ${p.desc(l + 1)}`}</small></p>
        <button type="button" class="btn btn-sm btn-gold" data-perk="${p.id}" ${busy || full || AR.souls < c ? "disabled" : ""}>${full ? "最大" : `◆ ${G.fmt(c)}`}</button></div>`;
    }).join("");
    $("#ar-stats").innerHTML = `<span>挑戦 ${AR.runs} 回</span><span>ベスト WAVE ${AR.bestWave}</span><span>たおした敵 ${G.fmt(AR.kills)}</span><span>たおしたボス ${AR.bosses}</span>`;
    const ICON = { golem: "岩", slimeking: "王", ignis: "炎", zephyr: "剣", arachne: "蜘", frost: "氷", volt: "雷", dragon: "竜", mimic: "宝", shade: "影", maou: "魔" };
    $("#ar-bosses").innerHTML = BOSS_ORDER.map((id, i) => {
      const n = AR.bossLog[id] || 0, B = BOSS[id];
      return `<div class="ar-bz${n ? "" : " unk"}" style="--c:#${B.col.toString(16).padStart(6, "0")}"><i>${n ? ICON[id] : "？"}</i><div><b>${n ? B.name : "？？？"}</b><span>WAVE ${(i + 1) * 5}${n ? ` · ${n} 回たおした` : " · まだ会っていない"}</span></div></div>`;
    }).join("");
  }
  $("#ar-shop").addEventListener("click", (e) => {
    const b = e.target.closest("[data-perk]");
    if (!b || b.disabled) return;
    const p = PERKS.find((x) => x.id === b.dataset.perk), l = pl(p.id), c = p.cost(l);
    if (AR.souls < c || (p.max && l >= p.max())) return;
    AR.souls -= c;
    AR.perks[p.id] = l + 1;
    J.save();
    sfx("level");
    renderShop();
    if (state === "title") title();
  });
  function updateHud() {
    hpI.style.width = (Math.max(0, P.hp) / P.maxHp) * 100 + "%";
    hpT.textContent = `${Math.ceil(Math.max(0, P.hp))} / ${Math.round(P.maxHp)}`;
    spI.style.width = P.sp + "%";
    spEl.classList.toggle("full", P.sp >= 100);
    waveT.textContent = "WAVE " + wave;
    leftT.textContent = "のこり " + (toSpawn.length + foes.length);
    soulT.textContent = "◆ " + Math.floor(P.souls);
    if (boss) $("i", bossbar).style.width = (Math.max(0, boss.hp) / boss.max) * 100 + "%";
  }

  // ---------- 毎フレーム ----------
  let last = 0, running = true;
  function frame(t) {
    requestAnimationFrame(frame);
    if (!running) { last = t; return; }
    let dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    now += dt;
    if (state === "play") {
      let sdt = dt;
      if (hitstop > 0) { hitstop -= dt; sdt = dt * 0.08; }
      updatePlayer(sdt);
      updateSpawns(sdt);
      updateFoes(sdt);
      updateShots(sdt);
      updateGems(sdt, false);
      for (const tl of tele) { tl.t += sdt; tl.upd(Math.min(1, tl.t / tl.dur)); }
      tele = tele.filter((x) => !x.done);
      if (state === "play") checkClear(sdt);
      if (P) updateHud();
    } else if (state === "over") {
      for (const e of foes) { e.walk += dt; }
    }
    animHero(dt);
    // 効果
    for (const f of fxs) { f.t += dt; f.upd(f.m, Math.min(1, f.t / f.dur), dt); if (f.t >= f.dur) { scene.remove(f.m); f.m.material.dispose(); } }
    fxs = fxs.filter((f) => f.t < f.dur);
    let n = 0;
    for (const p of pts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
      D.position.set(p.x, p.y, p.z);
      D.rotation.set(p.life * 6, p.life * 4, 0);
      D.scale.setScalar(p.s * Math.min(1, (p.life / p.max) * 1.5));
      D.updateMatrix();
      partMesh.setMatrixAt(n, D.matrix);
      partMesh.setColorAt(n, p.c);
      n++;
    }
    pts = pts.filter((p) => p.life > 0);
    partMesh.count = n;
    partMesh.instanceMatrix.needsUpdate = true;
    if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
    // カメラ
    const px = P ? P.x : 0, pz = P ? P.z : 0;
    ct.x += (px - ct.x) * Math.min(1, dt * 7);
    ct.z += (pz - ct.z) * Math.min(1, dt * 7);
    const far = cam.aspect < 1 ? 1.5 : cam.aspect < 1.4 ? 1.2 : 1;
    shakeA = Math.max(0, shakeA - dt * 2.2);
    const sk = shakeA * shakeA * 0.8;
    cam.position.set(ct.x + rnd(-sk, sk), 14 * far + rnd(-sk, sk), ct.z + 11.5 * far);
    cam.lookAt(ct.x, 0.8, ct.z - 0.5);
    sun.position.set(ct.x + 9, 24, ct.z + 7);
    sun.target.position.set(ct.x, 0, ct.z);
    R.render(scene, cam);
    // 数字
    const w = box.clientWidth, h = box.clientHeight;
    for (const o of numArr) {
      o.t += dt;
      V.set(o.x, o.y + o.t * 1.4, o.z).project(cam);
      o.el.style.transform = `translate(${((V.x + 1) / 2) * w}px, ${((1 - V.y) / 2) * h}px) translate(-50%, -50%) scale(${o.t < 0.1 ? 1.4 - o.t * 4 : 1})`;
      o.el.style.opacity = o.t > 0.55 ? Math.max(0, 1 - (o.t - 0.55) / 0.3) : 1;
      if (o.t > 0.85) o.el.remove();
    }
    numArr = numArr.filter((o) => o.t <= 0.85);
  }

  // ---------- 操作 ----------
  const MOVE = { up: 1, down: 1, left: 1, right: 1 };
  addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (state === "choose" && /^Digit[1-3]$/.test(e.code)) { choose.keys(+e.code.slice(5)); return; }
    if (editing) return;
    const act = codeAct[e.code];
    if ((state === "play" || state === "pause") && box.querySelector(".ar-set")) return;
    if (state === "play" || state === "pause") {
      if (MOVE[act]) { keys[act] = true; e.preventDefault(); return; }
      if (!act) return;
      e.preventDefault();
      if (e.repeat) return;
      if (act === "atk") attackPress();
      else if (act === "dash") dashPress();
      else if (act === "sp") specialPress();
      else if (act === "pause") pause(state === "play");
    } else if ((state === "title" || state === "over") && (e.code === "Enter" || e.code === "Space") && !e.target.closest("button, a") && !box.querySelector(".ar-set")) {
      const r = box.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) { e.preventDefault(); newRun(state === "title"); }
    }
  });
  addEventListener("keyup", (e) => { const a = codeAct[e.code]; if (MOVE[a]) keys[a] = false; });
  addEventListener("blur", () => { for (const k in keys) keys[k] = false; pause(true); });
  cv.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || state !== "play") return;
    e.preventDefault();
    if (e.button === 0) attackPress();
    else if (e.button === 2) specialPress();
  });
  box.addEventListener("contextmenu", (e) => e.preventDefault());
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-start]")) newRun(false);
    else if (e.target.closest("[data-cont]")) newRun(true);
    else if (e.target.closest("[data-set]")) settings();
    else if (e.target.closest("[data-book]")) openBook();
    else if (e.target.closest("[data-setback]")) backFromSet();
    else if (e.target.closest("[data-keyreset]")) { AR.keys = keyCopy(DEF_KEYS); remap(); J.save(); settings(); }
    else if (e.target.closest("[data-layout]")) layoutEdit();
    else if (e.target.closest("[data-key]")) { const [a, i] = e.target.closest("[data-key]").dataset.key.split(":"); bindWait = [a, +i]; const b = e.target.closest("[data-key]"); b.textContent = "キーを押す…"; b.classList.add("wait"); }
    else if (e.target.closest("[data-resume]")) pause(false);
    else if (e.target.closest("[data-quit]")) { G.clear(box); state = "play"; P.revive = 0; P.inv = 0; P.dashT = 0; P.spinT = 0; hurt(99999, P.x, P.z); }
    else if (e.target.closest("[data-shop]")) $(".ar-shop-sec").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  // スマホ
  stick = G.stick($("#zone"), box);
  for (const b of box.querySelectorAll("[data-b]")) {
    G.hold(b, () => { if (!editing) ({ atk: attackPress, dash: dashPress, sp: specialPress })[b.dataset.b](); });
  }
  const fsBtn = $("#fs");
  fsBtn.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle("g3d-max"));
    else box.classList.toggle("g3d-max");
  });
  G.watchVisible(box, (v) => { running = v; if (!v) pause(true); });
  addEventListener("pagehide", () => { if (state === "play" || state === "pause" || state === "choose") J.save(true); });

  // ---------- モデル図鑑（出会ったモンスター・たおしたボスだけ見られる） ----------
  const BOOK_FOES = {
    slime: { first: 1, sub: "WAVE 1 から出現", desc: "ぷるぷるのスライム。体当たりしかして来ないが、数で押し寄せて来る。", moves: ["接近して跳躍、体当たり"] },
    grunt: { first: 2, sub: "WAVE 2 から出現", desc: "棍棒を持った小鬼。足は遅めだが、振り下ろしの一撃は重い。", moves: ["棍棒の振り下ろし"] },
    archer: { first: 3, sub: "WAVE 3 から出現", desc: "フードを被った弓使い。距離を取って矢を射って来る。", moves: ["遠距離から矢を射る", "接近されると後退する"] },
    bomber: { first: 4, sub: "WAVE 4 から出現", desc: "頭に導火線の付いた爆弾の魔物。足が速く、側まで来ると爆発する。", moves: ["走って来て自爆"] },
    knight: { first: 7, sub: "WAVE 7 から出現", desc: "大盾を構えた騎士。正面からの攻撃は盾で防がれ易い。", moves: ["盾で防御", "剣で斬り掛かる"] },
    spiderling: { boss: "arachne", sub: "女王グモの手下", desc: "女王グモ アラクネが呼び出す子グモ。小さく弱いが、素早い。", moves: ["噛み付き"] },
    shadeclone: { boss: "shade", sub: "シェイドの分身", desc: "影の剣士シェイドが生み出す半透明の分身。本体より打たれ弱い。", moves: ["剣で斬り掛かる"] },
  };
  const BOOK_BOSS = {
    golem: { desc: "苔生した岩の巨人。胸の核が光っている。最初の関門。", moves: ["叩き付け: 跳び上がり、予告の円に落下", "突進: 赤い線の上を一直線に走る", "地響き: 周囲に衝撃波（強化された周回のみ）", "手下召喚: 体力が半分を切るとスライムを呼ぶ"] },
    slimeking: { desc: "王冠を被った巨大スライム。体は半透明で、中に核が見える。", moves: ["跳躍: 高く跳んで圧し掛かる", "スライム弾: 粘液を吐き飛ばす", "転がり: 本気になると一直線に転がって来る"] },
    ignis: { desc: "宙に浮かぶ炎の魔導士。周囲を火球が回っている。", moves: ["火球の連射", "火柱: 足元から炎が噴き上がる", "瞬間移動", "メテオ: 本気になると空から火球が降る", "爆炎: 本気になると周囲を一気に焼き払う"] },
    zephyr: { desc: "黒い鎧の騎士。剣と盾を使い熟す、正統派の強敵。", moves: ["突進斬り", "剣圧: 斬撃を飛ばす", "防御: 盾で攻撃を受け止める", "回転斬り: 本気になると使用"] },
    arachne: { desc: "紫の大グモの女王。糸と毒で動きを封じて来る。", moves: ["糸: 当たると暫く動けない", "子グモ召喚", "飛び掛かり", "毒溜まり: 踏むと徐々に体力が減る"] },
    frost: { desc: "氷を纏った女王。氷の結晶が周囲を回っている。", moves: ["氷の礫", "氷の棘: 地面から突き出す", "氷の罠: 足を凍らせる", "ブリザード: 本気になると使用"] },
    volt: { desc: "二重の輪を回す雷の精霊。常に宙に浮いている。", moves: ["落雷: 周囲に幾つもの雷が落ちる", "雷のレーザー", "雷球: 追尾して来る", "瞬間移動"] },
    dragon: { desc: "骨だけになった竜。翼で飛び上がり、上空から襲って来る。", moves: ["ブレス: 扇形に炎を吐く", "急降下: 飛び上がり、予告の円に落下", "尻尾: 近くに居ると薙ぎ払う", "火の雨: 本気になると使用"] },
    mimic: { desc: "宝箱に化けた魔物の大将。蓋を開けると鋭い歯が並ぶ。", moves: ["噛み付き: 跳ねながら噛み付く", "金貨撃ち: 口から金貨を連射", "爆弾散布", "擬態: 箱に化けて動かなくなり、突然飛び掛かる"] },
    shade: { desc: "黒い影の剣士。素早い連続攻撃と分身で惑わせて来る。", moves: ["連続斬り", "剣圧: 斬撃を飛ばす", "分身: 体力が減ると 3 体の分身を出す", "回転斬り"] },
    maou: { desc: "アリーナの最奥で待つ魔王。あらゆる技を操る最強の敵。", moves: ["闇の渦: 弾を渦巻き状に放つ", "闇の流星: 空から降らせる", "闇のレーザー", "手下召喚: 騎士と弓使いを呼ぶ", "叩き付け: 跳び上がって落下"] },
  };
  function seenFoes() {
    const s = Object.assign({}, AR.seen || {});
    for (const [k, f] of Object.entries(BOOK_FOES)) if ((f.first && AR.bestWave >= f.first) || (f.boss && AR.bossLog[f.boss])) s[k] = 1;
    return s;
  }
  function openBook() {
    if (book) return;
    const seen = seenFoes();
    const dl = (rows) => `<dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
    const ul = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join("")}</ul>`;
    const spdW = (s) => (s >= 5 ? "非常に速い" : s >= 3.3 ? "速い" : s >= 2.8 ? "普通" : "遅い");
    const anim = (e) => (g, t) => {
      const s = Math.sin(t * 4) * 0.35;
      if (e.legL) { e.legL.rotation.x = s; e.legR.rotation.x = -s; }
      if (e.lg) for (const l of e.lg) l.p.rotation.y = Math.sin(t * 8 + l.ph) * 0.3;
      if (e.orbit) e.orbit.rotation.y = t * 2;
      if (e.r1) { e.r1.rotation.y = t * 3; e.r2.rotation.y = -t * 2.2; }
    };
    const foeModel = (type) => () => {
      const e = { type, mats: [], T: TYPES[type] }, g = new THREE.Group();
      BUILD[type](e, g);
      if (e.fly) g.position.y = e.fly;
      g.userData.e = e;
      return g;
    };
    const items = [{
      id: "hero", cat: "hero", name: "ブロックの騎士", sub: "主人公",
      info: `<p>このアリーナで戦う主人公。剣と盾を持ったブロックの騎士。</p>${dl([["体力", "100（強化で増加）"], ["攻撃力", "20（強化で増加）"], ["移動", "非常に速い"], ["攻撃", "3 段コンボ"]])}<h5>出来ること</h5>${ul(["3 段コンボ（3 段目は回転斬り）", "回避（回避中は無敵）", "必殺技（ゲージが溜まると使用可能）"])}`,
      build: () => { const keep = trail, h = makeHero(); trail = keep; h.g.children.filter((m) => m.geometry && m.geometry.type === "RingGeometry").forEach((m) => h.g.remove(m)); return h.g; },
      tick: (g, t) => { /* 呼吸のように少し上下 */ g.children[0] && (g.position.y = Math.sin(t * 2) * 0.02); },
    }];
    for (const [k, f] of Object.entries(BOOK_FOES)) {
      const T = TYPES[k], ok = !!seen[k];
      let mk = null;
      items.push({
        id: k, cat: "foe", locked: !ok, lockText: f.boss ? "未遭遇（ボス戦で出現）" : "未遭遇", name: ({ slime: "スライム", grunt: "小鬼", archer: "弓使い", bomber: "ボム", knight: "盾の騎士", spiderling: "子グモ", shadeclone: "影の分身" })[k], sub: f.sub,
        info: `<p>${f.desc}</p>${dl([["体力", T.hp], ["攻撃力", T.dmg], ["移動", spdW(T.spd)], ["落とすジェム数", T.gems]])}<h5>攻撃</h5>${ul(f.moves)}`,
        build: () => { const g = foeModel(k)(); mk = anim(g.userData.e); return g; },
        tick: (g, t) => mk && mk(g, t),
      });
    }
    BOSS_ORDER.forEach((k, i) => {
      const T = TYPES[k], B = BOSS[k], f = BOOK_BOSS[k], n = AR.bossLog[k] || 0;
      let mk = null;
      items.push({
        id: k, cat: "boss", locked: !n, lockText: `WAVE ${(i + 1) * 5} のボス。撃破すると閲覧可能`, name: B.name, sub: `WAVE ${(i + 1) * 5} のボス · 撃破 ${n} 回`,
        info: `<p>${f.desc}</p>${dl([["体力", `${T.hp}（WAVE が進む程増加）`], ["攻撃力", T.dmg], ["移動", spdW(T.spd)], ["落とすジェム数", T.gems]])}<h5>技</h5>${ul(f.moves)}${k === "golem" ? "" : "<p class=\"mbk-sub\">体力が半分を切ると本気になり、技が増える</p>"}`,
        build: () => { const g = foeModel(k)(); mk = anim(g.userData.e); return g; },
        tick: (g, t) => mk && mk(g, t),
      });
    });
    book = G.modelBook({ THREE, box, title: "ブロックアリーナ図鑑", cats: [{ id: "hero", name: "主人公" }, { id: "foe", name: "モンスター" }, { id: "boss", name: "ボス" }], items, onClose: () => { book = null; box.focus({ preventScroll: true }); } });
  }
  let book = null;

  // ---------- 開始 ----------
  G.overlay(box, `<div><h2>読み込み中…</h2></div>`, "game-start ar-ov");
  Promise.all([G.three(), J.cards()]).then(([T]) => {
    THREE = T;
    V = new THREE.Vector3();
    D = new THREE.Object3D();
    C = new THREE.Color();
    R = G.renderer(THREE, cv);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1024);
    scene.fog = new THREE.Fog(0x0b1024, 34, 80);
    cam = new THREE.PerspectiveCamera(48, 1.6, 0.1, 260);
    G.fit(R, cam, box);
    ringGeo = new THREE.RingGeometry(0.86, 1, 56);
    discGeo = new THREE.CircleGeometry(1, 40);
    colGeo = new THREE.CylinderGeometry(0.8, 0.8, 4, 20, 1, true);
    ballGeo = new THREE.IcosahedronGeometry(1, 1);
    crescentGeo = new THREE.RingGeometry(1.1, 1.7, 20, 1, -Math.PI / 2 - 1.0, 2.0);
    arrowGeo = new THREE.BoxGeometry(0.07, 0.07, 0.8);
    gemGeo = new THREE.OctahedronGeometry(0.2);
    heartGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
    planeGeo = new THREE.PlaneGeometry(1, 1);
    spikeGeo = new THREE.ConeGeometry(0.35, 1, 5);
    buildWorld();
    hero = makeHero();
    scene.add(hero.g);
    hero.g.rotation.y = 0;
    updateOuter();
    renderShop();
    title();
    requestAnimationFrame(frame);
    if (location.hostname === "localhost") window.__arena = { get P() { return P; }, get foes() { return foes; }, get state() { return state; }, newRun, nextWave: () => { toSpawn = []; for (const e of foes) killFoe(e); }, boss: (id, w) => { toSpawn = []; for (const e of foes) killFoe(e); if (w) wave = w; return spawnFoe(id, 0, -9); }, get shots() { return shots; } };
  }).catch((err) => { console.error(err); G.failed(box); });
})();
