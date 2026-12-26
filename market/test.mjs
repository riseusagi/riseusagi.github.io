// マーケット API の動作テスト（本番の API とデータ置き場を使い、最後にテストのデータを消す）
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";

const API = "https://jg2-market.vercel.app/api/market";
const env = Object.fromEntries(readFileSync(process.argv[2], "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => {
  const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
}));
const R = async (cmd) => (await (await fetch(env.KV_REST_API_URL, { method: "POST", headers: { Authorization: `Bearer ${env.KV_REST_API_TOKEN}` }, body: JSON.stringify(cmd) })).json()).result;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const key = () => randomBytes(16).toString("hex");
const A = key(), B = key(), C = key();
const call = async (k, body) => { const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://riseusagi.github.io" }, body: JSON.stringify({ key: k, ...body }) }); return { s: r.status, j: await r.json() }; };
const browse = async () => (await (await fetch(API)).json()).listings;

const cards = (await (await fetch("https://riseusagi.github.io/cards.json")).json()).cards;
const N = cards.find((c) => c.rarity === "N" && !c.hidden), UR = cards.find((c) => c.rarity === "UR" && !c.hidden);
const out = [];
const check = (name, ok, extra = "") => { out.push(`${ok ? "OK " : "NG "} ${name}${extra ? "  " + extra : ""}`); };

try {
  // 出品のチェック
  check("鍵がおかしいと断る", (await call("xyz", { a: "sync" })).s === 400);
  let r = await call(A, { a: "list", card: "sp-diamond", price: 999 });
  check("LEGEND 以外の隠しカードは出品できない", r.s === 400 && r.j.error === "bad_card");
  r = await call(A, { a: "list", card: "sp-legend", price: 0 });
  check("LEGEND は 1 未満で出品できない", r.s === 400 && r.j.error === "bad_price");
  r = await call(A, { a: "list", card: "sp-legend", price: 999999999 });
  check("LEGEND を 999,999,999 で出品できる", r.s === 200 && r.j.listing && r.j.listing.p === 999999999, JSON.stringify(r.j));
  if (r.j.listing) await call(A, { a: "cancel", id: r.j.listing.id });
  { const s1 = await call(A, { a: "sync" }); await call(A, { a: "sync", ack: s1.j.inbox.map((e) => e.f) }); }
  r = await call(A, { a: "list", card: UR.id, price: 0 });
  check("UR は 1 未満で出品できない", r.s === 400 && r.j.error === "bad_price", JSON.stringify(r.j));
  for (const id of [UR.id, "sp-legend"]) {
    r = await call(A, { a: "list", card: id, price: 1 });
    check(`${id} を 1 で出品できる`, r.s === 200 && r.j.listing && r.j.listing.p === 1, JSON.stringify(r.j));
    if (r.j.listing) await call(A, { a: "cancel", id: r.j.listing.id });
  }
  { const s1 = await call(A, { a: "sync" }); await call(A, { a: "sync", ack: s1.j.inbox.map((e) => e.f) }); }
  r = await call(A, { a: "list", card: N.id, price: 1.5 });
  check("小数の値段は断る", r.s === 400 && r.j.error === "bad_price");
  r = await call(A, { a: "list", card: N.id, price: 1000000000 });
  check("999,999,999 を超える値段は断る", r.s === 400 && r.j.error === "bad_price");

  // 出品 → 一覧 → 買う
  r = await call(A, { a: "list", card: N.id, price: 7 });
  const L1 = r.j.listing;
  check("出品できる", r.s === 200 && L1 && L1.p === 7 && L1.i === sha(A).slice(0, 6), JSON.stringify(r.j));
  const list = await browse();
  check("一覧に出る（出品者のハッシュは出さない）", list.some((l) => l.id === L1.id) && !("s" in list[0]));
  r = await call(A, { a: "buy", id: L1.id, price: 7 });
  check("自分の出品は買えない", r.s === 400 && r.j.error === "own");
  r = await call(B, { a: "buy", id: L1.id, price: 5 });
  check("値段が違うと買えない", r.s === 409 && r.j.error === "price");
  r = await call(B, { a: "cancel", id: L1.id });
  check("他人の出品は取り下げられない", r.s === 403);
  r = await call(B, { a: "buy", id: L1.id, price: 7 });
  check("買える", r.s === 200 && r.j.entry.t === "buy" && r.j.entry.c === N.id && r.j.entry.p === 7, JSON.stringify(r.j));
  r = await call(C, { a: "buy", id: L1.id, price: 7 });
  check("売れたあとは買えない", r.s === 409 && r.j.error === "gone");
  check("一覧から消える", !(await browse()).some((l) => l.id === L1.id));

  // 売上と受け取り箱
  r = await call(A, { a: "sync", ack: [] });
  const sold = r.j.inbox.find((e) => e.t === "sold");
  check("出品者の受け取り箱に売上が入る", sold && sold.p === 7 && sold.c === N.id, JSON.stringify(r.j.inbox));
  r = await call(A, { a: "sync", ack: [sold.f] });
  check("ack すると受け取り箱から消える", r.j.inbox.length === 0);
  r = await call(B, { a: "sync", ack: [] });
  check("買った人の受け取り箱にも入る（通信が切れたとき用）", r.j.inbox.some((e) => e.t === "buy"));
  await call(B, { a: "sync", ack: r.j.inbox.map((e) => e.f) });

  // 取り下げ
  r = await call(A, { a: "list", card: UR.id, price: 500 });
  const L2 = r.j.listing;
  r = await call(A, { a: "sync" });
  check("自分の出品が mine に出る", r.j.mine.some((l) => l.id === L2.id));
  r = await call(A, { a: "cancel", id: L2.id });
  check("取り下げできる", r.s === 200 && r.j.entry.t === "return" && r.j.entry.why === "cancel");
  r = await call(A, { a: "cancel", id: L2.id });
  check("2 回目の取り下げは断る", r.s === 409);
  r = await call(A, { a: "sync" });
  await call(A, { a: "sync", ack: r.j.inbox.map((e) => e.f) });

  // 同時に 3 人が買う → 1 人だけ成功
  r = await call(A, { a: "list", card: N.id, price: 3 });
  const L3 = r.j.listing;
  const D = key();
  const rs = await Promise.all([B, C, D].map((k) => call(k, { a: "buy", id: L3.id, price: 3 })));
  check("同時に買っても成功は 1 人だけ", rs.filter((x) => x.s === 200).length === 1, rs.map((x) => x.s).join(","));
  r = await call(A, { a: "sync" });
  check("売上は 1 回分だけ", r.j.inbox.filter((e) => e.t === "sold").length === 1);
  await call(A, { a: "sync", ack: r.j.inbox.map((e) => e.f) });

  // 出品数の上限（数を直接 20 にして試す）
  await R(["HSET", "mk:cnt", sha(A), "20"]);
  r = await call(A, { a: "list", card: N.id, price: 3 });
  check("1 人 20 枚まで", r.s === 409 && r.j.error === "too_many");
  await R(["HDEL", "mk:cnt", sha(A)]);

  // 期限切れ（8 日前の出品を直接入れる）→ 一覧を読むと出品者に戻る
  const old = { c: N.id, p: 9, s: sha(A), i: sha(A).slice(0, 6), t: Date.now() - 8 * 864e5 };
  await R(["HSET", "mk:open", "testold", JSON.stringify(old)]);
  await R(["HINCRBY", "mk:cnt", sha(A), "1"]);
  const after = await browse();
  r = await call(A, { a: "sync" });
  check("期限切れは一覧から消えて出品者に戻る", !after.some((l) => l.id === "testold") && r.j.inbox.some((e) => e.t === "return" && e.why === "expire"));
  await call(A, { a: "sync", ack: r.j.inbox.map((e) => e.f) });
  check("出品数の数え直しも戻る", (await R(["HGET", "mk:cnt", sha(A)])) === null);
} finally {
  // テストのデータを消す
  for (const k of [A, B, C]) await R(["DEL", "mk:in:" + sha(k)]);
  const open = (await R(["HGETALL", "mk:open"])) || [];
  for (let i = 0; i < open.length; i += 2) {
    const l = JSON.parse(open[i + 1]);
    if ([A, B, C].map(sha).includes(l.s)) await R(["HDEL", "mk:open", open[i]]);
  }
  for (const k of [A, B, C]) await R(["HDEL", "mk:cnt", sha(k)]);
  const keys = await R(["KEYS", "mk:*"]);
  out.push("後片付け後のキー: " + JSON.stringify(keys));
  console.log(out.join("\n"));
}
