// エモート（手を振る・踊る・座る など）と、それを選ぶ「動作」のホイール（PC は G、スマホは「動作」ボタン。長押しして倒す）。スケボーもここから出す。
// 姿勢は human.js の Crowd が、ふだんの姿勢に重ねる（emotePose）。オンラインは番号と経過時間だけ送る（net.js の em）
import { WeaponWheel, sector, RO, RI } from './wheel.js';

const S = Math.sin, PI = Math.PI;
const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const saw = (x) => x - Math.floor(x);

// len: 1 回で終わる長さ（秒）。無ければ動くまで続く。順番は変えない（オンラインで番号を送る）
export const EMOTES = [
  { id: 'wave', name: '手を振る', len: 4 }, { id: 'bow', name: 'おじぎ', len: 2.2 }, { id: 'clap', name: '拍手', len: 5 }, { id: 'cheer', name: 'バンザイ', len: 4 },
  { id: 'taunt', name: '挑発', len: 3.6 }, { id: 'step', name: 'ステップ' }, { id: 'robot', name: 'ロボットダンス' }, { id: 'groove', name: 'ノリノリ' },
  { id: 'flip', name: 'バク宙', len: 1.15 }, { id: 'sit', name: '座る' }, { id: 'lie', name: '寝転ぶ' },
  // 写真のポーズ（photo.js。ホイールには出さない）
  { id: 'p_hand', name: '片手を上げる', pose: 1 }, { id: 'p_open', name: '両手を広げる', pose: 1 }, { id: 'p_arms', name: '腕組み', pose: 1 }, { id: 'p_hip', name: '腰に手', pose: 1 },
  { id: 'p_point', name: '指差し', pose: 1 }, { id: 'p_guts', name: 'ガッツポーズ', pose: 1 }, { id: 'p_jump', name: 'ジャンプ', pose: 1 }, { id: 'p_side', name: '肩を組む', pose: 1 },
];
export const WHEEL_EMOTES = EMOTES.filter((e) => !e.pose);
export const EMOTE_N = Object.fromEntries(EMOTES.map((e, i) => [e.id, i]));

// 姿勢。角度の決まりは human.js と同じ（肩: 0 下・-π/2 前・-π 上、ひじ・ひざは曲げる角度、ab は横へ開く角度、tw は腕を軸にひねる角度）。
// dy: 腰を下げる、sw: 横へずらす、fl/fr: 足首 [前後, 高さ]、legs: 脚の角度を直に決める（床に座る・寝る）、lie: 仰向け、up/rot: 体ごと浮かせて回す
const O = { fl: [0, 0], fr: [0, 0] };
export function emotePose(id, t) {
  const o = O;
  o.dy = o.sw = o.lean = o.ry = o.roll = 0; o.fl[0] = o.fl[1] = o.fr[0] = o.fr[1] = 0; o.legs = null; o.lie = 0; o.up = 0; o.rot = 0; o.sit = 0;
  o.shL = o.shR = 0.02; o.abL = 0.1; o.abR = -0.1; o.elL = o.elR = -0.2; o.twL = o.twR = 0; o.hp = o.hy = o.tw = 0;
  switch (id) {
    case 'wave': { const w = S(t * 9); o.shR = -2.8; o.abR = 0.38 + w * 0.26; o.elR = -0.25; o.hy = -0.12; o.hp = -0.06; o.sw = -0.02 + S(t * 4.5) * 0.012; o.roll = 0.03; break; }
    case 'bow': { const k = sm(0, 0.55, t) * (1 - sm(1.35, 2.05, t)); o.lean = 0.62 * k; o.hp = 0.25 * k; o.shL = o.shR = -0.55 * k; o.abL = 0.05; o.abR = -0.05; o.elL = o.elR = -0.12; o.fl[0] = o.fr[0] = -0.05 * k; break; }
    case 'clap': { const c = 0.5 + 0.5 * S(t * 15); o.shL = o.shR = -0.72; o.elL = o.elR = -1.05; o.twL = -0.28 - c * 0.36; o.twR = 0.28 + c * 0.36; o.abL = 0.1; o.abR = -0.1; o.hp = 0.04; o.dy = 0.01 + 0.008 * S(t * 7.5); break; }
    case 'cheer': { const b = Math.abs(S(t * 5)), a = sm(0, 0.25, t); o.shL = o.shR = -0.6 - (2.1 + 0.25 * b) * a; o.abL = -0.32; o.abR = 0.32; o.elL = o.elR = -0.35 + 0.25 * b; o.dy = 0.07 * (1 - b); o.up = 0.1 * b * a; o.hp = -0.22; break; }
    case 'taunt': { const p = saw(t * 1.5), b = p < 0.5 ? sm(0, 0.35, p) * (1 - sm(0.35, 0.5, p)) : 0; o.shR = -1.25; o.elR = -0.2 - b * 1.25; o.abR = -0.08; o.twR = 0.1; o.shL = 0.35; o.abL = 0.72; o.elL = -1.55; o.twL = -1.05; o.sw = 0.035; o.fl[0] = 0.12; o.hp = -0.12 + b * 0.1; o.hy = 0.1; o.roll = -0.04; break; }
    case 'step': { // 左右に踏みかえながら、腕を振り上げる
      const w = t * 4.4, a = S(w), b = Math.abs(S(w)); o.sw = a * 0.09; o.dy = 0.05 + 0.05 * S(w * 2 + 1.2); o.ry = a * 0.28; o.tw = a * 0.3; o.roll = -a * 0.06;
      o.fl[1] = Math.max(0, -a) * 0.14; o.fr[1] = Math.max(0, a) * 0.14; o.fl[0] = -0.05 + Math.max(0, -a) * 0.12; o.fr[0] = -0.05 + Math.max(0, a) * 0.12;
      o.shL = -0.9 - a * 0.7; o.shR = -0.9 + a * 0.7; o.elL = o.elR = -1.5 + 0.3 * b; o.abL = 0.35; o.abR = -0.35; o.hp = 0.08 * S(w * 2); o.hy = -a * 0.2; break;
    }
    case 'robot': { // 決まった形へカクッと移る
      const T = t * 1.9, i = Math.floor(T), k = sm(0, 0.22, saw(T)), P = [[-1.57, -1.57, 0.05, 0.05, 0.45, 0.35], [0.05, -1.57, -1.57, 0.05, -0.45, -0.35], [-1.57, 0, -1.57, 0, 0, 0.6], [0.05, -1.57, 0.05, -1.57, 0.3, -0.6], [-2.9, 0, 0.05, -1.57, -0.3, 0.4], [0.05, -1.57, -2.9, 0, 0.3, -0.4]];
      const A = P[(i + 5) % 6], B = P[i % 6], L = (n) => A[n] + (B[n] - A[n]) * k; o.shL = L(0); o.elL = L(1); o.shR = L(2); o.elR = L(3); o.tw = L(4) * 0.8; o.hy = L(5); o.abL = 0.16; o.abR = -0.16;
      o.dy = 0.03 + 0.03 * S(k * PI); o.roll = (i % 2 ? 1 : -1) * 0.05 * k; break;
    }
    case 'groove': { // ひざでリズムを取り、両腕を左右へ大きく流す。ときどき 1 回転
      const w = t * 5.2, a = S(w / 2), b = 0.5 + 0.5 * S(w); o.dy = 0.05 + b * 0.09; o.sw = a * 0.07; o.lean = 0.12 + b * 0.06; o.tw = a * 0.55; o.fl[0] = 0.08; o.fr[0] = -0.08;
      const up = sm(-0.2, 0.7, a); o.shL = -1.2 - up * 1.5; o.shR = -1.2 - (1 - up) * 1.5; o.elL = -0.5; o.elR = -0.5; o.abL = 0.15 - up * 0.5; o.abR = -0.15 + (1 - up) * 0.5; o.hp = 0.14 * b; o.hy = a * 0.25;
      const c = (t % 9.6) / 1.1; if (t > 4.8 && c < 1) { o.ry = sm(0, 1, c) * PI * 2; o.fl[1] = 0.05; } break;
    }
    case 'flip': { // しゃがむ → 跳んで抱えこみ、後ろへ 1 回転 → 着地
      const c = sm(0, 0.16, t) * (1 - sm(0.2, 0.3, t)), l = sm(0.88, 0.95, t) * (1 - sm(0.97, 1.15, t)), h = cl((t - 0.26) / 0.64), a = 4 * h * (1 - h), tk = sm(0.15, 0.4, h) * (1 - sm(0.66, 0.95, h));
      o.dy = 0.3 * c + 0.24 * l; o.lean = 0.45 * c + 0.35 * l; o.up = a * 0.95; o.rot = -sm(0.05, 0.97, h) * PI * 2;
      if (h > 0 && h < 1) o.legs = [-0.1 - 1.9 * tk, 0.15 + 1.85 * tk, -0.1 - 1.9 * tk, 0.15 + 1.85 * tk, 0.4];
      o.shL = o.shR = h > 0 ? -2.8 + 2.1 * tk + 2.2 * sm(0.75, 1, h) : 0.9 * c; o.elL = o.elR = -0.2 - 0.9 * tk; o.hp = -0.3 * sm(0, 0.2, h) * (1 - h) + 0.3 * tk; break;
    }
    case 'sit': { o.sit = 1; o.lean = -0.3; o.legs = [-1.98, 1.62, -1.2, 0.1, 0.2]; o.shL = o.shR = 0.72; o.elL = o.elR = 0; o.abL = 0.26; o.abR = -0.26; o.hp = 0.12 + S(t * 0.8) * 0.03; o.hy = S(t * 0.35) * 0.35; break; }
    case 'lie': { o.lie = 1; o.legs = [-0.95, 1.6, 0.02, 0.06, 0.25]; o.shL = o.shR = -2.72; o.elL = o.elR = -2.1; o.twL = -0.75; o.twR = 0.75; o.abL = -0.5; o.abR = 0.5; o.hp = 0.3; break; }
    case 'p_hand': o.shR = -2.95; o.abR = 0.3; o.elR = -0.12; o.shL = 0.05; o.abL = 0.16; o.sw = 0.02; o.fl[0] = 0.05; o.hp = -0.08; o.roll = -0.03; break;
    case 'p_open': o.shL = o.shR = -0.15; o.abL = 1.72; o.abR = -1.72; o.elL = o.elR = -0.15; o.hp = -0.18; o.lean = -0.06; break;
    case 'p_arms': o.shL = -0.72; o.shR = -0.86; o.elL = o.elR = -1.5; o.twL = -1.12; o.twR = 1.12; o.abL = 0.18; o.abR = -0.18; o.hp = -0.06; o.lean = -0.04; break;
    case 'p_hip': o.shL = o.shR = 0.42; o.abL = 0.86; o.abR = -0.86; o.elL = o.elR = -1.6; o.twL = -1.1; o.twR = 1.1; o.hp = -0.08; o.sw = 0.03; o.fl[0] = 0.08; break;
    case 'p_point': o.shR = -1.62; o.abR = -0.12; o.elR = -0.03; o.shL = 0.4; o.abL = 0.84; o.elL = -1.6; o.twL = -1.1; o.ry = 0.35; o.hy = -0.3; o.fr[0] = 0.14; o.fl[0] = -0.12; o.dy = 0.03; break;
    case 'p_guts': o.shR = -1.0; o.abR = -0.42; o.elR = -2.1; o.shL = -0.25; o.abL = 0.3; o.elL = -1.5; o.fl[0] = 0.16; o.fr[0] = -0.16; o.dy = 0.07; o.lean = 0.05; o.hp = -0.1; o.ry = -0.25; o.hy = 0.22; break;
    case 'p_jump': o.up = 0.52; o.shL = o.shR = -2.75; o.abL = -0.42; o.abR = 0.42; o.elL = o.elR = -0.15; o.legs = [-0.35, 1.75, 0.1, 1.35, 0.5]; o.hp = -0.2; break;
    case 'p_side': o.shL = o.shR = -0.25; o.abL = 1.5; o.abR = -0.12; o.elL = -0.3; o.shR = 0; o.roll = 0.05; o.hy = 0.05; o.sw = 0.03; break;
  }
  return o;
}

// ---------------------------------------------------------------- 絵（棒人間。100×100 の中に、頭・体・手足の線）
const FIG = {
  snow: 'M46 13a8 8 0 1 0 .1 0zM47 31L42 50M47 34L64 40L74 32M47 34L32 42L22 38M42 50L58 58L62 74M42 50L34 62L32 70M14 62q2 5 8 6l52 11q7 1 10-5M22 86l2 2M50 92l2 2M76 92l2 1',
  ski: 'M56 13a8 8 0 1 0 .1 0zM54 31L40 48M53 34L58 46L70 46M40 48L54 58L46 74M70 40L52 78M20 70L74 86q8 2 12-5M16 78l54 16',
  glider: 'M8 38L50 14L92 38L50 30zM50 30L34 54H66zM50 58a6 6 0 1 0 .1 0zM44 66L20 74M46 62L38 54M54 62L62 54',
  photo: 'M14 34h18l7-11h22l7 11h18v44h-72zM50 42a13 13 0 1 0 .1 0zM76 42h3',
  wave: 'M50 17a9 9 0 1 0 .1 0zM50 38V62M50 41L68 32L74 14M50 41L38 54L36 66M50 62L42 90M50 62L58 90M82 10q5 5 3 12M65 10q-3 4-2 9',
  bow: 'M24 33a9 9 0 1 0 .1 0zM34 42L58 52M40 45L38 62L44 70M58 52L57 72L58 92M58 52L60 72L62 92',
  clap: 'M50 17a9 9 0 1 0 .1 0zM50 38V62M50 41L36 50L48 46M50 41L64 50L52 46M50 62L42 90M50 62L58 90M41 32l-5-6M59 32l5-6M50 31v-3',
  cheer: 'M50 19a9 9 0 1 0 .1 0zM50 40V63M50 43L34 32L28 12M50 43L66 32L72 12M50 63L40 90M50 63L60 90',
  taunt: 'M46 17a9 9 0 1 0 .1 0zM46 38V62M46 41L62 47L76 38M46 41L33 50L44 58M46 62L38 90M46 62L58 90M84 32q5 5 0 11',
  step: 'M54 16a9 9 0 1 0 .1 0zM53 37L48 60M53 40L68 46L74 32M53 40L38 48L28 40M48 60L60 72L52 84M48 60L42 90M20 86h12M66 88h10',
  robot: 'M41 14h18v16h-18zM50 34V62M34 38H66M34 38V54H22M66 38V22H78M44 62H56M44 62V90M56 62V90',
  groove: 'M44 18a9 9 0 1 0 .1 0zM46 38L52 60M46 41L62 34L74 20M46 41L58 48L74 42M52 60L40 72L42 90M52 60L66 72L64 90M80 58q5 4 0 9M86 54q8 8 0 17',
  flip: 'M66 60a9 9 0 1 0 .1 0zM56 62L38 50M54 60L44 40L56 32M38 50L50 34L34 26M20 74a36 36 0 0 1 10-52M30 22l-10 2M30 22l1 10M34 92h32',
  sit: 'M42 32a9 9 0 1 0 .1 0zM40 52L34 80M39 56L24 68L20 84M34 80L54 62L62 84M34 80L78 82M14 88h72',
  lie: 'M20 66a9 9 0 1 0 .1 0zM32 76H56M34 74L26 58L14 62M56 76L70 56L78 78M56 78H88M10 88h80',
  board: 'M46 13a8 8 0 1 0 .1 0zM47 31L42 50M47 34L64 40L74 34M47 34L32 42L24 36M42 50L56 58L60 74M42 50L34 62L34 74M18 71q3 5 9 5h44q6 0 9-5M32 83a3.500 3.500 0 1 0 .1 0zM66 83a3.500 3.500 0 1 0 .1 0z',
};
export class ActWheel extends WeaponWheel {
  // api: { use(id), last(): 前に使った動作, now(): 今している動作 }
  constructor(box, api, touch) {
    super(box, { next: () => api.use(api.last()), set: (id) => api.use(id), current: () => api.now(), gear: () => (api.gear ? api.gear() : []) }, touch);
    this.el.classList.add('act');
  }
  show() {
    if (!this.down || this.open) return;
    clearTimeout(this.timer); this.open = true;
    const L = this.items = [...(this.api.gear ? this.api.gear() : []), ...WHEEL_EMOTES], now = this.api.current(); this.list = L.map((e) => e.id);
    const n = L.length, st = PI * 2 / n, m = (RO + RI) / 2;
    const slots = L.map((e, i) => { const a = i * st, x = S(a) * m, y = -Math.cos(a) * m; return `<g class="s${e.id === now ? ' cur' : ''}" data-w="${e.id}"><path class="bg" d="${sector(RI, RO, a - st / 2, a + st / 2)}"/><path class="rim" d="${sector(RO + 5, RO + 9, a - st / 2, a + st / 2)}"/><svg x="${(x - 31).toFixed(1)}" y="${(y - 31).toFixed(1)}" width="62" height="62" viewBox="0 0 100 100"><path class="fig" d="${FIG[e.id]}"/></svg></g>`; }).join('');
    const Z = Math.min(470, this.box.clientHeight * 0.88, this.box.clientWidth * 0.94);
    this.el.innerHTML = `<svg class="ring" viewBox="-216 -216 432 432" style="width:${Z}px;height:${Z}px"><circle class="hub" r="${RI - 9}"/><circle class="tick" r="${RI - 5}"/>${slots}<path class="ptr" d="M0 ${-RI + 3}l9 12h-18z"/><text class="nm" y="4"></text><text class="tip" y="32"></text></svg>${this.touch && this.cx !== undefined ? `<i class="pad" style="left:${this.cx}px;top:${this.cy}px"><s></s></i>` : ''}`;
    this.g = [...this.el.querySelectorAll('.s')]; const q = (s) => this.el.querySelector(s); this.p = { ptr: q('.ptr'), nm: q('.nm'), tip: q('.tip'), knob: q('.pad s') };
    this.sel = undefined; this.el.hidden = false; void this.el.offsetWidth; this.el.classList.add('in'); this.pick();
  }
  info(w) {
    const e = this.items.find((x) => x.id === w);
    this.p.nm.textContent = e ? e.name : '動作'; this.p.nm.classList.toggle('long', !!e && e.name.length > 6);
    this.p.tip.textContent = e ? (e.tip || '離して始める') : '倒して選ぶ';
  }
}
