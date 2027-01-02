// 修理・改造の店の「自由パーツ」「ステッカー」の画面（ui.js の garage から呼ぶ）。1 個選んで、スライダーか車をタップして置く
import * as THREE from 'three';
import { PARTS, PA_MAT, PA_F, DECALS, DK_F, DK_FACE, DK_FONT, MAX_PA, MAX_DK, PA_YEN, DK_YEN, readPa, writePa, readDk, writeDk, cleanText, partQuat } from './carfree.js';

const PAL = [0xffffff, 0x111214, 0xc4161c, 0xff7a1a, 0xffd23c, 0x3cff6a, 0x2af0ff, 0x1b4fd1, 0x7a3cff, 0xff2a6a, 0xd8b13c];
const hex = (c) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0'), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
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
      const side = o.f < 4;
      h += (o.t === 0 ? `<h4>文字（14 文字まで）</h4><input class="oc-gtext" type="text" maxlength="14" data-ft value="${esc(o.tx || '')}" placeholder="文字" autocomplete="off">${seg('fo', '書体', o.fo, DK_FONT)}` : '')
        + pal('c', '色', o.c) + pal('o', 'ふちの色', o.o, 'なし') + seg('f', '貼る面', o.f, DK_FACE)
        + `<h4>大きさ・向き</h4>${sl('s', '大きさ', o.s, 3, 600, 1, 'cm')}${sl('a', '横の伸び', o.a, 10, 800, 5, '%')}${sl('r', '回す', o.r, -180, 180, 1, '°')}`
        + `<h4>場所</h4>${side ? sl('x', '前後（＋で前）', o.x, -zl + 200, zl - 200, 1, 'cm') : sl('x', '左右（＋で左）', o.x, -xl + 200, xl - 200, 1, 'cm')}${o.f === 3 ? sl('y', '左右（＋で左）', o.y, -xl + 200, xl - 200, 1, 'cm') : sl('y', '高さ', o.y, 0, yl - 280, 1, 'cm')}`;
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
  all('[data-fr]').forEach((r) => { r.oninput = () => { o[r.dataset.fr] = Number(r.value); r.nextElementSibling.textContent = r.value + r.dataset.u; put(false); }; });
  all('[data-fk] button').forEach((b) => { b.onclick = () => { const k = b.parentNode.dataset.fk, v = Number(b.dataset.v); if (k === 'f') face(o, v, g); o[k] = v; put(true); }; });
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
      const f = n.y > 0.6 ? 3 : Math.abs(n.x) > Math.abs(n.z) ? (o.f === 0 ? 0 : n.x > 0 ? 1 : 2) : n.z > 0 ? 4 : 5;
      if (f !== o.f) face(o, f, g); o.f = f; o.x = c(f < 4 ? p.z : p.x); o.y = c(f === 3 ? p.x : p.y);
    }
    put(true);
  };
}
// 貼る面を変えたとき: その面のまん中へ。上の面の文字は、車の前に立って読める向きにする
function face(o, f, g) {
  const k = (v) => (v < 3 ? 0 : v); if (k(f) === k(o.f)) return;
  o.x = f === 3 ? Math.round((g.wb / 2 + g.zA) * 50) : 0; o.y = f === 3 ? 0 : Math.round((g.clear + g.yBelt) * 55);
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
  return [grp.worldToLocal(h.point.clone()), n.applyQuaternion(q)];
}
