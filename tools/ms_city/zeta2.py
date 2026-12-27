# Ζガンダム（零出M子(LH/M.S.M.C)様の .bbmodel）→ ms_zeta.bin / ms_zeta.webp
# 使い方: python zeta2.py モデル.bbmodel 武器の入った古い ms_zeta.bin 古い ms_zeta.webp 出力フォルダ z_beamrifle.json
# ・変形の動きはここで新しく作ったもの（完成形の角度 WR だけ、モデルの姿勢に合わせている）
# ・MER の画像は使わない。色は 9 色の塗り分けなので、三角形ごとに色見本へまとめる
# ・ライフルは同じ作者の z_beamrifle.json、ハイパー・メガ・ランチャーは Kanin Pungeen（CC BY 4.0）の部品
import sys,os,json,struct,re,base64,io; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from bbz import *
from PIL import Image
b=BB(sys.argv[1]); H=19.85; Z=H/110.; T=48
SW=('L',-1),('R',1)
# ---- 立ち姿（ここが変形の 0）
S0={}
for s,k in SW:
    for f in('indexfinger','middlefinger','ringfinger','littlefinger'):
        L=[n for n in b.by if re.match(f'{f[:5]}_?{f[5:]}{s}\\d?$',n)]; L.sort(key=lambda n:len(b.anc[n]))
        for n,a in zip(L,(62,48,34,40,24)): S0[n]=((0,0,-k*a),(0,0,0))
    S0[f'{s}armjoint3']=((0,0,k*5),(0,0,0))
for a in next(a for a in b.J['animations'] if a['name'].endswith('.states_on_rifle'))['animators'].values(): # 指は、元の立ち姿の握りで固める（骨を減らして軽くする）
    n=a.get('name','')
    if re.match(r'(thumb|index_?finger|middlefinger|ringfinger|littlefinger)[LR]\d?$',n): d={k['channel']:tuple(float(k['data_points'][0][c] or 0) for c in 'xyz') for k in a['keyframes']}; S0[n]=(d.get('rotation',(0,0,0)),d.get('position',(0,0,0)))
S0|={'Larm':((0,-72,0),(0,0,0)),'handL':((0,66,0),(0,0,0))}
# ---- ウェイブライダーの完成形（骨: 回転・位置）と、いつ動くか（はじめ, おわり, 行きすぎて戻る量）
R3=lambda x=0,y=0,z=0:(x,y,z); WR={}
def w(n,t,r=(0,0,0),p=(0,0,0),o=0): WR[n]=(np.array(r,float),np.array(p,float),t,o)
def both(n,t,r=(0,0,0),p=(0,0,0),o=0): # 左右対称: 右の値を書く
    for s,k in SW: w(n.replace('#',s),t,(r[0],r[1]*k,r[2]*k),(p[0]*k,p[1],p[2]),o)
w('head_part',(.10,.34),p=(0,-3.2,0))
w('bone2',(.02,.2),(0,0,40)); w('bone4',(.02,.2),(0,0,-40))
w('chest_armor',(.08,.36),(90,0,0)); w('chest_armor2',(.08,.36),(45,0,0)); w('cockpit',(.12,.4),(52.5,0,0)); w('cockpit_joint',(.12,.4),p=(0,-.35,-.36)); w('bone3',(.1,.3),(3.5,0,0)); w('bone5',(.1,.3),(3.5,0,0))
both('waist_part#',(.14,.42),(0,0,75)); both('waist_part#2',(.14,.42),(0,0,-75))
both('waist_armor#',(.04,.26),(0,-90,0))
# 背中の羽: 腕が開いて前へ回りこみ、最後に翼が開く
both('wing_binder#',(0,.16),p=(0,19,0)); both('wing_arm#',(.08,.38),(0,95,0)); both('wing_arm#2',(.10,.44),(0,0,180)); both('wing_arm#3',(.14,.5),(0,-190,0)); both('wing_arm#4',(.14,.5),(0,97.5,0)); both('wing_binder#2',(.62,.86),(0,0,-15)); both('wing#',(.68,.97),(0,0,130),o=.07)
# 背中の尾翼
w('tail',(.16,.5),(62.5,0,0)); w('tail2',(.2,.58),(92.5,0,0)); w('tail3',(.3,.76),(-177.5,0,0),o=.04)
# 腕は肩ごと体の中へ
both('#armjoint',(.24,.54),(0,90,0)); both('shoulder_armor_mid#',(.12,.36),(0,0,67.5)); both('shoulder_armor#2',(.12,.36),(0,0,-67.5)); both('#armjoint3',(.2,.46),(0,0,-2.5)); both('#arm',(.24,.54),(0,90,0)); both('#arm2',(.2,.46),(5,0,0)); both('#arm3',(.2,.46),(-2.5,0,0)); both('#arm_slid',(.3,.56),p=(0,4,0)); both('hand#',(.24,.5),(0,-90,0)); both('hand#2',(.24,.5),(0,0,-7.5)); both('shoulder_armor_back#',(.12,.36),p=(-.7,0,0))
WR['shoulder_armorL_midL']=WR.pop('shoulder_armor_midL')
# 脚は外へ開いて折りたたむ
both('#legjoint',(.24,.62),(0,0,90)); both('#legjoint2',(.24,.62),(0,-90,0)); both('#legjoint3',(.24,.62),(0,0,-90)); both('#legjoint4',(.26,.72),(-90,0,0)); both('#leg3',(.3,.8),(-90,0,0)); both('#leg4',(.3,.82),(-97.5,0,0)); both('#leg5',(.34,.88),(177.5,0,0))
both('foot_armor#',(.7,.92),(-22.5,0,0)); both('foot#',(.7,.92),(7.5,0,0)); both('foot_joint#',(.72,.96),(-90,0,0),o=.05); both('leg_armor#',(.5,.74),p=(0,4,-1)); w('bone7',(.5,.74),p=(0,-4,1)); w('bone8',(.5,.74),p=(0,-4,1)); w('bone6',(.5,.74),p=(0,8,-2)); w('bone',(.5,.74),p=(0,8,-2)); both('leg_arm#',(.3,.8),(-67.5,0,0),(0,0,2))
both('side_armor#',(.3,.62),(-180,-2.5,-92.5)); both('side_srmor#',(.3,.62),(0,0,-285)); both('side_armor#2',(.34,.66),(0,0,155))
# 盾は腕から離れ、下へ回って機首になる（最後）
w('shield_joint',(.44,.94),(-1.5,0,0),(-8.675,18.318,-8.629)); w('randing_gear',(.6,.85),(17,0,0))
w('waverider',(.12,.72),(-91,0,0),(0,-17,4))
for n in WR: assert n in b.by,n
def fix(): # 盾を水平に寝かせ、コックピットの真下に収める（機首が上を向いてコックピットに刺さらないように）
    W=b.world({n:(v[0],v[1]) for n,v in WR.items()}); box=lambda L:np.concatenate([(b.mesh(n)[0]@W[n][:3,:3].T+W[n][:3,3]).reshape(-1,3) for n in L]); s_=box(['shield3','shield4']); c_=box(['cockpit','cockpit_hatch'])
    d=np.array([-(s_[:,0].min()+s_[:,0].max())/2,c_[:,1].min()-.4-s_[:,1].max(),W['waverider'][2,3]-13-s_[:,2].max()]); WR['shield_joint'][1][:]+=W['Larm_slid'][:3,:3].T@d; print('盾をずらす',d.round(1))
    # 盾のへこみ（赤い機首のうしろの段）にコックピットの先を入れる: うしろへ 13、上へ 6、機首を 6 度上げる（コックピットには刺さらない最大の近さ）
    W=b.world({n:(v[0],v[1]) for n,v in WR.items()}); C=np.array([0,54,-45.]); M=np.eye(4); M[:3,:3]=rot((6,0,0)); M[:3,3]=C-M[:3,:3]@C+[0,6,13]
    g=b.by['shield_joint']; Lm=np.linalg.inv(W[g['p']])@M@W['shield_joint']; m=Lm[:3,:3]; r=np.degrees([np.arctan2(m[2,1],m[2,2]),-np.arcsin(np.clip(m[2,0],-1,1)),np.arctan2(m[1,0],m[0,0])])-g['r']; r=(r+180)%360-180
    print('盾の角度',WR['shield_joint'][0],'→',r.round(2)); WR['shield_joint'][0][:]=r; WR['shield_joint'][1][:]=Lm[:3,3]-(g['o']-b.by[g['p']]['o'])
    assert np.abs(b.world({n:(v[0],v[1]) for n,v in WR.items()})['shield_joint']-M@W['shield_joint']).max()<1e-6
fix()
def ease(u,o): e=u*u*u*(u*(6*u-15)+10); return e+o*np.sin(np.pi*u)**2*(1 if u>.5 else 0)*np.sin(np.pi*2*(u-.5))*2
def pose(t):
    A={n:[np.array(r,float),np.array(p,float)] for n,(r,p) in S0.items()}
    for n,(r,p,(t0,t1),o) in WR.items():
        e=ease(np.clip((t-t0)/(t1-t0),0,1),o); r0,p0=A.get(n,(np.zeros(3),np.zeros(3))); A[n]=[r0+(r-r0)*e,p0+(p-p0)*e]
    u=np.clip((t-.44)/.5,0,1); A['shield_joint'][1]=A['shield_joint'][1]+np.array([-15.,-6.,6.])*np.sin(np.pi*u)**2 # 体をよけて外を回る
    A['waverider'][1]=A['waverider'][1]+np.array([0,7.,0])*np.sin(np.pi*np.clip((t-.05)/.8,0,1))**2 # 変形の勢いで少し浮く
    return A
K=np.diag([Z,Z,Z,1.])
# ---- ゲームの骨
def std(n):
    for a in b.anc[n]:
        s=a.rstrip('0123456789')[-1:]; s=s if s in 'LR' else 'L' if 'L' in a else 'R'
        if a=='head': return 'head'
        if a=='shield_joint': return 'shield'
        if a=='handL' or a=='handR': return 'hand'+a[-1]
        if a in('Larm3','Rarm3'): return 'elbow'+a[0]
        if a in('Larmjoint2','Rarmjoint2'): return f'arm{a[0]}1'
        if a in('footL','footR'): return 'bone4' if a[-1]=='L' else 'bone5'
        if a in('Lleg4','Rleg4'): return a[0]+'knee'
        if a in('Lleg','Rleg'): return a[0]+'leg'
        if a=='body1': return 'body'
        if a=='body2': return 'waist'
    return 'waist'
W0=b.world(S0); at=lambda n,p=None:(W0[n]@np.r_[(np.array(p,float)-b.by[n]['o']) if p is not None else (0,0,0),1])[:3]*Z
P={'waist':('root',at('body2')),'body':('waist',at('body1')),'head':('body',at('head'))}
for s,k in SW:
    f='bone4' if s=='L' else 'bone5'
    P|={f'arm{s}1':('body',at(f'{s}armjoint2',(11.8*k,96.5,.9))),f'elbow{s}':(f'arm{s}1',at(f'{s}arm3')),f'hand{s}':(f'elbow{s}',at(f'hand{s}2')),f'{s}leg':('waist',at(f'{s}leg')),f'{s}knee':(f'{s}leg',at(f'{s}leg4')),f:(f'{s}knee',at(f'foot{s}',(7.4*k,13,-1)))}
P['shield']=('elbowL',at('shield_joint'))
# ---- 元のアニメーション（操縦の設定から呼ばれるものだけ。posing・new・states3〜6 などは関係ないので使わない）
import math
CL={'park':('states_rifle',1),'land':('fall_animation_rifle',24)}
for a,c,n,d in [('idle','states_on_rifle',1,0),('walk','walk_rifle',16,1),('back','walk_back_rifle',16,1),('run','run_rifle',1,1),('runb','back_rifle',1,1),('fly','states_on_fly_rifle',1,1),('bst','boost_front_rifle',1,1),('bstb','boost_back_rifle',1,1)]:
    for q in ('','_left','_right') if d else ('',):
        CL[a+q[:2]]=(c+q,n); f={'states_on_rifle':'rifle_shoot','states_on_fly_rifle':'fly_rifle_shoot'}.get(c,c+'_shoot'); CL[a+'S'+q[:2]]=(f+q,n)
def ev(x): # キーの式。操作で変わる値（query.～）は 0 として読む
    x=re.sub(r'query\.\w+|\bthis\b','0',str(x or 0)); x=re.sub(r'math\.(sin|cos|min|max|sqrt)',lambda m:m[1].lower(),x,flags=re.I); assert re.fullmatch(r'(?:sin|cos|min|max|sqrt|e-|[\d+\-*/()., \n])*',x),x
    return float(eval(x.strip() or '0',{'__builtins__':{}},dict(sin=lambda v:math.sin(math.radians(v)),cos=lambda v:math.cos(math.radians(v)),min=min,max=max,sqrt=lambda v:max(0,v)**.5)))
AN={a['name'].split('zgundam.')[-1]:a for a in b.J['animations']}
def clip(n,t):
    o={}
    for an in AN[n]['animators'].values():
        if an['name'] not in b.by: continue
        v=[]
        for c in('rotation','position'):
            L=sorted([k for k in an.get('keyframes',[]) if k['channel']==c],key=lambda k:k['time']); g=lambda k,i:np.array([ev(k['data_points'][i][a]) for a in 'xyz']); q=[k for k in L if k['time']<=t+1e-6]; r_=[k for k in L if k['time']>t+1e-6]
            if not L: v.append(np.zeros(3))
            elif not q: v.append(g(r_[0],0))
            elif not r_: v.append(g(q[-1],-1))
            else: u=(t-q[-1]['time'])/(r_[0]['time']-q[-1]['time']); v.append(g(q[-1],-1)*(1-u)+g(r_[0],0)*u)
        o[an['name']]=tuple(v)
    return o
CW={k:[b.world(clip(n,(AN[n]['length'] or 0)*i/(m if k!='land' else m-1) if m>1 else 0)) for i in range(m)] for k,(n,m) in CL.items()}
W0i={n:np.linalg.inv(m) for n,m in W0.items()}; CD={n:np.array([w_[n]@W0i[n] for L in CW.values() for w_ in L]) for n in b.by} # 骨ごとの、立ち姿からの動き
box={}
for g in b.g:
    m=None if g['n'] in('leg_armL2','leg_armR2') else b.mesh(g['n'])
    if m is None: continue
    v=m[0].reshape(-1,3); lo_,hi_=v.min(0),v.max(0); c8=np.array([[x,y,z,1] for x in(lo_[0],hi_[0]) for y in(lo_[1],hi_[1]) for z in(lo_[2],hi_[2])])@W0[g['n']].T
    for a in b.anc[g['n']]: box.setdefault(a,[]).append(c8)
STD={'body2':'waist','body1':'body','head':'head','shield_joint':'shield'}
for s_,f in(('L','bone4'),('R','bone5')): STD|={f'{s_}armjoint2':f'arm{s_}1',f'{s_}arm3':f'elbow{s_}',f'hand{s_}':f'hand{s_}',f'{s_}leg':f'{s_}leg',f'{s_}leg4':f'{s_}knee',f'foot{s_}':f}
BN={}; PP={} # モデルの骨 → ゲームの骨（同じ動きをする骨はまとめる）
for g in b.g:
    n=g['n']; pa=BN.get(g['p'],'root')
    if n not in box or re.match(r'(thumb|index_?finger|middlefinger|ringfinger|littlefinger)[LR]',n): BN[n]=pa; continue
    if n in STD: PP[STD[n]]=(pa,n); BN[n]=STD[n]; continue
    c=np.concatenate(box[n]).T; Dp=CD[PP[pa][1]] if pa!='root' else np.eye(4)[None].repeat(len(CD[n]),0)
    if np.abs(((CD[n]-Dp)@c)[:,:3]).max()*Z>.09: PP['x_'+n]=(pa,n); BN[n]='x_'+n
    else: BN[n]=pa
P={k:(pa,P[k][1] if k in P else at(n)) for k,(pa,n) in PP.items()}; print('骨',len(P),'動き',len(CL),'コマ',len(CD['body1']))
std=lambda n:BN[n]
# ---- 色見本
tx=[t for t in b.J['textures'] if t['name']=='zgundam_on.png'][0]; tx=np.asarray(Image.open(io.BytesIO(base64.b64decode(tx['source'].split(',')[1]))).convert('RGB')).astype(int)
PAL=[(252,252,252),(214,214,214),(214,191,51),(6,79,161),(255,97,97),(158,33,36),(84,84,84),(76,190,255),(30,30,30),(103,255,154)]; OUTC=[(236,238,242),(196,200,208),(226,184,40),(20,78,168),(236,70,70),(176,26,34),(78,82,90),(76,190,255),(34,37,44),(110,255,165)]
old=Image.open(sys.argv[3]).convert('RGB'); OW=old.size[0]; AW=OW+128; im=Image.new('RGB',(AW,OW)); im.paste(old,(0,0)); sh=OW//10
for i,c in enumerate(OUTC): im.paste(c,(OW,i*sh,AW,OW if i==9 else (i+1)*sh))
geos=[]; WT=[b.world(pose(t)) for t in np.linspace(0,1,T)]
for g in b.g:
    if g['n'] in('leg_armL2','leg_armR2'): continue
    m=b.mesh(g['n'])
    if m is None: continue
    V,N,U=m; M=W0[g['n']]; q=(np.clip(U.mean(1),0,.9999)*1920).astype(int); c=tx[q[:,1],q[:,0]]; i=np.abs(c[:,None]-np.array(PAL)[None]).sum(2).argmin(1)
    UV=np.repeat(np.stack([np.full(len(i),(OW+64)/AW),(i+.5)*sh/OW],1)[:,None],3,1)
    V=(V@M[:3,:3].T+M[:3,3])*Z; N=N@M[:3,:3].T; D=np.array([K@w_[g['n']]@np.linalg.inv(M)@np.linalg.inv(K) for w_ in WT]); geos.append((std(g['n']),V.reshape(-1,3),N.reshape(-1,3),UV.reshape(-1,2),D))
# ---- 武器: 古い ms_zeta.bin から。GUN/HML = [立ち姿での原点, 完成形での位置のずれ]
ob=open(sys.argv[2],'rb').read(); n0=struct.unpack('<I',ob[:4])[0]; oh=json.loads(ob[4:4+n0]); a0=4+n0; OO={x['n']:np.array(x['o']) for x in oh['bones']}
fist={s:at(f'hand{s}2',(13.6*k,57.5,1.2)) for s,k in SW}
HO={'hml':np.array([-6.05,P['shield'][1][1]-1.5,.4])}
SH={'hml':np.array([0,-3.4,1.0])}
def qm(q): x,y,z,w_=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w_),2*(x*z+y*w_)],[2*(x*y+z*w_),1-2*(x*x+z*z),2*(y*z-x*w_)],[2*(x*z-y*w_),2*(y*z+x*w_),1-2*(x*x+y*y)]])
def slerp(q,e): a=np.array([0,0,0,1.]); q=q if q[3]>=0 else -q; o=np.arccos(np.clip(q@a,-1,1)); return a if o<1e-5 else (np.sin((1-e)*o)*a+np.sin(e*o)*q)/np.sin(o)
P['gun']=(BN['handR2'],fist['R']); P['hml']=('shield',HO['hml'])
for g in oh['parts']:
    k=g['b']
    if k not in HO: continue
    rd=lambda t,c,o:np.frombuffer(ob,t,g['v']*c,a0+o).reshape(-1,c).astype(float)
    V=rd('u2',3,g['p'])/65535*g['e']+g['lo']; N=(rd('u1',3,g['n'])-127)/127; U=rd('u2',2,g['u'])/65535*[OW/AW,1]; X=np.frombuffer(ob,'u2',g['i'],a0+g['x']); e1=np.frombuffer(ob,'f4',oh['T']*7,a0+g['k']).reshape(-1,7)[-1].astype(float); q=e1[3:]/np.linalg.norm(e1[3:]); p1=OO[k]+e1[:3]+SH[k]; o=HO[k]; D=[]
    for t in np.linspace(0,1,T):
        e=ease(np.clip((t-.3)/.6,0,1),0); M=np.eye(4); M[:3,:3]=qm(slerp(q,e)); M[:3,3]=o+(p1-o)*e+np.array([-5.,1.5,0])*np.sin(np.pi*e)-M[:3,:3]@o; D.append(M)
    geos.append((k,V[X]+o,N[X],U[X],np.array(D)))
rj={x['name']:x for x in json.load(open(sys.argv[5],encoding='utf-8'))['minecraft:geometry'][0]['bones']}; BO=np.array([12,41.155,-6.959]); HW=W0['handR2']
def M4(R=np.eye(3),t=(0,0,0)): M=np.eye(4); M[:3,:3]=R; M[:3,3]=t; return M
WE=WT[-1]['waverider']@M4(rot((90,0,0)),np.array([0,15.155+119-78.8+0,-4.959+16.7])) # ウェイブライダーでは背中の上
RI=M4(rot((-90,0,0)),BO-b.by['handR2']['o'])
def qof(R): # 回転 → 四元数
    w_=np.sqrt(max(0,1+np.trace(R)))/2
    if w_>1e-3: return np.array([R[2,1]-R[1,2],R[0,2]-R[2,0],R[1,0]-R[0,1],4*w_*w_])/(4*w_)
    i=int(np.argmax(np.diag(R))); v=(R[:,i]+np.eye(3)[i]); v/=np.linalg.norm(v); return np.r_[v,0]
for n,piv,mv in(('beam_rifle',BO,None),('rifle_leng',np.array([12,42.747,-35.474]),lambda e:M4(t=(0,0,14.5*e))),('grip',np.array([12,38.649,11.565]),lambda e:M4(rot((90*e,0,0))))):
    m=rj[n]['poly_mesh']; V0=np.array(m['positions'],float)*[-1,1,1]+[0,0,2.5 if n=='rifle_leng' else 0]; # 銃身は少し縮めておく（立ち姿で地面に刺さるため）
    U0=np.array(m['uvs'],float); TV=[];TU=[]
    for q in m['polys']:
        for t in ([0,1,2],[0,2,3])[:1 if len({tuple(x) for x in q})<4 else 2]: TV.append([V0[q[i][0]] for i in t]); TU.append([U0[q[i][2]] for i in t])
    TV=np.array(TV);TU=np.array(TU); nn=np.cross(TV[:,1]-TV[:,0],TV[:,2]-TV[:,0]); a=np.linalg.norm(nn,axis=1); ok=a>1e-7; TV,TU,nn=TV[ok],TU[ok],nn[ok]/a[ok][:,None]
    c=TU.mean(1); q=(np.clip(np.stack([c[:,0],1-c[:,1]],1),0,.9999)*1920).astype(int); i=np.abs(tx[q[:,1],q[:,0]][:,None]-np.array(PAL)[None]).sum(2).argmin(1); print(n,len(TV),np.bincount(i,minlength=10)); UV=np.repeat(np.stack([np.full(len(i),(OW+64)/AW),(i+.5)*sh/OW],1)[:,None],3,1)
    S_=HW@RI; loc=TV-BO; V=(loc@S_[:3,:3].T+S_[:3,3])*Z; N=np.repeat((nn@S_[:3,:3].T)[:,None],3,1); D=[]; q0,q1=qof(S_[:3,:3]),qof(WE[:3,:3]); q1=q1 if q1@q0>=0 else -q1; an=np.arccos(np.clip(q0@q1,-1,1))
    for t in np.linspace(0,1,T):
        e=ease(np.clip((t-.22)/.62,0,1),0); qq=(np.sin((1-e)*an)*q0+np.sin(e*an)*q1)/np.sin(an) if an>1e-5 else q0; G=M4(qm(qq),S_[:3,3]*(1-e)+WE[:3,3]*e+np.array([26.,10,0])*np.sin(np.pi*e)**2)
        if mv: f=ease(np.clip((t-.55)/.3,0,1),0); G=G@M4(t=piv-BO)@mv(f)@M4(t=BO-piv)
        D.append(K@G@np.linalg.inv(S_)@np.linalg.inv(K))
    geos.append(('gun',V.reshape(-1,3),N.reshape(-1,3),UV.reshape(-1,2),np.array(D)))
# ---- 書き出し（同じ動きの部品はまとめる）
cl=[]
for l,V,N,U,D in geos:
    for c in cl:
        if c[0]==l and np.abs(c[1]-D).max()<.03: c[2].append((V,N,U)); break
    else: cl.append((l,D,[(V,N,U)]))
def quat(R):
    t=np.trace(R)
    if t>0: s=np.sqrt(t+1)*2; return np.array([(R[2,1]-R[1,2])/s,(R[0,2]-R[2,0])/s,(R[1,0]-R[0,1])/s,s/4])
    i=int(np.argmax(np.diag(R))); a,c=(i+1)%3,(i+2)%3; s=np.sqrt(max(1e-12,1+R[i,i]-R[a,a]-R[c,c]))*2; q=np.zeros(4); q[i]=s/4; q[3]=(R[c,a]-R[a,c])/s; q[a]=(R[a,i]+R[i,a])/s; q[c]=(R[c,i]+R[i,c])/s; return q
blob=b'';out=[];tot=0
def add(x):
    global blob; o=len(blob); blob+=x+b'\0'*(-len(x)%4); return o
order=[]
while len(order)<len(P): order+=[x for x in P if x not in order and (P[x][0]=='root' or P[x][0] in order)]
for l,d,L in cl:
    V,N,U=[np.concatenate(x) for x in zip(*L)]; o=P[l][1]; V=V-o; lo,hi=V.min(0),V.max(0); e=(hi-lo).max()+1e-6
    A=np.concatenate([np.round((V-lo)/e*65535),np.round(N*127)+127,np.round(U*65535)],1).clip(0,65535).astype('u2'); u,ix=np.unique(A,axis=0,return_inverse=True); ix=ix.ravel(); assert len(u)<65536; Q=[];M=np.eye(4);M[:3,3]=o;Mi=np.linalg.inv(M);pq=None
    for m in d:
        m=Mi@m@M; r=quat(m[:3,:3]); r/=np.linalg.norm(r); r=-r if pq is not None and r@pq<0 else r; pq=r; Q+=[*m[:3,3],*r]
    out.append(dict(b=l,v=len(u),i=len(ix),lo=[round(float(x),4) for x in lo],e=round(float(e),5),p=add(u[:,:3].tobytes()),n=add(u[:,3:6].astype('u1').tobytes()),u=add(u[:,6:].tobytes()),x=add(ix.astype('u2').tobytes()),k=add(np.array(Q,'f4').tobytes()))); tot+=len(ix)//3
# 元のアニメーション: 骨ごとの、親から見た位置と向き（int16。位置は 1/1000 m）
AB=[x for x in order if x in PP]; To=lambda x:(lambda M:(M.__setitem__((slice(0,3),3),P[x][1]),M)[1])(np.eye(4)); G={x:K@CD[PP[x][1]]@np.linalg.inv(K)@To(x) for x in AB}; cur=[]
for x in AB:
    pa=P[x][0]; L_=(np.linalg.inv(G[pa])@G[x]) if pa!='root' else G[x]; q=np.array([quat(m[:3,:3]) for m in L_]); q/=np.linalg.norm(q,axis=1)[:,None]; q[q[:,3]<0]*=-1; cur.append(np.concatenate([L_[:,:3,3]*1000,q*32767],1))
cur=np.round(np.array(cur).transpose(1,0,2)).astype('i2'); f0=0; clips={}
for k,(n,m) in CL.items(): clips[k]=[f0,m,round(AN[n]['length'] or 0,3)]; f0+=m
anim=dict(b=AB,o=add(cur.tobytes()),c=clips,ax=[round(float(v),4) for v in (HW@RI)[:3,:3]@[0,0,-1]]); print('アニメ KB',cur.nbytes//1024)
hd=json.dumps(dict(anim=anim,h=H,T=T,bones=[dict(n=x,p=P[x][0],o=[round(float(v),4) for v in P[x][1]]) for x in order],parts=out),separators=(',',':')).encode(); hd+=b' '*(-len(hd)%4)
O=sys.argv[4]; open(f'{O}/ms_zeta.bin','wb').write(struct.pack('<I',len(hd))+hd+blob); im.save(f'{O}/ms_zeta.webp',quality=94,method=6)
print('tris',tot,'parts',len(out),'KB',len(blob)//1024,os.path.getsize(f'{O}/ms_zeta.webp')//1024); print({x:[round(float(v),2) for v in P[x][1]] for x in order})
mz=np.array([[V[V[:,1].argmin()]-P['gun'][1]] for l,D,L in cl if l=='gun' for V in [np.concatenate([x[0] for x in L])]]); print('立ち姿の銃口',mz.round(2).tolist())
F=[]
for l,d,L in cl: V=np.concatenate([x[0] for x in L]); F.append((l,V@d[-1][:3,:3].T+d[-1][:3,3]))
for q in('gun','hml',None): V=np.concatenate([v for l,v in F if (l==q if q else l not in HO)]); print('WR',q,V.min(0).round(2),V.max(0).round(2))
