// Cosmetics use server inventory. No ownership or purchases are stored in the browser.
async function bindGiftCategoryTabs(form, {initial, serial, account, initialOwned, inventory, groups}) {
 const ui = form._giftUI, section = form.closest('.gift-dialog'), list = form.querySelector('.gift-options');
 const ordinary = list.querySelector('.gift-ordinary-products'), stored = list.querySelector('.gift-owned');
 const extra = list.querySelector('.gift-decoration-products');
 let category = '', revision = 0, selected = null, period = initial?.period || 'P7D';
 const scrollPositions = new Map();
 const active = () => form.isConnected && serial === giftDialogSerial && account === me?.id;
 function select(p, item = null) {
  selected = {p, item};
  const options = shopProductPeriods(p, catalog.periods);
  if (item) period = item.period;
  else if (!options.some(([code]) => code === period)) period = options[0]?.[0];
  extra.querySelectorAll('[data-gift-decoration-index]').forEach(button => {
   const pressed = button.dataset.giftDecorationKey === (item?.id || p.sku);
   button.classList.toggle('selected', pressed);
   button.setAttribute('aria-pressed', String(pressed));
  });
  ui.setDecoration({...selected, period, periods:catalog.periods, setPeriod(value) {
   if (form._busy || item || !options.some(([code]) => code === value)) return;
   period = value;
   select(p);
  }});
 }
 let catalog;
 function storedDecorations(items, products) {
  const bySku = new Map(products.map(p => [p.sku,p])), variants = new Map();
  for (const row of items) {
   const p = bySku.get(row.item_key);
   if (!row.giftable || !row.available || !p) continue;
   const key = p.sku + ':' + row.period_code;
   let entry = variants.get(key);
   if (!entry) {
    entry = {p, item:{id:row.id, ids:[], period:row.period_code}};
    variants.set(key,entry);
   }
   if (initial?.inventoryId === row.id) { entry.item.id = row.id; entry.item.ids.unshift(row.id); }
   else entry.item.ids.push(row.id);
  }
  return [...variants.values()];
 }
 async function show(key, first = false) {
  if (form._busy || initial?.roomGift && key !== 'gifts') return;
  if (category === key && !first) return;
  if (category) scrollPositions.set(category,list.scrollTop);
  category = key;
  const version = ++revision;
  selected = null;
  formError(form).textContent = '';
  section.querySelectorAll('[data-gift-category]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.giftCategory === key)));
  ordinary.hidden = key !== 'gifts'; stored.hidden = key !== 'inventory'; extra.hidden = key === 'gifts';
  extra.innerHTML = '';
  ui.setCategory(key,first);
  const restore = () => { list.scrollTop = scrollPositions.get(key) || 0; form._giftMeasure?.(); };
  restore();
  if (key === 'gifts') return;
  try {
   if (!catalog) {
    extra.innerHTML = '<p class="gift-owned-empty" role="status">불러오는 중…</p>';
    const value = await api('/api/decorations','GET',undefined,{fresh:true});
    if (!active() || version !== revision) return;
    catalog = value;
   }
   const storedTab = key === 'inventory';
   const kind = key === 'frames' ? 'PROFILE_FRAME' : 'TALKING_ROOM_THEME';
   const items = storedTab ? storedDecorations(catalog.inventory || [], catalog.products) :
    catalog.products.filter(p => p.kind === kind && shopProductPeriods(p,catalog.periods).length).map(p => ({p}));
   function card({p,item},index) {
    const image = p.assetPaths.thumbnail || p.assetPaths.roomCard || p.assetPaths.overlay;
    const starting = shopProductPeriods(p,catalog.periods)[0], suffix = item ? '×'+number(item.ids.length) :
     shopPrice(p.periodPrices[starting[0]],p.currency)+' / '+esc(starting[1]);
    const variant = item && catalog.periods[item.period] ? esc(p.name+' '+catalog.periods[item.period]+' '+item.ids.length+'개') : '';
    const description = variant ? ' aria-label="'+variant+'" title="'+variant+'"' : '';
    return `<button type="button" class="gift-choice" data-gift-decoration-index="${index}" data-gift-decoration-key="${esc(item?.id || p.sku)}" aria-pressed="false"${description}>${giftArt({image})}<strong title="${esc(p.name)}">${esc(p.name)}</strong><span>${suffix}</span></button>`;
   }
   if (storedTab) {
    const cardsFor = kind => items.map((entry,i) => entry.p.kind === kind ? card(entry,i) : '').join('');
    extra.innerHTML = giftInventorySection('테두리',cardsFor('PROFILE_FRAME')) + giftInventorySection('테마',cardsFor('TALKING_ROOM_THEME'));
    if (!items.length && !groups.length && !inventory.error) extra.innerHTML = '<p class="gift-owned-empty">선물할 수 있는 상품이 없습니다.</p>';
   } else extra.innerHTML = items.length ? '<div class="gift-catalog">'+items.map(card).join('')+'</div>' : '<p class="gift-owned-empty">선물할 상품이 없습니다.</p>';
   extra.querySelectorAll('[data-gift-decoration-index]').forEach(b => b.onclick = () => {
    if (form._busy) return;
    const {p,item} = items[Number(b.dataset.giftDecorationIndex)];
    formError(form).textContent = '';
    select(p,item);
   });
   const choice = storedTab ? first && items.find(v => v.item.id === initial?.inventoryId) :
    items.find(v => v.p.sku === initial?.sku) || items[0];
   if (choice) select(choice.p,choice.item);
   restore();
  } catch (error) {
   if (!active() || version !== revision) return;
   extra.innerHTML = '<p class="gift-owned-empty" role="alert">'+esc(error.message)+' <button type="button" class="text-link" data-gift-decorations-retry>다시 불러오기</button></p>';
   extra.querySelector('[data-gift-decorations-retry]').onclick = () => show(key,true);
   restore();
  }
 }
 section.querySelectorAll('[data-gift-category]').forEach(b => b.onclick = () => show(b.dataset.giftCategory));
 form.querySelectorAll('[data-owned-gift]').forEach(b => b.addEventListener('click',() => {
  if (form._busy) return;
  selected = null;
  extra.querySelectorAll('[data-gift-decoration-index]').forEach(button => {
   button.classList.remove('selected'); button.setAttribute('aria-pressed','false');
  });
 }));
 await show(initial?.roomGift ? 'gifts' : initial?.inventoryId || initial?.giftInventoryId || initialOwned ? 'inventory' :
  initial?.sku?.startsWith('frame_') ? 'frames' : initial?.sku ? 'themes' : 'gifts',true);
}
function decorationProductImage(p){return p.catalog_thumbnail||(p.kind==='PROFILE_FRAME'?p.assetPaths.overlay:p.assetPaths.roomCard);}
// One registered SKU already contains its duration variants; never group unrelated names.
function shopThemeProducts(products){return [...new Map(products.filter(p=>p.kind==='TALKING_ROOM_THEME').map(p=>[p.sku,p])).values()];}
function shopProductPeriods(p,periods){return Object.entries(periods).filter(([key])=>Number.isFinite(p.periodPrices[key])&&p.periodPrices[key]>=0);}
// Shared by the wallet and every product price; artwork never comes from a sample list.
function shopCoin(currency,size=20){return AifectGifts.currencyIcon(currency,size);}
function shopPrice(amount,currency,size=17){return AifectGifts.currencyAmount(amount,currency,{size});}
function shopProductDisplayName(p){const name=String(p.name??'');return p.kind==='TALKING_ROOM_THEME'?name.replace(/\s*라운지\s*$/u,'')||name:name;}
function shopPopupContext(){return /^#(?:gifts(?:[/?]|$)|inventory(?:[/?]|$)|gift-inventory(?:[/?]|$))/.test(globalThis.location?.hash||'');}
function shopCurrencyText(text){return esc(text).replace(/(\d[\d,]*) ([GS])\b/gi,(_,amount,code)=>shopPrice(Number(amount.replaceAll(',','')),code.toUpperCase()));}
function prepareShopPopup(modal,content){
 const own=content.querySelector('.shop-checkout,.shop-theme-preview,.decoration-dialog,.compact-purchase,#mp-inventory-buy,#mp-inventory-recipient');
 const related=shopPopupContext()&&content.querySelector('.gift-dialog,.gift-success,.gift-recipient-dialog,#gift-dialog-retry');
 modal.classList.toggle('shop-dialog',!!(own||related));
}
function shopIcon(name){
 if(['gift','image','search','wallet'].includes(name))return icon(name);
 if(name==='inventory')return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></svg>';
 const path=name==='frame'?'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3':'M2 3h3l3 12h11l3-9H6M8 15l-1 3h12M9 21h.01M18 21h.01';
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
}
function shopStartingPrice(p,periods){
 const days=code=>{const m=/^P(\d+)([DMY])$/.exec(code);return m?Number(m[1])*({D:1,M:30,Y:365})[m[2]]:Infinity;};
 const options=shopProductPeriods(p,periods).sort(([a],[b])=>p.periodPrices[a]-p.periodPrices[b]||days(a)-days(b));
 const first=options[0];if(!first)return '';
 return shopPrice(p.periodPrices[first[0]],p.currency||'G');
}
function shopNormalizeSearch(value){return String(value??'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu,'');}
function shopCards(items,periods={},activeCategory){
 return items.map(p=>{
  const theme=p.kind==='TALKING_ROOM_THEME',currency=p.free?'S':p.currency||'G';
  const category=p.sku?(theme?'themes':'frames'):'gifts';
  const hidden=activeCategory&&category!==activeCategory?' hidden':'';
  const action=p.sku?'data-decoration="'+esc(p.sku)+'"':'data-gift-buy="'+esc(p.id)+'"';
  const price=p.sku?shopStartingPrice(p,periods):shopPrice(p.free?p.silver:p.gold,currency);
  const name=esc(shopProductDisplayName(p));
  const preview=p.previewLayout==='landscape'?p.assetPaths.roomDesktop:p.assetPaths?.roomMobile;
  return '<article class="shop-card '+(currency==='S'?'is-silver':'is-gold')+'" data-shop-category="'+category+'" data-shop-name="'+esc(p.name)+'"'+hidden+'>'+
   '<button type="button" class="shop-card-select" '+action+' aria-label="'+name+' 상품 선택"><img class="shop-card-art" src="'+esc(p.sku?decorationProductImage(p):p.image)+'" alt="" loading="lazy"><strong class="shop-card-name" title="'+name+'">'+name+'</strong></button>'+
   '<div class="shop-card-price">'+price+'</div><div class="shop-card-actions">'+
   (theme?'<button type="button" class="shop-card-preview" data-theme-preview="'+esc(preview||'')+'" data-theme-layout="'+(p.previewLayout==='landscape'?'landscape':'portrait')+'" data-theme-sku="'+esc(p.sku)+'" data-theme-name="'+name+'" aria-label="'+name+' 미리보기" '+(preview?'':'disabled')+'>미리보기</button>':'')+
   '<button type="button" class="shop-card-buy" '+action+' aria-label="'+name+' 구매하기">'+shopIcon('cart')+'<span>구매하기</span></button></div></article>';
 }).join('');
}
// Preview the registered room background in its declared orientation.
let shopPreviewCleanup=()=>{};
async function shopThemePreview(button){
 const src=button.dataset.themePreview;if(!src||button.disabled)return;
 const landscape=button.dataset.themeLayout==='landscape',orientation=landscape?'가로형':'세로형';
 const serial=++giftDialogSerial,image=new Image();button.disabled=true;button.setAttribute('aria-busy','true');
 try{
  image.src=src;await image.decode();
  if(!button.isConnected||serial!==giftDialogSerial)return;
  if(landscape?image.naturalWidth<=image.naturalHeight:image.naturalHeight<=image.naturalWidth)throw Error('방 배경을 확인할 수 없습니다.');
  shopPreviewCleanup();
  const price=button.closest('.shop-card')?.querySelector('.shop-card-price')?.innerHTML||'';
  const modal=$('#dialog'),controller=new AbortController();
  modal.classList.remove('gift-sheet');
  dialog('<section class="shop-theme-preview" aria-label="'+esc(button.dataset.themeName)+' 방 배경 미리보기"><img src="'+esc(src)+'" alt="'+esc(button.dataset.themeName)+' '+orientation+' 토킹룸 방 배경"><div class="shop-preview-info"><h2>'+esc(button.dataset.themeName)+'</h2><div class="shop-preview-purchase-row"><div class="shop-card-price">'+price+'</div><button type="button" class="shop-card-buy" data-product-gift="'+esc(button.dataset.themeSku)+'" aria-label="'+esc(button.dataset.themeName)+' 구매하기">'+shopIcon('cart')+'<span>구매하기</span></button></div></div></section>');
  const oldLabel=modal.getAttribute('aria-label');modal.setAttribute('aria-label',button.dataset.themeName+' 미리보기');
  modal.addEventListener('click',e=>{if(e.target!==modal)return;const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();},{signal:controller.signal});
  const close=()=>modal.close();window.addEventListener('popstate',close,{signal:controller.signal});window.addEventListener('hashchange',close,{signal:controller.signal});
  shopPreviewCleanup=()=>{controller.abort();if(oldLabel===null)modal.removeAttribute('aria-label');else modal.setAttribute('aria-label',oldLabel);};
  if(typeof registerRouteCleanup==='function')shopPreviewCleanup=registerRouteCleanup(shopPreviewCleanup);
  modal.addEventListener('close',()=>{if(modal.open)return;shopPreviewCleanup();if(button.isConnected)button.focus({preventScroll:true});},{signal:controller.signal});
  $('#dialog-close').focus({preventScroll:true});
 }catch{if(serial===giftDialogSerial)toast(orientation+' 방 배경을 불러오지 못했습니다.');}
 finally{button.disabled=false;button.removeAttribute('aria-busy');}
}
function shopBalancesHTML(wallet){
 return '<span class="shop-balance shop-balance-gold"><span>보유 골드</span><b data-shop-gold data-wallet-currency="G">'+shopPrice(wallet?.balance??null,'G',20)+'</b></span><span class="shop-balance shop-balance-silver"><span>보유 실버</span><b data-shop-silver data-wallet-currency="S">'+shopPrice(wallet?.silver_balance??null,'S',20)+'</b></span>';
}
// Category artwork comes from the same live catalog as the shelves below.
function shopBannerSlides(products){
 const slides=[{id:'gifts',title:'나만의 스타일을 완성해 보세요',label:'AIFECT 상점',heading:['나만의 스타일을','완성해 보세요'],description:'선물 · 테두리 · 테마로 더 특별한 AIFECT를 즐겨 보세요.',cta:'선물 둘러보기',art:[]}];
 for(const [id,kind,label,heading,description,cta] of [
  ['frames','PROFILE_FRAME','테두리',['나만의 테두리로','프로필을 꾸며 보세요'],'취향에 맞는 테두리로 개성을 더해 보세요.','테두리 둘러보기'],
  ['themes','TALKING_ROOM_THEME','테마',['우리 방의 분위기를','바꿔 보세요'],'마음에 드는 테마로 함께하는 공간을 꾸며 보세요.','테마 둘러보기']
 ]){
  const art=products.filter(p=>p.kind===kind&&decorationProductImage(p)).slice(0,3).map(p=>({src:decorationProductImage(p),name:p.name}));
  if(art.length)slides.push({id,title:heading.join(' '),label,heading,description,cta,art});
 }
 return slides;
}
function shopBannerHTML(banner){
 const intro=banner.id==='gifts';
 const art=intro?'<picture class="shop-banner-intro-art"><source media="(min-width:801px)" srcset="/images/shop/aifect-shop-wide.webp?v=39a68716b387" width="2172" height="432"><img src="/images/shop/aifect-store-banner-mobile.webp" width="1080" height="512" alt="" loading="eager" fetchpriority="high" decoding="async" draggable="false"></picture>':'<span class="shop-banner-gallery" aria-hidden="true">'+banner.art.map(p=>'<img src="'+esc(p.src)+'" alt="" loading="eager" decoding="async" draggable="false">').join('')+'</span>';
 return '<a class="home-feature-slide shop-banner-link" data-shop-banner="'+esc(banner.id)+'" href="#gifts/'+esc(banner.id)+'" aria-label="'+esc(banner.title+' · '+banner.cta)+'" draggable="false">'+art+'<span class="home-feature-copy shop-banner-copy"><span class="shop-banner-label">'+esc(banner.label)+'</span><span class="shop-banner-title">'+banner.heading.map(line=>'<span>'+esc(line)+'</span>').join('')+'</span><span class="shop-banner-description">'+esc(banner.description)+'</span><span class="shop-banner-cta">'+esc(banner.cta)+' <span aria-hidden="true">&gt;</span></span></span></a>';
}
function shopPremiumMonthPassHTML(pass){
 if((typeof inApp!=='undefined'&&inApp)||typeof AifectSite==='undefined')return '';
 const amount=number(pass?.available?pass.gold:AifectSite.PREMIUM.price);
 return '<section class="shop-month-pass" aria-labelledby="shop-month-pass-title">'+
 '<div class="shop-month-pass-summary"><span class="shop-month-pass-mark" aria-hidden="true">'+icon('sparkles')+'</span>'+
 '<div><h2 id="shop-month-pass-title">프리미엄 1개월권</h2><p>'+(pass?.available?'보유한 충전 골드로 교환 · 자동갱신 없음':'한 번 결제하고 1개월 이용 · 자동갱신 없음')+'</p></div></div>'+
 '<div class="shop-month-pass-offer"><strong>'+amount+(pass?.available?'G</strong><button type="button" class="small-button" data-gold-pass>교환하기</button>':'원</strong><span>판매 준비 중</span>')+'</div></section>';
}
async function finalGiftShopView(category,readApi=api){
 const [wallet,d,c]=await Promise.all([me?readApi('/api/gold/balance').catch(error=>{if(error.name==='AbortError')throw error;return null;}):null,readApi('/api/decorations','GET',undefined,{fresh:true}),readApi('/api/gifts/catalog','GET',undefined,{fresh:true})]);
 const active=['frames','themes'].includes(category)?category:'gifts';
 const tabs=[['gifts','선물','gift'],['frames','테두리','frame'],['themes','테마','image']];
 // The API catalog defines what is on sale. Retired legacy choices stay excluded.
 const products=[...c.gifts,...c.silver_gifts,...d.products.filter(p=>p.kind==='PROFILE_FRAME'),...shopThemeProducts(d.products)];
 return '<div class="shop-page" data-shop-active="'+active+'"><section class="shop-banner home-content-refresh" id="shop-banner" aria-label="AIFECT 상점 배너" data-shop-banners="'+esc(JSON.stringify(shopBannerSlides(products)))+'"></section>'+
 '<header class="shop-heading"><h1 class="shop-title">'+shopIcon('cart')+'<span>상점</span></h1><nav class="shop-actions" aria-label="상점 관리"><a href="#gold">'+shopIcon('wallet')+'<span>골드 충전</span></a><a href="#gifts/rewards">'+shopCoin('S')+'<span>실버 받기</span></a><a href="#inventory">'+shopIcon('inventory')+'<span>인벤토리</span></a></nav><div class="shop-balances" role="status" aria-label="보유 자산" aria-live="polite">'+shopBalancesHTML(wallet)+'</div></header>'+
 shopPremiumMonthPassHTML(c.premium_gold_pass)+
 '<div class="shop-toolbar"><div class="shop-tabs aifect-main-tabs" role="tablist" aria-label="상점 카테고리">'+tabs.map(([id,label,glyph],index)=>'<button type="button" role="tab" id="shop-tab-'+id+'" data-shop-tab="'+id+'" data-tab-tone="'+['pink','mint','purple'][index]+'" aria-controls="shop-products" aria-selected="'+(id===active)+'" tabindex="'+(id===active?'0':'-1')+'">'+shopIcon(glyph)+'<span>'+label+'</span></button>').join('')+'</div><label class="shop-item-search">'+shopIcon('search')+'<input type="search" placeholder="아이템 검색" aria-label="아이템 검색" autocomplete="off"></label></div>'+
 '<div id="shop-products" class="shop-products" role="tabpanel" aria-labelledby="shop-tab-'+active+'" tabindex="0">'+shopCards(products,d.periods,active)+'</div><p class="shop-empty" role="status" hidden>검색 결과가 없습니다.</p></div>';
}
async function showGoldPassDialog(){
 if(!me)return askLogin();
 const uid=me.id,ticket=renderId;
 const live=()=>me?.id===uid&&renderId===ticket;
 const pass=await api('/api/premium/gold-pass','GET',undefined,{fresh:true});
 if(!live())return;
 if(!pass.available)throw new Error('1개월권 교환을 준비하고 있습니다.');
 const date=sec=>new Date(sec*1000).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'});
 const text=pass.blocked?'이미 이용 중이거나 예정된 유료 프리미엄 이용권이 있습니다.':pass.eligible_gold<pass.gold?'교환할 수 있는 충전 골드가 부족합니다. 충전만으로 이용권이 적용되지는 않습니다.':'교환하면 표시된 골드가 차감됩니다. 카드 결제나 자동 갱신은 없습니다.';
 const canExchange=!pass.blocked&&pass.eligible_gold>=pass.gold;
 const action=canExchange?'<button type="submit" class="primary-button">'+number(pass.gold)+'G 사용하고 교환</button>':pass.blocked?'':'<a href="#gold" class="small-button" data-pass-topup>골드 충전으로</a>';
 dialog('<section class="shop-checkout"><h2>프리미엄 1개월권 교환</h2><p>교환 필요 '+number(pass.gold)+'G · 교환 가능 '+number(pass.eligible_gold)+'G</p><p>이용 기간: '+esc(date(pass.starts_at))+'부터 '+esc(date(pass.ends_at))+'까지</p><p>'+text+'</p><p class="field-help">웹에서 직접 충전한 골드만 교환할 수 있습니다. 무료 지급 및 다이아 전환 골드는 제외됩니다.</p><form data-pass-form><div class="shop-checkout-actions">'+action+'</div><p class="form-error" role="alert"></p></form></section>');
 const form=$('[data-pass-form]');
 form.querySelector('[data-pass-topup]')?.addEventListener('click',()=>$('#dialog').close());
 if(!canExchange)return;
 const request_id=crypto.randomUUID();
 form.onsubmit=busyForm(form,async()=>{
  const result=await api('/api/premium/gold-pass','POST',{request_id,confirmed:true,gold:pass.gold});
  if(!live())return;
  $('#dialog').close();toast('프리미엄 1개월권을 교환했습니다. 이용 종료일: '+date(result.pass.ends_at));
  try{await refreshLibrary(true);}catch{/* Receipt already confirmed; the next reload refreshes entitlements. */}
  if(live())await render();
 });
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-gold-pass]');
 if(!button||button.disabled)return;
 button.disabled=true;
 try{await showGoldPassDialog();}catch(e){toast(e.message);}finally{button.disabled=false;}
});
let shopLayoutCleanup=()=>{};
function bindShopShelves(){
 shopLayoutCleanup();const root=$('.shop-page');if(!root)return;
 const controller=new AbortController(),tabs=[...root.querySelectorAll('[data-shop-tab]')],input=root.querySelector('.shop-item-search input');
 const panel=root.querySelector('#shop-products'),empty=root.querySelector('.shop-empty');
 const banner=root.querySelector('#shop-banner');
 const bannerCleanup=banner?mountFeatureCarousel(banner,JSON.parse(banner.dataset.shopBanners),{renderSlide:shopBannerHTML,label:'AIFECT 상점 안내',previousLabel:'이전 상점 배너',nextLabel:'다음 상점 배너',dotsLabel:'상점 배너 선택',initialId:root.dataset.shopActive,intervalMs:4000,syncAudio:false,pauseForDialogs:true}):null;
 const cards=[...panel.querySelectorAll('.shop-card')].map(card=>({card,name:shopNormalizeSearch(card.dataset.shopName)}));
 const update=()=>{
  const active=root.dataset.shopActive,query=shopNormalizeSearch(input.value);let count=0;
  for(const {card,name} of cards){card.hidden=card.dataset.shopCategory!==active||!name.includes(query);if(!card.hidden)count++;}
  for(const tab of tabs){const selected=tab.dataset.shopTab===active;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;}
  panel.setAttribute('aria-labelledby','shop-tab-'+active);
  empty.hidden=count>0;
 };
 for(const tab of tabs){
  tab.addEventListener('click',()=>{root.dataset.shopActive=tab.dataset.shopTab;update();},{signal:controller.signal});
  tab.addEventListener('keydown',event=>{
   const index=tabs.indexOf(tab),next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:null;
   if(next===null)return;event.preventDefault();root.dataset.shopActive=tabs[next].dataset.shopTab;update();tabs[next].focus();
  },{signal:controller.signal});
 }
 input.addEventListener('input',update,{signal:controller.signal});
 input.addEventListener('search',update,{signal:controller.signal});
 // Shelf tabs keep the URL. A banner linking to that same URL must still select its category.
 banner?.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest('a[data-shop-banner]');
  if(!link||link.getAttribute('href')!==location.hash)return;
  event.preventDefault();root.dataset.shopActive=link.dataset.shopBanner;input.value='';update();
 },{signal:controller.signal});
 update();shopLayoutCleanup=()=>{controller.abort();bannerCleanup?.();};
 if(typeof registerRouteCleanup==='function')shopLayoutCleanup=registerRouteCleanup(shopLayoutCleanup);
}

function refreshVisibleWallet(){
 if(me&&document.querySelector('[data-wallet-currency],#shop-order,#shop-gift-form'))void api('/api/gold/balance').catch(()=>{});
}
window.addEventListener('focus',refreshVisibleWallet);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshVisibleWallet();});
async function giftPurchaseDialog(id){return shopPurchaseDialog({id});}

async function shopPurchaseDialog(initial){
 const serial=++giftDialogSerial;await accountReady;const account=me?.id;
 $('#dialog').classList.remove('gift-sheet');
 dialog('<section class="shop-checkout"><h2>상품 구매하기</h2><p role="status">불러오는 중…</p></section>');
 try{
  const [catalog,decorations,initialWallet]=await Promise.all([initial.sku?null:api('/api/gifts/catalog'),initial.sku?api('/api/decorations','GET',undefined,{fresh:true}):null,me?api('/api/gold/balance'):null]);
  if(serial!==giftDialogSerial||!$('#dialog').open||account!==me?.id)return;
  const p=initial.sku?decorations.products.find(p=>p.sku===initial.sku):[...catalog.gifts,...catalog.silver_gifts].find(p=>p.id===initial.id);
  if(!p)throw Error('상품을 찾을 수 없습니다.');
  const periods=p.sku?shopProductPeriods(p,decorations.periods):[];
  let wallet=(typeof currentWalletBalance==='function'&&currentWalletBalance())||initialWallet;
  const state={period:initial.period||'P7D',quantity:1,busy:false,uncertain:false,key:crypto.randomUUID()};
  if(p.sku&&!periods.some(([key])=>key===state.period))state.period=periods[0]?.[0];
  const cancel=e=>{if(state.busy)e.preventDefault();};$('#dialog').addEventListener('cancel',cancel);$('#dialog').addEventListener('close',()=>$('#dialog').removeEventListener('cancel',cancel),{once:true});
  const active=()=>serial===giftDialogSerial&&$('#dialog').open&&account===me?.id;
  const unit=p.free?'S':'G',image=p.sku?decorationProductImage(p):p.image;
  const price=()=>p.sku?p.periodPrices[state.period]:(p.free?p.silver:p.gold)*state.quantity;
  const balance=()=>p.free?wallet?.silver_balance||0:wallet?.balance||0;
  const valid=()=>p.sku?periods.some(([key])=>key===state.period):Number.isInteger(state.quantity)&&state.quantity>=1&&state.quantity<=100;
  const money=()=>'<div class="shop-money" aria-live="polite"><p><span>총 결제 금액</span><strong class="shop-value-payment '+(p.free?'is-silver':'is-gold')+'">'+shopPrice(price(),unit)+'</strong></p>'+(me?'<p class="shop-wallet-line"><span>보유 '+(unit==='S'?'실버':'골드')+'</span><strong>'+shopPrice(balance(),unit)+'</strong></p>':'')+(me&&balance()<price()?'<p class="shop-insufficient">잔액이 부족합니다. <a href="'+(p.free?'#gifts/rewards':'#gold')+'" data-close-dialog>'+(p.free?'실버 받기':'골드 충전')+'</a></p>':'')+'</div>';
  const resetKey=()=>{state.key=crypto.randomUUID();};
  function paint(){
   if(!active())return;
   const name=esc(shopProductDisplayName(p));
   const img='<img src="'+esc(image)+'" alt="'+name+'">';
   const preview=p.assetPaths?.effect?'<span class="frame-detail-layers">'+img+'</span>':img;
   const product='<div class="shop-product-summary">'+preview+'<div><h3>'+name+'</h3></div></div>';
   const options=p.sku?'<fieldset class="shop-periods"><legend>이용 기간</legend>'+periods.map(([k,v])=>'<label><input type="radio" name="period" value="'+k+'" '+(k===state.period?'checked':'')+'><span>'+v+'<small>'+shopPrice(p.periodPrices[k],unit)+'</small></span></label>').join('')+'</fieldset>':'<label class="shop-field" for="shop-quantity">수량</label><div class="shop-quantity"><button type="button" data-quantity="-1" aria-label="수량 줄이기">−</button><input id="shop-quantity" name="quantity" aria-label="수량" type="number" min="1" max="100" step="1" inputmode="numeric" value="'+state.quantity+'" required><button type="button" data-quantity="1" aria-label="수량 늘리기">+</button></div>';
   const body=product+money()+options;
   const actions='<button type="button" class="small-button" data-step="recipient">선물하기</button><button class="primary-button" type="submit" '+(me&&(!valid()||balance()<price())?'disabled':'')+'>구매하기</button>';
   const limitHint=!p.free&&price()>AifectGifts.GIFT_MAX_GOLD?'<p class="field-help">선물은 한 번에 최대 100,000 g까지 보낼 수 있습니다.</p>':'';
   dialog('<section class="shop-checkout '+(p.sku?'is-duration':'is-quantity')+'" data-shop-category="'+(p.sku?(p.kind==='TALKING_ROOM_THEME'?'themes':'frames'):'gifts')+'"><h2 tabindex="-1">상품 구매하기</h2><form id="shop-order">'+body+limitHint+'<div class="shop-checkout-actions">'+actions+'</div><p class="form-error" role="alert"></p></form></section>');
   const form=$('#shop-order');
   $('.shop-checkout h2')?.focus({preventScroll:true});
   const submit=form.querySelector('[type=submit]');
   const lockedControls=new Set();
   const syncOrder=()=>{
    const summary=form.querySelector('.shop-money');
    const html=money();if(summary.outerHTML!==html)summary.outerHTML=html;
    submit.disabled=state.busy||!!me&&!state.uncertain&&(!valid()||balance()<price());
   };
   form._updateBalance=value=>{wallet=value;syncOrder();};
   if(p.assetPaths?.effect)frameEffects.set(form.querySelector('.frame-detail-layers>img'),p.assetPaths.effect);
   for(const b of form.querySelectorAll('[data-step]'))b.onclick=()=>{
    if(state.busy||state.uncertain)return;
    if(!me){$('#dialog').close();return askLogin();}
    if(!valid()){formError(form).textContent=p.sku?'이용 기간을 확인해 주세요.':'수량을 확인해 주세요.';return;}
    return shopGiftDialog(p,state.period,state.quantity,wallet);
   };
   form.querySelectorAll('[name=period]').forEach(r=>r.onchange=()=>{if(state.busy||state.uncertain)return;state.period=r.value;resetKey();paint();});
   const qty=form.querySelector('[name=quantity]');
   const quantity=n=>{if(state.busy||state.uncertain)return;state.quantity=n;resetKey();paint();};
   if(qty)qty.oninput=()=>{if(state.busy||state.uncertain)return;state.quantity=Number(qty.value);resetKey();syncOrder();form.querySelectorAll('[data-quantity]').forEach(b=>b.disabled=b.dataset.quantity==='-1'?state.quantity<=1:state.quantity>=100);};
   form.querySelectorAll('[data-quantity]').forEach(b=>{b.disabled=b.dataset.quantity==='-1'?state.quantity<=1:state.quantity>=100;b.onclick=()=>quantity(Math.max(1,Math.min(100,state.quantity+Number(b.dataset.quantity))));});
   form.onsubmit=async e=>{
    e.preventDefault();if(state.busy||!active())return;
    if(!me){$('#dialog').close();return askLogin();}
    if(!valid()||submit.disabled)return;
    const close=$('#dialog-close');
    state.busy=true;close.disabled=true;
    for(const control of form.elements)if(control!==submit&&!control.disabled){lockedControls.add(control);control.disabled=true;}
    submit.disabled=true;submit.setAttribute('aria-busy','true');submit.textContent='구매 중…';formError(form).textContent='';
    const body={request_id:state.key,...(p.sku?{sku:p.sku,period:state.period}:{gift_type:p.id,quantity:state.quantity})};
    try{
     await api(p.sku?'/api/decorations/buy':'/api/me/gift-inventory/buy','POST',body);
     state.uncertain=false;
    }catch(e){
     if(active()&&form.isConnected){state.uncertain=!e.status||e.status===408||e.status>=500;formError(form).textContent=e.message+(state.uncertain?' 같은 요청 번호로 거래 결과를 다시 확인해 주세요.':'');}
     return;
    }finally{
     state.busy=false;close.disabled=false;
     if(form.isConnected){
      if(!state.uncertain){for(const control of lockedControls)control.disabled=false;lockedControls.clear();}
      submit.removeAttribute('aria-busy');submit.textContent=state.uncertain?'거래 결과 다시 확인':'구매하기';syncOrder();
     }
    }
    if(active())finishGiftTransfer('상품을 구매했습니다.');
   };
  }
  paint();
 }catch(e){if(serial===giftDialogSerial&&$('#dialog').open)dialog('<section class="shop-checkout"><h2>상품을 열지 못했습니다</h2><p role="alert">'+esc(e.message)+'</p></section>');}
}

function shopGiftDialog(product, period, initialQuantity, wallet) {
 const serial = ++giftDialogSerial, account = me.id;
 const decoration = Boolean(product.sku);
 const currency = product.free ? 'S' : 'G';
 const name = shopProductDisplayName(product);
 const image = decoration ? decorationProductImage(product) : product.image;
 const unitPrice = decoration ? product.periodPrices[period] : product.free ? product.silver : product.gold;
 const limit = decoration ? 1 : Math.min(100, product.free ? 100 : Math.floor(AifectGifts.GIFT_MAX_GOLD/unitPrice));
 const balance = () => Number((currency === 'S' ? wallet.silver_balance : wallet.balance) || 0);
 dialog(`<section class="gift-compose shop-gift-popup">
  <header class="gift-compose-header"><h2 tabindex="-1">상점 선물하기</h2></header>
  <form id="shop-gift-form">
   <div class="gift-compose-body">
    <div class="gift-compose-product"><img src="${esc(image)}" alt="">
     <div><strong>${esc(name)}</strong><p>${shopPrice(unitPrice,currency)}</p></div>
    </div>
    ${giftQuantityControls()}
    ${giftRecipientField()}
   </div>
   <footer class="gift-compose-footer">
    <div class="gift-compose-balances">
     <span>보유 골드 <strong data-gift-wallet-gold></strong></span>
     <span>보유 실버 <strong data-gift-wallet-silver></strong></span>
    </div>
    <p class="gift-compose-total"><span>총 결제 금액</span><strong data-gift-payment aria-live="polite"></strong></p>
    <div class="gift-compose-notice gift-compose-shortfall" hidden>
     <span role="status"></span><a href="#gold" class="gift-compose-charge" data-close-dialog hidden>충전하기</a>
    </div>
    <p class="form-error" role="alert"></p>
    <button type="submit" class="gift-compose-submit" disabled>구매 후 선물하기</button>
   </footer>
  </form></section>`);
 const form = $('#shop-gift-form');
 const gold = form.querySelector('[data-gift-wallet-gold]');
 const silver = form.querySelector('[data-gift-wallet-silver]');
 const payment = form.querySelector('[data-gift-payment]');
 const notice = form.querySelector('.gift-compose-shortfall');
 const status = notice.querySelector('[role="status"]');
 const charge = notice.querySelector('a');
 let shownWallet, shownAmount;
 const update = bindGiftCompose(form,{
  serial, account, initialQuantity, maximum:() => Math.min(limit,Math.floor(balance()/unitPrice)),
  summary(quantity, available) {
   if (shownWallet !== wallet) {
    gold.innerHTML = shopPrice(wallet.balance,'G',15);
    silver.innerHTML = shopPrice(wallet.silver_balance,'S',15);
    shownWallet = wallet;
   }
   const amount = quantity*unitPrice;
   if (shownAmount !== amount) {
    payment.innerHTML = shopPrice(amount,currency);
    shownAmount = amount;
   }
   const short = balance() < unitPrice;
   notice.hidden = available > 0;
   charge.hidden = !short || currency !== 'G';
   if (!available) status.textContent = short ? (currency === 'S' ? '실버가 부족합니다.' : '골드가 부족합니다.') :
    '한 번에 보낼 수 있는 골드 한도를 초과합니다.';
  },
  transfer(quantity, recipient) {
   const amount = unitPrice*quantity;
   return {
    path:decoration ? '/api/decorations/gift' : '/api/gifts/checkout',
    body:{profile_id:recipient.id,...(decoration ? {sku:product.sku,period,expected_gold:amount} :
     {gift_type:product.id,quantity,[currency === 'S' ? 'silver' : 'gold']:amount})},
    review:{name,image,product,quantity,recipient:recipient.name,amount,currency}
   };
  },
  async refresh() {
   wallet = await api('/api/gold/balance','GET',undefined,{fresh:true});
  }
 });
 form._updateBalance = value => { wallet = value; update(); };
}

document.addEventListener('click',e=>{
 const preview=e.target.closest('[data-theme-preview]');if(preview){e.preventDefault();e.stopPropagation();void shopThemePreview(preview);return;}
 const b=e.target.closest('[data-gift-buy],[data-product-gift]');if(!b)return;e.preventDefault();
 if(b.dataset.giftBuy)void giftPurchaseDialog(b.dataset.giftBuy);else void shopPurchaseDialog({sku:b.dataset.productGift});
});
function decorationNav(active='gifts'){
 return '<nav class="v3-segments decoration-nav" aria-label="상점 카테고리">'+[['gifts','선물','#gifts'],['frames','테두리','#gifts/frames'],['themes','테마','#gifts/themes'],['inventory','인벤토리','#inventory']].map(([id,label,href])=>`<a href="${href}" ${id===active?'aria-current="page"':''}>${label}</a>`).join('')+'</nav>';
}
function decorationRemaining(expires,serverNow=Math.floor(Date.now()/1000)){
 if(!expires)return '기간 제한 없음';
 const seconds=expires-serverNow;
 return seconds<=0?'기간 만료':(seconds>=86400?Math.ceil(seconds/86400)+'일 남음':seconds>=3600?Math.ceil(seconds/3600)+'시간 남음':Math.ceil(seconds/60)+'분 남음')+' · '+new Date(expires*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+'까지';
}
function rentalPeriodText(item,at){
 const period=({P7D:'7일',P1M:'1개월',P3M:'3개월',PERMANENT:'영구'})[item.period_code];
 if(item.status==='UNUSED'&&item.season_ends_at)return new Date(item.season_ends_at*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST 시즌 종료';
 if(item.status==='UNUSED'&&period)return period+' · 최초 사용부터';
 if(item.expires_at)return decorationRemaining(item.expires_at,at).split(' · ')[0];
 if(item.period_code==='PERMANENT')return '';
 return item.paid||item.product&&item.status==='ACTIVE'?'이용 기간 확인 필요':item.usage||'기간 제한 없음';
}
function rentalStatusHTML(item,at){
 const status=item.status||(item.stored?'UNUSED':'ACTIVE'),expiring=status==='ACTIVE'&&item.expires_at>at&&item.expires_at-at<=3*86400;
 return '<span class="rental-status" data-status="'+status+'">'+(status==='UNUSED'?'미사용':item.expires_at?'사용 기간 중':'사용 가능')+'</span>'+(expiring?'<span class="rental-status is-expiring">만료 임박</span>':'')+(item.applied||item.equipped?'<span class="rental-status is-applied">적용 중</span>':'');
}
async function decorationShopView(category){
 const d=await api('/api/decorations','GET',undefined,{fresh:true});
 const kind=category==='frames'?'PROFILE_FRAME':'TALKING_ROOM_THEME';
 return heading('상점','내 프로필과 토킹룸을 꾸며 보세요.')+decorationNav(category)+`<section class="decoration-grid">${d.products.filter(p=>p.kind===kind).map(p=>{
  const item=d.inventory.find(i=>i.item_key===p.sku&&i.available)||d.inventory.find(i=>i.item_key===p.sku),image=decorationProductImage(p);
  return `<article class="decoration-card" data-decoration-card="${esc(p.sku)}"><img class="decoration-product-image ${kind==='PROFILE_FRAME'?'is-frame':''}" src="${esc(image)}" alt="${esc(p.name)}" loading="lazy"><h2>${esc(p.name)}</h2><p class="decoration-owned">${item?item.available?item.stored?'사용 전 보관 · '+d.periods[item.period_code]:decorationRemaining(item.expires_at,d.server_now):'기간 만료 · 다시 구매할 수 있습니다.':'미보유'}</p><label>이용 기간<select data-decoration-period aria-label="${esc(p.name)} 이용 기간">${Object.entries(d.periods).map(([key,label])=>`<option value="${key}">${label} · ${number(p.periodPrices[key])} g</option>`).join('')}</select></label><div class="decoration-actions"><button class="small-button" data-decoration="${esc(p.sku)}">자세히 보기</button><button class="primary-button" data-decoration="${esc(p.sku)}">구매</button></div></article>`;
 }).join('')}</section>`;
}
async function decorationDialog(sku,period='P7D'){return shopPurchaseDialog({sku,period});}
function storedDecorationsHTML(items=[]){
 return '<section class="player-owned decoration-inventory-section" aria-labelledby="inventory-purchased"><h2 id="inventory-purchased">구입한 상품 <span>'+items.length+'</span></h2><p class="field-help">구매하거나 선물받아 보관 중인 상품입니다. 사용 시작 전에는 기간이 줄어들지 않습니다.</p>'+(items.length?items.map(i=>`<article class="decoration-inventory-item" data-stored-item="${esc(i.id)}"><img class="${i.product.kind==='PROFILE_FRAME'?'is-frame':''}" src="${esc(decorationProductImage(i.product))}" alt="${esc(i.product.name)}"><div><h3>${esc(i.product.name)}</h3><p>${esc(({P7D:'7일',P1M:'1개월',P3M:'3개월'})[i.period_code])} · ${i.available?'사용 전 보관':'결제 확인 중'}</p><div class="decoration-actions"><button class="primary-button" data-stored-decoration="${esc(i.id)}" data-mode="use" ${i.available?'':'disabled'}>사용 시작</button><button class="small-button" data-stored-decoration="${esc(i.id)}" data-mode="send" ${i.available?'':'disabled'}>선물하기</button></div></div></article>`).join(''):'<p class="decoration-empty">보관 중인 상품이 없습니다.</p>')+'<a class="text-link" href="#gifts/frames">상품 보러 가기</a></section>';
}
function activeDecorationCardHTML(i){
 const frame=i.product.kind==='PROFILE_FRAME';
 const action=!i.available?'':frame?`<button class="${i.equipped?'small-button':'primary-button'}" data-player-equip="${esc(i.equipped?'':i.id)}">${i.equipped?'해제하기':'장착하기'}</button>`:'<a class="small-button" href="#community">토킹룸에서 사용하기</a>';
 return `<article class="decoration-inventory-item" data-active-item="${esc(i.id)}"><img class="${frame?'is-frame':''}" src="${esc(decorationProductImage(i.product))}" alt="${esc(i.product.name)}"><div><h3>${esc(i.product.name)}</h3><p>${i.available?frame?i.equipped?'착용 중':'미착용 · 기간 진행 중':'기간 진행 중':i.expires_at<=Date.now()/1000?'기간 만료':'사용 불가'}</p><p>${decorationRemaining(i.expires_at)}</p>${action}</div></article>`;
}
function decorationInventorySectionsHTML(d){
 const items=[...(d.inventory||[]).filter(i=>i.paid).map(i=>({...i,product:{name:i.name,kind:'PROFILE_FRAME',assetPaths:{overlay:i.artwork}}})),...(d.decorations||[])],active=items.filter(i=>i.available),ended=items.filter(i=>!i.available);
 return '<div class="decoration-inventory-sections">'+storedDecorationsHTML(d.stored_decorations)+'<section class="player-owned decoration-inventory-section" aria-labelledby="inventory-active"><h2 id="inventory-active">사용 중인 상품 <span>'+active.length+'</span></h2><p class="field-help">사용을 시작한 상품입니다. 테두리 착용을 해제해도 이용 기간은 계속 진행됩니다.</p>'+(active.length?active.map(activeDecorationCardHTML).join(''):'<p class="decoration-empty">사용 중인 상품이 없습니다.</p>')+'</section></div>'+(ended.length?'<details class="decoration-ended"><summary>만료·사용 불가 상품 '+ended.length+'</summary>'+ended.map(activeDecorationCardHTML).join('')+'</details>':'');
}
function fillRoomThemeChoices(form,options,selected=AifectPlayer.DEFAULT_ROOM_SKIN.sku,inventoryId=null){
 if(!options.themes)return;
 form._themeChoices=options.themes.filter(t=>t.selectable);form._themeServerNow=options.server_now||Date.now()/1000;form._themeReceivedAt=performance.now();
 const requested=inventoryId||new URLSearchParams(location.hash.split('?')[1]||'').get('inventory_id');
 const choice=form._themeChoices.find(t=>requested&&t.inventory_id===requested)||form._themeChoices.find(t=>t.sku===selected&&t.status!=='UNUSED')||form._themeChoices.find(t=>!t.paid);
 form.querySelector('.voice-backgrounds').innerHTML=form._themeChoices.map((t,index)=>`<label data-background="${esc(t.sku)}" class="decoration-theme-choice"><img src="${esc(t.assetPaths.roomCard)}" alt="" loading="lazy"><input type="radio" name="background" value="${esc(t.sku)}" data-theme-index="${index}" ${t===choice?'checked':''}><span>${esc(t.name)}<small>${t.paid?rentalStatusHTML(t,form._themeServerNow)+' '+esc(rentalPeriodText(t,form._themeServerNow)):'기본 · 무료'}</small></span></label>`).join('');
}
async function confirmRoomTheme(form){
 const radio=form.querySelector('[data-theme-index]:checked'),choice=form._themeChoices?.[Number(radio?.dataset.themeIndex)];
 if(!choice)return {};
 const at=form._themeServerNow+(performance.now()-form._themeReceivedAt)/1000;
 if(choice.expires_at&&choice.expires_at<=at)throw Error('테마 사용 기간이 종료되었습니다. 테마 목록을 다시 열어 주세요.');
 const payload={theme_sku:choice.sku,...(choice.inventory_id?{inventory_id:choice.inventory_id}:{})};
 if(choice.status!=='UNUSED')return payload;
 return new Promise(resolve=>{
  const modal=document.createElement('dialog');modal.className='rental-confirm';modal.setAttribute('aria-label','테마 사용 시작 확인');
  modal.innerHTML='<form method="dialog"><h2>테마를 사용하시겠습니까?</h2><p>이 테마를 사용하면 이용 기간이 시작됩니다.<br>시작한 이용 기간은 중지할 수 없습니다.</p><div class="rental-confirm-product"><img src="'+esc(choice.assetPaths.roomCard)+'" alt=""><div><strong>'+esc(choice.name)+'</strong><p>'+esc(rentalPeriodText(choice,at))+'</p></div></div><div class="rental-confirm-actions"><button class="small-button" value="cancel">취소</button><button class="small-button rental-start" value="start">사용 시작</button></div></form>';
  document.body.append(modal);modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close('cancel');}});
  const cancel=()=>modal.close('cancel');window.addEventListener('hashchange',cancel,{once:true});
  modal.addEventListener('close',()=>{const accepted=modal.returnValue==='start';window.removeEventListener('hashchange',cancel);modal.remove();resolve(accepted?{...payload,activate_theme:true}:null);},{once:true});modal.showModal();
 });
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-decoration]');if(!b)return;e.preventDefault();void decorationDialog(b.dataset.decoration,b.closest('[data-decoration-card]')?.querySelector('[data-decoration-period]')?.value||'P7D');});

async function storedDecorationDialog(itemId,mode){
 if(!me)return askLogin();
 if(!['use','send'].includes(mode))return;
 const account=me.id, serial=++giftDialogSerial;
 const data=await api('/api/decorations','GET',undefined,{fresh:true});
 if(serial!==giftDialogSerial || me?.id!==account)return;
 const item=data.inventory.find(i=>i.id===itemId && i.stored && i.available);
 if(!item)return toast('사용 가능한 보관 상품을 다시 확인해 주세요.');
 if(mode==='send'){
  if(item.giftable===false)return toast('선물할 수 없는 상품입니다.');
  return inventoryRecipientDialog({...item,ids:[item.id],name:item.product.name,image:decorationProductImage(item.product)},{account});
 }
 if(item.product.kind==='TALKING_ROOM_THEME'){location.hash='community?inventory_id='+encodeURIComponent(item.id);$('#dialog')?.close();return;}
 const key=crypto.randomUUID();
 dialog(`<section class="decoration-dialog"><h2>테두리를 사용하시겠습니까?</h2>
  <div class="stock-selection"><img src="${esc(decorationProductImage(item.product))}" alt=""><div><strong>${esc(item.product.name)}</strong><small>${esc(data.periods[item.period_code])}</small></div></div>
  <p>지금부터 이용 기간이 시작됩니다. 착용을 해제해도 기간은 계속 경과하며, 사용을 시작한 테두리는 선물할 수 없습니다.</p>
  <form id="stored-decoration-form"><div class="rental-confirm-actions"><button type="button" class="small-button" data-close-dialog>취소</button><button type="submit" class="primary-button">사용하기</button></div><p class="form-error" role="alert"></p></form></section>`);
 const form=$('#stored-decoration-form');
 form.onsubmit=busyForm(form,async()=>{
  if(account!==me?.id)throw Error('로그인 계정이 변경되었습니다.');
  const result=await api('/api/decorations/inventory/'+encodeURIComponent(itemId)+'/use','POST',{request_id:key,equip:true});
  if(serial!==giftDialogSerial||account!==me?.id||!form.isConnected)return;
  const equipped=result.inventory.find(i=>i.equipped&&i.product.kind==='PROFILE_FRAME');
  if(equipped)Object.assign(me,{profile_frame:equipped.item_key,profile_frame_artwork:equipped.product.assetPaths.overlay});
  $('#dialog').close();toast('테두리를 착용했습니다.');
  window.dispatchEvent(new Event('aifect:equipment'));
  if($('#unified-inventory'))window.dispatchEvent(new Event('aifect:inventory-changed'));
  else await render();
 });
}

document.addEventListener('click',e=>{const b=e.target.closest('[data-stored-decoration]');if(!b||b.disabled)return;e.preventDefault();void storedDecorationDialog(b.dataset.storedDecoration,b.dataset.mode).catch(e=>toast(e.message));});
