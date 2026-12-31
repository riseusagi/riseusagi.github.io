"""変えた所の画像だけ差し替える（段 0 のみ）。使い方: python patch.py <元画像のフォルダ> 0,1 13,-1 …（800m 四方の番号）"""
import glob, hashlib, os, re, sys
from PIL import Image
CITY = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'js', 'city')); OUT = os.path.join(CITY, 'assets', 'map')
for a in sys.argv[2:]:
    x, z = map(int, a.split(','))
    for n, c in (('d', 'm'), ('n', 'n')):
        p = os.path.join(OUT, n, '0', f'{x}_{z}.avif'); px = Image.open(p).size[0]; im = Image.open(os.path.join(sys.argv[1], f'a{c}_{x+100}_{z+100}.jpg')).convert('RGB')
        (im if px == 640 else im.resize((px, px), Image.LANCZOS)).save(p, quality=56 if px == 640 else 38, speed=6)
h = hashlib.md5()
for f in sorted(glob.glob(os.path.join(OUT, '*', '*', '*.avif'))): h.update(open(f, 'rb').read())
f = os.path.join(CITY, 'aerialidx.js'); b = open(f, encoding='utf-8', newline='').read()
open(f, 'w', encoding='utf-8', newline='').write(re.sub(r"MAP_V = '\w+'", f"MAP_V = '{h.hexdigest()[:8]}'", b))
