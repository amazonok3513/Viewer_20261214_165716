'use strict';
const NavigatorMeasure=(()=>{
  const R=6371008.8,rad=Math.PI/180;
  function distance(a,b){const x=(b[0]-a[0])*rad,y=(b[1]-a[1])*rad,p=a[0]*rad,q=b[0]*rad;const h=Math.sin(x/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(y/2)**2;return 2*R*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
  const vec=p=>{const a=p[0]*rad,b=p[1]*rad;return [Math.cos(a)*Math.cos(b),Math.cos(a)*Math.sin(b),Math.sin(a)];};
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  // Signed spherical triangle excess, stable for small polygons.
  function area(points){if(points.length<3)return 0;const a=vec(points[0]);let sum=0;for(let i=1;i<points.length-1;i++){const b=vec(points[i]),c=vec(points[i+1]);sum+=2*Math.atan2(dot(a,cross(sub(b,a),sub(c,a))),1+dot(a,b)+dot(b,c)+dot(c,a));}let v=Math.abs(sum)%(4*Math.PI);return Math.min(v,4*Math.PI-v)*R*R;}
  function simple(points){if(points.length<3)return false;const p=points.map(a=>[a[0],((a[1]-points[0][1]+540)%360)-180]);const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);const on=(a,b,c)=>Math.abs(orient(a,b,c))<1e-15&&c.every((v,i)=>v>=Math.min(a[i],b[i])-1e-12&&v<=Math.max(a[i],b[i])+1e-12);const intersect=(a,b,c,d)=>{const x=orient(a,b,c),y=orient(a,b,d),z=orient(c,d,a),w=orient(c,d,b);return x*y<0&&z*w<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);};for(let i=0;i<p.length;i++){if(distance(points[i],points[(i+1)%p.length])<.01)return false;for(let j=i+1;j<p.length;j++){if(j===i+1||i===0&&j===p.length-1)continue;if(intersect(p[i],p[(i+1)%p.length],p[j],p[(j+1)%p.length]))return false;}}return area(points)>.0001;}
  const formatDistance=d=>d>=1000?`${(d/1000).toFixed(2)}km`:`${Math.round(d).toLocaleString('ja-JP')}m`;
  const formatArea=a=>a>=1000000?`${(a/1000000).toFixed(2)}km²`:a>=10000?`${(a/10000).toFixed(2)}ha`:`${Math.round(a).toLocaleString('ja-JP')}㎡`;
  function length(points,closed=false){let sum=0;for(let i=1;i<points.length;i++)sum+=distance(points[i-1],points[i]);if(closed&&points.length>=3)sum+=distance(points.at(-1),points[0]);return sum;}
  // Keep the open path and the virtual polygon independent. No explicit closure state.
  function createSession(){let points=[],value={length:0,area:null};
    function update(){value={length:length(points),area:points.length>=3&&simple(points)?area(points):null};}
    return {
      get points(){return points.map(p=>p.slice());},
      add(p){if(points.length>=200)return '200点上限です。1点戻すかクリアしてください。';if(points.some(q=>distance(q,p)<.01))return '同じ点は追加できません。';points.push(p.slice());update();return '';},
      undo(){points.pop();update();},clear(){points=[];update();},
      get value(){return {...value};}
    };
  }
  return {distance,area,simple,formatDistance,formatArea,length,createSession};
})();
if(typeof module!=='undefined')module.exports=NavigatorMeasure;
