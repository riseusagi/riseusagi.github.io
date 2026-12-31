// 地図の検索: 店・施設・駅・空港・地名・道の名前。店と施設は近い順に探し、地名の一覧は初めて使うときに少しずつ作る
import { G, cellInfo, segExists, lineCenter, streetName, placeName, coastDist, TYPE_NAME, TOWER_CELL } from './world.js';
import { SHOPS, shopAt, homePlace } from './places.js';
import { MS_SHOPS } from './mslot.js';
import { AIRFIELDS } from './airfield.js';
import { frame as railFrame } from './rail.js';

const LIM = 245, REACH = 90; // 島の端（区画の番号）・店と施設を探す範囲（区画）
// ほかの呼び方でも見つかるように
const ALIAS = {
  gun: '武器屋 銃 銃屋 武器 防弾ベスト', cloth: '洋服 衣装 着替え ふく', food: 'レストラン 食べ物 食事 ごはん 飯 回復', garage: '修理屋 塗装 改造 ガレージ 整備 修理工場', dealer: 'カーショップ 自動車 ディーラー',
  hospital: '医者 救急 びょういん', ms: 'モビルスーツ ms ロボット うらぶきや', home: '家 自宅 セーブ',
};
const FAC = {
  gas: ['ガソリンスタンド', '給油 ガソリン スタンド', '油', '#ff9a4a'], school: ['学校', 'がっこう グラウンド', '学', '#ffe08a'], church: ['教会', '', '教', '#e8dcc0'], super: ['スーパー', 'スーパーマーケット 買い物', 'ス', '#8ae07a'],
  mall: ['ショッピングモール', '買い物', 'モ', '#ff9ad0'], police: ['警察署', '交番', '警', '#5a8aff'], fire: ['消防署', '消防車', '消', '#ff5a4a'], stadium: ['スタジアム', '競技場', '競', '#7ae0d0'], heliport: ['ヘリポート', 'ヘリ ヘリコプター', 'ヘ', '#a0b8ff'], parking: ['駐車場', 'パーキング', 'Ｐ', '#9aa8c0'],
};
// かたかな・ひらがな・全角・中点・長音のちがいを気にしない
const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・\-ー_]/g, '');
const cat = (id, name, alias, icon, col) => ({ id, name, icon, col, keys: [name, ...alias.split(' ')].filter(Boolean).map(norm) });
const CATS = [...Object.entries(SHOPS).map(([k, s]) => cat(k, s.name, ALIAS[k] || '', s.icon, s.col)), ...Object.entries(FAC).map(([k, f]) => cat(k, ...f)), cat('station', '駅', 'えき 電車 地下鉄 でんしゃ', '駅', '#ffffff'), cat('airport', '空港', 'くうこう 飛行機 飛行場', '空', '#a0e0ff'), cat('tower', 'シンボルタワー', '塔 タワー 展望台', '塔', '#ffb07a')];
export const QUICK = ['food', 'gun', 'ms', 'hospital', 'garage', 'dealer', 'cloth', 'station', 'gas', 'airport'].map((k) => CATS.find((c) => c.id === k));

// 近い順: 自分のまわりの区画を四角い輪で広げていく
function nearest(kind, p, n) {
  const px = Math.floor(p.x / G), pz = Math.floor(p.z / G), out = [], shop = kind in SHOPS;
  const at = (x, z) => {
    if (Math.abs(x) > LIM || Math.abs(z) > LIM) return;
    if (shop) { const s = shopAt(x, z); if (s && s.kind === kind) out.push({ x: s.x, z: s.z }); return; }
    const c = cellInfo(x, z); if (c.fac !== kind) return; const b = c.block, mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2;
    out.push(b.S ? { x: mx, z: b.z0 + 2 } : b.N ? { x: mx, z: b.z1 - 2 } : b.W ? { x: b.x0 + 2, z: mz } : { x: b.x1 - 2, z: mz });
  };
  let end = REACH;
  for (let r = 0; r <= end; r++) {
    if (!r) at(px, pz); else for (let i = -r; i < r; i++) { at(px + i, pz - r); at(px + r, pz + i); at(px - i, pz + r); at(px - r, pz - i); }
    if (out.length >= n && end === REACH) end = Math.min(REACH, Math.ceil(r * 1.42) + 1); // 斜めのほうが遠いので、もう少し広げる
  }
  return out;
}
export class MapSearch {
  constructor(GM) { this.GM = GM; this.names = null; this.gz = -48; }
  stations() {
    if (this.st) return this.st; const f = {}, m = new Map();
    for (const L of this.GM.rail.mapLines()) for (const S of L.st) { railFrame(L, S.s, f); m.set(S.name + (f.x / 300 | 0) + ',' + (f.z / 300 | 0), { name: S.name + '駅', sub: L.name || '', x: f.x, z: f.z, icon: '駅', col: '#ffffff', key: norm(S.name + '駅') }); }
    return (this.st = [...m.values()]);
  }
  // 地名の一覧（500m ごと）。全部できたら true
  index(ms = 10) {
    if (this.names) return true; const M = (this.tmp ||= new Map()), t = performance.now();
    while (this.gz < 48) {
      const z = this.gz++ * 500 + 250;
      for (let i = -48; i < 48; i++) { const x = i * 500 + 250; if (coastDist(x, z) < 0) continue; const p = placeName(x, z); if (p.type === 19) continue; let e = M.get(p.key); if (!e) M.set(p.key, (e = { name: p.name, sub: TYPE_NAME[p.type] || '', L: [] })); e.L.push(x, z); }
      if (performance.now() - t > ms) return false;
    }
    this.names = [...M.values()].map((e) => { // まん中にいちばん近い点を、その場所の位置にする
      const n = e.L.length / 2; let mx = 0, mz = 0, b = null, bd = 1e18; for (let i = 0; i < n; i++) { mx += e.L[i * 2] / n; mz += e.L[i * 2 + 1] / n; }
      for (let i = 0; i < n; i++) { const d = (e.L[i * 2] - mx) ** 2 + (e.L[i * 2 + 1] - mz) ** 2; if (d < bd) { bd = d; b = i; } }
      return { name: e.name, sub: e.sub, x: e.L[b * 2], z: e.L[b * 2 + 1], icon: '地', col: '#c8d4ea', key: norm(e.name) };
    });
    this.tmp = null; return true;
  }
  // 道: 名前が合う道の、いちばん近い所
  streets(q, p) {
    const out = [], o = {};
    for (let a = 0; a < 2; a++) for (let i = -LIM; i <= LIM; i++) {
      const name = streetName(a, i); if (!norm(name).includes(q)) continue;
      const k0 = Math.floor((a ? p.x : p.z) / G);
      for (let d = 0; d < 80; d++) { const k = d & 1 ? k0 - (d + 1) / 2 : k0 + d / 2; if (Math.abs(k) > LIM || !segExists(a, i, k)) continue; lineCenter(a, i, (k + 0.5) * G, o); if (coastDist(o.x, o.z) < 0) continue; out.push({ name, sub: '道路', x: o.x, z: o.z, icon: '道', col: '#aab4c8', key: norm(name) }); break; }
    }
    return out;
  }
  find(text) {
    const q = norm(text), p = this.GM.focusPos(), dist = (o) => { o.d = Math.hypot(o.x - p.x, o.z - p.z); return o; }, by = (a, b) => a.d - b.d; if (!q) return [];
    // 種類の名前（ぴったり → 前から同じ → 途中に含む）
    const rank = (c) => Math.min(...c.keys.map((k) => (k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : q.length > 1 && k.length > 1 && q.includes(k) ? 3 : 9)));
    const C = CATS.map((c) => [rank(c), c]).filter((c) => c[0] < 9).sort((a, b) => a[0] - b[0]), best = C.length ? C[0][0] : 9, out = [];
    for (const [r, c] of C.slice(0, 3)) {
      const n = r === best ? 5 : 2, list = c.id === 'station' ? this.stations() : c.id === 'airport' ? AIRFIELDS : c.id === 'tower' ? [{ x: (TOWER_CELL[0] + 0.5) * G, z: (TOWER_CELL[1] + 0.5) * G }] : c.id === 'ms' ? MS_SHOPS.map((s) => shopAt(...s.c)).filter(Boolean) : c.id === 'home' ? [homePlace()].filter(Boolean) : nearest(c.id, p, n);
      out.push(...list.map((o) => dist({ name: o.name && (c.id === 'station' || c.id === 'airport') ? o.name : c.name, sub: c.id === 'station' ? o.sub : '', x: o.x, z: o.z, icon: c.icon, col: c.col, near: true })).sort(by).slice(0, n));
    }
    // 固有の名前
    if (best > 0 || !out.length) {
      const own = [...this.stations(), ...AIRFIELDS.map((a) => ({ name: a.name, sub: '空港', x: a.x, z: a.z, icon: '空', col: '#a0e0ff', key: norm(a.name) })), ...(this.names || []), ...(q.length > 1 ? this.streets(q, p) : [])];
      const hit = own.filter((o) => o.key.includes(q) && !out.some((e) => e.name === o.name && Math.hypot(e.x - o.x, e.z - o.z) < 5)).map((o) => dist({ ...o })).sort((a, b) => (a.key === q ? 0 : a.key.startsWith(q) ? 1 : 2) - (b.key === q ? 0 : b.key.startsWith(q) ? 1 : 2) || a.d - b.d);
      const cnt = {}; for (const o of hit) { if ((cnt[o.name] = (cnt[o.name] || 0) + 1) > 2) continue; out.push(o); if (out.length >= 24) break; } // 同じ名前の道は近い 2 本まで
    }
    // 店・施設には、どこにあるかの地名をつける
    for (const o of out) { if (o.near) { const n = placeName(o.x, o.z).name; o.sub = n === o.name ? '' : o.sub ? `${o.sub}・${n}` : n; } const a = Math.atan2(p.x - o.x, o.z - p.z); o.dir = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'][(Math.round(a / (Math.PI / 4)) + 8) % 8]; }
    return out;
  }
}
