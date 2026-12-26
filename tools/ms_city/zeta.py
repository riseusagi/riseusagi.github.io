# Ζガンダム（GLB・変形アニメ入り）→ ms_zeta.bin / ms_zeta.webp。使い方: python zeta.py zeta.glb 出力フォルダ
# 立ち姿（骨ごと）と、変形で一緒に動く部品のまとまり（c）ごとの動き（位置 3 ＋ 向き 4、T コマ）を書き出す
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv)>3: sys.path.insert(1,sys.argv[3])
from glb import *
import io
from PIL import Image
g=G(sys.argv[1]); OUT=sys.argv[2]; nm=lambda i:g.N[i].get('name','')
T0,T1,T=4.95,8.5,40; TS=np.linspace(T0,T1,T); W=[g.world(g.pose(0,t)) for t in TS]; B=W[0]
def chain(i):
    r=[]; i=g.par[i]
    while i in g.par:
        if nm(i).split('_')[-1].isdigit(): r.append(nm(i))
        i=g.par[i]
    return r
def std(ch):
    for n in ch: # 近い骨から
        s='L' if n[0]=='L' else 'R'
        if 'HML' in n: return 'hml'
        if n in('Waist_Unit.003_077','Waist_Unit.004_078','Waist_Unit.005_079','Waist_Unit.006_00'): return 'shield'
        if 'Waist_Unit.0' in n and n.split('_')[-1] in('0108','0109','0110','0111','0112'): return 'gun'
        if 'Head_Unit' in n: return 'head'
        a=n.split('_')[1]+'_'+n.split('_')[2] if n[1]=='_' else ''
        if a=='Arm_Unit' or a.startswith('Arm_Unit.00') and a[-1] in '12' or a.startswith('Body_Unit.003') : return 'arm'+s+'1'
        if a.startswith('Arm_Unit'): return 'elbow'+s
        if a in('Leg_Unit.004','Leg_Unit.005','Leg_Unit.006'): return 'bone4' if s=='L' else 'bone5'
        if a=='Leg_Unit.003' or a=='Waist_Unit.009': return s+'knee'
        if a.startswith('Leg_Unit') or a in('Waist_Unit.005','Waist_Unit.010','Waist_Unit.011'): return s+'leg'
        if 'Wing' in n or 'Tail' in n or 'Body_Unit' in n: return 'body'
        if 'Waist_Unit' in n: return 'waist'
    return 'waist'
def thin(P,I,c): # 見えにくい細かい部品（ばね・筒）を格子でまとめて軽くする
    k=np.round(P/c).astype(int); _,f,v=np.unique(k,axis=0,return_index=True,return_inverse=True); v=v.ravel(); t=v[I.reshape(-1,3)]; ok=(t[:,0]!=t[:,1])&(t[:,1]!=t[:,2])&(t[:,0]!=t[:,2]); I=I.reshape(-1,3)[ok]; t=np.sort(t[ok],1); _,u=np.unique(t,axis=0,return_index=True); return f[v[I[u]]]
top,sole=1.815,min((B[i]@np.array([0,0,0,1]))[1]*0-.021 for i in [g.order[0]]); H=19.85; Z=H/(top-sole); F=np.diag([-1,1,-1,1.]); K=np.diag([Z,Z,Z,1.]); K[1,3]=-sole*Z; K=K@F
ms=[i for i in g.order if g.N[i].get('mesh') is not None]; PR=[];D=[];LB=[]
for i in ms:
    LB.append(std(chain(i))); D.append(np.array([K@w[i]@np.linalg.inv(B[i])@np.linalg.inv(K) for w in W])); q=[]
    for p in g.j['meshes'][g.N[i]['mesh']]['primitives']:
        P,N,U,I=g.acc(p['attributes']['POSITION']),g.acc(p['attributes']['NORMAL']),g.acc(p['attributes']['TEXCOORD_0']),g.acc(p['indices'])[:,0]
        P=(B[i][:3,:3]@P.T).T+B[i][:3,3]; R=B[i][:3,:3]; N=(np.linalg.inv(R).T@N.T).T; N/=np.linalg.norm(N,axis=1)[:,None]+1e-9
        if len(I)>30000: I=thin(P,I,.0075 if 'Leg' in nm(i) else .006).reshape(-1)
        P=(K[:3,:3]@P.T).T+K[:3,3]; N=(F[:3,:3]@N.T).T; q.append((P[I],N[I],U[I]))
    PR.append([np.concatenate(x) for x in zip(*q)])
j=lambda n:(K@B[[i for i in g.order if nm(i)==n][0]])[:3,3]
P={'waist':('root',j('Waist_Unit_06')),'body':('waist',j('Main_Body_Unit_043')),'head':('body',j('Head_Unit_047'))}
for s in 'LR':
    f='bone4' if s=='L' else 'bone5'
    P|={f'arm{s}1':('body',j(f'{s}_Arm_Unit_'+('058' if s=='L' else '093'))),f'elbow{s}':(f'arm{s}1',j(f'{s}_Arm_Unit.003_'+('059' if s=='L' else '094'))),f'hand{s}':(f'elbow{s}',j(f'{s}_Arm_Unit.009_'+('064' if s=='L' else '01'))),
        f'{s}leg':('waist',j(f'{s}_Leg_Unit.001_'+('017' if s=='L' else '033'))),f'{s}knee':(f'{s}leg',j(f'{s}_Leg_Unit.003_'+('019' if s=='L' else '035'))),f:(f'{s}knee',j(f'{s}_Leg_Unit.005_'+('020' if s=='L' else '036')))}
P|={'gun':('handR',P['handR'][1]),'shield':('elbowL',j('Waist_Unit.003_077')),'hml':('elbowL',j('L_HML02_085'))}
cl=[];lab=[]
for a,d in enumerate(D):
    for k,(b,e) in enumerate(cl):
        if b==LB[a] and np.abs(e-d).max()<.05: lab.append(k);break
    else: lab.append(len(cl)); cl.append((LB[a],d))
def quat(R):
    t=np.trace(R); 
    if t>0: s=np.sqrt(t+1)*2; q=[(R[2,1]-R[1,2])/s,(R[0,2]-R[2,0])/s,(R[1,0]-R[0,1])/s,s/4]
    else:
        i=int(np.argmax(np.diag(R))); a,b=(i+1)%3,(i+2)%3; s=np.sqrt(max(1e-12,1+R[i,i]-R[a,a]-R[b,b]))*2; q=[0]*4; q[i]=s/4; q[3]=(R[b,a]-R[a,b])/s; q[a]=(R[a,i]+R[i,a])/s; q[b]=(R[b,i]+R[i,b])/s
    return np.array(q)
blob=b'';geo=[];tr=[];tot=0
def add(b):
    global blob; o=len(blob); blob+=b+b'\0'*(-len(b)%4); return o
order=[]
while len(order)<len(P): order+=[b for b in P if b not in order and (P[b][0]=='root' or P[b][0] in order)]
for k,(b,d) in enumerate(cl):
    q=[np.concatenate(x) for x in zip(*[PR[a] for a in range(len(ms)) if lab[a]==k])]; o=P[b][1]; V,N,U=q[0]-o,q[1],q[2]
    lo,hi=V.min(0),V.max(0); e=(hi-lo).max()+1e-6
    A=np.concatenate([np.round((V-lo)/e*65535),np.round(N*127)+127,np.round((U%1.0001)*65535)],1).clip(0,65535).astype('u2'); u,ix=np.unique(A,axis=0,return_inverse=True); ix=ix.ravel(); assert len(u)<65536
    # トラック: 骨の中の座標で
    Q=[];M=np.eye(4);M[:3,3]=o;Mi=np.linalg.inv(M);pq=None
    for m in d:
        m=Mi@m@M; r=quat(m[:3,:3]); r/=np.linalg.norm(r)
        if pq is not None and r@pq<0:r=-r
        pq=r; Q+=[*m[:3,3],*r]
    geo.append(dict(b=b,v=len(u),i=len(ix),lo=[round(float(x),4) for x in lo],e=round(float(e),5),p=add(u[:,:3].tobytes()),n=add(u[:,3:6].astype('u1').tobytes()),u=add(u[:,6:].tobytes()),x=add(ix.astype('u2').tobytes()),k=add(np.array(Q,'f4').tobytes()))); tot+=len(ix)//3
hd=json.dumps(dict(h=H,T=T,bones=[dict(n=b,p=P[b][0],o=[round(float(x),4) for x in P[b][1]]) for b in order],parts=geo),separators=(',',':')).encode(); hd+=b' '*(-len(hd)%4)
open(f'{OUT}/ms_zeta.bin','wb').write(struct.pack('<I',len(hd))+hd+blob); im=Image.open(io.BytesIO(g.image())).convert('RGB'); im.save(f'{OUT}/ms_zeta.webp',quality=92,method=6)
print('tris',tot,'parts',len(geo),'KB',len(blob)//1024,os.path.getsize(f'{OUT}/ms_zeta.webp')//1024); print({b:[round(float(x),2) for x in P[b][1]] for b in order})
from collections import Counter; c=Counter()
for a in range(len(ms)): c[LB[a]]+=len(PR[a][0])//3
print(c)
