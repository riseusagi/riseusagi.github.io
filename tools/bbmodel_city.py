"""Blockbench のメッシュモデル (.bbmodel) を GTA 用の軽い JSON とテクスチャに変換する。
使い方: python tools/bbmodel_city.py 入力.bbmodel 出力名 [光る骨の名前,...]   (src/js/city/assets/出力名.json/.png/_emit.png)
骨ごとに三角形をまとめ、頂点は骨の原点からの位置（Blockbench の単位のまま）。
法線（nrm）は Blockbench のスムースシェードと同じ: 1 つのメッシュの中で頂点を共有する面どうしはなめらかにつなぎ、
頂点を分けた面（別のクラスター）は角が立つ。Blockbench のメッシュの shading 設定（flat/smooth）は見ない
（なめらかにするかどうかは頂点のつなぎ方で決める）。"""
import base64, io, json, math, os, sys
from PIL import Image

src, name = sys.argv[1], sys.argv[2]
out = os.environ.get('CITY_OUT') or os.path.join(os.path.dirname(__file__), '..', 'src', 'js', 'city', 'assets')
d = json.load(open(src, encoding='utf-8'))
W, H = d['resolution']['width'], d['resolution']['height']
groups = {g['uuid']: g for g in d['groups']}
elems = {e['uuid']: e for e in d['elements']}

def rotZYX(v, r):
    x, y, z = v
    ax, ay, az = (math.radians(a) for a in r)
    # Rx
    y, z = y * math.cos(ax) - z * math.sin(ax), y * math.sin(ax) + z * math.cos(ax)
    # Ry
    x, z = x * math.cos(ay) + z * math.sin(ay), -x * math.sin(ay) + z * math.cos(ay)
    # Rz
    x, y = x * math.cos(az) - y * math.sin(az), x * math.sin(az) + y * math.cos(az)
    return (x, y, z)

bones, geo = [], []
KEEP_HIDDEN = {'saber', 'beam'}   # ふだんは隠し、使うときに出す
GLOW = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else {'beam'}  # 光る（ビームの刃・モノアイ）
def dist(a, b): return math.dist(a, b)
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def unit(a):
    l = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) or 1
    return (a[0] / l, a[1] / l, a[2] / l)

def walk(node, parent):
    g = groups[node['uuid']]
    bi = len(bones)
    bones.append({'n': g['name'], 'p': parent, 'o': [round(c, 4) for c in g['origin']], 'r': g.get('rotation', [0, 0, 0])})
    pos, uv, nrm = [], [], []
    for c in node['children']:
        if isinstance(c, str):
            e = elems[c]
            if 'vertices' not in e: continue  # ロケーターなど
            # 非表示のパーツは捨てる（サーベルの柄と刃は使うので残す）
            if not e.get('export', True) or (not e.get('visibility', True) and g['name'] not in KEEP_HIDDEN): continue
            V = {k: rotZYX(v, e.get('rotation', [0, 0, 0])) for k, v in e['vertices'].items()}
            o = e.get('origin', [0, 0, 0])
            V = {k: (v[0] + o[0] - g['origin'][0], v[1] + o[1] - g['origin'][1], v[2] + o[2] - g['origin'][2]) for k, v in V.items()}
            # 頂点ごとの法線: その頂点を使う面の向き（単位ベクトル）の和
            flat = False  # shading 設定は見ない（頂点のつながりで決める）
            acc = {k: (0.0, 0.0, 0.0) for k in V}
            fnorm = {}
            for fk, f in e['faces'].items():
                ks = f['vertices']
                if len(ks) < 3: continue
                n = (0.0, 0.0, 0.0)
                for i in range(1, len(ks) - 1):
                    c = cross(sub(V[ks[i]], V[ks[0]]), sub(V[ks[i + 1]], V[ks[0]])); n = (n[0] + c[0], n[1] + c[1], n[2] + c[2])
                n = unit(n); fnorm[fk] = n  # Blockbench と同じ: 面の大きさによらず、向きをそのまま平均する
                for k in ks: a = acc[k]; acc[k] = (a[0] + n[0], a[1] + n[1], a[2] + n[2])
            for fk, f in e['faces'].items():
                ks = f['vertices']
                if len(ks) < 3: continue
                if len(ks) == 4:
                    # 自己交差しない並び（周の長さがいちばん短い）を選ぶ
                    best = None
                    for order in ((0, 1, 2, 3), (0, 1, 3, 2), (0, 2, 1, 3)):
                        q = [V[ks[i]] for i in order]
                        per = sum(dist(q[i], q[(i + 1) % 4]) for i in range(4))
                        if best is None or per < best[0]: best = (per, [ks[i] for i in order])
                    ks = best[1]
                    tris = [(ks[0], ks[1], ks[2]), (ks[0], ks[2], ks[3])]
                else:
                    tris = [tuple(ks)]
                for t in tris:
                    # 三角形の向きに法線の表裏を合わせる（両面描画で裏から見たとき反転されるので）
                    tn = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]]))
                    vn = [unit(fnorm[fk]) if flat else unit(acc[k]) for k in t]
                    sg = -1 if sum(tn[i] * (vn[0][i] + vn[1][i] + vn[2][i]) for i in range(3)) < 0 else 1
                    for n in vn: nrm += [round(c * sg, 4) for c in n]
                    for k in t:
                        pos += [round(x, 3) for x in V[k]]
                        u = f['uv'].get(k, [0, 0])
                        uv += [round(u[0] / W, 5), round(1 - u[1] / H, 5)]
    if pos: geo.append({'b': bi, 'pos': pos, 'uv': uv, 'nrm': nrm, **({'glow': 1} if g['name'] in GLOW else {})})
    for c in node['children']:
        if not isinstance(c, str): walk(c, bi)

for n in d['outliner']:
    if not isinstance(n, str): walk(n, -1)

json.dump({'bones': bones, 'geo': geo}, open(os.path.join(out, name + '.json'), 'w'), separators=(',', ':'))
tex = d['textures']
def img(t): return Image.open(io.BytesIO(base64.b64decode(t['source'].split(',', 1)[1]))).convert('RGBA')
alb = img(tex[0]); alb.save(os.path.join(out, name + '.png'))
if len(tex) > 1:
    mer = img(tex[1]).resize(alb.size)
    em = Image.new('RGB', alb.size)
    A, M = alb.load(), mer.load()
    P = em.load()
    for y in range(alb.size[1]):
        for x in range(alb.size[0]):
            e = M[x, y][1] / 255
            P[x, y] = tuple(int(c * e) for c in A[x, y][:3])
    em.save(os.path.join(out, name + '_emit.png'))
print(len(bones), 'bones', sum(len(g['pos']) // 9 for g in geo), 'tris')
