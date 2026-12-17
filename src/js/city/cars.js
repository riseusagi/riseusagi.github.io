// 車種データ（形状＋物理）。モデル座標: 原点=地面・ホイールベース中央、+Z 前、+X 左、+Y 上
import { TANK } from './tank.js';
import { funCars } from './funcars.js';
const T = (pts) => pts;

export const CARS = {
  coupe: {
    name: 'ヴォルテクス GT', desc: 'FR・V8 470ps・軽量スポーツ',
    geo: { L: 4.5, W: 1.96, wb: 2.65, ovF: 1.0, wheelR: 0.345, wheelW: 0.29, track: 1.68, clear: 0.13,
      yNose: 0.6, yCowl: 0.96, yBelt: 0.99, yDeck: 0.98, yTail: 0.95, roofH: 1.24,
      zA: 0.5, zB: -0.2, zC: -0.75, zD: -1.78, noseW: 0.76, tailW: 0.86, rf: 0.5, rr: 0.36, tumble: 0.7, spoiler: true, sporty: true },
    mass: 1420, cgH: 0.47, frontW: 0.46, k: [52000, 56000], c: [3600, 3900], rest: 0.22, arb: [26000, 14000],
    mu: 1.18, torque: T([[800, 300], [2000, 400], [3500, 480], [5200, 530], [6600, 505], [7600, 450], [8300, 400]]),
    idle: 900, redline: 8000, gears: [3.3, 2.26, 1.7, 1.33, 1.08, 0.88], final: 3.7, drive: 0, ieng: 0.17,
    brake: [3600, 2300], hand: 3400, cda: 0.66, cl: 0.9, steer: 0.6, roll: 0.8, cyl: 8, tone: 0.9,
  },
  sedan: {
    name: 'メリディアン', desc: 'FF・V6 250ps・セダン',
    geo: { L: 4.85, W: 1.85, wb: 2.82, ovF: 0.98, wheelR: 0.33, wheelW: 0.24, track: 1.6, clear: 0.17,
      yNose: 0.72, yCowl: 1.01, yBelt: 1.03, yDeck: 1.06, yTail: 1.0, roofH: 1.46,
      zA: 0.95, zB: 0.22, zC: -0.85, zD: -1.42, noseW: 0.8, tailW: 0.88, rf: 0.42, rr: 0.32, tumble: 0.78 },
    mass: 1500, cgH: 0.55, frontW: 0.6, k: [36000, 34000], c: [2700, 2600], rest: 0.26, arb: [17000, 9000],
    mu: 1.0, torque: T([[800, 190], [2500, 285], [4200, 335], [5500, 325], [6600, 280]]),
    idle: 750, redline: 6500, gears: [4.1, 2.5, 1.62, 1.2, 0.98, 0.78], final: 3.3, drive: 1, ieng: 0.14,
    brake: [3000, 1700], hand: 2600, cda: 0.68, cl: 0, steer: 0.62, roll: 0.75, cyl: 6, tone: 0.75,
  },
  hatch: {
    name: 'ピコ', desc: 'FF・1.6L ターボ 180ps・ハッチバック',
    geo: { L: 4.0, W: 1.76, wb: 2.55, ovF: 0.85, wheelR: 0.31, wheelW: 0.21, track: 1.52, clear: 0.16,
      yNose: 0.72, yCowl: 1.0, yBelt: 1.02, yDeck: 1.04, yTail: 1.02, roofH: 1.48,
      zA: 0.95, zB: 0.3, zC: -1.25, zD: -1.72, noseW: 0.82, tailW: 0.92, rf: 0.36, rr: 0.16, tumble: 0.8 },
    mass: 1180, cgH: 0.53, frontW: 0.62, k: [32000, 29000], c: [2400, 2300], rest: 0.25, arb: [15000, 10000],
    mu: 0.98, torque: T([[800, 140], [2000, 235], [3500, 255], [5000, 245], [6200, 200]]),
    idle: 800, redline: 6400, gears: [3.6, 2.1, 1.4, 1.03, 0.82, 0.7], final: 4.0, drive: 1, ieng: 0.11,
    brake: [2500, 1400], hand: 2200, cda: 0.62, cl: 0, steer: 0.64, roll: 0.75, cyl: 4, tone: 0.6,
  },
  suv: {
    name: 'レンジャー X', desc: '4WD・V8 400ps・SUV',
    geo: { L: 4.85, W: 1.98, wb: 2.9, ovF: 0.95, wheelR: 0.39, wheelW: 0.28, track: 1.68, clear: 0.24,
      yNose: 0.95, yCowl: 1.18, yBelt: 1.2, yDeck: 1.22, yTail: 1.2, roofH: 1.8,
      zA: 1.05, zB: 0.42, zC: -1.95, zD: -2.3, noseW: 0.85, tailW: 0.93, rf: 0.3, rr: 0.14, tumble: 0.84, rack: true },
    mass: 2150, cgH: 0.72, frontW: 0.54, k: [50000, 52000], c: [3600, 3800], rest: 0.3, arb: [32000, 18000],
    mu: 0.96, torque: T([[800, 320], [2500, 480], [4000, 530], [5500, 490], [6200, 420]]),
    idle: 700, redline: 6200, gears: [4.4, 2.7, 1.8, 1.35, 1.0, 0.8], final: 3.6, drive: 2, frontSplit: 0.4, ieng: 0.2,
    brake: [4200, 2600], hand: 3200, cda: 0.95, cl: 0, steer: 0.6, roll: 0.7, cyl: 8, tone: 0.8,
  },
  muscle: {
    name: 'スタリオン', desc: 'FR・V8 520ps・マッスル（尻が出る）',
    geo: { L: 4.85, W: 1.92, wb: 2.75, ovF: 1.08, wheelR: 0.35, wheelW: 0.3, track: 1.62, clear: 0.14,
      yNose: 0.8, yCowl: 1.02, yBelt: 1.03, yDeck: 1.0, yTail: 0.98, roofH: 1.32,
      zA: 0.48, zB: -0.22, zC: -0.75, zD: -1.36, noseW: 0.9, tailW: 0.95, rf: 0.2, rr: 0.18, tumble: 0.74, spoiler: true, scoop: true, sporty: true },
    mass: 1720, cgH: 0.5, frontW: 0.54, k: [44000, 40000], c: [3200, 3000], rest: 0.24, arb: [24000, 9000],
    mu: 1.04, torque: T([[800, 380], [2500, 580], [4500, 660], [5800, 610], [6700, 520]]),
    idle: 750, redline: 6600, gears: [2.97, 2.07, 1.43, 1.0, 0.84, 0.62], final: 3.73, drive: 0, ieng: 0.22,
    brake: [3600, 2000], hand: 3400, cda: 0.74, cl: 0.2, steer: 0.6, roll: 0.8, cyl: 8, tone: 1.0,
  },
  pickup: {
    name: 'ホーラー', desc: 'FR・V8 400ps・ピックアップ',
    geo: { L: 5.4, W: 2.0, wb: 3.3, ovF: 1.05, wheelR: 0.4, wheelW: 0.28, track: 1.72, clear: 0.26,
      yNose: 1.06, yCowl: 1.25, yBelt: 1.27, yDeck: 1.27, yTail: 1.25, roofH: 1.9,
      zA: 1.2, zB: 0.72, zC: -0.32, zD: -0.45, noseW: 0.88, tailW: 0.97, rf: 0.25, rr: 0.07, tumble: 0.86, pickup: true },
    mass: 2250, cgH: 0.78, frontW: 0.58, k: [56000, 62000], c: [3800, 4200], rest: 0.3, arb: [28000, 14000],
    mu: 0.95, torque: T([[800, 340], [2500, 520], [4000, 560], [5200, 520], [5800, 470]]),
    idle: 650, redline: 5800, gears: [4.0, 2.4, 1.5, 1.15, 0.85, 0.7], final: 3.55, drive: 0, ieng: 0.24,
    brake: [4300, 2700], hand: 3200, cda: 1.05, cl: 0, steer: 0.58, roll: 0.7, cyl: 8, tone: 0.85,
  },
  van: {
    name: 'カーゴ', desc: 'FR・V6 270ps・バン',
    geo: { L: 5.2, W: 2.0, wb: 3.2, ovF: 0.9, wheelR: 0.36, wheelW: 0.24, track: 1.72, clear: 0.2,
      yNose: 0.95, yCowl: 1.16, yBelt: 1.18, yDeck: 1.2, yTail: 1.2, roofH: 2.3,
      zA: 1.68, zB: 1.08, zC: -2.42, zD: -2.52, noseW: 0.86, tailW: 0.97, rf: 0.35, rr: 0.05, tumble: 0.95, van: true, glassZ: 0.55 },
    mass: 2350, cgH: 0.85, frontW: 0.52, k: [56000, 66000], c: [3800, 4400], rest: 0.28, arb: [26000, 16000],
    mu: 0.92, torque: T([[800, 250], [2500, 350], [4000, 365], [5000, 335], [5600, 300]]),
    idle: 700, redline: 5600, gears: [4.2, 2.5, 1.6, 1.2, 0.95, 0.76], final: 3.7, drive: 0, ieng: 0.2,
    brake: [4300, 3000], hand: 3000, cda: 1.35, cl: 0, steer: 0.6, roll: 0.7, cyl: 6, tone: 0.7,
  },
  truck: {
    name: 'ボックストラック', desc: 'FR・ディーゼル 6.5t',
    geo: { L: 7.4, W: 2.3, wb: 4.3, ovF: 1.15, wheelR: 0.48, wheelW: 0.3, track: 1.9, clear: 0.32,
      yNose: 1.3, yCowl: 1.5, yBelt: 1.52, yDeck: 1.5, yTail: 1.4, roofH: 2.75,
      zA: 3.0, zB: 2.62, zC: 1.75, zD: 1.62, noseW: 0.9, tailW: 1.0, rf: 0.25, rr: 0.04, tumble: 0.93, truck: true, boxZ: 1.45, boxH: 3.5 },
    mass: 6500, cgH: 1.05, frontW: 0.42, k: [150000, 190000], c: [9000, 11000], rest: 0.3, arb: [60000, 50000],
    mu: 0.9, torque: T([[700, 700], [1400, 1000], [2000, 980], [2500, 860], [2900, 720]]),
    idle: 650, redline: 2800, gears: [6.4, 4.2, 2.8, 1.9, 1.35, 1.0], final: 4.4, drive: 0, ieng: 0.8,
    brake: [11000, 11000], hand: 9000, cda: 4.5, cl: 0, steer: 0.62, roll: 0.75, cyl: 6, tone: 0.5, diesel: true,
  },
};
CARS.taxi = { ...CARS.sedan, name: 'タクシー', desc: 'FF・V6・セダン（タクシー）', geo: { ...CARS.sedan.geo, taxi: true } };

CARS.tank = TANK;
funCars(CARS); // チートでしか出せない車（funcars.js）
export const PLAYER_CARS = ['coupe', 'muscle', 'sedan', 'hatch', 'suv', 'pickup', 'van', 'truck'];
export const CAR_COLORS = [0xe9e9e6, 0xf2f2ef, 0x15171a, 0x0b0c0e, 0x9da2a8, 0x6b7076, 0x7d8288, 0x1c2f55, 0x7b1414, 0x9a1b1b, 0x1d3b2a, 0xb8ab8c, 0x4d3424, 0x2d5c8a, 0x3a3f46, 0xd8d4c8];
export const SPORT_COLORS = [0xc4161c, 0xf2b705, 0x1b4fd1, 0x101214, 0xf4f4f2, 0xe0560f, 0x0f7a3e, 0x6a6f75];
// 交通の車種の出現比率
export const TRAFFIC_MIX = [['sedan', 30], ['hatch', 16], ['suv', 17], ['pickup', 10], ['van', 8], ['taxi', 7], ['coupe', 4], ['muscle', 4], ['truck', 4]];
