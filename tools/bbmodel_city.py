"""Blockbench のメッシュモデル (.bbmodel) を GTA 用の軽い JSON とテクスチャに変換する。
使い方: python tools/bbmodel_city.py 入力.bbmodel 出力名 [光る骨の名前,...]   (src/js/city/assets/出力名.json/.png/_emit.png)
骨ごとに三角形をまとめ、頂点は骨の原点からの位置（Blockbench の単位のまま）。"""
import base64, io, json, math, os, sys
from PIL import Image

src, name = sys.argv[1], sys.argv[2]
out = os.path.join(os.path.dirname(__file__), '..', 'src', 'js', 'city', 'assets')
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

def walk(node, parent):
    g = groups[node['uuid']]
    bi = len(bones)
    bones.append({'n': g['name'], 'p': parent, 'o': [round(c, 4) for c in g['origin']], 'r': g.get('rotation', [0, 0, 0])})
    pos, uv = [], []
    for c in node['children']:
        if isinstance(c, str):
            e = elems[c]
            if 'vertices' not in e: continue  # ロケーターなど
            # 非表示のパーツは捨てる（サーベルの柄と刃は使うので残す）
            if not e.get('export', True) or (not e.get('visibility', True) and g['name'] not in KEEP_HIDDEN): continue
            V = {k: rotZYX(v, e.get('rotation', [0, 0, 0])) for k, v in e['vertices'].items()}
            o = e.get('origin', [0, 0, 0])
            V = {k: (v[0] + o[0] - g['origin'][0], v[1] + o[1] - g['origin'][1], v[2] + o[2] - g['origin'][2]) for k, v in V.items()}
            for f in e['faces'].values():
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
                    for k in t:
                        pos += [round(x, 3) for x in V[k]]
                        u = f['uv'].get(k, [0, 0])
                        uv += [round(u[0] / W, 5), round(1 - u[1] / H, 5)]
    if pos: geo.append({'b': bi, 'pos': pos, 'uv': uv, **({'glow': 1} if g['name'] in GLOW else {})})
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
