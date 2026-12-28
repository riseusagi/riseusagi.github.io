// 高速道路の線形・高さ・出入口を計算して hwydata.js を書き出す（hwy.json = 経路の下書き, rail.json = 線路の高さ）
// 使い方: 高速道路を入れる前の地形（hwyCut なしの world.js を world_new.js として）と airfield.js・noise.js を同じ場所に置き、node gen.mjs hwym.json
import fs from 'fs';
const W=await import('./world_new.js'),AF=await import('./airfield.js');
const H=JSON.parse(fs.readFileSync(process.argv[2]||'hwy.json')),RL=JSON.parse(fs.readFileSync('rail.json')).filter(r=>r.elev);
const DS=10,HW=8.3,RW=6.4,GR=.06,CUT=13,hy=Math.hypot;
const resample=(p,closed)=>{const q=closed?[...p,p[0]]:p,o=[];let L=0;const a=[0];for(let i=1;i<q.length;i++)a.push(L+=hy(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1]));const n=Math.round(L/DS);let j=0;for(let k=0;k<(closed?n:n+1);k++){const s=L*k/n;while(j<q.length-2&&a[j+1]<s)j++;const t=(s-a[j])/((a[j+1]-a[j])||1);o.push([q[j][0]+(q[j+1][0]-q[j][0])*t,q[j][1]+(q[j+1][1]-q[j][1])*t])}return o};
const blur=(p,closed,r,fix=0)=>{const n=p.length;return p.map((_,i)=>{const m=closed?r:Math.min(r,i-0,n-1-i);if(m<=0||(!closed&&(i<fix||i>=n-fix)))return p[i];let x=0,z=0,w=0;for(let d=-m;d<=m;d++){const q=p[closed?(i+d+n)%n:i+d],g=1-Math.abs(d)/(m+1);x+=q[0]*g;z+=q[1]*g;w+=g}return[x/w,z/w]})};
const fr=(P,i)=>{const n=P.p.length,a=P.p[P.c?(i-1+n)%n:Math.max(0,i-1)],b=P.p[P.c?(i+1)%n:Math.min(n-1,i+1)],l=hy(b[0]-a[0],b[1]-a[1]);return[(b[0]-a[0])/l,(b[1]-a[1])/l]};
const rad=P=>{let m=1e9,at=0;const n=P.p.length;for(let i=3;i<n-3;i++){const a=fr(P,i-3),b=fr(P,i+3),g=Math.abs(Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1]));if(60/g<m){m=60/g;at=i}}return[m|0,at]};
const ring={n:H[0].n,c:true,p:resample(H[0].p,true)};for(let k=0;k<3;k++)ring.p=resample(blur(ring.p,true,16),true);
const PS=[ring];
const nearRing=(x,z)=>{let b=1e9,j=0;ring.p.forEach((q,i)=>{const d=hy(q[0]-x,q[1]-z);if(d<b){b=d;j=i}});return[b,j]};
// 交差する道の中心 → 一般道と直角に近く交わる点
const cross=(P,i)=>{const [x,z]=P.p[i],q=W.roadQuery(x,z,12);if(!q||q.perp>6)return null;const [tx,tz]=fr(P,i),c=Math.abs(tx*q.tx+tz*q.tz);return{i,ang:c,cls:W.lineClass(q.i),q:{...q}}};
for(const h of H.slice(1)){let p=resample(h.p,false),k=0;for(let i=0;i<p.length;i++)if(nearRing(...p[i])[0]<170)k=i;p=p.slice(k+1);
 const [,j0]=nearRing(...p[0]);let bj=j0,bc=-1;for(let d=-25;d<=25;d++){const j=(j0+d+ring.p.length)%ring.p.length,t=fr(ring,j),v=[p[8][0]-ring.p[j][0],p[8][1]-ring.p[j][1]],l=hy(...v),c=1-Math.abs(t[0]*v[0]+t[1]*v[1])/l;if(c>bc){bc=c;bj=j}}
 const J=ring.p[bj],t=fr(ring,bj);let r=[-t[1],t[0]];const sd=(p[0][0]-J[0])*r[0]+(p[0][1]-J[1])*r[1]>0?1:-1;r=[r[0]*sd,r[1]*sd];
 const s0=[J[0]+r[0]*HW,J[1]+r[1]*HW],lead=[];for(let d=0;d<=90;d+=10)lead.push([s0[0]+r[0]*d,s0[1]+r[1]*d]);
 const A=lead.at(-1),B=p[14]||p.at(-1),d14=p[18]||p.at(-1),tb=[d14[0]-B[0],d14[1]-B[1]],lb=hy(...tb),D=hy(B[0]-A[0],B[1]-A[1]),bz=[];
 for(let q=1;q<20;q++){const u=q/20,a=(1-u)**3,b=3*u*(1-u)**2,c=3*u*u*(1-u),d=u**3,c1=[A[0]+r[0]*D*.4,A[1]+r[1]*D*.4],c2=[B[0]-tb[0]/lb*D*.4,B[1]-tb[1]/lb*D*.4];bz.push([a*A[0]+b*c1[0]+c*c2[0]+d*B[0],a*A[1]+b*c1[1]+c*c2[1]+d*B[1]])}
 let P={n:h.n,c:false,j:bj,sd,p:[...lead,...bz,...p.slice(15)]};P.p=resample(P.p,false);for(let q=0;q<3;q++){P.p=resample(blur(P.p,false,16,7),false)}
 // 終点: 外から見て最初に、ふつうの道へ直角に近く着ける所
 let e=null;for(let i=P.p.length-3;i>P.p.length*.55;i--){const c=cross(P,i);if(!c||c.ang>.3||c.cls>1)continue;let ok=true;const y0=W.heightAt(...P.p[i]);for(let d=3;d<20;d++){const q=W.roadQuery(...P.p[i-d],20);if(q&&d<17&&q.perp<q.hw+8)ok=false;if(Math.abs(W.smoothHeightAt(...P.p[i-d])-y0)>d*.5+2)ok=false;if(W.waterAt(...P.p[i-d]))ok=false}if(ok){e=c;break}}
 if(!e)console.log('終点なし',h.n);else{P.end=e;P.p=P.p.slice(0,e.i+1);
  // 道のふちまで詰める
  const n=P.p.length,t2=fr(P,n-2),hw=e.q.hw;let q=P.p[n-1];for(let d=0;d<30;d+=.25){const x=P.p[n-1][0]-t2[0]*d,z=P.p[n-1][1]-t2[1]*d,g=W.roadQuery(x,z,30);if(!g||g.perp>g.hw-.6){q=[x,z];break}}
  const dq=v=>(v[0]-q[0])*t2[0]+(v[1]-q[1])*t2[1];while(P.p.length&&dq(P.p.at(-1))>-4)P.p.pop();P.p.push(q);P.p=resample(P.p,false)}
 PS.push(P)}
// 山は切り通し（深さ CUT まで）、道・街・水・線路の上は必ず高く
const low=(P)=>{const hard=[],L=P.p.map((q,i)=>{const [tx,tz]=fr(P,i);let m=-1e9,road=false;for(const o of [-14,-8,0,8,14]){const x=q[0]-tz*o,z=q[1]+tx*o;m=Math.max(m,W.heightAt(x,z));const w=W.waterAt(x,z);if(w){m=Math.max(m,w.level);road=true}const r=W.roadQuery(x,z,20);if(r&&r.perp<r.hw+6)road=true}
 if(W.urban(...q)>.28)road=true;let y=m+8.5,rl=0;for(const L of RL)for(const g of L.pts)if(hy(g[0]-q[0],g[1]-q[1])<26){rl=1;y=Math.max(y,g[2]+8)}hard.push(road||rl?y:m-CUT);return y});P.g=L;
 const n=L.length,lo=L.slice(),g=GR*DS;for(let r=0;r<2;r++){for(let i=P.c?0:1;i<n;i++)lo[i]=Math.min(lo[i],lo[(i-1+n)%n]+g);for(let i=n-(P.c?1:2);i>=0;i--)lo[i]=Math.min(lo[i],lo[(i+1)%n]+g)}const up=env(P,hard);return lo.map((v,i)=>Math.max(v,up[i]))};
const env=(P,L,gr=GR)=>{const n=L.length,y=L.slice();const g=gr*DS;for(let r=0;r<(P.c?2:1);r++){for(let i=P.c?0:1;i<n;i++)y[i]=Math.max(y[i],y[(i-1+n)%n]-g);for(let i=n-(P.c?1:2);i>=0;i--)y[i]=Math.max(y[i],y[(i+1)%n]-g)}return y};
const sm=(P,y,r)=>y.map((_,i)=>{const n=y.length,m=P.c?r:Math.min(r,i,n-1-i);let s=0,w=0;for(let d=-m;d<=m;d++){const g=1-Math.abs(d)/(m+1);s+=y[(i+d+n)%n]*g;w+=g}return s/w});
const hold=(P,L,js)=>{for(const [j,v] of js)for(let d=-9;d<=9;d++){const k=(j+d+L.length)%L.length;L[k]=Math.max(L[k],v)}};
{const L=low(ring);const js=PS.slice(1).map(P=>{let m=0;for(let d=-9;d<=9;d++)m=Math.max(m,L[(P.j+d+L.length)%L.length]);return[P.j,m]});ring.L=L;
 // 合流の前後 60m は水平
 let y=env(ring,L);for(let it=0;it<4;it++){for(const q of js){let m=0;for(let d=-9;d<=9;d++)m=Math.max(m,y[(q[0]+d+L.length)%L.length]);q[1]=m}const T=y.slice();hold(ring,T,js);y=env(ring,T)}
 const ys=sm(ring,y,5);for(const q of js){q[1]=ys[q[0]];for(let d=-6;d<=6;d++)ys[(q[0]+d+L.length)%L.length]=q[1]}ring.y=ys;for(const [j,v] of js)PS.find(P=>P.j===j).yJ=v}
for(const P of PS.slice(1)){const L=low(P),n=L.length;P.L=L.slice();P.yE=P.end?W.roadHeight(...P.p[n-1])+.03:null;
 for(let i=0;i<n;i++){L[i]=Math.max(L[i],P.yJ-i*DS*GR);if(P.end){const d=(n-1-i)*DS,g=L[i]-8.5;L[i]=d<330?Math.min(L[i],P.yE+Math.max(0,d-15)*.062):L[i]}}
 for(let i=0;i<5;i++)L[i]=P.yJ;let y=env(P,L,.072);y=sm(P,y,4);
 // 合流側をぴったり
 const d0=P.yJ-y[4];for(let i=0;i<n;i++)y[i]+=i<5?0:d0*Math.max(0,1-(i-4)/20);for(let i=0;i<5;i++)y[i]=P.yJ;
 if(P.end){y[n-1]=P.yE;y[n-2]=P.yE+.02}P.y=y}
// 出入口: ふつうの道と直角に近く交わる所で、4 つの坂（右側の出口・入口を両方向に）
for(const P of PS){P.r=[];const n=P.p.length;let last=-1e9;const cand=[];
 for(let i=P.c?0:30;i<n-(P.c?0:45);i++){const c=cross(P,i);if(!c||c.ang>.42||c.cls>1)continue;cand.push(c)}
 const uniq=[];for(const c of cand){const l=uniq.at(-1);if(l&&c.i-l.i<4){if(c.q.perp<l.q.perp)uniq[uniq.length-1]=c}else uniq.push(c)}
 for(const c of uniq){if(c.i-last<130||(P.c&&last>=0&&n-c.i+(P.first??0)<130))continue;
  const R=[];
  for(const e of [-1,1])for(const sd of [-1,1]){ // e: 道の手前側 / 向こう側、sd: 左右
   // 外から道へ近づき、最初にふちが触れる所（d2）から、坂の幅が全部道に入る所（d1）まで
   let bot=null,d1=-1,d2=-1;const smp=(d,o2)=>{const f=c.i+e*d/DS,i0=((Math.floor(f)%n)+n)%n,t=f-Math.floor(f),a=P.p[i0],b=P.p[(i0+1)%n],[tx,tz]=fr(P,i0);return[a[0]+(b[0]-a[0])*t-tz*o2,a[1]+(b[1]-a[1])*t+tx*o2]};
   const inr=(d,o2)=>{const g=W.roadQuery(...smp(d,o2),30);return!!g&&g.a===c.q.a&&g.i===c.q.i&&g.perp<g.hw-.3},oc=sd*(HW+.2+RW/2),E3=[-RW/2,-RW/4,0,RW/4,RW/2].map(v=>oc+v);
   for(let d=60;d>-25;d-=.5){const k=E3.filter(o=>inr(d,o)).length;if(k&&d2===-1)d2=d;if(k===5){d1=d;break}}
   if(d1!==-1&&d2!==-1&&d2-d1<14)bot={f:c.i+e*d1/DS,fl:(d2-d1)/DS+.05,x:smp((d1+d2)/2,oc)};
   if(!bot){R.length=0;break}
   const yb=W.roadHeight(...bot.x)+.03,ib=((Math.round(bot.f)%n)+n)%n,D=P.y[ib]-yb,len=Math.max(90,D/.068),top=bot.f+e*((len+70)/DS+bot.fl);
   if(D>17||(!P.c&&(top<25||top>n-40)))break;let ok=true;
   for(let q=1;q<=len/DS;q++){const k=((Math.round(bot.f+e*(q+bot.fl))%n)+n)%n,[tx,tz]=fr(P,k),o=sd*(HW+.2+RW/2),x=P.p[k][0]-tz*o,z=P.p[k][1]+tx*o,u=q*DS/len,yr=P.y[k]-D*(1-u),g=W.smoothHeightAt(x,z),rq=W.roadQuery(x,z,25);
    if(rq&&rq.perp<rq.hw+RW/2&&q>1&&yr-W.roadHeight(x,z)<5.6)ok=false;if(g>yr+1.6)ok=false;const w=W.waterAt(x,z);if(w&&yr<w.level+1)ok=false}
   for(const Q of PS.slice(1))if(P.c){let dd=Math.abs(Q.j-bot.f),d2=Math.abs(Q.j-top);if(Math.min(dd,n-dd)<16||Math.min(d2,n-d2)<16||(Q.j-bot.f)*(Q.j-top)<0)ok=false}
   if(!ok)break;R.push([sd,+top.toFixed(3),+bot.f.toFixed(3),+yb.toFixed(2),e,+bot.fl.toFixed(2)])}
  if(R.length===4){P.r.push(...R);last=c.i;P.first??=c.i;(P.ic||(P.ic=[])).push([P.p[c.i][0]|0,P.p[c.i][1]|0,c.cls])}}
}
for(const P of PS){const cl=P.y.map((y,i)=>y-P.g[i]+8.5),g=P.y.map((y,i)=>i?Math.abs(y-P.y[i-1])/DS:0);console.log(P.n,'点',P.p.length,'半径',rad(P),'余裕min',Math.min(...cl.slice(0,P.c?undefined:-24)).toFixed(1),'高さmax',Math.max(...cl).toFixed(0),'平均',(cl.reduce((a,b)=>a+b)/cl.length).toFixed(1),'坂',Math.max(...g).toFixed(3),'IC',JSON.stringify(P.ic),P.end?'終点cls'+P.end.cls:'')}
for(const P of PS){P.k=[];const n=P.p.length;let on=-1;for(let i=0;i<n;i++){const [tx,tz]=fr(P,i);let c=false;const ch=(o,y)=>{const x=P.p[i][0]-tz*o,z=P.p[i][1]+tx*o;if(W.smoothHeightAt(x,z)>y-1.1)c=true};for(const o of [-9,-5,0,5,9])ch(o,P.y[i]);
 for(const [sd,top,bot,yb] of P.r){const e=Math.sign(top-bot),u=(((i-bot)*e)%n+n)%n;const uu=P.c?Math.min(u,n):(i-bot)*e;const len=(top-bot)*e-7;if((P.c?(uu>n-1.5?0:uu):uu)<-1.5||(uu>len&&!(P.c&&uu>n-1.5)))continue;const t=Math.max(0,Math.min(1,(uu>len?0:uu)/len)),ib=((Math.round(bot)%n)+n)%n,yr=P.y[i]-(P.y[ib]-yb)*(1-t);for(const o of [9,12,15])ch(sd*o,yr)}
 if(c&&on<0)on=i;if((!c||i===n-1)&&on>=0){P.k.push(Math.max(0,on-1),Math.min(n-1,i+1));on=-1}}}
const out=PS.map(P=>({n:P.n,c:P.c?1:0,j:P.j??-1,sd:P.sd??0,p:P.p.flatMap((q,i)=>[Math.round(q[0]*10),Math.round(q[1]*10),Math.round(P.y[i]*100)]),r:P.r,k:P.k}));
// 差分で小さく
for(const o of out){const a=o.p;for(let i=a.length-1;i>=3;i--)a[i]-=a[i-3]}
if(process.argv[3])for(const P of PS)if(P.end){const n=P.y.length;console.log(P.n,P.y.slice(-30).map((v,i)=>v.toFixed(1)+'/'+(P.g[n-30+i]-8.5).toFixed(1)).join(' '))}
fs.writeFileSync('hwydata.js','// 高速道路の線形（tools/hwy/gen.mjs が計算。手で書きかえない）。p: 約 10m ごとの x, z（0.1m）, 高さ（0.01m）の差分。r: 坂 [左右, 上の端, 下の端, 下の高さ, 道の手前-1/向こう1, 道に入る平らな長さ]\nexport const HWY_DATA = '+JSON.stringify(out).replace(/"(\w+)":/g,(m,k)=>k+':')+';\n');
console.log(fs.statSync('hwydata.js').size);
