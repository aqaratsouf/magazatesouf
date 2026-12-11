(function(){
'use strict';
var $=function(s){return document.querySelector(s)};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var fmt=function(n){return Math.round(+n||0).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' دج'};
var clone=function(o){return JSON.parse(JSON.stringify(o))};
var hex=function(c){return /^#[0-9a-f]{6}$/i.test(c)?c:'#888888'};
var WIL=['أدرار','الشلف','الأغواط','أم البواقي','باتنة','بجاية','بسكرة','بشار','البليدة','البويرة','تمنراست','تبسة','تلمسان','تيارت','تيزي وزو','الجزائر','الجلفة','جيجل','سطيف','سعيدة','سكيكدة','سيدي بلعباس','عنابة','قالمة','قسنطينة','المدية','مستغانم','المسيلة','معسكر','ورقلة','وهران','البيض','إليزي','برج بوعريريج','بومرداس','الطارف','تندوف','تيسمسيلت','الوادي','خنشلة','سوق أهراس','تيبازة','ميلة','عين الدفلى','النعامة','عين تموشنت','غرداية','غليزان','تيميمون','برج باجي مختار','أولاد جلال','بني عباس','عين صالح','عين قزام','تقرت','جانت','المغير','المنيعة'];
var CODES=WIL.map(function(_,i){return ('0'+(i+1)).slice(-2)});
var PRESET_CARRIERS=['Yalidine','ZR Express','Maystro Delivery','Procolis','Ecotrack','Noest','48HR Livraison','Alena','AM Express'];
var STATUS={new:'طلبية جديدة',confirmed:'تم تأكيد الطلبية',shipped:'تم الشحن',transit:'في الطريق للولاية',out:'خرج للتوصيل',office:'جاهز للاستلام من المكتب',delivered:'تم التسليم',failed:'محاولة فاشلة / لم يرد',returned:'مرتجعة (لم تُستلم)',cancelled:'ملغاة'};
var FLOW=['new','confirmed','shipped','transit','out','office','delivered'];
var DEFTPL={
 new:{on:true,text:'مرحباً {name}، استلمنا طلبيتك رقم {order}: {product}. المجموع {total}. سنتصل بك لتأكيدها.'},
 confirmed:{on:true,text:'مرحباً {name}، تم تأكيد طلبيتك رقم {order}. سنشحنها قريباً.'},
 shipped:{on:true,text:'مرحباً {name}، تم شحن طلبيتك رقم {order} مع {company}. رقم التتبع: {tracking}.'},
 transit:{on:false,text:'طلبيتك رقم {order} في الطريق إلى ولايتك.'},
 out:{on:true,text:'مرحباً {name}، طلبيتك رقم {order} خرجت للتوصيل. جهّز مبلغ {total}.'},
 office:{on:true,text:'مرحباً {name}، طلبيتك رقم {order} جاهزة للاستلام من المكتب. المبلغ {total}.'},
 delivered:{on:false,text:'شكراً {name}، تم تسليم طلبيتك رقم {order}.'},
 failed:{on:true,text:'مرحباً {name}، حاول عامل التوصيل الاتصال بك بخصوص الطلبية {order} ولم يرد أحد. المرجو الرد على الهاتف.'},
 returned:{on:false,text:'طلبيتك رقم {order} أُرجعت إلى المتجر.'},
 cancelled:{on:false,text:'تم إلغاء طلبيتك رقم {order}.'}
};
var TOKEN_KEY='store_admin_token';
var S={pub:{products:[],carriers:[]},ready:false,adm:null,sm:{},token:'',geo:{},pid:null,
  sel:{color:null,size:null,qty:1,wil:'',opt:''},tab:'shop',built:'',sending:false,done:null,trackId:'',
  edId:null,pdraft:null,pnew:false,cid:null,cdraft:null,ndraft:null,delAsk:'',busy:false};
try{S.token=localStorage.getItem(TOKEN_KEY)||''}catch(e){}

function toast(t){var el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){el.hidden=true},3600)}
function showMsg(t,bad){$('#msg').innerHTML=t?'<div class="notice'+(bad?' bad':'')+'">'+esc(t)+'</div>':''}
async function api(path,opt){
  opt=opt||{};var h={'content-type':'application/json'};
  var isAdm=path.indexOf('/api/admin')===0;
  if(isAdm&&S.token)h.authorization='Bearer '+S.token;
  var r=await fetch(path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined});
  var j={};try{j=await r.json()}catch(e){}
  if(r.status===401&&isAdm){logout();throw new Error('انتهت الجلسة. سجّل الدخول من جديد.')}
  if(!r.ok){var er=new Error(j.error||'حدث خطأ. أعد المحاولة.');er.status=r.status;throw er}
  return j;
}
function logout(){S.token='';S.adm=null;try{localStorage.removeItem(TOKEN_KEY)}catch(e){}var v=$('#adminView');v.dataset.built='';if(S.tab==='admin')renderAdmin()}

/* ---------- helpers ---------- */
function tplOf(st){var t=S.adm&&S.adm.notify&&S.adm.notify.tpl&&S.adm.notify.tpl[st];return {on:t?!!t.on:DEFTPL[st].on,text:(t&&t.text)||DEFTPL[st].text}}
function pillCls(st){return st==='delivered'?'delivered':(st==='cancelled'||st==='returned'||st==='failed')?'cancelled':'confirmed'}
function msgFor(o,st){
  var total=fmt(o.price*o.qty+o.delivery);
  var map={name:o.name,order:o.id,product:(o.productName||'')+' '+o.colorName+'/'+o.size+' ×'+o.qty,total:total,tracking:o.tn||'—',company:o.co||'شركة التوصيل'};
  return tplOf(st).text.replace(/\{(\w+)\}/g,function(m,k){return map[k]!==undefined?map[k]:m});
}
function waLink(o,st){var p=String(o.phone||'').replace(/\D/g,'');if(p.charAt(0)==='0')p='213'+p.slice(1);return 'https://wa.me/'+p+'?text='+encodeURIComponent(msgFor(o,st))}
function pk(p,c,s){return p.id+'|'+c+':'+s}

/* public stock comes from the server; merchant stock is computed from the orders list */
function remP(p,c,s){return Math.max(0,+((p.rem||{})[c+':'+s])||0)}
function colorRemP(p,cid){var t=0;(p.sizes||[]).forEach(function(s){t+=remP(p,cid,s)});return t}
function totalRemP(p){var t=0;(p.colors||[]).forEach(function(c){t+=colorRemP(p,c.id)});return t}
function initial(p,c,s){return Math.max(0,+((p.stock||{})[c+':'+s])||0)}
function remA(p,c,s){return Math.max(0,initial(p,c,s)-(S.sm[pk(p,c,s)]||0))}
function computeSold(){
  var m={};
  if(S.adm)S.adm.orders.forEach(function(o){if(o.status==='cancelled'||o.status==='returned')return;
    var k=o.pid+'|'+o.colorId+':'+o.size;m[k]=(m[k]||0)+(+o.qty||0)});
  S.sm=m;
}
function curP(){return S.pub.products.find(function(x){return x.id===S.pid})||null}
function delOptions(code){
  var o=[];
  S.pub.carriers.forEach(function(c){
    var t=(c.tariffs||{})[code];if(!t)return;
    if(t.home!==null&&t.home!==undefined&&t.home!=='')o.push({id:c.id+':home',label:c.name+' — التوصيل إلى المنزل',price:+t.home});
    if(t.office!==null&&t.office!==undefined&&t.office!=='')o.push({id:c.id+':office',label:c.name+' — الاستلام من المكتب',price:+t.office});
  });
  return o;
}

/* ---------- SHOP ---------- */
var SHIRT='<svg viewBox="0 0 200 200" aria-hidden="true"><path d="M70 20 L40 35 L10 70 L38 92 L55 78 L55 180 L145 180 L145 78 L162 92 L190 70 L160 35 L130 20 Q100 45 70 20 Z" fill="var(--shirt)" stroke="var(--line)" stroke-width="2" stroke-linejoin="round"/></svg>';
function sig(p){return JSON.stringify([p.id,p.name,p.desc,p.price,p.image,(p.colors||[]).map(function(x){return x.id}),p.sizes])}
function msgCard(t){return '<div class="card"><p style="margin:0">'+esc(t)+'</p></div>'}

function renderShop(){
  if(S.done)return;
  var v=$('#shopView');
  if(!S.ready){v.innerHTML=msgCard('جارٍ تحميل المتجر…');S.built='';return}
  var vis=S.pub.products;
  if(!vis.length){v.innerHTML=msgCard('المتجر قيد التجهيز. عد لاحقاً.');S.built='';return}
  var p=curP();
  if(!p&&vis.length===1){S.pid=vis[0].id;p=vis[0]}
  if(!p){S.pid=null;renderList(vis);return}
  if(S.built!==sig(p))buildDetail(p);else updateDetail(p);
}
function renderList(vis){
  S.built='list';
  var v=$('#shopView');
  v.innerHTML='<div class="pgrid">'+vis.map(function(p){
    var col=(p.colors||[])[0],r=totalRemP(p);
    var v0=p.image?'<img alt="" src="'+esc(p.image)+'">':'<div style="--shirt:'+(col?hex(col.hex):'#888')+';display:contents">'+SHIRT+'</div>';
    return '<button type="button" class="pcard" data-p="'+esc(p.id)+'"><div class="pv">'+v0+'</div><div class="pb"><span class="pn">'+esc(p.name)+'</span><span class="pp num">'+fmt(p.price)+'</span><span class="ps">'+(r>0?'متوفر: '+r+' قطعة':'نفد المخزون')+'</span></div></button>';
  }).join('')+'</div>';
  v.onclick=function(e){var b=e.target.closest('[data-p]');if(!b)return;
    var p=S.pub.products.find(function(x){return x.id===b.dataset.p});if(!p)return;
    S.pid=p.id;S.sel.color=(p.colors[0]||{}).id||null;S.sel.size=null;S.sel.qty=1;renderShop();window.scrollTo(0,0)};
}
function buildDetail(p){
  var v=$('#shopView');v.onclick=null;
  v.innerHTML=
   (S.pub.products.length>1?'<button type="button" class="btn sm ghost" id="back" style="margin-bottom:14px">← كل المنتجات</button>':'')+
   '<div class="shop">'+
    '<div class="visual" id="visual"></div>'+
    '<div>'+
      '<h1 class="pname" id="pname"></h1><p class="muted" id="pdesc" style="margin:0"></p>'+
      '<div class="pprice num" id="pprice"></div>'+
      '<div class="field"><span class="lbl">اللون: <b id="cname"></b></span><div class="swatches" id="colors"></div></div>'+
      '<div class="field"><span class="lbl">المقاس</span><div class="sizes" id="sizes"></div></div>'+
      '<div class="stockline" id="stockline"></div>'+
      '<div class="card" id="orderCard">'+
        '<h2>معلومات الطلب</h2>'+
        '<form id="orderform" novalidate>'+
          '<div class="grid2">'+
            '<div class="field"><label for="f-name">الاسم الكامل</label><input class="in" id="f-name" autocomplete="name"></div>'+
            '<div class="field"><label for="f-phone">رقم الهاتف</label><input class="in num" id="f-phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="05XXXXXXXX" dir="ltr" style="text-align:right"></div>'+
          '</div>'+
          '<div class="grid2">'+
            '<div class="field"><label for="f-wil">الولاية</label><select class="in" id="f-wil"></select></div>'+
            '<div class="field"><label for="f-opt">شركة وطريقة التوصيل</label><select class="in" id="f-opt"></select></div>'+
          '</div>'+
          '<div id="geo"></div>'+
          '<div class="field" style="max-width:160px"><label for="f-qty">الكمية</label><input class="in num" id="f-qty" type="number" min="1" value="1" inputmode="numeric"></div>'+
          '<div class="sum" id="sum"></div>'+
          '<button class="btn" id="submit" type="submit">تأكيد الطلب</button>'+
          '<div class="err" id="err" role="alert"></div>'+
        '</form>'+
      '</div>'+
    '</div>'+
   '</div>';
  S.built=sig(p);
  if(!S.sel.color||!p.colors.some(function(x){return x.id===S.sel.color}))S.sel.color=(p.colors[0]||{}).id||null;
  if(S.sel.size&&p.sizes.indexOf(S.sel.size)<0)S.sel.size=null;
  var back=$('#back');if(back)back.addEventListener('click',function(){S.pid=null;S.built='';renderShop();window.scrollTo(0,0)});
  $('#orderform').addEventListener('submit',function(e){e.preventDefault();submitOrder()});
  $('#f-wil').addEventListener('change',function(e){S.sel.wil=e.target.value;S.sel.opt='';fillOpts();loadGeo();renderGeo();updateDetail(curP())});
  $('#f-opt').addEventListener('change',function(e){S.sel.opt=e.target.value;renderGeo();updateDetail(curP())});
  $('#f-qty').addEventListener('input',function(e){S.sel.qty=Math.max(1,parseInt(e.target.value,10)||1);updateDetail(curP())});
  $('#colors').addEventListener('click',function(e){var b=e.target.closest('[data-c]');if(!b)return;S.sel.color=b.dataset.c;updateDetail(curP())});
  $('#sizes').addEventListener('click',function(e){var b=e.target.closest('[data-s]');if(!b||b.disabled)return;S.sel.size=b.dataset.s;updateDetail(curP())});
  fillWil();fillOpts();renderGeo();updateDetail(p);
}
function fillWil(){
  var el=$('#f-wil');if(!el)return;
  el.innerHTML='<option value="">اختر الولاية</option>'+WIL.map(function(n,i){return '<option value="'+CODES[i]+'">'+CODES[i]+' - '+esc(n)+'</option>'}).join('');
  el.value=S.sel.wil;if(el.value!==S.sel.wil){S.sel.wil='';el.value=''}
}
function fillOpts(){
  var el=$('#f-opt');if(!el)return;
  if(!S.sel.wil){el.innerHTML='<option value="">اختر الولاية أولاً</option>';el.disabled=true;S.sel.opt='';return}
  var o=delOptions(S.sel.wil);el.disabled=false;
  if(!o.length){el.innerHTML='<option value="">لا يتوفر توصيل لهذه الولاية</option>';S.sel.opt='';return}
  el.innerHTML='<option value="">اختر شركة وطريقة التوصيل</option>'+o.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.label)+' — '+fmt(x.price)+'</option>'}).join('');
  el.value=S.sel.opt;if(el.value!==S.sel.opt){S.sel.opt='';el.value=''}
}
function loadGeo(){
  var w=S.sel.wil;if(!w||S.geo[w])return;
  api('/api/geo?wil='+w).then(function(g){S.geo[w]=g}).catch(function(){S.geo[w]={communes:[],centers:[]}}).then(function(){if(S.sel.wil===w)renderGeo()});
}
function renderGeo(){
  var box=$('#geo');if(!box)return;
  var o=delOptions(S.sel.wil).find(function(x){return x.id===S.sel.opt});
  if(!o){box.innerHTML='';return}
  var type=S.sel.opt.split(':')[1],g=S.geo[S.sel.wil]||{communes:[],centers:[]},h='';
  if(type==='home'){
    h+='<div class="grid2"><div class="field"><label for="f-commune">البلدية</label>'+
      (g.communes.length?'<select class="in" id="f-commune"><option value="">اختر البلدية</option>'+g.communes.map(function(c){return '<option>'+esc(c)+'</option>'}).join('')+'</select>':'<input class="in" id="f-commune" autocomplete="address-level2">')+
      '</div><div class="field"><label for="f-addr">العنوان الكامل</label><input class="in" id="f-addr" autocomplete="street-address"></div></div>';
  }else{
    h+='<div class="field"><label for="f-center">مكتب الاستلام</label>'+
      (g.centers.length?'<select class="in" id="f-center"><option value="">اختر المكتب</option>'+g.centers.map(function(c){return '<option value="'+esc(c.id)+'" data-commune="'+esc(c.commune||'')+'">'+esc(c.name)+(c.commune?' — '+esc(c.commune):'')+'</option>'}).join('')+'</select>':'<input class="in" id="f-center" placeholder="اسم المكتب أو البلدية">')+'</div>';
  }
  box.innerHTML=h;
}
function updateDetail(p){
  if(!p||!$('#pname'))return;
  var col=p.colors.find(function(x){return x.id===S.sel.color})||p.colors[0];
  $('#pname').textContent=p.name||'';$('#pdesc').textContent=p.desc||'';$('#pprice').textContent=fmt(p.price);
  $('#cname').textContent=col?col.name:'';
  var vis=$('#visual');
  if(p.image){vis.innerHTML='<img alt="" src="'+esc(p.image)+'"><span class="tag">'+esc(col?col.name:'')+'</span>'}
  else{vis.style.setProperty('--shirt',col?hex(col.hex):'#888');vis.innerHTML=SHIRT+'<span class="tag">'+esc(col?col.name:'')+'</span>'}
  $('#colors').innerHTML=p.colors.map(function(x){
    var r=colorRemP(p,x.id);
    return '<button type="button" class="sw'+(r<=0?' out':'')+'" data-c="'+esc(x.id)+'" aria-pressed="'+(x.id===S.sel.color)+'" aria-label="'+esc(x.name)+(r<=0?' (نفد)':'')+'" title="'+esc(x.name)+'" style="--c:'+hex(x.hex)+'"><span></span></button>';
  }).join('');
  $('#sizes').innerHTML=p.sizes.map(function(s){
    var r=col?remP(p,col.id,s):0;
    return '<button type="button" class="sz" data-s="'+esc(s)+'" aria-pressed="'+(s===S.sel.size)+'"'+(r<=0?' disabled':'')+'><b>'+esc(s)+'</b><small>'+(r<=0?'نفد':'متبقي '+r)+'</small></button>';
  }).join('');
  var sl=$('#stockline'),tot=col?colorRemP(p,col.id):0,r=(col&&S.sel.size)?remP(p,col.id,S.sel.size):null;
  sl.className='stockline';
  if(r===null){sl.textContent=tot>0?('المتوفر من هذا اللون: '+tot+' قطعة — اختر المقاس'):'هذا اللون نفد';if(tot<=0)sl.classList.add('out')}
  else{sl.textContent=r>0?(r<=5?'آخر '+r+' قطع متبقية':'متبقي '+r+' قطعة'):'نفد هذا المقاس';if(r<=0)sl.classList.add('out');else if(r<=5)sl.classList.add('low')}
  var q=$('#f-qty');if(r!==null&&r>0){q.max=r;if(S.sel.qty>r){S.sel.qty=r;q.value=r}}
  var o=delOptions(S.sel.wil).find(function(x){return x.id===S.sel.opt});
  var sub=(+p.price||0)*S.sel.qty,dp=o?o.price:null;
  $('#sum').innerHTML=
    '<div><span>'+fmt(p.price)+' × '+S.sel.qty+'</span><span class="num">'+fmt(sub)+'</span></div>'+
    '<div><span>التوصيل</span><span class="num">'+(dp===null?'—':fmt(dp))+'</span></div>'+
    '<div class="tot"><span>المجموع</span><span class="num">'+fmt(sub+(dp||0))+'</span></div>';
  $('#submit').disabled=S.sending;
}
function readGeo(){
  var type=S.sel.opt.split(':')[1],o={commune:'',address:'',centerId:'',centerName:''};
  if(type==='home'){o.commune=($('#f-commune')||{}).value||'';o.address=($('#f-addr')||{}).value||''}
  else{var c=$('#f-center');if(c){if(c.tagName==='SELECT'){o.centerId=c.value;var op=c.selectedOptions[0];o.centerName=c.value&&op?op.textContent:'';o.commune=c.value&&op?op.dataset.commune||'':''}else o.centerName=c.value}}
  return o;
}
function validate(p){
  var name=$('#f-name').value.trim(),phone=$('#f-phone').value.replace(/[\s.-]/g,'');
  if(!S.sel.size)return 'اختر المقاس.';
  if(!name||name.length<3)return 'اكتب اسمك الكامل.';
  if(!/^0[567]\d{8}$/.test(phone))return 'رقم الهاتف غير صحيح. مثال: 0555123456';
  if(!S.sel.wil)return 'اختر الولاية.';
  if(!delOptions(S.sel.wil).some(function(x){return x.id===S.sel.opt}))return 'اختر شركة وطريقة التوصيل.';
  var g=readGeo(),type=S.sel.opt.split(':')[1];
  if(type==='home'&&(!g.commune.trim()||g.address.trim().length<5))return 'اكتب البلدية والعنوان الكامل.';
  if(type==='office'&&!g.centerId&&g.centerName.trim().length<2)return 'اختر مكتب الاستلام.';
  var r=remP(p,S.sel.color,S.sel.size);
  if(r<S.sel.qty)return 'الكمية المطلوبة غير متوفرة. المتبقي: '+r;
  return '';
}
async function submitOrder(){
  var err=$('#err');err.textContent='';
  if(S.sending)return;
  var p=curP();if(!p)return;
  var bad=validate(p);if(bad){err.textContent=bad;return}
  var g=readGeo();
  S.sending=true;$('#submit').disabled=true;$('#submit').textContent='جارٍ الإرسال…';
  try{
    var r=await api('/api/orders',{method:'POST',body:{pid:p.id,color:S.sel.color,size:S.sel.size,qty:S.sel.qty,wil:S.sel.wil,opt:S.sel.opt,
      name:$('#f-name').value.trim(),phone:$('#f-phone').value.replace(/[\s.-]/g,''),commune:g.commune,address:g.address,centerId:g.centerId,centerName:g.centerName}});
    S.done={id:r.id,total:r.total,item:r.item};renderDone();
  }catch(e){
    var er=$('#err');if(er)er.textContent=e.message;
    if(e.status===409)loadShop();
  }finally{S.sending=false;var b=$('#submit');if(b){b.disabled=false;b.textContent='تأكيد الطلب'}}
}
function renderDone(){
  try{localStorage.setItem('lastOrder',S.done.id)}catch(e){}
  var v=$('#shopView');v.onclick=null;
  v.innerHTML='<div class="card done"><h2>تم استلام طلبك</h2><p class="muted" style="margin:0 0 12px">'+esc(S.done.item)+'</p><p>رقم الطلب: <span class="code">'+esc(S.done.id)+'</span></p><p class="num" style="font-weight:700;font-size:1.2rem">المجموع: '+esc(fmt(S.done.total))+'</p><p class="muted">سيتصل بك البائع على رقم هاتفك لتأكيد الطلب.</p><div class="row" style="justify-content:center"><button class="btn sm" id="trk" type="button">تتبّع طلبيتي</button><button class="btn sm ghost" id="again" type="button">طلب آخر</button></div></div>';
  $('#again').addEventListener('click',function(){S.done=null;S.built='';renderShop()});
  $('#trk').addEventListener('click',function(){S.trackId=S.done.id;setTab('track')});
  loadShop();
}

/* ---------- customer tracking ---------- */
function renderTrack(){
  var v=$('#trackView');
  if(!v.dataset.b){
    v.dataset.b='1';
    if(!S.trackId){try{S.trackId=localStorage.getItem('lastOrder')||''}catch(e){}}
    v.innerHTML='<div class="card" style="max-width:560px;margin:0 auto"><h2>تتبّع طلبيتك</h2><form id="tform"><div class="field"><label for="t-id">رقم الطلبية</label><input class="in" id="t-id" dir="ltr" style="text-align:right" autocomplete="off"></div><button class="btn" type="submit">تتبّع</button></form><div id="tres" style="margin-top:18px"></div></div>';
    $('#tform').addEventListener('submit',function(e){e.preventDefault();S.trackId=$('#t-id').value.trim();renderTrack()});
  }
  var inp=$('#t-id');if(document.activeElement!==inp)inp.value=S.trackId||'';
  var r=$('#tres'),id=S.trackId;
  if(!id){r.innerHTML='<p class="muted" style="margin:0">اكتب رقم الطلبية الذي ظهر لك بعد تأكيد الطلب.</p>';return}
  r.innerHTML='<p class="muted">جارٍ البحث…</p>';
  api('/api/track?id='+encodeURIComponent(id)).then(function(t){
    if(S.trackId!==id)return;
    var st=t.status,idx=FLOW.indexOf(st);
    var h='<p>الحالة الحالية: <span class="pill '+pillCls(st)+'">'+esc(STATUS[st]||st)+'</span></p>';
    if(idx>=0)h+='<ol class="tl">'+FLOW.map(function(k,i){return '<li class="'+(i<idx?'done':i===idx?'cur':'')+'">'+esc(STATUS[k])+'</li>'}).join('')+'</ol>';
    if(t.co||t.tn)h+='<p>شركة التوصيل: <b>'+esc(t.co||'—')+'</b><br>رقم التتبع: <span class="code">'+esc(t.tn||'—')+'</span></p>';
    r.innerHTML=h;
  }).catch(function(e){if(S.trackId===id)r.innerHTML='<div class="notice bad">'+(e.status===404?'لم نجد طلبية بهذا الرقم. تأكد من الرقم وأعد المحاولة.':esc(e.message))+'</div>'});
}

/* ---------- MERCHANT ---------- */
function stOf(o){return o.status||'new'}
function renderAdmin(){
  var v=$('#adminView');
  if(!S.token){
    v.dataset.built='';
    v.innerHTML='<div class="card" style="max-width:420px;margin:0 auto"><h2>دخول التاجر</h2><form id="lform"><div class="field"><label for="l-pw">كلمة السر</label><input class="in" id="l-pw" type="password" autocomplete="current-password"></div><button class="btn" type="submit">دخول</button><div class="err" id="l-err" role="alert"></div></form></div>';
    $('#lform').addEventListener('submit',async function(e){e.preventDefault();
      try{var r=await api('/api/login',{method:'POST',body:{password:$('#l-pw').value}});S.token=r.token;try{localStorage.setItem(TOKEN_KEY,r.token)}catch(x){}await loadAdmin(true)}
      catch(x){$('#l-err').textContent=x.message}});
    return;
  }
  if(!S.adm){v.innerHTML=msgCard('جارٍ تحميل لوحة التاجر…');v.dataset.built='';loadAdmin(true);return}
  if(!v.dataset.built){
    v.dataset.built='1';
    v.innerHTML=
      '<div class="row" style="justify-content:space-between"><h2 style="margin:0">لوحة التاجر</h2><button type="button" class="btn sm ghost" id="logout">خروج</button></div>'+
      '<section class="sec"><div class="stats" id="a-stats"></div></section>'+
      '<section class="sec"><h2>المخزون والأرباح حسب المنتج</h2><div id="a-prods"></div></section>'+
      '<section class="sec"><div class="row" style="justify-content:space-between"><h2 style="margin:0">الطلبات</h2><span id="a-ysync"></span></div><div class="scroll" id="a-orders"></div></section>'+
      '<section class="sec card" id="a-notify"></section>'+
      '<div class="cols"><section class="sec card" id="a-pedit"></section><section class="sec card" id="a-carriers"></section></div>';
    $('#logout').addEventListener('click',logout);
    buildProdEditor();buildCarriers();buildNotify();
    $('#a-orders').addEventListener('change',function(e){var t=e.target;
      if(t.dataset.st)act('/api/admin/status',{id:t.dataset.st,status:t.value},'تم تحديث الحالة');
      else if(t.dataset.co)ship(t.dataset.co,{co:t.value});
      else if(t.dataset.tn)ship(t.dataset.tn,{tn:t.value.trim()})});
    $('#a-orders').addEventListener('click',function(e){
      var a=e.target.closest('[data-wa]');if(a){api('/api/admin/notified',{method:'POST',body:{key:a.dataset.wa}}).then(function(){S.adm.notified[a.dataset.wa]=Date.now()}).catch(function(){});return}
      var y=e.target.closest('[data-ys]');if(y){sendYal(y.dataset.ys,y)}});
    $('#a-ysync').addEventListener('click',function(e){if(e.target.id==='ysync')syncYal(e.target)});
  }
  renderStats();renderProdBlocks();renderOrders();
}
async function loadAdmin(rebuild){
  if(!S.token)return;
  try{S.adm=await api('/api/admin/all');computeSold();
    var v=$('#adminView');if(rebuild)v.dataset.built='';
    if(S.tab==='admin')renderAdmin();
  }catch(e){if(S.token)showMsg(e.message,true)}
}
async function act(path,body,okMsg){
  try{await api(path,{method:'POST',body:body});if(okMsg)toast(okMsg);await loadAdmin(false)}
  catch(e){toast(e.message)}
}
async function ship(id,patch){
  var o=S.adm.orders.find(function(x){return x.id===id})||{};
  await act('/api/admin/ship',{id:id,co:patch.co!==undefined?patch.co:o.co,tn:patch.tn!==undefined?patch.tn:o.tn},'تم الحفظ');
}
async function sendYal(id,btn){
  btn.disabled=true;btn.textContent='جارٍ الإرسال…';
  try{var r=await api('/api/admin/yalidine/send',{method:'POST',body:{id:id}});toast('أُرسلت إلى Yalidine. رقم التتبع: '+r.tn)}
  catch(e){alert_(e.message)}
  await loadAdmin(false);
}
async function syncYal(btn){
  btn.disabled=true;btn.textContent='جارٍ التحديث…';
  try{var r=await api('/api/admin/yalidine/sync',{method:'POST',body:{}});toast('فُحصت '+r.checked+' طلبية، وتغيّرت حالة '+r.changed+(r.errors.length?' — أخطاء: '+r.errors.length:''))}
  catch(e){alert_(e.message)}
  await loadAdmin(false);
}
function alert_(m){showMsg(m,true);window.scrollTo(0,0)}

function renderStats(){
  var rev=0,prof=0,n=0,all=S.adm.orders;
  all.forEach(function(o){var s=stOf(o);if(s==='cancelled'||s==='returned')return;n++;rev+=o.price*o.qty;prof+=(o.price-o.cost)*o.qty});
  var cnt=function(a){return all.filter(function(o){return a.indexOf(stOf(o))>=0}).length};
  $('#a-stats').innerHTML=[
    ['عدد الطلبات (غير الملغاة)',n,''],['بانتظار التأكيد',cnt(['new']),''],['قيد التوصيل',cnt(['shipped','transit','out','office']),''],
    ['رسائل واتساب أُرسلت',Object.keys(S.adm.notified).length,''],['إجمالي المبيعات',fmt(rev),''],['الفائدة المحققة',fmt(prof),'hl']
  ].map(function(x){return '<div class="stat '+x[2]+'"><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></div>'}).join('');
}
function renderProdBlocks(){
  var el=$('#a-prods'),ps=S.adm.products;
  if(!ps.length){el.innerHTML='<p class="muted">لا توجد منتجات بعد. أضف منتجك الأول من «المنتجات» أسفل الصفحة.</p>';return}
  el.innerHTML=ps.map(function(p){
    var init=0,rem=0,sold=0;
    p.colors.forEach(function(c){p.sizes.forEach(function(s){init+=initial(p,c.id,s);rem+=remA(p,c.id,s);sold+=Math.min(initial(p,c.id,s),S.sm[pk(p,c.id,s)]||0)})});
    var unit=(+p.price||0)-(+p.cost||0);
    var tiles=[['السعر الأصلي (التكلفة)',fmt(p.cost)],['سعر البيع',fmt(p.price)],['الفائدة للقطعة',fmt(unit)],['العدد الابتدائي',init],['المباع',sold],['المتبقي',rem],['الفائدة لو بيع كل المخزون',fmt(unit*init)]]
      .map(function(x){return '<div class="stat"><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></div>'}).join('');
    var h='<table><thead><tr><th>اللون</th>'+p.sizes.map(function(s){return '<th>'+esc(s)+'<br><span style="font-weight:400">متبقي / ابتدائي</span></th>'}).join('')+'<th>المجموع المتبقي</th></tr></thead><tbody>';
    p.colors.forEach(function(col){
      var tr=0;
      h+='<tr><td><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:'+hex(col.hex)+';border:1px solid var(--line);vertical-align:-2px;margin-inline-end:8px"></span>'+esc(col.name)+'</td>';
      p.sizes.forEach(function(s){var r=remA(p,col.id,s),i=initial(p,col.id,s);tr+=r;h+='<td class="num '+(r<=0?'cell-out':(r<=3?'cell-low':''))+'">'+r+' / '+i+'</td>'});
      h+='<td class="num"><b>'+tr+'</b></td></tr>';
    });
    return '<div class="pblock"><h3>'+esc(p.name)+(p.active===false?' <span class="pill">مخفي عن الزبائن</span>':'')+'</h3><div class="stats">'+tiles+'</div><div class="scroll">'+h+'</tbody></table></div></div>';
  }).join('');
}
function carrierOf(o){return S.adm.carriers.find(function(c){return c.id===o.carrierId})}
function companyOpts(sel){
  var cs=S.adm.carriers.length?S.adm.carriers.map(function(c){return c.name}):PRESET_CARRIERS.slice();
  if(sel&&cs.indexOf(sel)<0)cs.push(sel);
  return '<option value="">—</option>'+cs.map(function(c){return '<option'+(c===sel?' selected':'')+'>'+esc(c)+'</option>'}).join('');
}
function renderOrders(){
  var el=$('#a-orders'),list=S.adm.orders;
  $('#a-ysync').innerHTML=S.adm.yalidine?'<button type="button" class="btn sm ghost" id="ysync">تحديث حالات Yalidine</button>':'<span class="muted">مفاتيح Yalidine غير مضافة</span>';
  if(!list.length){el.innerHTML='<p class="muted" style="padding:14px;margin:0">لا توجد طلبات بعد. كل طلب جديد سيظهر هنا وينقص المخزون تلقائياً.</p>';return}
  var h='<table style="min-width:1500px"><thead><tr><th>رقم الطلبية</th><th>التاريخ</th><th>الزبون</th><th>الهاتف</th><th>الولاية</th><th>العنوان / المكتب</th><th>التوصيل</th><th>المنتج</th><th>المجموع</th><th>الفائدة</th><th>شركة التوصيل</th><th>رقم التتبع</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>';
  list.forEach(function(o){
    var st=stOf(o),d=new Date(o.t),canc=(st==='cancelled'||st==='returned'),tp=tplOf(st),sent=S.adm.notified[o.id+'_'+st],car=carrierOf(o);
    var where=o.ctype==='office'?('مكتب: '+(o.centerName||'—')):((o.commune||'')+' — '+(o.address||''));
    var yBtn=(S.adm.yalidine&&car&&car.provider==='yalidine'&&!o.tn)?'<button type="button" class="btn sm" data-ys="'+esc(o.id)+'">أرسل إلى Yalidine</button> ':'';
    h+='<tr'+(canc?' style="opacity:.55"':'')+'><td class="num" dir="ltr" style="text-align:right">'+esc(o.id)+'</td><td class="num">'+d.toLocaleDateString('en-GB')+' '+d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})+'</td>'+
    '<td>'+esc(o.name)+'</td><td class="num" dir="ltr" style="text-align:right">'+esc(o.phone)+'</td><td>'+esc(o.wilaya)+'</td><td style="white-space:normal;min-width:180px">'+esc(where)+'</td>'+
    '<td>'+esc(o.deliveryLabel)+' ('+fmt(o.delivery)+')</td>'+
    '<td>'+esc(o.productName||'')+' '+esc(o.colorName)+' / '+esc(o.size)+' × '+(+o.qty)+'</td>'+
    '<td class="num">'+fmt(o.price*o.qty+o.delivery)+'</td><td class="num">'+fmt((o.price-o.cost)*o.qty)+'</td>'+
    '<td><select class="in" style="padding:4px 8px" data-co="'+esc(o.id)+'" aria-label="شركة التوصيل">'+companyOpts(o.co)+'</select></td>'+
    '<td><input class="in" style="padding:4px 8px;width:150px" dir="ltr" data-tn="'+esc(o.id)+'" value="'+esc(o.tn||'')+'" aria-label="رقم التتبع"></td>'+
    '<td><select class="in" style="padding:4px 8px" data-st="'+esc(o.id)+'" aria-label="حالة الطلب">'+Object.keys(STATUS).map(function(k){return '<option value="'+k+'"'+(k===st?' selected':'')+'>'+STATUS[k]+'</option>'}).join('')+'</select></td>'+
    '<td>'+yBtn+(tp.on?(sent?'<span class="pill delivered">✓ أُرسلت</span> ':'')+'<a class="btn sm" style="display:inline-block;text-decoration:none" href="'+esc(waLink(o,st))+'" target="_blank" rel="noopener" data-wa="'+esc(o.id+'_'+st)+'">'+(sent?'أعد الإرسال':'أرسل واتساب')+'</a>':'<span class="muted">واتساب معطّل</span>')+'</td></tr>';
  });
  el.innerHTML=h+'</tbody></table>';
}

/* ---- notification editor ---- */
function buildNotify(){
  var el=$('#a-notify');if(!el)return;
  var d=S.ndraft={tpl:{}};
  Object.keys(STATUS).forEach(function(k){var t=tplOf(k);d.tpl[k]={on:t.on,text:t.text}});
  el.innerHTML='<h2>إشعارات الزبائن عبر واتساب</h2><p class="muted" style="margin-top:0">فعّل الرسالة المناسبة لكل حالة وعدّل نصها. عند تغيير حالة الطلبية يظهر زر «أرسل واتساب» في جدول الطلبات، يفتح المحادثة مع الزبون والرسالة جاهزة. المتغيرات: {name} {order} {product} {total} {tracking} {company}</p>'+
   Object.keys(STATUS).map(function(k){return '<div class="ntf"><label class="ntf-h"><input type="checkbox" data-on="'+k+'"'+(d.tpl[k].on?' checked':'')+'><b>'+esc(STATUS[k])+'</b></label><textarea class="in" rows="2" data-tx="'+k+'" aria-label="نص رسالة '+esc(STATUS[k])+'"></textarea></div>'}).join('')+
   '<button type="button" class="btn" id="n-save">حفظ الإشعارات</button><div class="err" id="n-err"></div>';
  el.querySelectorAll('[data-tx]').forEach(function(t){t.value=d.tpl[t.dataset.tx].text});
  el.oninput=function(e){var t=e.target;if(t.dataset.tx)S.ndraft.tpl[t.dataset.tx].text=t.value};
  el.onchange=function(e){var t=e.target;if(t.dataset.on)S.ndraft.tpl[t.dataset.on].on=t.checked};
  $('#n-save').onclick=async function(){
    try{await api('/api/admin/notify',{method:'PUT',body:{tpl:S.ndraft.tpl}});S.adm.notify={tpl:S.ndraft.tpl};toast('تم حفظ الإشعارات')}
    catch(x){$('#n-err').textContent=x.message}
  };
}

/* ---- product editor ---- */
function newProduct(){return {id:'p'+Date.now().toString(36),name:'',desc:'',price:0,cost:0,image:'',colors:[{id:'c1',name:'أسود',hex:'#1d1d1d'}],sizes:['S','M','L','XL'],stock:{},active:true,order:Date.now()}}
function buildProdEditor(){
  var el=$('#a-pedit');if(!el)return;
  var ps=S.adm.products;
  var ex=ps.find(function(x){return x.id===S.edId});
  if(!ex&&!S.pnew&&ps.length){ex=ps[0];S.edId=ex.id}
  if(ex){S.pdraft=clone(ex);S.pnew=false}else{S.pdraft=newProduct();S.pnew=true;S.edId=null}
  var d=S.pdraft;
  el.innerHTML='<h2>المنتجات</h2>'+
   '<div class="field"><label for="pe-sel">اختر منتجاً للتعديل</label><select class="in" id="pe-sel">'+ps.map(function(p){return '<option value="'+esc(p.id)+'"'+(!S.pnew&&p.id===S.edId?' selected':'')+'>'+esc(p.name||p.id)+'</option>'}).join('')+'<option value="__new"'+(S.pnew?' selected':'')+'>+ منتج جديد</option></select></div>'+
   '<div class="field"><label for="s-name">اسم المنتج</label><input class="in" id="s-name"></div>'+
   '<div class="field"><label for="s-desc">وصف قصير</label><textarea class="in" id="s-desc" rows="2"></textarea></div>'+
   '<div class="grid2"><div class="field"><label for="s-cost">السعر الأصلي (دج)</label><input class="in num" id="s-cost" type="number" min="0" inputmode="numeric"></div>'+
   '<div class="field"><label for="s-price">سعر البيع (دج)</label><input class="in num" id="s-price" type="number" min="0" inputmode="numeric"></div></div>'+
   '<div class="field"><label class="chk"><input type="checkbox" id="s-active"> عرض المنتج في المتجر</label></div>'+
   '<div class="field"><span class="lbl">صورة المنتج (اختيارية)</span><div class="row"><input id="s-img" type="file" accept="image/*"><span id="s-imgst" class="muted"></span><button type="button" class="btn sm ghost" id="s-imgrm">حذف الصورة</button></div></div>'+
   '<div class="field"><span class="lbl">الألوان</span><div id="s-colors"></div><button type="button" class="btn sm ghost" id="s-addc">+ إضافة لون</button></div>'+
   '<div class="field"><label for="s-sizes">المقاسات (افصل بينها بفاصلة)</label><input class="in" id="s-sizes" dir="ltr" style="text-align:right"></div>'+
   '<div class="field"><span class="lbl">العدد الابتدائي لكل لون ومقاس</span><div class="scroll" id="s-stock"></div></div>'+
   '<div class="row"><button type="button" class="btn" id="s-save" style="flex:1">حفظ المنتج</button>'+(S.pnew?'':'<button type="button" class="btn sm danger" id="s-del">'+(S.delAsk===d.id?'اضغط للتأكيد: حذف المنتج':'حذف المنتج')+'</button>')+'</div><div class="err" id="s-err"></div>';
  $('#s-name').value=d.name||'';$('#s-desc').value=d.desc||'';$('#s-cost').value=d.cost;$('#s-price').value=d.price;$('#s-sizes').value=(d.sizes||[]).join(', ');
  $('#s-active').checked=d.active!==false;
  $('#s-imgst').textContent=d.image?'توجد صورة':'';
  drawColors();drawStockGrid();
  $('#pe-sel').onchange=function(e){S.delAsk='';if(e.target.value==='__new'){S.pnew=true;S.edId=null}else{S.pnew=false;S.edId=e.target.value}buildProdEditor()};
  el.oninput=function(e){
    var t=e.target;
    if(t.id==='s-name')S.pdraft.name=t.value;
    else if(t.id==='s-desc')S.pdraft.desc=t.value;
    else if(t.id==='s-cost')S.pdraft.cost=parseFloat(t.value)||0;
    else if(t.id==='s-price')S.pdraft.price=parseFloat(t.value)||0;
    else if(t.dataset.cn!==undefined){S.pdraft.colors[+t.dataset.cn].name=t.value;drawStockGrid()}
    else if(t.dataset.ch!==undefined){S.pdraft.colors[+t.dataset.ch].hex=t.value}
    else if(t.dataset.sk){S.pdraft.stock[t.dataset.sk]=Math.max(0,parseInt(t.value,10)||0)}
    else if(t.id==='s-sizes'){S.pdraft.sizes=t.value.split(/[,،]/).map(function(x){return x.trim()}).filter(function(x,i,a){return x&&a.indexOf(x)===i})}
  };
  el.onchange=function(e){var t=e.target;if(t.id==='s-active')S.pdraft.active=t.checked;if(t.id==='s-sizes')drawStockGrid()};
  el.onclick=function(e){
    var b=e.target.closest('button');if(!b)return;
    if(b.dataset.rc!==undefined){S.pdraft.colors.splice(+b.dataset.rc,1);drawColors();drawStockGrid()}
    else if(b.id==='s-addc'){S.pdraft.colors.push({id:'c'+Date.now().toString(36),name:'لون جديد',hex:'#888888'});drawColors();drawStockGrid()}
    else if(b.id==='s-imgrm'){S.pdraft.image='';$('#s-imgst').textContent=''}
    else if(b.id==='s-save')saveProduct();
    else if(b.id==='s-del')deleteProduct();
  };
  $('#s-img').onchange=uploadImage;
}
function drawColors(){
  $('#s-colors').innerHTML=S.pdraft.colors.map(function(c,i){
    return '<div class="row"><input type="color" data-ch="'+i+'" value="'+hex(c.hex)+'" aria-label="لون"><input class="in" data-cn="'+i+'" value="'+esc(c.name)+'" aria-label="اسم اللون"><button type="button" class="btn sm danger" data-rc="'+i+'">حذف</button></div>';
  }).join('');
}
function drawStockGrid(){
  var d=S.pdraft,el=$('#s-stock');
  if(!d.colors.length||!d.sizes.length){el.innerHTML='<p class="muted" style="padding:12px;margin:0">أضف لوناً ومقاساً لتحديد العدد.</p>';return}
  var h='<table style="min-width:0"><thead><tr><th>اللون</th>'+d.sizes.map(function(s){return '<th>'+esc(s)+'</th>'}).join('')+'</tr></thead><tbody>';
  d.colors.forEach(function(c){
    h+='<tr><td>'+esc(c.name)+'</td>'+d.sizes.map(function(s){var k=c.id+':'+s;
      return '<td><input class="in stockin num" type="number" min="0" inputmode="numeric" data-sk="'+esc(k)+'" value="'+(+d.stock[k]||0)+'" aria-label="'+esc(c.name+' '+s)+'"></td>'}).join('')+'</tr>';
  });
  el.innerHTML=h+'</tbody></table>';
}
function uploadImage(e){
  var f=e.target.files&&e.target.files[0];if(!f)return;
  var st=$('#s-imgst');st.textContent='جارٍ تجهيز الصورة…';
  var img=new Image(),url=URL.createObjectURL(f);
  img.onload=function(){
    var max=900,sc=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');
    c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    S.pdraft.image=c.toDataURL('image/jpeg',0.82);URL.revokeObjectURL(url);
    st.textContent='تم تجهيز الصورة — اضغط حفظ';
  };
  img.onerror=function(){st.textContent='تعذر قراءة الصورة'};
  img.src=url;
}
async function saveProduct(){
  var d=S.pdraft,er=$('#s-err');er.textContent='';
  if(!d.name||!d.name.trim()){er.textContent='اكتب اسم المنتج.';return}
  if(!(d.price>0)){er.textContent='سعر البيع يجب أن يكون أكبر من صفر.';return}
  if(!d.colors.length||!d.sizes.length){er.textContent='أضف لوناً ومقاساً واحداً على الأقل.';return}
  try{
    await api('/api/admin/product',{method:'PUT',body:d});
    S.edId=d.id;S.pnew=false;toast('تم حفظ المنتج');await loadAdmin(false);buildProdEditor();
  }catch(x){er.textContent=x.message}
}
async function deleteProduct(){
  var d=S.pdraft;
  if(S.delAsk!==d.id){S.delAsk=d.id;var b=$('#s-del');if(b)b.textContent='اضغط للتأكيد: حذف المنتج';return}
  try{await api('/api/admin/product?id='+encodeURIComponent(d.id),{method:'DELETE'});S.delAsk='';S.edId=null;S.pnew=false;toast('تم حذف المنتج');await loadAdmin(false);buildProdEditor()}
  catch(x){$('#s-err').textContent=x.message}
}

/* ---- carrier editor ---- */
function buildCarriers(){
  var el=$('#a-carriers');if(!el)return;
  S.cdraft=clone(S.adm.carriers);
  if(!S.cdraft.some(function(c){return c.id===S.cid}))S.cid=(S.cdraft[0]||{}).id||null;
  drawCarriers();
}
function curCarrier(){return S.cdraft.find(function(c){return c.id===S.cid})||null}
function drawCarriers(){
  var el=$('#a-carriers'),c=curCarrier();
  var h='<h2>شركات التوصيل وأسعارها</h2><p class="muted" style="margin-top:0">أضف شركة التوصيل وأدخل أسعارها لكل ولاية (المنزل والمكتب)، أو اربطها بـ Yalidine لجلب الأسعار تلقائياً. تظهر الأسعار للزبون حسب الولاية. اترك الخانة فارغة إذا لم تتوفر الخدمة.</p>'+
   '<div class="field"><label for="ce-sel">الشركة</label><select class="in" id="ce-sel">'+S.cdraft.map(function(x){return '<option value="'+esc(x.id)+'"'+(x.id===S.cid?' selected':'')+'>'+esc(x.name)+(x.active===false?' (معطّلة)':'')+'</option>'}).join('')+'</select></div>'+
   '<div class="row"><input class="in" id="ce-new" list="ce-presets" placeholder="اسم شركة جديدة" aria-label="اسم شركة جديدة"><datalist id="ce-presets">'+PRESET_CARRIERS.map(function(n){return '<option value="'+esc(n)+'">'}).join('')+'</datalist><button type="button" class="btn sm ghost" id="ce-add">+ إضافة شركة</button></div>';
  if(c){
    var isY=c.provider==='yalidine';
    h+='<div class="field"><label for="ce-name">اسم الشركة</label><input class="in" id="ce-name"></div>'+
    '<div class="field"><label for="ce-prov">نوع الربط</label><select class="in" id="ce-prov"><option value="manual"'+(isY?'':' selected')+'>يدوي (أسعار أدخلها بنفسي)</option><option value="yalidine"'+(isY?' selected':'')+'>Yalidine عبر API</option></select></div>'+
    (isY?'<div class="notice'+(S.adm.yalidine?'':' bad')+'">'+(S.adm.yalidine?'مفاتيح Yalidine موجودة. احفظ الشركات ثم اضغط «جلب الأسعار من Yalidine». أسعار المنزل والمكتب تُحسب لكل ولاية بالقيمة الأكثر تكراراً بين بلدياتها، ويمكنك تعديل أي رقم بعدها. أرسل الطلبيات من جدول الطلبات.':'لم تُضف مفاتيح Yalidine بعد. أضف YALIDINE_ID و YALIDINE_TOKEN في إعدادات Cloudflare (انظر الشرح).')+(S.adm.fromWilaya?'':' ملاحظة: لم تُضف FROM_WILAYA.')+'</div>'+(S.adm.yalidine?'<div class="row"><button type="button" class="btn sm" id="ce-fees">جلب الأسعار من Yalidine</button><span class="muted" id="ce-feest"></span></div>':''):'')+
    '<div class="field"><label class="chk"><input type="checkbox" id="ce-active"> مفعّلة (تظهر للزبائن)</label></div>'+
    '<div class="field"><span class="lbl">تعبئة سريعة لكل الولايات</span><div class="row"><input class="in num" id="ce-qh" type="number" min="0" placeholder="سعر المنزل" inputmode="numeric"><input class="in num" id="ce-qo" type="number" min="0" placeholder="سعر المكتب" inputmode="numeric"><button type="button" class="btn sm ghost" id="ce-fill">طبّق على الكل</button></div></div>'+
    '<div class="field"><span class="lbl">استيراد الأسعار من جدول الشركة</span><textarea class="in" id="ce-csv" rows="4" dir="ltr" style="text-align:left" placeholder="16,600,400&#10;31,650,450&#10;01,1200,900"></textarea><p class="muted" style="margin:6px 0">كل سطر: رمز الولاية أو اسمها، سعر المنزل، سعر المكتب (افصل بفاصلة).</p><button type="button" class="btn sm ghost" id="ce-imp">استيراد</button> <span class="muted" id="ce-impst"></span></div>'+
    '<div class="field"><span class="lbl">الأسعار حسب الولاية</span><div class="scroll" style="max-height:340px;overflow:auto" id="ce-tab"></div></div>'+
    '<div class="row"><button type="button" class="btn" id="ce-save" style="flex:1">حفظ الشركات</button><button type="button" class="btn sm danger" id="ce-del">'+(S.delAsk==='car:'+c.id?'اضغط للتأكيد: حذف الشركة':'حذف الشركة')+'</button></div><div class="err" id="ce-err"></div>';
  }else{
    h+='<p class="muted">لم تضف أي شركة بعد. اكتب اسماً أعلاه واضغط «إضافة شركة».</p><button type="button" class="btn" id="ce-save">حفظ الشركات</button><div class="err" id="ce-err"></div>';
  }
  el.innerHTML=h;
  if(c){$('#ce-name').value=c.name;$('#ce-active').checked=c.active!==false;drawTariffs()}
  el.oninput=function(e){var t=e.target,cc=curCarrier();if(!cc)return;
    if(t.id==='ce-name')cc.name=t.value;
    else if(t.dataset.th||t.dataset.to){
      var code=t.dataset.th||t.dataset.to,f=t.dataset.th?'home':'office';
      cc.tariffs=cc.tariffs||{};var tr=cc.tariffs[code]||{home:null,office:null};
      tr[f]=t.value===''?null:Math.max(0,parseFloat(t.value)||0);cc.tariffs[code]=tr}};
  el.onchange=function(e){var t=e.target,cc=curCarrier();
    if(t.id==='ce-sel'){S.cid=t.value;S.delAsk='';drawCarriers()}
    else if(t.id==='ce-active'&&cc)cc.active=t.checked;
    else if(t.id==='ce-prov'&&cc){cc.provider=t.value;drawCarriers()}};
  el.onclick=function(e){var b=e.target.closest('button');if(!b)return;var cc=curCarrier();
    if(b.id==='ce-add'){var n=$('#ce-new').value.trim();if(!n)return;var id='k'+Date.now().toString(36);S.cdraft.push({id:id,name:n,active:true,provider:/yalidine/i.test(n)?'yalidine':'manual',tariffs:{}});S.cid=id;drawCarriers()}
    else if(b.id==='ce-fill'&&cc){var qh=$('#ce-qh').value,qo=$('#ce-qo').value;cc.tariffs={};CODES.forEach(function(k){cc.tariffs[k]={home:qh===''?null:+qh,office:qo===''?null:+qo}});drawTariffs()}
    else if(b.id==='ce-imp'&&cc)importCsv(cc);
    else if(b.id==='ce-fees'&&cc)fetchFees(cc,b);
    else if(b.id==='ce-del'&&cc){
      if(S.delAsk!=='car:'+cc.id){S.delAsk='car:'+cc.id;b.textContent='اضغط للتأكيد: حذف الشركة';return}
      S.cdraft=S.cdraft.filter(function(x){return x.id!==cc.id});S.cid=(S.cdraft[0]||{}).id||null;S.delAsk='';drawCarriers()}
    else if(b.id==='ce-save')saveCarriers();
  };
}
function drawTariffs(){
  var c=curCarrier(),t=c.tariffs||{};
  $('#ce-tab').innerHTML='<table style="min-width:0"><thead><tr><th>الولاية</th><th>المنزل</th><th>المكتب</th></tr></thead><tbody>'+
   CODES.map(function(k,i){var x=t[k]||{};
     return '<tr><td>'+k+' - '+esc(WIL[i])+'</td><td><input class="in stockin num" style="width:90px" type="number" min="0" inputmode="numeric" data-th="'+k+'" value="'+(x.home==null?'':+x.home)+'" aria-label="سعر المنزل '+esc(WIL[i])+'"></td><td><input class="in stockin num" style="width:90px" type="number" min="0" inputmode="numeric" data-to="'+k+'" value="'+(x.office==null?'':+x.office)+'" aria-label="سعر المكتب '+esc(WIL[i])+'"></td></tr>'}).join('')+'</tbody></table>';
}
function normAr(s){return String(s).replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,' ').trim()}
function importCsv(c){
  var lines=$('#ce-csv').value.split(/\r?\n/),ok=0,bad=0;c.tariffs=c.tariffs||{};
  lines.forEach(function(line){
    line=line.trim();if(!line)return;
    var f=line.split(/[,;\t]/).map(function(x){return x.trim()}),k=null;
    if(/^\d{1,2}$/.test(f[0])){var kk=('0'+f[0]).slice(-2);if(CODES.indexOf(kk)>=0)k=kk}
    else{var ix=WIL.findIndex(function(n){return normAr(n)===normAr(f[0])});if(ix>=0)k=CODES[ix]}
    var num=function(x){if(x===undefined||x===''||x==='-')return null;var n=parseFloat(x);return isNaN(n)?null:Math.max(0,n)};
    if(!k){bad++;return}
    c.tariffs[k]={home:num(f[1]),office:num(f[2])};ok++;
  });
  drawTariffs();
  var st=$('#ce-impst');if(st)st.textContent='تم استيراد '+ok+' ولاية'+(bad?' وتعذّر '+bad+' سطراً':'');
}
async function saveCarriers(){
  var er=$('#ce-err');if(er)er.textContent='';
  for(var i=0;i<S.cdraft.length;i++){if(!S.cdraft[i].name||!S.cdraft[i].name.trim()){er.textContent='اكتب اسماً لكل شركة.';return}}
  try{await api('/api/admin/carriers',{method:'PUT',body:{list:S.cdraft}});toast('تم حفظ شركات التوصيل');await loadAdmin(false);loadShop()}
  catch(x){er.textContent=x.message}
}
async function fetchFees(c,btn){
  var st=$('#ce-feest');btn.disabled=true;st.textContent='جارٍ الحفظ والجلب…';
  try{
    await api('/api/admin/carriers',{method:'PUT',body:{list:S.cdraft}});
    var r=await api('/api/admin/yalidine/fees',{method:'POST',body:{carrierId:c.id}});
    S.cid=c.id;await loadAdmin(false);buildCarriers();loadShop();
    var s2=$('#ce-feest');if(s2)s2.textContent='تم جلب أسعار '+r.count+' ولاية';
  }catch(e){st.textContent='';btn.disabled=false;$('#ce-err').textContent=e.message}
}

/* ---------- tabs / boot ---------- */
function setTab(t){
  S.tab=t;
  $('#shopView').hidden=t!=='shop';$('#adminView').hidden=t!=='admin';$('#trackView').hidden=t!=='track';
  document.querySelectorAll('#tabs button').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.tab===t))});
  try{var h=t==='admin'?'#admin':(t==='track'?'#track':'');if(location.hash!==h&&!(h===''&&location.hash===''))history.replaceState(null,'',location.pathname+location.search+h)}catch(e){}
  if(t==='track')renderTrack();
  if(t==='admin')renderAdmin();
  if(t==='shop')loadShop();
}
async function loadShop(){
  try{S.pub=await api('/api/shop');S.ready=true;showMsg('');
    renderShop();if($('#f-opt')){fillOpts();updateDetail(curP())}}
  catch(e){if(!S.ready)showMsg(e.message,true)}
}
var deferred=null;
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;$('#install').hidden=false});
window.addEventListener('appinstalled',function(){$('#install').hidden=true});
function boot(){
  document.querySelectorAll('#tabs button').forEach(function(b){b.addEventListener('click',function(){setTab(b.dataset.tab)})});
  $('#install').addEventListener('click',async function(){if(deferred){deferred.prompt();await deferred.userChoice;deferred=null;$('#install').hidden=true}});
  var ios=/iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.navigator.standalone;
  if(ios){$('#iosHint').hidden=false}
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});
  renderShop();loadShop();
  setInterval(function(){if(document.hidden)return;if(S.tab==='shop'&&!S.sending)loadShop();if(S.tab==='admin'&&S.token)loadAdmin(false)},20000);
  if(location.hash==='#admin')setTab('admin');else if(location.hash==='#track')setTab('track');
}
boot();
})();
