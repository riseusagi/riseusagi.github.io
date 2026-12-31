// 記念写真: カメラが自分の前へまわり、ポーズを選んで撮る。画面の文字は写らない。オンラインの友達も、近くにいれば自動で枠に入る
import * as THREE from 'three';
import { EMOTES } from './emotes.js';
import { heightAt } from './world.js';

const V = THREE.Vector3, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const POSES = [{ id: '', name: '立つ' }, ...EMOTES.filter((e) => e.pose), ...['sit', 'lie'].map((i) => EMOTES.find((e) => e.id === i))];
const _c = new V(), _d = new V();

export class Photo {
  constructor(GM, box, touch, start) {
    this.GM = GM; this.touch = touch; this.start = start; this.on = false; this.dist = 3.6; this.i = 0; this.timer = 0; this.shoot = false; this.n = 0; this.url = '';
    const e = this.el = document.createElement('div'); e.className = 'oc-photo'; e.hidden = true;
    e.innerHTML = `<div class="fr"><i></i><i></i><i></i><i></i></div><b class="cnt" hidden></b><div class="fl"></div>
      <div class="bar"><button type="button" data-p="prev" aria-label="前のポーズ">◀</button><b class="ps"></b><button type="button" data-p="next" aria-label="次のポーズ">▶</button><button type="button" data-p="in" aria-label="寄る">＋</button><button type="button" data-p="out" aria-label="引く">－</button><button type="button" data-p="timer">3秒後</button><button type="button" class="sh" data-p="shot">撮る</button><button type="button" data-p="end">終わる</button></div>
      <p class="keys">A / D ポーズ　マウス 向き　ホイール 寄る・引く　<b>左クリック 撮る</b>　右クリック 3 秒後に撮る　F 終わる</p>
      <div class="card" hidden><img alt="撮った写真"><span></span><button type="button" data-p="save">保存</button></div>`;
    e.classList.toggle('t', touch); box.appendChild(e); const q = (s) => e.querySelector(s); this.p = { ps: q('.ps'), cnt: q('.cnt'), fl: q('.fl'), card: q('.card'), img: q('img'), txt: q('.card span') };
    e.addEventListener('click', (ev) => { const b = ev.target.closest('[data-p]'); if (b) this.act(b.dataset.p); });
  }
  act(k) {
    if (k === 'prev') this.pose(-1); else if (k === 'next') this.pose(1); else if (k === 'in') this.zoom(-1); else if (k === 'out') this.zoom(1);
    else if (k === 'timer') this.timer = 3; else if (k === 'shot') this.shoot = true; else if (k === 'end') this.close(); else if (k === 'save') this.save();
  }
  open() { if (this.on) return; this.on = true; this.i = 1; this.dist = 3.6; this.timer = 0; this.shoot = false; this.el.hidden = false; this.box = this.el.parentElement; this.box.classList.add('photo'); this.pose(0); }
  close() { if (!this.on) return; this.on = false; this.el.hidden = true; this.box.classList.remove('photo'); this.p.card.hidden = true; this.GM.P.em = null; this.timer = 0; this.onClose && this.onClose(); }
  pose(d) { const n = POSES.length; this.i = (this.i + d + n) % n; const e = POSES[this.i]; this.p.ps.textContent = e.name; this.start(e.id); }
  // コントローラーを使っている間は、下の案内をそのボタン名に
  keysText(pad) {
    const e = this.el.querySelector('p.keys'); if (!e) return; this._keys = this._keys || e.innerHTML; const n = (i) => pad.name(i);
    e.innerHTML = pad.on ? `${n(14)} / ${n(15)} ポーズ　${pad.one ? 'スティック' : '右スティック'} 向き　${n(12)} / ${n(13)} 寄る・引く　<b>${n(7)} 撮る</b>　${n(6)} 3 秒後に撮る　${n(3)} 終わる` : this._keys;
  }
  zoom(d) { this.dist = clamp(this.dist * (d > 0 ? 1.14 : 1 / 1.14), 1.5, 14); }
  // カメラ: 自分（と近くの友達）を中心に、見る向きの反対側へ下がる
  camera(cam, camS, dt) {
    const P = this.GM.P, c = _c.set(P.pos.x, P.pos.y, P.pos.z); let n = 1, wide = 0; const N = this.GM.net;
    if (N && N.on) for (const r of N.remotes.values()) if (r.st && !r.st.dead && !r.st.mech && r.pos.distanceTo(P.pos) < 5) { c.add(r.pos); n++; wide = Math.max(wide, r.pos.distanceTo(P.pos)); }
    c.multiplyScalar(1 / n); const e = POSES[this.i], low = e.id === 'sit' ? 0.62 : e.id === 'lie' ? 0.45 : this.dist < 2.4 ? 1.35 : 1.02; c.y += low;
    const k = this.ready ? 1 - Math.exp(-7 * dt) : 1; (this.at || (this.at = new V())); if (!this.ready) this.at.copy(c); this.at.lerp(c, k); this.ready = true;
    const p = clamp(camS.pitch, -0.35, 1.3), d = this.dist + wide * 0.75; _d.set(Math.sin(camS.yaw) * Math.cos(p), -Math.sin(p), Math.cos(camS.yaw) * Math.cos(p)); const q = cam.position.copy(this.at).addScaledVector(_d, -d);
    const t = this.GM.chunks.segmentHit(this.at.x, this.at.y, this.at.z, q.x, q.y, q.z); if (t < 1) q.lerpVectors(this.at, q, Math.max(0.15, t - 0.25 / d));
    q.y = Math.max(q.y, heightAt(q.x, q.z) + 0.25); cam.lookAt(this.at); return 46;
  }
  // カメラと自分の間を横切る通行人は写さない
  hides(p) { const c = this.GM.camera.position, a = this.at; if (!a) return false; const dx = a.x - c.x, dz = a.z - c.z, l = Math.hypot(dx, dz) || 1, u = ((p.x - c.x) * dx + (p.z - c.z) * dz) / l, s = Math.abs((p.x - c.x) * dz - (p.z - c.z) * dx) / l; return u > -0.6 && u < l + 0.5 && s < 0.5 + u * 0.45; }
  update(dt) {
    if (!this.on) { this.ready = false; return; }
    const c = this.p.cnt; if (this.timer > 0) { const b = Math.ceil(this.timer); this.timer -= dt; if (this.timer <= 0) { this.shoot = true; c.hidden = true; } else { c.hidden = false; if (c.textContent !== String(b)) { c.textContent = b; this.beep(b); } } } else if (!c.hidden) { c.hidden = true; c.textContent = ''; }
  }
  beep() { const A = this.GM.audio; if (!A || !A.ctx || A.ctx.state !== 'running') return; const o = A.ctx.createOscillator(), g = A.ctx.createGain(), t = A.ctx.currentTime; o.frequency.value = 880; g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g).connect(A.master); o.start(t); o.stop(t + 0.13); }
  // 描いた直後に呼ぶ（画面をそのまま画像にする）
  capture(cv) {
    if (!this.shoot) return; this.shoot = false; const fl = this.p.fl; fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
    const A = this.GM.audio; if (A && A.ctx && A.ctx.state === 'running') { const t = A.ctx.currentTime; A.noiseBurst(A.master, t, 0.03, 'highpass', 3000, 2400, 0.8, 0.35); A.noiseBurst(A.master, t + 0.08, 0.05, 'highpass', 2200, 1600, 0.8, 0.3); }
    cv.toBlob((b) => {
      if (!b) { this.GM.toast('写真を作れなかった', 2); return; } if (this.url) URL.revokeObjectURL(this.url);
      const d = new Date(), z = (v) => String(v).padStart(2, '0'); this.blob = b; this.url = URL.createObjectURL(b); this.name = `photo_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`;
      this.p.img.src = this.url; this.p.card.hidden = false; this.GM.stat.photo = (this.GM.stat.photo || 0) + 1; this.n++;
      if (this.touch) this.p.txt.textContent = '「保存」で端末に残せます'; else { this.save(); this.p.txt.textContent = 'ダウンロードに保存しました'; }
      clearTimeout(this.ct); this.ct = setTimeout(() => { this.p.card.hidden = true; }, this.touch ? 12000 : 4500);
    }, 'image/png');
  }
  async save() {
    if (!this.blob) return;
    if (this.touch && navigator.canShare) { const f = new File([this.blob], this.name, { type: 'image/png' }); if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e && e.name === 'AbortError') return; } } }
    const a = document.createElement('a'); a.href = this.url; a.download = this.name; document.body.appendChild(a); a.click(); a.remove();
  }
}
