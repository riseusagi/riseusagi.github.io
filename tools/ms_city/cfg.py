# 関節の位置（元の寸法・横は中心からの距離）。seg: 骨ごとの芯（始点, 終点, 太さ）。ov: 決め打ち（上から順）
C={}
def base(cx,cz,j,top,sole,h,**k): return dict(cx=cx,cz=cz,j=j,top=top,sole=sole,h=h,**k)
C['nu']=base(-.1,-.1,dict(waist=(0,2.2,-.1),body=(0,2.32,-.1),head=(0,2.84,-.15),arm=(.44,2.72,-.12),elbow=(.6,2.33,-.18),hand=(.76,1.86,-.42),leg=(.22,1.86,-.12),knee=(.42,1.3,-.16),foot=(.68,.24,-.1)),3.22,-.143,22,
 ov=[('funnel',lambda c,l,h,n,o:n==20 and h[1]-l[1]>1.2 and c[0]<-.28 and c[1]>3.2),('gun',lambda c,l,h,n,o:c[0]>.55 and c[2]<-.35 and l[1]<1.72 and h[2]<-.3 and c[1]<2.0 and h[1]-l[1]>.12 and l[2]<-.62),
     ('gun',lambda c,l,h,n,o:c[0]>.65 and c[2]<-.6 and 1<c[1]<1.55),('shield',lambda c,l,h,n,o:c[0]<-.78 and h[1]-l[1]>1.2 and c[2]<.2),('shield',lambda c,l,h,n,o:c[0]<-.86 and c[2]<.1 and c[1]>.8 and h[1]<3.3),
     ('funnel',lambda c,l,h,n,o:c[0]<-.28 and (c[2]>.27 or c[1]>3.2) and h[1]>1.45),('bazooka',lambda c,l,h,n,o:(abs(c[0]+.1)<.25 and c[2]>.25 and c[1]<2.15 and l[1]<2.05) or (abs(c[0]+.1)<.05 and c[2]>.27)),
     ('body',lambda c,l,h,n,o:c[2]>.12 and c[1]>2.2)])
C['xi']=base(0,.002,dict(waist=(0,.0635,.002),body=(0,.066,.002),head=(0,.0808,.001),arm=(.0185,.0782,.002),elbow=(.0222,.0685,.0),hand=(.0228,.0555,-.005),leg=(.0068,.0545,.003),knee=(.0085,.0375,.003),foot=(.0125,.0118,.006)),.0893,.0003,26,
 ov=[('gun',lambda c,l,h,n,o:c[0]>.018 and c[2]<-.011 and .02<c[1]<.064),('head',lambda c,l,h,n,o:abs(c[0])<.0068 and c[1]>.0822 and c[2]<.009),('shield',lambda c,l,h,n,o:c[0]<-.0322),
     ('wingL',lambda c,l,h,n,o:c[0]<-.002 and c[2]>.0135 and c[1]>.02),('wingR',lambda c,l,h,n,o:c[0]>.002 and c[2]>.0135 and c[1]>.02)])
C['god']=base(-.04,-.05,dict(waist=(0,1.86,-.06),body=(0,1.96,-.06),head=(0,2.42,-.14),arm=(.42,2.22,-.1),elbow=(.55,1.9,-.12),hand=(.66,1.56,-.24),leg=(.2,1.56,-.1),knee=(.34,1.08,-.12),foot=(.52,.24,-.06)),2.72,-.135,16.6,
 ov=[('wingL',lambda c,l,h,n,o:c[0]<-.2 and c[2]>.17 and c[1]>1.2),('wingR',lambda c,l,h,n,o:c[0]>.12 and c[2]>.17 and c[1]>1.2),('body',lambda c,l,h,n,o:c[2]>.13 and c[1]>1.9)])
C['fau']=base(-.085,.4,dict(waist=(0,2.28,.38),body=(0,2.42,.38),head=(0,2.96,.32),arm=(.5,2.92,.38),elbow=(.6,2.45,.38),hand=(.84,2.02,.14),leg=(.24,2.02,.4),knee=(.42,1.5,.38),foot=(.64,.34,.4)),3.2,0,19.7,
 ov=[('gun',lambda c,l,h,n,o:o=='gun_1_0'),('handL',lambda c,l,h,n,o:o.startswith('hand') and c[0]<0),('handR',lambda c,l,h,n,o:o.startswith('hand')),
     ('armsL',lambda c,l,h,n,o:o in('1_1_0','1\\_1_0') and c[0]<0),('armsR',lambda c,l,h,n,o:o in('1_1_0','1\\_1_0')),
     ('boostL',lambda c,l,h,n,o:o in('1.004_1_0','1.005_1_0') and c[0]<0),('boostR',lambda c,l,h,n,o:o in('1.004_1_0','1.005_1_0')),('pack',lambda c,l,h,n,o:not o.startswith('body'))])
C['acguy']=base(0,0,dict(waist=(0,.92,0),body=(0,1.0,0),head=(0,1.56,0),arm=(.36,1.33,0),elbow=(.6,1.33,0),hand=(.9,1.33,0),leg=(.2,.86,0),knee=(.32,.57,0),foot=(.37,.22,0)),1.945,0,19.2,
 ov=[('drop',lambda c,l,h,n,o:o.endswith('.003') or o.endswith('.004')),('clawL',lambda c,l,h,n,o:o.endswith('.006')),('clawR',lambda c,l,h,n,o:o.endswith('.002')),
     ('elbowL',lambda c,l,h,n,o:c[0]<-.52 and c[1]>1),('elbowR',lambda c,l,h,n,o:c[0]>.52 and c[1]>1),('armL1',lambda c,l,h,n,o:c[0]<-.33 and c[1]>1.05 and c[1]<1.5),('armR1',lambda c,l,h,n,o:c[0]>.33 and c[1]>1.05 and c[1]<1.5)])
C['sinanju']=base(.0025,.0,dict(waist=(0,.0745,.0),body=(0,.078,.0),head=(0,.0925,-.001),arm=(.0135,.0885,.0),elbow=(.0185,.0745,-.001),hand=(.0215,.0635,-.005),legL=(.0065,.0635,.0),legR=(.0065,.0635,-.002),kneeL=(.0093,.0455,-.002),kneeR=(.0115,.0465,-.0105),footL=(.0125,.0155,.0075),footR=(.0135,.0145,-.006)),.1015,.0011,22.6,
 ov=[('head',lambda c,l,h,n,o:abs(c[0]-.0025)<.0062 and c[1]>.0925 and c[2]<.006 and l[1]>.086),('gun',lambda c,l,h,n,o:c[0]>.014 and c[2]<-.018),('handR',lambda c,l,h,n,o:c[0]>.0185 and c[2]<-.0095 and .0535<c[1]<.0622),('shield',lambda c,l,h,n,o:c[0]<-.0255),
     ('wingL',lambda c,l,h,n,o:c[0]<0 and c[2]>.0135 and c[1]>.045 and abs(c[0])<.019),('wingR',lambda c,l,h,n,o:c[0]>0.004 and c[2]>.0135 and c[1]>.045 and abs(c[0])<.022),('body',lambda c,l,h,n,o:c[2]>.0075 and c[1]>.075 and abs(c[0]-.0025)<.012)])
