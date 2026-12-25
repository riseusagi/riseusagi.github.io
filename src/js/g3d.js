/* 3D ミニゲーム共通（three.js の読み込み・描画の準備・タッチ操作・開始/終了の画面）
   three.js はページの import map（build.py の G3D_HEAD）で CDN から読む */
(() => {
  "use strict";
  let threeP = null;
  // ペンやマウスの設定で coarse にならない Android もあるので、機種の名前でも見る
  const touch = matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|Linux/.test(navigator.userAgent)); // Linux: Android の「PC 版サイト」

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
        e.preventDefault();
        // 指を離した知らせが届かないことがあるので、新しく触れた指をいつも優先する（前の指が残って動かなくなるのを防ぐ）
        st.id = e.pointerId; st.x = st.y = 0;
        try { zone.setPointerCapture(e.pointerId); } catch { /* 重くて、もう指が離れている */ }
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
      zone.addEventListener("lostpointercapture", end);
      zone.addEventListener("touchstart", (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false }); // ブラウザのスクロールに取られない
      const allUp = (e) => { if (!e.touches.length && st.id !== null) end({ pointerId: st.id }); }; // どの指も触れていない
      addEventListener("touchend", allUp); addEventListener("touchcancel", allUp);
      return st;
    },
    // 押している間 true になるボタン
    hold(btn, onDown) {
      const st = { on: false };
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch { /* 重くて、もう指が離れている */ }
        st.on = true;
        btn.classList.add("on");
        if (onDown) onDown();
      });
      const up = () => { st.on = false; btn.classList.remove("on"); };
      btn.addEventListener("pointerup", up);
      btn.addEventListener("pointercancel", up);
      btn.addEventListener("lostpointercapture", up);
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
      return st;
    },
    // 画面に見えていないときやタブが裏のときは止める
    watchVisible(el, cb) {
      let vis = true;
      // 全画面への切り替え中は知らせが何件もまとめて届く。最初の 1 件は古いので、最後の 1 件を見る
      new IntersectionObserver((ents) => { vis = ents[ents.length - 1].isIntersecting; cb(vis && !document.hidden); }).observe(el);
      document.addEventListener("visibilitychange", () => cb(vis && !document.hidden));
    },
    fmt: (n) => Math.floor(n).toLocaleString("ja-JP"),
    failed(box, msg) {
      G.overlay(box, `<div><h2>読み込めませんでした</h2><p>${msg || "3D の読み込みに失敗しました。ページを開き直してください"}</p></div>`);
    },
    modelBook: (o) => modelBook(o),
  };

  // ---------- モデル図鑑（ゲームに出てくる 3D モデルを回して見る。ゲームごとに中身を渡す） ----------
  // o: { THREE, box, title, cats: [{ id, name }], items: [{ id, cat, name, sub, locked, lockText, build: async () => Object3D,
  //        info: html, tick?(obj, t, dt), fit?: { r, cy } }], onClose }
  // ゲームの重ね画面（.g3d-ov）とは別の層なので、G.clear では消えない
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function modelBook(o) {
    const { THREE, box } = o;
    const el = document.createElement("div");
    el.className = "mbk";
    const found = o.items.filter((it) => !it.locked).length;
    el.innerHTML = `<div class="mbk-head"><b>${esc(o.title || "モデル図鑑")}</b><span>発見数 ${found} / ${o.items.length}</span><button type="button" class="mbk-tab" data-mbk-tab>一覧</button><button type="button" class="mbk-x" data-mbk-x aria-label="閉じる">✕</button></div>
      <div class="mbk-body">
        <div class="mbk-list">${o.cats.map((c) => {
          const its = o.items.filter((it) => it.cat === c.id);
          if (!its.length) return "";
          return `<div class="mbk-cat"><h4>${esc(c.name)}<small>${its.filter((x) => !x.locked).length}/${its.length}</small></h4>${its.map((it) =>
            `<button type="button" class="mbk-it${it.locked ? " lock" : ""}" data-mbk-id="${esc(it.id)}"><b>${it.locked ? "？？？" : esc(it.name)}</b>${it.locked ? "" : `<span>${esc(it.sub || "")}</span>`}</button>`).join("")}</div>`;
        }).join("")}</div>
        <div class="mbk-stage"><canvas></canvas><p class="mbk-load" hidden>読み込み中…</p><p class="mbk-lockmsg" hidden></p>
          <div class="mbk-tools"><button type="button" data-mbk-spin class="on">自動回転</button><button type="button" data-mbk-reset>視点を戻す</button></div>
          <p class="mbk-hint">${G.touch ? "ドラッグで回転 · ピンチで拡大縮小" : "ドラッグで回転 · ホイールで拡大縮小"}</p></div>
        <div class="mbk-info"></div>
      </div>`;
    box.append(el);
    const cv = el.querySelector("canvas"), stage = el.querySelector(".mbk-stage"), info = el.querySelector(".mbk-info");
    const load = el.querySelector(".mbk-load"), lockMsg = el.querySelector(".mbk-lockmsg"), tabBtn = el.querySelector("[data-mbk-tab]");
    const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false });
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    R.outputColorSpace = THREE.SRGBColorSpace;
    R.toneMapping = THREE.ACESFilmicToneMapping;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c1124);
    scene.fog = new THREE.Fog(0x0c1124, 1e6, 2e6); // 霧を前提にした材質のため（実際にはかからない）
    // 映り込み用の空（上が明るく下が暗いグラデーション）
    {
      const es = new THREE.Scene();
      const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(vec3(0.16, 0.15, 0.14), vec3(1.0, 1.0, 1.05), smoothstep(-0.3, 0.6, h)); c += vec3(2.5) * smoothstep(0.93, 0.99, dot(normalize(vP), normalize(vec3(0.5, 0.8, 0.3)))); gl_FragColor = vec4(c, 1.0); }",
      }));
      es.add(sky);
      const pm = new THREE.PMREMGenerator(R);
      scene.environment = pm.fromScene(es, 0.02).texture;
      scene.environmentIntensity = 0.7;
      pm.dispose(); sky.geometry.dispose(); sky.material.dispose();
    }
    scene.add(new THREE.HemisphereLight(0xcfdcff, 0x3a3428, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
    scene.add(sun); scene.add(sun.target);
    const rim = new THREE.DirectionalLight(0x9ab4ff, 0.8); rim.position.set(-4, 3, -6); scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ color: 0x1a2140, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const cam = new THREE.PerspectiveCamera(38, 1, 0.05, 5000);
    const holder = new THREE.Group(); scene.add(holder);
    let cur = null, curIt = null, token = 0, spin = true;
    const view = { yaw: 0.7, pitch: 0.25, dist: 5, cx: 0, cy: 1, r: 1, home: null };

    const resize = () => {
      const w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(stage); resize();

    function frameObj(obj, it) {
      let r, cy, cx = 0, cz = 0, minY = 0;
      if (it.fit) { r = it.fit.r; cy = it.fit.cy; }
      else {
        obj.updateMatrixWorld(true);
        // 見えている部品だけで大きさを測る（隠れた武器や光の線は数えない）
        const bb = new THREE.Box3(), tmp = new THREE.Box3();
        const walk = (o) => {
          if (!o.visible) return;
          if ((o.isMesh || o.isLine || o.isPoints) && o.geometry && !o.isInstancedMesh) {
            if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
            if (o.material && !(o.material.transparent && o.material.blending === THREE.AdditiveBlending)) bb.union(tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
          }
          for (const c of o.children) walk(c);
        };
        walk(obj);
        if (bb.isEmpty()) { r = 1; cy = 1; }
        else {
          const c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3());
          r = Math.max(0.2, s.length() / 2); cy = c.y; cx = c.x; cz = c.z; minY = bb.min.y;
        }
      }
      // 足もとを床（y=0）に、中心を原点に
      obj.position.x -= cx; obj.position.z -= cz;
      if (!it.fit && minY < 0) { obj.position.y -= minY; cy -= minY; }
      view.cx = 0; view.cy = cy; view.r = r;
      view.dist = (r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2))) * (cam.aspect < 1 ? 1.25 / cam.aspect : 1.05);
      view.home = { yaw: 0.7, pitch: 0.22, dist: view.dist };
      Object.assign(view, view.home);
      floor.scale.setScalar(r * 2.2);
      cam.near = r / 50; cam.far = r * 60; cam.updateProjectionMatrix();
      const sc = sun.shadow.camera, e = r * 1.3;
      sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 0.1; sc.far = r * 8; sc.updateProjectionMatrix();
      sun.position.set(r * 1.6, r * 3, r * 1.2); sun.target.position.set(0, 0, 0);
    }

    async function show(id) {
      const it = o.items.find((x) => x.id === id);
      if (!it) return;
      el.querySelectorAll(".mbk-it").forEach((b) => b.classList.toggle("on", b.dataset.mbkId === id));
      const my = ++token;
      if (cur) { holder.remove(cur); cur = null; }
      curIt = it;
      lockMsg.hidden = !it.locked;
      if (it.locked) {
        lockMsg.textContent = it.lockText || "未発見";
        info.innerHTML = `<h3>？？？</h3><p class="mbk-sub">${esc(it.lockText || "未発見")}</p>`;
        floor.visible = false;
        return;
      }
      floor.visible = true;
      info.innerHTML = `<h3>${esc(it.name)}</h3>${it.sub ? `<p class="mbk-sub">${esc(it.sub)}</p>` : ""}${it.info || ""}`;
      load.hidden = false;
      try {
        const obj = await it.build();
        if (my !== token) return;
        const wrap = new THREE.Group(); wrap.add(obj);
        obj.traverse((m) => { if (m.isMesh) { m.frustumCulled = m.isInstancedMesh ? false : m.frustumCulled; } });
        holder.add(wrap); cur = wrap;
        frameObj(wrap, it);
      } catch (err) {
        console.error(err);
        if (my === token) info.insertAdjacentHTML("beforeend", "<p class=\"mbk-sub\">モデルを読み込めませんでした</p>");
      } finally { if (my === token) load.hidden = true; }
    }

    // 回す・寄る（ドラッグ / ホイール / ピンチ）
    const pts = new Map();
    let pinch0 = 0, dist0 = 0;
    cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = view.dist; } });
    cv.addEventListener("pointermove", (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 1) {
        view.yaw -= (e.clientX - p.x) * 0.008;
        view.pitch = Math.max(-0.2, Math.min(1.45, view.pitch + (e.clientY - p.y) * 0.006));
      }
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0 > 0) view.dist = clampD(dist0 * pinch0 / d); }
    });
    const up = (e) => { pts.delete(e.pointerId); pinch0 = 0; };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", (e) => { e.preventDefault(); view.dist = clampD(view.dist * Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    const clampD = (d) => Math.max(view.r * 0.6, Math.min(view.r * 12, d));

    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mbk-id]");
      if (b) { show(b.dataset.mbkId); el.classList.remove("list"); tabBtn.textContent = "一覧"; }
      if (e.target.closest("[data-mbk-tab]")) { const on = el.classList.toggle("list"); tabBtn.textContent = on ? "説明" : "一覧"; }
      if (e.target.closest("[data-mbk-x]")) close();
      const sp = e.target.closest("[data-mbk-spin]");
      if (sp) { spin = !spin; sp.classList.toggle("on", spin); }
      if (e.target.closest("[data-mbk-reset]") && view.home) Object.assign(view, view.home);
    });
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    window.addEventListener("keydown", onKey, true);
    // ゲームのキー操作に入力を渡さない
    // ゲーム側の操作（クリックで照準・キー操作など）に渡さない
    const stopKeys = (e) => e.stopPropagation();
    for (const ev of ["keydown", "keyup", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "wheel", "touchstart", "touchend", "contextmenu"]) el.addEventListener(ev, stopKeys);

    let raf = 0, last = performance.now(), t = 0, alive = true;
    function loop(now) {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
      if (spin && !pts.size) view.yaw += dt * 0.35;
      const cp = Math.cos(view.pitch);
      cam.position.set(view.cx + Math.sin(view.yaw) * cp * view.dist, view.cy + Math.sin(view.pitch) * view.dist, Math.cos(view.yaw) * cp * view.dist);
      cam.lookAt(view.cx, view.cy, 0);
      if (cur && curIt && curIt.tick) { try { curIt.tick(cur.children[0], t, dt); } catch (err) { console.error(err); curIt = null; } }
      R.render(scene, cam);
    }
    raf = requestAnimationFrame(loop);

    function close() {
      if (!alive) return;
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", onKey, true);
      if (cur) holder.remove(cur);
      if (scene.environment) scene.environment.dispose();
      R.dispose();
      try { R.forceContextLoss(); } catch { /* 古いブラウザ */ }
      el.remove();
      if (o.onClose) o.onClose();
    }
    const first = o.items.find((it) => !it.locked) || o.items[0];
    if (first) show(first.id);
    return { close, el };
  }
  window.G3D = G;
})();
