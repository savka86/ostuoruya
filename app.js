'use strict';
const pictures={},backup=location.hostname.endsWith('.github.io');
const text=(id,t)=>{$(id).textContent=t};
const labels={opening:'Оформление',waiting:'Ожидает оплаты',paid:'Оплачено',ready:'Книга готова',review:'Проверяем заказ',void:'Оплата отменена',refunded:'Возврат',expired:'Срок хранения истёк'};
const library='ost-books-5';
const list=()=>{
 try{return JSON.parse(localStorage.getItem(library)||'[]').filter(x=>allowed(x.book)&&Date.now()-x.date<8*86400000)}
 catch{return []}
};
function remember(r){
 const records=[r,...list().filter(x=>x.id!==r.id)].slice(0,20);
 localStorage.setItem(library,JSON.stringify(records));myBooks()
}
function myBooks(){
 const target=$('myOrders');target.replaceChildren();
 const orders=list();
 if(!orders.length)text('myOrders','На этом устройстве пока нет заказов.');
 for(const item of orders){
  const btn=document.createElement('button'),small=document.createElement('small');
  btn.textContent=titles[item.book];
  small.textContent=(labels[item.phase]||'Открыть заказ')+' · '+new Date(item.date).toLocaleDateString('ru-RU');
  btn.append(small);btn.onclick=()=>{if(!busy)viewOrder(item)};target.append(btn)
 }
}
const receipt=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
let health=null,selected=null,seq=0,timer,challengeId=null;
function controls(){
 $('prev').disabled=!page;$('next').disabled=page===last();$('text').hidden=!page;
 text('original',orig?'Моя версия':'Оригинал');
 text('page',(page?page+' / '+last():'Обложка')+(orig?' · оригинал':''));
 text('contents','Обложка и '+last()+' разворотов');
 text('hint',selected?'Здесь показан образец сказки. Книга с выбранным именем доступна в PDF.':'Проверьте, как звучит имя героя на страницах.');
 const enabled=health?.checkout===true&&health?.books?.includes(book);
 $('checkout').hidden=!enabled;$('request').disabled=busy||!enabled||!challengeId;
 $('getCode').disabled=busy||!enabled;
 $('availability').classList.toggle('paused',!enabled);
 text('availability',enabled?'Разовая оплата всей книги. Сборка продолжится, если закрыть страницу.':'Читать образец можно бесплатно. Продажи пока закрыты.')
}
async function availability(){
 if(backup)return;
 try{
  const r=await fetch('./api/health',{cache:'no-store',redirect:'error'});if(!r.ok)return;
  const h=await r.json();if(h.version!=='5.0')return;
  health=h;if(h.seller)text('seller',h.seller);
  controls()
 }catch{}
}
function choose(n){
 if(!allowed(n))return;
 ++seq;clearTimeout(timer);selected=null;cache={};
 book=n;page=0;orig=false;$('choice').value=String(n);$('kid').placeholder=defaults[n];$('kid').value='';
 $('whom').hidden=![1,4].includes(n);$('words').hidden=true;$('order').hidden=true;$('buyer').hidden=false;
 $('retry').hidden=$('pdf').hidden=$('resume').hidden=$('tax').hidden=true;$('progress').hidden=true;
 $('resume').removeAttribute('href');$('tax').removeAttribute('href');
 $('email').value='';resetChecks();auto();note('');show()
}
function resetChecks(){
 $('agree').checked=$('parent').checked=false;
 challengeId=null;$('confirmEmail').hidden=$('request').hidden=true;$('passcode').value='';
 text('getCode','Получить код на почту');note('')
}
function switchTo(n){
 if(busy)return;
 choose(n);history.replaceState(null,'',location.pathname+'#create');$('create').scrollIntoView()
}
$('choice').onchange=()=>switchTo(Number($('choice').value));
for(const id of ['kid','toKid','objKid','email'])$(id).addEventListener('input',resetChecks);
document.querySelectorAll('[data-read]').forEach(b=>b.onclick=()=>switchTo(+b.dataset.read));
$('new').onclick=()=>switchTo(book);
async function apiCall(route,params){
 let r;
 try{r=await fetch('./api/'+route,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json','X-Ost':'5'},body:JSON.stringify(params),signal:AbortSignal.timeout(25000)})}
 catch{throw Error('Связь прервалась. Проверьте заказ в «Моих книгах», не оплачивая повторно.')}
 if(r.ok&&r.headers.get('content-type')==='application/pdf')return r.blob();
 const body=await r.json().catch(()=>({}));
 if(!r.ok||body.error)throw Object.assign(Error(body.error||'Сервис временно недоступен.'),{code:r.status});
 return body
}
const credentials=r=>({id:r.id,receipt:r.receipt});
function indicate(stage,detail){text('stage',stage);text('statusText',detail)}
$('pdf').onclick=async()=>{
 if(!selected)return;
 const item=selected;$('pdf').disabled=true;
 try{
  const file=await apiCall('download',credentials(item));
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='Остуоруйа.pdf';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch(e){note(e.message)}finally{$('pdf').disabled=false}
};
async function checkOrder(r,ticket,first){
 try{
  const s=first||await apiCall('status',credentials(r));if(ticket!==seq)return;
  if(s.id!==r.id||!allowed(s.book)||(r.book!=null&&s.book!==r.book))throw Error('Номер заказа не совпал.');
  if(book!==s.book){book=s.book;page=0;$('choice').value=String(book);auto();show()}
  r.book=s.book;r.phase=s.phase;text('orderName',titles[book]);
  if(!r.fromLink){try{remember(r)}catch{}}
  $('retry').hidden=$('resume').hidden=$('pdf').hidden=$('tax').hidden=true;
  const again=()=>{timer=setTimeout(()=>checkOrder(r,ticket),6000)};
  if(s.taxUrl){$('tax').href=s.taxUrl;$('tax').hidden=false}
  if(s.phase==='ready'){
   $('pdf').hidden=false;
   indicate('Книга готова','Скачайте и сохраните файл. Ссылка действует до '+new Date(s.until).toLocaleString('ru-RU')+'.'+(s.mailProblem?' Не удалось доставить письмо. Скачайте книгу здесь.':'')+(s.taxUrl?'':' Чек обрабатывается отдельно.'));
   if(!s.taxUrl)$('retry').hidden=false;
   return
  }
  if(s.phase==='opening'||s.phase==='waiting'){
   indicate(labels[s.phase],'Если уже оплатили, дождитесь подтверждения. Не платите повторно.');
   if(s.redirect){$('resume').href=s.redirect;$('resume').hidden=false}
   $('retry').hidden=false;again();return
  }
  if(s.phase==='paid'){
   indicate('Оплата получена','Собираем PDF. Можно закрыть страницу. Личная ссылка придёт на почту.');again();return
  }
  indicate(labels[s.phase]||'Проверка заказа',s.phase==='review'?'Сохраните номер заказа и свяжитесь с поддержкой. Повторно платить не нужно.':s.phase==='expired'?'Срок скачивания закончился. Обратитесь в поддержку.':'Загрузка закрыта. Если есть вопросы, укажите номер заказа при обращении.');
  $('retry').hidden=s.phase!=='review'
 }catch(e){if(ticket===seq){indicate('Проверьте заказ',e.message);$('retry').hidden=false}}
}
async function viewOrder(r,first){
 choose(r.book??0);const ticket=seq;selected=r;
 $('buyer').hidden=true;$('order').hidden=false;
 text('orderName',titles[r.book]||'Остуоруйа');text('orderId','Заказ '+r.id);
 history.replaceState(null,'',location.pathname+'#order');
 indicate('Проверяем заказ','Это займёт несколько секунд…');$('create').scrollIntoView();
 await checkOrder(r,ticket,first)
}
$('retry').onclick=()=>{if(selected)viewOrder(selected)};
function checkoutFields(){
 if(!health?.checkout||!health.books.includes(book))throw Error('Приём платежей закрыт.');
 if(!$('kid').value.trim())throw Error('Впишите вымышленное имя героя.');
 const email=$('email').value.trim();
 if(!email||!$('email').checkValidity())throw Error('Укажите адрес для получения книги.');
 if(!$('agree').checked||!$('parent').checked)throw Error('Ознакомьтесь с условиями и подтвердите оба пункта.');
 return {email,offer:true,consent:true,version:health.documents}
}
$('getCode').onclick=async()=>{
 if(busy)return;
 busy=true;$('buyer').inert=true;controls();
 try{
  const consent=checkoutFields();
  note('Отправляем код…');
  const response=await apiCall('challenge',consent);
  if(!response.challengeId)throw Error('Не удалось подтвердить адрес.');
  challengeId=response.challengeId;
  $('passcode').value='';$('confirmEmail').hidden=$('request').hidden=false;
  text('getCode','Отправить код ещё раз');note('Введите код из письма. Он действует 10 минут.')
 }catch(e){note(e.message)}finally{busy=false;$('buyer').inert=false;controls();if(challengeId)$('passcode').focus()}
};
async function beginCheckout(){
 const p={...details(),...checkoutFields()},passcode=$('passcode').value.trim();
 if(!challengeId||!/^\d{6}$/.test(passcode))throw Error('Введите 6 цифр из письма.');
 const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(p)))),v=>v.toString(16).padStart(2,'0')).join('');
 let r=list().find(x=>x.signature===signature&&!['void','expired','refunded'].includes(x.phase));
 if(r&&r.phase!=='opening')return viewOrder(r);
 if(!r){
  r={id:crypto.randomUUID(),receipt:receipt(),book,signature,phase:'opening',date:Date.now()};
  remember(r)
 }
 note('Проверяем заказ…');
 let s;
 try{s=await apiCall('orders',{...credentials(r),...p,challengeId,passcode})}
 catch(e){if([400,429].includes(e.code)){r.phase='void';remember(r)}throw e}
 if(s.id!==r.id||s.book!==book)throw Error('Заказ не совпал. Проверьте «Мои книги».');
 r.phase=s.phase;remember(r);
 if(s.phase==='waiting'&&s.redirect){location.assign(s.redirect);return}
 await viewOrder(r,s)
}
$('request').onclick=async()=>{
 if(busy)return;
 busy=true;$('buyer').inert=true;controls();
 try{
  if(navigator.locks)await navigator.locks.request('ostuoruya-pay',beginCheckout);else await beginCheckout()
 }catch(e){note(e.message||'Проверьте настройки хранения данных в браузере.')}
 finally{busy=false;$('buyer').inert=false;controls()}
};
window.addEventListener('pageshow',e=>{if(e.persisted&&!backup)location.reload()});
async function init(){
 const link=location.hash.match(/^#book=([0-9a-f-]{36})\.([0-9a-f]{64})$/);
 const id=new URLSearchParams(location.search).get('order');
 if(link||id)history.replaceState(null,'',location.pathname+'#order');
 if(backup){
  const parts=(await (await fetch('art-source.txt')).text()).split('const pictures=');
  Object.assign(pictures,JSON.parse(parts[1].split(';</script>')[0]));
  const bg=[...parts[0].matchAll(/url\((data:image\/webp;base64,[A-Za-z0-9+/=]+)\)/g)];
  bg.forEach(([_,url],i)=>{if(i!==4)document.documentElement.style.setProperty('--art'+i,'url("'+url+'")')})
 }
 choose(0);myBooks();await availability();
 if(!health?.checkout&&!health?.orders){$('mine').hidden=true;$('savedLink').hidden=true;return}
 if(link)await viewOrder({id:link[1],receipt:link[2],fromLink:true});
 else if(id){
  const item=list().find(r=>r.id===id);
  if(item)await viewOrder(item);
  else{note('Ссылка на готовую книгу придёт на почту. Повторная оплата не нужна.');$('create').scrollIntoView()}
 }
}
init().catch(e=>note(e.message));
