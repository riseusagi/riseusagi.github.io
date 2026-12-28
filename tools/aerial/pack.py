"""元画像（am_=昼 an_=夜）を地図用の avif に縮めて src/js/city/assets/map/ へ。使い方: python pack.py <元画像のフォルダ>"""
import base64, glob, hashlib, os, re, shutil, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
RAW = sys.argv[1] if len(sys.argv) > 1 else ''
CITY = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'js', 'city'))
OUT = os.path.join(CITY, 'assets', 'map')
Q = {'d': 38, 'n': 38}

def mean(im): return im.resize((1, 1), Image.BOX).getpixel((0, 0))
def flat(im, sea):  # 沖の海だけの画像か
    return all(abs(lo - s) < 14 and abs(hi - s) < 14 for (lo, hi), s in zip(im.resize((80, 80), Image.BOX).getextrema(), sea))

def one(a):
    x, z, sea = a
    ims = {n: Image.open(os.path.join(RAW, f'a{c}_{x+100}_{z+100}.jpg')).convert('RGB') for n, c in (('d', 'm'), ('n', 'n'))}
    small = {n: im.resize((160, 160), Image.LANCZOS) for n, im in ims.items()}
    if flat(ims['d'], sea['d']): return x, z, None, 0
    # 街灯が多い = 街。街は細かく、田園と山は粗く（通信量とリポジトリを小さく）
    h = ims['n'].resize((160, 160), Image.BOX).convert('L').histogram(); city = sum(h[120:]) > 160 * 160 * 0.004
    px = 640 if max(abs(x + .5), abs(z + .5)) < 6 else 512 if city else 320
    tot = 0
    for n, im in ims.items():
        p = os.path.join(OUT, n, '0', f'{x}_{z}.avif'); (im if px == 640 else im.resize((px, px), Image.LANCZOS)).save(p, quality=Q[n] + (18 if px == 640 else 0), speed=6); tot += os.path.getsize(p)
    return x, z, {n: s.tobytes() for n, s in small.items()}, tot

def main():
    L = []
    for f in glob.glob(os.path.join(RAW, 'an_*.jpg')):
        m = re.match(r'an_(\d+)_(\d+)', os.path.basename(f)); L.append((int(m[1]) - 100, int(m[2]) - 100))
    sea = {n: mean(Image.open(os.path.join(RAW, f'a{c}_{SEA_AT[0]+100}_{SEA_AT[1]+100}.jpg')).convert('RGB').crop(SEA_BOX)) for n, c in (('d', 'm'), ('n', 'n'))} if SEA_AT else None
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    for n in 'dn':
        for l in range(4): os.makedirs(os.path.join(OUT, n, str(l)))
    lv = [set() for _ in range(4)]; tot = [0] * 4
    big = {n: Image.new('RGB', (96 * 160, 96 * 160), sea[n]) for n in 'dn'}  # 段 1 の細かさの全体図（5m/px、76.8km 四方）
    with ProcessPoolExecutor(8) as ex:
        for x, z, s, b in ex.map(one, [(x, z, sea) for x, z in L], chunksize=16):
            if s is None: continue
            lv[0].add((x, z)); tot[0] += b
            for n in 'dn': big[n].paste(Image.frombytes('RGB', (160, 160), s[n]), ((x + 48) * 160, (z + 48) * 160))
    for n in 'dn':
        for l, k in ((1, 4), (2, 16)):
            N = 96 // k; im = big[n] if l == 1 else big[n].resize((96 * 40, 96 * 40), Image.LANCZOS)
            for z in range(N):
                for x in range(N):
                    X, Z = x - N // 2, z - N // 2
                    if not any((X * k + i, Z * k + j) in lv[0] for i in range(k) for j in range(k)): continue
                    p = os.path.join(OUT, n, str(l), f'{X}_{Z}.avif'); im.crop((x * 640, z * 640, x * 640 + 640, z * 640 + 640)).save(p, quality=Q[n] + 4, speed=6); lv[l].add((X, Z)); tot[l] += os.path.getsize(p)
        p = os.path.join(OUT, n, '3', '0_0.avif'); big[n].resize((960, 960), Image.LANCZOS).save(p, quality=60, speed=6); tot[3] += os.path.getsize(p)
    lv[3].add((0, 0)); T = []; h = hashlib.md5()
    for l in range(4):
        xs = [a for a, _ in lv[l]]; zs = [b for _, b in lv[l]]; x0, z0, w, hh = min(xs), min(zs), max(xs) - min(xs) + 1, max(zs) - min(zs) + 1
        b = bytearray((w * hh + 7) // 8)
        for x, z in lv[l]: i = (z - z0) * w + x - x0; b[i >> 3] |= 1 << (i & 7)
        T.append(f"  {{ x0: {x0}, z0: {z0}, w: {w}, h: {hh}, bits: '{base64.b64encode(bytes(b)).decode()}' }},")
    for f in sorted(glob.glob(os.path.join(OUT, '*', '*', '*.avif'))): h.update(open(f, 'rb').read())
    css = lambda c: '#%02x%02x%02x' % tuple(c)
    open(os.path.join(CITY, 'aerialidx.js'), 'w', encoding='utf-8', newline='\n').write(
        f"// tools/aerial/pack.py が書き出す。地図の画像がある所の一覧（手で直さない）\nexport const MAP_V = '{h.hexdigest()[:8]}';\nexport const SEA = {{ d: '{css(sea['d'])}', n: '{css(sea['n'])}' }};\nexport const TILES = [\n" + '\n'.join(T) + '\n];\n')
    print([len(s) for s in lv], [t // 1024 for t in tot], 'KB', sea)

SEA_AT, SEA_BOX = None, None
if __name__ == '__main__':
    # 沖の色: いちばん南の行の元画像から、いちばん平らな所を使う
    best = None
    for f in sorted(glob.glob(os.path.join(RAW, 'am_*.jpg')))[::7]:
        im = Image.open(f).convert('RGB').resize((80, 80), Image.BOX); d = max(hi - lo for lo, hi in im.getextrema()); m = mean(im)
        if m[2] > m[0] + 40 and (best is None or (d, sum(m)) < best[0]): best = ((d, sum(m)), f)
    m = re.match(r'am_(\d+)_(\d+)', os.path.basename(best[1])); SEA_AT, SEA_BOX = (int(m[1]) - 100, int(m[2]) - 100), (0, 0, 640, 640); print('sea', SEA_AT, best[0])
    main()
