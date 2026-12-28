import sys,json,struct,os,numpy as np
from lib import *
from cfg import C
k=sys.argv[1]; OUT=sys.argv[2] if len(sys.argv)>2 else 'out'; os.makedirs(OUT,exist_ok=True)
V,N,U,M,O,mats,objs=load(k)
SIDE=(('L',-1),('R',1)); FT={'L':'bone4','R':'bone5'}
P={}
if k=='gouf':
    R=json.load(open('gouf_j.json')); g=lambda n:np.array([-R[n][0],R[n][1],-R[n][2]])
    cx=1.6495; sole,top,h=-2.036,.36,18.2
    P={'waist':('root',g('Spine1_02')),'body':('waist',g('spine2middle_03')),'head':('body',g('Haed_05'))}
    for s,_ in SIDE:
        P['sh'+s]=('body',g(f'Forearm.{s}.002_0'+('31' if s=='L' else '54'))); P[f'arm{s}1']=('body',g('Bicep.L_09' if s=='L' else 'Bicep.R_033')); P['elbow'+s]=(f'arm{s}1',g('Forearm.L_010' if s=='L' else 'Forearm.R_034')); P['hand'+s]=('elbow'+s,g('Hand.L_011' if s=='L' else 'Hand.R_035'))
        P[s+'leg']=('waist',g('Hip.L_055' if s=='L' else 'Hip.R_058')); P[s+'knee']=(s+'leg',g('Shin.L_01' if s=='L' else 'Shin.R_060')); P[FT[s]]=(s+'knee',g('foot.L_056' if s=='L' else 'foot.R_061'))
    P['gat']=('elbowL',P['handL'][1]); P['gun']=('handR',g('Sword_053'))
    def nm(l):
        s='L' if '.L' in l else 'R'
        if 'Gatling' in l: return 'gat'
        if 'Sword' in l: return 'gun'
        if 'Forearm' in l and '.002' in l: return 'sh'+s
        if 'Shoud' in l or 'Bicep' in l: return f'arm{s}1'
        if 'Forearm' in l: return 'elbow'+s
        if any(q in l.lower() for q in('hand','pointer','middle1','middle2.','middle3','index','pinky','thumb')): return 'hand'+s
        if 'Hip' in l: return s+'leg'
        if 'Knee' in l or 'Shin' in l: return s+'knee'
        if 'foot' in l or 'Toe' in l: return FT[s]
        if 'Haed' in l or 'Ey' in l: return 'head'
        if 'metal' in l: return 'waist'
        if 'Spine1' in l: return 'body'
        return 'body'
    # 顔: 目の前のガラス（元はほぼ透明）は外してモノアイを見せる。頭の本体は、寸法が 1% 違うほかの部品（パイプ・目）と中心をそろえる
    ok=M!=mats.index('Material.019'); V,N,U,M,O=V[ok],N[ok],U[ok],M[ok],O[ok]; V[np.isin(O,[0,30,68,69,70])]/=1.0095
    lab=np.array([nm(x) for x in objs])[O]
    # 腰まわり（スカートの板・腰のパイプ）は waist
    cy=V[...,1].mean(1); lab[(lab=='body')&(cy<-.52)]='waist'
    comp=np.zeros(len(V),int)
else:
    c=C[k]; j=c['j']; cx=c['cx']; sole,top,h=c['sole'],c['top'],c['h']; pt=lambda n,s=0:np.array([cx+s*j[n][0],j[n][1],j[n][2]])
    q=lambda n,sn:n+sn if n+sn in j else n
    P={'waist':('root',pt('waist')),'body':('waist',pt('body')),'head':('body',pt('head'))}; H=top-sole; seg=[]
    seg+=[('waist',P['waist'][1],P['waist'][1]-[0,.05*H,0],.10*H),('body',P['body'][1]+[0,.03*H,0],P['head'][1]-[0,.07*H,0],.115*H),('head',P['head'][1]+[0,.02*H,0],P['head'][1]+[0,.09*H,0],.065*H)]
    for sn,s in SIDE:
        a,e,w,l,kn,f=[pt(q(x,sn),s) for x in('arm','elbow','hand','leg','knee','foot')]
        P[f'arm{sn}1']=('body',a); P['elbow'+sn]=(f'arm{sn}1',e); P['hand'+sn]=('elbow'+sn,w); P[sn+'leg']=('waist',l); P[sn+'knee']=(sn+'leg',kn); P[FT[sn]]=(sn+'knee',f)
        seg+=[(f'arm{sn}1',a,a+(e-a)*.7,.055*H),('elbow'+sn,e+(w-e)*.25,e+(w-e)*.8,.045*H),('hand'+sn,w+(w-e)*.12,w+(w-e)*.3,.03*H),(sn+'leg',l+(kn-l)*.1,l+(kn-l)*.75,.05*H),(sn+'knee',kn+(f-kn)*.12,kn+(f-kn)*.8,.05*H),(FT[sn],f+[0,-.045*H,-.05*H],f+[0,-.045*H,.02*H],.045*H)]
    comp=comps(V); lab=np.empty(len(V),dtype=object); rep=[]
    for i in np.unique(comp):
        m=comp==i; X=V[m].reshape(-1,3); lo,hi=X.min(0),X.max(0); ce=(lo+hi)/2; n=int(m.sum()); o=objs[O[m][0]]; b=None
        for nmx,f in c['ov']:
            if f(ce,lo,hi,n,o): b=nmx; break
        if b is None:
            best=1e9
            for nmx,p,r,rad in seg:
                d=r-p; t=np.clip(((X-p)@d)/max(d@d,1e-12),0,1); dd=(np.linalg.norm(X-p-t[:,None]*d,axis=1)).mean()-rad
                if dd<best: best=dd;b=nmx
        lab[m]=b; rep.append((n,b,ce.round(3),lo.round(3),hi.round(3)))
    if len(sys.argv)>3:
        for r in sorted(rep,key=lambda r:-r[0])[:70]: print(*r)
    fnp={}
    if k=='nu': # ファンネルを 1 基ずつに分ける（28 枚の板 = 軸のある部品を中心に、いちばん近い部品を集める）
        ids=[i for i in np.unique(comp) if (lab[comp==i]=='funnel').all()]; cs=[i for i in ids if (comp==i).sum()==28]; cs.sort(key=lambda i:-V[comp==i][...,0].mean()); print('fn',len(cs))
        for i in ids:
            X=V[comp==i].reshape(-1,3)
            if (comp==i).sum() in(16,32): lab[comp==i]='body'; continue
            d=[np.linalg.norm(X[:,None]-V[comp==j].reshape(-1,3)[None],axis=2).min() for j in cs]; 
            if (comp==i).sum()==20: # 羽: 軸からの位置（たたんだ 2 枚・開いた 1 枚）で組を決める
                hc=[V[comp==j].reshape(-1,3).mean(0) for j in cs]; d=[min(np.linalg.norm(X.mean(0)-h-np.array(o)) for o in((.05,.38,-.01),(.1,.66,-.25),(-.15,-.65,.28))) for h in hc]
            lab[comp==i]='fn%d'%int(np.argmin(d))
        for n,j in enumerate(cs): X=V[comp==j].reshape(-1,3); fnp['fn%d'%n]=(X.min(0)+X.max(0))/2
    used=set(lab)
    for b,o in fnp.items(): P[b]=('body',o)
    pos=lambda b:(lambda X:(X.min(0)+X.max(0))/2)(V[lab==b].reshape(-1,3))
    par={'gun':'handR','shield':'elbowL','funnel':'body','bazooka':'body','wingL':'body','wingR':'body','pack':'body','boostL':'pack','boostR':'pack','armsL':'elbowL','armsR':'elbowR','clawL':'elbowL','clawR':'elbowR'}
    for b in par:
        if b in used:
            o={'gun':P['handR'][1],'shield':P['elbowL'][1],'armsL':P['elbowL'][1],'armsR':P['elbowR'][1],'clawL':P['elbowL'][1],'clawR':P['elbowR'][1]}.get(b)
            if o is None:
                x=V[lab==b].reshape(-1,3); o=pos(b); o=np.array([o[0],x[:,1].max() if b.startswith('boost') else P['body'][1][1]+.2*H*.7,x[:,2].min()]) if b!='bazooka' else pos(b)
            P[b]=(par[b],o)
    if k=='acguy': # 別に置いてある「爪を出した手」を腕の先へ
        for sn,s in SIDE:
            m=lab=='claw'+sn; X=V[m].copy(); co=pos('claw'+sn); keep=np.ones(m.sum(),bool); cid=comp[m]
            for i in np.unique(cid):
                Y=X[cid==i].reshape(-1,3)
                if len(Y)>150 or Y[:,2].min()>-.3: keep[cid==i]=False
            ball=(X[...,0].min()+X[...,0].max())/2; L=X.copy(); L[...,0]=s*(-X[...,2]+.48); L[...,2]=s*(X[...,0]-ball); L[...,1]=X[...,1]-.0+1.33
            nn=N[m].copy(); Nn=np.stack([-s*nn[...,2],nn[...,1],s*nn[...,0]],-1); V[m]=L; N[m]=Nn; idx=np.where(m)[0][~keep]; lab[idx]='drop'
if k=='xi': # 変形（フライト・フォーム）で動く部品を分ける: xs 肩の軸・xf/xr 肩アーマーの前/後ろ・xm 中の板・xb サーベル・wt 翼・xl すねの羽
    q=h/(top-sole); raw=lambda x,y,z:np.array([cx+x/q,sole+y/q,c['cz']+z/q])
    for sn,s in SIDE:
        P['xs'+sn]=('body',P[f'arm{sn}1'][1].copy())
        for n,pa,o in(('xf','xs',(3.4,24,-1.2)),('xr','xs',(3.4,24,1.2)),('xm','xs',(7.3,23.3,-.1)),('xb','xs',(4.1,24,-.1)),('wt','wing',(2.5,20.4,7)),('xl','',(7.4,4.4,2.6))):
            P[n+sn]=((pa+sn) if pa else sn+'knee',raw(s*o[0],o[1],o[2]))
    for i in np.unique(comp):
        m=comp==i; b=lab[m][0]; X=V[m].reshape(-1,3); lo,hi=(X.min(0)-raw(0,0,0))*q,(X.max(0)-raw(0,0,0))*q; ce=(lo+hi)/2; sn='L' if ce[0]<0 else 'R'; ax=abs(ce[0]); n=None
        if ax>9 and lo[1]>23 and hi[2]<.5: n='xm'
        elif b.startswith('arm'):
            if ax>9 and hi[2]<.5 and lo[2]>-.7: n='xm'
            elif hi[1]>28: n='xb'
            elif hi[2]<-1.1: n='xf'
            elif lo[2]>.9: n='xr'
        elif b.startswith('wing') and hi[1]-lo[1]>15: n='wt'
        elif ax>6.8 and ce[1]<9 and ce[2]>1.5 and (b.endswith('knee') or b in('bone4','bone5')): n='xl'
        if n: lab[m]=n+sn; print(n+sn,int(m.sum()))
lab=np.array(lab,dtype=object); keep=lab!='drop'; V,N,U,M,lab=V[keep],N[keep],U[keep],M[keep],lab[keep]
S=h/(top-sole)
W=lambda x:(np.asarray(x)-[cx,sole,C[k]['cz'] if k in C else -.8])*S
P={b:(p,W(o)) for b,(p,o) in P.items()}; V=W(V)
# 初めの姿勢をまっすぐに焼きこむ（関節のまわりに回す）
def rot(ax,a):
    c,s=np.cos(a),np.sin(a); return np.array({'x':[[1,0,0],[0,c,-s],[0,s,c]],'y':[[c,0,s],[0,1,0],[-s,0,c]],'z':[[c,-s,0],[s,c,0],[0,0,1]]}[ax])
def kids(b): return [b]+[y for x in P if P[x][0]==b for y in kids(x)]
def bake(b,ax,a):
    o=P[b][1].copy(); R=rot(ax,a); ks=kids(b); m=np.isin(lab,ks); V[m]=(V[m]-o)@R.T+o; N[m]=N[m]@R.T
    for x in ks: P[x]=(P[x][0],(P[x][1]-o)@R.T+o)
if k=='sinanju':
    for sn in 'LR':
        a,b,f=[P[x][1] for x in(sn+'leg',sn+'knee',FT[sn])]; t=np.arctan2(b[2]-a[2],a[1]-b[1]); bake(sn+'leg','x',t)
        b,f=P[sn+'knee'][1],P[FT[sn]][1]; t2=np.arctan2(f[2]-b[2],b[1]-f[1]); bake(sn+'knee','x',t2-.06); bake(FT[sn],'x',-(t+t2-.06)+(.42 if sn=='R' else .42)); print(sn,t,t2)
if k=='acguy': bake('armL1','z',1.12); bake('armR1','z',-1.12)
lo=min(V[lab==FT[s]][...,1].min() for s in 'LR'); V[...,1]-=lo
for b in P: P[b][1][1]-=lo
np.save(k+'_lab2.npy',np.unique(lab.astype(str),return_inverse=True)[1]); np.savez(k+'_v.npz',V=np.stack([-V[...,0],V[...,2],V[...,1]],-1),M=np.unique(lab.astype(str),return_inverse=True)[1])
# テクスチャを 1 枚に
from PIL import Image
sys.path.insert(0,'.'); import texcfg
im,uvr,glow=texcfg.atlas(k,mats)
im.save(f'{OUT}/ms_{k}.webp',quality=90,method=6); im.save(f'{OUT}/ms_{k}.png')
U=U.astype('f8').copy(); U-=np.floor(U.min(1,keepdims=True)+1e-4); U=np.clip(U,0,1); U[...,1]=1-U[...,1]
R=np.array([uvr[m] for m in mats]); r=R[M]; U=r[:,None,:2]+U*r[:,None,2:]
geo=[];blob=b''; GL=np.array([m in glow for m in mats])[M]
order=[]; 
while len(order)<len(P): order+= [b for b in P if b not in order and (P[b][0]=='root' or P[b][0] in order)]
tot=0
for b in order:
    for t in(0,1):
        m=(lab==b)&(GL==bool(t))
        if not m.any(): continue
        A=np.concatenate([V[m]-P[b][1],N[m],U[m]],-1).reshape(-1,8); u,first,inv=np.unique(np.round(A,4),axis=0,return_index=True,return_inverse=True); vs=A[first].astype('f4'); ix=inv.ravel().astype('u2'); assert len(vs)<65536
        X=ix.tobytes()+b'\0'*(-len(ix)*2%4); geo.append(dict(b=b,t=t,v=len(vs),i=len(ix),o=len(blob))); blob+=vs.tobytes()+X; tot+=len(ix)//3
hd=json.dumps(dict(h=h,bones=[dict(n=b,p=P[b][0],o=[round(float(x),4) for x in P[b][1]]) for b in order],geo=geo),separators=(',',':')).encode(); hd+=b' '*(-len(hd)%4)
open(f'{OUT}/ms_{k}.bin','wb').write(struct.pack('<I',len(hd))+hd+blob)
from collections import Counter
print(k,'tris',tot,'bin',len(blob)//1024,'KB webp',os.path.getsize(f'{OUT}/ms_{k}.webp')//1024,'KB',dict(Counter(lab)))
