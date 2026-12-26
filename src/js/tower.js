/* ブロックタワー — 左右に動くブロックをタイミングよく止めて積み上げる 3D ゲーム */
(() => {
  "use strict";
  const J = window.JG, S = J.S, G = window.G3D;
  const $ = (s, r = document) => r.querySelector(s);
  const sfx = (k) => J.sfx[k] && J.sfx[k]();
  const H = 1, START = 6, RANGE = 9.5, BASE = 400; // BASE: 土台の柱の長さ（高く積んで引いて見ても下の端が出ない）

  const card = $("#game");
  card.innerHTML = `<div class="g3d-box tw-box" id="box" tabindex="-1">
    <canvas class="g3d-cv" id="cv"></canvas>
    <div class="tw-score" id="tscore" hidden><b>0</b><span></span></div>
    <div class="ar-banner" id="banner"></div>
    <button class="g3d-fs" type="button" id="fs" aria-label="全画面">⛶</button>
  </div>`;
  card.insertAdjacentHTML("afterend", '<p class="g3d-hint">クリック・スペース・Enter でブロックを止める</p>');
  const box = $("#box"), cv = $("#cv"), scoreEl = $("#tscore"), bannerEl = $("#banner");

  let THREE, R, scene, cam, sun;
  let state = "load", stack = [], moving = null, debris = [], level = 0, combo = 0, perfects = 0, camY = 4, t0 = 0, hue0 = Math.random();
  let boxGeo;
  const color = (i) => new THREE.Color().setHSL((hue0 + i * 0.032) % 1, 0.62, 0.56, THREE.SRGBColorSpace); // 色空間を書かないと白っぽくなる

  function slab(x, z, w, d, i) {
    const m = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ color: color(i) }));
    m.scale.set(w, H, d);
    m.position.set(x, i * H + H / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return { m, x, z, w, d, i };
  }
  function drop3d(d) { scene.remove(d.m); d.m.material.dispose(); if (d.ring) d.m.geometry.dispose(); }
  function reset() {
    for (const s of stack) { scene.remove(s.m); s.m.material.dispose(); }
    for (const d of debris) drop3d(d);
    if (moving) { scene.remove(moving.m); moving.m.material.dispose(); }
    stack = []; debris = []; moving = null; level = 0; combo = 0; perfects = 0;
    hue0 = Math.random();
    const base = slab(0, 0, START, START, 0);
    base.m.scale.y = BASE; base.m.position.y = H - BASE / 2; // 上の面を 1 段目の下の面（y = H）に合わせる
    stack.push(base);
    camY = 4;
  }
  function spawn() {
    const top = stack[stack.length - 1];
    level++;
    const axis = level % 2 ? "x" : "z";
    const s = slab(top.x, top.z, top.w, top.d, level);
    s.axis = axis;
    s.dir = 1;
    s.speed = Math.min(15, 6 + level * 0.18);
    s[axis] = -RANGE;
    s.m.position[axis] = -RANGE;
    moving = s;
  }
  function drop() {
    if (state !== "play" || !moving) return;
    const s = moving, top = stack[stack.length - 1], ax = s.axis, size = ax === "x" ? "w" : "d";
    const delta = s[ax] - top[ax], over = top[size] - Math.abs(delta);
    const perfect = Math.abs(delta) < 0.16; // 細いブロックでも「ぴったり」を先に見る
    if (over <= 0 && !perfect) {
      // 外れた
      moving = null;
      debris.push({ m: s.m, vx: ax === "x" ? s.dir * s.speed * 0.4 : 0, vz: ax === "z" ? s.dir * s.speed * 0.4 : 0, vy: 0, rx: Math.random() * 2, rz: Math.random() * 2, t: 0 });
      level--;
      return gameOver();
    }
    if (perfect) {
      // ぴったり
      s[ax] = top[ax];
      combo++;
      perfects++;
      if (combo >= 3) s[size] = Math.min(START, s[size] + 0.35);
      ripple(s);
      sfx("perfect");
      if (combo >= 2) banner(`PERFECT ×${combo}`, "gold", 800);
    } else {
      combo = 0;
      // はみ出した所を切って落とす
      const cutW = s[size] - over;
      const keepC = top[ax] + delta / 2;
      const cutC = keepC + Math.sign(delta) * (over / 2 + cutW / 2);
      const d = slab(ax === "x" ? cutC : s.x, ax === "z" ? cutC : s.z, ax === "x" ? cutW : s.w, ax === "z" ? cutW : s.d, s.i);
      debris.push({ m: d.m, vx: ax === "x" ? Math.sign(delta) * 2 : 0, vz: ax === "z" ? Math.sign(delta) * 2 : 0, vy: 0, rx: ax === "z" ? Math.sign(delta) * 2 : 0, rz: ax === "x" ? -Math.sign(delta) * 2 : 0, t: 0 });
      s[size] = over;
      s[ax] = keepC;
      sfx("drop");
    }
    s.m.scale.set(s.w, H, s.d);
    s.m.position.set(s.x, s.i * H + H / 2, s.z);
    stack.push(s);
    moving = null;
    scoreEl.querySelector("b").textContent = level;
    $("#score").textContent = level;
    spawn();
  }
  function ripple(s) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(s.x, s.i * H + 0.02, s.z);
    scene.add(m);
    debris.push({ ring: true, m, w: s.w, d: s.d, t: 0 });
  }
  function banner(html, cls = "", ms = 1200) {
    bannerEl.className = "ar-banner tw-banner " + cls;
    bannerEl.innerHTML = html;
    void bannerEl.offsetWidth;
    bannerEl.classList.add("show");
    clearTimeout(banner.t);
    banner.t = setTimeout(() => bannerEl.classList.remove("show"), ms);
  }
  let overT = 0, canRetry = false; // 失敗の直後の連打で、次の回が勝手に始まらないように
  function gameOver() {
    state = "over"; canRetry = false;
    sfx("bad");
    const nb = J.setBest("tower", level);
    $("#best").textContent = S.best.tower || 0;
    S.stats.games++;
    const coins = Math.floor(level * 1.5) + perfects * 2;
    if (coins) J.addCoins(coins, `ブロックタワー ${level}段`);
    J.save();
    clearTimeout(overT);
    overT = setTimeout(() => {
      setTimeout(() => (canRetry = true), 350);
      G.overlay(box, `<div><h2>くずれた！</h2><div class="go-score">${level} 段</div>
        <p>${nb && level ? '<span class="nb">ベスト更新！</span> · ' : ""}ぴったり ${perfects} 回 · +${coins} コイン</p>
        <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>もう一回</button><a class="btn btn-ghost" href="../">あそぶへ</a></div></div>`, "game-over");
    }, 700);
  }
  function start() {
    clearTimeout(overT);
    G.clear(box);
    reset();
    state = "play";
    scoreEl.hidden = false;
    scoreEl.querySelector("b").textContent = 0;
    $("#score").textContent = 0;
    spawn();
    sfx("good");
    box.focus({ preventScroll: true });
  }

  let last = 0, running = true;
  const bg = { c: null, t: null };
  function frame(t) {
    requestAnimationFrame(frame);
    if (!running) { last = t; return; }
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    if (moving && state === "play") {
      const s = moving, ax = s.axis;
      s[ax] += s.dir * s.speed * dt;
      if (s[ax] > RANGE) { s[ax] = RANGE; s.dir = -1; }
      if (s[ax] < -RANGE) { s[ax] = -RANGE; s.dir = 1; }
      s.m.position[ax] = s[ax];
    }
    for (const d of debris) {
      d.t += dt;
      if (d.ring) {
        const k = d.t / 0.5;
        d.m.scale.set(d.w + k * 2, d.d + k * 2, 1);
        d.m.material.opacity = 0.7 * Math.max(0, 1 - k);
        continue;
      }
      d.vy -= 30 * dt;
      d.m.position.x += d.vx * dt; d.m.position.z += d.vz * dt; d.m.position.y += d.vy * dt;
      d.m.rotation.x += d.rx * dt; d.m.rotation.z += d.rz * dt;
    }
    for (const d of debris) if ((d.ring && d.t > 0.5) || d.t > 4) { drop3d(d); d.gone = true; }
    debris = debris.filter((d) => !d.gone);
    // カメラは積んだ高さについていく。終わったら全体が見えるまで引く
    const targetY = state === "over" ? Math.max(4, level * H * 0.5) : level * H + 2;
    camY += (targetY - camY) * Math.min(1, dt * 3);
    const zoom = state === "over" ? Math.max(1, level / 12) : 1;
    cam.position.set(14 * zoom, camY + 11 * zoom, 14 * zoom);
    cam.lookAt(0, camY - (state === "over" ? 0 : 1.5), 0);
    sun.position.set(8 * zoom, camY + 20 * zoom, 5 * zoom);
    if (sun.userData.z !== zoom) { // 引いて見るときは、影の範囲も塔の高さに合わせて広げる
      const c = sun.shadow.camera; sun.userData.z = zoom;
      c.left = c.bottom = -14 * zoom; c.right = c.top = 14 * zoom; c.far = 60 * zoom; c.updateProjectionMatrix();
    }
    sun.target.position.set(0, camY - 4, 0);
    // 背景の色も高さで変わる
    bg.c.setHSL((hue0 + level * 0.032 + 0.5) % 1, 0.45, 0.2, THREE.SRGBColorSpace);
    scene.background.lerp(bg.c, Math.min(1, dt * 2));
    R.render(scene, cam);
  }

  // 操作
  box.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, a") || e.button > 0) return; // 右クリック・中クリックでは落とさない
    if (state === "play") { e.preventDefault(); drop(); }
  });
  addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (e.code !== "Space" && e.code !== "Enter") return;
    const r = box.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    if (state === "play") { e.preventDefault(); if (!e.repeat) drop(); }
    else if ((state === "title" || (state === "over" && canRetry)) && !e.target.closest("button, a")) { e.preventDefault(); start(); }
  });
  box.addEventListener("click", (e) => { if (e.target.closest("[data-start]")) start(); });
  $("#fs").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle("g3d-max"));
    else box.classList.toggle("g3d-max");
  });
  G.watchVisible(box, (v) => (running = v));

  G.overlay(box, `<div><h2>読み込み中…</h2></div>`, "game-start ar-ov");
  Promise.all([G.three(), J.cards()]).then(([T]) => {
    THREE = T;
    R = G.renderer(THREE, cv);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1f3a);
    bg.c = new THREE.Color();
    cam = new THREE.PerspectiveCamera(42, 1.6, 0.1, 500);
    G.fit(R, cam, box, (w, h) => { cam.fov = w < h ? 58 : 42; cam.updateProjectionMatrix(); });
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3050, 1.6));
    sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.normalBias = 0.04;
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -14; sc.right = sc.top = 14; sc.near = 1; sc.far = 60;
    scene.add(sun, sun.target);
    boxGeo = new THREE.BoxGeometry(1, 1, 1);
    reset();
    $("#best").textContent = S.best.tower || 0;
    state = "title";
    G.overlay(box, `<div><h2>ブロックタワー</h2><p>左右に動くブロックをタイミングよく止めて、どこまで高く積めるか。はみ出した所は切り落とされます。</p>
      <div class="rules"><span>・クリック / タップ / スペースで止める</span><span>・ぴったり重ねると PERFECT。3 回続けるとブロックが少し大きくなる</span><span>・30 段で実績「高層建築」</span></div>
      <div class="hero-cta"><button class="btn btn-primary" type="button" data-start>スタート</button></div></div>`, "game-start ar-ov");
    requestAnimationFrame(frame);
  }).catch((err) => { console.error(err); G.failed(box); });
})();
