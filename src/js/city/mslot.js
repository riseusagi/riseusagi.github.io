// 裏武器屋（モビルスーツを売る店）の場所と品ぞろえ。駅から百数十 m までの、平らな駐車場の街区を使う（街の形は変えないので地図の撮り直しはいらない）
// 全店を回ると、乗れる機体がラフレシアとフルアーマー・ユニコーン以外すべてそろう
export const MS_SHOPS = [
  { c: [0, 11], ms: [['acguy', 800000], ['gm', 1000000]] },
  { c: [108, -1], ms: [['gouf', 1500000], ['god', 5000000]] },
  { c: [-87, -108], ms: [['zeta', 3500000], ['f91', 13000000]] },
  { c: [-7, 120], ms: [['sinanju', 6500000], ['nu', 7000000]] },
  { c: [-121, 119], ms: [['dom', 1800000], ['xi', 12000000]] },
];
// 買い取りの値段: 売り値の半分。店で売っていない機体は 0（買い取らない）
export const msSellPrice = (k) => { for (const s of MS_SHOPS) for (const [n, p] of s.ms) if (n === k) return Math.round(p / 2); return 0; };
export const msShopOf = (cx, cz) => MS_SHOPS.find((s) => s.c[0] === cx && s.c[1] === cz) || null;
export const MS_LOTS = new Map(); // 街区を作ったとき（districts.js）に決まる看板とハッチの位置: 'cx,cz' → { sign: [x, y, z], hatch: [x, z], lot: [x0, z0, x1, z1], u: [左, 右], yaw }
export const HATCH = 13; // 開く床の半分の長さ
