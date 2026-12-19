// 車内ラジオ: 自分の音楽ファイルを入れると、車に乗っているあいだ順番に流れる（最後まで行ったら最初から）。
// 曲はこのブラウザの中（IndexedDB）にだけ保存し、サイトには上げない。曲の順番・名前は localStorage。
// 降りると止まって、乗るとつづきから。スマホの「ラジオ」タブを開いているあいだは車の外でも流れる（並べ替えの試し聞き）。
const DB = 'gta-radio', ST = 'files', LS = 'gta-radio-list';

export class Radio {
  constructor(GM) {
    this.GM = GM;
    this.list = []; // { id, name }
    this.i = 0; this.on = true; this.vol = 0.7;
    try { const s = JSON.parse(localStorage.getItem(LS) || 'null'); if (s) { this.list = s.list || []; this.i = s.i || 0; this.on = s.on !== false; this.vol = s.vol ?? 0.7; } } catch (e) { /* 壊れていたら空から */ }
    if (this.i >= this.list.length) this.i = 0;
    this.el = new Audio(); this.el.preload = 'auto';
    this.el.onended = () => this.go(this.i + 1, true);
    this.el.onerror = () => { if (this.url && this.el.error) this.skipBad(); };
    this.url = null; this.loadedId = null; this.loading = null;
    this.fade = 0; this.wasIn = false; this.bad = 0;
  }
  save() { try { localStorage.setItem(LS, JSON.stringify({ list: this.list, i: this.i, on: this.on, vol: this.vol })); } catch (e) { /* 容量いっぱい */ } }
  db() {
    return this._db || (this._db = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  }
  async req(mode, fn) {
    const d = await this.db();
    return new Promise((res, rej) => {
      const t = d.transaction(ST, mode), r = fn(t.objectStore(ST));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  get cur() { return this.list[this.i] || null; }

  // ファイルを足す（選んだ順。ファイル名の拡張子をとって曲名に）
  async add(files) {
    let n = 0;
    for (const f of files) {
      if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i.test(f.name)) continue;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      await this.req('readwrite', (s) => s.put(f, id));
      this.list.push({ id, name: f.name.replace(/\.[^.]+$/, '') });
      n++;
    }
    this.save();
    return n;
  }
  async remove(k) {
    const t = this.list[k]; if (!t) return;
    this.list.splice(k, 1);
    await this.req('readwrite', (s) => s.delete(t.id)).catch(() => {});
    if (t.id === this.loadedId) { this.unload(); if (this.i >= this.list.length) this.i = 0; }
    else if (k < this.i) this.i--;
    this.save();
  }
  move(k, d) {
    const j = k + d; if (j < 0 || j >= this.list.length) return;
    const L = this.list; [L[k], L[j]] = [L[j], L[k]];
    if (this.i === k) this.i = j; else if (this.i === j) this.i = k;
    this.save();
  }
  unload() { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); if (this.url) URL.revokeObjectURL(this.url); this.url = null; this.loadedId = null; }
  async loadCur() {
    const t = this.cur; if (!t || t.id === this.loadedId) return;
    if (this.loading === t.id) return;
    this.loading = t.id;
    let blob = null;
    try { blob = await this.req('readonly', (s) => s.get(t.id)); } catch (e) { blob = null; }
    this.loading = null;
    if (this.cur !== t) return; // 読んでいるあいだに曲が変わった
    if (!blob) { this.skipBad(); return; }
    this.unload();
    this.url = URL.createObjectURL(blob); this.loadedId = t.id;
    this.el.src = this.url;
  }
  skipBad() { // 読めない曲は飛ばす（全部だめなら止める）
    this.unload();
    if (++this.bad >= this.list.length) { this.on = false; this.bad = 0; this.GM.toast('ラジオの曲が読めない', 2); return; }
    this.go(this.i + 1, true);
  }
  // k 曲目へ（auto: 曲が終わって次へ。曲名を出す）
  go(k, auto = false) {
    const n = this.list.length; if (!n) return;
    this.i = ((k % n) + n) % n;
    if (!auto) this.bad = 0;
    this.unload(); this.save();
    this.announce = true;
  }
  toggle() { this.on = !this.on; this.save(); this.GM.toast(this.on ? 'ラジオ オン' : 'ラジオ オフ', 1.5); }
  setVol(v) { this.vol = v; this.save(); }

  // 毎フレーム（一時停止中も）。inCar: 車に乗っている。preview: スマホのラジオタブを開いている
  update(dt, inCar, paused, preview, gameVol) {
    const want = this.on && this.list.length > 0 && ((inCar && !paused) || preview);
    if (inCar && !this.wasIn) this.announce = true;
    this.wasIn = inCar;
    if (want) {
      if (this.loadedId !== (this.cur && this.cur.id)) { this.loadCur(); return; }
      if (this.el.paused && this.el.readyState >= 2) {
        const p = this.el.play(); if (p && p.catch) p.catch(() => {});
        if (this.announce && this.cur && !preview) this.GM.toast(`♪ ${this.cur.name}`, 3);
        this.announce = false;
      }
      this.fade = Math.min(1, this.fade + dt * 3);
    } else {
      this.fade = Math.max(0, this.fade - dt * 4);
      if (this.fade === 0 && !this.el.paused) this.el.pause();
    }
    this.el.volume = Math.max(0, Math.min(1, this.fade * this.vol * gameVol));
  }
}
