import json,struct,numpy as np
b=open('src/gouf.glb','rb').read(); n=struct.unpack('<I',b[12:16])[0]; J=json.loads(b[20:20+n]); B=b[28+n:]
def acc(i):
    a=J['accessors'][i]; v=J['bufferViews'][a['bufferView']]; t={5126:'f4',5125:'u4',5123:'u2',5121:'u1'}[a['componentType']]; c={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
    o=v.get('byteOffset',0)+a.get('byteOffset',0); s=np.dtype(t).itemsize*c; st=v.get('byteStride',0) or s
    return np.lib.stride_tricks.as_strided(np.frombuffer(B,'u1',(a['count']-1)*st+s,o),(a['count'],s),(st,1)).copy().view(t)
def loc(q):
    if 'matrix' in q: return np.array(q['matrix'],'f8').reshape(4,4).T
    m=np.eye(4); x,y,z,w=q.get('rotation',(0,0,0,1)); m[:3,:3]=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])@np.diag(q.get('scale',(1,1,1))); m[:3,3]=q.get('translation',(0,0,0)); return m
NO=J['nodes']; Wm=[None]*len(NO)
def go(i,p):
    Wm[i]=p@loc(NO[i])
    for c in NO[i].get('children',[]): go(c,Wm[i])
for r in J['scenes'][0]['nodes']: go(r,np.eye(4))
out=[];rep=[]; jn=[]
for i,q in enumerate(NO):
    if 'mesh' not in q: continue
    for p in J['meshes'][q['mesh']]['primitives']:
        a=p['attributes']; V=acc(a['POSITION']).astype('f8'); T=acc(p['indices']).ravel().astype(int).reshape(-1,3); UV=acc(a['TEXCOORD_0']) if 'TEXCOORD_0' in a else np.zeros((len(V),2)); h=np.c_[V,np.ones(len(V))]
        if 'skin' in q:
            s=J['skins'][q['skin']]; ib=acc(s['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype('f8'); M=np.array([Wm[j]@ib[k] for k,j in enumerate(s['joints'])]); jo=acc(a['JOINTS_0']).astype(int); w=acc(a['WEIGHTS_0']).astype('f8'); w/=w.sum(1,keepdims=True)+1e-12
            P=np.einsum('vj,vjab,vb->va',w,M[jo],h)[:,:3]; names=[NO[j]['name'] for j in s['joints']]; top=jo[np.arange(len(V)),w.argmax(1)]; tj=[names[x] for x in top]
        else: P=(Wm[i]@h.T).T[:,:3]; tj=['-']*len(V)
        mt=J['materials'][p['material']]['name'] if 'material' in p else 'none'
        from collections import Counter
        c=Counter(tj[x] for x in T[:,0]); rep.append((q.get('name'),mt,len(T),P.min(0).round(2),P.max(0).round(2),dict(c))); out.append((P,T,UV,mt,[tj[x] for x in T[:,0]]))
for r in rep: print(*r)
import pickle; pickle.dump(out,open('gouf_raw.pkl','wb'))
