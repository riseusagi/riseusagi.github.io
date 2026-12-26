exec(open('gouf_a.py').read().split('out=[];rep=[]')[0])
names=[NO[j]['name'] for j in J['skins'][0]['joints']]; D={}; mats=[m['name'] for m in J['materials']]; labs=[]
for q in NO:
    if 'mesh' not in q or 'skin' not in q: continue
    for p in J['meshes'][q['mesh']]['primitives']:
        a=p['attributes']; V=acc(a['POSITION']).astype('f8'); T=acc(p['indices']).ravel().astype(int).reshape(-1,3); UV=acc(a['TEXCOORD_0']).astype('f8') if 'TEXCOORD_0' in a else np.zeros((len(V),2))
        jo=acc(a['JOINTS_0']).astype(int); w=acc(a['WEIGHTS_0']); t=jo[np.arange(len(V)),w.argmax(1)]
        m=np.abs(V).max(); s=1 if m<5 else -58.45 if m<200 else -4987. if m>5000 else -1417.
        V=V/s
        if s<0: T=T[:,::-1]
        UV=np.c_[UV[:,0],1-UV[:,1]]; tj=t[T[:,0]]
        for j in np.unique(tj):
            labs.append(names[j]); i=len(labs)-1; D['V%d'%i]=V[T[tj==j]]; D['U%d'%i]=UV[T[tj==j]]; D['m%d'%i]=p['material']
np.savez('gouf_in.npz',labs=np.array(labs),mats=np.array(mats),**D); print(len(labs))
