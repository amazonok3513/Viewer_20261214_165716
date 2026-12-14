'use strict';
// Dynamic grid for the exported Leaflet viewer, not QGIS feature layers.
const NavigatorGrid=(()=>{
  const C=typeof module!=='undefined'?require('./coordinates.js'):NavigatorCoordinates;
  const LIMITS=[[100000,5000000],[10000,800000],[1000,200000],[100,20000],[10,2000]];
  const STYLE={100000:[2.6,5.2,'#171717'],10000:[1.6,3.9,'#d92323'],1000:[.9,2.4,'#202020'],100:[.65,1.8,'#666'],10:[.5,1.3,'#999']};
  const eligible=scale=>LIMITS.filter(a=>Number.isFinite(scale)&&scale>=0&&scale<a[1]).map(a=>a[0]);
  const scaleAt=(lat,z)=>2*Math.PI*6378137*Math.cos(lat*Math.PI/180)/(256*2**z)*96/.0254;
  const name=s=>s>=1000?`${s/1000}km`:`${s}m`;
  const digits=(v,s)=>String(((Math.round(v/s)%(100000/s))+(100000/s))%(100000/s)).padStart(5-Math.log10(s),'0');
  const MAX_LINES=2400,MAX_CELLS=2500,MAX_POINTS=120000;
  function mask(z,w,s,e,n){const corners=[[s,w],[s,e],[n,e],[n,w]],out=[];for(let i=0;i<4;i++){const a=corners[i],b=corners[(i+1)%4],count=Math.max(1,Math.ceil(Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))/.05));for(let j=0;j<count;j++){const t=j/count;out.push(C.forward(z,a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])));}}return out;}
  function intervals(poly,axis,v){const hits=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if((a[axis]<=v&&b[axis]>v)||(b[axis]<=v&&a[axis]>v)){const t=(v-a[axis])/(b[axis]-a[axis]);hits.push(a[1-axis]+t*(b[1-axis]-a[1-axis]));}}hits.sort((a,b)=>a-b);const out=[];for(let i=0;i+1<hits.length;i+=2)if(hits[i+1]-hits[i]>1e-7)out.push([hits[i],hits[i+1]]);return out;}
  function generate(bounds,steps){
    const [w,s,e,n]=bounds, jobs=[];for(let z=51;z<=56;z++)for(const b of C.BANDS){const west=Math.max(w,C.west(z)),east=Math.min(e,C.west(z)+6),south=Math.max(s,C.south(b)),north=Math.min(n,C.south(b)+8);if(west>=east||south>=north)continue;const poly=mask(z,west,south,east,north),xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]);jobs.push({z,b,poly,lo:[Math.min(...xs),Math.min(...ys)],hi:[Math.max(...xs),Math.max(...ys)],west,east,south,north});}
    const lines=[],squares=[],warnings=[];let points=0;
    for(const step of steps){let count=0;for(const j of jobs)for(let a=0;a<2;a++)count+=Math.max(0,Math.floor(j.hi[a]/step)-Math.ceil(j.lo[a]/step)+1);if(count>MAX_LINES){warnings.push(`${name(step)}：線数上限`);continue;}
      const tier=[];let limited=false;
      outer:for(const j of jobs)for(let a=0;a<2;a++)for(let v=Math.ceil(j.lo[a]/step)*step;v<=j.hi[a];v+=step)for(const [from,to] of intervals(j.poly,a,v)){
        // Densify projected lines, so converging UTM axes remain correct on Web Mercator.
        const num=Math.max(1,Math.ceil((to-from)/10000));if(points+num+1>MAX_POINTS){limited=true;break outer;}const path=[];for(let i=0;i<=num;i++){const u=from+(to-from)*i/num;path.push(C.inverse(j.z,a===0?v:u,a===0?u:v));}points+=path.length;tier.push({step,axis:a,value:v,zone:j.z,path});
      }if(limited)warnings.push(`${name(step)}：描画上限`);else lines.push(...tier);
    }
    if(steps.includes(100000)){let count=0;for(const j of jobs){const step=100000;for(let x=Math.floor(j.lo[0]/step)*step;x<j.hi[0];x+=step)for(let y=Math.floor(j.lo[1]/step)*step;y<j.hi[1];y+=step){if(++count>MAX_CELLS)break;const p=C.inverse(j.z,x+step/2,y+step/2);if(p[0]<j.south||p[0]>=j.north||p[1]<j.west||p[1]>=j.east)continue;try{squares.push({p,text:C.display(C.encodeUTM(j.z,j.b,x,y,0))});}catch{ /* outside valid column */ }}}if(count>MAX_CELLS){squares.length=0;warnings.push('100km：識別ラベル上限');}}
    return {lines,squares,warnings,covered:jobs.length>0};
  }
  // Edge intersections of a projected UTM line with the actual screen rectangle.
  function crossings(a,b,w,h){const out=[],dx=b.x-a.x,dy=b.y-a.y;if(Math.abs(dx)>1e-9)for(const [side,x] of [['left',0],['right',w]]){const t=(x-a.x)/dx,y=a.y+t*dy;if(t>=0&&t<=1&&y>=0&&y<=h)out.push({side,x,y});}if(Math.abs(dy)>1e-9)for(const [side,y] of [['top',0],['bottom',h]]){const t=(y-a.y)/dy,x=a.x+t*dx;if(t>=0&&t<=1&&x>=0&&x<=w)out.push({side,x,y});}return out;}
  function attach(map,canvas,toggle,status){
    const ctx=canvas.getContext('2d');let frame=null,raf=0,force=false;const covered=(a,b)=>a&&a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];
    function draw(){raf=0;const sz=map.getSize(),w=sz.x,h=sz.y,dpr=Math.min(window.devicePixelRatio||1,2);if(w<=0||h<=0)return;if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
      const center=map.getCenter(),scale=scaleAt(center.lat,map.getZoom()),steps=eligible(scale);status.textContent=`参考縮尺 1:${Math.round(scale).toLocaleString('ja-JP')}`;
      if(!toggle.checked||!steps.length){frame=null;force=false;status.textContent+=toggle.checked?'／グリッド対象縮尺外':'／グリッドOFF';return;}
      const bounds=map.getBounds(),b=[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()];
      if(force||!frame||frame.key!==steps.join(',')||!covered(frame.bounds,b)){const padX=(b[2]-b[0])*.18,padY=(b[3]-b[1])*.18,box=[b[0]-padX,b[1]-padY,b[2]+padX,b[3]+padY];frame={...generate(box,steps),bounds:box,key:steps.join(',')};}force=false;
      if(!frame.covered){status.textContent+='／日本周辺の対応範囲外';return;}status.textContent+='／'+name(steps.at(-1))+(frame.warnings.length?'／'+frame.warnings.join('、'):'');
      const project=p=>map.latLngToContainerPoint(p),hits=[],seen=new Set(),occupied=[];
      // A floating desktop footer occupies part of the map. Reserve its actual rectangle
      // for labels only; do not move the geographic edge intersections or grid lines.
      const footer=document.querySelector('footer'),origin=canvas.getBoundingClientRect();
      if(footer){const r=footer.getBoundingClientRect();if(r.width&&r.height&&r.left<origin.left+w&&r.right>origin.left&&r.top<origin.top+h&&r.bottom>origin.top)occupied.push({x:r.left-origin.left-3,y:r.top-origin.top-3,w:r.width+6,h:r.height+6});}
      // Fine first, coarse on top. Canvas overlay does not intercept taps.
      for(const step of [...steps].reverse()){const [width,halo,color]=STYLE[step];ctx.beginPath();for(const item of frame.lines){if(item.step!==step)continue;const p=item.path.map(project);ctx.moveTo(p[0].x,p[0].y);for(let i=1;i<p.length;i++){ctx.lineTo(p[i].x,p[i].y);if(step===steps.at(-1)&&step!==100000)for(const hit of crossings(p[i-1],p[i],w,h)){const key=[item.zone,item.axis,item.value,hit.side].join('/');if(!seen.has(key)){seen.add(key);hits.push({...hit,axis:item.axis,text:digits(item.value,step)});}}}}ctx.lineJoin='round';ctx.lineWidth=halo;ctx.strokeStyle='rgba(255,255,255,.9)';ctx.stroke();ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();}
      function label(text,x,y,color,size,box=false){ctx.font=`bold ${size}px Arial,sans-serif`;const tw=ctx.measureText(text).width+8,th=size+6,r={x:x-tw/2,y:y-th/2,w:tw,h:th};if(r.x<0||r.y<0||r.x+r.w>w||r.y+r.h>h||occupied.some(o=>r.x<o.x+o.w&&r.x+r.w>o.x&&r.y<o.y+o.h&&r.y+r.h>o.y))return;occupied.push(r);ctx.textAlign='center';ctx.textBaseline='middle';if(box){ctx.fillStyle='rgba(255,255,255,.75)';ctx.fillRect(r.x,r.y,r.w,r.h);}else{ctx.strokeStyle='white';ctx.lineWidth=3;ctx.strokeText(text,x,y);}ctx.fillStyle=color;ctx.fillText(text,x,y);}
      const font=w<450?12:14;for(const hit of hits){ctx.font=`bold ${font}px Arial,sans-serif`;const half=ctx.measureText(hit.text).width/2+5;let x=hit.x,y=hit.y;if(hit.side==='left')x=half;if(hit.side==='right')x=w-half;if(hit.side==='top')y=font/2+4;if(hit.side==='bottom')y=h-font/2-23; // attribution/scale reserved
        // Avoid zoom buttons and attribution, not the geographic edge crossing itself.
        if(x<42&&y<86||y>h-22)continue;label(hit.text,x,y,hit.axis===0?'#d00000':'#0048c5',font);}
      for(const square of frame.squares){const p=project(square.p);if(p.x>44&&p.y>24&&p.y<h-30)label(square.text,p.x,p.y,'#111',font+1,true);}
      // Keep feature popups legible even though the grid uses a container-space canvas.
      for(const pop of map.getContainer().querySelectorAll('.leaflet-popup')){const r=pop.getBoundingClientRect();ctx.clearRect(r.left-origin.left-8,r.top-origin.top-8,r.width+16,r.height+16);}
    }
    function schedule(rebuild=false){force=force||rebuild;if(!raf)raf=requestAnimationFrame(()=>{try{draw();}catch(err){raf=0;frame=null;ctx.clearRect(0,0,canvas.width,canvas.height);status.textContent='グリッド描画エラー';console.error(err);}});}
    map.on('move zoom resize',()=>schedule());map.on('moveend zoomend popupopen popupclose',()=>schedule());toggle.addEventListener('change',()=>schedule(true));
    if(typeof ResizeObserver!=='undefined'){const footer=document.querySelector('footer');if(footer)new ResizeObserver(()=>schedule()).observe(footer);}
    schedule(true);
    return {refresh:()=>schedule(true)};
  }
  return {eligible,scaleAt,name,digits,intervals,generate,crossings,attach};
})();
if(typeof module!=='undefined')module.exports=NavigatorGrid;
