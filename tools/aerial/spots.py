"""小さな物（庭のプールなど）を変えた所だけ、今の地図の画像へ切り貼りする。使い方: python spots.py <元画像のフォルダ> <場所の json> [試す区画の番号 …]
json: {"区画x,z": [[x0, z0, x1, z1, 街区x, 街区z], …]}（座標は m）。元画像は shoot.js の tile(x, z, 1.25, 街区の Set) で撮る。段 0 と段 1 を直す"""
import glob, hashlib, json, math, os, re, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageDraw, ImageFilter
CITY = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'js', 'city')); OUT = os.path.join(CITY, 'assets', 'map')
RAW, S, PAD = sys.argv[1] if len(sys.argv) > 1 else '', 800, 3.5  # PAD: まわりの石だたみと縁のぶん（m）

def paste(im, src, rects, mpp, soft):  # rects: 画像の左上からの m
    k = 4; m = Image.new('L', (im.size[0], im.size[1]), 0); d = ImageDraw.Draw(m)
    for a, b, c, e in rects: d.rectangle([math.floor(a / mpp), math.floor(b / mpp), math.ceil(c / mpp) - 1, math.ceil(e / mpp) - 1], fill=255)
    if soft: m = m.filter(ImageFilter.GaussianBlur(0.5))
    im.paste(src, (0, 0), m); return im

def rel(L, x, z): return [(p[0] - x * S - PAD, p[1] - z * S - PAD, p[2] - x * S + PAD, p[3] - z * S + PAD) for p in L]

def raw(c, x, z): return Image.open(os.path.join(RAW, f'a{c}_{x+100}_{z+100}.jpg')).convert('RGB')

def near(a):  # 段 0
    k, L, out = a; x, z = map(int, k.split(',')); R = rel(L, x, z)
    for n, c in (('d', 'm'), ('n', 'n')):
        p = os.path.join(OUT, n, '0', f'{x}_{z}.avif'); im = Image.open(p).convert('RGB'); px = im.size[0]; s = raw(c, x, z)
        q = os.path.join(out or OUT, n, '0', f'{x}_{z}.avif'); os.makedirs(os.path.dirname(q), exist_ok=True)
        paste(im, s if px == 640 else s.resize((px, px), Image.LANCZOS), R, S / px, True).save(q, quality=68 if px == 640 else 60, speed=6)

def far(a):  # 段 1（1 枚 = 4 × 4 区画、5m/px）
    (X, Z), T = a
    for n, c in (('d', 'm'), ('n', 'n')):
        p = os.path.join(OUT, n, '1', f'{X}_{Z}.avif'); im = Image.open(p).convert('RGB')
        for (x, z), L in T:
            at = ((x - X * 4) * 160, (z - Z * 4) * 160); b = im.crop((*at, at[0] + 160, at[1] + 160)); im.paste(paste(b, raw(c, x, z).resize((160, 160), Image.LANCZOS), rel(L, x, z), 5, False), at)
        im.save(p, quality=60, speed=6)

if __name__ == '__main__':
    D = json.load(open(sys.argv[2])); keys = [a for a in sys.argv[3:] if a != '--']
    if keys: [near((k, D[k], os.path.join(RAW, 'spots_test'))) for k in keys]; sys.exit()  # 番号を渡すと、試しに別の場所へ書き出すだけ
    G = {}
    for k, L in D.items(): x, z = map(int, k.split(',')); G.setdefault((x // 4, z // 4), []).append(((x, z), L))
    with ProcessPoolExecutor(6) as ex: list(ex.map(near, [(k, L, None) for k, L in D.items()], chunksize=8)); list(ex.map(far, G.items()))
    h = hashlib.md5()
    for f in sorted(glob.glob(os.path.join(OUT, '*', '*', '*.avif'))): h.update(open(f, 'rb').read())
    f = os.path.join(CITY, 'aerialidx.js'); b = open(f, encoding='utf-8', newline='').read()
    open(f, 'w', encoding='utf-8', newline='').write(re.sub(r"MAP_V = '\w+'", f"MAP_V = '{h.hexdigest()[:8]}'", b)); print(len(D), len(G))
