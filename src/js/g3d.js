/* 3D ミニゲーム共通（three.js の読み込み・描画の準備・タッチ操作・開始/終了の画面）
   three.js はページの import map（build.py の G3D_HEAD）で CDN から読む */
(() => {
  "use strict";
  let threeP = null;
  const touch = matchMedia("(pointer: coarse)").matches;

  const G = {
    touch,
    three() {
      if (!threeP) threeP = import("three");
      return threeP;
    },
    renderer(THREE, canvas, { shadows = true } = {}) {
      const r = new THREE.WebGLRenderer({ canvas, antialias: !touch, powerPreference: "high-performance" });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.shadowMap.enabled = shadows;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      return r;
    },
    // 枠の大きさに合わせる（ResizeObserver）
    fit(renderer, camera, el, after) {
      const f = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        if (after) after(w, h);
      };
      new ResizeObserver(f).observe(el);
      f();
    },
    // 開始・終了・選択などの画面（box の上に重ねる）
    overlay(box, html, cls = "game-start") {
      G.clear(box);
      const el = document.createElement("div");
      el.className = "g3d-ov " + cls;
      el.innerHTML = html;
      box.append(el);
      return el;
    },
    clear(box) { box.querySelectorAll(".g3d-ov").forEach((e) => e.remove()); },
    // 画面の左側に出るスティック（指を置いた場所が中心）
    stick(zone, box) {
      const st = { x: 0, y: 0, on: false, id: null };
      const base = document.createElement("div");
      base.className = "g3d-stick";
      base.innerHTML = "<i></i>";
      base.hidden = true;
      box.append(base);
      const knob = base.firstChild;
      let ox = 0, oy = 0;
      const R = 52;
      zone.addEventListener("pointerdown", (e) => {
        if (st.id !== null) return;
        e.preventDefault();
        st.id = e.pointerId;
        zone.setPointerCapture(e.pointerId);
        const r = box.getBoundingClientRect();
        ox = e.clientX; oy = e.clientY;
        base.style.left = ox - r.left + "px";
        base.style.top = oy - r.top + "px";
        base.hidden = false;
        st.on = true;
        knob.style.transform = "translate(-50%, -50%)";
      });
      zone.addEventListener("pointermove", (e) => {
        if (e.pointerId !== st.id) return;
        let dx = e.clientX - ox, dy = e.clientY - oy;
        const l = Math.hypot(dx, dy);
        if (l > R) { dx *= R / l; dy *= R / l; }
        st.x = dx / R; st.y = -dy / R;
        knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      });
      const end = (e) => {
        if (e.pointerId !== st.id) return;
        st.id = null; st.on = false; st.x = st.y = 0;
        base.hidden = true;
      };
      zone.addEventListener("pointerup", end);
      zone.addEventListener("pointercancel", end);
      return st;
    },
    // 押している間 true になるボタン
    hold(btn, onDown) {
      const st = { on: false };
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        st.on = true;
        btn.classList.add("on");
        if (onDown) onDown();
      });
      const up = () => { st.on = false; btn.classList.remove("on"); };
      btn.addEventListener("pointerup", up);
      btn.addEventListener("pointercancel", up);
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
      return st;
    },
    // 画面に見えていないときやタブが裏のときは止める
    watchVisible(el, cb) {
      let vis = true;
      new IntersectionObserver((ents) => { vis = ents[0].isIntersecting; cb(vis && !document.hidden); }).observe(el);
      document.addEventListener("visibilitychange", () => cb(vis && !document.hidden));
    },
    fmt: (n) => Math.floor(n).toLocaleString("ja-JP"),
    failed(box, msg) {
      G.overlay(box, `<div><h2>読み込めませんでした</h2><p>${msg || "3D の読み込みに失敗しました。ページを開き直してください"}</p></div>`);
    },
  };
  window.G3D = G;
})();
