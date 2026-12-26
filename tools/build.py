"""data/videos.json と src/ から公開用の静的サイトを public/ に作る。

ページ:
  index.html            トップ（ヒーロー・新着・ショート・人気・シリーズ・配信・チャンネル紹介）
  videos/index.html     全動画（種類タブ・検索・並べ替え）
  v/<動画ID>/index.html 動画ごとの専用ページ（埋め込みプレイヤー・連続再生・次の動画・この動画のカード）
  cards/ gacha/ fun/    カード図鑑・ガチャ・あそぶ（ミニゲーム fun/highlow, fun/quiz, fun/dig）
  market/               マーケット（カードの売り買い。API は market/api/market.js を Vercel で公開）
  cards.json            全カード（サムネ・名場面 data/scenes.json・スペシャル）
  404.html, sitemap.xml, robots.txt

使い方: python tools/build.py   （環境変数 SITE_URL で公開URLを変えられる）
"""
import hashlib
import html
import json
import os
import re
import shutil
import unicodedata
from datetime import datetime, timezone, timedelta
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "videos.json")
SRC = os.path.join(ROOT, "src")
OUT = os.path.join(ROOT, "public")
SITE_URL = os.environ.get("SITE_URL", "https://riseusagi.github.io/").rstrip("/") + "/"
JST = timezone(timedelta(hours=9))

# シリーズ（タイトルに含まれる言葉でまとめる。大文字小文字は区別しない）
SERIES = [
    {"slug": "genso-mod", "name": "幻想的なMODサバイバル", "match": ["幻想的なmod"]},
    {"slug": "donutsmp", "name": "DonutSMP 配信", "match": ["donutsmp"]},
]
TYPE_LABEL = {"video": "動画", "short": "ショート", "live": "配信アーカイブ"}
FONTS = (
    '<link rel="preconnect" href="https://fonts.googleapis.com">'
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One'
    '&family=Noto+Sans+JP:wght@400;500;700;900&family=Chakra+Petch:wght@500;600;700&display=swap">'
)

esc = lambda s: html.escape(str(s if s is not None else ""), quote=True)
HASHTAG = re.compile(r"[#＃]([^\s#＃、。,.!！?？「」()（）]+)")


# ---------- 整形 ----------
# サイトでの呼び方は「じゅうゲーマース2」で統一（昔のタイトルにある呼び名は置き換えて表示）
OLD_NAMES = re.compile(r"りせうさ|リセウサ")
CH_NAME = "じゅうゲーマース2"


def clean_title(t):
    s = OLD_NAMES.sub(CH_NAME, HASHTAG.sub("", t or "").strip(" 　"))
    return s or OLD_NAMES.sub(CH_NAME, t or "")


def hashtags(v):
    tags = []
    for src in (v.get("title") or "", v.get("description") or ""):
        for m in HASHTAG.finditer(src):
            tag = m.group(1)
            if tag.lower() not in [x.lower() for x in tags]:
                tags.append(tag)
    return tags[:12]


def fmt_views(n):
    if n is None:
        return ""
    if n >= 100_000_000:
        return f"{n / 100_000_000:.1f}".rstrip("0").rstrip(".") + "億"
    if n >= 10_000:
        return f"{n / 10_000:.1f}".rstrip("0").rstrip(".") + "万"
    return f"{n:,}"


def fmt_dur(sec):
    if not sec:
        return ""
    sec = int(sec)
    h, m, s = sec // 3600, sec % 3600 // 60, sec % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def iso_dur(sec):
    sec = int(sec or 0)
    return f"PT{sec // 3600}H{sec % 3600 // 60}M{sec % 60}S"


def jst(iso):
    if not iso:
        return None
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(JST)


def fmt_date(iso, long=False):
    d = jst(iso)
    if not d:
        return ""
    return f"{d.year}年{d.month}月{d.day}日" if long else f"{d.year}/{d.month:02d}/{d.day:02d}"


def norm(s):
    return unicodedata.normalize("NFKC", s or "").lower()


def linkify(text, root):
    """説明文: HTML エスケープ → URL をリンクに、#タグをサイト内検索に"""
    out = []
    pos = 0
    pat = re.compile(r"(https?://[^\s<>「」]+)|" + HASHTAG.pattern)
    for m in pat.finditer(text):
        out.append(esc(text[pos:m.start()]))
        if m.group(1):
            u = m.group(1)
            out.append(f'<a href="{esc(u)}" target="_blank" rel="noopener">{esc(u)}</a>')
        else:
            tag = m.group(2)
            out.append(f'<a class="hash" href="{root}videos/?q={quote("#" + tag)}">#{esc(tag)}</a>')
        pos = m.end()
    out.append(esc(text[pos:]))
    return "".join(out)


# ---------- データ ----------
def load():
    with open(DATA, encoding="utf-8") as f:
        data = json.load(f)
    vids = [v for v in data["videos"] if v.get("id")]
    for v in vids:
        v["vertical"] = bool(v.get("height") and v.get("width") and v["height"] > v["width"]) or v["type"] == "short"
        v["display"] = clean_title(v.get("title"))
        v["tags"] = hashtags(v)
        v["series"] = None
        for s in SERIES:
            if any(k in norm(v.get("title")) for k in s["match"]):
                v["series"] = s
                break
        th = v.get("thumbs") or {}
        vid = v["id"]
        v["thumb"] = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        v["thumb_big"] = f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg" if th.get("max") else v["thumb"]
        v["thumb_v"] = f"https://i.ytimg.com/vi/{vid}/oardefault.jpg" if th.get("oar") else v["thumb_big"]
    vids.sort(key=lambda v: v.get("date") or "", reverse=True)
    # シリーズの話数（古い順）
    for s in SERIES:
        eps = sorted([v for v in vids if v["series"] is s], key=lambda v: v.get("date") or "")
        s["episodes"] = eps
        for i, v in enumerate(eps):
            v["ep"] = i + 1
            v["ep_label"] = ep_label(v.get("title") or "", i)
    return data, vids


KANJI_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}


def ep_label(title, i):
    """「5話」「2日目」「一日目」などをタイトルから拾う。無ければ並び順"""
    t = unicodedata.normalize("NFKC", title)
    m = re.search(r"(\d+)\s*話", t)
    if m:
        return f"第{int(m.group(1))}話"
    m = re.search(r"(\d+|[一二三四五六七八九十])\s*日目", t)
    if m:
        n = m.group(1)
        return f"{int(n) if n.isdigit() else KANJI_NUM[n]}日目"
    return "第1話" if i == 0 else f"#{i + 1}"


def queue_for(v, vids):
    """連続再生の順番: シリーズなら次の話 → 同じ種類の古い順 → 他の種類 → 最初に戻る"""
    same = [x for x in vids if x["type"] == v["type"]]
    i = same.index(v)
    base = same[i + 1:] + [x for x in vids if x["type"] != v["type"]] + same[:i]
    if not v["series"]:
        # 途中でシリーズに当たったら、そのシリーズは第1話から順にまとめて流す
        out, done = [], set()
        for x in base:
            sr = x["series"]
            if sr is None:
                out.append(x)
            elif sr["slug"] not in done:
                done.add(sr["slug"])
                out += [e for e in sr["episodes"] if e in base]
        return out
    # シリーズは続きの話 → シリーズ以外 → 最後にシリーズの前の話
    eps = v["series"]["episodes"]
    j = eps.index(v)
    return eps[j + 1:] + [x for x in base if x not in eps] + eps[:j]


def prev_for(v, vids):
    if v["series"]:
        eps = v["series"]["episodes"]
        j = eps.index(v)
        return eps[j - 1] if j > 0 else None
    same = [x for x in vids if x["type"] == v["type"]]
    i = same.index(v)
    return same[i - 1] if i > 0 else None


# ---------- 部品 ----------
YT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.2 3.6-6.2 3.6Z"/></svg>'
PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>'


def card(v, root, size=""):
    """横長カード（ショートは縦サムネを中央に、背景をぼかして入れる）"""
    href = f"{root}v/{v['id']}/"
    badge = ""
    if v["type"] == "live":
        badge = '<span class="badge badge-live">配信</span>'
    elif v["type"] == "short":
        badge = '<span class="badge badge-short">ショート</span>'
    if v.get("series") and v.get("ep"):
        badge += f'<span class="badge badge-ep">{esc(v["ep_label"])}</span>'
    if v.get("embed") is False:
        badge += '<span class="badge badge-ytonly" title="YouTube の設定で埋め込みがオフ">YouTubeで再生</span>'
    if v["vertical"]:
        img = (f'<span class="thumb-bg" style="background-image:url({esc(v["thumb"])})"></span>'
               f'<img class="thumb-fit" src="{esc(v["thumb_v"])}" alt="" loading="lazy" decoding="async">')
    else:
        img = f'<img src="{esc(v["thumb"])}" alt="" loading="lazy" decoding="async">'
    dur = f'<span class="dur">{fmt_dur(v.get("duration"))}</span>' if v.get("duration") else ""
    search = norm(" ".join([OLD_NAMES.sub(CH_NAME, v.get("title") or ""), " ".join(v["tags"]), v["series"]["name"] if v["series"] else ""]))
    return f'''<a class="card {size}" href="{href}" data-type="{v["type"]}" data-date="{esc(v.get("date"))}" data-views="{v.get("views") or 0}" data-series="{v["series"]["slug"] if v["series"] else ""}" data-search="{esc(search)}">
  <span class="thumb">{img}<span class="badges">{badge}</span>{dur}<span class="hover-play">{PLAY_ICON}</span></span>
  <span class="card-body">
    <span class="card-title">{esc(v["display"])}</span>
    <span class="card-meta">{fmt_views(v.get("views"))}回視聴 · <time data-ago datetime="{esc(v.get("date"))}">{fmt_date(v.get("date"))}</time></span>
  </span>
</a>'''


def short_card(v, root):
    return f'''<a class="scard" href="{root}v/{v['id']}/">
  <img src="{esc(v["thumb_v"])}" alt="" loading="lazy" decoding="async">
  <span class="scard-shade"></span>
  <span class="scard-title">{esc(v["display"])}</span>
  <span class="scard-views">{PLAY_ICON}{fmt_views(v.get("views"))}回</span>
</a>'''


def mini(v, root, cls=""):
    """次の動画リスト用の小さい横並びカード"""
    if v["vertical"]:
        img = (f'<span class="thumb-bg" style="background-image:url({esc(v["thumb"])})"></span>'
               f'<img class="thumb-fit" src="{esc(v["thumb_v"])}" alt="" loading="lazy">')
    else:
        img = f'<img src="{esc(v["thumb"])}" alt="" loading="lazy">'
    dur = f'<span class="dur">{fmt_dur(v.get("duration"))}</span>' if v.get("duration") else ""
    label = TYPE_LABEL[v["type"]]
    if v.get("series") and v.get("ep"):
        label = f'{v["series"]["name"]} {v["ep_label"]}'
    if v.get("embed") is False:
        label += " · YouTubeで再生"
    return f'''<a class="mini {cls}" href="{root}v/{v['id']}/" data-swap>
  <span class="thumb">{img}{dur}</span>
  <span class="mini-body">
    <span class="mini-title">{esc(v["display"])}</span>
    <span class="mini-meta">{esc(label)}</span>
    <span class="mini-meta">{fmt_views(v.get("views"))}回視聴 · <time data-ago datetime="{esc(v.get("date"))}">{fmt_date(v.get("date"))}</time></span>
  </span>
</a>'''


COIN_SVG = ('<svg class="coin-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#ffc23a"/>'
            '<circle cx="12" cy="12" r="7" fill="none" stroke="#b97a00" stroke-width="2"/><path d="M12 7.5l3 4.5-3 4.5-3-4.5z" fill="#3347ff"/></svg>')


# JS/CSS は中身のハッシュを ?v= に付ける。更新したら URL が変わるので、ブラウザに古いファイルが残らない
_VER = {}


def asset(root, name):
    if name not in _VER:
        p = os.path.join(SRC, name)
        d = os.path.dirname(p)
        if name.endswith("/main.js") and os.path.isdir(d):
            # ES モジュールの入口: フォルダ内の全 .js をまとめたハッシュ（中の import にも同じ ?v= を付ける）
            h = hashlib.md5()
            for f in sorted(os.listdir(d)):
                if f.endswith(".js"):
                    h.update(f.encode() + open(os.path.join(d, f), "rb").read())
            _VER[name] = h.hexdigest()[:8]
        else:
            _VER[name] = hashlib.md5(open(p, "rb").read()).hexdigest()[:8] if os.path.exists(p) else "0"
    return f"{root}{name}?v={_VER[name]}"


def version_modules(folder):
    """public/js/<folder>/*.js の相対 import に ?v= を付けて、更新時に古いモジュールが残らないようにする"""
    name = f"js/{folder}/main.js"
    asset("", name)
    v = _VER[name]
    d = os.path.join(OUT, "js", folder)
    for f in os.listdir(d):
        if not f.endswith(".js"):
            continue
        fp = os.path.join(d, f)
        t = open(fp, encoding="utf-8").read()
        t = re.sub(r"""(from\s+|import\s*\(\s*)(['"])\./([\w-]+)\.js\2""",
                   lambda m: f"{m.group(1)}{m.group(2)}./{m.group(3)}.js?v={v}{m.group(2)}", t)
        with open(fp, "w", encoding="utf-8", newline="\n") as w:
            w.write(t)


def page(*, root, title, desc, body, page_id, ch, canonical, og_image=None, og_type="website", head_extra="", nav="",
         full_title=None, scripts=()):
    full_title = full_title or (title if title == ch["name"] else f"{title} | {ch['name']}")
    og_image = og_image or SITE_URL + "assets/og.jpg"
    navs = [("home", "", "ホーム"), ("videos", "videos/", "動画"), ("short", "videos/#short", "ショート"),
            ("live", "videos/#live", "配信"), ("cards", "cards/", "カード"), ("fun", "fun/", "あそぶ")]
    nav_html = "".join(
        f'<a href="{root}{h}" data-nav="{k}"{" aria-current=page" if k == nav else ""}>{t}</a>'
        for k, h, t in navs
    )
    page_js = "".join(f'<script type="module" src="{asset(root, s[7:])}"></script>' if s.startswith("module:")
                      else f'<script src="{asset(root, s)}" defer></script>' for s in scripts)
    sub = f"{ch['url']}?sub_confirmation=1"
    return f'''<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(full_title)}</title>
<meta name="description" content="{esc(desc)}">
<meta name="theme-color" content="#05060d">
<link rel="canonical" href="{esc(canonical)}">
<link rel="icon" href="{root}assets/avatar.jpg">
<link rel="apple-touch-icon" href="{root}assets/avatar.jpg">
<meta property="og:site_name" content="{esc(ch["name"])}">
<meta property="og:title" content="{esc(full_title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:type" content="{og_type}">
<meta property="og:url" content="{esc(canonical)}">
<meta property="og:image" content="{esc(og_image)}">
<meta property="og:locale" content="ja_JP">
<meta name="twitter:card" content="summary_large_image">
{FONTS}
<link rel="stylesheet" href="{asset(root, "style.css")}">
<link rel="stylesheet" href="{asset(root, "fun.css")}">
<link rel="stylesheet" href="{asset(root, "hud.css")}">
{head_extra}
</head>
<body data-page="{page_id}" data-root="{root}">
<a class="skip" href="#main">本文へ</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="logo" href="{root}"><img src="{root}assets/avatar.jpg" alt="" width="36" height="36"><span>{esc(ch["name"])}</span></a>
    <nav class="nav" aria-label="メイン">{nav_html}</nav>
    <a class="coin-chip" href="{root}fun/" title="コイン（あそぶページへ）">{COIN_SVG}<span data-coins>0</span></a>
    <a class="btn-sub" href="{esc(sub)}" target="_blank" rel="noopener">{YT_ICON}<span>チャンネル登録</span></a>
  </div>
</header>
<main id="main">
{body}
</main>
<footer class="site-footer">
  <p class="footer-mega" aria-hidden="true">{esc(ch["name"])}</p>
  <div class="wrap footer-inner">
    <div class="footer-brand">
      <img src="{root}assets/avatar.jpg" alt="" width="44" height="44">
      <div><strong>{esc(ch["name"])}</strong><span>{esc(ch.get("handle"))}</span></div>
    </div>
    <nav class="footer-links" aria-label="フッター">
      <a href="{root}">ホーム</a><a href="{root}videos/">すべての動画</a><a href="{root}cards/">カード図鑑</a><a href="{root}fun/">あそぶ</a>
      <a href="{esc(ch["url"])}" target="_blank" rel="noopener">YouTube チャンネル</a>
    </nav>
    <p class="footer-note">動画は YouTube から埋め込んで再生しています。<br>最終更新 {fmt_date(ch.get("_updated"), long=True)} · © {jst(ch.get("_updated")).year if ch.get("_updated") else ""} {esc(ch["name"])}</p>
  </div>
</footer>
<script src="{asset(root, "fun.js")}" defer></script>
<script src="{asset(root, "app.js")}" defer></script>
{page_js}
<script src="{asset(root, "fx.js")}" defer></script>
</body>
</html>
'''


def section(title, inner, more=None, cls="", sid=None, sub=None):
    more_html = f'<a class="more" href="{more[0]}">{more[1]} <span aria-hidden="true">→</span></a>' if more else ""
    sub_html = f'<p class="sec-sub">{sub}</p>' if sub else ""
    return f'''<section class="sec {cls}"{f' id="{sid}"' if sid else ""}>
  <div class="wrap">
    <div class="sec-head"><div><h2>{title}</h2>{sub_html}</div>{more_html}</div>
    {inner}
  </div>
</section>'''


# ---------- ページ ----------
def build_home(data, vids, ch, cards=()):
    root = ""
    longs = [v for v in vids if v["type"] == "video"]
    shorts = [v for v in vids if v["type"] == "short"]
    lives = [v for v in vids if v["type"] == "live"]
    total_views = sum(v.get("views") or 0 for v in vids)
    start = longs[0] if longs else vids[0]

    desc_lines = [l for l in (ch.get("description") or "").splitlines() if l.strip()]
    stats = f'''<ul class="stats">
      <li><b>{ch.get("subscribers") or "—"}</b><span>登録者</span></li>
      <li><b>{len(vids)}</b><span>本の動画</span></li>
      <li><b>{fmt_views(total_views)}</b><span>総再生回数</span></li>
    </ul>'''
    hero = f'''<section class="hero">
  <div class="hero-bg" style="background-image:url(assets/banner.jpg)"></div>
  <div class="hero-grid" aria-hidden="true"></div>
  <div class="hero-core" aria-hidden="true">
    <i class="core-ring r1"></i><i class="core-ring r2"></i><i class="core-ring r3"></i>
    <i class="core-dia"><i></i></i>
    <span class="core-tag t1">SYSTEM ONLINE</span>
    <span class="core-tag t2">MINECRAFT / GAMING</span>
  </div>
  <div class="wrap hero-inner">
    <div class="hero-av"><img class="hero-avatar" src="assets/avatar.jpg" alt="{esc(ch["name"])} のアイコン" width="132" height="132"></div>
    <div class="hero-text">
      <p class="hero-kicker">OFFICIAL SITE</p>
      <h1 class="hero-title" data-text="{esc(ch["name"])}">{esc(ch["name"])}</h1>
      <p class="hero-handle">{esc(ch.get("handle"))}</p>
      <p class="hero-desc">{"<br>".join(esc(l) for l in desc_lines)}</p>
      {stats}
      <div class="hero-cta">
        <a class="btn btn-primary" href="v/{start["id"]}/?autoplay=1">{PLAY_ICON}<span>イッキ見する</span></a>
        <a class="btn btn-ghost" href="videos/">すべての動画</a>
      </div>
    </div>
  </div>
</section>'''

    # 注目: 最新の動画（長尺）
    feat = ""
    if longs:
        f = longs[0]
        feat = section("最新動画", f'''<a class="feature" href="v/{f["id"]}/">
      <span class="feature-media"><img src="{esc(f["thumb_big"])}" alt="" decoding="async"><span class="play-big">{PLAY_ICON}</span></span>
      <span class="feature-body">
        <span class="badge badge-new">NEW</span>
        <span class="feature-title">{esc(f["display"])}</span>
        <span class="feature-meta">{fmt_views(f.get("views"))}回視聴 · {fmt_date(f.get("date"), long=True)} · {fmt_dur(f.get("duration"))}</span>
        <span class="feature-desc">{esc((f.get("description") or "").strip()[:120])}</span>
        <span class="btn btn-primary btn-sm">{PLAY_ICON}<span>いますぐ見る</span></span>
      </span>
    </a>''', cls="sec-feature")

    newest = [v for v in vids if v["type"] != "short" and not (longs and v is longs[0])][:8]
    s_new = section("新着", f'<div class="grid">{"".join(card(v, root) for v in newest)}</div>', ("videos/", "すべて見る"))

    s_shorts = ""
    if shorts:
        s_shorts = section("ショート", f'''<div class="hscroll" data-hscroll>
      <button class="hs-btn prev" aria-label="前へ" data-dir="-1">‹</button>
      <div class="hs-track">{"".join(short_card(v, root) for v in shorts)}</div>
      <button class="hs-btn next" aria-label="次へ" data-dir="1">›</button>
    </div>
    <p class="sec-action"><a class="btn btn-ghost btn-sm" href="v/{shorts[0]["id"]}/?autoplay=1">{PLAY_ICON}<span>ショートを連続再生</span></a></p>''',
                           ("videos/#short", "すべて見る"), sub="サクッと見られる縦型動画")

    top = sorted(vids, key=lambda v: v.get("views") or 0, reverse=True)[:6]
    rank = "".join(f'''<li><a class="rank-item" href="v/{v["id"]}/">
      <span class="rank-no">{i + 1}</span>
      <span class="thumb{" is-v" if v["vertical"] else ""}">{('<span class="thumb-bg" style="background-image:url(' + esc(v["thumb"]) + ')"></span><img class="thumb-fit" src="' + esc(v["thumb_v"]) + '" alt="" loading="lazy">') if v["vertical"] else '<img src="' + esc(v["thumb"]) + '" alt="" loading="lazy">'}</span>
      <span class="rank-body"><span class="rank-title">{esc(v["display"])}</span><span class="rank-meta">{fmt_views(v.get("views"))}回視聴 · {TYPE_LABEL[v["type"]]}</span></span>
    </a></li>''' for i, v in enumerate(top))
    s_rank = section("人気ランキング", f'<ol class="rank">{rank}</ol>', sub="再生回数の多い順")

    series_html = ""
    for s in SERIES:
        eps = s["episodes"]
        if len(eps) < 2:
            continue
        items = "".join(card(v, root, "card-sm") for v in eps)
        series_html += f'''<div class="series">
      <div class="series-head">
        <div><h3>{esc(s["name"])}</h3><p>全{len(eps)}本 · {fmt_date(eps[0].get("date"))} 〜 {fmt_date(eps[-1].get("date"))}</p></div>
        <a class="btn btn-primary btn-sm" href="v/{eps[0]["id"]}/?autoplay=1">{PLAY_ICON}<span>最初から見る</span></a>
      </div>
      <div class="hscroll" data-hscroll><button class="hs-btn prev" aria-label="前へ" data-dir="-1">‹</button><div class="hs-track">{items}</div><button class="hs-btn next" aria-label="次へ" data-dir="1">›</button></div>
    </div>'''
    s_series = section("シリーズ", series_html, sub="続けて見ると楽しいシリーズ") if series_html else ""

    s_live = section("配信アーカイブ", f'<div class="grid">{"".join(card(v, root) for v in lives[:8])}</div>',
                     ("videos/#live", "すべて見る")) if lives else ""

    about = f'''<section class="sec about" id="about">
  <div class="wrap about-inner">
    <img class="about-avatar" src="assets/avatar.jpg" alt="" width="120" height="120" loading="lazy">
    <div>
      <h2>{esc(ch["name"])} について</h2>
      <p>{"<br>".join(esc(l) for l in desc_lines)}</p>
      <p class="about-sub">マイクラのMODサバイバル、ショート、参加型の配信などを投稿しています。新しい動画は YouTube に上がると自動でこのサイトにも追加されます。</p>
      <div class="hero-cta">
        <a class="btn btn-yt" href="{esc(ch["url"])}?sub_confirmation=1" target="_blank" rel="noopener">{YT_ICON}<span>YouTube でチャンネル登録</span></a>
        <a class="btn btn-ghost" href="{esc(ch["url"])}" target="_blank" rel="noopener">チャンネルを開く</a>
      </div>
    </div>
  </div>
</section>'''

    body = hero + feat + s_new + (play_band(cards) if cards else "") + s_shorts + s_rank + s_series + s_live + about
    desc = (f"YouTube チャンネル「{ch['name']}」({ch.get('handle')}) の公式サイト。"
            + " ".join(desc_lines)
            + f" マイクラのMODサバイバル実況・ショート・配信アーカイブなど {len(vids)} 本をここで見放題。")
    # 検索結果のサイト名・チャンネル情報として Google に伝える構造化データ
    short_name = ch["name"].rstrip("。").rstrip("2")
    ld = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebSite", "@id": SITE_URL + "#website", "name": ch["name"],
             "alternateName": [f"{ch['name']} 公式サイト", short_name],
             "url": SITE_URL, "inLanguage": "ja", "publisher": {"@id": SITE_URL + "#channel"}},
            {"@type": "Organization", "@id": SITE_URL + "#channel", "name": ch["name"],
             "alternateName": [short_name, ch.get("handle", "").lstrip("@")],
             "url": SITE_URL, "logo": SITE_URL + "assets/avatar.jpg", "image": SITE_URL + "assets/og.jpg",
             "description": " ".join(desc_lines),
             "sameAs": [ch["url"], f"https://www.youtube.com/channel/{ch['id']}"]},
        ],
    }
    head = f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False).replace("</", "<" + chr(92) + "/")}</script>'
    return page(root=root, title=ch["name"], desc=desc, body=body, page_id="home", ch=ch,
                canonical=SITE_URL, head_extra=head, nav="home",
                full_title=f"{ch['name']} 公式サイト｜マイクラ実況・ショート・配信アーカイブ")


def build_list(vids, ch):
    root = "../"
    counts = {t: sum(1 for v in vids if v["type"] == t) for t in TYPE_LABEL}
    tabs = [("all", "すべて", len(vids))] + [(t, TYPE_LABEL[t], counts[t]) for t in TYPE_LABEL if counts[t]]
    tab_html = "".join(
        f'<button class="tab" role="tab" data-tab="{k}" aria-selected="{"true" if k == "all" else "false"}">{t}<span>{n}</span></button>'
        for k, t, n in tabs)
    series_opts = "".join(f'<option value="{s["slug"]}">{esc(s["name"])}</option>' for s in SERIES if len(s["episodes"]) > 1)
    body = f'''<section class="list-head">
  <div class="wrap">
    <h1 class="page-title">すべての動画</h1>
    <p class="page-sub">{esc(ch["name"])} の動画・ショート・配信アーカイブ。気になるものをクリックするとこのサイトの専用ページで再生できます。</p>
    <div class="toolbar">
      <div class="tabs" role="tablist">{tab_html}</div>
      <div class="tools">
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2Zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z"/></svg><input type="search" id="q" placeholder="タイトルや #タグ で検索" aria-label="検索"></label>
        <select id="series" aria-label="シリーズ"><option value="">シリーズ: すべて</option>{series_opts}</select>
        <select id="sort" aria-label="並べ替え"><option value="new">新しい順</option><option value="popular">人気順</option><option value="old">古い順</option></select>
      </div>
    </div>
  </div>
</section>
<section class="sec sec-list">
  <div class="wrap">
    <p class="result-count" id="count" aria-live="polite"></p>
    <div class="grid" id="grid">{"".join(card(v, root) for v in vids)}</div>
    <p class="empty" id="empty" hidden>見つかりませんでした。別の言葉で探してみてください。</p>
  </div>
</section>'''
    return page(root=root, title="すべての動画", desc=f"{ch['name']} のすべての動画・ショート・配信アーカイブの一覧。",
                body=body, page_id="list", ch=ch, canonical=SITE_URL + "videos/", nav="videos")


def build_watch(v, vids, ch):
    root = "../../"
    q = queue_for(v, vids)
    # 連続再生の「次」は埋め込みできる動画だけ（YouTube 側で埋め込み不可の配信は飛ばす）
    nxt = next((x for x in q if x.get("embed") is not False), q[0] if q else None)
    if nxt:
        q = [nxt] + [x for x in q if x is not nxt]
    prv = prev_for(v, vids)
    url = f"https://www.youtube.com/watch?v={v['id']}" if v["type"] != "short" else f"https://www.youtube.com/shorts/{v['id']}"
    canonical = f"{SITE_URL}v/{v['id']}/"
    badges = f'<span class="badge badge-{v["type"]}">{TYPE_LABEL[v["type"]]}</span>'
    if v["series"]:
        badges += f'<a class="badge badge-series" href="{root}videos/?series={v["series"]["slug"]}">{esc(v["series"]["name"])} {esc(v["ep_label"])}</a>'
    likes = f'<span>👍 {fmt_views(v["likes"])}</span>' if v.get("likes") else ""
    desc_text = (v.get("description") or "").strip()
    desc_html = linkify(desc_text, root) if desc_text else '<span class="muted">説明はありません。</span>'
    tags = "".join(f'<a class="tag" href="{root}videos/?q={quote("#" + t)}">#{esc(t)}</a>' for t in v["tags"])
    share_text = quote(f"{v['display']} | {ch['name']}")
    share_url = quote(canonical)

    poster = v["thumb_v"] if v["vertical"] else v["thumb_big"]
    if v.get("embed") is False:
        stage_inner = f'''<div class="noembed">
        <img src="{esc(poster)}" alt="">
        <div class="noembed-box">
          <p>この動画は YouTube の設定で<br>ほかのサイトでの再生がオフになっています。</p>
          <a class="btn btn-yt" href="{esc(url)}" target="_blank" rel="noopener">{YT_ICON}<span>YouTube で見る</span></a>
          {f'<a class="btn btn-ghost btn-sm" href="{root}v/{nxt["id"]}/" data-swap>次の動画へ →</a>' if nxt else ""}
        </div>
      </div>'''
    else:
        stage_inner = f'''<button class="facade" type="button" aria-label="「{esc(v["display"])}」を再生">
        <img src="{esc(poster)}" alt="" decoding="async" fetchpriority="high">
        <span class="play-big">{PLAY_ICON}</span>
      </button>
      <div id="yt-target"></div>'''

    upnext = "".join(mini(x, root) for x in q[:14])
    nav_btns = ""
    if prv:
        nav_btns += f'<a class="btn btn-ghost btn-sm" href="{root}v/{prv["id"]}/" data-swap>‹ 前へ</a>'
    if nxt:
        nav_btns += f'<a class="btn btn-ghost btn-sm" href="{root}v/{nxt["id"]}/" data-swap data-next>次へ ›</a>'

    body = f'''<div class="watch-bg" style="background-image:url({esc(v["thumb"])})" id="watch-bg"></div>
<div class="wrap watch" id="watch" data-vid="{v["id"]}" data-embed="{"0" if v.get("embed") is False else "1"}" data-next="{nxt["id"] if nxt else ""}" data-orient="{"v" if v["vertical"] else "h"}">
  <div class="watch-main">
    <div class="stage {"is-v" if v["vertical"] else ""}" id="stage">
      <div class="stage-blur" style="background-image:url({esc(v["thumb"])})"></div>
      <div class="frame" id="frame">{stage_inner}</div>
    </div>
    <div class="player-bar">
      <div class="pb-nav" id="pb-nav">{nav_btns}</div>
      <label class="switch" title="動画が終わったら次の動画を自動で再生">
        <input type="checkbox" id="binge" checked><span class="switch-ui" aria-hidden="true"></span><span>連続再生</span>
      </label>
    </div>
    <div class="watch-info" id="watch-info">
      <div class="badges-row">{badges}</div>
      <h1 class="watch-title">{esc(v["display"])}</h1>
      <div class="watch-meta">
        <span>{fmt_views(v.get("views"))}回視聴</span><span>{fmt_date(v.get("date"), long=True)}</span>{f'<span>{fmt_dur(v.get("duration"))}</span>' if v.get("duration") else ""}{likes}
      </div>
      <div class="actions">
        <a class="btn btn-yt btn-sm" href="{esc(url)}" target="_blank" rel="noopener">{YT_ICON}<span>YouTube で開く</span></a>
        <button class="btn btn-ghost btn-sm" type="button" data-copy="{esc(canonical)}">リンクをコピー</button>
        <a class="btn btn-ghost btn-sm" href="https://twitter.com/intent/tweet?text={share_text}&url={share_url}" target="_blank" rel="noopener">X で共有</a>
        <a class="btn btn-ghost btn-sm" href="https://social-plugins.line.me/lineit/share?url={share_url}" target="_blank" rel="noopener">LINE で送る</a>
      </div>
      <div class="cardstrip" id="cardstrip" data-vid="{v["id"]}"></div>
      <div class="desc">{desc_html}</div>
      {f'<div class="tags">{tags}</div>' if tags else ""}
    </div>
  </div>
  <aside class="upnext" aria-label="次の動画">
    <div class="upnext-head"><h2>次に再生</h2><a href="{root}videos/">一覧へ</a></div>
    <div class="upnext-list" id="upnext">{upnext}</div>
  </aside>
</div>'''
    ld = {
        "@context": "https://schema.org", "@type": "VideoObject",
        "name": v["display"], "description": desc_text or v["display"],
        "thumbnailUrl": [v["thumb_big"]], "uploadDate": v.get("date"),
        "duration": iso_dur(v.get("duration")), "embedUrl": f"https://www.youtube.com/embed/{v['id']}",
        "url": canonical, "inLanguage": "ja",
        "author": {"@type": "Organization", "name": ch["name"], "url": SITE_URL},
        "interactionStatistic": {"@type": "InteractionCounter", "interactionType": {"@type": "WatchAction"},
                                 "userInteractionCount": v.get("views") or 0},
    }
    head = f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False).replace("</", "<" + chr(92) + "/")}</script>'
    desc = (desc_text.replace("\n", " ")[:110] or f"{ch['name']} の{TYPE_LABEL[v['type']]}") + f" | {ch['name']} 公式サイトで再生"
    return page(root=root, title=v["display"], desc=desc, body=body, page_id="watch", ch=ch, canonical=canonical,
                og_image=v["thumb_big"], og_type="video.other", head_extra=head,
                nav={"video": "videos", "short": "short", "live": "live"}[v["type"]])


def build_404(ch):
    from urllib.parse import urlparse
    base = urlparse(SITE_URL).path or "/"
    body = f'''<section class="notfound"><div class="wrap">
  <p class="nf-code">404</p>
  <h1>ページが見つかりません</h1>
  <p>動画が非公開になったか、URL が変わったのかもしれません。</p>
  <div class="hero-cta"><a class="btn btn-primary" href="{base}">ホームへ</a><a class="btn btn-ghost" href="{base}videos/">すべての動画</a></div>
</div></section>'''
    html_ = page(root=base, title="ページが見つかりません", desc="ページが見つかりません", body=body,
                 page_id="404", ch=ch, canonical=SITE_URL + "404.html")
    return html_.replace("<head>", '<head>\n<meta name="robots" content="noindex">', 1)


# ---------- あそび（カード・ガチャ・ミニゲーム） ----------
SCENES = os.path.join(ROOT, "data", "scenes.json")
RAR_ORDER = ["LEGEND", "UR", "SSR", "SR", "R", "N"]
FUN_PAGES = [("cards/", "カード図鑑"), ("gacha/", "カードガチャ"), ("market/", "マーケット"), ("fun/", "あそぶ"),
             ("fun/highlow/", "ハイ＆ロー"), ("fun/quiz/", "サムネクイズ"), ("fun/dig/", "ダイヤ掘り"),
             ("fun/arena/", "ブロックアリーナ"), ("fun/city/", "じゅうゲーマースとてもあほ"), ("fun/tower/", "ブロックタワー"),
             ("fun/machine/", "マシンバトル")]
GAMES = [
    ("highlow", "ハイ＆ロー", "2つの動画、再生回数が多いのはどっち？ 連続で当てるほどコインが増えます。"),
    ("quiz", "サムネクイズ", "だんだんハッキリしていくサムネを見て、どの動画か当てよう。早く当てるほど高得点。全10問。"),
    ("dig", "ダイヤ掘り", "60秒で地下を掘りすすめて鉱石を集めよう。溶岩に注意。3000点で実績ボーナス。"),
    ("arena", "ブロックアリーナ", "押し寄せるモンスターを剣でたおす 3D アクション。ウェーブをこえるたびに強化を選び、集めたソウルでずっと強くなれます。"),
    ("city", "じゅうゲーマースとてもあほ", "略して GTA。どこまでも続くリアルな街を、歩いても、どの車に乗って走ってもいい 3D オープンワールド。仕事でかせいで、銃や服や車を買い、警察から逃げきれ。"),
    ("tower", "ブロックタワー", "左右に動くブロックをタイミングよく止めて、どこまで高く積めるか。ぴったり重ねるとボーナス。"),
    ("machine", "マシンバトル", "装甲・タイヤ・脚・関節・翼・武器など多種多様なパーツを自由に組み立てて、オリジナルのマシンで対戦。CPU 連戦にも、オンラインで友だちとの乱戦・チーム戦・1対1にも。"),
]
GAMES_3D = {"arena", "city", "tower", "machine"}
# 一時的に「あそぶ」の一覧とサイトマップから外すゲーム（ページは残す）
HIDDEN_GAMES = {"machine"}
# three.js は CDN から（import map で "three" の名前で読めるようにする）
THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js"
THREE_ADDONS = "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
G3D_HEAD = (f'<script type="importmap">{{"imports":{{"three":"{THREE_URL}","three/addons/":"{THREE_ADDONS}"}}}}</script>\n'
            f'<link rel="modulepreload" href="{THREE_URL}" crossorigin>')


def card_flavor(v):
    """サムネカードの一言（説明文の最初の意味のある行。なければ公開日）"""
    for line in (v.get("description") or "").splitlines():
        t = HASHTAG.sub("", line).strip(" 　 ↓")
        low = t.lower()
        if not t or "http" in low or "discord" in low or "チャンネル登録" in t or "提供者" in t or "サーバー" in t:
            continue
        return t[:44] + ("…" if len(t) > 44 else "")
    return f"{fmt_date(v.get('date'), long=True)} に公開された{TYPE_LABEL[v['type']]}"


def build_cards(vids, ch):
    """図鑑・ガチャ・ゲームで使う全カード（サムネ＋ネタ場面＋隠しカード）。
    動画のカード（サムネ・ネタ）がガチャで出る「通常カード」。隠しカード（hidden: LEGEND・ブルーダイヤ・血迷い）は
    通常コンプリートの後にしか出ず、図鑑にも出ない（fun.js の complete()）"""
    try:
        with open(SCENES, encoding="utf-8") as f:
            doc = json.load(f)
    except FileNotFoundError:
        doc = {}
    scenes = doc.get("scenes", [])
    thumb_ok = set(doc.get("thumb_cards", []))
    by_vid = {}
    for sc in scenes:
        by_vid.setdefault(sc["video"], []).append(sc)
    # サムネカードのレア度は再生回数の順位で決める（上位10%がUR）
    ranked = sorted(vids, key=lambda v: -(v.get("views") or 0))
    rar = {}
    for i, v in enumerate(ranked):
        q = i / max(1, len(ranked))
        rar[v["id"]] = "UR" if q < 0.1 else "SSR" if q < 0.25 else "SR" if q < 0.45 else "R" if q < 0.7 else "N"
    cards = []
    for v in sorted(vids, key=lambda v: v.get("date") or ""):
        embed = v.get("embed") is not False
        sub = f'{v["series"]["name"]} {v["ep_label"]}' if v["series"] else f'{fmt_date(v.get("date"))} · {TYPE_LABEL[v["type"]]}'
        # サムネカードは、スキンが映っていないと確認した動画だけ（data/scenes.json の thumb_cards）
        if v["id"] in thumb_ok:
            cards.append({"id": "t-" + v["id"], "kind": "thumb", "video": v["id"], "name": v["display"],
                          "rarity": rar[v["id"]], "vtype": v["type"], "img": v["thumb_v"] if v["vertical"] else v["thumb"],
                          "vertical": v["vertical"], "views": v.get("views") or 0, "likes": v.get("likes") or 0,
                          "dur": v.get("duration") or 0, "date": v.get("date"), "sub": sub, "flavor": card_flavor(v),
                          "how": "watch", "embed": embed})
        for sc in sorted(by_vid.get(v["id"], []), key=lambda x: x["t"]):
            if not os.path.exists(os.path.join(SRC, "cards", sc["id"] + ".jpg")):
                continue
            cards.append({"id": sc["id"], "kind": "scene", "video": v["id"], "name": sc["name"], "rarity": sc["rarity"],
                          "vtype": v["type"], "img": f'cards/{sc["id"]}.jpg', "vertical": v["vertical"], "t": sc["t"],
                          "hype": sc.get("hype", 1), "ep": v.get("ep_label") or "", "sub": v["display"], "date": v.get("date"),
                          "flavor": sc.get("flavor", ""), "how": "scene", "embed": embed, "pos": sc.get("pos")})
    total = sum(v.get("views") or 0 for v in vids)
    desc = [l.strip() for l in (ch.get("description") or "").splitlines() if l.strip()]
    cards += [
        {"id": "sp-legend", "kind": "special", "name": ch["name"], "rarity": "LEGEND", "img": "assets/avatar.jpg",
         "sub": ch.get("handle"), "flavor": desc[-1] if desc else "", "how": "special", "hint": "ガチャでごくまれに出る（1%・通常コンプリートの後だけ）", "hidden": True,
         "stats": [["登録者", f'{ch.get("subscribers") or "?"}人'], ["動画", f"{len(vids)}本"], ["総再生", fmt_views(total)]]},
        {"id": "sp-diamond", "kind": "special", "name": "ブルーダイヤ", "rarity": "UR", "artText": "◆", "artClass": "art-dia",
         "sub": "隠しカード", "flavor": "3000点を掘りあてた人だけが持てる", "how": "special",
         "hint": "ミニゲーム「ダイヤ掘り」で 3000 点以上（通常コンプリートの後だけ）", "gacha": False, "hidden": True,
         "stats": [["条件", "3000点"], ["ゲーム", "ダイヤ掘り"], ["種類", "隠し"]]},
        {"id": "sp-chimayoi", "kind": "special", "name": desc[0].rstrip("。") if desc else "血迷いモード", "rarity": "UR",
         "img": "assets/avatar.jpg", "artClass": "art-glitch", "sub": "隠しカード", "flavor": "見つけてしまったね。",
         "how": "special", "hint": "？？？ このサイトのどこかに隠されている…", "gacha": False, "hidden": True,
         "stats": [["発見", "？"], ["条件", "？"], ["種類", "隠し"]]},
    ]
    for i, c in enumerate(cards):
        c["no"] = i + 1
        for k in [k for k, x in c.items() if x is None]:
            del c[k]
    return cards


def build_dex(cards, ch):
    root = "../"
    normal = [c for c in cards if not c.get("hidden")]
    counts = {r: sum(1 for c in normal if c["rarity"] == r) for r in RAR_ORDER}
    # LEGEND のタブも置いておき、通常コンプリートまで dex.js が隠す
    tabs = [("", "すべて", len(normal))] + [(r, r, counts[r]) for r in RAR_ORDER if counts[r] or r == "LEGEND"]
    tab_html = "".join(f'<button class="tab" role="tab" data-rar="{k}" aria-selected="{"true" if not k else "false"}">{t}<span>{n}</span></button>'
                       for k, t, n in tabs)
    body = f'''<section class="list-head">
  <div class="wrap">
    <p class="hero-kicker">CARD COLLECTION</p>
    <h1 class="page-title">カード図鑑</h1>
    <p class="page-sub">動画のネタ場面とサムネがカードになりました。全 {len(normal)} 種類をガチャで集めよう。カードを押すとくわしく見られます。</p>
    <div class="dex-prog" id="dex-prog"></div>
    <div class="toolbar">
      <div class="tabs" role="tablist" id="rar-tabs">{tab_html}</div>
      <div class="tools">
        <select id="kind" aria-label="種類"><option value="">種類: すべて</option><option value="thumb">サムネ</option><option value="scene">ネタ場面</option><option value="special" hidden>隠し</option></select>
        <select id="sort" aria-label="並べ替え"><option value="no">番号順</option><option value="rar">レア度順</option></select>
        <label class="switch"><input type="checkbox" id="owned-only"><span class="switch-ui" aria-hidden="true"></span><span>持っているカードだけ</span></label>
      </div>
    </div>
  </div>
</section>
<section class="sec sec-list">
  <div class="wrap">
    <div class="dex" id="dex"></div>
    <p class="empty" id="empty" hidden>この条件のカードはまだ持っていません。</p>
    <div class="hero-cta center-cta"><a class="btn btn-primary" href="{root}gacha/">ガチャを回す</a><a class="btn btn-ghost" href="{root}market/">マーケット</a><a class="btn btn-ghost" href="{root}fun/">ミニゲームであそぶ</a></div>
  </div>
</section>'''
    return page(root=root, title="カード図鑑", desc=f"{ch['name']} の動画のネタ場面やサムネを集めるカード図鑑。全{len(normal)}種類。",
                body=body, page_id="dex", ch=ch, canonical=SITE_URL + "cards/", nav="cards", scripts=["js/dex.js"])


def build_gacha(cards, ch):
    root = "../"
    n = sum(1 for c in cards if c.get("gacha") is not False and not c.get("hidden"))
    body = f'''<section class="gacha-wrap">
  <div class="wrap">
    <p class="hero-kicker">GACHA</p>
    <h1 class="page-title">カードガチャ</h1>
    <p class="page-sub">一連・10連・100連が引けます。引いたカードのレア度でコインがもらえます（N 1 · R 3 · SR 10 · SSR 30 · UR 100）。10連は SR 以上が 1 枚、100連は 10 枚確定。全 {n} 種類から出ます。演出中に画面をタップするとスキップできます（一連。SSR 以上が出たときはスキップできません）。</p>
    <div class="gacha-stage" id="stage">
      <div class="rays" id="rays"></div>
      <button class="pack idle" id="pack" type="button" aria-label="一連を引く"></button>
      <div class="burst" id="burst"></div>
      <span class="skip-hint">タップでスキップ</span>
    </div>
    <div class="gacha-ctrl">
      <span class="coins">{COIN_SVG}<span data-coins>0</span></span>
      <button class="btn btn-gold" id="one" type="button"><span class="one-lbl"><span>一連</span><span>スキップ</span></span></button>
      <button class="btn btn-primary" id="ten" type="button">10連 <small>{COIN_SVG}400</small></button>
      <button class="btn btn-primary" id="hundred" type="button">100連 <small>{COIN_SVG}3,000</small></button>
    </div>
    <p class="gacha-note">パックを押しても一連を引けます · 10連は SR 以上が 1 枚以上、100連は 10 枚以上確定 · コインは動画を見たりミニゲームで増やせます（<a href="{root}fun/">あそぶ</a>）</p>
    <details class="rates"><summary>排出率</summary><div id="rates"></div></details>
  </div>
</section>'''
    return page(root=root, title="カードガチャ", desc=f"{ch['name']} 公式サイトのカードガチャ。動画のネタ場面やサムネのカードを集めよう。",
                body=body, page_id="gacha", ch=ch, canonical=SITE_URL + "gacha/", nav="cards", scripts=["js/gacha.js"])


SHOP_PRICE = {"N": 30, "R": 100, "SR": 300, "SSR": 1000, "UR": 3000, "LEGEND": 30000}  # fun.js の SHOP_PRICE と同じ


def build_market(cards, ch):
    """マーケット（コインでカードを売り買い）。出品・購入・売上は market/api/market.js（Vercel）"""
    root = "../"
    rar_opts = "".join(f'<option value="{r}">{r}</option>' for r in RAR_ORDER)
    body = f'''<section class="list-head">
  <div class="wrap">
    <p class="hero-kicker">MARKET</p>
    <h1 class="page-title">マーケット</h1>
    <p class="page-sub">コインでカードを売り買いできます。好きな値段で出品して、だれかが買うとそのコインが入ります。出品できるのは動画のカード（ネタ場面・サムネ）と LEGEND で、期限は 7 日。売れなかったカードは戻ってきます。ショップなら、持っていないカードも LEGEND もいつでも買えます。</p>
    <div class="mk-bar">
      <span class="mk-coins">{COIN_SVG}<span data-coins>0</span></span>
      <span class="mk-me" id="mk-me"></span>
    </div>
    <div class="toolbar">
      <div class="tabs" role="tablist" id="mk-tabs">
        <button class="tab" role="tab" data-tab="buy" aria-selected="true">買う<span id="n-buy"></span></button>
        <button class="tab" role="tab" data-tab="shop" aria-selected="false">ショップ</button>
        <button class="tab" role="tab" data-tab="sell" aria-selected="false">出品する</button>
        <button class="tab" role="tab" data-tab="mine" aria-selected="false">自分の出品<span id="n-mine"></span></button>
      </div>
      <div class="tools" id="buy-tools">
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2Zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z"/></svg><input type="search" id="q" placeholder="カードの名前でさがす" aria-label="カードの名前でさがす"></label>
        <select id="rar" aria-label="レア度"><option value="">レア度: すべて</option>{rar_opts}</select>
        <select id="sort" aria-label="並べ替え"><option value="new">新しい順</option><option value="cheap">安い順</option><option value="high">高い順</option></select>
        <label class="switch"><input type="checkbox" id="notown"><span class="switch-ui" aria-hidden="true"></span><span>持っていないカードだけ</span></label>
      </div>
    </div>
  </div>
</section>
<section class="sec sec-list">
  <div class="wrap">
    <div class="mk-panel" id="p-buy">
      <div class="mk-grid" id="buy-list"></div>
      <p class="empty" id="buy-empty" hidden>いま出品されているカードはありません。</p>
    </div>
    <div class="mk-panel" id="p-shop" hidden>
      <p class="mk-hint">公式ショップでは、どのカードも決まった値段で買えます（持っていないカードも LEGEND も）。値段: {" · ".join(f"{r} {p:,}" for r, p in SHOP_PRICE.items())} コイン</p>
      <div class="mk-grid" id="shop-list"></div>
      <p class="empty" id="shop-empty" hidden>この条件のカードはありません。</p>
    </div>
    <div class="mk-panel" id="p-sell" hidden>
      <div class="mk-sell">
        <div class="mk-form" id="sell-form"></div>
        <div>
          <p class="mk-hint">出品するカードを選んでください。最後の 1 枚を出品すると、売れるか取り下げるまで図鑑では「まだ持っていない」になります。</p>
          <div class="dex mk-pick" id="sell-pick"></div>
          <p class="empty" id="sell-empty" hidden>出品できるカードを持っていません。<a href="{root}gacha/">ガチャ</a>で集めよう。</p>
        </div>
      </div>
    </div>
    <div class="mk-panel" id="p-mine" hidden>
      <p class="mk-stats" id="mk-stats"></p>
      <div class="mk-grid" id="mine-list"></div>
      <p class="empty" id="mine-empty" hidden>出品中のカードはありません。</p>
    </div>
    <p class="mk-error" id="mk-error" hidden></p>
    <ul class="howto mk-rules">
      <li><b>値段</b>レア度ごとに最低価格があります（N 1 · R 3 · SR 10 · SSR 30 · UR 100 · LEGEND 500）。いちばん高くて 999,999,999</li>
      <li><b>出品</b>1 人 20 枚まで。期限は 7 日で、売れなかったら戻ってきます</li>
      <li><b>売上</b>売れたら、次にこのサイトを開いたときに売れた値段のコインが入ります</li>
      <li><b>ショップ</b>どのカードも決まった値段でいつでも買えます。ショップで買ったカードではレア度のコインは出ません</li>
      <li><b>出せないカード</b>LEGEND 以外の隠しカードは出品できません</li>
      <li><b>データ</b>出品と売上だけサーバーに置きます。コインとカードはこのブラウザに保存されるので、ブラウザのデータを消すと出品中のカードや売上も受け取れなくなります</li>
    </ul>
  </div>
</section>'''
    return page(root=root, title="マーケット", desc=f"{ch['name']} 公式サイトのカードマーケット。コインでカードを売り買いしよう。",
                body=body, page_id="market", ch=ch, canonical=SITE_URL + "market/", nav="cards", scripts=["js/market.js"])


def build_fun(cards, vids, ch):
    root = "../"
    ok = {c["video"] for c in cards if c["kind"] == "thumb"}  # スキンが映っていないサムネだけ使う
    pick = sorted([v for v in vids if not v["vertical"] and v["id"] in ok], key=lambda v: -(v.get("views") or 0)) or vids
    a = pick[0]
    # ハイ＆ローの絵は見た目が違う2本（シリーズ違い）
    b = next((v for v in pick[1:] if v["series"] is not a["series"]), (pick * 2)[1])
    q = next((v for v in pick if v is not a and v is not b), a)
    img = lambda v: esc(v["thumb"])
    grid = [c for c in cards if c["kind"] == "scene" and not c.get("vertical") and c["rarity"] in ("UR", "SSR", "SR")][:4]
    grid_html = "".join(f'<img src="{root}{esc(c["img"])}" alt="" loading="lazy">' for c in grid)
    body = f'''<section class="fun-head">
  <div class="wrap">
    <p class="hero-kicker">PLAY</p>
    <h1 class="page-title">あそぶ</h1>
    <p class="page-sub">カードを集めたり、ミニゲームでコインをかせいだり。データはこのブラウザに保存されます。</p>
    <div class="status" id="status">
      <img class="st-av" src="{root}assets/avatar.jpg" alt="" width="76" height="76">
      <div class="st-main" id="st-main"></div>
      <div class="st-coins"><span class="big">{COIN_SVG}<span data-coins>0</span></span><button class="btn btn-gold btn-sm" id="daily" type="button" hidden>今日のボーナス +100</button></div>
    </div>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <div class="fun-grid">
      <a class="fun-tile tile-gacha" href="{root}gacha/"><span class="ft-art"><span class="ft-fan" data-showcase></span></span><h3>カードガチャ</h3><p>全 {sum(1 for c in cards if not c.get("hidden"))} 種類のカードを集めよう</p></a>
      <a class="fun-tile" href="{root}cards/"><span class="ft-art ft-grid">{grid_html}</span><h3>カード図鑑</h3><p id="dex-count">集めたカードを見る</p></a>
      <a class="fun-tile tile-market" href="{root}market/"><span class="ft-art"><span class="ft-fan" data-showcase></span></span><span class="ft-tag">NEW</span><h3>マーケット</h3><p>コインでカードを売り買い</p></a>
      <a class="fun-tile" href="highlow/"><span class="ft-art ft-split"><img src="{img(b)}" alt="" loading="lazy"><img src="{img(a)}" alt="" loading="lazy"></span><h3>ハイ＆ロー</h3><p>再生回数が多いのはどっち？</p></a>
      <a class="fun-tile" href="quiz/"><span class="ft-art ft-blur"><img src="{img(q)}" alt="" loading="lazy"></span><h3>サムネクイズ</h3><p>ぼやけたサムネから動画を当てろ</p></a>
      <a class="fun-tile" href="dig/"><span class="ft-art"><span class="ft-blocks"></span></span><h3>ダイヤ掘り</h3><p>60秒でどこまで掘れる？</p></a>
      <a class="fun-tile tile-3d tile-arena" href="arena/"><span class="ft-art ft-scene ft-arena"><i></i><i></i><i></i><b></b></span><span class="ft-tag">NEW · 3D</span><h3>ブロックアリーナ</h3><p>やりこみ 3D アクション。ボスをたおして強くなれ</p></a>
      <a class="fun-tile tile-3d tile-city" href="city/"><span class="ft-art ft-scene ft-city"><i></i><i></i><i></i><i></i><i></i><b></b></span><span class="ft-tag">略して GTA · OPEN WORLD</span><h3>じゅうゲーマースとてもあほ</h3><p>リアルな街を歩いて、車を奪って、仕事も警察も自由に</p></a>
      <a class="fun-tile tile-3d tile-machine" href="machine/"><span class="ft-art ft-scene ft-machine"><i></i><i></i><i></i><i></i><i></i><b></b></span><span class="ft-tag">NEW · 3D · ONLINE</span><h3>マシンバトル</h3><p>パーツを自由に組み立てて、オリジナルのマシンで対戦</p></a>
      <a class="fun-tile tile-3d tile-tower" href="tower/"><span class="ft-art ft-scene ft-tower"><i></i><i></i><i></i><i></i><i></i></span><span class="ft-tag">NEW · 3D</span><h3>ブロックタワー</h3><p>どこまで高く積める？</p></a>
    </div>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <div class="sec-head"><div><h2>今日のおみくじ</h2><p class="sec-sub">1日1回。大吉が出たら +100 コイン</p></div></div>
    <div class="omikuji">
      <button class="omi-box" id="omi-box" type="button" aria-label="おみくじを引く"><span class="omi-tube">おみくじ</span></button>
      <div class="omi-result" id="omi-result"></div>
    </div>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <div class="sec-head"><div><h2>実績</h2><p class="sec-sub" id="ach-count"></p></div></div>
    <div class="ach-grid" id="ach"></div>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <div class="sec-head"><div><h2>コインの集め方</h2></div></div>
    <ul class="howto">
      <li><b>ガチャを引く</b>出たカードのレア度でコイン（N 1 · R 3 · SR 10 · SSR 30 · UR 100）</li>
      <li><b>動画を見る</b>1分ごとに +5。はじめて見た動画は +30</li>
      <li><b>ネタ場面を見る</b>その場面を見ると +20</li>
      <li><b>毎日来る</b>このページで毎日 +100</li>
      <li><b>ミニゲーム</b>スコアに応じてコイン</li>
      <li><b>マーケット</b>出品したカードが売れたら、その値段のコイン</li>
      <li><b>実績</b>条件を満たすとボーナス</li>
    </ul>
    <div class="settings"><button class="btn btn-ghost btn-sm" id="mute" type="button">効果音: オン</button><button class="btn btn-ghost btn-sm" id="reset" type="button">データを消す</button></div>
  </div>
</section>'''
    for g in HIDDEN_GAMES:
        body = re.sub(r'\s*<a class="fun-tile[^"]*tile-' + g + r'".*?</a>', '', body, flags=re.S)
    return page(root=root, title="あそぶ", desc=f"{ch['name']} 公式サイトのあそびコーナー。カードガチャ・カード図鑑・ミニゲーム・おみくじ。",
                body=body, page_id="fun", ch=ch, canonical=SITE_URL + "fun/", nav="fun", scripts=["js/hub.js"])


def build_game(slug, name, lead, ch):
    root = "../../"
    hud = {
        "highlow": '<span>連続正解</span><b id="streak">0</b><span>ベスト</span><b id="best">0</b>',
        "quiz": '<span>問題</span><b id="qno">-</b><span>スコア</span><b id="score">0</b><span>ベスト</span><b id="best">0</b>',
        "dig": '<span>のこり</span><b id="time">60</b><span>スコア</span><b id="score">0</b><span>ベスト</span><b id="best">0</b>',
        "arena": '<span>WAVE</span><b id="wave">-</b><span>ベスト</span><b id="best">0</b>',
        "city": '<span>所持金</span><b id="money">0</b><span>隠しパッケージ</span><b id="found">0</b>',
        "tower": '<span>段</span><b id="score">0</b><span>ベスト</span><b id="best">0</b>',
        "machine": '<span>CPU 連戦</span><b id="ladder">0</b><span>/ 10 クリア</span>',
    }[slug]
    is3d = slug in GAMES_3D
    inner = ""
    if slug == "dig":
        inner = ('<div class="dig-box"><canvas id="cv" width="480" height="480"></canvas>'
                 '<div class="dig-pad" id="pad"><button type="button" data-d="-1" aria-label="左">◀</button>'
                 '<button type="button" data-d="0" aria-label="下">▼</button><button type="button" data-d="1" aria-label="右">▶</button></div>'
                 '<div class="dig-legend"><span><i style="background:#5ad8ff"></i>ダイヤ 100</span><span><i style="background:#ffd34f"></i>金 40</span>'
                 '<span><i style="background:#e8a07a"></i>鉄 15</span><span><i style="background:#ff4d3a"></i>レッドストーン 10</span>'
                 '<span><i style="background:#3b3b46"></i>石炭 5</span><span><i style="background:#ff7a1a"></i>溶岩 -3秒</span></div></div>')
    body = f'''<section class="game-wrap">
  <div class="wrap">
    <a class="more" href="{root}fun/"><span aria-hidden="true">←</span> あそぶ</a>
    <h1 class="page-title">{esc(name)}</h1>
    <p class="page-sub">{esc(lead)}</p>
    <div class="game-hud">{hud}<i class="spacer"></i><span>コイン</span>{COIN_SVG}<b data-coins>0</b></div>
    <div class="game-card{" g3d-card" if is3d else ""}" id="game">{inner}</div>
  </div>
</section>'''
    return page(root=root, title=name, desc=f"{ch['name']} 公式サイトのミニゲーム「{name}」。{lead}",
                body=body, page_id="game-" + slug, ch=ch, canonical=f"{SITE_URL}fun/{slug}/", nav="fun",
                head_extra=G3D_HEAD if is3d else "", scripts=(["js/g3d.js"] if is3d else []) + (["module:js/city/main.js"] if slug == "city" else ["js/netroom.js", "module:js/machine/main.js"] if slug == "machine" else [f"js/{slug}.js"]))


def play_band(cards):
    """トップページの「カードであそぶ」帯"""
    n = sum(1 for c in cards if not c.get("hidden"))
    return f'''<section class="sec">
  <div class="wrap">
    <div class="play-band">
      <div>
        <p class="hero-kicker">PLAY</p>
        <h2>ガチャでカードを集めよう</h2>
        <p>動画のネタ場面やサムネが全 {n} 種類のカードに。動画のカードはガチャで出ます。動画を見たりミニゲームで遊ぶとコインがたまって、10連も引けます。</p>
        <div class="play-links">
          <a class="btn btn-primary" href="gacha/">ガチャを回す</a>
          <a class="btn btn-ghost" href="cards/">カード図鑑</a>
          <a class="btn btn-ghost" href="fun/">ミニゲーム</a>
        </div>
      </div>
      <a class="pb-cards" href="cards/" data-showcase aria-label="カード図鑑へ"></a>
    </div>
  </div>
</section>'''


def write(path, text):
    full = os.path.join(OUT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def main():
    data, vids = load()
    ch = dict(data["channel"])
    ch["_updated"] = data.get("updated")
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(SRC, OUT)
    open(os.path.join(OUT, ".nojekyll"), "w").close()

    cards = build_cards(vids, ch)
    write("index.html", build_home(data, vids, ch, cards))
    write("videos/index.html", build_list(vids, ch))
    for v in vids:
        write(f"v/{v['id']}/index.html", build_watch(v, vids, ch))
    write("404.html", build_404(ch))

    # あそび（カード・ガチャ・ゲーム）
    write("cards.json", json.dumps({"updated": data.get("updated"), "cards": cards}, ensure_ascii=False, separators=(",", ":")))
    write("cards/index.html", build_dex(cards, ch))
    write("gacha/index.html", build_gacha(cards, ch))
    write("market/index.html", build_market(cards, ch))
    write("fun/index.html", build_fun(cards, vids, ch))
    for slug, name, lead in GAMES:
        write(f"fun/{slug}/index.html", build_game(slug, name, lead, ch))
    version_modules("city")
    version_modules("machine")

    # サイトマップ（Google に全ページの場所と更新日を伝える）
    day = jst(data.get("updated")).strftime("%Y-%m-%d") if data.get("updated") else ""
    urls = [(SITE_URL, day), (SITE_URL + "videos/", day)] + [
        (f"{SITE_URL}v/{v['id']}/", jst(v["date"]).strftime("%Y-%m-%d") if v.get("date") else day) for v in vids] + [
        (SITE_URL + u, day) for u, _ in FUN_PAGES if u.strip('/').split('/')[-1] not in HIDDEN_GAMES]
    write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"<url><loc>{esc(u)}</loc>" + (f"<lastmod>{d}</lastmod>" if d else "") + "</url>\n" for u, d in urls)
          + "</urlset>\n")
    write("robots.txt", f"User-agent: *\nAllow: /\nSitemap: {SITE_URL}sitemap.xml\n")
    print(f"public/ に {len(vids)} 本分のページとカード {len(cards)} 種類を書き出しました（{SITE_URL}）")


if __name__ == "__main__":
    main()
