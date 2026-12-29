// 公開する前に、クラウド（スマホの Claude Code）でも画面を確かめるための撮影ツール。
//   python tools/build.py && node tools/preview.mjs /fun/ /cards/
//   --pc           パソコンの画面で撮る（ふつうはスマホの縦画面）
//   --land         スマホの横画面で撮る（3D ゲーム用）
//   --wait 3000    開いてから（--eval のあとも）待つミリ秒
//   --eval "JS"    ページの中で JS を実行してから撮る（ボタンを押す・状態を作る）。戻り値は表示する
//   --full         ページの下まで全部撮る
// 画像は work/preview/ に出る（コミットされない）。JS のエラーがあれば表示して終了コード 1。
// three.js などの CDN のファイルは npm から取って代わりに返す（クラウドからは CDN につながらないため）。
import { createRequire } from "node:module";
import { execFileSync, execSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const OUT = path.join(ROOT, "work", "preview");
const NPM = path.join(ROOT, "work", "npm");

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pc: { type: "boolean" }, land: { type: "boolean" }, full: { type: "boolean" },
    wait: { type: "string", default: "2000" }, eval: { type: "string" },
  },
});
const pages = positionals.length ? positionals : ["/"];

const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); }
catch { pw = require(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright")); }

if (!fs.existsSync(PUBLIC)) { console.error("先に python tools/build.py を実行してください"); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".mp3": "audio/mpeg",
};
const mime = (f) => MIME[path.extname(f)] || "application/octet-stream";

const server = http.createServer((req, res) => {
  let f = path.join(PUBLIC, decodeURIComponent(req.url.split("?")[0]));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": mime(f) });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok, ng) => server.once("error", ng).listen(0, "127.0.0.1", ok));
const PORT = server.address().port; // 空いている番号を使う（いくつも同時に動かせる）

// https://cdn.jsdelivr.net/npm/<名前>@<版>/<ファイル> → work/npm/ に入れた同じ版のファイル
function cdnFile(url) {
  const m = new URL(url).pathname.match(/^\/npm\/((?:@[^/]+\/)?[^@/]+)@([^/]+)\/(.+)$/);
  if (!m) return null;
  const [, name, ver, file] = m;
  const dir = path.join(NPM, `${name}@${ver}`.replace("/", "_"));
  const pkg = path.join(dir, "node_modules", name);
  if (!fs.existsSync(pkg)) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("npm", ["install", "--prefix", dir, "--no-save", "--ignore-scripts", "--no-audit", "--no-fund", `${name}@${ver}`],
      { stdio: "ignore", shell: process.platform === "win32" });
  }
  const f = path.join(pkg, file);
  return fs.existsSync(f) ? f : null;
}

const phone = pw.devices[opt.land ? "Pixel 7 landscape" : "Pixel 7"];
const browser = await pw.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = false;
try {
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", ...(opt.pc ? { viewport: { width: 1280, height: 800 } } : phone) });
  const blocked = new Set();
  await ctx.route((u) => u.hostname !== "localhost", async (route) => {
    const url = route.request().url(), host = new URL(url).hostname;
    if (host === "cdn.jsdelivr.net") {
      const f = cdnFile(url);
      if (f) return route.fulfill({ body: fs.readFileSync(f), contentType: mime(f), headers: { "Access-Control-Allow-Origin": "*" } });
    }
    if (host === "fonts.googleapis.com" || host === "fonts.gstatic.com") return route.continue();
    // YouTube や本番のマーケット API にはつながない（確認中に本番のデータをさわらない）
    blocked.add(host);
    return route.abort();
  });
  for (const p of pages) {
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
    page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    const url = `http://localhost:${PORT}/${p.replace(/^\//, "")}`;
    await page.goto(url, { waitUntil: "load", timeout: 120000 });
    await page.waitForTimeout(+opt.wait);
    if (opt.eval) {
      const r = await page.evaluate(opt.eval);
      if (r !== undefined) console.log("eval:", JSON.stringify(r));
      await page.waitForTimeout(+opt.wait);
    }
    const name = (p.replace(/[?#].*$/, "").replace(/^\/|\/$/g, "").replace(/[^\w-]+/g, "_") || "top") + (opt.pc ? "-pc" : opt.land ? "-land" : "") + ".png";
    await page.screenshot({ path: path.join(OUT, name), fullPage: !!opt.full, timeout: 120000 });
    console.log(`${errors.length ? "NG" : "OK"} ${p} → work/preview/${name}`);
    for (const e of errors) console.log("   ", e);
    if (errors.length) failed = true;
    await page.close();
  }
  if (blocked.size) console.log("つながなかった外部サイト:", [...blocked].join(", "));
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
