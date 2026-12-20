/* オンラインゲーム共通: 部屋を作る・入る・ロビー画面（ブラウザどうしの WebRTC DataChannel、最大 8 人）
   最初につなぐときの SDP だけ market の /api/net（GTA と同じ）が受け渡す。ゲームの種類 g で部屋を分ける。
   ホストがゲームを動かし、参加者は入力を送って結果を受け取る（参加者どうしは直接つながない）。 */
(() => {
  "use strict";
  const API = "https://jg2-market.vercel.app/api/net";
  const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];
  const NAME_KEY = "jg2-netname";
  const rid = () => Math.random().toString(36).slice(2, 10);
  const cleanName = (s) => String(s || "").replace(/[\u0000-\u001f<>&"'`]/g, "").trim().slice(0, 12) || "だれか";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  function waitIce(pc, ms = 2500) {
    return new Promise((ok) => {
      if (pc.iceGatheringState === "complete") return ok();
      const t = setTimeout(ok, ms);
      pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); ok(); } });
    });
  }
  function myName() { try { return cleanName(localStorage.getItem(NAME_KEY)); } catch { return "だれか"; } }
  function setName(n) { try { localStorage.setItem(NAME_KEY, cleanName(n)); } catch { /* 保存できなくても遊べる */ } }

  class Room {
    constructor(game, max = 8) {
      this.g = game; this.max = max;
      this.id = rid();
      this.role = null;            // null | 'host' | 'guest'
      this.code = null; this.token = null; this.pub = true;
      this.peers = new Map();      // キー → { pc, dc（速さ優先）, dr（確実）, id }
      this.players = new Map();    // プレイヤーID → { id, name, host }
      this.accept = true;          // ホスト: 新しい人を入れるか
      this.onMsg = null;           // (fromId, msg) ゲームのメッセージ
      this.onChange = null;        // 人数などが変わった
      this.onLeave = null;         // (id) 抜けた
      this.onClose = null;         // (理由) 部屋から外れた
      this.timer = null;
    }
    get on() { return !!this.role; }
    get isHost() { return this.role === "host"; }
    get count() { return this.players.size; }
    async api(op, body = {}) {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, g: this.g, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || String(r.status));
      return j;
    }
    changed() { if (this.onChange) this.onChange(); }

    // ------------------------------------------------ 部屋
    async host(pub = true) {
      if (this.role) return;
      const r = await this.api("host", { name: myName(), pub });
      this.role = "host"; this.code = r.code; this.token = r.token; this.pub = pub;
      this.players.clear();
      this.players.set(this.id, { id: this.id, name: myName(), host: true });
      this.timer = setInterval(() => this.poll(), 2500);
      this.poll();
      this.changed();
    }
    async list() { const r = await this.api("list"); return r.rooms || []; }
    async join(code, onStep) {
      if (this.role) return;
      code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
      if (code.length !== 4) throw new Error("部屋コードは 4 文字です");
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const peer = this.addPeer("host", pc);
      peer.dc = pc.createDataChannel("s", { ordered: false, maxRetransmits: 0 });
      peer.dr = pc.createDataChannel("r", { ordered: true });
      this.wire(peer);
      await pc.setLocalDescription(await pc.createOffer());
      await waitIce(pc);
      let gid;
      try { gid = (await this.api("join", { code, offer: pc.localDescription.sdp, name: myName() })).gid; }
      catch (e) {
        this.dropPeer("host");
        throw new Error({ room: "その部屋はありません", game: "別のゲームの部屋です", full: "満員です", busy: "混んでいます。少し待ってください" }[e.message] || "つなげませんでした");
      }
      this.role = "guest"; this.code = code;
      if (onStep) onStep("ホストの返事を待っています…");
      let answered = false;
      for (let k = 0; k < 30 && this.role === "guest"; k++) {
        await sleep(1000);
        const a = await this.api("get", { code, gid }).catch(() => ({}));
        if (a.sdp) { await pc.setRemoteDescription({ type: "answer", sdp: a.sdp }); answered = true; break; }
      }
      if (answered) {
        if (onStep) onStep("つないでいます…");
        for (let k = 0; k < 30 && this.role === "guest"; k++) {
          if (peer.dr && peer.dr.readyState === "open" && this.players.size) return;
          await sleep(400);
        }
      }
      this.leave(true);
      throw new Error(answered ? "つなげませんでした（回線の種類によってはつながらないことがあります）" : "ホストから返事がありません（ゲーム中か、部屋が閉じています）");
    }
    leave(quiet) {
      if (!this.role) return;
      this.broadcast({ t: "_bye", id: this.id }, true);
      if (this.isHost && this.token) this.api("close", { code: this.code, token: this.token }).catch(() => {});
      clearInterval(this.timer); this.timer = null;
      for (const k of [...this.peers.keys()]) this.dropPeer(k);
      this.players.clear();
      this.role = null; this.code = null; this.token = null;
      if (!quiet && this.onClose) this.onClose("抜けました");
      this.changed();
    }
    // ホスト: もう人を入れない（部屋一覧からも消す）
    lock() {
      if (!this.isHost || !this.accept) return;
      this.accept = false;
      clearInterval(this.timer); this.timer = null;
      this.api("close", { code: this.code, token: this.token }).catch(() => {});
      this.token = null;
    }

    // ------------------------------------------------ つなぐ
    addPeer(key, pc) {
      const peer = { key, pc, dc: null, dr: null, id: null };
      this.peers.set(key, peer);
      pc.addEventListener("connectionstatechange", () => {
        const s = pc.connectionState;
        if (s === "failed" || s === "closed" || s === "disconnected") {
          setTimeout(() => { if (pc.connectionState !== "connected") this.peerGone(key); }, s === "disconnected" ? 4000 : 0);
        }
      });
      return peer;
    }
    wire(peer) {
      const hook = (ch) => {
        ch.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (m && typeof m === "object") this.recv(peer, m); };
        if (ch.label === "r") ch.onopen = () => { if (!this.isHost) this.sendTo(peer, { t: "_h", id: this.id, name: myName() }, true); };
      };
      if (peer.dc) hook(peer.dc);
      if (peer.dr) hook(peer.dr);
      peer.pc.ondatachannel = (ev) => { if (ev.channel.label === "s") peer.dc = ev.channel; else peer.dr = ev.channel; hook(ev.channel); };
    }
    dropPeer(key) {
      const p = this.peers.get(key);
      if (!p) return;
      try { p.pc.close(); } catch { /* 閉じている */ }
      this.peers.delete(key);
    }
    peerGone(key) {
      const p = this.peers.get(key);
      if (!p) return;
      this.dropPeer(key);
      if (!this.isHost) { this.leave(true); if (this.onClose) this.onClose("ホストとの接続が切れました"); return; }
      if (p.id) this.dropPlayer(p.id);
    }
    dropPlayer(id) {
      if (!this.players.has(id)) return;
      this.players.delete(id);
      if (this.isHost) this.sendPlayers();
      if (this.onLeave) this.onLeave(id);
      this.changed();
    }
    async poll() {
      if (!this.isHost || this.polling || !this.token) return;
      this.polling = true;
      try {
        const r = await this.api("poll", { code: this.code, token: this.token, n: this.count });
        for (const o of r.offers || []) this.answer(o).catch(() => {});
      } catch (e) { if (e.message === "room" && this.token) { this.token = null; clearInterval(this.timer); } }
      this.polling = false;
    }
    async answer(o) {
      if (!this.accept || this.peers.size >= this.max - 1) return;
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const peer = this.addPeer(o.g, pc);
      this.wire(peer);
      await pc.setRemoteDescription({ type: "offer", sdp: o.o });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitIce(pc);
      await this.api("answer", { code: this.code, token: this.token, gid: o.g, sdp: pc.localDescription.sdp });
      setTimeout(() => { if (this.peers.get(o.g) === peer && !peer.id) this.dropPeer(o.g); }, 30000);
    }
    sendPlayers() { this.broadcast({ t: "_p", ps: [...this.players.values()] }, true); }

    // ------------------------------------------------ 送る・受け取る
    sendTo(peer, m, reliable) {
      const ch = reliable ? peer.dr : peer.dc || peer.dr;
      if (ch && ch.readyState === "open") { try { ch.send(JSON.stringify(m)); } catch { /* いっぱい */ } }
    }
    broadcast(m, reliable) { for (const p of this.peers.values()) if (p.id) this.sendTo(p, m, reliable); }
    // ホストならみんなへ、参加者ならホストへ
    send(m, reliable) { if (this.isHost) this.broadcast(m, reliable); else { const h = this.peers.get("host"); if (h) this.sendTo(h, m, reliable); } }
    sendId(id, m, reliable) { for (const p of this.peers.values()) if (p.id === id) this.sendTo(p, m, reliable); }
    recv(peer, m) {
      if (m.t === "_h") { // 参加者のあいさつ（ホストが受ける）
        if (!this.isHost || peer.id || typeof m.id !== "string") return;
        if (!this.accept) { this.sendTo(peer, { t: "_no", why: "ゲームが始まっています" }, true); setTimeout(() => this.dropPeer(peer.key), 500); return; }
        peer.id = m.id.slice(0, 12);
        this.players.set(peer.id, { id: peer.id, name: cleanName(m.name), host: false });
        this.sendTo(peer, { t: "_w", you: peer.id }, true);
        this.sendPlayers();
        this.changed();
        if (this.onMsg) this.onMsg(peer.id, { t: "_join" });
        return;
      }
      if (m.t === "_p" && !this.isHost) { // みんなの一覧
        this.players.clear();
        for (const p of m.ps || []) if (p && typeof p.id === "string") this.players.set(p.id, { id: p.id, name: cleanName(p.name), host: !!p.host });
        this.changed();
        return;
      }
      if (m.t === "_w") { if (!this.isHost && typeof m.you === "string") this.id = m.you; peer.id = "host"; return; }
      if (m.t === "_no") { this.leave(true); if (this.onClose) this.onClose(m.why || "入れませんでした"); return; }
      if (m.t === "_bye") { if (this.isHost) { if (peer.id) this.dropPlayer(peer.id); this.dropPeer(peer.key); } else { this.leave(true); if (this.onClose) this.onClose("ホストが部屋を閉じました"); } return; }
      if (this.onMsg) this.onMsg(this.isHost ? peer.id : "host", m);
    }
  }

  /* ロビー画面: ひとりで / 部屋を作る / 部屋コードで入る / 公開の部屋一覧 → 待合室
     opts: { room, title, lead, rules(html), soloLabel, minPlayers, onSolo(), onStart(), extra(html: 待合室に出すもの) }
     ホストが「スタート」を押すと onStart() を呼ぶ。参加者は待合室のまま（ゲームの開始はゲームが受け取る） */
  function lobby(box, opts) {
    const room = opts.room;
    let ov = null, listT = null, busy = false, err = "", step = "";
    const close = () => { clearInterval(listT); listT = null; if (ov) ov.remove(); ov = null; room.onChange = null; };
    function html() {
      if (!room.on) {
        return `<div class="nr-lobby">
          <h2>${esc(opts.title)}</h2>
          ${opts.lead ? `<p>${opts.lead}</p>` : ""}
          ${opts.rules ? `<div class="rules">${opts.rules}</div>` : ""}
          <div class="nr-row"><label class="nr-name">名前 <input id="nr-name" maxlength="12" value="${esc(myName())}" autocomplete="off"></label></div>
          <div class="nr-row">
            <button class="btn btn-primary" type="button" data-nr="solo">${esc(opts.soloLabel || "ひとりで（CPU と）")}</button>
            <button class="btn btn-gold" type="button" data-nr="host">部屋を作る</button>
            <label class="nr-pub"><input type="checkbox" id="nr-pub" checked> 一覧に出す</label>
          </div>
          <div class="nr-row"><input id="nr-code" class="nr-code" maxlength="4" placeholder="部屋コード" autocomplete="off" autocapitalize="characters">
            <button class="btn btn-ghost" type="button" data-nr="join">入る</button></div>
          ${step ? `<p class="nr-step">${esc(step)}</p>` : ""}
          ${err ? `<p class="nr-err">${esc(err)}</p>` : ""}
          <div class="nr-list" id="nr-list"><span class="nr-dim">公開の部屋をさがしています…</span></div>
        </div>`;
      }
      const ps = [...room.players.values()];
      return `<div class="nr-lobby">
        <h2>${esc(opts.title)}</h2>
        <div class="nr-codebox"><span>部屋コード</span><b>${esc(room.code || "")}</b></div>
        <p class="nr-dim">${room.isHost ? "友だちにこのコードを教えると入れます" : "ホストがスタートするのを待っています"}</p>
        <ul class="nr-players">${ps.map((p) => `<li${p.id === room.id ? ' class="me"' : ""}>${p.host ? '<em>ホスト</em>' : ""}${esc(p.name)}</li>`).join("")}
          ${Array.from({ length: Math.max(0, Math.min(room.max, 8) - ps.length) }, () => '<li class="empty">あき（CPU が入ります）</li>').join("")}</ul>
        ${opts.extra ? opts.extra() : ""}
        <div class="nr-row">${room.isHost ? `<button class="btn btn-primary" type="button" data-nr="start"${ps.length < (opts.minPlayers || 1) ? " disabled" : ""}>スタート</button>` : ""}
          <button class="btn btn-ghost" type="button" data-nr="leave">抜ける</button></div>
      </div>`;
    }
    async function refreshList() {
      const el = ov && ov.querySelector("#nr-list");
      if (!el || room.on) return;
      try {
        const rs = await room.list();
        if (!ov || room.on) return;
        el.innerHTML = rs.length ? `<span class="nr-dim">公開の部屋</span>` + rs.map((r) => `<button class="nr-room" type="button" data-code="${esc(r.code)}"><b>${esc(r.name)}</b> の部屋<span>${r.n} 人 · ${esc(r.code)}</span></button>`).join("")
          : `<span class="nr-dim">いま公開の部屋はありません</span>`;
      } catch { if (el) el.innerHTML = `<span class="nr-dim">部屋の一覧を読めませんでした</span>`; }
    }
    function render() {
      if (!ov) return;
      const nm = ov.querySelector("#nr-name"), code = ov.querySelector("#nr-code");
      const keepName = nm ? nm.value : null, keepCode = code ? code.value : "";
      ov.innerHTML = html();
      if (keepName !== null && ov.querySelector("#nr-name")) ov.querySelector("#nr-name").value = keepName;
      if (ov.querySelector("#nr-code")) ov.querySelector("#nr-code").value = keepCode;
      ov.querySelectorAll("button").forEach((b) => (b.disabled = b.disabled || busy));
      if (!room.on) refreshList();
    }
    async function act(k, code) {
      if (busy) return;
      const nm = ov.querySelector("#nr-name");
      if (nm) setName(nm.value);
      err = "";
      if (k === "solo") { close(); opts.onSolo(); return; }
      if (k === "start") { close(); opts.onStart(); return; }
      if (k === "leave") { room.leave(true); render(); return; }
      busy = true;
      try {
        if (k === "host") { step = "部屋を作っています…"; render(); await room.host(ov.querySelector("#nr-pub").checked); }
        if (k === "join") {
          step = "部屋につないでいます…"; render();
          await room.join(code || ov.querySelector("#nr-code").value, (s) => { step = s; render(); });
        }
      } catch (e) { err = e.message === "Failed to fetch" ? "通信できませんでした" : e.message; }
      busy = false; step = "";
      render();
    }
    ov = document.createElement("div");
    ov.className = "g3d-ov game-start nr-ov";
    box.querySelectorAll(".g3d-ov").forEach((e) => e.remove());
    box.append(ov);
    ov.addEventListener("click", (e) => {
      const r = e.target.closest("[data-code]");
      if (r) return act("join", r.dataset.code);
      const b = e.target.closest("[data-nr]");
      if (b) act(b.dataset.nr);
    });
    ov.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "nr-code") act("join"); e.stopPropagation(); });
    ov.addEventListener("keyup", (e) => e.stopPropagation());
    room.onChange = render;
    listT = setInterval(refreshList, 6000);
    render();
    return { close, render };
  }

  window.NetRoom = { Room, lobby, myName, setName, cleanName, esc };
})();
