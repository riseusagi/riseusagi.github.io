"""F91（"F91 Gundam" by JUSTGAME, CC BY 4.0, Sketchfab 76de079c2d5e4c569884df89e6af63d1）の GLB を、
つながった部品ごとに骨へ割り当てて assets/f91.bin と f91_*.webp にする。 使い方: python tools/f91_city.py f91_gundam.glb"""
import sys, json, struct, io, os
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'js', 'city', 'assets')
b = open(sys.argv[1], 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); B = b[28 + n:]
CX, Z0, S = 0.073, -0.0307, 15.2 / 2.581

def acc(i):
    a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]; t = {5126: 'f4', 5125: 'u4', 5123: 'u2'}[a['componentType']]
    c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); s = np.dtype(t).itemsize * c; st = v.get('byteStride', 0) or s
    return np.array([np.frombuffer(B, t, c, o + k * st) for k in range(a['count'])])

# 骨: 名前 → (親, 関節の位置 [左右, 高さ, 前後] 元の寸法)。左 = +X
P = {'waist': ('root', (0, 1.66, -.33)), 'body': ('waist', (0, 1.70, -.33)), 'head': ('body', (0, 2.20, -.31))}
for s, k in (('L', 1), ('R', -1)):
    P['sk' + s] = ('waist', (.13 * k, 1.70, -.52)); P['side' + s] = ('waist', (.15 * k, 1.74, -.35))
    P['sh' + s] = ('body', (.30 * k, 2.13, -.31)); P['arm%s1' % s] = ('body', (.40 * k, 2.10, -.31))
    P['elbow' + s] = ('arm%s1' % s, (.467 * k, 1.81, -.30)); P['hand' + s] = ('elbow' + s, (.55 * k, 1.45, -.34))
    P['vsbr' + s] = ('body', (.225 * k, 2.17, -.07))
    P[s + 'leg'] = ('waist', (.145 * k, 1.585, -.365)); P[s + 'knee'] = (s + 'leg', (.262 * k, 1.07, -.34)); P['bone4' if s == 'L' else 'bone5'] = (s + 'knee', (.45 * k, .27, -.24))
    for i in range(3): P['fin%s%d' % (s, i)] = ('sh' + s, (.31 * k, 2.20 + .02 * i, -.31))
P['beamgun'] = ('handR', (-.55, 1.42, -.42))

def bone(mesh, c, lo, hi, nt):
    x, y, z = c[0] - CX, c[1], c[2]; ax = abs(x); s = 'L' if x > 0 else 'R'
    if mesh == 'Object_0':
        return 'handR' if (nt == 40 and lo[2] > 1.25) or nt in (18, 28, 26) else 'beamgun'
    if mesh == 'Object_1':
        if y > -.1 and z > .5 or (z > 2.1 and ax > .1): return 'vsbr' + s
        if ax > .4 and z > 1.2: return 'hand' + s
        if z < .4 and not (nt == 228): return 'bone4' if s == 'L' else 'bone5'
        return s + 'leg' if (nt == 72 or z > 1.5) else s + 'knee'
    if ax < .2 and y < -.2 and z > 2.19 and not (lo[2] < 2.2 and .08 < ax): return 'head'
    if z < 1.62 or (lo[2] < 1.62 and y > -.24): 
        if ax < .3:
            if nt == 28: return 'side' + s
            if nt == 34 or (nt == 10 and y < -.5 and ax > .1): return 'sk' + s
            return 'waist'
    if ax < .28: return 'body'
    if nt == 16 and lo[2] > 2.1: return 'fin%s%d' % (s, 0 if lo[2] < (2.18 if x > 0 else 2.15) else 1 if lo[2] < (2.2 if x > 0 else 2.18) else 2)
    if nt in (72, 6) or (nt == 10 and z > 1.9): return 'sh' + s
    if nt == 8: return 'body'
    if nt in (44, 56) or (nt == 10): return 'elbow' + s
    if nt == 12 and z < 1.6: return 'hand' + s
    return 'arm%s1' % s

geo, rep = {}, {}
for m in J['meshes']:
    for p in m['primitives']:
        a = p['attributes']; V = acc(a['POSITION']).astype('f8'); UV = acc(a['TEXCOORD_0']); N = acc(a['NORMAL']); I = acc(p['indices']).ravel().astype(int); T = I.reshape(-1, 3)
        tex = J['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
        u, inv = np.unique(np.round(V, 4), axis=0, return_inverse=True); inv = inv.ravel(); par = list(range(len(u)))
        def f(x):
            while par[x] != x: par[x] = par[par[x]]; x = par[x]
            return x
        for q in inv[T]: par[f(q[0])] = f(q[1]); par[f(q[1])] = f(q[2])
        r = np.array([f(x) for x in range(len(u))]); tr = r[inv[T[:, 0]]]
        for g in sorted(set(r)):
            pts = u[r == g]; lo, hi = pts.min(0), pts.max(0); nt = int((tr == g).sum())
            bn = bone(m['name'], (lo + hi) / 2, lo, hi, nt); geo.setdefault((bn, tex), []).append((V, UV, N, T[tr == g])); rep.setdefault(bn, []).append(nt)
for k in P: print(k, rep.get(k))
W = lambda q: (-(q[0]) * S, (q[1] - Z0) * S, q[2] * S)  # 前が -Z・足の裏が 0・m
head, blob = {'bones': [{'n': k, 'p': v[0], 'o': [round(x, 4) for x in W(v[1])]} for k, v in P.items()], 'geo': []}, b''
for (bn, tex), L in geo.items():
    o = np.array(W(P[bn][1])); vs, ix, mp = [], [], {}
    for V, UV, N, T in L:
        for i in T.ravel():
            v, t, nn = V[i], UV[i], N[i]
            q = (-(v[0] - CX) * S - o[0], (v[2] - Z0) * S - o[1], v[1] * S - o[2], -nn[0], nn[2], nn[1], t[0], t[1]); key = tuple(np.round(q, 5))
            if key not in mp: mp[key] = len(vs); vs.append(q)
            ix.append(mp[key])
    A = np.array(vs, 'f4').tobytes(); X = np.array(ix, 'u2'); X = X.tobytes() + b'\0' * (-len(X) * 2 % 4)
    head['geo'].append({'b': bn, 't': tex, 'v': len(vs), 'i': len(ix), 'o': len(blob)}); blob += A + X
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
open(os.path.join(OUT, 'f91.bin'), 'wb').write(struct.pack('<I', len(h)) + h + blob)
for k, i in enumerate(J['images']):
    v = J['bufferViews'][i['bufferView']]; o = v.get('byteOffset', 0)
    Image.open(io.BytesIO(B[o:o + v['byteLength']])).convert('RGB').save(os.path.join(OUT, 'f91_%d.webp' % k), quality=93, method=6)
