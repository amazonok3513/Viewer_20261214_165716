'use strict';
// Browser implementation of the QGIS plugin's Japan-area WGS84 MGRS rules.
// Krueger transverse Mercator series (order n^4); equations in PROJ tmerc docs
// and Karney (2011), doi:10.1007/s00190-011-0445-3. No runtime projection library.
const NavigatorCoordinates=(()=>{
  const a=6378137,f=1/298.257223563,e2=f*(2-f),e=Math.sqrt(e2),n=f/(2-f),r=Math.PI/180;
  const n2=n*n,n3=n2*n,n4=n2*n2,A=.9996*a/(1+n)*(1+n2/4+n4/64);
  const alpha=[0,n/2-2*n2/3+5*n3/16+41*n4/180,13*n2/48-3*n3/5+557*n4/1440,61*n3/240-103*n4/140,49561*n4/161280];
  const beta=[0,n/2-2*n2/3+37*n3/96-n4/360,n2/48+n3/15-437*n4/1440,17*n3/480-37*n4/840,4397*n4/161280];
  const COLUMNS=['ABCDEFGH','JKLMNPQR','STUVWXYZ'],ROWS='ABCDEFGHJKLMNPQRSTUV',BANDS='QRST';
  const west=z=>z*6-186, south=b=>16+8*BANDS.indexOf(b);
  const supported=(lat,lon)=>lat>=16&&lat<48&&lon>=120&&lon<156;
  function forward(zone,lat,lon){
    const phi=lat*r,lam=(lon-(zone*6-183))*r;
    const tau=Math.sinh(Math.asinh(Math.tan(phi))-e*Math.atanh(e*Math.sin(phi)));
    const xi=Math.atan2(tau,Math.cos(lam)),eta=Math.asinh(Math.sin(lam)/Math.hypot(tau,Math.cos(lam)));
    let X=xi,Y=eta;for(let j=1;j<=4;j++){X+=alpha[j]*Math.sin(2*j*xi)*Math.cosh(2*j*eta);Y+=alpha[j]*Math.cos(2*j*xi)*Math.sinh(2*j*eta);}
    return [500000+A*Y,A*X];
  }
  function inverse(zone,x,y){
    const X=y/A,Y=(x-500000)/A;let xi=X,eta=Y;
    for(let j=1;j<=4;j++){xi-=beta[j]*Math.sin(2*j*X)*Math.cosh(2*j*Y);eta-=beta[j]*Math.cos(2*j*X)*Math.sinh(2*j*Y);}
    const psi=Math.asinh(Math.sin(xi)/Math.hypot(Math.sinh(eta),Math.cos(xi)));
    let phi=Math.atan(Math.sinh(psi));for(let i=0;i<6;i++){const s=Math.sin(phi),c=Math.cos(phi);phi-=(Math.asinh(Math.tan(phi))-e*Math.atanh(e*s)-psi)*c*(1-e2*s*s)/(1-e2);}
    return [phi/r,zone*6-183+Math.atan2(Math.sinh(eta),Math.cos(xi))/r];
  }
  function encodeUTM(z,b,x,y,p=4){
    if(!Number.isInteger(z)||z<51||z>56||!BANDS.includes(b)||b.length!==1||!Number.isInteger(p)||p<0||p>5||!(x>=100000&&x<900000&&y>=0&&y<10000000))throw Error('UTM座標が対応範囲外です。');
    const prefix=z+b+COLUMNS[(z-1)%3][Math.floor(x/100000)-1]+ROWS[(Math.floor(y/100000)+(z%2===0?5:0))%20];
    if(!p)return prefix;const step=10**(5-p),fmt=v=>String(Math.floor((v%100000)/step)).padStart(p,'0');return prefix+fmt(x)+fmt(y);
  }
  function encode(lat,lon,p=4){if(!supported(lat,lon))throw Error('MGRS対応範囲外（日本周辺）');const z=51+[126,132,138,144,150].filter(x=>lon>=x).length,b=BANDS[[24,32,40].filter(x=>lat>=x).length];return encodeUTM(z,b,...forward(z,lat,lon),p);}
  function clip(poly,axis,bound,lower){const out=[];if(!poly.length)return out;let a=poly[poly.length-1];const inside=p=>lower?p[axis]>=bound:p[axis]<=bound;for(const b of poly){const ia=inside(a),ib=inside(b);if(ia!==ib){const t=(bound-a[axis])/(b[axis]-a[axis]);out.push(a.map((v,i)=>v+t*(b[i]-v)));}if(ib)out.push(b);a=b;}return out;}
  function intersects(z,b,x,y,size){const corners=[[x,y],[x+size,y],[x+size,y+size],[x,y+size]],count=Math.ceil(size/1000);let pts=[];for(let j=0;j<4;j++){const a=corners[j],b=corners[(j+1)%4];for(let i=0;i<count;i++)pts.push(inverse(z,a[0]+(b[0]-a[0])*i/count,a[1]+(b[1]-a[1])*i/count));}for(const [axis,v,lo] of [[0,south(b),true],[0,south(b)+8,false],[1,west(z),true],[1,west(z)+6,false]])pts=clip(pts,axis,v,lo);if(pts.length<3)return false;const [p,q]=pts[0];const area=pts.reduce((v,a,i)=>{const b=pts[(i+1)%pts.length];return v+(a[0]-p)*(b[1]-q)-(a[1]-q)*(b[0]-p);},0);return Math.abs(area)>0;}
  function decode(raw){const code=raw.toUpperCase().replace(/\s/g,''),m=/^(5[1-6])([QRST])([A-HJ-NP-Z])([A-HJ-NP-V])([0-9]{0,10})$/.exec(code);if(!m||m[5].length%2)throw Error('MGRS座標の形式または対応範囲が不正です。');const z=+m[1],b=m[2],cols=COLUMNS[(z-1)%3],col=cols.indexOf(m[3]),row=ROWS.indexOf(m[4]);if(col<0||row<0)throw Error('100kmスクエア識別子が不正です。');const p=m[5].length/2,size=10**(5-p),x=(col+1)*100000+(+m[5].slice(0,p))*size,base=((row-(z%2===0?5:0)+20)%20)*100000+(+m[5].slice(p))*size;const matches=[];for(let y=base;y<6000000;y+=2000000){const ll=inverse(z,x+size/2,y+size/2);if(ll[0]>=south(b)-2&&ll[0]<=south(b)+10&&intersects(z,b,x,y,size))matches.push({lat:ll[0],lon:ll[1],zone:z,x,y,size,code});}if(matches.length!==1)throw Error('指定のゾーン・緯度帯に該当するMGRSセルがありません。');return matches[0];}
  function display(code){const p=(code.length-5)/2;return code.slice(0,3)+' '+code.slice(3,5)+(p?' '+code.slice(5,5+p)+' '+code.slice(5+p):'');}
  function validate(lat,lon){if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85.05112878||Math.abs(lon)>180)throw Error('Web地図の緯度経度範囲外です（緯度±85.05112878度、経度±180度）。');return {lat,lon,kind:'latlon'};}
  function parse(raw){const text=raw.toUpperCase().replace(/[′’]/g,"'").replace(/[″”]/g,'"').replace(/−/g,'-').normalize('NFKC').trim();if(/^\d{1,2}[A-Z]/.test(text.replace(/\s/g,''))){return {...decode(text),kind:'mgrs'};}
    const num='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)',m=new RegExp(`^(${num})(?:\\s*,\\s*|\\s+)(${num})$`).exec(text);if(m)return validate(+m[1],+m[2]);
    const re=/(\d+(?:\.\d+)?)\s*°\s*(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*"\s*)?([NSEW])/g;const hits=[...text.matchAll(re)];if(hits.length===2&&!text.replace(re,'').replace(/[\s,]/g,'')){const vals={};for(const m of hits){const d=+m[1],min=+m[2],sec=+(m[3]||0),axis='NS'.includes(m[4])?'lat':'lon';if(axis in vals||!Number.isInteger(d)||min>=60||sec>=60||(m[3]!==undefined&&!Number.isInteger(min)))throw Error('度分秒・度分の形式が不正です。');vals[axis]=(d+min/60+sec/3600)*('SW'.includes(m[4])?-1:1);}return validate(vals.lat,vals.lon);}
    throw Error('MGRS、緯度, 経度（DD）、または方位記号付きDMS/DDMを入力してください。');}
  return {forward,inverse,encodeUTM,encode,decode,display,parse,supported,west,south,BANDS};
})();
if(typeof module!=='undefined')module.exports=NavigatorCoordinates;
