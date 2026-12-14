'use strict';
// Use official raster tiles unchanged. A source link replaces the embedded legend.
const NavigatorHazards=(()=>{
  const warning='未着色でも安全とは限りません。公式資料を確認してください。';
  function validate(cfg){
    if(cfg?.schemaVersion!==1||!Array.isArray(cfg.layers)||!cfg.layers.length||cfg.layers.length>30)throw Error('ハザード設定形式が不正です。');
    const seen=new Set();
    for(const h of cfg.layers){
      if(!/^[a-z][a-z0-9_-]*$/.test(h.id)||seen.has(h.id)||!h.name||!h.group||!h.creator||!h.provider||!h.coverage||!h.updated||!h.condition||!h.note)throw Error('ハザード定義が不正です。');seen.add(h.id);
      for(const key of ['source','terms',...(h.requiresTerms?['extraTerms']:[])])if(!/^https:\/\/(disaportal\.gsi\.go\.jp|nlftp\.mlit\.go\.jp)\//.test(h[key]||''))throw Error('公式参照先が不正です。');
      if(h.available===false||!/^https:\/\/disaportaldata\.gsi\.go\.jp\/raster\/[a-z0-9_]+\/\{z\}\/\{x\}\/\{y\}\.png$/.test(h.url)||h.minNativeZoom!==2||h.maxNativeZoom!==17)throw Error('公式タイル設定が不正です。');
    }return cfg;
  }
  function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
  function link(url,text){const a=el('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
  async function attach(map,json){
    const cfg=validate(await json('hazards.json')),list=document.getElementById('hazard-layers');
    list.replaceChildren();const active=new Map();let accepted=false;
    const pane=map.createPane('hazards');pane.style.zIndex='350';pane.style.pointerEvents='none';
    const group=el('div',undefined,'hazard-sub');let soilAdded=false;
    const opacity=el('div',undefined,'hazard-opacity');const opacityLabel=el('label','不透明度');opacityLabel.htmlFor='hazard-opacity-all';const range=el('input');range.id='hazard-opacity-all';range.type='range';range.min='0';range.max='100';range.value='50';range.setAttribute('aria-label','ハザードマップ共通不透明度');const value=el('output','50%');value.htmlFor='hazard-opacity-all';opacity.append(opacityLabel,range,value);list.append(opacity);
    range.addEventListener('input',()=>{value.textContent=range.value+'%';for(const state of active.values())state.tile.setOpacity(Number(range.value)/100);});
    for(const h of cfg.layers){
      let target=list;
      if(h.group==='土砂災害'){
        if(!soilAdded){const head=el('div',undefined,'hazard-heading');head.append(el('strong','土砂災害（現象別）'),link(h.extraTerms,'利用条件'));list.append(head,group);soilAdded=true;}target=group;
      }
      const row=el('div',undefined,'hazard-row'),label=el('label'),check=el('input');check.type='checkbox';label.append(check,el('span',h.name));const source=link(h.source,'出典');source.setAttribute('aria-label',h.name+'の出典');source.title=warning;row.append(label,source);target.append(row);
      check.addEventListener('change',()=>{
        if(check.checked){
          // The portal requires agreement to prefectural terms. No persistent consent checkbox;
          // an explicit first-use confirmation in this page session preserves that requirement.
          if(h.requiresTerms&&!accepted){accepted=window.confirm('土砂災害データ：国土数値情報の利用規約・都道府県別の利用条件を確認し、同意して利用しますか？\n未確認の場合はキャンセルし、「利用条件」を開いてください。');if(!accepted){check.checked=false;return;}}
          const state={failed:false};const tile=L.tileLayer(h.url,{pane:'hazards',opacity:Number(range.value)/100,minNativeZoom:h.minNativeZoom,maxNativeZoom:h.maxNativeZoom,maxZoom:22,noWrap:true,attribution:'<a href="https://disaportal.gsi.go.jp/hazardmap/copyright/opendata.html" target="_blank" rel="noopener noreferrer">出典：ハザードマップポータルサイト</a>'+(h.requiresTerms?'・国土数値情報（令和7年度土砂災害警戒区域）をもとに国土地理院が加工':'')});
          state.tile=tile;active.set(h.id,state);tile.on('loading',()=>{state.failed=false;});tile.on('tileerror',()=>{if(!state.failed)console.warn('[MGRS Navigator] ハザードタイル取得失敗: '+h.id+' / '+h.name);state.failed=true;});tile.addTo(map);
        }else{const state=active.get(h.id);if(state){active.delete(h.id);map.removeLayer(state.tile);}}
      });
    }
    const terms=el('div',undefined,'hazard-terms');terms.append(link(cfg.layers[0].terms,'利用規約'));list.append(terms);
  }
  return {validate,attach,warning};
})();
if(typeof module!=='undefined')module.exports=NavigatorHazards;
