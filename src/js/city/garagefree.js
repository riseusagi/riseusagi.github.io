// 修理・改造の店の「自由パーツ」「ステッカー」の画面（ui.js の garage から呼ぶ）。1 個選んで、スライダーか車をタップして置く
import * as THREE from 'three';
import { PARTS, PA_MAT, PA_F, DECALS, DK_F, DK_FONT, MAX_PA, MAX_DK, PA_YEN, DK_YEN, readPa, writePa, readDk, writeDk, cleanText, partQuat } from './carfree.js';
import { canShape } from './carshape.js';

const PAL = [0xffffff, 0x111214, 0xc4161c, 0xff7a1a, 0xffd23c, 0x3cff6a, 0x2af0ff, 0x1b4fd1, 0x7a3cff, 0xff2a6a, 0xd8b13c];
const hex = (c) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0'), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// 貼る場所: [名前, 面（carfree.js の DK_FACE の番号）]。上の面は、ボンネット・屋根・トランクに分けて選ぶ
const PLACE = [['左右の横', 0], ['左だけ', 1], ['右だけ', 2], ['ボンネット', 3], ['フロントガラス', 3], ['屋根', 3], ['後ろの窓', 3], ['トランク', 3], ['前', 4], ['後ろ', 5], ['横の窓', 0], ['底', 6]];
const placeOf = (o, g) => {
  const x = o.x / 100, up = o.y > (g.yBelt + 0.04) * 100;
  return o.f === 6 ? 11 : o.f < 3 ? (up ? 10 : o.f) : o.f === 4 ? (up ? 4 : 8) : o.f === 5 ? (up ? 6 : 9) : x > g.zA ? 3 : x > g.zB ? 4 : x > g.zC ? 5 : x > g.zD ? 6 : 7;
};
const FRONT = 1, REAR = 2, hide = (o) => (o.f === 4 ? FRONT : o.f === 5 ? REAR : 0); // ステッカーを隠す物（tuning.js の GONE の番号）
function place(o, n, car, gone) {
  const g = car.spec.geo, S = car.model.shape, c = (v) => Math.round(v * 100), w = Math.max(1, (o.t === 0 ? (o.tx || '').length || 1 : 1) * 0.95 * o.a / 100), fit = (h, l) => { o.s = Math.max(3, Math.round(Math.min(Math.max(o.s, 20), h * 100, l * 100 / w))); };
  const win = n === 4 ? [g.zB, g.zA] : [g.zD, g.zC], hi = g.roofH - g.yBelt, mid = (g.yBelt + g.roofH) / 2, lay = (win[1] - win[0]) / Math.hypot(win[1] - win[0], hi) > 0.62; // lay: 寝ている窓は「上」の面、立っている窓は前・後ろの面に入る
  const f = (n === 4 || n === 6) && !lay ? (n === 4 ? 4 : 5) : PLACE[n][1];
  o.r = f === 3 ? (n > 5 ? 90 : -90) : o.f === 3 ? 0 : o.r; o.f = f; // 後ろの窓・トランクは、後ろから読める向き
  if (f === 6) { o.x = o.y = 0; fit(g.W * 0.5, g.L * 0.5); } else if (f === 3) {
    const L = n === 3 ? [g.zA, S.zF - 0.2] : n === 4 || n === 6 ? win : n === 5 ? [g.zC, g.zB] : [S.zR + 0.05, g.zD]; o.x = c((L[0] + L[1]) / 2); o.y = 0;
    fit(Math.max(0.1, (L[1] - L[0]) * (n === 4 || n === 6 ? 0.5 : 0.8)), g.W * (n === 5 ? g.tumble * 0.8 : n === 3 || n === 7 ? 0.7 : 0.6));
  } else if (n === 4 || n === 6) { o.x = 0; o.y = c(mid); fit(hi * 0.5, g.W * 0.6); } else if (f > 3) {
    const z = f === 4 ? S.zF - 0.05 : S.zR + 0.05, t = S.yt(z), b = S.yb(z), clear = (gone & hide(o)) === hide(o); o.x = 0; // 邪魔な物があるあいだは、その上のすき間に小さく貼る
    if (clear) { o.y = c((t + b) / 2); fit((t - b) * 0.6, g.W * 0.6); } else if (f === 4) { o.y = c(t - 0.06); fit(0.1, g.W * 0.35); } else { o.y = c(t - 0.1); fit(0.12, g.W * 0.3); }
  } else if (n === 10) { o.x = c((g.zB + g.zC) / 2); o.y = c(mid - 0.03); fit(hi * 0.55, Math.max(0.3, (g.zA - g.zD) * 0.5)); } else { o.x = 0; o.y = Math.round((g.clear + g.yBelt) * 55); }
}
const isPa = (tab) => tab === 'free', read = (tab, M) => (isPa(tab) ? readPa(M.pa) : readDk(M.dk)), write = (tab, M, L) => { if (isPa(tab)) M.pa = writePa(L); else M.dk = writeDk(L); };
const def = (F) => Object.fromEntries(F.map(([k, , , d]) => [k, d]));
const sl = (k, t, v, a, b, st, u) => `<label class="oc-vrow oc-trow"><span>${t}</span><input type="range" min="${a}" max="${b}" step="${st}" value="${v}" data-fr="${k}" data-u="${u}"><output>${v}${u}</output></label>`;
const seg = (k, t, v, L) => `<h4>${t}</h4><div class="oc-seg" data-fk="${k}">${L.map((n, i) => `<button type="button" data-v="${i}" class="${v === i ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const pal = (k, t, v, off) => `<h4>${t}</h4><div class="oc-pal" data-fc="${k}">${off ? `<button type="button" class="oc-off ${v < 0 ? 'on' : ''}" data-c="-1">${off}</button>` : ''}${PAL.map((c) => `<button type="button" data-c="${c}" style="background:${hex(c)}" class="${v === c ? 'on' : ''}"></button>`).join('')}<input type="color" value="${hex(v >= 0 ? v : 0xff2a6a)}" title="好きな色"></div>`;

export function freeHtml(tab, M, st, car) {
  const L = read(tab, M), pa = isPa(tab), T = pa ? PARTS : DECALS, max = pa ? MAX_PA : MAX_DK, g = car.spec.geo, o = L[st[tab] = Math.min(st[tab] ?? L.length - 1, L.length - 1)];
  const zl = Math.round(g.L * 50 + 250), xl = Math.round(g.W * 50 + 250), yl = Math.round(Math.max(g.roofH, g.boxH || 0) * 100 + 300);
  let h = `<p class="oc-note">${pa ? '好きな部品を、好きな場所・大きさ・向きで付けられます（飾りなので、ぶつかっても当たりません）' : '図形や文字を塗装に貼れます。あとに貼ったものほど上に重なります'}　1 個 ¥${pa ? PA_YEN : DK_YEN}・${L.length} / ${max} 個</p>`;
  if (L.length) h += `<h4>付けた物</h4><div class="oc-seg" data-fsel>${L.map((e, i) => `<button type="button" data-v="${i}" class="${e === o ? 'on' : ''}">${i + 1} ${esc(!pa && e.t === 0 ? e.tx || '文字' : T[e.t][0])}</button>`).join('')}</div>`;
  if (o) {
    h += `<p class="oc-note">車をタップすると、選んでいる物がその場所へ移ります</p><div class="oc-row"><button type="button" data-fdup>複製</button>${pa ? '' : '<button type="button" data-fup>上に重ねる</button><button type="button" data-fdn>下に重ねる</button>'}<button type="button" data-fdel>外す</button></div>`;
    if (pa) h += pal('c', '色', o.c, '初めの色') + seg('m', '質感', o.m, PA_MAT) + seg('mi', '左右の対にする', o.mi, ['1 個だけ', '左右に付ける'])
      + `<h4>大きさ</h4>${sl('s', '全体', o.s, 10, 1000, 5, '%')}${sl('sx', '横', o.sx, 10, 800, 5, '%')}${sl('sy', '高さ', o.sy, 10, 800, 5, '%')}${sl('sz', '奥行き', o.sz, 10, 800, 5, '%')}`
      + `<h4>場所</h4>${sl('x', '左右（＋で左）', o.x, -xl, xl, 1, 'cm')}${sl('y', '高さ', o.y, -20, yl, 1, 'cm')}${sl('z', '前後（＋で前）', o.z, -zl, zl, 1, 'cm')}`
      + `<h4>向き</h4>${sl('rx', '前後に倒す', o.rx, -180, 180, 1, '°')}${sl('ry', '横に回す', o.ry, -180, 180, 1, '°')}${sl('rz', '左右に倒す', o.rz, -180, 180, 1, '°')}`;
    else {
      const side = o.f < 4 || o.f === 6, flat = o.f === 3 || o.f === 6;
      h += (o.t === 0 ? `<h4>文字（14 文字まで）</h4><input class="oc-gtext" type="text" maxlength="14" data-ft value="${esc(o.tx || '')}" placeholder="文字" autocomplete="off">${seg('fo', '書体', o.fo, DK_FONT)}` : '')
        + pal('c', '色', o.c) + pal('o', 'ふちの色', o.o, 'なし') + `<h4>貼る場所</h4><div class="oc-seg" data-fpl>${PLACE.map((e, i) => `<button type="button" data-v="${i}" class="${placeOf(o, g) === i ? 'on' : ''}">${e[0]}</button>`).join('')}</div>${hide(o) & ~M.hb && placeOf(o, g) > 7 && canShape(car) ? `<div class="oc-row"><button type="button" data-fclr>邪魔なナンバーを外して大きく貼る</button></div>` : ''}`
        + `<h4>大きさ・向き</h4>${sl('s', '大きさ', o.s, 3, 600, 1, 'cm')}${sl('a', '横の伸び', o.a, 10, 800, 5, '%')}${sl('r', '回す', o.r, -180, 180, 1, '°')}`
        + `<h4>場所</h4>${side ? sl('x', '前後（＋で前）', o.x, -zl + 200, zl - 200, 1, 'cm') : sl('x', '左右（＋で左）', o.x, -xl + 200, xl - 200, 1, 'cm')}${flat ? sl('y', '左右（＋で左）', o.y, -xl + 200, xl - 200, 1, 'cm') : sl('y', '高さ', o.y, 0, yl - 280, 1, 'cm')}`;
    }
  }
  return h + `<h4>${pa ? '部品' : '図形'}を足す</h4>${L.length >= max ? '<p class="oc-note">これ以上は付けられません</p>' : `<div class="oc-seg" data-fadd>${T.map((e, i) => `<button type="button" data-v="${i}">＋ ${e[0]}</button>`).join('')}</div>`}`;
}

// live: 見本だけ直す、redo: 画面も作り直す
export function freeBind(e, tab, M, st, car, live, redo) {
  const q = (s) => e.querySelector(s), all = (s) => e.querySelectorAll(s), L = read(tab, M), pa = isPa(tab), i = st[tab], o = L[i], g = car.spec.geo;
  const put = (full) => { write(tab, M, L); (full ? redo : live)(); };
  all('[data-fsel] button').forEach((b) => { b.onclick = () => { st[tab] = Number(b.dataset.v); redo(); }; });
  all('[data-fadd] button').forEach((b) => { b.onclick = () => {
    const n = def(pa ? PA_F : DK_F); n.t = Number(b.dataset.v);
    if (pa) { n.y = Math.round((g.truck ? g.boxH : g.roofH) * 100); n.z = Math.round((g.truck ? g.boxZ - 1.5 : (g.zB + g.zC) / 2) * 100); } else { n.y = Math.round((g.clear + g.yBelt) * 55); if (n.t === 0) n.tx = 'GTA'; }
    L.push(n); st[tab] = L.length - 1; st.top = true; put(true);
  }; });
  st.pick = null;
  if (!o) return;
  const on = (s, f) => { const b = q(s); if (b) b.onclick = f; };
  on('[data-fdel]', () => { L.splice(i, 1); st[tab] = Math.max(0, i - 1); put(true); });
  on('[data-fdup]', () => { if (L.length >= (pa ? MAX_PA : MAX_DK)) return; const n = { ...o }; if (pa || o.f < 4) { if (pa) n.z -= 20; else n.x -= 20; } L.push(n); st[tab] = L.length - 1; put(true); });
  const swap = (j) => { if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; st[tab] = j; put(true); };
  on('[data-fup]', () => swap(i + 1)); on('[data-fdn]', () => swap(i - 1));
  all('[data-fpl] button').forEach((b) => { b.onclick = () => { place(o, Number(b.dataset.v), car, M.hb); put(true); }; });
  on('[data-fclr]', () => { M.hb |= hide(o); o.s = 60; place(o, o.f + 4, car, M.hb); put(true); });
  all('[data-fr]').forEach((r) => { r.oninput = () => { o[r.dataset.fr] = Number(r.value); r.nextElementSibling.textContent = r.value + r.dataset.u; put(false); }; });
  all('[data-fk] button').forEach((b) => { b.onclick = () => { const k = b.parentNode.dataset.fk, v = Number(b.dataset.v); o[k] = v; put(true); }; });
  all('[data-fc]').forEach((p) => { const k = p.dataset.fc, ip = p.querySelector('input'); p.querySelectorAll('button').forEach((b) => { b.onclick = () => { o[k] = Number(b.dataset.c); put(true); }; }); ip.oninput = () => { o[k] = parseInt(ip.value.slice(1), 16); put(false); }; ip.onchange = () => put(true); });
  const tx = q('[data-ft]'); if (tx) tx.oninput = (ev) => { if (ev.isComposing) return; o.tx = cleanText(tx.value); put(false); }; if (tx) tx.addEventListener('compositionend', () => { o.tx = cleanText(tx.value); put(false); });
  // 車の面 p（車の座標）・向き n へ移す
  st.pick = (p, n) => {
    const c = (v) => Math.round(v * 100);
    if (pa) {
      o.x = c(p.x); o.y = c(p.y); o.z = c(p.z);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(partQuat(o)); // 今の上の向きから、面の外向きへ起こす（回した分は残る）
      const r = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, n).multiply(partQuat(o))), d = (v) => Math.round(v * 180 / Math.PI); o.rx = d(r.x); o.ry = d(r.y); o.rz = d(r.z);
    } else {
      const f = n.y < -0.6 ? 6 : n.y > (p.y > g.yBelt + 0.04 && Math.abs(n.x) > Math.abs(n.z) ? 0.9 : 0.6) ? 3 : Math.abs(n.x) > Math.abs(n.z) ? (o.f === 0 ? 0 : n.x > 0 ? 1 : 2) : n.z > 0 ? 4 : 5;
      if (f !== o.f) face(o, f, g); o.f = f; o.x = c(f < 4 || f === 6 ? p.z : p.x); o.y = c(f === 3 || f === 6 ? p.x : p.y);
    }
    put(true);
  };
}
// 貼る面を変えたとき: その面のまん中へ。上の面の文字は、車の前に立って読める向きにする
function face(o, f, g) {
  const k = (v) => (v < 3 ? 0 : v); if (k(f) === k(o.f)) return;
  o.x = f === 3 ? Math.round((g.wb / 2 + g.zA) * 50) : 0; o.y = f === 3 || f === 6 ? 0 : Math.round((g.clear + g.yBelt) * 55);
  if (f === 3) o.r = -90; else if (o.f === 3) o.r = 0;
}
const ray = new THREE.Raycaster(), nd = new THREE.Vector2();
// 画面の点から車の表面をさがす → [車の座標の点, 面の向き]
export function pickCar(car, camera, canvas, px, py) {
  const r = canvas.getBoundingClientRect(); nd.set((px - r.left) / r.width * 2 - 1, 1 - (py - r.top) / r.height * 2);
  const grp = car.model.group; grp.updateMatrixWorld(true); ray.setFromCamera(nd, camera);
  const L = []; grp.traverse((o) => { if (o.isMesh && o.visible && !o.userData.free && !(o.material.blending === THREE.AdditiveBlending)) L.push(o); });
  const h = ray.intersectObjects(L, false)[0]; if (!h || !h.face) return null;
  const q = grp.getWorldQuaternion(new THREE.Quaternion()).invert(), n = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (n.dot(ray.ray.direction) > 0) n.negate();
  return [(h.object === car.model.deform[1] ? h.object : grp).worldToLocal(h.point.clone()), n.applyQuaternion(q)];
}
