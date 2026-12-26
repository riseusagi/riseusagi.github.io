import numpy as np
TOP={}
def load(k):
    d=np.load(k+'.npz'); V=d['V'].astype('f8'); N=d['N'].astype('f8'); U=d['U']; M=d['M']; O=d['O']
    if k=='fau':
        V[...,:2]*=-1; N[...,:2]*=-1
    V=np.stack([-V[...,0],V[...,2],V[...,1]],-1); N=np.stack([-N[...,0],N[...,2],N[...,1]],-1)  # 前 -Z・上 Y・左 -X
    return V,N,U,M,O,[str(x) for x in d['mats']],[str(x) for x in d['objs']]
def comps(V,q=None):
    n=len(V); P=V.reshape(-1,3); s=(P.max(0)-P.min(0)).max()*2e-5
    _,inv=np.unique(np.round(P/s).astype('i8'),axis=0,return_inverse=True); T=inv.reshape(-1,3)
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    m=T.max()+1; a=np.concatenate([T[:,0],T[:,1]]);b=np.concatenate([T[:,1],T[:,2]])
    _,l=connected_components(coo_matrix((np.ones(len(a)),(a,b)),(m,m)),False); return l[T[:,0]]
