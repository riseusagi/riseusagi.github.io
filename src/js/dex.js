/* カード図鑑ページ */
(() => {
  "use strict";
  const J = window.JG;
  const $ = (s, el = document) => el.querySelector(s);
  const pad = (n) => String(n).padStart(3, "0");
  let rar = "", kind = "", sort = "no", ownedOnly = false;

  function prog() {
    const total = J.list.length, got = J.ownedCount();
    const per = Object.keys(J.RARITY).map((r) => {
      const all = J.list.filter((c) => c.rarity === r);
      if (!all.length) return "";
      return `<span class="rar-${r}">${r} ${all.filter((c) => J.owned(c.id)).length}/${all.length}</span>`;
    }).join("");
    $("#dex-prog").innerHTML = `<span class="big">${got}<small> / ${total}</small></span>
      <span class="bar"><i style="width:${total ? (got / total) * 100 : 0}%"></i></span><span class="per">${per}</span>`;
  }

  function render() {
    const list = J.list.filter((c) => (!rar || c.rarity === rar) && (!kind || c.kind === kind) && (!ownedOnly || J.owned(c.id)));
    if (sort === "rar") list.sort((a, b) => J.RARITY[b.rarity].order - J.RARITY[a.rarity].order || a.no - b.no);
    $("#dex").innerHTML = list.map((c) => {
      const n = J.owned(c.id);
      const inner = n
        ? J.cardHTML(c, { count: n, isNew: !!J.S.newCards[c.id] })
        : J.cardHTML(c, { back: true, label: `No.${pad(c.no)}<br><span class="rar-${c.rarity}">${c.rarity}</span>` });
      return `<button class="dex-item${n ? "" : " locked"}" type="button" data-open-card="${c.id}" aria-label="${n ? J.esc(c.name) : `No.${pad(c.no)} まだ持っていないカード`}">${inner}</button>`;
    }).join("");
    $("#empty").hidden = list.length > 0;
    prog();
  }

  $("#rar-tabs").addEventListener("click", (e) => {
    const t = e.target.closest(".tab");
    if (!t) return;
    rar = t.dataset.rar;
    document.querySelectorAll("#rar-tabs .tab").forEach((b) => b.setAttribute("aria-selected", b === t ? "true" : "false"));
    render();
  });
  $("#kind").addEventListener("change", (e) => { kind = e.target.value; render(); });
  $("#sort").addEventListener("change", (e) => { sort = e.target.value; render(); });
  $("#owned-only").addEventListener("change", (e) => { ownedOnly = e.target.checked; render(); });
  // カードにマウスを乗せたら傾けてキラッと
  $("#dex").addEventListener("pointerover", (e) => {
    const t = e.target.closest(".dex-item:not(.locked) .tcard");
    if (t) J.tilt(t);
  });
  document.addEventListener("jg:change", render);

  J.cards().then(() => {
    render();
    const id = decodeURIComponent(location.hash.slice(1));
    if (J.by[id]) J.openCard(id);
  });
})();
