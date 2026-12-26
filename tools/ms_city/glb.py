import struct,json,numpy as np
class G:
    def __init__(s,p):
        b=open(p,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; s.j=json.loads(b[20:20+n]); s.b=b[28+n:]; j=s.j; s.N=j['nodes']; s.par={c:i for i,x in enumerate(s.N) for c in x.get('children',[])}
        order=[];st=list(j['scenes'][0]['nodes'])
        while st: i=st.pop(); order.append(i); st+=s.N[i].get('children',[])
        s.order=order
    def acc(s,i):
        a=s.j['accessors'][i]; v=s.j['bufferViews'][a['bufferView']]; t={5126:'f4',5123:'u2',5125:'u4',5121:'u1'}[a['componentType']]; k={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        o=v.get('byteOffset',0)+a.get('byteOffset',0); sz=np.dtype(t).itemsize*k; st=v.get('byteStride') or sz
        r=np.ndarray((a['count'],k),t,s.b,o,(st,np.dtype(t).itemsize)); return np.array(r)
    def loc(s,i,A=None):
        x=s.N[i]
        if 'matrix' in x and not(A and i in A): return np.array(x['matrix']).reshape(4,4).T
        a=(A or {}).get(i,{}); t=a.get('translation',x.get('translation',[0,0,0])); q=a.get('rotation',x.get('rotation',[0,0,0,1])); c=a.get('scale',x.get('scale',[1,1,1]))
        X,Y,Z,W=q; R=np.array([[1-2*(Y*Y+Z*Z),2*(X*Y-Z*W),2*(X*Z+Y*W)],[2*(X*Y+Z*W),1-2*(X*X+Z*Z),2*(Y*Z-X*W)],[2*(X*Z-Y*W),2*(Y*Z+X*W),1-2*(X*X+Y*Y)]])
        M=np.eye(4); M[:3,:3]=R*np.array(c); M[:3,3]=t; return M
    def world(s,A=None):
        W={}
        for i in s.order:
            L=s.loc(i,A); W[i]=W[s.par[i]]@L if i in s.par else L
        return W
    def pose(s,k,t):
        a=s.j['animations'][k]; R={}
        for c in a['channels']:
            sm=a['samplers'][c['sampler']]; T=s.acc(sm['input'])[:,0]; V=s.acc(sm['output']); i=min(max(np.searchsorted(T,t,'right')-1,0),len(T)-1); j=min(i+1,len(T)-1); f=0 if j==i else min(1,max(0,(t-T[i])/(T[j]-T[i])))
            a0,b0=V[i],V[j]
            if c['target']['path']=='rotation' and a0@b0<0: b0=-b0
            v=a0*(1-f)+b0*f
            if c['target']['path']=='rotation': v=v/np.linalg.norm(v)
            R.setdefault(c['target']['node'],{})[c['target']['path']]=v
        return R
    def tris(s,W):
        out=[];o=[];uv=[]
        for i in s.order:
            m=s.N[i].get('mesh')
            if m is None: continue
            for p in s.j['meshes'][m]['primitives']:
                P=s.acc(p['attributes']['POSITION']); I=s.acc(p['indices'])[:,0]; Q=(W[i]@np.c_[P,np.ones(len(P))].T).T[:,:3]; out.append(Q[I].reshape(-1,3,3)); o.append(np.full(len(I)//3,i)); uv.append(s.acc(p['attributes']['TEXCOORD_0'])[I].reshape(-1,3,2))
        return np.concatenate(out),np.concatenate(o),np.concatenate(uv)
    def image(s):
        im=s.j['images'][0]; v=s.j['bufferViews'][im['bufferView']]; o=v.get('byteOffset',0); return s.b[o:o+v['byteLength']]
