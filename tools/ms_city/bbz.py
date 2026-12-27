# Blockbench のモデル（.bbmodel、メッシュ）を読む道具。骨の行列・三角形・なめらかな法線
import json,numpy as np
def rot(r):
    x,y,z=np.radians(np.asarray(r,float)); cx,sx,cy,sy,cz,sz=np.cos(x),np.sin(x),np.cos(y),np.sin(y),np.cos(z),np.sin(z)
    return np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])@np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])@np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]])
def order4(v,P): # 四角形の点の並びを直す（Blockbench の getSortedVertices と同じ）
    def test(b1,b2,top,ck):
        d=P[b2]-P[b1]; n=P[top]-P[b2]; n=n-d*(n@d)/(d@d+1e-12); return (P[ck]-P[b2])@n<0
    if test(v[1],v[2],v[0],v[3]): return [v[2],v[0],v[1],v[3]]
    if test(v[0],v[1],v[2],v[3]): return [v[0],v[2],v[1],v[3]]
    return v
class BB:
    def __init__(s,p):
        J=s.J=json.load(open(p,encoding='utf-8')); E={e['uuid']:e for e in J['elements']}; H={g['uuid']:g for g in J.get('groups',[])}; s.g=[];s.hidden=[]
        def walk(n,pa):
            g={**n,**H.get(n['uuid'],{})}; nm=g['name']; s.g.append(dict(n=nm,p=pa,o=np.array(g['origin'],float),r=np.array(g.get('rotation',[0,0,0]),float),e=[E[c] for c in n['children'] if isinstance(c,str) and c in E]))
            if g.get('visibility') is False: s.hidden.append(nm)
            for c in n['children']:
                if not isinstance(c,str): walk(c,nm)
        for n in J['outliner']: walk(n,None)
        s.by={g['n']:g for g in s.g}; assert len(s.by)==len(s.g)
        s.anc={}
        for g in s.g: s.anc[g['n']]=[g['n']]+(s.anc[g['p']] if g['p'] else [])
    def world(s,A): # A: 骨 → (回転, 位置)
        W={}
        for g in s.g:
            r,t=A.get(g['n'],((0,0,0),(0,0,0))); M=np.eye(4); M[:3,:3]=rot(g['r']+np.asarray(r,float)); M[:3,3]=g['o']-(s.by[g['p']]['o'] if g['p'] else 0)+np.asarray(t,float); W[g['n']]=W[g['p']]@M if g['p'] else M
        return W
    def mesh(s,name,size=1920,ang=32): # 三角形（骨の中心からの座標）・法線・UV
        P=[];U=[]; g=s.by[name]
        for e in g['e']:
            R=rot(e.get('rotation',[0,0,0])); V={k:R@np.array(v,float)+np.array(e['origin'],float)-g['o'] for k,v in e['vertices'].items()}
            for f in e['faces'].values():
                v=f['vertices']
                if len(v)<3: continue
                if len(v)==4: v=order4(v,V)
                for t in ([0,1,2],[0,2,3])[:len(v)-2]: P.append([V[v[i]] for i in t]); U.append([np.array(f['uv'][v[i]],float)/size for i in t])
        if not P: return None
        P=np.array(P);U=np.array(U); n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); a=np.linalg.norm(n,axis=1); ok=a>1e-7; P,U,n,a=P[ok],U[ok],n[ok],a[ok]; f=n/a[:,None]
        _,ix=np.unique(P.reshape(-1,3).round(3),axis=0,return_inverse=True); ix=ix.reshape(-1,3); N=np.empty_like(P); at={}
        for i,t in enumerate(ix):
            for q in t: at.setdefault(q,[]).append(i)
        c=np.cos(np.radians(ang))
        for i,t in enumerate(ix):
            for k,q in enumerate(t): L=np.array(at[q]); L=L[f[L]@f[i]>c]; m=n[L].sum(0); N[i,k]=m/(np.linalg.norm(m)+1e-12)
        return P,N,U
