'use strict';
// Web Viewer Export template for QGIS MGRS Navigator; independent of Mapbox project.
const byId=id=>document.getElementById(id);
function dms(value,lat){
  const n=Math.round(Math.abs(value)*3600),d=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;
  return `${d}°${String(m).padStart(2,'0')}'${String(s).padStart(2,'0')}"${lat?(value<0?'S':'N'):(value<0?'W':'E')}`;
}
function dd(lat,lng){return `${lat.toFixed(7)}, ${lng.toFixed(7)}`;}
function validateConfig(config){
  if(config.schemaVersion!==1||!Array.isArray(config.bounds)||config.bounds.length!==4||!config.bounds.every(Number.isFinite)||!Array.isArray(config.layers))throw Error('config.json の形式が不正です。');
  const [w,s,e,n]=config.bounds;if(!(w>=-180&&w<e&&e<=180&&s>=-85.051129&&s<n&&n<=85.051129))throw Error('地図の表示範囲が不正です。');
  const ids=new Set();for(const layer of config.layers){if(!/^layer_\d{3,}$/.test(layer.id)||ids.has(layer.id)||layer.url!==`layers/${layer.id}.geojson`||!/^#[0-9a-f]{6}$/i.test(layer.color))throw Error('レイヤ設定が不正です。');ids.add(layer.id);}
  return config;
}
function popup(feature,name){
  // Never interpret QGIS attributes or layer titles as HTML.
  const root=document.createElement('div'),head=document.createElement('strong');head.textContent=name;root.append(head);
  const dl=document.createElement('dl');for(const [key,value] of Object.entries(feature.properties||{})){const dt=document.createElement('dt'),desc=document.createElement('dd');dt.textContent=key;desc.textContent=value===null?'—':String(value);dl.append(dt,desc);}root.append(dl);return root;
}
async function json(url){const r=await fetch(url,{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}
async function start(){
  const notice=byId('notice'),say=text=>notice.textContent=text;
  if(location.protocol==='file:')throw Error('HTMLの直接起動ではなく、フォルダ一式をHTTP(S)サーバーに配置してください。');
  if(typeof L==='undefined')throw Error('地図ライブラリを読み込めません。ネットワークまたはCDNへのアクセスを確認してください。');
  const cfg=validateConfig(await json('config.json'));
  byId('project-title').textContent=cfg.title;document.title=cfg.title+' | MGRS Navigator Viewer';
  const map=L.map('map',{maxZoom:22,minZoom:2,worldCopyJump:true,zoomAnimation:false});
  const [w,s,e,n]=cfg.bounds;map.fitBounds([[s,w],[n,e]],{animate:false});
  const attribution='<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">国土地理院</a>';
  const base={pale:L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',{maxNativeZoom:18,maxZoom:22,attribution}),photo:L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',{maxNativeZoom:18,maxZoom:22,attribution})};
  let active=base.pale;active.addTo(map);let tileError=false;
  Object.values(base).forEach(layer=>layer.on('tileerror',()=>{if(layer===active&&!tileError){tileError=true;say('背景地図の一部を取得できません。通信状況・提供範囲を確認してください。');}}));
  document.querySelectorAll('input[name=base]').forEach(input=>input.addEventListener('change',()=>{if(input.checked&&base[input.value]!==active){map.removeLayer(active);active=base[input.value];tileError=false;say('');active.addTo(map);}}));
  L.control.scale({imperial:false}).addTo(map);
  const menu=byId('menu'),settings=byId('settings');
  function setMenu(open){settings.hidden=!open;menu.setAttribute('aria-expanded',String(open));}
  menu.addEventListener('click',()=>setMenu(settings.hidden));
  const C=NavigatorCoordinates,M=NavigatorMeasure;
  NavigatorGrid.attach(map,byId('grid-canvas'),byId('grid-enabled'),byId('grid-status'));
  let latestCode='';
  function center(){const p=map.getCenter().wrap();byId('center').textContent=dms(p.lat,true)+'  '+dms(p.lng,false);byId('dd').textContent=dd(p.lat,p.lng);const el=byId('mgrs');el.replaceChildren();latestCode='';try{latestCode=C.encode(p.lat,p.lng,4);el.append(document.createTextNode(latestCode.slice(0,3)+' '+latestCode.slice(3,5)+' '));for(const [cls,t] of [['east',latestCode.slice(5,9)],['north',latestCode.slice(9)]]){const span=document.createElement('span');span.className=cls;span.textContent=t;el.append(span,document.createTextNode(' '));}}catch{el.textContent='MGRS 対応範囲外';}byId('copy-mgrs').disabled=!latestCode;}
  map.on('move zoom',center);center();
  for(const [id,get] of [['copy',p=>dd(p.lat,p.lng)],['copy-dms',p=>dms(p.lat,true)+', '+dms(p.lng,false)],['copy-mgrs',p=>C.encode(p.lat,p.lng,4)]]){if(id!=='copy-mgrs')byId(id).disabled=false;byId(id).addEventListener('click',async()=>{const p=map.getCenter().wrap();try{await navigator.clipboard.writeText(get(p));say('座標をコピーしました。');}catch{say('コピーできません。画面下部の座標を選択してコピーしてください。');}});}
  // GPS is opt-in. Keep only the latest fix in memory; never log or upload it.
  let watch=null,follow=false,fix=null,positionMarker=null,accuracyCircle=null,gpsMoving=false,gpsToken=0;
  const gps=byId('gps'),gpsStop=byId('gps-stop'),gpsStatus=byId('gps-status');gps.disabled=false;map.createPane('gps-live').style.zIndex='615';
  function gpsUI(){gpsStop.hidden=watch===null;byId('gps-label').textContent=watch===null?'現在位置':follow?'追従中':'現在位置へ';byId('position-mode').textContent=follow&&fix?'地図中央（GPS追従）':'地図中央（WGS84）';}
  function stopGPS(){gpsToken++;if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;follow=false;fix=null;if(positionMarker)map.removeLayer(positionMarker);if(accuracyCircle)map.removeLayer(accuracyCircle);positionMarker=accuracyCircle=null;gpsStatus.textContent='';gpsUI();}
  function pauseFollow(){if(follow){follow=false;gpsUI();if(fix)gpsStatus.textContent=`GPS取得中・追従解除／精度 約${Math.round(fix.accuracy)}m`;}}
  function goGPS(first){if(!fix)return;gpsMoving=true;try{map.setView([fix.latitude,fix.longitude],first?Math.max(map.getZoom(),15):map.getZoom(),{animate:false});}finally{gpsMoving=false;}gpsUI();}
  gps.addEventListener('click',()=>{if(!navigator.geolocation||!window.isSecureContext){say('現在位置の取得にはHTTPS（またはlocalhost）と位置情報許可が必要です。');return;}if(measuring)endMeasure();if(watch!==null){follow=true;goGPS(true);gpsUI();return;}
    follow=true;gpsStatus.textContent='現在位置を取得しています…';const token=++gpsToken;
    try{watch=navigator.geolocation.watchPosition(p=>{if(token!==gpsToken)return;const c=p.coords;if(!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||!Number.isFinite(c.accuracy)||c.accuracy<0||Math.abs(c.latitude)>85.05112878){stopGPS();say('現在位置が地図の表示範囲外です。');return;}const first=!fix;fix=c;const a=[c.latitude,c.longitude];if(!positionMarker){accuracyCircle=L.circle(a,{pane:'gps-live',radius:c.accuracy,color:'#2176b8',weight:1,fillOpacity:.12,interactive:false}).addTo(map);positionMarker=L.circleMarker(a,{pane:'gps-live',radius:7,color:'#fff',weight:2,fillColor:'#2176b8',fillOpacity:1,interactive:false}).addTo(map);}else{accuracyCircle.setLatLng(a).setRadius(c.accuracy);positionMarker.setLatLng(a);}if(follow)goGPS(first);gpsStatus.textContent=`GPS ${follow?'追従中':'取得中・追従解除'}／精度 約${Math.round(c.accuracy)}m`;gpsUI();},err=>{if(token!==gpsToken)return;stopGPS();say('現在位置を取得できません：'+err.message);},{enableHighAccuracy:true,timeout:15000,maximumAge:0});gpsUI();}catch(err){stopGPS();say('現在位置を取得できません：'+err.message);}
  });
  gpsStop.addEventListener('click',()=>{stopGPS();say('GPSを停止しました。');});map.on('dragstart zoomstart movestart',()=>{if(!gpsMoving)pauseFollow();});window.addEventListener('pagehide',stopGPS);
  byId('search-form').addEventListener('submit',ev=>{ev.preventDefault();const error=byId('search-error');error.textContent='';say('');try{const target=C.parse(byId('search').value);pauseFollow();if(measuring)endMeasure();map.closePopup();const here=map.getCenter().wrap();if(target.kind==='mgrs'&&target.size===10&&latestCode===target.code||Math.abs(here.lat-target.lat)<5.1e-8&&Math.abs(here.lng-target.lon)<5.1e-8){say('指定された座標は現在の表示位置です。');}else{map.setView([target.lat,target.lon],map.getZoom(),{animate:false});say(target.kind==='mgrs'?'指定グリッドの中心へ移動しました。':'指定座標へ移動しました。');}setMenu(false);byId('search').blur();byId('search-section').open=false;syncKeyboard();}catch(err){error.textContent=err.message;}});
  // Measurements are transient view annotations, not edits to exported layers.
  const touchMeasure=window.matchMedia('(pointer:coarse), (hover:none)');
  const add=byId('measure-add'),measureStart=byId('measure-start');
  const panel=byId('measure-panel'),result=byId('measure-result'),help=byId('measure-help'),undo=byId('measure-undo');
  let measuring=false;const session=M.createSession();const measurePane=map.createPane('measurement');measurePane.style.zIndex='620';const measureGroup=L.layerGroup().addTo(map);
  function renderMeasure(message=''){
    const points=session.points,value=session.value;measureGroup.clearLayers();
    const opts={pane:'measurement',color:'#e27b16',weight:3,interactive:false};
    if(points.length>=2){
      if(value.area!==null){L.polygon(points,{...opts,stroke:false,fillColor:'#e27b16',fillOpacity:.17}).addTo(measureGroup);
        const closing=[points.at(-1),points[0]];L.polyline(closing,{...opts,color:'#fff',weight:5,dashArray:'5 7'}).addTo(measureGroup);L.polyline(closing,{...opts,weight:2,dashArray:'5 7'}).addTo(measureGroup);}
      L.polyline(points,{...opts,color:'#fff',weight:7}).addTo(measureGroup);L.polyline(points,opts).addTo(measureGroup);
    }
    points.forEach((p,i)=>L.circleMarker(p,{...opts,radius:i===0?8:5,color:i===0?'#fff':'#e27b16',fillColor:i===0?'#e27b16':'#fff',fillOpacity:1}).addTo(measureGroup));
    result.textContent='距離：'+(points.length>=2?M.formatDistance(value.length):'—')+'\n面積：'+(value.area!==null?M.formatArea(value.area):points.length>=3?'算出不可':'—');
    help.textContent=message||(points.length>=3&&value.area===null?'自己交差・面積のない図形は算出できません':touchMeasure.matches?`${points.length}点・十字に合わせて1点追加`:`${points.length}点・地図をクリックして追加`);
    add.disabled=points.length>=200;add.hidden=false;undo.disabled=!points.length;
  }
  function endMeasure(){measuring=false;session.clear();byId('map').classList.remove('measuring');measureGroup.clearLayers();panel.hidden=true;document.body.classList.remove('measure-active');measureStart.setAttribute('aria-expanded','false');measureStart.setAttribute('aria-pressed','false');}
  function beginMeasure(){pauseFollow();map.closePopup();session.clear();measuring=true;byId('map').classList.add('measuring');panel.hidden=false;document.body.classList.add('measure-active');measureStart.setAttribute('aria-expanded','true');measureStart.setAttribute('aria-pressed','true');byId('search-section').open=false;setMenu(false);say('');renderMeasure();}
  measureStart.addEventListener('click',()=>{if(measuring){endMeasure();return;}beginMeasure();});
  undo.addEventListener('click',()=>{session.undo();renderMeasure();});
  byId('measure-clear').addEventListener('click',()=>{session.clear();renderMeasure();});
  add.addEventListener('click',()=>{if(!measuring)return;const p=map.getCenter().wrap();renderMeasure(session.add([p.lat,p.lng]));});
  touchMeasure.addEventListener('change',()=>{if(measuring)renderMeasure();});
  map.on('click',ev=>{if(!measuring||touchMeasure.matches)return;const p=ev.latlng.wrap();renderMeasure(session.add([p.lat,p.lng]));});
  // Public hazard overlays are optional; failure does not block the exported map.
  NavigatorHazards.attach(map,json).catch(e=>{console.warn('[MGRS Navigator] ハザード設定取得失敗',e);byId('hazard-layers').textContent='ハザード設定を取得できません：'+e.message;});
  const failures=[];const list=byId('layers');
  // QGIS lists topmost first; distinct panes preserve drawing order even after toggling.
  for(const [index,entry] of cfg.layers.entries()){
    const row=document.createElement('label'),check=document.createElement('input'),swatch=document.createElement('span'),name=document.createElement('span');check.type='checkbox';check.disabled=true;swatch.className='swatch';swatch.style.backgroundColor=entry.color;name.textContent=`${entry.name} (${entry.featureCount})`;row.append(check,swatch,name);list.append(row);
    try{
      const data=await json(entry.url);if(data.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('GeoJSON形式が不正です。');
      const pane='export-'+entry.id;map.createPane(pane).style.zIndex=String(410+Math.min(cfg.layers.length-index,180));
      const style={pane,color:entry.color,weight:2,fillColor:entry.color,fillOpacity:.25};
      const group=L.geoJSON(data,{pane,style:()=>style,pointToLayer:(f,p)=>L.circleMarker(p,{...style,radius:6,fillOpacity:.85}),onEachFeature:(f,l)=>{l.bindPopup(()=>popup(f,entry.name));}});
      check.checked=!!entry.visible;if(check.checked)group.addTo(map);check.disabled=false;check.addEventListener('change',()=>check.checked?group.addTo(map):map.removeLayer(group));
    }catch(e){name.textContent+=` — 読込失敗`;name.className='layer-error';failures.push(entry.name);}
  }
  if(failures.length)say('レイヤを取得できません：'+failures.join('、'));else if(!tileError&&notice.textContent==='地図を読み込んでいます…')say('');
  if(!cfg.layers.length)list.textContent='出力レイヤなし';
  if(typeof ResizeObserver!=='undefined'){
    new ResizeObserver(()=>map.invalidateSize({pan:true,animate:false})).observe(byId('map'));
    new ResizeObserver(()=>document.body.style.setProperty('--header-height',document.querySelector('header').offsetHeight+'px')).observe(document.querySelector('header'));
  }
  // Mobile keyboards often shrink only the visual viewport. Keep the entire search form accessible.
  const search=byId('search'),searchForm=byId('search-form'),viewport=window.visualViewport;
  function syncKeyboard(){
    const focus=document.activeElement===search||searchForm.contains(document.activeElement)||document.body.classList.contains('search-keyboard'),small=byId('search-section').open&&focus&&viewport&&viewport.height<window.innerHeight-80;
    document.body.classList.toggle('search-keyboard',!!small);
    if(small){document.body.style.setProperty('--visible-height',Math.floor(viewport.height)+'px');searchForm.scrollIntoView({block:'nearest',inline:'nearest'});}
    else document.body.style.removeProperty('--visible-height');
  }
  byId('search-section').addEventListener('toggle',syncKeyboard);search.addEventListener('focus',syncKeyboard);search.addEventListener('blur',syncKeyboard);viewport?.addEventListener('resize',syncKeyboard);window.addEventListener('resize',syncKeyboard);
}
if(typeof module!=='undefined')module.exports={dms,dd,validateConfig};
else start().catch(e=>{byId('notice').textContent='表示できません：'+e.message;});
