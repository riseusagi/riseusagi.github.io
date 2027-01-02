// 修理・改造の店の「自由パーツ」「ステッカー」の画面（ui.js の garage から呼ぶ）。1 個選んで、スライダーか車をタップして置く
import * as THREE from 'three';
import { GONE } from './tuning.js';
import { markBlink } from './blinker.js';
import { PARTS, PA_MAT, PA_F, DECALS, DK_F, DK_FONT, MAX_PA, MAX_DK, PA_YEN, DK_YEN, PO_F, PO_YEN, readPo, writePo, readPa, writePa, readDk, writeDk, cleanText, partQuat, gunOf, gunLeft, FIRE, DYN, COND, alt, stickTo, stickPart } from './carfree.js';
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
  o.p = 0; const g = car.spec.geo, S = car.model.shape, c = (v) => Math.round(v * 100), w = Math.max(1, (o.t === 0 ? (o.tx || '').length || 1 : 1) * 0.95 * o.a / 100), fit = (h, l) => { o.s = Math.max(3, Math.round(Math.min(Math.max(o.s, 20), h * 100, l * 100 / w))); };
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
const mer3 = (o) => sl('pm', 'M メタリック', o.pm, 0, 100, 1, '%') + sl('pe', 'E 発光', o.pe, 0, 100, 1, '%') + sl('pr', 'R 粗さ', o.pr, 0, 100, 1, '%');
const seg = (k, t, v, L) => `<h4>${t}</h4><div class="oc-seg" data-fk="${k}">${L.map((n, i) => `<button type="button" data-v="${i}" class="${v === i ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const pal = (k, t, v, off) => `<h4>${t}</h4><div class="oc-pal" data-fc="${k}">${off ? `<button type="button" class="oc-off ${v < 0 ? 'on' : ''}" data-c="-1">${off}</button>` : ''}${PAL.map((c) => `<button type="button" data-c="${c}" style="background:${hex(c)}" class="${v === c ? 'on' : ''}"></button>`).join('')}<input type="color" value="${hex(v >= 0 ? v : 0xff2a6a)}" title="好きな色"></div>`;

// 手持ちの武器: 付けると手元から無くなり、外すと弾ごと戻る（本当に移すのは「決定」のとき: ui.js）
function gunHtml(M, st) {
  const n = gunLeft(st.guns || {}, st.pa0, M.pa), L = PARTS.map((e, i) => [e, i]).filter(([e]) => e[3] && n[e[3]] > 0);
  return `<h4>持っている武器を付ける</h4><p class="oc-note">付けて「決定」すると手持ちから無くなります。外して「決定」すると、弾ごと手元に戻ります。付けた武器は「条件で変える」で撃てるようにできます</p>${L.length ? `<div class="oc-seg" data-fgun>${L.map(([e, i]) => `<button type="button" data-v="${i}">＋ ${e[0]}</button>`).join('')}</div>` : '<p class="oc-note">付けられる武器を持っていません</p>'}`;
}
export function freeHtml(tab, M, st, car) {
  const L = read(tab, M), pa = isPa(tab), T = pa ? PARTS : DECALS, max = pa ? MAX_PA : MAX_DK, g = car.spec.geo, o = L[st[tab] = Math.min(st[tab] ?? L.length - 1, L.length - 1)];
  const zl = Math.round(g.L * 50 + 250), xl = Math.round(g.W * 50 + 250), yl = Math.round(Math.max(g.roofH, g.boxH || 0) * 100 + 300);
  let h = `<p class="oc-note">${pa ? '好きな部品を、好きな場所・大きさ・向きで付けられます' : '図形や文字を塗装に貼れます。あとに貼ったものほど上に重なります'}　1 個 ¥${pa ? PA_YEN : DK_YEN}・${L.length} / ${max} 個</p>`;
  if (pa) h += `<h4>自由パーツの当たり判定</h4><div class="oc-seg" data-fh><button type="button" data-v="0" class="${M.ph ? '' : 'on'}">なし（飾り）</button><button type="button" data-v="1" class="${M.ph ? 'on' : ''}">あり</button></div><p class="oc-note">${M.ph ? '壁・車・人・弾に当たります。上にも乗れます。地面に付く部品は引きずります' : 'ぶつかってもすり抜けます'}</p>`;
  if (L.length) h += `<h4>付けた物</h4><div class="oc-seg" data-fsel>${L.map((e, i) => `<button type="button" data-v="${i}" class="${e === o ? 'on' : ''}">${i + 1} ${esc(!pa && e.t === 0 ? e.tx || '文字' : T[e.t][0])}</button>`).join('')}</div>`;
  if (o) {
    const two = pa && o.k && st.two, w = two ? alt(o) : o; // two: 条件のときの状態を直している
    h += `<p class="oc-note">車をタップすると、選んでいる物がその場所へ移ります</p><div class="oc-row">${pa && gunOf(o) ? '' : '<button type="button" data-fdup>複製</button>'}${pa ? '' : '<button type="button" data-fup>上に重ねる</button><button type="button" data-fdn>下に重ねる</button>'}<button type="button" data-fdel>外す</button></div>`;
    if (pa) h += `<h4>条件で変える</h4><p class="oc-note">選んだ条件のあいだだけ、向き・場所・大きさ・質感${gunOf(o) ? 'や、武器を撃つかどうか' : ''}が変わります</p><div class="oc-seg" data-fk="k">${COND.map((n, i) => `<button type="button" data-v="${i}" class="${o.k === i ? 'on' : ''}">${n}</button>`).join('')}</div>`
      + (o.k && gunOf(o) ? seg('fw', '武器を撃つか', o.fw, FIRE) + `<p class="oc-note">自分が運転しているとき、銃口の向きへ撃ちます。残りの弾 ${o.am}</p>` : '')
      + (o.k ? `${o.k === 1 ? sl('kv', '速度', o.kv, 5, 400, 5, 'km/h') : ''}${sl('kt', '変わる時間（×0.1 秒）', o.kt, 0, 50, 1, '')}<h4>どちらの状態を直すか</h4><div class="oc-seg" data-ftwo><button type="button" data-v="0" class="${two ? '' : 'on'}">ふだん</button><button type="button" data-v="1" class="${two ? 'on' : ''}">条件のとき</button></div>${two ? `<p class="oc-note">下の大きさ・場所・向き${o.m === 4 ? '・質感' : ''}は、条件のときの値です。車もその状態で見えます${o.m === 4 ? '' : '。質感も変えるには、「ふだん」の質感を「自分で決める（MER）」にしてください'}</p><div class="oc-row"><button type="button" data-fsame>ふだんと同じに戻す</button></div>` : ''}` : '')
      + (two ? '' : pal('c', '色', o.c, '初めの色') + seg('m', '質感', o.m, PA_MAT)) + (o.m === 4 ? mer3(w) : '') + (two || gunOf(o) ? '' : seg('mi', '左右の対にする', o.mi, ['1 個だけ', '左右に付ける']))
      + `<h4>大きさ</h4>${sl('s', '全体', w.s, 10, 1000, 5, '%')}${sl('sx', '横', w.sx, 10, 800, 5, '%')}${sl('sy', '高さ', w.sy, 10, 800, 5, '%')}${sl('sz', '奥行き', w.sz, 10, 800, 5, '%')}`
      + `<h4>場所</h4>${sl('x', '左右（＋で左）', w.x, -xl, xl, 1, 'cm')}${sl('y', '高さ', w.y, -20, yl, 1, 'cm')}${sl('z', '前後（＋で前）', w.z, -zl, zl, 1, 'cm')}`
      + `<h4>向き</h4>${sl('rx', '前後に倒す', w.rx, -180, 180, 1, '°')}${sl('ry', '横に回す', w.ry, -180, 180, 1, '°')}${sl('rz', '左右に倒す', w.rz, -180, 180, 1, '°')}`;
    else {
      const PA = readPa(M.pa), side = o.f < 4 || o.f === 6, flat = o.f === 3 || o.f === 6;
      h += (o.t === 0 ? `<h4>文字（14 文字まで）</h4><input class="oc-gtext" type="text" maxlength="14" data-ft value="${esc(o.tx || '')}" placeholder="文字" autocomplete="off">${seg('fo', '書体', o.fo, DK_FONT)}` : '')
        + pal('c', '色', o.c) + pal('o', 'ふちの色', o.o, 'なし') + `<h4>貼る場所</h4><div class="oc-seg" data-fpl>${PLACE.map((e, i) => `<button type="button" data-v="${i}" class="${!o.p && placeOf(o, g) === i ? 'on' : ''}">${e[0]}</button>`).join('')}</div>${PA.length ? `<h4>自由パーツに貼る</h4><div class="oc-seg" data-fpt>${PA.map((e, i) => `<button type="button" data-v="${i}" class="${o.p === i + 1 ? 'on' : ''}">${i + 1} ${PARTS[e.t][0]}</button>`).join('')}</div>` : ''}${!o.p && hide(o) & ~M.hb && placeOf(o, g) > 7 && canShape(car) ? `<div class="oc-row"><button type="button" data-fclr>邪魔なナンバーを外して大きく貼る</button></div>` : ''}`
        + `<h4>大きさ・向き</h4>${sl('s', '大きさ', o.s, 3, 600, 1, 'cm')}${sl('a', '横の伸び', o.a, 10, 800, 5, '%')}${sl('r', '回す', o.r, -180, 180, 1, '°')}`
        + seg('m', '質感', o.m, ['そのまま', '自分で決める（MER）']) + (o.m === 1 ? mer3(o) : '')
        + (o.p ? `<h4>部品の中の場所</h4>${sl('lx', '左右', o.lx, -1000, 1000, 5, 'mm')}${sl('ly', '高さ', o.ly, -1000, 1000, 5, 'mm')}${sl('lz', '前後', o.lz, -1000, 1000, 5, 'mm')}<h4>貼る面の向き</h4>${sl('na', '横', o.na, -180, 180, 1, '°')}${sl('ne', '上下', o.ne, -90, 90, 1, '°')}` : `<h4>場所</h4>${side ? sl('x', '前後（＋で前）', o.x, -zl + 200, zl - 200, 1, 'cm') : sl('x', '左右（＋で左）', o.x, -xl + 200, xl - 200, 1, 'cm')}${flat ? sl('y', '左右（＋で左）', o.y, -xl + 200, xl - 200, 1, 'cm') : sl('y', '高さ', o.y, 0, yl - 280, 1, 'cm')}`);
    }
  }
  return h + `<h4>${pa ? '部品' : '図形'}を足す</h4>${L.length >= max ? '<p class="oc-note">これ以上は付けられません</p>' : `<div class="oc-seg" data-fadd>${T.map((e, i) => pa && e[3] ? '' : `<button type="button" data-v="${i}">＋ ${e[0]}</button>`).join('')}</div>${pa ? gunHtml(M, st) : ''}`}`;
}

// live: 見本だけ直す、redo: 画面も作り直す
export function freeBind(e, tab, M, st, car, live, redo, alive) {
  const q = (s) => e.querySelector(s), all = (s) => e.querySelectorAll(s), L = read(tab, M), pa = isPa(tab), i = st[tab], o = L[i], g = car.spec.geo;
  const put = (full) => { write(tab, M, L); (full ? redo : live)(); };
  all('[data-fsel] button').forEach((b) => { b.onclick = () => { st[tab] = Number(b.dataset.v); redo(); }; });
  all('[data-fh] button').forEach((b) => { b.onclick = () => { M.ph = Number(b.dataset.v); redo(); }; });
  all('[data-fadd] button, [data-fgun] button').forEach((b) => { b.onclick = () => {
    const n = def(pa ? PA_F : DK_F); n.t = Number(b.dataset.v);
    if (pa) { n.y = Math.round((g.truck ? g.boxH : g.roofH) * 100); n.z = Math.round((g.truck ? g.boxZ - 1.5 : (g.zB + g.zC) / 2) * 100); } else { n.y = Math.round((g.clear + g.yBelt) * 55); if (n.t === 0) n.tx = 'GTA'; }
    const gk = pa && gunOf(n); if (gk) { n.mi = 0; n.s = gk === 'pistol' ? 200 : 130; n.am = Math.max(0, (st.guns[gk] ?? (readPa(st.pa0).find((q) => gunOf(q) === gk) || {}).am) || 0); }
    L.push(n); st[tab] = L.length - 1; st.top = true; put(true);
  }; });
  st.pick = null;
  // 見本の状態: 選んでいる部品だけ「条件のとき」にできる。ほかはふだんの状態
  car._pcEd = () => { if (!alive()) { car._pcEd = null; return null; } return { i: pa ? i : -1, on: !!(pa && st.two) }; };
  if (!o) return;
  const two = pa && o.k && st.two, put1 = (k, v) => { if (two && DYN.includes(k)) o['d' + k] = v - o[k]; else o[k] = v; };
  all('[data-ftwo] button').forEach((b) => { b.onclick = () => { st.two = b.dataset.v === '1'; redo(); }; });
  const sm = q('[data-fsame]'); if (sm) sm.onclick = () => { for (const k of DYN) o['d' + k] = 0; put(true); };
  const on = (s, f) => { const b = q(s); if (b) b.onclick = f; };
  on('[data-fdel]', () => { L.splice(i, 1); if (pa) M.dk = writeDk(readDk(M.dk).filter((d) => d.p !== i + 1).map((d) => (d.p > i + 1 ? { ...d, p: d.p - 1 } : d))); // 外した部品のステッカーも外す
    st[tab] = Math.max(0, i - 1); put(true); });
  on('[data-fdup]', () => { if (L.length >= (pa ? MAX_PA : MAX_DK)) return; const n = { ...o }; if (!pa && o.p) n.lx += 40; else if (pa || o.f < 4) { if (pa) n.z -= 20; else n.x -= 20; } L.push(n); st[tab] = L.length - 1; put(true); });
  const swap = (j) => { if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; st[tab] = j; put(true); };
  on('[data-fup]', () => swap(i + 1)); on('[data-fdn]', () => swap(i - 1));
  all('[data-fpl] button').forEach((b) => { b.onclick = () => { place(o, Number(b.dataset.v), car, M.hb); put(true); }; });
  all('[data-fpt] button').forEach((b) => { b.onclick = () => { const k = Number(b.dataset.v); stickPart(o, readPa(M.pa)[k], k); put(true); }; });
  on('[data-fclr]', () => { M.hb |= hide(o); o.s = 60; place(o, o.f + 4, car, M.hb); put(true); });
  all('[data-fr]').forEach((r) => { r.oninput = () => { put1(r.dataset.fr, Number(r.value)); r.nextElementSibling.textContent = r.value + r.dataset.u; put(false); }; });
  all('[data-fk] button').forEach((b) => { b.onclick = () => { const k = b.parentNode.dataset.fk, v = Number(b.dataset.v); o[k] = v; put(true); }; });
  all('[data-fc]').forEach((p) => { const k = p.dataset.fc, ip = p.querySelector('input'); p.querySelectorAll('button').forEach((b) => { b.onclick = () => { o[k] = Number(b.dataset.c); put(true); }; }); ip.oninput = () => { o[k] = parseInt(ip.value.slice(1), 16); put(false); }; ip.onchange = () => put(true); });
  const tx = q('[data-ft]'); if (tx) tx.oninput = (ev) => { if (ev.isComposing) return; o.tx = cleanText(tx.value); put(false); }; if (tx) tx.addEventListener('compositionend', () => { o.tx = cleanText(tx.value); put(false); });
  // 車の面 p（車の座標）・向き n へ移す
  st.pick = (p, n, h) => {
    const c = (v) => Math.round(v * 100);
    if (!pa && h) { // 自由パーツの上
      if (h[1]) { p.x = -p.x; n.x = -n.x; } stickTo(o, readPa(M.pa)[h[0]], h[0], p, n);
    } else if (pa) {
      const w = two ? alt(o) : o; put1('x', c(p.x)); put1('y', c(p.y)); put1('z', c(p.z));
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(partQuat(w)); // 今の上の向きから、面の外向きへ起こす（回した分は残る）
      const r = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, n).multiply(partQuat(w))), d = (v) => Math.round(v * 180 / Math.PI); put1('rx', d(r.x)); put1('ry', d(r.y)); put1('rz', d(r.z));
    } else {
      const f = n.y < -0.6 ? 6 : n.y > (p.y > g.yBelt + 0.04 && Math.abs(n.x) > Math.abs(n.z) ? 0.9 : 0.6) ? 3 : Math.abs(n.x) > Math.abs(n.z) ? (o.f === 0 ? 0 : n.x > 0 ? 1 : 2) : n.z > 0 ? 4 : 5;
      o.p = 0; if (f !== o.f) face(o, f, g); o.f = f; o.x = c(f < 4 || f === 6 ? p.z : p.x); o.y = c(f === 3 || f === 6 ? p.x : p.y);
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
// 画面の点から車の表面をさがす → [車の座標の点, 面の向き, 自由パーツなら [番号, 左右の対の反対側か]]（free: 自由パーツもさがす）
export function pickCar(car, camera, canvas, px, py, free) {
  const r = canvas.getBoundingClientRect(); nd.set((px - r.left) / r.width * 2 - 1, 1 - (py - r.top) / r.height * 2);
  const grp = car.model.group; grp.updateMatrixWorld(true); ray.setFromCamera(nd, camera);
  const L = []; grp.traverse((o) => { if (o.isMesh && o.visible && (!o.userData.free || (free && o.userData.rng)) && !(o.material.blending === THREE.AdditiveBlending)) L.push(o); });
  const h = ray.intersectObjects(L, false)[0]; if (!h || !h.face) return null;
  const q = grp.getWorldQuaternion(new THREE.Quaternion()).invert(), n = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (n.dot(ray.ray.direction) > 0) n.negate();
  const r3 = h.object.userData.rng, pt = r3 && r3.find((e) => h.faceIndex * 3 < e[1]);
  return [(h.object === car.model.deform[1] ? h.object : grp).worldToLocal(h.point.clone()), n.applyQuaternion(q), pt && [pt[2], pt[3]]];
}

// ---------------------------------------------------------------- 元から付いている物の位置（mods.hp）
const PAIR = new Set([4, 5, 6, 7, 11, 13, 15]), OUT = { 0: 1, 2: 1, 3: 1, 4: 1, 13: 1, 1: -1, 5: -1, 6: -1, 8: -1, 15: -1 }; // OUT: 面に合わせて向きを変える物（1 前向き・-1 後ろ向き）
const posList = (M, car) => { const g = car.spec.geo, L = []; for (const [b, t, f] of GONE) { if (b === 14 || M.hb >> b & 1 || (f && !f(g, car.spec))) continue; if (b === 13) L.push([13, 'ウィンカー（前）'], [15, 'ウィンカー（後ろ）']); else L.push([b, t]); } return L.sort((a, b) => (b[0] === 4) - (a[0] === 4)); };
const posOf = (M, b) => readPo(M.hp).find((o) => o.b === b) || { ...def(PO_F), b };
export function posHtml(M, st, car) {
  const L = posList(M, car), g = car.spec.geo; if (!L.length) return '<p class="oc-note">動かせる物がありません（「外装」で全部外しています）</p>';
  if (!L.some((e) => e[0] === st.pos)) st.pos = L[0][0];
  const o = posOf(M, st.pos), ids = new Set(readPo(M.hp).map((e) => e.b)), pair = PAIR.has(o.b) || (o.b === 8 && g.sporty), zl = Math.round(g.L * 100 + 150), xl = Math.round(g.W * 50 + 200), yl = Math.round(Math.max(g.roofH, g.boxH || 0) * 100 + 150), bk = o.b === 13 || o.b === 15;
  return `<p class="oc-note">元から付いている物を、好きな場所へ動かせます　1 種類 ¥${PO_YEN}</p><h4>動かす物</h4><div class="oc-seg" data-psel>${L.map(([b, t]) => `<button type="button" data-v="${b}" class="${b === o.b ? 'on' : ''}">${t}${ids.has(b) ? ' ＊' : ''}</button>`).join('')}</div>`
    + `<p class="oc-note">車をタップすると、選んでいる物がその場所へ移ります${pair ? '（左右いっしょに動きます）' : ''}</p>${ids.has(o.b) ? '<div class="oc-row"><button type="button" data-preset>元の位置に戻す</button></div>' : ''}`
    + `<h4>場所（元の位置から）</h4>${sl('x', pair ? '左右（＋で外側）' : '左右（＋で左）', o.x, -xl, xl, 1, 'cm')}${sl('y', '高さ', o.y, -150, yl, 1, 'cm')}${sl('z', '前後（＋で前）', o.z, -zl, zl, 1, 'cm')}`
    + `<h4>大きさ${bk ? '' : '・向き'}</h4>${sl('s', '大きさ', o.s, 20, 1000, 5, '%')}${bk ? '' : sl('rx', '前後に倒す', o.rx, -180, 180, 1, '°') + sl('ry', '横に回す', o.ry, -180, 180, 1, '°') + sl('rz', '左右に倒す', o.rz, -180, 180, 1, '°')}`;
}
export function posBind(e, M, st, car, live, redo, alive) {
  const all = (s) => e.querySelectorAll(s), b = st.pos, o = posOf(M, b); st.pick = null;
  const mark = () => markBlink(car, b === 13 ? 0 : b === 15 ? 1 : -1, alive); mark();
  const put = (full) => { M.hp = writePo([...readPo(M.hp).filter((q) => q.b !== b), o]); if (full) redo(); else { live(); if (b === 13 || b === 15) requestAnimationFrame(mark); } };
  all('[data-psel] button').forEach((q) => { q.onclick = () => { st.pos = Number(q.dataset.v); redo(); }; });
  const rs = e.querySelector('[data-preset]'); if (rs) rs.onclick = () => { Object.assign(o, def(PO_F), { b }); put(true); };
  all('[data-fr]').forEach((r) => { r.oninput = () => { o[r.dataset.fr] = Number(r.value); r.nextElementSibling.textContent = r.value + r.dataset.u; put(false); }; });
  st.pick = (p, n) => {
    const B = car.model.posBase && car.model.posBase[b]; if (!B) return;
    const c = (v) => Math.round(v * 100), d = (v) => Math.round(v * 180 / Math.PI), k = B.pair && p.x < 0 ? -1 : 1, q = b === 0 || b === 1 ? 0.02 : 0;
    o.x = c((p.x + n.x * q) * k - B.x); o.y = c(p.y + n.y * q - B.y); o.z = c(p.z + n.z * q - B.z);
    const s = OUT[b]; if (s && b !== 13 && b !== 15) { o.ry = Math.abs(n.y) > 0.85 ? 0 : d(Math.atan2(n.x * k * s, n.z * s)); o.rx = d(-s * Math.asin(Math.max(-1, Math.min(1, n.y)))); }
    put(true);
  };
}
