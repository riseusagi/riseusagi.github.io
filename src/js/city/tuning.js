// 車の改造（修理・塗装の店）: 性能・足まわりのセッティング・塗装と模様・外装・ホイール・光。
// car.mods は MOD_DEF と同じ形（ふつうの車は null）。登録した車は CS.cars に一緒に保存し、オンラインでは変えた所だけ送る（packMods）
import { HOLE, cabin } from './opencab.js';
import * as THREE from 'three';
import { patchPaint, setPattern, setDecals, buildParts, wheelDesign, plateTexture, neonTexture } from './tuneparts.js';
import { tunable, reshape } from './carshape.js';
import { PA_YEN, DK_YEN, PO_YEN, cleanPa, cleanDk, cleanPo, changed, buildFree, paintDecals, decalTexture, decalBox, hasMer, buildPartDecals, linkCond, linkHits, GLOW_MARK, readPa, writePa, readDk, writeDk } from './carfree.js';

// 初めの値。mm・me・mr: 自分で決める PBR の MER（メタリック・発光・粗さ 0〜100）で、-1 なら仕上げ（f）のまま。色は -1 が「なし・元のまま」
export const MOD_DEF = {
  // 性能
  en: 0, e: 0, tb: 0, nt: 0, b: 0, t: 0, dv: 0, h: 0, wt: 0,
  // セッティング（スライダー）
  hf: 0, hr: 0, sk: 100, dm: 100, rl: 100, gx: 100, bb: 0, gf: 100, gb: 100, df: 0, sa: 100, tc: 1, ab: 1, ca: 1,
  // 車体の形（%）・自由に置いた部品・ステッカー（carfree.js の文字列）
  bl: 100, bw: 100, bh: 100, xf: 100, xr: 100, xn: 100, xe: 100, xh: 100, xt: 100, xc: 100, hb: 0, xp: 0, xl: 100, xb: 100, xd: 100, xg: 100, xm: 100, xo: 100, xs: 100, as: 100, hs: 100, rs: 100, pa: '', dk: '', hp: '', ph: 0,
  // 塗装
  f: 0, mm: -1, me: -1, mr: -1, pt: 0, pc: 0xffffff, ps: 100, rc: -1, pe: -1,
  // 外装
  fb: 0, ss: 0, rb: 0, of: 0, ho: 0, ro: 0, s: 0, sh: 100, sw: 100, ex: 0, ac: 0, kc: 0, kk: 0xd8b13c, rh: 100, pl: '', em: 0, vz: 0, mf: 0, sn: 0, bt: 0,
  // ホイール
  lc: -1, lh: 40, uc: -1, fc: -1, gc: -1, wd: 0, wc: -1, yc: -1, ws: 100, ww: 100, tw: 0, cb: 0, cc: -1, sm: -1,
  // 光・窓・音
  n: -1, nm: 0, n2: 0x2af0ff, hc: -1, tl: -1, nc: -1, w: 0, wk: 0x7a3cff, hn: 0, ep: 100,
};
const COL = 0xffffff;
// 値の範囲（オンラインで届いた値もここで直す）
const RANGE = {
  en: [0, 7], bl: [60, 250], bw: [60, 250], bh: [70, 300],
  hb: [0, 32767], xf: [50, 400], xr: [50, 400], xn: [40, 160], xe: [40, 160], xh: [50, 250], xt: [50, 250], xc: [40, 250], xp: [-300, 300], xl: [20, 300], xb: [40, 250], xd: [30, 500], xg: [30, 500], xm: [30, 800], xo: [40, 300], xs: [40, 600], as: [30, 800], hs: [40, 400], rs: [40, 500],
  e: [0, 5], tb: [0, 3], nt: [0, 3], b: [0, 3], t: [0, 5], dv: [0, 3], h: [-1, 2], wt: [0, 3],
  hf: [-40, 300], hr: [-40, 300], sk: [60, 250], dm: [50, 220], rl: [0, 300], gx: [60, 160], bb: [-30, 30], gf: [50, 110], gb: [50, 110], df: [0, 100], sa: [60, 170], tc: [0, 1], ab: [0, 1], ca: [0, 1],
  ph: [0, 1], f: [0, 6], mm: [-1, 100], me: [-1, 100], mr: [-1, 100], pt: [0, 18], pc: [0, COL], ps: [40, 250], rc: [-1, COL], pe: [-1, COL],
  fb: [0, 8], ss: [0, 5], rb: [0, 5], of: [0, 4], ho: [0, 7], ro: [0, 10], s: [0, 9], sh: [50, 1000], sw: [60, 300], ex: [0, 9], ac: [0, 12], kc: [0, 6], em: [0, 4], vz: [0, 2], mf: [0, 2], sn: [0, 1], bt: [0, 2], kk: [0, COL], rh: [50, 250],
  lc: [-1, COL], lh: [5, 100], uc: [-1, COL], fc: [-1, COL], gc: [-1, COL], wd: [0, 13], wc: [-1, COL], yc: [-1, COL], ws: [70, 300], ww: [50, 400], tw: [0, 120], cb: [-20, 45], cc: [-1, COL], sm: [-1, COL],
  n: [-1, COL], nm: [0, 5], n2: [0, COL], hc: [-1, COL], tl: [-1, COL], nc: [-1, COL], w: [0, 9], wk: [0, COL], hn: [0, 10], ep: [60, 150],
};
const KEYS = Object.keys(MOD_DEF);
export const NEONS = [0xff2a6a, 0x2af0ff, 0x7a3cff, 0x3cff6a, 0xffd23c, 0xff7a1a, 0xffffff];

// ナンバーの文字: 記号などは消して 8 文字まで
export const cleanPlate = (s) => (typeof s === 'string' ? Array.from(s.replace(/[^\p{L}\p{N}・ー\- ]/gu, '')).slice(0, 8).join('') : '');
export function cleanMods(o) {
  if (!o || typeof o !== 'object') return null;
  const m = { ...MOD_DEF };
  for (const [k, [a, b]] of Object.entries(RANGE)) { if (o[k] === undefined || o[k] === null) continue; const v = Number(o[k]); if (Number.isFinite(v)) m[k] = Math.max(a, Math.min(b, Math.round(v))); }
  if (m.mm < 0 || m.me < 0 || m.mr < 0) m.mm = m.me = m.mr = -1; // MER は 3 つそろって使う
  m.pl = cleanPlate(o.pl); m.pa = cleanPa(o.pa); m.dk = cleanDk(o.dk); m.hp = cleanPo(o.hp);
  if (m.ph) { m.ph = 0; m.pa = writePa(readPa(m.pa).map((p) => ({ ...p, ht: 1 }))); } // 前の版（2027-01-02）は車ごとの切り替えだった: 全部の部品を「あり」にする
  return isDefault(m) ? null : m;
}
export function isDefault(m) { return !m || KEYS.every((k) => m[k] === MOD_DEF[k]); }
export function modsKey(m) { return m ? KEYS.map((k) => (m[k] === MOD_DEF[k] ? '' : m[k])).join(',') : ''; }
// 変えた所だけの小さな形（送る・保存する用。cleanMods で元に戻る）
export function packMods(m) { if (!m) return null; const o = {}; for (const k of KEYS) if (m[k] !== MOD_DEF[k]) o[k] = m[k]; return o; }

// ---------------------------------------------------------------- 店の品ぞろえ（ui.js の garage がこの表から画面を作る）
// 段階: { k, t, o: [[値, 名前, 値段]] }　色: { k, t, c: 値段, off: 「なし」の名前 }　スライダー: { k, t, r: [最小, 最大, きざみ], p: 値段, u: 単位 }　if: 出す条件
const SW = (t, k) => ({ k, t, o: [[1, 'あり', 0], [0, 'なし', 0]] });
const Z = (k, t, a, b, f) => ({ k, t, r: [a, b, 2], p: 1500, u: '%', ...(f ? { if: f } : null) });
// 元から付いていて、外せる物: [番号（hb のビット）, 名前, 出す条件]。番号は carmodel.js・funcars.js・blinker.js と同じ
export const GONE = [[0, 'ナンバー（前）'], [1, 'ナンバー（後ろ）'], [2, 'グリル'], [3, '前の下の開口部'], [4, 'ヘッドライト'], [5, 'テールランプ'], [6, 'バックランプ'], [13, 'ウィンカー'], [7, 'ミラー'], [8, 'マフラー'],
  [9, '元のスポイラー', (g) => g.spoiler], [10, '元のボンネットの吸気口', (g) => g.scoop], [11, '屋根のレール', (g) => g.rack], [12, '屋根の表示灯', (g) => g.taxi], [14, 'ロケットの羽', (g, sp) => sp.rocket]];
export const SHOP = {
  form: [
    { k: 'bl', t: '車体の長さ', r: [60, 250, 2], p: 6000, u: '%' }, { k: 'bw', t: '車体の幅', r: [60, 250, 2], p: 6000, u: '%' }, { k: 'bh', t: '車体の高さ', r: [70, 300, 2], p: 6000, u: '%' },
    { hd: '屋根・キャビン' },
    { k: 'rh', t: '屋根の高さ', r: [50, 250, 2], p: 2500, u: '%', if: (m, g) => !g.truck && !g.rack && !g.taxi },
    Z('xl', '屋根の長さ', 20, 300), Z('xb', '屋根の幅', 40, 250), Z('xc', 'キャビンの長さ', 40, 250), { k: 'xp', t: 'キャビンの位置（＋で前）', r: [-300, 300, 2], p: 1500, u: 'cm' },
    { hd: '前' }, Z('xf', 'ボンネットの長さ', 50, 400), Z('xh', 'ボンネットの高さ', 50, 250), Z('xn', '鼻先の幅', 40, 160), Z('xd', 'ヘッドライトの大きさ', 30, 500),
    { hd: '後ろ' }, Z('xr', 'トランクの長さ', 50, 400), Z('xt', 'トランクの高さ', 50, 250), Z('xe', '後ろの幅', 40, 160), Z('xg', 'テールランプの大きさ', 30, 500), { ...Z('xo', '荷台の箱の高さ', 40, 300), if: (m, g) => g.truck },
    { hd: '横' }, Z('xm', 'ミラーの大きさ', 30, 800),
  ],
  body: [
    { k: 'hb', t: '元から付いている物', bits: GONE },
    { k: 'fb', t: 'フロント', o: [[0, 'ノーマル', 0], [1, 'リップ', 900], [2, 'スプリッター', 1800], [3, 'カナード付き', 2600], [4, 'バンパーガード', 1500], [5, 'エアダム', 2000], [6, 'フォグランプ', 1600], [7, '牽引フック', 1100], [8, 'ウインチ', 2200]] },
    { k: 'ss', t: 'サイド', o: [[0, 'ノーマル', 0], [1, 'スカート', 900], [2, '張り出し', 1600], [3, 'ステップ', 1000], [4, '縦フィン', 1800], [5, '深いスカート', 1700]] },
    { k: 'rb', t: 'リア', o: [[0, 'ノーマル', 0], [1, 'アンダー', 900], [2, 'ディフューザー', 2200], [3, 'バンパーガード', 1300], [4, '大型ディフューザー', 3400], [5, '牽引フック', 1100]] },
    { k: 'of', t: 'オーバーフェンダー', o: [[0, 'なし', 0], [1, '細め', 1500], [2, '太め', 2600], [3, 'ビス留め', 3200], [4, '超ワイド', 4200]] },
    { k: 'ho', t: 'ボンネット', o: [[0, 'ノーマル', 0], [1, 'スクープ', 1200], [2, 'ダクト', 1400], [3, 'エンジンむき出し', 4800], [4, 'バルジ', 1000], [5, 'ツインスクープ', 1600], [6, 'ルーバー', 1500], [7, 'ボンネットピン', 700]] },
    Z('hs', 'ボンネットの部品の大きさ', 40, 400, (m) => m.ho > 0),
    { k: 'ro', t: '屋根', o: [[0, 'なし', 0], [1, 'キャリア', 900], [2, 'エアスクープ', 1300], [3, 'ライトバー', 1800], [4, 'フィン', 1200], [5, '荷物を積む', 1500], [6, 'サーフボード', 1600], [7, 'ルーフボックス', 1700], [8, 'テント', 2600], [9, 'スキー板', 1500], [10, '巨大スピーカー', 3000]] },
    Z('rs', '屋根の部品の大きさ', 40, 500, (m) => m.ro > 0),
    { k: 's', t: 'スポイラー', o: [[0, 'なし', 0], [1, '小', 1000], [2, '大', 2000], [4, 'ダックテール', 1400], [3, 'GT ウイング', 3500], [5, '二段', 4200], [6, '屋根の後ろ', 1200], [7, '吊り下げ GT', 4200], [8, '三段', 5200], [9, 'ホエールテール', 2400]] },
    { k: 'sh', t: 'スポイラーの高さ', r: [50, 1000, 10], p: 500, u: '%', if: (m) => m.s && m.s !== 4 && m.s !== 6 && m.s !== 9 },
    { k: 'sw', t: 'スポイラーの幅', r: [60, 300, 2], p: 500, u: '%', if: (m) => m.s },
    { k: 'ex', t: 'マフラー', o: [[0, 'ノーマル', 0], [1, '2 本', 900], [2, '4 本', 1600], [3, '極太', 1400], [4, 'サイド出し', 2000], [5, '煙突', 2400], [6, '竹やり', 3000], [7, '中央 2 本', 1700], [8, '6 本', 2600], [9, '四角 2 本', 1900]] },
    Z('xs', 'マフラーの大きさ', 40, 600, (m) => m.ex > 0),
    { k: 'ac', t: '飾り', o: [[0, 'なし', 0], [1, '旗', 500], [2, 'ネコ耳', 900], [3, '王冠', 2500], [4, 'ゼンマイ', 1200], [5, '背びれ', 1200], [6, '角', 1400], [7, '翼', 3200], [8, 'ウサギ耳', 1000], [9, 'シルクハット', 1600], [10, 'リボン', 900], [11, 'アヒル', 1500], [12, 'プロペラ', 1400]] },
    Z('as', '飾りの大きさ', 30, 800, (m) => m.ac > 0),
    { k: 'em', t: 'ボンネットの先の飾り', o: [[0, 'なし', 0], [1, '玉', 500], [2, '星', 700], [3, '翼', 1100], [4, '炎', 900]] },
    { k: 'vz', t: 'フロントガラスのひさし', o: [[0, 'なし', 0], [1, '小', 600], [2, '大', 900]] },
    { k: 'mf', t: '泥よけ', o: [[0, 'なし', 0], [1, '黒', 500], [2, '赤', 600]] },
    { k: 'sn', t: 'シュノーケル', o: [[0, 'なし', 0], [1, 'あり', 1300]] },
    { k: 'bt', t: '車の後ろ', o: [[0, 'なし', 0], [1, '予備タイヤ', 1400], [2, '予備の燃料缶', 1200]] },
    { k: 'kc', t: '部品の色', o: [[0, '車体と同じ', 0], [1, '黒', 600], [2, 'カーボン', 2400], [3, 'クローム', 1800], [4, '好きな色', 900], [5, 'ゴールド', 2600], [6, '焼きチタン', 2800]] },
    { k: 'kk', t: '部品の好きな色', c: 0, if: (m) => m.kc === 4 },
    { k: 'pl', t: 'ナンバーの文字（8 文字まで）', text: 800 },
  ],
  wheel: [
    { k: 'wd', t: 'デザイン', o: [[0, 'ノーマル', 0], [1, '5 本スポーク', 1600], [2, 'メッシュ', 2200], [3, 'ディッシュ', 1800], [4, '深リム', 3000], [5, '星形', 2600], [6, 'ワイヤー', 2400], [7, 'タービン', 2800], [8, '10 本スポーク', 2000], [9, 'Y 字スポーク', 2600], [10, '三つ又', 2200], [11, '花形', 2600], [12, '穴あきスチール', 1400], [13, '渦巻き', 3000]] },
    { k: 'wc', t: 'ホイールの色', c: 700, off: '元の色' },
    { k: 'yc', t: 'タイヤの色', c: 900, off: '黒' },
    { k: 'cc', t: 'ブレーキキャリパーの色', c: 500, off: '元の色' },
    { k: 'ws', t: 'タイヤの大きさ', r: [70, 300, 1], p: 2000, u: '%' },
    { k: 'ww', t: 'タイヤの太さ', r: [50, 400, 5], p: 1500, u: '%' },
    { k: 'tw', t: '張り出し', r: [0, 120, 1], p: 1200, u: 'cm' },
    { k: 'cb', t: 'キャンバー角（ハの字）', r: [-20, 45, 1], p: 900, u: '°' },
    { k: 'sm', t: 'タイヤの煙の色', c: 1200, off: '白' },
  ],
  light: [
    { k: 'n', t: 'ネオン（車の下が光る）', c: 1200, off: 'なし', pal: NEONS },
    { k: 'nm', t: 'ネオンの光り方', o: [[0, '点灯', 0], [1, '点滅', 600], [2, 'ゆっくり明滅', 600], [3, '虹色', 1500], [4, '2 色を交互', 900], [5, '鼓動', 700]], if: (m) => m.n >= 0 },
    { k: 'n2', t: 'ネオンの 2 つ目の色', c: 300, pal: NEONS, if: (m) => m.n >= 0 && m.nm === 4 },
    { k: 'hc', t: 'ヘッドライトの色', c: 900, off: '元の色' },
    { k: 'tl', t: 'テールランプの色', c: 900, off: '赤' },
    { k: 'nc', t: 'ニトロの炎の色', c: 800, off: '元の色', pal: NEONS, if: (m) => m.nt > 0 },
    { k: 'w', t: '窓', o: [[0, 'ふつう', 0], [1, '真っ黒', 600], [2, 'ミラー', 900], [3, 'ブルー', 900], [4, '好きな色', 1200], [5, 'レッド', 900], [6, 'ゴールド', 1100], [7, 'グリーン', 900], [8, '窓なし（ガラスを外す）', 0], [9, '車体の色でふさぐ', 800]] },
    { k: 'wk', t: '窓の好きな色', c: 0, if: (m) => m.w === 4 },
    { k: 'hn', t: 'クラクション', o: [[0, 'ノーマル', 0], [1, '大型トラック', 700], [2, '小型車', 500], [3, '和音', 900], [4, 'サイレン風', 1200], [5, 'メロディ', 2000], [6, '船の汽笛', 1200], [7, '列車', 1400], [8, 'ゲーム風', 1000], [9, 'ファンファーレ', 2200], [10, '2 音くり返し', 900]] },
    { k: 'ep', t: 'エンジン音の高さ', r: [60, 150, 2], p: 800, u: '%' },
  ],
  perf: [
    { k: 'en', t: 'エンジンの載せ替え', o: [[0, '元のまま', 0], [1, '軽の 3 気筒', 3000], [2, '高回転 直 4', 9000], [3, 'V8', 18000], [4, 'V12', 60000], [5, 'トラックのディーゼル', 15000], [6, '電気モーター', 45000], [7, '戦車のエンジン', 90000]] },
    { k: 'e', t: 'エンジン（加速・最高速）', o: [[0, 'ノーマル', 0], [1, 'Lv1', 2500], [2, 'Lv2', 6000], [3, 'Lv3', 12000], [4, 'Lv4', 24000], [5, 'Lv5', 48000]] },
    { k: 'tb', t: 'ターボ（高い回転で伸びる）', o: [[0, 'なし', 0], [1, 'シングル', 5000], [2, 'ツイン', 11000], [3, 'スーパーチャージャー', 16000]] },
    { k: 'nt', t: 'ニトロ', o: [[0, 'なし', 0], [1, '小', 4000], [2, '大', 9000], [3, '特大', 18000]] },
    { k: 'b', t: 'ブレーキ', o: [[0, 'ノーマル', 0], [1, 'スポーツ', 1500], [2, 'レース', 4000], [3, 'カーボン', 9000]] },
    { k: 't', t: 'タイヤ', o: [[0, 'ノーマル', 0], [1, 'スポーツ', 1500], [2, 'レース', 4500], [3, 'ドリフト', 2500], [4, 'オフロード', 2500], [5, 'スリック', 9000]] },
    { k: 'wt', t: '軽量化（加速・ブレーキ・曲がりやすさ）', o: [[0, 'なし', 0], [1, 'Lv1', 3000], [2, 'Lv2', 7000], [3, 'Lv3', 15000]] },
    { k: 'dv', t: '駆動方式', o: [[0, '元のまま', 0], [1, '前輪 FF', 5000], [2, '後輪 FR', 5000], [3, '四輪 4WD', 8000]] },
    { k: 'h', t: '車高', o: [[-1, 'シャコタン', 800], [0, 'ノーマル', 0], [1, '高め', 800], [2, 'リフトアップ', 1500]] },
  ],
  setup: [
    { k: 'hf', t: '車高（前）', r: [-40, 300, 2], u: '%' }, { k: 'hr', t: '車高（後ろ）', r: [-40, 300, 2], u: '%' },
    { k: 'sk', t: 'ばねの硬さ', r: [60, 250, 5], u: '%' }, { k: 'dm', t: 'ダンパーの強さ', r: [50, 220, 5], u: '%' }, { k: 'rl', t: '傾きの抑え（スタビライザー）', r: [0, 300, 10], u: '%' },
    { k: 'gx', t: 'ギア比（低い＝最高速、高い＝加速）', r: [60, 160, 2], u: '%' }, { k: 'bb', t: 'ブレーキの配分（＋で前寄り）', r: [-30, 30, 2], u: '%' },
    { k: 'gf', t: '前タイヤのグリップ', r: [50, 110, 1], u: '%' }, { k: 'gb', t: '後ろタイヤのグリップ（低いと滑る）', r: [50, 110, 1], u: '%' },
    { k: 'df', t: 'ダウンフォース', r: [0, 100, 5], u: '%' }, { k: 'sa', t: 'ハンドルの切れ角', r: [60, 170, 5], u: '%' },
    SW('空転を抑える（TCS）', 'tc'), SW('ブレーキのロックを防ぐ（ABS）', 'ab'), SW('滑ったときの自動カウンター', 'ca'),
  ],
};
export const PAINT_ROWS = [
  { k: 'pt', t: '模様', o: [[0, 'なし', 0], [1, '2 本線', 900], [2, '横のライン', 700], [3, 'ツートン', 900], [4, 'グラデーション', 1500], [5, '市松', 1400], [6, '迷彩', 1600], [7, '炎', 2200], [8, 'ゼブラ', 1600], [9, '水玉', 1200], [10, '斜め', 1200], [11, '太い 1 本線', 800], [12, '波', 1300], [13, '六角形', 1800], [14, '稲妻', 2000], [15, 'しぶき', 1700], [16, '格子', 1300], [17, '左右で 2 色', 1100], [18, 'うろこ', 1800]] },
  { k: 'pc', t: '模様の色', c: 300, if: (m) => m.pt > 0 },
  { k: 'ps', t: '模様の大きさ', r: [40, 250, 5], p: 200, u: '%', if: (m) => m.pt > 0 },
  { k: 'rc', t: '屋根の色', c: 700, off: '車体と同じ' },
  { k: 'lc', t: '車体の下側の色', c: 700, off: '車体と同じ' },
  { k: 'lh', t: '下側の色の高さ', r: [5, 100, 1], p: 200, u: '%', if: (m) => m.lc >= 0 },
  { k: 'uc', t: '車体の底の色', c: 500, off: '黒' },
  { k: 'fc', t: '窓枠と柱（フレーム）の色', c: 600, off: '元の色' },
  { k: 'gc', t: 'グリルなど黒い部品の色', c: 500, off: '黒' },
  { k: 'pe', t: 'パール（見る角度で変わる色）', c: 1800, off: 'なし' },
];
export const FINISH_ROW = { k: 'f', t: '仕上げ', o: [[0, 'ツヤ', 600], [1, 'マット', 600], [2, 'メタリック', 900], [3, 'クローム', 2500], [4, 'サテン', 800], [5, 'つや消しクローム', 2200], [6, 'ざらざら', 700]] };
const ALL = [...Object.values(SHOP).flat(), ...PAINT_ROWS, FINISH_ROW];
// from から to へ変えたときの値段（初めの値に戻すのは 0）
export function modCost(from, to) {
  const A = from || MOD_DEF, B = to || MOD_DEF; let n = 0, y = 0;
  for (const R of ALL) {
    const k = R.k; if (A[k] === B[k]) continue; n++;
    if (R.o) y += (R.o.find((o) => o[0] === B[k]) || [0, 0, 0])[2];
    else if (B[k] !== MOD_DEF[k]) y += R.c || R.p || R.text || 0;
  }
  if (A.mm !== B.mm || A.me !== B.me || A.mr !== B.mr) { n++; if (B.mm >= 0) y += 1500; }
  for (const [k, p] of [['pa', PA_YEN], ['dk', DK_YEN], ['hp', PO_YEN]]) if ((A[k] || '') !== (B[k] || '')) { n++; const f = k === 'dk' ? (s) => writeDk(readDk(s).map((o) => ({ ...o, p: o.p ? 1 : 0 }))) : k === 'pa' ? (s) => writePa(readPa(s).map((o) => ({ ...o, ht: 0 }))) : (s) => s; y += p * changed(f(A[k]), f(B[k])); } // 部品を外して番号がずれただけの分は数えない
  return { n, yen: y };
}
// 見た目をおまかせで決める（性能・セッティングはそのまま）
export function randomLook(base) {
  const m = { ...(base || MOD_DEF) }, R = Math.random, pick = (a) => a[Math.floor(R() * a.length)], col = () => new THREE.Color().setHSL(R(), 0.55 + R() * 0.45, 0.3 + R() * 0.4).getHex();
  for (const row of [...SHOP.body, ...SHOP.wheel, ...SHOP.light, ...PAINT_ROWS, FINISH_ROW]) {
    if (['hb', 'pl', 'hn', 'ep', 'rh', 'cb'].includes(row.k)) continue;
    if (row.o) m[row.k] = R() < 0.35 ? MOD_DEF[row.k] : pick(row.o)[0];
    else if (row.r) { const [a, b] = row.r, d = MOD_DEF[row.k]; m[row.k] = Math.round(d + (R() < 0.5 ? a - d : b - d) * R() * 0.4); }
    else m[row.k] = R() < 0.4 ? MOD_DEF[row.k] : col();
  }
  m.mm = m.me = m.mr = -1;
  return { mods: m, color: col() };
}

// ---------------------------------------------------------------- 車に反映
const ENG = [1, 1.18, 1.38, 1.62, 2, 2.4], BRK = [1, 1.25, 1.55, 1.8], TIRE = [1, 1.08, 1.17, 1.02, 0.96, 1.25], LIGHT = [1, 1.05, 1.11, 1.18], // LIGHT: 軽くした分だけ、力とブレーキの効きを上げる（重さそのものは変えない＝ぶつかり方は同じ）
  HEIGHT = { '-1': 0.62, 0: 1, 1: 1.5, 2: 2.2 };
const WIN = [null, { color: 0x030304, roughness: 0.35, metalness: 0.2 }, { color: 0xc9cdd2, roughness: 0.03, metalness: 1 }, { color: 0x2a5ad8, roughness: 0.05, metalness: 0.9 }, { color: 0, roughness: 0.05, metalness: 0.85 }, { color: 0xb01a22, roughness: 0.05, metalness: 0.9 }, { color: 0xd8a032, roughness: 0.05, metalness: 1 }, { color: 0x1f8a4a, roughness: 0.05, metalness: 0.9 }];
const FIN = [{ roughness: 0.3, metalness: 0.5, clearcoat: 1 }, { roughness: 0.78, metalness: 0.05, clearcoat: 0 }, { roughness: 0.22, metalness: 0.92, clearcoat: 1 }, { roughness: 0.04, metalness: 1, clearcoat: 1 }, { roughness: 0.48, metalness: 0.45, clearcoat: 0.25 }, { roughness: 0.32, metalness: 1, clearcoat: 0 }, { roughness: 1, metalness: 0, clearcoat: 0 }];

// 塗装の仕上げ（修理のあとにも使う）
function markGlow(p) { // バイクなど、ふつうの材質の塗装にもブルームの印を付ける
  if (p.userData.gm || p.transparent) return; p.userData.gm = true; const base = p.onBeforeCompile, key = p.customProgramCacheKey.call(p);
  p.onBeforeCompile = function (s, r) { base.call(this, s, r); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + GLOW_MARK('max(emissive.r, max(emissive.g, emissive.b)) / max(max(diffuse.r, max(diffuse.g, diffuse.b)), 0.02) / 2.2')); };
  p.customProgramCacheKey = () => key + '-gm'; p.needsUpdate = true;
}
export function applyFinish(car) {
  const p0 = car.model && car.model.paint; if (!p0) return;
  if (car.bike && car.mods && car.mods.mm >= 0 && car.mods.me > 0) markGlow(p0);
  const M = car.mods, F = FIN[(M && M.f) || 0], mer = M && M.mm >= 0 ? { m: M.mm / 100, e: M.me / 100, r: M.mr / 100 } : null;
  for (const p of car._roofMat ? [p0, car._roofMat] : [p0]) {
    if (mer) {
      p.metalness = mer.m; p.roughness = Math.max(0.02, mer.r);
      if ('clearcoat' in p) { p.clearcoat = mer.r < 0.5 ? 1 : 0; p.clearcoatRoughness = 0.03 + mer.r * 0.1; }
      p.emissive.copy(p.color); p.emissiveIntensity = mer.e * 2.2; // 発光は塗装の色で光る
    } else {
      p.roughness = F.roughness; p.metalness = F.metalness; if ('clearcoat' in p) { p.clearcoat = F.clearcoat; p.clearcoatRoughness = 0.03; }
      p.emissiveIntensity = 0;
    }
  }
}
// 発光の色を塗装の色に合わせなおす（色を変えたあと・虹色チート）
export function syncGlow(car) { const p = car.model && car.model.paint; if (p && p.emissiveIntensity > 0) p.emissive.copy(p.color); }

// 走りの数字（vehicle.js が使う。null ならふつうの車）
function applyDrive(car, M, on) {
  const lt = LIGHT[M.wt]; car.tuneE = ENG[M.e] * lt; car.tuneB = BRK[M.b] * lt; car.tuneG = TIRE[M.t] * (1 + (lt - 1) * 0.35);
  if (!car.wheels) return;
  const sp = car.spec;
  if (!on && !car.tn && !car._drv) return;
  car._drv = on;
  const drive = M.dv ? [0, 1, 0, 2][M.dv] : sp.drive;
  car.tn = on ? { // gx: 150% より大きいタイヤは、そのぶんギアを低くして動き出せるようにする
    gx: M.gx / 100 * Math.max(1, M.ws / 150), gf: M.gf / 100, gr: M.gb / 100 * (M.t === 3 ? 0.76 : 1), bf: 1 + M.bb / 50, br: 1 - M.bb / 50, arb: M.rl / 100,
    cl: M.df / 100 * 1.8 + (M.s === 3 || M.s === 5 || M.s === 7 || M.s === 8 ? 0.35 : M.s ? 0.12 : 0) + (M.fb === 2 || M.fb === 3 || M.fb === 5 ? 0.12 : 0) + (M.rb === 4 ? 0.1 : 0), cda: M.df / 100 * 0.25, sa: M.sa / 100, drive, turbo: M.tb, off: M.t === 4, tcs: M.tc, abs: M.ab, ca: M.ca,
  } : null;
  car.nitroMax = M.nt; if (!M.nt) car.nosOn = false; else if (car.nitro === undefined) car.nitro = 1;
  car.smokeC = M.sm >= 0 ? new THREE.Color(M.sm) : null; car.nosC = M.nc >= 0 ? new THREE.Color(M.nc) : null;
  const g = sp.geo, bot = Math.max(g.clear, 0.17) - 0.07; // これ以上下げると腹をこする
  for (const w of car.wheels) {
    if (!w.o) w.o = { rest: w.rest, k: w.k, c: w.c, R: w.R, I: w.I, driven: w.driven };
    const o = w.o, s = M.ws / 100, kk = M.sk / 100;
    w.rest = o.rest * Math.max(0.3, HEIGHT[M.h] + (w.front ? M.hf : M.hr) / 100);
    w.k = o.k * kk; w.c = o.c * Math.sqrt(kk) * M.dm / 100;
    w.R = o.R * s; w.I = o.I * s * s;
    w.rest = Math.max(0.08, w.rest, o.rest - w.Fz0 / o.k - bot - (w.R - o.R) + w.Fz0 / w.k);
    w.x = (w.left ? 1 : -1) * (g.track / 2 + M.tw / 100);
    w.driven = M.dv ? (drive === 2 || (drive === 1) === w.front) : o.driven;
    w.nc = null; w.ghH = undefined;
  }
  // 車高やタイヤで背が高くなりすぎた車は、力のかかる所を上げて、すぐ転ばないようにする（普通の改造の範囲では変わらない）
  if (car.tn) { let a = 0, d = 0; for (const w of car.wheels) { a += w.rest + w.R; d += w.o.rest + w.o.R; } car.tn.rk = Math.min(1, d * 1.5 / a); }
  car.nDriven = car.wheels.filter((w) => w.driven).length;
}
// 止まっている世界（店の見本）で、車高とタイヤの大きさに合わせて車体の高さを置き直す
export function settle(car, before) {
  if (!car.wheels || !before) return;
  let d = 0;
  for (const w of car.wheels) { const st = w.Fz0 / w.k; d += (w.rest + w.R - Math.min(st, w.rest * 0.9) - before[w.i]) / 4; }
  car.body.pos.y += d; car.body.prevPos.y += d;
  for (const w of car.wheels) { w.comp = Math.max(0, w.rest + w.R - before[w.i] - d); w.contact = true; }
}
export const stance = (car) => (car.wheels && car.wheels.length === 4 && car.wheels[0].Fz0 ? car.wheels.map((w) => w.rest + w.R - (w.contact ? w.comp : 0)) : null);

// 塗装だけの乗り物（バイク・自転車）: 仕上げと MER だけを持つ
const PAINT_KEYS = ['f', 'mm', 'me', 'mr'];
export function applyMods(car, mods) {
  let m = cleanMods(mods);
  if (car.bike) {
    if (m) { const o = { ...MOD_DEF }; for (const k of PAINT_KEYS) o[k] = m[k]; m = isDefault(o) ? null : o; }
    car.mods = m; applyFinish(car); return;
  }
  car.mods = m;
  const M = m || MOD_DEF;
  reshape(car, M, disposeMods);
  if (tunable(car.spec)) applyDrive(car, M, !!m);
  const model = car.model, grp = model && model.group;
  if (!grp) return;
  const S = model.shape, g = car.spec.geo, gh = model.deform && model.deform[1];
  const full = S && S.zR !== undefined && tunable(car.spec); // 手続き生成のふつうの車（とロケットカー）だけ部品が付く
  if (full) {
    // 屋根の色（キャビンの塗装だけ別の材質に）と高さ
    if (gh && Array.isArray(gh.material)) {
      if (M.rc >= 0) { if (!car._roofMat) car._roofMat = new THREE.MeshPhysicalMaterial(); car._roofMat.color.setHex(M.rc); gh.material[0] = car._roofMat; }
      else gh.material[0] = model.paint;
      const k = g.truck || g.rack || g.taxi ? 1 : M.rh / 100; gh.scale.y = k; gh.position.y = g.yBelt * (1 - k);
    }
    if (M.pt || M.pe >= 0 || M.lc >= 0 || M.dk || car._pu) { if (!car._pu) car._pu = model.paint.userData.pu || (model.paint.userData.pu = patchPaint(model.paint, g, S)); setPattern(car._pu, M, g.clear + (g.yBelt - g.clear) * M.lh / 100); decals(car, M, g, S); }
    if (M.hc >= 0) model.headMat.emissive.setHex(M.hc); else model.headMat.emissive.setHex(0xfff4e0);
    model.tailMat.emissive.setHex(M.tl >= 0 ? M.tl : 0xff1208); if (M.tl >= 0) model.tailMat.color.setHex(M.tl).multiplyScalar(0.35); else model.tailMat.color.setHex(0x5a0606);
  }
  applyFinish(car);
  // 前に付けた部品を外す
  dropParts(car);
  const add = (o) => { grp.add(o); car._modParts.push(o); return o; };
  // 窓
  if (!car._glass) { car._glass = []; grp.traverse((o) => { if (o.isMesh && Array.isArray(o.material)) o.material.forEach((mt, i) => { if (mt && mt.name !== 'modWin' && mt.color.getHex() === 0x0b1016 && mt.roughness < 0.1) car._glass.push([o, i, mt]); }); }); }
  for (const [o, i, mt0] of car._glass) {
    if (M.w > 7 && full) { o.material[i] = M.w === 8 ? HOLE : model.paint; continue; }
    const W = WIN[M.w] || (full && M.dk && car._dkT ? { color: mt0.color.getHex(), roughness: mt0.roughness, metalness: mt0.metalness } : null); // ステッカーがあるときは、窓もこの車だけの材質にする
    if (!W) { o.material[i] = mt0; continue; }
    if (!car._winMat) { car._winMat = mt0.clone(); car._winMat.name = 'modWin'; }
    car._winMat.color.setHex(M.w === 4 ? M.wk : W.color); car._winMat.roughness = W.roughness; car._winMat.metalness = W.metalness;
    o.material[i] = car._winMat;
  }
  if (!full) return;
  // 窓と、窓のあいだの柱、底、グリルなど黒い部品にもステッカーを出す
  const on = M.dk && car._dkT, pt = (mt) => { if (on && !mt.userData.pu) mt.userData.pu = patchPaint(mt, g, S); if (mt.userData.pu) setDecals(mt.userData.pu, on ? car._dkT : null, car._dkB, true, car._dmT); };
  if (gh && Array.isArray(gh.material)) {
    if (car._winMat) pt(car._winMat);
    if (!gh.userData.trim) gh.userData.trim = gh.material[2];
    if (M.w === 9) gh.material[2] = model.paint; else if (on || M.fc >= 0) { if (!car._pilMat) car._pilMat = gh.userData.trim.clone(); car._pilMat.color.copy(gh.userData.trim.color); if (M.fc >= 0) car._pilMat.color.setHex(M.fc); pt(car._pilMat); gh.material[2] = car._pilMat; } else gh.material[2] = gh.userData.trim;
  }
  if (gh && Array.isArray(gh.material)) gh.material[3] = M.fc >= 0 ? car._pilMat || (car._pilMat = new THREE.MeshStandardMaterial({ color: M.fc, roughness: 0.45, metalness: 0.2 })) : gh.material[0]; // 窓枠
  // 底と、グリルなど黒い部品
  {
    const tint = (k, c, m0) => { if (!car[k]) car[k] = m0.clone(); if (c >= 0) car[k].color.setHex(c); else car[k].color.copy(m0.color); pt(car[k]); return car[k]; }, bd = model.deform[0], tr = gh && gh.userData.trim;
    if (Array.isArray(bd.material)) { if (!bd.userData.u0) bd.userData.u0 = bd.material[1]; bd.material[1] = on || M.uc >= 0 ? tint('_undMat', M.uc, bd.userData.u0) : bd.userData.u0; }
    if (tr) for (const o of grp.children) if (o.material === tr || o.userData.tr) { o.userData.tr = true; if (on) bake(o); o.material = on || M.gc >= 0 ? tint('_trMat', M.gc, tr) : tr; }
  }
  // ナンバー
  for (const o of model.detail) if (o.userData.pm || o.material.name === 'plate') { o.userData.pm = o.userData.pm || o.material; if (!M.pl) o.material = o.userData.pm; else { if (!car._plateMat || car._plateMat.userData.t !== M.pl) { if (car._plateMat) { car._plateMat.map.dispose(); car._plateMat.dispose(); } car._plateMat = o.userData.pm.clone(); car._plateMat.map = plateTexture(M.pl); car._plateMat.userData.t = M.pl; } o.material = car._plateMat; } }
  // ホイール
  for (const mw of model.wheels) {
    const rim = mw.rim, cal = mw.cal;
    mw.pivot.scale.set(M.ww / 100, M.ws / 100, M.ws / 100);
    mw.pivot.rotation.z = (mw.pivot.position.x > 0 ? 1 : -1) * M.cb * Math.PI / 180;
    const ty = mw.spin.children[0]; // タイヤのゴム
    if (!ty.userData.m) ty.userData.m = ty.material;
    if (M.yc >= 0) { if (!car._tyreMat) car._tyreMat = ty.userData.m.clone(); car._tyreMat.color.setHex(M.yc); ty.material = car._tyreMat; } else ty.material = ty.userData.m;
    if (rim) {
      if (!rim.userData.o) rim.userData.o = [rim.geometry, rim.material];
      if (M.wd || M.wc >= 0) {
        if (!car._rimMat) car._rimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.85, side: THREE.DoubleSide });
        car._rimMat.color.setHex(M.wc >= 0 ? M.wc : 0xc4c7cb);
        rim.geometry = wheelDesign(g.wheelR, g.wheelW, !!g.sporty, M.wd); rim.material = car._rimMat;
      } else [rim.geometry, rim.material] = rim.userData.o;
    }
    if (cal) {
      if (!cal.userData.m) cal.userData.m = cal.material;
      if (M.cc >= 0) { if (!car._calMat) car._calMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3 }); car._calMat.color.setHex(M.cc); cal.material = car._calMat; } else cal.material = cal.userData.m;
    }
  }
  // 外装の部品
  if (m) for (const o of buildParts(M, g, S, model.paint)) add(o);
  if (M.w === 8 && gh) for (const o of cabin(M, g, S, gh)) add(o); // 窓なし: 車内
  if (M.pa) { const L = buildFree(M.pa, model.paint); if (M.dk) L.push(...buildPartDecals(M.pa, M.dk)); for (const o of L) add(o); linkCond(car, M.pa, L, model.paint); }
  linkHits(car, M.pa);
  // ネオン（車の下の光。光源は使わない＝軽い）
  if (M.n >= 0) {
    const w0 = car.wheels && car.wheels[0], gy = w0 ? w0.y - w0.rest * 0.55 + car.cgH - w0.R : 0;
    const mat = new THREE.MeshBasicMaterial({ map: neonTexture(), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const c0 = new THREE.Color(M.n), c2 = new THREE.Color(M.n2), paint = () => {
      const t = performance.now() / 1000, k = M.nm === 1 ? (t * 3 % 1 < 0.5 ? 2.4 : 0.05) : M.nm === 2 ? 1.2 + 1.1 * Math.sin(t * 2.4) : M.nm === 5 ? 0.5 + 2.2 * (Math.exp(-(t % 1) * 9) + 0.7 * Math.exp(-((t + 0.75) % 1) * 9)) : 2.2;
      if (M.nm === 3) mat.color.setHSL(t * 0.25 % 1, 1, 0.5); else mat.color.copy(M.nm === 4 && t * 1.5 % 1 > 0.5 ? c2 : c0);
      mat.color.multiplyScalar(k);
    };
    paint();
    const pl = add(new THREE.Mesh(new THREE.PlaneGeometry(g.W * 1.9, g.L * 1.25), mat));
    pl.rotation.x = -Math.PI / 2; pl.position.set(0, gy + 0.04, (S.zF + S.zR) / 2); pl.userData.own = true; pl.userData.ownMat = true; pl.renderOrder = 2;
    if (M.nm) pl.onBeforeRender = paint;
  }
}
// ステッカー: 1 枚の絵に焼いて、塗装（屋根だけ別の色にしたときは屋根にも）の中で貼る
// 1 個だけの部品は自分の座標で作ってあるので、車の座標に直す（ステッカーの位置が合うように）
function bake(o) { if (o.userData.merged) return; o.updateMatrix(); o.geometry.applyMatrix4(o.matrix); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.userData.merged = true; }
function decals(car, M, g, S) {
  const top = (g.truck ? g.boxH : g.yBelt + (g.roofH - g.yBelt) * (g.rack || g.taxi ? 1 : Math.max(1, M.rh / 100))), box = car._dkB = decalBox(g, S, top), key = M.dk ? M.dk + box.join() : '';
  if (key !== (car._dkK || '')) { car._dkK = key; if (car._dmT) { car._dmT.dispose(); car._dmT = null; } if (key && hasMer(M.dk)) car._dmT = decalTexture(paintDecals(M.dk, box, null, true), true); if (key) { const cv = car._dkT && paintDecals(M.dk, box, car._dkT.image); if (cv && cv === car._dkT.image) car._dkT.needsUpdate = true; else if (cv) { car._dkT.dispose(); car._dkT = decalTexture(cv); } else car._dkT = decalTexture(paintDecals(M.dk, box)); } }
  setDecals(car._pu, M.dk ? car._dkT : null, box, false, car._dmT);
  if (M.rc >= 0 && car._roofMat) { const r = car._roofMat; if (M.dk && !r.userData.pu) r.userData.pu = patchPaint(r, g, S); if (r.userData.pu) setDecals(r.userData.pu, M.dk ? car._dkT : null, box, false, car._dmT); }
}
function dropParts(car) {
  if (car._modParts) for (const o of car._modParts) { if (o.parent) o.parent.remove(o); if (o.geometry && o.userData.own) o.geometry.dispose(); if (o.material && o.userData.ownMat) { if (o.userData.ownMap && o.material.map) o.material.map.dispose(); o.material.dispose(); } }
  car._modParts = []; car._pc = null;
}
// 車を消すとき（vehicle.js の dispose）
export function disposeMods(car) {
  dropParts(car);
  for (const k of ['_winMat', '_roofMat', '_rimMat', '_calMat', '_tyreMat', '_pilMat', '_undMat', '_trMat']) if (car[k]) { car[k].dispose(); car[k] = null; }
  if (car._dmT) { car._dmT.dispose(); car._dmT = null; } if (car._dkT) { car._dkT.dispose(); car._dkT = null; } car._dkK = '';
  if (car._plateMat) { car._plateMat.map.dispose(); car._plateMat.dispose(); car._plateMat = null; }
}
