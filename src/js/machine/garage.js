// マシンバトル: ガレージ（組み立て画面）
import * as THREE from 'three';
import { buildPart, mats } from './look.js';
import { analyze } from './sim.js';
import { setupScene } from './view.js';
import { PARTS, CATS, JOINT_MODES, PAINT, paramsOf, optsOf, keysOf, statsOf, keyName, costOf, cleanBlueprint, newBlueprint, nodesOf } from './partdefs.js';
import { q4, v3, obbHit, DEG } from './m3.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GRID = 0.25;
const MAX_PARTS = 600;
// 設定の数値の範囲（partdefs の O にある名前）
const OPT_NUM = { speed: [0.2, 3, 0.1, '速さ', '倍'], power: [0.2, 3, 0.1, '力', '倍'], min: [-179, 0, 1, '－の限界', '°'], max: [0, 179, 1, '＋の限界', '°'], height: [0.4, 3, 0.1, '浮く高さ', 'm'], angle: [5, 45, 1, '動く角度', '°'], phase: [0, 359, 15, '歩くタイミングのずれ', '°'] };
const OPT_BOOL = { inv: '向きを逆にする', steer: '曲がるときタイヤの向きを変える', always: 'キーなしでずっと動かす', face: '照準の方へ体を向ける' };

function alignQ(N) {
  const y = new THREE.Vector3(...N).normalize();
  let ref = new THREE.Vector3(0, 0, 1);
  if (Math.abs(y.dot(ref)) > 0.9) ref.set(0, 1, 0);
  const z = ref.sub(y.clone().multiplyScalar(ref.dot(y))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  return [q.x, q.y, q.z, q.w];
}
const r3 = (x) => Math.round(x * 1000) / 1000;
const rq = (q) => q4.norm(q).map((x) => Math.round(x * 1e5) / 1e5);
const mirrorX = (p) => ({ ...JSON.parse(JSON.stringify(p)), x: [-p.x[0], p.x[1], p.x[2]], q: [p.q[0], -p.q[1], -p.q[2], p.q[3]] });

export class Garage {
  // app: { box, renderer, canvas }  opts: { slot, cap, save(bp), onExit(bp), onTest(bp) }
  constructor(app, bp, opts) {
    this.app = app; this.opts = opts;
    this.bp = cleanBlueprint(bp) || newBlueprint();
    this.undo = []; this.redo = [];
    this.sel = -1; this.tool = null; this.rot = [0, 0, 0, 1];
    this.lastP = {}; this.tmpl = null; this.paint = 0;
    this.mirror = true; this.snap = true;
    this.cat = 'body';
    const S = setupScene(app.renderer);
    this.S = S; this.scene = S.scene;
    this.scene.background = new THREE.Color('#161a22');
    this.scene.fog = new THREE.Fog('#161a22', 40, 90);
    S.hemi.intensity = 1.1;
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400);
    this.orbit = { yaw: -2.4, pitch: 0.42, dist: 9, target: new THREE.Vector3(0, 0.6, 0) };
    this.partsGroup = new THREE.Group(); this.scene.add(this.partsGroup);
    this.marks = new THREE.Group(); this.scene.add(this.marks);
    // 床
    const ft = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#20252e'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(120,150,190,0.22)'; g.lineWidth = 1;
      for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, 256); g.moveTo(0, i * 32); g.lineTo(256, i * 32); g.stroke(); }
      g.strokeStyle = 'rgba(120,170,230,0.45)'; g.lineWidth = 2; g.strokeRect(1, 1, 254, 254);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(30, 30); t.anisotropy = 8;
      return t;
    })();
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.8, metalness: 0.2 }));
    this.floor.geometry.rotateX(-Math.PI / 2);
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    // 前を示す矢印
    const ar = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 3), new THREE.MeshBasicMaterial({ color: 0x3a6cff, transparent: true, opacity: 0.6 }));
    ar.rotation.x = Math.PI / 2; ar.rotation.y = Math.PI;
    this.arrow = ar; this.scene.add(ar);
    this.ray = new THREE.Raycaster();
    this.ghost = null; this.ghostPose = null;
    this.makeGizmo();
    this.ui();
    this.rebuild();
    this.fitCam();
    this.bindInput();
  }
  // ---------------------------------------------------------------- 画面の部品
  ui() {
    const box = this.app.box;
    const el = document.createElement('div');
    el.className = 'mb-layer mb-gar';
    el.innerHTML = `
      <div class="mb-top">
        <input class="mb-name" id="mbg-name" maxlength="24" value="${esc(this.bp.name)}" aria-label="マシンの名前">
        <div class="mb-stats" id="mbg-stat"></div>
        <div class="mb-tbtns">
          <button type="button" data-g="undo" title="元に戻す (Ctrl+Z)">↶</button><button type="button" data-g="redo" title="やり直し (Ctrl+Y)">↷</button>
          <button type="button" data-g="mirror" class="tog${this.mirror ? ' on' : ''}" title="左右対称に置く (M)">左右対称</button>
          <button type="button" data-g="snap" class="tog${this.snap ? ' on' : ''}" title="マス目に合わせる（Shift を押している間は合わせない）">マス目</button>
          <div class="mb-menu"><button type="button" data-g="file">ファイル ▾</button>
            <div class="mb-drop" id="mbg-drop" hidden>
              <button type="button" data-g="new">新しく作る</button>
              <button type="button" data-g="save">ファイルに保存</button>
              <button type="button" data-g="load">ファイルを読む</button>
            </div></div>
          <button type="button" data-g="test" class="pri">試運転</button>
          <button type="button" data-g="exit" class="ok">完了</button>
        </div>
      </div>
      <div class="mb-pal" id="mbg-pal"></div>
      <div class="mb-insp" id="mbg-insp" hidden></div>
      <div class="mb-warn" id="mbg-warn"></div>
      <div class="mb-help" id="mbg-help"></div>
      <input type="file" id="mbg-file" accept=".json,application/json" hidden>`;
    box.append(el);
    this.el = el;
    this.$ = (s) => el.querySelector(s);
    this.palette();
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.g) this.cmd(b.dataset.g, b);
      else if (b.dataset.cat) { this.cat = b.dataset.cat; this.palette(); }
      else if (b.dataset.tool !== undefined) this.setTool(b.dataset.tool || null);
      else if (b.dataset.paint !== undefined) { this.paint = +b.dataset.paint; this.palette(); if (this.tool && this.tool !== '__paint') this.makeGhost(); }
      else if (b.dataset.close !== undefined) this.closeModal();
      else this.inspClick(b);
    });
    this.$('#mbg-name').addEventListener('input', (e) => { this.bp.name = e.target.value.slice(0, 24) || 'マシン'; this.changed(true); });
    this.$('#mbg-file').addEventListener('change', (e) => this.loadFile(e.target.files[0]));
    const insp = this.$('#mbg-insp');
    insp.addEventListener('input', (e) => this.inspInput(e.target, false));
    insp.addEventListener('change', (e) => this.inspInput(e.target, true));
    for (const ev of ['keydown', 'keyup']) el.addEventListener(ev, (e) => { if (e.target.matches('input, select')) e.stopPropagation(); });
  }
  palette() {
    const pal = this.$('#mbg-pal');
    const list = Object.values(PARTS).filter((d) => d.cat === this.cat && d.id !== 'core');
    pal.innerHTML = `<div class="mb-tools">
        <button type="button" data-tool="" class="${!this.tool ? 'on' : ''}" title="パーツを選んで設定を変える (Esc)">選ぶ</button>
        <button type="button" data-tool="__paint" class="${this.tool === '__paint' ? 'on' : ''}" title="クリックしたパーツを今の色でぬる">ぬる</button>
      </div>
      <div class="mb-cats">${CATS.map(([id, n]) => `<button type="button" data-cat="${id}" class="${id === this.cat ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="mb-parts">${list.map((d) => `<button type="button" data-tool="${d.id}" class="${this.tool === d.id ? 'on' : ''}" title="${esc(d.desc)}"><b>${esc(d.name)}</b><span>${Math.round(d.stats(paramsOf({ t: d.id, p: this.lastP[d.id] })).cost * 10) / 10}</span></button>`).join('')}</div>
      <div class="mb-paint"><span>色</span>${PAINT.map((c, i) => `<button type="button" data-paint="${i}" class="${i === this.paint ? 'on' : ''}" style="background:${c}" aria-label="色 ${i + 1}"></button>`).join('')}</div>`;
    this.help();
  }
  help() {
    const t = this.tool;
    const touch = window.G3D && window.G3D.touch;
    this.$('#mbg-help').innerHTML = touch
      ? (t ? 'タップ: 置く　ドラッグ: 回す　2 本指: ズーム・移動' : 'タップ: 選ぶ　ドラッグ: 回す　2 本指: ズーム・移動')
      : t === '__paint' ? '<b>左クリック</b> ぬる　<b>右ドラッグ</b> 回す　<b>ホイール</b> ズーム'
        : t ? '<b>左クリック</b> 置く　<b>R</b> 回す　<b>T</b> 倒す（Shift で 15°）　<b>Shift</b> マス目なし　<b>Esc</b> 選ぶにもどる　<b>右ドラッグ</b> 視点　<b>中ドラッグ</b> 移動'
          : '<b>左クリック</b> 選ぶ　<b>矢印・PageUp/Down</b> 動かす　<b>R/T</b> 回す　<b>Del</b> 消す　<b>右ドラッグ</b> 視点　<b>ホイール</b> ズーム';
  }
  setTool(t) {
    this.tool = t;
    this.rot = [0, 0, 0, 1];
    this.tmpl = t && t !== '__paint' ? { p: this.lastP[t] ? { ...this.lastP[t] } : undefined } : null;
    if (t && t !== '__paint') { this.sel = -1; this.insp(); this.selBox(); }
    this.palette();
    this.makeGhost();
  }
  cmd(g, b) {
    const drop = this.$('#mbg-drop');
    if (g !== 'file') drop.hidden = true;
    if (g === 'undo') this.doUndo();
    else if (g === 'redo') this.doRedo();
    else if (g === 'mirror') { this.mirror = !this.mirror; b.classList.toggle('on', this.mirror); }
    else if (g === 'snap') { this.snap = !this.snap; b.classList.toggle('on', this.snap); }
    else if (g === 'file') drop.hidden = !drop.hidden;
    else if (g === 'new') { if (confirm('今のマシンを消して、コアだけから作りなおしますか？')) { this.mark(); this.bp = newBlueprint(); this.$('#mbg-name').value = this.bp.name; this.sel = -1; this.rebuild(); this.fitCam(); } }
    else if (g === 'save') this.saveFile();
    else if (g === 'load') this.$('#mbg-file').click();
    else if (g === 'test') { this.flush(); this.opts.onTest(this.bp); }
    else if (g === 'exit') { this.flush(); this.opts.onExit(this.bp); }
  }
  modal(html) {
    this.closeModal();
    const m = document.createElement('div');
    m.className = 'mb-modal';
    m.innerHTML = `<div class="mb-mbox">${html}</div>`;
    this.el.append(m);
    m.addEventListener('click', (e) => { if (e.target === m) this.closeModal(); });
  }
  closeModal() { this.el.querySelectorAll('.mb-modal').forEach((m) => m.remove()); }
  saveFile() {
    this.flush();
    const blob = new Blob([JSON.stringify({ game: 'jg2-machine', ...this.bp }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (this.bp.name || 'machine').replace(/[\\/:*?"<>|]/g, '_') + '.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  loadFile(f) {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      let bp = null;
      try { bp = cleanBlueprint(JSON.parse(rd.result)); } catch { bp = null; }
      if (!bp) { this.toast('マシンのファイルではありませんでした'); return; }
      this.mark(); this.bp = bp; this.$('#mbg-name').value = bp.name; this.sel = -1; this.rebuild(); this.fitCam();
      this.toast(`「${esc(bp.name)}」を読みこみました`);
    };
    rd.readAsText(f);
    this.$('#mbg-file').value = '';
  }
  toast(html) {
    const t = document.createElement('div'); t.className = 'mb-toast'; t.innerHTML = html;
    this.el.append(t); setTimeout(() => t.remove(), 2600);
  }
  // ---------------------------------------------------------------- 元に戻す
  mark() {
    const s = JSON.stringify(this.bp);
    if (this.undo[this.undo.length - 1] !== s) { this.undo.push(s); if (this.undo.length > 60) this.undo.shift(); }
    this.redo = [];
  }
  doUndo() { if (!this.undo.length) return; this.redo.push(JSON.stringify(this.bp)); this.bp = JSON.parse(this.undo.pop()); this.after(); }
  doRedo() { if (!this.redo.length) return; this.undo.push(JSON.stringify(this.bp)); this.bp = JSON.parse(this.redo.pop()); this.after(); }
  after() { this.$('#mbg-name').value = this.bp.name; if (this.sel >= this.bp.parts.length) this.sel = -1; this.rebuild(); }
  // ---------------------------------------------------------------- 作り直し
  rebuild() {
    for (const c of [...this.partsGroup.children]) this.partsGroup.remove(c);
    this.pick = [];
    this.bp.parts.forEach((p, pi) => {
      const b = buildPart(p); if (b.anim.blade) b.anim.blade.visible = true;
      const g = new THREE.Group();
      g.position.set(...p.x); g.quaternion.set(...p.q);
      g.add(b.root); if (b.top) g.add(b.top);
      g.traverse((o) => { if (o.isMesh) { o.userData.pi = pi; this.pick.push(o); } });
      this.partsGroup.add(g);
    });
    this.changed();
  }
  changed(nameOnly) {
    if (!nameOnly) {
      this.an = analyze(this.bp);
      for (const c of [...this.marks.children]) { this.marks.remove(c); c.geometry.dispose(); }
      const red = new THREE.MeshBasicMaterial({ color: 0xff3a3a, wireframe: true, transparent: true, opacity: 0.7 });
      let minY = 0;
      this.bp.parts.forEach((p, pi) => {
        const n = nodesOf(p);
        for (const o of [n.base, n.top]) if (o) {
          const ext = [0, 1, 2].reduce((a, i) => a + o.h[i] * Math.abs(q4.rot(o.q, [[1, 0, 0], [0, 1, 0], [0, 0, 1]][i])[1]), 0);
          minY = Math.min(minY, o.c[1] - ext);
        }
        const d = PARTS[p.t];
        if (d.kind === 'wheel') minY = Math.min(minY, p.x[1] - paramsOf(p).r);
        if (d.kind === 'leg') minY = Math.min(minY, p.x[1] - paramsOf(p).len * 0.9);
        if (this.an.floating.has(pi)) {
          const h = d.box(paramsOf(p));
          const m = new THREE.Mesh(new THREE.BoxGeometry(h[0] * 2 + 0.04, h[1] * 2 + 0.04, h[2] * 2 + 0.04), red);
          m.position.set(...p.x); m.quaternion.set(...p.q);
          this.marks.add(m);
        }
      });
      this.floorY = minY - 0.02;
      this.floor.position.y = this.floorY;
      this.arrow.position.set(0, this.floorY + 0.02, 3.2);
      this.selBox();
      this.warn();
      this.insp();
    }
    this.stats();
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.flush(), 400);
  }
  flush() { clearTimeout(this.saveT); this.opts.save(cleanBlueprint(this.bp)); }
  stats() {
    let mass = 0, hp = 0;
    for (const p of this.bp.parts) { const s = statsOf(p); mass += s.mass; hp += s.hp; }
    const cost = costOf(this.bp), cap = this.opts.cap;
    this.$('#mbg-stat').innerHTML = `<span class="${cap && cost > cap ? 'over' : ''}">コスト <b>${Math.round(cost * 10) / 10}</b>${cap && isFinite(cap) ? ` / ${cap}` : ''}</span><span>重さ <b>${Math.round(mass)}</b> kg</span><span>耐久 <b>${hp}</b></span><span>パーツ <b>${this.bp.parts.length}</b></span>`;
  }
  warn() {
    const w = [], an = this.an;
    if (an.floating.size) w.push(`<b>${an.floating.size}</b> 個のパーツがコアとつながっていません（赤い枠）。対戦では外れます`);
    for (const j of an.joints) if (j.loop) w.push(`${esc(PARTS[this.bp.parts[j.pi].t].name)}の上と下が同じかたまりにくっついていて動けません`);
    const kinds = new Set(this.bp.parts.map((p) => PARTS[p.t].kind));
    if (!['wheel', 'tread', 'leg', 'hover', 'thruster', 'prop'].some((k) => kinds.has(k))) w.push('動くためのパーツ（タイヤ・キャタピラ・脚・ホバー・スラスター・プロペラ）がありません');
    if (!kinds.has('weapon')) w.push('武器がありません');
    if (this.bp.parts.length >= MAX_PARTS) w.push(`パーツは ${MAX_PARTS} 個までです`);
    this.$('#mbg-warn').innerHTML = w.map((x) => `<p>${x}</p>`).join('');
  }
  selBox() {
    if (this.selMesh) { this.scene.remove(this.selMesh); this.selMesh.geometry.dispose(); this.selMesh = null; }
    const p = this.bp.parts[this.sel];
    if (!p) return;
    const h = PARTS[p.t].box(paramsOf(p));
    this.selMesh = new THREE.Mesh(new THREE.BoxGeometry(h[0] * 2 + 0.06, h[1] * 2 + 0.06, h[2] * 2 + 0.06), mats().select);
    this.selMesh.position.set(...p.x); this.selMesh.quaternion.set(...p.q);
    this.scene.add(this.selMesh);
  }
  // ---------------------------------------------------------------- 移動の矢印（赤 X・緑 Y・青 Z をドラッグ）
  makeGizmo() {
    const g = new THREE.Group();
    g.visible = false;
    this.gizmoPick = [];
    this.gizmoArrows = [];
    const cols = [0xff3b3b, 0x35d04a, 0x2f6bff];
    const dirs = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    dirs.forEach((d, i) => {
      const a = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: cols[i], depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, toneMapped: false });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 8), mat);
      shaft.position.y = 0.5;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 14), mat);
      head.position.y = 1.08;
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.3, 6), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = 0.6;
      hit.userData.axis = i;
      a.add(shaft, head, hit);
      for (const m of [shaft, head]) m.renderOrder = 1000;
      a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d));
      g.add(a);
      this.gizmoPick.push(hit);
      this.gizmoArrows.push({ mat, col: cols[i] });
    });
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
    dot.renderOrder = 1000;
    g.add(dot);
    this.gizmo = g;
    this.scene.add(g);
  }
  gizmoHit(x, y) {
    if (!this.gizmo.visible) return -1;
    const r = this.app.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    const h = this.ray.intersectObjects(this.gizmoPick, false)[0];
    return h ? h.object.userData.axis : -1;
  }
  // 軸の線の上で、マウスの線にいちばん近い所（軸の向きの長さ）
  axisParam(x, y, o, axis) {
    const r = this.app.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    const O = this.ray.ray.origin, D = this.ray.ray.direction;
    const A = new THREE.Vector3(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]][axis]);
    const w = new THREE.Vector3(...o).sub(O);
    const b = A.dot(D), d = A.dot(w), e = D.dot(w);
    const den = 1 - b * b;
    if (den < 1e-4) return null;
    return (b * e - d) / den;
  }
  gizmoStart(axis, x, y) {
    const p = this.bp.parts[this.sel];
    const t0 = this.axisParam(x, y, p.x, axis);
    if (t0 == null) return false;
    const n0 = this.undo.length, redo = this.redo;
    this.mark();
    const tw = this.mirror ? this.twinOf(this.sel) : -1;
    this.gdrag = { axis, t0, start: p.x.slice(), tw, moved: false, pushed: this.undo.length > n0, redo };
    this.gizmoArrows.forEach((a, i) => a.mat.color.setHex(i === axis ? 0xffe14a : a.col));
    return true;
  }
  gizmoMove(x, y, shift) {
    const G = this.gdrag, p = this.bp.parts[this.sel];
    if (!G || !p) return;
    const t = this.axisParam(x, y, G.start, G.axis);
    if (t == null) return;
    let dv = Math.max(-30, Math.min(30, t - G.t0));
    dv = this.snap && !shift ? Math.round(dv / GRID) * GRID : Math.round(dv * 100) / 100;
    const nx = G.start.slice(); nx[G.axis] = r3(G.start[G.axis] + dv);
    if (nx[G.axis] === p.x[G.axis]) return;
    G.moved = true;
    p.x = nx;
    const grp = this.partsGroup.children[this.sel];
    if (grp) grp.position.set(...p.x);
    if (G.tw >= 0) {
      const q = this.bp.parts[G.tw];
      q.x = mirrorX(p).x;
      const g2 = this.partsGroup.children[G.tw];
      if (g2) g2.position.set(...q.x);
    }
    if (this.selMesh) this.selMesh.position.set(...p.x);
  }
  gizmoEnd() {
    const G = this.gdrag;
    this.gdrag = null;
    this.gizmoArrows.forEach((a) => a.mat.color.setHex(a.col));
    if (!G) return;
    if (G.moved) this.rebuild(); else { if (G.pushed) this.undo.pop(); this.redo = G.redo; }
  }
  fitCam() {
    let r = 1;
    for (const p of this.bp.parts) r = Math.max(r, v3.len(p.x) + 1);
    this.orbit.dist = Math.min(40, Math.max(5, r * 2.6));
    this.orbit.target.set(0, Math.max(0.5, r * 0.25), 0);
  }
  // ---------------------------------------------------------------- 設定の画面
  insp() {
    const el = this.$('#mbg-insp');
    const p = this.bp.parts[this.sel];
    if (!p) { el.hidden = true; el.innerHTML = ''; return; }
    const d = PARTS[p.t], prm = paramsOf(p), o = optsOf(p), k = keysOf(p), st = statsOf(p);
    const rows = [];
    for (const [key, v] of Object.entries(d.P || {})) rows.push(`<label class="mb-sl"><span>${v[4]} <b id="mbv-${key}">${prm[key]}${v[5] || 'm'}</b></span><input type="range" data-prm="${key}" min="${v[0]}" max="${v[1]}" step="${v[2]}" value="${prm[key]}"></label>`);
    for (const [key, v] of Object.entries(d.S || {})) rows.push(`<div class="mb-seg">${v.map(([id, n]) => `<button type="button" data-sp="${key}" data-v="${id}" class="${prm[key] === id ? 'on' : ''}">${n}</button>`).join('')}</div>`);
    const orows = [];
    if ('mode' in o) orows.push(`<label class="mb-sel"><span>動き方</span><select data-opt="mode">${JOINT_MODES.map(([id, n]) => `<option value="${id}"${o.mode === id ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`);
    for (const [key, v] of Object.entries(OPT_NUM)) if (key in o && !(d.jt === 'pri' && (key === 'min' || key === 'max')) && !(key === 'phase' && o.mode !== 'walk')) orows.push(`<label class="mb-sl"><span>${v[3]} <b id="mbo-${key}">${o[key]}${v[4]}</b></span><input type="range" data-opt="${key}" min="${v[0]}" max="${v[1]}" step="${v[2]}" value="${o[key]}"></label>`);
    for (const [key, n] of Object.entries(OPT_BOOL)) if (key in o) orows.push(`<label class="mb-chk"><input type="checkbox" data-opt="${key}"${o[key] ? ' checked' : ''}> ${n}</label>`);
    const krows = (d.keys || []).map((kk) => `<div class="mb-key"><span>${kk.label}</span><button type="button" data-key="${kk.k}" class="${this.bindWait && this.bindWait.k === kk.k ? 'wait' : ''}">${this.bindWait && this.bindWait.k === kk.k ? 'キーを押す…' : esc(keyName(k[kk.k]))}</button></div>`);
    el.innerHTML = `<div class="mb-ih"><b>${esc(d.name)}</b><button type="button" data-x aria-label="閉じる">×</button></div>
      <p class="mb-desc">${esc(d.desc)}</p>
      <div class="mb-chips"><span>コスト ${st.cost}</span><span>${Math.round(st.mass)} kg</span><span>耐久 ${st.hp}</span></div>
      ${rows.length ? `<h4>大きさ・形</h4>${rows.join('')}` : ''}
      ${krows.length ? `<h4>操作キー</h4>${krows.join('')}` : ''}
      ${orows.length ? `<h4>設定</h4>${orows.join('')}` : ''}
      <h4>色</h4><div class="mb-paint">${PAINT.map((c, i) => `<button type="button" data-pc="${i}" class="${i === (p.c || 0) ? 'on' : ''}" style="background:${c}" aria-label="色 ${i + 1}"></button>`).join('')}</div>
      <div class="mb-acts">
        <button type="button" data-a="rotY" title="R">↻ 回す</button><button type="button" data-a="rotX" title="T">⤵ 倒す</button>
        <button type="button" data-a="same">同じものを置く</button>
        ${p.t !== 'core' ? '<button type="button" data-a="del" class="del" title="Delete">消す</button>' : ''}
      </div>
      <p class="mb-desc">動かすときは、パーツから出ている赤・緑・青の矢印をドラッグ（Shift でマス目なし）</p>`;
    el.hidden = false;
  }
  inspClick(b) {
    const p = this.bp.parts[this.sel];
    if (b.dataset.x !== undefined) { this.sel = -1; this.bindWait = null; this.insp(); this.selBox(); return; }
    if (!p) return;
    if (b.dataset.sp) { this.mark(); this.edit((q) => { q.p = { ...(q.p || {}), [b.dataset.sp]: b.dataset.v }; }); this.lastP[p.t] = paramsOf(p); this.rebuild(); }
    else if (b.dataset.pc !== undefined) { this.mark(); this.edit((q) => { q.c = +b.dataset.pc; }); this.rebuild(); }
    else if (b.dataset.key) { this.bindWait = { pi: this.sel, k: b.dataset.key }; this.insp(); }
    else if (b.dataset.a === 'del') this.del();
    else if (b.dataset.a === 'rotY') this.rotSel([0, 1, 0], false);
    else if (b.dataset.a === 'rotX') this.rotSel([1, 0, 0], false);
    else if (b.dataset.a === 'same') {
      this.tool = p.t; this.rot = [0, 0, 0, 1];
      this.tmpl = { p: p.p ? { ...p.p } : undefined, o: p.o ? { ...p.o } : undefined, k: p.k ? { ...p.k } : undefined };
      this.paint = p.c || 0; this.cat = PARTS[p.t].cat; this.sel = -1; this.insp(); this.selBox(); this.palette(); this.makeGhost();
    } else if (b.dataset.mv) this.moveSel(b.dataset.mv[0], +b.dataset.mv.slice(1), false);
  }
  inspInput(t, done) {
    const p = this.bp.parts[this.sel];
    if (!p) return;
    if (!this.editing) { this.mark(); this.editing = true; }
    if (done) this.editing = false;
    if (t.dataset.prm) {
      const key = t.dataset.prm, v = +t.value;
      this.edit((q) => { q.p = { ...(q.p || {}), [key]: v }; });
      const def = PARTS[p.t].P[key];
      const lab = this.$('#mbv-' + key); if (lab) lab.textContent = v + (def[5] || 'm');
      this.lastP[p.t] = paramsOf(p);
      this.rebuildQuick();
      if (done) this.insp();
    } else if (t.dataset.opt) {
      const key = t.dataset.opt;
      const v = t.type === 'checkbox' ? t.checked : t.tagName === 'SELECT' ? t.value : +t.value;
      this.edit((q) => { q.o = { ...(q.o || {}), [key]: v }; });
      const lab = this.$('#mbo-' + key); if (lab && OPT_NUM[key]) lab.textContent = v + OPT_NUM[key][4];
      if (done) this.changed();
      if (key === 'mode') this.insp();
    }
  }
  // 選んでいるパーツ（と左右対称の相手）を変える
  edit(fn) {
    const p = this.bp.parts[this.sel];
    if (!p) return;
    const tw = this.mirror ? this.twinOf(this.sel) : -1;
    fn(p);
    if (tw >= 0) {
      const q = this.bp.parts[tw];
      const keep = { x: q.x, q: q.q };
      fn(q);
      // 形や設定は同じに、位置と向きは左右反対のまま
      q.x = keep.x; q.q = keep.q;
    }
  }
  rebuildQuick() { clearTimeout(this.rbT); this.rbT = setTimeout(() => this.rebuild(), 30); }
  twinOf(pi) {
    const p = this.bp.parts[pi];
    if (!p || Math.abs(p.x[0]) < 0.01) return -1;
    const m = mirrorX(p);
    return this.bp.parts.findIndex((q, i) => i !== pi && q.t === p.t && v3.dist(q.x, m.x) < 0.02);
  }
  del() {
    const p = this.bp.parts[this.sel];
    if (!p || p.t === 'core') return;
    this.mark();
    const tw = this.mirror ? this.twinOf(this.sel) : -1;
    const rm = [this.sel, tw].filter((i) => i >= 0).sort((a, b) => b - a);
    for (const i of rm) this.bp.parts.splice(i, 1);
    this.sel = -1; this.bindWait = null;
    this.rebuild();
  }
  rotSel(axis, fine) {
    const p = this.bp.parts[this.sel];
    if (!p) return;
    this.mark();
    const ang = (fine ? 15 : 90) * DEG;
    const tw = this.mirror ? this.twinOf(this.sel) : -1;
    p.q = rq(q4.mul(p.q, q4.axis(axis, ang)));
    if (tw >= 0) { const m = mirrorX(p); this.bp.parts[tw].q = m.q; }
    this.rebuild();
  }
  moveSel(a, s, fine) {
    const p = this.bp.parts[this.sel];
    if (!p) return;
    this.mark();
    const i = 'xyz'.indexOf(a), st = fine ? 0.05 : GRID;
    const tw = this.mirror ? this.twinOf(this.sel) : -1;
    p.x[i] = r3(p.x[i] + s * st);
    if (tw >= 0) this.bp.parts[tw].x = mirrorX(p).x;
    this.rebuild();
  }
  // ---------------------------------------------------------------- 置く
  makeGhost() {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    if (!this.tool || this.tool === '__paint') return;
    const part = { t: this.tool, x: [0, 0, 0], q: [0, 0, 0, 1], c: this.paint, p: this.tmpl && this.tmpl.p };
    const b = buildPart(part); if (b.anim.blade) b.anim.blade.visible = true;
    const g = new THREE.Group(); g.add(b.root); if (b.top) g.add(b.top);
    g.traverse((o) => { if (o.isMesh) { o.material = mats().ghostOk; o.castShadow = false; } });
    g.visible = false;
    this.ghost = g;
    this.scene.add(g);
    if (this.lastHover) this.hover(this.lastHover.x, this.lastHover.y, this.lastHover.shift);
  }
  castAt(x, y) {
    const r = this.app.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray.intersectObjects(this.pick, false)[0] || null;
  }
  placement(hit, shift) {
    const t = this.tool;
    const o = hit.object;
    const n = hit.face.normal.clone().transformDirection(o.matrixWorld);
    let N = [n.x, n.y, n.z];
    let aligned = false;
    for (let i = 0; i < 3; i++) if (Math.abs(N[i]) > 0.985) { N = [0, 0, 0]; N[i] = Math.sign(n.getComponent(i)); aligned = true; }
    const q = rq(q4.mul(alignQ(N), this.rot));
    const prm = paramsOf({ t, p: this.tmpl && this.tmpl.p });
    const h = PARTS[t].box(prm);
    const ax = [q4.rot(q, [1, 0, 0]), q4.rot(q, [0, 1, 0]), q4.rot(q, [0, 0, 1])];
    const ext = h[0] * Math.abs(v3.dot(ax[0], N)) + h[1] * Math.abs(v3.dot(ax[1], N)) + h[2] * Math.abs(v3.dot(ax[2], N));
    const c = v3.add([hit.point.x, hit.point.y, hit.point.z], v3.mul(N, ext));
    if (aligned && this.snap && !shift) {
      // くっつける相手の中心・端にそろう位置（同じ大きさなら横にぴったり並ぶ）へ吸いつける
      const P = this.bp.parts[o.userData.pi];
      const ph = P ? PARTS[P.t].box(paramsOf(P)) : null;
      const pax = P ? [q4.rot(P.q, [1, 0, 0]), q4.rot(P.q, [0, 1, 0]), q4.rot(P.q, [0, 0, 1])] : null;
      for (let i = 0; i < 3; i++) {
        if (N[i]) continue;
        const ce = h[0] * Math.abs(ax[0][i]) + h[1] * Math.abs(ax[1][i]) + h[2] * Math.abs(ax[2][i]);
        if (!P) { c[i] = Math.round(c[i] / GRID) * GRID; continue; }
        const pe = ph[0] * Math.abs(pax[0][i]) + ph[1] * Math.abs(pax[1][i]) + ph[2] * Math.abs(pax[2][i]);
        const pc = P.x[i];
        const cand = [pc, pc - pe + ce, pc + pe - ce];
        const step = Math.max(GRID, ce * 2);
        for (let k = 1; k < 40; k++) {
          const a = pc - pe + ce + k * step, b = pc + pe - ce - k * step;
          if (a > pc + pe - ce + 1e-6) break;
          cand.push(a, b);
        }
        let best = cand[0];
        for (const v of cand) if (Math.abs(v - c[i]) < Math.abs(best - c[i])) best = v;
        c[i] = best;
      }
    }
    return { x: c.map(r3), q, N };
  }
  overlaps(part) {
    const n = nodesOf(part);
    const shrink = (o) => ({ ...o, h: o.h.map((v) => Math.max(0.01, v - 0.06)) });
    const mine = [n.base, n.top].filter(Boolean).map(shrink);
    for (const p of this.bp.parts) {
      const m = nodesOf(p);
      for (const o of [m.base, m.top]) if (o) for (const a of mine) if (v3.dist(a.c, o.c) < Math.hypot(...a.h) + Math.hypot(...o.h) && obbHit(a, shrink(o), 0)) return true;
    }
    return false;
  }
  hover(x, y, shift) {
    this.lastHover = { x, y, shift };
    if (!this.ghost) return;
    const hit = this.castAt(x, y);
    if (!hit) { this.ghost.visible = false; this.ghostPose = null; return; }
    const pl = this.placement(hit, shift);
    this.ghostPose = pl;
    this.ghost.visible = true;
    this.ghost.position.set(...pl.x); this.ghost.quaternion.set(...pl.q);
    const bad = this.overlaps({ t: this.tool, x: pl.x, q: pl.q, p: this.tmpl && this.tmpl.p });
    const mat = bad ? mats().ghostNg : mats().ghostOk;
    this.ghost.traverse((o) => { if (o.isMesh) o.material = mat; });
  }
  click(x, y, shift) {
    if (this.bindWait) return;
    if (this.tool === '__paint') {
      const hit = this.castAt(x, y);
      if (!hit) return;
      const pi = hit.object.userData.pi;
      this.mark();
      this.bp.parts[pi].c = this.paint;
      const tw = this.mirror ? this.twinOf(pi) : -1;
      if (tw >= 0) this.bp.parts[tw].c = this.paint;
      this.rebuild();
      return;
    }
    if (this.tool) {
      const hit = this.castAt(x, y);
      if (!hit) return;
      if (this.bp.parts.length >= MAX_PARTS) { this.toast(`パーツは ${MAX_PARTS} 個までです`); return; }
      const pl = this.placement(hit, shift);
      this.mark();
      const part = { t: this.tool, x: pl.x, q: pl.q, c: this.paint };
      if (this.tmpl && this.tmpl.p) part.p = { ...this.tmpl.p };
      if (this.tmpl && this.tmpl.o) part.o = { ...this.tmpl.o };
      if (this.tmpl && this.tmpl.k) part.k = { ...this.tmpl.k };
      this.bp.parts.push(part);
      if (this.mirror && Math.abs(pl.x[0]) > 0.05) {
        const m = mirrorX(part);
        if (!this.bp.parts.some((q) => q.t === m.t && v3.dist(q.x, m.x) < 0.02)) this.bp.parts.push(m);
      }
      window.JG && window.JG.sfx && window.JG.sfx.click();
      this.rebuild();
      this.hover(x, y, shift);
      return;
    }
    const hit = this.castAt(x, y);
    this.sel = hit ? hit.object.userData.pi : -1;
    this.bindWait = null;
    this.selBox();
    this.insp();
  }
  // ---------------------------------------------------------------- 操作
  bindInput() {
    const cv = this.app.canvas, H = this.h = {};
    const pts = new Map();
    let drag = null;
    H.down = (e) => {
      if (this.bindWait && e.pointerType === 'mouse') return;
      if (pts.size === 0 && e.button === 0 && !this.tool && this.sel >= 0) {
        const ax = this.gizmoHit(e.clientX, e.clientY);
        if (ax >= 0 && this.gizmoStart(ax, e.clientX, e.clientY)) { cv.setPointerCapture(e.pointerId); this.gpid = e.pointerId; return; }
      }
      cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, b: e.button, moved: false, shift: e.shiftKey, touch: e.pointerType !== 'mouse' };
      else { drag = null; this.pinch = this.pinchState(pts); }
    };
    H.move = (e) => {
      if (this.gdrag) { if (e.pointerId === this.gpid) this.gizmoMove(e.clientX, e.clientY, e.shiftKey); return; }
      if (e.pointerType === 'mouse' && !this.tool && !drag) {
        const ax = this.gizmoHit(e.clientX, e.clientY);
        this.gizmoArrows.forEach((a, i) => a.mat.color.setHex(i === ax ? 0xffffff : a.col));
        cv.style.cursor = ax >= 0 ? 'grab' : '';
      }
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size >= 2 && this.pinch) {
        const s = this.pinchState(pts);
        this.orbit.dist = Math.max(2, Math.min(60, this.orbit.dist * this.pinch.d / Math.max(10, s.d)));
        this.pan(s.x - this.pinch.x, s.y - this.pinch.y);
        this.pinch = s;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
        if (drag.moved) {
          if (drag.b === 1 || (drag.b === 2 && drag.shift)) this.pan(dx, dy);
          else { this.orbit.yaw -= dx * 0.008; this.orbit.pitch = Math.max(-0.2, Math.min(1.45, this.orbit.pitch + dy * 0.006)); }
        }
        drag.x = e.clientX; drag.y = e.clientY;
        if (drag.moved) return;
      }
      if (e.pointerType === 'mouse') this.hover(e.clientX, e.clientY, e.shiftKey);
    };
    H.up = (e) => {
      if (this.gdrag && e.pointerId === this.gpid) { this.gizmoEnd(); return; }
      pts.delete(e.pointerId);
      if (pts.size < 2) this.pinch = null;
      if (drag && !drag.moved && drag.b === 0) {
        if (drag.touch && this.tool && this.tool !== '__paint') this.hover(e.clientX, e.clientY, false);
        this.click(e.clientX, e.clientY, e.shiftKey);
      }
      drag = null;
    };
    H.wheel = (e) => { e.preventDefault(); this.orbit.dist = Math.max(2, Math.min(60, this.orbit.dist * Math.exp(e.deltaY * 0.0012))); };
    H.ctx = (e) => e.preventDefault();
    H.key = (e) => {
      if (this.bindWait) {
        e.preventDefault();
        const code = e.code === 'Escape' ? null : (e.code === 'Backspace' || e.code === 'Delete') ? '' : e.code;
        if (code !== null) this.setKey(code);
        this.bindWait = null; this.insp();
        return;
      }
      if (e.target.matches && e.target.matches('input, select, textarea')) return;
      const k = e.code;
      if ((e.ctrlKey || e.metaKey) && k === 'KeyZ') { e.preventDefault(); e.shiftKey ? this.doRedo() : this.doUndo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'KeyY') { e.preventDefault(); this.doRedo(); return; }
      if (k === 'Escape') { this.setTool(null); this.sel = -1; this.insp(); this.selBox(); return; }
      if (k === 'KeyM') { this.mirror = !this.mirror; this.el.querySelector('[data-g="mirror"]').classList.toggle('on', this.mirror); return; }
      if (k === 'KeyR' || k === 'KeyT') {
        const axis = k === 'KeyR' ? [0, 1, 0] : [1, 0, 0];
        if (this.tool && this.tool !== '__paint') { this.rot = rq(q4.mul(this.rot, q4.axis(axis, (e.shiftKey ? 15 : 90) * DEG))); if (this.lastHover) this.hover(this.lastHover.x, this.lastHover.y, this.lastHover.shift); }
        else this.rotSel(axis, e.shiftKey);
        return;
      }
      if (this.sel >= 0) {
        const mv = { ArrowLeft: ['x', 1], ArrowRight: ['x', -1], ArrowUp: ['z', 1], ArrowDown: ['z', -1], PageUp: ['y', 1], PageDown: ['y', -1] }[k];
        if (mv) {
          e.preventDefault();
          // 画面の向きに合わせる（カメラが後ろからなら ← が -X）
          let [a, s] = mv;
          if (a !== 'y') {
            const yaw = this.orbit.yaw;
            const right = [Math.cos(yaw), 0, -Math.sin(yaw)], fwd = [-Math.sin(yaw), 0, -Math.cos(yaw)];
            const want = a === 'x' ? v3.mul(right, -s) : v3.mul(fwd, s);
            if (Math.abs(want[0]) > Math.abs(want[2])) { a = 'x'; s = Math.sign(want[0]); } else { a = 'z'; s = Math.sign(want[2]); }
          }
          this.moveSel(a, s, e.shiftKey);
          return;
        }
        if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.del(); }
      }
    };
    H.mouseBind = (e) => {
      if (!this.bindWait) return;
      if (e.target.closest && e.target.closest('[data-key]')) return;
      e.preventDefault(); e.stopPropagation();
      this.setKey('Mouse' + e.button);
      this.bindWait = null; this.insp();
    };
    cv.addEventListener('pointerdown', H.down);
    cv.addEventListener('pointermove', H.move);
    cv.addEventListener('pointerup', H.up);
    cv.addEventListener('pointercancel', H.up);
    cv.addEventListener('wheel', H.wheel, { passive: false });
    cv.addEventListener('contextmenu', H.ctx);
    window.addEventListener('keydown', H.key);
    window.addEventListener('mousedown', H.mouseBind, true);
  }
  setKey(code) {
    const { pi, k } = this.bindWait;
    if (pi !== this.sel) return;
    this.mark();
    this.edit((q) => { q.k = { ...(q.k || {}), [k]: code }; });
    this.changed();
  }
  pinchState(pts) {
    const a = [...pts.values()];
    return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
  }
  pan(dx, dy) {
    const s = this.orbit.dist * 0.0016;
    const yaw = this.orbit.yaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    this.orbit.target.addScaledVector(right, -dx * s);
    this.orbit.target.y = Math.max(-5, Math.min(20, this.orbit.target.y + dy * s));
  }
  frame(dt) {
    const o = this.orbit, c = this.camera;
    c.position.set(o.target.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, o.target.y + Math.sin(o.pitch) * o.dist, o.target.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
    // 床の下には回りこまない
    const fy = (this.floorY ?? 0) + 0.25;
    if (c.position.y < fy) c.position.y = fy;
    c.lookAt(o.target);
    this.S.follow(o.target);
    if (this.selMesh) this.selMesh.material.opacity = 0.55 + Math.sin(performance.now() / 160) * 0.3;
    const sp = !this.tool && this.bp.parts[this.sel];
    this.gizmo.visible = !!sp;
    if (sp) {
      this.gizmo.position.set(...sp.x);
      const h = PARTS[sp.t].box(paramsOf(sp));
      const s = Math.max(c.position.distanceTo(this.gizmo.position) * 0.15, Math.hypot(...h) * 1.35);
      this.gizmo.scale.setScalar(s);
    }
    void dt;
    this.app.renderer.render(this.scene, c);
  }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose() {
    const cv = this.app.canvas, H = this.h;
    cv.removeEventListener('pointerdown', H.down); cv.removeEventListener('pointermove', H.move); cv.removeEventListener('pointerup', H.up); cv.removeEventListener('pointercancel', H.up);
    cv.removeEventListener('wheel', H.wheel); cv.removeEventListener('contextmenu', H.ctx);
    window.removeEventListener('keydown', H.key); window.removeEventListener('mousedown', H.mouseBind, true);
    clearTimeout(this.saveT);
    this.el.remove();
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (this.scene.environment) this.scene.environment.dispose();
  }
}
