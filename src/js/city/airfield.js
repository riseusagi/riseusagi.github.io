// 空港の土地（島の陸の上に 5 つ。海ぞいに 4 つと、島の中心の近くに 1 つ）。three.js を使わないデータと計算だけ。
// world.js: 土地を平らにする・道や建物や木や水をどける・路面の種類。airport.js: 見た目・旅客機の道すじ。
// 空港の座標: u = 滑走路の向き（+u が海側の端）、v = 左（+v がターミナル・駐車場の側、-v が滑走路の側）。原点は土地の真ん中。
// 場所は、平らで、川・湖・鉄道・山からはなれ、滑走路の海側の端が海岸の近くになる所を探して決めた（中心の空港は海から遠い）（高さ H は土地の中ほどの高さ）。
export const AF_LH = 1400, AF_WH = 300; // 平らな土地の半分の長さ・半分の幅
export const AF_M = 250;                // まわりの地形となじませる幅

// 配置（m）
export const RW_V = -170, RW_HW = 23, RW_U = 1290;          // 滑走路（両端 40m は過走帯）
export const TW_V = -80, TW_HW = 11.5;                       // 平行誘導路
export const APRON = { u0: -1160, u1: -380, v0: TW_V + TW_HW, v1: 80 };
export const TERM = { u0: -1100, u1: -440, v0: 80, v1: 135, h: 22 }; // ターミナルビル
export const GATE_U = -800, GATE_V = 40;                     // 旅客機が止まる所（機首は -u）
export const PARK_U = [-1060, -440];                         // ほかのゲートに止まっている機体（乗れる旅客機。airport.js の parkTick）

export const AIRFIELDS = [
  { key: 'E', name: 'イーストベイ空港', x: 21069, z: -2579, ang: 9, H: 3, col: 0x1f6fd0 },
  { key: 'N', name: 'ノースポート空港', x: -9078, z: 23883, ang: 95, H: -1, col: 0xd0342c },
  { key: 'W', name: 'ウエストサンズ空港', x: -23152, z: 4450, ang: 185, H: -7, col: 0x18a058 },
  { key: 'S', name: 'サウスケープ空港', x: 9785, z: -22350, ang: 262, H: 2, col: 0xf0a020 },
  // 島の中心の近く（ダウンタウンの東 2.5km）。内陸なので +u の先は海ではなく低い丘（離陸・着陸の道すじの下は 35m 以下）
  { key: 'C', name: 'ミッドアイランド空港', x: 2165, z: 1250, ang: 15, H: -7, col: 0x8a4fd0 },
];
for (const af of AIRFIELDS) {
  const a = af.ang * Math.PI / 180;
  af.ux = Math.cos(a); af.uz = Math.sin(a); af.vx = af.uz; af.vz = -af.ux;
  const R = Math.hypot(AF_LH, AF_WH) + AF_M + 10;
  af.bx0 = af.x - R; af.bx1 = af.x + R; af.bz0 = af.z - R; af.bz1 = af.z + R;
}
export function afLocal(af, x, z) { const dx = x - af.x, dz = z - af.z; return [dx * af.ux + dz * af.uz, dx * af.vx + dz * af.vz]; }
export function afWorld(af, u, v) { return [af.x + af.ux * u + af.vx * v, af.z + af.uz * u + af.vz * v]; }

// (x, z) が空港の土地（と、まわり pad m）にあるか。d は土地の四角からの距離（中は負）
const AQ = { af: null, u: 0, v: 0, d: 0 };
export function airfieldAt(x, z, pad = AF_M) {
  for (let i = 0; i < AIRFIELDS.length; i++) {
    const af = AIRFIELDS[i];
    if (x < af.bx0 || x > af.bx1 || z < af.bz0 || z > af.bz1) continue;
    const dx = x - af.x, dz = z - af.z, u = dx * af.ux + dz * af.uz, v = dx * af.vx + dz * af.vz;
    const eu = Math.abs(u) - AF_LH, ev = Math.abs(v) - AF_WH;
    const d = eu > 0 || ev > 0 ? Math.hypot(Math.max(eu, 0), Math.max(ev, 0)) : Math.max(eu, ev);
    if (d >= pad) continue;
    AQ.af = af; AQ.u = u; AQ.v = v; AQ.d = d;
    return AQ;
  }
  return null;
}

// 舗装（重ならない四角。先にあるものが優先）。k: 見た目の種類、s: 路面（0 アスファルト 1 コンクリート）
export const PAVE = [
  { k: 'rw', u0: -RW_U, u1: RW_U, v0: RW_V - RW_HW, v1: RW_V + RW_HW, s: 0 },
  { k: 'tw', u0: -RW_U, u1: 1230, v0: TW_V - TW_HW, v1: TW_V + TW_HW, s: 0 },
  // 滑走路と誘導路をつなぐ所（端は幅広の回転場、真ん中は着陸した機体が出る広い出口）
  { k: 'tx', u0: -1280, u1: -1190, v0: RW_V + RW_HW, v1: TW_V - TW_HW, s: 0 },
  { k: 'tx', u0: -611.5, u1: -588.5, v0: RW_V + RW_HW, v1: TW_V - TW_HW, s: 0 },
  { k: 'tx', u0: -90, u1: 10, v0: RW_V + RW_HW, v1: TW_V - TW_HW, s: 0 },
  { k: 'tx', u0: 588.5, u1: 611.5, v0: RW_V + RW_HW, v1: TW_V - TW_HW, s: 0 },
  { k: 'tx', u0: 1188.5, u1: 1211.5, v0: RW_V + RW_HW, v1: TW_V - TW_HW, s: 0 },
  { k: 'ap', u0: APRON.u0, u1: APRON.u1, v0: APRON.v0, v1: APRON.v1, s: 1 },
  // 格納庫の前・管制塔・燃料タンク・消防
  { k: 'pad', u0: -300, u1: -100, v0: TW_V + TW_HW, v1: 75, s: 1 },
  { k: 'pad', u0: 20, u1: 110, v0: 20, v1: 110, s: 1 },
  { k: 'pad', u0: 180, u1: 330, v0: 120, v1: 230, s: 1 },
  { k: 'pad', u0: -360, u1: -300, v0: -20, v1: 60, s: 1 },
  // 陸側: ターミナルの下・送迎の道・駐車場
  { k: 'term', u0: TERM.u0 - 20, u1: TERM.u1 + 20, v0: TERM.v0, v1: TERM.v1, s: 1 },
  { k: 'road', u0: -1180, u1: -360, v0: TERM.v1, v1: TERM.v1 + 24, s: 0 },
  { k: 'park', u0: -1100, u1: -440, v0: TERM.v1 + 24, v1: 285, s: 0 },
  { k: 'road', u0: -1180, u1: -1100, v0: TERM.v1 + 24, v1: AF_WH, s: 0 },
  { k: 'road', u0: -440, u1: -360, v0: TERM.v1 + 24, v1: AF_WH, s: 0 },
];
export function paveAt(u, v) {
  for (let i = 0; i < PAVE.length; i++) { const p = PAVE[i]; if (u >= p.u0 && u <= p.u1 && v >= p.v0 && v <= p.v1) return p; }
  return null;
}
