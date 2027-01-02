// キーボードの割り当て（設定で変えられる）。押されたキーを「はじめの割り当てのキー」に読みかえてから main.js に渡すので、ゲームの中はいつも元のキー名で書く
// 場面（歩き・車・モビルスーツ）ごとに、変えた分だけ CS.opt.kbMap[場面][元のキー] = 実際のキー に入れる
// キーを使う操作を増やしたら ACT にも足す
const MOVE = [['KeyW', '前へ'], ['KeyS', '後ろへ'], ['KeyA', '左へ'], ['KeyD', '右へ']];
export const ACT = {
  foot: [...MOVE, ['ShiftLeft', '走る'], ['Space', 'ジャンプ・よじ登る'], ['KeyC', 'しゃがむ・潜る'], ['KeyF', '乗り物に乗る（走っている車も奪える）'], ['KeyE', '店に入るなどの操作'], ['KeyR', 'リロード'],
    ['KeyQ', '武器の一覧（長押し）・前の武器'], ['KeyG', '動作の一覧（長押し）・前の動作'], ['KeyV', '電車などの視点の切り替え']],
  car: [['KeyW', 'アクセル'], ['KeyS', 'ブレーキ・バック'], ['KeyA', '左へ曲がる'], ['KeyD', '右へ曲がる'], ['Space', 'サイドブレーキ・上昇・跳ぶ'], ['ShiftLeft', 'ニトロ・下降'], ['KeyF', '降りる'], ['KeyE', '店に入るなどの操作'], ['KeyR', 'ひっくり返った車を起こす'],
    ['KeyH', 'クラクション'], ['KeyC', '後ろを見る'], ['KeyV', '視点の切り替え'], ['KeyB', 'ラジオ'], ['Comma', '左ウィンカー（ゆっくり曲がるときは自動）'], ['Period', '右ウィンカー']],
  mech: [...MOVE, ['ShiftLeft', 'ブースト'], ['Space', '上昇'], ['KeyQ', '下降'], ['KeyE', 'サーベルなどの格闘'], ['KeyR', '特別な装備（ファンネルなど）'], ['KeyX', '変形'], ['KeyZ', '頭部バルカン'], ['KeyV', '視点の切り替え'], ['KeyF', '降りる']],
};
const TITLE = { foot: '歩き', car: '車・乗り物', mech: 'モビルスーツ' }, SC = { foot: 'foot', car: 'car', pass: 'car', mech: 'mech', raf: 'mech' };
// 使えないキー: ほかの役目があるもの、ブラウザや日本語入力が先に受け取るもの（Ctrl＋W でページが閉じる、など）
const NG = /^(Escape|Tab|KeyM|KeyT|Control|Alt|Meta|OS|F\d|CapsLock|Lang|Convert|NonConvert|KanaMode|Arrow|Digit|ContextMenu|PrintScreen|Unidentified|$)/;
const NAME = { Space: 'Space', ShiftLeft: 'Shift', Enter: 'Enter', Backspace: 'Backspace', Minus: '-', Equal: '^', Backquote: '`', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: ':', Backslash: ']', IntlRo: '_', IntlYen: '¥', Comma: ',', Period: '.', Slash: '/', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };
export const keyName = (c) => NAME[c] || c.replace(/^Key/, '').replace(/^Numpad/, 'テンキー ');
const norm = (c) => (c === 'ShiftRight' ? 'ShiftLeft' : c);
const TOK = /WASD|A\/D\/S|W\/S|A\/D|Space\/Shift|Space|Shift|(?<![\p{L}0-9\-.])[A-Z](?![A-Za-z0-9\-])/gu, CODE = { Space: 'Space', Shift: 'ShiftLeft' };

export class Keybind {
  constructor(GM, ui, mode) {
    this.GM = GM; this.ui = ui; this.mode = mode; this.held = new Map(); this.cap = null;
    addEventListener('keydown', (e) => { if (this.cap) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.take(norm(e.code)); } }, true); // 割り当て待ち: ほかの所へは渡さない
    addEventListener('pointerdown', (e) => { if (this.cap && !this.cap.el.contains(e.target)) this.end(); }, true);
  }
  map(s) { const o = this.GM.CS.opt.kbMap; return (o && o[s]) || null; }
  key(s, a) { const m = this.map(s); return (m && m[a]) || a; } // 操作（元のキー）→ 実際のキー
  // 実際のキー → 元のキー。使わなくなったキーは null
  tr(code) {
    const s = SC[this.mode()], m = s && this.map(s); if (!m) return code;
    const c = norm(code), a = ACT[s].find((q) => this.key(s, q[0]) === c); if (a) return a[0] === c ? code : a[0];
    return m[c] ? null : code;
  }
  down(code) { if (this.held.has(code)) return this.held.get(code); const c = this.tr(code); this.held.set(code, c); return c; } // 離すまで同じ読みかえ（押したまま乗り降りしても残らない）
  up(code) { const c = this.held.has(code) ? this.held.get(code) : this.tr(code); this.held.delete(code); return c; }
  // 案内の文のキー名を、いまの割り当てに
  text(t, soft) {
    const s = SC[this.mode()], m = s && this.map(s); if (!m || typeof t !== 'string') return t;
    const n = (k) => keyName(this.key(s, CODE[k] || 'Key' + k));
    return t.replace(TOK, (k, i, all) => {
      if (k === 'WASD') { const r = [...k].map(n); return r.every((x) => x.length === 1) ? r.join('') : r.join('・'); }
      if (k.includes('/')) return k.split('/').map(n).join('/');
      if (k.length === 1 && soft && !/^ (で|を|キー|長押し)/.test(all.slice(i + 1))) return k;
      return n(k);
    });
  }
  // ------------------------------------------------------------ 設定の画面
  mount(el) {
    this.el = el; const O = this.GM.CS.opt;
    el.innerHTML = `<p class="oc-note">キーを選んでから、使いたいキーを押すと変わります（Esc でやめる）。使用中のキーを選ぶと入れ替わります。</p>${Object.keys(ACT).map((s) => `<h5>${TITLE[s]}</h5><table class="oc-keys">${ACT[s].map(([a, l]) => `<tr><td><button type="button" data-kb="${s}.${a}">${keyName(this.key(s, a))}</button></td><td>${l}</td></tr>`).join('')}</table>${this.map(s) ? `<div class="oc-row"><button type="button" data-krs="${s}">この割り当てを元に戻す</button></div>` : ''}`).join('')}`;
    el.querySelectorAll('[data-krs]').forEach((b) => { b.onclick = () => { delete O.kbMap[b.dataset.krs]; this.done(); }; });
    el.querySelectorAll('[data-kb]').forEach((b) => { b.onclick = () => { this.end(); const [s, a] = b.dataset.kb.split('.'); this.cap = { s, a, el: b }; b.textContent = 'キーを押す'; b.classList.add('on'); b.blur(); }; });
  }
  done() { this.held.clear(); this.GM.save(); this.ui.relabel(); const y = this.el.closest('.oc-body'), t = y && y.scrollTop; this.mount(this.el); if (y) y.scrollTop = t; }
  end() { const c = this.cap; if (!c) return; this.cap = null; c.el.classList.remove('on'); c.el.textContent = keyName(this.key(c.s, c.a)); }
  take(code) {
    const c = this.cap; if (!c.el.isConnected || code === 'Escape') { this.end(); return; }
    if (NG.test(code)) { this.ui.toast('このキーは割り当てられません', 2.5); return; }
    const o = this.set(c.s, c.a, code); this.cap = null; this.done(); if (o) this.ui.toast(`「${o[1]}」と入れ替えた`, 2.5);
  }
  // 同じ場面で使っているキーを選んだら入れ替える
  set(s, a, code) {
    const O = this.GM.CS.opt, cur = this.key(s, a), o = ACT[s].find((q) => q[0] !== a && this.key(s, q[0]) === code), all = (O.kbMap = O.kbMap || {}), m = (all[s] = all[s] || {});
    if (o) m[o[0]] = cur; m[a] = code; for (const k in m) if (m[k] === k) delete m[k]; if (!Object.keys(m).length) delete all[s]; return o;
  }
}
