'use strict';
const pictures={},backup=location.hostname.endsWith('.github.io');
const text=(id,t)=>{$(id).textContent=t};
const titleOf=b=>$('choice').options[b].textContent;
const labels={opening:'Оформление',waiting:'Ожидает оплаты',running:'Готовим рисунки',ready:'Книга готова',review:'Проверяем заказ',void:'Платёж отменён',refunded:'Возврат'};
const library='ost-books-4';
const list=()=>JSON.parse(localStorage.getItem(library)||'[]');
const record=r=>localStorage.setItem(library,JSON.stringify([r,...list().filter(x=>x.id!==r.id)]));
const receipt=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let health=null,selected=null,seq=0,timer,readyFile,photoRevision=0;
function controls(){
 $('prev').disabled=!page;$('next').disabled=page===last();$('text').hidden=!page;
 text('original',orig?'Моя версия':'Оригинал');
 text('page',(page?page+' / '+last():'Обложка')+(orig?' · оригинал':''));
 text('contents','Обложка и '+last()+' '+'разворотов');
 text('hint',readyFile?'Книга собрана. Сохраните PDF на устройстве.':'В предпросмотре можно менять имя героя и листать книгу бесплатно.');
 const enabled=health?.offer?.[book]===true;
 $('photoStep').hidden=$('consentStep').hidden=$('privacy').hidden=!enabled;
 $('photo').disabled=!enabled;
 $('request').disabled=busy||!enabled;
 $('recheck').hidden=!health||!!enabled;
 $('availability').classList.toggle('paused',!!health&&!enabled);
 text('availability',!health?'Предпросмотр бесплатный. Оплата пока закрыта.':enabled?'Один платёж через ЮKassa за всю книгу. Без подписки.':
  health.salesEnabled===false?'Продажи ещё не открыты. Фото не принимаются, деньги не списываются.':health.merchant===false?'Оплата через ЮKassa ещё не подключена. Книги можно листать бесплатно.':'Приём оплаты временно закрыт. Деньги не списываются.')
}
async function availability(){
 if(backup)return;
 try{const r=await fetch('/api/health',{cache:'no-store'});health=await r.json()}catch{health={offer:[]}}
 controls()
}
$('recheck').onclick=()=>{health=null;controls();availability()};
function clearPhoto(){
 ++photoRevision;photo=null;$('photo').value='';$('portrait').hidden=true;$('thumb').width=768;$('agree').checked=false;
 $('zoom').value=1;$('dx').value=$('dy').value=0
}
function choose(n){
 ++seq;clearTimeout(timer);selected=null;readyFile=null;patches={};cache={};clearPhoto();
 book=n;page=0;orig=false;$('choice').selectedIndex=n;$('kid').placeholder=defaults[n];$('kid').value='';
 $('whom').hidden=![1,4].includes(n);$('words').hidden=true;$('order').hidden=true;$('buyer').hidden=false;
 $('retry').hidden=$('pdf').hidden=$('resume').hidden=true;$('progress').hidden=true;auto();note('');show()
}
function switchTo(n){
 if(busy||n===3)return;
 choose(n);history.replaceState(null,'',location.pathname+'#create');$('create').scrollIntoView()
}
$('choice').onchange=()=>switchTo($('choice').selectedIndex);
document.querySelectorAll('[data-read]').forEach(b=>b.onclick=()=>switchTo(+b.dataset.read));
$('new').onclick=()=>switchTo(book);
$('clear').onclick=()=>{clearPhoto();note('Портрет удалён.')};
for(const id of ['zoom','dx','dy'])$(id).oninput=()=>{if(photo){crop();$('agree').checked=false}};
async function imageFrom(blob){
 const u=URL.createObjectURL(blob);
 try{const im=await load(u);if(Math.min(im.width,im.height)<160||im.width*im.height>50000000)throw Error('Выберите другое фото, на котором хорошо видно лицо.');return im}
 finally{URL.revokeObjectURL(u)}
}
$('photo').onchange=async()=>{
 const f=$('photo').files[0];if(!f)return;
 clearPhoto();const id=photoRevision;
 try{
  if(!/^image\/(?:jpeg|png|webp)$/.test(f.type)||f.size>12*1024*1024)throw Error('Выберите JPG, PNG или WebP до 12 МБ.');
  const im=await imageFrom(f);if(id!==photoRevision)return;
  photo=im;$('portrait').hidden=false;crop();note('Проверьте, чтобы в кадре было одно лицо. Фото пока на вашем устройстве.')
 }catch(e){note(e.message)}
};
async function apiCall(route,params){
 let r;
 try{r=await fetch('/api/'+route,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json','X-Ost':'4'},body:JSON.stringify(params),signal:AbortSignal.timeout(59000)})}
 catch{throw Error('Связь прервалась. Откройте этот заказ в «Моих книгах», чтобы проверить его без повторной оплаты.')}
 if(r.ok&&r.headers.get('content-type')?.startsWith('image/'))return await r.blob();
 const body=await r.json().catch(()=>({}));
 if(!r.ok||body.error)throw Object.assign(Error(body.error||'Сервис временно недоступен. Проверьте этот заказ позже.'),{code:r.status});
 return body
}
function myBooks(){
 const target=$('myOrders');target.replaceChildren();let all;
 try{all=list()}catch{text('myOrders','Включите хранение данных в браузере для доступа к заказам.');return}
 if(!all.length)text('myOrders','Здесь появятся ваши книги.');
 for(const item of all){
  const btn=document.createElement('button'),small=document.createElement('small');
  btn.textContent=titleOf(item.book)+' · '+item.name;
  small.textContent=(labels[item.phase]||'Открыть заказ')+' · '+new Date(item.date).toLocaleDateString('ru-RU');
  btn.append(small);btn.onclick=()=>{if(!busy)viewOrder(item)};target.append(btn)
 }
}
function persist(r){try{record(r);myBooks()}catch{note('Не удалось сохранить данные. Оставьте страницу открытой и скачайте книгу.')}}
function bookFile(id,blob){
 return new Promise((resolve,reject)=>{
  const conn=indexedDB.open('ostuoruya-files',1);
  conn.onupgradeneeded=()=>conn.result.createObjectStore('books');
  conn.onerror=()=>reject(conn.error);
  conn.onsuccess=()=>{
   const db=conn.result,tx=db.transaction('books',blob?'readwrite':'readonly');
   const q=blob?tx.objectStore('books').put(blob,id):tx.objectStore('books').get(id);
   tx.oncomplete=()=>{db.close();resolve(q.result)};
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}
function credentials(r){return {id:r.id,receipt:r.receipt}}
function indicate(stage,detail,count,total){
 text('stage',stage);text('statusText',detail);$('progress').hidden=!total;
 if(total){$('progress').max=total;$('progress').value=count}
}
function displayPDF(file){
 readyFile=file;$('pdf').hidden=false;$('retry').hidden=true;
 indicate('Книга готова','Все страницы собраны. Скачайте PDF и сохраните его на устройстве.');
 controls()
}
$('pdf').onclick=()=>{
 if(!readyFile)return;
 const a=document.createElement('a');a.href=URL.createObjectURL(readyFile);a.download='Остуоруйа — '+nameOf()+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
};
async function assemble(r,ticket){
 const pages=eligible();
 if(pages.length!==r.total||r.done!==r.total)throw Error('Ожидаем все рисунки книги.');
 let complete=0,next=0;
 async function readNext(){
  while(ticket===seq&&next<pages.length){
   const i=pages[next++];let part;
   for(let tries=0;tries<3;tries++){
    try{
     const blob=await apiCall('page',{...credentials(r),page:i});
     part=await imageFrom(blob);break
    }catch(e){if(tries===2||[403,404].includes(e.code))throw e;await sleep(1300*(1+tries))}
   }
   if(ticket!==seq)return;
   patches[i]=part;
   indicate('Собираем иллюстрации','Готово '+(++complete)+' из '+pages.length,complete,pages.length)
  }
 }
 indicate('Собираем иллюстрации','Все рисунки готовы. Получаем их без повторной оплаты.',0,pages.length);
 await Promise.all([readNext(),readNext(),readNext()]);
 if(ticket!==seq)return;
 if(!pages.every(i=>patches[i]))throw Error('Загрузка не завершена. Повторите проверку заказа.');
 orig=false;await show();
 const file=await pdfFile(async i=>{
  if(ticket!==seq)throw Error('Открыта другая книга.');
  indicate('Собираем PDF','Страница '+(i+1)+' из '+(last()+1),i+1,last()+1);
  return render(i,false)
 });
 if(ticket!==seq)return;
 displayPDF(file);
 try{await bookFile(r.id,file)}catch{if(ticket===seq)note('Скачайте PDF сейчас. Сохранить его в памяти браузера не удалось.')}
}
function failedOrder(err){
 ++seq;clearTimeout(timer);
 indicate('Проверьте заказ',err.message);$('retry').hidden=false
}
async function checkOrder(r,ticket,force=false,first){
 try{
  const state=first||await apiCall('status',{...credentials(r),resume:force});
  if(ticket!==seq)return;
  if(state.id!==r.id||state.book!==r.book)throw Error('Номер заказа не совпал.');
  Object.assign(r,{phase:state.phase,total:state.total,done:state.done});persist(r);
  $('retry').hidden=$('resume').hidden=true;
  const again=ms=>{timer=setTimeout(()=>checkOrder(r,ticket),ms)};
  if(r.phase==='ready'){await assemble(r,ticket);return}
  if(r.phase==='opening'){
   if(state.preparing==='restart'){indicate('Оформление прервано','Платёж не создан. Вернитесь к книге и выберите портрет ещё раз.');return}
   indicate('Готовим оплату','Проверяем заказ…');again(5000);return
  }
  if(r.phase==='waiting'){
   indicate('Ожидаем оплату','Если уже оплатили, дождитесь подтверждения ЮKassa. Страница обновится автоматически.');
   if(state.redirect||!first&&$('resume').getAttribute('href')){
    if(state.redirect)$('resume').href=state.redirect;
    $('resume').hidden=false
   }
   $('retry').hidden=false;again(9000);return
  }
  if(r.phase==='running'){
   indicate('Оплата получена','Готовим рисунки по фото · '+state.done+' из '+state.total+'. Можно закрыть страницу и вернуться в «Мои книги».',state.done,state.total);
   again(6500);return
  }
  if(r.phase==='review'){
   indicate('Проверяем заказ','Работа приостановлена. Не платите повторно. Сохраните номер заказа для обращения к продавцу.');$('retry').hidden=false;return
  }
  indicate(labels[r.phase]||'Проверка заказа',r.phase==='refunded'?'По этому платежу оформлен возврат.':'Этот платёж отменён. Можно вернуться к выбору сказки.')
 }catch(e){if(ticket===seq)failedOrder(e)}
}
async function viewOrder(r,first){
 choose(r.book);const ticket=seq;selected=r;
 $('kid').value=r.name;auto();$('toKid').value=r.to;$('objKid').value=r.obj;
 $('buyer').hidden=true;$('order').hidden=false;$('resume').removeAttribute('href');
 text('orderName',title()+' · '+r.name);text('orderId','Заказ '+r.id);
 history.replaceState(null,'',location.pathname+'?order='+r.id+'#order');
 indicate('Проверяем заказ','Это займёт несколько секунд…');show();$('order').scrollIntoView();
 if(r.phase==='ready'){
  const cached=await bookFile(r.id).catch(()=>null);
  if(seq!==ticket)return;
  if(cached instanceof Blob&&cached.size>0){
   displayPDF(cached);text('hint','Здесь показан исходный рисунок. Персональные иллюстрации сохранены в PDF.');return
  }
 }
 await checkOrder(r,ticket,true,first)
}
$('retry').onclick=()=>{if(selected)viewOrder(selected)};
async function beginCheckout(){
 if(!health?.offer?.[book])throw Error('Приём платежей временно закрыт.');
 if(!$('kid').value.trim())throw Error('Впишите имя героя.');
 if(!photo)throw Error('Выберите портрет героя.');
 if(!$('agree').checked)throw Error('Подтвердите разрешение на обработку фото.');
 const payload=$('thumb').toDataURL('image/jpeg',.93);
 const name=nameOf(),to=$('toKid').value.trim(),obj=$('objKid').value.trim();
 const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([name,to,obj,book,payload])))),v=>v.toString(16).padStart(2,'0')).join('');
 let r=list().find(x=>x.signature===signature&&!['void','refunded'].includes(x.phase));
 if(r&&r.phase!=='opening'){await viewOrder(r);return}
 if(!r){
  r={id:crypto.randomUUID(),receipt:receipt(),book,name,to,obj,signature,phase:'opening',date:Date.now()};
  record(r);myBooks()
 }
 note('Подготавливаем заказ. Откроется защищённая страница ЮKassa.');
 let s;
 try{s=await apiCall('orders',{...credentials(r),book,photo:payload,consent:true})}
 catch(e){if([400,429].includes(e.code)){r.phase='void';persist(r)}throw e}
 if(s.id!==r.id||s.book!==r.book)throw Error('Заказ не совпал. Проверьте «Мои книги».');
 r.phase=s.phase;persist(r);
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
 if(backup){
  $('mine').hidden=$('billing').hidden=true;$('backup').hidden=false;
  $('savedLink').hidden=true;
  const parts=(await (await fetch('art-source.txt')).text()).split('const pictures=');
  Object.assign(pictures,JSON.parse(parts[1].split(';</script>')[0]));
  const bg=[...parts[0].matchAll(/url\((data:image\/webp;base64,[A-Za-z0-9+/=]+)\)/g)];
  bg.forEach(([_,url],i)=>document.documentElement.style.setProperty('--art'+i,'url("'+url+'")'))
 }
 choose(0);myBooks();availability();
 const id=new URLSearchParams(location.search).get('order');
 if(!backup&&id){
  const item=list().find(r=>r.id===id);
  if(item)await viewOrder(item);
  else{note('Откройте «Мои книги» в браузере, где оформляли заказ. Повторная оплата не нужна.');$('create').scrollIntoView()}
 }
}
init().catch(e=>note(e.message));
