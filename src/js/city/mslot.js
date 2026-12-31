// 裏武器屋（モビルスーツを売る店）の場所と品ぞろえ。平らな駐車場の街区を使う（街の形は変えないので地図の撮り直しはいらない）
// 全店を回ると、乗れる機体がラフレシアとフルアーマー・ユニコーン以外すべてそろう
export const MS_SHOPS = [
  { c: [3, 0], ms: [['acguy', 800000], ['gm', 1000000]] },
  { c: [-42, 2], ms: [['gouf', 1500000], ['god', 5000000]] },
  { c: [-5, -45], ms: [['zeta', 3500000], ['f91', 4500000]] },
  { c: [40, 27], ms: [['sinanju', 6500000], ['nu', 7000000]] },
  { c: [5, 45], ms: [['xi', 12000000]] },
];
export const msShopOf = (cx, cz) => MS_SHOPS.find((s) => s.c[0] === cx && s.c[1] === cz) || null;
export const MS_LOTS = new Map(); // 街区を作ったとき（districts.js）に決まる看板とハッチの位置: 'cx,cz' → { sign: [x, y, z], hatch: [x, z], lot: [x0, z0, x1, z1], u: [左, 右], yaw }
export const HATCH = 13; // 開く床の半分の長さ
