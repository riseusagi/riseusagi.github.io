// 街の 3D を真上からレンダーして、地図に使う航空写真の元画像を作る（開発用。公開はしない）。
// 使い方は tools/aerial/README.md。ゲームのページで import して shoot(...) を呼ぶ
import * as THREE from 'three';
const C = window.__city, S = 800, N = 8; // 1 枚 = 800m 四方 = 8 × 8 街区
const { renderer, chunks, sun, hemi } = C, scene = sun.parent;
export const A = window.AE = { THREE, S, done: 0, total: 0, stop: false, log: [] };
const url = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes('/js/city/' + n + '.js'));
const W = await import(url('world'));
const { LOD } = await import(url('lodfade'));
export function init(hour = 10.5) {
  C.setHour(hour);
  return new Promise((ok) => setTimeout(() => {
    window.requestAnimationFrame = () => 0; // ゲームを止める
    for (const ch of [...chunks.chunks.values()]) chunks.unload(ch);
    A.keep = new Set(); for (const o of scene.children) { if (o.isLight || o === sun.target) continue; o.visible = false; A.keep.add(o); }
    scene.fog = null; scene.background = new THREE.Color(0.03, 0.07, 0.1);
    chunks.treeHiR = 0;
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    const c = sun.shadow.camera; c.left = c.bottom = -640; c.right = c.top = 640; c.near = 1; c.far = 2600; c.updateProjectionMatrix(); sun.shadow.radius = 1; sun.shadow.autoUpdate = true;
    A.dir = new THREE.Vector3(-0.36, 0.9, -0.38).normalize();
    for (const [k, sec] of C.rail.sections) C.rail.disposeSection(sec); C.rail.sections.clear();
    // 走っている車（小さな箱）
    const M = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.2 });
    A.cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 1.3, 4.5), M, 3000); A.tops = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.2, 2.2), new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.3 }), 3000);
    for (const m of [A.cars, A.tops]) { m.frustumCulled = false; m.castShadow = m === A.cars; scene.add(m); }
    A.cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 1, 2400);
    const sg = new THREE.PlaneGeometry(S * 1.02, S * 1.02, 64, 64).rotateX(-Math.PI / 2); sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sg.attributes.position.count * 4), 4));
    A.sea = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })); scene.add(A.sea);
    // 車のライト（夜だけ）: 前は白、後ろは赤
    const lm = (hex) => new THREE.MeshBasicMaterial({ color: hex, map: A.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, '#fff'); q.addColorStop(0.35, '#777'); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); A.glow = new THREE.CanvasTexture(c); }
    A.head = new THREE.InstancedMesh(new THREE.PlaneGeometry(4, 10).rotateX(-Math.PI / 2).translate(0, 0, 6), lm(0x8d8066), 3000); A.tail = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.4, 4).rotateX(-Math.PI / 2).translate(0, 0, -3), lm(0xa01a10), 3000);
    for (const m of [A.head, A.tail]) { m.frustumCulled = false; scene.add(m); }
    renderer.setPixelRatio(1); ok(1);
  }, 1500));
}
// 昼と夜の明かり。どのタブで撮っても同じになるように、数字で決めておく
function light(night) {
  const M = chunks.M, T = C.GM.tower;
  renderer.toneMappingExposure = night ? 1.9 : 1.04; scene.environmentIntensity = night ? 0.06 : 0.7;
  if (night) { sun.color.setRGB(0.55, 0.65, 0.95); sun.intensity = 0.3; hemi.color.setRGB(0.16, 0.2, 0.32); hemi.groundColor.setRGB(0.07, 0.07, 0.09); hemi.intensity = 0.55; }
  else { sun.color.setRGB(1, 0.87, 0.66); sun.intensity = 4.35; hemi.color.setRGB(0.571, 0.635, 0.754); hemi.groundColor.setRGB(0.546, 0.446, 0.33); hemi.intensity = 0.97; }
  const n = night ? 1 : 0; M.night.uNight.value = n; M.night.uLitFrac.value = 0.24 + 0.14 * n; M.bulb.emissiveIntensity = 9 * n; M.pool.opacity = M.poolWalk.opacity = 0.7 * n; M.pool.visible = M.poolWalk.visible = !!n;
  C.rail.elev.update(n); T.glass.emissiveIntensity = n * 0.3; T.farWin.emissiveIntensity = n * 0.9; T.sign.emissiveIntensity = 0.15 + n * 0.7; T.lm.color.setRGB(...(n ? [2.4, 0.16, 0.08] : [0.25, 0.02, 0.01]));
  A.head.visible = A.tail.visible = night; A.sea.material.color.setScalar(night ? 0.07 : 1);
}
const key = (x, z) => x + ',' + z;
// 1 枚。mpp: 1 ピクセルの大きさ（m）。2 倍の細かさで描いて縮める
const COL = [0xf2f2f0, 0xf2f2f0, 0xd8dadd, 0xb0b4b8, 0x2a2c30, 0x1c1d20, 0x8c1f1c, 0x24407a, 0x5a6068];
function dress(tx, tz, cx, cz) {
  // 車: 道の車線に、区画ごとに決まった並びで置く
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), c = new THREE.Color(), o = {};
  let n = 0; const rnd = (i) => { const v = Math.sin(i * 127.1 + tx * 311.7 + tz * 74.7) * 43758.5453; return v - Math.floor(v); };
  for (let a = 0; a < 2; a++) for (let i = -1; i <= N + 1; i++) {
    const li = (a === 1 ? tz : tx) * N + i, s0 = (a === 1 ? tx : tz) * S, cls = W.lineClass(li);
    for (let k = 0; k < 30; k++) {
      const id = a * 1000 + i * 40 + k, s = s0 + rnd(id) * S, ki = W.segAt(a, li, s);
      if (!W.segExists(a, li, ki)) continue;
      const u = W.urban(a === 1 ? s : li * W.G, a === 1 ? li * W.G : s);
      if (rnd(id + 0.3) > (0.12 + u) * [1, 0.8, 0.6, 0.35][cls]) continue;
      const dir = rnd(id + 0.7) < 0.5 ? 1 : -1, r = W.lanePoint(a, li, s, dir, rnd(id + 0.1) < 0.5 ? 0 : W.ROADS[cls].lanes - 1, o) || o, sl = W.lineSlope(a, li, s);
      const yaw = a === 1 ? Math.atan2(1, sl) : Math.atan2(sl, 1);
      if (Math.abs(r.x - cx) > S / 2 + 10 || Math.abs(r.z - cz) > S / 2 + 10 || n >= 3000) continue;
      p.set(r.x, W.roadHeight(r.x, r.z) + 0.75, r.z); q.setFromAxisAngle(up, yaw); m.compose(p, q, one); A.cars.setMatrixAt(n, m); if (dir < 0) q.setFromAxisAngle(up, yaw + Math.PI); m.compose(p, q, one); A.head.setMatrixAt(n, m); A.tail.setMatrixAt(n, m); A.cars.setColorAt(n, c.setHex(COL[Math.floor(rnd(id + 0.9) * COL.length)]));
      p.y += 0.65; m.compose(p, q, one); A.tops.setMatrixAt(n, m); n++;
    }
  }
  A.cars.count = A.tops.count = A.head.count = A.tail.count = n; A.head.instanceMatrix.needsUpdate = A.tail.instanceMatrix.needsUpdate = true; A.cars.instanceMatrix.needsUpdate = A.tops.instanceMatrix.needsUpdate = true; if (A.cars.instanceColor) A.cars.instanceColor.needsUpdate = true;
  // 海: 岸の近くは明るく透け、沖は濃い
  A.sea.visible = W.coastDist(cx, cz) < 1500;
  if (A.sea.visible) { const P = A.sea.geometry.attributes.position, K = A.sea.geometry.attributes.color; for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) + cx, z = P.getZ(i) + cz, m = -W.coastDist(x, z), e = Math.sqrt(Math.max(0, Math.min(1, m / 420))), rv = W.riverQuery(x, z, 0);
      const k = m < 0 ? 1 : rv && rv.d < rv.hw ? Math.max(0, 1 - m / 90) : 0, mix = (a, b) => a + (b - a) * k; // 河口は川の色から海の色へ
      K.setXYZW(i, mix(0.10 - 0.082 * e, 0.075), mix(0.34 - 0.25 * e, 0.17), mix(0.38 - 0.23 * e, 0.15), mix(0.6 + 0.4 * Math.min(1, e * 1.4), 0.85));
    } K.needsUpdate = true; }
  // 鉄道・空港・塔
  const R = C.rail; for (let i = 0, k = -1; i < 60 && R.sections.size !== k; i++) { k = R.sections.size; R.updateSections({ x: cx, y: 100, z: cz }); }
  for (const sec of R.sections.values()) if (sec.near) for (const [me] of sec.near) me.visible = true;
  const ap = C.GM.airways; if (ap && ap.ports) for (const a of ap.ports) a.g.visible = Math.hypot(cx - a.cx, cz - a.cz) < 2600;
const T = C.GM.tower; T.grp.visible = Math.hypot(cx - T.at.x, cz - T.at.z) < 900; T.near.visible = true; T.far.visible = false;
}
// 写真らしい色に: 緑のあざやかさをおさえ、少しかすませる
function grade(g, px) {
  const im = g.getImageData(0, 0, px, px), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], gg = d[i + 1], b = d[i + 2]; const l = r * 0.3 + gg * 0.59 + b * 0.11;
    const gr = Math.max(0, Math.min(1, (gg - Math.max(r, b)) / 40)), s = 0.86 - 0.34 * gr, dk = 1 - 0.2 * gr;
    r = (l + (r - l) * s) * dk + 7 * gr; gg = (l + (gg - l) * s) * dk; b = (l + (b - l) * s) * dk;
    d[i] = r * 0.95 + 8; d[i + 1] = gg * 0.95 + 10; d[i + 2] = b * 0.94 + 13;
  }
  g.putImageData(im, 0, 0);
}
// 夜: 暗い所の色をほとんど消して青みに寄せる（明かりの色は残す）
function gradeNight(g, px) {
  const im = g.getImageData(0, 0, px, px), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], l = r * 0.35 + gg * 0.45 + b * 0.2, k = Math.max(0, Math.min(1, (Math.max(r, b, gg) - 120) / 90)), warm = Math.max(0, Math.min(1, (r - b) / 60)) * (r > gg ? 1 : 0), s = 0.28 + 0.72 * Math.max(k, warm * 0.8), dk = 0.9 + 0.1 * k;
    d[i] = (l + (r - l) * s) * dk * (0.86 + 0.14 * k) + 5; d[i + 1] = (l + (gg - l) * s) * dk * (0.95 + 0.05 * k) + 8; d[i + 2] = (l + (b - l) * s) * dk * (1.12 - 0.12 * k) + 15;
  }
  g.putImageData(im, 0, 0);
}
// only: 街区の番号（'x,z'）の Set。渡すと、その街区だけを読みこんで描く（小さな物を変えた所だけ切り貼りするとき。spots.py）
export async function tile(tx, tz, mpp, only = null) {
  LOD.uLod.value.set(1e6, 2e6); if (chunks.M.night.uFarDim) chunks.M.night.uFarDim.value = 0; // 近くと遠くの街の入れ替えと、夜の遠いビルを暗くする処理を止める
  const x0 = tx * N, z0 = tz * N, need = new Set(), pad = 1, L = [];
  for (let j = -pad; j < N + pad; j++) for (let i = -pad; i < N + pad; i++) { if (!only || only.has(key(x0 + i, z0 + j))) need.add(key(x0 + i, z0 + j)); }
  for (const ch of [...chunks.chunks.values()]) if (!need.has(key(ch.cx, ch.cz))) chunks.unload(ch);
  const t0 = performance.now();
  for (let j = -pad; j < N + pad; j++) for (let i = -pad; i < N + pad; i++) if (need.has(key(x0 + i, z0 + j)) && !chunks.get(x0 + i, z0 + j)) { const ch = chunks.load(x0 + i, z0 + j, A.near ?? 0); L.push(ch); }
  const t1 = performance.now(), cx = (tx + 0.5) * S, cz = (tz + 0.5) * S, h = W.smoothHeightAt(cx, cz);
  A.cam.position.set(cx, 1200, cz); A.cam.up.set(0, 0, -1); A.cam.lookAt(cx, 0, cz); A.cam.updateMatrixWorld();
  sun.target.position.set(cx, h, cz); sun.position.copy(sun.target.position).addScaledVector(A.dir, 1300); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  A.sea.position.set(cx, W.SEA_Y, cz); if (only) { A.sea.visible = false; for (const m of [A.cars, A.tops, A.head, A.tail]) m.count = 0; } else dress(tx, tz, cx, cz);
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(); A.cam.updateMatrixWorld(); A.cam.matrixWorldInverse.copy(A.cam.matrixWorld).invert(); fr.setFromProjectionMatrix(pm.multiplyMatrices(A.cam.projectionMatrix, A.cam.matrixWorldInverse));
  chunks.pool.pack(chunks.chunks, { x: cx, z: cz }, fr, null);
  const px = S / mpp, out = []; renderer.setSize(px * 2, px * 2, false); renderer.setRenderTarget(null);
  for (const night of [false, true]) {
    light(night); chunks.pool.pack(chunks.chunks, { x: cx, z: cz }, fr, null);
    renderer.render(scene, A.cam);
    const cv = (A.cv ||= {})[night] ||= document.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d', { willReadFrequently: false }); g.imageSmoothingQuality = 'high'; g.drawImage(renderer.domElement, 0, 0, px, px);
    if (night) {
      gradeNight(g, px);
      // 街灯で照らされた道と、明かりのにじみ
      g.globalCompositeOperation = 'lighter'; g.save(); g.scale(1 / mpp, 1 / mpp); g.translate(-tx * S, -tz * S); g.lineCap = 'butt';
      const o = {};
      for (const [f, wk, al] of [['blur(5px)', 1.9, 0.15], ['blur(1.2px)', 0.95, 0.22]]) { g.filter = f; for (let a = 0; a < 2; a++) for (let i = -1; i <= N + 1; i++) { const li = (a === 1 ? tz : tx) * N + i, cls = W.lineClass(li); for (let k = -1; k <= N; k++) {
        const kk = (a === 1 ? tx : tz) * N + k; if (!W.segExists(a, li, kk)) continue;
        const u = W.urban(a === 1 ? (kk + 0.5) * W.G : li * W.G, a === 1 ? li * W.G : (kk + 0.5) * W.G), e = Math.max(0, Math.min(1, (u - 0.2) / 0.3)); if (e <= 0.02) continue;
        const s0 = W.nodeS(a, li, kk), s1 = W.nodeS(a, li, kk + 1); g.strokeStyle = `rgba(255,${[196, 184, 168, 160][cls]},${[130, 112, 84, 78][cls]},${al * e * [1.25, 1.1, 0.95, 0.75][cls]})`; g.lineWidth = W.ROADS[cls].hw * 2 * wk + 2; g.beginPath();
        for (let q = 0; q <= 8; q++) { W.lineCenter(a, li, s0 + (s1 - s0) * q / 8, o); if (q) g.lineTo(o.x, o.z); else g.moveTo(o.x, o.z); } g.stroke();
      } } }
      g.restore(); g.filter = 'blur(4px)'; g.globalAlpha = 0.3; g.drawImage(renderer.domElement, 0, 0, px, px); g.filter = 'none'; g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    } else grade(g, px);
    out.push(cv);
  }
  A.t = [t1 - t0, performance.now() - t1, L.length, renderer.info.render.calls, renderer.info.render.triangles];
  return out;
}
export async function save(cv, n, q = 0.92) { const b = await new Promise((r) => cv.toBlob(r, 'image/webp', q)); await fetch('/' + n, { method: 'POST', body: b }); return b.size; }
// 島全体。part / parts で何枚かのタブに分ける。元画像を POST で送る（名前 am_<x+100>_<z+100>）
const tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
export function list() {
  const L = [];
  for (let z = -45; z < 45; z++) { const row = []; for (let x = -45; x < 45; x++) { let m = -1e9; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) m = Math.max(m, W.coastDist((x + i / 4) * S, (z + j / 4) * S)); if (m > -430) row.push([x, z]); } if (z & 1) row.reverse(); L.push(...row); }
  return L;
}
export async function all(part, parts, skip = new Set()) {
  const L = list(), a = Math.floor(L.length * part / parts), b = Math.floor(L.length * (part + 1) / parts); A.total = b - a; A.t0 = performance.now();
  for (let i = a; i < b && !A.stop; i++) {
    const [x, z] = L[i], n = `am_${x + 100}_${z + 100}`;
    if (!skip.has(n)) try { const [d, k] = await tile(x, z, 1.25); await Promise.all([save(d, n, 0.95), save(k, n.replace('am', 'an'), 0.95)]); } catch (e) { A.log.push(n + ' ' + e.message); }
    A.done++; await tick();
  }
  A.end = 1;
}
