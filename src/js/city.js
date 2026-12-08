/* ブロックシティ — ブロックの街を歩いて、どの車にも乗れる 3D オープンワールド。
   依頼（配達・レース・逃走）、手配度と警察、昼と夜、スタントジャンプ、隠しコイン。three.js は g3d.js 経由 */
(() => {
  "use strict";
  const J = window.JG, S = J.S, G = window.G3D;
  const $ = (s, r = document) => r.querySelector(s);
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const sfx = (k) => J.sfx[k] && J.sfx[k]();
  // いつも同じ街になるように決まった乱数
  let seed = 20261209;
  const srnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sr = (a, b) => a + srnd() * (b - a);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // ---------- 街の寸法 ----------
  const BL = 48, NB = 3, HALF_LOT = 18, LANE = 3;
  const ROADS = [];
  for (let k = -NB - 1; k <= NB; k++) ROADS.push(k * BL + BL / 2); // 道路の中心線（x と z 共通）
  const EDGE = ROADS[ROADS.length - 1] + 6, LIMIT = EDGE + 14;
  const NODE = (i, j) => ({ i, j, x: ROADS[i], z: ROADS[j] });
  const NN = ROADS.length;

  // ---------- セーブ ----------
  const CS = (S.city = Object.assign({ money: 0, jobs: 0, found: [], stunts: [], dayT: 0.36 }, S.city || {}));

  // ---------- 画面 ----------
  const card = $("#game");
  card.innerHTML = `<div class="g3d-box ct-box" id="box" tabindex="-1">
    <canvas class="g3d-cv" id="cv"></canvas>
    <div class="ct-hud" id="hud" hidden>
      <div class="ct-tl"><b class="ct-money">¥0</b><span class="ct-stars"></span><div class="ct-hp"><i></i></div></div>
      <canvas class="ct-map" id="map" width="300" height="300"></canvas>
      <div class="ct-clock"></div>
      <div class="ct-job" hidden></div>
      <div class="ct-prompt" hidden></div>
      <div class="ct-speed" hidden><b>0</b><span>km/h</span><i></i></div>
    </div>
    <div class="ar-banner" id="banner"></div>
    <div class="g3d-touch" id="touch" hidden>
      <div class="g3d-zone" id="zone"></div>
      <div class="ct-look" id="look"></div>
      <div class="g3d-btns ct-btns"><button type="button" data-b="enter">乗る</button><button type="button" data-b="jump">ジャンプ</button><button type="button" data-b="horn">♪</button></div>
    </div>
    <button class="g3d-fs" type="button" id="fs" aria-label="全画面">⛶</button>
  </div>`;
  card.insertAdjacentHTML("afterend", `<p class="g3d-hint">歩く WASD · 走る Shift · ジャンプ スペース · 車に乗る/降りる F · 運転 WASD / 矢印 · ドリフト スペース · クラクション H · 視点 マウスでドラッグ · 一時停止 Esc</p>
  <section class="ct-info">
    <div class="sec-head"><div><h2>街のあそび方</h2></div></div>
    <ul class="howto">
      <li><b>依頼</b>光る柱に入ると始まります。黄色は配達、紫はレース、赤は逃走</li>
      <li><b>車</b>止まっている車も走っている車も、近くで F を押せば乗れます</li>
      <li><b>手配度</b>人をはねたりパトカーにぶつかると ★ が増えて警察が追ってきます。逃げ切るか、緑の柱のペンキ屋へ</li>
      <li><b>スタント</b>街のジャンプ台で大ジャンプを決めるとボーナス</li>
      <li><b>隠しコイン</b>街のどこかに 30 枚。路地や公園、砂浜を探そう</li>
      <li><b>コイン</b>依頼の報酬・隠しコイン・スタントで、サイトのコインももらえます</li>
    </ul>
  </section>`);
  const box = $("#box"), cv = $("#cv"), hud = $("#hud"), bannerEl = $("#banner"), mapCv = $("#map"), mctx = mapCv.getContext("2d");
  const moneyEl = $(".ct-money", hud), starsEl = $(".ct-stars", hud), hpEl = $(".ct-hp i", hud), clockEl = $(".ct-clock", hud);
  const jobEl = $(".ct-job", hud), promptEl = $(".ct-prompt", hud), speedEl = $(".ct-speed", hud);

  // ---------- 状態 ----------
  let THREE, R, scene, cam, sun, hemi, moonL, stars, V, V2, D;
  let state = "load";
  const P = { x: 0, z: 0, y: 0, vy: 0, h: 0, air: false, walk: 0, hp: 100, hurtT: 0, down: 0, car: null, kx: 0, kz: 0, spd: 0 };
  let cars = [], peds = [], police = [], heat = 0, evade = 0, bustT = 0, job = null, now = 0, dayT = CS.dayT, shakeA = 0;
  let camYaw = Math.PI, camPitch = 0.32, dragT = 0, camDist = 7;
  const keys = {};
  let stick = { x: 0, y: 0, on: false };
  const colliders = new Map(); // "i,j" → [{x0,z0,x1,z1,h}]
  const RAMPS = [], COINS = [], MARKERS = [];
  let lotKind = {};
  let mats = {}, geos = {};

  const lam = (c, o) => { const k = c + JSON.stringify(o || ""); return mats[k] || (mats[k] = new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {}))); };
  const geo = (w, h, d) => geos[w + "," + h + "," + d] || (geos[w + "," + h + "," + d] = new THREE.BoxGeometry(w, h, d));
  function cube(parent, w, h, d, m, x = 0, y = 0, z = 0, shadow = true) {
    const me = new THREE.Mesh(geo(w, h, d), m);
    me.position.set(x, y, z);
    me.castShadow = shadow;
    parent.add(me);
    return me;
  }
  function piv(parent, x = 0, y = 0, z = 0) { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p; }

  // ---------- まとめて描く箱（建物など） ----------
  const FACES = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  ];
  const batch = () => ({ pos: [], nor: [], uv: [], idx: [] });
  function pushBox(M, cx, cy, cz, sx, sy, sz, tile = 24, flatTop = true) {
    const h = [sx / 2, sy / 2, sz / 2];
    for (const f of FACES) {
      if (f.n[1] < 0) continue;
      const hu = Math.abs(f.u[0]) * h[0] + Math.abs(f.u[1]) * h[1] + Math.abs(f.u[2]) * h[2];
      const hv = Math.abs(f.v[0]) * h[0] + Math.abs(f.v[1]) * h[1] + Math.abs(f.v[2]) * h[2];
      const fx = cx + f.n[0] * h[0], fy = cy + f.n[1] * h[1], fz = cz + f.n[2] * h[2];
      const base = M.pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        M.pos.push(fx + f.u[0] * a * hu + f.v[0] * b * hv, fy + f.u[1] * a * hu + f.v[1] * b * hv, fz + f.u[2] * a * hu + f.v[2] * b * hv);
        M.nor.push(f.n[0], f.n[1], f.n[2]);
        if (f.n[1] !== 0 && flatTop) M.uv.push(0.01, 0.01);
        else M.uv.push(((a + 1) * hu) / tile, ((b + 1) * hv) / tile);
      }
      M.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  function batchMesh(M, mat, shadow = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(M.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(M.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(M.uv, 2));
    g.setIndex(M.idx);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  // 窓のテクスチャ（昼の色と、夜に光る窓）
  const winMats = [];
  function facade(wall, win, lit, big) {
    const mk = (night) => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const x = c.getContext("2d");
      x.fillStyle = night ? "#000" : wall;
      x.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        if (night) { if (srnd() > 0.38) continue; x.fillStyle = lit; }
        else x.fillStyle = (i + j * 3) % 7 === 0 ? "#2a3444" : win;
        if (big) x.fillRect(i * 16 + 1, j * 16 + 2, 15, 12);
        else x.fillRect(i * 16 + 4, j * 16 + 4, 8, 9);
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = THREE.NearestFilter;
      t.anisotropy = 4;
      return t;
    };
    const m = new THREE.MeshLambertMaterial({ map: mk(false), emissiveMap: mk(true), emissive: 0xffffff, emissiveIntensity: 0 });
    winMats.push(m);
    return m;
  }
  function signTex(text, bg, fg, w = 256, h = 64) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    x.fillStyle = fg;
    x.font = `900 ${h * 0.62}px "Noto Sans JP", sans-serif`;
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(text, w / 2, h / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function sign(text, bg, fg, x, y, z, w, h, ry) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: signTex(text, bg, fg), toneMapped: false }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    scene.add(m);
  }

  // ---------- 当たり判定 ----------
  const lotKey = (x, z) => Math.round(x / BL) + "," + Math.round(z / BL);
  function addCol(x0, z0, x1, z1, h = 99) {
    const c = { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), h };
    const k = lotKey((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2);
    if (!colliders.has(k)) colliders.set(k, []);
    colliders.get(k).push(c);
  }
  // 円を建物から押し出す。押し出した向き（法線）を返す
  function pushOut(o, r, y = 0) {
    const ci = Math.round(o.x / BL), cj = Math.round(o.z / BL);
    let hit = null;
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      const L = colliders.get(i + "," + j);
      if (!L) continue;
      for (const c of L) {
        if (y > c.h - 0.2) continue;
        const px = clamp(o.x, c.x0, c.x1), pz = clamp(o.z, c.z0, c.z1);
        let dx = o.x - px, dz = o.z - pz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-4) {
          const l = o.x - c.x0, rr = c.x1 - o.x, t = o.z - c.z0, b = c.z1 - o.z, m = Math.min(l, rr, t, b);
          dx = m === l ? -1 : m === rr ? 1 : 0; dz = m === t ? -1 : m === b ? 1 : 0; d = 0;
          o.x += dx * (m + r); o.z += dz * (m + r);
        } else { dx /= d; dz /= d; o.x += dx * (r - d); o.z += dz * (r - d); }
        hit = { nx: dx, nz: dz };
      }
    }
    if (Math.abs(o.x) > LIMIT) { o.x = Math.sign(o.x) * LIMIT; hit = { nx: -Math.sign(o.x), nz: 0 }; }
    if (Math.abs(o.z) > LIMIT) { o.z = Math.sign(o.z) * LIMIT; hit = { nx: 0, nz: -Math.sign(o.z) }; }
    return hit;
  }
  function groundH(x, z) {
    for (const r of RAMPS) {
      const dx = x - r.x, dz = z - r.z;
      const u = dx * Math.sin(r.ang) + dz * Math.cos(r.ang), v = dx * Math.cos(r.ang) - dz * Math.sin(r.ang);
      if (u >= 0 && u <= r.len && Math.abs(v) <= r.w / 2) return (r.h * u) / r.len;
    }
    return 0;
  }
  const rampAt = (x, z) => RAMPS.findIndex((r) => { const dx = x - r.x, dz = z - r.z, u = dx * Math.sin(r.ang) + dz * Math.cos(r.ang), v = dx * Math.cos(r.ang) - dz * Math.sin(r.ang); return u >= r.len * 0.6 && u <= r.len + 0.5 && Math.abs(v) <= r.w / 2; });

  // ---------- 街を作る ----------
  function buildCity() {
    const kinds = { "0,0": "plaza", "-2,1": "park", "2,-2": "park", "1,2": "park", "-3,-3": "park", "-1,-2": "parking", "2,1": "police", "-2,-1": "hospital", "1,-1": "paint", "3,3": "stunt", "-3,2": "parking" };
    lotKind = kinds;
    const styles = [
      facade("#d8cdb8", "#5a7aa0", "#ffd88a"), facade("#8f9db3", "#2a4a7a", "#bfe4ff", true), facade("#a35a44", "#e8e0c8", "#ffc870"),
      facade("#eceff3", "#3a6a9a", "#fff0b0"), facade("#3a4150", "#6ab0e0", "#a0d8ff", true), facade("#c9a27a", "#405a70", "#ffd080"),
    ];
    const bMs = styles.map(() => batch());
    const side = batch(), grass = batch(), roof = batch(), lotFloor = batch(), sand = batch();
    // 地面
    const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, EDGE * 2), lam(0x2e3138));
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.receiveShadow = true;
    scene.add(asphalt);
    pushBox(sand, 0, -0.3, 0, (LIMIT + 8) * 2, 0.58, (LIMIT + 8) * 2);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: 0x1f6a9a }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.7;
    scene.add(sea);
    const trees = [];
    for (let i = -NB; i <= NB; i++) for (let j = -NB; j <= NB; j++) {
      const cx = i * BL, cz = j * BL, k = kinds[i + "," + j] || "city";
      pushBox(side, cx, 0.1, cz, 36, 0.2, 36, 4);
      const dist = Math.hypot(i, j);
      if (k === "park" || k === "plaza" || k === "stunt") {
        pushBox(grass, cx, 0.12, cz, 32, 0.22, 32, 4);
        const n = k === "park" ? 16 : 8;
        for (let t = 0; t < n; t++) {
          let tx, tz;
          do { tx = cx + sr(-14, 14); tz = cz + sr(-14, 14); } while (Math.abs(tx - cx) < 7 && Math.abs(tz - cz) < 7 && k !== "park");
          trees.push([tx, tz, sr(0.8, 1.3)]);
          addCol(tx - 0.4, tz - 0.4, tx + 0.4, tz + 0.4, 6);
        }
        if (k === "park") { // 池
          const pond = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 0.1, 24), lam(0x3a8ac8));
          pond.position.set(cx + 4, 0.2, cz - 3);
          scene.add(pond);
        }
        if (k === "plaza") {
          const f = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.4, 0.8, 24), lam(0xbfc3cc));
          f.position.set(cx, 0.6, cz); f.castShadow = f.receiveShadow = true; scene.add(f);
          const w = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.1, 24), lam(0x4aa8e8, { emissive: 0x0a2a4a }));
          w.position.set(cx, 0.98, cz); scene.add(w);
          cube(scene, 0.8, 3, 0.8, lam(0xbfc3cc), cx, 1.5, cz);
          addCol(cx - 3.8, cz - 3.8, cx + 3.8, cz + 3.8, 1);
        }
        continue;
      }
      pushBox(lotFloor, cx, 0.12, cz, 32, 0.22, 32, 4);
      if (k === "parking") {
        for (let p = 0; p < 6; p++) cube(scene, 0.15, 0.02, 5, lam(0xeeeeee), cx - 10 + p * 4, 0.24, cz - 6, false);
        continue;
      }
      if (k === "police" || k === "hospital" || k === "paint") {
        const bw = k === "paint" ? 14 : 22, bd = 14, bh = k === "paint" ? 7 : 12;
        const st = k === "police" ? 3 : k === "hospital" ? 3 : 0;
        pushBox(bMs[st], cx, 0.2 + bh / 2, cz - 4, bw, bh, bd);
        addCol(cx - bw / 2, cz - 4 - bd / 2, cx + bw / 2, cz - 4 + bd / 2, bh);
        if (k === "police") sign("けいさつ", "#1a3a9a", "#ffffff", cx, bh - 2, cz + 3.05, 10, 2.5, 0);
        if (k === "hospital") sign("びょういん ✚", "#ffffff", "#e03040", cx, bh - 2, cz + 3.05, 12, 2.5, 0);
        if (k === "paint") sign("ペンキ屋", "#1a7a3a", "#ffffff", cx, bh - 1.6, cz + 3.05, 8, 2, 0);
        continue;
      }
      // ふつうの建物の区画
      const nx = srnd() < 0.5 ? 1 : 2, nz = srnd() < 0.5 ? 1 : 2;
      const cw = (30 - (nx - 1) * 4) / nx, cd = (30 - (nz - 1) * 4) / nz;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const w = cw - sr(0, 3), d = cd - sr(0, 3);
        const x = cx - 15 + cw / 2 + a * (cw + 4), z = cz - 15 + cd / 2 + b * (cd + 4);
        const tall = Math.max(8, lerp(64, 10, clamp(dist / 4.2, 0, 1)) * sr(0.55, 1.15));
        const h = Math.round(tall / 3) * 3;
        const st = Math.floor(srnd() * styles.length);
        pushBox(bMs[st], x, 0.2 + h / 2, z, w, h, d);
        addCol(x - w / 2, z - d / 2, x + w / 2, z + d / 2, h);
        if (srnd() < 0.7) pushBox(roof, x + sr(-w / 4, w / 4), 0.2 + h + 0.6, z + sr(-d / 4, d / 4), sr(2, 4), 1.2, sr(2, 4), 4);
        if (srnd() < 0.3) pushBox(roof, x, 0.2 + h + 0.25, z, w * 0.9, 0.5, d * 0.9, 4);
      }
    }
    bMs.forEach((M, i) => batchMesh(M, styles[i]));
    batchMesh(side, lam(0x9a9ca4), false);
    batchMesh(grass, lam(0x4f9a3e), false);
    batchMesh(roof, lam(0x6a6e78));
    batchMesh(lotFloor, lam(0x7d808a), false);
    batchMesh(sand, lam(0xe0cf9a), false);
    // 木
    const tm = new THREE.InstancedMesh(geo(0.5, 2.4, 0.5), lam(0x6a4a2a), trees.length);
    const lm = new THREE.InstancedMesh(geo(2.6, 2.4, 2.6), lam(0x3f8f3a), trees.length);
    const o = new THREE.Object3D(), col = new THREE.Color();
    trees.forEach(([x, z, s], i) => {
      o.position.set(x, 1.4 * s, z); o.scale.setScalar(s); o.rotation.y = s * 7; o.updateMatrix(); tm.setMatrixAt(i, o.matrix);
      o.position.y = 3.4 * s; o.updateMatrix(); lm.setMatrixAt(i, o.matrix);
      lm.setColorAt(i, col.setHex(0x3f8f3a).offsetHSL(sr(-0.03, 0.03), 0, sr(-0.06, 0.06)));
    });
    tm.castShadow = lm.castShadow = true;
    scene.add(tm, lm);
    // 道路の線・横断歩道・街灯
    const dash = [], zebra = [], lamps = [];
    for (let a = 0; a < NN; a++) for (let b = 0; b < NN - 1; b++) {
      const r = ROADS[a], s0 = ROADS[b] + 7, s1 = ROADS[b + 1] - 7;
      for (let s = s0 + 1; s < s1; s += 5) { dash.push([r, s + 1.2, 0]); dash.push([s + 1.2, r, 1]); }
    }
    for (const x of ROADS) for (const z of ROADS) {
      for (let k = -2.5; k <= 2.5; k += 1) { zebra.push([x + k * 1.6 + 0.3, z - 8, 0]); zebra.push([x + k * 1.6 + 0.3, z + 8, 0]); zebra.push([x - 8, z + k * 1.6 + 0.3, 1]); zebra.push([x + 8, z + k * 1.6 + 0.3, 1]); }
      if (Math.abs(x) < EDGE - 7 || Math.abs(z) < EDGE - 7) lamps.push([x + 7.2, z + 7.2]);
    }
    const dm = new THREE.InstancedMesh(geo(0.25, 0.02, 2.4), lam(0xf2d24a), dash.length);
    dash.forEach(([x, z, r], i) => { o.position.set(x, 0.02, z); o.rotation.set(0, r ? Math.PI / 2 : 0, 0); o.scale.setScalar(1); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); });
    const zm = new THREE.InstancedMesh(geo(0.9, 0.02, 3.2), lam(0xe8e8e8), zebra.length);
    zebra.forEach(([x, z, r], i) => { o.position.set(x, 0.02, z); o.rotation.set(0, r ? Math.PI / 2 : 0, 0); o.updateMatrix(); zm.setMatrixAt(i, o.matrix); });
    const pm = new THREE.InstancedMesh(geo(0.25, 6, 0.25), lam(0x3a3d46), lamps.length);
    const hm = new THREE.InstancedMesh(geo(0.9, 0.3, 0.9), new THREE.MeshLambertMaterial({ color: 0xfff2c0, emissive: 0xffd27a, emissiveIntensity: 0 }), lamps.length);
    lamps.forEach(([x, z], i) => { o.rotation.set(0, 0, 0); o.position.set(x, 3, z); o.updateMatrix(); pm.setMatrixAt(i, o.matrix); o.position.set(x - 0.4, 6, z - 0.4); o.updateMatrix(); hm.setMatrixAt(i, o.matrix); addCol(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 6); });
    pm.castShadow = true;
    scene.add(dm, zm, pm, hm);
    winMats.push(hm.material);
    // ジャンプ台（低い方の端・上る向き・幅・長さ・高さ）
    const addRamp = (x, z, ang, w, len, h) => {
      RAMPS.push({ x, z, ang, w, len, h });
      const L = Math.hypot(len, h);
      const g = new THREE.Group();
      const plank = cube(g, w, 0.3, L, lam(0xd8a040), 0, 0, 0);
      plank.receiveShadow = true;
      plank.position.set(0, h / 2, len / 2);
      plank.rotation.x = -Math.atan2(h, len);
      for (const s of [-1, 1]) cube(g, 0.3, h, 0.3, lam(0x6a6e78), (s * w) / 2.4, h / 2, len - 0.3);
      cube(g, w, 0.4, 0.4, lam(0xff4a3a), 0, h + 0.05, len - 0.1);
      g.position.set(x, 0, z);
      g.rotation.y = ang;
      scene.add(g);
    };
    addRamp(3 * BL - 10, 3 * BL + 12, Math.PI, 6, 12, 3.2);
    addRamp(3 * BL + 12, 3 * BL - 4, -Math.PI / 2, 5, 9, 2.2);
    addRamp(3 * BL - 4, 3 * BL - 13, 0, 7, 16, 4.8);
    addRamp(-8, 12, Math.PI / 2, 5, 8, 1.8);
    addRamp(ROADS[0] + 3, 40, Math.PI, 5, 10, 2.6);
    addRamp(30, ROADS[NN - 1] - 2.5, Math.PI / 2, 5, 10, 2.8);
    // 隠しコイン（区画の空いている所・砂浜）
    let tries = 0;
    while (COINS.length < 30 && tries++ < 2000) {
      let x, z;
      if (COINS.length % 5 === 4) { const a = sr(0, TAU); x = Math.sin(a) * (EDGE + 6); z = Math.cos(a) * (EDGE + 6); x = clamp(x, -LIMIT + 2, LIMIT - 2); z = clamp(z, -LIMIT + 2, LIMIT - 2); }
      else { const i = Math.floor(sr(-NB, NB + 1)), j = Math.floor(sr(-NB, NB + 1)); x = i * BL + sr(-15.5, 15.5); z = j * BL + sr(-15.5, 15.5); }
      const t = { x, z };
      if (pushOut(t, 1.2)) continue;
      if (COINS.some((c) => Math.hypot(c.x - x, c.z - z) < 30)) continue;
      COINS.push({ x, z });
    }
    // 依頼の柱
    const mk = (type, x, z) => MARKERS.push({ type, x, z });
    mk("deliver", 6, 14); mk("race", -14, -6); mk("escape", 2 * BL - 10, BL + 14); mk("deliver", -2 * BL + 12, 2 * BL - 14);
    mk("race", 3 * BL - 14, 3 * BL + 2); mk("deliver", 2 * BL + 14, -2 * BL + 12); mk("paint", BL + 2, -BL + 8);
  }
  // マーカー・コインの見た目
  const markerCol = { deliver: 0xffd24a, race: 0xb06aff, escape: 0xff4a4a, paint: 0x4aff8a, dest: 0x4ab0ff, check: 0xb06aff };
  function beacon(color, r = 1.6) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 30, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.y = 15;
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.8, r, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.3;
    g.add(m, ring);
    scene.add(g);
    return g;
  }
  let coinMesh, markerObjs = [];
  function buildMarkers() {
    for (const m of MARKERS) { m.obj = beacon(markerCol[m.type]); m.obj.position.set(m.x, 0, m.z); }
    coinMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.6, 0.15, 16), new THREE.MeshLambertMaterial({ color: 0xffc83a, emissive: 0x8a5a00 }), COINS.length);
    coinMesh.castShadow = true;
    scene.add(coinMesh);
  }

  // ---------- 人 ----------
  const SHIRTS = [0xe84a5a, 0x4a8ae8, 0x4ac87a, 0xf2c84a, 0x9a5ae8, 0xf28a3a, 0xeeeeee, 0x333844];
  const PANTS = [0x2a3a6a, 0x3a3a3a, 0x6a5a4a, 0x1a1a22, 0x4a6a8a];
  const SKINS = [0xf1c7a1, 0xd9a47a, 0x9a6a4a, 0xf6d6b8];
  const HAIRS = [0x2a1a10, 0x5a3a1a, 0x101010, 0xc89a4a, 0x8a8a8a];
  function makePerson(player) {
    const g = new THREE.Group();
    const skin = lam(player ? 0xf1c7a1 : pick(SKINS)), shirt = lam(player ? 0xffffff : pick(SHIRTS)), pants = lam(player ? 0x3a5a9a : pick(PANTS));
    const p = { g };
    p.legL = piv(g, -0.13, 0.75, 0); p.legR = piv(g, 0.13, 0.75, 0);
    for (const l of [p.legL, p.legR]) { cube(l, 0.22, 0.72, 0.24, pants, 0, -0.36, 0); cube(l, 0.24, 0.14, 0.3, lam(0x222222), 0, -0.7, 0.03); }
    p.body = piv(g, 0, 0.75, 0);
    cube(p.body, 0.52, 0.66, 0.3, shirt, 0, 0.33, 0);
    cube(p.body, 0.44, 0.44, 0.44, skin, 0, 0.9, 0);
    cube(p.body, 0.46, 0.14, 0.46, lam(player ? 0xe83a3a : pick(HAIRS)), 0, 1.08, -0.01);
    if (player) cube(p.body, 0.46, 0.06, 0.22, lam(0xe83a3a), 0, 1.04, 0.3);
    cube(p.body, 0.07, 0.07, 0.02, lam(0x161616), -0.1, 0.92, 0.225); cube(p.body, 0.07, 0.07, 0.02, lam(0x161616), 0.1, 0.92, 0.225);
    p.armL = piv(p.body, -0.34, 0.6, 0); p.armR = piv(p.body, 0.34, 0.6, 0);
    for (const a of [p.armL, p.armR]) { cube(a, 0.16, 0.5, 0.18, shirt, 0, -0.2, 0); cube(a, 0.15, 0.16, 0.17, skin, 0, -0.52, 0); }
    scene.add(g);
    return p;
  }
  function animPerson(p, dt, sp, air) {
    p.walk = (p.walk || 0) + dt * sp * 2.2;
    const s = Math.sin(p.walk) * Math.min(1, sp / 2.5) * 0.75;
    p.legL.rotation.x = air ? -0.5 : s; p.legR.rotation.x = air ? 0.4 : -s;
    p.armL.rotation.x = air ? -2.4 : -s; p.armR.rotation.x = air ? -2.4 : s;
    p.body.position.y = 0.75 + Math.abs(Math.sin(p.walk)) * 0.05 * Math.min(1, sp / 3);
  }
  // 歩道（区画のまわり）を歩く人
  function perimPos(cx, cz, s) {
    const L = 34, h = 17;
    s = ((s % (4 * L)) + 4 * L) % (4 * L);
    const k = Math.floor(s / L), u = s - k * L;
    if (k === 0) return [cx - h + u, cz - h, 0];
    if (k === 1) return [cx + h, cz - h + u, 1];
    if (k === 2) return [cx + h - u, cz + h, 2];
    return [cx - h, cz + h - u, 3];
  }
  function spawnPed(near) {
    let i, j;
    do { i = Math.floor(rnd(-NB, NB + 1)); j = Math.floor(rnd(-NB, NB + 1)); }
    while (near && (Math.hypot(i * BL - P.x, j * BL - P.z) > 130 || Math.hypot(i * BL - P.x, j * BL - P.z) < 50));
    const p = makePerson(false);
    Object.assign(p, { cx: i * BL, cz: j * BL, s: rnd(0, 136), dir: Math.random() < 0.5 ? 1 : -1, spd: rnd(1.3, 1.9), st: "walk", x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, h: 0, t: 0, spin: 0 });
    const [x, z] = perimPos(p.cx, p.cz, p.s);
    p.x = x; p.z = z;
    peds.push(p);
    return p;
  }
  function knockPed(p, vx, vz, byPlayer) {
    if (p.st === "fly" || p.st === "down") return;
    p.st = "fly";
    p.vx = vx * 1.1; p.vz = vz * 1.1; p.vy = 5 + Math.hypot(vx, vz) * 0.25;
    p.spin = rnd(6, 12) * (Math.random() < 0.5 ? -1 : 1);
    if (byPlayer) { addHeat(heat < 1 ? 1 : 0.6); sfx("crash"); shake(0.3); }
  }
  function updatePeds(dt) {
    for (const p of peds) {
      const dP = Math.hypot(p.x - P.x, p.z - P.z);
      if (dP > 170) { p.gone = true; scene.remove(p.g); continue; }
      if (p.st === "walk") {
        p.s += p.dir * p.spd * dt;
        const [x, z] = perimPos(p.cx, p.cz, p.s);
        const nx = x - p.x, nz = z - p.z;
        if (Math.hypot(nx, nz) > 0.001) p.h = Math.atan2(nx, nz);
        p.x = x; p.z = z;
        animPerson(p, dt, p.spd, false);
        // 速い車が近いと逃げる
        const car = P.car;
        if (car && Math.hypot(car.x - p.x, car.z - p.z) < 9 && carSpeed(car) > 12) { p.st = "flee"; p.t = 3; }
        if (heat >= 1 && dP < 14 && Math.random() < dt * 0.5) { p.st = "flee"; p.t = 4; }
      } else if (p.st === "flee" || p.st === "back") {
        let tx, tz;
        if (p.st === "flee") {
          const fx = p.x - (P.car ? P.car.x : P.x), fz = p.z - (P.car ? P.car.z : P.z), l = Math.hypot(fx, fz) || 1;
          tx = p.x + (fx / l) * 5; tz = p.z + (fz / l) * 5;
          p.t -= dt;
          if (p.t <= 0) p.st = "back";
        } else {
          // 歩道の近い所へ戻る
          const lx = clamp(p.x - p.cx, -17, 17), lz = clamp(p.z - p.cz, -17, 17);
          const ex = Math.abs(lx) > Math.abs(lz) ? Math.sign(lx) * 17 : lx, ez = Math.abs(lx) > Math.abs(lz) ? lz : Math.sign(lz) * 17;
          tx = p.cx + ex; tz = p.cz + ez;
          if (Math.hypot(tx - p.x, tz - p.z) < 0.5) {
            p.st = "walk";
            p.s = Math.abs(ez + 17) < 0.01 ? ex + 17 : Math.abs(ex - 17) < 0.01 ? 34 + ez + 17 : Math.abs(ez - 17) < 0.01 ? 68 + 17 - ex : 102 + 17 - ez;
          }
        }
        const dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz) || 1, sp = p.st === "flee" ? 4.6 : 1.8;
        p.x += (dx / l) * sp * dt; p.z += (dz / l) * sp * dt;
        p.h = Math.atan2(dx, dz);
        pushOut(p, 0.35);
        animPerson(p, dt, sp, false);
      } else if (p.st === "fly") {
        p.vy -= 22 * dt;
        p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
        const n = pushOut(p, 0.35);
        if (n) { p.vx *= -0.3; p.vz *= -0.3; }
        p.g.rotation.x += p.spin * dt;
        if (p.y <= 0 && p.vy < 0) { p.y = 0; p.st = "down"; p.t = 2.6; p.g.rotation.x = -Math.PI / 2; }
      } else if (p.st === "down") {
        p.vx *= Math.exp(-4 * dt); p.vz *= Math.exp(-4 * dt);
        p.x += p.vx * dt; p.z += p.vz * dt;
        pushOut(p, 0.35);
        p.t -= dt;
        if (p.t <= 0) { p.g.rotation.x = 0; p.st = "flee"; p.t = 4; }
      }
      p.g.position.set(p.x, p.y + groundH(p.x, p.z) + 0.2 * (p.st === "walk" ? 1 : 0), p.z);
      if (p.st !== "fly" && p.st !== "down") { p.g.rotation.set(0, p.h, 0); }
      else p.g.rotation.y = p.h;
    }
    peds = peds.filter((p) => !p.gone);
    while (peds.length < 34) spawnPed(true);
  }

  // ---------- 車 ----------
  const CAR_T = {
    sedan: { L: 4.4, W: 1.9, H: 0.75, cl: 2.3, ch: 0.62, cz: -0.25, max: 36, acc: 14, colors: [0xe8343f, 0x3a6ae8, 0xeeeeee, 0x2a2a30, 0x8a9aa8, 0x2a8a5a] },
    sport: { L: 4.3, W: 2.0, H: 0.55, cl: 1.8, ch: 0.48, cz: -0.3, max: 50, acc: 21, colors: [0xff8a1a, 0xffd21a, 0xe8343f, 0x1ac8ff, 0x8a3aff] },
    van: { L: 4.9, W: 2.0, H: 1.0, cl: 3.4, ch: 0.9, cz: -0.55, max: 29, acc: 10, colors: [0xeeeeee, 0x9ab0c8, 0x3a8a6a] },
    taxi: { L: 4.4, W: 1.9, H: 0.75, cl: 2.3, ch: 0.62, cz: -0.25, max: 38, acc: 15, colors: [0xffc81a] },
    police: { L: 4.6, W: 1.95, H: 0.75, cl: 2.3, ch: 0.62, cz: -0.25, max: 46, acc: 19, colors: [0xf4f4f4] },
    pickup: { L: 5.0, W: 2.0, H: 0.9, cl: 1.9, ch: 0.75, cz: 0.5, max: 33, acc: 13, colors: [0x6a8aa8, 0xa83a2a, 0x2a2a2a, 0xd8c8a0] },
  };
  let wheelGeo;
  function makeCar(type, color) {
    const T = CAR_T[type];
    const g = new THREE.Group();
    const paint = new THREE.MeshLambertMaterial({ color: color ?? pick(T.colors) });
    const dark = lam(0x1d1f26), glass = lam(0x1a2a40, { emissive: 0x050a14 });
    const wr = 0.42, by = wr + T.H / 2 - 0.05;
    cube(g, T.W, T.H, T.L, paint, 0, by, 0);
    cube(g, T.W + 0.04, 0.22, 0.3, dark, 0, wr, T.L / 2 - 0.1);
    cube(g, T.W + 0.04, 0.22, 0.3, dark, 0, wr, -T.L / 2 + 0.1);
    const cy = wr + T.H - 0.05 + T.ch / 2;
    cube(g, T.W * 0.84, T.ch, T.cl, glass, 0, cy, T.cz);
    cube(g, T.W * 0.86, 0.1, T.cl * 0.84, paint, 0, cy + T.ch / 2, T.cz - 0.05);
    if (type === "police") {
      cube(g, T.W + 0.01, T.H * 0.5, T.L * 0.5, lam(0x1a1a22), 0, by - 0.05, 0);
    }
    if (type === "pickup") { cube(g, T.W, 0.5, 0.12, paint, 0, by + 0.6, -T.L / 2 + 0.06); }
    const headM = new THREE.MeshLambertMaterial({ color: 0xfff6d0, emissive: 0xfff0c0, emissiveIntensity: 0.2 });
    const tailM = new THREE.MeshLambertMaterial({ color: 0xc81a1a, emissive: 0xff2020, emissiveIntensity: 0.3 });
    for (const s of [-1, 1]) {
      cube(g, 0.4, 0.18, 0.06, headM, s * (T.W / 2 - 0.32), by + 0.1, T.L / 2 + 0.01, false);
      cube(g, 0.4, 0.16, 0.06, tailM, s * (T.W / 2 - 0.3), by + 0.1, -T.L / 2 - 0.01, false);
    }
    let lights = null;
    if (type === "police") {
      const rM = new THREE.MeshLambertMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 0 });
      const bM = new THREE.MeshLambertMaterial({ color: 0x2040ff, emissive: 0x0030ff, emissiveIntensity: 0 });
      cube(g, 0.55, 0.16, 0.32, rM, -0.32, cy + T.ch / 2 + 0.12, T.cz, false);
      cube(g, 0.55, 0.16, 0.32, bM, 0.32, cy + T.ch / 2 + 0.12, T.cz, false);
      lights = [rM, bM];
    }
    if (type === "taxi") cube(g, 0.7, 0.24, 0.3, lam(0xffe07a, { emissive: 0x8a6a00 }), 0, cy + T.ch / 2 + 0.16, T.cz, false);
    const wheels = [], steer = [];
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const p = piv(g, sx * (T.W / 2 - 0.12), wr, sz * (T.L / 2 - 0.9));
      const w = new THREE.Mesh(wheelGeo, dark);
      w.rotation.z = Math.PI / 2;
      w.castShadow = true;
      const hub = new THREE.Mesh(geo(0.32, 0.2, 0.2), lam(0xbfc3cc));
      hub.position.x = sx * 0.08;
      p.add(w, hub);
      wheels.push(p);
      if (sz > 0) steer.push(p);
    }
    scene.add(g);
    const c = { type, T, g, paint, headM, tailM, lights, wheels, steer, x: 0, z: 0, y: 0, vy: 0, air: false, airT: 0, h: 0, vx: 0, vz: 0, steerA: 0, roll: 0, hp: 100, driver: null, ai: null, thr: 0, st: 0, hb: false, stuckT: 0, revT: 0, mass: type === "van" || type === "pickup" ? 1.4 : 1 };
    return c;
  }
  const carSpeed = (c) => Math.hypot(c.vx, c.vz);
  const fwdOf = (h) => [Math.sin(h), Math.cos(h)];
  function removeCar(c) {
    scene.remove(c.g);
    c.paint.dispose(); c.headM.dispose(); c.tailM.dispose();
    if (c.lights) c.lights.forEach((m) => m.dispose());
    c.gone = true;
  }
  // 車の動き（アーケード寄りの簡単な物理）
  function stepCar(c, dt) {
    const [fx, fz] = fwdOf(c.h), lx = Math.cos(c.h), lz = -Math.sin(c.h);
    let vf = c.vx * fx + c.vz * fz, vl = c.vx * lx + c.vz * lz;
    const dead = c.hp <= 0;
    if (!c.air) {
      const thr = dead ? 0 : c.thr;
      const max = c.T.max * (c.boost ? 1.15 : 1);
      if (thr > 0) {
        if (vf < -0.5) vf += 30 * thr * dt;
        else vf += c.T.acc * thr * Math.max(0, 1 - vf / max) * dt * (vf < 8 ? 1.3 : 1);
      } else if (thr < 0) {
        if (vf > 0.5) vf -= 32 * -thr * dt;
        else vf = Math.max(-12, vf - 9 * -thr * dt);
      } else vf *= Math.exp(-0.45 * dt);
      vf -= vf * Math.abs(vf) * 0.003 * dt;
      const off = Math.abs(c.x) > EDGE || Math.abs(c.z) > EDGE;
      if (off) vf *= Math.exp(-0.6 * dt);
      const grip = c.hb ? 1.4 : off ? 4 : 8.5;
      vl *= Math.exp(-grip * dt);
      if (c.hb) vf *= Math.exp(-0.5 * dt);
      const sp = Math.abs(vf);
      const maxSteer = lerp(0.6, 0.085, clamp(sp / 32, 0, 1));
      c.steerA = lerp(c.steerA, c.st * maxSteer, 1 - Math.exp(-8 * dt));
      let yaw = (vf / 2.7) * Math.tan(c.steerA);
      if (c.hb) yaw *= 1.8;
      yaw = clamp(yaw, -2.6, 2.6);
      c.h += yaw * dt;
      // ドリフト中は横すべりを足す
      if (c.hb && sp > 10) vl += -c.st * sp * 0.9 * dt;
      c.drift = Math.abs(vl) > 4 && sp > 10;
    }
    const [nfx, nfz] = fwdOf(c.h), nlx = Math.cos(c.h), nlz = -Math.sin(c.h);
    if (!c.air) { c.vx = nfx * vf + nlx * vl; c.vz = nfz * vf + nlz * vl; }
    const px = c.x, pz = c.z;
    c.x += c.vx * dt; c.z += c.vz * dt;
    // 坂・ジャンプ台
    const gh = groundH(c.x, c.z);
    if (c.air) {
      c.vy -= 24 * dt; c.y += c.vy * dt; c.airT += dt;
      if (c.y <= gh) {
        if (c.vy < -9) { shake(c === P.car ? 0.4 : 0); if (c === P.car) sfx("crash"); c.hp -= Math.max(0, -c.vy - 12) * 0.5; }
        c.y = gh; c.air = false; c.vy = 0;
        if (c === P.car) landStunt(c);
      }
    } else if (gh > c.y + 0.7) {
      c.x = px; c.z = pz; c.vx *= -0.2; c.vz *= -0.2;
    } else if (gh < c.y - 0.35) {
      c.air = true; c.airT = 0; c.vy = c.slopeV || 0; c.jumpFrom = rampAt(px, pz); c.jx = c.x; c.jz = c.z;
    } else {
      c.slopeV = (gh - c.y) / Math.max(dt, 0.001);
      c.y = gh;
    }
    // 建物との当たり（前・真ん中・後ろの円）
    let impact = 0;
    for (const k of [-0.33, 0, 0.33]) {
      const o = { x: c.x + nfx * c.T.L * k, z: c.z + nfz * c.T.L * k };
      const n = pushOut(o, c.T.W / 2 + 0.05, c.y);
      if (n) {
        c.x += o.x - (c.x + nfx * c.T.L * k); c.z += o.z - (c.z + nfz * c.T.L * k);
        const vn = c.vx * n.nx + c.vz * n.nz;
        if (vn < 0) { c.vx -= n.nx * vn * 1.35; c.vz -= n.nz * vn * 1.35; impact = Math.max(impact, -vn); c.h += angDiff(Math.atan2(c.vx, c.vz), c.h) * 0.08 * Math.sign(vf || 1); }
      }
    }
    if (impact > 6) crashFx(c, impact);
    // 見た目
    c.g.position.set(c.x, c.y, c.z);
    const pitch = c.air ? clamp(-c.vy * 0.03, -0.5, 0.5) : -Math.atan(c.slopeV ? c.slopeV / Math.max(4, Math.abs(vf)) : 0);
    c.roll = lerp(c.roll, clamp(-c.st * Math.abs(vf) * 0.006, -0.08, 0.08), 0.2);
    c.g.rotation.set(pitch, c.h, c.roll, "YXZ");
    const spin = vf * dt / 0.42;
    for (const w of c.wheels) w.children[0].rotation.x += spin;
    for (const w of c.steer) w.rotation.y = c.steerA;
    c.tailM.emissiveIntensity = c.thr < 0 && vf > 0.5 ? 2.5 : 0.3 + night * 0.9;
    c.headM.emissiveIntensity = 0.2 + night * 2.2;
    if (c.lights) { const on = Math.floor(now * 6) % 2 === 0, act = c.ai && c.ai.chase; c.lights[0].emissiveIntensity = act && on ? 3 : 0.1; c.lights[1].emissiveIntensity = act && !on ? 3 : 0.1; }
    if (dead && Math.random() < dt * 8) smoke(c.x + nfx * c.T.L * 0.4, c.y + 1.2, c.z + nfz * c.T.L * 0.4);
  }
  function crashFx(c, imp) {
    c.hp -= imp * 0.7;
    if (c === P.car) { shake(Math.min(0.7, imp * 0.03)); sfx("crash"); }
    sparks(c.x, c.y + 0.6, c.z);
  }
  function carsCollide() {
    const all = cars;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (Math.abs(a.x - b.x) > 7 || Math.abs(a.z - b.z) > 7 || Math.abs(a.y - b.y) > 1.6) continue;
        const [afx, afz] = fwdOf(a.h), [bfx, bfz] = fwdOf(b.h);
        for (const ka of [-0.3, 0.3]) for (const kb of [-0.3, 0.3]) {
          const ax = a.x + afx * a.T.L * ka, az = a.z + afz * a.T.L * ka, bx = b.x + bfx * b.T.L * kb, bz = b.z + bfz * b.T.L * kb;
          let dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
          const m = (a.T.W + b.T.W) / 2 * 1.02;
          if (d >= m || d < 1e-4) continue;
          dx /= d; dz /= d;
          const pen = m - d, wa = b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
          a.x -= dx * pen * wa; a.z -= dz * pen * wa; b.x += dx * pen * wb; b.z += dz * pen * wb;
          const rv = (b.vx - a.vx) * dx + (b.vz - a.vz) * dz;
          if (rv < 0) {
            const jj = (-1.4 * rv) / (1 / a.mass + 1 / b.mass);
            a.vx -= (jj / a.mass) * dx; a.vz -= (jj / a.mass) * dz; b.vx += (jj / b.mass) * dx; b.vz += (jj / b.mass) * dz;
            const imp = -rv;
            if (imp > 5) {
              const pc = a === P.car ? b : b === P.car ? a : null;
              if (pc || a.ai || b.ai) { crashFx(a, imp * 0.6); crashFx(b, imp * 0.6); }
              if (pc) {
                if (pc.type === "police" && pc.ai) addHeat(heat < 1 ? 1 : 0.5);
                if (pc.ai) { pc.ai.angry = 2; if (Math.random() < 0.5) sfx("horn"); }
              }
            }
          }
        }
      }
    }
  }

  // ---------- 交通（道路にそって走る AI） ----------
  const nodeNeighbors = (n) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [n.i + a, n.j + b]).filter(([i, j]) => i >= 0 && j >= 0 && i < NN && j < NN).map(([i, j]) => NODE(i, j));
  function laneTarget(ai, c, ahead) {
    const a = ai.a, b = ai.b;
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const lx = uz * LANE, lz = -ux * LANE; // 左側通行
    const t = clamp((c.x - a.x - lx) * ux + (c.z - a.z - lz) * uz, 0, L);
    return { t, L, ux, uz, px: a.x + lx + ux * (t + ahead), pz: a.z + lz + uz * (t + ahead), off: Math.abs((c.x - a.x - lx) * -uz + (c.z - a.z - lz) * ux) };
  }
  function nextNode(ai, toward) {
    const opts = nodeNeighbors(ai.b).filter((n) => !(n.i === ai.a.i && n.j === ai.a.j));
    if (toward) opts.sort((p, q) => Math.hypot(p.x - toward.x, p.z - toward.z) - Math.hypot(q.x - toward.x, q.z - toward.z));
    const n = toward ? opts[0] : pick(opts);
    ai.a = ai.b; ai.b = n;
  }
  function driveAI(c, dt) {
    const ai = c.ai;
    const chase = ai.chase && heat >= 1;
    const tgt = P.car || P;
    let lt = laneTarget(ai, c, chase ? 9 : 7);
    if (lt.t > lt.L - 6.5) { nextNode(ai, chase ? tgt : null); lt = laneTarget(ai, c, chase ? 9 : 7); }
    let tx = lt.px, tz = lt.pz;
    const dP = Math.hypot(tgt.x - c.x, tgt.z - c.z);
    if (chase && dP < 32) { tx = tgt.x; tz = tgt.z; }
    const want = Math.atan2(tx - c.x, tz - c.z), da = angDiff(want, c.h);
    let target = chase ? (dP < 10 ? 14 : 34) : Math.abs(da) > 0.35 ? 7 : 13;
    // 前に何かあれば止まる
    const [fx, fz] = fwdOf(c.h);
    const blockers = cars.concat(peds.filter((p) => p.st !== "down"), P.car ? [] : [P]);
    for (const o of blockers) {
      if (o === c) continue;
      if (chase && (o === P || o === P.car)) continue;
      const ox = o.x - c.x, oz = o.z - c.z, f = ox * fx + oz * fz;
      if (f < 0.5 || f > 14) continue;
      if (Math.abs(ox * fz - oz * fx) > 2.1) continue;
      target = Math.min(target, Math.max(0, (f - (o.T ? o.T.L / 2 + c.T.L / 2 + 1 : 3)) * 1.3));
      if (o === P.car && f < 9 && Math.random() < dt * 0.3) sfx("horn");
    }
    if (ai.angry > 0) { ai.angry -= dt; target = 0; }
    const sp = c.vx * fx + c.vz * fz;
    if (c.revT > 0) { c.revT -= dt; c.thr = -1; c.st = -Math.sign(da); }
    else {
      c.thr = sp < target - 1 ? 1 : sp > target + 1 ? -0.7 : 0;
      c.st = clamp(da * 2.2, -1, 1);
      if (sp < 0.6 && target > 3) { c.stuckT += dt; if (c.stuckT > 2.5) { c.revT = 1.2; c.stuckT = 0; } } else c.stuckT = 0;
    }
    c.hb = false;
  }
  function roadSpot(minD, maxD) {
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(rnd(0, NN)), j = Math.floor(rnd(0, NN));
      const a = NODE(i, j), nb = pick(nodeNeighbors(a));
      const t = rnd(10, 38), ux = Math.sign(nb.x - a.x), uz = Math.sign(nb.z - a.z);
      const x = a.x + ux * t + uz * LANE, z = a.z + uz * t - ux * LANE;
      const d = Math.hypot(x - P.x, z - P.z);
      if (d < minD || d > maxD) continue;
      if (cars.some((c) => Math.hypot(c.x - x, c.z - z) < 8)) continue;
      return { a, b: nb, x, z, h: Math.atan2(ux, uz) };
    }
    return null;
  }
  function spawnTraffic(minD, maxD, type) {
    const s = roadSpot(minD, maxD);
    if (!s) return null;
    const c = makeCar(type || pick(["sedan", "sedan", "sedan", "taxi", "van", "sport", "pickup"]));
    c.x = s.x; c.z = s.z; c.h = s.h;
    c.ai = { a: s.a, b: s.b };
    c.driver = "ai";
    const [fx, fz] = fwdOf(c.h);
    c.vx = fx * 10; c.vz = fz * 10;
    cars.push(c);
    return c;
  }
  function spawnParked() {
    for (let p = 0; p < 6; p++) { const c = makeCar(pick(["sedan", "sport", "van", "pickup", "sport"])); c.x = -BL - 10 + p * 4; c.z = -2 * BL - 6; c.h = 0; cars.push(c); }
    for (let p = 0; p < 5; p++) { const c = makeCar(pick(["sedan", "sport", "taxi"])); c.x = -3 * BL - 10 + p * 4; c.z = 2 * BL - 6; c.h = Math.PI; cars.push(c); }
    const sp = makeCar("sport", 0xff3a8a); sp.x = 8; sp.z = 20; sp.h = Math.PI / 2; cars.push(sp);
  }

  // ---------- 手配度と警察 ----------
  function addHeat(n) {
    const before = Math.floor(heat);
    heat = Math.min(5.99, heat + n);
    evade = 0;
    if (Math.floor(heat) > before) { sfx("siren"); flashStars(); }
  }
  function flashStars() { starsEl.classList.remove("up"); void starsEl.offsetWidth; starsEl.classList.add("up"); }
  let sirenT = 0;
  function updatePolice(dt) {
    const stars = Math.floor(heat);
    const want = [0, 2, 3, 4, 6, 7][stars];
    police = police.filter((c) => !c.gone && c.ai);
    if (police.length < want && Math.random() < dt * 1.5) {
      const c = spawnTraffic(70, 130, "police");
      if (c) { c.ai.chase = true; police.push(c); }
    }
    let near = 999;
    for (const c of police) { c.ai.chase = stars >= 1; near = Math.min(near, Math.hypot(c.x - P.x, c.z - P.z)); }
    if (stars >= 1) {
      if (near > 60) { evade += dt; if (evade > 10) { heat = Math.max(0, Math.floor(heat) - 1); evade = 0; if (heat < 1) { banner("逃げ切った！", "clear", 1500); sfx("good"); } } }
      else evade = 0;
      // つかまる
      const me = P.car || P, slow = P.car ? carSpeed(P.car) < 2.5 : true;
      const close = police.some((c) => Math.hypot(c.x - me.x, c.z - me.z) < (P.car ? 5.5 : 4.5) && carSpeed(c) < 6);
      if (close && slow) { bustT += dt; if (bustT > 2.2) busted(); } else bustT = Math.max(0, bustT - dt);
      sirenT -= dt;
      if (near < 50 && sirenT <= 0) { sirenT = 0.55; sfx("siren"); }
    } else { bustT = 0; evade = 0; }
    starsEl.innerHTML = [0, 1, 2, 3, 4].map((i) => `<i class="${i < stars ? "on" : ""}">★</i>`).join("");
    starsEl.classList.toggle("evade", stars >= 1 && evade > 0);
  }
  function busted() {
    const lose = Math.min(CS.money, Math.max(50, Math.floor(CS.money * 0.1)));
    CS.money -= lose;
    failJob("つかまってしまった");
    respawn(2 * BL, BL + 20, `<small>逮捕</small>つかまった… -¥${lose}`);
  }
  function wasted() {
    const lose = Math.min(CS.money, Math.max(50, Math.floor(CS.money * 0.1)));
    CS.money -= lose;
    failJob("やられてしまった");
    respawn(-2 * BL, -BL + 20, `<small>病院</small>やられた… -¥${lose}`);
  }
  function respawn(x, z, msg) {
    heat = 0; bustT = 0; evade = 0;
    for (const c of police) { c.ai.chase = false; }
    if (P.car) exitCar(true);
    P.x = x; P.z = z; P.y = 0; P.vy = 0; P.hp = 100; P.down = 0;
    camYaw = Math.PI;
    banner(msg, "boss", 2400);
    sfx("bad");
    J.save();
  }

  // ---------- 主人公 ----------
  let me = null;
  function nearestCar(maxD) {
    let best = null, bd = maxD;
    for (const c of cars) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd && c.y < 1.5) { bd = d; best = c; } }
    return best;
  }
  function enterCar(c) {
    if (c.driver === "ai") {
      const p = spawnPed(false);
      p.x = c.x + Math.cos(c.h) * 1.8; p.z = c.z - Math.sin(c.h) * 1.8; p.st = "flee"; p.t = 5;
      p.cx = Math.round(p.x / BL) * BL; p.cz = Math.round(p.z / BL) * BL;
      const seen = police.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 45);
      if (c.type !== "police" && seen) addHeat(1);
    }
    if (c.type === "police") { police = police.filter((q) => q !== c); addHeat(heat < 2 ? 2 - heat : 0.5); }
    c.ai = null;
    c.driver = "player";
    P.car = c;
    me.g.visible = false;
    camYaw = c.h + Math.PI;
    sfx("pop");
    engine(true);
  }
  function exitCar(force) {
    const c = P.car;
    if (!c) return;
    if (!force && carSpeed(c) > 6) return;
    const lx = Math.cos(c.h), lz = -Math.sin(c.h);
    let ok = false;
    for (const s of [1, -1]) {
      const o = { x: c.x + lx * s * 1.9, z: c.z + lz * s * 1.9 };
      if (!pushOut({ ...o }, 0.4)) { P.x = o.x; P.z = o.z; ok = true; break; }
    }
    if (!ok) { P.x = c.x; P.z = c.z; }
    P.y = c.y; P.h = c.h;
    c.driver = null; c.thr = 0; c.st = 0; c.hb = false;
    P.car = null;
    me.g.visible = true;
    sfx("pop");
    engine(false);
  }
  function updateFoot(dt) {
    P.hurtT -= dt;
    if (P.hurtT < -5 && P.hp < 100) P.hp = Math.min(100, P.hp + dt * 4);
    if (P.down > 0) {
      P.down -= dt;
      P.x += P.kx * dt; P.z += P.kz * dt; P.kx *= Math.exp(-3 * dt); P.kz *= Math.exp(-3 * dt);
      pushOut(P, 0.4);
      me.g.rotation.set(-Math.PI / 2 * Math.min(1, (1.4 - P.down) * 4 + 0.6), P.h, 0, "YXZ");
      me.g.position.set(P.x, P.y + groundH(P.x, P.z) + 0.25, P.z);
      return;
    }
    let ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + stick.x, iz = (keys.up ? 1 : 0) - (keys.down ? 1 : 0) + stick.y;
    const il = Math.hypot(ix, iz);
    if (il > 1) { ix /= il; iz /= il; }
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = -fz, rz = fx;
    const mx = fx * iz + rx * ix, mz = fz * iz + rz * ix;
    const run = keys.run || (stick.on && Math.hypot(stick.x, stick.y) > 0.9);
    const sp = (run ? 7.5 : 4) * Math.min(1, Math.hypot(mx, mz));
    P.spd = sp;
    if (sp > 0.1) {
      P.h += angDiff(Math.atan2(mx, mz), P.h) * Math.min(1, dt * 12);
      P.x += mx / Math.max(1, Math.hypot(mx, mz)) * (run ? 7.5 : 4) * dt;
      P.z += mz / Math.max(1, Math.hypot(mx, mz)) * (run ? 7.5 : 4) * dt;
    }
    const gh = groundH(P.x, P.z);
    if (P.air) {
      P.vy -= 22 * dt; P.y += P.vy * dt;
      if (P.y <= gh) { P.y = gh; P.air = false; }
    } else if (gh > P.y + 0.6) { P.x -= mx * dt * 7.5; P.z -= mz * dt * 7.5; }
    else if (gh < P.y - 0.4) { P.air = true; P.vy = 0; }
    else P.y = gh;
    pushOut(P, 0.4, P.y);
    animPerson(me, dt, P.air ? 0 : sp, P.air);
    me.g.rotation.set(0, P.h, 0);
    me.g.position.set(P.x, P.y + 0.2, P.z);
    // 車にひかれる
    for (const c of cars) {
      if (c === P.car) continue;
      const v = carSpeed(c);
      if (v < 6 || Math.abs(c.y - P.y) > 1.5) continue;
      if (Math.hypot(c.x - P.x, c.z - P.z) < c.T.W / 2 + 0.6) {
        P.hp -= v * 1.6; P.hurtT = 0; P.down = 1.4; P.kx = c.vx * 0.8; P.kz = c.vz * 0.8;
        shake(0.5); sfx("hurt");
        if (P.hp <= 0) { wasted(); return; }
      }
    }
  }
  function jumpPress() {
    if (state !== "play") return;
    if (P.car) return;
    if (!P.air && P.down <= 0) { P.air = true; P.vy = 8; sfx("jump"); }
  }
  function enterPress() {
    if (state !== "play") return;
    if (P.car) { exitCar(false); return; }
    if (P.down > 0) return;
    const c = nearestCar(3.6);
    if (c) enterCar(c);
  }
  function updateDrive(dt) {
    const c = P.car;
    let thr = (keys.up ? 1 : 0) - (keys.down ? 1 : 0), st = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    if (stick.on) { thr = clamp(stick.y * 1.4, -1, 1); st = clamp(-stick.x * 1.3, -1, 1); }
    c.thr = thr; c.st = st; c.hb = !!keys.jump;
    P.x = c.x; P.z = c.z; P.y = c.y;
    // 人をはねる
    const v = carSpeed(c);
    for (const p of peds) {
      if (p.st === "fly" || p.st === "down") continue;
      if (Math.hypot(p.x - c.x, p.z - c.z) < c.T.W / 2 + 0.45 && Math.abs(p.y - c.y) < 1.5) {
        if (v > 4) knockPed(p, c.vx, c.vz, true);
        else { const dx = p.x - c.x, dz = p.z - c.z, l = Math.hypot(dx, dz) || 1; p.x += (dx / l) * 0.3; p.z += (dz / l) * 0.3; }
      }
    }
    if (c.drift) { driftT += dt; if (Math.random() < dt * 20) smoke(c.x - Math.sin(c.h) * 2, 0.3, c.z - Math.cos(c.h) * 2, 0x9a9aa0); } else if (driftT > 0) { if (driftT > 2) reward(Math.floor(driftT * 10), `ドリフト ${driftT.toFixed(1)}秒`, true); driftT = 0; }
    engineSet(Math.abs(c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h)), c.thr);
  }
  let driftT = 0;
  function landStunt(c) {
    if (c.jumpFrom < 0 || c.airT < 1.0) return;
    const dist = Math.hypot(c.x - c.jx, c.z - c.jz);
    const i = c.jumpFrom;
    c.jumpFrom = -1;
    const first = !CS.stunts.includes(i);
    if (first) { CS.stunts.push(i); J.addCoins(30, "ブロックシティ スタント"); }
    reward(Math.round(dist * 4 + c.airT * 40) + (first ? 300 : 0), `スタントジャンプ ${dist.toFixed(0)}m${first ? "（はじめて）" : ""}`, false);
    banner(`<small>STUNT</small>${dist.toFixed(0)}m`, "gold", 1500);
  }

  // ---------- お金・依頼 ----------
  function reward(n, why, quiet) {
    CS.money += n;
    if (!quiet) sfx("coin");
    moneyPop(`+¥${n}`, why);
    J.save();
    updateOuter();
  }
  let popT = 0;
  function moneyPop(a, b) {
    const el = document.createElement("div");
    el.className = "ct-pop";
    el.innerHTML = `<b>${a}</b><span>${b}</span>`;
    hud.append(el);
    setTimeout(() => el.remove(), 2200);
    void popT;
  }
  function startJob(m) {
    if (job) return;
    if (m.type === "paint") {
      if (!P.car) { prompt("ペンキ屋は車で入ろう"); return; }
      if (heat < 1) { prompt("手配されていないときは用がない"); return; }
      const cost = Math.min(CS.money, 100);
      CS.money -= cost;
      heat = 0;
      P.car.paint.color.setHex(pick([0xe8343f, 0x3a6ae8, 0x2a8a5a, 0xffd21a, 0x8a3aff, 0x111111, 0xff8a1a]));
      for (const c of police) c.ai.chase = false;
      banner(`<small>ペンキ屋</small>色を変えて手配が消えた（-¥${cost}）`, "clear", 2200);
      sfx("good");
      m.cool = 6;
      return;
    }
    if ((m.type === "race" || m.type === "deliver") && !P.car) { prompt("車に乗ってから来よう"); return; }
    if (m.type === "deliver") {
      let d;
      for (let k = 0; k < 40; k++) {
        const i = Math.floor(rnd(-NB, NB + 1)), j = Math.floor(rnd(-NB, NB + 1)), s = rnd(0, 136);
        const [x, z] = perimPos(i * BL, j * BL, s);
        const L = Math.hypot(x - P.x, z - P.z);
        if (L > 110 && L < 260) { d = { x, z, L }; break; }
      }
      if (!d) return;
      job = { type: "deliver", name: "配達", dest: d, time: d.L / 10 + 22, pay: Math.round(d.L * 1.4) };
      job.obj = beacon(markerCol.dest, 2.2);
      job.obj.position.set(d.x, 0, d.z);
      banner("<small>依頼</small>配達", "gold", 1600);
    } else if (m.type === "race") {
      const start = { i: clamp(Math.round((P.x - ROADS[0]) / BL), 0, NN - 1), j: clamp(Math.round((P.z - ROADS[0]) / BL), 0, NN - 1) };
      let a = NODE(start.i, start.j), prev = null;
      const pts = [];
      for (let k = 0; k < 8; k++) {
        const opts = nodeNeighbors(a).filter((n) => !prev || !(n.i === prev.i && n.j === prev.j));
        const n = pick(opts);
        prev = a; a = n;
        if (Math.random() < 0.5 && k < 7) { const n2 = nodeNeighbors(a).find((q) => q.x - a.x === a.x - prev.x && q.z - a.z === a.z - prev.z); if (n2) { prev = a; a = n2; } }
        pts.push({ x: a.x, z: a.z });
      }
      let L = Math.hypot(pts[0].x - P.x, pts[0].z - P.z);
      for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
      job = { type: "race", name: "レース", pts, k: 0, time: L / 17 + 12, pay: 400 };
      job.obj = beacon(markerCol.check, 4);
      job.obj.position.set(pts[0].x, 0, pts[0].z);
      banner("<small>依頼</small>レース", "gold", 1600);
    } else if (m.type === "escape") {
      job = { type: "escape", name: "逃走", time: 120, pay: 600 };
      heat = Math.max(heat, 3);
      flashStars();
      banner("<small>依頼</small>★3 から逃げ切れ", "boss", 1800);
    }
    job.marker = m;
    m.cool = 4;
    sfx("level");
  }
  function failJob(why) {
    if (!job) return;
    if (job.obj) scene.remove(job.obj);
    banner(`<small>${job.name}</small>失敗… ${why}`, "boss", 2000);
    job = null;
  }
  function doneJob(extra = 0) {
    const pay = job.pay + extra;
    if (job.obj) scene.remove(job.obj);
    CS.jobs++;
    banner(`<small>${job.name}</small>成功！ +¥${pay}`, "clear", 2200);
    reward(pay, `${job.name}の報酬`, false);
    J.addCoins(Math.max(10, Math.round(pay / 10)), `ブロックシティ ${job.name}`);
    J.setBest("cityJobs", CS.jobs);
    sfx("rare");
    job = null;
  }
  function updateJob(dt) {
    for (const m of MARKERS) {
      m.cool = Math.max(0, (m.cool || 0) - dt);
      m.obj.visible = !job;
      if (!job && m.cool <= 0 && Math.hypot(m.x - P.x, m.z - P.z) < (P.car ? 3.5 : 2.2)) startJob(m);
    }
    if (!job) { jobEl.hidden = true; return; }
    job.time -= dt;
    const me2 = P.car || P;
    let txt = "";
    if (job.type === "deliver") {
      const d = Math.hypot(job.dest.x - me2.x, job.dest.z - me2.z);
      txt = `青い柱まで届けよう · のこり ${Math.round(d)}m`;
      if (d < 4 && P.car) doneJob(Math.round(job.time * 6));
    } else if (job.type === "race") {
      const p = job.pts[job.k], d = Math.hypot(p.x - me2.x, p.z - me2.z);
      txt = `チェックポイント ${job.k + 1} / ${job.pts.length}`;
      if (d < 6.5) {
        job.k++;
        sfx("perfect");
        if (job.k >= job.pts.length) { doneJob(Math.round(job.time * 10)); return; }
        job.obj.position.set(job.pts[job.k].x, 0, job.pts[job.k].z);
        job.time += 2;
      }
    } else if (job.type === "escape") {
      txt = "★ をすべて消そう（逃げ切る・ペンキ屋）";
      if (heat < 1) { doneJob(Math.round(job.time * 3)); return; }
    }
    if (job && job.time <= 0) { failJob("時間切れ"); return; }
    if (job) {
      jobEl.hidden = false;
      jobEl.innerHTML = `<b>${job.name}</b><span>${txt}</span><em class="${job.time < 10 ? "low" : ""}">${Math.max(0, Math.ceil(job.time))}</em>`;
    }
  }
  function updateCoins(dt) {
    const o = D;
    COINS.forEach((c, i) => {
      const got = CS.found.includes(i);
      o.position.set(c.x, got ? -50 : 1.2 + Math.sin(now * 2 + i) * 0.2, c.z);
      o.rotation.set(Math.PI / 2, 0, now * 2 + i);
      o.scale.setScalar(1);
      o.updateMatrix();
      coinMesh.setMatrixAt(i, o.matrix);
      if (!got && Math.hypot(c.x - P.x, c.z - P.z) < (P.car ? 2.6 : 1.4) && Math.abs(P.y - 0) < 3) {
        CS.found.push(i);
        J.addCoins(20, "ブロックシティ 隠しコイン");
        reward(50, `隠しコイン ${CS.found.length} / ${COINS.length}`, true);
        banner(`<small>隠しコイン</small>${CS.found.length} / ${COINS.length}`, "gold", 1500);
        sfx("rare");
        J.setBest("cityFound", CS.found.length);
      }
    });
    coinMesh.instanceMatrix.needsUpdate = true;
    void dt;
  }

  // ---------- 効果（煙・火花） ----------
  const fx = [];
  let fxGeo;
  function smoke(x, y, z, color = 0x6a6a70) {
    if (fx.length > 160) return;
    const m = new THREE.Mesh(fxGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false }));
    m.position.set(x, y, z);
    scene.add(m);
    fx.push({ m, t: 0, dur: 1.2, vy: 1.6, s0: 0.5, s1: 1.8 });
  }
  function sparks(x, y, z) {
    for (let i = 0; i < 6; i++) {
      if (fx.length > 160) return;
      const m = new THREE.Mesh(fxGeo, new THREE.MeshBasicMaterial({ color: 0xffc04a, toneMapped: false }));
      m.position.set(x + rnd(-1, 1), y, z + rnd(-1, 1));
      scene.add(m);
      fx.push({ m, t: 0, dur: 0.4, vx: rnd(-5, 5), vy: rnd(2, 6), vz: rnd(-5, 5), s0: 0.15, s1: 0.05 });
    }
  }
  function updateFx(dt) {
    for (const f of fx) {
      f.t += dt;
      const k = f.t / f.dur;
      f.m.position.x += (f.vx || 0) * dt; f.m.position.y += f.vy * dt; f.m.position.z += (f.vz || 0) * dt;
      if (f.vx) f.vy -= 15 * dt;
      f.m.scale.setScalar(lerp(f.s0, f.s1, k));
      if (f.m.material.transparent) f.m.material.opacity = 0.5 * (1 - k);
      if (k >= 1) { scene.remove(f.m); f.m.material.dispose(); }
    }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t >= fx[i].dur) fx.splice(i, 1);
  }
  function shake(a) { shakeA = Math.max(shakeA, a); }

  // ---------- エンジン音 ----------
  let ac = null, eng = null;
  function engine(on) {
    if (S.mute) return;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; } }
    if (ac.state === "suspended") ac.resume();
    if (on && !eng) {
      const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = "sawtooth"; o2.type = "square"; o2.detune.value = -1200;
      f.type = "lowpass"; f.frequency.value = 600;
      g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g).connect(ac.destination);
      o.start(); o2.start();
      eng = { o, o2, f, g };
    }
    if (eng) eng.g.gain.setTargetAtTime(on ? 0.035 : 0, ac.currentTime, 0.1);
  }
  function engineSet(sp, thr) {
    if (!eng || !ac) return;
    const gear = sp < 12 ? sp / 12 : sp < 26 ? (sp - 12) / 14 : (sp - 26) / 26;
    const f = 45 + gear * 70 + Math.abs(thr) * 12;
    eng.o.frequency.setTargetAtTime(f, ac.currentTime, 0.05);
    eng.o2.frequency.setTargetAtTime(f, ac.currentTime, 0.05);
    eng.f.frequency.setTargetAtTime(400 + Math.abs(thr) * 900, ac.currentTime, 0.08);
  }

  // ---------- 昼と夜 ----------
  let night = 0;
  const SKY_DAY = 0x8ec2ff, SKY_SET = 0xff9a6a, SKY_NIGHT = 0x0b1230;
  let skyC, tmpC;
  function updateSky(dt) {
    dayT = (dayT + dt / 420) % 1;
    const a = dayT * TAU, el = Math.sin(a);
    night = clamp((0.12 - el) / 0.3, 0, 1);
    const sunset = clamp(1 - Math.abs(el) / 0.3, 0, 1);
    skyC.setHex(SKY_DAY).lerp(tmpC.setHex(SKY_NIGHT), night);
    skyC.lerp(tmpC.setHex(SKY_SET), sunset * 0.6 * (1 - night * 0.6));
    scene.background.copy(skyC);
    scene.fog.color.copy(skyC);
    const tgt = P.car || P;
    sun.position.set(tgt.x + Math.cos(a) * 60, Math.max(8, el * 80), tgt.z + 30);
    sun.target.position.set(tgt.x, 0, tgt.z);
    sun.intensity = Math.max(0, el + 0.05) * 3.2;
    sun.color.setHex(0xffffff).lerp(tmpC.setHex(0xffa060), sunset * 0.8);
    moonL.intensity = night * 0.6;
    hemi.intensity = 0.45 + Math.max(0, el) * 1.0;
    hemi.color.setHex(0xb8d0ff).lerp(tmpC.setHex(0x6a7ab8), night);
    stars.material.opacity = night;
    for (const m of winMats) m.emissiveIntensity = night * (m.map ? 1.1 : 2.5);
    const hh = Math.floor((dayT * 24 + 6) % 24), mm = Math.floor((dayT * 24 * 60) % 60);
    clockEl.textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  // ---------- ミニマップ ----------
  let mapImg = null;
  const MS = 1.4; // 1 m = 1.4 px（下絵）
  function buildMapImage() {
    const W = Math.ceil((LIMIT + 10) * 2 * MS);
    const c = document.createElement("canvas");
    c.width = c.height = W;
    const x = c.getContext("2d");
    const P2 = (v) => (v + LIMIT + 10) * MS;
    x.fillStyle = "#1f5a85"; x.fillRect(0, 0, W, W);
    x.fillStyle = "#c9b886"; x.fillRect(P2(-LIMIT), P2(-LIMIT), LIMIT * 2 * MS, LIMIT * 2 * MS);
    x.fillStyle = "#3a3d46"; x.fillRect(P2(-EDGE), P2(-EDGE), EDGE * 2 * MS, EDGE * 2 * MS);
    for (let i = -NB; i <= NB; i++) for (let j = -NB; j <= NB; j++) {
      const k = lotKind[i + "," + j];
      x.fillStyle = k === "park" || k === "plaza" || k === "stunt" ? "#4a8a3e" : "#8a8d96";
      x.fillRect(P2(i * BL - 18), P2(j * BL - 18), 36 * MS, 36 * MS);
    }
    x.fillStyle = "#5c606b";
    for (const L of colliders.values()) for (const b of L) if (b.h > 2) x.fillRect(P2(b.x0), P2(b.z0), (b.x1 - b.x0) * MS, (b.z1 - b.z0) * MS);
    x.fillStyle = "#e8a040";
    for (const r of RAMPS) { x.beginPath(); x.arc(P2(r.x + Math.sin(r.ang) * r.len / 2), P2(r.z + Math.cos(r.ang) * r.len / 2), 3, 0, TAU); x.fill(); }
    mapImg = c;
  }
  function drawMap() {
    const W = mapCv.width, R2 = W / 2, sc = 1.6; // 表示: 1 m = 1.6 * 2 px 相当（大きいキャンバスを縮小表示）
    const tgt = P.car || P;
    mctx.save();
    mctx.clearRect(0, 0, W, W);
    mctx.beginPath(); mctx.arc(R2, R2, R2 - 2, 0, TAU); mctx.clip();
    mctx.fillStyle = "#1f5a85"; mctx.fillRect(0, 0, W, W);
    mctx.translate(R2, R2);
    mctx.rotate(camYaw);
    const k = sc / MS;
    mctx.scale(k, k);
    mctx.drawImage(mapImg, -(tgt.x + LIMIT + 10) * MS, -(tgt.z + LIMIT + 10) * MS);
    mctx.restore();
    const toMap = (x, z, clampR) => {
      const dx = (x - tgt.x) * sc, dz = (z - tgt.z) * sc;
      const c = Math.cos(camYaw), s = Math.sin(camYaw);
      let mx = dx * c - dz * s, my = dx * s + dz * c;
      const l = Math.hypot(mx, my);
      if (clampR && l > R2 - 12) { mx *= (R2 - 12) / l; my *= (R2 - 12) / l; }
      return [R2 + mx, R2 + my, l];
    };
    const dot = (x, z, col, r = 6, clampIt = false) => {
      const [mx, my, l] = toMap(x, z, clampIt);
      if (!clampIt && l > R2) return;
      mctx.fillStyle = col; mctx.beginPath(); mctx.arc(mx, my, r, 0, TAU); mctx.fill();
      mctx.strokeStyle = "#000"; mctx.lineWidth = 2; mctx.stroke();
    };
    if (!job) for (const m of MARKERS) dot(m.x, m.z, "#" + markerCol[m.type].toString(16).padStart(6, "0"), 7, true);
    if (job && job.type === "deliver") dot(job.dest.x, job.dest.z, "#4ab0ff", 9, true);
    if (job && job.type === "race") dot(job.pts[job.k].x, job.pts[job.k].z, "#c08aff", 9, true);
    const blink = Math.floor(now * 4) % 2;
    for (const c of police) if (c.ai && c.ai.chase) dot(c.x, c.z, blink ? "#ff3a3a" : "#3a6aff", 6);
    // 自分
    mctx.save();
    mctx.translate(R2, R2);
    const h = P.car ? P.car.h : P.h;
    mctx.rotate(Math.PI - h + camYaw);
    mctx.fillStyle = "#fff"; mctx.strokeStyle = "#000"; mctx.lineWidth = 2;
    mctx.beginPath(); mctx.moveTo(0, -12); mctx.lineTo(9, 9); mctx.lineTo(0, 4); mctx.lineTo(-9, 9); mctx.closePath(); mctx.fill(); mctx.stroke();
    mctx.restore();
    mctx.strokeStyle = "rgba(255,255,255,.6)"; mctx.lineWidth = 4; mctx.beginPath(); mctx.arc(R2, R2, R2 - 2, 0, TAU); mctx.stroke();
  }

  // ---------- 表示 ----------
  let bannerT = 0;
  function banner(html, cls = "", ms = 1600) {
    bannerEl.className = "ar-banner ct-banner " + cls;
    bannerEl.innerHTML = html;
    void bannerEl.offsetWidth;
    bannerEl.classList.add("show");
    clearTimeout(bannerT);
    bannerT = setTimeout(() => bannerEl.classList.remove("show"), ms);
  }
  let promptT = 0;
  function prompt(t) { promptEl.textContent = t; promptEl.hidden = false; promptT = 2; }
  function updateOuter() {
    $("#money").textContent = "¥" + G.fmt(CS.money);
    $("#found").textContent = `${CS.found.length} / ${COINS.length || 30}`;
  }
  function updateHud(dt) {
    moneyEl.textContent = "¥" + G.fmt(CS.money);
    hpEl.style.width = Math.max(0, P.hp) + "%";
    hpEl.parentNode.hidden = !!P.car;
    if (P.car) {
      const c = P.car, v = Math.abs(c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h));
      speedEl.hidden = false;
      $("b", speedEl).textContent = Math.round(v * 3.6);
      $("i", speedEl).style.width = Math.max(0, c.hp) + "%";
    } else speedEl.hidden = true;
    promptT -= dt;
    if (promptT <= 0) {
      let t = "";
      if (!P.car && P.down <= 0) { const c = nearestCar(3.6); if (c) t = G.touch ? "「乗る」で車に乗る" : "F で車に乗る"; }
      else if (P.car && carSpeed(P.car) < 6) t = G.touch ? "「降りる」で降りる" : "F で降りる";
      promptEl.textContent = t;
      promptEl.hidden = !t;
    }
    const eb = $('[data-b="enter"]', box), jb = $('[data-b="jump"]', box);
    if (eb) { eb.textContent = P.car ? "降りる" : "乗る"; jb.textContent = P.car ? "ドリフト" : "ジャンプ"; }
  }

  // ---------- カメラ ----------
  function updateCam(dt) {
    const tgt = P.car || P;
    dragT -= dt;
    if (P.car && dragT <= 0) {
      const v = carSpeed(P.car);
      const want = (v > 2 && (P.car.vx * Math.sin(P.car.h) + P.car.vz * Math.cos(P.car.h)) < -1 ? P.car.h : P.car.h + Math.PI);
      camYaw += angDiff(want, camYaw) * Math.min(1, dt * (v > 1 ? 3 : 0.8));
    } else if (!P.car && dragT <= 0 && P.spd > 0.5 && (keys.up || stick.y > 0.3)) {
      camYaw += angDiff(P.h + Math.PI, camYaw) * Math.min(1, dt * 1.2);
    }
    const dist = P.car ? 9 + Math.min(5, carSpeed(P.car) * 0.1) : 6.5;
    const pitch = P.car ? 0.26 : camPitch;
    camDist = lerp(camDist, dist, 1 - Math.exp(-4 * dt));
    const ty = tgt.y + (P.car ? 1.6 : 1.7);
    let cx = tgt.x + Math.sin(camYaw) * Math.cos(pitch) * camDist, cz = tgt.z + Math.cos(camYaw) * Math.cos(pitch) * camDist, cy = ty + Math.sin(pitch) * camDist;
    // 建物の中に入らないように近づける
    for (let k = 1; k >= 0.15; k -= 0.12) {
      const o = { x: tgt.x + (cx - tgt.x) * k, z: tgt.z + (cz - tgt.z) * k };
      const t = { x: o.x, z: o.z };
      if (!pushOut(t, 0.3, ty + (cy - ty) * k) || k <= 0.16) { cx = o.x; cz = o.z; cy = ty + (cy - ty) * k; break; }
    }
    shakeA = Math.max(0, shakeA - dt * 2);
    const s = shakeA * shakeA * 0.6;
    cam.position.set(cx + rnd(-s, s), Math.max(cy, groundH(cx, cz) + 0.5) + rnd(-s, s), cz + rnd(-s, s));
    cam.lookAt(tgt.x, ty, tgt.z);
    const fov = P.car ? 60 + Math.min(14, carSpeed(P.car) * 0.3) : 60;
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov = lerp(cam.fov, fov, 0.1); cam.updateProjectionMatrix(); }
  }

  // ---------- 毎フレーム ----------
  let last = 0, running = true, saveT = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    if (!running) { last = t; return; }
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    now += dt;
    if (state === "play") {
      if (P.car) updateDrive(dt); else updateFoot(dt);
      for (const c of cars) {
        if (c.ai) driveAI(c, dt);
        else if (c !== P.car) { c.thr = 0; c.st = 0; c.hb = true; }
        stepCar(c, dt);
      }
      carsCollide();
      // AI の車が人をはねる
      for (const c of cars) {
        if (c === P.car || carSpeed(c) < 6) continue;
        for (const p of peds) if (p.st !== "fly" && p.st !== "down" && Math.hypot(p.x - c.x, p.z - c.z) < c.T.W / 2 + 0.4) knockPed(p, c.vx, c.vz, false);
      }
      // 遠い車は近くに出し直す
      for (const c of cars) {
        if (c === P.car || c.driver === null && !c.ai) { if (c !== P.car && !c.ai && Math.hypot(c.x - P.x, c.z - P.z) > 230) removeCar(c); continue; }
        if (Math.hypot(c.x - P.x, c.z - P.z) > 175 && !(c.ai && c.ai.chase)) removeCar(c);
      }
      cars = cars.filter((c) => !c.gone);
      police = police.filter((c) => !c.gone);
      const traffic = cars.filter((c) => c.ai && !c.ai.chase).length;
      if (traffic < (G.touch ? 14 : 20) && Math.random() < dt * 4) spawnTraffic(55, 150);
      updatePeds(dt);
      updatePolice(dt);
      updateJob(dt);
      updateCoins(dt);
      updateFx(dt);
      updateSky(dt);
      updateHud(dt);
      saveT += dt;
      if (saveT > 5) { saveT = 0; CS.dayT = dayT; J.save(); }
    }
    for (const m of MARKERS) if (m.obj.visible) m.obj.children[0].rotation.y += dt;
    if (job && job.obj) job.obj.children[0].rotation.y += dt;
    updateCam(dt);
    R.render(scene, cam);
    if (state === "play") drawMap();
  }

  // ---------- 操作 ----------
  const KEYMAP = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", ShiftLeft: "run", ShiftRight: "run", Space: "jump" };
  addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (state === "play") {
      if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); if (e.code === "Space" && !e.repeat) jumpPress(); return; }
      if (e.repeat) return;
      if (e.code === "KeyF" || e.code === "KeyE" || e.code === "Enter") { enterPress(); e.preventDefault(); }
      else if (e.code === "KeyH") { sfx("horn"); scarePeds(); }
      else if (e.code === "KeyC") { camYaw = (P.car ? P.car.h : P.h) + Math.PI; }
      else if (e.code === "Escape" || e.code === "KeyP") { pause(true); e.preventDefault(); }
    } else if (state === "pause" && (e.code === "Escape" || e.code === "KeyP")) { pause(false); e.preventDefault(); }
    else if (state === "title" && (e.code === "Enter" || e.code === "Space") && !e.target.closest("button, a")) {
      const r = box.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) { e.preventDefault(); start(); }
    }
  });
  addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
  addEventListener("blur", () => { for (const k in keys) keys[k] = false; pause(true); });
  function scarePeds() { for (const p of peds) if (p.st === "walk" && Math.hypot(p.x - P.x, p.z - P.z) < 12) { p.st = "flee"; p.t = 2; } }
  // マウス・指で視点を回す
  let drag = null;
  const onDown = (e) => {
    if (state !== "play") return;
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    camYaw -= dx * 0.006;
    camPitch = clamp(camPitch + dy * 0.004, 0.05, 1.1);
    dragT = 1.5;
  };
  const onUp = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  for (const el of [cv, $("#look")]) { el.addEventListener("pointerdown", onDown); el.addEventListener("pointermove", onMove); el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp); }
  box.addEventListener("contextmenu", (e) => e.preventDefault());
  stick = G.stick($("#zone"), box);
  for (const b of box.querySelectorAll("[data-b]")) {
    const st = G.hold(b, () => ({ enter: enterPress, jump: () => { jumpPress(); }, horn: () => { sfx("horn"); scarePeds(); } })[b.dataset.b]());
    if (b.dataset.b === "jump") { Object.defineProperty(keys, "jump", { get: () => st.on || keys._jump, set: (v) => (keys._jump = v), configurable: true }); }
  }
  $("#fs").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle("g3d-max"));
    else box.classList.toggle("g3d-max");
  });
  G.watchVisible(box, (v) => { running = v; if (!v) pause(true); });
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-start]")) start();
    else if (e.target.closest("[data-resume]")) pause(false);
  });
  function pause(on) {
    if (on && state === "play") {
      state = "pause";
      $("#touch").hidden = true;
      engine(false);
      CS.dayT = dayT; J.save();
      G.overlay(box, `<div><h2>一時停止</h2><p>お金 ¥${G.fmt(CS.money)} · 依頼 ${CS.jobs} 回 · 隠しコイン ${CS.found.length} / ${COINS.length} · スタント ${CS.stunts.length} / ${RAMPS.length}</p><div class="hero-cta"><button class="btn btn-primary" type="button" data-resume>つづける</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`, "game-start ar-ov");
    } else if (!on && state === "pause") {
      G.clear(box);
      state = "play";
      $("#touch").hidden = !G.touch;
      if (P.car) engine(true);
      box.focus({ preventScroll: true });
    }
  }
  function start() {
    G.clear(box);
    state = "play";
    hud.hidden = false;
    $("#touch").hidden = !G.touch;
    S.stats.games++;
    J.save();
    box.focus({ preventScroll: true });
    banner("<small>ブロックシティ</small>ようこそ", "", 1800);
    sfx("good");
    if (P.car) engine(true);
  }

  // ---------- 開始 ----------
  G.overlay(box, `<div><h2>読み込み中…</h2></div>`, "game-start ar-ov");
  Promise.all([G.three(), J.cards()]).then(([T]) => {
    THREE = T;
    V = new THREE.Vector3(); V2 = new THREE.Vector3(); D = new THREE.Object3D();
    skyC = new THREE.Color(); tmpC = new THREE.Color();
    R = G.renderer(THREE, cv);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ec2ff);
    scene.fog = new THREE.Fog(0x8ec2ff, 90, 300);
    cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 900);
    G.fit(R, cam, box);
    hemi = new THREE.HemisphereLight(0xb8d0ff, 0x4a4030, 1.2);
    sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.castShadow = true;
    const sz = G.touch ? 1024 : 2048;
    sun.shadow.mapSize.set(sz, sz);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 220;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
    moonL = new THREE.DirectionalLight(0x8aa0ff, 0);
    moonL.position.set(-50, 80, -30);
    scene.add(hemi, sun, sun.target, moonL);
    const sp = [];
    for (let i = 0; i < 700; i++) { const a = Math.random() * TAU, e = rnd(0.1, 1.3), r = 700; sp.push(Math.cos(e) * Math.sin(a) * r, Math.sin(e) * r, Math.cos(e) * Math.cos(a) * r); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
    scene.add(stars);
    wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 14);
    fxGeo = new THREE.BoxGeometry(1, 1, 1);
    buildCity();
    buildMarkers();
    buildMapImage();
    me = makePerson(true);
    P.x = 0; P.z = 19.5; P.h = Math.PI; camYaw = 0;
    spawnParked();
    for (let i = 0; i < 16; i++) spawnTraffic(15, 150);
    for (let i = 0; i < 34; i++) spawnPed(false);
    updateSky(0);
    updateOuter();
    state = "title";
    G.overlay(box, `<div><h2>ブロックシティ</h2><p>ブロックの街を歩いて、どの車にも乗れるオープンワールド。光る柱で依頼を受けて、お金をかせごう。</p>
      <div class="rules"><span>・F で車に乗る/降りる（走っている車もうばえる）</span><span>・人をはねたりパトカーにぶつかると警察が追ってくる</span><span>・ジャンプ台でスタント、街のどこかに隠しコイン 30 枚</span></div>
      <p class="ar-rec">¥${G.fmt(CS.money)} · 依頼 ${CS.jobs} 回 · 隠しコイン ${CS.found.length} / ${COINS.length}</p>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>街に出る</button></div></div>`, "game-start ar-ov");
    requestAnimationFrame(frame);
    if (location.hostname === "localhost") window.__city = { P, get cars() { return cars; }, get peds() { return peds; }, get police() { return police; }, get state() { return state; }, get job() { return job; }, addHeat, start, MARKERS, COINS, RAMPS, setDay: (v) => (dayT = v), enterPress };
  }).catch((err) => { console.error(err); G.failed(box); });
})();
