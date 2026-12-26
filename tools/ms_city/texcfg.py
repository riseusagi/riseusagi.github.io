import os
from PIL import Image
T='tex/'; X=r'../ms/sinanju/textures/'
def src(k):
    if k in('god','nu','fau'): return {'god':{'mat_11':'Image_0','mat_13':'Image_1'},'nu':{'material_2':'Image_1','material':'Image_0','1.001':'Image_0'},'fau':{'material':'Image_1','1.001':'Image_0'}}[k],1024
    if k=='acguy': return {'Material.001':'Image_0'},1024
    if k=='xi': return {'Xi_Navy_Plating':'Image_20','Xi_White_Plating':'Image_6','XI_Blacks':'Image_3','XI_Red_Plating':'Image_26','Xi_V_Fins1':'Image_9','lambert1':'Image_0','Xi_Grey_Plating':'Image_12','XI_Beam_Rifle':'Image_23','Xi_Orange':'Image_17','Xi_Thrusters':'Image_14','XI_Eyes':(90,255,150)},512
    if k=='gouf': return {'Dark_blue_Gouf':'Image_9','Black_Gouf_1':'Image_6','Blue_Gouf_p':'Image_12','light_Blue_Gouf':'Image_0','light_Blue_Gouf_.001':'Image_15','Backpack_Gouf':'Image_3','75mm_Gatling_Gun':'Image_18','Gatling_Shield':'Image_21','Gatling_Shield_2':'Image_24','3-tube_Missile_Launcher_1':'Image_27','Sword_1':'Image_30','red_light':(255,90,130),'Material.019':(30,30,34),'Material.001':(90,90,90)},512
    if k=='sinanju': return {m:m+'_Base_Color_1001' for m in('RED_Parts','GREY_PARTS','WHITE_Parts','Yellow_parts','BLACK_GOLD_PARTS','lambert1','GOLD_Emblems')}|{'Monoeye':(120,255,150)},512
BIG={'xi':['Xi_White_Plating'],'gouf':['light_Blue_Gouf_.001'],'sinanju':['RED_Parts','BLACK_GOLD_PARTS']}
GLOW={'xi':['XI_Eyes'],'gouf':['red_light'],'sinanju':['Monoeye']}
def atlas(k,mats):
    m,sz=src(k); it={}
    for n in mats:
        s=m.get(n,(128,128,128)); it.setdefault(s,[]).append(n)
    big=BIG.get(k,[]); L=sorted(it.items(),key=lambda q:0 if any(n in big for n in q[1]) else 2 if isinstance(q[0],tuple) else 1)
    W=1024 if len(L)==1 else 2048; x=y=0; row=0; pl=[]
    # 棚に並べる（大きい物 → ふつう → 単色 64）
    for s,ns in L:
        d=64 if isinstance(s,tuple) else 1024 if any(n in big for n in ns) else sz
        if x+d>W: x=0; y+=row; row=0
        pl.append((s,ns,x,y,d)); x+=d; row=max(row,d)
    H=y+row; im=Image.new('RGB',(W,H),(90,90,90)); uv={}; g=4
    for s,ns,x,y,d in pl:
        if isinstance(s,tuple): im.paste(s,(x,y,x+d,y+d))
        else:
            p=(X+s+'.png') if k=='sinanju' else T+k+'/'+s+'.png'; q=Image.open(p).convert('RGB').resize((d-2*g,d-2*g),Image.LANCZOS)
            for a in(-g,g,0):
                for b in(-g,g,0): im.paste(q.crop((0,0,d-2*g+min(0,0),d-2*g)),(x+g+(a if a else 0),y+g+(b if b else 0))) if (a==0 and b==0) else None
            e=q.resize((d,d)); im.paste(e,(x,y)); im.paste(q,(x+g,y+g))
        for n in ns: uv[n]=((x+g)/W,(y+g)/H,(d-2*g)/W,(d-2*g)/H)
    return im,uv,GLOW.get(k,[])
